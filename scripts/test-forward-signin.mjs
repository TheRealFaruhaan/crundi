#!/usr/bin/env node
/**
 * test-forward-signin.mjs — a Crundi behind a private forward of another
 * cannot sign its owner out of the outer one (card 8e0f68c8a7801ccb; phase 3,
 * part C).
 *
 * Seen on 17 Dec: signing in to a dev Crundi opened through a private
 * subdomain forward of the live one broke the live one. The gate's own
 * cookies (crundi_fwd, crundi_fwdc) are set for the whole forward domain, so
 * an inner Crundi with the same domain, of any version, set its own over the
 * outer's at sign-in and on every call (its top-up), and cleared it at sign
 * out. Whatever is behind a forward may no longer set or clear them: they are
 * taken out of its answers, on HTTP and on an upgrade. Its other cookies pass.
 *
 * Two real dev instances (src/index.js), the inner one behind a private
 * forward of the outer, and a cookie jar that keeps cookies as a browser does
 * (Domain, Max-Age=0). Plus a small app behind a forward that tries the same
 * on a plain answer and on a WebSocket upgrade.
 *
 * Run: node scripts/test-forward-signin.mjs [--src <folder with src/index.js>]
 */
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';

let failed = 0;
const ok = (c, l, extra) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (!c && extra !== undefined ? `\n      ${String(typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 1200)}` : '')); if (!c) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const at = process.argv.indexOf('--src');
const here = dirname(fileURLToPath(import.meta.url));
const root = at > 0 ? process.argv[at + 1] : join(here, '..');
const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'fwd-signin-')));
const free = (port) => new Promise((resolve) => { const s = net.createServer(); s.once('error', () => resolve(false)); s.listen(port, '127.0.0.1', () => s.close(() => resolve(true))); });
const { hashPassword, generateTotpSecret, totpNow } = await import(new URL('../src/auth-password.js', import.meta.url).href);

const DOMAIN = 'fwd.test';
const OUTER = 4681, INNER = 4682, APP = 4683;

/** Cookies as a browser keeps them: by name, domain and path; Domain= reaches the subdomains, Max-Age=0 removes. */
class Jar {
  constructor() { this.list = []; }
  take(host, setCookies) {
    for (const line of [].concat(setCookies || [])) {
      const [pair, ...attrs] = String(line).split(';').map((s) => s.trim());
      const eq = pair.indexOf('=');
      const name = pair.slice(0, eq), value = pair.slice(eq + 1);
      const a = Object.fromEntries(attrs.map((x) => { const i = x.indexOf('='); return i < 0 ? [x.toLowerCase(), true] : [x.slice(0, i).toLowerCase(), x.slice(i + 1)]; }));
      const domain = a.domain ? String(a.domain).replace(/^\./, '').toLowerCase() : host;
      if (a.domain && !(host === domain || host.endsWith('.' + domain))) continue;   // a browser refuses it
      const path = a.path || '/';
      this.list = this.list.filter((c) => !(c.name === name && c.domain === domain && c.path === path));
      if (a['max-age'] !== undefined && Number(a['max-age']) <= 0) continue;
      this.list.push({ name, value, domain, hostOnly: !a.domain, path });
    }
  }
  header(host) { return this.list.filter((c) => (c.hostOnly ? host === c.domain : host === c.domain || host.endsWith('.' + c.domain))).map((c) => `${c.name}=${c.value}`).join('; '); }
  get(name, domain) { return (this.list.find((c) => c.name === name && c.domain === domain) || {}).value; }
}
const jar = new Jar();

/** A request to the outer server as a browser at that hostname makes it, with the jar's cookies. */
function req(host, path, { method = 'GET', body, token } = {}) {
  return new Promise((resolve) => {
    const data = body === undefined ? null : JSON.stringify(body);
    const r = http.request({ host: '127.0.0.1', port: OUTER, path, method, headers: {
      Host: host, ...(jar.header(host) ? { Cookie: jar.header(host) } : {}),
      ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}),
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    } }, (res) => {
      let text = '';
      res.on('data', (d) => { text += d; });
      res.on('end', () => {
        jar.take(host, res.headers['set-cookie']);
        let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
        resolve({ status: res.statusCode, json, text, setCookie: res.headers['set-cookie'] || [] });
      });
    });
    r.on('error', (err) => resolve({ status: 0, text: err.message, setCookie: [] }));
    if (data) r.write(data);
    r.end();
  });
}

/** A WebSocket handshake to the outer server; the raw answer's head. */
function upgrade(host, path) {
  return new Promise((resolve) => {
    const s = net.connect(OUTER, '127.0.0.1', () => {
      s.write(`GET ${path} HTTP/1.1\r\nHost: ${host}\r\nCookie: ${jar.header(host)}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n`);
    });
    let got = '';
    const done = () => { s.destroy(); resolve(got.split('\r\n\r\n')[0]); };
    s.on('data', (d) => { got += d; if (got.includes('\r\n\r\n')) done(); });
    s.on('error', done);
    s.on('close', done);
    setTimeout(done, 10000).unref();
  });
}

const children = new Set();
async function start(name, port, password) {
  const home = join(tmp, name);
  mkdirSync(join(home, 'data'), { recursive: true });
  const totp = generateTotpSecret();
  writeFileSync(join(home, 'data', 'auth.json'), JSON.stringify({ password: { hash: hashPassword(password), totpSecret: totp, enabled: true } }), { mode: 0o600 });
  writeFileSync(join(home, 'own.env'), `FORWARD_DOMAIN=${DOMAIN}\n`);
  const e = { ...process.env };
  for (const k of Object.keys(e)) if (/^(CRUNDI_|TELEGRAM_|CLOUDFLARE_|TLS_|FORWARD_|HOMEPOOL_)/.test(k) || ['DATA_DIR', 'PROJECTS_DIR', 'DOTENV_PATH', 'WEB_PORT', 'WEB_HOST', 'DEV_WEB_PORT', 'ALLOWED_USERNAME', 'DISABLE_TUNNEL'].includes(k)) delete e[k];
  Object.assign(e, { HOME: home, USERPROFILE: home, APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local'), XDG_CONFIG_HOME: join(home, '.config'), DATA_DIR: join(home, 'data'), DOTENV_PATH: join(home, 'own.env'), DEV_WEB_PORT: String(port), HOMEPOOL_DISABLE: '1', CRUNDI_NO_CHROME: '1' });
  const child = spawn(process.execPath, [join(root, 'src', 'index.js'), '--dev'], { cwd: root, env: e, stdio: ['ignore', 'pipe', 'pipe'] });
  children.add(child);
  const s = { child, log: '', gone: false, totp, password };
  child.stdout.on('data', (d) => { s.log += d; });
  child.stderr.on('data', (d) => { s.log += d; });
  s.exited = new Promise((r) => child.once('exit', () => { s.gone = true; children.delete(child); r(); }));
  for (const end = Date.now() + 60000; Date.now() < end && !s.gone && !/\[crundi\] Ready!/.test(s.log);) await sleep(50);
  return s;
}
const stop = async (s) => { if (s && !s.gone) { s.child.kill('SIGTERM'); const t = setTimeout(() => { try { s.child.kill('SIGKILL'); } catch { /* gone */ } }, 20000); await s.exited; clearTimeout(t); } };

let outer = null, inner = null, app = null;
try {
  for (const p of [OUTER, INNER, APP]) if (!(await free(p))) throw new Error(`port ${p} is taken: this test needs it`);
  [outer, inner] = await Promise.all([start('outer', OUTER, 'outer-password-1234'), start('inner', INNER, 'inner-password-1234')]);
  ok(!outer.gone && !inner.gone, 'both instances start', (outer.log + inner.log).slice(-1500));

  // An app behind a forward that tries to set the gate's cookies, and one of its own, on an answer and on an upgrade.
  const appSaw = [];
  app = http.createServer((q, s) => {
    appSaw.push(q.headers.cookie || '');
    s.setHeader('Set-Cookie', [`crundi_fwd=1.${'0'.repeat(64)}; Domain=.${DOMAIN}; Path=/`, `crundi_fwdc=; Domain=.${DOMAIN}; Path=/; Max-Age=0`, 'app_session=kept; Path=/']);
    s.end('app');
  });
  app.on('upgrade', (q, sock) => {
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSet-Cookie: crundi_fwd=; Domain=.${DOMAIN}; Path=/; Max-Age=0\r\nSet-Cookie: app_ws=kept; Path=/\r\nSec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=\r\n\r\n`);
    setTimeout(() => sock.destroy(), 200);
  });
  await new Promise((r) => app.listen(APP, '127.0.0.1', r));

  // ─── The owner signs in to the outer one, which has a private forward to the inner one and one to the app ───
  const outerIn = await req(DOMAIN, '/api/auth/password', { method: 'POST', body: { password: outer.password, code: totpNow(outer.totp) } });
  let outerToken = outerIn.json && outerIn.json.token, outerRefresh = outerIn.json && outerIn.json.refreshToken;
  const gateCookie = jar.get('crundi_fwd', DOMAIN);
  ok(!!outerToken && !!gateCookie, 'the owner signs in to the outer Crundi and gets its forward cookie', outerIn);
  for (const [name, port] of [['inner', INNER], ['app', APP]]) {
    const f = await req(DOMAIN, '/api/forwards', { method: 'POST', body: { name, port }, token: outerToken });
    ok(f.json && f.json.ok, `a private forward ${name}.${DOMAIN}`, f.json);
  }
  const outerAlive = async (when) => {
    const s = await req(DOMAIN, '/api/auth/sessions', { token: outerToken });
    ok(s.status === 200, `${when}: the outer sign-in still holds`, s.status + ' ' + s.text.slice(0, 200));
    const g = await req(`app.${DOMAIN}`, '/');
    ok(g.status === 200 && g.text === 'app', `${when}: and its private forwards still open`, g.status + ' ' + g.text.slice(0, 200));
  };
  {
    const r = await req(`inner.${DOMAIN}`, '/api/auth/methods');
    ok(r.status === 200, 'the inner Crundi opens through the forward', r.status + ' ' + r.text.slice(0, 200));
  }

  // ─── Sign in, renew and sign out in the inner one ───
  const innerIn = await req(`inner.${DOMAIN}`, '/api/auth/password', { method: 'POST', body: { password: inner.password, code: totpNow(inner.totp) } });
  const innerToken = innerIn.json && innerIn.json.token, innerRefresh = innerIn.json && innerIn.json.refreshToken;
  ok(!!innerToken, 'the owner signs in to the inner Crundi through the forward', innerIn.status + ' ' + innerIn.text.slice(0, 200));
  ok(!innerIn.setCookie.some((c) => /^crundi_fwdc?=/.test(c)), 'the inner one\'s sign-in sets none of the gate\'s cookies', innerIn.setCookie);
  await outerAlive('after the inner sign-in');
  const used = await req(`inner.${DOMAIN}`, '/api/auth/sessions', { token: innerToken });
  ok(used.status === 200, 'the inner Crundi keeps working through the forward (its calls top up no cookie of the gate\'s)', used.status + ' ' + used.text.slice(0, 200));
  await outerAlive('after using the inner one');
  const renewed = await req(`inner.${DOMAIN}`, '/api/auth/refresh', { method: 'POST', body: { refreshToken: innerRefresh } });
  ok(renewed.status === 200 && renewed.json && renewed.json.token, 'the inner sign-in renews through the forward', renewed.status + ' ' + renewed.text.slice(0, 200));
  const innerToken2 = renewed.json && renewed.json.token;
  await outerAlive('after the inner renewal');
  const out = await req(`inner.${DOMAIN}`, '/api/auth/logout', { method: 'POST', token: innerToken2 });
  ok(out.status === 200 && !out.setCookie.some((c) => /^crundi_fwdc?=/.test(c)), 'the inner sign-out clears none of the gate\'s cookies', out.setCookie);
  await outerAlive('after the inner sign-out');
  {
    const r = await req(`inner.${DOMAIN}`, '/api/auth/methods');
    ok(r.status === 200, 'and the inner one still opens through the forward', r.status + ' ' + r.text.slice(0, 200));
  }
  // The outer sign-in renews too, after all that.
  {
    const r = await req(DOMAIN, '/api/auth/refresh', { method: 'POST', body: { refreshToken: outerRefresh } });
    ok(r.status === 200 && r.json && r.json.token, 'the outer sign-in renews as before', r.status + ' ' + r.text.slice(0, 200));
    outerToken = r.json && r.json.token || outerToken;
  }

  // ─── Any app behind a forward: on an answer and on an upgrade ───
  {
    const r = await req(`app.${DOMAIN}`, '/');
    ok(!r.setCookie.some((c) => /^crundi_fwdc?=/i.test(c)), 'an app behind a forward cannot set or clear the gate\'s cookies', r.setCookie);
    ok(r.setCookie.some((c) => /^app_session=kept/.test(c)), 'its own cookies pass', r.setCookie);
    await req(`app.${DOMAIN}`, '/again');
    const saw = appSaw[appSaw.length - 1];
    ok(/(^|; )app_session=kept/.test(saw) && !/crundi_fwdc?=/.test(saw), 'and it is sent its own cookies, never the gate\'s', saw);
    const head = await upgrade(`app.${DOMAIN}`, '/ws');
    ok(/^HTTP\/1\.1 101/.test(head) && !/set-cookie:\s*crundi_fwdc?=/i.test(head), 'nor on a WebSocket upgrade', head);
    ok(/set-cookie:\s*app_ws=kept/i.test(head), 'where its own pass too', head);
    await outerAlive('after the app\'s tries');
  }
} catch (err) {
  ok(false, 'the test itself threw', err && err.stack || String(err));
} finally {
  await Promise.all([stop(outer), stop(inner)]);
  if (app) app.close();
  for (const c of children) { try { c.kill('SIGKILL'); } catch { /* gone */ } }
  try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* best effort */ }
}
console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);
