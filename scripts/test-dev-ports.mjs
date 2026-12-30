#!/usr/bin/env node
/**
 * test-dev-ports.mjs — a dev Crundi takes none of the live server's ports.
 *
 * `node src/index.js --dev` without CRUNDI_DEV=1 built the web app (and with
 * it homepool) before index.js's dev block had set CRUNDI_DEV, so it took
 * homepool's live 7480/7481 and only lost the race because the live server
 * held them (card b3e11df796fb634c; phase 3, part A). Dev homepool is
 * 7600-7699 now, outside 7480-7599, and 80 and 443 are never a dev default:
 * not with TLS settings inherited, nor with TLS_PORT set and TLS_HTTP_PORT not
 * (Let's Encrypt's challenge listener takes 80).
 *
 * The real src/index.js, in a temporary home, with nothing of ours in its
 * environment. Every TCP port its process listens on (ss, netstat or lsof by
 * its PID) and every port its log names: none of 80, 443, 8888, 7480-7599.
 *
 * Run: node scripts/test-dev-ports.mjs [--src <folder with src/index.js>]
 */
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn, execFileSync } from 'node:child_process';
import net from 'node:net';

let failed = 0;
const ok = (c, l, extra) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (!c && extra !== undefined ? `\n      ${String(typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 1500)}` : '')); if (!c) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const at = process.argv.indexOf('--src');
const root = at > 0 ? process.argv[at + 1] : join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'dev-ports-')));

const LIVE = (p) => p === 80 || p === 443 || p === 8888 || (p >= 7480 && p <= 7599);
const free = (port) => new Promise((resolve) => {
  const s = net.createServer();
  s.once('error', () => resolve(false));
  s.listen(port, '127.0.0.1', () => s.close(() => resolve(true)));
});

/** TCP ports a process listens on, or null when they cannot be listed here. */
function listening(pid) {
  try {
    if (process.platform === 'linux') {
      const out = execFileSync('ss', ['-ltnpH'], { encoding: 'utf8' });
      return [...new Set(out.split(/\r?\n/).filter((l) => l.includes(`pid=${pid},`)).map((l) => Number((l.trim().split(/\s+/)[3] || '').split(':').pop())))];
    }
    if (process.platform === 'win32') {
      const out = execFileSync('netstat', ['-ano', '-p', 'TCP'], { encoding: 'utf8' });
      return [...new Set(out.split(/\r?\n/).map((l) => l.trim().split(/\s+/)).filter((f) => f[3] === 'LISTENING' && f[4] === String(pid)).map((f) => Number(f[1].split(':').pop())))];
    }
    const out = execFileSync('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-a', '-p', String(pid)], { encoding: 'utf8' });
    return [...new Set(out.split(/\r?\n/).slice(1).map((l) => Number((l.match(/:(\d+) \(LISTEN\)/) || [])[1])).filter(Boolean))];
  } catch { return null; }
}

/** The ports a log line names as listened on or tried. */
const portsIn = (log) => [...log.matchAll(/(?:Port |:)(\d{2,5})\b/g)].map((m) => Number(m[1]));

const children = new Set();
async function startDev(name, { env = {}, args = ['--dev'], dotenv = null } = {}) {
  const home = join(tmp, name);
  mkdirSync(home, { recursive: true });
  const e = { ...process.env };
  // Nothing of a Crundi's own: what a shell typed into by the owner has.
  for (const k of Object.keys(e)) if (/^(CRUNDI_|TELEGRAM_|CLOUDFLARE_|TLS_|FORWARD_|HOMEPOOL_)/.test(k) || ['DATA_DIR', 'PROJECTS_DIR', 'DOTENV_PATH', 'WEB_PORT', 'WEB_HOST', 'DEV_WEB_PORT', 'ALLOWED_USERNAME', 'DISABLE_TUNNEL'].includes(k)) delete e[k];
  Object.assign(e, { HOME: home, USERPROFILE: home, APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local'), XDG_CONFIG_HOME: join(home, '.config'), CRUNDI_NO_CHROME: '1' }, env);
  if (dotenv !== null) { const f = join(home, 'own.env'); writeFileSync(f, dotenv); e.DOTENV_PATH = f; }
  const child = spawn(process.execPath, [join(root, 'src', 'index.js'), ...args], { cwd: root, env: e, stdio: ['ignore', 'pipe', 'pipe'] });
  children.add(child);
  let log = '';
  child.stdout.on('data', (d) => { log += d; });
  child.stderr.on('data', (d) => { log += d; });
  const exited = new Promise((r) => child.once('exit', r));
  let gone = false;
  exited.then(() => { gone = true; });
  // Up: the banner, and homepool's own line (it says where it listens).
  const end = Date.now() + 60000;
  while (Date.now() < end && !gone && !(/\[crundi\] Ready!/.test(log) && /\[homepool\] (SOCKS5 on|could not listen)/.test(log))) await sleep(50);
  await sleep(200);   // (a listener whose error comes a moment later is in the log by then)
  const ports = gone ? [] : listening(child.pid);
  const stop = async () => { if (!gone) { child.kill('SIGTERM'); const t = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* gone */ } }, 15000); await exited; clearTimeout(t); } children.delete(child); };
  return { log, ports, up: !gone && /\[crundi\] Ready!/.test(log), stop };
}

try {
  for (const p of [7600, 7601]) if (!(await free(p))) console.log(`NOTE  port ${p} is in use on this machine: dev homepool will say it could not listen there`);
  const devPort = (await free(8889)) ? null : 4680;
  if (devPort) console.log('NOTE  8889 (the dev default) is in use here: the first case sets DEV_WEB_PORT=4680, nothing else');

  const cases = [
    ['only --dev', { env: devPort ? { DEV_WEB_PORT: String(devPort) } : {} }],
    // What a live server's chat hands on: its ports and its TLS.
    ['--dev, with the live server\'s settings inherited', { env: { DEV_WEB_PORT: '4680', WEB_PORT: '8888', TLS_MODE: 'letsencrypt', TLS_DOMAIN: 'live.invalid', TLS_STAGING: '1', TLS_EMAIL: 'nobody@live.invalid' } }],
    // Its own .env asks for TLS on a port of its own, and says nothing of the challenge port.
    ['--dev, Let\'s Encrypt on TLS_PORT with no TLS_HTTP_PORT', { env: { DEV_WEB_PORT: '4680' }, dotenv: 'TLS_MODE=letsencrypt\nTLS_DOMAIN=dev.invalid\nTLS_STAGING=1\nTLS_EMAIL=nobody@dev.invalid\nTLS_PORT=4681\n' }],
  ];
  for (const [name, opts] of cases) {
    const r = await startDev(name.replace(/\W+/g, '-'), opts);
    try {
      ok(r.up, `${name}: it starts`, r.log.slice(-1500));
      if (!r.up) continue;
      if (r.ports === null) console.log(`SKIP  ${name}: its listening ports cannot be listed on this machine (NOT verified here)`);
      else ok(r.ports.length > 0 && !r.ports.some(LIVE), `${name}: it listens on none of the live ports (${r.ports.sort((a, b) => a - b).join(', ')})`, r.ports);
      const named = portsIn(r.log);
      ok(!named.some(LIVE), `${name}: nor does its log name one as listened on or tried`, r.log.split(/\r?\n/).filter((l) => portsIn(l).some(LIVE)).join('\n'));
      ok(/\[homepool\] SOCKS5 on :7600, HTTP on :7601/.test(r.log), `${name}: dev homepool is on 7600/7601`, (r.log.match(/\[homepool\].*/g) || []).join('\n'));
    } finally { await r.stop(); }
  }
  // HOMEPOOL_PORT still moves it.
  {
    const r = await startDev('homepool-port', { env: { DEV_WEB_PORT: '4680', HOMEPOOL_PORT: '4682' } });
    try { ok(r.up && /\[homepool\] SOCKS5 on :4682, HTTP on :4683/.test(r.log), 'HOMEPOOL_PORT still moves dev homepool', (r.log.match(/\[homepool\].*/g) || []).join('\n') || r.log.slice(-800)); }
    finally { await r.stop(); }
  }
  // A port block kept in the data from another server's range (a copy of the live data) is moved into this one's.
  {
    const { createHomepoolStore } = await import(pathToFileURL(join(root, 'src', 'homepool-store.js')).href);
    const { createHomepool } = await import(pathToFileURL(join(root, 'src', 'homepool.js')).href);
    const dir = join(tmp, 'blocks');
    mkdirSync(dir, { recursive: true });
    const store = createHomepoolStore({ dataDir: dir });
    store.setSettings({ poolBridge: { enabled: false } });
    const { key } = store.addKey({ kind: 'software', name: 'old block', portBlock: true, slots: 0 });
    store.setKeyPorts(key.id, { base: 7495, status: 7496 });
    const pool = createHomepool({ store, basePort: 4680, blockPortMin: 4683, blockPortMax: 4684, bindHosts: ['127.0.0.1'], dockerSubnets: {}, log: () => {} });
    pool.start();
    await sleep(200);
    const ports = store.keys().find((k) => k.id === key.id).ports;
    const mine = listening(process.pid);
    pool.stop();
    ok(ports && ports.base === 4683 && ports.status === 4684, 'a port block outside this server\'s range is moved into it', ports);
    if (mine !== null) ok(!mine.some(LIVE), 'and nothing listens on the old one', mine);
  }
} catch (err) {
  ok(false, 'the test itself threw', err && err.stack || String(err));
} finally {
  for (const c of children) { try { c.kill('SIGKILL'); } catch { /* gone */ } }
  try { rmSync(tmp, { recursive: true, force: true }); } catch { /* best effort */ }
}
console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);
