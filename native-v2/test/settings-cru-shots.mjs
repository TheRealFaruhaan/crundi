#!/usr/bin/env node
// The native half of Settings' picture pairs, the rest (docs/build/redesign-8-cloud.md,
// Job AJ): the client signed in to the shots front (test/tools/shots-server.mjs),
// Cru's pages, Kid mode, the PIN, Skills and Backup in the scene of the web's state of the same name
// (test/tools/shots-states-4b.mjs), a picture of the window as
// screens/redesign-8/cloud/AJ/<name>-native.png (SHOTS_OUT: another folder).
//
//   node native-v2/test/tools/shots-server.mjs up 4784            (it prints the front, 4788 here)
//   CRUNDI_TEST_PORT=4790 dbus-run-session -- xvfb-run -a -s "-screen 0 1600x1000x24" node native-v2/test/settings-cru-shots.mjs http://127.0.0.1:4788 [name …]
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
if (!FRONT || !PORT || !BIN) { console.error('usage: CRUNDI_TEST_PORT=… NATIVE_BIN=… node test/settings-cru-shots.mjs <front> [name …]'); process.exit(2); }
virtualOnly();
const seed = (await (await fetch(`${FRONT}/__shots`)).json()).session;
const DIR = process.env.PAIRS_DIR || process.env.SHOTS_OUT || fileURLToPath(new URL('../screens/redesign-8/cloud/AJ/', import.meta.url));
mkdirSync(DIR, { recursive: true });

const configDir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-crushots-'));
process.on('exit', () => { try { rmSync(configDir, { recursive: true, force: true }); } catch { /* gone */ } });
const log = createWriteStream(join(tmpdir(), 'crundi-v2-settings-cru-shots.log'), { flags: 'a' });
// CRUNDI_TEST_PAGE_ID: this client's page id, fixed so a scene's kid `screen` can name it (phase 2, D).
const env = { ...process.env, CRUNDI_TEST_PAGE_ID: 'shots-pc-page', CRUNDI_TEST_PORT: String(PORT), CRUNDI_CONFIG_DIR: configDir, CRUNDI_OPEN_URL_FILE: join(configDir, 'open-url.txt') };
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

const set = (n, ...a) => ui('ops:settings-do', n, ...a);
const press = async (words) => { const f = await ui('find', words); if (f?.ok) await d.send({ cmd: 'mouse', kind: 'click', x: f.x + f.w / 2, y: f.y + f.h / 2 }); await sleep(500); return f?.ok; };
/** The part with this head at the page's top. */
const to = (words) => async () => {
  await d.send({ cmd: 'mouse', kind: 'move', x: 860, y: 500 });
  let last = null;
  for (let i = 0; i < 60; i++) {
    const f = await ui('find', words);
    // (Where the web's rows leave a part's title: its head at the page's top, 14 pixels down; measured on both.)
    const gap = f?.ok ? f.y - 91 : 400;
    if (Math.abs(gap) < 3 || (last !== null && f?.ok && f.y === last)) break;
    last = f?.ok ? f.y : null;
    await d.send({ cmd: 'mouse', kind: 'wheel', x: 860, y: 500, dy: -Math.max(-400, Math.min(400, gap)) });
    await sleep(120);
  }
  await d.send({ cmd: 'mouse', kind: 'move', x: 5, y: 895 });
};
const chain = (...f) => async () => { for (const g of f) await g(); };
const wait = (ms) => () => sleep(ms);

// [name, scene, page, how, [width, height]]
const STATES = [
  ['settings-voice', '4b-plain', 'voice'],
  ['settings-voice-voices', '4b-plain', 'voice', chain(() => set('voices'), wait(700))],
  ['settings-voice-may', '4b-plain', 'voice', to('What Cru may do')],
  ['settings-voice-spending', '4b-plain', 'voice', to('Spending limits')],
  ['settings-voice-tickers', '4b-plain', 'voice', to('Tickers and triggers')],
  ['settings-voice-no-tickers', '4b-no-wakeups', 'voice', to('Tickers and triggers')],
  ['settings-voice-memory', '4b-plain', 'voice', to('Memory')],
  ['settings-kid', '4b-plain', 'kid'],
  ['settings-kid-progress', '4b-plain', 'kid', to('Progress')],
  ['settings-kid-games', '4b-plain', 'kid', to('Games')],
  ['settings-kid-remembers', '4b-plain', 'kid', to('What kid Cru remembers')],
  ['settings-kid-running', '4b-kid-on', 'kid'],
  ['settings-kid-no-pin', '4b-no-pin', 'kid'],
  // Phase 2, D (row 7): kid mode on, with where its screen is (`screen` in the state): this PC (the page id is
  // CRUNDI_TEST_PAGE_ID=shots-pc-page, which the client must take as its own), another PC, a browser, none known.
  // (This PC last: its kid screen, once up, stays up whatever the server says next, by design.)
  ['settings-kid-other-pc', '4b-kid-other-pc', 'kid'],
  ['settings-kid-browser', '4b-kid-browser', 'kid'],
  ['settings-kid-unknown', '4b-kid-unknown', 'kid'],
  ['settings-kid-this-pc', '4b-kid-this-pc', 'kid'],
  ['settings-pin-none', '4b-no-pin', 'pin'],
  ['settings-pin-set', '4b-plain', 'pin'],
  ['settings-pin-change', '4b-plain', 'pin', chain(() => set('pin'), wait(400))],
  ['settings-pin-lock-menu', '4b-plain', 'pin', () => press('Lock now')],
  ['settings-pin-locked', '4b-locked', 'pin'],
  ['settings-pin-auto', '4b-auto-lock', 'pin'],
  // SMALL=1: the one the web takes at 1024x700 too (shots-states-4b.mjs marks it small).
  ...(process.env.SMALL ? [['settings-pin-auto-1024', '4b-auto-lock', 'pin', null, [1024, 700]]] : []),
  ['settings-skills', '4b-plain', 'skills'],
  ['settings-skill', '4b-plain', 'skills', chain(() => set('skill', 'release-notes'), wait(700))],
  ['settings-skill-file', '4b-plain', 'skills', chain(() => set('skill', 'release-notes'), wait(700), () => set('file', 'SKILL.md'), wait(700))],
  ['settings-backup', '4b-plain', 'backup'],
  ['settings-backup-running', '4b-backup-running', 'backup'],
  ['settings-backup-due', '4b-backup-due', 'backup'],
  ['settings-backup-new', '4b-backup-new', 'backup'],
  // No picture of the web's: the notice over another page, a menu, dialogs, the page further down.
  ['settings-backup-schedule', '4b-plain', 'backup', chain(() => set('show'), wait(700), to('Schedule'))],
  ['settings-skills-add', '4b-plain', 'skills', () => press('Add')],
  ['settings-skill-new', '4b-plain', 'skills', chain(() => set('add', 'new'), wait(500))],
  ['settings-backup-notice', '4b-backup-due', 'backup', chain(() => ui('ops:settings-open', 'general'), wait(700))],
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
  if (only.length && !only.some((o) => new RegExp(`^${o.replaceAll('*', '.*')}$`).test(name))) continue;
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
  if (how) { await d.send({ cmd: 'key', text: 'Escape', mods: [] }); await ui('dialog-answer', 'true'); await ui('ops:settings-back'); }
  if (process.env.SHOTS_DEBUG) console.log(JSON.stringify((await state()).areas?.ops?.settings));
}
app.kill();
process.exit(0);
