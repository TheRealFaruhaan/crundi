// The native half of the kid screen's and the PC lock's picture pairs
// (docs/build/redesign-8-3.md 11.2, rows 17 to 19, 21 and 22): the client
// signed in to the shots front (test/tools/shots-server.mjs), each state in
// the scene of the web's half (test/tools/shots-states-3.mjs), a picture of
// the window as screens/redesign-8/cloud/AM/<name>-native.png. As
// test/cru-shots.mjs, which has the rest of Cru's.
//
//   tools/pc-run.sh node test/tools/shots-server.mjs up 4784        (it says where the front is)
//   tools/pc-run.sh node test/tools/web-shots.mjs <front> 1440x900 kid-listening … lock … --out <dir>
//   CRUNDI_TEST_PORT=4790 NATIVE_BIN=… \
//     tools/pc-run.sh dbus-run-session -- xvfb-run -a -s "-screen 0 1600x1000x24" node test/kid-shots.mjs <front> [name …]
//
// SMALL=1 takes those the web takes at 1024x700 too (<name>-1024-native.png).
// SCREENS_DIR puts the pictures elsewhere. The PINs typed are invented, and no
// picture's name holds one. Nothing reaches a microphone or a voice.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, createWriteStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { totpNow } from '../../src/auth-password.js';
import { driver, sleep } from './lib.mjs';
import * as C from './tools/shots-cru-3.mjs';
import { virtualOnly } from './virtual.mjs';

const [FRONT, ...only] = process.argv.slice(2);
const PORT = Number(process.env.CRUNDI_TEST_PORT || 0), BIN = process.env.NATIVE_BIN;
if (!FRONT || !PORT || !BIN) { console.error('usage: CRUNDI_TEST_PORT=… NATIVE_BIN=… node test/kid-shots.mjs <front> [name …]'); process.exit(2); }
virtualOnly();
const seed = (await (await fetch(`${FRONT}/__shots`)).json()).session;
const DIR = process.env.PAIRS_DIR || join(process.env.SCREENS_DIR || fileURLToPath(new URL('../screens/', import.meta.url)), 'redesign-8', 'cloud', 'AM');
mkdirSync(DIR, { recursive: true });

const configDir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-kid-shots-'));
process.on('exit', () => { try { rmSync(configDir, { recursive: true, force: true }); } catch { /* gone */ } });
// She listens by her microphone, not her typing box.
writeFileSync(join(configDir, 'cru.json'), JSON.stringify({ keyboard: false, voiceOff: false, chatView: false }));
// "Hey Cru" on, with an invented voice and no model beside it (so nothing listens): the lock's hint.
mkdirSync(join(configDir, 'voice-wake'));
writeFileSync(join(configDir, 'voice-wake', 'settings.json'), '{"enabled":true}');
writeFileSync(join(configDir, 'voice-wake', 'profile.json'), JSON.stringify({ version: 4, phraseFrames: 10, limit: 1, keywordsThreshold: 0.2, keyword: 'hey cru', templates: [[], [], []] }));
// The microphone is a second of silence, from a file.
const wav = Buffer.alloc(44 + 32000);
wav.write('RIFF', 0); wav.writeUInt32LE(36 + 32000, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(16000, 24); wav.writeUInt32LE(32000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(32000, 40);
writeFileSync(join(configDir, 'silence.wav'), wav);
const log = createWriteStream(join(tmpdir(), 'crundi-v2-kid-shots.log'), { flags: 'a' });
// CRUNDI_TEST_PAGE_ID: this client's page id, fixed so a scene's kid `screen` can name it (phase 2, D).
const env = { ...process.env, CRUNDI_TEST_PAGE_ID: 'shots-pc-page', CRUNDI_TEST_PORT: String(PORT), CRUNDI_CONFIG_DIR: configDir, CRUNDI_OPEN_URL_FILE: join(configDir, 'open-url.txt'),
  CRUNDI_TEST_MIC_WAV: join(configDir, 'silence.wav'), CRUNDI_WAKE_MODELS: join(configDir, 'cru.json', 'none') };
delete env.WAYLAND_DISPLAY;
let exited = false;
const app = spawn(BIN, [], { env, stdio: ['ignore', 'pipe', 'pipe'] });
app.stdout.pipe(log); app.stderr.pipe(log);
app.on('exit', () => { exited = true; });
const d = await driver(PORT, () => !exited);
const state = async () => (await d.send({ cmd: 'state' })).state || {};
const ui = (n, ...args) => d.send({ cmd: 'ui', name: n, args: args.map(String) });
const act = (n, ...args) => ui(`desktop:${n}`, ...args);
const scene = (name) => fetch(`${FRONT}/__shots`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scene: name }) });
const kid = (s) => s.areas?.desktop?.kid || {}, lock = (s) => s.areas?.desktop?.lock || {}, cru = (s) => s.areas?.desktop?.cru || {};
let missed = 0;
const PIN = '2468';
async function until(what, test, ms = 12000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const s = await state(); try { if (test(s)) return s; } catch { /* not yet */ } await sleep(120); }
  console.log(`(not seen: ${what})`);
  missed++;
  return null;
}
async function picture(name) {
  await ui('toasts-clear');
  await sleep(400);
  const r = await d.send({ cmd: 'snapshot', path: join(DIR, `${name}-native.png`) });
  console.log(r?.ok ? `ok    ${name}-native.png` : `(no picture ${name}: ${r?.error})`);
}

/** Kid mode as the scene's server has it, on this PC. */
async function onKid(sc) {
  await scene(sc);
  await d.send({ cmd: 'mouse', kind: 'move', x: 1000, y: 690 });
  await act('cru-freeze', '0,0');
  await act('kid-device');
  await act('kid-state', JSON.stringify(C.kid({ paused: sc === 'kid-break' })({}, Date.now())));
  await until('the kid screen', (s) => kid(s).on && cru(s).open);
  await act('cru-keyboard', 'false');
  await act('cru-state', 'listen');
  await sleep(900);
}
/** Phase 2, D (row 8): kid mode as the server has it, with `screen` naming where it runs; the client does not
 * mark itself (no kid-device): this PC opens the kid screen only when the page is its own (CRUNDI_TEST_PAGE_ID). */
async function onKidAt(sc, page) {
  await scene(sc);
  await d.send({ cmd: 'mouse', kind: 'move', x: 1000, y: 690 });
  await act('cru-freeze', '0,0');
  await act('kid-state', JSON.stringify(C.kid({ screen: { page, device: page === 'shots-pc-page' ? 'harbour-desk' : 'Studio PC', kind: 'pc' } })({}, Date.now())));
  if (page === 'shots-pc-page') {
    if (!await until('the kid screen, here (the page id is CRUNDI_TEST_PAGE_ID)', (s) => kid(s).on && cru(s).open)) return 'the kid screen never opened from the server\'s `screen` (the client takes no CRUNDI_TEST_PAGE_ID yet)';
    await act('cru-keyboard', 'false'); await act('cru-state', 'listen');
  } else {
    // (Elsewhere: nothing opens here, a while later still.)
    await sleep(2500);
    const s = await state();
    if (kid(s).on || cru(s).open) { console.log('(seen: the kid screen opened here, for another PC\'s page)'); missed++; }
  }
  await sleep(900);
  return '';
}
const offKid = async () => { await act('kid-state', '{"on":false}'); await until('kid mode over', (s) => !kid(s).on, 5000); await act('cru-reset'); };
// The stub server under the front locks and unlocks; the scene answers the tries.
async function onLock(sc) {
  await scene('base');
  await d.send({ cmd: 'mouse', kind: 'move', x: 1000, y: 690 });
  await act('lock-ask', sc === 'lock-seen' ? 'visible' : 'full');
  await until('the lock', (s) => lock(s).on, 8000);
  await scene(sc);
  await sleep(300);
}
const offLock = async () => { await scene('base'); await act('lock-pin', PIN); await until('unlocked', (s) => !lock(s).on, 8000); };
const keys = async (what, ks) => { for (const k of ks) await act(what, k); };

const STATES = [
  // 17
  ['kid-listening', async () => { await onKid('kid-listen'); await act('cru-hear', 'is it the yellow one'); }, offKid],
  ['kid-thinking', async () => { await onKid('kid-think'); await act('cru-utter', 'is it the yellow one'); await until('she thinks', (s) => cru(s).phase === 'think'); }, offKid],
  ['kid-speaking', async () => { await onKid('kid-speak'); await act('cru-utter', 'the yellow one'); await until('she speaks', (s) => /You found the star/.test(cru(s).reply || '')); }, offKid],
  ['kid-game', () => onKid('kid-listen'), offKid, true],
  ['kid-no-game', () => onKid('kid-no-game'), offKid],
  // 18, 19
  ['kid-pin', async () => { await onKid('kid-listen'); await act('kid-pin'); await keys('kid-key', '12'); await until('two digits', (s) => kid(s).pinLen === 2); }, offKid],
  ['kid-pin-wrong', async () => { await onKid('kid-listen'); await act('kid-pin'); await keys('kid-key', ['1', '2', '3', '4', 'OK']); await until('refused', (s) => kid(s).pinError); }, offKid],
  ['kid-break', () => onKid('kid-break'), offKid],
  // Phase 2, D (row 8): the kid screen on this PC (it opens) and on another PC (this one stays as it was).
  ['kid-screen-this-pc', () => onKidAt('kid-screen-this-pc', 'shots-pc-page'), offKid],
  ['kid-screen-other-pc', () => onKidAt('kid-screen-other-pc', 'shots-other-page'), offKid],
  // 21, 22
  ['lock', () => onLock('lock-full'), offLock],
  ['lock-digits', async () => { await onLock('lock-full'); await keys('lock-key', '123'); }, offLock],
  ['lock-wrong', async () => { await onLock('lock-full'); await keys('lock-key', ['1', '2', '3', '4', 'OK']); await until('refused', (s) => lock(s).error); }, offLock],
  ['lock-tries', async () => { await onLock('lock-tries'); await keys('lock-key', ['1', '2', '3', '4', 'OK']); await until('too many', (s) => lock(s).dead); }, offLock, true],
  ['lock-visible', () => onLock('lock-seen'), offLock],
];

await d.send({ cmd: 'resize', w: 1440, h: 900 });
await scene('base');
await ui('check-server', FRONT);
await until('the login step', (s) => s.signinStep === 'Login');
await ui('sign-in-password', FRONT, seed.password, totpNow(seed.secret));
await until('signed in', (s) => s.signedIn && s.online, 30000);
await ui('usage-clock', 'off');
await ui('select-project', 'harbour');
await until('Harbour open', (s) => s.project === 'harbour');
// A PIN for the stub server, as Settings, PIN and PC lock sets one.
await ui('tab', 'settings');
await ui('ops:settings-open', 'pin');
await until('its page', (s) => s.areas?.ops?.settings?.pages?.pin);
await ui('ops:settings-do', 'pin');
await sleep(400);
await ui('ops:settings-do', 'form', 'pin', PIN);
await ui('ops:settings-do', 'form', 'ok');
await until('a PIN', (s) => s.areas.ops.settings.pages.pin.set, 6000);
await ui('tab', 'workbench');
await sleep(1500);
for (const [w, h, tag] of [[1440, 900, '']].concat(process.env.SMALL ? [[1024, 700, '-1024']] : [])) {
  for (const [name, how, undo, small] of STATES) {
    if (tag && !small) continue;
    if (only.length && !only.includes(name)) continue;
    const skip = await how();
    if (typeof skip === 'string' && skip) { console.log(`SKIP  ${name}: ${skip}`); await undo(); continue; }
    // (Locked, the window goes full screen: its size for the picture comes after.)
    await d.send({ cmd: 'resize', w, h });
    await sleep(700);
    await picture(name + tag);
    await undo();
  }
}
await act('cru-freeze', '');
await scene('base');
try { app.kill(); } catch { /* gone */ }
d.close();
process.exit(missed ? 1 : 0);
