// Kid mode survives the PC client being killed and started again (F16,
// next-2.md D): the kid screen comes up locked before anything can be
// used, though the new run has a new page id and the server still names
// the old one; also with the server restarted in between, and with the
// server down while the client starts. And the decision for a PC that never
// comes back: the parent ends kid mode from another device ("End kid mode"
// on the card, POST /api/voice/kid/end), and the PC, when it does come back,
// lets go. And a server that answers but takes no login (F36: the saved one
// refused, kid mode on or ended meanwhile; none saved): the kid screen steps
// aside for the sign-in page, nothing else to be used there, and after the
// sign-in it is up and locked before anything else, or gone if it ended.
//
// Against a fresh dev server of this tree (the server's part of D):
//   native-v2/tools/test-server.sh 4780 --bare
//   CRUNDI_TEST_SERVER=http://localhost:4780 CRUNDI_TEST_PORT=4781 NATIVE_BIN=$PWD/native-v2/.bin/debug/crundi-v2 \
//     native-v2/tools/pc-run.sh dbus-run-session -- xvfb-run -a -s "-screen 0 1440x900x24" node native-v2/test/kid-restart.mjs
// It stops and starts that server itself (the same data), and leaves it running.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, existsSync, createWriteStream } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';

// Pictures of begin() go to a folder of the run's own, not into screens/ (lib.mjs reads it as it loads).
process.env.SCREENS_DIR ||= mkdtempSync(join(tmpdir(), 'crundi-v2-kid-restart-shots-'));
const t = await import('./lib.mjs');
const PIN = '2468';
const SERVER = process.env.CRUNDI_TEST_SERVER;
const SPORT = new URL(SERVER).port;
const D = `/tmp/crundi-devtest-${SPORT}`;

// The server stopped and started again with its data (as test-server.sh starts it).
async function serverDown() {
  const pid = Number(readFileSync(join(D, 'server.pid'), 'utf8'));
  try { process.kill(pid, 'SIGTERM'); } catch { /* gone */ }
  for (let i = 0; i < 50; i++) { try { process.kill(pid, 0); } catch { return; } await t.sleep(200); }
  try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ }
}
async function serverUp() {
  const env = { ...process.env, XDG_CONFIG_HOME: `${D}/config`, DATA_DIR: `${D}/data`, DOTENV_PATH: `${D}/config/crundi/.env`, CRUNDI_DEV: '1', DEV_WEB_PORT: SPORT, HOMEPOOL_DISABLE: '1', FACTORY_WORKTREES_DIR: `${D}/worktrees` };
  for (const k of Object.keys(env)) if (/^(CRUNDI_TEST_|CLAUDE_CODE_)/.test(k) || ['TELEGRAM_BOT_TOKEN', 'ALLOWED_USERNAME', 'PROJECTS_DIR', 'CRUNDI_CONFIG_DIR'].includes(k)) delete env[k];
  const root = new URL('../../', import.meta.url).pathname;
  const p = spawn('node', ['src/index.js', '--dev'], { cwd: root, env, detached: true, stdio: ['ignore', 'ignore', 'ignore'] });
  p.unref();
  writeFileSync(join(D, 'server.pid'), String(p.pid));
  let up = false;
  for (let i = 0; i < 120 && !up; i++) { try { up = (await fetch(`${SERVER}/api/auth/methods`)).ok; } catch { /* not yet */ } if (!up) await t.sleep(250); }
  if (!up) throw new Error('the server did not come back');
  // This test's own calls: a fresh access token from its refresh token (access tokens live in the server's memory).
  const r = await T.api.http('POST', '/api/auth/refresh', { refreshToken: refresh });
  if (r.body?.token) { T.api.setToken(r.body.token); refresh = r.body.refreshToken || refresh; } else console.log('(the test\'s own sign-in after the restart failed)', r.status, r.body);
}
let refresh = '';

const T = await t.begin('kid-restart');
refresh = T.session.refreshToken;

/** The client killed (if it runs) and started again on the same config folder, as a person's restart:
 *  its state read from the driver's first answer on, nothing waited for (test/desktop/drawer.mjs relaunch waits for the sign-in). */
async function launch(page, before = null) {
  try { T.d.close(); } catch { /* gone */ }
  if (T.app.exitCode === null && T.app.signalCode === null) { const gone = new Promise((r) => T.app.once('exit', r)); T.app.kill('SIGKILL'); await gone; }
  if (before) before();
  const env = t.onXvfb({ ...process.env, CRUNDI_TEST_PORT: process.env.CRUNDI_TEST_PORT, CRUNDI_CONFIG_DIR: T.configDir, CRUNDI_OPEN_URL_FILE: join(T.configDir, 'open-url.txt'), CRUNDI_CEF_CACHE: T.cef, CRUNDI_TEST_PAGE_ID: page });
  delete env.WAYLAND_DISPLAY;
  const app = spawn(process.env.NATIVE_BIN, [], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  const log = createWriteStream(join(T.OUT, 'native-kid-restart.log'), { flags: 'a' });
  app.stdout.pipe(log); app.stderr.pipe(log);
  let exited = false;
  app.on('exit', () => { exited = true; });
  const d = await t.driver(Number(process.env.CRUNDI_TEST_PORT), () => !exited);
  Object.assign(T, { app, d, state: async () => (await d.send({ cmd: 'state' })).state || {}, ui: (n, ...args) => d.send({ cmd: 'ui', name: n, args }) });
}
async function until(what, test, ms = 20000) {
  const stop = Date.now() + ms;
  let last;
  while (Date.now() < stop) { last = await T.state(); try { if (test(last)) { t.check(what, true); return last; } } catch { /* not yet */ } await t.sleep(150); }
  t.check(what, false, { signedIn: last?.signedIn, online: last?.online, signinStep: last?.signinStep, kid: last?.areas?.desktop?.kid, locked: last?.areas?.desktop?.windowLocked });
  return null;
}
const kid = (s) => s?.areas?.desktop?.kid || {};
const locked = (s) => s?.areas?.desktop?.windowLocked === true;
const server = async () => (await T.api.http('GET', '/api/voice/kid')).body || {};
t.check('a PIN set', (await T.api.http('POST', '/api/voice/kid/pin', { pin: PIN })).body?.ok !== false);

/** Started again with a page id of its own (as a new run makes): every state from its driver's first answer until
 *  it has been signed in a while; the kid screen must be up and the window locked in each that could be used. */
async function startAgain(page) {
  const samples = [];
  await launch(page);
  const end = Date.now() + 30000;
  let signedAt = 0;
  while (Date.now() < end) {
    let s = null;
    try { s = await T.state(); } catch { break; }
    samples.push({ at: Date.now(), signedIn: !!s.signedIn, online: !!s.online, kid: !!kid(s).on, locked: locked(s), page: s.page });
    if (s.signedIn && s.online && !signedAt) signedAt = Date.now();
    if (signedAt && Date.now() - signedAt > 3000) break;
    await t.sleep(50);
  }
  return samples;
}
const usable = (x) => x.signedIn;
const heldAll = (samples) => samples.filter(usable).every((x) => x.kid && x.locked);
const firstKid = (samples) => samples.findIndex((x) => x.kid && x.locked);
const firstUsable = (samples) => samples.findIndex(usable);
const brief = (samples) => samples.filter((x, i) => i === 0 || JSON.stringify({ ...x, at: 0 }) !== JSON.stringify({ ...samples[i - 1], at: 0 })).map((x) => ({ ...x, at: x.at - samples[0].at }));

// 1. From the tray: the kid screen here, the server names this run's page.
const page1 = (await T.state()).page;
await T.ui('desktop:kid-start', 'tray');
let s = await until('kid mode from the tray: the kid screen up, the window locked', (s) => kid(s).on && locked(s), 10000);
let k = await server();
t.check('…the server names this run\'s page', k.on && k.screen?.page === page1 && k.screen?.kind === 'pc', k.screen);
t.check('…and this PC by its name (&device= on /ws, F20)', k.screen?.device === hostname(), { screen: k.screen, host: hostname() });

// 2. Killed, started again (a new run: a new page id).
let samples = await startAgain('pg-run-two');
console.log('   from the driver\'s first answer:', JSON.stringify(brief(samples)));
let last = samples.at(-1) || {};
t.check('killed and started again: the kid screen up and the window locked before anything can be used', samples.length > 0 && firstKid(samples) >= 0 && (firstUsable(samples) < 0 || firstKid(samples) <= firstUsable(samples)) && heldAll(samples), brief(samples));
t.check('…signed in, it stays up and locked (the server still names the old page)', last.signedIn && last.kid && last.locked && (await server()).screen?.page === page1, { last, screen: (await server()).screen });

// 3. Killed, the server restarted in between, started again.
await serverDown();
await serverUp();
samples = await startAgain('pg-run-three');
console.log('   from the driver\'s first answer:', JSON.stringify(brief(samples)));
last = samples.at(-1) || {};
t.check('the server restarted in between: up and locked before anything can be used', samples.length > 0 && firstKid(samples) >= 0 && (firstUsable(samples) < 0 || firstKid(samples) <= firstUsable(samples)) && heldAll(samples), brief(samples));
t.check('…signed in again, it stays up and locked', last.signedIn && last.kid && last.locked, last);

// 4. Killed while the server is down, started while it is still down: up and locked with no server to ask.
await serverDown();
await launch('pg-run-four');
s = await until('started with the server down: the kid screen up and locked', (s) => kid(s).on && locked(s) && !s.signedIn, 8000);
await serverUp();
s = await until('…the server back, signed in: still up and locked', (s) => s.signedIn && s.online && kid(s).on && locked(s), 30000);

// 5. The PIN lets it out, here and on the server.
await T.ui('desktop:kid-pin');
for (const key of [...PIN, 'OK']) await T.ui('desktop:kid-key', key);
s = await until('the PIN: out, the window let go', (s) => !kid(s).on && !locked(s), 12000);
t.check('…kid mode off on the server', (await server()).on === false);

// ─── F36: the server answers and takes no login ───
const { totpNow } = await import('../../src/auth-password.js');
const savedLogin = join(T.configDir, 'session.json');
const setSaved = (token) => { const v = JSON.parse(readFileSync(savedLogin, 'utf8')); v.refresh_token = token; writeFileSync(savedLogin, JSON.stringify(v)); };
let lastCode = '';
/** A code of its own (the server takes a code once): the next 30 s window when the last one is still current. */
async function code() { let c = totpNow(T.secret); while (c === lastCode) { await t.sleep(1000); c = totpNow(T.secret); } lastCode = c; return c; }
const cruOpen = (s) => s?.areas?.desktop?.cru?.open === true;
/** The sign-in page alone: not signed in, the kid screen aside (kid mode on for all else), the window free, Cru closed, no panel window. */
async function signInPageAlone(what) {
  const s = await until(what, (s) => !s.signedIn && s.signinStep === 'Login' && kid(s).signin === true && !cruOpen(s) && !locked(s), 15000);
  if (!s) return;
  await T.ui('desktop:cru');
  await t.sleep(600);
  const after = await T.state();
  t.check('…nothing else there: Cru stays closed, no panel window, kid mode still on for the rest, the file kept', !cruOpen(after) && (after.windows || []).length <= 1 && kid(after).on && existsSync(join(T.configDir, 'kid-device')), { cru: after.areas?.desktop?.cru?.open, windows: (after.windows || []).length, kid: kid(after) });
}
/** Signed in on the sign-in page: every state from then on, until online a while. */
async function signInWatching() {
  await T.ui('sign-in-password', SERVER, T.password, await code());
  const samples = [];
  const stop = Date.now() + 30000;
  let at = 0;
  while (Date.now() < stop) {
    const s = await T.state();
    samples.push({ at: Date.now(), signedIn: !!s.signedIn, online: !!s.online, kid: !!kid(s).on, signin: !!kid(s).signin, cru: cruOpen(s), locked: locked(s) });
    if (s.signedIn && s.online && !at) at = Date.now();
    if (at && Date.now() - at > 3000) break;
    await t.sleep(50);
  }
  return samples;
}
const pinOut = async (what) => {
  await T.ui('desktop:kid-pin');
  for (const key of [...PIN, 'OK']) await T.ui('desktop:kid-key', key);
  await until(what, (s) => !kid(s).on && !locked(s), 12000);
};

// F36a: the saved login refused (signed out elsewhere), kid mode still on.
await T.ui('desktop:kid-start', 'tray');
await until('F36a: kid mode from the tray', (s) => kid(s).on && locked(s), 10000);
await launch('pg-run-refused', () => setSaved('refused-' + Math.random().toString(36).slice(2)));
await signInPageAlone('F36a: the saved login refused: the kid screen steps aside for the sign-in page');
samples = await signInWatching();
console.log('   from the sign-in:', JSON.stringify(brief(samples)));
t.check('F36a: …signed in, kid mode still on: up and locked before anything else', samples.some((x) => x.signedIn) && samples.filter((x) => x.signedIn).every((x) => x.kid && x.cru && x.locked && !x.signin), brief(samples));
await pinOut('F36a: …the PIN lets it out');

// F36b: the saved login refused, kid mode ended meanwhile (the parent, from another device).
await T.ui('desktop:kid-start', 'tray');
await until('F36b: kid mode from the tray', (s) => kid(s).on && locked(s), 10000);
await launch('pg-run-ended', () => setSaved('refused-' + Math.random().toString(36).slice(2)));
await signInPageAlone('F36b: the saved login refused: the sign-in page');
t.check('F36b: …the parent ends kid mode meanwhile', (await T.api.http('POST', '/api/voice/kid/end', {})).status < 300 && (await server()).on === false);
samples = await signInWatching();
last = samples.at(-1) || {};
t.check('F36b: …signed in: the workbench, no kid screen, the window free', last.signedIn && last.online && !last.kid && !last.locked && !last.cru, brief(samples));
t.check('F36b: …and the kid-device file gone', !existsSync(join(T.configDir, 'kid-device')));

// F36c: no saved login at all (its server kept), kid mode on.
await T.ui('desktop:kid-start', 'tray');
await until('F36c: kid mode from the tray', (s) => kid(s).on && locked(s), 10000);
await launch('pg-run-none', () => setSaved(''));
await signInPageAlone('F36c: no saved login: the kid screen steps aside for the sign-in page');
samples = await signInWatching();
console.log('   from the sign-in:', JSON.stringify(brief(samples)));
t.check('F36c: …signed in, kid mode still on: up and locked before anything else', samples.some((x) => x.signedIn) && samples.filter((x) => x.signedIn).every((x) => x.kid && x.cru && x.locked && !x.signin), brief(samples));
await pinOut('F36c: …the PIN lets it out');

// 6. The PC that never comes back: the parent ends it from another device; the PC, back at last, lets go.
await T.ui('desktop:kid-start', 'tray');
await until('kid mode again from the tray', (s) => kid(s).on && locked(s), 10000);
try { T.d.close(); } catch { /* gone */ }
await new Promise((r) => { T.app.once('exit', r); T.app.kill('SIGKILL'); });
const end = await T.api.http('POST', '/api/voice/kid/end', {});
t.check('the PC gone, the parent ends kid mode from another device ("End kid mode")', end.status < 300 && (await server()).on === false, end.body);
await launch('pg-run-five');
s = await until('…the PC back: no kid screen, the window free', (s) => s.signedIn && s.online && !kid(s).on && !locked(s), 30000);
t.check('…and it is no longer the kid device', !existsSync(join(T.configDir, 'kid-device')));

// The server's API token, after its restarts (an access token lives in its memory only).
try { T.d.close(); } catch { /* gone */ }
if (T.app.exitCode === null) { const gone = new Promise((r) => T.app.once('exit', r)); T.app.kill(); await Promise.race([gone, t.sleep(3000)]); }
const { passed, failed } = t.counts();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
