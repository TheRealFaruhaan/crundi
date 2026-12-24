#!/usr/bin/env node
// The native half of Files' picture pairs (docs/build/redesign-8-4a.md, rows 46 to 55): the client signed in to the shots
// front (test/tools/shots-server.mjs), the scene of delivery 4a and its project Orchard, Files brought into the state the
// web's row of the same name in test/tools/shots-states-4a.mjs has, a picture of the window as
// screens/redesign-8/cloud/T/<name>-native.png (SHOTS_DIR for another place).
//
//   node test/tools/shots-server.mjs up 4784        (the front on 4785)
//   NATIVE_BIN=… CRUNDI_TEST_PORT=4783 dbus-run-session -- xvfb-run -a -s "-screen 0 1600x1000x24" node test/files-shots.mjs http://127.0.0.1:4785 [name …]
//   node test/tools/shots-server.mjs down 4784
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, createWriteStream, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { totpNow } from '../../src/auth-password.js';
import { driver, sleep } from './lib.mjs';
import { virtualOnly } from './virtual.mjs';
import { grabAt } from './tools/xwin.mjs';

const [FRONT, ...only] = process.argv.slice(2);
const PORT = Number(process.env.CRUNDI_TEST_PORT || 0), BIN = process.env.NATIVE_BIN;
if (!FRONT || !PORT || !BIN) { console.error('usage: CRUNDI_TEST_PORT=… NATIVE_BIN=… node test/files-shots.mjs <front> [name …]'); process.exit(2); }
virtualOnly();
const seed = (await (await fetch(`${FRONT}/__shots`)).json()).session;
const DIR = process.env.PAIRS_DIR || process.env.SHOTS_DIR || fileURLToPath(new URL('../screens/redesign-8/cloud/T/', import.meta.url));
mkdirSync(DIR, { recursive: true });

const configDir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-files-'));
process.on('exit', () => { try { rmSync(configDir, { recursive: true, force: true }); } catch { /* gone */ } });
const log = createWriteStream(join(tmpdir(), 'crundi-v2-files-shots.log'));
const env = { ...process.env, CRUNDI_TEST_PORT: String(PORT), CRUNDI_CONFIG_DIR: configDir, CRUNDI_OPEN_URL_FILE: join(configDir, 'open-url.txt') };
delete env.WAYLAND_DISPLAY;
let exited = false;
const app = spawn(BIN, [], { env, stdio: ['ignore', 'pipe', 'pipe'] });
app.stdout.pipe(log); app.stderr.pipe(log);
app.on('exit', () => { exited = true; });
process.on('exit', () => { if (!exited) app.kill(); });
const d = await driver(PORT, () => !exited);
const state = async () => (await d.send({ cmd: 'state' })).state || {};
const ui = (n, ...args) => d.send({ cmd: 'ui', name: n, args });
const act = (n, ...args) => ui(`workspace:${n}`, ...args);
const key = (text, ...mods) => d.send({ cmd: 'key', text, mods });
const mouse = (kind, x, y, more) => d.send({ cmd: 'mouse', kind, x, y, ...more });
const scene = (name) => fetch(`${FRONT}/__shots`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scene: name }) });
async function until(what, test, ms = 12000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const s = await state(); try { if (test(s)) return s; } catch { /* not yet */ } await sleep(120); }
  console.log(`(not seen: ${what})`);
  return null;
}
const F = (s) => s.workspace.files;
const at = async (x, y) => { const s = await state(); return [s.window.x + x, s.window.y + y]; };
async function picture(file) {
  await ui('toasts-clear');
  await sleep(500);
  const w = (await state()).window;
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', `${w.w}x${w.h}`, '-i', `${process.env.DISPLAY}+${grabAt(w)}`, '-frames:v', '1', join(DIR, `${file}.png`)]);
  console.log(`ok    ${file}.png (${w.w}x${w.h})`);
}

await d.send({ cmd: 'resize', w: 1440, h: 900 });
await scene('4a');
await ui('tab', 'files');
await ui('check-server', FRONT);
await until('the login step', (s) => s.signinStep === 'Login');
await ui('sign-in-password', FRONT, seed.password, totpNow(seed.secret));
await until('signed in', (s) => s.signedIn && s.online, 30000);
await ui('usage-clock', 'off');
await ui('select-project', 'orchard');
await until('Orchard open', (s) => s.project === 'orchard');
await ui('tab', 'files');
const root = F(await until('the folder', (s) => F(s).state === 'ok' && F(s).path)).path;

const row = async (p) => F(await until(`the row ${p}`, (s) => F(s).rows.some((r) => r.path === `${root}/${p}` && r.at)))?.rows.find((r) => r.path === `${root}/${p}`);
const middle = (r) => [r.at[0] + r.at[2] / 2, r.at[1] + r.at[3] / 2];
const unfold = async (...l) => { for (const p of l) { await act('files-fold', `${root}/${p}`); await until(`${p} unfolded`, (s) => F(s).rows.some((r) => r.path?.startsWith(`${root}/${p}/`))); } };
const open = async (p) => { const [x, y] = middle(await row(p)); await mouse('dblclick', x, y); await until(`${p} open`, (s) => F(s).tabs.some((t) => t.on && t.title.endsWith(p) && t.state !== 'loading')); await sleep(400); };
const chosen = async (p, mods = []) => { const [x, y] = middle(await row(p)); await mouse('click', x, y, { mods }); await sleep(150); };
const crates = async () => { await unfold('src', 'src/shop'); await open('src/shop/crates.js'); };
const tab = async () => F(await state()).tabs.find((t) => t.on);
/** Words at the end of the first line. */
const write = async (words) => { await mouse('click', 900, 190); await key('Home', 'ctrl'); await key('End'); await d.send({ cmd: 'key', text: words, mods: [] }); await until('typed', (s) => F(s).tabs.some((t) => t.dirty)); };
const files = (...names) => names.map((n) => { const p = join(configDir, n); writeFileSync(p, new Uint8Array(240000)); return p; });
const upload = (...names) => act('files-put', ...files(...names));
/** Files as a panel of the workbench, beside a chat. */
async function panel(px) {
  await ui('tab', 'workbench');
  await sleep(600);
  const gw = (await state()).grid?.w || 1360, one = (100 * px) / (gw - 7);
  await ui('wb-layout', JSON.stringify({ root: { t: 'split', _id: 1, dir: 'row', sizes: [one, 100 - one], kids: [{ t: 'leaf', _id: 2, key: 'panel:files' }, { t: 'leaf', _id: 3, key: `live:${seed.director}` }] }, next_id: 4 }));
  await until('the panel', (s) => !F(s).wide && F(s).rows.some((r) => r.at));
}

// [name, how, also at 1024 by 700]
const STATES = [
  ['files', crates, true],
  ['files-list', () => act('files-view', 'list')],
  ['files-search', async () => { await act('files-search', 'crate'); await until('found', (s) => F(s).searching); }],
  ['files-nothing', async () => { await act('files-search', 'scarecrow'); await until('found', (s) => F(s).searching); }],
  ['files-menu', async () => { await unfold('src', 'src/shop'); const [x, y] = await at(...middle(await row('src/shop/page.js'))); execFileSync('xdotool', ['mousemove', String(Math.round(x)), String(Math.round(y)), 'click', '3']); await until('the menu', (s) => s.workspace.menu); }],
  ['files-chosen', async () => { await unfold('docs'); for (const f of ['docs/notice.md', 'docs/picking.md', 'docs/prices.pdf']) await chosen(f, ['ctrl']); }],
  ['files-cut', async () => { await unfold('docs'); await chosen('docs/picking.md'); await key('x', 'ctrl'); }],
  ['files-uploading', async () => { await scene('4a-upload-refused'); await upload('row-7.jpg'); await until('refused', (s) => F(s).ups.some((u) => u.state === 'failed')); await scene('4a-upload-waits'); await upload('row-8.jpg', 'row-9.jpg'); await sleep(1200); }],
  ['files-editing', async () => { await crates(); await write(' Counted on Monday.'); }],
  ['files-question', async () => { await crates(); await write(' Counted on Monday.'); await act('win-close', String((await tab()).id)); await until('asked', (s) => s.dialog); }],
  ['files-changed', async () => { await unfold('docs'); await open('docs/notice.md'); await write(' for visitors'); await scene('4a-notice'); await act('files-refresh'); await until('it changed', (s) => F(s).tabs.some((t) => t.changed)); }],
  ['files-find', async () => { await crates(); await mouse('click', 900, 190); await key('f', 'ctrl'); await d.send({ cmd: 'key', text: 'crate', mods: [] }); }],
  ['files-picture', async () => { await unfold('public'); await open('public/orchard.png'); }],
  ['files-pdf', async () => { await unfold('docs'); await open('docs/prices.pdf'); await sleep(1500); }],
  ['files-too-large', async () => { await unfold('data'); await open('data/harvest.csv'); }],
  ['files-windows', async () => { for (const f of ['src/weather.js', 'src/shop/page.js', 'src/shop/crates.js']) { await act('files-open', `${root}/${f}`); await sleep(500); await act('win-undock', String((await tab()).id)); } await act('win-arrange', 'tile'); await sleep(4200); }, true],
  ['files-panel', () => panel(420)],
  ['files-panel-file', async () => { await panel(420); for (const p of ['src', 'src/shop']) { const [x, y] = middle(await row(p)); await mouse('dblclick', x, y); await until(p, (s) => F(s).path === `${root}/${p}` && F(s).rows.some((r) => r.at)); } await open('src/shop/crates.js'); }],
  ['files-outside', async () => { await panel(420); await act('files-up'); await until('outside', (s) => F(s).inside === false); }],
  // Not among the web's: a dialog.
  ['files-rename', async () => { await unfold('docs'); await act('files-do', 'rename', `${root}/docs/notice.md`); await until('the form', (s) => s.dialog); }],
];

async function clean() {
  for (let i = 0; i < 6; i++) { const s = await state(); if (!s.dialog && !s.workspace.menu) break; await key('Escape'); await sleep(150); }
  await scene('4a');
  const s = await state();
  for (const t of [...F(s).tabs, ...s.workspace.wins]) { await act('win-tool', String(t.id), 'again'); await sleep(80); const a = (await state()).dialog; if (a) { await ui('dialog-answer', 'true'); await sleep(150); } await act('win-close', String(t.id)); await sleep(80); if ((await state()).dialog) await ui('dialog-answer', 'other'); }
  await act('files-uploads-off'); await act('files-forget');
  await ui('tab', 'files');
  await act('files-escape'); await act('files-choose'); await act('files-view', 'tree');
  await act('files-nav', root);
  await until('back', (st) => F(st).path === root && F(st).wide);
  for (const r of F(await state()).rows.filter((r) => r.open)) await act('files-fold', r.path);
  await sleep(300);
}
for (const [name, how, small] of STATES) {
  if (only.length && !only.some((o) => (o.endsWith('*') ? name.startsWith(o.slice(0, -1)) : o === name))) continue;
  for (const size of small ? [[1440, 900], [1024, 700]] : [[1440, 900]]) {
    await d.send({ cmd: 'resize', w: size[0], h: size[1] });
    await sleep(400);
    await how();
    if (name !== 'files-menu') await mouse('leave', 0, 0);
    await picture(size[0] === 1440 ? `${name}-native` : `${name}-${size[0]}-native`);
    await d.send({ cmd: 'resize', w: 1440, h: 900 });
    await clean();
  }
}
await scene('base');
try { app.kill(); } catch { /* gone */ }
d.close();
process.exit(0);
