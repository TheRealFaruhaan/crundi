#!/usr/bin/env node
/**
 * test-workers-storage.mjs — what Crundi keeps on a worker PC, and cleaning it
 * up: the server's half (src/workers-storage.js), against a fake PC.
 *
 * The worker's own half (what is in its work folder, what a cleanup may
 * remove) is tested in Rust (worker/tests/storage.rs) and, with the real
 * worker, in scripts/test-workers-real.mjs. Here: the owner's API (start,
 * status, the results over the live connection), what the server adds to a
 * report, a copy it does not know, its own records after a cleanup (the chat
 * marked, copies.json, a resume), a PC that is offline, an older PC app, and
 * that only the owner may ask.
 *
 * Run: node scripts/test-workers-storage.mjs
 */
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import WebSocket from 'ws';

let failed = 0;
const ok = (c, name, detail = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${name}${c || detail === '' ? '' : '\n      ' + String(detail).slice(0, 700)}`); if (!c) failed++; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 30000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(10); } return null; }

const dir = mkdtempSync(join(tmpdir(), 'workers-storage-'));
let exitCode = 1;
try {
  const projects = join(dir, 'projects');
  mkdirSync(projects, { recursive: true });
  process.env.DATA_DIR = join(dir, 'data');
  process.env.PROJECTS_DIR = projects;
  process.env.HOME = process.env.USERPROFILE = join(dir, 'home');
  mkdirSync(process.env.HOME, { recursive: true });
  const { createWorkersService } = await import('../src/workers.js');
  const { createClaudeUiSessions } = await import('../src/claude-ui.js');
  const { CAPABILITIES } = await import('../src/client-version.js');
  ok(CAPABILITIES.includes('worker-storage'), 'the server names the capability worker-storage');

  // Two projects: one with git, one without.
  const gitIn = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const proj = join(projects, 'proj');
  mkdirSync(proj, { recursive: true });
  gitIn(proj, 'init', '-q', '-b', 'main');
  writeFileSync(join(proj, 'a.txt'), 'one\n');
  gitIn(proj, 'add', '.'); gitIn(proj, 'commit', '-qm', 'first');
  const plain = join(projects, 'plain');
  mkdirSync(plain, { recursive: true });
  writeFileSync(join(plain, 'notes.txt'), 'plain\n');

  // ── The server ──
  let svc;
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    if (!(await svc.handlePublic(req, res, path))) { res.writeHead(404); res.end(); }
  });
  server.on('upgrade', (req, socket, head) => { if (!svc.handleUpgrade(req, socket, head)) socket.destroy(); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const events = [];
  const ended = [];
  // Chats a factory run that is alive holds (what src/webapp.js asks the runner).
  const heldByRun = new Set();
  let ui = null;
  const make = (extra = {}) => createWorkersService({
    dataDir: join(dir, 'data'), serverVersion: 't', mcpApi: () => ({ url: base, key: 'k' }),
    onStorage: (id, storage) => events.push({ id, ...JSON.parse(JSON.stringify(storage)) }),
    // What src/webapp.js gives: the chat's title and whether it is open; and its close.
    describeChat: (chat) => { const m = ui && ui.meta(chat); return { title: (m && m.title) || '', state: m ? 'running' : 'closed', ...(heldByRun.has(chat) ? { factory: { run: 'run_live', name: 'Stage A', alive: true } } : {}) }; },
    endChat: async (chat) => { ended.push(chat); ui.close(chat); },
    ...extra,
  });
  svc = make();
  ui = createClaudeUiSessions({ apiUrl: base, apiKey: 'k' });
  ui.setRemote({ launch: (w, o) => svc.chats.launch(w, o), status: (w, id) => svc.chats.status(w, id) });
  const call = async (body, owner = true) => {
    const r = {};
    await svc.handleApi({ method: 'POST' }, null, '/api/workers', { principal: {}, isOwner: () => owner, readBody: async () => JSON.stringify(body), json: (_res, b, status) => { r.body = b; r.status = status; } });
    return { ...r.body, httpStatus: r.status };
  };

  // ── A fake PC: it says what a worker would, by the worker's own rule ──
  function fakePc(key, { storage = true, answers = true } = {}) {
    const caps = ['info', 'terminal', 'pause', 'jobs', 'chats', 'pull-preview', ...(storage ? ['storage'] : [])];
    const got = [];
    const ws = new WebSocket(base.replace('http', 'ws') + '/api/workers/link', { headers: { Authorization: 'Bearer ' + key } });
    // copies: what its work folder holds; running: chat ids with a process.
    const w = { ws, got, copies: [], running: new Set(), failPull: new Set(), answers };
    w.send = (m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
    w.of = (type) => got.filter(m => m.type === type);
    w.report = () => ({
      at: Date.now(), tookMs: 3, sizes: 'length', workDir: '/work', disk: { free: 5e9, total: 2e10 }, partial: false,
      total: w.copies.reduce((s, c) => s + c.bytes, 0) + 700,
      copies: w.copies.map(c => ({ ...c, inUse: c.kind === 'chat' && w.running.has(c.chat) })),
      temp: [{ id: 'temp:pieces', what: 'bundles and tars of pulls and uploads', bytes: 700, files: 1 }],
    });
    ws.on('message', (raw) => {
      const m = JSON.parse(raw.toString());
      got.push(m);
      // A pull: nothing to bring, or (failPull) the PC cannot send it.
      if (m.type === 'chat.pull' && !m.preview) {
        const copy = w.copies.find(c => c.chat === m.chat);
        const error = w.failPull.has(m.chat) ? { error: 'the disk is full' } : {};
        if (copy && copy.source === 'copy') w.send({ type: 'chat.files', chat: m.chat, req: m.req, seq: 0, b64: '', last: true, removed: [], ...error });
        else w.send({ type: 'chat.patch', chat: m.chat, req: m.req, seq: 0, b64: '', last: true, ...error });
      }
      if (m.type === 'chat.kill') { w.running.delete(m.chat); w.send({ type: 'chat.exit', chat: m.chat, code: null, signal: 'SIGTERM' }); }
      if (!w.answers) return;
      if (m.type === 'storage.scan') {
        if (w.holdReport) {
          // Its folders are listed now; the report leaves when the test lets it go.
          const listed = w.report();
          w.releaseReport = () => w.send({ type: 'storage.report', req: m.req, report: listed });
        } else setTimeout(() => w.send({ type: 'storage.report', req: m.req, report: w.report() }), 30);
      }
      if (m.type === 'storage.clean') {
        const results = [];
        const one = (r) => { results.push(r); w.send({ type: 'storage.progress', req: m.req, result: r }); };
        // The worker's rule (worker/src/storage.rs), with what the server says it knows.
        const remove = (c, confirmed) => {
          if (w.running.has(c.chat) || (m.inUse || []).includes(c.id)) return one({ id: c.id, action: 'delete', ok: false, freed: 0, refused: 'in-use', error: 'A chat, terminal or job is using this folder. End it first.' });
          let work = c.work;
          if ((m.work || []).includes(c.chat)) work = 'yes';
          else if (c.kind === 'chat' && work !== 'yes' && Array.isArray(m.known) && !m.known.includes(c.chat)) work = 'unknown';
          const vouched = (m.pulled || []).includes(c.chat) && !(m.work || []).includes(c.chat);
          if (work !== 'no' && !confirmed && !vouched) return one({ id: c.id, action: 'delete', ok: false, freed: 0, refused: work === 'yes' ? 'work' : 'work-unknown', error: 'It holds work that was not brought back.' });
          w.copies = w.copies.filter(x => x.id !== c.id);
          one({ id: c.id, action: 'delete', ok: true, freed: c.bytes, files: 3 });
        };
        for (const id of m.copies || []) {
          const c = w.copies.find(x => x.id === id);
          if (!c) one({ id, action: 'delete', ok: false, freed: 0, refused: 'not-found', error: 'This PC has no such copy.' });
          else remove(c, (m.confirm || []).includes(id));
        }
        if (m.stale) for (const c of [...w.copies]) if (c.kind === 'chat' && (!m.stale.over || m.stale.over.includes(c.chat))) remove(c, false);
        if (m.caches && m.caches.own) one({ id: 'temp:pieces', action: 'temp', ok: true, freed: 700, files: 1 });
        // The final answer repeats every result (as the worker's does); a test may hold it back.
        const answer = () => w.send({ type: 'storage.cleaned', req: m.req, results, freed: results.reduce((s, r) => s + r.freed, 0), disk: { free: 6e9, total: 2e10 } });
        if (w.holdCleaned) w.releaseCleaned = answer; else setTimeout(answer, 30);
      }
    });
    w.ready = new Promise((resolve) => ws.on('open', () => {
      w.send({ type: 'hello', proto: 1, version: '0.5.0', kind: 'headless', name: 'x', caps, chats: [], info: { os: 'linux', arch: 'x86_64', tools: { git: '2.4', claude: '2.1.300' }, allow: { chats: true, commands: true } } });
      resolve();
    }));
    return w;
  }
  const joinPc = (name, deviceId) => svc.act({ action: 'join-self', name, deviceId, kind: 'native', version: '1.30', os: 'linux' });
  const kNew = joinPc('Desk PC', 'dev-new');
  const kOld = joinPc('Old PC', 'dev-old');
  let pc = fakePc(kNew.key);
  const oldPc = fakePc(kOld.key, { storage: false });
  await pc.ready; await oldPc.ready;
  await until(() => pc.of('welcome')[0] && oldPc.of('welcome')[0]);

  /** A chat on the fake PC, started, with its folder there. */
  async function chatOn(w, key, project, copy) {
    const r = await ui.create(project, { where: `worker:${key.id}`, sessionMode: 'new' });
    if (!r.ok) throw new Error('chat: ' + r.error);
    await until(() => w.got.find(m => m.type === 'chat.spawn' && m.chat === r.id));
    if (project === 'plain') { w.send({ type: 'chat.manifest', chat: r.id, files: {} }); await until(() => w.got.find(m => m.type === 'chat.files' && m.chat === r.id && m.last && !m.req)); }
    w.send({ type: 'chat.started', chat: r.id, pid: 7 });
    await until(() => svc.chats.view(r.id)?.state === 'running');
    w.running.add(r.id);
    w.copies.push({ id: `chat:${r.id}`, kind: 'chat', chat: r.id, project, folder: `${project}@${copy.source === 'copy' ? 'copy-' : ''}${r.id}`, files: 4, cacheBytes: 0, caches: [], usedAt: Date.now(), work: 'no', ...copy });
    return r.id;
  }
  const A = await chatOn(pc, kNew, 'proj', { source: 'git', bytes: 5000, work: 'yes', why: 'changes that were never brought back' });
  ui.rename(A, 'Billing work');
  const B = await chatOn(pc, kNew, 'plain', { source: 'copy', bytes: 3000 });
  // Things on the PC the server has more, or less, to say about.
  pc.copies.push({ id: 'chat:feedfeedfeedfeed', kind: 'chat', chat: 'feedfeedfeedfeed', project: 'proj', source: 'git', folder: 'proj@feedfeedfeedfeed', bytes: 900, files: 2, cacheBytes: 0, caches: [], usedAt: 1, work: 'no' });
  pc.copies.push({ id: 'clone:proj', kind: 'clone', project: 'proj', source: 'git', folder: 'proj', bytes: 40000, files: 30, cacheBytes: 0, caches: [], usedAt: 2, work: 'no', chats: 2 });
  pc.copies.push({ id: 'jobs:plain', kind: 'jobs', project: 'plain', source: 'copy', folder: 'plain@copy', bytes: 800, files: 1, cacheBytes: 300, caches: ['node_modules'], usedAt: 3, work: 'no' });

  // ── The API: start, hear, status ──
  const s0 = await call({ action: 'worker-storage-status', id: kNew.id });
  ok(s0.ok && s0.report === null && s0.scan === null && s0.supported === true && s0.online === true, 'before any scan: no report, and the PC can be asked', JSON.stringify(s0));
  const t0 = Date.now();
  const s1 = await call({ action: 'worker-storage', id: kNew.id });
  ok(s1.ok && s1.started === true && s1.scan.state === 'running' && s1.report === null && Date.now() - t0 < 10000, 'worker-storage starts a scan and answers at once, with what is known (nothing yet)', JSON.stringify(s1));
  const s1b = await call({ action: 'worker-storage', id: kNew.id });
  const e1 = await until(() => events.find(e => e.id === kNew.id && e.scan && e.scan.state === 'done'));
  ok(s1b.ok && s1b.started === false && s1b.joined === true && pc.of('storage.scan').length === 1, 'a second request joins the scan under way: the PC is asked once', JSON.stringify({ started: s1b.started, joined: s1b.joined, asked: pc.of('storage.scan').length }));
  ok(!!e1 && e1.report && e1.report.copies.length === 5 && e1.reportAt, 'the fresh report arrives over the live connection', JSON.stringify(e1).slice(0, 300));
  const st = await call({ action: 'worker-storage-status', id: kNew.id });
  const of = (r, id) => r.report.copies.find(c => c.id === id);
  ok(st.scan.state === 'done' && st.report.disk.free === 5e9 && st.report.sizes === 'length' && st.report.temp[0].bytes === 700 && st.reportAt === st.report.seenAt, 'worker-storage-status says how it ended, with the report (disk, total, temporary files) and when it was seen');

  // ── What only the server knows ──
  const a = of(st, `chat:${A}`);
  ok(a.known === true && a.title === 'Billing work' && a.state === 'running' && a.project === 'proj' && a.lastPull === null, 'a chat\'s copy carries its title, its project, that it is running, and when its work was last brought back', JSON.stringify(a));
  ok(a.inUse === true && a.work === 'yes', 'a chat that runs on the server\'s record is in use, whatever the PC saw; its work state is the PC\'s');
  const u = of(st, 'chat:feedfeedfeedfeed');
  ok(u.known === false && u.state === 'unknown' && u.work === 'unknown' && /no record of this chat/.test(u.why || ''), 'a copy the server does not know is shown as such, and counts as "work unknown"', JSON.stringify(u));
  ok(of(st, 'clone:proj').known === true && of(st, 'clone:proj').chats === 2 && of(st, 'jobs:plain').cacheBytes === 300, 'the shared clone and the jobs\' copy are passed on as they are');
  {
    const rec = JSON.parse(readFileSync(join(dir, 'data', 'workers', 'storage.json'), 'utf8'));
    ok(rec.last[kNew.id] && rec.last[kNew.id].report.copies.length === 5, 'the last report is kept on disk, for when the PC is offline');
  }

  // ── A cleanup: in use, work, confirmed ──
  const c0 = await call({ action: 'worker-storage-clean', id: kNew.id });
  ok(c0.ok === false && /Nothing to clean/.test(c0.error), 'a cleanup that names nothing is refused');
  const c1 = await call({ action: 'worker-storage-clean', id: kNew.id, copies: [`chat:${A}`] });
  ok(c1.ok && c1.started === true && c1.clean.state === 'running' && c1.ending.length === 0, 'worker-storage-clean answers at once', JSON.stringify(c1));
  const d1 = await until(() => events.find(e => e.clean && e.clean.req === c1.clean.req && e.clean.state === 'done'));
  ok(d1 && d1.clean.results.length === 1 && d1.clean.results[0].refused === 'in-use' && d1.clean.results[0].title === 'Billing work' && d1.clean.results[0].project === 'proj' && !!svc.chats.live(A) && ended.length === 0,
    'not confirmed: the chat is not ended, the PC refuses the folder it is using, and the result names the chat', JSON.stringify(d1 && d1.clean));
  // It is asked again after the cleanup: a fresh report follows by itself.
  await until(() => pc.of('storage.scan').length === 2);
  await until(() => events.filter(e => e.scan && e.scan.state === 'done').length >= 2);

  // Confirmed by name: the chat is ended first, properly, then the folder goes (with its work, as asked).
  const c2 = await call({ action: 'worker-storage-clean', id: kNew.id, copies: [`chat:${A}`, 'chat:feedfeedfeedfeed', 'chat:nope'], confirm: [`chat:${A}`, 'jobs:plain'] });
  ok(c2.ok && c2.started === true && JSON.stringify(c2.ending) === JSON.stringify([A]), 'confirmed: the answer comes at once and names the chat that is ended first', JSON.stringify(c2));
  const d2 = await until(() => events.find(e => e.clean && e.clean.req === c2.clean.req && e.clean.state === 'done'));
  const sent2 = pc.of('storage.clean').at(-1);
  const killAt = pc.got.findIndex(m => m.type === 'chat.kill' && m.chat === A);
  ok(killAt >= 0 && killAt < pc.got.indexOf(sent2) && !svc.chats.live(A) && svc.chats.view(A).state === 'ended', 'the PC is asked only after the chat has gone, and the server\'s record says it ended');
  ok(JSON.stringify(sent2.confirm) === JSON.stringify([`chat:${A}`]), 'a confirmation counts only for a copy that was named for removal', JSON.stringify(sent2.confirm));
  const res2 = Object.fromEntries(d2.clean.results.map(r => [r.id, r]));
  ok(res2[`chat:${A}`].ok && res2[`chat:${A}`].freed === 5000 && res2['chat:nope'].refused === 'not-found', 'each copy is answered for: removed with what it freed, or refused with the reason', JSON.stringify(d2.clean.results));
  ok(res2['chat:feedfeedfeedfeed'].refused === 'work-unknown' && Array.isArray(sent2.known) && !sent2.known.includes('feedfeedfeedfeed') && sent2.known.includes(A) && sent2.known.includes(B),
    'a copy of a chat the server has no record of is NOT removed without a confirmation, though the PC saw no work in it: the PC is told which chats the server knows', JSON.stringify([res2['chat:feedfeedfeedfeed'], sent2.known]));
  ok(d2.clean.freed === 5000 && d2.clean.disk.free === 6e9, 'the total freed and the disk afterwards are said', JSON.stringify(d2.clean));
  ok(res2[`chat:${A}`].title === 'Billing work' && svc.chats.view(A).title === 'Billing work', 'a chat that is closed still has its name: its record kept the title its screen had', JSON.stringify(res2[`chat:${A}`]));
  // The server's records agree.
  const va = svc.chats.view(A);
  ok(!!va.folderRemovedAt && va.state === 'ended', 'the chat whose folder was removed is marked so on its record', JSON.stringify(va));
  const after = await call({ action: 'worker-storage-status', id: kNew.id });
  ok(!of(after, `chat:${A}`), 'the report no longer lists what went');
  // Resuming it: its folder is prepared again on the PC, and the mark goes.
  const again = await ui.create('proj', { id: A, where: `worker:${kNew.id}`, sessionMode: 'new' });
  await until(() => pc.got.filter(m => m.type === 'chat.spawn' && m.chat === A).length === 2);
  pc.send({ type: 'chat.started', chat: A, pid: 8 });
  await until(() => svc.chats.view(A)?.state === 'running');
  ok(again.ok && again.id === A && !svc.chats.view(A).folderRemovedAt, 'resuming that chat starts it on the PC again (the folder is made anew there), and the mark is gone', JSON.stringify(svc.chats.view(A)));
  const toldA = await until(() => (ui.history(A)?.messages || []).find(m => m.kind === 'notice' && /folder on Desk PC was removed \(\d{4}-\d\d-\d\d\), so it has been made again/.test(m.text)));
  ok(!!toldA, 'and the chat says once that its folder was removed and made again', JSON.stringify((ui.history(A)?.messages || []).map(m => m.text)));
  ok(svc.chats.view(A).lastPull === null, 'it is a new life of the chat there: no last pull carried over');
  pc.running.add(A);

  // A copy chat: what was copied to the PC for it is no longer on record.
  ok(svc.jobs.copiedTo(kNew.id, 'plain') > 0, 'copies.json knows what was copied to that PC for the project');
  ui.close(B);
  await until(() => !svc.chats.live(B));
  const c3 = await call({ action: 'worker-storage-clean', id: kNew.id, stale: { finished: true }, caches: { all: true, own: true } });
  const d3 = await until(() => events.find(e => e.clean && e.clean.req === c3.clean.req && e.clean.state === 'done'));
  const sent3 = pc.of('storage.clean').at(-1);
  ok(JSON.stringify(sent3.stale.over) === JSON.stringify([B]) && !('days' in sent3.stale) && sent3.caches.all === true && sent3.caches.own === true, 'finished chats: the server names the chats that are over (not the one that runs), and the caches are asked for', JSON.stringify(sent3));
  ok(Array.isArray(sent3.pulled) && !sent3.pulled.includes(A), 'and the chats whose work it has (never a running one)');
  ok(d3.clean.results.some(r => r.id === `chat:${B}` && r.ok) && d3.clean.results.some(r => r.id === 'temp:pieces' && r.freed === 700), 'the finished chat\'s copy and the temporary files went', JSON.stringify(d3.clean.results));
  ok(svc.jobs.copiedTo(kNew.id, 'plain') === 0 && !(`${kNew.id}:plain` in JSON.parse(readFileSync(join(dir, 'data', 'workers', 'copies.json'), 'utf8'))), 'copies.json no longer claims files are on that PC');
  ok(!!svc.chats.view(B).folderRemovedAt, 'and that chat is marked too');
  const days = await call({ action: 'worker-storage-clean', id: kNew.id, stale: { days: 30 } });
  await until(() => events.find(e => e.clean && e.clean.req === days.clean.req && e.clean.state === 'done'));
  ok(pc.of('storage.clean').at(-1).stale.days === 30 && !('over' in pc.of('storage.clean').at(-1).stale), 'older than N days: the age is passed on, and no list of finished chats');

  // ── What only the server knows also holds in a cleanup (not only in the report) ──
  const cleanAndWait = async (body) => {
    await until(() => { const x = svc.storage.status(kNew.id); return !(x.scan && x.scan.state === 'running') && !(x.clean && x.clean.state === 'running'); });
    const r = await call({ action: 'worker-storage-clean', id: kNew.id, ...body });
    if (!r.ok) return { results: [], error: r.error, answer: r };
    const d = await until(() => events.find(e => e.clean && e.clean.req === r.clean.req && e.clean.state !== 'running'));
    const sent = pc.of('storage.clean').find(m => m.req === r.clean.req);
    return { results: (d && d.clean.results) || [], by: Object.fromEntries(((d && d.clean.results) || []).map(x => [x.id, x])), sent, answer: r, clean: d && d.clean };
  };
  const endOnPc = async (id) => { ui.close(id); await until(() => svc.chats.view(id)?.state === 'ended'); };
  // (1) A chat that is over, held by a factory run that is still going: a parked step, to be started again in that folder.
  const H = await chatOn(pc, kNew, 'proj', { source: 'git', bytes: 1200 });
  await endOnPc(H);
  heldByRun.add(H);
  const scanAndWait = async () => {
    await until(() => { const x = svc.storage.status(kNew.id); return !(x.scan && x.scan.state === 'running') && !(x.clean && x.clean.state === 'running'); });
    const r = await call({ action: 'worker-storage', id: kNew.id });
    return until(() => { const x = svc.storage.status(kNew.id); return x.scan && r.scan && x.scan.req === r.scan.req && x.scan.state === 'done' ? x : null; });
  };
  const hRow = of(await scanAndWait(), `chat:${H}`);
  // (2) A chat whose last pull the server could not take in, though the PC saw nothing left to bring.
  const P = await chatOn(pc, kNew, 'proj', { source: 'git', bytes: 700 });
  pc.failPull.add(P);
  const notTaken = await svc.chats.pull(P);
  await endOnPc(P);
  ok(notTaken.ok === false && svc.chats.view(P).lastPull.ok === false && pc.of('chat.pulled').length === 0, 'a pull the server could not take in is on its record, and the PC is not told it was brought back', JSON.stringify(notTaken));
  for (const [how, body] of [['named, not confirmed', { copies: [`chat:${H}`, `chat:${P}`, 'chat:feedfeedfeedfeed'] }], ['older than N days', { stale: { days: 0.0001 } }], ['everything finished', { stale: { finished: true } }], ['caches of every copy', { caches: { all: true } }]]) {
    const r = await cleanAndWait(body);
    ok(r.sent && r.sent.inUse.includes(`chat:${H}`) && r.sent.inUse.includes(`chat:${A}`) && r.sent.work.includes(P) && !r.sent.pulled.includes(P) && !r.sent.pulled.includes(H) && !r.sent.known.includes('feedfeedfeedfeed') && r.sent.known.includes(H),
      `${how}: the PC is told what the server knows (in use by a live run, work that is not here, the chats it has a record of)`, JSON.stringify(r.sent));
    ok(['chat:' + H, 'chat:' + P, 'chat:feedfeedfeedfeed'].every(id => pc.copies.some(c => c.id === id)) && !r.results.some(x => x.ok && x.action === 'delete'), `${how}: none of the three folders is removed`, JSON.stringify(r.results));
  }
  const named3 = await cleanAndWait({ copies: [`chat:${H}`, `chat:${P}`, 'chat:feedfeedfeedfeed'] });
  ok(named3.by[`chat:${H}`].refused === 'in-use' && named3.by[`chat:${P}`].refused === 'work' && named3.by['chat:feedfeedfeedfeed'].refused === 'work-unknown', 'each is refused for its own reason: in use, work, work unknown', JSON.stringify(named3.results));
  ok(hRow.inUse === true && hRow.factory.alive === true, 'the same that the report shows');
  const fin = await cleanAndWait({ stale: { finished: true } });
  ok(!fin.sent.stale.over.includes(H) && fin.sent.stale.over.includes(P) && fin.by[`chat:${P}`].refused === 'work', '"everything finished" leaves out the chat a live run holds, and the one whose work is not here is refused and said', JSON.stringify([fin.sent.stale, fin.results]));
  // Confirmed by name: work goes as asked; in use by a live run stays refused, and its chat is not ended.
  const conf = await cleanAndWait({ copies: [`chat:${H}`, `chat:${P}`, 'chat:feedfeedfeedfeed'], confirm: [`chat:${H}`, `chat:${P}`, 'chat:feedfeedfeedfeed'] });
  ok(conf.by[`chat:${H}`].refused === 'in-use' && conf.by[`chat:${P}`].ok === true && conf.by['chat:feedfeedfeedfeed'].ok === true && conf.answer.ending.length === 0, 'confirmed by name: the two with work go; the one a live run holds is still refused', JSON.stringify(conf.results));
  // The run is over: now it can go.
  heldByRun.delete(H);

  // ── "Brought back" means the server has it: the PC is told only then ──
  const K = await chatOn(pc, kNew, 'proj', { source: 'git', bytes: 300 });
  const good = await svc.chats.pull(K);
  const askedK = pc.of('chat.pull').filter(m => m.chat === K).at(-1);
  const toldK = await until(() => pc.of('chat.pulled').find(m => m.chat === K));
  ok(good.ok === true && toldK && toldK.req === askedK.req, 'a pull the server has put in place is acknowledged to the PC (chat.pulled, with the pull\'s req)', JSON.stringify([good, toldK]));
  // A run's pull that cannot be put in place (its worktree is not there): nothing is acknowledged, nothing looks brought back.
  const before = pc.of('chat.pulled').length;
  const intoRun = await svc.chats.pull(K, { intoWorktree: join(dir, 'no-such-worktree'), branch: 'factory/x' });
  await sleep(150);
  ok(intoRun.ok === false && pc.of('chat.pulled').length === before, 'a run\'s pull the server could not put in place is not acknowledged', JSON.stringify(intoRun));
  ok(!oldPc.got.some(m => m.type === 'chat.pulled'), 'and an older PC app is never sent the new message');
  await endOnPc(K);

  // ── "Everything finished" reaches every chat of the PC, not the newest 50 ──
  {
    const many = [];
    for (let i = 0; i < 56; i++) {
      const id = 'e' + String(i).padStart(15, '0');
      await svc.chats.launch(`worker:${kNew.id}`, { chatId: id, project: 'proj', cwd: proj });
      pc.send({ type: 'chat.started', chat: id, pid: 100 + i });
      many.push(id);
      pc.copies.push({ id: `chat:${id}`, kind: 'chat', chat: id, project: 'proj', source: 'git', folder: `proj@${id}`, bytes: 10, files: 1, cacheBytes: 0, caches: [], usedAt: 1, work: 'no' });
    }
    await until(() => many.every(id => svc.chats.view(id)?.state === 'running'));
    for (const id of many) pc.send({ type: 'chat.exit', chat: id, code: 0, signal: null });
    await until(() => many.every(id => svc.chats.view(id)?.state === 'ended'));
    const r = await cleanAndWait({ stale: { finished: true } });
    const gone = many.filter(id => r.by[`chat:${id}`] && r.by[`chat:${id}`].ok);
    ok(many.every(id => r.sent.stale.over.includes(id)) && gone.length === 56 && !pc.copies.some(c => many.includes(c.chat)), `56 chats ended on one PC: all 56 are named as over and their folders go (${gone.length})`, JSON.stringify(r.sent.stale.over.length));
    ok(many.every(id => !!svc.chats.view(id).folderRemovedAt) && r.sent.known.length >= 56, 'and every one of their records is marked');
  }

  // ── A chat's record is kept while its folder is still on its PC, however many newer chats there are ──
  // The server kept the newest 200 records, whatever they were of. The folder
  // of an older chat then had no record: "the server has no record of this
  // chat", work unknown, never named by "everything finished", refused by
  // "older than N days", gone only when confirmed by name. Those oldest
  // folders are what a cleanup is mostly for.
  {
    const chatsFile = join(dir, 'data', 'workers', 'chats.json');
    // (A save is written half a second after the change that asked for it.)
    const saved = async () => { await sleep(900); return JSON.parse(readFileSync(chatsFile, 'utf8')).chats; };
    const folderOf = (id) => ({ id: `chat:${id}`, kind: 'chat', chat: id, project: 'proj', source: 'git', folder: `proj@${id}`, bytes: 10, files: 1, cacheBytes: 0, caches: [], usedAt: 1, work: 'no' });
    const run = async (ids, withFolder) => {
      for (const [i, id] of ids.entries()) {
        await svc.chats.launch(`worker:${kNew.id}`, { chatId: id, project: 'proj', cwd: proj });
        pc.send({ type: 'chat.started', chat: id, pid: 1000 + i });
        if (withFolder) pc.copies.push(folderOf(id));
      }
      await until(() => ids.every(id => svc.chats.view(id)?.state === 'running'));
      for (const id of ids) pc.send({ type: 'chat.exit', chat: id, code: 0, signal: null });
      await until(() => ids.every(id => svc.chats.view(id)?.state === 'ended'));
    };
    const noFolder = (c) => !!(c.folderRemovedAt || c.noFolderAt);
    // The oldest: 24 chats whose folders stay on the PC, then one whose folder is gone.
    const old = Array.from({ length: 24 }, (_, i) => 'a' + String(i).padStart(15, '0'));
    const lost = 'b000000000000000';
    await run(old, true);
    await run([lost], false);
    // Two that never got as far as running there: one left a folder behind (prepared, then claude did not start), one did not.
    const half = 'd000000000000001', never = 'd000000000000002';
    for (const id of [half, never]) {
      await svc.chats.launch(`worker:${kNew.id}`, { chatId: id, project: 'proj', cwd: proj });
      pc.send({ type: 'chat.refused', chat: id, error: 'claude did not start' });
    }
    await until(() => [half, never].every(id => svc.chats.view(id)?.state === 'ended'));
    pc.copies.push(folderOf(half));
    // Then 230 newer chats, each with no folder left (a full report of the PC does not list them).
    const newer = Array.from({ length: 230 }, (_, i) => 'c' + String(i).padStart(15, '0'));
    await run(newer, false);
    const full = await scanAndWait();
    // (Only those still on record can be marked: before, the oldest had been dropped by now, the ones with folders too.)
    const onRecord = (id) => svc.chats.view(id);
    ok(!!full && newer.filter(onRecord).length >= 200 && newer.filter(onRecord).every(id => !!onRecord(id).folderRemovedAt) && old.filter(onRecord).every(id => !onRecord(id).folderRemovedAt), 'a full report marks the chats it does not list, and leaves those whose folder it lists', JSON.stringify(full && full.scan));
    const after = await saved();
    const ids = new Set(after.map(c => c.chat));
    const loose = after.filter(noFolder);
    ok(after.length > 200 && old.every(id => ids.has(id)), `with more than 200 chats on record, the 24 oldest still have theirs: their folders are on the PC (${after.length} records)`, JSON.stringify({ records: after.length, kept: old.filter(id => ids.has(id)).length }));
    ok(loose.length === 200 && !ids.has(lost) && newer.slice(0, 30).every(id => !ids.has(id)) && newer.slice(-200).every(id => ids.has(id)), 'the bound holds for the rest: the newest 200 records with no folder left stay, older ones go as before', JSON.stringify({ loose: loose.length, lost: ids.has(lost), firstNewer: ids.has(newer[0]) }));
    const recHalf = after.find(c => c.chat === half), recNever = after.find(c => c.chat === never);
    ok(!!recHalf && !recHalf.noFolderAt && !recHalf.folderRemovedAt && (!recNever || !!recNever.noFolderAt), 'a chat that never ran there: its record stays while the folder it left is on the PC, and is like any old record when it left none', JSON.stringify({ recHalf: recHalf && { noFolderAt: recHalf.noFolderAt }, recNever: recNever && { noFolderAt: recNever.noFolderAt } }));
    console.log(`      (a record is about ${Math.round(JSON.stringify(after).length / after.length)} bytes in chats.json; ${after.length} records are ${Math.round(JSON.stringify(after, null, 1).length / 1024)} KB as written)`);
    // The lists the screens show do not grow with it.
    ok(svc.chats.list({ workerId: kNew.id }).length === 50 && svc.chats.all({ workerId: kNew.id }).length === after.filter(c => c.workerId === kNew.id).length, 'the list a screen shows is still the newest 50; only a cleanup reads them all');
    // A reload: they are still there.
    const again = make();
    ok(old.every(id => { const v = again.chats.view(id); return !!v && v.state === 'ended' && !v.folderRemovedAt; }) && again.chats.view(lost) === null, 'after a restart of the server the old chats\' records are still there (and the one that was dropped is not back)');
    again.dispose();
    // The report knows them, so a cleanup may take them without anyone confirming by name.
    const rows = (await scanAndWait()).report.copies;
    ok(old.every(id => { const c = rows.find(x => x.id === `chat:${id}`); return c && c.known === true && c.work === 'no' && c.state !== 'unknown'; }), 'the report shows each of those old folders as a chat the server knows, with no work left');
    // "Everything finished", with half of them on the PC...
    const first = old.slice(0, 12), second = old.slice(12);
    const aside = pc.copies.filter(c => second.includes(c.chat) || c.chat === half);
    pc.copies = pc.copies.filter(c => !aside.includes(c));
    const fin = await cleanAndWait({ stale: { finished: true } });
    ok(first.every(id => fin.sent.stale.over.includes(id) && fin.sent.known.includes(id) && fin.by[`chat:${id}`] && fin.by[`chat:${id}`].ok) && (fin.sent.confirm || []).length === 0 && !pc.copies.some(c => first.includes(c.chat)),
      '"everything finished" names the old chats and their folders go, with nothing confirmed by name', JSON.stringify({ over: first.filter(id => fin.sent.stale.over.includes(id)).length, refused: fin.results.filter(x => !x.ok).slice(0, 3) }));
    // ...and "older than N days" with the other half.
    pc.copies.push(...aside.filter(c => c.chat !== half));
    const days = await cleanAndWait({ stale: { days: 30 } });
    ok(days.sent.stale.days === 30 && !days.sent.stale.over && second.every(id => days.sent.known.includes(id) && days.by[`chat:${id}`] && days.by[`chat:${id}`].ok) && (days.sent.confirm || []).length === 0 && !days.results.some(x => x.refused === 'work-unknown'),
      '"older than 30 days" takes the others the same way: known to the server, none refused as "work unknown"', JSON.stringify({ known: second.filter(id => days.sent.known.includes(id)).length, refused: days.results.filter(x => !x.ok).slice(0, 3) }));
    // Their folders are gone now: their records are old records like any other, and go past the bound.
    const later = await saved();
    const laterIds = new Set(later.map(c => c.chat));
    ok(later.filter(noFolder).length === 200 && old.every(id => !laterIds.has(id)), 'once their folders are gone, those records are past the bound and go', JSON.stringify({ loose: later.filter(noFolder).length, oldLeft: old.filter(id => laterIds.has(id)).length }));
    // A folder whose record was dropped BEFORE this (the server cannot get it back): still "no record", still only by name.
    pc.copies.push(folderOf(lost));
    const un = (await scanAndWait()).report.copies.find(c => c.id === `chat:${lost}`);
    const tryLost = await cleanAndWait({ stale: { finished: true } });
    const byName = await cleanAndWait({ copies: [`chat:${lost}`], confirm: [`chat:${lost}`] });
    ok(un && un.known === false && un.work === 'unknown' && !tryLost.sent.stale.over.includes(lost) && pc.copies.some(c => c.chat === lost) === false && byName.by[`chat:${lost}`].ok && !(tryLost.by[`chat:${lost}`] && tryLost.by[`chat:${lost}`].ok),
      'a folder whose record was already dropped stays "work unknown": "everything finished" leaves it, and it goes only when confirmed by name', JSON.stringify({ un, tried: tryLost.by[`chat:${lost}`], byName: byName.by[`chat:${lost}`] }));
    // A PC that is removed from the server: nothing can be asked of it again, so its chats' records are old records like any other.
    const kGone = joinPc('Gone PC', 'dev-gone');
    const gonePc = fakePc(kGone.key);
    await gonePc.ready;
    await until(() => gonePc.of('welcome')[0]);
    const X = 'f000000000000001';
    await svc.chats.launch(`worker:${kGone.id}`, { chatId: X, project: 'proj', cwd: proj });
    gonePc.send({ type: 'chat.started', chat: X, pid: 5 });
    await until(() => svc.chats.view(X)?.state === 'running');
    gonePc.send({ type: 'chat.exit', chat: X, code: 0, signal: null });
    await until(() => svc.chats.view(X)?.state === 'ended');
    const withX = await saved();
    await call({ action: 'remove', id: kGone.id });
    svc.chats.folderRemoved(newer[229]);   // (any change: the records are written again)
    const withoutPc = await saved();
    ok(withX.length === later.length + 1 && withX.some(c => c.chat === X) && withoutPc.length === later.length && withoutPc.some(c => c.chat === X),
      'a chat on a PC that is then removed from the server: its record no longer stands outside the bound (the newest 200 stay, it among them)', JSON.stringify({ before: later.length, withX: withX.length, after: withoutPc.length }));
    try { gonePc.ws.close(); } catch { /* gone */ }
  }

  // ── A cleanup whose answer is lost: the records follow from the next full report ──
  {
    const L = await chatOn(pc, kNew, 'proj', { source: 'git', bytes: 400 });
    await endOnPc(L);
    const first = svc.chats.view(L);
    // The PC removes the folder, and its link drops before it can say so.
    pc.answers = false;
    const cut = await call({ action: 'worker-storage-clean', id: kNew.id, copies: [`chat:${L}`] });
    await until(() => pc.of('storage.clean').some(m => m.req === cut.clean.req));
    pc.copies = pc.copies.filter(c => c.chat !== L);
    const kept = { copies: pc.copies, running: pc.running };
    pc.ws.close();
    const lost = await until(() => events.find(e => e.clean && e.clean.req === cut.clean.req && e.clean.state === 'failed'));
    ok(lost && lost.clean.error === 'The PC went offline.' && !svc.chats.view(L).folderRemovedAt, 'the link drops while the PC is cleaning: the cleanup ends as failed, and nothing is known yet', JSON.stringify(lost && lost.clean));
    const scansBefore = events.filter(e => e.scan && e.scan.state === 'done').length;
    pc = fakePc(kNew.key);
    pc.copies = kept.copies; pc.running = kept.running;
    await pc.ready;
    await until(() => events.filter(e => e.scan && e.scan.state === 'done').length > scansBefore);
    ok(!!svc.chats.view(L).folderRemovedAt, 'back online, the PC is asked what is there by itself, and the chat whose folder is gone is marked', JSON.stringify(svc.chats.view(L)));
    // Started again: a new life (its own branch and worktree), as after a cleanup that did answer.
    const again2 = await ui.create('proj', { id: L, where: `worker:${kNew.id}`, sessionMode: 'new' });
    await until(() => pc.got.some(m => m.type === 'chat.spawn' && m.chat === L));
    pc.send({ type: 'chat.started', chat: L, pid: 9 });
    await until(() => svc.chats.view(L)?.state === 'running');
    pc.running.add(L);
    pc.copies.push({ id: `chat:${L}`, kind: 'chat', chat: L, project: 'proj', source: 'git', folder: `proj@${L}`, bytes: 400, files: 4, cacheBytes: 0, caches: [], usedAt: 2, work: 'no' });
    const back = await svc.chats.pull(L);
    ok(again2.ok && !svc.chats.view(L).folderRemovedAt && first.state === 'ended' && back.ok && /-2$/.test(back.branch) && /-2$/.test(back.worktree), 'started again it is a new life: its work comes back beside the earlier one (branch and worktree ...-2)', JSON.stringify(back));
    // A folder that is still there is never marked; a partial report marks nothing.
    const M = await chatOn(pc, kNew, 'proj', { source: 'git', bytes: 50 });
    await endOnPc(M);
    const realReport = pc.report;
    pc.report = () => ({ ...realReport(), partial: true, copies: realReport().copies.filter(c => c.chat !== M) });
    await call({ action: 'worker-storage', id: kNew.id });
    await until(() => { const x = svc.storage.status(kNew.id); return x.scan && x.scan.state === 'done' && x.report.partial === true; });
    ok(!svc.chats.view(M).folderRemovedAt, 'a partial report (the scan was cut short) proves nothing about what is missing: nothing is marked');
    pc.report = realReport;
  }

  // ── A chat is never marked "folder removed" while its folder is there ──
  {
    const idle = () => until(() => { const x = svc.storage.status(kNew.id); return !(x.scan && x.scan.state === 'running') && !(x.clean && x.clean.state === 'running'); });
    const copyOf = (id) => ({ id: `chat:${id}`, kind: 'chat', chat: id, project: 'proj', source: 'git', folder: `proj@${id}`, bytes: 60, files: 1, cacheBytes: 0, caches: [], usedAt: 3, work: 'no' });
    // (1) Its folder goes early in a cleanup; it is started again while the cleanup removes others; the final answer repeats every result.
    const X = await chatOn(pc, kNew, 'proj', { source: 'git', bytes: 60 });
    const Y = await chatOn(pc, kNew, 'proj', { source: 'git', bytes: 60 });
    await endOnPc(X); await endOnPc(Y);
    await idle();
    pc.holdCleaned = true;
    const both = await call({ action: 'worker-storage-clean', id: kNew.id, copies: [`chat:${X}`, `chat:${Y}`] });
    await until(() => svc.chats.view(X).folderRemovedAt && svc.chats.view(Y).folderRemovedAt && pc.releaseCleaned);
    ok(both.ok && svc.storage.status(kNew.id).clean.state === 'running', 'each removal is on the records as the PC reports it, while the cleanup is still at work');
    const xAgain = await ui.create('proj', { id: X, where: `worker:${kNew.id}`, sessionMode: 'new' });
    await until(() => pc.got.filter(m => m.type === 'chat.spawn' && m.chat === X).length === 2);
    pc.send({ type: 'chat.started', chat: X, pid: 31 });
    await until(() => svc.chats.view(X)?.state === 'running');
    pc.running.add(X); pc.copies.push(copyOf(X));
    const unmarked = !svc.chats.view(X).folderRemovedAt;
    pc.holdCleaned = false;
    const answer = pc.releaseCleaned; pc.releaseCleaned = null; answer();
    const doneBoth = await until(() => events.find(e => e.clean && e.clean.req === both.clean.req && e.clean.state === 'done'));
    await idle();
    ok(xAgain.ok && unmarked && doneBoth && doneBoth.clean.results.length === 2 && !svc.chats.view(X).folderRemovedAt && svc.chats.view(X).state === 'running' && !!svc.chats.view(Y).folderRemovedAt,
      'a chat started again during the cleanup is not marked again by the cleanup\'s final answer; the other one stays marked', JSON.stringify([svc.chats.view(X), svc.chats.view(Y).folderRemovedAt]));
    await endOnPc(X);
    await scanAndWait();
    ok(!svc.chats.view(X).folderRemovedAt, 'nor after it has ended, since its folder is in the report');

    // (2) A chat starts and ends while a scan is under way: the PC listed its folders before this one was made.
    await idle();
    pc.holdReport = true;
    const asked = await call({ action: 'worker-storage', id: kNew.id });
    await until(() => pc.releaseReport);
    const Z = await chatOn(pc, kNew, 'proj', { source: 'git', bytes: 60 });
    await endOnPc(Z);
    pc.holdReport = false;
    const send = pc.releaseReport; pc.releaseReport = null; send();
    const seen = await until(() => { const x = svc.storage.status(kNew.id); return x.scan && x.scan.req === asked.scan.req && x.scan.state === 'done' ? x : null; });
    ok(asked.started && seen && !of(seen, `chat:${Z}`) && svc.chats.view(Z).state === 'ended' && !svc.chats.view(Z).folderRemovedAt, 'a chat that started after the scan was asked for is not in its report, and is NOT marked for that', JSON.stringify(svc.chats.view(Z)));
    // A later full report decides: with its folder it stays unmarked, without it the mark comes.
    await scanAndWait();
    ok(!svc.chats.view(Z).folderRemovedAt, 'the next report lists its folder: still not marked');
    pc.copies = pc.copies.filter(c => c.chat !== Z);
    await scanAndWait();
    ok(!!svc.chats.view(Z).folderRemovedAt, 'and once a full report taken after it began no longer has its folder, it is marked');
  }

  // ── Who may ask, and of whom ──
  const no = await call({ action: 'worker-storage', id: kNew.id }, false);
  ok(no.httpStatus === 403 && no.ok === false, 'a collaborator is refused (the workers are the owner\'s)', JSON.stringify(no));
  const none = await call({ action: 'worker-storage', id: 'w-nope' });
  ok(none.ok === false && none.httpStatus === 404, 'an unknown PC is a 404');

  // ── An older PC app ──
  const o1 = await call({ action: 'worker-storage', id: kOld.id });
  ok(o1.ok === true && o1.started === false && o1.needsUpdate === true && o1.note === 'The PC app on Old PC needs an update to report and clean its storage.' && o1.supported === false, 'a PC app without the cap: it says the app needs an update, and asks nothing of it', JSON.stringify(o1));
  const o2 = await call({ action: 'worker-storage-clean', id: kOld.id, caches: { own: true } });
  ok(o2.ok === false && o2.needsUpdate === true && /needs an update/.test(o2.error), 'and a cleanup there answers the same');
  await sleep(80);
  ok(!oldPc.got.some(m => String(m.type).startsWith('storage.')), 'nothing new was sent to the older PC app');

  // ── A PC that does not answer; then one that is offline ──
  pc.ws.close();
  await until(() => !svc.list().workers.find(w => w.id === kNew.id).online);
  const off = await call({ action: 'worker-storage', id: kNew.id });
  ok(off.ok === true && off.offline === true && off.started === false && off.report && off.reportAt && /Desk PC is offline/.test(off.note), 'a PC that is offline: the last report with its time, and why there is nothing new', JSON.stringify({ ...off, report: !!off.report }));
  const offClean = await call({ action: 'worker-storage-clean', id: kNew.id, caches: { own: true } });
  ok(offClean.ok === false && offClean.offline === true && offClean.error === 'Desk PC is offline.', 'a cleanup answers that the PC is offline', JSON.stringify(offClean));

  // A scan or cleanup the PC never answers is given up, and said.
  pc = fakePc(kNew.key, { answers: false });
  await pc.ready;
  await until(() => svc.list().workers.find(w => w.id === kNew.id).online);
  const { createWorkerStorage } = await import('../src/workers-storage.js');
  const said = [];
  const lone = createWorkerStorage({
    dataDir: join(dir, 'data2'), worker: (id) => ({ id, name: 'Desk PC', online: true, caps: ['storage'] }), sendTo: () => true,
    chats: { view: () => null, live: () => false, list: () => [] }, jobs: { list: () => [] }, onEvent: (id, st2) => said.push(st2), answerMs: 120,
  });
  const l1 = lone.scan('w1');
  ok(l1.started === true, 'a scan is started');
  const gave = await until(() => said.find(x => x.scan && x.scan.state === 'failed'), 30000);
  ok(gave && gave.scan.error === 'The PC did not answer.', 'a PC that never answers: the scan is given up, and said', JSON.stringify(gave && gave.scan));
  // Its link drops in the middle.
  const l2 = lone.scan('w1');
  lone.onDrop('w1');
  ok(l2.started === true && lone.status('w1').scan.state === 'failed' && lone.status('w1').scan.error === 'The PC went offline.', 'a PC that goes offline in the middle: said at once');
  // A report that says a pull failed on the server: its "no work" is not believed.
  const lone2 = createWorkerStorage({
    dataDir: join(dir, 'data3'), worker: (id) => ({ id, name: 'Desk PC', online: true, caps: ['storage'] }), sendTo: () => true,
    chats: { view: (c) => (c === 'c1' ? { chat: 'c1', workerId: 'w1', project: 'proj', state: 'ended', lastPull: { at: '2026-01-01T00:00:00Z', ok: false, error: 'conflict' } } : null), live: () => false, list: () => [] },
    jobs: { list: () => [{ project: 'proj', state: 'running', running: true }, { project: 'other', state: 'done', running: false }] },
    describeChat: () => ({ title: 'T', state: 'parked', factory: { run: 'run_1', name: 'Stage A', alive: true } }),
  });
  const sc = lone2.scan('w1');
  lone2.onMessage({ id: 'w1' }, { type: 'storage.report', req: sc.scan.req, report: { copies: [{ id: 'chat:c1', kind: 'chat', chat: 'c1', project: 'proj', source: 'git', bytes: 1, work: 'no', inUse: false }, { id: 'clone:proj', kind: 'clone', project: 'proj', source: 'git', bytes: 2, work: 'no', inUse: false }], temp: [], total: 3 } });
  const r2 = lone2.status('w1').report.copies;
  ok(r2[0].work === 'yes' && /could not take it in/.test(r2[0].why) && r2[0].lastPull.ok === false && r2[0].state === 'parked', 'the PC noted a pull the server could not take in: the copy still holds work', JSON.stringify(r2[0]));
  ok(r2[0].inUse === true && r2[0].factory.run === 'run_1' && r2[0].factory.alive === true, 'a factory run that is alive holds its chat\'s folder: in use');
  ok(r2[1].inUse === true, 'the shared clone is in use while a job of that project runs on the PC');
  ok(lone2.status('w1').report.copies.find(c => c.id === 'clone:proj').inUse === true, '(a finished job of another project does not make that clone in use)');
  // The wait for the PC's answer starts again with every result; an answer that comes after it was given up still counts.
  {
    const marked = [];
    const sentMsgs = [];
    const slow = createWorkerStorage({
      dataDir: join(dir, 'data4'), worker: (id) => ({ id, name: 'Desk PC', online: true, caps: ['storage'] }), sendTo: (id, m) => { sentMsgs.push(m); return true; },
      chats: { view: (c) => ({ chat: c, workerId: 'w1', project: 'proj', state: 'ended', lastPull: null }), live: () => false, list: () => [], all: () => [], folderRemoved: (c) => { marked.push(c); return true; } },
      jobs: { list: () => [] }, answerMs: 2500,
    });
    const c = await slow.clean('w1', { copies: ['chat:s1', 'chat:s2', 'chat:s3'] });
    // (Each step is a second short of the wait, so a slow machine's late timers do not decide it.)
    for (const id of ['chat:s1', 'chat:s2']) { await sleep(1500); slow.onMessage({ id: 'w1' }, { type: 'storage.progress', req: c.clean.req, result: { id, action: 'delete', ok: true, freed: 5 } }); }
    await sleep(1500);
    ok(slow.status('w1').clean.state === 'running' && slow.status('w1').clean.results.length === 2, 'a cleanup that keeps reporting is not given up after the wait for one answer (4.5 s into a 2.5 s wait)', JSON.stringify(slow.status('w1').clean));
    ok(marked.includes('s1') && marked.includes('s2'), 'and each removal is on the server\'s records as soon as it is reported');
    await until(() => slow.status('w1').clean.state !== 'running');
    ok(slow.status('w1').clean.state === 'failed' && slow.status('w1').clean.error === 'The PC did not answer.' && sentMsgs.some(m => m.type === 'storage.scan'), 'silence for the whole wait: given up, and the PC is asked what is there now', JSON.stringify(slow.status('w1').clean));
    slow.onMessage({ id: 'w1' }, { type: 'storage.progress', req: c.clean.req, result: { id: 'chat:s3', action: 'delete', ok: true, freed: 5 } });
    slow.onMessage({ id: 'w1' }, { type: 'storage.cleaned', req: c.clean.req, results: [{ id: 'chat:s3', action: 'delete', ok: true, freed: 5 }], freed: 15 });
    ok(marked.includes('s3'), 'its late answer still counts: the chat whose folder it removed is marked');
    slow.dispose();
  }
  lone.dispose(); lone2.dispose();

  // ── A new server instance: the last report is still there ──
  const svc2 = make();
  const kept = svc2.storage.status(kNew.id);
  ok(kept.report && kept.reportAt && kept.online === false, 'after a restart the last report of each PC is still shown, with its time');
  svc2.dispose();

  exitCode = failed ? 1 : 0;
  try { pc.ws.close(); oldPc.ws.close(); } catch { /* gone */ }
  ui.closeAll();
  svc.dispose();
  await new Promise(r => server.close(r));
} catch (err) {
  console.log('FAIL  the test itself: ' + (err && err.stack ? err.stack : err));
  exitCode = 1;
} finally {
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* leave it */ }
}
console.log(failed || exitCode ? `\n${failed || 1} check(s) failed.` : '\nAll worker-storage checks passed.');
process.exit(exitCode);
