#!/usr/bin/env node
// The native half of the Schedule tab's picture pairs (docs/build/
// redesign-8-cloud.md, job Z): the client signed in to the shots front
// (test/tools/shots-server.mjs) with the tab in each state of the web's rows
// `schedule*` (test/tools/shots-states-4b.mjs), a picture of the window as
// screens/redesign-8/cloud/Z/<name>-native.png (the row marked small also
// <name>-1024-native.png). Invented data only.
//
//   node native-v2/test/tools/shots-server.mjs up 4784        (it prints the front's address)
//   CRUNDI_TEST_PORT=4782 NATIVE_BIN=… VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/lvp_icd.json dbus-run-session -- \
//     xvfb-run -a -s "-screen 0 1600x1000x24" node native-v2/test/schedule-shots.mjs http://127.0.0.1:<front> [name …]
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
if (!FRONT || !PORT || !BIN) { console.error('usage: CRUNDI_TEST_PORT=… NATIVE_BIN=… node test/schedule-shots.mjs <front> [name …]'); process.exit(2); }
virtualOnly();
// (What the seed made and how to sign in.)
const seed = (await (await fetch(`${FRONT}/__shots`)).json()).session;
const DIR = process.env.PAIRS_DIR || fileURLToPath(new URL('../screens/redesign-8/cloud/Z/', import.meta.url));
mkdirSync(DIR, { recursive: true });

const configDir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-schedshots-'));
process.on('exit', () => { try { rmSync(configDir, { recursive: true, force: true }); } catch { /* gone */ } });
const log = createWriteStream(join(tmpdir(), 'crundi-v2-schedule-shots.log'), { flags: 'a' });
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
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', `${w.w}x${w.h}`, '-i', `${process.env.DISPLAY}+${grabAt(w)}`, '-frames:v', '1', join(DIR, `${file}.png`)]);
  console.log(`ok    ${file}.png (${w.w}x${w.h})`);
}

await d.send({ cmd: 'resize', w: 1440, h: 900 });
const TAB = 'schedule';
await ui('tab', TAB);
await scene('4b-plain');
await ui('check-server', FRONT);
await until('the login step', (s) => s.signinStep === 'Login');
await ui('sign-in-password', FRONT, seed.password, totpNow(seed.secret));
await until('signed in', (s) => s.signedIn && s.online, 30000);
await ui('usage-clock', 'off');
await ui('select-project', 'quay');
await until('Quay open', (s) => s.project === 'quay');
await ui('tab', TAB);
await sleep(1500);

// ─── The tab's states ───
const S = (s) => s.planningArea?.schedule || {};
const act = (n, ...args) => ui(`schedule-${n}`, ...args.map(String));
const chain = (...steps) => async () => { for (const f of steps) await f(); };
const ESC = () => d.send({ cmd: 'key', text: 'Escape', mods: [] });
const id = async (name) => S(await state()).items.find((x) => x.name === name)?.id;
const row = (name) => async () => { await act('act', 'edit', await id(name)); await until(name, (s) => S(s).dialog?.name === name && S(s).dialog.board !== 'loading'); };
const add = async () => { await act('act', 'add'); await until('a new page', (s) => S(s).dialog?.new); await sleep(500); };
const down = async () => { for (let i = 0; i < 12; i++) await d.send({ cmd: 'mouse', kind: 'wheel', x: 740, y: 500, dy: -300 }); };
// (The eye has no name to press it by.)
// (A page with changes asks before it goes.)
const back = async () => { await ESC(); await sleep(300); await act('close'); await sleep(300); await ui('dialog-answer', 'true', ''); };

// [name, how, scene, small, undo]
const STATES = [
  ['schedule', null, '4b-plain', true],
  ['schedule-all', () => act('act', 'filter'), '4b-plain', false, () => act('act', 'filter')],
  ['schedule-menu', async () => { await press('More for A boat calls ahead'); }, '4b-plain', false, ESC],
  ['schedule-week', row('Look at the lines'), '4b-plain', false, back],
  ['schedule-once', row('Order the salt'), '4b-plain', false, back],
  ['schedule-called', row('A boat calls ahead'), '4b-plain', false, back],
  ['schedule-called-shown', chain(row('A boat calls ahead'), () => d.send({ cmd: 'mouse', kind: 'click', x: 1056, y: 670 })), '4b-plain', false, back],
  ['schedule-conditions', chain(row('Look at the lines'), async () => { await press('Add a condition'); }), '4b-plain', false, back],
  ['schedule-does', chain(row('Look at the lines'), down), '4b-plain', false, back],
  ['schedule-new', add, '4b-plain', false, back],
  ['schedule-errors', chain(add, () => act('save')), '4b-plain', false, back],
  ['schedule-refused', chain(row('Order the salt'), () => act('save'), () => until('the refusal', (s) => S(s).dialog?.refused)), '4b-schedule-refused', false, back],
  ['schedule-delete', async () => { await act('act', 'delete', await id('Order the salt')); }, '4b-plain', false, () => ui('dialog-answer', 'false', '')],
  ['schedule-empty', null, '4b-no-schedules'],
];

let now = '4b-plain';
for (const [name, how, sc = '4b-plain', small, undo] of STATES) {
  if (only.length && !only.some((o) => (o.endsWith('*') ? name.startsWith(o.slice(0, -1)) : o === name))) continue;
  if (sc !== now) { await scene(sc); now = sc; await sleep(600); }
  for (const size of small ? [[1440, 900], [1024, 700]] : [[1440, 900]]) {
    await d.send({ cmd: 'resize', w: size[0], h: size[1] });
    await ui('tab', 'workbench');
    await until('connected', (s) => s.online, 20000);
    await ui('tab', TAB);
    await act('reload');
    await until('the list', (s) => S(s).state === 'ok');
    await sleep(700);
    // (The pointer off the tab.)
    await d.send({ cmd: 'mouse', kind: 'move', x: 5, y: size[1] - 5 });
    if (how) await how();
    await sleep(900);
    await picture(size[0] === 1440 ? `${name}-native` : `${name}-${size[0]}-native`);
    if (undo) await undo();
    await ESC(); await sleep(300); await ESC();
  }
}
await d.send({ cmd: 'resize', w: 1440, h: 900 });
await scene('base');
try { app.kill(); } catch { /* gone */ }
d.close();
process.exit(0);
