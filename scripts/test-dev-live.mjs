#!/usr/bin/env node
/**
 * test-dev-live.mjs — a dev Crundi started from an older live server's
 * environment takes nothing of it: no .env, data folder, address or port in
 * a live place counts, however it was named (phase 3, part B, review F1, F2).
 *
 * Both PC clients start their live server with DOTENV_PATH and DATA_DIR in
 * their own folder (~/.config/crundi-desktop on Linux, %APPDATA%\Crundi on
 * Windows), and a live server before this release hands all of its
 * environment on to its chats. `node src/index.js --dev` typed into one read
 * the live .env (token, domain) and data. The rule (src/paths.js): in dev, a
 * DOTENV_PATH, or a DATA_DIR from the environment or from the .env, in a live
 * place is left out (the checkout's own .env, <app folder>/dev-data), and the
 * log says which; anywhere else it is used as given. WEB_HOST counts in dev
 * only from its own .env (DEV_WEB_HOST in the environment), and a
 * HOMEPOOL_PORT whose range touches 7480-7599 is refused.
 *
 * A probe that loads config.js as the server does, in a scratch home with a
 * live install in it; the real src/index.js for the ports and addresses; the
 * Windows places as unit checks with platform win32.
 *
 * Run: node scripts/test-dev-live.mjs
 */
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readdirSync, statSync, realpathSync, symlinkSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn, execFileSync } from 'node:child_process';
import net from 'node:net';

let failed = 0;
const ok = (c, l, extra) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (!c && extra !== undefined ? `\n      ${String(typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 1500)}` : '')); if (!c) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'dev-live-')));
const win = process.platform === 'win32';
const LIVE_TOKEN = '000000:live-token';

function snapshot(dir) {
  const out = {};
  const walk = (d) => { let names = []; try { names = readdirSync(d); } catch { return; } for (const n of names) { const p = join(d, n); let st; try { st = statSync(p); } catch { continue; } out[relative(dir, p)] = st.isDirectory() ? `dir ${st.mtimeMs}` : `${st.size} ${st.mtimeMs}`; if (st.isDirectory()) walk(p); } };
  walk(dir);
  return out;
}
const diff = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]).map((k) => `${k}: ${a[k] || '(none)'} -> ${b[k] || '(none)'}`);

/** A scratch home with the installed server and an installed PC client in it, each with its .env and data. */
function home(name) {
  const h = join(tmp, name);
  const cfg = win ? join(h, 'AppData', 'Roaming') : process.platform === 'darwin' ? join(h, 'Library', 'Application Support') : join(h, '.config');
  const appDir = join(cfg, win || process.platform === 'darwin' ? 'Crundi' : 'crundi');
  // The PC client's own folder (Linux: crundi-desktop; elsewhere it is the app folder itself).
  const client = win || process.platform === 'darwin' ? appDir : join(cfg, 'crundi-desktop');
  for (const d of [appDir, client]) {
    mkdirSync(join(d, 'data'), { recursive: true });
    writeFileSync(join(d, '.env'), `TELEGRAM_BOT_TOKEN=${LIVE_TOKEN}\nALLOWED_USERNAME=live_owner\nFORWARD_DOMAIN=live.invalid\nTLS_DOMAIN=live.invalid\nWEB_HOST=0.0.0.0\nDATA_DIR=${join(d, 'data')}\n`);
    writeFileSync(join(d, 'data', 'kanban.json'), '{"live":true}');
    writeFileSync(join(d, 'data', '.api-key'), 'live-key');
  }
  return { h, cfg, appDir, client };
}

/** What a shell or chat of an older live server hands on: its whole environment, its .env loaded into it. */
function olderLiveEnv(where, extra = {}) {
  const e = { ...process.env };
  for (const k of Object.keys(e)) if (/^(CRUNDI_|TELEGRAM_|CLOUDFLARE_|TLS_|FORWARD_|HOMEPOOL_)/.test(k) || ['DATA_DIR', 'PROJECTS_DIR', 'DOTENV_PATH', 'WEB_PORT', 'WEB_HOST', 'DEV_WEB_PORT', 'DEV_WEB_HOST', 'ALLOWED_USERNAME', 'DISABLE_TUNNEL', 'INVOCATION_ID', 'pm_id'].includes(k)) delete e[k];
  Object.assign(e, {
    HOME: where.h, USERPROFILE: where.h, APPDATA: join(where.h, 'AppData', 'Roaming'), LOCALAPPDATA: join(where.h, 'AppData', 'Local'), XDG_CONFIG_HOME: join(where.h, '.config'),
    DOTENV_PATH: join(where.client, '.env'), DATA_DIR: join(where.client, 'data'), CRUNDI_NATIVE_RUN: '1',
    TELEGRAM_BOT_TOKEN: LIVE_TOKEN, ALLOWED_USERNAME: 'live_owner', FORWARD_DOMAIN: 'live.invalid', TLS_DOMAIN: 'live.invalid',
    WEB_HOST: '0.0.0.0', HOMEPOOL_PORT: '7480', WEB_PORT: '8888',
  }, extra);
  for (const [k, v] of Object.entries(extra)) if (v === undefined) delete e[k];
  return e;
}

// ─── What config.js takes ───
const probe = join(tmp, 'probe.mjs');
writeFileSync(probe, `const { config, envPath } = await import(${JSON.stringify(pathToFileURL(join(root, 'src', 'config.js')).href)});\nconsole.log('@@' + JSON.stringify({ envPath, token: config.botToken, user: config.allowedUsername, forward: config.forwardDomain, tls: config.tlsDomain, dataDir: config.dataDir, webHost: config.webHost, homepoolPort: config.homepoolPort }));\n`);
const take = (env, args = ['--dev']) => { const out = execFileSync(process.execPath, [probe, ...args], { env, encoding: 'utf8' }); return JSON.parse(out.slice(out.indexOf('@@') + 2).split(/\r?\n/)[0]); };
const inside = (p, d) => { const a = String(p || ''), b = String(d); return a === b || a.startsWith(b + (win ? '\\' : '/')); };
// Left out, DOTENV_PATH gives way to the checkout's own .env, which may hold values of its own: none of them is the live one.
const liveFree = (c, w) => c.token !== LIVE_TOKEN && c.user !== 'live_owner' && c.forward !== 'live.invalid' && c.tls !== 'live.invalid' && !inside(c.envPath, w.appDir) && !inside(c.envPath, w.client)
  && inside(c.dataDir, join(w.appDir, 'dev-data')) && !['0.0.0.0'].includes(c.webHost) && !(c.homepoolPort >= 7380 && c.homepoolPort <= 7599);

try {
  {
    const w = home('older-client');
    const c = take(olderLiveEnv(w));
    ok(liveFree(c, w), 'dev, the whole environment of an older PC client\'s live server: no live token, domain, .env, data, address or port', c);
  }
  {
    const w = home('app-env');
    const c = take(olderLiveEnv(w, { DOTENV_PATH: join(w.appDir, '.env'), DATA_DIR: undefined }));
    ok(liveFree(c, w), 'dev, DOTENV_PATH naming the installed server\'s <app folder>/.env: none of it', c);
  }
  {
    const w = home('file-data');
    const own = join(w.h, 'own.env');
    for (const live of [join(w.appDir, 'data'), join(w.client, 'data'), join(w.appDir, 'elsewhere')]) {
      writeFileSync(own, `DATA_DIR=${live}\n`);
      const c = take(olderLiveEnv(w, { DOTENV_PATH: own, DATA_DIR: undefined }));
      ok(inside(c.dataDir, join(w.appDir, 'dev-data')) && c.envPath === own, `dev, a DATA_DIR in its own .env in a live place (${relative(w.h, live)}) is left out: dev-data`, c);
    }
  }
  {
    // A link to a live place is the live place (links as realish follows them).
    const w = home('link');
    const link = join(w.h, 'looks-elsewhere');
    let linked = false;
    try { symlinkSync(w.client, link, win ? 'junction' : 'dir'); linked = true; } catch { console.log('SKIP  a link to the live folder cannot be made here (NOT verified)'); }
    if (linked) {
      const c = take(olderLiveEnv(w, { DOTENV_PATH: join(link, '.env'), DATA_DIR: join(link, 'data') }));
      ok(liveFree(c, w), 'dev, DOTENV_PATH and DATA_DIR through a link to the PC client\'s folder: none of it', c);
    }
  }
  {
    // Anywhere else: used as given, there or not.
    const w = home('elsewhere');
    const own = join(w.h, 'work', 'own.env'), data = join(w.h, 'work', 'data');
    const c = take(olderLiveEnv(w, { DOTENV_PATH: own, DATA_DIR: data, WEB_HOST: undefined, HOMEPOOL_PORT: undefined }));
    ok(c.envPath === own && c.dataDir === data, 'dev, a DOTENV_PATH and DATA_DIR anywhere else are used as given (missing file included)', c);
    const d = take(olderLiveEnv(w, { DOTENV_PATH: own, DATA_DIR: join(w.appDir, 'dev-data', 'x'), WEB_HOST: undefined }));
    ok(d.dataDir === join(w.appDir, 'dev-data', 'x'), 'dev, a folder inside <app folder>/dev-data is not a live place', d);
    const e = take(olderLiveEnv(w, { DOTENV_PATH: own, DEV_WEB_HOST: '127.0.0.5', HOMEPOOL_PORT: '4882' }));
    ok(e.webHost === '127.0.0.5' && e.homepoolPort === 4882, 'dev, DEV_WEB_HOST says where it listens (not the WEB_HOST handed on), and a HOMEPOOL_PORT clear of the live range moves homepool', e);
    const g = take(olderLiveEnv(w, { DOTENV_PATH: own, HOMEPOOL_PORT: '7400' }));
    ok(g.homepoolPort !== 7400, 'dev, a HOMEPOOL_PORT whose range (port to port+99) reaches 7480 is refused', g);
    mkdirSync(dirname(own), { recursive: true });
    writeFileSync(own, 'WEB_HOST=192.0.2.1\n');
    const f = take(olderLiveEnv(w, { DOTENV_PATH: own }));
    ok(f.webHost === '192.0.2.1', 'dev, WEB_HOST counts from its own .env', f);
  }
  {
    // The live servers: their paths do not change at all.
    const w = home('live');
    const c = take(olderLiveEnv(w), []);
    ok(c.envPath === join(w.client, '.env') && c.dataDir === join(w.client, 'data') && c.token === LIVE_TOKEN && c.webHost === '0.0.0.0' && c.homepoolPort === 7480, 'the PC client\'s live server reads its .env, data, address and port as before', c);
    const d = take(olderLiveEnv(w, { DOTENV_PATH: undefined, DATA_DIR: undefined, WEB_HOST: undefined, HOMEPOOL_PORT: undefined }), []);
    ok(d.envPath === join(w.appDir, '.env') && d.dataDir === join(w.appDir, 'data') && d.token === LIVE_TOKEN, 'the installed server reads its app folder as before', d);
  }

  // ─── Windows and the other platforms' places, as unit checks ───
  {
    let p = null;
    try { p = await import(pathToFileURL(join(root, 'src', 'paths.js')).href); } catch (err) { ok(false, 'paths.js loads', err.message); }
    const has = p && typeof p.livePlaces === 'function' && typeof p.liveRootOf === 'function';
    ok(has, 'paths.js names the live places (livePlaces, liveRootOf)');
    if (has) {
      const W = { platform: 'win32', env: { APPDATA: 'C:\\Users\\Ann\\AppData\\Roaming' }, home: 'C:\\Users\\Ann' };
      ok(!!p.liveRootOf('c:\\users\\ann\\appdata\\roaming\\crundi\\.env', W), 'win32: the app folder\'s .env, in any letter case, is a live place');
      ok(!!p.liveRootOf('C:\\Users\\Ann\\AppData\\Roaming\\Crundi\\data\\x', W), 'win32: a folder inside the live data is too');
      ok(!p.liveRootOf('C:\\Users\\Ann\\AppData\\Roaming\\Crundi\\dev-data', W) && !p.liveRootOf('C:\\Users\\Ann\\AppData\\Roaming\\Crundi\\dev-data-app\\y', W), 'win32: dev-data and its -app folder are not');
      ok(!p.liveRootOf('D:\\work\\crundi-try\\.env', W) && !p.liveRootOf('C:\\Users\\Ann\\AppData\\Roaming\\Crundi Client\\.env', W), 'win32: another folder is not, nor the PC client run from its source ("Crundi Client")');
      ok(!!p.liveRootOf('C:\\Users\\Ann\\AppData\\Roaming\\Crundi\\.env', { ...W, env: { APPDATA: 'E:\\Profiles\\Ann' } }), 'win32: the usual place counts also when APPDATA names another');
      const L = { platform: 'linux', env: { XDG_CONFIG_HOME: '/srv/cfg' }, home: '/home/ann' };
      for (const q of ['/home/ann/.config/crundi/.env', '/home/ann/.config/crundi-desktop/data', '/srv/cfg/crundi-desktop/.env', '/srv/cfg/crundi/data/sub']) ok(!!p.liveRootOf(q, L), `linux: ${q} is a live place`);
      for (const q of ['/srv/cfg/crundi/dev-data/x', '/home/ann/work/.env', '/home/ann/.config/crundi-desktopx/.env']) ok(!p.liveRootOf(q, L), `linux: ${q} is not`);
      const A = 'C:\\Users\\Ann\\AppData\\Roaming\\Crundi';
      const r = p.resolveDataDir({ appDir: A, fromEnv: 'c:\\users\\ann\\appdata\\roaming\\CRUNDI\\data', fromFile: 'C:\\Users\\Ann\\AppData\\Roaming\\Crundi\\data', dev: true, platform: 'win32' });
      ok(r.dir === A + '\\dev-data' && r.leftOut.length === 2 && r.leftOut[0].from === 'environment' && r.leftOut[1].from === '.env', 'win32 dev: DATA_DIR in the live folder, from the environment or the .env, in any letter case: dev-data, both named as left out', r);
      const g = p.resolveDataDir({ appDir: A, fromEnv: 'D:\\try\\data', dev: true, platform: 'win32' });
      ok(g.dir === 'D:\\try\\data' && g.leftOut.length === 0, 'win32 dev: a DATA_DIR elsewhere is used as given', g);
      const l = p.resolveDataDir({ appDir: A, fromEnv: A + '\\data', dev: false, platform: 'win32' });
      ok(l.dir === A + '\\data', 'win32 live server: its DATA_DIR as given, unchanged', l);
      const M = { platform: 'darwin', env: {}, home: '/Users/ann' };
      ok(!!p.liveRootOf('/Users/ann/Library/Application Support/Crundi/.env', M), 'darwin: the app folder is a live place');
    }
  }

  // ─── The real server, started from an older PC client's live server's environment ───
  // It reads the checkout's own .env (the live one is left out): one with a
  // real token would start a real bot, so a checkout with a .env skips this.
  if (existsSync(join(root, '.env'))) console.log('SKIP  the real server: this checkout has a .env of its own, which it would read (NOT verified)');
  else {
    const w = home('real');
    const before = snapshot(w.cfg);
    await sleep(20);
    const free = (port) => new Promise((resolve) => { const s = net.createServer(); s.once('error', () => resolve(false)); s.listen(port, '127.0.0.1', () => s.close(() => resolve(true))); });
    if (!(await free(4880))) throw new Error('port 4880 is taken: this test needs it');
    const env = olderLiveEnv(w, { DEV_WEB_PORT: '4880', CRUNDI_NO_CHROME: '1' });
    const child = spawn(process.execPath, [join(root, 'src', 'index.js'), '--dev'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let log = '', gone = false;
    child.stdout.on('data', (d) => { log += d; });
    child.stderr.on('data', (d) => { log += d; });
    const exited = new Promise((r) => child.once('exit', () => { gone = true; r(); }));
    for (const end = Date.now() + 60000; Date.now() < end && !gone && !(/\[crundi\] Ready!/.test(log) && /\[homepool\] (SOCKS5 on|could not listen)/.test(log));) await sleep(50);
    await sleep(200);
    let addrs = null;
    try {
      if (process.platform === 'linux') addrs = execFileSync('ss', ['-ltnpH'], { encoding: 'utf8' }).split(/\r?\n/).filter((l) => l.includes(`pid=${child.pid},`)).map((l) => l.trim().split(/\s+/)[3]);
      else if (win) addrs = execFileSync('netstat', ['-ano', '-p', 'TCP'], { encoding: 'utf8' }).split(/\r?\n/).map((l) => l.trim().split(/\s+/)).filter((f) => f[3] === 'LISTENING' && f[4] === String(child.pid)).map((f) => f[1]);
    } catch { addrs = null; }
    ok(!gone && /\[crundi\] Ready!/.test(log), 'the real server starts', log.slice(-1200));
    ok(/No Telegram bot configured/.test(log), 'it starts no bot', (log.match(/.*(Telegram|Bot:).*/g) || []).join('\n'));
    if (addrs === null) console.log('SKIP  its listening addresses cannot be listed here (NOT verified)');
    else {
      const web = addrs.filter((a) => a.endsWith(':4880'));
      ok(web.length > 0 && web.every((a) => /^(127\.0\.0\.1|\[::1\]):/.test(a)), 'its web server listens on loopback only', addrs);
      const ports = addrs.map((a) => Number(a.split(':').pop()));
      ok(!ports.some((q) => q === 80 || q === 443 || q === 8888 || (q >= 7480 && q <= 7599)), 'and on none of the live ports', addrs);
    }
    ok(/HOMEPOOL_PORT 7480/.test(log) && /SOCKS5 on :7600/.test(log), 'the inherited HOMEPOOL_PORT=7480 is refused, with a line in the log, and 7600 used', (log.match(/.*(homepool|HOMEPOOL).*/gi) || []).join('\n'));
    ok(/DOTENV_PATH .*left out/.test(log) && /DATA_DIR .*left out/.test(log), 'the log says which .env and data folder it left out', (log.match(/.*DEV mode.*/g) || []).join('\n'));
    if (!gone) { child.kill('SIGTERM'); const t = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* gone */ } }, 20000); await exited; clearTimeout(t); }
    const changed = diff(before, snapshot(w.cfg)).filter((l) => !/^(crundi[\\/])?dev-data|^Crundi[\\/]dev-data/.test(l) && !/^crundi: dir|^Crundi: dir/.test(l));
    ok(changed.length === 0, 'nothing in the live folders is created or changed', changed);
  }
} catch (err) {
  ok(false, 'the test itself threw', err && err.stack || String(err));
} finally {
  try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* best effort */ }
}
console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);
