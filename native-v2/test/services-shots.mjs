#!/usr/bin/env node
// The native half of the Services tab's picture pairs (docs/build/
// redesign-8-cloud.md, job W): the client signed in to the shots front
// (test/tools/shots-server.mjs) with the tab in each state of the web's rows
// `services*` (test/tools/shots-states-4b.mjs), a picture of the window as
// screens/redesign-8/cloud/W/<name>-native.png (the row marked small also
// <name>-1024-native.png). Invented data only.
//
//   node native-v2/test/tools/shots-server.mjs up 4784        (it prints the front's address)
//   CRUNDI_TEST_PORT=4782 NATIVE_BIN=… VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/lvp_icd.json dbus-run-session -- \
//     xvfb-run -a -s "-screen 0 1600x1000x24" node native-v2/test/services-shots.mjs http://127.0.0.1:<front> [name …]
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
if (!FRONT || !PORT || !BIN) { console.error('usage: CRUNDI_TEST_PORT=… NATIVE_BIN=… node test/services-shots.mjs <front> [name …]'); process.exit(2); }
virtualOnly();
// (What the seed made and how to sign in.)
const seed = (await (await fetch(`${FRONT}/__shots`)).json()).session;
const DIR = process.env.PAIRS_DIR || fileURLToPath(new URL('../screens/redesign-8/cloud/W/', import.meta.url));
mkdirSync(DIR, { recursive: true });

const configDir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-svcshots-'));
process.on('exit', () => { try { rmSync(configDir, { recursive: true, force: true }); } catch { /* gone */ } });
const log = createWriteStream(join(tmpdir(), 'crundi-v2-services-shots.log'), { flags: 'a' });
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
const TAB = 'services';
await ui('tab', TAB);
await scene('4b-plain');
await ui('check-server', FRONT);
await until('the login step', (s) => s.signinStep === 'Login');
await ui('sign-in-password', FRONT, seed.password, totpNow(seed.secret));
await until('signed in', (s) => s.signedIn && s.online, 30000);
await ui('usage-clock', 'off');
await ui('select-project', 'harbour');
await until('Harbour open', (s) => s.project === 'harbour');
await ui('tab', TAB);
await sleep(1500);

// ─── The tab's states ───
const svc = (s) => s.areas?.ops?.services || {};
const act = (n, ...args) => ui(`ops:services-${n}`, ...args.map(String));
const KEY = (n) => `harbour:${n}`;
const service = (n) => async () => { await act('open', KEY(n)); await until(`${n} open`, (s) => svc(s).sel === KEY(n)); await sleep(700); };
const dialog = () => until('a dialog', (s) => s.dialog || svc(s).form);
const chain = (...steps) => async () => { for (const f of steps) await f(); };
const ESC = () => d.send({ cmd: 'key', text: 'Escape', mods: [] });

// [name, how, scene, small, undo]
const STATES = [
  ['services', service('tides'), '4b-plain', true],
  ['services-all', chain(service('api'), () => act('scope', 'all'), () => sleep(500)), '4b-plain', false, () => act('scope', 'one')],
  ['services-menu', chain(service('tides'), () => d.send({ cmd: 'mouse', kind: 'click', x: 1417, y: 155 }))],
  ['services-crashed', service('mailer')],
  ['services-log', chain(service('mailer'), () => act('act', 'logs', KEY('mailer')))],
  ['services-address', chain(service('nightly-report'), () => act('expose', KEY('nightly-report'), 'subdomain'), dialog)],
  ['services-publish', chain(service('nightly-report'), () => act('expose', KEY('nightly-report'), 'subdomain'), dialog, () => act('edit-public', 'true'), () => act('edit-save'), () => until('the question', (s) => s.dialog)), '4b-plain', false, async () => { await ui('dialog-answer', 'false', ''); await sleep(300); await act('edit-cancel'); }],
  ['services-port', chain(service('tides'), () => act('act', 'port', KEY('tides')), dialog)],
  ['services-off', chain(service('tides'), () => act('expose', KEY('tides'), 'off'), dialog)],
  ['services-delete', chain(service('tides'), () => act('act', 'delete', KEY('tides')), dialog)],
  ['services-register', chain(() => act('register-open'), dialog)],
  ['services-forward', async () => { await press('What to do with hook'); }],
  ['services-add-forward', chain(() => act('add-forward', '0', ''), dialog, () => act('edit-name', 'my_app')), '4b-plain', false, async () => { await act('edit-cancel'); await sleep(300); await ui('dialog-answer', 'true', ''); }],
  ['services-collaborator', service('api'), '4b-collaborator'],
  ['services-collaborator-theirs', service('tides'), '4b-collaborator'],
  ['services-empty', null, '4b-no-services'],
  ['services-asked-owner', () => act('register', 'buoys', 'node buoys.js'), '4b-asked-owner'],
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
    await act('load');
    await until('the list', (s) => svc(s).loaded && !svc(s).loading);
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
