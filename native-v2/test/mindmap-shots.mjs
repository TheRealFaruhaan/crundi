#!/usr/bin/env node
// The native half of the Mindmap tab's picture pairs (docs/build/
// redesign-8-cloud.md, Job Y): the client signed in to the shots front
// (test/tools/shots-server.mjs) with the tab in each state of the web's rows
// `mindmap*` (test/tools/shots-states-4b.mjs), a picture of the window as
// screens/redesign-8/cloud/Y/<name>-native.png (the row marked small also
// <name>-1024-native.png). Invented data only.
//
//   node native-v2/test/tools/shots-server.mjs up 4784        (it prints the front's address)
//   CRUNDI_TEST_PORT=4782 NATIVE_BIN=… VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/lvp_icd.json dbus-run-session -- \
//     xvfb-run -a -s "-screen 0 1600x1000x24" node native-v2/test/mindmap-shots.mjs http://127.0.0.1:<front> [name …]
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
if (!FRONT || !PORT || !BIN) { console.error('usage: CRUNDI_TEST_PORT=… NATIVE_BIN=… node test/mindmap-shots.mjs <front> [name …]'); process.exit(2); }
virtualOnly();
// (What the seed made and how to sign in.)
const seed = (await (await fetch(`${FRONT}/__shots`)).json()).session;
const DIR = process.env.PAIRS_DIR || fileURLToPath(new URL('../screens/redesign-8/cloud/Y/', import.meta.url));
mkdirSync(DIR, { recursive: true });

const configDir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-mapshots-'));
process.on('exit', () => { try { rmSync(configDir, { recursive: true, force: true }); } catch { /* gone */ } });
const log = createWriteStream(join(tmpdir(), 'crundi-v2-mindmap-shots.log'), { flags: 'a' });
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
async function picture(file, toasts) {
  if (!toasts) await ui('toasts-clear');
  await sleep(400);
  const st = await state(), w = st.window;
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', `${w.w}x${w.h}`, '-i', `${process.env.DISPLAY}+${grabAt(w)}`, '-frames:v', '1', join(DIR, `${file}.png`)]);
  console.log(`ok    ${file}.png (${w.w}x${w.h})`);
}

await d.send({ cmd: 'resize', w: 1440, h: 900 });
const TAB = 'mindmap';
await ui('tab', TAB);
await scene('4b-map');
await ui('check-server', FRONT);
await until('the login step', (s) => s.signinStep === 'Login');
await ui('sign-in-password', FRONT, seed.password, totpNow(seed.secret));
await until('signed in', (s) => s.signedIn && s.online, 30000);
await ui('usage-clock', 'off');
await ui('select-project', 'quay');
await until('Quay open', (s) => s.project === 'quay');
await ui('tab', TAB);
await sleep(1500);

// ─── The map's states ───
const M = (s) => s.planningArea?.mindmap || {};
const act = (n, ...args) => ui(`mindmap-${n}`, ...args.map(String));
const chain = (...steps) => async () => { for (const f of steps) await f(); };
const key = (text, mods = []) => d.send({ cmd: 'key', text, mods });
const esc = () => key('Escape');
const node = (s, text) => M(s).nodes.find((n) => n.kind === 'node' && n.text.startsWith(text));
const at = async (x, y, kind = 'click') => { await d.send({ cmd: 'mouse', kind: 'move', x, y }); await sleep(120); await d.send({ cmd: 'mouse', kind, x, y }); await sleep(200); };
/** An idea chosen: a press on it types in it, and Esc leaves it chosen. */
const idea = (text) => async () => { const b = node(await state(), text).box; await at(b.x + 40, b.y + 14); await until('typing in it', (s) => M(s).edit); await esc(); await sleep(300); };
const type = (words) => async () => { await key('Tab'); await until('a box', (s) => M(s).draft?.on); await key(words); await sleep(300); };
/** (By its beginning: the driver takes the whole words.) */
const details = (text) => async () => { await act('detail', node(await state(), text).text); await until('the details', (s) => M(s).detail); await sleep(600); };
const doing = (a) => async () => { await act('d-act', a); await sleep(700); };
const project = (p) => ui('select-project', p);
const wide = (w) => async () => {
  const gw = (await state()).grid?.w || 1380, s = (100 * w) / (gw - 7);
  await ui('wb-layout', JSON.stringify({ root: { t: 'split', _id: 1, dir: 'row', sizes: [s, 100 - s], kids: [{ t: 'leaf', _id: 2, key: 'panel:mindmap' }, { t: 'split', _id: 3, dir: 'col', sizes: [62, 38], kids: [{ t: 'leaf', _id: 4, key: `live:${seed.chat}` }, { t: 'leaf', _id: 5, key: `term:${seed.terminal}` }] }] }, next_id: 6 }));
  await sleep(1500);
};
/** The projects' menu, by its button (it has no words when narrow). */
const projects = async () => { await press('All projects') || await press('projects'); await until('the menu', (s) => s.planningArea?.menu); await sleep(300); };

// [name, how, { small, scene, project, tab, state }]: as shots-states-4b.mjs's rows.
const HARBOUR = { project: 'harbour' }, PLAIN = { scene: '4b-plain' };
const STATES = [
  ['mindmap', null, { small: true }],
  ['mindmap-chosen', idea('Lines'), { fresh: true }],
  ['mindmap-typing', chain(idea('Lines'), type('Chafe guards'))],
  ['mindmap-deleting', chain(idea('Lines'), () => key('\u007f'))],
  ['mindmap-details', details('Lines')],
  ['mindmap-details-edit', chain(details('Lines'), doing('edit'))],
  ['mindmap-delete', chain(details('Lines'), doing('delete')), { undo: () => ui('dialog-answer', 'false', '') }],
  ['mindmap-move', chain(details('Thimbles'), doing('move')), { undo: () => act('m-act', 'cancel') }],
  ['mindmap-link', chain(details('Ask the harbour master'), doing('link'), () => until('the board', (s) => M(s).link?.rows.length)), { undo: () => act('l-act', 'cancel') }],
  ['mindmap-found', async () => { await at(170, 107); await key('berth'); await sleep(700); }, { undo: () => act('search', '') }],
  ['mindmap-projects', projects, { ...PLAIN, fresh: true }],
  ['mindmap-hidden', async () => { await act('act', 'project', 'harbour'); await act('act', 'finished'); }, { ...PLAIN, undo: () => act('act', 'show-all') }],
  ['mindmap-help', () => act('act', 'help'), { undo: () => act('h-act', 'close') }],
  ['mindmap-panel-600', wide(600), { ...PLAIN, project: 'harbour', tab: 'workbench' }],
  ['mindmap-panel-420', wide(420), { ...PLAIN, project: 'harbour', tab: 'workbench' }],
  ['mindmap-empty', null, { ...HARBOUR, scene: '4b-map-empty', state: 'empty', fresh: true }],
  // (A map that is on show stays, and its zoom too: these are read first in a
  // new sign-in.)
  ['mindmap-could-not-load', null, { ...HARBOUR, scene: '4b-map-gone', state: 'failed', fresh: true }],
  // (Last: what was refused is sent again at the next sign-in.)
  ['mindmap-not-saved', chain(idea('Lines'), type('Chafe guards'), () => key('Return')), { scene: '4b-map-refused', toasts: true, fresh: true }],
];

for (const [name, how, o = {}] of STATES) {
  if (only.length && !only.some((x) => (x.endsWith('*') ? name.startsWith(x.slice(0, -1)) : x === name))) continue;
  for (const size of o.small ? [[1440, 900], [1024, 700]] : [[1440, 900]]) {
    await d.send({ cmd: 'resize', w: size[0], h: size[1] });
    await scene(o.scene || '4b-map');
    if (o.fresh || size[0] !== 1440) {
      await ui('sign-out'); await until('the sign-in', (s) => !s.signedIn);
      await ui('check-server', FRONT); await until('the login step', (s) => s.signinStep === 'Login');
      await ui('sign-in-password', FRONT, seed.password, totpNow(seed.secret)); await until('signed in', (s) => s.signedIn, 30000);
    }
    await project(o.project || 'quay');
    await ui('tab', 'workbench');
    await until('connected', (s) => s.online, 20000);
    await ui('tab', o.tab || TAB);
    await act('reload');
    if (!o.tab) await until('the map', (s) => M(s).state === (o.state || 'ok'));
    await sleep(900);
    // (The pointer off the map.)
    await d.send({ cmd: 'mouse', kind: 'move', x: 5, y: size[1] - 5 });
    if (how) await how();
    await d.send({ cmd: 'mouse', kind: 'move', x: 5, y: size[1] - 5 });
    await sleep(900);
    await picture(size[0] === 1440 ? `${name}-native` : `${name}-${size[0]}-native`, o.toasts);
    if (o.undo) await o.undo();
    await sleep(200);
    if (M(await state()).detail) { await act('d-act', 'close'); await sleep(300); await ui('dialog-answer', 'true', ''); }
    await esc(); await sleep(200); await esc();
  }
}
await d.send({ cmd: 'resize', w: 1440, h: 900 });
await scene('base');
try { app.kill(); } catch { /* gone */ }
d.close();
process.exit(0);
