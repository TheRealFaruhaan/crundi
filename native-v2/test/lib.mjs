// The shared harness for native-v2's end-to-end suites (AREAS.md): a fresh
// test server set up (a password, a project "demo"), the app started with
// its own config and the frame meter on its stderr, signed in through its
// test driver, optionally through a proxy that can make every connection
// go silent without closing (the dead-connection test).
//
//   import * as t from './lib.mjs';
//   const T = await t.begin('slice', { proxy: true });
//   await T.ui('new-chat');
//   const s = await T.until('a pane', (s) => s.panes?.length > 0);
//   const m = T.frames.mark(); …; T.frames.since(m)    // tools/frames.mjs
//   await T.end();
//
// Run on the owner's PC only (never on the Crundi server), under Xvfb, each
// suite in a capped group (tools/pc-run.sh), with a FRESH stub server (its
// chats never reach the owner's Claude: F142):
//
//   native-v2/tools/stub-server.sh 4880
//   native-v2/tools/pc-build.sh
//   VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/lvp_icd.json CRUNDI_TEST_SERVER=http://localhost:4880 CRUNDI_TEST_PORT=4881 \
//     NATIVE_BIN=$HOME/.cache/crundi-native-target/debug/crundi-v2 \
//     xvfb-run -a -s "-screen 0 1440x900x24" node native-v2/test/slice.mjs
//   kill $(cat /tmp/crundi-devtest-4880/server.pid)

import net from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, createWriteStream, rmSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { totpNow } from '../../src/auth-password.js';
import { FrameMeter } from '../tools/frames.mjs';
import { diffPixels } from './png.mjs';
import { fileURLToPath } from 'node:url';
import { isXvfb } from './virtual.mjs';


const SCREENS = process.env.SCREENS_DIR || fileURLToPath(new URL('../screens/', import.meta.url));

// This worktree's own client (tools/build.sh links it into .bin/debug),
// unless NATIVE_BIN says otherwise: never another worktree's build left in
// the shared target folder (F118). Set on import, for every suite.
// FINDINGS T19: never the desktop's own session bus. A client on it puts a
// tray icon in the person's top bar, can take their global shortcuts and post
// real notifications. Unset is no better: D-Bus then falls back to
// $XDG_RUNTIME_DIR/bus, the same bus. Every suite runs under dbus-run-session.
{
  const bus = process.env.DBUS_SESSION_BUS_ADDRESS || '';
  if (process.platform === 'linux' && (!bus || /^unix:path=\/run\/user\/\d+\/bus$/.test(bus))) {
    console.error('Run under dbus-run-session: this is the desktop\'s own session bus (the tray and notifications would reach it).');
    process.exit(2);
  }
}

const OWN_BIN = fileURLToPath(new URL('../.bin/debug/crundi-v2', import.meta.url));
if (!process.env.NATIVE_BIN && existsSync(OWN_BIN)) process.env.NATIVE_BIN = OWN_BIN;

// A config home of the run's own for every suite (FINDINGS-ELECTRON 5):
// XDG_CONFIG_HOME (Linux) and APPDATA (Windows), so the client's one-time
// Electron import, the autostart entry and every other per-user file never
// reach the person's real profile. A run started by another suite keeps the
// one it was given (CRUNDI_TEST_XDG); it goes when the run ends.
if (!process.env.CRUNDI_TEST_XDG) {
  const xdg = mkdtempSync(join(tmpdir(), 'crundi-v2-xdg-'));
  process.env.CRUNDI_TEST_XDG = xdg;
  process.env.XDG_CONFIG_HOME = xdg;
  if (process.platform === 'win32') process.env.APPDATA = xdg;
  process.on('exit', () => { try { rmSync(xdg, { recursive: true, force: true }); } catch { /* gone */ } });
}
/** The run's own config home (XDG_CONFIG_HOME / APPDATA). */
export const configHome = process.env.CRUNDI_TEST_XDG;

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failed = 0;
let passed = 0;
/** The counts so far (for a suite that runs without begin()). */
export const counts = () => ({ passed, failed });
/** One check: prints ok / FAIL and counts. Returns ok. A failure prints what it got, cut at 600 characters
 *  (CRUNDI_TEST_FULL=1: all of it, a whole state, for a failure seen on one PC only). */
export function check(name, ok, extra = '') {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : '  ' + JSON.stringify(extra).slice(0, process.env.CRUNDI_TEST_FULL ? 200000 : 600)}`);
  if (ok) passed++; else failed++;
  return ok;
}

/** The server's HTTP API (setting up data, checking what the app did).
 * An access token lives 15 minutes (src/webapp.js ACCESS_TTL_MS): a suite that runs longer (the
 * operations suite on a busy machine) had every call after that refused, "Unauthorized" in every
 * section from then on. Its own calls (no token given) are renewed once on a 401, as the client
 * renews its own, from the session's refresh token; `session` is the one object, so T.session
 * (what a page beside the client signs in with) is the renewed one too. */
export function client(server) {
  const session = { token: '', refreshToken: '' };
  const send = async (method, path, body, tok) => {
    const res = await fetch(server + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, body: json, text };
  };
  /** A new access token from the refresh token. true when one came. */
  const renew = async () => {
    if (!session.refreshToken) return false;
    const r = await send('POST', '/api/auth/refresh', { refreshToken: session.refreshToken }, '');
    if (!r.body?.token) return false;
    session.token = r.body.token;
    session.refreshToken = r.body.refreshToken || session.refreshToken;
    return true;
  };
  const http = async (method, path, body, tok) => {
    const own = tok === undefined;
    const r = await send(method, path, body, own ? session.token : tok);
    if (!own || r.status !== 401 || !session.token || path.startsWith('/api/auth/')) return r;
    return (await renew()) ? send(method, path, body, session.token) : r;
  };
  // (A new access token without a refresh token of its own: no older refresh token is kept beside it, F14.)
  return { http, renew, session, setToken: (t, refreshToken = '') => { session.token = t || ''; session.refreshToken = refreshToken || ''; } };
}

/** The app's test driver (crundi_core::driver: one JSON line each way). */
export function driver(port, alive) {
  return new Promise((resolve, reject) => {
    const tryConnect = (left) => {
      const sock = net.connect(port, '127.0.0.1');
      sock.once('connect', () => {
        let buf = '';
        const waiting = [];
        sock.on('data', (d) => {
          buf += d;
          let i;
          while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); waiting.shift()?.(JSON.parse(line)); }
        });
        sock.setNoDelay(true);
        // A reply that never comes fails its own check, not the whole suite (F116). Its place in the line is kept.
        const send = (cmd) => new Promise((r) => {
          const t = setTimeout(() => r({ ok: false, error: `no reply to ${JSON.stringify(cmd).slice(0, 80)} in 3 min` }), 180000);
          t.unref();
          waiting.push((v) => { clearTimeout(t); r(v); });
          sock.write(JSON.stringify(cmd) + '\n');
        });
        resolve({ send, close: () => sock.end() });
      });
      sock.once('error', () => (left > 0 && alive() ? setTimeout(() => tryConnect(left - 1), 500) : reject(new Error('no test driver'))));
    };
    tryConnect(120);
  });
}

/**
 * A TCP proxy to the server. `freeze()` makes every connection open now go
 * silent both ways without closing (a network that died under it); new
 * connections pass as usual. `hold('GET /api/events')` drops what the server
 * sends on the event stream only (its pushes lost), `hold()` ends it.
 */
export function proxy(target) {
  const u = new URL(target);
  const pairs = new Set();
  let held = '', refused = '', stalled = '', answer = null;
  const seen = [];
  const srv = net.createServer((c) => {
    const up = net.connect(Number(u.port || 80), u.hostname);
    const p = { c, up, frozen: false, first: '' };
    pairs.add(p);
    c.on('data', (d) => {
      if (!p.first) {
        p.first = String(d).split('\r\n')[0];
        seen.push({ first: p.first, at: Date.now() });
        // Refused: closed before the server hears of it (a server that turns that address away).
        if (refused && (refused === '*' || p.first.startsWith(refused))) { pairs.delete(p); c.destroy(); up.destroy(); return; }
        // Answered here, the server never asked (a server that refuses this client: 426).
        if (answer && p.first.startsWith(answer.line)) {
          const body = JSON.stringify(answer.body);
          c.end(`HTTP/1.1 ${answer.status} X\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`);
          pairs.delete(p); up.destroy(); return;
        }
        // Stalled: kept open and never answered (a network that swallows it).
        if (stalled && p.first.startsWith(stalled)) p.frozen = true;
      }
      if (!p.frozen) up.write(d);
    });
    // (A held connection drops what the server sends, as a dead stream would.)
    up.on('data', (d) => { if (!p.frozen && !(held && p.first.startsWith(held))) c.write(d); });
    const end = () => { pairs.delete(p); c.destroy(); up.destroy(); };
    c.on('error', end); up.on('error', end); c.on('close', end); up.on('close', end);
  });
  return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => resolve({
    url: `http://127.0.0.1:${srv.address().port}`,
    freeze: () => { for (const p of pairs) p.frozen = true; return pairs.size; },
    /** Drop what the server sends on connections whose request line starts with `line`
     *  ('GET /api/events': the event stream goes quiet, the socket and the API stay); '' lets it through again. */
    hold: (line = '') => { held = line; return [...pairs].filter((p) => line && p.first.startsWith(line)).length; },
    /** Close the connections open now whose request line starts with `line` (a socket the server dropped): how many. */
    cut: (line) => { const l = [...pairs].filter((p) => p.first.startsWith(line)); for (const p of l) { pairs.delete(p); p.c.destroy(); p.up.destroy(); } return l.length; },
    /** Turn away new connections whose request line starts with `line` ('*': all of them, the server gone; '' lets them through again). */
    refuse: (line = '') => { refused = line; },
    /** New connections whose request line starts with `line` get `status` and the JSON `body`, the server never asked (no line: ends it). */
    answer: (line = '', status = 200, body = {}) => { answer = line ? { line, status, body } : null; },
    /** New connections whose request line starts with `line` are taken and never answered ('' ends it). */
    stall: (line = '') => { stalled = line; },
    /** When each connection whose request line starts with `line` came, in ms since the epoch. */
    tries: (line) => seen.filter((x) => x.first.startsWith(line)).map((x) => x.at),
    close: () => { for (const p of pairs) { p.c.destroy(); p.up.destroy(); } srv.close(); },
  })));
}

/** A client's environment on the suite's own X server (xvfb-run sets DISPLAY):
 *  without the person's Wayland desktop, which the client and its browser host
 *  would otherwise find (Chromium by XDG_SESSION_TYPE and the default socket). */
export function onXvfb(env) {
  if (process.platform !== 'linux' || !env.DISPLAY) return env;
  const e = { ...env, XDG_SESSION_TYPE: 'x11' };
  delete e.WAYLAND_DISPLAY;
  return e;
}

/** Set up the server, start the app, sign in, open the project. `via`: the address the client signs in at, in front of the server (test/states.mjs's front that answers 404 or 500 for some routes). */
export async function begin(name, { proxy: withProxy = false, via: front = '', as = '' } = {}) {
  const SERVER = process.env.CRUNDI_TEST_SERVER;
  const PORT = Number(process.env.CRUNDI_TEST_PORT || 0);
  const BIN = process.env.NATIVE_BIN;
  if (BIN) { let from = ''; try { from = readFileSync(join(dirname(BIN), 'FROM'), 'utf8').trim(); } catch { /* built elsewhere */ } console.log(`client: ${BIN}${from ? ` (${from})` : ''}`); }
  if (!SERVER || !PORT || !BIN) { console.error('Set CRUNDI_TEST_SERVER, CRUNDI_TEST_PORT and NATIVE_BIN (see test/lib.mjs)'); process.exit(2); }
  const OUT = process.env.DRIVE_OUT || join(tmpdir(), `crundi-v2-${name}-out`);
  mkdirSync(OUT, { recursive: true });

  const api = client(SERVER);
  const methods = await api.http('GET', '/api/auth/methods');
  if (methods.body?.telegram || methods.body?.telegramBotId) { console.error(`Refusing ${SERVER}: it has a Telegram bot configured.`); process.exit(2); }
  if (!methods.body?.setupRequired) { console.error(`${SERVER} needs to be fresh: native-v2/tools/test-server.sh <port> --bare`); process.exit(2); }
  const password = `native-v2-${name}-` + Math.random().toString(36).slice(2, 10);
  const setup = await api.http('POST', '/api/auth/setup', { method: 'password', password });
  if (!setup.body?.token) { console.error('setup failed', setup); process.exit(2); }
  api.setToken(setup.body.token, setup.body.refreshToken || '');
  const secret = setup.body.totpSecret;
  const usedPort = new URL(SERVER).port;
  const projDir = `/tmp/crundi-devtest-${usedPort}/proj`;
  const p = await api.http('POST', '/api/projects', { alias: 'demo', name: 'Demo', path: projDir, create: true });
  check('a project to work in', p.status < 300, p.body);

  const px = withProxy ? await proxy(SERVER) : null;
  const via = front || (px ? px.url : SERVER);
  const configDir = mkdtempSync(join(tmpdir(), `crundi-v2-config-${name}-`));
  const log = createWriteStream(join(OUT, `native-${name}.log`), { flags: 'a' });
  let exited = false;
  // The config folder holds the test server's refresh token: it goes when
  // the run ends, however it ends (F23).
  const dropConfig = () => { try { rmSync(configDir, { recursive: true, force: true }); } catch { /* gone */ } };
  process.on('exit', dropConfig);
  // Only ever on the virtual display xvfb-run gives: never a Wayland
  // session the shell happens to carry (it would open on a person's screen).
  // Nor the login session's bus: there the client's tray icon (and its
  // notifications) would show on that person's desktop with no window
  // behind it (the window is on Xvfb). Without it, as on the Crundi server
  // (test/desktop/tray.mjs then skips its bus check); under
  // dbus-run-session the private bus stays.
  const env = onXvfb({ ...process.env, CRUNDI_TEST_PORT: String(PORT), CRUNDI_CONFIG_DIR: configDir, CRUNDI_OPEN_URL_FILE: join(configDir, 'open-url.txt'), ZED_MEASUREMENTS: '1' });
  delete env.WAYLAND_DISPLAY;
  // A CEF profile of the suite's own (gone with the config folder): never
  // the person's, nor one another suite's host holds at the same time.
  if (!env.CRUNDI_CEF_CACHE) env.CRUNDI_CEF_CACHE = join(configDir, 'cef');
  if (!env.DISPLAY || !isXvfb(env.DISPLAY)) { console.error('Run under xvfb-run or tools/pc-run.sh (DISPLAY is not a virtual display).'); process.exit(2); }
  const app = spawn(BIN, [], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  app.stdout.pipe(log);
  const frames = new FrameMeter(app.stderr, (l) => log.write(l));
  app.on('exit', () => { exited = true; });
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { try { app.kill(); } catch { /* gone */ } dropConfig(); process.exit(130); });
  const d = await driver(PORT, () => !exited);

  const state = async () => (await d.send({ cmd: 'state' })).state || {};
  const T = {
    name, SERVER, api, OUT, configDir, frames, proxy: px, app, d,
    /** The run's own CEF profile: a client started again in the run (desktop/drawer.mjs relaunch) gets it too. */
    cef: env.CRUNDI_CEF_CACHE,
    // (The operations suite's settings section signs in again with these.)
    password, secret, projDir,
    /** The owner's first session (a token and its refresh token): what a web page beside the client signs in with. */
    session: api.session,
    get exited() { return exited; },
    state,
    /** Before an idle check: wait until no frame has been drawn for `quiet` ms
     *  (at most `max`), so a last frame of the step before (a late server
     *  event, a busy machine's slow frame) is not counted as idle drawing.
     *  A view that keeps drawing never settles, and its idle check fails (F70). */
    async settle(quiet = 1500, max = 12000) {
      const end = Date.now() + max;
      while (Date.now() < end) { const m = frames.mark(); await sleep(quiet); if (frames.since(m).frames === 0) return true; }
      return false;
    },
    ui: (n, ...args) => d.send({ cmd: 'ui', name: n, args }),
    /** Several ui commands, [name, ...args] each, in one turn of the UI (a double press: two T.ui calls are
     *  answered one after the other, so the first's request may be back before the second). */
    many: (...calls) => d.send({ cmd: 'many', cmds: calls.map(([n, ...args]) => ({ cmd: 'ui', name: n, args: args.map(String) })) }),
    /** Every window of ours, the main one first (windows spec 3.10): { id, main, project, panel, title, bounds, active, visible, draws }. */
    windows: async () => (await state()).windows || [],
    /** A command for one window (its `id` from `windows`; without one, every command goes to the main window). */
    in: (window, cmd) => d.send({ ...cmd, window }),
    /** A key to the focused element (text or a named key; mods: ctrl, shift…). */
    // 'Enter' is the Enter key ('Return' to the driver; F234), never the letters E-n-t-e-r.
    key: (text, mods = []) => d.send({ cmd: 'key', text: text === 'Enter' ? 'Return' : text, mods }),
    /** The pointer, as a person's (move, click, wheel with dy, drag to toX/toY…), at window x,y. */
    mouse: (kind, x, y, extra = {}) => d.send({ cmd: 'mouse', kind, x, y, ...extra }),
    /** How many pixels differ between two PNGs, optionally in a crop WxH+X+Y. */
    diff(a, b, crop) {
      // (Node alone: the PC has no ImageMagick. -1: a picture that could not be read.)
      try { return diffPixels(a, b, crop); } catch (e) { console.log(`(diff: ${e.message})`); return -1; }
    },
    /** A picture of the window into native-v2/screens/<area>/<file>.png (the latest only), for the UI reviewer. */
    async snap(area, file, { keepToast = false } = {}) {
      const dir = join(SCREENS, area);
      mkdirSync(dir, { recursive: true });
      // A toast left by the step before would cover the state the picture is
      // named for (F107): cleared first, unless the picture is of a toast.
      if (!keepToast && !/toast/i.test(file)) await d.send({ cmd: 'ui', name: 'toasts-clear', args: [] });
      // The state a check just saw is drawn on the next frame or two: wait
      // for it before the picture, so it shows the state it is named for (F98).
      await sleep(350);
      const r = await d.send({ cmd: 'snapshot', path: join(dir, `${file}.png`) });
      if (!r?.ok) console.log(`(no snapshot ${area}/${file}: ${r?.error})`);
      return r;
    },
    /** Wait until test(state) holds; a failed check otherwise. */
    async until(what, test, ms = 20000) {
      const end = Date.now() + ms;
      let last;
      while (Date.now() < end) {
        last = await state();
        try { if (test(last)) { check(what, true); return last; } } catch { /* not yet */ }
        await sleep(200);
      }
      check(what, false, last);
      return null;
    },
    async end() {
      try { app.kill(); } catch { /* gone */ }
      px?.close();
      d.close();
      await new Promise((r) => { if (exited) r(); else { app.once('exit', r); setTimeout(r, 3000); } });
      dropConfig();
      console.log(`\n${passed} passed, ${failed} failed`);
      process.exit(failed ? 1 : 0);
    },
  };

  // Sign in as a person would: the server step, then password and code.
  await T.ui('check-server', via);
  await T.until('the login step', (s) => s.signinStep === 'Login');
  await T.snap('sign-in', 'login-step');
  if (as === 'collaborator') {
    // Invited to Demo (test/tools/collaborator.mjs: a stub server's only), in through her own door.
    const { invite } = await import('./tools/collaborator.mjs');
    T.collab = invite({ port: Number(usedPort), project: 'demo', dir: projDir });
    await T.ui('signin-collab', 'true');
    await T.ui('sign-in-collab', T.collab.name, T.collab.passcode);
  } else await T.ui('sign-in-password', via, password, totpNow(secret));
  await T.until('signed in, the project open, online', (s) => s.signedIn && s.project === 'demo' && s.online, 30000);
  // The top bar's usage redraws once a minute (its time fill moves): held in
  // the suites, so an idle check never catches that minute (F122).
  await T.ui('usage-clock', 'off');
  await sleep(500);
  await T.snap('shell', 'signed-in-project');
  return T;
}
