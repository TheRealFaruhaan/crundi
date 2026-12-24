#!/usr/bin/env node
// The native half of the Notes screens' picture pairs (docs/build/
// redesign-8-cloud.md, job X): the client signed in to the shots front
// (test/tools/shots-server.mjs) with Notes in each state of the web's rows
// `notes*` (test/tools/shots-states-4b.mjs), a picture of the window as
// screens/redesign-8/cloud/X/<name>-native.png (the row marked small also
// <name>-1024-native.png). Invented data only.
//
//   node native-v2/test/tools/shots-server.mjs up 4784        (it prints the front's address)
//   CRUNDI_TEST_PORT=4782 NATIVE_BIN=… VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/lvp_icd.json dbus-run-session -- \
//     xvfb-run -a -s "-screen 0 1600x1000x24" node native-v2/test/notes-shots.mjs http://127.0.0.1:<front> [name …]
//   node native-v2/test/tools/shots-server.mjs down 4784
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
if (!FRONT || !PORT || !BIN) { console.error('usage: CRUNDI_TEST_PORT=… NATIVE_BIN=… node test/notes-shots.mjs <front> [name …]'); process.exit(2); }
virtualOnly();
// (What the seed made and how to sign in.)
const seed = (await (await fetch(`${FRONT}/__shots`)).json()).session;
const DIR = process.env.PAIRS_DIR || fileURLToPath(new URL('../screens/redesign-8/cloud/X/', import.meta.url));
mkdirSync(DIR, { recursive: true });

const configDir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-noteshots-'));
process.on('exit', () => { try { rmSync(configDir, { recursive: true, force: true }); } catch { /* gone */ } });
const log = createWriteStream(join(tmpdir(), 'crundi-v2-notes-shots.log'), { flags: 'a' });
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
  if (process.env.SHOTS_DEBUG) console.log(JSON.stringify(N(await state())).slice(0, 900));
  console.log(`(not seen: ${what})`);
  return null;
}
/** The window, at its own size, off the virtual display. */
async function picture(file) {
  await ui('toasts-clear');
  await sleep(400);
  const st = await state(), w = st.window;
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', `${w.w}x${w.h}`, '-i', `${process.env.DISPLAY}+${grabAt(w)}`, '-frames:v', '1', join(DIR, `${file}.png`)]);
  console.log(`ok    ${file}.png (${w.w}x${w.h})`);
}

const act = (n, ...args) => ui(`planning:notes-${n}`, ...args.map(String));
const key = (text, ...mods) => d.send({ cmd: 'key', text, mods });
const mouse = (kind, x, y, extra = {}) => d.send({ cmd: 'mouse', kind, x, y, ...extra });
const N = (s) => (s.areas?.planning ?? s.planningArea)?.notes || {};
const at = (s, k = '') => N(s).places?.find((p) => p.key === k) || {};

await d.send({ cmd: 'resize', w: 1440, h: 900 });
await ui('tab', 'notes');
await scene('4b-plain');
await ui('check-server', FRONT);
await until('the login step', (s) => s.signinStep === 'Login');
await ui('sign-in-password', FRONT, seed.password, totpNow(seed.secret));
await until('signed in', (s) => s.signedIn && s.online, 30000);
await ui('usage-clock', 'off');
await sleep(1000);

/** The tab with nothing chosen in it, a project's pages as they are now. */
async function tab(project) {
  if ((await state()).project !== project) await ui('select-project', project);
  await until(`${project} open`, (s) => s.project === project);
  await ui('tab', 'notes');
  await act('view', 'pages');
  await act('reload');
  await until('the list', (s) => N(s).tab?.project && !N(s).tab.listErr && N(s).tab.listMsg !== 'Loading pages');
  await sleep(500);
}
const page = async (title, k = '') => {
  const list = (s) => (k ? at(s, k).items : N(s).tab.items) || [];
  const s = await until(`"${title}" in the list`, (s) => list(s).some((i) => i.title === title));
  await act('pick', k, list(s).find((i) => i.title === title).id);
  const o = await until(`"${title}" open`, (s) => at(s, k).mode === 'editor' && at(s, k).title === title && at(s, k).boxes.length);
  await sleep(300);
  // (Another state left it scrolled: to its start.)
  const b = at(o, k).pageBox;
  for (let i = 0; i < 12; i++) await mouse('wheel', b.x + b.w / 2, b.y + b.h / 2, { dy: 400 });
  await sleep(300);
};
/** The caret at the end of the block that says `text`, by a press on it. */
const caret = async (text) => {
  const s = await state(), p = at(s), b = p.blocks.find((x) => x.src.includes(text)), box = p.boxes.find((x) => x.id === b.id);
  await mouse('click', p.pageBox.x + p.pageBox.w / 2 + 300, box.y + box.h / 2);
  await until('the caret there', (s) => at(s).edit?.on && at(s).edit.id === b.id);
  await key('End');
  await sleep(150);
  return { box, page: p.pageBox };
};
const press = async (words) => { const f = await ui('find', words); if (f?.ok) await mouse('click', f.x + f.w / 2, f.y + f.h / 2); else console.log(`(not found: ${words})`); };
/** Notes `px` wide in the workbench, a chat over a terminal beside it. */
async function panel(px) {
  await ui('select-project', 'harbour');
  await until('Harbour open', (s) => s.project === 'harbour');
  await ui('tab', 'workbench');
  await sleep(800);
  const gw = (await state()).grid?.w || 1360, one = (100 * px) / (gw - 7);
  await ui('wb-layout', JSON.stringify({ root: { t: 'split', _id: 1, dir: 'row', sizes: [one, 100 - one], kids: [{ t: 'leaf', _id: 2, key: PANE },
    { t: 'split', _id: 3, dir: 'col', sizes: [62, 38], kids: [{ t: 'leaf', _id: 4, key: `live:${seed.chat}` }, { t: 'leaf', _id: 5, key: `term:${seed.terminal}` }] }] }, next_id: 6 }));
  await until('the panel', (s) => at(s, PANE).items?.length);
  await sleep(1500);
}
const PANE = 'panel:notes:1', ESC = () => key('Escape');

// [name, project, how, scene, small, undo]
const STATES = [
  ['notes', 'harbour', () => page('Release plan'), '4b-plain', true],
  ['notes-blocks', 'quay', () => page('Moorings')],
  ['notes-blocks-lower', 'quay', async () => { await page('Moorings'); const p = at(await state()).pageBox; for (let i = 0; i < 8; i++) { await mouse('wheel', p.x + p.w / 2, p.y + p.h / 2, { dy: -240 }); await sleep(60); } }],
  ['notes-chosen', 'quay', async () => { await page('Moorings'); await caret('Before the first frost'); for (let i = 0; i < 3; i++) await key('Down', 'shift'); }],
  ['notes-format', 'quay', async () => { await page('Moorings'); const { box, page: b } = await caret('Who lies'); await mouse('dblclick', b.x + b.w / 2 - 173, box.y + box.h / 2); }],
  ['notes-more', 'quay', async () => { await page('Moorings'); await press('More for this page'); await until('the menu', (s) => s.shellMenu); }],
  ['notes-trash', 'quay', () => act('view', 'trash')],
  ['notes-nothing', 'quay', async () => { await mouse('click', 150, 107); await key('barnacle'); await until('nothing found', (s) => /barnacle/.test(N(s).tab.listMsg)); }, '4b-plain', false, () => act('view', 'pages')],
  ['notes-block-menu', 'quay', async () => { await page('Moorings'); await act('grip', '', '1'); }],
  ['notes-row-menu', 'quay', async () => { await page('Moorings'); await press('More for Moorings'); await until('the menu', (s) => s.shellMenu); }],
  ['notes-slash', 'quay', async () => { await page('Harbour fees'); await caret('Up to 12'); await key('Return'); await key('Return'); await key('/'); await until('the menu', (s) => N(s).float === 'slash'); }, '4b-plain', false, async () => { await ESC(); await key('Backspace'); await key('Backspace'); await sleep(1500); }],
  ['notes-empty', 'atlas', null],
  ['notes-not-saved', 'quay', async () => { await page('Harbour fees'); await caret('Paid by the week'); await key(' Half in January.'); await until('refused', (s) => at(s).refused); }, '4b-notes-refused', false, async () => { for (let i = 0; i < 17; i++) await key('Backspace'); await scene('4b-plain'); now = '4b-plain'; await act('save-again', ''); await sleep(1500); }],
  ['notes-panel', null, () => panel(860)],
  ['notes-panel-page', null, async () => { await panel(860); await page('Release plan', PANE); }],
];

let now = '4b-plain';
for (const [name, project, how, sc = '4b-plain', small, undo] of STATES) {
  if (only.length && !only.some((o) => (o.endsWith('*') ? name.startsWith(o.slice(0, -1)) : o === name))) continue;
  if (sc !== now) { await scene(sc); now = sc; await sleep(600); }
  for (const size of small ? [[1440, 900], [1024, 700]] : [[1440, 900]]) {
    await d.send({ cmd: 'resize', w: size[0], h: size[1] });
    await sleep(400);
    if (project) await tab(project);
    if (how) await how();
    // (The pointer off the page, but where it holds something open.)
    if (!/more|menu|format/.test(name)) await mouse('move', 5, size[1] - 5);
    await sleep(900);
    await picture(size[0] === 1440 ? `${name}-native` : `${name}-${size[0]}-native`);
    await ESC(); await sleep(200);
    if (undo) await undo();
  }
}
await d.send({ cmd: 'resize', w: 1440, h: 900 });
await scene('base');
try { app.kill(); } catch { /* gone */ }
d.close();
process.exit(0);
