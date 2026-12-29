// next-2.md D, the whole way against the stub server: Cru's turn starts kid
// mode, the server names the page that shows it, this PC client opens the
// kid screen over everything, its window locked; the PIN lets it out. And:
// another PC named (this one shows the parent's card, "On the PC, …", and
// no kid screen); a server that names none (an older one: as before, here
// not this PC's, so none).
//
// The server's part of D (capability `voice-kid-screen`) is the Web
// builder's, built at the same time: until it is in the stub, a proxy here
// plays it, as next-2.md says the server does. It learns each client's page
// from its /ws (`&page=`), starts kid mode on the stub when a turn asks for
// it, and puts `screen: { page, device, kind }` in kid mode's states on
// their way (GET /api/voice/kid, /start, /exit, the `voice-kid` event, the
// desktop socket's `kid-mode`). Cru's turn is answered here, never by a
// model, and nothing reaches a voice.
//
//   node test/tools/shots-server.mjs up 4440                 (the stub server on 4440, its fronts 4441 to 4444)
//   CRUNDI_TEST_PORT=4447 NATIVE_BIN=.bin/debug/crundi-v2 \
//     tools/pc-run.sh dbus-run-session -- node test/kid-page.mjs 4440 4446
//   node test/tools/shots-server.mjs down 4440
//
// (4446: the proxy's port. The ports are the run's, 4440 to 4449.)
import http from 'node:http';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { createWriteStream, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { totpNow } from '../../src/auth-password.js';
import { driver, sleep } from './lib.mjs';

const { WebSocket, WebSocketServer } = createRequire(import.meta.url)('ws');
const [SP, PP] = process.argv.slice(2).map(Number);
const PORT = Number(process.env.CRUNDI_TEST_PORT || 0), BIN = process.env.NATIVE_BIN;
if (!SP || !PP || !PORT || !BIN) { console.error('usage: CRUNDI_TEST_PORT=… NATIVE_BIN=… node test/kid-page.mjs <stub server port> <proxy port>'); process.exit(2); }
const seed = JSON.parse(readFileSync(`/tmp/crundi-devtest-${SP}/session.json`, 'utf8'));
const S = `http://127.0.0.1:${SP}`, FRONT = `http://127.0.0.1:${PP}`;
const PIN = '2468';

// ─── The proxy: the server's part of D ───
const wsPages = [], turnPages = [];
let target = 'here';          // whom the next kid mode names: 'here' (the turn's page), 'other' (another PC), 'none' (an older server)
let screen = null;            // the screen kid mode has now (null: none said)
const OTHER = { page: 'pg-the-office-pc', device: 'office-pc', kind: 'pc' };
// (The stub now has the server's part of D itself and names a screen of its own: an older server, 'none',
// names none, so that is taken out; else the proxy's own screen stands.)
const withScreen = (st) => {
  if (!st || typeof st !== 'object') return st;
  if (target === 'none') { const { screen: _gone, ...rest } = st; return rest; }
  return st.on && screen ? { ...st, screen } : st;
};
const readBody = async (req) => { const parts = []; for await (const c of req) parts.push(c); return Buffer.concat(parts); };
const json = (res, body, code = 200) => { const b = Buffer.from(JSON.stringify(body)); res.writeHead(code, { 'content-type': 'application/json', 'content-length': b.length }); res.end(b); };
const call = async (method, path, body, auth) => {
  const r = await fetch(S + path, { method, headers: { 'content-type': 'application/json', authorization: auth || `Bearer ${seed.token}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};

function pass(req, res, body) {
  const up = http.request({ host: '127.0.0.1', port: SP, method: req.method, path: req.url, headers: req.headers }, (r) => {
    if (req.url.startsWith('/api/events') && r.statusCode === 200) {
      // The event stream, block by block: `voice-kid` with the screen.
      res.writeHead(r.statusCode, r.headers);
      let buf = '';
      r.setEncoding('utf8');
      r.on('data', (c) => {
        buf += c;
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          let block = buf.slice(0, i + 2); buf = buf.slice(i + 2);
          if (/^event: voice-kid$/m.test(block)) {
            const m = block.match(/^data: (.*)$/m);
            try { block = `event: voice-kid\ndata: ${JSON.stringify(withScreen(JSON.parse(m[1])))}\n\n`; } catch { /* as it is */ }
          }
          res.write(block);
        }
      });
      r.on('end', () => res.end());
      res.on('close', () => r.destroy());
      return;
    }
    res.writeHead(r.statusCode, r.headers);
    r.pipe(res);
  });
  up.on('error', () => res.destroy());
  if (body) up.end(body); else req.pipe(up);
}

const proxy = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, S);
    const p = url.pathname;
    if (req.method === 'POST' && p === '/api/voice/turn') {
      const b = JSON.parse((await readBody(req)).toString('utf8') || '{}');
      turnPages.push(b.page || '');
      if (/kid mode/i.test(b.text || '')) {
        screen = target === 'here' ? { page: b.page || '', device: 'farhan-RP-15', kind: 'pc' } : target === 'other' ? OTHER : null;
        await call('POST', '/api/voice/kid/start', { by: 'settings' }, req.headers.authorization);
        return json(res, { ok: true, speak: 'Kid mode is on.', show: '' });
      }
      return json(res, { ok: true, speak: 'Yes.', show: '' });
    }
    // No voice here: what would be said is refused (the client says so in words).
    if (req.method === 'POST' && p === '/api/voice/speak') return json(res, { ok: false, error: 'no voice in a test' }, 503);
    if (p === '/api/voice/kid' || p === '/api/voice/kid/start' || p === '/api/voice/kid/exit') {
      const body = req.method === 'POST' ? await readBody(req) : null;
      const r = await fetch(S + req.url, { method: req.method, headers: { 'content-type': 'application/json', authorization: req.headers.authorization || '' }, body });
      const d = await r.json().catch(() => ({}));
      if (p === '/api/voice/kid/start' && d.ok) { const b = JSON.parse(body?.toString('utf8') || '{}'); if (b.page) screen = { page: b.page, device: 'farhan-RP-15', kind: 'pc' }; }
      return json(res, withScreen(d), r.status);
    }
    pass(req, res);
  } catch { res.destroy(); }
});
const sockets = new WebSocketServer({ noServer: true });
proxy.on('upgrade', (req, sock, head) => {
  const url = new URL(req.url, S);
  if (url.pathname === '/ws') wsPages.push(url.searchParams.get('page') || '');
  const { host, connection, upgrade, ...rest } = req.headers;
  const headers = Object.fromEntries(Object.entries(rest).filter(([k]) => !k.startsWith('sec-websocket')));
  const up = new WebSocket(`ws://127.0.0.1:${SP}${req.url}`, { headers });
  up.once('error', () => sock.destroy());
  up.once('open', () => sockets.handleUpgrade(req, sock, head, (ws) => {
    ws.on('message', (m, bin) => { if (up.readyState === 1) up.send(m, { binary: bin }); });
    up.on('message', (m, bin) => {
      if (ws.readyState !== 1) return;
      if (!bin && m.includes('"kid-mode"')) { try { const d = JSON.parse(m.toString('utf8')); if (d.type === 'kid-mode') return ws.send(JSON.stringify({ ...d, kid: withScreen(d.kid) })); } catch { /* as it is */ } }
      ws.send(m, { binary: bin });
    });
    const end = () => { try { ws.close(); } catch { /* gone */ } try { up.close(); } catch { /* gone */ } };
    for (const s of [ws, up]) { s.on('close', end); s.on('error', end); }
  }));
});
await new Promise((ok, no) => { proxy.once('error', no); proxy.listen(PP, '127.0.0.1', ok); });

// ─── The client ───
const configDir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-kid-page-'));
process.on('exit', () => { try { rmSync(configDir, { recursive: true, force: true }); } catch { /* gone */ } });
// Cru by her typing box: no microphone, nothing listens.
writeFileSync(join(configDir, 'cru.json'), JSON.stringify({ keyboard: true, voiceOff: true, chatView: false }));
const log = createWriteStream(join(tmpdir(), 'crundi-v2-kid-page.log'), { flags: 'a' });
const env = { ...process.env, CRUNDI_TEST_PORT: String(PORT), CRUNDI_CONFIG_DIR: configDir, CRUNDI_OPEN_URL_FILE: join(configDir, 'open-url.txt'), CRUNDI_WAKE_MODELS: join(configDir, 'none') };
delete env.WAYLAND_DISPLAY;
let exited = false;
const app = spawn(BIN, [], { env, stdio: ['ignore', 'pipe', 'pipe'] });
app.stdout.pipe(log); app.stderr.pipe(log);
app.on('exit', () => { exited = true; });
const d = await driver(PORT, () => !exited);
const state = async () => (await d.send({ cmd: 'state' })).state || {};
const ui = (n, ...args) => d.send({ cmd: 'ui', name: n, args: args.map(String) });
const act = (n, ...args) => ui(`desktop:${n}`, ...args);
const kid = (s) => s.areas?.desktop?.kid || {};
let failed = 0;
const check = (what, ok, detail) => { console.log(`${ok ? 'ok  ' : 'FAIL'}  ${what}${ok || detail === undefined ? '' : `   ${JSON.stringify(detail)}`}`); if (!ok) failed++; };
async function until(what, test, ms = 12000) {
  const end = Date.now() + ms;
  let last = {};
  while (Date.now() < end) { last = await state(); try { if (test(last)) { check(what, true); return last; } } catch { /* not yet */ } await sleep(150); }
  check(what, false, { kid: kid(last), locked: last.areas?.desktop?.windowLocked });
  return last;
}
const off = async () => { if ((await call('GET', '/api/voice/kid')).body.on) await call('POST', '/api/voice/kid/exit', { pin: PIN }); screen = null; await sleep(600); };

await d.send({ cmd: 'resize', w: 1280, h: 800 });
await ui('check-server', FRONT);
await until('the login step', (s) => s.signinStep === 'Login', 20000);
await ui('sign-in-password', FRONT, seed.password, totpNow(seed.secret));
await until('signed in', (s) => s.signedIn && s.online, 30000);
// The grown-ups' PIN, as Settings sets it (kid mode needs one).
check('a PIN set on the stub', (await call('POST', '/api/voice/kid/pin', { pin: PIN })).body.ok !== false);
await off();
await sleep(800);
const me = (await state()).page || '';
check('the client sends its page id on /ws', wsPages.some((p) => p && (!me || p === me)), { wsPages, state: me });

// 1. Cru's turn here: the kid screen here, the window locked; the PIN lets it out.
target = 'here';
await act('cru');
await act('cru-send', 'Start kid mode, please');
let s = await until('Cru\'s turn → the event → the kid screen up, over everything', (s) => kid(s).on && s.areas?.desktop?.cru?.open, 15000);
s = await until('…its window locked', (s) => s.areas?.desktop?.windowLocked === true, 5000);
check('…the turn named the page the socket named', turnPages.length > 0 && turnPages.at(-1) === wsPages.at(-1), { turnPages, wsPages });
await act('kid-pin');
for (const k of [...PIN, 'OK']) await act('kid-key', k);
s = await until('…the PIN: out, the window let go', (s) => !kid(s).on && s.areas?.desktop?.windowLocked === false, 12000);
await off();

// 2. Another PC named: none here; this one is a grown-up's (the card says where).
target = 'other';
await act('cru-send', 'Start kid mode on the other PC');
await sleep(2500);
s = await state();
check('another PC named: no kid screen here', !kid(s).on && s.areas?.desktop?.windowLocked !== true, kid(s));
s = await until('…the parent\'s card says where it runs: "On the PC, office-pc"', (s) => /On the PC, office-pc/.test(s.kidCard?.line || ''), 6000);
if (!/On the PC, office-pc/.test(s.kidCard?.line || '')) console.log('   card:', JSON.stringify(s.kidCard), 'server:', JSON.stringify((await call('GET', '/api/voice/kid')).body));
await off();

// 3. A server that names none (an older one): as before, and this PC was not marked: none.
target = 'none';
await act('cru-send', 'Kid mode again');
await sleep(2500);
s = await state();
check('no screen named (an older server): as before, none on an unmarked PC', !kid(s).on, kid(s));
await off();

try { app.kill(); } catch { /* gone */ }
d.close();
proxy.close();
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
