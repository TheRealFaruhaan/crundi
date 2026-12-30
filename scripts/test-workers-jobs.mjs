#!/usr/bin/env node
/**
 * test-workers-jobs.mjs — commands on a worker PC (src/workers-jobs.js),
 * against fake workers over real websockets.
 *
 * Covers: worker_run picks a free PC (by name, by labels; refuses a paused,
 * busy or commands-off one with a reason); the git source sends the https
 * remote, branch and the server's commit, and says uncommitted changes are
 * not in it; a bundle for commits GitHub lacks (a real git bundle that
 * verifies); the copy source sends only new and changed files as a tar and
 * lists the removed ones; the log streams, and after the link drops and comes
 * back it resumes from where the server stopped with nothing doubled; the
 * artifact comes back as a file; cancel reaches the PC; worker_job; the
 * record survives a restart.
 *
 * Run: node scripts/test-workers-jobs.mjs
 */
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, mkdirSync, statSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import WebSocket from 'ws';
import { createWorkersService } from '../src/workers.js';
import { httpsRemote, projectFiles, COPY_NEVER_SOURCE, COPY_EXCLUDE, copyExcluded } from '../src/workers-jobs.js';

let failed = 0;
const ok = (c, l, extra = '') => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c ? '' : '  ' + String(extra).slice(0, 400))); if (!c) failed++; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 30000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(10); } return null; }

const dir = mkdtempSync(join(tmpdir(), 'workers-jobs-'));
const jobEvents = [];
let svc = createWorkersService({ dataDir: join(dir, 'data'), serverVersion: 't', onJob: (id, final) => jobEvents.push([id, final]) });
const server = createServer(async (req, res) => { if (!(await svc.handlePublic(req, res, new URL(req.url, 'http://x').pathname))) { res.writeHead(404); res.end(); } });
server.on('upgrade', (req, socket, head) => { if (!svc.handleUpgrade(req, socket, head)) socket.destroy(); });
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

// A project: a git repo whose origin is GitHub (never contacted: the PC is fake).
const proj = join(dir, 'proj');
mkdirSync(join(proj, 'src'), { recursive: true });
const g = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: proj, encoding: 'utf8' }).trim();
g('init', '-q', '-b', 'dev');
// Windows runners check files out with CRLF unless told not to: the files here are byte-exact.
g('config', 'core.autocrlf', 'false');
writeFileSync(join(proj, 'a.txt'), 'one\n');
writeFileSync(join(proj, 'src', 'b.txt'), 'two\n');
writeFileSync(join(proj, '.gitignore'), 'ignored.txt\n');
g('add', '.'); g('commit', '-qm', 'first');
const firstSha = g('rev-parse', 'HEAD');
writeFileSync(join(proj, 'a.txt'), 'one more\n');
g('commit', '-qam', 'second');
const headSha = g('rev-parse', 'HEAD');
g('remote', 'add', 'origin', 'git@github.com:someone/proj.git');

// Loading the workers module must not load the server's configuration: that
// decides where the data folder is, and whoever loads this first (a test, a
// tool) has not said yet. (The chat media module, which does read it, is
// loaded by workers-chats.js at the first call that needs it.)
{
  const probe = spawnSync(process.execPath, ['--input-type=module', '-e', `
    await import(${JSON.stringify(new URL('../src/workers.js', import.meta.url).href)});
    process.env.DATA_DIR = ${JSON.stringify(join(dir, 'late-data'))};
    const { config } = await import(${JSON.stringify(new URL('../src/config.js', import.meta.url).href)});
    console.log(config.dataDir);
  `], { encoding: 'utf8', env: { ...process.env, DATA_DIR: '' } });
  ok(probe.status === 0 && probe.stdout.trim() === join(dir, 'late-data'), 'loading the workers module does not decide where the server keeps its data', probe.stdout + probe.stderr);
}

ok(httpsRemote('git@github.com:a/b.git') === 'https://github.com/a/b.git' && httpsRemote('ssh://git@github.com/a/b') === 'https://github.com/a/b.git' && httpsRemote('https://x/y.git') === 'https://x/y.git', 'GitHub SSH remotes are sent as https');

function fakeWorker(key, { caps = ['info', 'terminal', 'pause', 'jobs'], jobs = [], info = {}, at = base, onMessage = null } = {}) {
  const got = [];
  const ws = new WebSocket(at.replace('http', 'ws') + '/api/workers/link', { headers: { Authorization: 'Bearer ' + key } });
  if (onMessage) ws.on('message', (raw) => onMessage(JSON.parse(raw.toString())));
  const w = { ws, got, closed: false };
  ws.on('message', (raw) => got.push(JSON.parse(raw.toString())));
  ws.on('close', () => { w.closed = true; });
  w.send = (m) => ws.send(JSON.stringify(m));
  w.of = (type) => got.filter(m => m.type === type);
  w.ready = new Promise((resolve) => ws.on('open', () => {
    w.send({ type: 'hello', proto: 1, version: '0.2.0', kind: 'electron', name: 'x', caps, jobs, info: { os: 'linux', arch: 'x86_64', ramMb: 65536, cpu: { threads: 32 }, gpus: [{ vendor: 'NVIDIA', name: 'RTX' }], tools: { cargo: '1.83', git: '2.4' }, ...info } });
    resolve();
  }));
  return w;
}
const join1 = (name, deviceId) => svc.act({ action: 'join-self', name, deviceId, kind: 'electron', version: '1.21.8', os: 'linux' });
const run = (a) => svc.mcpRun({ alias: 'proj', ...a }, { projectPath: proj, chatId: 'chat1' });
const job = (id) => svc.jobs.get(id);

const k1 = join1('Big PC', 'dev-big');
const k2 = join1('Old PC', 'dev-old');
let big = fakeWorker(k1.key);
const old = fakeWorker(k2.key, { caps: ['info', 'terminal', 'pause'], info: { gpus: [], tools: {} } });
await big.ready; await old.ready;
await until(() => big.of('welcome')[0] && old.of('welcome')[0]);
ok(big.of('welcome')[0].caps.includes('jobs'), 'welcome: the server offers jobs');

// ── Picking ──
{
  const r = await run({ command: 'x', worker: 'Old PC', wait: false });
  ok(!r.ok && /older worker/.test(r.error), 'a named PC with an older worker: says to update it', r.error);
  const r2 = await run({ command: 'x', labels: ['gpu:amd'], wait: false });
  ok(!r2.ok && /label/.test(r2.error), 'no PC has the labels: says so', r2.error);
  svc.act({ action: 'set', id: k1.id, allowCommands: false });
  const r3 = await run({ command: 'x', worker: 'Big PC', wait: false });
  ok(!r3.ok && /does not allow commands/.test(r3.error), 'commands switched off on that PC: refused with the reason', r3.error);
  svc.act({ action: 'set', id: k1.id, allowCommands: true });
}

// ── A git job, end to end ──
writeFileSync(join(proj, 'a.txt'), 'dirty\n');   // an uncommitted change
const started = run({ command: 'cargo build --release', labels: ['gpu:nvidia', 'tool:cargo'], artifacts: ['target/release/*.exe'], waitMinutes: 1 });
const start = await until(() => big.of('job.start')[0]);
ok(start && start.source === 'git' && start.git.url === 'https://github.com/someone/proj.git' && start.git.branch === 'dev' && start.git.commit === headSha && start.lowPriority === true && start.artifacts[0] === 'target/release/*.exe', 'git job: https remote, the branch and the server\'s commit, low priority, artifact globs', JSON.stringify(start));
const J = start.job;
big.send({ type: 'job.accepted', job: J });
big.send({ type: 'job.status', job: J, phase: 'preparing', detail: 'fetching' });
// The PC lacks the commit: it asks for a bundle on top of what it has, and
// says what that is (the first commit, which it cloned from GitHub).
g('update-ref', 'refs/remotes/origin/dev', firstSha);
const bundleOf = async (need) => {
  const before = big.of('job.bundle').filter(m => m.job === J).length;
  big.send({ type: 'job.need', job: J, kind: 'bundle', ...need });
  const last = await until(() => big.of('job.bundle').filter(m => m.job === J).slice(before).find(m => m.last), 10000);
  if (!last) return '';
  const file = join(dir, `got-${before}.bundle`);
  writeFileSync(file, Buffer.concat(big.of('job.bundle').filter(m => m.job === J).slice(before).sort((a, b) => a.seq - b.seq).map(m => Buffer.from(m.b64, 'base64'))));
  return file;
};
{
  const bfile = await bundleOf({ have: '', haves: [firstSha, 'f'.repeat(40), 'not a sha'] });
  ok(!!bfile, 'job.need: the server sends a git bundle');
  const clone = join(dir, 'clone');
  execFileSync('git', ['init', '-q', clone]);
  // The PC side: it has the first commit (from GitHub); the bundle brings the rest.
  execFileSync('git', ['fetch', '-q', proj, firstSha], { cwd: clone });
  let verified = true;
  try { execFileSync('git', ['bundle', 'verify', bfile], { cwd: clone, stdio: 'pipe' }); } catch { verified = false; }
  execFileSync('git', ['fetch', '-q', bfile, '+refs/*:refs/crundi-bundle/*'], { cwd: clone });
  const has = execFileSync('git', ['cat-file', '-t', headSha], { cwd: clone, encoding: 'utf8' }).trim();
  const req = spawnSync('git', ['bundle', 'verify', bfile], { cwd: clone, encoding: 'utf8' });
  ok(new RegExp(firstSha).test(req.stdout + req.stderr), 'the bundle leaves out what the PC said it has (it requires the first commit instead of carrying it); commits it named that are not here are ignored', req.stdout + req.stderr);
  ok(verified && has === 'commit', 'the bundle verifies on a clone that has the first commit, and brings the server\'s commit');

  // The PC says nothing about what it has. The server knows GitHub has the
  // first commit (refs/remotes/origin/dev), and that used to be left out on
  // the guess that the PC must have it too. Now: the whole history.
  const full = await bundleOf({ have: '' });
  const empty = join(dir, 'empty-clone');
  execFileSync('git', ['init', '-q', empty]);
  const fetched = spawnSync('git', ['fetch', '-q', full, '+refs/*:refs/crundi-bundle/*'], { cwd: empty, encoding: 'utf8' });
  const got = spawnSync('git', ['cat-file', '-t', headSha], { cwd: empty, encoding: 'utf8' }).stdout.trim();
  ok(!!full && fetched.status === 0 && got === 'commit', 'a PC that names nothing it has gets the whole history: the bundle needs nothing the PC might lack', fetched.stderr);
  ok(job(J).notes.filter(n => /sent from the server/.test(n)).length === 1, 'the job says once that commits came from the server');
}
big.send({ type: 'job.status', job: J, phase: 'running' });
big.send({ type: 'job.out', job: J, off: 0, b64: Buffer.from('Compiling crundi v1\n').toString('base64') });
await until(() => job(J).logBytes === 20);
// The link drops mid-job; the PC carries on and comes back.
big.ws.close();
await until(() => job(J).offline);
ok(job(J).offline && job(J).state === 'running', 'the link drops: the job is still running there');
big = fakeWorker(k1.key, { jobs: [{ job: J, state: 'running', logBytes: 45 }] });
await big.ready;
const att = await until(() => big.of('job.attach').find(m => m.job === J));
ok(att && att.from === 20, 'back again: the server asks for the log from where it stopped (byte 20)', JSON.stringify(att));
// The PC resends from 10 (overlap) and on: nothing is doubled.
big.send({ type: 'job.out', job: J, off: 10, b64: Buffer.from('crundi v1\nFinished release\n').toString('base64') });
big.send({ type: 'job.exit', job: J, code: 0, durationMs: 61234 });
const art = Buffer.from('fake tar.gz bytes');
big.send({ type: 'job.artifact', job: J, seq: 0, b64: art.subarray(0, 5).toString('base64'), last: false, count: 1, bytes: art.length });
big.send({ type: 'job.artifact', job: J, seq: 1, b64: art.subarray(5).toString('base64'), last: true, count: 1, bytes: art.length });
big.send({ type: 'job.done', job: J });
const res = await started;
ok(res.ok && res.state === 'done' && res.exitCode === 0 && res.durationMs === 61234, 'worker_run: done, exit code and duration', JSON.stringify(res));
ok(jobEvents.filter(([id, f]) => id === J && !f).length >= 3 && jobEvents.some(([id, f]) => id === J && f), 'the chat\'s job card hears every update and the end', JSON.stringify(jobEvents.filter(([id]) => id === J).length));
ok(res.tail === 'Compiling crundi v1\nFinished release\n', 'the log has every line once, across the reconnect', JSON.stringify(res.tail));
ok(res.artifacts && existsSync(res.artifacts.path) && readFileSync(res.artifacts.path).equals(art) && res.artifacts.count === 1, 'the artifact is a file on the server', JSON.stringify(res.artifacts));
ok(res.notes.some(n => /uncommitted/.test(n)) && res.notes.some(n => /sent from the server/.test(n)), 'notes: uncommitted changes are not in it; missing commits came from the server', JSON.stringify(res.notes));
g('checkout', '-q', '--', 'a.txt');

// ── Busy, paused ──
{
  const r1 = run({ command: 'sleep 100', worker: 'Big PC', wait: false });
  const st = await until(() => big.of('job.start').find(m => m.command === 'sleep 100'));
  big.send({ type: 'job.accepted', job: st.job });
  const a = await r1;
  ok(a.ok && a.running, 'wait: false returns at once, still running');
  const r2 = await run({ command: 'echo', worker: 'Big PC', wait: false });
  ok(!r2.ok && /another job/.test(r2.error), 'one job per PC: a second is refused while it runs');
  const c = await svc.mcpJob({ job: st.job, action: 'cancel' });
  ok(c.ok && !!(await until(() => big.of('job.cancel').find(m => m.job === st.job))), 'cancel reaches the PC');
  big.send({ type: 'job.exit', job: st.job, code: null, cancelled: true, durationMs: 50 });
  big.send({ type: 'job.done', job: st.job });
  ok((await until(() => job(st.job).state === 'cancelled')) === true, 'and it ends as cancelled');
  svc.act({ action: 'set', id: k1.id, paused: true });
  const r3 = await run({ command: 'echo', worker: 'Big PC', wait: false });
  ok(!r3.ok && /paused/.test(r3.error), 'a paused PC is not given jobs');
  svc.act({ action: 'set', id: k1.id, paused: false });
  // A good guest: only when its owner is away, and not on battery.
  big.send({ type: 'info', info: { os: 'linux', ramMb: 65536, cpu: { threads: 32 }, tools: { cargo: '1.83', git: '2.4' }, idleSec: 30, onBattery: true } });
  await until(() => svc.list().workers.find(w => w.id === k1.id).info?.idleSec === 30);
  svc.act({ action: 'set', id: k1.id, onlyWhenAwayMin: 5 });
  const ra = await run({ command: 'echo', worker: 'Big PC', wait: false });
  ok(!ra.ok && /in use/.test(ra.error), 'only when away: someone used the PC 30 s ago, so no job', ra.error);
  svc.act({ action: 'set', id: k1.id, onlyWhenAwayMin: 0, notOnBattery: true });
  const rb = await run({ command: 'echo', labels: ['tool:cargo'], wait: false });
  ok(!rb.ok && /on battery/.test(rb.error), 'not on battery: a PC on battery is not picked, and the reason says so', rb.error);
  svc.act({ action: 'set', id: k1.id, notOnBattery: false });
  // The PC itself refuses (its own switch, say).
  const r4 = run({ command: 'echo refused', worker: 'Big PC', wait: false });
  const st4 = await until(() => big.of('job.start').find(m => m.command === 'echo refused'));
  big.send({ type: 'job.refused', job: st4.job, error: 'Commands are off on this PC.' });
  const a4 = await r4;
  ok(!a4.ok && /Commands are off/.test(a4.error), 'a refusal from the PC is the answer', JSON.stringify(a4));
}

// ── One rule for what a copy carries and what "bring changes back" calls a cache ──
{
  // The worker's cache list (worker/src/bring.rs CACHE_DIRS), read from its source.
  const rs = readFileSync(new URL('../worker/src/bring.rs', import.meta.url), 'utf8');
  const cacheDirs = [...rs.slice(rs.indexOf('pub const CACHE_DIRS'), rs.indexOf('];', rs.indexOf('pub const CACHE_DIRS'))).matchAll(/"([^"]+)"/g)].map(m => m[1]);
  ok(cacheDirs.length >= 20 && cacheDirs.includes('node_modules') && cacheDirs.includes('.venv'), 'the cache list is read from the worker', cacheDirs.join());
  ok(COPY_NEVER_SOURCE.every(n => cacheDirs.includes(n)) && COPY_NEVER_SOURCE.every(n => COPY_EXCLUDE.has(n)), 'every folder the copy leaves out as never-source is on the cache list', COPY_NEVER_SOURCE.filter(n => !cacheDirs.includes(n)).join());
  const copied = cacheDirs.filter(n => !COPY_EXCLUDE.has(n));
  ok(copied.join() === 'out', 'every cache name is left out of the copy except the ones that can be source: out (and *.egg-info)', copied.join());
  ok(copyExcluded('.venv/lib/x.py') && copyExcluded('api/venv/bin/python') && copyExcluded('a/b/.gradle/caches/x') && copyExcluded('.cache/x') && !copyExcluded('out/x.js') && !copyExcluded('src/venv.py') && !copyExcluded('pkg/tool.egg-info/PKG-INFO') && !copyExcluded('docs/build.md'), 'a path is left out by a FOLDER of such a name, at any depth; a file of that name is a file');
  // A folder without git: what the copy would carry.
  const plainRoot = join(dir, 'plain-copy');
  for (const n of [...COPY_NEVER_SOURCE, 'out', 'src', 'pkg.egg-info', 'deep/down/.venv/lib']) { mkdirSync(join(plainRoot, n), { recursive: true }); writeFileSync(join(plainRoot, n, 'f.txt'), 'x\n'); }
  writeFileSync(join(plainRoot, 'venv'.concat('.txt')), 'a file\n');
  const carried = (await projectFiles(plainRoot)).sort();
  ok(carried.join() === 'out/f.txt,pkg.egg-info/f.txt,src/f.txt,venv.txt', 'the copy of a project without git carries its source, out/ and *.egg-info, and none of the never-source folders', carried.join());
}

// ── A copy job ──
{
  writeFileSync(join(proj, 'new.txt'), 'new and untracked\n');
  writeFileSync(join(proj, 'ignored.txt'), 'never sent\n');
  mkdirSync(join(proj, 'node_modules', 'x'), { recursive: true });
  writeFileSync(join(proj, 'node_modules', 'x', 'i.js'), 'never sent\n');
  // Folders that are never source (dependencies, build output, tool caches), at the top and deeper: never sent.
  for (const n of COPY_NEVER_SOURCE) { mkdirSync(join(proj, n), { recursive: true }); writeFileSync(join(proj, n, 'made.txt'), 'never sent\n'); }
  mkdirSync(join(proj, 'api', '.venv', 'lib'), { recursive: true });
  writeFileSync(join(proj, 'api', '.venv', 'lib', 'site.py'), 'never sent\n');
  const sha = (s) => createHash('sha256').update(s).digest('hex');
  // The PC has src/b.txt as it is, an old a.txt, gone.txt (which an earlier copy
  // sent and the server no longer has) and out/built.bin (which a build made there).
  // It also has a .venv and a .gradle that an EARLIER copy sent, from when such
  // folders were still copied: they are its caches now, and are left whole.
  writeFileSync(join(dir, 'data', 'workers', 'copies.json'), JSON.stringify({ [`${k1.id}:proj`]: ['a.txt', 'src/b.txt', 'gone.txt', '.venv/pyvenv.cfg', 'tools/.gradle/caches/x.bin'] }));
  svc.dispose(); await sleep(50);
  svc = createWorkersService({ dataDir: join(dir, 'data'), serverVersion: 't' });
  big.ws.close(); big = fakeWorker(k1.key); await big.ready; await until(() => big.of('welcome')[0]);
  const p = run({ command: 'make', source: 'copy', worker: 'Big PC', waitMinutes: 1 });
  const st = await until(() => big.of('job.start').find(m => m.command === 'make'));
  ok(st && st.source === 'copy' && !st.git, 'copy job: no git details');
  big.send({ type: 'job.accepted', job: st.job });
  big.send({ type: 'job.manifest', job: st.job, files: { 'src/b.txt': [4, sha('two\n')], 'a.txt': [4, sha('one\n')], 'gone.txt': [3, sha('old')], 'out/built.bin': [3, sha('bin')], '.venv/pyvenv.cfg': [5, sha('home\n')], 'tools/.gradle/caches/x.bin': [1, sha('x')], '.venv/lib/pip.py': [2, sha('p\n')] } });
  const last = await until(() => big.of('job.files').find(m => m.job === st.job && m.last), 10000);
  ok(last && last.removed.join() === 'gone.txt', 'copy: a file an earlier copy sent and the server no longer has is removed; what a build made on the PC is not', JSON.stringify(last && last.removed));
  ok(last && !last.removed.some(p => /\.venv|\.gradle/.test(p)), 'copy: a .venv or .gradle an earlier copy sent (when such folders were still copied) is NOT removed from the PC: it is its cache now', JSON.stringify(last && last.removed));
  const tarFile = join(dir, 'files.tar');
  writeFileSync(tarFile, Buffer.concat(big.of('job.files').filter(m => m.job === st.job).sort((a, b) => a.seq - b.seq).map(m => Buffer.from(m.b64, 'base64'))));
  const names = execFileSync('tar', ['-tf', tarFile], { encoding: 'utf8' }).split(/\r?\n/).filter(Boolean).sort();
  ok(names.join() === '.gitignore,a.txt,new.txt', 'copy: only new and changed files are sent; unchanged, ignored, node_modules and every other never-source folder are not', names.join());
  const x = join(dir, 'x'); mkdirSync(x);
  execFileSync('tar', ['-xf', tarFile, '-C', x]);
  ok(readFileSync(join(x, 'a.txt'), 'utf8') === 'one more\n' && readFileSync(join(x, 'new.txt'), 'utf8') === 'new and untracked\n', 'copy: the tar holds the files as they are on the server');
  big.send({ type: 'job.exit', job: st.job, code: 2, durationMs: 10 });
  big.send({ type: 'job.artifact', job: st.job, seq: 0, b64: '', last: true, count: 0, bytes: 0 });
  big.send({ type: 'job.done', job: st.job });
  const r = await p;
  ok(r.ok && r.state === 'failed' && r.exitCode === 2 && r.copy.sent === 3 && r.copy.removed === 1, 'copy job: failed with its exit code, what was sent counted', JSON.stringify(r.copy));
}

// ── worker_job and the Workers tab's view ──
{
  const list = svc.act({ action: 'jobs', id: k1.id });
  ok(list.ok && list.jobs.length >= 4 && list.jobs[0].command === 'make', 'the PC\'s jobs, newest first');
  const lg = svc.act({ action: 'job-log', job: J });
  ok(lg.ok && /Finished release/.test(lg.job.tail), 'its log, for the tab');
  const st = await svc.mcpJob({ job: J });
  ok(st.ok && st.state === 'done', 'worker_job status');
  const bad = await svc.mcpJob({ job: 'jnope' });
  ok(!bad.ok, 'worker_job: an unknown job');
  const l = svc.mcpList();
  ok(l.workers.find(w => w.name === 'Big PC') && /worker_run/.test(l.note), 'worker_list points at worker_run');
}

// ── The bundle for a commit GitHub does not have, with real git ──
//
// What failed on a PC on 22 Nov ("the bundle did not hold commit ..."): a
// factory step on a run branch that was not on GitHub, off a base that was
// ahead of GitHub too, on a PC whose clone was older than the server's view of
// GitHub. The bundle left out everything on the server's origin/*, the PC did
// not have all of that, and git refused the bundle.
try {
  const R = join(dir, 'real');
  mkdirSync(R);
  const G = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const origin = join(R, 'origin.git'), srv = join(R, 'server');
  G(R, 'init', '-q', '--bare', '-b', 'dev', origin);
  G(R, 'init', '-q', '-b', 'dev', srv);
  G(srv, 'config', 'core.autocrlf', 'false');
  G(srv, 'remote', 'add', 'origin', origin);
  const commit = (name) => { writeFileSync(join(srv, 'f.txt'), name + '\n'); G(srv, 'add', '.'); G(srv, 'commit', '-qm', name); return G(srv, 'rev-parse', 'HEAD'); };
  const c1 = commit('c1');
  G(srv, 'push', '-q', 'origin', 'dev');
  // The PC clones now, as the worker does, and from then on fetches only the branch a job names.
  const newPc = (name) => { const d = join(R, name); G(R, 'clone', '-q', '--no-checkout', origin, d); return d; };
  const pc = newPc('pc');
  const tips = (d) => [...new Set(G(d, 'for-each-ref', '--format=%(objectname)', 'refs/remotes', 'refs/crundi-bundle', 'refs/heads').split('\n').filter(Boolean))];
  // GitHub moves on (the server's origin/dev follows); the PC does not hear of it.
  const c2 = commit('c2');
  G(srv, 'push', '-q', 'origin', 'dev');
  // The base is ahead of GitHub, and the run's branch is not there at all.
  commit('c3'); const c4 = commit('c4');
  G(srv, 'checkout', '-q', '-b', 'factory/run1');
  const c5 = commit('c5');
  const has = (d, sha) => spawnSync('git', ['cat-file', '-e', `${sha}^{commit}`], { cwd: d }).status === 0;
  // What the worker does with a bundle.
  const take = (d, file) => spawnSync('git', ['fetch', '-q', file, '+refs/*:refs/crundi-bundle/*'], { cwd: d, encoding: 'utf8' });
  const prereqs = (d, file) => { const v = spawnSync('git', ['bundle', 'verify', file], { cwd: d, encoding: 'utf8' }); return v.stdout + v.stderr; };
  const bf = (n) => join(R, `${n}.bundle`);
  const { makeBundle, bundleNeed } = await import('../src/workers-jobs.js');

  // The old way, to prove this is the failure: it needs c2, which the PC never fetched.
  G(srv, 'bundle', 'create', '-q', bf('old'), 'refs/heads/factory/run1', '--not', '--remotes=origin');
  const oldTake = take(pc, bf('old'));
  ok(oldTake.status !== 0 && /prerequisite/.test(oldTake.stderr) && oldTake.stderr.includes(c2) && !has(pc, c5),
    'reproduced: leaving out the server\'s origin/* makes a bundle the PC cannot use (it lacks a commit GitHub got after it cloned)', oldTake.stderr);

  // 1. The PC says what it has (its ref tips): the bundle is cut against exactly that.
  let r = await makeBundle(srv, { branch: 'factory/run1', commit: c5 }, { have: '', haves: tips(pc) }, bf('haves'));
  ok(r.ok && r.ref === 'refs/heads/factory/run1' && r.excluded.join() === c1 && !r.full, 'haves known: the bundle is for the commit, leaving out only what the PC named', JSON.stringify(r));
  let t = take(pc, bf('haves'));
  ok(t.status === 0 && has(pc, c5) && has(pc, c2) && has(pc, c4), 'the PC gets the commit, with the base that is not on GitHub and what GitHub got since it cloned', t.stderr);
  ok(G(pc, 'rev-parse', 'refs/crundi-bundle/heads/factory/run1') === c5, 'and keeps the branch under refs/crundi-bundle, to name next time');
  ok(prereqs(newPc('pc-check'), bf('haves')).includes(c1), 'that bundle carries no more than the PC lacks (it stands on the commit the PC has)');

  // 2. Nothing known: the whole history, usable by a clone that has nothing.
  const bare = join(R, 'pc-empty'); G(R, 'init', '-q', bare);
  r = await makeBundle(srv, { branch: 'factory/run1', commit: c5 }, { have: '' }, bf('full'));
  t = take(bare, bf('full'));
  ok(r.ok && r.full && !r.excluded.length && t.status === 0 && has(bare, c5) && has(bare, c1), 'nothing known: the whole history up to the commit', JSON.stringify(r) + t.stderr);
  r = await makeBundle(srv, { branch: 'factory/run1', commit: c5 }, { have: c1, haves: tips(pc), full: true }, bf('asked-full'));
  ok(r.ok && r.full && !r.excluded.length && !prereqs(bare, bf('asked-full')).includes('prerequisite'), 'full asked for (after a bundle that did not help): whatever the PC named is not left out', JSON.stringify(r));

  // 3. An older worker: one `have`, or a bare string.
  const pcOld = newPc('pc-old');
  r = await makeBundle(srv, { branch: 'factory/run1', commit: c5 }, { have: c1 }, bf('have'));
  t = take(pcOld, bf('have'));
  ok(r.ok && r.excluded.join() === c1 && t.status === 0 && has(pcOld, c5), 'an older worker (one have): left out when the server has it, and the PC gets the commit', JSON.stringify(r) + t.stderr);
  r = await makeBundle(srv, { branch: 'factory/run1', commit: c5 }, '', bf('have-none'));
  const pcOld2 = newPc('pc-old2');
  t = take(pcOld2, bf('have-none'));
  ok(r.ok && r.full && t.status === 0 && has(pcOld2, c5), 'an older worker with nothing to name (the branch is not on GitHub): the whole history, where the server\'s origin/* used to be left out', JSON.stringify(r) + t.stderr);
  r = await makeBundle(srv, { branch: 'factory/run1', commit: c5 }, { have: 'a'.repeat(40) }, bf('have-unknown'));
  ok(r.ok && r.full && !r.excluded.length, 'a have the server does not know is not used', JSON.stringify(r));
  const need = bundleNeed({ have: c1, haves: [c1, c2, 'x', 5, 'A'.repeat(40), ...Array.from({ length: 400 }, (_, i) => i.toString(16).padStart(40, '0'))] });
  ok(need.haves[0] === c1 && need.haves[1] === c2 && need.haves.length === 128 && !need.full && bundleNeed(null).haves.length === 0, 'what a PC names is read with care: shas only, once each, at most 128');

  // 4. The commit is not the branch's tip (the branch moved on after the step was started).
  const c6 = commit('c6');
  const pcTip = newPc('pc-tip');
  r = await makeBundle(srv, { branch: 'factory/run1', commit: c5 }, { haves: tips(pcTip) }, bf('behind'));
  t = take(pcTip, bf('behind'));
  ok(r.ok && /^refs\/crundi-tmp\//.test(r.ref) && t.status === 0 && has(pcTip, c5) && !has(pcTip, c6), 'the commit is not the branch tip: the bundle is of the commit, not of wherever the branch is now', JSON.stringify(r) + t.stderr);
  ok(G(srv, 'for-each-ref', 'refs/crundi-tmp/') === '', 'the temporary ref made for it is gone');
  // The folder's HEAD is another branch, and no branch is named (a chat's shape).
  G(srv, 'checkout', '-q', 'dev');
  const pcHead = newPc('pc-head');
  r = await makeBundle(srv, { branch: '', commit: c5 }, { haves: tips(pcHead) }, bf('head'));
  t = take(pcHead, bf('head'));
  ok(r.ok && t.status === 0 && has(pcHead, c5), 'HEAD is on another branch and no branch is named: still the commit asked for', JSON.stringify(r) + t.stderr);
  // The PC names something above the commit: nothing would be left to send.
  r = await makeBundle(srv, { branch: 'factory/run1', commit: c5 }, { haves: [c6] }, bf('above'));
  ok(r.ok && r.full && !r.excluded.length, 'a have above the commit would leave an empty bundle: the whole history instead', JSON.stringify(r));
  r = await makeBundle(srv, { branch: 'factory/run1', commit: 'b'.repeat(40) }, {}, bf('missing'));
  ok(!r.ok && r.error === `Commit ${'b'.repeat(12)} is not in the repository on the server.` && !existsSync(bf('missing')), 'a commit the server does not have: an error that names it by its short sha, and no file', r.error);
  r = await makeBundle(srv, { branch: 'gone/long-branch-name', commit: '' }, {}, bf('no-branch'));
  ok(!r.ok && r.error === 'Branch gone/long-branch-name is not in the repository on the server.' && !existsSync(bf('no-branch')), 'no commit given and the branch does not exist: the branch is named in full', r.error);
  const unborn = join(R, 'unborn'); G(R, 'init', '-q', '-b', 'main', unborn);
  r = await makeBundle(unborn, { branch: '', commit: '' }, {}, bf('unborn'));
  ok(!r.ok && r.error === 'HEAD has no commit in the repository on the server.', 'neither a commit nor a branch, in a folder with no commit yet: said plainly', r.error);
  ok(G(srv, 'for-each-ref', 'refs/crundi-tmp/') === '', 'no temporary ref is left behind in any outcome');
} catch (err) {
  ok(false, 'the real-git bundle checks ran', err.stack || err);
}

// ── A copy with files the server cannot read, and a copy that cannot be made ──
//
// One file only root could read (a Docker volume's) made the copy for a chat
// throw after ten minutes of sending. Nobody told the PC, which sat out its
// own ten-minute wait and reported a timeout that named nothing.
{
  const { writeTar, fileProblem } = await import('../src/tar-lite.js');
  const { projectFiles, copyProgressText, notCopiedText } = await import('../src/workers-jobs.js');
  const { chmodSync, truncateSync, rmSync: rm, readdirSync } = await import('node:fs');
  // chmod 000 keeps nobody out on Windows, nor root anywhere.
  const canDeny = process.platform !== 'win32' && !(process.getuid && process.getuid() === 0);
  if (!canDeny) console.log('SKIP  the unreadable-file cases need a system where chmod 000 keeps this user out');
  const D = join(dir, 'copycase');
  const locked = [];   // made unreadable: given back before the temp folder is removed
  const deny = (p) => { chmodSync(p, 0o000); locked.push(p); };
  const sha = (b) => createHash('sha256').update(b).digest('hex');
  const namesIn = (file) => execFileSync('tar', ['-tf', file], { encoding: 'utf8' }).split(/\r?\n/).filter(Boolean).sort();
  let s2 = null, srv2 = null;
  try {
    ok(fileProblem({ code: 'EACCES' }) === 'permission denied' && fileProblem({ code: 'EPERM' }) === 'permission denied' && fileProblem({ code: 'ENOENT' }) === 'no longer there' && /EIO/.test(fileProblem({ code: 'EIO' })),
      'why a file was left out is said in plain words');
    ok(copyProgressText({ phase: 'sending', files: 1240, totalFiles: 3180, bytes: 120 * 1048576, totalBytes: 297 * 1048576 }, 'Big PC') === 'Copying the project to Big PC: 1,240 of 3,180 files, 120 of 297 MB'
      && /^Comparing the project with the copy on Big PC: 5 of 9 files$/.test(copyProgressText({ phase: 'checking', files: 5, totalFiles: 9 }, 'Big PC'))
      && /12 of 300 KB$/.test(copyProgressText({ phase: 'sending', files: 0, totalFiles: 2, bytes: 12 * 1024, totalBytes: 300 * 1024 }, 'x')),
      'the progress line: files and MB (KB for a small copy)');
    const many = Array.from({ length: 14 }, (_, i) => ({ path: `d/f${i}.toml`, reason: 'permission denied' }));
    ok(notCopiedText([{ path: 'rustdesk/data/.config/rustdesk/RustDesk.toml', reason: 'permission denied' }], 'Big PC') === 'Not copied to Big PC: rustdesk/data/.config/rustdesk/RustDesk.toml (permission denied).'
      && notCopiedText(many, 'Big PC').endsWith('d/f9.toml (permission denied) and 4 more.') && notCopiedText([], 'x') === '',
      'the line for what was left out names each file and why, and says "and N more" for a long list');

    // ── The tar writer itself ──
    const T = join(D, 'tar'); mkdirSync(join(T, 'sub'), { recursive: true });
    writeFileSync(join(T, 'a.txt'), 'A\n');
    writeFileSync(join(T, 'sub', 'b.txt'), 'B\n');
    writeFileSync(join(T, 'secret.toml'), 'key = 1\n');
    const bigBytes = Buffer.alloc(3 * 1024 * 1024, 7);
    writeFileSync(join(T, 'big.bin'), bigBytes);
    writeFileSync(join(T, 'shrinks.bin'), Buffer.alloc(3 * 1024 * 1024, 9));
    if (canDeny) deny(join(T, 'secret.toml'));
    const skipped = [];
    const parts = [];
    let seenShrink = 0;
    const res = await writeTar(T, ['a.txt', 'gone.txt', 'secret.toml', 'big.bin', 'shrinks.bin', 'sub', 'sub/b.txt'], async (b) => {
      parts.push(Buffer.from(b));
      // The file gets shorter while it is being read: after its header and first piece have gone.
      if (b.length === 256 * 1024 && b[0] === 9 && ++seenShrink === 1) truncateSync(join(T, 'shrinks.bin'), 300 * 1024);
    }, { skipped });
    const tf = join(D, 'unit.tar');
    writeFileSync(tf, Buffer.concat(parts));
    const why = Object.fromEntries(skipped.map(x => [x.path, x.reason]));
    ok(why['gone.txt'] === 'no longer there', 'tar: a file that is gone by the time it is read is left out and named', JSON.stringify(skipped));
    if (canDeny) ok(why['secret.toml'] === 'permission denied', 'tar: a file the server cannot read is left out and named, with why', JSON.stringify(skipped));
    ok(!('sub' in why), 'tar: a folder where a file was listed is nothing to report');
    ok(res.damaged.join() === 'shrinks.bin' && why['shrinks.bin'] === 'it changed while it was being read', 'tar: a file that shrinks after its header has gone is reported as damaged, never passed off as whole', JSON.stringify(res) + JSON.stringify(skipped));
    let listed = [], tarOk = true;
    try { listed = namesIn(tf); } catch (err) { tarOk = false; listed = [String(err.message).slice(0, 200)]; }
    ok(tarOk && listed.join() === (canDeny ? 'a.txt,big.bin,shrinks.bin,sub/b.txt' : 'a.txt,big.bin,secret.toml,shrinks.bin,sub/b.txt'), 'tar: the stream is still a valid tar, holding the rest', listed.join());
    const X = join(D, 'unit-x'); mkdirSync(X);
    execFileSync('tar', ['-xf', tf, '-C', X]);
    ok(sha(readFileSync(join(X, 'big.bin'))) === sha(bigBytes) && readFileSync(join(X, 'sub', 'b.txt'), 'utf8') === 'B\n' && !existsSync(join(X, 'gone.txt')), 'tar: the files after a skipped one arrive whole');

    // ── Through the server: a copy job to a PC ──
    s2 = createWorkersService({ dataDir: join(D, 'data'), serverVersion: 't', jobsOptions: { copyProgressMs: 0, copyKeepaliveMs: 0 } });
    srv2 = createServer(async (req, res) => { if (!(await s2.handlePublic(req, res, new URL(req.url, 'http://x').pathname))) { res.writeHead(404); res.end(); } });
    srv2.on('upgrade', (req, socket, head) => { if (!s2.handleUpgrade(req, socket, head)) socket.destroy(); });
    await new Promise(r => srv2.listen(0, '127.0.0.1', r));
    const base2 = `http://127.0.0.1:${srv2.address().port}`;
    const joinTo = (name, deviceId) => s2.act({ action: 'join-self', name, deviceId, kind: 'electron', version: '1.21.8', os: 'linux' });
    const kn = joinTo('New PC', 'dev-new'), ko = joinTo('Older PC', 'dev-older');
    // The newer worker says it understands a last piece with `error`; the older one does not.
    let onNew = null;
    const newer = fakeWorker(kn.key, { at: base2, caps: ['info', 'terminal', 'pause', 'jobs', 'source-errors'], onMessage: (m) => { if (onNew) onNew(m); } });
    const older = fakeWorker(ko.key, { at: base2, caps: ['info', 'terminal', 'pause', 'jobs'] });
    await newer.ready; await older.ready;
    await until(() => newer.of('welcome')[0] && older.of('welcome')[0]);
    const piecesOf = (w, job) => w.of('job.files').filter(m => m.job === job).sort((a, b) => a.seq - b.seq);
    const tarOf = (w, job, name) => { const f = join(D, name); writeFileSync(f, Buffer.concat(piecesOf(w, job).map(m => Buffer.from(m.b64, 'base64')))); return f; };
    const startCopy = async (w, pcName, projectPath, alias) => {
      const before = w.of('job.start').length;
      const p = s2.mcpRun({ alias, command: 'make', source: 'copy', worker: pcName, waitMinutes: 1 }, { projectPath, chatId: 'chat1' });
      const st = await until(() => w.of('job.start')[before]);
      w.send({ type: 'job.accepted', job: st.job });
      return { p, job: st.job };
    };

    const P = join(D, 'proj'); mkdirSync(join(P, 'sub'), { recursive: true }); mkdirSync(join(P, 'locked'));
    writeFileSync(join(P, 'a.txt'), 'A\n');
    writeFileSync(join(P, 'sub', 'b.txt'), 'B\n');
    writeFileSync(join(P, 'big.bin'), bigBytes);
    writeFileSync(join(P, 'secret.toml'), 'key = 1\n');
    writeFileSync(join(P, 'locked', 'in.txt'), 'inside\n');
    if (canDeny) { deny(join(P, 'secret.toml')); deny(join(P, 'locked')); }
    if (canDeny) {
      const sk = [];
      const list = await projectFiles(P, sk);
      ok(list.includes('secret.toml') && !list.includes('locked/in.txt') && sk.some(x => x.path === 'locked/' && x.reason === 'permission denied'), 'listing: a folder that cannot be opened is named, not passed over in silence', JSON.stringify(sk));
      // The same in a git project, where git does the listing (and only warns).
      const GP = join(D, 'gitlist'); mkdirSync(join(GP, 'vol', 'pg'), { recursive: true });
      execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: GP });
      writeFileSync(join(GP, 'a.txt'), 'a\n');
      writeFileSync(join(GP, 'vol', 'pg', 'PG_VERSION'), '16\n');
      deny(join(GP, 'vol', 'pg'));
      const gsk = [];
      const glist = await projectFiles(GP, gsk);
      ok(glist.join() === 'a.txt' && gsk.length === 1 && gsk[0].path === 'vol/pg/' && gsk[0].reason === 'permission denied', 'listing a git project: the folder git could not open is named too', JSON.stringify({ glist, gsk }));
    }
    {
      const { p, job: J2 } = await startCopy(newer, 'New PC', P, 'cproj');
      // The PC has a.txt as it is, an older sub/b.txt of the same size, and
      // a secret.toml of the same size: the server reads those three to compare.
      newer.send({ type: 'job.manifest', job: J2, files: { 'a.txt': [2, sha('A\n')], 'sub/b.txt': [2, sha('b\n')], 'secret.toml': [8, sha('other\n')] } });
      const last = await until(() => piecesOf(newer, J2).find(m => m.last), 10000);
      ok(!!last && !last.error, 'a copy with a file the server cannot read still completes', JSON.stringify(last).slice(0, 300));
      const tf2 = tarOf(newer, J2, 'job.tar');
      const names = namesIn(tf2);
      ok(names.join() === (canDeny ? 'big.bin,sub/b.txt' : 'big.bin,locked/in.txt,secret.toml,sub/b.txt'), 'the tar the PC gets is valid and holds the rest (not the unchanged file, not the unreadable ones)', names.join());
      const X2 = join(D, 'job-x'); mkdirSync(X2);
      execFileSync('tar', ['-xf', tf2, '-C', X2]);
      ok(sha(readFileSync(join(X2, 'big.bin'))) === sha(bigBytes), 'and the large file after them is whole');
      const pieces = piecesOf(newer, J2);
      const firstData = pieces.findIndex(m => m.b64.length > 0);
      ok(pieces.slice(0, firstData).some(m => m.b64 === '' && !m.last) && pieces.every((m, i) => m.seq === i), 'while the server is still comparing files it sends empty pieces, in sequence: the PC\'s wait does not run out before the first byte');
      if (canDeny) {
        ok(last.skippedCount === 2 && last.skipped.some(x => x.path === 'secret.toml' && x.reason === 'permission denied') && last.skipped.some(x => x.path === 'locked/' && x.reason === 'permission denied'),
          'the last piece lists what was left out, each with why', JSON.stringify(last.skipped));
        const note = s2.jobs.get(J2).notes.find(n => /^Not copied to New PC: /.test(n)) || '';
        ok(/secret\.toml \(permission denied\)/.test(note) && /locked\/ \(permission denied\)/.test(note), 'the job says which files were not copied, and why', s2.jobs.get(J2).notes.join(' | '));
        const kept = JSON.parse(readFileSync(join(D, 'data', 'workers', 'copies.json'), 'utf8'))[`${kn.id}:cproj`] || [];
        ok(kept.includes('a.txt') && kept.includes('big.bin') && !kept.includes('secret.toml'), 'a skipped file is not recorded as copied, so the next copy tries it again', kept.join());
      }
      ok((s2.jobs.get(J2).detail || '') === '', 'no progress line is left on the job when the copy is over');
      newer.send({ type: 'job.exit', job: J2, code: 0, durationMs: 5 });
      newer.send({ type: 'job.artifact', job: J2, seq: 0, b64: '', last: true, count: 0, bytes: 0 });
      newer.send({ type: 'job.done', job: J2 });
      const r = await p;
      ok(r.ok && r.state === 'done' && (!canDeny || (r.copy.skipped === 2 && r.notes.some(n => /Not copied to New PC/.test(n)))), 'the finished job\'s result carries the note', JSON.stringify(r.notes));
    }

    // A file that gets shorter while it is on its way: cut as the server reads
    // its second piece, after its header and first piece have gone. (It was cut
    // when the PC saw its first piece, which came "before the last is read" only
    // while the link buffered less than the file: on a busy PC the server had
    // read all 12 MB by then, and the check missed. 9eb48e45726df8d5.)
    {
      const V = join(D, 'video'); mkdirSync(V);
      writeFileSync(join(V, 'keep.txt'), 'kept\n');
      writeFileSync(join(V, 'video.bin'), Buffer.alloc(12 * 1024 * 1024, 5));
      const { p, job: J3 } = await startCopy(newer, 'New PC', V, 'video');
      let cut = false;
      const details = [];
      onNew = (m) => {
        if (m.type !== 'job.files' || m.job !== J3) return;
        // What the job says of itself while pieces are still arriving.
        details.push(s2.jobs.get(J3).detail || '');
      };
      // The server's own reads of video.bin, seen through node:fs (tar-lite reads it with openSync and readSync).
      const fsm = (await import('node:fs')).default;
      const { syncBuiltinESMExports } = await import('node:module');
      const real = { openSync: fsm.openSync, readSync: fsm.readSync, closeSync: fsm.closeSync };
      let videoFd = null;
      fsm.openSync = function (path, ...a) { const fd = real.openSync.call(this, path, ...a); if (String(path).endsWith('video.bin')) videoFd = fd; return fd; };
      fsm.readSync = function (fd, buf, off, len, pos, ...a) {
        if (fd === videoFd && !cut && pos > 0) {
          cut = true;
          // What the job says of itself while the file is still being read.
          details.push(s2.jobs.get(J3).detail || '');
          truncateSync(join(V, 'video.bin'), 1024 * 1024);
        }
        return real.readSync.call(this, fd, buf, off, len, pos, ...a);
      };
      fsm.closeSync = function (fd, ...a) { if (fd === videoFd) videoFd = null; return real.closeSync.call(this, fd, ...a); };
      syncBuiltinESMExports();
      newer.send({ type: 'job.manifest', job: J3, files: {} });
      const last = await until(() => piecesOf(newer, J3).find(m => m.last), 20000);
      Object.assign(fsm, real); syncBuiltinESMExports();
      onNew = null;
      ok(!!last && !last.error && cut, 'a file that shrinks while it is being sent does not break the copy');
      ok(details.some(d => /^Copying the project to New PC: \d of 2 files, \d+ of 12 MB$/.test(d)), 'while it copies, the job says how far it is: files and MB', [...new Set(details)].slice(0, 6).join(' | '));
      ok((s2.jobs.get(J3).detail || '') === '', 'and that line is gone when the copy is over');
      ok(!!last && last.removed.includes('video.bin') && (last.skipped || []).some(x => x.path === 'video.bin' && /changed while/.test(x.reason)),
        'the PC is told to remove what it got of that file, and the file is named as not copied: nothing truncated is left looking whole', JSON.stringify({ removed: last && last.removed, skipped: last && last.skipped }));
      const names = namesIn(tarOf(newer, J3, 'video.tar'));
      ok(names.join() === 'keep.txt,video.bin', 'and the stream is still a valid tar', names.join());
      newer.send({ type: 'job.exit', job: J3, code: 0, durationMs: 5 });
      newer.send({ type: 'job.artifact', job: J3, seq: 0, b64: '', last: true, count: 0, bytes: 0 });
      newer.send({ type: 'job.done', job: J3 });
      await p;
    }

    // A copy that cannot be made at all (the project's folder is gone): the
    // job ends at once with the reason, whichever worker it is.
    for (const [w, name, newWorker] of [[newer, 'New PC', true], [older, 'Older PC', false]]) {
      const G = join(D, `gone-${newWorker ? 'new' : 'old'}`); mkdirSync(G);
      writeFileSync(join(G, 'x.txt'), 'x\n');
      const { p, job: J4 } = await startCopy(w, name, G, `gone${newWorker ? 1 : 2}`);
      rm(G, { recursive: true, force: true });
      const t0 = Date.now();
      w.send({ type: 'job.manifest', job: J4, files: {} });
      const r = await p;
      const took = Date.now() - t0;
      ok(r.state === 'error' && new RegExp(`^Could not copy the project to ${name}: the project folder .* cannot be read \\(no longer there\\)$`).test(r.error) && took < 60000,
        `a copy that cannot be made (${newWorker ? 'newer' : 'older'} worker): the job ends at once, with the reason`, `${took} ms ${JSON.stringify(r).slice(0, 300)}`);
      await sleep(100);
      const pieces = piecesOf(w, J4);
      if (newWorker) ok(pieces.length === 1 && pieces[0].last === true && /cannot be read \(no longer there\)/.test(pieces[0].error || ''), 'a newer worker is told why, in a last piece with the error', JSON.stringify(pieces));
      else ok(pieces.length === 0 && w.of('job.cancel').some(m => m.job === J4), 'an older worker (it would take a broken stream for a whole copy) is sent no last piece: it is told to stop', JSON.stringify(pieces));
      // What the PC says afterwards does not replace the server's reason.
      w.send({ type: 'job.exit', job: J4, code: -1, durationMs: 0, error: 'the server could not send it: something shorter' });
      w.send({ type: 'job.done', job: J4 });
      await sleep(50);
      ok(/the project folder/.test(s2.jobs.get(J4).error) && s2.jobs.get(J4).state === 'error', 'and the reason stays the server\'s');
    }

    // A PC that comes back still holding a job the server has ended (its
    // copy broke off when the link dropped): it is told to stop, or it would
    // refuse the next job as "already running one" while the server takes it
    // for free.
    {
      const H = join(D, 'held'); mkdirSync(H);
      writeFileSync(join(H, 'x.txt'), 'x\n');
      const { p, job: J5 } = await startCopy(newer, 'New PC', H, 'held');
      rm(H, { recursive: true, force: true });
      newer.send({ type: 'job.manifest', job: J5, files: {} });
      const r5 = await p;
      ok(r5.state === 'error', 'a job the server ended while the PC still holds it', JSON.stringify(r5).slice(0, 200));
      // The PC also finished one of its own earlier (J2 above): that one needs no word.
      const doneJob = s2.jobs.list().find(x => x.state === 'done')?.job || '';
      newer.ws.close();
      await until(() => !s2.list().workers.find(w => w.id === kn.id).online);
      const back = fakeWorker(kn.key, { at: base2, caps: ['info', 'terminal', 'pause', 'jobs', 'source-errors'], jobs: [{ job: J5, state: 'running' }, ...(doneJob ? [{ job: doneJob, state: 'finished' }] : [])] });
      await back.ready; await until(() => back.of('welcome')[0]);
      const cancel = await until(() => back.of('job.cancel').find(m => m.job === J5), 3000);
      await sleep(100);
      ok(!!cancel && !back.of('job.attach').some(m => m.job === J5), 'the PC reconnects still holding it: it is told to stop (job.cancel), not to carry on');
      ok(!!doneJob && !back.of('job.cancel').some(m => m.job === doneJob), 'a job both sides have finished gets no cancel');
      ok(s2.jobs.get(J5).state === 'error' && /cannot be read/.test(s2.jobs.get(J5).error), 'and the job stays as the server ended it');
      // The next job goes to that PC, and is accepted.
      const N = join(D, 'next'); mkdirSync(N);
      writeFileSync(join(N, 'n.txt'), 'n\n');
      const next = await startCopy(back, 'New PC', N, 'next');
      back.send({ type: 'job.manifest', job: next.job, files: {} });
      ok(!!(await until(() => piecesOf(back, next.job).find(m => m.last), 5000)) && s2.jobs.get(next.job).state === 'preparing', 'and the next job on that PC starts', s2.jobs.get(next.job).state);
      back.send({ type: 'job.status', job: next.job, phase: 'running' });
      await until(() => s2.jobs.get(next.job).state === 'running');

      // A job that is only LOST here (the server restarted while it ran) is
      // not cancelled when the PC comes back with it: it carries on.
      s2.dispose(); await sleep(50);
      s2 = createWorkersService({ dataDir: join(D, 'data'), serverVersion: 't', jobsOptions: { copyProgressMs: 0, copyKeepaliveMs: 0 } });
      ok(s2.jobs.get(next.job).state === 'lost', 'after a restart the running job is lost, as far as the server knows', s2.jobs.get(next.job).state);
      try { back.ws.close(); } catch { /* closed with the service */ }
      const again = fakeWorker(kn.key, { at: base2, caps: ['info', 'terminal', 'pause', 'jobs', 'source-errors'], jobs: [{ job: next.job, state: 'running' }, { job: J5, state: 'running' }] });
      await again.ready; await until(() => again.of('welcome')[0]);
      const attach = await until(() => again.of('job.attach').find(m => m.job === next.job), 3000);
      await sleep(100);
      ok(!!attach && s2.jobs.get(next.job).state === 'running' && !again.of('job.cancel').some(m => m.job === next.job), 'a lost job the PC still runs is taken up again (job.attach), not cancelled', s2.jobs.get(next.job).state);
      ok(again.of('job.cancel').some(m => m.job === J5), 'while the one the server ended is cancelled again, for as long as the PC lists it');
      again.send({ type: 'job.exit', job: next.job, code: 0, durationMs: 5 });
      again.send({ type: 'job.artifact', job: next.job, seq: 0, b64: '', last: true, count: 0, bytes: 0 });
      again.send({ type: 'job.done', job: next.job });
      await until(() => s2.jobs.get(next.job).state === 'done');
      try { again.ws.close(); } catch { /* gone */ }
    }
  } catch (err) {
    ok(false, 'the copy checks ran', err.stack || err);
  } finally {
    for (const p of locked.reverse()) { try { chmodSync(p, 0o755); } catch { /* gone */ } }
    try { s2 && s2.dispose(); } catch { /* closed */ }
    try { srv2 && srv2.close(); } catch { /* closed */ }
  }
}

// ── A restart keeps the jobs ──
svc.dispose();
await sleep(50);
svc = createWorkersService({ dataDir: join(dir, 'data'), serverVersion: 't' });
{
  const v = svc.jobs.view(J, 100);
  ok(v && v.state === 'done' && /Finished/.test(v.tail) && v.artifacts && v.artifacts.count === 1, 'after a restart: the job, its log and its artifact are still there');
}

svc.dispose();
server.close();
try { rmSync(dir, { recursive: true, force: true }); } catch { /* temp */ }
console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
