#!/usr/bin/env node
// The native half of delivery 2's parked and chooser pictures
// (docs/build/redesign-8-2.md 10, P2e; rows 29 to 31 of
// test/tools/shots-states-2.mjs): the client signed in to the shots front
// (test/tools/shots-server.mjs), the row's pane alone in the workbench (or
// as low or as wide as the web's row says), the row's scene set on the
// front, then what the web's row does, through the driver; a picture of the
// window as screens/redesign-8/2/<name>-native.png (a row marked small also
// <name>-1024-native.png).
//
//   tools/pc-run.sh node test/tools/shots-server.mjs up 4592        (it prints the front's address; it takes 4592 to 4596)
//   CRUNDI_TEST_PORT=4597 NATIVE_BIN=… tools/pc-run.sh dbus-run-session -- xvfb-run -a -s "-screen 0 1600x1000x24" node test/parked-shots.mjs http://127.0.0.1:<front> [name …]
//   tools/pc-run.sh node test/tools/shots-server.mjs down 4592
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
if (!FRONT || !PORT || !BIN) { console.error('usage: CRUNDI_TEST_PORT=… NATIVE_BIN=… node test/parked-shots.mjs <front> [name …]'); process.exit(2); }
virtualOnly();
const seed = (await (await fetch(`${FRONT}/__shots`)).json()).session;
const DIR = process.env.PAIRS_DIR || fileURLToPath(new URL('../screens/redesign-8/2/', import.meta.url));
mkdirSync(DIR, { recursive: true });

const configDir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-parkedshots-'));
process.on('exit', () => { for (const d of [configDir]) try { rmSync(d, { recursive: true, force: true }); } catch { /* gone */ } });
const log = createWriteStream(join(tmpdir(), 'crundi-v2-parked-shots.log'), { flags: 'a' });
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
async function picture(file) {
  await ui('toasts-clear');
  // (The pointer off the window's rows: nothing hovered in the picture.)
  await d.send({ cmd: 'mouse', kind: 'move', x: 2, y: 2 });
  await sleep(400);
  const w = (await state()).window;
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', `${w.w}x${w.h}`, '-i', `${process.env.DISPLAY}+${grabAt(w)}`, '-frames:v', '1', join(DIR, `${file}.png`)]);
  console.log(`ok    ${file}.png (${w.w}x${w.h})`);
}

await d.send({ cmd: 'resize', w: 1440, h: 900 });
await ui('check-server', FRONT);
await until('the login step', (s) => s.signinStep === 'Login');
await ui('sign-in-password', FRONT, seed.password, totpNow(seed.secret));
await until('signed in', (s) => s.signedIn && s.online, 30000);
await ui('usage-clock', 'off');
await ui('select-project', 'lantern');
await until('Lantern open', (s) => s.project === 'lantern');
await ui('tab', 'workbench');
await sleep(1500);

const chatKey = (id) => `live:${id}`;
const SHORT = chatKey(seed.parkedShort), LONG = chatKey(seed.parkedLong), SHELL = `park:${seed.parkedShell}`, LAUNCH = 'pend:1';
/** The web's layouts: the pane alone; `low` px tall over an empty leaf (of
 *  the web's 804); `wide` px wide beside an empty leaf. */
async function lay(key, o = {}) {
  const g = (await state()).grid || { w: 1344, h: 804 };
  let root = { t: 'leaf', _id: 1, key };
  if (o.low) { const a = (100 * o.low) / 804; root = { t: 'split', _id: 1, dir: 'col', sizes: [a, 100 - a], kids: [{ t: 'leaf', _id: 2, key }, { t: 'leaf', _id: 3, key: null }] }; }
  if (o.wide) { const a = (100 * o.wide) / (g.w - 7); root = { t: 'split', _id: 1, dir: 'row', sizes: [a, 100 - a], kids: [{ t: 'leaf', _id: 2, key }, { t: 'leaf', _id: 3, key: null }] }; }
  await ui('wb-layout', JSON.stringify({ root, next_id: 4 }));
  await sleep(900);
}
const chain = (...fns) => async () => { for (const f of fns) await f(); };
const parked = (what, test = (p) => p?.why) => until(what, (s) => test(s.log?.parked), 10000);
const chooser = (test) => chain(() => ui('resume-open'), () => until('the chooser', (s) => test(s.log?.resume?.picker), 10000), () => sleep(500));
const ready = (p) => p?.shown && !p.loading;

// [name, key, how, scene, { low, wide, small }]: as shots-states-2.mjs's rows 29 to 31.
const STATES = [
  ['parked-short', SHORT, () => parked('the card'), 'parked-short', { small: true }],
  ['parked-long', LONG, () => parked('the long card', (p) => p?.long), 'parked-long', { small: true }],
  ['parked-refused', SHORT, chain(() => parked('the card'), () => ui('park-resume', 'resume'), () => parked('the refusal', (p) => p?.error)), 'parked-refused', { small: true }],
  ['parked-330', LONG, () => parked('the card, folded once', (p) => p?.variant === 1), 'parked-long', { low: 320 }],
  ['parked-210', LONG, () => parked('the card, folded twice', (p) => p?.variant === 2), 'parked-long', { low: 236 }],
  ['parked-narrow', LONG, () => parked('the card'), 'parked-long', { wide: 316 }],
  ['parked-terminal', SHELL, () => until('the shell\'s card and screen', (s) => (s.parkedPanes || []).some((p) => p.why && p.screen), 10000), 'parked-shell', { small: true }],
  ['parked-peek', LONG, chain(() => parked('the transcript in', (p) => p?.canPeek), () => ui('peek', 'on'), () => parked('Peek', (p) => p?.peek)), 'parked-long'],
  ['chooser', LAUNCH, chooser((p) => ready(p) && p.rows?.length), 'launch-here'],
  ['chooser-long', LAUNCH, chain(chooser((p) => ready(p) && p.rows?.length), async () => { const p = (await state()).log.resume.picker; await ui('resume-pick', String(p.rows.findIndex((r) => r.long))); }, () => until('the long step', (s) => s.log?.resume?.picker?.long, 6000)), 'launch-here'],
  ['chooser-failed', LAUNCH, chooser((p) => ready(p) && p.error), 'chooser-failed'],
  // (Last: its resume is never answered, and the card stays busy.)
  ['parked-resuming', LONG, chain(() => parked('the card'), async () => ui('park-resume', (await state()).log.parked.primary), () => parked('busy', (p) => p?.busy)), 'parked-resuming'],
];

for (const [name, key, how, sc, o = {}] of STATES) {
  if (only.length && !only.some((x) => (x.endsWith('*') ? name.startsWith(x.slice(0, -1)) : x === name))) continue;
  for (const size of o.small ? [[1440, 900], [1024, 700]] : [[1440, 900]]) {
    await d.send({ cmd: 'resize', w: size[0], h: size[1] });
    await scene(sc);
    await ui('tab', 'workbench');
    await sleep(1200);
    await lay(key, o);
    if (how) await how();
    await sleep(700);
    await picture(size[0] === 1440 ? `${name}-native` : `${name}-${size[0]}-native`);
    await ui('resume-cancel');
    await ui('peek', 'off');
    await ui('park-dismiss');
    await d.send({ cmd: 'key', text: 'Escape', mods: [] });
  }
}
await d.send({ cmd: 'resize', w: 1440, h: 900 });
await scene('base');
try { app.kill(); } catch { /* gone */ }
d.close();
process.exit(0);
