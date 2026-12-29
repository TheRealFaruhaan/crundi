#!/usr/bin/env node
// The native half of the Kanban's picture pairs (docs/build/redesign-8.md
// 11.2; docs/build/redesign-8-cloud.md, Job S): the client signed in to the
// shots front (test/tools/shots-server.mjs), its Kanban in the state of the
// web's row of the same name in test/tools/shots-states-4a.mjs, a picture of
// the window as screens/redesign-8/cloud/S/<name>-native.png.
//
//   tools/pc-run.sh node test/tools/shots-server.mjs up 4784        (the front on 4785)
//   CRUNDI_TEST_PORT=4786 NATIVE_BIN=… dbus-run-session -- xvfb-run -a -s "-screen 0 1600x1000x24" node test/kanban-shots.mjs http://127.0.0.1:4785 [name …]
//   tools/pc-run.sh node test/tools/shots-server.mjs down 4784
//
// SHOTS_DIR: another folder to put them in.
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, createWriteStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { totpNow } from '../../src/auth-password.js';
import { driver, sleep } from './lib.mjs';
import { virtualOnly } from './virtual.mjs';
import { grabAt } from './tools/xwin.mjs';

const [FRONT, ...only] = process.argv.slice(2);
const PORT = Number(process.env.CRUNDI_TEST_PORT || 0), BIN = process.env.NATIVE_BIN;
if (!FRONT || !PORT || !BIN) { console.error('usage: CRUNDI_TEST_PORT=… NATIVE_BIN=… node test/kanban-shots.mjs <front> [name …]'); process.exit(2); }
virtualOnly();
// (What the seed made and how to sign in.)
const seed = (await (await fetch(`${FRONT}/__shots`)).json()).session;
const DIR = process.env.PAIRS_DIR || process.env.SHOTS_DIR || fileURLToPath(new URL('../screens/redesign-8/cloud/S/', import.meta.url));
mkdirSync(DIR, { recursive: true });

const configDir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-kanshots-'));
process.on('exit', () => { try { rmSync(configDir, { recursive: true, force: true }); } catch { /* gone */ } });
const log = createWriteStream(join(tmpdir(), 'crundi-v2-kanban-shots.log'), { flags: 'a' });
const env = { ...process.env, CRUNDI_TEST_PORT: String(PORT), CRUNDI_CONFIG_DIR: configDir, CRUNDI_OPEN_URL_FILE: join(configDir, 'open-url.txt') };
delete env.WAYLAND_DISPLAY;
let exited = false;
const app = spawn(BIN, [], { env, stdio: ['ignore', 'pipe', 'pipe'] });
app.stdout.pipe(log); app.stderr.pipe(log);
app.on('exit', () => { exited = true; });
const d = await driver(PORT, () => !exited);
const state = async () => (await d.send({ cmd: 'state' })).state || {};
const board = async () => (await state()).planningArea?.kanban || {};
const ui = (n, ...args) => d.send({ cmd: 'ui', name: n, args });
const key = (text, mods = []) => d.send({ cmd: 'key', text, mods });
const scene = (name) => fetch(`${FRONT}/__shots`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scene: name }) });
async function until(what, test, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const s = await state(); try { if (test(s)) return s; } catch { /* not yet */ } await sleep(150); }
  console.log(`(not seen: ${what})`);
  return null;
}
const at = async (x, y, kind = 'click') => { await d.send({ cmd: 'mouse', kind: 'move', x, y }); await sleep(120); if (kind !== 'move') await d.send({ cmd: 'mouse', kind, x, y }); await sleep(200); };
/** The window, at its own size, off the virtual display. */
async function picture(file) {
  await ui('toasts-clear');
  await sleep(400);
  const w = (await state()).window;
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', `${w.w}x${w.h}`, '-i', `${process.env.DISPLAY}+${grabAt(w)}`, '-frames:v', '1', join(DIR, `${file}.png`)]);
  console.log(`ok    ${file}.png (${w.w}x${w.h})`);
}

await d.send({ cmd: 'resize', w: 1440, h: 900 });
await ui('tab', 'kanban');
await ui('check-server', FRONT);
await until('the login step', (s) => s.signinStep === 'Login');
await ui('sign-in-password', FRONT, seed.password, totpNow(seed.secret));
await until('signed in', (s) => s.signedIn && s.online, 30000);
await ui('usage-clock', 'off');
await scene('4a');
await ui('select-project', 'orchard');
await until('Orchard open', (s) => s.project === 'orchard');
// (The rail and the bar name it once the project list is read.)
await until('the project list', (s) => (s.projects || []).includes('orchard'));

const RICH = 'Sell a crate of pears';
const cardOf = (b, title) => b.columns?.flatMap((c) => c.cards).find((c) => c.title === title);
/** A card's control: the card brought to life under the pointer, then the control's own box. */
async function control(title, name) {
  const b = await board(), c = cardOf(b, title);
  const box = () => board().then((k) => k.boxes.controls.find((x) => x.id === c.id && (typeof name === 'string' ? x.control === name : name.test(x.control))));
  const at0 = await box();
  if (!at0) { console.log(`(no control ${name} on ${title})`); return; }
  await at(at0.x + at0.w / 2, at0.y + at0.h / 2, 'move');
  const now = await box();
  await at(now.x + now.w / 2, now.y + now.h / 2);
  // Then the pointer leaves, as web-shots.mjs's press does: the card is not
  // hovered, and its "…" shows its open look (bg3 under it), not the hover's.
  const w = (await state()).window;
  await at((w?.w || 1440) - 2, (w?.h || 900) - 2, 'move');
}
const pick = async (id) => { await ui('menu-pick', id); await sleep(300); };
const act = (...a) => ui('kanban-act', ...a);
const escape = async () => { await key('Escape'); await sleep(200); };
const wide = (w) => async () => {
  const gw = (await state()).grid?.w || 1100;
  const lay = async (s) => { await ui('wb-layout', JSON.stringify({ root: { t: 'split', _id: 1, dir: 'row', sizes: [s, 100 - s], kids: [{ t: 'leaf', _id: 2, key: 'panel:kanban' }, { t: 'leaf', _id: 3, key: null }] }, next_id: 4 })); await sleep(1200); };
  let s = (100 * w) / (gw - 7);
  await lay(s);
  // The panel as wide inside as the web's (its head's width): the client's gaps and edges are taken off once, measured.
  const hw = (await state()).headProps?.['panel:kanban']?.rect?.w;
  if (hw && Math.abs(hw - w) >= 1) { s += (100 * (w - hw)) / (gw - 7); await lay(s); }
};

const chain = (...f) => async () => { for (const g of f) await g(); };
const reread = async () => { await ui('kanban-reload'); await sleep(1500); };
// [name, how, { small, scene, tab, undo, size }]: as shots-states-4a.mjs's rows.
const STATES = [
  ['kanban-board', null, { small: true }],
  ['kanban-card-menu', async () => { await control(RICH, 'menu'); await pick('move'); }],
  ['kanban-subtask-menu', () => control(RICH, /^more:/)],
  ['kanban-list', () => act('layout', '', 'list'), { small: true, undo: () => act('layout', '', 'board') }],
  ['kanban-trash', () => act('view-trash'), { undo: () => act('view-board') }],
  ['kanban-history', () => act('view-history'), { undo: () => act('view-board') }],
  ['kanban-edit', async () => { await control(RICH, 'menu'); await pick('edit'); }, { undo: () => ui('ask-answer', 'false') }],
  ['kanban-add', () => act('add-task'), { undo: () => ui('ask-answer', 'false') }],
  ['kanban-attachments', () => control(RICH, 'clip')],
  ['kanban-typing', async () => { await act('add-task-inline', '', 'todo'); await sleep(300); await ui('kanban-type-task', 'A bench by the pond'); }],
  ['kanban-panel-700', wide(700), { tab: 'workbench' }],
  ['kanban-panel-470', wide(470), { tab: 'workbench' }],
  ['kanban-panel-350', wide(350), { tab: 'workbench' }],
  // Phase 2, E (row 12): a factory run's line on its card three lines long (the card's line folds, not the board).
  // (The board read again in this scene: the client keeps the one it has.)
  ['kanban-run-long', reread, { scene: '4a-run-long' }],
  ['kanban-run-long-470', chain(reread, wide(470)), { tab: 'workbench', scene: '4a-run-long' }],
  // (Read first on a project not seen yet: a board on screen stays.)
  ['kanban-could-not-load', null, { scene: '4a-no-board', fresh: true }],
];

for (const [name, how, o = {}] of STATES) {
  if (only.length && !only.some((x) => (x.endsWith('*') ? name.startsWith(x.slice(0, -1)) : x === name))) continue;
  for (const size of o.small ? [[1440, 900], [1024, 700]] : [[1440, 900]]) {
    await d.send({ cmd: 'resize', w: size[0], h: size[1] });
    if (o.scene) await scene(o.scene);
    if (o.fresh) { await ui('sign-out'); await until('the sign-in', (s) => !s.signedIn); await ui('check-server', FRONT); await until('the login step', (s) => s.signinStep === 'Login'); await ui('sign-in-password', FRONT, seed.password, totpNow(seed.secret)); await until('signed in', (s) => s.signedIn, 30000); await ui('select-project', 'orchard'); }
    await ui('tab', o.tab || 'kanban');
    await until('the board', (s) => s.planningArea.kanban.state === (o.fresh ? 'error' : 'ok'));
    // (Nothing holds the keys, the pointer off the board.)
    await at(5, size[1] - 10);
    await sleep(600);
    if (how) await how();
    if (!/menu|attachments/.test(name)) await at(5, size[1] - 10, 'move');
    await sleep(700);
    await picture(size[0] === 1440 ? `${name}-native` : `${name}-${size[0]}-native`);
    await escape();
    if (o.undo) { await o.undo(); await sleep(400); }
  }
  if (o.scene) await scene('4a');
}
try { app.kill(); } catch { /* gone */ }
await scene('base');
d.close();
process.exit(0);
