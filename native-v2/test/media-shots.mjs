#!/usr/bin/env node
// The native half of Media's picture pairs (docs/build/redesign-8-cloud.md,
// Job V): the client signed in to the shots front (test/tools/shots-server.mjs),
// Media in the state of the web's row of the same name in
// test/tools/shots-states-4b.mjs, a picture of the window as
// screens/redesign-8/cloud/V/<name>-native.png (SHOTS_OUT for another folder).
//
//   node test/tools/shots-server.mjs up 4784        (it says where the front is)
//   CRUNDI_TEST_PORT=4786 NATIVE_BIN=… dbus-run-session -- xvfb-run -a -s "-screen 0 1600x1000x24" node test/media-shots.mjs http://127.0.0.1:<front> [name …]
//   node test/tools/shots-server.mjs down 4784
//
// A PDF, a video and a sound show "Open" here: they are pages of the browser
// host, which a build without it does not have.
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
if (!FRONT || !PORT || !BIN) { console.error('usage: CRUNDI_TEST_PORT=… NATIVE_BIN=… node test/media-shots.mjs <front> [name …]'); process.exit(2); }
virtualOnly();
const seed = (await (await fetch(`${FRONT}/__shots`)).json()).session;
const DIR = process.env.PAIRS_DIR || process.env.SHOTS_OUT || fileURLToPath(new URL('../screens/redesign-8/cloud/V/', import.meta.url));
mkdirSync(DIR, { recursive: true });

const configDir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-mdshots-'));
process.on('exit', () => { try { rmSync(configDir, { recursive: true, force: true }); } catch { /* gone */ } });
const log = createWriteStream(join(tmpdir(), 'crundi-v2-media-shots.log'), { flags: 'a' });
const env = { ...process.env, CRUNDI_TEST_PORT: String(PORT), CRUNDI_CONFIG_DIR: configDir, CRUNDI_OPEN_URL_FILE: join(configDir, 'open-url.txt') };
delete env.WAYLAND_DISPLAY;
let exited = false;
const app = spawn(BIN, [], { env, stdio: ['ignore', 'pipe', 'pipe'] });
app.stdout.pipe(log); app.stderr.pipe(log);
app.on('exit', () => { exited = true; });
const d = await driver(PORT, () => !exited);
const state = async () => (await d.send({ cmd: 'state' })).state || {};
const ui = (n, ...args) => d.send({ cmd: 'ui', name: n, args: args.map(String) });
/** The hand on the mouse: after a key, GPUI takes nothing as under it (dropped files too) until it moves. */
const move = (x, y) => d.send({ cmd: 'mouse', kind: 'move', x, y });
const click = (x, y) => d.send({ cmd: 'mouse', kind: 'click', x, y });
const key = (text) => d.send({ cmd: 'key', text, mods: [] });
const scene = (name) => fetch(`${FRONT}/__shots`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scene: name }) });
async function until(what, test, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const s = await state(); try { if (test(s)) return s; } catch { /* not yet */ } await sleep(150); }
  console.log(`(not seen: ${what})`);
  return null;
}
/** The window, at its own size, off the virtual display. */
async function shot(file) {
  if (!/uploading/.test(file)) await ui('toasts-clear');
  await sleep(500);
  const w = (await state()).window;
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', `${w.w}x${w.h}`, '-i', `${process.env.DISPLAY}+${grabAt(w)}`, '-frames:v', '1', join(DIR, `${file}.png`)]);
  console.log(`ok    ${file}.png (${w.w}x${w.h})`);
}

const M = (s) => s.workspace.media, V = (s) => s.mediaArea.viewer;
const cards = (s) => s.planningArea.kanban.columns.flatMap((c) => c.cards);
const id = async (name) => M(await state()).cards.find((c) => c.name === name)?.id;
const view = (name, more = 700) => async () => { await move(700, 860); await ui('workspace:media-open', await id(name)); await until(name, (s) => V(s)?.name === name && V(s).stage !== 'loading'); await sleep(more); };
/** Files as a person would hold them: named, empty of anything real. */
const files = mkdtempSync(join(tmpdir(), 'crundi-media-shots-'));
process.on('exit', () => { try { rmSync(files, { recursive: true, force: true }); } catch { /* gone */ } });
const some = (...names) => names.map((n) => { const p = join(files, n); writeFileSync(p, 'a file of a picture'); return p; });

/** name, project, how it gets there, more */
const STATES = [
  ['media', 'quay', null, { small: true }],
  ['media-all', 'quay', () => ui('workspace:media-scope', 'all'), { undo: () => ui('workspace:media-scope', 'project') }],
  ['media-menu', 'quay', async () => { const b = M(await state()).cards.find((c) => c.name === 'north-pier.png').box; await click(b[0] + b[2] - 9, b[1] + b[2] + 18); }],
  ['media-dropping', 'quay', async () => { await move(690, 490); await ui('media:hold', 700, 500, ...some('north.png')); }, { undo: () => ui('media:take-away') }],
  ['media-card', 'quay', async () => {
    await ui('tab', 'kanban');
    const s = await until('the board', (s) => cards(s).some((c) => c.title === 'Double the winter lines'));
    const c = cards(s).find((c) => c.title === 'Double the winter lines');
    await ui('planning:kanban-clip', c.id); await sleep(400);
    const pop = (await state()).planningArea.kanban.clip.pop;
    await click(pop.x + pop.w - 25, pop.y + pop.h / 2);
    await until('its media', (s) => s.planningArea.mediaModal?.cards?.every((c) => c.kind !== 'image' || c.thumb) && s.planningArea.mediaModal.loaded);
  }],
  ['media-viewer', 'quay', view('north-pier.png')],
  // (The first page asked of a client without the browser host stays empty; from the second on it says "Open".)
  ['media-viewer-video', 'quay', async () => { await view('berth-plan.pdf')(); await view('first-frost.webm')(); }],
  ['media-viewer-pdf', 'quay', view('berth-plan.pdf')],
  ['media-viewer-sound', 'quay', view('fog-signal.wav')],
  ['media-viewer-none', 'quay', view('keys-of-the-dock.zip')],
  ['media-delete', 'quay', async () => { await ui('workspace:media-delete', await id('knots.png')); await until('the question', (s) => s.dialog); }],
  ['media-empty', 'atlas', null],
  // Last: what it keeps on its way says so in every project.
  ['media-uploading', 'quay', async () => { await ui('media:drop', ...some('the-whole-summer.mov')); await until('it failed', (s) => s.mediaArea.tab.failed.length); await ui('media:drop', ...some('wait-north.png', 'wait-south.png')); await until('uploading', (s) => s.mediaArea.tab.uploading); }, { scene: '4b-uploads' }],
];

await d.send({ cmd: 'resize', w: 1440, h: 900 });
await ui('tab', 'media');
await ui('check-server', FRONT);
await until('the login step', (s) => s.signinStep === 'Login');
await ui('sign-in-password', FRONT, seed.password, totpNow(seed.secret));
await until('signed in', (s) => s.signedIn && s.online, 30000);
await ui('usage-clock', 'off');

for (const [name, project, how, o = {}] of STATES) {
  if (only.length && !only.some((x) => (x.endsWith('*') ? name.startsWith(x.slice(0, -1)) : x === name))) continue;
  for (const size of o.small ? [[1440, 900], [1024, 700]] : [[1440, 900]]) {
    await d.send({ cmd: 'resize', w: size[0], h: size[1] });
    await scene(o.scene || '4b-plain');
    await sleep(400);
    await until('online', (s) => s.online, 20000);
    await ui('select-project', project);
    await ui('tab', 'media');
    await until('the media', (s) => s.project === project && M(s).state === 'ok' && M(s).cards.every((c) => c.kind !== 'image' || !c.box || c.thumb), 8000);
    await sleep(500);
    if (how) await how();
    await sleep(500);
    await shot(size[0] === 1440 ? `${name}-native` : `${name}-${size[0]}-native`);
    if (o.undo) await o.undo();
    if (V(await state())) await ui('media:viewer-close');
    for (let i = 0; i < 2; i++) await key('Escape');
    await ui('dialog-answer', 'false');
    await sleep(200);
  }
}
await scene('base');
try { app.kill(); } catch { /* gone */ }
d.close();
process.exit(0);
