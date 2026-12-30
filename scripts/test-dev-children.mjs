#!/usr/bin/env node
/**
 * test-dev-children.mjs — what a Crundi hands on to what it starts, and what
 * is left of it after a stop (phase 3, part B; card e52e4df68da20de8).
 *
 * The live server put its .env in process.env, and every chat, terminal and
 * service it started got all of it: `node src/index.js --dev` typed into one
 * of its chats polled the live Telegram bot. Now:
 *   - a dev instance takes its secrets and its domain only from its own .env,
 *     never from the environment it was handed: no bot then;
 *   - no process a Crundi starts (dev or not) gets its secrets, its folders,
 *     its ports or which .env it reads (src/own-env.js);
 *   - a SIGTERM stops everything it started, also during start-up.
 *
 * The real src/index.js in a temporary home, with a stand-in `claude` on
 * PATH (scripts/fake-claude.mjs, POSIX only) that also writes down its
 * environment, a service that does the same, and the server's own browser.
 *
 * Run: node scripts/test-dev-children.mjs [--src <folder with src/index.js>]
 */
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync, readdirSync, existsSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, delimiter } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import net from 'node:net';

let failed = 0;
const ok = (c, l, extra) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (!c && extra !== undefined ? `\n      ${String(typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 1500)}` : '')); if (!c) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 30000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(50); } return null; }
const at = process.argv.indexOf('--src');
const here = dirname(fileURLToPath(import.meta.url));
const root = at > 0 ? process.argv[at + 1] : join(here, '..');
const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'dev-children-')));
const posix = process.platform !== 'win32';
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (err) { return err.code === 'EPERM'; } };

// What the live server would hand on: none of it may reach a child.
const SECRETS = {
  TELEGRAM_BOT_TOKEN: '000000:live-token-in-the-environment', ALLOWED_USERNAME: 'live_owner',
  CLOUDFLARE_DNS_TOKEN: 'live-dns-token', CLOUDFLARE_TUNNEL_URL: 'https://live.invalid',
  CRUNDI_PASSWORD_HASH: 'live-password-hash', TLS_DOMAIN: 'live.invalid', FORWARD_DOMAIN: 'live.invalid',
  CRUNDI_API_KEY: 'live-internal-key', CRUNDI_CHAT_TOKEN: 'live-chat-token',
};
const OWN = [...Object.keys(SECRETS), 'DATA_DIR', 'PROJECTS_DIR', 'DOTENV_PATH', 'WEB_PORT', 'WEB_HOST', 'HOMEPOOL_PORT'];
const free = (port) => new Promise((resolve) => { const s = net.createServer(); s.once('error', () => resolve(false)); s.listen(port, '127.0.0.1', () => s.close(() => resolve(true))); });

// The stand-in claude, which also writes down its pid and environment.
const dumps = join(tmp, 'dumps');
mkdirSync(dumps);
const binHome = join(tmp, 'bin-home');
let fakePath = '';
if (posix) {
  const { installFakeClaude } = await import('./fake-claude.mjs');
  installFakeClaude(join(tmp, 'fake'), binHome);
  mkdirSync(join(tmp, 'fake'), { recursive: true });
  const bin = join(binHome, '.local', 'bin', 'claude');
  const script = readFileSync(bin, 'utf8');
  const dump = `require('fs').writeFileSync(require('path').join(${JSON.stringify(dumps)}, 'claude-' + process.pid + '.json'), JSON.stringify({ pid: process.pid, args: process.argv.slice(2), env: process.env }));\n`;
  writeFileSync(bin, script.replace(/^(#![^\n]*\n)/, (m) => m + dump));
  fakePath = join(binHome, '.local', 'bin');
}
const dumped = (prefix) => readdirSync(dumps).filter((f) => f.startsWith(prefix)).map((f) => { try { return JSON.parse(readFileSync(join(dumps, f), 'utf8')); } catch { return null; } }).filter(Boolean);
// One of them: the value handed in, or for a folder, port or .env, any at all. (A chat is given this server's
// own API key and a chat token of its own, which are not what the test handed in.)
const leaked = (env) => OWN.filter((k) => env[k] !== undefined && (!(k in SECRETS) || env[k] === SECRETS[k] || !['CRUNDI_API_KEY', 'CRUNDI_CHAT_TOKEN'].includes(k)));

const children = new Set();
async function startServer(name, { dev = true, env = {}, dotenv = '', signIn = false } = {}) {
  const home = join(tmp, name);
  const projects = join(home, 'projects');
  mkdirSync(join(projects, 'p1'), { recursive: true });
  mkdirSync(join(home, 'tmp'), { recursive: true });
  mkdirSync(join(home, 'data'), { recursive: true });
  // The installed server offers nothing until a sign-in method exists.
  if (signIn) {
    const { hashPassword, generateTotpSecret } = await import('../src/auth-password.js');
    writeFileSync(join(home, 'data', 'auth.json'), JSON.stringify({ password: { hash: hashPassword('test-password-1234'), totpSecret: generateTotpSecret(), enabled: true } }), { mode: 0o600 });
  }
  const e = { ...process.env };
  for (const k of Object.keys(e)) if (/^(CRUNDI_|TELEGRAM_|CLOUDFLARE_|TLS_|FORWARD_|HOMEPOOL_)/.test(k) || ['DATA_DIR', 'PROJECTS_DIR', 'DOTENV_PATH', 'WEB_PORT', 'WEB_HOST', 'DEV_WEB_PORT', 'ALLOWED_USERNAME', 'DISABLE_TUNNEL'].includes(k)) delete e[k];
  const own = join(home, 'own.env');
  writeFileSync(own, dotenv);
  Object.assign(e, {
    HOME: home, USERPROFILE: home, APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local'), XDG_CONFIG_HOME: join(home, '.config'),
    TMPDIR: join(home, 'tmp'), TEMP: join(home, 'tmp'), TMP: join(home, 'tmp'),
    PATH: fakePath ? fakePath + delimiter + process.env.PATH : process.env.PATH,
    DATA_DIR: join(home, 'data'), PROJECTS_DIR: projects, DOTENV_PATH: own,
    HOMEPOOL_DISABLE: '1', DISABLE_TUNNEL: '1', DUMPS: dumps,
  }, env);
  const args = [join(root, 'src', 'index.js')];
  if (dev) { args.push('--dev'); e.DEV_WEB_PORT = '4680'; } else { e.WEB_PORT = '4681'; e.WEB_HOST = '127.0.0.1'; }
  const port = dev ? 4680 : 4681;
  const child = spawn(process.execPath, args, { cwd: root, env: e, stdio: ['ignore', 'pipe', 'pipe'] });
  children.add(child);
  const s = { child, home, log: '', gone: false, code: undefined, signal: undefined, port };
  child.stdout.on('data', (d) => { s.log += d; });
  child.stderr.on('data', (d) => { s.log += d; });
  s.exited = new Promise((r) => child.once('exit', (code, signal) => { s.gone = true; s.code = code; s.signal = signal; children.delete(child); r(); }));
  s.up = () => until(() => s.gone || /\[crundi\] Ready!/.test(s.log), 60000).then(() => !s.gone);
  s.stop = async () => { if (!s.gone) { child.kill('SIGTERM'); const t = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* gone */ } }, 20000); await s.exited; clearTimeout(t); } };
  return s;
}

async function api(s, path, body, token) {
  const r = await fetch(`http://127.0.0.1:${s.port}${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return r.json().catch(() => ({}));
}
async function mcp(s, key, tool, args) {
  const r = await fetch(`http://127.0.0.1:${s.port}/api/mcp/call`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Api-Key': key }, body: JSON.stringify({ tool, args }) });
  return r.json().catch(() => ({}));
}

/** Start a chat, a terminal, a service and the server's browser in project p1. What each was handed, and their pids. */
async function startChildren(s, name) {
  const key = (s.log.match(/\[crundi\] API_KEY=(\S+)/) || [])[1];
  const login = await api(s, '/api/auth/local', { key });
  const token = login.token;
  ok(!!token, `${name}: signed in with its own key`, login);
  const out = { pids: [], tmp: join(s.home, 'tmp') };
  // A service that writes down its own environment and stays.
  const svcScript = join(s.home, 'svc.cjs');
  writeFileSync(svcScript, `require('fs').writeFileSync(require('path').join(process.env.DUMPS, 'svc-${name}-' + process.pid + '.json'), JSON.stringify({ pid: process.pid, env: process.env })); setInterval(() => {}, 1e6);\n`);
  const reg = await api(s, '/api/services', { alias: 'p1', name: 'envdump', command: `"${process.execPath}" "${svcScript}"` }, token);
  const st = await api(s, `/api/services/${encodeURIComponent('p1:envdump')}/start`, {}, token);
  ok(reg.ok !== false && st.ok !== false, `${name}: a service is started`, { reg, st });
  const svc = await until(() => dumped(`svc-${name}-`)[0], 20000);
  ok(!!svc, `${name}: the service ran`);
  if (svc) { ok(leaked(svc.env).length === 0, `${name}: the service's environment has none of the server's own settings`, leaked(svc.env)); out.pids.push(['service', svc.pid]); }
  if (!posix) {
    console.log(`SKIP  ${name}: the chat and the terminal (the stand-in claude is a POSIX script; NOT verified here)`);
  } else {
    const before = new Set(dumped('claude-').map((d) => d.pid));
    const fresh = () => dumped('claude-').filter((d) => !before.has(d.pid) && !(d.args || []).includes('--version'));
    const chat = await api(s, '/api/ui-sessions/create', { project: 'p1' }, token);
    ok(chat.ok !== false, `${name}: a chat is started`, chat);
    const c = await until(() => fresh().find((d) => d.args.includes('stream-json')), 20000);
    ok(!!c, `${name}: its claude ran`);
    if (c) { ok(leaked(c.env).length === 0, `${name}: the chat's environment has none of them`, leaked(c.env)); out.pids.push(['chat', c.pid]); }
    const term = await api(s, '/api/terminals/create', { project: 'p1' }, token);
    ok(term.ok !== false, `${name}: a terminal is started`, term);
    const t = await until(() => fresh().find((d) => !d.args.includes('stream-json')), 20000);
    ok(!!t, `${name}: its claude ran`);
    if (t) { ok(leaked(t.env).length === 0, `${name}: the terminal's environment has none of them`, leaked(t.env)); out.pids.push(['terminal', t.pid]); }
  }
  // The server's own browser, where there is one.
  const b = await mcp(s, key, 'browser_open', { alias: 'p1', on: 'server', url: 'about:blank' });
  if (b && b.ok) {
    out.browser = true;
  } else console.log(`NOTE  ${name}: no server browser here (${(b && b.error) || 'no answer'}): its stop is not looked at`);
  return out;
}

/** After the server is gone: which of its children are left, and which of its temp folders. */
async function leftAfter(started) {
  const { commandLines } = await import('../src/browser-profile-sweep.js');
  const left = [];
  await until(() => started.pids.every(([, pid]) => !alive(pid)), 10000);
  for (const [what, pid] of started.pids) if (alive(pid)) left.push(`${what} ${pid}`);
  const lines = commandLines();
  if (lines) await until(() => !(commandLines() || []).some((a) => a.join(' ').includes(started.tmp)), 10000);
  for (const a of commandLines() || []) if (a.join(' ').includes(started.tmp)) left.push('process: ' + a.join(' ').slice(0, 160));
  const profiles = existsSync(started.tmp) ? readdirSync(started.tmp).filter((n) => n.startsWith('crundi-chrome-')) : [];
  for (const p of profiles) left.push('profile folder ' + p);
  return left;
}

try {
  for (const p of [4680, 4681]) if (!(await free(p))) throw new Error(`port ${p} is taken: this test needs it`);

  // ─── Dev: the live secrets in its environment, none in its own .env ───
  {
    // Its own sign-in in its data folder: the password it was handed is not its own any more.
    const s = await startServer('dev', { dev: true, env: SECRETS, signIn: true });
    try {
      ok(await s.up(), 'dev: it starts', s.log.slice(-1500));
      if (!s.gone) {
        ok(/No Telegram bot configured/.test(s.log) && !/\[crundi\] Bot: @|Telegram bot (connected|failed to start)/.test(s.log), 'dev: the Telegram token it was handed starts no bot', (s.log.match(/.*(Telegram|Bot:).*/g) || []).join('\n'));
        const started = await startChildren(s, 'dev');
        await s.stop();
        // (Windows has no SIGTERM: kill() there ends the process at once, as a SIGKILL does. Its PC clients stop it with the 'shutdown' message.)
        if (!posix) console.log('SKIP  dev: the stop (Windows has no SIGTERM; NOT verified here)');
        else {
          ok(s.code === 0, 'dev: a SIGTERM is handled (it exits 0, having stopped what it started)', { code: s.code, signal: s.signal });
          const left = await leftAfter(started);
          ok(left.length === 0, `dev: nothing it started is left after the SIGTERM (${started.pids.map(([w]) => w).join(', ')}${started.browser ? ', browser' : ''})`, left);
        }
      }
    } finally { await s.stop(); }
  }

  // ─── The installed server: the same secrets in its environment (as its .env puts them there) ───
  {
    // No Telegram token here: the installed server would really start its bot with it. The other secrets show the same rule.
    const { TELEGRAM_BOT_TOKEN, ALLOWED_USERNAME, CRUNDI_PASSWORD_HASH, ...rest } = SECRETS;
    const s = await startServer('live', { dev: false, env: rest, signIn: true });
    try {
      ok(await s.up(), 'installed: it starts', s.log.slice(-1500));
      if (!s.gone) {
        const started = await startChildren(s, 'installed');
        await s.stop();
        if (posix) {
          const left = await leftAfter(started);
          ok(left.length === 0, 'installed: nothing it started is left after the SIGTERM', left);
        }
      }
    } finally { await s.stop(); }
  }

  // ─── A SIGTERM during start-up ───
  if (!posix) console.log('SKIP  a SIGTERM during start-up (Windows has no SIGTERM; NOT verified here)');
  else {
    const s = await startServer('early', { dev: true });
    await until(() => s.gone || /\[crundi\] Starting\.\.\./.test(s.log), 60000);
    s.child.kill('SIGTERM');
    await s.exited;
    ok(s.code === 0 && /SIGTERM — shutting down/.test(s.log), 'a SIGTERM during start-up is handled too (it shuts down as at any other time)', { code: s.code, signal: s.signal, log: s.log.slice(-600) });
    const tmpLeft = readdirSync(join(s.home, 'tmp')).filter((n) => n.startsWith('crundi-chrome-'));
    ok(tmpLeft.length === 0, 'and leaves no browser profile', tmpLeft);
  }
} catch (err) {
  ok(false, 'the test itself threw', err && err.stack || String(err));
} finally {
  for (const c of children) { try { c.kill('SIGKILL'); } catch { /* gone */ } }
  // Anything a failed run left: by the pids it wrote down.
  try { for (const f of readdirSync(dumps)) { try { const d = JSON.parse(readFileSync(join(dumps, f), 'utf8')); if (d.pid && alive(d.pid)) process.kill(d.pid, 'SIGKILL'); } catch { /* gone */ } } } catch { /* none */ }
  try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* best effort */ }
}
console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);
