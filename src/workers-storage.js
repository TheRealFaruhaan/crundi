/**
 * workers-storage.js — what Crundi keeps on a worker PC, and cleaning it up.
 *
 * Chats and jobs that run on a PC leave Crundi's own copies of projects
 * there (git clones, worktrees, folder copies) with build output, caches and
 * temporary files. The worker (cap "storage", worker/src/storage.rs) reports
 * what is in its work folder and removes what it is told to; this is the
 * server's half: the owner's API, what only the server knows about each
 * copy, and keeping its own records true after a cleanup.
 *
 * A scan of a big tree takes a while, so nothing here waits for the PC: a
 * request starts the work and answers at once with what is known (the last
 * report and its time), the fresh report and a cleanup's results arrive over
 * the live connection (onEvent), and `status` says how it is going or how
 * the last one ended (for a screen that missed the events).
 *
 * The rule for a cleanup (the card's): a copy in use, or one that holds work
 * that was not brought back (or may: "unknown"), is refused unless the
 * request confirms that copy by name. Confirmed, work that was not brought
 * back is removed as asked; a copy in use is never removed under a live
 * process: its chat is ended here first, properly, and then the folder goes.
 *
 * The protocol and the API are in specs/workers-protocol.md ("Storage").
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

export const STORAGE_CAP = 'storage';
/** A scan or cleanup the PC has not answered for this long is given up (the PC's own bound is 20 s a scan). */
const ANSWER_MS = 3 * 60 * 1000;
/** How long a chat that was ended for a cleanup is given to go. */
const END_WAIT_MS = 15_000;

/** A string cut to `max`, never through an emoji (half of one is no text a strict reader takes). */
const str = (v, max = 200) => (typeof v === 'string' ? (v.length > max ? v.slice(0, max).replace(/[\uD800-\uDBFF]$/, '') : v) : '');
const ids = (v) => (Array.isArray(v) ? [...new Set(v.filter(x => typeof x === 'string' && x.length <= 200))].slice(0, 500) : []);

/**
 * @param {object} o
 * @param {string} o.dataDir
 * @param {(id:string) => ({id,name,online,caps}|null)} o.worker
 * @param {(id:string, msg:object) => boolean} o.sendTo
 * @param {object} o.chats   workers-chats.js (view, live, folderRemoved)
 * @param {object} o.jobs    workers-jobs.js (list, forgetCopy)
 * @param {(chatId:string) => ({title?, state?, factory?}|null)} [o.describeChat]
 *        what the rest of the server knows of a chat: its title, whether it is
 *        'running', 'parked' or 'closed', and the factory run that holds it
 *        ({ run, name, alive })
 * @param {(chatId:string) => Promise<any>|any} [o.endChat]  end a running chat properly
 * @param {(workerId:string, payload:object) => void} [o.onEvent]
 */
export function createWorkerStorage({ dataDir, now = () => Date.now(), worker, sendTo, chats, jobs, describeChat = () => null, endChat = null, onEvent = () => {}, log = () => {}, answerMs = ANSWER_MS, endWaitMs = END_WAIT_MS } = {}) {
  const DIR = join(dataDir, 'workers');
  const FILE = join(DIR, 'storage.json');
  // workerId -> { report, at } : the last report of each PC, kept so that an
  // offline PC still shows what it held and when that was seen.
  let last = {};
  try { const d = JSON.parse(readFileSync(FILE, 'utf8')); if (d && d.last && typeof d.last === 'object') last = d.last; } catch { /* none yet */ }
  function save() {
    try { if (!existsSync(DIR)) mkdirSync(DIR, { recursive: true }); writeFileSync(FILE + '.tmp', JSON.stringify({ v: 1, last }), { mode: 0o600 }); renameSync(FILE + '.tmp', FILE); } catch { /* shown from memory */ }
  }
  // workerId -> { scan, clean } : what is under way, or how the last one ended.
  const work = new Map();
  const of = (id) => { if (!work.has(id)) work.set(id, { scan: null, clean: null }); return work.get(id); };
  const iso = () => new Date(now()).toISOString();
  const tell = (id) => { try { onEvent(id, status(id)); } catch { /* a listener */ } };
  const needsUpdate = (w) => `The PC app on ${w.name} needs an update to report and clean its storage.`;

  /** What only the server knows, added to one copy of a report. */
  function enrich(workerId, c) {
    const out = { ...c };
    if (c.kind === 'chat') {
      const v = chats.view(String(c.chat || ''));
      const known = !!(v && v.workerId === workerId);
      const d = known ? (describeChat(v.chat) || {}) : {};
      out.known = known;
      if (!known) {
        // Left by a chat the server has forgotten: nobody can say its work is here.
        out.state = 'unknown';
        if (c.work !== 'yes') { out.work = 'unknown'; out.why = 'The server has no record of this chat, so it cannot tell whether its work was brought back.'; }
        return out;
      }
      const live = !!chats.live(v.chat);
      // A chat that is closed has no screen to ask: the title its record kept.
      out.title = str(d.title || v.title, 200);
      out.state = live ? 'running' : (d.state === 'parked' ? 'parked' : 'over');
      out.lastPull = v.lastPull ? { at: v.lastPull.at || '', ok: !!v.lastPull.ok, ...(v.lastPull.error ? { error: str(v.lastPull.error, 300) } : {}) } : null;
      if (d.factory) out.factory = { run: str(d.factory.run, 80), name: str(d.factory.name, 120), alive: !!d.factory.alive };
      // In use: the PC says so, or the chat runs here, or a factory run that is alive holds it.
      out.inUse = !!c.inUse || live || !!(d.factory && d.factory.alive) || pulling(v.chat);
      // The PC noted a pull as sent, but the server could not take it in: the work is not here.
      if (c.work === 'no' && v.lastPull && v.lastPull.ok === false) { out.work = 'yes'; out.why = 'The last time its work was brought back, the server could not take it in.'; }
      return out;
    }
    // The shared clone and the jobs' copy: in use while a job of that project runs there.
    const running = jobProjects(workerId).has(c.project);
    out.known = true;
    out.inUse = !!c.inUse || running;
    return out;
  }

  function reportOf(workerId) {
    const l = last[workerId];
    if (!l || !l.report) return null;
    const copies = (Array.isArray(l.report.copies) ? l.report.copies : []).map(c => enrich(workerId, c));
    return { ...l.report, copies, total: l.report.total, seenAt: l.at };
  }

  function view(x) {
    if (!x) return null;
    const { timer, ...rest } = x;
    return rest;
  }

  function status(workerId) {
    const w = worker(workerId);
    const st = of(workerId);
    return {
      ok: true, worker: workerId, name: w ? w.name : '', online: !!(w && w.online),
      supported: !!(w && w.online && w.caps.includes(STORAGE_CAP)),
      report: reportOf(workerId), reportAt: (last[workerId] && last[workerId].at) || null,
      scan: view(st.scan), clean: view(st.clean),
    };
  }

  /** Why nothing can be asked of that PC now, or null. */
  function cannot(w) {
    if (!w) return { ok: false, status: 404, error: 'No such PC.' };
    if (!w.online) return { ok: false, offline: true, error: `${w.name} is offline.` };
    if (!w.caps.includes(STORAGE_CAP)) return { ok: false, needsUpdate: true, error: needsUpdate(w) };
    return null;
  }

  function giveUp(workerId, kind, req) {
    const st = of(workerId);
    const x = st[kind];
    if (!x || x.req !== req || x.state !== 'running') return;
    x.state = 'failed'; x.endedAt = iso(); x.error = 'The PC did not answer.';
    tell(workerId);
    // It may still be removing: its late results are settled when they come
    // (onMessage), and a report is asked for now to see where things stand.
    if (kind === 'clean') scan(workerId);
  }

  /** Start a scan (or join the one under way). Answers at once, with the last report. */
  function scan(workerId) {
    const w = worker(workerId);
    const no = cannot(w);
    // Offline or too old: what was last seen is still worth showing, and why there is nothing new.
    if (no) return w ? { ...status(workerId), started: false, ...(no.offline ? { offline: true } : {}), ...(no.needsUpdate ? { needsUpdate: true } : {}), note: no.error } : no;
    const st = of(workerId);
    if (st.scan && st.scan.state === 'running') return { ...status(workerId), started: false, joined: true };
    if (st.clean && st.clean.state === 'running') return { ...status(workerId), started: false, note: 'A cleanup is under way on this PC; its report follows it.' };
    const req = 's' + randomBytes(6).toString('hex');
    if (!sendTo(w.id, { type: 'storage.scan', req })) return { ok: false, offline: true, error: `${w.name} is offline.` };
    st.scan = { req, state: 'running', startedAt: iso(), endedAt: null, error: '' };
    st.scan.timer = setTimeout(() => giveUp(workerId, 'scan', req), answerMs);
    st.scan.timer.unref?.();
    tell(workerId);
    return { ...status(workerId), started: true };
  }

  /** Every chat on record for that PC: all of them, not only the newest the lists show. */
  const allChats = (workerId) => (chats.all ? chats.all({ workerId }) : (chats.list ? chats.list({ workerId }) : [])).filter(Boolean);
  const pulling = (chat) => !!(chats.pullRunning && chats.pullRunning(chat));
  /** The projects a job is running for on that PC right now. */
  const jobProjects = (workerId) => new Set((jobs.list ? jobs.list({ workerId, limit: 100000 }) : []).filter(j => j && j.running).map(j => j.project));

  /** The chats on that PC whose work the server has: brought back, successfully, after they ended. */
  function pulledChats(workerId) {
    return allChats(workerId).filter(v => !chats.live(v.chat) && v.lastPull && v.lastPull.ok && v.state === 'ended'
      && v.endedAt && Date.parse(v.lastPull.at) >= Date.parse(v.endedAt)).map(v => v.chat);
  }
  /** The chats on that PC that are over (ended, not running, not parked, no live factory run). */
  function overChats(workerId) {
    return allChats(workerId).filter(v => {
      if (chats.live(v.chat) || v.state !== 'ended') return false;
      const d = describeChat(v.chat) || {};
      return d.state !== 'parked' && !(d.factory && d.factory.alive);
    }).map(v => v.chat);
  }
  /**
   * What only the server knows, for the PC to hold to in a cleanup (the same
   * that `enrich` shows in a report): the copies in use on the server's word
   * (a chat that is live here, one a live factory run holds, one whose work
   * is being brought back, the clone and the jobs' copy of a project with a
   * job running), the chats whose work is NOT here (the last pull could not
   * be taken in), and every chat it has a record of on that PC (a folder of
   * any other chat may hold work nobody can vouch for). The PC applies them
   * to named copies, "stale" and caches alike.
   */
  function serverView(workerId) {
    const recs = allChats(workerId);
    const inUse = [], work = [];
    for (const v of recs) {
      const d = describeChat(v.chat) || {};
      if (chats.live(v.chat) || (d.factory && d.factory.alive) || pulling(v.chat)) inUse.push(`chat:${v.chat}`);
      if (v.lastPull && v.lastPull.ok === false) work.push(v.chat);
    }
    for (const p of jobProjects(workerId)) inUse.push(`clone:${p}`, `jobs:${p}`);
    return { inUse, work, known: recs.map(v => v.chat) };
  }

  /**
   * Start a cleanup. `body`:
   *   copies: [ids]     remove these copies (ids as the report gives them)
   *   confirm: [ids]    of those, the ones confirmed by name: work that was
   *                     not brought back goes with them, and a chat that is
   *                     running in one is ended first
   *   stale: { days, finished }   every chat copy not in use and with no work
   *                     left that was not used for `days` days (when given)
   *                     and/or whose chat is over (finished: true)
   *   caches: { copies: [ids] | all: true, own: true }
   * Answers at once (`ending`: the chats it ends first); results arrive as
   * events and in `status`.
   */
  async function clean(workerId, body = {}) {
    const w = worker(workerId);
    const no = cannot(w);
    if (no) return no;
    const st = of(workerId);
    if (st.clean && st.clean.state === 'running') return { ok: false, busy: true, error: 'A cleanup is already under way on this PC.', clean: view(st.clean) };
    const copies = ids(body.copies);
    const confirm = ids(body.confirm).filter(id => copies.includes(id));
    const caches = body.caches && typeof body.caches === 'object' ? { ...(body.caches.all === true ? { all: true } : { copies: ids(body.caches.copies) }), ...(body.caches.own === true ? { own: true } : {}) } : null;
    const days = body.stale && Number(body.stale.days) > 0 ? Math.min(3650, Number(body.stale.days)) : 0;
    const finished = !!(body.stale && body.stale.finished === true);
    const stale = body.stale && typeof body.stale === 'object' && (days || finished) ? { ...(days ? { days } : {}), ...(finished ? { over: overChats(workerId) } : {}) } : null;
    if (!copies.length && !stale && !caches) return { ok: false, error: 'Nothing to clean was named.' };
    const req = 'c' + randomBytes(6).toString('hex');
    st.clean = { req, state: 'running', startedAt: iso(), endedAt: null, error: '', results: [], freed: 0, asked: { copies, confirm, ...(stale ? { stale: { days, finished } } : {}), ...(caches ? { caches } : {}) } };
    tell(workerId);
    // A confirmed copy whose chat is running: the chat is ended first, properly
    // (so the server's own record of it agrees), and only then is the PC asked.
    // The PC still refuses a folder a process has. The request does not wait
    // for that: it has its answer, and the rest follows as events.
    // (Never a chat a live factory run holds: that folder stays in use until the run is over.)
    const ending = !endChat ? [] : confirm.map(id => (id.startsWith('chat:') ? id.slice(5) : '')).filter((chat) => {
      const v = chat ? chats.view(chat) : null;
      const d = v ? (describeChat(chat) || {}) : {};
      return !!v && v.workerId === workerId && !!chats.live(chat) && !(d.factory && d.factory.alive);
    });
    const mine = () => st.clean && st.clean.req === req && st.clean.state === 'running';
    const fail = (error) => { if (!mine()) return; clearTimeout(st.clean.timer); st.clean = { ...st.clean, timer: null, state: 'failed', endedAt: iso(), error }; tell(workerId); };
    const ask = () => {
      // Taken now, after the chats to end have gone: what is live, held or unknown at this moment.
      const msg = { type: 'storage.clean', req, copies, confirm, pulled: pulledChats(workerId), ...serverView(workerId), ...(stale ? { stale } : {}), ...(caches ? { caches } : {}) };
      if (!sendTo(w.id, msg)) { fail(`${w.name} went offline.`); return false; }
      st.clean.timer = setTimeout(() => giveUp(workerId, 'clean', req), answerMs);
      st.clean.timer.unref?.();
      return true;
    };
    if (!ending.length) {
      if (!ask()) return { ok: false, offline: true, error: st.clean.error };
      return { ok: true, started: true, clean: view(st.clean), ending };
    }
    (async () => {
      for (const chat of ending) {
        try { await endChat(chat); } catch (err) { log(`[workers] storage: could not end chat ${chat} before cleaning: ${err.message}`); }
      }
      for (const t0 = Date.now(); ending.some(c => chats.live(c)) && Date.now() - t0 < endWaitMs;) await new Promise(r => setTimeout(r, 150));
      if (mine()) ask();
    })().catch((err) => fail(`Could not start the cleanup: ${err.message}`));
    return { ok: true, started: true, clean: view(st.clean), ending };
  }

  /** One result, with what the server knows of the copy it is about. */
  function named(workerId, r) {
    const out = { id: str(r.id, 200), action: str(r.action, 20), ok: !!r.ok, freed: Number(r.freed) || 0, files: Number(r.files) || 0 };
    if (r.refused) { out.refused = str(r.refused, 40); out.error = str(r.error, 400); }
    if (Number(r.failed) > 0) { out.failed = Number(r.failed); out.errors = (Array.isArray(r.errors) ? r.errors : []).slice(0, 10).map(e => str(e, 400)); }
    const chat = out.id.startsWith('chat:') ? out.id.slice(5) : '';
    const v = chat ? chats.view(chat) : null;
    if (v && v.workerId === workerId) { const d = describeChat(chat) || {}; out.title = str(d.title || v.title, 200); out.project = v.project; }
    return out;
  }

  /**
   * A full report says what is on the PC: the server's records are made to
   * agree with it. This is what catches a cleanup whose answer never came
   * (the link dropped, the answer came after the wait was given up) and a
   * folder someone removed on the PC by hand: a chat that is over and has no
   * folder there any more is marked, and what was copied there for a project
   * whose jobs' copy is gone is forgotten. A partial report proves nothing
   * about what is missing, so it changes nothing.
   */
  function reconcile(workerId, report, since = '') {
    if (!report || report.partial || !Array.isArray(report.copies)) return;
    const ids = new Set(report.copies.map(c => String((c && c.id) || '')));
    // (`since`: a chat started after the scan was asked for is left alone.)
    if (chats.reconcileFolders) chats.reconcileFolders(workerId, new Set([...ids].filter(id => id.startsWith('chat:')).map(id => id.slice(5))), since);
    if (jobs.copiesOn && jobs.forgetCopy) {
      // (The record is per project: the jobs' copy and the folders of its copy chats.)
      const there = new Set(report.copies.filter(c => c && c.source === 'copy').map(c => String(c.project || '')));
      for (const project of jobs.copiesOn(workerId)) if (!there.has(project)) jobs.forgetCopy(workerId, project);
    }
  }

  // What each cleanup has already put on the records, by req. A removal is
  // settled ONCE: the PC reports it as it happens and again in its final
  // answer, and a chat started again in between has a folder once more.
  const settledBy = new Map();   // `${workerId}:${req}` -> Set of copy ids
  function settledOf(workerId, req) {
    const k = `${workerId}:${req}`;
    let s = settledBy.get(k);
    if (!s) {
      if (settledBy.size >= 50) settledBy.delete(settledBy.keys().next().value);
      settledBy.set(k, (s = new Set()));
    }
    return s;
  }

  /** After a cleanup: the server's own records agree with what is left on the PC. `done`: what was settled before. */
  function settle(workerId, all, done = null) {
    const l = last[workerId];
    const results = all.filter(r => r && r.ok && r.action === 'delete' && !(done && done.has(r.id)));
    for (const r of results) {
      if (done) done.add(r.id);
      const row = l && l.report && Array.isArray(l.report.copies) ? l.report.copies.find(c => c.id === r.id) : null;
      if (r.id.startsWith('chat:')) {
        const chat = r.id.slice(5);
        const v = chats.view(chat);
        // Its folder on the PC is gone: said on its record (a resume makes it again).
        if (v && v.workerId === workerId && chats.folderRemoved) chats.folderRemoved(chat, iso());
        // What was copied there for it is not there any more.
        if (row && row.source === 'copy' && jobs.forgetCopy) jobs.forgetCopy(workerId, row.project || (v && v.project) || '');
      } else if (r.id.startsWith('jobs:') && jobs.forgetCopy) {
        jobs.forgetCopy(workerId, r.id.slice(5));
      }
    }
    // The report no longer lists what went.
    if (l && l.report && Array.isArray(l.report.copies)) {
      const gone = new Set(results.filter(r => r.ok && r.action === 'delete').map(r => r.id));
      if (gone.size) { l.report = { ...l.report, copies: l.report.copies.filter(c => !gone.has(c.id)) }; save(); }
    }
  }

  /** A message from the PC. */
  function onMessage(w, m) {
    const st = of(w.id);
    const req = str(m.req, 40);
    if (m.type === 'storage.report') {
      if (!st.scan || st.scan.req !== req) return;
      clearTimeout(st.scan.timer);
      const report = m.report && typeof m.report === 'object' ? m.report : null;
      if (report) { last[w.id] = { report, at: iso() }; save(); reconcile(w.id, report, st.scan.startedAt || ''); }
      st.scan = { ...st.scan, timer: null, state: report ? 'done' : 'failed', endedAt: iso(), error: report ? '' : 'The PC sent no report.' };
      tell(w.id);
    } else if (m.type === 'storage.busy') {
      const x = m.asked === 'storage.clean' ? st.clean : st.scan;
      if (!x || x.req !== req || x.state !== 'running') return;
      clearTimeout(x.timer);
      x.timer = null; x.state = 'failed'; x.endedAt = iso(); x.error = 'The PC is busy with another scan or cleanup. Try again in a moment.';
      tell(w.id);
    } else if (m.type === 'storage.progress') {
      if (!m.result) return;
      const one = named(w.id, m.result);
      // What went, went: the records follow at once, whichever cleanup it
      // belongs to (one that was given up, or replaced, still removes).
      settle(w.id, [one], settledOf(w.id, req));
      if (!st.clean || st.clean.req !== req || st.clean.state !== 'running') return;
      st.clean.results.push(one);
      st.clean.freed += Number(m.result.freed) || 0;
      // The PC is at work: the wait for its answer starts again.
      clearTimeout(st.clean.timer);
      st.clean.timer = setTimeout(() => giveUp(w.id, 'clean', req), answerMs);
      st.clean.timer.unref?.();
      tell(w.id);
    } else if (m.type === 'storage.cleaned') {
      // The answer of a cleanup that is no longer the one waited for (given
      // up, or the PC was away when it ended): its removals still count.
      if (!st.clean || st.clean.req !== req || st.clean.state !== 'running') {
        settle(w.id, (Array.isArray(m.results) ? m.results : []).map(r => named(w.id, r)), settledOf(w.id, req));
        settledBy.delete(`${w.id}:${req}`);
        if (!(st.scan && st.scan.state === 'running') && !(st.clean && st.clean.state === 'running')) scan(w.id);
        return;
      }
      clearTimeout(st.clean.timer);
      const results = (Array.isArray(m.results) ? m.results : []).map(r => named(w.id, r));
      settle(w.id, results, settledOf(w.id, req));
      settledBy.delete(`${w.id}:${req}`);
      st.clean = { ...st.clean, timer: null, state: 'done', endedAt: iso(), results, freed: Number(m.freed) || results.reduce((s, r) => s + r.freed, 0), ...(m.disk && typeof m.disk === 'object' ? { disk: { free: Number(m.disk.free) || 0, total: Number(m.disk.total) || 0 } } : {}) };
      tell(w.id);
      // What is there now: a fresh report follows by itself.
      scan(w.id);
    }
  }

  /** The PC's link dropped: what was under way there is over. */
  function onDrop(workerId) {
    const st = work.get(workerId);
    if (!st) return;
    for (const k of ['scan', 'clean']) {
      const x = st[k];
      if (!x || x.state !== 'running') continue;
      clearTimeout(x.timer);
      x.timer = null; x.state = 'failed'; x.endedAt = iso(); x.error = 'The PC went offline.';
      // A cleanup cut off: what it removed before, or goes on removing, is
      // learned from a report as soon as the PC is back (onBack).
      if (k === 'clean') st.recheck = true;
    }
    tell(workerId);
  }

  /** The PC is online again: after a cleanup that was cut off, ask what is there now. */
  function onBack(workerId) {
    const st = work.get(workerId);
    if (!st || !st.recheck) return;
    st.recheck = false;
    scan(workerId);
  }

  function dispose() { for (const st of work.values()) for (const k of ['scan', 'clean']) if (st[k]) clearTimeout(st[k].timer); }

  return { scan, clean, status, onMessage, onDrop, onBack, dispose, forget: (workerId) => { delete last[workerId]; work.delete(workerId); save(); } };
}
