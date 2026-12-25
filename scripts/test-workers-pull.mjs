#!/usr/bin/env node
/**
 * test-workers-pull.mjs — "bring changes back" from a chat on a PC, looked at
 * first and in the background (src/workers-chats.js; specs/workers-protocol.md,
 * "Bringing work back: look, choose, cancel"), with a fake worker over a real
 * websocket, real git and real tars.
 *
 * Covers: the preview of a git chat and of a chat without git (a "100 MB"
 * file and a cache folder both shown and marked, the cache unticked, where it
 * would land); what is unticked stays on the PC and the rest arrives; the
 * choice is remembered and the next preview starts from it; the pull at a
 * turn end and the old 'chat-pull' action follow it; a factory run's pull is
 * never filtered; Start answers at once and a pull that outlasts a client's
 * patience ends as a success, with progress all the way; status for a client
 * whose request dropped; a second Start joins the running one; Cancel mid-way
 * leaves nothing (no temp files, no worktree change, no pc-changes change,
 * lastPull not a failure); an older worker (no preview: "needs an update",
 * everything comes, progress without a total); a PC with nothing to bring
 * back is no error and no log line; the API actions and the capability.
 *
 * The "100 MB" files are sparse and are never sent. Run: node scripts/test-workers-pull.mjs
 */
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, mkdirSync, existsSync, readdirSync, truncateSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import WebSocket from 'ws';

let failed = 0;
const ok = (c, l, extra = '') => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c ? '' : '  ' + String(extra).slice(0, 700))); if (!c) failed++; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 30000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(10); } return null; }

const dir = mkdtempSync(join(tmpdir(), 'workers-pull-'));
let exitCode = 1;
try {
  const projects = join(dir, 'projects');
  mkdirSync(projects, { recursive: true });
  // The server's pieces of a pull are kept in the temp folder: its own here, so "nothing left" can be seen.
  const TMP = join(dir, 'tmp');
  mkdirSync(TMP);
  process.env.TMPDIR = TMP; process.env.TMP = TMP; process.env.TEMP = TMP;
  process.env.DATA_DIR = join(dir, 'data');
  process.env.PROJECTS_DIR = projects;
  const { createWorkersService } = await import('../src/workers.js');
  const { createClaudeUiSessions } = await import('../src/claude-ui.js');
  const { pullBranch, pullLeaves, pullPaths, CAP_PULL_PREVIEW, PULL_LARGE_BYTES } = await import('../src/workers-chats.js');
  const { CAPABILITIES } = await import('../src/client-version.js');

  // ── The small rules ──
  ok(PULL_LARGE_BYTES === 10 * 1024 * 1024 && CAP_PULL_PREVIEW === 'pull-preview', 'large is 10 MB or more; the worker cap is pull-preview');
  ok(pullLeaves({ leave: [], take: [] }, { path: 'web/node_modules/', cache: true }) && !pullLeaves({ leave: [], take: ['web/node_modules/'] }, { path: 'web/node_modules/', cache: true }), 'a cache stays on the PC unless it was asked for');
  ok(!pullLeaves({ leave: [], take: [] }, { path: 'a/big.bin', large: true }) && pullLeaves({ leave: ['a/big.bin'], take: [] }, { path: 'a/big.bin' }) && pullLeaves({ leave: ['a/'], take: [] }, { path: 'a/big.bin' }) && !pullLeaves({ leave: ['a/big'], take: [] }, { path: 'a/big.bin' }), 'any other file comes unless it, or a folder above it, was unticked');
  ok(JSON.stringify(pullPaths(['a/b.txt', './c.txt', '/d.txt', '..\\e', 'x/../y', 7, '', 'a/b.txt'])) === '["a/b.txt","c.txt","d.txt"]', 'a choice from a client is a list of relative paths, nothing with ".."', JSON.stringify(pullPaths(['a/b.txt', './c.txt', '/d.txt', '..\\e', 'x/../y', 7, '', 'a/b.txt'])));

  // ── Two projects: one with git, one without ──
  const gitIn = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const proj = join(projects, 'proj');
  mkdirSync(proj, { recursive: true });
  const g = (...a) => gitIn(proj, ...a);
  g('init', '-q', '-b', 'main');
  g('config', 'core.autocrlf', 'false');
  writeFileSync(join(proj, 'a.txt'), 'one\n');
  writeFileSync(join(proj, 'b.txt'), 'two\n');
  g('add', '.'); g('commit', '-qm', 'first');
  const headSha = g('rev-parse', 'HEAD');
  g('remote', 'add', 'origin', 'git@github.com:someone/proj.git');
  const plain = join(projects, 'plain');
  mkdirSync(plain, { recursive: true });
  writeFileSync(join(plain, 'notes.txt'), 'plain\n');

  // ── The server ──
  const logs = [];
  const events = [];
  let svc;
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    if (!(await svc.handlePublic(req, res, path))) { res.writeHead(404); res.end(); }
  });
  server.on('upgrade', (req, socket, head) => { if (!svc.handleUpgrade(req, socket, head)) socket.destroy(); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  // What src/webapp.js does when the workers change: the chats' and terminals'
  // panes are looked at again, and the state is pushed to the clients when one
  // of them changed (here: noted, with what a client would then read).
  const pushes = [];
  let terms = null;
  const onWorkersChange = () => {
    try { if (ui.remoteChanged()) pushes.push({ at: Date.now(), kind: 'chat', panes: Object.fromEntries(ui.list().map(x => [x.id, x.pc ? x.pc.pulling : undefined])) }); } catch { /* not made yet */ }
    try { if (terms && terms.remoteChanged()) pushes.push({ at: Date.now(), kind: 'terminal', panes: Object.fromEntries(terms.list().map(x => [x.id, x.pc ? x.pc.pulling : undefined])) }); } catch { /* not made yet */ }
  };
  svc = createWorkersService({
    dataDir: join(dir, 'data'), serverVersion: 't', mcpApi: () => ({ url: base, key: 'k' }),
    log: (m) => logs.push(String(m)), onChange: onWorkersChange,
    onPull: (chat, pull) => events.push({ at: Date.now(), ...JSON.parse(JSON.stringify(pull)) }),
    // Every piece is said here (four times a second in real use); a PC that does not answer a preview is given up on after 0.6 s.
    chatsOptions: { pullProgressMs: 0, pullPreviewMs: 600 },
  });
  const ui = createClaudeUiSessions({ apiUrl: base, apiKey: 'k' });
  ui.setRemote({ launch: (w, o) => svc.chats.launch(w, o), status: (w, id) => svc.chats.status(w, id) });
  ui.onTurnEnd((id) => svc.chats.onTurnEnd(id));
  const api = async (body) => {
    const r = {};
    await svc.handleApi({ method: 'POST' }, null, '/api/workers', { principal: {}, isOwner: () => true, readBody: async () => JSON.stringify(body), json: (_res, b, status) => { r.body = b; r.status = status; } });
    return r.body;
  };

  // ── A fake PC: its chats' folders are real, and it sends what the worker would ──
  const CACHE = /(^|\/)(node_modules|\.venv)\//;
  const covers = (e, p) => (e.endsWith('/') ? p.startsWith(e) || p === e.slice(0, -1) : p === e);
  function fakeWorker(key, { preview = true } = {}) {
    const caps = ['info', 'terminal', 'pause', 'jobs', 'chats', ...(preview ? ['pull-preview'] : [])];
    const got = [];
    const ws = new WebSocket(base.replace('http', 'ws') + '/api/workers/link', { headers: { Authorization: 'Bearer ' + key } });
    const w = { ws, got, cancelled: new Set(), scenes: new Map(), sent: [] };
    w.send = (m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
    w.of = (type, chat) => got.filter(m => m.type === type && (!chat || m.chat === chat));
    w.pulls = (chat) => w.of('chat.pull', chat).filter(m => !m.preview);
    ws.on('message', (raw) => {
      const m = JSON.parse(raw.toString());
      got.push(m);
      if (m.type === 'chat.pullCancel') w.cancelled.add(m.req);
      if (m.type === 'chat.pull') { const s = w.scenes.get(m.chat); if (s) answer(w, m, s).catch((err) => console.log('fake PC: ' + err.message)); }
    });
    w.ready = new Promise((resolve) => ws.on('open', () => {
      w.send({ type: 'hello', proto: 1, version: '0.4.0', kind: 'headless', name: 'x', caps, chats: [], info: { os: 'linux', arch: 'x86_64', tools: { git: '2.4', claude: '2.1.300' }, allow: { chats: true, commands: true } } });
      resolve();
    }));
    return w;
  }
  /** Everything that changed in a fake PC's folder: [{ path, size, status }]. */
  function changesOf(s) {
    if (s.kind === 'git') {
      const z = (args) => execFileSync('git', args, { cwd: s.dir, encoding: 'utf8' }).split('\0').filter(Boolean);
      const changed = z(['diff', '--name-only', '-z', 'HEAD']).map(p => ({ path: p, status: 'changed' }));
      const added = z(['ls-files', '-z', '-o', '--exclude-standard']).map(p => ({ path: p, status: 'added' }));
      return [...changed, ...added].map(x => ({ ...x, size: statSync(join(s.dir, x.path)).size }));
    }
    return [...s.changed.map(p => ({ path: p, status: 'changed', size: statSync(join(s.dir, p)).size })), ...(s.removed || []).map(p => ({ path: p, status: 'removed', size: 0 }))];
  }
  /** As the worker folds them: a cache folder is one row. */
  function rowsOf(list) {
    const rows = [], caches = new Map();
    for (const x of list) {
      const m = x.path.match(CACHE);
      if (!m) { rows.push(x); continue; }
      const top = x.path.slice(0, m.index + m[0].length);
      const c = caches.get(top) || { path: top, dir: true, cache: true, files: 0, size: 0, status: 'added' };
      c.files++; c.size += x.size; caches.set(top, c);
    }
    return [...rows, ...caches.values()].sort((a, b) => (a.path < b.path ? -1 : 1));
  }
  async function answer(w, m, s) {
    if (m.preview) {
      s.previews = (s.previews || 0) + 1;
      if (!w.scenes.get(m.chat).answersPreview) return;
      const list = changesOf(s);
      const commits = s.kind === 'git' && Number(gitIn(s.dir, 'rev-list', '--count', `${m.base}..HEAD`)) > 0 ? { count: Number(gitIn(s.dir, 'rev-list', '--count', `${m.base}..HEAD`)), bytes: 512 } : null;
      w.send({ type: 'chat.preview', chat: m.chat, req: m.req, source: s.kind, commits, rows: rowsOf(list), more: null, files: list.length, bytes: list.reduce((n, x) => n + x.size, 0) + (commits ? commits.bytes : 0) });
      return;
    }
    // What stays behind, as the worker reads the request (nothing said: everything comes).
    const filtered = Array.isArray(m.leave) || m.leaveCaches === true;
    const skip = (p) => filtered && ((m.leave || []).some(e => covers(e, p)) || (m.leaveCaches && CACHE.test(p) && !(m.take || []).some(e => covers(e, p))));
    const come = changesOf(s).filter(x => !skip(x.path));
    const total = (n) => (w.scenes.get(m.chat).saysTotal ? n : undefined);
    const say = (msg) => { w.sent.push(msg); w.send(msg); };
    const count = w.scenes.get(m.chat).saysTotal ? come.filter(x => x.status !== 'removed').length : undefined;
    const pieces = (buf) => { const out = []; const n = Math.max(1, s.pieces || 1); const each = Math.max(1, Math.ceil(buf.length / n)); for (let i = 0; i < buf.length || !out.length; i += each) out.push(buf.subarray(i, i + each)); return out; };
    if (s.kind === 'git') {
      const head = gitIn(s.dir, 'rev-parse', 'HEAD');
      let bundle = Buffer.alloc(0);
      if (head !== m.base) {
        const bf = join(dir, `fake-${m.req}.bundle`);
        execFileSync('git', ['bundle', 'create', '-q', bf, 'HEAD', `^${m.base}`], { cwd: s.dir, stdio: 'pipe' });
        bundle = readFileSync(bf); rmSync(bf);
      }
      const added = come.filter(x => x.status === 'added').map(x => x.path);
      let patch = Buffer.alloc(0);
      if (come.length) {
        if (added.length) execFileSync('git', ['add', '-N', '--', ...added], { cwd: s.dir });
        patch = execFileSync('git', ['diff', '--binary', 'HEAD', '--', ...come.map(x => x.path)], { cwd: s.dir, maxBuffer: 64 * 1024 * 1024 });
        if (added.length) execFileSync('git', ['reset', '-q', '--', ...added], { cwd: s.dir });
      }
      const all = bundle.length + patch.length;
      if (bundle.length) say({ type: 'chat.bundle', chat: m.chat, req: m.req, seq: 0, b64: bundle.toString('base64'), last: true, head, total: total(all), count });
      const ps = pieces(patch);
      for (let i = 0; i < ps.length; i++) {
        if (s.slowMs) await sleep(s.slowMs);
        if (w.cancelled.has(m.req)) return;
        say({ type: 'chat.patch', chat: m.chat, req: m.req, seq: i, b64: ps[i].toString('base64'), last: i === ps.length - 1, total: total(all), count });
      }
      return;
    }
    let tar = Buffer.alloc(0);
    const files = come.filter(x => x.status !== 'removed').map(x => x.path);
    if (files.length) {
      const tf = join(dir, `fake-${m.req}.tar`);
      execFileSync('tar', ['-cf', tf, '-C', s.dir, ...files]);
      tar = readFileSync(tf); rmSync(tf);
    }
    const ps = pieces(tar);
    for (let i = 0; i < ps.length; i++) {
      if (s.slowMs) await sleep(s.slowMs);
      if (w.cancelled.has(m.req)) return;
      say({ type: 'chat.files', chat: m.chat, req: m.req, seq: i, b64: ps[i].toString('base64'), last: i === ps.length - 1, removed: i === ps.length - 1 ? come.filter(x => x.status === 'removed').map(x => x.path) : undefined, total: total(tar.length), count });
    }
  }

  const joinPc = (name, deviceId) => svc.act({ action: 'join-self', name, deviceId, kind: 'native', version: '1.30', os: 'linux' });
  const kNew = joinPc('New PC', 'dev-new');
  const kOld = joinPc('Old PC', 'dev-old');
  const pc = fakeWorker(kNew.key);
  const oldPc = fakeWorker(kOld.key, { preview: false });
  await pc.ready; await oldPc.ready;
  await until(() => pc.of('welcome')[0] && oldPc.of('welcome')[0]);

  /** A chat on a fake PC, started, with its folder there. */
  async function chatOn(w, key, project, scene) {
    const r = await ui.create(project, { where: `worker:${key.id}`, sessionMode: 'new' });
    if (!r.ok) throw new Error('chat: ' + r.error);
    await until(() => w.of('chat.spawn', r.id)[0]);
    if (project === 'plain') { w.send({ type: 'chat.manifest', chat: r.id, files: {} }); await until(() => w.of('chat.files', r.id).find(m => m.last && !m.req)); }
    w.send({ type: 'chat.started', chat: r.id, pid: 7 });
    await until(() => svc.chats.view(r.id)?.state === 'running');
    const s = { answersPreview: true, saysTotal: true, pieces: 1, slowMs: 0, ...scene(r.id) };
    w.scenes.set(r.id, s);
    return { id: r.id, s };
  }
  // The pieces of a pull are kept in the server's own folder, never in the shared temp folder.
  const PULL_TMP = join(dir, 'data', 'workers', 'pull-tmp');
  const tmpLeft = () => [...readdirSync(PULL_TMP), ...readdirSync(TMP).filter(n => n.startsWith('crundi-pull-'))];
  const lastOf = (id) => events.filter(e => e.chat === id).slice(-1)[0];
  const ended = (id, runId) => until(() => events.find(e => e.chat === id && e.id === runId && !['running', 'applying'].includes(e.state)), 60000);

  // ═══ A chat on a project with git ═══
  const G = await chatOn(pc, kNew, 'proj', (id) => {
    const d = join(dir, 'pc-git');
    execFileSync('git', ['clone', '-q', proj, d]);
    gitIn(d, 'config', 'core.autocrlf', 'false');
    gitIn(d, 'checkout', '-q', '-b', `pc/${id}`, headSha);
    writeFileSync(join(d, 'a.txt'), 'one\nchanged on the PC\n');
    writeFileSync(join(d, 'new.txt'), 'made on the PC\n');
    gitIn(d, 'add', '.'); gitIn(d, 'commit', '-qm', 'work on the PC');
    writeFileSync(join(d, 'b.txt'), 'two\nnot committed yet\n');
    mkdirSync(join(d, 'notes')); writeFileSync(join(d, 'notes', 'idea.md'), '# an idea\n');
    // A few hundred KB that really travel (for the bar), and a "100 MB" file that never does.
    mkdirSync(join(d, 'assets')); writeFileSync(join(d, 'assets', 'blob.txt'), Array.from({ length: 6000 }, (_, i) => `line ${i} ${Math.random().toString(36).slice(2)} ${Math.random().toString(36).slice(2)}`).join('\n') + '\n');
    mkdirSync(join(d, 'installers')); writeFileSync(join(d, 'installers', 'setup.bin'), ''); truncateSync(join(d, 'installers', 'setup.bin'), 100 * 1024 * 1024);
    mkdirSync(join(d, 'web', 'node_modules', 'pkg'), { recursive: true });
    writeFileSync(join(d, 'web', 'node_modules', 'pkg', 'index.js'), 'module.exports = 1;\n');
    writeFileSync(join(d, 'web', 'node_modules', 'pkg', 'package.json'), '{"name":"pkg"}\n');
    return { kind: 'git', dir: d };
  });
  const C = G.id;
  const pcHead = gitIn(G.s.dir, 'rev-parse', 'HEAD');
  const wt = join(dir, 'data', 'workers', 'worktrees', 'proj', C);
  const br = pullBranch('New PC', C);

  // ── The look first ──
  {
    const r = await api({ action: 'chat-pull-preview', chat: C });
    const pv = r && r.preview;
    ok(r && r.ok && pv && pv.supported === true && pv.pc === 'New PC' && pv.source === 'git' && !pv.nothing, 'chat-pull-preview: the PC says what would come', JSON.stringify(r).slice(0, 400));
    const ask = pc.of('chat.pull', C).find(m => m.preview);
    ok(ask && ask.preview === true && ask.base === headSha && typeof ask.req === 'string', 'the PC is asked with chat.pull { preview: true } and the chat\'s base', JSON.stringify(ask));
    const row = (p) => (pv.rows || []).find(x => x.path === p);
    ok(pv.commits && pv.commits.count === 1 && typeof pv.commits.bytes === 'number', 'commits come whole: one figure, how many and how big', JSON.stringify(pv.commits));
    ok(row('b.txt') && row('b.txt').status === 'changed' && row('b.txt').ticked && row('notes/idea.md').status === 'added' && row('notes/idea.md').size === 10, 'uncommitted and new files are listed one by one, each with its size', JSON.stringify(pv.rows));
    ok(row('installers/setup.bin') && row('installers/setup.bin').size === 100 * 1024 * 1024 && row('installers/setup.bin').large === true && row('installers/setup.bin').ticked === true, 'a 100 MB file is marked large, and still ticked', JSON.stringify(row('installers/setup.bin')));
    const nm = row('web/node_modules/');
    ok(nm && nm.cache === true && nm.dir === true && nm.files === 2 && nm.ticked === false && !nm.large, 'a cache folder is one row, marked, and unticked to begin with', JSON.stringify(nm));
    ok(!row('assets/blob.txt').large && !row('b.txt').cache, 'an ordinary file has neither mark');
    ok(pv.total && pv.total.files === 6 && pv.total.bytes > 100 * 1024 * 1024 && pv.largeBytes === PULL_LARGE_BYTES, 'the total of everything, and what counts as large', JSON.stringify(pv.total));
    ok(pv.destination && pv.destination.kind === 'branch' && pv.destination.branch === br && pv.destination.path === wt && pv.destination.project === 'proj', 'it says where it would land: the chat\'s review branch and its folder', JSON.stringify(pv.destination));
    ok(JSON.stringify(pv.choice) === '{"leave":[],"take":[]}', 'no choice was made for this chat yet', JSON.stringify(pv.choice));
    ok(!existsSync(wt) && tmpLeft().length === 0 && svc.chats.view(C).lastPull === null, 'looking changes nothing on the server');
  }

  // ── Start: answers at once; the pull outlasts a client's patience and still ends well ──
  let firstRun;
  {
    Object.assign(G.s, { pieces: 8, slowMs: 150 });
    events.length = 0;
    // What a client reads of the chat: the session list (GET /api/ui-sessions, the state push) and the chat's own meta events.
    const paneOf = (id) => ui.list().find(x => x.id === id);
    const metas = [];
    ui.on(C, (ev) => { if (ev && ev.type === 'meta' && ev.pc) metas.push(ev.pc.pulling); });
    await sleep(120);   // the pane as it is before, pushed
    ok(paneOf(C).pc && paneOf(C).pc.pulling === false, 'before: the chat\'s pane says no pull is under way (pc.pulling false)', JSON.stringify(paneOf(C).pc));
    pushes.length = 0; metas.length = 0;
    const t0 = Date.now();
    const r = await api({ action: 'chat-pull-start', chat: C, leave: ['installers/setup.bin'], take: [] });
    const took = Date.now() - t0;
    ok(r && r.ok && r.pull && r.pull.state === 'running' && r.pull.chat === C && r.pull.pc === 'New PC' && took < 10000, `chat-pull-start answers at once (${took} ms), with the run`, JSON.stringify(r));
    firstRun = r.pull.id;
    // A second client presses the button while it runs.
    await until(() => events.find(e => e.id === firstRun && e.receivedBytes > 0));
    const again = await api({ action: 'chat-pull-start', chat: C, leave: [], take: ['web/node_modules/'] });
    ok(again && again.ok && again.joined === true && again.pull.id === firstRun && again.pull.receivedBytes > 0, 'a second start joins the one that is running, and is told how far it is', JSON.stringify(again));
    // A client whose request dropped asks how it is going.
    const mid = await api({ action: 'chat-pull-status', chat: C });
    ok(mid && mid.ok && mid.pull.id === firstRun && mid.pull.state === 'running' && mid.pull.canCancel === true && mid.pull.receivedBytes > 0 && mid.pull.totalBytes > mid.pull.receivedBytes, 'chat-pull-status mid-way: running, so much of so much', JSON.stringify(mid));
    ok(svc.chats.status(`worker:${kNew.id}`, C).pulling === true, 'the chat says a pull is under way (a client that opens it now asks for the status)');
    ok(paneOf(C).pc.pulling === true, 'and that reaches a client: the session list has pc.pulling true while it runs', JSON.stringify(paneOf(C).pc));
    const startPush = await until(() => pushes.find(p => p.kind === 'chat' && p.panes[C] === true), 30000);
    ok(!!startPush && startPush.at - t0 < 10000 && metas[0] === true, 'the state is pushed when the pull starts (pc.pulling true), and the open chat hears it as a meta event', JSON.stringify(pushes) + JSON.stringify(metas));
    const end = await ended(C, firstRun);
    const dur = Date.now() - t0;
    ok(end && end.state === 'done' && dur > 1000, `it took ${dur} ms, longer than a client waits, and ended as a success`, JSON.stringify(end));
    const ask = pc.pulls(C);
    ok(ask.length === 1 && JSON.stringify(ask[0].leave) === '["installers/setup.bin"]' && JSON.stringify(ask[0].take) === '[]' && ask[0].leaveCaches === true, 'one chat.pull went out, saying what stays: the unticked file and the caches', JSON.stringify(ask.map(m => ({ leave: m.leave, take: m.take, leaveCaches: m.leaveCaches }))));
    const mine = events.filter(e => e.id === firstRun);
    const going = mine.filter(e => e.state === 'running' && e.receivedBytes > 0);
    ok(going.length >= 6 && going.every((e, i) => i === 0 || e.receivedBytes >= going[i - 1].receivedBytes) && going.every(e => e.totalBytes === going[0].totalBytes && e.totalBytes > 0 && e.files === 3 && e.canCancel === true), 'progress all the way: bytes of a known total, the files, Cancel offered', JSON.stringify(going.map(e => [e.receivedBytes, e.totalBytes, e.files])));
    ok(going.slice(-1)[0].at - going[0].at > 700, 'the progress is spread over the transfer, not said at the end');
    const applying = mine.find(e => e.state === 'applying');
    ok(applying && applying.canCancel === false && applying.receivedBytes === applying.totalBytes, 'once it has all arrived it is put in place, and Cancel is no longer offered', JSON.stringify(applying));
    const res = end.result;
    ok(res && res.ok && /^Brought back 1 commit, 3 files, [\d.]+ (KB|MB), to branch pc\/new-pc\/[0-9a-z]{8}\.$/.test(res.text), 'the result says what came and where: ' + (res && res.text), JSON.stringify(res));
    ok(res.leftText === 'Left on New PC: 3 files, 100 MB.' && res.left.files === 3, 'and what was left on the PC: ' + res.leftText, JSON.stringify(res.left));
    ok(res.destination.kind === 'branch' && res.destination.branch === br && res.destination.path === wt && res.destination.project === 'proj', 'with the place to open: the worktree of the review branch', JSON.stringify(res.destination));
    ok(gitIn(wt, 'rev-parse', 'HEAD') === pcHead && gitIn(wt, 'rev-parse', '--abbrev-ref', 'HEAD') === br, 'the commits are on the branch');
    ok(readFileSync(join(wt, 'b.txt'), 'utf8') === 'two\nnot committed yet\n' && existsSync(join(wt, 'notes', 'idea.md')) && statSync(join(wt, 'assets', 'blob.txt')).size === statSync(join(G.s.dir, 'assets', 'blob.txt')).size, 'the ticked files arrived, uncommitted as they were');
    ok(!existsSync(join(wt, 'installers')) && !existsSync(join(wt, 'web')), 'the unticked file and the cache folder stayed on the PC');
    ok(existsSync(join(G.s.dir, 'installers', 'setup.bin')) && existsSync(join(G.s.dir, 'web', 'node_modules', 'pkg', 'index.js')), 'where they still are');
    const after = await api({ action: 'chat-pull-status', chat: C });
    ok(after.pull.state === 'done' && after.pull.id === firstRun && after.pull.result.text === res.text && after.pull.canCancel === false && after.pull.endedAt, 'chat-pull-status afterwards: how the last one ended, for a client that missed it', JSON.stringify(after));
    const lp = svc.chats.view(C).lastPull;
    ok(lp && lp.ok && lp.head === pcHead && svc.chats.status(`worker:${kNew.id}`, C).pulling === false && tmpLeft().length === 0, 'lastPull is a success; no pieces are left in the temp folder', JSON.stringify(lp) + tmpLeft());
    const endPush = await until(() => pushes.filter(p => p.kind === 'chat').slice(-1)[0]?.panes[C] === false ? pushes.filter(p => p.kind === 'chat').slice(-1)[0] : null, 30000);
    ok(!!endPush && paneOf(C).pc.pulling === false && paneOf(C).pc.branch === br && metas.slice(-1)[0] === false, 'and again when it ends: pc.pulling false, with the branch it landed on', JSON.stringify(pushes) + JSON.stringify(paneOf(C).pc));
    const during = pushes.filter(p => p.kind === 'chat');
    ok(during.length >= 2 && during.length <= 3 && during.length < going.length, `the state is pushed at the two ends (${during.length} pushes), not at every piece of progress (${going.length})`, JSON.stringify(during.map(p => p.panes[C])));
    ok(g('status', '--porcelain') === '' && g('rev-parse', 'HEAD') === headSha, 'nothing was written into the project\'s own checkout');
    Object.assign(G.s, { pieces: 1, slowMs: 0 });
  }

  // ── The choice is remembered ──
  {
    const pv = (await api({ action: 'chat-pull-preview', chat: C })).preview;
    const row = (p) => pv.rows.find(x => x.path === p);
    ok(JSON.stringify(pv.choice.leave) === '["installers/setup.bin"]' && row('installers/setup.bin').ticked === false && row('installers/setup.bin').large === true && row('b.txt').ticked === true && row('web/node_modules/').ticked === false, 'the next preview starts from it: the file unticked last time is unticked', JSON.stringify(pv.rows.map(x => [x.path, x.ticked])));
    await sleep(700);
    const saved = JSON.parse(readFileSync(join(dir, 'data', 'workers', 'chats.json'), 'utf8')).chats.find(x => x.chat === C);
    ok(saved && JSON.stringify(saved.pullChoice) === '{"leave":["installers/setup.bin"],"take":[]}', 'it is kept with the chat on the server', JSON.stringify(saved && saved.pullChoice));
  }

  // ── A turn ends: the automatic pull follows the same rule, without asking ──
  {
    writeFileSync(join(G.s.dir, 'b.txt'), 'two\nchanged again\n');
    const n = pc.pulls(C).length, ev = events.length;
    const before = svc.chats.view(C).lastPull.at;
    svc.chats.onTurnEnd(C);
    await until(() => pc.pulls(C).length > n && svc.chats.view(C).lastPull.at !== before, 30000);
    const m = pc.pulls(C)[n];
    ok(m && JSON.stringify(m.leave) === '["installers/setup.bin"]' && m.leaveCaches === true && JSON.stringify(m.take) === '[]', 'the pull at a turn end leaves the caches and what was unticked', JSON.stringify(m && { leave: m.leave, take: m.take, leaveCaches: m.leaveCaches }));
    ok(readFileSync(join(wt, 'b.txt'), 'utf8') === 'two\nchanged again\n' && !existsSync(join(wt, 'installers')) && !existsSync(join(wt, 'web')) && svc.chats.view(C).lastPull.ok, 'and brings the rest');
    ok(events.length === ev, 'it is nobody\'s "bring back": no progress is announced for it');
  }

  // ── A cache asked for comes; the old 'chat-pull' action follows the choice too ──
  {
    const r = await api({ action: 'chat-pull-start', chat: C, leave: ['installers/setup.bin'], take: ['web/node_modules/'] });
    const end = await ended(C, r.pull.id);
    ok(end && end.state === 'done' && existsSync(join(wt, 'web', 'node_modules', 'pkg', 'index.js')) && !existsSync(join(wt, 'installers')), 'a cache folder that was ticked comes; the unticked file still stays', JSON.stringify(end && end.result));
    ok(end.result.leftText === 'Left on New PC: 1 file, 100 MB.', 'what was left is said: ' + end.result.leftText);
    const n = pc.pulls(C).length;
    const old = await api({ action: 'chat-pull', chat: C });
    const m = pc.pulls(C)[n];
    ok(old && old.ok && old.head === pcHead && old.branch === br, 'the old action chat-pull still answers when the pull is over, with the head and the branch', JSON.stringify(old).slice(0, 300));
    ok(m && JSON.stringify(m.leave) === '["installers/setup.bin"]' && JSON.stringify(m.take) === '["web/node_modules/"]' && m.leaveCaches === true, 'and leaves what the automatic pull leaves', JSON.stringify(m && { leave: m.leave, take: m.take }));
    // A file that is not on the list any more keeps its place in the choice.
    const pv = (await api({ action: 'chat-pull-preview', chat: C })).preview;
    ok(pv.rows.find(x => x.path === 'web/node_modules/').ticked === true, 'the ticked cache is remembered as well');
  }

  // ── Cancel mid-way leaves nothing ──
  {
    writeFileSync(join(G.s.dir, 'b.txt'), 'two\na change that is called off\n');
    Object.assign(G.s, { pieces: 10, slowMs: 120 });
    const beforeLast = JSON.stringify(svc.chats.view(C).lastPull);
    const beforeTree = gitIn(wt, 'status', '--porcelain') + gitIn(wt, 'rev-parse', 'HEAD') + readFileSync(join(wt, 'b.txt'), 'utf8');
    const r = await api({ action: 'chat-pull-start', chat: C, leave: ['installers/setup.bin'], take: [] });
    await until(() => events.filter(e => e.id === r.pull.id && e.receivedBytes > 0).length >= 2);
    ok(tmpLeft().length > 0, 'mid-way, the pieces received so far are in the temp folder', String(tmpLeft()));
    const c = await api({ action: 'chat-pull-cancel', chat: C });
    ok(c && c.ok && c.pull.state === 'cancelled' && c.pull.canCancel === false, 'chat-pull-cancel is accepted while it is arriving, and its answer already says cancelled', JSON.stringify(c));
    ok(events.filter(e => e.id === r.pull.id && e.state === 'cancelled').length === 1, 'the end is announced once');
    const end = await ended(C, r.pull.id);
    ok(end && end.state === 'cancelled' && end.result.cancelled === true && end.canCancel === false && /Nothing was changed on the server/.test(end.result.text), 'the pull ends as cancelled, in so many words', JSON.stringify(end));
    const req = pc.pulls(C).slice(-1)[0].req;
    const told = await until(() => pc.of('chat.pullCancel', C).find(m => m.req === req));
    ok(!!told, 'the PC is told to stop sending (chat.pullCancel with the pull\'s req)');
    await sleep(400);   // the fake PC would have sent more by now
    const sentAfter = pc.sent.filter(m => m.req === req && m.type === 'chat.patch');
    ok(sentAfter.length < 10 && !sentAfter.some(m => m.last), 'and stops: the last pieces never left it', String(sentAfter.length));
    ok(tmpLeft().length === 0, 'no piece of it is left in the temp folder', String(tmpLeft()));
    ok(gitIn(wt, 'status', '--porcelain') + gitIn(wt, 'rev-parse', 'HEAD') + readFileSync(join(wt, 'b.txt'), 'utf8') === beforeTree, 'the worktree is exactly as it was');
    ok(JSON.stringify(svc.chats.view(C).lastPull) === beforeLast && JSON.parse(beforeLast).ok === true, 'lastPull is untouched: a cancel is not a failure', JSON.stringify(svc.chats.view(C).lastPull));
    // A piece that was already on its way changes nothing.
    pc.send({ type: 'chat.patch', chat: C, req, seq: 9, b64: Buffer.from('late').toString('base64'), last: true });
    await sleep(100);
    ok(tmpLeft().length === 0 && lastOf(C).state === 'cancelled', 'a late piece of a cancelled pull is ignored');
    const again = await api({ action: 'chat-pull-cancel', chat: C });
    ok(again && !again.ok && /Nothing is being brought back/.test(again.error), 'cancel with nothing running says so', JSON.stringify(again));
    const st = await api({ action: 'chat-pull-status', chat: C });
    ok(st.pull.state === 'cancelled' && !logs.some(l => /bring back/.test(l)), 'status says cancelled; nothing was logged as a failure', logs.join(' | '));
    Object.assign(G.s, { pieces: 1, slowMs: 0 });
    // And the same work comes the next time.
    const r2 = await api({ action: 'chat-pull-start', chat: C });
    const end2 = await ended(C, r2.pull.id);
    ok(end2 && end2.state === 'done' && readFileSync(join(wt, 'b.txt'), 'utf8') === 'two\na change that is called off\n', 'the work is still on the PC and comes the next time (a start with no choice uses the remembered one)', JSON.stringify(end2));
    ok(JSON.stringify(pc.pulls(C).slice(-1)[0].leave) === '["installers/setup.bin"]', 'with what was unticked still left behind');
  }

  // ── A PC that does not answer the preview; a PC that goes away ──
  {
    G.s.answersPreview = false;
    const r = await api({ action: 'chat-pull-preview', chat: C });
    ok(r && !r.ok && /New PC did not answer within 1 seconds/.test(r.error), 'a preview the PC never answers is given up on, in words', JSON.stringify(r));
    G.s.answersPreview = true;
    const none = await api({ action: 'chat-pull-preview', chat: '0000000000000000' });
    const none2 = await api({ action: 'chat-pull-start', chat: '0000000000000000' });
    const none3 = await api({ action: 'chat-pull-status', chat: '0000000000000000' });
    const none4 = await api({ action: 'chat-pull-cancel', chat: '0000000000000000' });
    ok([none, none2, none3, none4].every(x => x && !x.ok && /does not run on a PC/.test(x.error)), 'a chat that is not on a PC: each action says so');
  }

  // ── A factory run's pull is never filtered ──
  {
    rmSync(join(G.s.dir, 'installers'), { recursive: true, force: true });   // the fake would really send it
    const runWt = join(dir, 'run-wt');
    g('worktree', 'add', '-q', '-b', 'factory/run-1', runWt, headSha);
    const n = pc.pulls(C).length, ev = events.length;
    const r = await svc.workersApi.pullChat(C, { base: headSha, intoWorktree: runWt, branch: 'factory/run-1' });
    const m = pc.pulls(C)[n];
    ok(r.ok && m && !('leave' in m) && !('take' in m) && !('leaveCaches' in m) && !m.preview, 'a factory run\'s pull asks for everything: no leave, no take, no leaveCaches', JSON.stringify(m && Object.keys(m)));
    ok(existsSync(join(runWt, 'web', 'node_modules', 'pkg', 'index.js')) && gitIn(runWt, 'rev-parse', 'HEAD') === pcHead, 'and gets everything, caches too');
    ok(events.length === ev, 'no preview and no progress for it');
  }

  // ═══ A chat on a project without git ═══
  const P = await chatOn(pc, kNew, 'plain', () => {
    const d = join(dir, 'pc-copy');
    mkdirSync(d);
    writeFileSync(join(d, 'notes.txt'), 'plain, edited on the PC\n');
    mkdirSync(join(d, '.venv', 'lib'), { recursive: true }); writeFileSync(join(d, '.venv', 'lib', 'site.py'), 'x = 1\n');
    mkdirSync(join(d, 'data')); writeFileSync(join(d, 'data', 'dump.bin'), ''); truncateSync(join(d, 'data', 'dump.bin'), 100 * 1024 * 1024);
    writeFileSync(join(d, 'report.txt'), Array.from({ length: 5000 }, (_, i) => `row ${i} ${Math.random().toString(36).slice(2)}`).join('\n') + '\n');
    return { kind: 'copy', dir: d, changed: ['notes.txt', '.venv/lib/site.py', 'data/dump.bin', 'report.txt'], removed: ['old.txt'] };
  });
  const back = join(plain, '.crundi', 'pc-changes', P.id);
  {
    const pv = (await api({ action: 'chat-pull-preview', chat: P.id })).preview;
    const row = (p) => (pv.rows || []).find(x => x.path === p);
    ok(pv.supported && pv.source === 'copy' && pv.commits === null && !pv.nothing, 'a chat without git: a preview with no commits', JSON.stringify(pv).slice(0, 300));
    ok(row('data/dump.bin').large === true && row('data/dump.bin').ticked === true && row('.venv/').cache === true && row('.venv/').ticked === false && row('notes.txt').ticked === true, 'its 100 MB file and its cache folder are both shown and marked', JSON.stringify(pv.rows));
    ok(row('old.txt') && row('old.txt').status === 'removed' && row('old.txt').size === 0, 'a file removed on the PC is on the list as removed');
    ok(pv.destination.kind === 'folder' && pv.destination.rel === `.crundi/pc-changes/${P.id}/` && pv.destination.path === back && pv.destination.project === 'plain', 'it would land in .crundi/pc-changes/<chat>/ beside the project', JSON.stringify(pv.destination));

    // Called off first: nothing is made.
    Object.assign(P.s, { pieces: 10, slowMs: 100 });
    const r0 = await api({ action: 'chat-pull-start', chat: P.id, leave: ['data/dump.bin'], take: [] });
    await until(() => events.filter(e => e.id === r0.pull.id && e.receivedBytes > 0).length >= 2);
    await api({ action: 'chat-pull-cancel', chat: P.id });
    const e0 = await ended(P.id, r0.pull.id);
    await sleep(250);
    ok(e0.state === 'cancelled' && !existsSync(join(plain, '.crundi')) && tmpLeft().length === 0 && svc.chats.view(P.id).lastPull === null, 'cancelled mid-way: no pc-changes folder, no temp files, lastPull not a failure', JSON.stringify(svc.chats.view(P.id).lastPull) + tmpLeft());
    Object.assign(P.s, { pieces: 4, slowMs: 20 });

    // A "removed on the PC" row unticked: the removal stays behind like any other row.
    const rr = await api({ action: 'chat-pull-start', chat: P.id, leave: ['data/dump.bin', 'old.txt'], take: [] });
    const endR = await ended(P.id, rr.pull.id);
    const mr = pc.pulls(P.id).slice(-1)[0];
    ok(JSON.stringify(mr.leave) === '["data/dump.bin","old.txt"]' && endR && endR.state === 'done' && existsSync(join(back, 'notes.txt')) && !existsSync(join(back, 'removed.txt')), 'an unticked removal is not brought; with nothing removed there is no removed.txt at all (an empty one says nothing)', JSON.stringify(endR) + readdirSync(back));
    ok(endR.result.leftText === 'Left on New PC: 3 files, 100 MB.', 'and the result counts it among what was left: ' + endR.result.leftText);
    ok((await api({ action: 'chat-pull-preview', chat: P.id })).preview.rows.find(x => x.path === 'old.txt').ticked === false, 'it shows again, unticked as it was left');

    Object.assign(P.s, { changed: ['notes.txt'] });
    const ro = await api({ action: 'chat-pull-preview', chat: P.id });
    const rl = await api({ action: 'chat-pull-start', chat: P.id, leave: ['old.txt'], take: [] });
    const endL = await ended(P.id, rl.pull.id);
    ok(ro.ok && endL.result.leftText === 'Left on New PC: 1 file.', 'only a removal left: said without a size: ' + endL.result.leftText);
    Object.assign(P.s, { changed: ['notes.txt', '.venv/lib/site.py', 'data/dump.bin', 'report.txt'] });
    await api({ action: 'chat-pull-preview', chat: P.id });

    const r = await api({ action: 'chat-pull-start', chat: P.id, leave: ['data/dump.bin'], take: [] });
    const end = await ended(P.id, r.pull.id);
    ok(end && end.state === 'done' && readFileSync(join(back, 'notes.txt'), 'utf8') === 'plain, edited on the PC\n' && existsSync(join(back, 'report.txt')) && readFileSync(join(back, 'removed.txt'), 'utf8') === 'old.txt\n', 'the ticked files land there, with removed.txt', JSON.stringify(end));
    ok(!existsSync(join(back, 'data')) && !existsSync(join(back, '.venv')), 'the unticked file and the cache folder stayed on the PC');
    ok(new RegExp(`^Brought back 2 files, [\\d.]+ KB, to \\.crundi/pc-changes/${P.id}/\\.$`).test(end.result.text) && end.result.leftText === 'Left on New PC: 2 files, 100 MB.', 'the result: ' + end.result.text + ' ' + end.result.leftText, JSON.stringify(end.result));
    ok(end.result.destination.kind === 'folder' && end.result.destination.path === back, 'with the folder to open');
    ok(readFileSync(join(plain, 'notes.txt'), 'utf8') === 'plain\n', 'the project\'s own file is untouched');
    const m = pc.pulls(P.id).slice(-1)[0];
    ok(JSON.stringify(m.leave) === '["data/dump.bin"]' && m.leaveCaches === true, 'the PC was told what stays');
    // The next pull removes nothing (the removal is unticked again): the old removed.txt goes with it.
    const rn = await api({ action: 'chat-pull-start', chat: P.id, leave: ['data/dump.bin', 'old.txt'], take: [] });
    const endN = await ended(P.id, rn.pull.id);
    ok(endN.state === 'done' && existsSync(join(back, 'notes.txt')) && !existsSync(join(back, 'removed.txt')), 'removed.txt of an earlier pull is deleted when the next one removes nothing: the folder shows the PC\'s work as it is now', String(readdirSync(back)));
  }

  // ═══ Nothing to bring back (the PC sends an empty answer) ═══
  {
    const N = await chatOn(pc, kNew, 'plain', () => { const d = join(dir, 'pc-none'); mkdirSync(d); return { kind: 'copy', dir: d, changed: [], removed: [] }; });
    const folder = join(plain, '.crundi', 'pc-changes', N.id);
    const pv = (await api({ action: 'chat-pull-preview', chat: N.id })).preview;
    ok(pv.supported && pv.nothing === true && pv.rows.length === 0, 'the preview of a chat with no changes: nothing to bring back', JSON.stringify(pv).slice(0, 200));
    logs.length = 0;
    svc.chats.onTurnEnd(N.id);
    const lp = await until(() => svc.chats.view(N.id).lastPull);
    const sent = pc.sent.filter(m => m.chat === N.id && m.type === 'chat.files');
    ok(sent.length === 1 && sent[0].b64 === '' && sent[0].last === true, 'the PC answers a turn end\'s pull with one empty piece');
    ok(lp && lp.ok === true && lp.error === '' && lp.nothing === true, 'that is "nothing to bring back": lastPull is no error', JSON.stringify(lp));
    await sleep(100);
    ok(logs.length === 0, 'and nothing is logged for it (it used to be "Refused the PC\'s files: ... not a readable tar" at every turn end)', logs.join(' | '));
    ok(!existsSync(folder) && tmpLeft().length === 0, 'no folder is made for it, no temp file is left');
    const r = await api({ action: 'chat-pull-start', chat: N.id });
    const end = await ended(N.id, r.pull.id);
    ok(end && end.state === 'done' && end.result.ok && end.result.nothing === true && end.result.text === 'Nothing to bring back from New PC.', 'pressed anyway: ' + (end && end.result && end.result.text), JSON.stringify(end));
  }

  // ═══ An older worker: no preview, everything comes, and it is still in the background ═══
  {
    const O = await chatOn(oldPc, kOld, 'proj', (id) => {
      const d = join(dir, 'pc-old');
      execFileSync('git', ['clone', '-q', proj, d]);
      gitIn(d, 'config', 'core.autocrlf', 'false');
      gitIn(d, 'checkout', '-q', '-b', `pc/${id}`, headSha);
      writeFileSync(join(d, 'b.txt'), 'two\nfrom the older PC\n');
      mkdirSync(join(d, 'node_modules', 'dep'), { recursive: true }); writeFileSync(join(d, 'node_modules', 'dep', 'i.js'), '1;\n');
      writeFileSync(join(d, 'big.txt'), Array.from({ length: 5000 }, (_, i) => `row ${i} ${Math.random().toString(36).slice(2)}`).join('\n') + '\n');
      return { kind: 'git', dir: d, saysTotal: false, pieces: 6, slowMs: 60 };
    });
    const r = await api({ action: 'chat-pull-preview', chat: O.id });
    ok(r && r.ok && r.preview.supported === false && /The PC app on Old PC needs an update/.test(r.preview.reason) && /bring everything back/i.test(r.preview.reason), 'an older worker cannot preview: the screen is told it needs an update', JSON.stringify(r));
    ok(r.preview.destination.kind === 'branch' && r.preview.destination.branch === pullBranch('Old PC', O.id) && oldPc.of('chat.pull', O.id).length === 0, 'where it would land is still known; the PC is not asked what it cannot answer');
    const t0 = Date.now();
    const s = await api({ action: 'chat-pull-start', chat: O.id, all: true });
    ok(s && s.ok && s.pull.state === 'running' && Date.now() - t0 < 10000, 'Bring everything back starts at once here too', JSON.stringify(s));
    const end = await ended(O.id, s.pull.id);
    const m = oldPc.pulls(O.id)[0];
    ok(m && !('leave' in m) && !('leaveCaches' in m) && !('take' in m) && m.chunks === true, 'the older worker is asked as before, nothing new in the message', JSON.stringify(m && Object.keys(m)));
    const going = events.filter(e => e.id === s.pull.id && e.state === 'running' && e.receivedBytes > 0);
    ok(going.length >= 4 && going.every(e => e.totalBytes === 0 && e.files === -1) && going.slice(-1)[0].receivedBytes > going[0].receivedBytes, 'progress still shows: the server counts what arrives, the total is not known', JSON.stringify(going.map(e => [e.receivedBytes, e.totalBytes])));
    const owt = join(dir, 'data', 'workers', 'worktrees', 'proj', O.id);
    ok(end && end.state === 'done' && readFileSync(join(owt, 'b.txt'), 'utf8') === 'two\nfrom the older PC\n' && existsSync(join(owt, 'node_modules', 'dep', 'i.js')), 'everything came, the cache folder too', JSON.stringify(end));
    ok(/^Brought back [\d.]+ (KB|MB), to branch pc\/old-pc\/[0-9a-z]{8}\.$/.test(end.result.text) && end.result.leftText === '' && end.result.files === -1, 'the result says what is known: ' + end.result.text, JSON.stringify(end.result));
    // A choice sent to it anyway changes nothing.
    const s2 = await api({ action: 'chat-pull-start', chat: O.id, leave: ['big.txt'], take: [] });
    await ended(O.id, s2.pull.id);
    ok(!('leave' in oldPc.pulls(O.id)[1]) && existsSync(join(owt, 'big.txt')), 'a choice sent for an older worker is not passed on (it could not follow it)');
  }

  // ═══ A terminal on a PC: its pane says a pull is under way too ═══
  {
    const { createClaudeTerminals } = await import('../src/claude-terminals.js');
    terms = createClaudeTerminals({ apiUrl: base, apiKey: 'k' });
    terms.setRemote({ launch: (w, o) => svc.chats.launchPty(w, o), status: (w, id) => svc.chats.status(w, id) });
    const t = await terms.create('proj', { where: `worker:${kNew.id}`, cols: 80, rows: 24 });
    ok(t.ok, 'a terminal on the PC', JSON.stringify(t));
    const T = t.id;
    await until(() => pc.of('chat.spawn', T)[0]);
    pc.send({ type: 'chat.started', chat: T, pid: 9 });
    await until(() => svc.chats.view(T)?.state === 'running');
    const d = join(dir, 'pc-term');
    execFileSync('git', ['clone', '-q', proj, d]);
    gitIn(d, 'config', 'core.autocrlf', 'false');
    gitIn(d, 'checkout', '-q', '-b', `pc/${T}`, headSha);
    writeFileSync(join(d, 'b.txt'), 'two\nfrom the terminal\n');
    writeFileSync(join(d, 'log.txt'), Array.from({ length: 3000 }, (_, i) => `line ${i} ${Math.random().toString(36).slice(2)}`).join('\n') + '\n');
    pc.scenes.set(T, { kind: 'git', dir: d, answersPreview: true, saysTotal: true, pieces: 6, slowMs: 100 });
    const rowOf = () => terms.list().find(x => x.id === T);
    await sleep(120);
    ok(rowOf().pc && rowOf().pc.name === 'New PC' && rowOf().pc.pulling === false, 'before: the terminal\'s pane has pc.pulling false', JSON.stringify(rowOf().pc));
    pushes.length = 0;
    const r = await api({ action: 'chat-pull-start', chat: T, leave: [], take: [] });
    await until(() => events.find(e => e.id === r.pull.id && e.receivedBytes > 0));
    ok(rowOf().pc.pulling === true, 'while it runs the terminal list has pc.pulling true', JSON.stringify(rowOf().pc));
    ok(!!(await until(() => pushes.find(p => p.kind === 'terminal' && p.panes[T] === true), 30000)), 'the state is pushed when it starts', JSON.stringify(pushes));
    const end = await ended(T, r.pull.id);
    ok(end && end.state === 'done', 'the terminal\'s work comes back as a chat\'s', JSON.stringify(end));
    const last = await until(() => { const x = pushes.filter(p => p.kind === 'terminal').slice(-1)[0]; return x && x.panes[T] === false ? x : null; }, 30000);
    ok(!!last && rowOf().pc.pulling === false && rowOf().pc.branch === pullBranch('New PC', T), 'and again when it ends: pc.pulling false, with its branch', JSON.stringify(pushes) + JSON.stringify(rowOf().pc));
    ok(pushes.filter(p => p.kind === 'terminal').length <= 3, 'at the two ends only', String(pushes.length));
    terms.close(T);
    await sleep(50);
  }

  // ── A server that was killed mid-pull left pieces behind: they go, and only they ──
  {
    ok(readdirSync(PULL_TMP).length === 0 && readdirSync(TMP).filter(n => n.startsWith('crundi-pull-')).length === 0, 'after all of the above the server\'s pull folder is empty, and nothing was ever put in the shared temp folder', String(tmpLeft()));
    // What a killed server leaves: this chat's pieces, and another chat's.
    writeFileSync(join(PULL_TMP, `${C}-pdead0000dead.bundle`), 'half a bundle');
    writeFileSync(join(PULL_TMP, `${C}-pdead0000dead.patch`), 'half a patch');
    writeFileSync(join(PULL_TMP, `${C}-apply-deadbeef.patch`), 'a patch being applied');
    writeFileSync(join(PULL_TMP, 'ffffffffffffffff-pdead1111dead.tar'), 'another chat\'s tar');
    // Files of the same kind in the SHARED temp folder are not this server's to judge (a dev Crundi beside the live one).
    writeFileSync(join(TMP, 'crundi-pull-pother000000.bundle'), 'someone else\'s');
    Object.assign(G.s, { pieces: 4, slowMs: 60 });
    const r = await api({ action: 'chat-pull-start', chat: C });
    await until(() => events.find(e => e.id === r.pull.id && e.receivedBytes > 0));
    const mid = readdirSync(PULL_TMP);
    ok(!mid.some(n => /dead0000dead|deadbeef/.test(n)) && mid.some(n => n.startsWith(`${C}-p`)), 'the next pull of a chat removes that chat\'s old pieces before it makes its own', String(mid));
    ok(mid.includes('ffffffffffffffff-pdead1111dead.tar'), 'and leaves another chat\'s alone (its own pull may be using them)', String(mid));
    await ended(C, r.pull.id);
    Object.assign(G.s, { pieces: 1, slowMs: 0 });
    ok(readdirSync(PULL_TMP).join() === 'ffffffffffffffff-pdead1111dead.tar', 'after it, only the other chat\'s piece is left', String(readdirSync(PULL_TMP)));
    // The server starts: whatever is in its pull folder is from a server that did not live to finish.
    writeFileSync(join(PULL_TMP, `${C}-pdead2222dead.bundle`), 'half a bundle');
    await sleep(700);   // the chats are saved
    const said = [];
    const started = createWorkersService({ dataDir: join(dir, 'data'), serverVersion: 't', log: (m) => said.push(String(m)) });
    ok(readdirSync(PULL_TMP).length === 0 && said.some(l => /removed 2 pieces of a pull the server did not live to finish/.test(l)), 'a server that starts empties its own pull folder, and says so', String(readdirSync(PULL_TMP)) + said.join(' | '));
    ok(existsSync(join(TMP, 'crundi-pull-pother000000.bundle')), 'the shared temp folder is never swept');
    rmSync(join(TMP, 'crundi-pull-pother000000.bundle'));
    started.dispose();
  }

  // ── The server restarted while a client showed a pull as going ──
  {
    const again = createWorkersService({ dataDir: join(dir, 'data'), serverVersion: 't' });
    const st = await again.act({ action: 'chat-pull-status', chat: C });
    ok(st && st.ok && st.pull.state === 'idle' && st.pull.id === '' && st.pull.canCancel === false && st.pull.result === null && st.pull.last && st.pull.last.ok === true, 'after a restart the status is idle (with how the last pull ended): a client showing a bar ends it in words', JSON.stringify(st));
    const cn = await again.act({ action: 'chat-pull-cancel', chat: C });
    ok(cn && !cn.ok && cn.pull === null, 'and there is nothing to cancel', JSON.stringify(cn));
    again.dispose();
  }

  // ── The PC is offline ──
  {
    oldPc.ws.close();
    await until(() => !svc.isOnline(kOld.id));
    const id = [...oldPc.scenes.keys()][0];
    const a = await api({ action: 'chat-pull-preview', chat: id });
    const b = await api({ action: 'chat-pull-start', chat: id, all: true });
    ok(a && !a.ok && a.offline && /Old PC is offline/.test(a.error) && b && !b.ok && b.offline, 'an offline PC: preview and start say so at once', JSON.stringify([a, b]));
  }

  // ── The capability, the screens ──
  {
    const root = join(dirname(fileURLToPath(import.meta.url)), '..');
    const read = (...p) => readFileSync(join(root, ...p), 'utf8');
    ok(CAPABILITIES.includes('pc-pull'), 'the server lists the capability pc-pull');
    ok(/"mcp-files",\s*"pull-preview"/.test(read('worker', 'src', 'link.rs')), 'the worker lists the cap pull-preview');
    const html = read('src', 'webapp-html.js'), page = read('src', 'chat-page.js'), pageJs = read('app', 'vendor', 'crundi-chat-page.js'), mod = read('app', 'vendor', 'crundi-pc-pull.js');
    ok(html.includes('/vendor/crundi-pc-pull.js') && /PP\.open\(tid/.test(html) && /msg\.type === 'pc-pull'/.test(html), 'the workbench opens the shared dialog from the PC button and passes the live events on');
    ok(page.includes('/vendor/crundi-pc-pull.js') && page.indexOf('crundi-pc-pull.js') < page.indexOf("tag('crundi-chat-page.js')") && !page.includes('id="cp-pc"') && page.includes("act: 'pull'") && /msg\.type === 'pc-pull'/.test(pageJs), 'the compact chat page has "Bring changes back" (a row of its "…" list, phase 2) and the same dialog');
    ok(['chat-pull-preview', 'chat-pull-start', 'chat-pull-status', 'chat-pull-cancel'].every(a => mod.includes(`'${a}'`)) && !/[^\x00-\x7f\u00b7\u00d7\u2026]/.test(mod.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')), 'the dialog calls the four actions and draws no emoji');
    ok(/st\.ok && going\(d\.pull\)\) \{ lost\(/.test(mod) && mod.includes('The server restarted before this finished. Nothing was put in place') && /function lost\(applying\) \{[\s\S]{0,600}?, true\);\s*\}/.test(mod), 'the dialog ends a pull the server no longer knows, in words, with Try again');
    const files = read('app', 'vendor', 'crundi-files.js');
    ok(/if \(view\) view\.openFolder\(dest\.path\);\s*switchTab\('files'\);\s*\}/.test(html) && /function openFolder\(path\) \{\s*S\.want = path;/.test(files) && /if \(seq !== S\.seq \|\| project !== S\.project\) return;/.test(files), 'Open the folder makes one load of that folder; of two loads under way the one asked for last is shown');
    // Phase 7c: drawn with the design system's parts; its own rules are cc-pcp in chat-log.css, which both pages carry.
    const used = [...mod.matchAll(/\bel\('[a-z]+', '([^']+)'/g)].flatMap(m => m[1].split(/\s+/)).filter(Boolean);
    const logCss = read('src', 'design-system', 'chat-log.css');
    ok(used.length > 20 && used.every(c => c === 'ds' || c.startsWith('ds-') || c.startsWith('cc-pcp') || c === 'is-open') && !/createElement\('style'\)/.test(mod) && /\.cc-pcp__row\{/.test(logCss) && /\.cc-pcp__bar\{/.test(logCss),
      'the dialog is the design system\'s (ds- parts, its own cc-pcp rules in chat-log.css), with no stylesheet of its own', used.filter(c => !(c === 'ds' || c.startsWith('ds-') || c.startsWith('cc-pcp') || c === 'is-open')).join(' '));
  }

  ui.closeAll();
  svc.dispose();
  try { pc.ws.close(); } catch { /* gone */ }
  server.close();
  await sleep(50);
  exitCode = failed ? 1 : 0;
} catch (err) {
  console.log('FAIL  the test itself: ' + (err && err.stack ? err.stack : err));
  failed++;
} finally {
  // Everything it made is in its own folder, removed however it ended.
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* temp */ }
}
console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(exitCode);
