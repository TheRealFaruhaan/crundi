#!/usr/bin/env node
// The native half of the Secrets tab's and the Inbox's picture pairs (docs/build/
// redesign-8-cloud.md, job AH): the client signed in to the shots front
// (test/tools/shots-server.mjs) with each in the state of the web's rows
// `secrets*` and `inbox*` (test/tools/shots-states-4b.mjs), a picture of the window as
// screens/redesign-8/cloud/AH/<name>-native.png (the row marked small also
// <name>-1024-native.png). Invented data only.
//
//   node native-v2/test/tools/shots-server.mjs up 4784        (it prints the front's address)
//   CRUNDI_TEST_PORT=4782 NATIVE_BIN=… VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/lvp_icd.json dbus-run-session -- \
//     xvfb-run -a -s "-screen 0 1600x1000x24" node native-v2/test/secrets-shots.mjs http://127.0.0.1:<front> [name …]
//   node native-v2/test/tools/shots-server.mjs down 4784
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, createWriteStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { totpNow } from '../../src/auth-password.js';
import { PASSPHRASE } from '../../scripts/seed-tabs-try.mjs';
import { driver, sleep } from './lib.mjs';
import { virtualOnly } from './virtual.mjs';
import { grabAt } from './tools/xwin.mjs';

const [FRONT, ...only] = process.argv.slice(2);
const PORT = Number(process.env.CRUNDI_TEST_PORT || 0), BIN = process.env.NATIVE_BIN;
if (!FRONT || !PORT || !BIN) { console.error('usage: CRUNDI_TEST_PORT=… NATIVE_BIN=… node test/secrets-shots.mjs <front> [name …]'); process.exit(2); }
virtualOnly();
// (What the seed made and how to sign in.)
const seed = (await (await fetch(`${FRONT}/__shots`)).json()).session;
const DIR = process.env.PAIRS_DIR || fileURLToPath(new URL('../screens/redesign-8/cloud/AH/', import.meta.url));
mkdirSync(DIR, { recursive: true });

const configDir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-secshots-'));
process.on('exit', () => { try { rmSync(configDir, { recursive: true, force: true }); } catch { /* gone */ } });
const log = createWriteStream(join(tmpdir(), 'crundi-v2-secrets-shots.log'), { flags: 'a' });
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
/** The window, at its own size, off the virtual display. */
async function picture(file, soon) {
  if (!soon) { await ui('toasts-clear'); await sleep(400); }
  const st = await state(), w = st.window;
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', `${w.w}x${w.h}`, '-i', `${process.env.DISPLAY}+${grabAt(w)}`, '-frames:v', '1', join(DIR, `${file}.png`)]);
  console.log(`ok    ${file}.png (${w.w}x${w.h})`);
}


// What loaded once stays when a later answer fails: a list that cannot be read
// is seen in a run of its own, with that scene from the sign-in on.
const FAILS = '4b-inbox-gone';
let now = only.join() === 'inbox-could-not-load' ? FAILS : '4b-plain';
await d.send({ cmd: 'resize', w: 1440, h: 900 });
await scene(now);
await ui('check-server', FRONT);
await until('the login step', (s) => s.signinStep === 'Login');
await ui('sign-in-password', FRONT, seed.password, totpNow(seed.secret));
await until('signed in', (s) => s.signedIn && s.online, 30000);
await ui('usage-clock', 'off');
await ui('select-project', 'harbour');
await until('Harbour open', (s) => s.project === 'harbour');
await sleep(1000);

// ─── The states ───
const vault = (s) => s.areas?.ops?.vault || {};
const act = (n, ...args) => ui(`ops:vault-${n}`, ...args.map(String));
const form = () => until('the dialog', (s) => vault(s).form);
const chain = (...steps) => async () => { for (const f of steps) await f(); };
const key = (text) => d.send({ cmd: 'key', text, mods: [] });
const typed = (text) => async () => { await act('pin-type', text); await act('pin-submit'); };
const cancel = async () => { await act('pin-cancel'); await sleep(300); };
const STRIPE = 'STRIPE_TEST_KEY';
const secrets = [
  ['secrets-tab', null, { small: true }],
  ['secrets-unlock', chain(() => act('reveal', STRIPE), form), { undo: cancel }],
  ['secrets-shown', chain(() => act('reveal', STRIPE), form, typed(PASSPHRASE), () => until('the value', (s) => vault(s).secrets?.some((x) => x.shown)))],
  ['secrets-wrong', chain(() => act('reveal', STRIPE), form, typed('not that one'), () => until('refused', (s) => vault(s).form?.fields.lock.why)), { undo: cancel }],
  ['secrets-add', chain(() => act('add'), form), { undo: cancel }],
  ['secrets-edit', chain(() => act('edit', STRIPE), form), { undo: cancel }],
  ['secrets-old-pin', chain(() => act('reveal', 'GRAFANA_WEBHOOK_SECRET'), form, () => act('pin-type', '123')), { undo: cancel }],
  ['secrets-delete', chain(() => act('delete', 'DEPLOY_SSH_KEY'), () => until('the question', (s) => s.dialog)), { undo: () => ui('dialog-answer', 'false', '') }],
  ['secrets-request', () => until('the cards', (s) => vault(s).asks?.length), { scene: '4b-secret-asked' }],
  ['secrets-request-elsewhere', chain(() => ui('tab', 'kanban'), () => until('the dock', (s) => vault(s).dock), () => sleep(900)), { scene: '4b-secret-asked' }],
  ['secrets-empty', null, { scene: '4b-no-secrets' }],
  // Phase 2, E (row 10): a request with a 20-line reason (the card folds it, as a chat message folds).
  ['secrets-request-long', () => until('the cards', (s) => vault(s).asks?.length), { scene: '4b-secret-long', small: true }],
];
/** The tab opened anew, at its size. */
async function openSecrets() {
  await ui('tab', 'workbench');
  await until('connected', (s) => s.online, 20000);
  await ui('tab', 'secrets');
  await until('the secrets', (s) => vault(s).loaded);
}

// (The Inbox: the bars' buttons are pressed as one would, the rest by its own names.)
const box = (s) => s?.areas?.desktop?.inbox || {};
const mouse = (kind, x, y, o = {}) => d.send({ cmd: 'mouse', kind, x, y, ...o });
/** The conversation with these words in its row, open. */
const talk = (words) => async () => {
  const is = (t) => t.title === words || t.last === words;
  const t = box(await until(words, (s) => box(s).threads?.some(is)) || {}).threads?.find(is);
  await ui('desktop:inbox-open', t?.key || '');
  await until('its messages', (s) => box(s).open === t?.key && box(s).got);
  await sleep(500);
};
/** The words in it that have this, chosen from their first to their last. */
const choose = (words) => async () => { const f = await ui('find', words); if (!f?.ok) return console.log(`(not found: ${words})`); await mouse('drag', f.x + 1, f.y + 4, { toX: f.x + f.w - 1, toY: f.y + f.h - 4 }); };
const SEED = talk('Seed the try');
const inbox = [
  ['inbox', null, { small: true }],
  ['inbox-conversation', talk('A service stopped'), { small: true }],
  ['inbox-chat', SEED],
  ['inbox-chosen', chain(SEED, choose('Open the Notes tab: five pages'))],
  ['inbox-copied', chain(SEED, async () => { const f = await ui('find', 'npm install in the try'); await mouse('click', f.x + f.w - 38, f.y - 16); }), { soon: true }],
  ['inbox-delete', chain(SEED, () => ui('desktop:inbox-delete-thread'), () => until('the question', (s) => s.dialog)), { undo: () => ui('dialog-answer', 'false', '') }],
  // (Alone: the one that was open is left by its Back.)
  ['inbox-narrow', async () => { const f = await ui('find', 'Back'); if (f?.ok) { await mouse('click', f.x + f.w / 2, f.y + f.h / 2); await until('the list', (s) => !box(s).open); } await mouse('move', 5, 895); }, { w: 700 }],
  ['inbox-narrow-page', SEED, { w: 700 }],
  ['inbox-empty', null, { scene: '4b-no-messages' }],
  ['inbox-could-not-load', null, { scene: FAILS }],
];
async function openInbox(o) {
  await ui('tab', 'workbench');
  await until('connected', (s) => s.online, 20000);
  await ui('tab', 'inbox');
  await until('the inbox', (s) => box(s).state === (o.scene === FAILS ? 'error' : 'ok'));
  await sleep(400);
}

const STATES = [...secrets.map((x) => [...x, openSecrets]), ...inbox.map((x) => [...x, openInbox])];
for (const row of STATES) {
  const [name, how, o, open] = [row[0], row[1], row.length === 4 ? row[2] : {}, row[row.length - 1]];
  if (only.length && !only.some((q) => (q.endsWith('*') ? name.startsWith(q.slice(0, -1)) : q === name))) continue;
  const sc = o.scene || '4b-plain';
  if (sc === FAILS && now !== FAILS) { console.log(`(${name}: ask for it alone)`); continue; }
  if (sc !== now) { await scene(sc); now = sc; await sleep(800); }
  for (const size of o.w ? [[o.w, 900]] : o.small ? [[1440, 900], [1024, 700]] : [[1440, 900]]) {
    await d.send({ cmd: 'resize', w: size[0], h: size[1] });
    await open(o);
    await sleep(700);
    // (The pointer off the page.)
    await d.send({ cmd: 'mouse', kind: 'move', x: 5, y: size[1] - 5 });
    if (how) await how();
    await sleep(900);
    await picture(size[0] === 1024 ? `${name}-1024-native` : `${name}-native`, o.soon);
    if (o.undo) await o.undo();
    await key('Escape'); await sleep(200);
  }
}
await d.send({ cmd: 'resize', w: 1440, h: 900 });
await scene('4b-plain');
try { app.kill(); } catch { /* gone */ }
d.close();
process.exit(0);
