#!/usr/bin/env node
/**
 * test-browser-stop.mjs — the server's headless browser, stopped while it is
 * still starting, leaves no Chrome of its own and no profile folder behind.
 *
 * src/browser-headless.js used to know its Chrome only once Chrome had
 * answered. A shutdown() or stopForExit() in that second removed the profile
 * and left that Chrome running; the start then went on to its second try (in
 * a profile folder that was no longer set), and its caller never learnt it
 * was stopped. The error of a Chrome that would not start said nothing of
 * why (card 5c2faaa78d408f88; phase 3, part D).
 *
 * And how long a start is waited for (phase 3, part H): a Chrome that has not
 * answered in time used to be killed and started again without its sandbox,
 * as cold as the first and given as long, so a slow first start on Windows
 * (Defender scanning it) ran out twice. Now only one that exits before it
 * answers gets the second try; one that is still starting is given the limit
 * once (CRUNDI_CHROME_START_MS here, 90 s on Windows) and the error says so.
 *
 * A stub Chrome (a small node script, POSIX only: Windows will not spawn a
 * script as a program) plays the browser that never answers, the one that
 * fails its first try, and the one that does not start at all. A real Chrome,
 * when the machine has one, is stopped while starting and after.
 *
 * Everything runs in a temp folder of the test's own (TMPDIR, TEMP, TMP,
 * HOME, USERPROFILE, DATA_DIR), as a dev instance with no .env.
 *
 * Run: node scripts/test-browser-stop.mjs
 */
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync, chmodSync, realpathSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, isAbsolute } from 'node:path';
import { spawnSync } from 'node:child_process';

let failed = 0;
const ok = (c, name, detail = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${name}${c || detail === '' ? '' : '\n      ' + String(detail).slice(0, 900)}`); if (!c) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 30000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(25); } return null; }

const root = realpathSync(mkdtempSync(join(tmpdir(), 'browser-stop-test-')));
const tmp = join(root, 'tmp');
mkdirSync(tmp);
for (const k of ['TMPDIR', 'TEMP', 'TMP']) process.env[k] = tmp;
process.env.HOME = root;
process.env.USERPROFILE = root;
process.env.DATA_DIR = join(root, 'data');
process.env.CRUNDI_DEV = '1';
process.env.DOTENV_PATH = join(root, 'no.env');
// CRUNDI_NO_CHROME: a real Chrome does not start here (the release's start check said so): the real-Chrome
// part SKIPs, aloud. The stubs still run, so the module is not told (it would refuse them too).
const noRealChrome = process.env.CRUNDI_NO_CHROME === '1';
delete process.env.CRUNDI_NO_CHROME;
// The limit a Chrome has to answer in, short for the stubs (the module reads it once, as it loads).
const START_MS = 6000;
process.env.CRUNDI_CHROME_START_MS = String(START_MS);
const systemChrome = process.env.CRUNDI_CHROME || '';
delete process.env.CRUNDI_CHROME;

const started = new Set();   // pids of stubs: anything still alive at the end is killed by PID
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (err) { return err.code === 'EPERM'; } };

let exitCode = 1;
try {
  const b = await import('../src/browser-headless.js');
  const { commandLines } = await import('../src/browser-profile-sweep.js');
  const realChrome = systemChrome || b.findChrome();
  const allLaunches = [];

  // ─── The stub ───
  const stub = join(root, 'stub-chrome');
  const log = join(root, 'stub.log');
  writeFileSync(stub, `#!${process.execPath}
const fs = require('fs');
const noSandbox = process.argv.includes('--no-sandbox');
const dir = (process.argv.find((a) => a.startsWith('--user-data-dir=')) || '').slice('--user-data-dir='.length);
fs.appendFileSync(process.env.STUB_LOG, JSON.stringify({ pid: process.pid, noSandbox, dir }) + '\\n');
// What a Chrome writes into its profile as it starts (only into a folder of its own: never the working folder).
if (require('path').isAbsolute(dir)) { try { fs.writeFileSync(require('path').join(dir, 'Local State'), '{}'); } catch {} }
const mode = process.env.STUB_MODE;
if (mode === 'exit' || ((mode === 'exit-then-hang' || mode === 'exit-then-slow') && !noSandbox)) {
  // A megabyte on stderr first: a pipe nobody reads is full long before that, and the stub would hang on it.
  const chunk = Buffer.from('x'.repeat(65535) + '\\n');
  for (let i = 0; i < 16; i++) { for (let off = 0; off < chunk.length;) { try { off += fs.writeSync(2, chunk, off); } catch (e) { if (e.code !== 'EAGAIN') throw e; } } }
  fs.writeSync(2, '[stub] error while loading shared libraries: libnss3.so: cannot open shared object file\\n');
  process.exit(7);
}
// A slow Chrome: it answers on the pipe, every command, but only STUB_DELAY ms after it was started.
// cdp-error: it answers at once, with an error, and goes on running.
if (mode === 'slow' || mode === 'exit-then-slow' || mode === 'cdp-error') {
  const t0 = Date.now();
  const out = fs.createWriteStream(null, { fd: 4 });
  let buf = '';
  fs.createReadStream(null, { fd: 3 }).on('data', (c) => {
    buf += c;
    for (let i = buf.indexOf('\0'); i >= 0; i = buf.indexOf('\0')) {
      const m = JSON.parse(buf.slice(0, i));
      buf = buf.slice(i + 1);
      if (mode === 'cdp-error') { out.write(JSON.stringify({ id: m.id, error: { message: 'stub refuses' } }) + '\0'); continue; }
      setTimeout(() => out.write(JSON.stringify({ id: m.id, result: { product: 'stub' } }) + '\0'), Math.max(0, Number(process.env.STUB_DELAY) - (Date.now() - t0)));
    }
  });
}
// A Chrome stuck starting: it never answers on the pipe, and in this mode it does not go on a plain SIGTERM either.
if (mode === 'stubborn' || mode === 'exit-then-hang') process.on('SIGTERM', () => {});
setInterval(() => {}, 1e6);
`);
  chmodSync(stub, 0o755);
  const launches = () => { try { return readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
  const useStub = (mode) => { allLaunches.push(...launches()); rmSync(log, { force: true }); process.env.CRUNDI_CHROME = stub; process.env.STUB_MODE = mode; process.env.STUB_LOG = log; };
  const settle = (p) => p.then((v) => ({ done: true, v }), (e) => ({ done: true, v: { ok: false, error: e.message } }));

  if (process.platform === 'win32') {
    console.log('SKIP  the stub Chrome parts: Windows does not start a script as a program (NOT verified here)');
  } else {
    // ─── 0. How long a start is waited for, and when it is tried again ───
    // A Chrome that has not answered in time is still starting, not refused by its sandbox: a second one, as
    // cold as the first, only waited as long again (both tries out of time on GitHub's Windows runner, 25 Dec).
    {
      useStub('hang');
      const t0 = Date.now();
      const res = await settle(b.handle({ type: 'browserClose', key: 'none' }));
      const took = Date.now() - t0;
      const ls = launches();
      for (const l of ls) started.add(l.pid);
      const err = res.v.error || '';
      ok(ls.length === 1, 'a Chrome that does not answer in time is not started a second time', JSON.stringify(ls));
      ok(ls.length > 0 && !ls[0].noSandbox, 'and the one start kept its sandbox', JSON.stringify(ls));
      ok(res.v.ok === false && new RegExp(`did not answer within ${START_MS / 1000} s`).test(err), 'the error says it did not answer in time, and the time', err);
      ok(!/exit|shared libraries/i.test(err), 'and not that it exited, nor the advice on shared libraries', err);
      ok(took >= START_MS - 200 && took < START_MS + 8000, 'the limit is waited for once, not twice', `${took} ms`);
      ok(ls.every((l) => !alive(l.pid)), 'the Chrome that did not answer is stopped', JSON.stringify(ls));
      ok(ls.length > 0 && !existsSync(ls[0].dir) && b.profilePath() === '' && !b.isRunning(), 'and its profile folder is gone', ls[0] && ls[0].dir);
    }
    {
      useStub('slow');
      process.env.STUB_DELAY = String(START_MS / 2);
      const res = await settle(b.handle({ type: 'browserClose', key: 'none' }));
      const ls = launches();
      for (const l of ls) started.add(l.pid);
      ok(res.v.error === 'Browser not found' && b.isRunning(), `a slow Chrome (its first answer after ${START_MS / 2000} s) comes up`, JSON.stringify(res.v));
      ok(ls.length === 1 && !ls[0].noSandbox && !b.sandboxStatus().sandboxDisabled, 'started once, with its sandbox', JSON.stringify(ls));
      const dir = b.profilePath();
      await b.shutdown();
      ok(ls.every((l) => !alive(l.pid)) && !existsSync(dir), 'and a stop ends it and removes its profile', dir);
    }
    {
      // The start's limit is the only one on that first answer: a command's own limit (30 s, here 1 s) must
      // not cut it short, nor its end be taken for an exit (it was: the slow Chrome killed, a second without the sandbox).
      useStub('slow');
      process.env.STUB_DELAY = String(START_MS / 2);
      process.env.CRUNDI_CDP_TIMEOUT_MS = '1000';
      const t0 = Date.now();
      const res = await settle(b.handle({ type: 'browserClose', key: 'none' }));
      const took = Date.now() - t0;
      delete process.env.CRUNDI_CDP_TIMEOUT_MS;
      const ls = launches();
      for (const l of ls) started.add(l.pid);
      ok(res.v.error === 'Browser not found' && b.isRunning(), `a Chrome slower than a command's limit (1 s) but within the start's comes up`, JSON.stringify(res.v) + ` after ${took} ms`);
      ok(ls.length === 1 && !ls[0].noSandbox && !b.sandboxStatus().sandboxDisabled, 'started once, with its sandbox', JSON.stringify(ls));
      await b.shutdown();
      ok(ls.every((l) => !alive(l.pid)), 'and a stop ends it', JSON.stringify(ls));
    }
    {
      // Only a Chrome that exited gets the second try: one that is running but did not answer as it should is not refused by its sandbox.
      useStub('cdp-error');
      const res = await settle(b.handle({ type: 'browserClose', key: 'none' }));
      const ls = launches();
      for (const l of ls) started.add(l.pid);
      const err = res.v.error || '';
      ok(ls.length === 1 && !ls[0].noSandbox, 'a Chrome that answers with an error and goes on running is not started again', JSON.stringify(ls));
      ok(res.v.ok === false && /did not answer \(stub refuses\), and was still running/.test(err) && !/shared libraries|slow/i.test(err), 'the error says so, with its answer', err);
      ok(ls.every((l) => !alive(l.pid)) && !b.isRunning() && b.profilePath() === '', 'it is stopped, its profile gone', JSON.stringify(ls));
    }
    {
      useStub('exit-then-hang');
      process.env.STUB_MODE = 'exit-then-slow';
      const res = await settle(b.handle({ type: 'browserClose', key: 'none' }));
      const ls = launches();
      for (const l of ls) started.add(l.pid);
      ok(ls.length === 2 && !ls[0].noSandbox && ls[1].noSandbox, 'a Chrome that exits before it answers gets its second try, without the sandbox', JSON.stringify(ls));
      ok(res.v.error === 'Browser not found' && b.isRunning() && b.sandboxStatus().sandboxDisabled, 'which comes up, and says the sandbox is off', JSON.stringify(res.v) + ' ' + JSON.stringify(b.sandboxStatus()));
      await b.shutdown();
      ok(ls.every((l) => !alive(l.pid)), 'and a stop ends it', JSON.stringify(ls));
    }

    // ─── 1. Stopped while Chrome has not answered yet ───
    for (const [mode, how, stop] of [['hang', 'shutdown()', () => b.shutdown()], ['stubborn', 'stopForExit()', () => b.stopForExit()]]) {
      useStub(mode);
      let res = null;
      const call = settle(b.handle({ type: 'browserOpen', key: 'p1', url: 'about:blank' })).then((r) => { res = r; });
      const first = await until(() => launches()[0]);
      ok(!!first, `${mode}: the stub was started`);
      if (!first) continue;
      started.add(first.pid);
      const t0 = Date.now();
      await stop();
      ok(!alive(first.pid), `${mode}: ${how} while it starts stops that Chrome (it ${mode === 'stubborn' ? 'ignores SIGTERM' : 'never answers'})`, `pid ${first.pid} still running`);
      ok(!existsSync(first.dir), `${mode}: its profile folder is gone`, first.dir);
      await until(() => res, 30000);
      ok(res && res.v && res.v.ok === false && /stopped/i.test(res.v.error || ''), `${mode}: the caller is told the start was stopped, at once`, JSON.stringify(res) + ` after ${Date.now() - t0} ms`);
      ok(res && Date.now() - t0 < 15000, `${mode}: within seconds, not the launch timeout`, `${Date.now() - t0} ms`);
      await sleep(300);   // (a second try would have been spawned by now)
      ok(launches().length === 1, `${mode}: a stopped start does not go on to its second try`, JSON.stringify(launches()));
      for (const l of launches()) started.add(l.pid);
      ok(!b.isRunning() && b.profilePath() === '', `${mode}: the module is left with no browser and no profile`, b.profilePath());
    }

    // ─── 2. Stopped during the second try (the first one failed) ───
    {
      useStub('exit-then-hang');
      let res = null;
      settle(b.handle({ type: 'browserOpen', key: 'p2', url: 'about:blank' })).then((r) => { res = r; });
      const second = await until(() => launches()[1], 30000);
      ok(!!second && second.noSandbox && !!second.dir && second.dir === launches()[0].dir, 'exit-then-hang: the second try starts, without the sandbox, in the same profile', JSON.stringify(launches()));
      if (second) {
        started.add(second.pid);
        await b.stopForExit();
        ok(!alive(second.pid), 'stopForExit() during the second try stops that Chrome', `pid ${second.pid}`);
        ok(!existsSync(second.dir), 'and its profile folder is gone', second.dir);
        await until(() => res, 30000);
        ok(res && /stopped/i.test(res.v.error || ''), 'and the caller is told it was stopped', JSON.stringify(res));
      }
    }

    // ─── 3. A Chrome that does not start: why, and nothing left ───
    {
      useStub('exit');
      const t0 = Date.now();
      const res = await settle(b.handle({ type: 'browserOpen', key: 'p3', url: 'about:blank' }));
      const ls = launches();
      for (const l of ls) started.add(l.pid);
      const err = res.v.error || '';
      ok(res.v.ok === false && /would not start/i.test(err), 'a Chrome that does not start: the call fails', err);
      ok(/\b7\b/.test(err) && /code/i.test(err), 'the error has its exit code', err);
      ok(/libnss3\.so/.test(err), 'and the end of its stderr', err);
      ok(err.length < 2000, 'only the end of it, not the megabyte before', String(err.length));
      ok(Date.now() - t0 < 15000, 'its stderr is read as it comes, so a Chrome that writes a lot is not held up on a full pipe', `${Date.now() - t0} ms`);
      ok(ls.length === 2 && ls.every((l) => !alive(l.pid)), 'both tries ran, and neither is left', JSON.stringify(ls));
      ok(ls.length > 0 && !existsSync(ls[0].dir) && b.profilePath() === '', 'its profile folder is removed', ls[0] && ls[0].dir);
    }
  }

  allLaunches.push(...launches());
  // ─── 4. A real Chrome ───
  if (noRealChrome) {
    console.log('SKIP  the real Chrome parts: CRUNDI_NO_CHROME is set, a real Chrome does not start here (NOT verified here)');
  } else if (!realChrome) {
    console.log('SKIP  the real Chrome parts: no Chrome on this machine (NOT verified here)');
  } else {
    process.env.CRUNDI_CHROME = realChrome;
    delete process.env.STUB_MODE;
    // The command lines of the machine's processes: /proc on Linux; on Windows, every chrome* process's
    // (there proc.kill() ends chrome.exe alone, and its helpers have to be counted to be seen).
    const winLines = () => {
      const r = spawnSync('powershell', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process -Filter \"Name like 'chrome%'\" | ForEach-Object { $_.CommandLine }"], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
      return r.status === 0 ? String(r.stdout || '').split(/\r?\n/).filter(Boolean).map((l) => [l]) : null;
    };
    const lines = () => (process.platform === 'win32' ? winLines() : commandLines());
    const procs = lines();
    const ours = (dir) => (lines() || []).filter((args) => args.join(' ').includes(dir));
    // Stopped while starting: as soon as the profile is made, before Chrome can have answered.
    {
      let res = null;
      settle(b.handle({ type: 'browserOpen', key: 'r1', url: 'about:blank' })).then((r) => { res = r; });
      const dir = await until(() => b.profilePath(), 10000);
      ok(!!dir, 'real Chrome: a profile is made for it');
      if (dir) {
        await b.shutdown();
        await until(() => res, 30000);
        ok(res && res.v.ok === false && /stopped/i.test(res.v.error || ''), 'real Chrome stopped while starting: the caller is told', JSON.stringify(res && res.v));
        if (procs) ok(!!(await until(() => ours(dir).length === 0, 10000)), 'no process of that Chrome is left', JSON.stringify(ours(dir)).slice(0, 400));
        ok(!existsSync(dir), 'its profile folder is gone', dir);
      }
    }
    // Then it starts again as usual, and stopForExit() takes it all.
    {
      const r = await b.handle({ type: 'browserOpen', key: 'r2', url: 'about:blank' });
      const dir = b.profilePath();
      ok(r && r.ok !== false && b.isRunning(), 'real Chrome: a later call starts it again', JSON.stringify(r));
      const running = procs && dir ? ours(dir).length : 0;
      if (procs && dir) ok(running > 0, 'its processes are there', running);
      if (procs && dir) console.log(`      (${running} processes of that Chrome while it ran)`);
      await b.stopForExit();
      if (procs && dir) ok(!!(await until(() => ours(dir).length === 0, 10000)), 'after stopForExit() none of them is left', JSON.stringify(ours(dir)).slice(0, 400));
      ok(!!dir && !existsSync(dir) && !b.isRunning(), 'and its profile folder is gone', dir);
    }
  }
  // Every Chrome this test saw started had a profile folder of its own, in the temp folder; none wrote into the working one.
  if (process.platform !== 'win32') ok(allLaunches.length > 0 && allLaunches.every((l) => l.dir && isAbsolute(l.dir) && l.dir.startsWith(tmp)), 'every start had a profile folder of its own, never an empty one', JSON.stringify(allLaunches.filter((l) => !l.dir || !l.dir.startsWith(tmp))));
  ok(!existsSync(join(process.cwd(), 'Local State')), 'nothing of a profile landed in the working folder');
  exitCode = failed ? 1 : 0;
} catch (err) {
  console.log('FAIL  the test itself threw: ' + (err && err.stack || err));
} finally {
  for (const pid of started) { try { if (alive(pid)) { process.kill(pid, 'SIGKILL'); console.log(`(killed a stub left running: ${pid})`); } } catch { /* gone */ } }
  try { rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ }
}
console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(exitCode);
