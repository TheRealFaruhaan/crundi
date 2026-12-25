#!/usr/bin/env node
// The native half of the factory editor's picture pairs (docs/build/redesign-8-4a.md
// 15.2): the client signed in to the shots front (test/tools/shots-server.mjs), the
// editor in each state of test/tools/shots-states-4a.mjs's rows of the same name, a
// picture of the window as screens/redesign-8/cloud/AB/<name>-native.png.
//
//   node native-v2/test/tools/shots-server.mjs up 4784
//   NATIVE_BIN=… CRUNDI_TEST_PORT=4793 dbus-run-session -- xvfb-run -a -s "-screen 0 1600x1000x24" \
//     node native-v2/test/editor-shots.mjs /tmp/crundi-devtest-4784/session.json [name …]
import { spawn, execFileSync } from 'node:child_process';
import { createWriteStream, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { totpNow } from '../../src/auth-password.js';
import { driver, sleep } from './lib.mjs';
import { virtualOnly } from './virtual.mjs';
import { grabAt } from './tools/xwin.mjs';

const [SESSION, ...only] = process.argv.slice(2);
const PORT = Number(process.env.CRUNDI_TEST_PORT || 0), BIN = process.env.NATIVE_BIN;
if (!SESSION || !PORT || !BIN) { console.error('usage: CRUNDI_TEST_PORT=… NATIVE_BIN=… node test/editor-shots.mjs <session.json> [name …]'); process.exit(2); }
virtualOnly();
const seed = JSON.parse(readFileSync(SESSION, 'utf8')), FRONT = seed.front;
const DIR = process.env.PAIRS_DIR || process.env.SHOTS_DIR || fileURLToPath(new URL('../screens/redesign-8/cloud/AB/', import.meta.url));
mkdirSync(DIR, { recursive: true });

const configDir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-edshots-'));
process.on('exit', () => { try { rmSync(configDir, { recursive: true, force: true }); } catch { /* gone */ } });
const log = createWriteStream(join(tmpdir(), 'crundi-v2-editor-shots.log'));
const env = { ...process.env, CRUNDI_TEST_PORT: String(PORT), CRUNDI_CONFIG_DIR: configDir, CRUNDI_OPEN_URL_FILE: join(configDir, 'open-url.txt') };
delete env.WAYLAND_DISPLAY;
let app, d, exited;
/** A client of its own, signed in with the front in that scene (what the server can do is asked once, at the sign-in). */
async function open(name) {
  exited = false;
  const me = app = spawn(BIN, [], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  me.stdout.pipe(log, { end: false }); me.stderr.pipe(log, { end: false });
  me.on('exit', () => { if (me === app) exited = true; });
  d = await driver(PORT, () => !exited);
  await d.send({ cmd: 'resize', w: 1440, h: 900 });
  await ui('tab', 'factories');
  await scene(name);
  await ui('check-server', FRONT);
  await until('the login step', (s) => s.signinStep === 'Login');
  await ui('sign-in-password', FRONT, seed.password, totpNow(seed.secret));
  await until('signed in', (s) => s.signedIn && s.online, 30000);
  await ui('usage-clock', 'off');
  await ui('select-project', 'orchard');
  await until('Orchard open', (s) => s.project === 'orchard');
  await ui('tab', 'factories');
  await sleep(800);
}
async function close() {
  const gone = new Promise((r) => app.once('exit', r));
  app.kill(); d.close();
  await gone;
  rmSync(configDir, { recursive: true, force: true }); mkdirSync(configDir, { recursive: true });
}
const state = async () => (await d.send({ cmd: 'state' })).state || {};
const ui = (n, ...args) => d.send({ cmd: 'ui', name: n, args });
const act = (...a) => ui('factories-act', ...a);
const scene = (name) => fetch(`${FRONT}/__shots`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scene: name }) }).then((r) => r.json());
async function until(what, test, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end && !exited) { const s = await state(); try { if (test(s)) return s; } catch { /* not yet */ } await sleep(100); }
  console.log(`(not seen: ${what})`);
  return null;
}
const E = (s) => s.planningArea?.factories?.editor;
const mouse = (kind, x, y) => d.send({ cmd: 'mouse', kind, x, y });
const press = async (words) => { const f = await ui('find', words); if (f?.ok) await mouse('click', f.x + f.w / 2, f.y + f.h / 2); else console.log(`(not found: ${words})`); await sleep(400); };
/** The window, at its own size, off the virtual display. */
async function picture(file) {
  await ui('toasts-clear');
  await sleep(500);
  const w = (await state()).window;
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', `${w.w}x${w.h}`, '-i', `${process.env.DISPLAY}+${grabAt(w)}`, '-frames:v', '1', join(DIR, `${file}.png`)]);
  console.log(`ok    ${file}.png (${w.w}x${w.h})`);
}

const SITE = 'f_shots_site', CATALOGUE = 'f_shots_catalogue', UNFINISHED = 'f_shots_unfinished';
const person = (id) => async () => { await act('e-person', id); await sleep(300); };
const step = (id) => async () => { await ui('factories-node-click', 'e', id); await sleep(300); };
const then = (...fns) => async () => { for (const f of fns) await f(); };
/** The side panel, scrolled to its end. */
const down = async () => { const w = (await state()).window; await d.send({ cmd: 'mouse', kind: 'wheel', x: w.w - 190, y: w.h - 200, dy: -5000 }); await sleep(400); };
const at = async (id, port = '') => ui('factories-node-at', id, port);
/** (The driver's pointer cannot hold a line: X's own does.) */
const dragFinish = async () => {
  const w = (await state()).window, a = await at('looklead', 'finish'), b = await at('dir');
  const go = (...l) => execFileSync('xdotool', l.map(String));
  const to = (p, by = 0) => go('mousemove', Math.round(w.x + p.x + by), Math.round(w.y + p.y));
  to(a, -30); await sleep(100); to(a); await sleep(200); go('mousedown', 1);
  for (const by of [-200, -100, -40, 0]) { to(b, by); await sleep(120); }
  await sleep(300);
};

// [name, factory, how, { small, scene, after }]: as shots-states-4a.mjs's rows.
const STATES = [
  ['editor', SITE, null, { small: true }],
  ['editor-closed', SITE, async () => { await act('e-fold-all', 'close'); await sleep(500); await act('cv-fit', 'e'); await sleep(500); }, { after: () => act('e-fold-all', 'open') }],
  ['editor-manager', SITE, then(person('shoplead'), down)],
  ['editor-finish', SITE, then(person('shoplead'), down, () => press('Shop tester, then'))],
  ['editor-models', SITE, then(person('phonedev'), () => press('Fable'))],
  ['editor-decision', CATALOGUE, step('which')],
  ['editor-settings', CATALOGUE, down],
  ['editor-issues', UNFINISHED, async () => { await act('e-tab', 'issues'); await sleep(300); }],
  ['editor-drag-finish', SITE, dragFinish, { after: async () => { execFileSync('xdotool', ['mousemove_relative', '--', '0', '-60', 'mouseup', '1']); await sleep(200); } }],
  ['editor-dry-run', CATALOGUE, async () => {
    await act('e-tab', 'dry'); await act('e-dry-start');
    const s = await until('the Dry run', (x) => E(x).dry.on);
    await act('e-dry-handoff', E(s).dry.tokens[0].id, '');
    await until('one step on', (x) => E(x).dry.handoffs === 1);
  }],
  ['editor-changed', CATALOGUE, async () => { await step('proof')(); await ui('factories-edit', 'ed', 'label', 'The proof '); await until('Changed elsewhere', (s) => E(s).save === 'conflict'); }, { scene: '4a-changed' }],
  ['editor-old-server', SITE, person('shoplead'), { scene: '4a-old' }],
];

let now = '';
for (const [name, id, how, o = {}] of STATES) {
  if (only.length && !only.some((x) => (x.endsWith('*') ? name.startsWith(x.slice(0, -1)) : x === name))) continue;
  const want = o.scene || '4a';
  if (want !== now) { if (now) await close(); await open(want); now = want; }
  for (const size of o.small ? [[1440, 900], [1024, 700]] : [[1440, 900]]) {
    await d.send({ cmd: 'resize', w: size[0], h: size[1] });
    await act('edit', id);
    await until(`${name}: the factory`, (s) => E(s)?.state === 'ok' && E(s).id === id);
    await mouse('move', 5, size[1] - 5);
    await sleep(900);
    if (how) await how();
    await picture(size[0] === 1440 ? `${name}-native` : `${name}-${size[0]}-native`);
    await d.send({ cmd: 'key', text: 'Escape', mods: [] });
    if (o.after) await o.after();
    // Whatever was changed for the picture is let go.
    if (E(await state())?.save !== 'saved') { await act('e-reload'); await until('read again', (s) => E(s).save === 'saved', 4000); }
    await act('e-back');
    await until('the list again', (s) => !s.planningArea.factories.sub, 4000);
  }
}
await scene('4a');
if (now) await close();
process.exit(0);
