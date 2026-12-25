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
// On the Workbench tab (SHOTS_TAB for another). The jump list opens on Ctrl K
// and its words are typed, as a person's.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, createWriteStream, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { totpNow } from '../../src/auth-password.js';
import { driver, sleep } from './lib.mjs';
import { readPng } from './png.mjs';
import { picture as pngOf } from './tools/shots-kit.mjs';
import { virtualOnly } from './virtual.mjs';

const [FRONT, ...only] = process.argv.slice(2);
const PORT = Number(process.env.CRUNDI_TEST_PORT || 0), BIN = process.env.NATIVE_BIN;
if (!FRONT || !PORT || !BIN) { console.error('usage: CRUNDI_TEST_PORT=… NATIVE_BIN=… node test/shell-shots.mjs <front> [name …]'); process.exit(2); }
virtualOnly();
// (What the seed made and how to sign in.)
const seed = (await (await fetch(`${FRONT}/__shots`)).json()).session;
const DIR = process.env.PAIRS_DIR || fileURLToPath(new URL('../screens/redesign-8/1/', import.meta.url));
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
  // The driver's snapshot: the window where X has it (GPUI's origin is 2 px left of it under Xvfb, which put a
  // strip of the root at the left of every picture and cut the window's right edge).
  const r = await d.send({ cmd: 'snapshot', path: join(DIR, `${file}.png`) });
  if (!r?.ok) throw new Error(`snapshot ${file}: ${r?.error || 'no answer'}`);
  // The web's picture is the window's size: a window the virtual screen cuts (too small a screen, or the window off
  // its corner) is no pair. (Run under a screen bigger than the window: -screen 0 1600x1000x24.)
  const got = readPng(join(DIR, `${file}.png`));
  if (got.w !== w.w || got.h !== w.h) throw new Error(`snapshot ${file}: ${got.w}x${got.h}, the window is ${w.w}x${w.h} (a bigger virtual screen)`);
  console.log(`ok    ${file}.png (${w.w}x${w.h})`);
  // SHOTS_IDLE: what the state redraws over 2 s once it is drawn (nothing, for a still screen).
  if (process.env.SHOTS_IDLE) {
    const a = (await state()).renders || {}; await sleep(2000); const b = (await state()).renders || {};
    const moved = Object.keys(b).filter((k) => b[k] !== (a[k] ?? 0)).map((k) => `${k} +${b[k] - (a[k] ?? 0)}`);
    console.log(`idle  ${file}: ${moved.length ? moved.join(', ') : 'still'}`);
  }
}

/** Ctrl K, then the words, key by key. */
async function jump(words) {
  await d.send({ cmd: 'key', text: 'k', mods: ['ctrl'] });
  await until('the jump list open', (s) => s.jump?.open, 3000);
  for (const c of words) await d.send({ cmd: 'key', text: c, mods: [] });
  if (words) await until(`"${words}" in the jump list`, (s) => s.jump?.query === words, 3000);
}

/** The meters pressed, as a person's (the driver's usage-open if they are not found), then the range and its answer. */
async function usage(range) {
  const label = (await state()).meters?.label;
  if (!label || !(await press(label))) await ui('usage-open');
  await until('the usage history open', (s) => s.usageHistory?.open);
  // The pointer off the meters (their tooltip) and off the dialog.
  await d.send({ cmd: 'mouse', kind: 'move', x: 1430, y: 890 });
  await ui('usage-range', range);
  await until(`the ${range} drawn, the spend in`, (s) => s.usageHistory?.range === range && s.usageHistory.load !== 'loading' && s.usageHistory.account != null, 8000);
  await sleep(1200);
}

await d.send({ cmd: 'resize', w: 1440, h: 900 });
// SHOTS_TAB: the body under the frame (the Workbench, as the web's).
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
// The Workbench as the web's row has it: shots-kit.mjs's LAYOUT (the chat 44 to the column's 50, the terminal over Git),
// or the chat and the terminal halves (`row('chat', 'term')`: the top bar's, the connection's and the rail's rows).
const BARE = /^(top-|conn-(reconnecting|back|offline)$|rail$)/;
let laid = null;
async function lay(name) {
  const bare = BARE.test(name);
  if (TAB !== 'workbench' || laid === bare) return;
  const leaf = (_id, key) => ({ t: 'leaf', _id, key }), chat = leaf(1, `live:${seed.chat}`), term = leaf(2, `term:${seed.terminal}`);
  const root = bare ? { t: 'split', _id: 5, dir: 'row', sizes: [50, 50], kids: [chat, term] }
    : { t: 'split', _id: 5, dir: 'row', sizes: [4400 / 94, 5000 / 94], kids: [chat, { t: 'split', _id: 4, dir: 'col', sizes: [50, 50], kids: [term, leaf(3, 'panel:git')] }] };
  await ui('wb-layout', JSON.stringify({ root, next_id: 6 }));
  laid = bare;
  await sleep(1000);
}
await sleep(1500);

// [name, scene, how, small]: `how` brings the state about, `undo` puts it back.
const STATES = [
  ['top-ahead', 'base', null, true],
  ['top-stale', 'stale', null, true],
  ['top-unavailable', 'no-usage', null, true],
  ['top-waiting', 'waiting', null, true],
  ['top-chips', 'chips', null, true],
  ['conn-reconnecting', 'down', () => until('reconnecting', (s) => s.conn?.line === 'On', 20000), false],
  ['conn-back', 'down', async () => { await until('reconnecting', (s) => s.conn?.line === 'On', 20000); await scene('base'); await until('back', (s) => s.conn?.line === 'Back', 20000); }, false],
  ['conn-offline', 'down', async () => { await until('reconnecting', (s) => s.conn?.line === 'On', 20000); await ui('conn-offline', 'true'); await until('offline', (s) => s.conn?.word === 'Offline'); }, false, () => ui('conn-offline', 'false')],
  ['conn-popover', 'base', () => ui('conn-pop'), false, () => d.send({ cmd: 'key', text: 'Escape', mods: [] })],
  ['rail', 'base', () => ui('rail-names', 'false'), false],
  ['rail-names', 'base', () => ui('rail-names', 'true'), true, () => ui('rail-names', 'false')],
  ['project-menu-rail', 'base', () => ui('project-menu', 'atlas'), false, () => d.send({ cmd: 'key', text: 'Escape', mods: [] })],
  ['project-switcher', 'base', () => press('Switch project'), false, () => d.send({ cmd: 'key', text: 'Escape', mods: [] })],
  ['tabs-more', 'base', () => ui('tab-more'), true, () => d.send({ cmd: 'key', text: 'Escape', mods: [] })],
  ['jump-empty', 'base', () => jump(''), false, () => d.send({ cmd: 'key', text: 'Escape', mods: [] })],
  ['jump-results', 'base', () => jump('an'), false, () => d.send({ cmd: 'key', text: 'Escape', mods: [] })],
  ['jump-none', 'base', () => jump('foo'), false, () => d.send({ cmd: 'key', text: 'Escape', mods: [] })],
  // Icon…: Harbour's letters, Atlas's found picture, a 640 by 400 picture to crop, and the switcher where the server can't.
  ['icon-letters', 'base', async () => { await ui('icon-open', 'harbour'); await until('Icon… open', (s) => s.iconDlg?.step === 'now'); }, false, () => ui('icon-close')],
  ['icon-found', 'base', async () => { await ui('icon-open', 'atlas'); await until('Icon… open', (s) => s.iconDlg?.step === 'now'); }, false, () => ui('icon-close')],
  ['icon-crop', 'base', async () => {
    const f = join(configDir, 'harbour.png'); writeFileSync(f, pngOf(640, 400));
    await ui('icon-open', 'harbour'); await until('Icon… open', (s) => s.iconDlg?.step === 'now');
    await ui('pick-next', f); await ui('icon-pick'); await until('the crop', (s) => s.iconDlg?.step === 'crop');
  }, false, () => ui('icon-close')],
  ['icon-unsupported', 'no-own-icon', async () => { await ui('caps-refresh'); await sleep(800); await press('Switch project'); }, false, async () => { await d.send({ cmd: 'key', text: 'Escape', mods: [] }); await scene('base'); await ui('caps-refresh'); await sleep(800); }],
  // The usage history: the meters pressed, a range chosen, its lines drawn in (16).
  ['usage-day', 'base', () => usage('day'), false, () => ui('usage-close')],
  ['usage-week', 'base', () => usage('week'), false, () => ui('usage-close')],
  // Never a sample, as the web page loaded afresh in this scene has (a client that had one keeps it as the last known).
  ['usage-unavailable', 'no-usage', async () => {
    await ui('usage-forget'); await ui('usage-refresh');
    await until('never a sample', (s) => s.usageHistory?.meters?.state === 'failed' || (s.meters?.unavailable && s.meters.unavailable !== 'no sample yet'));
    await ui('usage-clock', 'on'); await ui('usage-clock', 'off');
    await usage('week');
  }, false, () => ui('usage-close')],
  // What's new over everything, its first step's page painted (the web's opens by itself in this scene).
  ['whats-new', 'whatsnew', async () => { await ui('extras-wn-auto'); await until('What\'s new\'s page painted', (s) => s.areas?.ops?.extras?.wn?.page?.painted === true, 30000); await sleep(2500); }, false, () => ui('extras-wn-close')],
  // (Last: the client asks the bot's state again only on a sign-in, so it would stay in the pictures after it.)
  ['top-telegram-off', 'telegram-off', () => until('Telegram offline', (s) => s.tgBadge === 'Telegram offline'), true],
];

for (const [name, sc, how, small, undo] of STATES) {
  if (only.length && !only.some((o) => (o.endsWith('*') ? name.startsWith(o.slice(0, -1)) : o === name))) continue;
  for (const size of small ? [[1440, 900], [1024, 700]] : [[1440, 900]]) {
    await d.send({ cmd: 'resize', w: size[0], h: size[1] });
    await lay(name);
    await scene(sc);
    // The panels and the usage as the scene has them (the web page is loaded afresh for each state).
    await ui('panels-refresh');
    await ui('usage-refresh');
    // (The clock held keeps the meters still; let it go once, for the answer.)
    await sleep(500); await ui('usage-clock', 'on'); await ui('usage-clock', 'off');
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
