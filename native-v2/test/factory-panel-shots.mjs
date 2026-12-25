#!/usr/bin/env node
// The native half of the Factory panel's picture pairs (docs/build/redesign-8-cloud.md, job AC): the client signed in
// to the shots front (test/tools/shots-server.mjs), a project open and its panel as wide as in the web's row of the
// same name (test/tools/shots-states-4a.mjs, `bench-*`), a picture of the window as
// screens/redesign-8/cloud/AC/<name>-native.png. The web's halves are in screens/redesign-8/web.
//
//   node test/tools/shots-server.mjs up 4784        (it says where the front is)
//   CRUNDI_TEST_PORT=4792 NATIVE_BIN=… dbus-run-session -- xvfb-run -a -s "-screen 0 1600x1000x24" node test/factory-panel-shots.mjs <front> [name …]
//   node test/tools/shots-server.mjs down 4784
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
if (!FRONT || !PORT || !BIN) { console.error('usage: CRUNDI_TEST_PORT=… NATIVE_BIN=… node test/factory-panel-shots.mjs <front> [name …]'); process.exit(2); }
virtualOnly();
const seed = (await (await fetch(`${FRONT}/__shots`)).json()).session;
const DIR = process.env.PAIRS_DIR || process.env.SCREENS_DIR || fileURLToPath(new URL('../screens/redesign-8/cloud/AC/', import.meta.url));
mkdirSync(DIR, { recursive: true });

const configDir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-acshots-'));
process.on('exit', () => { try { rmSync(configDir, { recursive: true, force: true }); } catch { /* gone */ } });
const log = createWriteStream(join(tmpdir(), 'crundi-v2-factory-panel-shots.log'));
const env = { ...process.env, CRUNDI_TEST_PORT: String(PORT), CRUNDI_CONFIG_DIR: configDir, CRUNDI_OPEN_URL_FILE: join(configDir, 'open-url.txt') };
delete env.WAYLAND_DISPLAY;
let exited = false;
const app = spawn(BIN, [], { env, stdio: ['ignore', 'pipe', 'pipe'] });
app.stdout.pipe(log); app.stderr.pipe(log);
app.on('exit', () => { exited = true; });
const d = await driver(PORT, () => !exited);
const state = async () => (await d.send({ cmd: 'state' })).state || {};
const ui = (n, ...args) => d.send({ cmd: 'ui', name: n, args });
const panel = (...args) => ui('planning:factories-panel', ...args);
async function until(what, test, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const s = await state(); try { if (test(s)) return s; } catch { /* not yet */ } await sleep(150); }
  console.log(`(not seen: ${what})`, JSON.stringify((await state()).planningArea?.factories?.panel)?.slice(0, 600));
  return null;
}
const P = (s) => s.planningArea.factories.panel;
async function picture(name) {
  await ui('toasts-clear');
  await sleep(300);
  const w = (await state()).window;
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', `${w.w}x${w.h}`, '-i', `${process.env.DISPLAY}+${grabAt(w)}`, '-frames:v', '1', join(DIR, `${name}-native.png`)]);
  console.log(`ok    ${name}-native.png (${w.w}x${w.h})`);
}

/** The panel as many px wide as the web's `wide`, `beside` (a chat's id) or nothing at its right. */
async function wide(px, beside) {
  const gw = (await state()).grid?.w || 1360, one = (100 * px) / (gw - 7);
  await ui('wb-layout', JSON.stringify({ root: { t: 'split', _id: 1, dir: 'row', sizes: [one, 100 - one], kids: [{ t: 'leaf', _id: 2, key: 'panel:factory' }, { t: 'leaf', _id: 3, key: beside ? `live:${beside}` : null }] }, next_id: 4 }));
  await sleep(500);
}

const run = (s) => P(s).state === 'live' && P(s).run.came;
const bench = (view, px, more) => ['orchard', px, seed.director, async () => { await until('the run', run); await panel(view); await until(view, (s) => (view === 'canvas' ? P(s).shown?.canvas : P(s).shown?.tree?.length)); await sleep(1200); await more?.(); }];
// [name, project, width, beside, how]
const STATES = [
  ...[560, 440, 367].flatMap((w) => ['tree', 'canvas'].map((v) => [`bench-${v}-${w}`, ...bench(v, w)])),
  ['bench-waiting', 'kiln', 560, null, async () => { await panel('tree'); await until('what waits', (s) => run(s) && P(s).run.waiting.length && P(s).shown?.tree?.length); await sleep(500); }],
  ['bench-no-run', 'attic', 560, null, () => until('nothing going', (s) => P(s).state === 'idle')],
  // No pair in the web's set: the card open, Pause's popover, a person's transcript.
  ['bench-card', 'kiln', 560, null, async () => { const s = await until('what waits', (x) => run(x) && P(x).run.waiting.length); if (s) { await panel('tree'); await panel('card', P(s).run.waiting[0].key); await sleep(500); } }],
  ['bench-pause', ...bench('tree', 560, async () => { await panel('pause'); await sleep(500); })],
  ['bench-over', ...bench('tree', 560, async () => { for (const r of P(await state()).run.rows) { await panel('tree'); await panel('row', r); await sleep(250); if (P(await state()).over) break; } await sleep(1500); })],
];

try {
  await d.send({ cmd: 'resize', w: 1440, h: 900 });
  await ui('check-server', FRONT);
  await until('the login step', (s) => s.signinStep === 'Login');
  await ui('sign-in-password', FRONT, seed.password, totpNow(seed.secret));
  await until('signed in', (s) => s.signedIn && s.online, 30000);
  await ui('usage-clock', 'off');
  await fetch(`${FRONT}/__shots`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scene: '4a' }) });
  await ui('tab', 'workbench');
  for (const [name, project, px, beside, how] of STATES) {
    if (only.length && !only.some((o) => (o.endsWith('*') ? name.startsWith(o.slice(0, -1)) : o === name))) continue;
    if ((await state()).project !== project) { await ui('select-project', project); await until(project, (s) => s.project === project && P(s).project === project); }
    await wide(px, beside);
    await how();
    await d.send({ cmd: 'mouse', kind: 'move', x: 5, y: 890 });
    await picture(name);
    await panel('close'); await panel('back');
    if (exited) throw new Error('The client ended by itself.');
  }
} finally { app.kill(); await sleep(200); }

process.exit(0);
