#!/usr/bin/env node
// The native half of the Factories tab's picture pairs (docs/build/
// redesign-8-cloud.md, job AA): the client signed in to the shots front
// (test/tools/shots-server.mjs) with the list, the start form, the triggers
// and clean-up in each state of the web's rows (test/tools/
// shots-states-4a.mjs), a picture of the window as
// screens/redesign-8/cloud/AA/<name>-native.png (the row marked small also
// <name>-1024-native.png). Invented data only.
//
//   node native-v2/test/tools/shots-server.mjs up 4784        (it prints the front's address)
//   CRUNDI_TEST_PORT=4782 NATIVE_BIN=… VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/lvp_icd.json dbus-run-session -- \
//     xvfb-run -a -s "-screen 0 1600x1000x24" node native-v2/test/factories-shots.mjs http://127.0.0.1:<front> [name …]
//   node native-v2/test/tools/shots-server.mjs down 4784
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, createWriteStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { totpNow } from '../../src/auth-password.js';
import { PASSPHRASE } from '../../scripts/seed-tabs-try.mjs';
import { driver, sleep } from './lib.mjs';
import { virtualOnly } from './virtual.mjs';
import { grabAt } from './tools/xwin.mjs';

const [FRONT, ...only] = process.argv.slice(2);
const PORT = Number(process.env.CRUNDI_TEST_PORT || 0), BIN = process.env.NATIVE_BIN;
if (!FRONT || !PORT || !BIN) { console.error('usage: CRUNDI_TEST_PORT=… NATIVE_BIN=… node test/factories-shots.mjs <front> [name …]'); process.exit(2); }
virtualOnly();
// (What the seed made and how to sign in.)
const seed = (await (await fetch(`${FRONT}/__shots`)).json()).session;
const DIR = process.env.PAIRS_DIR || process.env.SCREENS_DIR || fileURLToPath(new URL('../screens/redesign-8/cloud/AA/', import.meta.url));
mkdirSync(DIR, { recursive: true });

const configDir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-facshots-'));
process.on('exit', () => { try { rmSync(configDir, { recursive: true, force: true }); } catch { /* gone */ } });
const log = createWriteStream(join(tmpdir(), 'crundi-v2-factories-shots.log'), { flags: 'a' });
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
/** The window, at its own size, off the virtual display. */
async function picture(file) {
  await ui('toasts-clear');
  await sleep(400);
  const st = await state(), w = st.window;
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', `${w.w}x${w.h}`, '-i', `${process.env.DISPLAY}+${grabAt(w)}`, '-frames:v', '1', join(DIR, `${file}.png`)]);
  console.log(`ok    ${file}.png (${w.w}x${w.h})`);
}

// (The display's own pointer, out of the window's way.)
try { execFileSync('xdotool', ['mousemove', '1599', '999']); } catch { /* it stands where it stood */ }
await d.send({ cmd: 'resize', w: 1440, h: 900 });
const TAB = 'factories';
await ui('tab', TAB);
await scene('4a');
await ui('check-server', FRONT);
await until('the login step', (s) => s.signinStep === 'Login');
await ui('sign-in-password', FRONT, seed.password, totpNow(seed.secret));
await until('signed in', (s) => s.signedIn && s.online, 30000);
await ui('usage-clock', 'off');
await ui('select-project', 'orchard');
await until('Orchard open', (s) => s.project === 'orchard');
await ui('tab', TAB);
await sleep(1500);

// ─── The tab's states ───
const F = (s) => s.planningArea?.factories || {};
const D = (s) => F(s).dialogs || {};
const act = (a, x = '', y = '') => ui('factories-act', a, String(x), y);
const edit = (form, k, v) => ui('factories-edit', form, k, v);
const chain = (...steps) => async () => { for (const f of steps) await f(); };
const ESC = () => d.send({ cmd: 'key', text: 'Escape', mods: [] });
const SEED = { site: 'f_shots_site', repair: 'f_shots_repair', catalogue: 'f_shots_catalogue' };
const trigger = (name) => async () => { const t = F(await state()).triggers.items.find((x) => x.name === name); await act('list-trigger', t.id); await until('the trigger', (s) => D(s).trigger?.open && !D(s).trigger.loading); };
/** The start form of the autumn catalogue, filled in; a secret of its team is locked. */
const filled = async () => {
  await pick(SEED.catalogue)();
  await act('list-start', SEED.catalogue);
  await until('the catalogue chosen', (s) => D(s).column?.factoryId === SEED.catalogue);
  await edit('start', 'title', 'The autumn catalogue');
  const words = ['Twelve pages, with the quinces.', '', 'A file for the printer.', 'Twelve pages\nEvery price is right'];
  for (const [i, x] of D(await state()).column.sections.entries()) if (words[i]) await edit('start', 'sec:' + x.id, words[i]);
  await sleep(300);
  await act('st-go');
  await until('the lock', (s) => D(s).pin?.open);
};
const wheel = (x, y, dy) => d.send({ cmd: 'mouse', kind: 'wheel', x, y, dy });
const pick = (id) => async () => { if (F(await state()).library.chosen !== id) await act('pick', id); };

// [name, how, project, small, undo]
const STATES = [
  ['factories', pick(SEED.repair), 'orchard', true],
  ['factories-chosen', pick(SEED.site)],
  ['factories-templates', chain(pick(SEED.repair), () => act('fold', 'templates')), 'orchard', false, () => act('fold', 'templates')],
  ['factories-runs', () => act('view', 'runs'), 'orchard', false, () => act('view', 'library')],
  ['factories-cleanup', async () => { await act('view', 'cleanup'); await until('clean-up', (s) => F(s).cleanup.open && !F(s).cleanup.loading); }, 'orchard', false, () => act('view', 'library')],
  ['trigger-time', trigger('Monday morning prices')],
  ['trigger-webhook-more', chain(trigger('An order that failed'), () => sleep(300), () => wheel(720, 450, -4000))],
  ['start-secret', filled, 'try-git'],
  ['start-warning', chain(filled, () => edit('pin', 'value', PASSPHRASE), () => act('pin-unlock'), () => until('the warning', (s) => D(s).column.info.some((x) => x.kind === 'anyway')), () => wheel(260, 500, -4000)), 'try-git'],
];

let project = 'orchard';
for (const [name, how, on = 'orchard', small, undo] of STATES) {
  if (only.length && !only.some((o) => (o.endsWith('*') ? name.startsWith(o.slice(0, -1)) : o === name))) continue;
  if (on !== project) { await ui('select-project', on); await until(`${on} open`, (s) => s.project === on); project = on; }
  for (const size of small ? [[1440, 900], [1024, 700]] : [[1440, 900]]) {
    await d.send({ cmd: 'resize', w: size[0], h: size[1] });
    await ui('tab', 'workbench');
    await until('connected', (s) => s.online, 20000);
    await ui('tab', TAB);
    await act('retry');
    await until('the list', (s) => !F(s).library.loading && F(s).library.factories.length >= 4);
    await sleep(700);
    // (The pointer off the tab.)
    await d.send({ cmd: 'mouse', kind: 'move', x: 5, y: size[1] - 5 });
    if (how) await how();
    await sleep(900);
    await picture(size[0] === 1440 ? `${name}-native` : `${name}-${size[0]}-native`);
    if (undo) await undo();
    await ESC(); await sleep(300);
    if ((await state()).dialog) { await ui('dialog-answer', 'true', ''); await sleep(300); }
    await act('st-clear'); await sleep(200);
    if ((await state()).dialog) { await ui('dialog-answer', 'true', ''); await sleep(300); }
  }
}
await d.send({ cmd: 'resize', w: 1440, h: 900 });
await scene('base');
try { app.kill(); } catch { /* gone */ }
d.close();
process.exit(0);
