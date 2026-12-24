#!/usr/bin/env node
// The native half of a factory run's picture pairs (docs/build/redesign-8-cloud.md, job AD): the client signed in to
// the shots front (test/tools/shots-server.mjs), each run opened in the Factories tab as in the web's row of the same
// name (test/tools/shots-states-4a.mjs, `run*`), a picture of the window as
// screens/redesign-8/cloud/AD/<name>-native.png (`#run` and `#detail` also at 1024 by 700). The web's halves are in
// screens/redesign-8/web, or made by test/tools/web-shots.mjs.
//
//   node test/tools/shots-server.mjs up 4784        (it says where the front is)
//   CRUNDI_TEST_PORT=4792 NATIVE_BIN=… dbus-run-session -- xvfb-run -a -s "-screen 0 1600x1000x24" node test/factory-run-shots.mjs <front> [name …]
//   node test/tools/shots-server.mjs down 4784
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, createWriteStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { totpNow } from '../../src/auth-password.js';
import { driver, sleep } from './lib.mjs';
import { virtualOnly } from './virtual.mjs';
import { grabAt } from './tools/xwin.mjs';

const [FRONT, ...only] = process.argv.slice(2);
const PORT = Number(process.env.CRUNDI_TEST_PORT || 0), BIN = process.env.NATIVE_BIN;
if (!FRONT || !PORT || !BIN) { console.error('usage: CRUNDI_TEST_PORT=… NATIVE_BIN=… node test/factory-run-shots.mjs <front> [name …]'); process.exit(2); }
virtualOnly();
const seed = (await (await fetch(`${FRONT}/__shots`)).json()).session;
// (The runs the seed made: shots-4a.json beside the server's own session file.)
const RUNS = JSON.parse(readFileSync(join(tmpdir(), `crundi-devtest-${Number(new URL(FRONT).port) - 4}`, 'shots-4a.json'), 'utf8'));
const DIR = process.env.PAIRS_DIR || process.env.SCREENS_DIR || fileURLToPath(new URL('../screens/redesign-8/cloud/AD/', import.meta.url));
mkdirSync(DIR, { recursive: true });

const configDir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-adshots-'));
process.on('exit', () => { try { rmSync(configDir, { recursive: true, force: true }); } catch { /* gone */ } });
const log = createWriteStream(join(tmpdir(), `crundi-v2-factory-run-shots-${PORT}.log`));
const env = { ...process.env, CRUNDI_TEST_PORT: String(PORT), CRUNDI_CONFIG_DIR: configDir, CRUNDI_OPEN_URL_FILE: join(configDir, 'open-url.txt') };
delete env.WAYLAND_DISPLAY;
let exited = false;
const app = spawn(BIN, [], { env, stdio: ['ignore', 'pipe', 'pipe'] });
app.stdout.pipe(log); app.stderr.pipe(log);
app.on('exit', () => { exited = true; });
const d = await driver(PORT, () => !exited);
const state = async () => (await d.send({ cmd: 'state' })).state || {};
const ui = (n, ...args) => d.send({ cmd: 'ui', name: n, args });
const run = (...args) => ui('planning:factories-run', ...args);
const V = (s) => s.planningArea.factories.viewer;
async function until(what, test, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const s = await state(); try { if (test(s)) return s; } catch { /* not yet */ } await sleep(150); }
  console.log(`(not seen: ${what})`, JSON.stringify((await state()).planningArea?.factories?.viewer)?.slice(0, 900));
  return null;
}
async function picture(name) {
  await ui('toasts-clear');
  await sleep(300);
  const w = (await state()).window;
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', `${w.w}x${w.h}`, '-i', `${process.env.DISPLAY}+${grabAt(w)}`, '-frames:v', '1', join(DIR, `${name}.png`)]);
  console.log(`ok    ${name}.png (${w.w}x${w.h})`);
}

const person = async (who) => V(await state()).nodes.find((n) => n.id === who || n.who === who)?.id;
const detail = async () => { await run('detail'); await until('Detail', (s) => V(s).view === 'detail'); };
// [name, project, the run, how, small]
const STATES = [
  ['run', 'orchard', 'site', null, true],
  ['run-step', 'orchard', 'site', async () => { await run('step', await person('planner')); await until('the step', (s) => V(s).step); }],
  ['run-waiting', 'kiln', 'kiln'],
  ['run-paused', 'ferry', 'ferry'],
  ['run-crashed', 'loom', 'loom'],
  ['run-finished', 'mill', 'mill'],
  ['run-diff', 'mill', 'mill', async () => { await detail(); await run('press', 'diff'); await until('the diff', (s) => V(s).diff?.lines); }],
  ['run-pause-choice', 'orchard', 'site', () => run('pause')],
  ['run-replay', 'orchard', 'site', () => run('at', '34')],
  ['run-transcript', 'orchard', 'site', async () => { await run('press', await person('basketdev')); await until('the transcript', (s) => V(s).transcript); await sleep(1200); }],
  ['run-detail', 'orchard', 'site', detail, true],
  ['run-lanes', 'orchard', 'site', async () => { await detail(); await run('dept', 'Shop lead'); }],
];

try {
  await d.send({ cmd: 'resize', w: 1440, h: 900 });
  await ui('check-server', FRONT);
  await until('the login step', (s) => s.signinStep === 'Login');
  await ui('sign-in-password', FRONT, seed.password, totpNow(seed.secret));
  await until('signed in', (s) => s.signedIn && s.online, 30000);
  await ui('usage-clock', 'off');
  await fetch(`${FRONT}/__shots`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scene: '4a' }) });
  for (const [name, project, key, how, small] of STATES) {
    if (only.length && !only.some((o) => (o.endsWith('*') ? name.startsWith(o.slice(0, -1)) : o === name))) continue;
    for (const [w, h] of small ? [[1440, 900], [1024, 700]] : [[1440, 900]]) {
      await d.send({ cmd: 'resize', w, h });
      if ((await state()).project !== project) { await ui('select-project', project); await until(project, (s) => s.project === project); }
      await ui('tab', 'factories');
      await ui('planning:factories-act', 'open-run', RUNS[key], '');
      await until(name, (s) => V(s).id === RUNS[key] && V(s).came);
      await sleep(1800);
      await how?.();
      await sleep(900);
      await d.send({ cmd: 'mouse', kind: 'move', x: 5, y: h - 5 });
      await picture(w === 1440 ? `${name}-native` : `${name}-${w}-native`);
      await run('pause-close');
      await ui('planning:factories-act', 'sub-back', '', '');
      await until('closed', (s) => !V(s));
    }
    if (exited) throw new Error('The client ended by itself.');
  }
} finally { app.kill(); await sleep(200); }

process.exit(0);
