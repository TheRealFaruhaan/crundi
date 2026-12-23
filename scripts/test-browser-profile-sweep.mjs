#!/usr/bin/env node
/**
 * test-browser-profile-sweep.mjs — stale profile folders of the server's
 * browser are removed when it starts, and never one that is in use.
 *
 * The headless browser keeps its profile in <temp>/crundi-chrome-XXXXXX. A
 * server that was killed left the folder there for good (two dozen had piled
 * up on one machine). src/browser-profile-sweep.js removes them before the
 * browser starts. The temp folder is shared with every other Crundi on the
 * machine (the live server's profile is in the same one), so what matters
 * most here is what is KEPT: a folder a process is using, a fresh one, the
 * profile of another Crundi's running browser.
 *
 * Everything below happens in a temp folder of the test's own: the real
 * temp folder is never looked at. The parts with a real Chrome need one on
 * the machine; without it they are skipped, loudly.
 *
 * Run: node scripts/test-browser-profile-sweep.mjs
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, symlinkSync, chmodSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir, hostname } from 'node:os';
import { join } from 'node:path';

let failed = 0;
const ok = (c, name, detail = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${name}${c || detail === '' ? '' : '\n      ' + String(detail).slice(0, 700)}`); if (!c) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 30000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(50); } return null; }

// The real temp folder as it was, before this test points TMPDIR at its own.
const realTmp = tmpdir();
const root = realpathSync(mkdtempSync(join(realTmp, 'sweep-test-')));
const started = [];   // processes this test started: stopped by PID at the end
const DAY = 24 * 3600 * 1000;
let exitCode = 1;
try {
  const { sweepStaleProfiles, makeProbe, lockOwner, pidAlive, commandLines, sweepLine, socketDirOf, removeSocketDir, PROFILE_PREFIX, MIN_AGE_MS } = await import('../src/browser-profile-sweep.js');
  const profile = (dir, name, files = { 'Local State': '{}' }) => {
    const p = join(dir, PROFILE_PREFIX + name);
    mkdirSync(join(p, 'Default'), { recursive: true });
    for (const [f, text] of Object.entries(files)) writeFileSync(join(p, f), text);
    return p;
  };
  const later = () => Date.now() + 2 * DAY;   // "two days from now": every folder made here is old by then
  ok(PROFILE_PREFIX === 'crundi-chrome-' && MIN_AGE_MS >= 5 * 60 * 1000, 'the folders are crundi-chrome-*, and one younger than some minutes is never taken', String(MIN_AGE_MS));

  // ─── The rule, with a probe the test gives ───
  {
    const dir = join(root, 'rule');
    mkdirSync(dir);
    const stale = profile(dir, 'stale1'), stale2 = profile(dir, 'stale2'), busy = profile(dir, 'busy01'), other = profile(dir, 'other1');
    const asked = [];
    const probe = (p) => { asked.push(p); return p === busy ? 'a running process is using it' : (p === other ? 'process 4242 holds its lock' : ''); };
    // Things that are not profiles of ours.
    writeFileSync(join(dir, PROFILE_PREFIX + 'afile'), 'a file of that name');
    mkdirSync(join(dir, 'elsewhere'));
    writeFileSync(join(dir, 'elsewhere', 'precious.txt'), 'keep');
    symlinkSync(join(dir, 'elsewhere'), join(dir, PROFILE_PREFIX + 'alink'));
    mkdirSync(join(dir, 'chrome-crundi-zz'));
    mkdirSync(join(dir, 'my-' + PROFILE_PREFIX + 'x'));
    const dry = sweepStaleProfiles({ dir, inUse: probe, now: later(), dryRun: true });
    ok(dry.removed.length === 2 && existsSync(stale) && existsSync(stale2), 'a dry run says what would go and removes nothing', JSON.stringify(dry));
    const r = sweepStaleProfiles({ dir, inUse: probe, now: later() });
    ok(JSON.stringify(r.removed) === JSON.stringify(['crundi-chrome-stale1', 'crundi-chrome-stale2']) && !existsSync(stale) && !existsSync(stale2), 'a stale folder is removed', JSON.stringify(r));
    ok(existsSync(join(busy, 'Local State')) && r.kept.some((k) => k.name === 'crundi-chrome-busy01' && /running process/.test(k.why)), 'one a running process is using is kept, whole', JSON.stringify(r.kept));
    ok(existsSync(join(other, 'Local State')) && r.kept.some((k) => k.name === 'crundi-chrome-other1' && /holds its lock/.test(k.why)), 'another Crundi\'s, whose browser holds its lock, is kept', JSON.stringify(r.kept));
    ok(existsSync(join(dir, PROFILE_PREFIX + 'afile')) && existsSync(join(dir, PROFILE_PREFIX + 'alink')) && existsSync(join(dir, 'elsewhere', 'precious.txt')) && existsSync(join(dir, 'chrome-crundi-zz')) && existsSync(join(dir, 'my-' + PROFILE_PREFIX + 'x')) && !asked.some((p) => /afile|alink|elsewhere|zz|my-/.test(p)),
      'a file or a link of that name, and folders named otherwise, are not touched (a link is not followed)');
    // Fresh: made a moment ago, no process names it yet.
    const fresh = profile(dir, 'fresh1');
    const f = sweepStaleProfiles({ dir, inUse: () => '' });
    ok(existsSync(fresh) && f.removed.length === 0 && f.kept.some((k) => k.name === 'crundi-chrome-fresh1' && /fresh/.test(k.why)) && existsSync(busy), 'a fresh folder is kept, though nothing is using it yet (and so is everything else made within the last minutes)', JSON.stringify(f));
    const edge = sweepStaleProfiles({ dir, inUse: () => 'in use', now: Date.now() + MIN_AGE_MS + 60000, dryRun: true });
    ok(edge.removed.length === 0 && edge.kept.every((k) => k.why === 'in use'), 'past that age the probe decides', JSON.stringify(edge));
    // The caller's own folder is never taken, whatever the probe says.
    const mine = sweepStaleProfiles({ dir, inUse: () => '', now: later(), keep: [busy], dryRun: true });
    ok(!mine.removed.includes('crundi-chrome-busy01') && mine.removed.includes('crundi-chrome-other1'), 'a folder the caller names as its own is never taken');
    // A probe that throws: kept.
    const thrown = sweepStaleProfiles({ dir, inUse: () => { throw new Error('boom'); }, now: later() });
    ok(thrown.removed.length === 0 && existsSync(busy) && existsSync(fresh), 'when it cannot be told whether a folder is in use, it is kept', JSON.stringify(thrown));
    // Another user's folder.
    const foreign = sweepStaleProfiles({ dir, inUse: () => '', now: later(), uid: (process.getuid ? process.getuid() : 0) + 1, dryRun: true });
    ok(foreign.removed.length === 0 && foreign.kept.every((k) => /another user/.test(k.why)), 'a folder that is another user\'s is left alone', JSON.stringify(foreign));
    // Off Linux, with no probe given: nothing at all.
    const win = sweepStaleProfiles({ dir, now: later(), platform: 'win32' });
    const mac = sweepStaleProfiles({ dir, now: later(), platform: 'darwin' });
    ok(win.removed.length === 0 && /Linux/.test(win.skipped || '') && mac.removed.length === 0 && existsSync(busy), 'on Windows and macOS the sweep does nothing', JSON.stringify([win, mac]));
    // A folder that cannot be read at all.
    const none = sweepStaleProfiles({ dir: join(root, 'not-there'), now: later(), platform: 'linux', inUse: () => '' });
    ok(none.removed.length === 0 && none.failed.length === 0 && /cannot read/.test(none.skipped || ''), 'a temp folder that cannot be read is no error', JSON.stringify(none));
  }

  // ─── Chrome's own folder for its socket goes with the profile, and no other ───
  {
    const dir = join(root, 'sockets');
    mkdirSync(dir);
    const sockDir = (name, extra = {}) => { const d = join(dir, 'org.chromium.Chromium.' + name); mkdirSync(d); writeFileSync(join(d, 'SingletonSocket'), ''); symlinkSync('123', join(d, 'SingletonCookie')); for (const [f, t] of Object.entries(extra)) writeFileSync(join(d, f), t); return d; };
    const mineSock = sockDir('Mine01'), strangerSock = sockDir('Other1'), busySock = sockDir('Busy01'), oddSock = sockDir('Odd001', { 'notes.txt': 'not chrome\'s' });
    const p1 = profile(dir, 'sock01'), p2 = profile(dir, 'sock02'), p3 = profile(dir, 'sock03'), p4 = profile(dir, 'sock04'), p5 = profile(dir, 'sock05');
    symlinkSync(join(mineSock, 'SingletonSocket'), join(p1, 'SingletonSocket'));
    symlinkSync(join(busySock, 'SingletonSocket'), join(p2, 'SingletonSocket'));
    // Links that are not what Chrome makes: to a folder of another name, to another place, to a folder with more in it.
    mkdirSync(join(dir, 'precious'));
    writeFileSync(join(dir, 'precious', 'SingletonSocket'), 'keep');
    symlinkSync(join(dir, 'precious', 'SingletonSocket'), join(p3, 'SingletonSocket'));
    symlinkSync(join(root, 'org.chromium.Chromium.Else01', 'SingletonSocket'), join(p4, 'SingletonSocket'));
    symlinkSync(join(oddSock, 'SingletonSocket'), join(p5, 'SingletonSocket'));
    ok(socketDirOf(p1, dir) === mineSock && socketDirOf(p3, dir) === '' && socketDirOf(p4, dir) === '' && socketDirOf(join(dir, 'nope'), dir) === '' && socketDirOf(p5, dir) === oddSock,
      'the socket folder of a profile is the org.chromium.Chromium.* folder in the temp folder its link points at, and nothing else');
    const r = sweepStaleProfiles({ dir, inUse: (p) => (p === p2 ? 'a running process is using it' : ''), now: later() });
    ok(r.removed.length === 4 && !existsSync(p1) && !existsSync(mineSock), 'with a stale profile goes the socket folder its Chrome left', JSON.stringify(r));
    ok(existsSync(p2) && existsSync(join(busySock, 'SingletonSocket')), 'a profile in use keeps its socket folder');
    ok(existsSync(join(strangerSock, 'SingletonSocket')), 'a socket folder no removed profile points at is left: it may be another program\'s');
    ok(existsSync(join(dir, 'precious', 'SingletonSocket')) && existsSync(join(oddSock, 'notes.txt')), 'a link to anything else, or to a folder that holds more than Chrome\'s socket, removes nothing there');
    ok(removeSocketDir('') === false && removeSocketDir(join(dir, 'precious')) === false && removeSocketDir(strangerSock, (process.getuid ? process.getuid() : 0) + 1) === false && existsSync(strangerSock), 'nor is a folder removed that is not ours');
  }

  // ─── One that cannot be removed does not stop anything ───
  {
    const dir = join(root, 'stuck');
    mkdirSync(dir);
    const good = profile(dir, 'good01'), bad = profile(dir, 'bad001'), good2 = profile(dir, 'good02');
    let r = null, threw = false;
    try { r = sweepStaleProfiles({ dir, inUse: () => '', now: later(), remove: (p) => { if (p === bad) { const e = new Error('EACCES: permission denied'); e.code = 'EACCES'; throw e; } rmSync(p, { recursive: true, force: true }); } }); } catch { threw = true; }
    ok(!threw && r.removed.length === 2 && !existsSync(good) && !existsSync(good2) && existsSync(bad) && r.failed.length === 1 && r.failed[0].name === 'crundi-chrome-bad001' && r.failed[0].error === 'EACCES', 'a folder that cannot be removed is reported and left; the others still go, and nothing is thrown', JSON.stringify(r));
    ok(/removed 2 profile folders/.test(sweepLine(r, dir)) && /could not remove crundi-chrome-bad001: EACCES/.test(sweepLine(r, dir)) && sweepLine({ removed: [], kept: [], failed: [] }) === '', 'the log line says what went and what could not; a sweep that did nothing says nothing', sweepLine(r, dir));
    // The real thing: a folder inside it that may not be written to (not as root, who may do anything).
    if (process.getuid && process.getuid() !== 0) {
      const locked = profile(dir, 'locked');
      writeFileSync(join(locked, 'Default', 'History'), 'x');
      chmodSync(join(locked, 'Default'), 0o500);
      let rr = null, threw2 = false;
      try { rr = sweepStaleProfiles({ dir, inUse: () => '', now: later() }); } catch { threw2 = true; }
      chmodSync(join(locked, 'Default'), 0o700);
      ok(!threw2 && rr.failed.some((x) => x.name === 'crundi-chrome-locked') && existsSync(join(locked, 'Default', 'History')), 'the same with a folder the file system will not let go of', JSON.stringify(rr));
    }
  }

  // ─── The real probe: what a running process holds ───
  if (process.platform !== 'linux') {
    console.log('SKIP  the real in-use probe: it reads /proc, and this is not Linux (the sweep does nothing here). NOT verified here.');
  } else {
    const dir = join(root, 'real');
    mkdirSync(dir);
    ok(Array.isArray(commandLines()) && commandLines().some((a) => a.some((x) => x.includes('test-browser-profile-sweep'))), 'the running processes can be listed here, this test among them');
    ok(commandLines(join(root, 'no-proc')) === null, 'where they cannot be listed, that is said (null), not "none are running"');
    ok(pidAlive(process.pid) && pidAlive(1) && !pidAlive(0) && !pidAlive(-5) && !pidAlive(2 ** 22 + 12345), 'a process id is alive when it is ours, or someone else\'s; not when there is none');

    // A stand-in for a browser: a process with the folder in its command line, as Chrome and its helpers have.
    const held = profile(dir, 'held01'), free = profile(dir, 'free01'), prefix = profile(dir, 'held01-not');
    const holder = spawn(process.execPath, ['-e', 'setInterval(function () {}, 1000)', '--', '--user-data-dir=' + held], { stdio: 'ignore' });
    started.push(holder);
    await until(() => commandLines().some((a) => a.includes('--user-data-dir=' + held)));
    const probe = makeProbe();
    ok(/running process/.test(probe(held)) && probe(free) === '' && probe(prefix) === '', 'a folder a running process names in its command line is in use; one nobody names is not, nor one whose name only starts the same', JSON.stringify([probe(held), probe(free), probe(prefix)]));
    // A helper names something INSIDE the folder (Chrome's crash handler: --database=<folder>/Crashpad).
    const inner = profile(dir, 'inner1');
    const helper = spawn(process.execPath, ['-e', 'setInterval(function () {}, 1000)', '--', '--database=' + join(inner, 'Crashpad')], { stdio: 'ignore' });
    started.push(helper);
    await until(() => commandLines().some((a) => a.includes('--database=' + join(inner, 'Crashpad'))));
    ok(/running process/.test(makeProbe()(inner)), 'a process that names something inside the folder counts too');
    const r1 = sweepStaleProfiles({ dir, now: later() });
    ok(existsSync(join(held, 'Local State')) && existsSync(join(inner, 'Local State')) && !existsSync(free) && r1.removed.includes('crundi-chrome-free01') && r1.kept.some((k) => k.name === 'crundi-chrome-held01'), 'the sweep, with its own probe: the folders in use stay, the one nobody uses goes', JSON.stringify(r1));
    // Where the processes cannot be listed, nothing goes.
    const blind = sweepStaleProfiles({ dir, now: later(), inUse: makeProbe({ procDir: join(root, 'no-proc') }) });
    ok(blind.removed.length === 0 && blind.kept.length === 2 && blind.kept.every((k) => /cannot be listed/.test(k.why)) && existsSync(held) && existsSync(inner), 'when the running processes cannot be listed, nothing is removed', JSON.stringify(blind));

    // Chrome's own lock: SingletonLock -> "host-pid".
    const lockedLive = profile(dir, 'lock01'), lockedDead = profile(dir, 'lock02'), lockedFar = profile(dir, 'lock03'), lockedOdd = profile(dir, 'lock04');
    symlinkSync(`${hostname()}-${process.pid}`, join(lockedLive, 'SingletonLock'));
    symlinkSync(`${hostname()}-${2 ** 22 + 4321}`, join(lockedDead, 'SingletonLock'));
    symlinkSync(`some-other-host-${process.pid}`, join(lockedFar, 'SingletonLock'));
    symlinkSync('not what chrome writes', join(lockedOdd, 'SingletonLock'));
    ok(JSON.stringify(lockOwner(lockedLive)) === JSON.stringify({ host: hostname(), pid: process.pid }) && lockOwner(free) === null && lockOwner(lockedFar).host === 'some-other-host', 'the lock link is read as host and process id', JSON.stringify(lockOwner(lockedLive)));
    const p2 = makeProbe();
    ok(/holds its lock/.test(p2(lockedLive)) && p2(lockedDead) === '' && /another machine/.test(p2(lockedFar)) && p2(lockedOdd) === '', 'a lock held by a live process here keeps the folder, and so does a lock from another machine; the lock of a process that is gone does not', JSON.stringify([p2(lockedLive), p2(lockedDead), p2(lockedFar), p2(lockedOdd)]));

    // The holder ends: now its folder is nobody's.
    holder.kill('SIGKILL');
    await until(() => !pidAlive(holder.pid) || holder.exitCode !== null || holder.signalCode !== null);
    await until(() => !commandLines().some((a) => a.includes('--user-data-dir=' + held)));
    const r2 = sweepStaleProfiles({ dir, now: later() });
    ok(!existsSync(held) && r2.removed.includes('crundi-chrome-held01') && existsSync(inner) && existsSync(lockedLive) && existsSync(lockedFar) && !existsSync(lockedDead), 'once the process is gone its folder goes at the next sweep; the others in use still stay', JSON.stringify(r2));
  }

  // ─── A real Chrome: another Crundi's browser, running, then killed ───
  // TMPDIR is what Node reads on Linux and macOS; TEMP and TMP on Windows.
  process.env.TMPDIR = process.env.TEMP = process.env.TMP = join(root, 'tmp');
  mkdirSync(process.env.TMPDIR);
  const headless = await import('../src/browser-headless.js');
  const chrome = process.platform === 'linux' ? headless.findChrome() : null;
  // (Not a check that may fail and go on: from here a browser is started, and its sweep must look nowhere else.)
  if (chrome && (tmpdir() !== process.env.TMPDIR || !tmpdir().startsWith(root + '/'))) throw new Error(`the temp folder is ${tmpdir()}, not the test's own: stopping before any browser is started`);
  if (!chrome) {
    console.log('SKIP  the parts with a real Chrome: no headless browser on this machine, or not Linux. NOT verified here.');
  } else {
    const tmp = process.env.TMPDIR;
    ok(tmpdir() === tmp && tmp.startsWith(root), 'the browser under test keeps its profile in the test\'s own temp folder, not the real one', tmpdir());
    // "Another Crundi": a Chrome started the way the server starts its own, in a profile of its own.
    const theirs = join(tmp, PROFILE_PREFIX + 'theirs');
    mkdirSync(theirs);
    const other = spawn(chrome, ['--no-sandbox', '--headless=new', '--disable-gpu', '--remote-debugging-port=0', '--user-data-dir=' + theirs, '--no-first-run', '--no-default-browser-check', '--disable-dev-shm-usage', '--disable-background-networking', '--disable-extensions', '--mute-audio', 'about:blank'], { stdio: 'ignore' });
    started.push(other);
    const up = await until(() => existsSync(join(theirs, 'DevToolsActivePort')) && lockOwner(theirs));
    ok(!!up && lockOwner(theirs).pid === other.pid && lockOwner(theirs).host === hostname(), 'a running Chrome holds SingletonLock in its profile, naming this machine and its own process', JSON.stringify(lockOwner(theirs)));
    // (Its helpers come up a moment after it.)
    const count = () => commandLines().filter((a) => a.some((x) => x.includes('--user-data-dir=' + theirs))).length;
    await until(() => count() >= 2, 15000);
    const helpers = count();
    ok(helpers >= 2 && /running process/.test(makeProbe()(theirs)), `Chrome and its helper processes carry the folder in their command lines (${helpers} of them): the probe sees it in use`);
    // A helper's command line is ONE string, its arguments joined by spaces: the probe must find the folder in it
    // all the same (a helper can outlive the browser by a moment, and is then all that names the folder).
    {
      const fakeProc = join(root, 'proc-helpers');
      const lines = commandLines().filter((a) => a.some((x) => x.includes(theirs)) && !a.includes('--user-data-dir=' + theirs));
      lines.forEach((a, i) => { mkdirSync(join(fakeProc, String(100 + i)), { recursive: true }); writeFileSync(join(fakeProc, String(100 + i), 'cmdline'), a.join('\0')); });
      ok(lines.length >= 1 && lines.every((a) => a.some((x) => / --user-data-dir=/.test(x))) && /running process/.test(makeProbe({ procDir: fakeProc })(theirs)) && makeProbe({ procDir: fakeProc })(theirs + '-not') === '' && makeProbe({ procDir: fakeProc })(theirs.slice(0, -1)) === '',
        `with only its helpers left (${lines.length} of them, each command line one string), the folder is still seen in use; a folder whose name only starts the same, or is one letter shorter, is not`, JSON.stringify(lines.map((a) => a.length)));
    }
    // Left-overs beside it: a stale one, a fresh one, one that cannot be removed.
    const stale = profile(tmp, 'stale9', { 'Local State': '{}', 'DevToolsActivePort': '1\n/x' });
    const dry = sweepStaleProfiles({ dir: tmp, now: later(), dryRun: true });
    ok(dry.removed.includes('crundi-chrome-stale9') && !dry.removed.includes('crundi-chrome-theirs') && dry.kept.some((k) => k.name === 'crundi-chrome-theirs'), 'two days on, with the real probe: the left-over would go, the running browser\'s profile would not', JSON.stringify(dry));

    // Now this server's own browser starts in the same temp folder: the sweep runs before it makes its profile.
    // (The folders here are minutes old at most, so the sweep at this start takes nothing: that is the
    // rule for a folder another Crundi made a moment ago.)
    const o = await headless.handle({ type: 'browserOpen', key: 'sweep-test', url: 'about:blank', width: 400, height: 300 });
    ok(o.ok === true && headless.isRunning() && headless.profilePath().startsWith(join(tmp, PROFILE_PREFIX)), 'the server\'s browser starts beside it, in a profile folder of its own', JSON.stringify(o).slice(0, 200));
    // Spoken to over its own pipes: a port on loopback would be open to whatever shares the machine's network.
    ok(!existsSync(join(headless.profilePath(), 'DevToolsActivePort')) && !commandLines().some((a) => a.some((x) => x.includes(headless.profilePath())) && a.some((x) => x.includes('--remote-debugging-port'))), 'it opens no debugging port');
    {
      const { createServer } = await import('node:http');
      const web = createServer((q, s) => { if (q.url === '/away') { s.writeHead(302, { location: 'http://169.254.169.254/latest/meta-data/' }); s.end(); } else { s.writeHead(200, { 'content-type': 'text/html' }); s.end('<title>here</title>' + 'x'.repeat(300000)); } });
      await new Promise((r) => web.listen(0, '127.0.0.1', r));
      const at = 'http://127.0.0.1:' + web.address().port, go = (url) => headless.handle({ type: 'browserNavigate', key: 'sweep-test', url }).catch((e) => ({ ok: false, error: e.message }));
      const here = await go(at + '/'), text = await headless.handle({ type: 'browserEval', key: 'sweep-test', code: 'document.title + document.body.textContent.length' });
      const straight = await go('http://169.254.169.254/'), sent = await go(at + '/away');
      ok(here.ok && String(text.result) === 'here300000', 'a page is opened and read through them, a long answer whole', JSON.stringify([here, String(text.result).slice(0, 60)]));
      ok(!straight.ok && !sent.ok && /UNREACHABLE/.test(straight.error + '') && /UNREACHABLE/.test(sent.error + ''), 'a cloud machine\'s own address is not opened, nor by a page that leads there', JSON.stringify([straight, sent]));
      web.close();
    }
    const first = headless.lastSweep();
    ok(first && first.removed.length === 0 && existsSync(stale) && first.kept.some((k) => k.name === 'crundi-chrome-stale9' && /fresh/.test(k.why)) && first.kept.some((k) => k.name === 'crundi-chrome-theirs'), 'a start sweeps first; folders made within the last minutes are left, whoever made them', JSON.stringify(first));
    const mine = headless.profilePath();
    // Two days on, both browsers still running: only the left-over would go.
    const both = sweepStaleProfiles({ dir: tmp, now: later(), dryRun: true });
    ok(JSON.stringify(both.removed) === JSON.stringify(['crundi-chrome-stale9']) && both.kept.length === 2, 'with two browsers running, each profile is seen in use; only the left-over is stale', JSON.stringify(both));
    await headless.shutdown();
    ok(!existsSync(mine), 'stopping the server\'s browser removes its own profile (the stop path)');

    // The other Crundi is KILLED (a crash): its profile stays behind, lock and all.
    other.kill('SIGKILL');
    await until(() => other.exitCode !== null || other.signalCode !== null);
    // (Its helper processes notice a moment later and go too; until then they still name the folder, and it is still in use.)
    await until(() => !commandLines().some((a) => a.some((x) => x.includes(theirs))), 30000);
    ok(existsSync(theirs) && lockOwner(theirs) && !pidAlive(lockOwner(theirs).pid), 'a browser that is killed leaves its profile behind, its lock naming a process that is gone');
    ok(makeProbe()(theirs) === '', '...which the probe no longer sees in use');
    // The next start of a browser takes it, with the old left-over, and one that cannot be removed does not stop the start.
    const stuck = profile(tmp, 'stuck9');
    writeFileSync(join(stuck, 'Default', 'History'), 'x');
    const root0 = process.getuid && process.getuid() === 0;
    if (!root0) chmodSync(join(stuck, 'Default'), 0o500);
    headless.setSweepClock(later);
    const o2 = await headless.handle({ type: 'browserOpen', key: 'sweep-test-2', url: 'about:blank', width: 400, height: 300 });
    const second = headless.lastSweep();
    if (!root0) chmodSync(join(stuck, 'Default'), 0o700);
    ok(o2.ok === true && headless.isRunning(), 'the next start of the browser works', JSON.stringify(o2).slice(0, 200));
    ok(second && second.removed.includes('crundi-chrome-theirs') && second.removed.includes('crundi-chrome-stale9') && !existsSync(theirs) && !existsSync(stale), '...and its sweep took the crashed browser\'s profile and the old left-over', JSON.stringify(second));
    if (!root0) ok(second.failed.some((x) => x.name === 'crundi-chrome-stuck9') && existsSync(stuck), '...while the one that could not be removed is reported, left, and did not stop the start', JSON.stringify(second.failed));
    ok(existsSync(headless.profilePath()) && !second.removed.includes(headless.profilePath().split('/').pop()), 'its own new profile is not among what it swept');
    headless.setSweepClock(null);
    // The server's way out (src/index.js shutdown): the browser is stopped and its profile goes with it.
    const last = headless.profilePath();
    await headless.stopForExit();
    ok(!headless.isRunning() && !!last && !existsSync(last), 'on the server\'s way out its browser is stopped and the profile removed');
    await headless.stopForExit();   // (nothing running: returns at once)
    ok(readdirSync(tmp).filter((n) => n.startsWith(PROFILE_PREFIX)).join() === (root0 ? '' : 'crundi-chrome-stuck9'), 'afterwards the temp folder holds no profile but the one that could not be removed', readdirSync(tmp).join(', '));
    ok(readdirSync(tmp).filter((n) => n.startsWith('org.chromium.Chromium.')).length === 0, '...and none of the socket folders those browsers made (the killed one\'s, the server\'s own, a first try that did not start)', readdirSync(tmp).join(', '));
  }

  // ─── Wired in: before the profile is made, and on the server's way out ───
  {
    const src = readFileSync(new URL('../src/browser-headless.js', import.meta.url), 'utf8');
    const at = src.indexOf('sweepStaleProfiles({'), made = src.indexOf("mkdtempSync(join(os.tmpdir(), 'crundi-chrome-'))");
    ok(at > 0 && made > at, 'browser-headless.js sweeps before it makes its own profile folder');
    const index = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
    ok(/import \{ stopForExit as stopHeadlessBrowser \} from '\.\/browser-headless\.js';/.test(index) && /await stopHeadlessBrowser\(\);/.test(index.slice(index.indexOf('async function shutdown(signal)'))), 'the server stops its browser, and so removes the profile, on its way out (SIGTERM, SIGINT, the stop path)');
  }
  exitCode = failed ? 1 : 0;
} catch (err) {
  console.log('FAIL  the test itself: ' + (err && err.stack ? err.stack : err));
  exitCode = 1;
} finally {
  // Only what this test started, each by its own process id.
  for (const p of started) { try { if (p.exitCode === null && p.signalCode === null) process.kill(p.pid, 'SIGKILL'); } catch { /* gone */ } }
  await sleep(300);
  for (let i = 0; i < 20 && existsSync(root); i++) { try { rmSync(root, { recursive: true, force: true }); } catch { /* a helper is still writing */ } if (existsSync(root)) await sleep(150); }
}
console.log(failed || exitCode ? `\n${failed || 1} check(s) failed.` : '\nAll browser-profile-sweep checks passed.');
process.exit(exitCode);
