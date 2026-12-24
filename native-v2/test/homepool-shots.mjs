#!/usr/bin/env node
// The native half of Homepool's and Info's picture pairs (docs/build/
// redesign-8-cloud.md, job AG): the client signed in to the shots front
// (test/tools/shots-server.mjs) with each tab in each state of the web's rows
// `homepool*` and `info*` (test/tools/shots-states-4b.mjs), a picture of the window as
// screens/redesign-8/cloud/AG/<name>-native.png (the row marked small also
// <name>-1024-native.png). Invented data only.
//
//   node native-v2/test/tools/shots-server.mjs up 4784        (it prints the front's address)
//   CRUNDI_TEST_PORT=4782 NATIVE_BIN=… VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/lvp_icd.json dbus-run-session -- \
//     xvfb-run -a -s "-screen 0 1600x1000x24" node native-v2/test/homepool-shots.mjs http://127.0.0.1:<front> [name …]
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
if (!FRONT || !PORT || !BIN) { console.error('usage: CRUNDI_TEST_PORT=… NATIVE_BIN=… node test/homepool-shots.mjs <front> [name …]'); process.exit(2); }
virtualOnly();
// (What the seed made and how to sign in.)
const seed = (await (await fetch(`${FRONT}/__shots`)).json()).session;
const DIR = process.env.PAIRS_DIR || fileURLToPath(new URL('../screens/redesign-8/cloud/AG/', import.meta.url));
mkdirSync(DIR, { recursive: true });

const configDir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-hpshots-'));
process.on('exit', () => { try { rmSync(configDir, { recursive: true, force: true }); } catch { /* gone */ } });
const log = createWriteStream(join(tmpdir(), 'crundi-v2-homepool-shots.log'), { flags: 'a' });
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
await scene('4b-plain');
await ui('check-server', FRONT);
await until('the login step', (s) => s.signinStep === 'Login');
await ui('sign-in-password', FRONT, seed.password, totpNow(seed.secret));
await until('signed in', (s) => s.signedIn && s.online, 30000);
await ui('usage-clock', 'off');
await ui('select-project', 'harbour');
await until('Harbour open', (s) => s.project === 'harbour');
// ─── The tabs' states ───
const hp = (s) => s.areas?.ops?.homepool || {};
const info = (s) => s.areas?.ops?.info || {};
const act = (n, ...args) => ui(`ops:homepool-${n}`, ...args.map(String));
const chain = (...steps) => async () => { for (const f of steps) await f(); };
const ESC = () => d.send({ cmd: 'key', text: 'Escape', mods: [] });
const dialog = () => until('a dialog', (s) => s.dialog || hp(s).modal || info(s).modal);
/** The middle of what has these words, right of its row: its "…". */
const more = async (words, x = 1163) => { const f = await ui('find', words); await d.send({ cmd: 'mouse', kind: 'click', x, y: f.y + f.h / 2 + 9 }); await sleep(400); };
const click = (x, y) => () => d.send({ cmd: 'mouse', kind: 'click', x, y });
const down = (x, y, by) => () => d.send({ cmd: 'mouse', kind: 'wheel', x, y, dy: -by });

/** What this PC's node says of itself, as the web's scenes have it (never the machine this runs on). */
const at = (m) => new Date(Date.now() - m * 6e4).toTimeString().slice(0, 5);
const PC = () => ({ configured: true, enabled: true, server: FRONT, state: 'connected', name: 'desk-pc', deviceId: 'dev-1', node: { id: 'n-desk', name: 'Desk PC', network: 'home', networkName: 'Home' }, publicIp: '203.0.113.7', connectedAt: Date.now() - 7200e3, streams: 2, bytesUp: 1e8, bytesDown: 4e8,
  serverView: { slots: 3, bytesToday: 3e8, connsToday: 80, keys: ['tide-reader'] }, log: [[120, 'connected'], [115, 'slot 1 bound to Desk PC'], [40, 'slot 2 bound to Desk PC']].map(([m, t]) => `${at(m)} ${t}`) });
const pc = (v) => async () => { await act('local', 'false'); await act('pc-is', JSON.stringify(v())); await sleep(400); };
const shared = pc(PC), notShared = pc(() => ({ configured: false, name: 'desk-pc', deviceId: 'dev-1' })), none = pc(() => null);
const part = (t) => () => act('tab', t);
const key = (id, what = 'open') => async () => { await act('tab', 'access'); await act('key', what, id); await sleep(500); };
const add = (what) => chain(() => act('add', what), () => sleep(500));
const form = (...pairs) => async () => { for (const [k, v] of pairs) { await act('sheet', k, v); await sleep(200); } };
const later = (ms) => () => sleep(ms);

// [name, how, { scene, small, undo, tab }]
const HOMEPOOL = [
  ['homepool', chain(shared, part('networks')), { small: true, undo: none }],
  ['homepool-web', part('networks')],
  ['homepool-node-menu', chain(part('networks'), () => more('Pocket phone'))],
  ['homepool-add', chain(part('networks'), click(1395, 107))],
  ['homepool-this-pc-log', chain(shared, part('networks'), () => act('pc', 'log')), { undo: chain(() => act('pc', 'log'), none) }],
  ['homepool-not-shared', chain(notShared, part('networks')), { undo: none }],
  ['homepool-requests', part('requests'), { scene: '4b-homepool-asked' }],
  ['homepool-change', chain(part('requests'), async () => act('request', 'change', hp(await state()).requests[0].id), later(500)), { scene: '4b-homepool-asked', undo: () => act('back') }],
  ['homepool-refuse', chain(part('requests'), async () => act('request', 'refuse', hp(await state()).requests[0].id), dialog), { scene: '4b-homepool-asked' }],
  ['homepool-keys', part('access')],
  ['homepool-key', key('k-tides'), { undo: () => act('back') }],
  ['homepool-key-chat', async () => { const k = hp(await state()).keys.find((x) => x.name === 'Read the notices'); await key(k.id)(); }, { undo: () => act('back') }],
  ['homepool-form', add('access'), { undo: () => act('back') }],
  ['homepool-form-end', chain(key('k-tides', 'edit'), down(748, 500, 3000), later(400)), { undo: () => act('back') }],
  ['homepool-form-errors', chain(add('access'), () => act('edit', 'ok'), later(400)), { undo: () => act('back') }],
  ['homepool-node', chain(part('networks'), add('node'), dialog)],
  ['homepool-node-once', chain(part('networks'), add('node'), dialog, form(['name', 'Kitchen box'], ['ok', '']), () => until('its code', (s) => hp(s).once))],
  ['homepool-secret-once', chain(key('k-tides', 'reissue'), dialog, () => ui('dialog-answer', 'true'), () => until('its secret', (s) => hp(s).once))],
  ['homepool-activity', part('activity')],
  ['homepool-empty', part('networks'), { scene: '4b-no-homepool' }],
].map(([n, how, o]) => [n, how, { tab: 'homepool', ...o }]);
/** The page scrolled until these words stand near its top, as the web's pictures have it. */
const to = (words) => async () => {
  const wheel = (dy) => d.send({ cmd: 'mouse', kind: 'wheel', x: 1100, y: 500, dy: -dy }).then(() => sleep(300));
  await wheel(-9000);
  for (let i = 0; i < 12; i++) { const f = await ui('find', words); if (f?.ok && Math.abs(f.y - 146) < 3) return; await wheel(f?.ok ? f.y - 146 : 400); }
};
const iact = (a, arg = '') => ui('ops:info-act', a, String(arg));
const field = (...pairs) => async () => { for (const [k, v] of pairs) { await ui('ops:info-field', k, v); await sleep(200); } };
/** A grant's id, by whose it is and in which project. */
const grant = async (who, project) => info(await state()).collab.people.find((p) => p.name === who).grants.find((g) => g.project === project).id;
const people = to('Collaborators');
const INFO = [
  ['info', later(600), { small: true }],
  ['info-people', people],
  ['info-merge', chain(people, async () => iact('collab-merge-owner', await grant('Sam', 'Harbour')), dialog)],
  ['info-merge-conflict', chain(people, async () => iact('collab-merge-owner', await grant('Ines', 'Harbour')), dialog)],
  ['info-invite', chain(people, () => iact('inv-open'), dialog)],
  ['info-passcode', chain(people, () => iact('inv-open'), dialog, field(['name', 'Ibrahim'], ['projects', 'harbour'], ['ok', '']), () => until('the passcode', (s) => info(s).cred)), { undo: () => iact('cred-close') }],
  ['info-forwards', to('Forwards')],
  ['info-log', () => iact('log-open'), { undo: () => iact('log-back') }],
].map(([n, how, o]) => [n, how, { tab: 'info', ...o }]);

let now = '4b-plain';
for (const [name, how, { scene: sc = '4b-plain', small, undo, tab }] of [...HOMEPOOL, ...INFO]) {
  if (only.length && !only.some((o) => (o.endsWith('*') ? name.startsWith(o.slice(0, -1)) : o === name))) continue;
  if (sc !== now) { await scene(sc); now = sc; await sleep(600); }
  for (const size of small ? [[1440, 900], [1024, 700]] : [[1440, 900]]) {
    await d.send({ cmd: 'resize', w: size[0], h: size[1] });
    await ui('tab', 'workbench');
    await until('connected', (s) => s.online, 20000);
    await ui('tab', tab);
    await until('its data', (s) => (tab === 'info' ? info(s).sys?.ready : hp(s).state === 'data'));
    await sleep(900);
    // (The pointer off the tab.)
    await d.send({ cmd: 'mouse', kind: 'move', x: 5, y: size[1] - 5 });
    if (how) await how();
    await sleep(900);
    await picture(size[0] === 1440 ? `${name}-native` : `${name}-${size[0]}-native`);
    await ESC(); await sleep(300);
    if (undo) await undo();
    await ui('dialog-answer', 'true'); await sleep(200);
    await ESC();
  }
}
await d.send({ cmd: 'resize', w: 1440, h: 900 });
await scene('base');
try { app.kill(); } catch { /* gone */ }
d.close();
process.exit(0);
