#!/usr/bin/env node
/**
 * test-dev-data.mjs — a dev Crundi keeps its data in a folder of its own and
 * never touches the live server's (owner, 30 Dec; phase 3, part B).
 *
 * With only --dev and no DATA_DIR it used the live data folder, so live
 * schedules could run twice and its files were written by both. Now:
 *   - no DATA_DIR given: <app folder>/dev-data, owner-only;
 *   - a DATA_DIR from the environment that is the live data folder (or one in
 *     it) was handed on by the live server: dev-data too, and the log says so;
 *   - any other DATA_DIR is used as given;
 *   - a first dev start imports nothing from the old app and writes no .env
 *     into the live app folder.
 *
 * The real src/index.js in a temporary home with a live install in it (its
 * .env and its data folder): its files, sizes and times are compared before
 * and after each start.
 *
 * Run: node scripts/test-dev-data.mjs [--src <folder with src/index.js>]
 */
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readdirSync, statSync, existsSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import net from 'node:net';

let failed = 0;
const ok = (c, l, extra) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (!c && extra !== undefined ? `\n      ${String(typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 1500)}` : '')); if (!c) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const at = process.argv.indexOf('--src');
const root = at > 0 ? process.argv[at + 1] : join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'dev-data-')));
const free = (port) => new Promise((resolve) => { const s = net.createServer(); s.once('error', () => resolve(false)); s.listen(port, '127.0.0.1', () => s.close(() => resolve(true))); });

/** Every file and folder under dir: its size and its times. */
function snapshot(dir) {
  const out = {};
  const walk = (d) => {
    let names = [];
    try { names = readdirSync(d); } catch { return; }
    for (const n of names) {
      const p = join(d, n);
      let st;
      try { st = statSync(p); } catch { continue; }
      out[relative(dir, p)] = st.isDirectory() ? `dir ${st.mtimeMs}` : `${st.size} ${st.mtimeMs}`;
      if (st.isDirectory()) walk(p);
    }
  };
  walk(dir);
  return out;
}
const diff = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]).map((k) => `${k}: ${a[k] || '(none)'} -> ${b[k] || '(none)'}`);

/** A home with the installed server's app folder (Linux, Windows and macOS places), and its .env and data in it. */
function home(name, { live = true, oldApp = false } = {}) {
  const h = join(tmp, name);
  const apps = [join(h, '.config', 'crundi'), join(h, 'AppData', 'Roaming', 'Crundi'), join(h, 'Library', 'Application Support', 'Crundi')];
  const appDir = process.platform === 'win32' ? apps[1] : process.platform === 'darwin' ? apps[2] : apps[0];
  if (live) {
    mkdirSync(join(appDir, 'data', 'schedules'), { recursive: true });
    writeFileSync(join(appDir, '.env'), 'ALLOWED_USERNAME=live_owner\n');
    writeFileSync(join(appDir, 'data', 'kanban.json'), '{"live":true}');
    writeFileSync(join(appDir, 'data', '.api-key'), 'live-key');
    writeFileSync(join(appDir, 'data', 'schedules.json'), '[]');
    writeFileSync(join(appDir, 'data', 'schedules', 'one.json'), '{}');
  }
  if (oldApp) {
    // The old "Claude Telegram Bot" app, which a first start imports from.
    for (const d of [join(h, '.config', 'claude-telegram-bot'), join(h, 'AppData', 'Roaming', 'Claude Telegram Bot'), join(h, 'Library', 'Application Support', 'Claude Telegram Bot')]) {
      mkdirSync(join(d, 'data'), { recursive: true });
      writeFileSync(join(d, '.env'), 'TELEGRAM_BOT_TOKEN=old-app-token\n');
    }
  }
  return { h, appDir };
}

const children = new Set();
async function startDev({ h }, env = {}) {
  const e = { ...process.env };
  for (const k of Object.keys(e)) if (/^(CRUNDI_|TELEGRAM_|CLOUDFLARE_|TLS_|FORWARD_|HOMEPOOL_)/.test(k) || ['DATA_DIR', 'PROJECTS_DIR', 'DOTENV_PATH', 'WEB_PORT', 'WEB_HOST', 'DEV_WEB_PORT', 'ALLOWED_USERNAME', 'DISABLE_TUNNEL'].includes(k)) delete e[k];
  Object.assign(e, { HOME: h, USERPROFILE: h, APPDATA: join(h, 'AppData', 'Roaming'), LOCALAPPDATA: join(h, 'AppData', 'Local'), XDG_CONFIG_HOME: join(h, '.config'), DEV_WEB_PORT: '4684', HOMEPOOL_DISABLE: '1', CRUNDI_NO_CHROME: '1' }, env);
  const child = spawn(process.execPath, [join(root, 'src', 'index.js'), '--dev'], { cwd: root, env: e, stdio: ['ignore', 'pipe', 'pipe'] });
  children.add(child);
  let log = '', gone = false;
  child.stdout.on('data', (d) => { log += d; });
  child.stderr.on('data', (d) => { log += d; });
  const exited = new Promise((r) => child.once('exit', () => { gone = true; children.delete(child); r(); }));
  for (const end = Date.now() + 60000; Date.now() < end && !gone && !/\[crundi\] Ready!/.test(log);) await sleep(50);
  const up = !gone;
  if (!gone) { child.kill('SIGTERM'); const t = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* gone */ } }, 20000); await exited; clearTimeout(t); }
  return { up, log };
}

try {
  if (!(await free(4684))) throw new Error('port 4684 is taken: this test needs it');
  for (const [name, env] of [['only --dev', () => ({})], ['--dev with the live DATA_DIR handed on', (appDir) => ({ DATA_DIR: join(appDir, 'data') })], ['--dev with a folder inside the live one handed on', (appDir) => ({ DATA_DIR: join(appDir, 'data', 'schedules') })]]) {
    const where = home(name.replace(/\W+/g, '-'));
    const before = snapshot(where.appDir);
    await sleep(20);   // (a file written now has another time than one written before)
    const r = await startDev(where, env(where.appDir));
    ok(r.up, `${name}: it starts`, r.log.slice(-1200));
    const changed = diff(before, snapshot(where.appDir)).filter((l) => !l.startsWith('dev-data'));
    ok(changed.length === 0, `${name}: nothing in the live app and data folders is created or changed`, changed);
    const dev = join(where.appDir, 'dev-data');
    ok(existsSync(join(dev, '.api-key')), `${name}: its files land in <app folder>/dev-data`, readdirSync(where.appDir));
    if (process.platform !== 'win32') ok(existsSync(dev) && (statSync(dev).mode & 0o077) === 0, `${name}: dev-data is owner-only`, existsSync(dev) && (statSync(dev).mode & 0o777).toString(8));
    ok(new RegExp('data in ' + dev.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')).test(r.log), `${name}: the log says where its data is`, (r.log.match(/.*DEV mode.*/g) || []).join('\n'));
    if (env(where.appDir).DATA_DIR) ok(/DATA_DIR .* \(from the environment\) is in a live Crundi's folder: left out/.test(r.log), `${name}: and that it did not take the one it was handed`, (r.log.match(/.*DEV mode.*/g) || []).join('\n'));
  }
  // Any other DATA_DIR is used as given.
  {
    const where = home('own-data');
    const own = join(tmp, 'own-data-folder');
    const before = snapshot(where.appDir);
    const r = await startDev(where, { DATA_DIR: own });
    ok(r.up && existsSync(join(own, '.api-key')) && !existsSync(join(where.appDir, 'dev-data')), 'another DATA_DIR is used as given', { up: r.up, own: existsSync(own) && readdirSync(own) });
    ok(diff(before, snapshot(where.appDir)).length === 0, 'and the live folders are left alone', diff(before, snapshot(where.appDir)));
  }
  // A machine with no installed server, but the old app: a first dev start imports nothing and writes no .env there.
  {
    const where = home('old-app', { live: false, oldApp: true });
    const r = await startDev(where);
    ok(r.up, 'old app only: it starts', r.log.slice(-1200));
    ok(!existsSync(join(where.appDir, '.env')) && !/Old app data found|Imported/.test(r.log), 'old app only: a first dev start does not import the old app or copy its .env into the live app folder', { env: existsSync(join(where.appDir, '.env')), log: (r.log.match(/.*(Old app|Import).*/g) || []).join('\n') });
    ok(!existsSync(join(where.appDir, 'data')), 'and makes no live data folder', existsSync(where.appDir) ? readdirSync(where.appDir) : []);
  }
} catch (err) {
  ok(false, 'the test itself threw', err && err.stack || String(err));
} finally {
  for (const c of children) { try { c.kill('SIGKILL'); } catch { /* gone */ } }
  try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* best effort */ }
}
console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);
