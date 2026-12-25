#!/usr/bin/env node
// The native half of Settings' picture pairs (docs/build/redesign-8-cloud.md,
// Job AI): the client signed in to the shots front (test/tools/shots-server.mjs),
// Settings on a page in the scene of the web's state of the same name
// (test/tools/shots-states-4b.mjs), a picture of the window as
// screens/redesign-8/cloud/AI/<name>-native.png (SHOTS_OUT: another folder).
//
//   node native-v2/test/tools/shots-server.mjs up 4784            (it prints the front, 4788 here)
//   CRUNDI_TEST_PORT=4790 dbus-run-session -- xvfb-run -a -s "-screen 0 1600x1000x24" node native-v2/test/settings-shots.mjs http://127.0.0.1:4788 [name …]
//   node native-v2/test/tools/shots-server.mjs down 4784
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
if (!FRONT || !PORT || !BIN) { console.error('usage: CRUNDI_TEST_PORT=… NATIVE_BIN=… node test/settings-shots.mjs <front> [name …]'); process.exit(2); }
virtualOnly();
const seed = (await (await fetch(`${FRONT}/__shots`)).json()).session;
const DIR = process.env.PAIRS_DIR || process.env.SHOTS_OUT || fileURLToPath(new URL('../screens/redesign-8/cloud/AI/', import.meta.url));
mkdirSync(DIR, { recursive: true });

const configDir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-setshots-'));
process.on('exit', () => { try { rmSync(configDir, { recursive: true, force: true }); } catch { /* gone */ } });
// This PC's work folder as the web's row has it (invented: never this machine's home).
writeFileSync(join(configDir, 'worker.json'), JSON.stringify({ workDir: '/home/sam/crundi-work' }), { mode: 0o600 });
const log = createWriteStream(join(tmpdir(), 'crundi-v2-settings-shots.log'), { flags: 'a' });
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
  await sleep(500);
  const w = (await state()).window;
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', `${w.w}x${w.h}`, '-i', `${process.env.DISPLAY}+${grabAt(w)}`, '-frames:v', '1', join(DIR, `${file}.png`)]);
  console.log(`ok    ${file}.png (${w.w}x${w.h})`);
}

// [name, scene, page, how, [width, height]]
const STATES = [
  ['settings-server', '4b-plain', 'server'],
  // SMALL=1: the one the web takes at 1024x700 too (shots-states-4b.mjs marks it small).
  ...(process.env.SMALL ? [['settings-server-1024', '4b-plain', 'server', null, [1024, 700]]] : []),
  ['settings-narrow', '4b-plain', '', null, [700, 900]],
  ['settings-narrow-page', '4b-plain', 'server', null, [700, 900]],
  ['settings-update', '4b-update', 'server'],
  ['settings-updating', '4b-updating', 'server'],
  ['settings-update-failed', '4b-update-failed', 'server'],
  ['settings-config', '4b-plain', 'config'],
  ['settings-chats-page', '4b-plain', 'chats'],
  ['settings-prompt', '4b-plain', 'prompt'],
  ['settings-general', '4b-plain', 'general'],
  ['settings-notifications', '4b-plain', 'notifications'],
  ['settings-signin', '4b-plain', 'signin'],
  ['settings-oauth', '4b-plain', 'signin', async () => { await ui('ops:settings-do', 'oauth-save', 'google'); await sleep(500); }],
  ['settings-password', '4b-plain', 'signin', async () => { await ui('ops:settings-field', 'new-password', 'too short'); await sleep(500); }],
  ['settings-sessions', '4b-plain', 'sessions'],
  ['settings-phone', '4b-plain', 'phone'],
  ['settings-pairing', '4b-plain', 'phone', async () => { await ui('ops:settings-do', 'phone-connect'); await sleep(1200); }],
  ['settings-device-app', '4b-plain', 'device'],
  ['settings-leave', '4b-plain', 'config', async () => { await ui('ops:settings-field', 'projects-dir', '/srv/projects/berths'); await ui('ops:settings-open', 'server'); await sleep(500); }],
  ['settings-old', '4b-plain', process.env.SHOTS_PAGE || 'voice'],
];

await d.send({ cmd: 'resize', w: 1440, h: 900 });
await ui('tab', 'settings');
await scene('4b-plain');
await ui('check-server', FRONT);
await until('the login step', (s) => s.signinStep === 'Login');
await ui('sign-in-password', FRONT, seed.password, totpNow(seed.secret));
await until('signed in', (s) => s.signedIn && s.online, 30000);
await ui('usage-clock', 'off');
await ui('select-project', 'harbour');
await until('Harbour open', (s) => s.project === 'harbour');
for (const [name, sc, page, how, size] of STATES) {
  if (only.length ? !only.some((o) => new RegExp(`^${o.replaceAll('*', '.*')}$`).test(name)) : name === 'settings-old') continue;
  await scene(sc);
  await d.send({ cmd: 'resize', w: size?.[0] || 1440, h: size?.[1] || 900 });
  await ui('tab', 'services');
  // Read again in this scene, whatever was read in the last one.
  await ui('ops:settings-again');
  await ui('tab', 'settings');
  await sleep(400);
  if (page) await ui('ops:settings-open', page); else await ui('ops:settings-back');
  await sleep(1600);
  if (how) await how();
  await picture(`${name}-native`);
  if (how) for (const x of [['dialog-answer', 'true'], ['ops:settings-do', 'form-cancel'], ['ops:settings-do', 'pair-close'], ['dialog-answer', 'true']]) { await ui(...x); await sleep(200); }
  if (process.env.SHOTS_DEBUG) console.log(JSON.stringify((await state()).areas?.ops?.settings));
}
app.kill();
process.exit(0);
