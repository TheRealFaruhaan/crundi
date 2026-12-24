// The native half of P1b's signed-in picture pairs (docs/build/redesign-8.md
// 10: things waiting on you, Add project, toasts, a new app version, too old
// for the server): the client signed in to the shots front (test/tools/
// shots-server.mjs), each state brought about in its scene, a picture of the
// window as screens/redesign-8/1/<name>-native.png, the names web-shots.mjs
// gives the web half.
//
//   tools/pc-run.sh node test/tools/shots-server.mjs up 4764        (the front on 4768)
//   tools/pc-run.sh node test/tools/web-shots.mjs http://127.0.0.1:4768 1440x900 waiting-open add-project … --out <dir>
//   CRUNDI_TEST_PORT=4761 NATIVE_BIN=… \
//     tools/pc-run.sh dbus-run-session -- xvfb-run -a -s "-screen 0 1600x1000x24" node test/around-shots.mjs http://127.0.0.1:4768 [name …]
//   tools/pc-run.sh node test/tools/shots-server.mjs down 4764
//
// SCREENS_DIR puts the pictures elsewhere (a scratch folder to compare first).
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, createWriteStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { totpNow } from '../../src/auth-password.js';
import { driver, sleep } from './lib.mjs';

const [FRONT, ...only] = process.argv.slice(2);
const PORT = Number(process.env.CRUNDI_TEST_PORT || 0), BIN = process.env.NATIVE_BIN;
if (!FRONT || !PORT || !BIN) { console.error('usage: CRUNDI_TEST_PORT=… NATIVE_BIN=… node test/around-shots.mjs <front> [name …]'); process.exit(2); }
if (!process.env.DISPLAY || process.env.DISPLAY === ':0') { console.error('Run under xvfb-run.'); process.exit(2); }
const seed = (await (await fetch(`${FRONT}/__shots`)).json()).session;
const SCREENS = process.env.SCREENS_DIR || fileURLToPath(new URL('../screens/', import.meta.url));
const DIR = join(SCREENS, 'redesign-8', '1');
mkdirSync(DIR, { recursive: true });

const configDir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-around-shots-'));
process.on('exit', () => { try { rmSync(configDir, { recursive: true, force: true }); } catch { /* gone */ } });
const log = createWriteStream(join(tmpdir(), 'crundi-v2-around-shots.log'), { flags: 'a' });
const env = { ...process.env, CRUNDI_TEST_PORT: String(PORT), CRUNDI_CONFIG_DIR: configDir, CRUNDI_OPEN_URL_FILE: join(configDir, 'open-url.txt') };
delete env.WAYLAND_DISPLAY;
let exited = false;
const app = spawn(BIN, [], { env, stdio: ['ignore', 'pipe', 'pipe'] });
app.stdout.pipe(log); app.stderr.pipe(log);
app.on('exit', () => { exited = true; });
const d = await driver(PORT, () => !exited);
const state = async () => (await d.send({ cmd: 'state' })).state || {};
const ui = (n, ...args) => d.send({ cmd: 'ui', name: n, args: args.map(String) });
const key = (text) => d.send({ cmd: 'key', text, mods: [] });
const esc = () => key('Escape');
const scene = (name) => fetch(`${FRONT}/__shots`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scene: name }) });
let missed = 0;
async function until(what, test, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const s = await state(); try { if (test(s)) return s; } catch { /* not yet */ } await sleep(150); }
  console.log(`(not seen: ${what})`);
  missed++;
  return null;
}
/** The window as drawn (the driver's snapshot: where X has it). */
async function picture(name, clear = true) {
  if (clear) await ui('toasts-clear');
  await sleep(400);
  const r = await d.send({ cmd: 'snapshot', path: join(DIR, `${name}-native.png`) });
  console.log(r?.ok ? `ok    ${name}-native.png` : `(no picture ${name}: ${r?.error})`);
}

await d.send({ cmd: 'resize', w: 1440, h: 900 });
await scene('base');
await ui('check-server', FRONT);
await until('the login step', (s) => s.signinStep === 'Login');
await ui('sign-in-password', FRONT, seed.password, totpNow(seed.secret));
await until('signed in', (s) => s.signedIn && s.online, 30000);
await ui('usage-clock', 'off');
await ui('select-project', 'harbour');
await until('Harbour open', (s) => s.project === 'harbour');
await ui('tab', 'workbench');
await sleep(1500);

const ex = (s) => s.areas?.ops?.extras || {};
// [name, scene, how, undo, keepToasts]
const STATES = [
  ['waiting-open', 'waiting', async () => { await until('things waiting', (s) => (ex(s).appr?.count || 0) > 0, 15000); await ui('extras-appr-toggle'); }, () => ui('extras-appr-toggle')],
  ['add-project', 'base', () => ui('extras-add-open'), esc],
  ['add-project-make', 'base', async () => {
    await ui('extras-add-open'); await sleep(400);
    await key('lagoon'); await key('Tab'); await key('/tmp/crundi-shots/lagoon'); await key('Return');
    await until('"Make this folder?"', (s) => s.dialog?.title === 'Make this folder?', 8000);
  }, async () => { await esc(); await sleep(300); await esc(); }],
  ['toast-info', 'base', () => ui('toast', 'info', 'Nothing new to show for this version.'), () => ui('toasts-clear'), true],
  ['toast-success', 'base', () => ui('toast', 'success', 'Project added'), () => ui('toasts-clear'), true],
  ['toast-error', 'base', () => ui('toast', 'error', 'Could not reach the server'), () => ui('toasts-clear'), true],
  // A new app version: the updater's states (updater.rs), in the strip between the tab bar and the page.
  ...[['new-version', { available: true, version: '1.23.1', channel: 'production' }],
    ['new-version-downloading', { available: true, downloading: true, percent: 42, version: '1.23.1', channel: 'production' }],
    ['new-version-ready', { available: true, downloaded: true, version: '1.23.1', channel: 'production' }],
    ['new-version-failed', { available: true, failed: 'sha512 checksum mismatch', version: '1.23.1', channel: 'production' }],
  ].map(([name, u]) => [name, 'base', async () => {
    await ui('notice-update', JSON.stringify({ packaged: true, ...u }));
    await until('the notice', (s) => !!s.notices?.update, 5000);
  }, () => ui('notice-update', '{}')]),
  // Too old for the server: every call refused (426), the cover over everything. Last: it stays.
  ['too-old', 'old', () => until('the cover', (s) => !!s.notices?.outdated, 20000), null],
  // The same with a packaged client's updater that found the version: Install update, Check for update.
  ['too-old-update', 'old', async () => {
    await until('the cover', (s) => !!s.notices?.outdated, 20000);
    await ui('notice-update', JSON.stringify({ packaged: true, checking: true }));
    await ui('notice-update', JSON.stringify({ packaged: true, available: true, version: '1.23.1', channel: 'production' }));
    await until('the update found', (s) => (s.notices?.outdated?.buttons || []).includes('install'), 5000);
  }, null],
];

for (const [name, sc, how, undo, keep] of STATES) {
  if (only.length && !only.some((o) => (o.endsWith('*') ? name.startsWith(o.slice(0, -1)) : o === name))) continue;
  await scene(sc);
  await sleep(1500);
  if (how) await how();
  await sleep(600);
  await picture(name, !keep);
  if (undo) { await undo(); await sleep(300); }
  if (sc !== 'base' && sc !== 'old') { await scene('base'); await until('connected again', (s) => s.online, 20000); }
}
await scene('base');
try { app.kill(); } catch { /* gone */ }
d.close();
process.exit(missed ? 1 : 0);
