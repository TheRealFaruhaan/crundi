// The pages before the app (docs/build/redesign-8.md section 10, P1b;
// design-system.md "Around the tabs"), end to end, every way of signing in:
// start-up (1.5 s, 6 s, 12 s and Try again), a server out of reach, the
// server step, first run (a password, the authenticator), the restore's
// form, a password and its code, the collaborator's passcode, Google and
// GitHub (waiting, with the code to compare), in the browser (the server's
// own page, approved as the owner), and a pairing link. Words checked are
// the screen's; the person's name, password and code are never printed.
//
// Two servers of its own beside the FRESH stub server: a fake one (FAKE_PORT,
// 127.0.0.1) for what the stub cannot do (providers that are on, an answer
// that is slow or never comes), and a port nothing listens on.
//
//   native-v2/tools/stub-server.sh 4760
//   CRUNDI_TEST_SERVER=http://localhost:4760 CRUNDI_TEST_PORT=4761 AROUND_FAKE_PORT=4762 AROUND_DEAD_PORT=4763 NATIVE_BIN=… \
//     dbus-run-session -- xvfb-run -a -s "-screen 0 1600x1000x24" node native-v2/test/around.mjs
//
// (The window is made 1440 x 900, the web pictures' size; the screen is larger
// so the whole window is on it where it opens.)

import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, existsSync, createWriteStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { totpNow } from '../../src/auth-password.js';
import { check, client, driver, sleep } from './lib.mjs';

const SERVER = process.env.CRUNDI_TEST_SERVER, PORT = Number(process.env.CRUNDI_TEST_PORT || 0), BIN = process.env.NATIVE_BIN;
const FAKE_PORT = Number(process.env.AROUND_FAKE_PORT || 0), DEAD_PORT = Number(process.env.AROUND_DEAD_PORT || 0);
if (!SERVER || !PORT || !BIN || !FAKE_PORT || !DEAD_PORT) { console.error('Set CRUNDI_TEST_SERVER, CRUNDI_TEST_PORT, AROUND_FAKE_PORT, AROUND_DEAD_PORT and NATIVE_BIN'); process.exit(2); }
if (!process.env.DISPLAY || process.env.DISPLAY === ':0') { console.error('Run under xvfb-run.'); process.exit(2); }
const FAKE = `http://127.0.0.1:${FAKE_PORT}`, DEAD = `http://127.0.0.1:${DEAD_PORT}`;
const SCREENS = process.env.SCREENS_DIR || fileURLToPath(new URL('../screens/', import.meta.url));
const SHOTS = join(SCREENS, 'redesign-8', '1');
const api = client(SERVER);
if (!(await api.http('GET', '/api/auth/methods')).body?.setupRequired) { console.error(`${SERVER} needs to be fresh`); process.exit(2); }
// Nothing listens on the dead port (checked, not assumed).
const deadFree = await new Promise((r) => { const s = net.connect(DEAD_PORT, '127.0.0.1'); s.on('connect', () => { s.destroy(); r(false); }); s.on('error', () => r(true)); });
if (!deadFree) { console.error(`${DEAD} answers: pick a free AROUND_DEAD_PORT`); process.exit(2); }

let passed = 0, failed = 0;
const ok = (name, cond, extra) => { if (check(name, !!cond, extra)) passed++; else failed++; return cond; };

// ─── The fake server ───
// mode.refresh: 'silent' (taken, never answered); mode.password: ms before
// "Incorrect password or code"; providers google and github on.
const mode = { refresh: 'silent', password: 7000, appLogin: false };
const held = [];
const fake = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const send = (code, v) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(v)); };
    const u = req.url.split('?')[0];
    if (u === '/api/auth/refresh' && mode.refresh === 'silent') { held.push(res); return; }
    if (u === '/api/auth/refresh') return send(401, { error: 'Session expired' });
    if (u === '/api/auth/methods') return send(200, { ok: true, password: true, google: true, github: true, telegram: false });
    if (u === '/api/handshake') return send(200, { ok: true, server: { capabilities: mode.appLogin ? ['app-login'] : [] } });
    if (u === '/api/auth/oauth/start') return send(200, { ok: true, mode: 'poll', url: `${FAKE}/provider/${JSON.parse(body || '{}').provider}`, pollId: 'p1', confirmCode: 'K7Q-4XD' });
    if (u === '/api/auth/oauth/poll') return send(200, { ok: true, status: 'pending' });
    if (u === '/api/auth/password') { setTimeout(() => send(401, { ok: false, error: 'Incorrect password or code' }), mode.password); return; }
    send(404, { error: 'Not found' });
  });
});
await new Promise((r) => fake.listen(FAKE_PORT, '127.0.0.1', r));

// ─── The app ───
const OUT = join(tmpdir(), 'crundi-v2-around-out');
mkdirSync(OUT, { recursive: true });
const configDir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-around-'));
const openUrlFile = join(configDir, 'open-url.txt');
process.on('exit', () => { try { rmSync(configDir, { recursive: true, force: true }); } catch { /* gone */ } });
const log = createWriteStream(join(OUT, 'native-around.log'), { flags: 'a' });
let app = null, d = null, exited = false;
async function start(saved) {
  if (saved) writeFileSync(join(configDir, 'session.json'), JSON.stringify(saved));
  const env = { ...process.env, CRUNDI_TEST_PORT: String(PORT), CRUNDI_CONFIG_DIR: configDir, CRUNDI_OPEN_URL_FILE: openUrlFile };
  delete env.WAYLAND_DISPLAY;
  exited = false;
  app = spawn(BIN, [], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  app.stdout.pipe(log); app.stderr.pipe(log);
  app.on('exit', () => { exited = true; });
  d = await driver(PORT, () => !exited);
  // The web's pictures are 1440 x 900: the same window, so a pair lays over one another.
  await d.send({ cmd: 'resize', w: 1440, h: 900 });
}
async function stop() {
  try { app.kill(); } catch { /* gone */ }
  d?.close();
  await new Promise((r) => { if (exited) r(); else { app.once('exit', r); setTimeout(r, 3000); } });
}
const state = async () => (await d.send({ cmd: 'state' })).state || {};
const ui = (n, ...args) => d.send({ cmd: 'ui', name: n, args: args.map(String) });
const scr = (s) => s?.signin?.screen || {};
async function snap(name) {
  mkdirSync(SHOTS, { recursive: true });
  await ui('toasts-clear');
  await sleep(350);
  const r = await d.send({ cmd: 'snapshot', path: join(SHOTS, `${name}-native.png`) });
  if (!r?.ok) console.log(`(no snapshot ${name}: ${r?.error})`);
}
async function until(what, test, ms = 20000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) { last = await state(); try { if (test(last)) { ok(what, true); return last; } } catch { /* not yet */ } await sleep(100); }
  ok(what, false, JSON.stringify({ step: last?.signinStep, error: last?.signinError, screen: scr(last) }));
  return null;
}
/** A still screen draws nothing: no counter moves in 3 s. A focused field's
 *  caret blinks until the theme's rest, 10 s after the last key (AREAS.md):
 *  `rest` waits that out first. */
async function still(what, rest = false) {
  await sleep(rest ? 10500 : 400);
  const a = (await state()).renders || {};
  await sleep(3000);
  const b = (await state()).renders || {};
  const moved = Object.keys(b).filter((k) => b[k] !== a[k]);
  ok(`${what}: nothing is drawn in 3 s`, moved.length === 0, moved.map((k) => `${k} ${a[k]}→${b[k]}`).join(', '));
}

// ─── Start-up: a saved login whose server takes it and never answers ───
await start({ server: FAKE, refresh_token: 'saved-token', username: '', who: 'owner' });
let s = await until('start-up: the mark, no words at first', (s) => s.signinStep === 'Boot' && scr(s).view === 'boot' && scr(s).note === '', 3000);
s = await until('from 1.5 s: "Starting your workbench"', (s) => scr(s).note === 'Starting your workbench', 4000);
s = await until('from 6 s: "The server is taking a while to answer"', (s) => scr(s).note === 'The server is taking a while to answer', 6000);
await snap('boot-slow');
s = await until('from 12 s it stands still, with Try again', (s) => scr(s).view === 'stuck' && scr(s).title === 'The server did not answer', 8000);
await snap('boot-stuck');
await still('the start-up that stands still');
await ui('ar-press', 'try-again');
await until('Try again asks again: the start-up screen', (s) => scr(s).view === 'boot', 3000);
await stop();
held.splice(0).forEach((r) => { try { r.destroy(); } catch { /* gone */ } });

// ─── A server nothing answers on ───
await start({ server: DEAD, refresh_token: '', username: '', who: '' });
s = await until('out of reach: a screen of its own', (s) => scr(s).view === 'unreachable' && scr(s).title === 'Could not reach the server', 10000);
ok('what to do is under it, no raw network text', !/os error|refused|io:/i.test(JSON.stringify(scr(s))), scr(s));
await snap('unreachable');
await still('the unreachable screen');
await ui('ar-press', 'change-server');
await until('Change server: the server step', (s) => scr(s).view === 'server' && scr(s).title === 'Server', 3000);
await ui('ar-type', 'server', DEAD);
await ui('ar-press', 'srv-save');
await until('the server step says it under the address', (s) => scr(s).view === 'server' && scr(s).note === 'Could not reach the server. Check the connection and try again.', 10000);

// ─── Providers that are on (the fake server) ───
await ui('ar-type', 'server', FAKE);
await ui('ar-press', 'srv-save');
s = await until('the ways this server offers: Google, GitHub, the password', (s) => scr(s).view === 'signin' && JSON.stringify(scr(s).ways) === '["google","github","password"]', 10000);
await snap('signin');
await still('the sign-in screen', true);
await ui('ar-press', 'login-submit');
s = await until('nothing typed: each field says what it needs', (s) => JSON.stringify(scr(s).wrong) === JSON.stringify([{ field: 'password', text: 'Enter the password' }, { field: 'code', text: 'Enter the 6 digits your authenticator shows' }]), 3000);
await ui('ar-type', 'password', 'not-the-password');
await until('typing in a field takes its words away', (s) => scr(s).wrong.length === 1 && scr(s).wrong[0].field === 'code', 3000);
await ui('ar-type', 'code', '000000');
await ui('ar-press', 'login-submit');
await until('a slow answer: "The server is taking a while to answer" (6 s)', (s) => scr(s).say === 'The server is taking a while to answer' && scr(s).sayTone === 'info', 9000);
await snap('signin-slow');
await until('then what the server said, over the fields', (s) => scr(s).say === 'Incorrect password or code' && scr(s).sayTone === 'bad', 6000);
await snap('signin-wrong');
for (const [k, label] of [['google', 'Google'], ['github', 'GitHub']]) {
  try { rmSync(openUrlFile); } catch { /* none */ }
  await ui('ar-press', `oauth-btn-${k}`);
  await until(`${label}: "Finish signing in with ${label}", the code to compare`, (s) => scr(s).view === 'waiting' && scr(s).title === `Finish signing in with ${label}`, 8000);
  ok(`${label}: its page opened in the browser`, existsSync(openUrlFile) && readFileSync(openUrlFile, 'utf8') === `${FAKE}/provider/${k}`);
  if (k === 'google') { await snap('signin-waiting'); await still('waiting for a provider'); }
  await ui('ar-esc');
  await until(`${label}: Esc goes back to the ways in`, (s) => scr(s).view === 'signin', 3000);
}
await ui('ar-press', 'collab-login-link');
await until('"I was invited to a project": its own screen', (s) => scr(s).view === 'collab' && scr(s).title === 'Invited to a project', 3000);
await ui('ar-press', 'collab-login-submit');
await until('the collaborator\'s fields say what they need', (s) => scr(s).wrong.map((w) => w.text).join('|') === 'Enter the name you were given|Enter the passcode', 3000);
await ui('ar-esc');
await until('Esc: back to the normal sign-in', (s) => scr(s).view === 'signin', 3000);
await stop();

// ─── First run on the stub server: the restore's form, then a password ───
await start({ server: '', refresh_token: '', username: '', who: '' });
await until('no server yet: the server step', (s) => scr(s).view === 'server', 8000);
await ui('ar-type', 'server', SERVER);
await ui('ar-press', 'srv-save');
s = await until('a fresh server: "Set up a way to sign in"', (s) => scr(s).view === 'setup' && scr(s).title === 'Set up a way to sign in', 10000);
await snap('first-run');
const lr = await ui('login-restore');
ok('the restore opens from the first run', lr.ok, lr);
await until('"Restore from a backup": the storage form', (s) => scr(s).view === 'restore' && scr(s).title === 'Restore from a backup', 3000);
await snap('restore');
await stop();
await start();
await until('started again: the first run', (s) => scr(s).view === 'setup', 10000);
await ui('ar-type', 'setup-pw', 'short');
await ui('ar-press', 'setup-submit');
await until('a short password: "The password needs at least 12 characters"', (s) => scr(s).say === 'The password needs at least 12 characters', 3000);
const password = 'around-' + Math.random().toString(36).slice(2, 12);
await ui('ar-type', 'setup-pw', password);
await ui('ar-press', 'setup-submit');
s = await until('set: "Add this to your authenticator app", once', (s) => scr(s).view === 'enrol' && scr(s).title === 'Add this to your authenticator app' && s.signin?.enrolSecret, 10000);
const secret = s?.signin?.enrolSecret;
await snap('enrol');
await ui('ar-press', 'setup-saved');
await ui('finish-enrol');
await until('Continue: in the app', (s) => s.signedIn, 15000);
api.setToken((await api.http('POST', '/api/auth/password', { password, code: totpNow(secret) })).body?.token);

// ─── A password and its code ───
await ui('sign-out');
await until('signed out: the password and its code', (s) => !s.signedIn && scr(s).view === 'signin' && JSON.stringify(scr(s).ways) === '["password"]', 10000);
await ui('ar-type', 'password', password);
await ui('ar-type', 'code', '000000');
await ui('ar-press', 'login-submit');
await until('a wrong code: the server\'s words', (s) => scr(s).view === 'signin' && /Incorrect|Invalid|wrong/i.test(scr(s).say), 10000);
await sleep(31000 - (Date.now() % 30000));
await ui('ar-type', 'password', password);
await ui('ar-type', 'code', totpNow(secret));
await ui('ar-press', 'login-submit');
await until('the right ones: signed in', (s) => s.signedIn, 15000);

// ─── A collaborator ───
await ui('sign-out');
await until('signed out', (s) => !s.signedIn && scr(s).view === 'signin', 10000);
await ui('ar-press', 'collab-login-link');
await ui('ar-type', 'collab-name', 'nobody');
await ui('ar-type', 'collab-pass', 'wrong-passcode');
await ui('ar-press', 'collab-login-submit');
await until('a wrong passcode says so, and the passcode is cleared', (s) => /do not match/.test(scr(s).say), 10000);
await snap('collab-wrong');
await ui('ar-esc');

// ─── In the browser: the server's own page, approved by the owner ───
try { rmSync(openUrlFile); } catch { /* none */ }
// (The stub offers no provider button: the press is the one a provider's
// button makes on a server that signs apps in.)
await ui('ar-press', 'oauth-btn-google');
s = await until('in the browser: "Finish signing in in your browser", the code', (s) => scr(s).view === 'waiting' && scr(s).title === 'Finish signing in in your browser', 10000);
const page = existsSync(openUrlFile) ? readFileSync(openUrlFile, 'utf8') : '';
const id = (page.match(/[?&]app=([a-f0-9]{24})/) || [])[1];
ok('its page opened in the browser', !!id, page.replace(/app=.*/, 'app=…'));
if (id) {
  const yes = await api.http('POST', '/api/auth/app/approve', { id });
  ok('the owner allows it on the page', yes.body?.ok, yes.body);
  await until('allowed: signed in', (s) => s.signedIn, 20000);
}

// ─── A pairing link from a signed-in device ───
const p = await api.http('POST', '/api/pair/start', { origin: 'http://pair.example' });
ok('a pairing link from the owner\'s other device', p.body?.ok, p.body?.error);
await ui('sign-out');
await until('signed out', (s) => !s.signedIn && scr(s).view === 'signin', 10000);
await ui('ar-press', 'change-server');
await until('the server step', (s) => scr(s).view === 'server', 3000);
// The link names the address the other device used; here, the stub's.
await ui('ar-type', 'server', `${SERVER}/pair#${p.body?.code}`);
await ui('ar-press', 'srv-save');
await until('the pairing link signs this computer in', (s) => s.signedIn, 20000);

await stop();
fake.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
