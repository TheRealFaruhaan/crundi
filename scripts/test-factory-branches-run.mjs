#!/usr/bin/env node
/**
 * test-factory-branches-run.mjs — managers and branches in the runner
 * (docs/factory-branches.md): the design's example run end to end, with the
 * process killed at every kind of point, and what an old journal does.
 *
 * The example (scripts/factory-fixtures.mjs, branched()): the Director sends
 * Mobile and Web out; the Mobile lead sends Backend (API and Data) and UI;
 * Backend returns first, the lead wakes at once and sends it out again (Sync)
 * while UI still works; UI returns; Backend's second round returns; the lead
 * finishes to the Director; Web returns; the Director finishes.
 *
 * Covers:
 *   - that run, uninterrupted: the order of it, who is woken with what, and
 *     the live run equal to a replay of its journal at every single event;
 *   - the process dying (halt: nothing more is written) at each point, a new
 *     runner on the same folder, recover, and the run going on to the same
 *     end: the same handoffs by the same people, every return delivered once,
 *     and again live equal to replay at every event:
 *       a branch going out · a return in flight · a manager mid-turn ·
 *       Backend's second round starting · the Mobile lead's Finish ·
 *       the Director's Finish · during a pause · during a resume;
 *   - a pause holding the whole run: a return that arrives meanwhile is kept
 *     and delivered once on resume;
 *   - each branch in its own workspace, merged into its manager's when it
 *     returns; a merge conflict told to the manager with the return; a
 *     waiting manager sending another branch out;
 *   - a worker PC dropping under a manager: only its branch is held, the
 *     others go on, and it carries on when the PC is back;
 *   - the routes: a manager messages only its own department, an escalation
 *     and a permission request go to the nearest manager and then up;
 *   - a journal from before branches (version 1, written by that code:
 *     scripts/fixtures/factory-journal-v1.json) folding to the same run at
 *     every event, and a version 1 run killed mid-way finishing as it would
 *     have.
 * No Claude and no real waits: scripted people, gates instead of time.
 *
 * Run: node scripts/test-factory-branches-run.mjs
 */

import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

// A file's text with Windows line endings made plain (git on Windows checks files out with CRLF).
const text = (f) => readFileSync(f, 'utf-8').replace(/\r\n/g, '\n');
const base = mkdtempSync(join(tmpdir(), 'factory-branches-'));
process.env.DATA_DIR = join(base, 'data');
process.env.FACTORY_WORKTREES_DIR = join(base, 'worktrees');
const { createFactoryRunner } = await import('../src/factory-runner.js');
const J = await import('../src/factory-journal.js');
const Store = await import('../src/factory-store.js');
const { standard, branched, finishOnward, fakeTeam } = await import('./factory-fixtures.mjs');

let failed = 0;
const ok = (c, l) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l); if (!c) failed++; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
// A halted runner's work in flight ends with this error: that is the point.
process.on('unhandledRejection', (e) => { if (!/factory runner halted/.test(String(e && e.message))) { console.error(e); process.exit(1); } });
// Each scenario is its own server: its own data folder, so a restart in one finds only its own run.
const runsDir = (W) => join(W.data, 'factory-runs');
const events = (W) => readFileSync(join(runsDir(W), W.runId, 'events.jsonl'), 'utf-8').trim().split('\n').map(l => JSON.parse(l));
const stateOf = (W) => JSON.parse(readFileSync(join(runsDir(W), W.runId, 'run.json'), 'utf-8')).rec.state;
const sorted = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x));
const workIn = (msg) => (msg.match(/^Work in: (.+)$/m) || [])[1];
function repo(name) {
  const dir = join(base, 'projects', name);
  mkdirSync(dir, { recursive: true });
  const g = (a) => execFileSync('git', a, { cwd: dir });
  g(['init', '-q', '-b', 'dev']); writeFileSync(join(dir, 'a.txt'), 'a\n');
  g(['-c', 'user.name=t', '-c', 'user.email=t@t', 'add', '.']); g(['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'i']);
  return dir;
}

// ─── A scripted world ───
//
// Everyone decides from what their step message says, never from memory, so
// a team started again after a kill carries on where the journal stands.
// The workers wait at gates the test opens, which fixes the order of the run.

const branchStates = (msg) => Object.fromEntries([...msg.matchAll(/^ {4}"([^"]+)": (not sent yet|out now|back)/gm)].map(m => [m[1], m[2]]));
const cameBack = (msg) => (msg.match(/Your branch "([^"]+)" has come back \(round (\d+)\)/) || []).slice(1);
const moreWaiting = (msg) => /more returns? waits? for you/.test(msg);

/**
 * The example, with three notes that are in flight at different moments: the
 * Director's for the Mobile lead (with the branch going out), the UI
 * reviewer's for the Mobile lead (with UI's return) and the Web reviewer's
 * for the Director (with Web's return).
 */
function example() {
  const f = branched();
  f.edges.push(
    { id: 'nLead', kind: 'note', source: 'dir', target: 'lead', noteLabel: 'For the lead' },
    { id: 'nUir', kind: 'note', source: 'uir', target: 'lead', noteLabel: 'From the UI reviewer' },
    { id: 'nWr', kind: 'note', source: 'wr', target: 'dir', noteLabel: 'From the Web reviewer' },
  );
  return f;
}
const NOTES = [['lead', 'NOTE-DIRECTOR-TO-LEAD'], ['lead', 'NOTE-UIR-TO-LEAD'], ['manager', 'NOTE-WR-TO-DIRECTOR']];

function brains(W, epoch) {
  const alive = () => W.epoch === epoch;
  const worker = (key, extra = {}) => async (msg) => {
    if (!msg.includes('call factory_handoff')) return null;
    await W.gate(key);
    if (!alive()) return null;
    writeFileSync(join(workIn(msg), key + '.txt'), key + '\n');
    return { payload: { summary: key + ' done', ...extra } };
  };
  return {
    manager: async (msg) => {
      if (!msg.includes('call factory_handoff')) return null;   // the recovery overview, a permission request
      const s = branchStates(msg);
      const [b, round] = cameBack(msg);
      await W.gate('dir:' + (b ? b + round : 'start'));
      if (!alive()) return null;
      if (s.Mobile === 'not sent yet' && s.Web === 'not sent yet') return { payload: { summary: 'Two tracks', send: [{ branch: 'Mobile', message: 'Build the app' }, { branch: 'Web', message: 'Build the site' }], notes: { nLead: NOTES[0][1] } } };
      if (Object.values(s).includes('out now') || moreWaiting(msg)) return { payload: { summary: 'Noted ' + cameBack(msg).join(' ') } };
      return { payload: { summary: 'Shipped', finish: true } };
    },
    lead: async (msg, session) => {
      if (!msg.includes('call factory_handoff')) return null;
      const s = branchStates(msg);
      const [b, round] = cameBack(msg);
      await W.gate('lead:' + (b ? b + round : 'start'));
      if (!alive() || !session.alive) return null;   // a chat that ended meanwhile (its PC went away) says nothing
      if (s.Backend === 'not sent yet' && s.UI === 'not sent yet') return { payload: { summary: 'Split', send: [{ branch: 'Backend', message: 'API and data' }, { branch: 'UI', message: 'Screens' }], answers: { dParts: ['api', 'data'] } } };
      if (b === 'Backend' && round === '1') return { payload: { summary: 'Backend again', send: [{ branch: 'Backend', message: 'Now sync' }], answers: { dParts: ['sync'] } } };
      if (Object.values(s).includes('out now') || moreWaiting(msg)) return { payload: { summary: 'Noted ' + b + ' ' + round } };
      return { payload: { summary: 'Mobile is done', finish: true } };
    },
    api: worker('api'), data: worker('data'), sync: worker('sync'), uia: worker('uia'), uir: worker('uir', { notes: { nUir: NOTES[1][1] } }), wa: worker('wa'),
    wr: worker('wr', { answers: { dOk: 'yes' }, notes: { nWr: NOTES[2][1] } }),
  };
}

const LEAD_GATES = ['lead:start', 'lead:Backend1', 'lead:UI1', 'lead:Backend2', 'dir:start', 'dir:Mobile1', 'dir:Web1'];

function world(name, { factory = example, open = LEAD_GATES, people = brains, workers = null } = {}) {
  const W = {
    name, dir: repo(name), data: join(base, 'data-' + name), factory, people, workers, epoch: 0, runId: '', r: null, team: null,
    opened: new Set(open), waiting: [], told: [], live: [], haltAfter: null, halted: false,
  };
  W.gate = (key) => new Promise(res => { if (W.opened.has(key)) res(); else W.waiting.push({ key, res }); });
  W.release = (...keys) => { for (const k of keys) { W.opened.add(k); for (const w of W.waiting.filter(x => x.key === k)) w.res(); W.waiting = W.waiting.filter(x => x.key !== k); } };
  return W;
}

/** A runner (the first, or the next one after a kill) with a fresh team on the same folder. */
function boot(W) {
  const epoch = ++W.epoch;
  W.halted = false;
  const team = fakeTeam(W.people(W, epoch));
  const realSend = team.agents.send;
  // A dead process sends nothing: what its code still does in memory after the halt reaches nobody.
  team.agents.send = (id, text) => { if (W.halted || W.epoch !== epoch) return { ok: true }; const s = team.sessions.get(id); if (s) W.told.push({ who: s.employeeId, text }); return realSend(id, text); };
  const r = createFactoryRunner({
    dataDir: W.data, agents: team.agents, getProject: () => ({ path: W.dir }), getFactory: () => ({ factory: W.factory() }),
    settleMs: 10_000, permissionBatchMs: 20, ...(W.workers ? { workersApi: W.workers.api } : {}),
    onCommit: (id, ev, rec) => {
      W.live.push(sorted(rec));
      W.rec = rec;
      if (W.haltAfter && W.haltAfter(ev)) { W.haltAfter = null; kill(W); }
    },
  });
  team.setRunner({ handoff: async (id, p) => { if (W.epoch !== epoch || W.halted) return { ok: false, error: 'dead' }; try { return await r.handoff(id, p); } catch (e) { return { ok: false, error: e.message }; } } });
  W.r = r; W.team = team;
  return r;
}

/** The process dies now: nothing more is journaled, and its people are gone. */
function kill(W) { W.halted = true; W.r.halt(); }

async function until(W, fn, ms = 60000) { // 60 s: a busy Windows CI runner took longer than 20 s (1.21.8, 1.21.9)
  const end = Date.now() + ms;
  while (Date.now() < end) { if (W.halted) return null; const v = await fn(); if (v) return v; await sleep(8); }
  return null;
}
// While driving, the run as the runner has it (no disk read per look); the checks below read the disk.
const handoffs = (W) => ((W.rec && W.rec.state) || stateOf(W)).history.filter(h => h.type === 'handoff');
const by = (W, who) => handoffs(W).filter(h => h.by === who).map(h => h.summary);
const status = (W) => W.r.getRun(W.runId)?.status;

/**
 * The example's order, by opening the workers' gates one stage at a time.
 * Safe to run again from the top after a restart: gates stay open and each
 * stage only waits for what the journal does not show yet.
 */
async function drive(W, { upTo = 9 } = {}) {
  const started = (...who) => who.every(x => W.team.of(x).some(s => s.msgs.length));
  // Both of the lead's branches are out and their people at work.
  if (upTo >= 1) await until(W, () => by(W, 'lead').length >= 1 && (by(W, 'api').length || started('api')) && (by(W, 'data').length || started('data')) && (by(W, 'uia').length || started('uia')) && (by(W, 'wa').length || started('wa')));
  if (W.halted) return;
  if (upTo >= 2) { W.release('api', 'data'); await until(W, () => by(W, 'lead').length >= 2 && (by(W, 'sync').length || started('sync'))); }   // Backend back, sent out again
  if (W.halted) return;
  if (upTo >= 3) { W.release('uia', 'uir'); await until(W, () => by(W, 'lead').length >= 3); }    // UI back
  if (W.halted) return;
  if (upTo >= 4) { W.release('sync'); await until(W, () => by(W, 'manager').length >= 2); }       // Backend round 2 back, the lead finished, the Director noted it
  if (W.halted) return;
  if (upTo >= 5) { W.release('wa', 'wr'); await until(W, () => status(W) === 'finishing'); }      // Web back, the Director finished
  if (upTo >= 5 && !W.halted) await sleep(60);   // the result card
}

/** A new process on the same folder: the run is found crashed, and recovered. */
async function restart(W, label) {
  W.rec = null;
  boot(W);
  W.r.load();
  const found = W.r.getRun(W.runId);
  const rec = found && found.status === 'crashed' ? await W.r.recover(W.runId, { note: 'Carry on' }) : { ok: false, error: `the run was ${found && found.status}` };
  ok(rec.ok, `${label}: found crashed after the restart and recovered` + (rec.ok ? '' : ': ' + rec.error));
}

/** What a finished example run must look like, whatever happened on the way. */
function signature(W) {
  const s = stateOf(W);
  const h = s.history.filter(x => x.type === 'handoff');
  const people = {};
  for (const x of h) (people[x.by] = people[x.by] || []).push(x.summary + (x.send ? ' >' + x.send.join('+') : '') + (x.finish ? ' !' : ''));
  return sorted({ people, rounds: s.branchRounds, status: s.status, outcome: s.outcome, tokens: s.tokens.map(t => t.status), returns: s.returns || null,
    out: s.history.filter(x => x.type === 'branch-out').map(x => x.nodeId + '/' + x.branch + '#' + x.round).sort(),
    back: s.history.filter(x => x.type === 'branch-back').map(x => x.nodeId + '/' + x.branch + '#' + x.round).sort() });
}

/** The live run after each event, as the runner had it, against a fold of the journal up to that event. */
function replayEqualsLive(W, label) {
  const evs = events(W);
  let rec = null, bad = -1;
  for (let i = 0; i < evs.length && bad < 0; i++) { rec = J.reduce(rec, evs[i]); if (sorted(rec) !== W.live[i]) bad = i; }
  ok(evs.length === W.live.length && bad < 0, `${label}: the live run equals a replay of its journal at every event (${evs.length} events)` + (bad < 0 ? '' : `: differs at event ${bad} (${evs[bad].type})`));
  ok(sorted(J.replay(evs).state) === sorted(stateOf(W)), `${label}: and the whole journal replays to the run on disk`);
}

/** Every note reached the one it was for: once, or again only as part of a step a kill interrupted. */
function notesDelivered(W, label, notes = NOTES) {
  const missing = [], twice = [];
  for (const [who, text] of notes) {
    const got = W.told.filter(t => t.who === who && t.text.includes(text));
    if (!got.length) missing.push(text);
    if (got.filter(t => !t.text.startsWith('[Factory] You were interrupted')).length > 1) twice.push(text);
  }
  ok(!missing.length && !twice.length, `${label}: every note in flight arrived, none twice` + (missing.length ? ` (lost: ${missing.join(', ')})` : '') + (twice.length ? ` (twice: ${twice.join(', ')})` : ''));
}

/** Each return reached its manager once: one wake per return, plus only the re-telling of a step a kill interrupted. */
function deliveredOnce(W, label) {
  const wakes = W.told.filter(t => /Your branch "[^"]+" has come back/.test(t.text));
  const fresh = wakes.filter(t => !t.text.startsWith('[Factory] You were interrupted'));
  const keys = fresh.map(t => t.who + ':' + cameBack(t.text).join('#'));
  const backs = stateOf(W).history.filter(x => x.type === 'branch-back').length;
  // A return whose wake the dying process never sent is told once by the next one (as an interrupted step).
  const retold = wakes.filter(t => t.text.startsWith('[Factory] You were interrupted')).map(t => t.who + ':' + cameBack(t.text).join('#'));
  const all = new Set([...keys, ...retold]);
  ok(new Set(keys).size === keys.length && all.size === backs, `${label}: every return was delivered, each once (${backs} returns)` + (all.size === backs ? '' : ` got ${[...all].join(' ')}`));
}

// ─── Stored as written: what the save and import routes do ───
{
  const made = Store.createFactory({ definition: branched() });
  const f = made.factory;
  ok(made.ok && made.validation.ok && f.nodes.find(x => x.id === 'lead').branches.length === 2 && f.nodes.find(x => x.id === 'lead').employeeId === 'lead' && f.roster.find(x => x.id === 'lead').role === 'manager' && f.roster.find(x => x.id === 'lead').department === 'Mobile',
    'store: the example written as text is laid out, saved with its managers and branches, and valid');
  const saved = Store.saveFactory(f.id, { ...f, name: 'Branched 2' }, { baseVersion: f.version });
  const back = Store.getFactory(f.id);
  ok(saved.ok && saved.validation.ok && back && (back.factory || back).nodes.find(x => x.id === 'dir').branches.map(b => b.name).join() === 'Mobile,Web', 'store: saved again and read back, the branches are still there');
  const exp = Store.exportFactory(f.id);
  const imp = Store.importFactory(JSON.stringify(exp.data));
  ok(exp.ok && imp.ok && imp.validation.ok && imp.factory.roster.find(x => x.id === 'lead').role === 'manager' && imp.factory.nodes.find(x => x.id === 'lead').branches.length === 2, 'store: exported and imported, it is the same factory');
  // F33: an app from before branches sends the factory back without what it does not know. Refused, nothing changed.
  const oldEditor = (def) => ({ ...def,   // what the model before branches kept of a factory
    roster: def.roster.map(({ role: _r, department: _d, ...p }) => p),
    nodes: def.nodes.map(n => { if (n.type !== 'manager') return n; const { employeeId: _e, branches: _b, ...rest } = n; return rest; }) });
  const now = Store.getFactory(f.id); const cur = now.factory || now;
  const stale = Store.saveFactory(f.id, oldEditor(cur), { baseVersion: cur.version });
  const after = Store.getFactory(f.id); const kept = after.factory || after;
  ok(!stale.ok && stale.needsBranches && /uses managers and branches/.test(stale.error) && /would remove the branches "Mobile", "Web"/.test(stale.error) && /update the app/.test(stale.error) && /nothing was changed/.test(stale.error) && !/this app cannot/.test(stale.error), 'store: a save from an app that does not know branches is refused, in plain words');
  ok(kept.version === cur.version && kept.nodes.find(x => x.id === 'lead').branches.length === 2 && kept.nodes.find(x => x.id === 'lead').employeeId === 'lead' && kept.roster.find(x => x.id === 'lead').role === 'manager', 'store: and the stored factory is untouched');
  const onlyRole = { ...cur, roster: cur.roster.map(({ role: _r, department: _d, ...p }) => p) };
  ok(Store.saveFactory(f.id, { ...onlyRole, nodes: cur.nodes.map(n => (n.id === 'lead' ? { id: n.id, type: 'manager', label: n.label, position: n.position, branches: n.branches } : n)) }, { baseVersion: cur.version }).ok === false, 'store: a manager\'s node losing its person is refused too');
  // Today's editor removing a branch takes its connections with it; making a manager an employee again changes the node: both are real edits.
  const noWeb = { ...cur, nodes: cur.nodes.filter(n => !['wa', 'wr', 'dOk'].includes(n.id)).map(n => (n.id === 'dir' ? { ...n, branches: n.branches.filter(b => b.id !== 'web') } : n)), edges: cur.edges.filter(e => !['eWeb', 'eWebRev', 'eWebOk', 'eWebNo', 'eWebBack'].includes(e.id)), roster: cur.roster.filter(x => !['wa', 'wr'].includes(x.id)) };
  const real = Store.saveFactory(f.id, noWeb, { baseVersion: cur.version });
  ok(real.ok && real.validation.ok && real.factory.nodes.find(x => x.id === 'dir').branches.length === 1, 'store: removing a branch with its steps in today\'s editor is saved');
  const old = Store.createFactory({ definition: standard() });
  ok(Store.saveFactory(old.factory.id, oldEditor(old.factory), { baseVersion: old.factory.version }).ok, 'store: an older app still saves a factory without managers as before');
  ok(old.ok && old.validation.ok && old.factory.nodes.every(x => !('branches' in x)) && old.factory.roster.every(x => !('role' in x)), 'store: a factory without managers is stored without any of it');
}

// ─── The example, uninterrupted ───
let golden = '';
{
  const W = world('golden');
  boot(W);
  const st = await W.r.startRun({ project: 'golden', factoryId: 'x', task: 'Ship the product' });
  ok(st.ok, 'example: the run starts' + (st.ok ? '' : ': ' + st.error));
  W.runId = st.run.id;
  await drive(W, { upTo: 1 });
  const run1 = W.r.getRun(W.runId);
  ok(run1.branches.length === 2 && run1.branches.find(b => b.rosterId === 'manager').list.every(b => b.out && b.round === 1) && run1.branches.find(b => b.rosterId === 'lead').status === 'idle',
    'example: the run view shows both managers, their branches out on round 1, the lead waiting');
  ok(run1.tokens.some(t => t.status === 'idle' && t.employeeId === 'manager') && run1.tokens.some(t => t.branch && t.branch.id === 'backend' && t.branch.home === 'lead'), 'example: a waiting manager is "idle"; a step says which branch it is in');
  ok(['api', 'data', 'uia', 'wa'].every(x => W.team.of(x)[0].msgs.length === 1 && !W.team.of(x)[0].results.length), 'example: API, Data, UI and Web all work at the same time');
  await drive(W, { upTo: 2 });
  const leadMsgs = W.team.of('lead')[0].msgs;
  ok(/Your branch "Backend" has come back \(round 1\)/.test(leadMsgs[1]) && /"UI": out now \(round 1\)/.test(leadMsgs[1]), 'example: Backend returns first and the lead is woken at once, UI still out');
  ok(W.team.of('sync')[0] && !W.team.of('uia')[0].results.length, 'example: the lead sends Backend out for round 2 while UI is still working');
  await drive(W, { upTo: 3 });
  ok(/Your branch "UI" has come back \(round 1\)/.test(leadMsgs[2]) && /"Backend": out now \(round 2\)/.test(leadMsgs[2]), 'example: UI returns; Backend is out on round 2');
  await drive(W, { upTo: 4 });
  ok(/Your branch "Backend" has come back \(round 2\)/.test(leadMsgs[3]) && W.team.of('lead')[0].results.at(-1).ok && /goes to Director/.test(W.team.of('lead')[0].results.at(-1).message), 'example: Backend round 2 returns and the lead finishes to the Director');
  const dirMsgs = W.team.of('manager')[0].msgs;
  ok(/Your branch "Mobile" has come back \(round 1\)/.test(dirMsgs[1]) && /Mobile is done/.test(dirMsgs[1]) && status(W) === 'running', 'example: the lead\'s Finish wakes the Director; the run goes on (Web is out)');
  await drive(W);
  ok(status(W) === 'finishing' && stateOf(W).outcome.summary === 'Shipped', 'example: Web returns and the Director\'s Finish ends the run');
  ok(by(W, 'lead').join('|') === 'Split|Backend again|Noted UI 1|Mobile is done' && by(W, 'manager').join('|') === 'Two tracks|Noted Mobile 1|Shipped', 'example: each manager handed off exactly as the design tells it');
  for (const f of ['api', 'data', 'sync', 'uia', 'uir', 'wa', 'wr']) if (!readFileSync(join(W.r.getRun(W.runId).worktree, f + '.txt'), 'utf-8')) ok(false, 'example: work of ' + f);
  ok(true, 'example: everyone\'s work is in the run\'s worktree');
  replayEqualsLive(W, 'example');
  deliveredOnce(W, 'example');
  notesDelivered(W, 'example');
  ok(/Notes left for you:[\s\S]*NOTE-DIRECTOR-TO-LEAD/.test(leadMsgs[0]) && /NOTE-UIR-TO-LEAD/.test(leadMsgs[2]) && /NOTE-WR-TO-DIRECTOR/.test(W.team.of('manager')[0].msgs[2]), 'example: each note comes with the step or the return it belongs to');
  ok(events(W)[0].v === J.JOURNAL_VERSION && J.JOURNAL_VERSION === 2, 'example: its journal is version 2');
  golden = signature(W);
  W.r.dispose();
}

// ─── The process dies at each point; a new one recovers and the run ends the same ───
const POINTS = [
  ['a branch going out', {
    haltAfter: (ev) => ev.type === 'handoff' && ev.by === 'manager' && !!ev.payload.send,
    // Nobody had been told yet: after the restart each branch starts with what the Director sent it out with.
    after: async (W) => {
      await until(W, () => W.team.of('lead')[0]?.msgs.length && W.team.of('wa')[0]?.msgs.length);
      const lead = W.team.of('lead')[0].msgs[0], wa = W.team.of('wa')[0].msgs[0];
      ok(/You were interrupted/.test(lead) && /Build the app/.test(lead) && /From Director/.test(lead) && /NOTE-DIRECTOR-TO-LEAD/.test(lead) && /Build the site/.test(wa), 'kill at a branch going out: the branches start with the message and the note they were sent out with, though neither was ever delivered');
    },
  }],
  ['a return in flight', { haltAfter: (ev) => ev.type === 'handoff' && ev.by === 'data' }],
  ['a manager mid-turn', { closed: ['lead:Backend1'], killWhen: (W) => W.told.some(t => t.who === 'lead' && /"Backend" has come back \(round 1\)/.test(t.text)) }],
  ['Backend\'s second round starting', { haltAfter: (ev) => ev.type === 'handoff' && ev.by === 'lead' && ev.payload.summary === 'Backend again' }],
  ['UI\'s return with a note for the lead', { haltAfter: (ev) => ev.type === 'handoff' && ev.by === 'uir' }],
  ['Web\'s return with a note for the Director', { haltAfter: (ev) => ev.type === 'handoff' && ev.by === 'wr' }],
  ['the Mobile lead\'s Finish', { haltAfter: (ev) => ev.type === 'handoff' && ev.by === 'lead' && !!ev.payload.finish }],
  ['the Director\'s Finish', { haltAfter: (ev) => ev.type === 'handoff' && ev.by === 'manager' && !!ev.payload.finish }],
];
async function killAt(label, p, name) {
  const W = world(name, { open: LEAD_GATES.filter(g => !(p.closed || []).includes(g)) });
  boot(W);
  const st = await W.r.startRun({ project: name, factoryId: 'x', task: 'Ship the product' });
  W.runId = st.run.id;
  if (p.haltAfter) W.haltAfter = p.haltAfter;
  if (p.killWhen) { drive(W); await until(W, () => p.killWhen(W)); await sleep(30); kill(W); }
  else await drive(W);
  const atDeath = events(W).length;
  ok(W.halted, `kill at ${label}: the process died there (${atDeath} events written)`);
  await sleep(30);
  ok(events(W).length === atDeath, `kill at ${label}: nothing more was written after it`);
  W.release(...(p.closed || []));
  await restart(W, `kill at ${label}`);
  if (p.after) await p.after(W);
  await drive(W);
  ok(status(W) === 'finishing' && signature(W) === golden, `kill at ${label}: the run ends exactly as the uninterrupted one` + (signature(W) === golden ? '' : '\n   got ' + signature(W) + '\n  want ' + golden));
  replayEqualsLive(W, `kill at ${label}`);
  deliveredOnce(W, `kill at ${label}`);
  notesDelivered(W, `kill at ${label}`);
  W.r.dispose();
}

// ─── A pause holds the whole run; a return arriving meanwhile is delivered once on resume ───
async function pauseThen(variant, name) {
  const W = world(name);
  boot(W);
  const st = await W.r.startRun({ project: name, factoryId: 'x', task: 'Ship the product' });
  W.runId = st.run.id;
  await drive(W, { upTo: 1 });
  const p = await W.r.pause(W.runId);
  ok(p.ok && status(W) === 'paused', `pause (${variant}): the run is paused with every branch out`);
  W.release('api', 'data', 'uia');
  await until(W, () => handoffs(W).some(h => h.by === 'data') && handoffs(W).some(h => h.by === 'uia'));
  await sleep(40);
  ok(status(W) === 'paused' && !W.told.some(t => /has come back/.test(t.text)) && !W.team.of('uir')[0], `pause (${variant}): Backend's return and UI's next step are held, nobody is started`);
  ok(stateOf(W).tokens.find(t => t.nodeId === 'lead').woke?.branch === 'backend', `pause (${variant}): the return is in the journaled run, waiting`);
  if (variant === 'kill during the pause') { kill(W); await restart(W, 'pause (kill during the pause)'); ok(status(W) === 'paused' && !W.told.some(t => /has come back/.test(t.text)), 'pause (kill during the pause): recovered, it is still paused and still holding'); }
  if (variant === 'kill during the resume') {
    W.haltAfter = (ev) => ev.type === 'resume';
    await W.r.resume(W.runId).catch(() => {});
    ok(W.halted && !W.told.some(t => /has come back/.test(t.text)), 'pause (kill during the resume): the process died as the resume was written, before anyone was told');
    await restart(W, 'pause (kill during the resume)');
  } else {
    const res = await W.r.resume(W.runId);
    ok(res.ok, `pause (${variant}): resumed` + (res.ok ? '' : ': ' + res.error));
  }
  await drive(W);
  ok(status(W) === 'finishing' && signature(W) === golden, `pause (${variant}): the run ends exactly as the uninterrupted one` + (signature(W) === golden ? '' : '\n   got ' + signature(W) + '\n  want ' + golden));
  replayEqualsLive(W, `pause (${variant})`);
  deliveredOnce(W, `pause (${variant})`);
  notesDelivered(W, `pause (${variant})`);
  W.r.dispose();
}

// ─── Routes: messages, permission requests, escalations ───
async function routes() {
  const W = world('routes');
  boot(W);
  const st = await W.r.startRun({ project: 'routes', factoryId: 'x', task: 'Ship the product' });
  W.runId = st.run.id;
  await drive(W, { upTo: 1 });
  const chat = (who) => W.team.of(who)[0];
  await until(W, () => chat('api') && chat('wa') && chat('uia'));
  // Messages.
  let m = await W.r.messageFromManager(chat('lead').id, 'API agent', 'Use schema v2');
  ok(m.ok && /A message from Mobile lead while you work on "API agent"/.test(chat('api').msgs.at(-1)) && /Use schema v2/.test(chat('api').msgs.at(-1)), 'message: a manager reaches someone in its own department');
  m = await W.r.messageFromManager(chat('lead').id, 'Web agent', 'Hello');
  ok(!m.ok && /Web agent is not in your department \("Mobile"\)/.test(m.error) && /You can message: .*API agent/.test(m.error) && /tell Director|tell the Director/i.test(m.error) && chat('wa').msgs.length === 1, 'message: outside its department it is refused, with the reason and who it can reach');
  m = await W.r.messageFromManager(chat('manager').id, 'API agent', 'From the top');
  ok(m.ok && /A message from the Director/.test(chat('api').msgs.at(-1)), 'message: the Director reaches anyone, a nested department included');
  m = await W.r.messageFromManager(chat('manager').id, 'Web agent', 'And you');
  ok(m.ok, 'message: and its own branch');
  // F31: a manager waiting for its branches can be told by the one above it.
  const leadBefore = chat('lead').msgs.length;
  m = await W.r.messageFromManager(chat('manager').id, 'Mobile lead', 'Sync matters most');
  ok(m.ok && /waiting for its branches/.test(m.message) && chat('lead').msgs.length === leadBefore + 1 && /A message from the Director while you wait for your branches/.test(chat('lead').msgs.at(-1)) && /Sync matters most/.test(chat('lead').msgs.at(-1)) && /send another branch out/.test(chat('lead').msgs.at(-1)),
    'message: a manager that is waiting for its branches is told, and may act on it' + (m.ok ? '' : ': ' + m.error));
  ok(W.r.getRun(W.runId).tokens.find(t => t.employeeId === 'lead').status === 'idle' && events(W).some(e => e.type === 'manager-message' && e.employeeId === 'lead' && e.waiting), 'message: it goes on waiting, and the message is journaled');
  m = await W.r.messageFromManager(chat('lead').id, 'UI reviewer', 'Be strict');
  ok(!m.ok && /between steps/.test(m.error) && !/factory_delegate/.test(m.error) && !/when you next send their branch out\./.test(m.error), 'message: someone between steps in a branch that is out: the advice fits (no factory_delegate for a manager)');
  m = await W.r.messageFromManager(chat('api').id, 'Data agent', 'psst');
  ok(!m.ok && /Only the Director or a manager/.test(m.error), 'message: an employee who manages nobody cannot');
  ok(events(W).some(e => e.type === 'manager-message' && e.by === 'lead' && e.employeeId === 'api'), 'message: a manager\'s message is journaled with who sent it');
  // Permission requests: to the nearest manager, then up.
  const leadN = chat('lead').msgs.length, dirN = chat('manager').msgs.length;
  const q1 = W.team.ask(chat('api').id, { toolName: 'Bash', input: { command: 'curl https://example.com/schema' } });
  await until(W, () => chat('lead').msgs.length > leadN);
  const batch = chat('lead').msgs.at(-1);
  ok(/Permission request/.test(batch) && /API agent wants to run `curl/.test(batch) && /pass it up to Director/.test(batch) && chat('manager').msgs.length === dirN, 'permission: a request goes to the nearest manager, not to the Director');
  const id1 = (batch.match(/- (p\d+) · /) || [])[1];
  let a = await W.r.answerPermissions(chat('api').id, [{ id: id1, allow: true }]);
  ok(!a.ok && /Only the Director or a manager/.test(a.error), 'permission: an employee cannot answer');
  a = await W.r.answerPermissions(chat('lead').id, [{ id: id1, allow: true, reason: 'needed' }]);
  ok(a.ok && chat('api').responses.find(x => x.requestId === q1)?.behavior === 'allow', 'permission: its manager allows it');
  const q2 = W.team.ask(chat('api').id, { toolName: 'Bash', input: { command: 'docker compose up' } });
  await until(W, () => /docker compose up/.test(chat('lead').msgs.at(-1)));
  const id2 = (chat('lead').msgs.at(-1).match(/- (p\d+) · /) || [])[1];
  a = await W.r.answerPermissions(chat('lead').id, [{ id: id2, escalate: true, reason: 'not mine to decide' }]);
  ok(a.ok && /passed up to Director/.test(a.message), 'permission: a manager passes one up');
  await until(W, () => /docker compose up/.test(chat('manager').msgs.at(-1) || ''));
  ok(/Mobile lead: not mine to decide/.test(chat('manager').msgs.at(-1)), 'permission: it reaches the Director, with the manager\'s word');
  a = await W.r.answerPermissions(chat('lead').id, [{ id: id2, allow: true }]);
  ok(!a.ok && /not sent to you/.test(a.error), 'permission: once passed up it is no longer the manager\'s to answer');
  a = await W.r.answerPermissions(chat('manager').id, [{ id: id2, allow: false, reason: 'no containers' }]);
  ok(a.ok && /The Director denied this: no containers/.test(chat('api').responses.find(x => x.requestId === q2)?.message || ''), 'permission: the Director decides it');
  const dirN2 = chat('manager').msgs.length;
  W.team.ask(chat('wa').id, { toolName: 'Bash', input: { command: 'curl https://example.com/site' } });
  await until(W, () => chat('manager').msgs.length > dirN2);
  ok(/Web agent wants to run `curl/.test(chat('manager').msgs.at(-1)), 'permission: someone in the Director\'s own branch asks the Director');
  a = await W.r.answerPermissions(chat('lead').id, [], { rules: [{ rule: 'Bash(curl:*)' }] });
  ok(!a.ok && /Standing rules and the policy are the Director's/.test(a.error), 'permission: standing rules stay with the Director');
  // Escalation: to the nearest manager.
  const leadN2 = chat('lead').msgs.length, dirN3 = chat('manager').msgs.length;
  const e = await W.r.handoff(chat('api').id, { escalate: 'The schema is missing' });
  ok(e.ok, 'escalate: accepted');
  await until(W, () => chat('lead').msgs.length > leadN2);
  ok(/Escalated to you: API agent escalated: The schema is missing/.test(chat('lead').msgs.at(-1)) && /Your branch "Backend" has come back/.test(chat('lead').msgs.at(-1)) && chat('manager').msgs.length === dirN3,
    'escalate: an employee\'s escalation wakes its own manager, not the Director');
  kill(W);
}

// ─── Workspaces: each branch its own, merged back on return; a conflict is told, not fatal ───
async function workspaces() {
  // UI and Web both write the same file, differently. A waiting Director starts Web on the person's word.
  const people = (W) => ({
    manager: async (msg) => {
      if (!msg.includes('call factory_handoff')) return null;
      const s = branchStates(msg);
      if (s.Mobile === 'not sent yet') return { payload: { summary: 'Mobile first', send: [{ branch: 'Mobile', message: 'Go' }] } };
      if (Object.values(s).includes('out now')) return { payload: { summary: 'Noted ' + cameBack(msg).join(' ') } };
      return { payload: { summary: 'Shipped with a conflict to settle', finish: true } };
    },
    lead: async (msg) => {
      if (!msg.includes('call factory_handoff')) return null;
      const s = branchStates(msg);
      if (s.UI === 'not sent yet') return { payload: { summary: 'UI only', send: ['UI'] } };
      return { payload: { summary: 'Mobile is done', finish: true } };
    },
    uia: async (msg) => { await W.gate('uia'); writeFileSync(join(workIn(msg), 'same.txt'), 'from ui\n'); return { payload: { summary: 'ui wrote same.txt' } }; },
    uir: async () => ({ payload: { summary: 'fine' } }),
    wa: async (msg) => { await W.gate('wa'); writeFileSync(join(workIn(msg), 'same.txt'), 'from web\n'); return { payload: { summary: 'web wrote same.txt' } }; },
    wr: async () => ({ payload: { summary: 'fine', answers: { dOk: 'yes' } } }),
  });
  const W = world('spaces', { people, factory: branched });
  boot(W);
  const st = await W.r.startRun({ project: 'spaces', factoryId: 'x', task: 'Ship the product' });
  W.runId = st.run.id;
  const chat = (who) => W.team.of(who)[0];
  await until(W, () => chat('uia') && chat('uia').msgs.length);
  const main = W.r.getRun(W.runId).worktree;
  ok(workIn(chat('uia').msgs[0]) !== main && workIn(chat('lead').msgs[0]) !== main && workIn(chat('uia').msgs[0]) !== workIn(chat('lead').msgs[0]), 'workspaces: the Mobile lead and its UI branch each work in their own folder, not the run\'s main one');
  // The Director is waiting for Mobile. The person asks for Web now: it may send it out without being woken.
  const more = await W.r.handoff(chat('manager').id, { summary: 'Web too, the person asked', send: [{ branch: 'Web', message: 'Start now' }] });
  ok(more.ok && /waiting for your branches/.test(more.message), 'workspaces: a waiting Director sends another branch out meanwhile' + (more.ok ? '' : ': ' + more.error));
  const again = await W.r.handoff(chat('manager').id, { summary: 'nothing' });
  ok(!again.ok && /already waiting/.test(again.error), 'workspaces: and is refused a handoff with nothing to send');
  await until(W, () => chat('wa') && chat('wa').msgs.length);
  ok(workIn(chat('wa').msgs[0]) !== main && workIn(chat('wa').msgs[0]) !== workIn(chat('uia').msgs[0]), 'workspaces: Web works in a third folder');
  W.release('uia');
  await until(W, () => by(W, 'lead').length >= 2);
  await until(W, () => by(W, 'manager').length >= 3);
  ok(text(join(main, 'same.txt')) === 'from ui\n', 'workspaces: UI\'s work came back through the Mobile lead into the run\'s main folder');
  W.release('wa');
  await until(W, () => status(W) === 'finishing');
  const told = chat('manager').msgs.find(m => /Your branch "Web" has come back/.test(m)) || '';
  const hist = stateOf(W).history;
  ok(hist.some(h => h.type === 'branch-merged' && h.name === 'UI' && h.nodeId === 'lead' && !h.escalated) && hist.some(h => h.type === 'branch-merged' && h.name === 'Web' && h.nodeId === 'dir' && h.escalated === true), 'workspaces: the run\'s history says whose work went into whose folder, and which merge did not fit');
  ok(/failed/.test(told) && /same\.txt|conflict/i.test(told) && /kept/.test(told), 'workspaces: Web\'s conflicting work is not lost and not fatal: the Director is told of the conflict with the return');
  ok(status(W) === 'finishing' && text(join(main, 'same.txt')) === 'from ui\n', 'workspaces: the run goes on; the main folder is left whole');
  replayEqualsLive(W, 'workspaces');
  W.r.dispose();
}

// ─── Nobody is blamed for a folder someone else is working in (F28) ───
async function strayFiles() {
  const W = world('stray', { open: LEAD_GATES.filter(g => g !== 'dir:Web1') });
  boot(W);
  const st = await W.r.startRun({ project: 'stray', factoryId: 'x', task: 'Ship the product' });
  W.runId = st.run.id;
  await drive(W, { upTo: 1 });
  const chat = (who) => W.team.of(who)[0];
  const main = W.r.getRun(W.runId).worktree;
  // Nobody works in the main folder (the Director waits): a file appearing there is a mistake of whoever hands off, as before.
  writeFileSync(join(main, 'STRAY.md'), 'oops\n');
  let h = await W.r.handoff(chat('data').id, { summary: 'data done' });
  ok(!h.ok && /You changed files in the run's main worktree/.test(h.error) && /STRAY\.md/.test(h.error), 'stray files: with nobody at work in the main folder, a file there still stops a branch handoff');
  rmSync(join(main, 'STRAY.md'));
  // Web returns: the Director is woken and is mid-turn, with a file of its own in the main folder.
  W.release('wa', 'wr');
  await until(W, () => W.told.some(t => t.who === 'manager' && /"Web" has come back/.test(t.text)));
  writeFileSync(join(main, 'DIRECTOR-NOTES.md'), 'my notes\n');
  h = await W.r.handoff(chat('data').id, { summary: 'data done' });
  ok(h.ok, 'stray files: the Director\'s own file in its folder, while it is at work there, does not stop a branch person\'s handoff' + (h.ok ? '' : ': ' + h.error));
  ok(text(join(main, 'DIRECTOR-NOTES.md')) === 'my notes\n', 'stray files: and the Director\'s file is left alone');
  kill(W);
}

// ─── A merge conflict at a Join inside a branch is told to the branch's manager (F30) ───
async function joinConflict() {
  const people = (W) => ({
    manager: async (msg) => {
      if (!msg.includes('call factory_handoff')) return null;
      const s = branchStates(msg);
      if (s.Mobile === 'not sent yet') return { payload: { summary: 'Mobile', send: ['Mobile'] } };
      return { payload: { summary: 'Shipped, one conflict to settle', finish: true } };
    },
    lead: async (msg) => {
      if (!msg.includes('call factory_handoff')) return null;
      const s = branchStates(msg);
      if (s.Backend === 'not sent yet') return { payload: { summary: 'Backend', send: ['Backend'], answers: { dParts: ['api', 'data'] } } };
      return { payload: { summary: 'Mobile is done', finish: true } };
    },
    api: async (msg) => { await W.gate('api'); writeFileSync(join(workIn(msg), 'same.txt'), 'from api\n'); return { payload: { summary: 'api wrote same.txt' } }; },
    data: async (msg) => { await W.gate('data'); writeFileSync(join(workIn(msg), 'same.txt'), 'from data\n'); return { payload: { summary: 'data wrote same.txt' } }; },
  });
  const W = world('joinc', { people, factory: branched });
  boot(W);
  const st = await W.r.startRun({ project: 'joinc', factoryId: 'x', task: 'Ship the product' });
  W.runId = st.run.id;
  const chat = (who) => W.team.of(who)[0];
  await until(W, () => chat('api')?.msgs.length && chat('data')?.msgs.length);
  W.release('api');
  await until(W, () => by(W, 'api').length);
  W.release('data');
  await until(W, () => status(W) === 'finishing');
  const told = chat('lead').msgs.find(m => /Your branch "Backend" has come back/.test(m)) || '';
  ok(/Merging the parallel branches back together failed/.test(told) && /kept/.test(told) && /git merge/.test(told), 'join conflict: the Mobile lead reads of the conflict with Backend\'s return, and where the unmerged work is kept');
  const run = W.r.getRun(W.runId);
  ok(status(W) === 'finishing' && !/No such token/.test(JSON.stringify(run)) && !events(W).some(e => /No such token/.test(JSON.stringify(e))), 'join conflict: nothing is dropped and no error is left on the run');
  ok(text(join(run.worktree, 'same.txt')) === 'from api\n', 'join conflict: what did merge is in the run\'s folder');
  replayEqualsLive(W, 'join conflict');
  W.r.dispose();
}

// ─── A worker PC that drops holds only its own branch ───
function fakeWorkers(list) {
  const online = new Map(list.map(w => [w.id, true]));
  const cbs = new Set();
  return {
    api: {
      chatEnd: () => null,
      resolve: (q) => { const k = String(q).toLowerCase(); const w = list.find(x => x.id.toLowerCase() === k || x.name.toLowerCase() === k); return w ? { id: w.id, name: w.name, online: !!online.get(w.id) } : null; },
      isOnline: (id) => !!online.get(id),
      onChange: (cb) => { cbs.add(cb); return () => cbs.delete(cb); },
      pullChat: async () => ({ ok: true }),
    },
    async set(id, on) { online.set(id, on); for (const cb of cbs) cb(id, on); await sleep(60); },
  };
}
async function workerPc() {
  // The Mobile lead runs on a PC. It drops while the lead is mid-turn, woken by Backend's return.
  const pcs = fakeWorkers([{ id: 'w1', name: 'Laptop' }]);
  const W = world('pc', { workers: pcs, open: LEAD_GATES.filter(g => g !== 'lead:Backend1'), factory: () => { const f = example(); f.roster.find(x => x.id === 'lead').runsOn = 'Laptop'; return f; } });
  boot(W);
  const st = await W.r.startRun({ project: 'pc', factoryId: 'x', task: 'Ship the product' });
  W.runId = st.run.id;
  await drive(W, { upTo: 1 });
  ok(W.team.of('lead')[0].where === 'worker:w1', 'worker PC: the Mobile lead runs on its PC');
  W.release('api', 'data');
  await until(W, () => W.told.some(t => t.who === 'lead' && /"Backend" has come back \(round 1\)/.test(t.text)));
  await pcs.set('w1', false);
  let run = W.r.getRun(W.runId);
  ok(run.employees.lead.held && run.employees.lead.waitingForPc === 'Laptop' && !run.paused && run.status === 'running', 'worker PC: it drops; the lead\'s step is held, the run is not paused');
  // UI (the lead's own branch) and Web (the Director's) go on meanwhile.
  W.release('uia', 'uir', 'wa', 'wr');
  await until(W, () => by(W, 'manager').length >= 2 && by(W, 'uir').length >= 1);
  ok(by(W, 'manager')[1] === 'Noted Web 1' && by(W, 'uir').length === 1 && by(W, 'lead').length === 1, 'worker PC: the other branches keep going: Web returns to the Director, UI finishes its round');
  ok(stateOf(W).returns.lead.length === 1 && stateOf(W).returns.lead[0].branch === 'ui', 'worker PC: UI\'s return waits for the lead, in the run');
  await pcs.set('w1', true);
  W.release('lead:Backend1', 'sync');
  await until(W, () => status(W) === 'finishing');
  await sleep(60);
  const again = W.told.filter(t => t.who === 'lead' && /went offline for a while and is back now/.test(t.text));
  ok(again.length === 1 && /"Backend" has come back \(round 1\)/.test(again[0].text), 'worker PC: back online, the lead carries on with the return it was reading');
  ok(status(W) === 'finishing' && by(W, 'lead').join('|') === 'Split|Backend again|Noted UI 1|Mobile is done' && by(W, 'manager').join('|') === 'Two tracks|Noted Web 1|Shipped', 'worker PC: the run ends, every return read once' + ` (${by(W, 'lead').join('|')} / ${by(W, 'manager').join('|')})`);
  replayEqualsLive(W, 'worker PC');
  W.r.dispose();
}

// ─── A journal from before branches ───
function oldJournal() {
  const fx = JSON.parse(readFileSync(new URL('./fixtures/factory-journal-v1.json', import.meta.url), 'utf-8'));
  ok(fx.journalVersion === 1 && !('v' in fx.events[0]) && fx.events.length === fx.hashes.length && fx.status === 'finishing', 'old journal: a whole run written by the code from before branches (version 1)');
  let rec = null, bad = -1;
  fx.events.forEach((ev, i) => {
    rec = J.reduce(rec, ev);
    const h = createHash('sha1').update(sorted({ ...rec, v: fx.journalVersion })).digest('hex').slice(0, 16);
    if (bad < 0 && h !== fx.hashes[i]) bad = i;
  });
  ok(bad < 0, `old journal: today's code folds it to the very same run after every one of its ${fx.events.length} events` + (bad < 0 ? '' : `: differs at event ${bad} (${fx.events[bad].type})`));
  ok(rec.state.status === 'finishing' && rec.state.handoffs === fx.handoffs && !('returns' in rec.state) && !('branchRounds' in rec.state) && rec.state.tokens.every(t => !('branch' in t)) && rec.run.journal === undefined,
    'old journal: it ends where it ended, with no trace of branches');
  // Fields that only mean something from version 2 are not read into a version 1 run.
  const odd = structuredClone(fx.events[0]);
  odd.factory.nodes.find(x => x.type === 'manager').branches = [{ id: 'b1', name: 'B' }];
  odd.factory.roster.find(x => x.id !== 'manager').role = 'manager';
  const r1 = J.reduce(null, odd);
  ok(r1.state.snapshot.nodes.every(x => !('branches' in x)) && r1.state.snapshot.roster.every(x => !('role' in x)), 'old journal: its factory is read by the rules of then');
}

// A version 1 run killed mid-way finishes with today's runner as it would have.
async function oldRun() {
  const legacy = (W, epoch, plansRef) => ({
    manager: async (msg) => {
      if (!msg.includes('call factory_handoff')) return null;
      if (msg.includes('answers.dSec')) return { payload: { summary: 'ok', answers: { dSec: 'no', dRev: [] } } };
      if (msg.includes('answers.dOk')) return { payload: { summary: 'approved', answers: { dOk: 'yes' } } };
      if (/Devs done|approved|UI done|API done/.test(msg) || ++plansRef.n > 1) return { payload: { summary: 'All done', finish: true } };
      return { payload: { summary: 'build', answers: { dPlan: 'no', dWho: ['ui', 'backend'] } } };
    },
    fe: async (msg) => { await W.gate('fe'); if (W.epoch !== epoch) return null; writeFileSync(join(workIn(msg), 'ui.txt'), 'ui\n'); return { payload: { summary: 'UI done' } }; },
    be: async (msg) => { await W.gate('be'); if (W.epoch !== epoch) return null; writeFileSync(join(workIn(msg), 'api.txt'), 'api\n'); return { payload: { summary: 'API done' } }; },
  });
  const run = async (name, killIt) => {
    const plansRef = { n: 0 };
    const W = world(name, { factory: standard, open: [] });
    const start = () => {
      const epoch = ++W.epoch; W.halted = false;
      const team = fakeTeam(legacy(W, epoch, plansRef));
      const r = createFactoryRunner({ dataDir: W.data, agents: team.agents, getProject: () => ({ path: W.dir }), getFactory: () => ({ factory: standard() }), settleMs: 10_000 });
      team.setRunner({ handoff: async (id, p) => { if (W.epoch !== epoch || W.halted) return { ok: false, error: 'dead' }; try { return await r.handoff(id, p); } catch (e) { return { ok: false, error: e.message }; } } });
      W.r = r; W.team = team;
    };
    start();
    const st = await W.r.startRun({ project: name, factoryId: 'x', task: 'An old run' });
    W.runId = st.run.id;
    await until(W, () => W.team.of('fe')[0] && W.team.of('be')[0]);
    W.release('fe');
    await until(W, () => handoffs(W).some(h => h.by === 'fe'));
    if (killIt) {
      kill(W);
      // As an old server left it: no version on its start event, no cache.
      const file = join(runsDir(W), W.runId, 'events.jsonl');
      const lines = readFileSync(file, 'utf-8').trim().split('\n');
      const first = JSON.parse(lines[0]); delete first.v;
      writeFileSync(file, [JSON.stringify(first), ...lines.slice(1)].join('\n') + '\n');
      rmSync(join(runsDir(W), W.runId, 'run.json'), { force: true });
      plansRef.n = 1;
      start();
      W.r.load();
      const rec = await W.r.recover(W.runId, { note: '' });
      ok(rec.ok && !('v' in events(W)[0]), 'old run: a version 1 run killed mid-way is found and recovered by today\'s runner' + (rec.ok ? '' : ': ' + rec.error));
    }
    W.release('be');
    await until(W, () => status(W) === 'finishing');
    await sleep(40);
    const s = stateOf(W);
    W.r.dispose();
    return { status: s.status, who: s.history.filter(h => h.type === 'handoff').map(h => h.by + ':' + h.summary).join('|'), branchy: 'returns' in s || 'branchRounds' in s || s.tokens.some(t => 'branch' in t), tokens: s.tokens.length };
  };
  const whole = await run('old-whole', false);
  const killed = await run('old-killed', true);
  ok(whole.status === 'finishing' && killed.status === 'finishing' && killed.who === whole.who && killed.tokens === whole.tokens, 'old run: it finishes with the same handoffs as one that was never interrupted' + (killed.who === whole.who ? '' : `\n   got ${killed.who}\n  want ${whole.who}`));
  ok(!whole.branchy && !killed.branchy, 'old run: and nothing of branches appears in it');
}

// ─── A department's Finish leading on (docs/build/redesign-7a.md, 2.1; K1-K7, P1, R1) ───
//
// finishOnward(): the Director sends Web; Web lead sends Shell and Panels;
// Shell comes back first, then Panels; Web lead finishes, on to Web tester;
// Approved? no (with a note) sends Web lead a round 2, which sends Shell
// again; Shell comes back; Web lead finishes again; Approved? yes; Web
// returns to the Director, who finishes.
const FO_NOTES = [['weblead', 'The header overlaps']];
const FO_GATES = ['lead:start', 'lead:Shell1', 'lead:Panels1', 'lead:round2', 'lead:Shell2', 'dir:start', 'dir:Web1', 'tester:go'];
function foBrains(W, epoch) {
  const alive = () => W.epoch === epoch;
  const worker = (key) => async (msg) => {
    if (!msg.includes('call factory_handoff')) return null;
    await W.gate(key);
    if (!alive()) return null;
    writeFileSync(join(workIn(msg), key + '.txt'), key + ' ' + (/Fix the header/.test(msg) ? 2 : 1) + '\n');
    return { payload: { summary: key + ' done' } };
  };
  return {
    manager: async (msg) => {
      if (!msg.includes('call factory_handoff')) return null;
      const s = branchStates(msg);
      const [b, round] = cameBack(msg);
      await W.gate('dir:' + (b ? b + round : 'start'));
      if (!alive()) return null;
      if (s.Web === 'not sent yet') return { payload: { summary: 'Web first', send: [{ branch: 'Web', message: 'Build the shell' }] } };
      return { payload: { summary: 'Shipped', finish: true } };
    },
    weblead: async (msg, session) => {
      if (!msg.includes('call factory_handoff')) return null;
      const s = branchStates(msg);
      const [b, round] = cameBack(msg);
      const dr = (msg.match(/Your department is sent back for round (\d+)/) || [])[1];
      await W.gate('lead:' + (b ? b + round : dr ? 'round' + dr : 'start'));
      if (!alive() || !session.alive) return null;
      if (s.Shell === 'not sent yet' && s.Panels === 'not sent yet') return { payload: { summary: 'Split', send: ['Shell', 'Panels'] } };
      if (dr && !b) return { payload: { summary: 'Round ' + dr, send: [{ branch: 'Shell', message: 'Fix the header' }] } };
      if (Object.values(s).includes('out now') || moreWaiting(msg)) return { payload: { summary: 'Noted ' + b + ' ' + round } };
      return { payload: { summary: `Web shell round ${b === 'Shell' ? round : 1} done`, finish: true } };
    },
    shelldev: worker('shelldev'), webreviewer: worker('webreviewer'), paneldev: worker('paneldev'),
    webtester: async (msg) => {
      if (!msg.includes('call factory_handoff')) return null;
      await W.gate('webtester');
      await W.gate('tester:go');
      if (!alive()) return null;
      const two = /Web shell round 2 done/.test(msg);
      writeFileSync(join(workIn(msg), 'tested.txt'), two ? 'round 2\n' : 'round 1\n');
      return two ? { payload: { summary: 'Approved', answers: { dOk: 'yes' } } } : { payload: { summary: 'Broken', answers: { dOk: 'no' }, notes: { eOkNo: FO_NOTES[0][1] } } };
    },
  };
}
const foWorld = (name, open = FO_GATES) => world(name, { factory: finishOnward, people: foBrains, open });
async function foDrive(W) {
  const started = (...who) => who.every(x => W.team.of(x).some(s => s.msgs.length));
  await until(W, () => by(W, 'weblead').length >= 1 && (by(W, 'shelldev').length || started('shelldev')) && (by(W, 'paneldev').length || started('paneldev')));
  if (W.halted) return;
  W.release('shelldev', 'webreviewer'); await until(W, () => by(W, 'weblead').length >= 2);   // Shell back first
  if (W.halted) return;
  W.release('paneldev'); await until(W, () => by(W, 'weblead').length >= 3 && (by(W, 'webtester').length || started('webtester')));   // Panels back, the Finish on to Web tester
  if (W.halted) return;
  W.release('webtester'); await until(W, () => status(W) === 'finishing');
  if (!W.halted) await sleep(60);
}
function foSignature(W) {
  const s = stateOf(W);
  return sorted({ base: signature(W), deptRounds: s.deptRounds || null, deptDone: s.deptDone || null,
    dept: s.history.filter(h => h.type === 'dept-finish' || h.type === 'dept-round').map(h => h.type + ':' + h.nodeId + '#' + h.round + (h.to ? '>' + h.to : '')),
    limits: s.edgeCounts.eOkNo || 0 });
}
let foGolden = '';
async function foExample() {
  const W = foWorld('fo-golden');
  boot(W);
  const st = await W.r.startRun({ project: 'fo-golden', factoryId: 'x', task: 'Build the web shell' });
  ok(st.ok, 'finish onward: the example run starts' + (st.ok ? '' : ': ' + st.error));
  W.runId = st.run.id;
  await foDrive(W);
  const s = stateOf(W);
  ok(status(W) === 'finishing' && s.outcome.summary === 'Shipped', 'finish onward: the example runs to the Director\'s Finish');
  ok(by(W, 'weblead').join('|') === 'Split|Noted Shell 1|Web shell round 1 done|Round 2|Web shell round 2 done' && by(W, 'webtester').join('|') === 'Broken|Approved' && by(W, 'manager').join('|') === 'Web first|Shipped',
    'finish onward: Web lead finishes round 1 on to Web tester, is sent back for round 2, finishes again; the tester approves the second' + ` (${by(W, 'weblead').join('|')})`);
  ok(s.deptRounds.weblead === 2 && !(s.deptDone && s.deptDone.weblead) && s.history.filter(h => h.type === 'dept-finish' && h.nodeId === 'weblead').map(h => h.round).join(',') === '1,2' && s.branchRounds['weblead|shell'] === 2 && s.branchRounds['weblead|panels'] === 1,
    'finish onward: two department rounds, each Finish in the history; once Web is home its Finish is behind it (deptDone cleared, UAT WC-18); Shell went out twice, Panels once');
  const leadMsgs = W.team.of('weblead')[0].msgs;
  ok(leadMsgs.some(m => /Your department is sent back for round 2/.test(m) && /The header overlaps/.test(m)), 'finish onward: Web lead is told of its round 2 with the tester\'s note');
  ok(W.team.of('weblead')[0].results.some(x => x.ok && /goes on to Web tester/.test(x.message)), 'finish onward: and its Finish is answered "goes on to Web tester"');
  ok(text(join(W.r.getRun(W.runId).worktree, 'tested.txt')) === 'round 2\n' && /^shelldev /.test(text(join(W.r.getRun(W.runId).worktree, 'shelldev.txt'))), 'finish onward: everyone\'s work of the last round is in the run\'s worktree');
  replayEqualsLive(W, 'finish onward');
  deliveredOnce(W, 'finish onward');
  notesDelivered(W, 'finish onward', FO_NOTES);
  foGolden = foSignature(W);
  W.r.dispose();
}
const FO_POINTS = [
  ['K1 the Web lead\'s onward Finish', { haltAfter: (ev) => ev.type === 'handoff' && ev.by === 'weblead' && !!ev.payload.finish && /round 1/.test(ev.payload.summary) }],
  ['K2 Web tester mid-turn', { closed: ['tester:go'], killWhen: (W) => W.told.some(t => t.who === 'webtester') }],
  ['K3 Web tester\'s handoff', { haltAfter: (ev) => ev.type === 'handoff' && ev.by === 'webtester' && ev.payload.answers && ev.payload.answers.dOk === 'yes' }],
  ['K4 Approved? no into Web lead', { haltAfter: (ev) => ev.type === 'handoff' && ev.by === 'webtester' && ev.payload.answers && ev.payload.answers.dOk === 'no',
    after: async (W) => { ok(stateOf(W).deptRounds?.weblead === 2 && stateOf(W).history.some(h => h.type === 'dept-round'), 'K4: the dept-round was in the journaled run when it died'); } }],
  ['K5 Web lead\'s round 2 sending Shell', { haltAfter: (ev) => ev.type === 'handoff' && ev.by === 'weblead' && ev.payload.summary === 'Round 2' }],
  ['K6 Web lead\'s second Finish', { haltAfter: (ev) => ev.type === 'handoff' && ev.by === 'weblead' && !!ev.payload.finish && /round 2/.test(ev.payload.summary) }],
  ['K7 the Director\'s Finish', { haltAfter: (ev) => ev.type === 'handoff' && ev.by === 'manager' && !!ev.payload.finish }],
];
async function foKillAt(label, p, name) {
  const W = foWorld(name, FO_GATES.filter(g => !(p.closed || []).includes(g)));
  boot(W);
  const st = await W.r.startRun({ project: name, factoryId: 'x', task: 'Build the web shell' });
  W.runId = st.run.id;
  if (p.haltAfter) W.haltAfter = p.haltAfter;
  if (p.killWhen) { foDrive(W); await until(W, () => p.killWhen(W)); await sleep(30); kill(W); }
  else await foDrive(W);
  const atDeath = events(W).length;
  ok(W.halted, `kill at ${label}: the process died there (${atDeath} events written)`);
  await sleep(30);
  ok(events(W).length === atDeath, `kill at ${label}: nothing more was written after it`);
  W.release(...(p.closed || []));
  await restart(W, `kill at ${label}`);
  if (p.after) await p.after(W);
  await foDrive(W);
  ok(status(W) === 'finishing' && foSignature(W) === foGolden, `kill at ${label}: the run ends exactly as the uninterrupted one` + (foSignature(W) === foGolden ? '' : '\n   got ' + foSignature(W) + '\n  want ' + foGolden));
  replayEqualsLive(W, `kill at ${label}`);
  deliveredOnce(W, `kill at ${label}`);
  notesDelivered(W, `kill at ${label}`, FO_NOTES);
  W.r.dispose();
}
// P1: a pause at K2 (Web tester mid-turn) and at K4 (Web lead told of round 2), resumed, or killed during the pause first.
async function foPause(point, restartToo, name) {
  const hold = point === 'K2' ? 'tester:go' : 'lead:round2';
  const W = foWorld(name, FO_GATES.filter(g => g !== hold));
  boot(W);
  const st = await W.r.startRun({ project: name, factoryId: 'x', task: 'Build the web shell' });
  W.runId = st.run.id;
  foDrive(W);
  const label = `P1 pause at ${point}${restartToo ? ', killed during the pause' : ''}`;
  await until(W, () => (point === 'K2' ? W.told.some(t => t.who === 'webtester') : W.told.some(t => t.who === 'weblead' && /sent back for round 2/.test(t.text))));
  await sleep(30);
  const p = await W.r.pause(W.runId);
  ok(p.ok && status(W) === 'paused', `${label}: paused there`);
  W.release(hold);
  await until(W, () => handoffs(W).some(h => (point === 'K2' ? h.by === 'webtester' : h.by === 'weblead' && h.summary === 'Round 2')));
  await sleep(40);
  ok(status(W) === 'paused' && (point === 'K2' ? !W.told.some(t => t.who === 'weblead' && /sent back for round 2/.test(t.text)) : W.team.of('shelldev').every(c => c.msgs.length === 1)), `${label}: the handoff is taken, the next step is held`);
  if (restartToo) { kill(W); await restart(W, label); ok(status(W) === 'paused', `${label}: recovered, still paused`); }
  const res = await W.r.resume(W.runId);
  ok(res.ok, `${label}: resumed` + (res.ok ? '' : ': ' + res.error));
  await foDrive(W);
  ok(status(W) === 'finishing' && foSignature(W) === foGolden, `${label}: the run ends exactly as the uninterrupted one` + (foSignature(W) === foGolden ? '' : '\n   got ' + foSignature(W) + '\n  want ' + foGolden));
  replayEqualsLive(W, label);
  deliveredOnce(W, label);
  notesDelivered(W, label, FO_NOTES);
  W.r.dispose();
}
// R1: a permission asked by Web tester (after the Finish, in the Director's branch) goes to the Director, not to Web lead.
async function foPermission() {
  const W = foWorld('fo-perm', FO_GATES.filter(g => g !== 'tester:go'));
  boot(W);
  const st = await W.r.startRun({ project: 'fo-perm', factoryId: 'x', task: 'Build the web shell' });
  W.runId = st.run.id;
  foDrive(W);
  await until(W, () => W.told.some(t => t.who === 'webtester') && W.team.of('webtester')[0]);
  const chat = (who) => W.team.of(who)[0];
  const leadN = chat('weblead').msgs.length, dirN = chat('manager').msgs.length;
  W.team.ask(chat('webtester').id, { toolName: 'Bash', input: { command: 'pnpm build' } });
  await until(W, () => chat('manager').msgs.length > dirN);
  ok(/Web tester wants to run `pnpm build`/.test(chat('manager').msgs.at(-1)) && chat('weblead').msgs.length === leadN, 'R1 finish onward: a permission asked by Web tester goes to the Director, not to Web lead');
  const pend = W.r.pendingPermissions ? W.r.pendingPermissions(W.runId) : null;
  if (pend) ok(pend.some(x => x.decider === 'manager'), 'R1 finish onward: its decider is the Director');
  kill(W);
}

// ─── O-v2: a branched journal written by the code before phase 7a folds the same ───
function oldJournalV2() {
  const fx = JSON.parse(text(new URL('./fixtures/factory-journal-v2.json', import.meta.url)));
  ok(fx.journalVersion === 2 && fx.events[0].v === 2 && fx.events.length === fx.hashes.length && fx.status === 'finishing', 'O-v2: a whole branched run written by the base commit\'s code (version 2)');
  let rec = null, bad = -1;
  fx.events.forEach((ev, i) => {
    rec = J.reduce(rec, ev);
    const h = createHash('sha1').update(sorted(rec)).digest('hex').slice(0, 16);
    if (bad < 0 && h !== fx.hashes[i]) bad = i;
  });
  ok(bad < 0, `O-v2: today's code folds it to the very same run after every one of its ${fx.events.length} events` + (bad < 0 ? '' : `: differs at event ${bad} (${fx.events[bad].type})`));
  ok(rec.state.status === 'finishing' && !('deptDone' in rec.state) && !('deptRounds' in rec.state), 'O-v2: it ends where it ended, with no department rounds');
}

// Each scenario is its own server on its own folder, so they run side by side; in two lots, so a slow Windows
// machine (30 at once) does not run out of the 60 s each wait has.
await foExample();
await Promise.all([
  ...POINTS.map(([label, p], i) => killAt(label, p, 'kill' + (i + 1))),
  ...['resume', 'kill during the pause', 'kill during the resume'].map((v, i) => pauseThen(v, 'pause' + (i + 1))),
  routes(),
  workspaces(),
  strayFiles(),
  joinConflict(),
  workerPc(),
  oldRun(),
]);
await Promise.all([
  ...FO_POINTS.map(([label, p], i) => foKillAt(label, p, 'fokill' + (i + 1))),
  foPause('K2', false, 'fopause1'), foPause('K2', true, 'fopause2'), foPause('K4', false, 'fopause3'), foPause('K4', true, 'fopause4'),
  foPermission(),
]);
oldJournal();
oldJournalV2();

rmSync(base, { recursive: true, force: true });
console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
