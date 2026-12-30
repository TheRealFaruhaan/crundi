// The Reviewer's own cases for F36 (next-2.md D), beside kid-restart.mjs: with
// kid mode on and the saved login refused, the kid screen steps aside for the
// sign-in page. What else can be reached there: Ctrl K, the tray's picks, a
// panel window, Cru; the server switched from the sign-in page to another
// server (where kid mode is off) and back; the states right after the
// sign-in, sampled every 20 ms.
//
//   native-v2/tools/stub-server.sh 4480 ; native-v2/tools/stub-server.sh 4482   (two fresh servers)
//   CRUNDI_TEST_SERVER=http://localhost:4480 CRUNDI_TEST_SERVER_B=http://localhost:4482 CRUNDI_TEST_PORT=4481 \
//     NATIVE_BIN=… native-v2/tools/pc-run.sh dbus-run-session -- node native-v2/test/kid-signin-probe.mjs
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, existsSync, createWriteStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.SCREENS_DIR ||= mkdtempSync(join(tmpdir(), 'crundi-v2-kid-signin-shots-'));
const t = await import('./lib.mjs');
const { totpNow } = await import('../../src/auth-password.js');
const PIN = '2468';
const B = process.env.CRUNDI_TEST_SERVER_B;
const T = await t.begin('kid-signin-probe');

async function launch(page, before = null) {
  try { T.d.close(); } catch { /* gone */ }
  if (T.app.exitCode === null && T.app.signalCode === null) { const gone = new Promise((r) => T.app.once('exit', r)); T.app.kill('SIGKILL'); await gone; }
  if (before) before();
  const env = t.onXvfb({ ...process.env, CRUNDI_CONFIG_DIR: T.configDir, CRUNDI_OPEN_URL_FILE: join(T.configDir, 'open-url.txt'), CRUNDI_CEF_CACHE: T.cef, CRUNDI_TEST_PAGE_ID: page });
  delete env.WAYLAND_DISPLAY;
  const app = spawn(process.env.NATIVE_BIN, [], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  const log = createWriteStream(join(T.OUT, 'native-kid-signin.log'), { flags: 'a' });
  app.stdout.pipe(log); app.stderr.pipe(log);
  let exited = false;
  app.on('exit', () => { exited = true; });
  const d = await t.driver(Number(process.env.CRUNDI_TEST_PORT), () => !exited);
  Object.assign(T, { app, d, alive: () => !exited, state: async () => (await d.send({ cmd: 'state' })).state || {}, ui: (n, ...args) => d.send({ cmd: 'ui', name: n, args }) });
}
const kid = (s) => s?.areas?.desktop?.kid || {};
const locked = (s) => s?.areas?.desktop?.windowLocked === true;
const cruOpen = (s) => s?.areas?.desktop?.cru?.open === true;
const jumpOpen = (s) => /"jump":\{[^}]*"open":true/.test(JSON.stringify(s));
async function until(what, test, ms = 20000) {
  const stop = Date.now() + ms; let last;
  while (Date.now() < stop) { last = await T.state(); try { if (test(last)) { t.check(what, true); return last; } } catch { /* not yet */ } await t.sleep(150); }
  t.check(what, false, { signedIn: last?.signedIn, step: last?.signinStep, kid: kid(last), locked: locked(last) });
  return null;
}
const savedLogin = join(T.configDir, 'session.json');
const setSaved = (token) => { const v = JSON.parse(readFileSync(savedLogin, 'utf8')); v.refresh_token = token; writeFileSync(savedLogin, JSON.stringify(v)); };
const codes = {};
async function code(secret) { let c = totpNow(secret); while (c === codes[secret]) { await t.sleep(1000); c = totpNow(secret); } codes[secret] = c; return c; }
const kidFile = () => existsSync(join(T.configDir, 'kid-device'));
const server = async () => (await T.api.http('GET', '/api/voice/kid')).body || {};

t.check('a PIN set', (await T.api.http('POST', '/api/voice/kid/pin', { pin: PIN })).body?.ok !== false);
await T.ui('desktop:kid-start', 'tray');
await until('kid mode from the tray', (s) => kid(s).on && locked(s), 10000);
await launch('pg-probe-refused', () => setSaved('refused-' + Math.random().toString(36).slice(2)));
let s = await until('the saved login refused: the sign-in page, the kid screen aside', (s) => !s.signedIn && s.signinStep === 'Login' && kid(s).signin === true, 15000);

// ─── What can be reached on the sign-in page ───
await T.d.send({ cmd: 'key', text: 'k', mods: ['ctrl'] }); await t.sleep(500);
s = await T.state();
t.check('Ctrl K there: no jump list', !jumpOpen(s) && !s.signedIn, { jump: jumpOpen(s) });
for (const pick of ['lock-full', 'lock-visible', 'kid', 'stop', 'quit']) {
  await T.ui('desktop:tray-pick', pick); await t.sleep(700);
  s = T.alive() ? await T.state() : null;
  t.check(`the tray's "${pick}" there: held (still running, not locked by the PC lock, kid aside, sign-in page)`, !!s && !s.signedIn && kid(s).signin === true && !s.areas?.desktop?.lock?.on, s ? { step: s.signinStep, kid: kid(s), pclock: s.areas?.desktop?.lock?.on } : 'exited');
}
await T.ui('desktop:browser'); await t.sleep(800);
s = await T.state();
t.check('a panel window (the browser) there: none', (s.windows || []).length <= 1, (s.windows || []).length);
await T.ui('desktop:cru'); await t.sleep(500);
s = await T.state();
t.check('Cru there: closed', !cruOpen(s));
t.check('…kid mode still on for all else, the file kept', kid(s).on && kidFile());

// ─── The server switched from the sign-in page: B, where kid mode is off ───
if (B) {
  const b = t.client(B);
  const pw = 'probe-b-' + Math.random().toString(36).slice(2, 10);
  const setup = await b.http('POST', '/api/auth/setup', { method: 'password', password: pw });
  b.setToken(setup.body?.token, setup.body?.refreshToken);
  await b.http('POST', '/api/projects', { alias: 'other', name: 'Other', path: `/tmp/crundi-devtest-${new URL(B).port}/proj`, create: true });
  await T.ui('sign-in-password', B, pw, await code(setup.body.totpSecret));
  const samples = [];
  const stop = Date.now() + 15000;
  while (Date.now() < stop) { const x = await T.state(); samples.push({ at: Date.now(), signedIn: !!x.signedIn, online: !!x.online, kid: !!kid(x).on, signin: !!kid(x).signin, locked: locked(x), file: kidFile() }); await t.sleep(100); }
  const last = samples.at(-1);
  console.log('   signed in on B:', JSON.stringify(samples.filter((x, i) => i === 0 || JSON.stringify({ ...x, at: 0 }) !== JSON.stringify({ ...samples[i - 1], at: 0 })).map((x) => ({ ...x, at: x.at - samples[0].at }))));
  console.log(`   on B: kid ${last.kid}, locked ${last.locked}, kid-device file ${last.file}; server A says on=${(await server()).on}`);
  // Back to A (its own password): is the kid screen back?
  await T.d.send({ cmd: 'sign-out' }); await t.sleep(1500);
  await T.ui('sign-in-password', T.SERVER, T.password, await code(T.secret));
  s = await until('…back on A, signed in', (x) => x.signedIn && x.online, 20000);
  await t.sleep(2500);
  s = await T.state();
  console.log(`   back on A: kid ${!!kid(s).on}, locked ${locked(s)}, file ${kidFile()}; server A says on=${(await server()).on}, screen ${JSON.stringify((await server()).screen)}`);
  t.check('…back on A where kid mode is still on: the kid screen up and locked again', kid(s).on && locked(s), { kid: kid(s), locked: locked(s), file: kidFile(), a: await server() });
}

// ─── Sign-in states every 20 ms (kid mode on, the login refused again) ───
await launch('pg-probe-frames', () => setSaved('refused-' + Math.random().toString(36).slice(2)));
s = await until('refused again: the sign-in page', (x) => !x.signedIn && x.signinStep === 'Login', 15000);
if ((await server()).on) {
  await T.ui('sign-in-password', T.SERVER, T.password, await code(T.secret));
  const samples = []; const stop = Date.now() + 8000;
  while (Date.now() < stop) { const x = await T.state(); samples.push({ signedIn: !!x.signedIn, kid: !!kid(x).on, signin: !!kid(x).signin, locked: locked(x), cru: cruOpen(x) }); await t.sleep(20); }
  const bad = samples.filter((x) => x.signedIn && !(x.kid && x.locked && x.cru && !x.signin));
  t.check(`signed in: every one of ${samples.filter((x) => x.signedIn).length} states sampled at 20 ms has the kid screen up and locked`, samples.some((x) => x.signedIn) && bad.length === 0, bad.slice(0, 3));
} else console.log('(skipped: kid mode is off on A by now)');

try { T.d.close(); } catch { /* gone */ }
if (T.app.exitCode === null) { const gone = new Promise((r) => T.app.once('exit', r)); T.app.kill(); await Promise.race([gone, t.sleep(3000)]); }
const { passed, failed } = t.counts();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
