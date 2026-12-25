#!/usr/bin/env node
// The native half of the workbench's picture pairs (docs/build/redesign-8.md
// 11.2, rows 2 and 11 to 14): the client signed in to the shots front (test/
// tools/shots-server.mjs), the workbench laid out as the web's row of the same
// name in test/tools/shots-states-1.mjs (the driver's wb-layout), in that
// state, a picture of the window as screens/redesign-8/1/<name>-native.png (the
// row marked small also <name>-1024-native.png).
//
//   tools/pc-run.sh node test/tools/shots-server.mjs up 4790        (the front on 4791)
//   tools/pc-run.sh node test/tools/web-shots.mjs http://127.0.0.1:4791 1440x900 workbench 'panel-*' chat-439 'full-*' empty-pane no-project launcher add-menu-layout
//   CRUNDI_TEST_PORT=4792 tools/pc-run.sh dbus-run-session -- xvfb-run -a -s "-screen 0 1600x1000x24" node test/workbench-shots.mjs http://127.0.0.1:4791 [name …]
//   tools/pc-run.sh node test/tools/shots-server.mjs down 4790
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
if (!FRONT || !PORT || !BIN) { console.error('usage: CRUNDI_TEST_PORT=… NATIVE_BIN=… node test/shell-shots.mjs <front> [name …]'); process.exit(2); }
virtualOnly();
// (What the seed made and how to sign in.)
const seed = (await (await fetch(`${FRONT}/__shots`)).json()).session;
const DIR = process.env.PAIRS_DIR || fileURLToPath(new URL('../screens/redesign-8/1/', import.meta.url));
mkdirSync(DIR, { recursive: true });

const configDir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-wbshots-'));
process.on('exit', () => { try { rmSync(configDir, { recursive: true, force: true }); } catch { /* gone */ } });
const log = createWriteStream(join(tmpdir(), 'crundi-v2-workbench-shots.log'), { flags: 'a' });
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
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', `${w.w}x${w.h}`, '-i', `${process.env.DISPLAY}+${grabAt(w)}`, '-frames:v', '1', join(DIR, `${file}.png`)]);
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


// ─── The web's layouts (shots-kit.mjs), as a saved Mosaic ───
const keys = { chat: `live:${seed.chat}`, term: `term:${seed.terminal}`, launch: 'pend:1' };
/** The kit's tree as the native layout: sizes in % (a row given in px, as
 *  `wide`, is turned into % of this client's grid, so a panel is as many
 *  pixels wide as on the web and folds the same). */
async function lay(tree) {
  const gw = (await state()).grid?.w || 1100;
  let n = 1;
  const build = (t) => {
    if (t === null || typeof t === 'string') return { t: 'leaf', _id: n++, key: t ? (keys[t] || `panel:${t}`) : null };
    const kids = t.kids.map((k) => (Array.isArray(k) ? [build(k[0]), k[1]] : [build(k), null]));
    const given = kids.filter(([, s]) => s != null).map(([, s]) => s);
    const px = given.reduce((a, b) => a + b, 0) > 100.5;
    let sizes;
    if (px) {
      // The first ones as many px as given, the last the rest.
      const room = gw - 7 * (kids.length - 1);
      sizes = kids.map(([, s], i) => (i < kids.length - 1 ? (100 * s) / room : 0));
      sizes[sizes.length - 1] = 100 - sizes.reduce((a, b) => a + b, 0);
    } else {
      const left = 100 - given.reduce((a, b) => a + b, 0), free = kids.filter(([, s]) => s == null).length;
      sizes = kids.map(([, s]) => (s != null ? s : left / free));
      const all = sizes.reduce((a, b) => a + b, 0); sizes = sizes.map((s) => (100 * s) / all);
    }
    return { t: 'split', _id: n++, dir: t.dir, sizes, kids: kids.map(([k]) => k) };
  };
  const root = build(tree);
  await ui('wb-layout', JSON.stringify({ root, next_id: n }));
  await sleep(900);
}
const row = (...kids) => ({ dir: 'row', kids }), col = (...kids) => ({ dir: 'col', kids });
const LAYOUT = row(['chat', 44], col(['term', 50], ['git', 50]));
const wide = (key, px, beside) => row([key, px], [beside, 1440 - 56 - 24 - px]);
const CHAT = () => keys.chat, TERM = () => keys.term;
const headOf = async (key) => (await state()).headProps?.[key]?.rect;
const leafOf = async (key) => (await state()).leaves?.find((l) => l.key === key);
const click = (x, y) => d.send({ cmd: 'mouse', kind: 'click', x, y });

// [name, layout, how, small, scene, undo]: as shots-states-1.mjs's rows.
const STATES = [
  ['workbench', LAYOUT, null, true],
  ['panel-more', LAYOUT, () => ui('pane-menu', CHAT())],
  ['panel-textsize', LAYOUT, () => ui('pane-size', TERM())],
  ['panel-520', wide('git', 500, col('chat', 'term')), () => ui('pane-menu', 'panel:git')],
  ['panel-360', wide('term', 345, 'chat'), () => ui('pane-menu', TERM())],
  ['chat-439', wide('chat', 425, 'term'), () => ui('pane-menu', CHAT())],
  ['panel-sure', LAYOUT, () => ui('pane-close', TERM())],
  ['panel-rename', LAYOUT, async () => { const r = await headOf(CHAT()); await click(r.x + 45, r.y + 20); }, false, 'base', () => d.send({ cmd: 'key', text: 'Escape', mods: [] })],
  ['panel-pinned', LAYOUT, () => ui('pane-pin', TERM()), false, 'base', () => ui('pane-pin', TERM())],
  ['panel-focused', LAYOUT, async () => { const l = await leafOf(TERM()); await click(l.x + l.w / 2, l.y + l.h / 2); }],
  ['full-chat', row('chat', 'term'), () => ui('pane-full', CHAT()), false, 'base', () => ui('pane-full', CHAT())],
  ['full-terminal', LAYOUT, () => ui('pane-full', TERM()), false, 'base', () => ui('pane-full', TERM())],
  ['empty-pane', row(['chat', 60], [col('term', null), 40])],
  ['no-project', LAYOUT, async () => { await ui('select-project', ''); await until('no project', (s) => !s.project, 5000); }, false, 'nothing-open', async () => { await ui('select-project', 'harbour'); await until('Harbour again', (s) => s.project === 'harbour'); }],
  ['launcher', row(['launch', 50], [col('chat', 'term'), 50]), () => until('the launcher', (s) => s.panes?.includes('pend:1'))],
  ['add-menu-layout', LAYOUT, async () => {
    await press('Add to workbench');
    const m = await until('the "+" menu', (s) => s.addMenu?.open);
    const l = m?.addMenu.items.find((i) => i.id === 'layout');
    if (l) { await d.send({ cmd: 'mouse', kind: 'move', x: l.x + 20, y: l.y + l.h / 2 }); await until('Layout open', (s) => s.addMenu?.layouts, 3000); }
  }, false, 'base', () => ui('add-menu', 'false')],
];

for (const [name, layout, how, small, sc = 'base', undo] of STATES) {
  if (only.length && !only.some((o) => (o.endsWith('*') ? name.startsWith(o.slice(0, -1)) : o === name))) continue;
  for (const size of small ? [[1440, 900], [1024, 700]] : [[1440, 900]]) {
    await d.send({ cmd: 'resize', w: size[0], h: size[1] });
    await scene(sc);
    await ui('tab', 'workbench');
    await sleep(1200);
    await lay(layout);
    // (Nothing holds the keys, the pointer off the panels.)
    await click(5, size[1] - 10);
    await sleep(300);
    if (how) await how();
    await sleep(700);
    await picture(size[0] === 1440 ? `${name}-native` : `${name}-${size[0]}-native`);
    if (undo) { await undo(); await sleep(300); }
    await d.send({ cmd: 'key', text: 'Escape', mods: [] });
  }
  if (sc !== 'base') { await scene('base'); await until('connected again', (s) => s.online, 20000); }
}
await d.send({ cmd: 'resize', w: 1440, h: 900 });
await scene('base');
try { app.kill(); } catch { /* gone */ }
d.close();
process.exit(0);
