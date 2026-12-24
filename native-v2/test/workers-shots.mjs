#!/usr/bin/env node
// The native half of the Workers tab's picture pairs (docs/build/
// redesign-8-cloud.md, job AF): the client signed in to the shots front
// (test/tools/shots-server.mjs) with the tab in each state of the web's rows
// `workers*` (test/tools/shots-states-4b.mjs), a picture of the window as
// screens/redesign-8/cloud/AF/<name>-native.png (the row marked small also
// <name>-1024-native.png). Invented data only.
//
//   node native-v2/test/tools/shots-server.mjs up 4784        (it prints the front's address)
//   CRUNDI_TEST_PORT=4782 NATIVE_BIN=… VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/lvp_icd.json dbus-run-session -- \
//     xvfb-run -a -s "-screen 0 1600x1000x24" node native-v2/test/workers-shots.mjs http://127.0.0.1:<front> [name …]
//   node native-v2/test/tools/shots-server.mjs down 4784
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, createWriteStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { totpNow } from '../../src/auth-password.js';
import { check, counts, driver, sleep } from './lib.mjs';
import { virtualOnly } from './virtual.mjs';
import { grabAt } from './tools/xwin.mjs';

const [FRONT, ...only] = process.argv.slice(2);
const PORT = Number(process.env.CRUNDI_TEST_PORT || 0), BIN = process.env.NATIVE_BIN;
if (!FRONT || !PORT || !BIN) { console.error('usage: CRUNDI_TEST_PORT=… NATIVE_BIN=… node test/workers-shots.mjs <front> [name …]'); process.exit(2); }
virtualOnly();
// (What the seed made and how to sign in.)
const seed = (await (await fetch(`${FRONT}/__shots`)).json()).session;
const DIR = process.env.PAIRS_DIR || fileURLToPath(new URL('../screens/redesign-8/cloud/AF/', import.meta.url));
mkdirSync(DIR, { recursive: true });

const configDir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-wkshots-'));
process.on('exit', () => { try { rmSync(configDir, { recursive: true, force: true }); } catch { /* gone */ } });
const log = createWriteStream(join(tmpdir(), 'crundi-v2-workers-shots.log'), { flags: 'a' });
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
const TAB = 'workers';
await ui('tab', TAB);
// (What a server can do is read at sign-in: the older server's picture is taken in a run of its own.)
const OLD = 'workers-old-server', FIRST = only.join() === OLD ? '4b-old-workers' : '4b-plain';
await scene(FIRST);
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
const wk = (s) => s.areas?.ops?.workers || {};
const act = (n, ...args) => ui(`ops:workers-${n}`, ...args.map(String));
/** A PC's page, once its storage is known. */
const pc = (name, ready = (p) => p.storage.state !== 'loading') => async () => {
  const row = wk(await until(name, (s) => wk(s).rows?.some((r) => r.name === name)))?.rows?.find((r) => r.name === name);
  await act('open', row?.id);
  await until(`${name} open`, (s) => wk(s).sel === row?.id && wk(s).page && ready(wk(s).page));
  await sleep(600);
};
const chain = (...steps) => async () => { for (const f of steps) await f(); };
/** The page's wheel, over its middle. */
const down = (dy) => async () => { const w = (await state()).window; await d.send({ cmd: 'mouse', kind: 'wheel', x: w.w * 0.65, y: w.h / 2, dy }); await sleep(500); };
/** Scroll until these words stand near the page's top. */
const to = (words, at = 192) => async () => {
  await down(20000)(); // (words above what is seen are not found: from the top)
  for (let i = 0; i < 6; i++) {
    const f = await ui('find', words);
    if (f?.ok && Math.abs(f.y - at) < 12) return;
    const was = wk(await state()).scroll;
    await down(f?.ok ? at - f.y : -600)();
    if (wk(await state()).scroll === was) return;
  }
};
const COPY = { over: 'crundi@a1f3', old: 'crundi@a3c4', lost: 'crundi@a4d5', plain: 'plain@copy-b1e2' };
/** The ids of copies, by how their folders begin. */
const copies = async (...keys) => { const all = (wk(await state()).page?.storage?.groups || []).flatMap((g) => g.copies); return keys.map((k) => all.find((c) => c.folder.startsWith(COPY[k]))?.id); };
const sheet = () => until('a dialog', (s) => s.dialog || wk(s).sheet);
const STUDIO = pc('Studio PC'), COPIES = to('Storage'), LIST = to('Fix the login form', 300);
const closeSheet = async () => { await act('sheet', 'cancel'); await sleep(200); };
const ESC = () => d.send({ cmd: 'key', text: 'Escape', mods: [] });

// [name, how, scene, small, undo]
const STATES = [
  ['workers', STUDIO, '4b-plain', true],
  ['workers-storage', chain(STUDIO, COPIES), '4b-plain', true],
  ['workers-copies', chain(STUDIO, LIST)],
  ['workers-copy-menu', chain(STUDIO, LIST, async () => { const f = await ui('find', 'Old experiment'); await d.send({ cmd: 'mouse', kind: 'click', x: f.x + 300, y: f.y + f.h / 2 }); })],
  ['workers-chosen', chain(STUDIO, LIST, async () => { for (const c of await copies('over', 'old', 'plain')) await act('choose', c, 'true'); }, down(-200)), '4b-plain', false, () => act('choose-none')],
  ['workers-remove-chosen', chain(STUDIO, LIST, async () => act('ask', 'copies', ...await copies('over', 'old', 'lost')), sheet), '4b-plain', false, closeSheet],
  ['workers-remove-typed', chain(STUDIO, LIST, async () => act('ask', 'copies', ...await copies('old')), sheet), '4b-plain', false, closeSheet],
  ['workers-free', chain(STUDIO, COPIES, () => act('ask', 'free'), sheet), '4b-plain', false, closeSheet],
  ['workers-caches', chain(STUDIO, COPIES, () => act('ask', 'caches'), sheet), '4b-plain', false, closeSheet],
  ['workers-cleaning', chain(STUDIO, COPIES), '4b-worker-cleaning'],
  ['workers-cleaned', chain(STUDIO, COPIES), '4b-worker-cleaned'],
  ['workers-measuring', chain(STUDIO, COPIES), '4b-worker-measuring'],
  ['workers-partial', chain(STUDIO, COPIES), '4b-worker-partial'],
  ['workers-offline', pc('Laptop')],
  ['workers-offline-storage', chain(pc('Laptop'), COPIES)],
  ['workers-needs-update', chain(pc('Build box'), COPIES)],
  ['workers-revoked', pc('Old desktop')],
  [OLD, chain(STUDIO, COPIES, async () => check('an older server says so', wk(await state()).page?.storage?.state === 'no-server')), '4b-old-workers'],
  ['workers-add', chain(STUDIO, () => act('add'), async () => { for (let i = 0; i < 40 && !wk(await state()).adding?.code; i++) await sleep(100); }), '4b-plain', false, () => act('add-close')],
  ['workers-jobs', chain(STUDIO, async () => { const j = wk(await state()).page?.jobs?.list?.find((x) => x.command.includes('cargo build')); await act('job', j?.id); }, to('Jobs'))],
  ['workers-terminal', chain(STUDIO, () => act('term'), () => sleep(1200)), '4b-plain', false, () => act('term-close')],
  ['workers-history', chain(STUDIO, () => act('history'), () => sleep(500), to('History'))],
  ['workers-revoke', chain(STUDIO, () => act('ask', 'revoke'), sheet), '4b-plain', false, () => ui('dialog-answer', 'false', '')],
  ['workers-empty', null, '4b-no-workers'],
];

let now = FIRST;
for (const [name, how, sc = '4b-plain', small, undo] of STATES) {
  if (only.length && !only.some((o) => (o.endsWith('*') ? name.startsWith(o.slice(0, -1)) : o === name))) continue;
  if (name === OLD && FIRST !== sc) { console.log(`(not taken here: ${OLD}, name it alone)`); continue; }
  if (sc !== now) { await scene(sc); now = sc; await sleep(600); }
  for (const size of small ? [[1440, 900], [1024, 700]] : [[1440, 900]]) {
    await d.send({ cmd: 'resize', w: size[0], h: size[1] });
    await ui('tab', 'workbench');
    await until('connected', (s) => s.online, 20000);
    await ui('tab', TAB);
    await act('load');
    await until('the list', (s) => wk(s).loaded);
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
const n = counts();
if (n.passed + n.failed) console.log(`${n.passed} passed, ${n.failed} failed`);
process.exit(n.failed ? 1 : 0);
