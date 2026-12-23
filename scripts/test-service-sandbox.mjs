// A service a collaborator registered runs in a sandbox.
//
// Approving `npm run dev` approves whatever the collaborator's package.json and
// dependencies run, so their services are confined like their chat: writes
// only in their worktree, the owner's projects and credentials hidden, no view
// of other processes — while still able to serve a local port.
//
// The network is shared on purpose and unix sockets are files, so what the machine
// listens on (/run/docker.sock is the whole machine) is tried for real as well.
//
// Real processes, isolated HOME / DATA_DIR / PROJECTS_DIR / worktrees. Skipped where
// the sandbox is not available (Windows, CI runners without bubblewrap).
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync, rmSync } from 'fs';
import { join } from 'path';
import { homedir } from 'os';
import { lookup } from 'dns/promises';
import { execFileSync } from 'child_process';
import { connect, createServer } from 'net';
import { request } from 'http';
import { fileURLToPath } from 'url';

const here = fileURLToPath(new URL('.', import.meta.url));
let failed = 0, skipped = '';
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + extra}`);
  if (!ok) failed++;
};
const wait = (ms) => new Promise(r => setTimeout(r, ms));

const svcSrc = readFileSync(join(here, '..', 'src', 'services.js'), 'utf8');
check('collaborator services launch through their sandbox, or not at all',
  /const sandboxed = reg\.createdBy \? collaboratorServiceLaunch\(reg\) : null;\s*if \(sandboxed && !sandboxed\.ok\) return/.test(svcSrc));
check('a collaborator service is never stopped with its own stop command', /if \(entry\.stopCommand && !entry\.createdBy\)/.test(svcSrc));

const { sandboxStatus, serviceSandboxArgs } = await import('../src/collab-sandbox.js');
if (process.platform !== 'linux' || !sandboxStatus().ok) {
  skipped = process.platform !== 'linux' ? 'the sandbox is Linux only' : (sandboxStatus().problems || []).join('; ') || 'the sandbox does not work here';
} else {
  // Not under /tmp: that is a private, empty folder in the sandbox, so everything here would be hidden by it alone.
  const T = mkdtempSync('/var/tmp/crundi-svcsb-');
  const home = join(T, 'home');
  mkdirSync(home);
  process.env.HOME = home;
  check('the test has a home of its own', homedir() === home);
  process.env.DATA_DIR = join(T, 'data');
  process.env.PROJECTS_DIR = join(T, 'projects');
  process.env.COLLAB_WORKTREES_DIR = join(T, 'wt');
  process.env.TELEGRAM_BOT_TOKEN = '';
  mkdirSync(process.env.DATA_DIR, { recursive: true });
  const sh = (cwd, ...a) => execFileSync('git', a, { cwd, stdio: 'pipe' });
  const demo = join(process.env.PROJECTS_DIR, 'demo');
  const other = join(process.env.PROJECTS_DIR, 'other');
  for (const d of [demo, other]) {
    mkdirSync(d, { recursive: true });
    sh(d, 'init', '-q', '-b', 'main'); sh(d, 'config', 'user.email', 't@t'); sh(d, 'config', 'user.name', 't');
    writeFileSync(join(d, d === other ? 'secret.txt' : 'a.txt'), d === other ? 'OTHER-SECRET' : 'a');
    sh(d, 'add', '.'); sh(d, 'commit', '-qm', 'init');
  }
  const outside = join(T, 'outside');
  mkdirSync(outside);

  const freePort = () => new Promise((res) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
  const port = await freePort();
  const listeners = [];
  /** A unix socket that says HELLO, where this user may make one. */
  const listen = (path) => new Promise((res) => {
    const s = createServer((c) => { c.on('error', () => {}); c.end('HELLO'); });
    s.on('error', () => res(''));
    s.listen(path, () => { listeners.push(s); res(path); });
  });
  /** What a unix socket answers from here: '' when it cannot be reached. */
  const ask = (path, say = '') => new Promise((res) => {
    let got = '';
    const c = connect({ path }, () => { if (say) c.write(say); });
    c.on('data', (d) => { got += d; }); c.on('error', () => res('')); c.on('close', () => res(got));
    setTimeout(() => c.destroy(), 3000).unref();
  });
  const PING = 'GET /_ping HTTP/1.0\r\nHost: docker\r\n\r\n';

  try {
    const col = await import('../src/collaborators.js');
    const reg = await import('../src/service-registry.js');
    const services = await import('../src/services.js');
    const inv = (await col.create({ name: 'Sam', project: 'demo', hours: 1, withPasscode: true })).collaborator;
    const key = 'pc:sam';
    const cmd = [
      'echo started',
      'echo hi > inside.txt && echo WROTE_INSIDE',
      `(touch ${outside}/escape.txt 2>/dev/null && echo ESCAPED) || echo WRITE_BLOCKED`,
      `(cat ${other}/secret.txt 2>/dev/null) || echo READ_BLOCKED`,
      'echo PROCS=$(ls /proc | grep -c "^[0-9]")',
      `exec python3 -m http.server ${port} --bind 127.0.0.1`,
    ].join('; ');
    const r = reg.registerService({ alias: 'demo', name: 'site', cwd: inv.worktreePath, command: cmd, createdBy: key });
    check('registered as the collaborator\'s', r.ok, JSON.stringify(r));
    const started = services.startService(r.key);
    check('started in the sandbox', started.ok, JSON.stringify(started));
    await wait(2500);
    const logs = services.getServiceLogs(r.key, 50).join('\n');
    check('writes inside the worktree work', /WROTE_INSIDE/.test(logs) && existsSync(join(inv.worktreePath, 'inside.txt')), logs);
    check('writes outside it are blocked', /WRITE_BLOCKED/.test(logs) && !existsSync(join(outside, 'escape.txt')), logs);
    check('other projects cannot be read', /READ_BLOCKED/.test(logs) && !/OTHER-SECRET/.test(logs), logs);
    const procs = Number((logs.match(/PROCS=(\d+)/) || [])[1] || 999);
    check('it cannot see the host\'s processes', procs < 10, `saw ${procs}`);
    const served = await new Promise((res) => {
      const q = request({ host: '127.0.0.1', port, path: '/inside.txt' }, (resp) => {
        let b = ''; resp.on('data', d => { b += d; }); resp.on('end', () => res({ code: resp.statusCode, body: b }));
      });
      q.on('error', (e) => res({ code: 0, body: e.message }));
      q.end();
    });
    check('it still serves a port the host can reach', served.code === 200 && /hi/.test(served.body), JSON.stringify(served));
    services.stopService(r.key);
    await wait(1000);

    // ─── What the machine listens on, and what a dev server needs ───
    const id = `crundi-svcsb-${process.pid}.sock`;
    const inRun = await listen(join('/run/user', String(process.getuid()), id)) || await listen(join('/run/lock', id));
    const inHome = await listen(join(home, 'agent.sock'));
    const inData = await listen(join(process.env.DATA_DIR, 'd.sock'));
    const loose = await listen(join(T, 'loose.sock')); // in no hidden folder, as /var/snap/lxd/common/lxd/unix.socket
    const abstract = await listen('\0' + id);
    const docker = existsSync('/run/docker.sock') && /200 OK/.test(await ask('/run/docker.sock', PING)) ? '/run/docker.sock' : '';
    check('the sockets answer outside the sandbox', (await ask(inHome)) === 'HELLO' && (await ask(loose)) === 'HELLO');
    if (!inRun) console.log('SKIPPED: no folder in /run this user may write to, so no socket of ours was tried there');
    if (!docker) console.log('SKIPPED: no Docker socket this user can reach here');
    const HOST = 'registry.npmjs.org';
    const online = await lookup(HOST).then(() => true, () => false);
    if (!online) console.log('SKIPPED: this machine is offline (it cannot resolve ' + HOST + ' itself), so DNS in the sandbox was NOT tried');

    // A node of the user's own, on PATH from a folder in the hidden home, with a package installed beside it.
    const tool = join(home, '.nvm', 'versions', 'node', 'v0');
    mkdirSync(join(tool, 'bin'), { recursive: true });
    mkdirSync(join(tool, 'lib', 'node_modules', 'thing'), { recursive: true });
    writeFileSync(join(tool, 'bin', 'mynode'), `#!/bin/sh\nexec '${process.execPath}' "$@"\n`, { mode: 0o755 });
    writeFileSync(join(tool, 'lib', 'node_modules', 'thing', 'index.js'), 'module.exports = 1;\n');
    writeFileSync(join(home, '.a_key'), 'HOME-SECRET');
    process.env.PATH = `${join(tool, 'bin')}:${process.env.PATH}`;

    const port2 = await freePort();
    writeFileSync(join(inv.worktreePath, 'package.json'), JSON.stringify({ name: 'demo', private: true, scripts: { start: 'mynode probe.cjs' } }));
    writeFileSync(join(inv.worktreePath, 'probe.cjs'), `
const net = require('net'), fs = require('fs'), dns = require('dns/promises'), http = require('http');
const ask = (path, say) => new Promise((res) => {
  let got = '';
  const c = net.connect({ path }, () => { if (say) c.write(say); });
  c.on('data', (d) => { got += d; }); c.on('error', (e) => res('ERR ' + e.code)); c.on('close', () => res(got || 'CLOSED'));
  setTimeout(() => c.destroy(), 3000).unref();
});
const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch (e) { return 'ERR ' + e.code; } };
(async () => {
  const out = { sockets: {} };
  for (const [name, path, say] of ${JSON.stringify([
      ['a socket in /run', inRun, ''], ['the Docker socket', docker, PING], ["a socket in the server's home", inHome, ''],
      ["a socket in Crundi's data", inData, ''], ['a socket elsewhere on the disk', loose, ''], ['abstract', abstract, ''],
    ].filter((x) => x[1]))}) out.sockets[name] = await ask(path, say);
  out.key = read(${JSON.stringify(join(home, '.a_key'))});
  out.resolv = read('/etc/resolv.conf');
  out.thing = fs.existsSync(${JSON.stringify(join(tool, 'lib', 'node_modules', 'thing', 'index.js'))});
  out.dns = ${online} ? await dns.lookup(${JSON.stringify(HOST)}).then((r) => r.address, (e) => 'ERR ' + e.code) : 'offline';
  out.own = await new Promise((res) => { const s = net.createServer((c) => c.end('MINE')); s.on('error', (e) => res('ERR ' + e.code)); s.listen('own.sock', async () => { res(await ask('own.sock')); s.close(); }); });
  http.createServer((q, r) => r.end(JSON.stringify(out))).listen(${port2}, '127.0.0.1');
})();
`);
    const r2 = reg.registerService({ alias: 'demo', name: 'npm', cwd: inv.worktreePath, command: 'npm start', createdBy: key });
    const started2 = services.startService(r2.key);
    check('npm start starts', started2.ok, JSON.stringify(started2));
    let out = null;
    for (let i = 0; i < 60 && !out; i++) {
      await wait(500);
      out = await fetch(`http://127.0.0.1:${port2}/`).then((x) => x.json(), () => null);
    }
    check('npm start serves its port, with a node of the user\'s own from PATH', !!out, services.getServiceLogs(r2.key, 50).join('\n'));
    const { abstract: byName, ...closed } = (out || { sockets: {} }).sockets;
    for (const [name, got] of Object.entries(closed)) check(`${name} cannot be reached`, /^ERR /.test(got), JSON.stringify(got));
    if (byName === 'HELLO') console.log('note: an abstract unix socket is reached (it has no file; it goes with the network, which a dev server shares)');
    if (out) {
      check('the keys in the server\'s home cannot be read', /^ERR /.test(out.key), out.key);
      check('/etc/resolv.conf reads the same as outside', out.resolv === readFileSync('/etc/resolv.conf', 'utf8'), out.resolv);
      if (online) check('a DNS name resolves', !/^ERR /.test(out.dns), out.dns);
      check('what is installed beside that node is there', out.thing === true);
      check('it can use a unix socket of its own', out.own === 'MINE', out.own);
    }
    services.stopService(r2.key);
    await wait(500);
    services.deleteService(r2.key);

    // Where /var/run is a folder and not the usual link to /run, it is emptied too.
    const varRun = join(T, 'var-run');
    mkdirSync(varRun);
    writeFileSync(join(varRun, 'x.pid'), '1');
    const a = serviceSandboxArgs({ worktree: inv.worktreePath, cwd: inv.worktreePath, command: `ls ${varRun} | wc -l`, runDirs: ['/run', varRun] });
    check('/var/run is emptied where it is a real folder', execFileSync(a.bin, a.args, { encoding: 'utf8' }).trim() === '0');

    // Access ended: it must not start.
    col.update(inv.id, { revoked: true });
    const again = services.startService(r.key);
    check('refused to start once their access has ended', !again.ok && /no longer has access/.test(again.error || ''), JSON.stringify(again));
    services.deleteService(r.key);
    await col.remove(inv.id);
  } finally {
    for (const l of listeners) l.close();
    try { rmSync(T, { recursive: true, force: true }); } catch { /* temp */ }
    try { rmSync(T + '-cache', { recursive: true, force: true }); } catch { /* temp */ }
  }
}

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
if (skipped) console.log(`\nservice sandbox: SKIPPED, ${skipped}. What a service can reach was NOT verified here; only the source checks above ran.`);
else console.log('\nservice sandbox: all passed');
process.exit(0);
