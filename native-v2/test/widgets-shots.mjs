#!/usr/bin/env node
// The native half of delivery 3's widget pictures (docs/build/redesign-8-3.md 11.2, rows 23 to 33 and 44): the
// client signed in to the shots front (test/tools/shots-server.mjs), project Pier and its chat, each scene of
// test/tools/shots-states-3.mjs (`w-*`) as the web's state of the same name has it, a picture of the window as
// screens/redesign-8/3/<name>-native.png; at 1024x700 too for those the web takes small (<name>-1024-native.png).
// The web's halves: test/tools/web-shots.mjs <front> 1440x900 'widget*' --of 3 --out screens/redesign-8/3.
//
//   node test/tools/shots-server.mjs up 4874        (it says where the front is)
//   CRUNDI_TEST_PORT=4876 NATIVE_BIN=… dbus-run-session -- xvfb-run -a -s "-screen 0 1600x1000x24" node test/widgets-shots.mjs <front> [name …]
//   node test/tools/shots-server.mjs down 4874
//
// The docks and inline cards: the chat as wide as the web's state has it (a share of the bench, 720 of 1360 at 1440).
// The tab's bar folded beside a docked Cru is taken 1024 wide instead (widgets-tab-more), and the chips also
// 1600 and 1024 wide (<name>-1600-native.png, -1024): at 1440 this client folds them where the web still has room,
// its window buttons (about 80 px: step 0 needs 1518) being the difference; CHIPS_WIDTHS=1530 adds other widths.
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, createWriteStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { totpNow } from '../../src/auth-password.js';
import { driver, sleep } from './lib.mjs';
import { grabAt } from './tools/xwin.mjs';

const [FRONT, ...only] = process.argv.slice(2);
const PORT = Number(process.env.CRUNDI_TEST_PORT || 0), BIN = process.env.NATIVE_BIN;
if (!FRONT || !PORT || !BIN) { console.error('usage: CRUNDI_TEST_PORT=… NATIVE_BIN=… node test/widgets-shots.mjs <front> [name …]'); process.exit(2); }
if (!process.env.DISPLAY || process.env.DISPLAY === ':0') { console.error('Run under xvfb-run.'); process.exit(2); }
const seed = (await (await fetch(`${FRONT}/__shots`)).json()).session;
const DIR = process.env.PAIRS_DIR || process.env.SCREENS_DIR || fileURLToPath(new URL('../screens/redesign-8/3/', import.meta.url));
mkdirSync(DIR, { recursive: true });

const configDir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-wshots-'));
process.on('exit', () => { try { rmSync(configDir, { recursive: true, force: true }); } catch { /* gone */ } });
const log = createWriteStream(join(tmpdir(), 'crundi-v2-widgets-shots.log'));
const env = { ...process.env, CRUNDI_TEST_PORT: String(PORT), CRUNDI_CONFIG_DIR: configDir, CRUNDI_OPEN_URL_FILE: join(configDir, 'open-url.txt') };
delete env.WAYLAND_DISPLAY;
if (env.DISPLAY) env.XDG_SESSION_TYPE = 'x11';
let exited = false;
const app = spawn(BIN, [], { env, stdio: ['ignore', 'pipe', 'pipe'] });
app.stdout.pipe(log); app.stderr.pipe(log);
app.on('exit', () => { exited = true; });
const d = await driver(PORT, () => !exited);
const state = async () => (await d.send({ cmd: 'state' })).state || {};
const ui = (n, ...args) => d.send({ cmd: 'ui', name: n, args: args.map(String) });
const W = (s) => s.areas?.ops?.panels || {};
async function until(what, test, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const s = await state(); try { if (test(s)) return s; } catch { /* not yet */ } await sleep(150); }
  console.log(`(not seen: ${what})`);
  return null;
}
const press = async (words) => {
  const f = await ui('find', words);
  if (!f?.ok) { console.log(`(not found: ${words})`); return false; }
  await d.send({ cmd: 'mouse', kind: 'click', x: f.x + f.w / 2, y: f.y + f.h / 2 });
  await sleep(400);
  return true;
};
async function picture(name) {
  await ui('toasts-clear');
  await sleep(400);
  const w = (await state()).window;
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', `${w.w}x${w.h}`, '-i', `${process.env.DISPLAY}+${grabAt(w)}`, '-frames:v', '1', join(DIR, `${name}-native.png`)]);
  console.log(`ok    ${name}-native.png (${w.w}x${w.h})`);
}
const scene = (s) => fetch(`${FRONT}/__shots`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scene: s }) });

const chat = `live:${seed.ferry || seed.pics || seed.chat}`;
/** The workbench as the web's state lays it out: the chat alone, or beside an empty pane (a cell widget goes there);
 *  a number is the chat's width in the web's 1360 wide bench, kept as a share. */
const layout = (beside) => ui('wb-layout', JSON.stringify(beside
  ? { root: { t: 'split', _id: 1, dir: 'row', sizes: typeof beside === 'number' ? [beside / 13.6, 100 - beside / 13.6] : [50, 50], kids: [{ t: 'leaf', _id: 2, key: chat }, { t: 'leaf', _id: 3, key: null }] }, next_id: 4 }
  : { root: { t: 'leaf', _id: 1, key: chat }, next_id: 2 }));
const inTab = (id, ...then) => async () => {
  await ui('tab', 'panels');
  await until('the list', (s) => W(s).loaded);
  if (id) { await ui('panels-select', id); await sleep(900); }
  for (const t of then) await t();
};
const onBench = (...then) => async () => { await ui('tab', 'workbench'); await sleep(900); for (const t of then) await t(); };
const act = (...a) => async () => { await ui(...a); await sleep(500); };
const wait = (ms) => () => sleep(ms);
const menu = (row) => async () => { await ui('menu-pick', row); await sleep(400); };

// [name, scene, beside, small, how]
const STATES = [
  ['widget-text-one-line', 'w-line', false, false, inTab('gate-notice')],
  ['widgets-tab', 'w-tab', false, true, inTab('sailings')],
  ['widgets-tab-none', 'w-none', false, true, inTab('')],
  ['widgets-tab-failed', 'w-list-failed', false, true, inTab('')],
  ['widgets-tab-closed', 'w-tab', false, false, inTab('winter-plan')],
  ['widgets-tab-history', 'w-tab', false, false, inTab('sailings', act('panels-pane', 'history'), wait(600))],
  // The web's fold its bar beside a docked Cru at 560; here the window is that much narrower (1024).
  ['widgets-tab-more', 'w-tab', false, 'only', inTab('sailings', () => press('More'))],
  ['widgets-tab-move', 'w-tab', false, false, inTab('sailings', () => press('Move to'))],
  ['widget-cell', 'w-cell', true, false, onBench(wait(1500))],
  ['widget-cell-menu', 'w-cell', true, false, onBench(wait(1500), act('pane-menu', 'panel:widget:@passengers'))],
  ['widget-cell-move', 'w-cell', true, false, onBench(wait(1500), act('pane-menu', 'panel:widget:@passengers'), menu('move'))],
  ['widget-chips', 'w-chips', false, false, onBench(wait(800))],
  ['widget-chips-face', 'w-chips-2', false, false, onBench(wait(1200))],
  ['widget-chips-approve', 'w-chips-3', false, false, onBench(wait(800))],
  ['widget-chips-folded', 'w-chips-all', false, true, onBench(wait(800), act('panels-pop-list'))],
  ['widget-pop', 'w-chips', false, false, onBench(act('panels-chip', 'next-ferry'), wait(1000))],
  ['widget-pop-list', 'w-chips', false, false, onBench(act('panels-chip', 'next-ferry'), act('panels-pop-list'))],
  ['widget-approval', 'w-chips-3', false, false, onBench(act('panels-chip', 'tickets'), wait(800))],
  ['widget-failed', 'w-fail', false, false, inTab('sailings', wait(800))],
  ['widget-not-started', 'w-stall', false, false, inTab('pier-camera', () => until('did not start', (s) => Object.entries(W(s).views || {}).some(([k, v]) => k.endsWith('|pier-camera') && v.stalled), 14000))],
  ['widget-own-error', 'w-tab', false, false, inTab('fuel', wait(800))],
  ['widget-checks', 'w-tab', false, false, inTab('sailings', act('panels-pane', 'checks'), wait(1200))],
  ['widget-delete', 'w-tab', false, false, inTab('sailings', act('panels-delete', 'sailings'))],
  ['widget-add-menu', 'w-choose', false, false, onBench(act('add-menu', 'true'))],
  ['widget-chooser', 'w-choose', false, false, onBench(act('panels-add-pane'), wait(800))],
  ['widget-dock', 'w-dock', 720, true, onBench(wait(1500))],
  ['widget-dock-folded', 'w-dock-folded', 720, true, onBench(wait(1500))],
  ['widget-dock-beside', 'w-dock', 976, false, onBench(wait(1500))],
  ['widget-inline', 'w-inline', 800, true, onBench(wait(1500))],
  ['widget-inline-pane', 'w-inline-pane', true, true, onBench(wait(1500))],
  ['widget-example-dock', 'w-examples', 720, true, onBench(wait(1500))],
  ['widget-example-inline', 'w-examples', 800, true, onBench(wait(1500))],
  ['widget-example-tab', 'w-examples', false, true, inTab('server', wait(1500))],
  ['widget-example-chip', 'w-examples', false, false, onBench(act('panels-chip', 'ci-chip'), wait(1200))],
];

/** Back to nothing open: no menu, no dialog, no popover, no pane of the tab's. */
async function reset() {
  await d.send({ cmd: 'key', text: 'Escape' }); await sleep(150);
  // (A submenu takes the first Esc alone, as the web's: the menu takes a second.)
  if ((await d.send({ cmd: 'state' })).state?.shellMenu) { await d.send({ cmd: 'key', text: 'Escape' }); await sleep(150); }
  await ui('dialog-answer', 'false');
  await ui('panels-pop-close'); await ui('panels-pane', ''); await ui('add-menu', 'false');
}

let n = 0;
try {
  await d.send({ cmd: 'resize', w: 1440, h: 900 });
  await ui('check-server', FRONT);
  await until('the login step', (s) => s.signinStep === 'Login');
  await ui('sign-in-password', FRONT, seed.password, totpNow(seed.secret));
  await until('signed in', (s) => s.signedIn && s.online, 30000);
  await ui('usage-clock', 'off');
  await ui('select-project', 'pier');
  await until('Pier', (s) => s.project === 'pier');
  for (const [name, sc, beside, small, how] of STATES) {
    if (only.length && !only.some((o) => (o.endsWith('*') ? name.startsWith(o.slice(0, -1)) : o === name))) continue;
    // The chips again 1600 wide: at 1440 this client folds them where the web shortens its search and keeps them (its window buttons).
    // And the chips 1024 wide, where the top bar folds them on both.
    // CHIPS_WIDTHS=1530,… takes them at those widths too (<name>-<w>-native.png).
    const more = (process.env.CHIPS_WIDTHS || '').split(',').filter(Boolean).map((w) => [Number(w), 900, `-${w}`]);
    const wide = /^widget-(chips|pop|approval|example-chip)/.test(name) ? [[1600, 900, '-1600'], ...(/^widget-chips(-face)?$/.test(name) && !small ? [[1024, 700, '-1024'], ...more] : [])] : [];
    for (const [w, h, tag] of small === 'only' ? [[1024, 700, '']] : [[1440, 900, ''], ...(small ? [[1024, 700, '-1024']] : []), ...wide]) {
      await reset();
      await d.send({ cmd: 'resize', w, h });
      // Through no widgets first: a cell is placed when the set of cells changes (a pane closed by hand stays closed).
      await scene('w-none'); await ui('panels-refresh'); await until('no widgets', (s) => W(s).loaded && !(W(s).widgets || []).length, 8000);
      await scene(sc);
      await ui('tab', 'workbench');
      await layout(beside);
      await ui('panels-refresh');
      await until('the widgets', (s) => W(s).loaded, 8000);
      await sleep(600);
      await how();
      await d.send({ cmd: 'mouse', kind: 'move', x: 5, y: h - 10 });
      await picture(name + tag);
      // The top bar's fold by fit at this width (shell/src/top.rs TopFit): step, need, room, what each step gives back.
      if (/^widget-chips/.test(name)) console.log(`  ${name + tag}: topFit ${JSON.stringify((await state()).topFit ?? null)}`);
      // A chat with a dock or a card in it draws nothing while nothing changes.
      if (/^widget-(dock|inline|example-dock|example-inline)/.test(name)) {
        const r0 = (await state()).renders || {}; await sleep(2500); const r1 = (await state()).renders || {};
        const drew = Object.keys(r1).filter((k) => r1[k] !== (r0[k] || 0)).map((k) => `${k} ${r1[k] - (r0[k] || 0)}`);
        console.log(`      idle 2.5 s: ${drew.length ? drew.join(', ') : 'nothing drew'}`);
      }
      n++;
      if (exited) throw new Error('The client ended by itself.');
    }
  }
} finally { app.kill(); await sleep(200); }
console.log(`${n} pictures`);
process.exit(0);
