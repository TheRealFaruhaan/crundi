#!/usr/bin/env node
// The native half of the shell's picture pairs (docs/build/redesign-8.md 11.2,
// rows 3 to 10): the client signed in to the shots front (test/tools/
// shots-server.mjs), in each state's scene, a picture of the window at its own
// size as screens/redesign-8/1/<name>-native.png (at 1024 × 700 also
// <name>-1024-native.png), the names web-shots.mjs gives the web half.
//
//   tools/pc-run.sh node test/tools/shots-server.mjs up 4790        (the front on 4792)
//   tools/pc-run.sh node test/tools/web-shots.mjs http://127.0.0.1:4792 1440x900 'top-*' …
//   CRUNDI_TEST_PORT=4491 NATIVE_BIN=.bin/debug/crundi-v2 \
//     tools/pc-run.sh dbus-run-session -- xvfb-run -a -s "-screen 0 1600x1000x24" node test/shell-shots.mjs http://127.0.0.1:4792 [name …]
//   tools/pc-run.sh node test/tools/shots-server.mjs down 4790
//
// The jump list's three are left out until its view is drawn (N's jump_list).
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, createWriteStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { totpNow } from '../../src/auth-password.js';
import { driver, sleep } from './lib.mjs';

const [FRONT, ...only] = process.argv.slice(2);
const PORT = Number(process.env.CRUNDI_TEST_PORT || 0), BIN = process.env.NATIVE_BIN;
if (!FRONT || !PORT || !BIN) { console.error('usage: CRUNDI_TEST_PORT=… NATIVE_BIN=… node test/shell-shots.mjs <front> [name …]'); process.exit(2); }
if (!process.env.DISPLAY || process.env.DISPLAY === ':0') { console.error('Run under xvfb-run.'); process.exit(2); }
// (What the seed made and how to sign in.)
const seed = (await (await fetch(`${FRONT}/__shots`)).json()).session;
const DIR = fileURLToPath(new URL('../screens/redesign-8/1/', import.meta.url));
mkdirSync(DIR, { recursive: true });

const configDir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-shots-'));
process.on('exit', () => { try { rmSync(configDir, { recursive: true, force: true }); } catch { /* gone */ } });
const log = createWriteStream(join(tmpdir(), 'crundi-v2-shell-shots.log'), { flags: 'a' });
const env = { ...process.env, CRUNDI_TEST_PORT: String(PORT), CRUNDI_CONFIG_DIR: configDir, CRUNDI_OPEN_URL_FILE: join(configDir, 'open-url.txt') };
delete env.WAYLAND_DISPLAY;
let exited = false;
const app = spawn(BIN, [], { env, stdio: ['ignore', 'pipe', 'pipe'] });
app.stdout.pipe(log); app.stderr.pipe(log);
app.on('exit', () => { exited = true; });
const d = await driver(PORT, () => !exited);
const state = async () => (await d.send({ cmd: 'state' })).state || {};
const ui = (n, ...args) => d.send({ cmd: 'ui', name: n, args });
const scene = (name) => fetch(`${FRONT}/__shots`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scene: name }) });
async function until(what, test, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const s = await state(); try { if (test(s)) return s; } catch { /* not yet */ } await sleep(150); }
  console.log(`(not seen: ${what})`);
  return null;
}
const press = async (words) => { const f = await ui('find', words); if (f?.ok) await d.send({ cmd: 'mouse', kind: 'click', x: f.x + f.w / 2, y: f.y + f.h / 2 }); return f?.ok; };
/** The window, at its own size, off the virtual display. */
async function picture(file) {
  await ui('toasts-clear');
  await sleep(400);
  const st = await state(), w = st.window;
  if (process.env.SHOTS_DEBUG) console.log(file, JSON.stringify({ fit: st.topFit, tg: st.tgBadge, conn: st.conn?.word }));
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', `${w.w}x${w.h}`, '-i', `${process.env.DISPLAY}+${w.x},${w.y}`, '-frames:v', '1', join(DIR, `${file}.png`)]);
  console.log(`ok    ${file}.png (${w.w}x${w.h})`);
}

await d.send({ cmd: 'resize', w: 1440, h: 900 });
// SHOTS_TAB: the body under the frame (round 2's tone_button panics in a chat's composer: until it is mended, a tab with no chat).
const TAB = process.env.SHOTS_TAB || 'workbench';
await ui('tab', TAB);
await ui('check-server', FRONT);
await until('the login step', (s) => s.signinStep === 'Login');
await ui('sign-in-password', FRONT, seed.password, totpNow(seed.secret));
await until('signed in', (s) => s.signedIn && s.online, 30000);
await ui('usage-clock', 'off');
await ui('select-project', 'harbour');
await until('Harbour open', (s) => s.project === 'harbour');
await ui('tab', TAB);
await sleep(1500);

// [name, scene, how, small]: `how` brings the state about, `undo` puts it back.
const STATES = [
  ['top-ahead', 'base', null, true],
  ['top-stale', 'stale', null, true],
  ['top-unavailable', 'no-usage', null, true],
  ['top-telegram-off', 'telegram-off', () => until('Telegram offline', (s) => s.tgBadge === 'Telegram offline'), true],
  ['top-waiting', 'waiting', null, true],
  ['top-chips', 'chips', null, true],
  ['conn-reconnecting', 'down', () => until('reconnecting', (s) => s.conn?.line === 'On', 20000), false],
  ['conn-back', 'down', async () => { await until('reconnecting', (s) => s.conn?.line === 'On', 20000); await scene('base'); await until('back', (s) => s.conn?.line === 'Back', 20000); }, false],
  ['conn-offline', 'down', async () => { await until('reconnecting', (s) => s.conn?.line === 'On', 20000); await ui('conn-offline', 'true'); await until('offline', (s) => s.conn?.word === 'Offline'); }, false, () => ui('conn-offline', 'false')],
  ['conn-popover', 'base', () => ui('conn-pop'), false, () => d.send({ cmd: 'key', text: 'Escape', mods: [] })],
  ['rail', 'base', () => press('Collapse panel'), false, () => press('Expand panel')],
  ['rail-names', 'base', null, true],
  ['project-menu-rail', 'base', () => ui('project-menu', 'atlas'), false, () => d.send({ cmd: 'key', text: 'Escape', mods: [] })],
  ['project-switcher', 'base', () => press('Switch project'), false, () => d.send({ cmd: 'key', text: 'Escape', mods: [] })],
  ['tabs-more', 'base', () => ui('tab-more'), true, () => d.send({ cmd: 'key', text: 'Escape', mods: [] })],
];

for (const [name, sc, how, small, undo] of STATES) {
  if (only.length && !only.some((o) => (o.endsWith('*') ? name.startsWith(o.slice(0, -1)) : o === name))) continue;
  for (const size of small ? [[1440, 900], [1024, 700]] : [[1440, 900]]) {
    await d.send({ cmd: 'resize', w: size[0], h: size[1] });
    await scene(sc);
    await sleep(1800);
    if (how) await how();
    await sleep(600);
    await picture(size[0] === 1440 ? `${name}-native` : `${name}-${size[0]}-native`);
    if (undo) { await undo(); await sleep(300); }
  }
  if (sc !== 'base') { await scene('base'); await until('connected again', (s) => s.online, 20000); }
}
await d.send({ cmd: 'resize', w: 1440, h: 900 });
await scene('base');
try { app.kill(); } catch { /* gone */ }
d.close();
process.exit(0);
