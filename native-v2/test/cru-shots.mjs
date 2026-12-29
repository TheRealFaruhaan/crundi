// The native half of Cru's picture pairs (docs/build/redesign-8-3.md 11.2,
// rows 1 to 16: floating, docked, her live screen, a message, the mark, the
// spotlight, over a dialog and the lock, the server gone): the client signed in to the shots front (test/tools/
// shots-server.mjs), each state brought about in the scene of the web's half
// (test/tools/shots-states-3.mjs), the field held at the web's FIELD levels
// (the driver's cru-freeze, as the web's test page freezes its frame), a
// picture of the window as screens/redesign-8/3/<name>-native.png.
//
//   tools/pc-run.sh node test/tools/shots-server.mjs up 4844        (the front on 4845)
//   tools/pc-run.sh node test/tools/web-shots.mjs http://127.0.0.1:4845 1440x900 cru-ready cru-listening … --out <dir>
//   CRUNDI_TEST_PORT=4841 NATIVE_BIN=… \
//     tools/pc-run.sh dbus-run-session -- xvfb-run -a -s "-screen 0 1600x1000x24" node test/cru-shots.mjs http://127.0.0.1:4845 [name …]
//   tools/pc-run.sh node test/tools/shots-server.mjs down 4844
//
// SMALL=1 takes those the web takes at 1024x700 too (<name>-1024-native.png),
// and row 10, the docked one beside the drawer at 1200x900 (-1200).
// SCREENS_DIR puts the pictures elsewhere (a scratch folder to compare first).
// Nothing reaches a microphone or a voice: what she hears is the driver's.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, createWriteStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { totpNow } from '../../src/auth-password.js';
import { driver, sleep } from './lib.mjs';
import * as C from './tools/shots-cru-3.mjs';
import { picture as png } from './tools/shots-kit.mjs';

const [FRONT, ...only] = process.argv.slice(2);
const PORT = Number(process.env.CRUNDI_TEST_PORT || 0), BIN = process.env.NATIVE_BIN;
if (!FRONT || !PORT || !BIN) { console.error('usage: CRUNDI_TEST_PORT=… NATIVE_BIN=… node test/cru-shots.mjs <front> [name …]'); process.exit(2); }
if (!process.env.DISPLAY || process.env.DISPLAY === ':0') { console.error('Run under xvfb-run.'); process.exit(2); }
const seed = (await (await fetch(`${FRONT}/__shots`)).json()).session;
const SCREENS = process.env.SCREENS_DIR || fileURLToPath(new URL('../screens/', import.meta.url));
const DIR = process.env.PAIRS_DIR || join(SCREENS, 'redesign-8', '3');
mkdirSync(DIR, { recursive: true });

const configDir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-cru-shots-'));
const files = mkdtempSync(join(tmpdir(), 'crundi-v2-cru-shots-files-'));
process.on('exit', () => { for (const d of [configDir, files]) try { rmSync(d, { recursive: true, force: true }); } catch { /* gone */ } });
const log = createWriteStream(join(tmpdir(), 'crundi-v2-cru-shots.log'), { flags: 'a' });
const env = { ...process.env, CRUNDI_TEST_PORT: String(PORT), CRUNDI_CONFIG_DIR: configDir, CRUNDI_OPEN_URL_FILE: join(configDir, 'open-url.txt') };
delete env.WAYLAND_DISPLAY;
let exited = false;
const app = spawn(BIN, [], { env, stdio: ['ignore', 'pipe', 'pipe'] });
app.stdout.pipe(log); app.stderr.pipe(log);
app.on('exit', () => { exited = true; });
const d = await driver(PORT, () => !exited);
const state = async () => (await d.send({ cmd: 'state' })).state || {};
const ui = (n, ...args) => d.send({ cmd: 'ui', name: n, args: args.map(String) });
const act = (n, ...args) => ui(`desktop:${n}`, ...args);
const key = (text, mods = []) => d.send({ cmd: 'key', text, mods });
const mouse = (kind, x, y) => d.send({ cmd: 'mouse', kind, x, y });
const scene = (name) => fetch(`${FRONT}/__shots`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scene: name }) });
const cru = (s) => s.areas?.desktop?.cru || {};
const U = (s) => cru(s).ui || {};
const scr = (s) => s.areas?.desktop?.cruScreen || {};
let missed = 0;
async function until(what, test, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const s = await state(); try { if (test(s)) return s; } catch { /* not yet */ } await sleep(150); }
  console.log(`(not seen: ${what})`);
  missed++;
  return null;
}
/** The window as drawn (the driver's snapshot). */
async function picture(name) {
  await ui('toasts-clear');
  await sleep(500);
  const r = await d.send({ cmd: 'snapshot', path: join(DIR, `${name}-native.png`) });
  console.log(r?.ok ? `ok    ${name}-native.png` : `(no picture ${name}: ${r?.error})`);
}

// The web's FIELD (shots-states-3.mjs): level and turn.
const FIELD = { quiet: [0, 0], voice: [0.55, 0], think: [0.12, 0.6], speak: [0.6, 0] };
const freeze = (k) => act('cru-freeze', FIELD[k].join(','));
const VOICE = { chatView: false }, CHAT = { chatView: true }, DOCKED = { chatView: true, crundi_cru_dock: '1' };
/** Cru closed, her preferences as the web's store has them, the scene, then opened by the mark. */
async function open(sc, prefs = VOICE, drawerOn = false) {
  if (cru(await state()).open) { await act('cru'); await until('Cru closed', (s) => !cru(s).open, 5000); }
  // (Each of the web's is a page of its own: nothing of the state before stays, and the pointer is away.)
  await act('cru-reset');
  await mouse('move', 1300, 860);
  await act('cru-freeze', '');
  await act('drawer', String(!!drawerOn));
  if (drawerOn) await until('the drawer open', (s) => s.areas?.desktop?.drawer?.open, 8000);
  writeFileSync(join(configDir, 'cru.json'), JSON.stringify({ keyboard: false, voiceOff: false, chatView: false, ...prefs }));
  await scene(sc);
  await sleep(300);
  await act('cru');
  await until('Cru open', (s) => cru(s).open && U(s).w > 0, 8000);
  await sleep(1200);
}
const word = (w) => until(`"${w}"`, (s) => U(s).word === w, 12000);
/** The turn under way: asked, as heard. */
const ask = async (text) => { await act('cru-state', 'listen'); await act('cru-utter', text); await until('a turn runs', (s) => cru(s).phase === 'think' && cru(s).requestId, 8000); };

const STATES = [
  // 1
  ['cru-ready', async () => { await open('cru'); await act('cru-state', 'listen'); await word('Listening'); await freeze('quiet'); }, true],
  ['cru-listening', async () => { await open('cru-heard'); await act('cru-hear', 'when does the last boat leave for Pearl'); await word('Listening'); await freeze('voice'); }],
  ['cru-thinking', async () => { await open('cru-think'); await ask(C.ASKED); await word('Thinking'); await freeze('think'); }],
  ['cru-speaking', async () => { await open('cru-speak'); await ask(C.ASKED); await word('Speaking'); await freeze('speak'); }],
  ['cru-off', async () => { await open('cru'); await act('cru-state', 'listen'); await act('cru-sleep'); await word('Asleep'); await freeze('quiet'); }],
  ['cru-muted', async () => { await open('cru', { ...VOICE, voiceOff: true }); await act('cru-state', 'listen'); await word('Listening'); await freeze('quiet'); }],
  // 2
  ['cru-answer-long', async () => { await open('cru-long'); await ask('Can the small boats sail?'); await word('Speaking'); await freeze('speak'); }],
  ['cru-queued', async () => { await open('cru-queued'); await ask(C.ASKED); await act('cru-utter', 'And is there room for a car?'); await until('queued', (s) => !!cru(s).queued, 5000); await freeze('think'); }],
  ['cru-yes-no', async () => { await open('cru-ask'); await ask('Cancel the eleven o\'clock.'); await word('Speaking'); await freeze('speak'); }],
  // 3, 4, 5
  ['cru-typing', async () => {
    await open('cru', { ...VOICE, keyboard: true });
    await word('Ready');
    writeFileSync(join(files, 'pier in the morning.png'), png(320, 200));
    writeFileSync(join(files, 'timetable.pdf'), 'invented');
    await act('cru-paste', join(files, 'pier in the morning.png'), join(files, 'timetable.pdf'));
    await until('two files on it', (s) => (U(s).attNames || []).length === 2, 8000);
    await key('Put this on the board for the morning crew,'); await key('Return', ['shift']); await key('and add the new times.');
    await freeze('quiet');
  }],
  // Phase 2, F (row 14): the typing field empty, at one line and at four (shift-Return between them), no files.
  ...[['cru-input-empty', []], ['cru-input-one', ['When does the last boat leave for Pearl?']], ['cru-input-four', ['Put this on the board for the morning crew,', 'and add the new times,', 'and the two boats that do not sail on Sundays,', 'and tell the café.']]].map(([name, lines]) => [name, async () => {
    await open('cru', { ...VOICE, keyboard: true });
    await word('Ready');
    for (const [i, l] of lines.entries()) { if (i) await key('Return', ['shift']); await key(l); }
    await freeze('quiet');
  }]),
  ['cru-menu', async () => { await open('cru'); await act('cru-state', 'listen'); await word('Listening'); await freeze('quiet'); await act('cru-menu-open', 'true'); await until('the menu', (s) => (U(s).menuItems || []).length === 3, 4000); }],
  ['cru-held', async () => { await open('cru-heard'); await act('cru-state', 'listen'); await act('cru-hear', 'when does the last boat leave for Pearl'); const s = await until('the mic', (s) => U(s).micAt, 4000); const { x, y } = U(s).micAt; await mouse('move', x, y); await mouse('down', x, y); await until('held', (s) => U(s).hold === 'held', 3000); await freeze('voice'); }, false, async () => { const { x, y } = U(await state()).micAt || {}; await key('Escape'); await mouse('up', x, y); }],
  ['cru-slid-away', async () => { await open('cru-heard'); await act('cru-state', 'listen'); await act('cru-hear', 'when does the last boat leave for Pearl'); const s = await until('the mic', (s) => U(s).micAt, 4000); const { x, y } = U(s).micAt; await mouse('move', x, y); await mouse('down', x, y); await until('held', (s) => U(s).hold === 'held', 3000); await mouse('move', x + 140, y); await until('slid away', (s) => U(s).hold === 'cancel', 3000); await freeze('voice'); }, false, async () => { const { x, y } = U(await state()).micAt || {}; await key('Escape'); await mouse('up', x + 140, y); }],
  // 6
  ['cru-running', async () => {
    await open('cru-think', CHAT); await ask(C.ASKED);
    const rid = cru(await state()).requestId;
    for (const st of C.LIVE) await act('cru-step', JSON.stringify({ requestId: rid, ...st }));
    await until('the running step', (s) => U(s).running === 1, 4000); await freeze('think');
  }],
  ['cru-steps-open', async () => {
    await open('cru-steps', CHAT); await act('cru-state', 'listen');
    const s = await until('the Workings row', (s) => (U(s).workingsKeys || []).length === 1, 8000);
    const k = U(s).workingsKeys[0];
    await act('cru-workings', k); await act('cru-step-open', `${k}:1`);
    await until('open', (s) => U(s).workingsOpen === 1, 3000); await freeze('quiet');
  }],
  ['cru-details', async () => { await open('cru-steps', CHAT); await act('cru-state', 'listen'); await until('the turn', (s) => U(s).bubbles > 0, 8000); await act('cru-details'); await freeze('quiet'); }, false, () => act('cru-details')],
  ['cru-details-voice', async () => { await open('cru-speak'); await ask(C.ASKED); await word('Speaking'); await act('cru-details'); await freeze('speak'); }, false, () => act('cru-details')],
  // 7
  ['cru-chat', async () => { await open('cru-talk', CHAT); await act('cru-state', 'listen'); await until('two days of talk', (s) => U(s).bubbles >= 7, 8000); await sleep(1500); await freeze('quiet'); }, true],
  ['cru-lost', async () => { await open('cru-lost', CHAT); await ask('And the first one tomorrow?'); await until('lost, Resend', (s) => cru(s).lost && cru(s).phase !== 'think', 40000); await act('cru-state', 'listen'); await freeze('quiet'); }, true],
  // 8, 9; 10 is the second of them at 1200 wide (she floats there)
  ['cru-docked', async () => { await open('cru-talk', DOCKED); await act('cru-state', 'listen'); await until('docked, two days of talk', (s) => U(s).form === 'dock' && U(s).bubbles >= 7, 8000); await sleep(1500); await freeze('quiet'); }],
  ['cru-docked-drawer', async () => { await open('cru-talk', DOCKED, true); await act('cru-state', 'listen'); await until('the talk', (s) => U(s).bubbles >= 7 || U(s).field !== undefined, 8000); await sleep(1500); await freeze('quiet'); }, ['-1024', '-1200'], () => act('drawer', 'false')],
  // 11: her live screen, floating, docked, in Full view
  ['cru-screen', async () => { await open('cru-screen'); await until('her screen', (s) => scr(s).screen?.title === C.SCREEN.title, 8000); await act('cru-state', 'listen'); await word('Listening'); await sleep(800); await freeze('quiet'); }],
  ['cru-screen-docked', async () => { await open('cru-screen', DOCKED); await until('her screen, docked', (s) => scr(s).screen?.title === C.SCREEN.title && U(s).form === 'dock', 8000); await act('cru-state', 'listen'); await word('Listening'); await sleep(800); await freeze('quiet'); }],
  ['cru-screen-full', async () => { await open('cru-screen-full'); await until('her screen, Full view', (s) => scr(s).full, 8000); await act('cru-state', 'listen'); await word('Listening'); await sleep(800); await freeze('quiet'); }],
  // 12: a message while she is closed: she opens for it and says it
  ['cru-message', async () => {
    if (cru(await state()).open) { await act('cru'); await until('Cru closed', (s) => !cru(s).open, 5000); }
    await act('cru-reset'); await mouse('move', 1300, 860); await act('cru-freeze', '');
    writeFileSync(join(configDir, 'cru.json'), JSON.stringify({ keyboard: false, voiceOff: false, chatView: false }));
    await scene('cru'); await sleep(300);
    // (No pointer since: the web's page is a fresh one, where a focus given is shown. A key that does nothing here.)
    await key('End');
    await act('cru-report', JSON.stringify({ speak: C.NEWS, show: '- Monday 4 January\n- Saturday 9 January' }));
    await until('opened by it, saying it', (s) => cru(s).open && cru(s).reply === C.NEWS, 8000);
    await word('Speaking'); await freeze('speak');
  }],
  // 13: the mark with unread messages (she is closed), and rested on (she opens, listening)
  ['cru-mark-unread', async () => {
    if (cru(await state()).open) { await act('cru'); await until('Cru closed', (s) => !cru(s).open, 5000); }
    await act('cru-reset'); await mouse('move', 1300, 860);
    await scene('cru-unread'); await sleep(300); await act('cru-unread');
    // (The count is not in the driver's state: its answer is given a moment.)
    await sleep(1500);
  }, false, async () => { await scene('cru'); await act('cru-unread'); }],
  ['cru-mark-hover', async () => {
    if (cru(await state()).open) { await act('cru'); await until('Cru closed', (s) => !cru(s).open, 5000); }
    await act('cru-reset'); await act('cru-freeze', '');
    writeFileSync(join(configDir, 'cru.json'), JSON.stringify({ keyboard: false, voiceOff: false, chatView: false }));
    await scene('cru'); await sleep(300);
    await mouse('move', 26, 21); await act('cru-hover');
    await until('open by the hover', (s) => cru(s).open && U(s).w > 0, 8000); await act('cru-state', 'listen'); await word('Listening'); await freeze('quiet');
  }, false, () => mouse('move', 1300, 860)],
  // 14: the spotlight on a tab, with her note
  ['cru-spotlight', async () => { await open('cru'); await act('cru-state', 'listen'); await word('Listening'); await freeze('quiet'); await act('cru-ui-go', JSON.stringify({ id: 'shot', highlight: 'Schedule', note: 'The boats that sail by themselves are in here.' }));
    const s = await until('the highlight answered', (s) => cru(s).lastAck?.id === 'shot', 6000); if (!s?.areas.desktop.cru.lastAck.found) console.log('(the highlight:', JSON.stringify(s && cru(s).lastAck), ')'); await sleep(900); }],
  // 15: over a dialog left open
  ['cru-over-dialog', async () => {
    if (cru(await state()).open) { await act('cru'); await until('Cru closed', (s) => !cru(s).open, 5000); }
    await act('test-ask', JSON.stringify({ title: 'Close this chat?', message: 'The Claude session stops. The conversation stays in the list of sessions.', ok: 'Close the chat', danger: true }));
    await until('the dialog', (s) => s.dialog?.title === 'Close this chat?', 5000);
    await open('cru'); await key('End'); await act('cru-state', 'listen'); await word('Listening'); await freeze('quiet');
  }, false, async () => { await act('cru'); await key('Escape'); await until('the dialog gone', (s) => !s.dialog, 4000); }],
  // 16: the server gone (then back)
  ['cru-server-gone', async () => { await open('cru'); await act('cru-state', 'listen'); await word('Listening'); await freeze('quiet'); await scene('down'); await until('the connection lost', (s) => !s.online, 30000);
    // (Her voice link closed, as the web's picture closes it: the state stands in for a link the picture never opened.)
    await act('cru-state', 'offline'); await word('Offline'); await sleep(1500); }, false, async () => { await scene('base'); await until('back online', (s) => s.online, 40000); await sleep(1000); }],
  // 15: over the lock (last: the lock stays on)
  ['cru-over-lock', async () => {
    if (cru(await state()).open) { await act('cru'); await until('Cru closed', (s) => !cru(s).open, 5000); }
    await act('cru-reset'); await act('cru-freeze', '');
    writeFileSync(join(configDir, 'cru.json'), JSON.stringify({ keyboard: false, voiceOff: false, chatView: false }));
    // (The stub server under the front locks, as kid-shots.mjs does, with a PIN set as Settings sets one;
    // then the scene answers as the web's.)
    await scene('base'); await sleep(300);
    await ui('tab', 'settings'); await ui('ops:settings-open', 'pin');
    const pg = await until('the PIN page', (s) => s.areas?.ops?.settings?.pages?.pin, 6000);
    if (pg && !pg.areas.ops.settings.pages.pin.set) {
      await ui('ops:settings-do', 'pin'); await sleep(400);
      await ui('ops:settings-do', 'form', 'pin', '2468'); await ui('ops:settings-do', 'form', 'ok');
      await until('a PIN', (s) => s.areas.ops.settings.pages.pin.set, 6000);
    }
    await ui('tab', 'workbench'); await sleep(1500);
    await act('tray-pick', 'lock-full');
    await until('the full lock', (s) => s.areas?.desktop?.lock?.on, 10000);
    await scene('cru-locked'); await sleep(300);
    await act('cru'); await until('Cru open over it', (s) => cru(s).open && U(s).w > 0, 8000);
    await act('cru-state', 'listen'); await act('cru-hear', 'when does the last boat leave for Pearl'); await word('Listening'); await freeze('voice');
  }, false, async () => { await act('cru'); await scene('base'); await act('lock-pin', '2468'); await until('unlocked', (s) => !s.areas?.desktop?.lock?.on, 8000); }],
];

async function signIn() {
  await scene('base');
  await ui('check-server', FRONT);
  await until('the login step', (s) => s.signinStep === 'Login');
  await ui('sign-in-password', FRONT, seed.password, totpNow(seed.secret));
  await until('signed in', (s) => s.signedIn && s.online, 30000);
  await ui('usage-clock', 'off');
  await ui('select-project', 'harbour');
  await until('Harbour open', (s) => s.project === 'harbour');
  await ui('tab', 'workbench');
  await sleep(1500);
}

await d.send({ cmd: 'resize', w: 1440, h: 900 });
await signIn();
const sizes = [[1440, 900, '']].concat(process.env.SMALL ? [[1024, 700, '-1024'], [1200, 900, '-1200']] : []);
for (const [w, h, tag] of sizes) {
  await d.send({ cmd: 'resize', w, h });
  await sleep(800);
  for (const [name, how, small, undo] of STATES) {
    // (true: the 1024 one too; a list: the sizes named.)
    if (tag && !(small === true ? tag === '-1024' : Array.isArray(small) && small.includes(tag))) continue;
    if (only.length && !only.some((o) => (o.endsWith('*') ? name.startsWith(o.slice(0, -1)) : o === name))) continue;
    await how();
    await sleep(700);
    await picture(name + tag);
    if (undo) await undo();
    await act('cru-menu-open', 'false');
  }
}
await act('cru-freeze', '');
await scene('base');
try { app.kill(); } catch { /* gone */ }
d.close();
process.exit(missed ? 1 : 0);
