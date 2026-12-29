#!/usr/bin/env node
// The native half of delivery 2's composer pictures (docs/build/redesign-8-2.md
// 11.2; rows 19 to 23, 32 and 33 of test/tools/shots-states-2.mjs): the client
// signed in to the shots front (test/tools/shots-server.mjs), the one chat
// ($pics, project Lantern) alone in the workbench (or as wide as the web's
// row says), the row's scene set on the front, then what the web's row does,
// done through the driver; a picture of the window as
// screens/redesign-8/2/<name>-native.png (a row marked small also
// <name>-1024-native.png).
//
//   tools/pc-run.sh node test/tools/shots-server.mjs up 4790        (the front on 4791)
//   CRUNDI_TEST_PORT=4792 NATIVE_BIN=… tools/pc-run.sh dbus-run-session -- xvfb-run -a -s "-screen 0 1600x1000x24" node test/chat-shots-2.mjs http://127.0.0.1:4791 [name …]
//   tools/pc-run.sh node test/tools/shots-server.mjs down 4790
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, createWriteStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { totpNow } from '../../src/auth-password.js';
import { driver, sleep } from './lib.mjs';
import { virtualOnly } from './virtual.mjs';
import { grabAt } from './tools/xwin.mjs';

const [FRONT, ...only] = process.argv.slice(2);
const PORT = Number(process.env.CRUNDI_TEST_PORT || 0), BIN = process.env.NATIVE_BIN;
if (!FRONT || !PORT || !BIN) { console.error('usage: CRUNDI_TEST_PORT=… NATIVE_BIN=… node test/chat-shots-2.mjs <front> [name …]'); process.exit(2); }
virtualOnly();
const seed = (await (await fetch(`${FRONT}/__shots`)).json()).session;
const DIR = process.env.PAIRS_DIR || fileURLToPath(new URL('../screens/redesign-8/2/', import.meta.url));
mkdirSync(DIR, { recursive: true });

const configDir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-chatshots-'));
const files = mkdtempSync(join(tmpdir(), 'crundi-v2-chatshots-files-'));
process.on('exit', () => { for (const d of [configDir, files]) try { rmSync(d, { recursive: true, force: true }); } catch { /* gone */ } });
const log = createWriteStream(join(tmpdir(), 'crundi-v2-chat-shots.log'), { flags: 'a' });
// (An upload as slow as the web's picture shows it under way.)
const env = { ...process.env, CRUNDI_TEST_PORT: String(PORT), CRUNDI_CONFIG_DIR: configDir, CRUNDI_OPEN_URL_FILE: join(configDir, 'open-url.txt'), CRUNDI_TEST_UPLOAD_KBPS: '400' };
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

const PICS = `live:${seed.pics}`;
/** The chat alone, or `px` wide with an empty panel beside it (the web's `wide`). */
async function lay(px, key = PICS) {
  if (!px) { await ui('wb-layout', JSON.stringify({ root: { t: 'leaf', _id: 1, key }, next_id: 2 })); await sleep(900); return; }
  const gw = (await state()).grid?.w || 1344, a = (100 * px) / (gw - 7);
  await ui('wb-layout', JSON.stringify({ root: { t: 'split', _id: 1, dir: 'row', sizes: [a, 100 - a], kids: [{ t: 'leaf', _id: 2, key: PICS }, { t: 'leaf', _id: 3, key: null }] }, next_id: 4 }));
  await sleep(900);
}
const write = (text) => async () => { await ui('composer-focus'); await ui('composer-text', text); await sleep(200); };
const menuOf = (...a) => async () => { await ui('composer-menu', ...a); await until('the menu', (s) => s.shellMenu, 4000); };
const later = async () => { await ui('later-open'); await until('Send later\'s menu', (s) => s.shellMenu, 4000); };
const chain = (...fns) => async () => { for (const f of fns) await f(); };
// (Sent in 64 KB slices: files big enough that the rows show a share, as the web's picture does.)
const upload = (name, kb = 8) => async () => { const p = join(files, name); writeFileSync(p, Buffer.alloc(kb * 1024, 'invented')); await ui('pick-next', p); await ui('attach-button'); await sleep(250); };

// N4 (8.1, 8.2): the log's ends, a row's card, the header's counts, "…" and pops.
const toEnd = () => chain(() => ui('log-jump'), () => sleep(500))();
const toTop = () => chain(() => ui('log-scroll', '-1000000'), () => sleep(500))();
const card = (id) => () => ui('tool-toggle', id);
const head = (a) => async () => { await ui('chat-head', a); await until('its popover', (s) => s.headPop || s.log?.goal?.planOpen, 4000); };
const panelMenu = async () => { await ui('pane-menu', PICS); await until('the menu', (s) => s.shellMenu || s.log?.menu, 4000); };

// Phase 2 (docs/build/next-2.md C, E, F; compare.md section 2). Driver actions these rows need that the client may
// not have yet: `log-show <id>` (the message's top at the log's top), `fold-toggle <id>` (its Show more / Show less,
// as a press) and `chat-font <px|max>` (the chat's text size). A row whose action is missing is said and not taken,
// so a picture is never of the wrong state.
let missing = '';
const need = (name, ...args) => async () => { const r = await ui(name, ...args); if (r && r.ok === false && /unknown ui action/.test(r.error || '')) missing = missing || name; await sleep(400); };
const showMsg = (id) => need('log-show', id);
// fold-toggle when the client has it; else the first Show more on screen, pressed (the message is at the top by then).
const unfold = (id) => async () => { const r = await ui('fold-toggle', id); if (r && r.ok === false && /unknown ui action/.test(r.error || '')) await pressWords('Show more')(); await sleep(400); };
const largest = need('chat-font', 'max');
// The first "Show more" on screen, pressed as a person would (the driver's find: a control by its words).
const pressWords = (words) => async () => { const b = await ui('find', words); if (!b || !b.ok) { missing = missing || `a control "${words}" on screen`; return; } await d.send({ cmd: 'mouse', kind: 'click', x: b.x + b.w / 2, y: b.y + b.h / 2 }); await sleep(400); };

// [name, how, scene, { px, small }]: as shots-states-2.mjs's rows. (The PC's
// panes stop at 340: the web's 312-wide row is taken at 340.)
const STATES = [
  // N4: rows 1 to 5 and 11 to 17 of 11.2 (the log's rows, the header).
  ['chat', null, 'chat', { small: true }], ['chat-rows', toEnd, 'chat-rows', { small: true }], ['chat-rows-top', toTop, 'chat-rows', { small: true }],
  ['chat-thinking-live', null, 'chat-stream'], ['chat-writing', null, 'chat-writing'],
  ['chat-edit-open', card('shot-edit'), 'chat-edits'], ['chat-write-open', card('shot-write'), 'chat-edits'], ['chat-write-long', chain(card('shot-long'), toEnd), 'chat-long'],
  ['chat-groups', null, 'chat-groups'], ['chat-group-open', card('g:shot-g2'), 'chat-groups'], ['chat-step-failed-open', card('shot-failed'), 'chat-groups'],
  ['chat-failed-turn', null, 'chat-failed'], ['chat-ended', null, 'chat-ended'], ['chat-days', toTop, 'chat-days'],
  ['chat-band', null, 'band'], ['chat-goal-stopped', null, 'goal-stopped'],
  ['wait-more', null, 'wait-more'], ['wait-task', null, 'wait-task'], ['wait-limit', null, 'wait-limit'],
  ['head-full', null, 'head'], ['head-496', null, 'head', { px: 480 }], ['head-439', null, 'head', { px: 425 }],
  ['chat-more', panelMenu, 'head', { small: true }],
  ['agents-list', head('chat-agents'), 'head'], ['commands-list', head('chat-tasks'), 'head'],
  ['agent-transcript', chain(head('chat-agents'), async () => { const r = (await state()).headPop?.rows?.[0]; if (r) await ui('agent-open', r.id, 'list'); await sleep(600); }), 'head'],
  ['icon-picker', head('chat-icon'), 'head'], ['icon-none', chain(head('chat-icon'), () => ui('chat-icon-search', 'zebra')), 'head'],
  ['plan-panel', head('chat-plan'), 'plan'],
  // N5: rows 6 to 10 of 11.2 (8.3, the log's cards).
  ...['waiting', 'once', 'sent', 'owner', 'answered'].map((n) => [`perm-${n}`, null, `perm-${n}`]),
  ...['running', 'away', 'failed'].map((n) => [`pc-${n}`, null, `pc-${n}`]),
  ['factory-ask', chain(() => ui('fr-toggle', 'shot-fr', 'files'), toEnd), 'factory-ask'], ['factory-merged', null, 'factory-merged'],
  ['question-one', null, 'q-one'], ['question-note', chain(() => ui('q-note', '0', '0'), () => ui('q-note-type', '0', 'below it on a phone')), 'q-several'], ['question-several', () => ui('q-pick', '0', '0'), 'q-several'],
  ['question-outlived', null, 'q-outlived'], ['question-answered', null, 'q-answered'],
  ['homepool-access', null, 'hp-access'], ['homepool-browser', null, 'hp-browser'], ['homepool-answered', null, 'hp-answered'],
  ['composer-typed', write('Put the lane map beside the list, and below it on a phone.\nLight the stalls that are open.'), 'chat'],
  ['composer-slash', write('/b'), 'chat'],
  ['composer-working', null, 'working'], ['composer-stop', () => ui('composer-stop'), 'working'],
  ['composer-queued', null, 'queued'], ['composer-sent', null, 'sent'],
  ['composer-502', null, 'working', { px: 486 }], ['composer-326', null, 'working', { px: 340, small: true }],
  ['mode-menu', menuOf('mode'), 'chat'], ['mode-no-bypass', menuOf('mode'), 'no-bypass'],
  ['model-menu', menuOf('model'), 'chat'], ['model-effort', menuOf('model', 'effort'), 'chat'], ['model-compact', menuOf('model', 'compact'), 'chat'], ['model-working', menuOf('model'), 'working'],
  ['later-menu', chain(write('Write what changed today in the notes'), later), 'later'], ['later-empty', later, 'later'],
  ['later-no-warmer', chain(write('Draw the crafts lanes'), later), 'later-off'],
  ['later-pick', chain(write('Write what changed today in the notes'), () => ui('later-pick'), () => sleep(600)), 'later'],
  ['scheduled-rows', () => ui('later-reload'), 'scheduled'], ['scheduled-list', chain(() => ui('later-reload'), () => sleep(500), () => ui('later-list'), () => sleep(600)), 'scheduled'],
  ['settings-chats', chain(() => ui('tab', 'settings'), () => sleep(900), () => ui('settings-open', 'chats'), () => sleep(1200)), 'settings-chats'],
  ['old-model-menu', menuOf('model'), 'old-server'], ['old-mode-menu', menuOf('mode'), 'old-server'],
  // Phase 2, C (rows 1-4): 10 lines whole and 11 folded; opened; the 40 opened (Show less at its end); a shared chat's
  // owner and collaborator; the largest text; a narrow pane (the paragraph wraps to more lines).
  ['fold-10-11', showMsg('shot-f10'), 'chat-fold', { small: true }],
  ['fold-open', chain(showMsg('shot-f10'), unfold('shot-f11'), showMsg('shot-f11')), 'chat-fold'],
  ['fold-40-open', chain(showMsg('shot-f40'), unfold('shot-f40'), toEnd), 'chat-fold'],
  ['fold-end', toEnd, 'chat-fold'],
  ['fold-shared', showMsg('shot-fown'), 'chat-fold'],
  ['fold-largest', chain(largest, showMsg('shot-f10')), 'chat-fold', { small: true }],
  ['fold-narrow', showMsg('shot-fwrap'), 'chat-fold', { px: 360, small: true }],
  // E (rows 11, 12): Bash rows with line breaks, folded; the cards with long texts of several lines.
  ['chat-bash-lines', toEnd, 'chat-bash-lines', { small: true }], ['chat-bash-lines-narrow', toEnd, 'chat-bash-lines', { px: 360 }],
  ['perm-long', null, 'perm-long', { small: true }], ['question-long', null, 'q-long'], ['homepool-long', null, 'hp-long'],
  ['pc-long', null, 'pc-long'], ['factory-long', chain(() => ui('fr-toggle', 'shot-fr', 'files'), () => ui('fr-toggle', 'shot-fr', 'fu'), toEnd), 'factory-long'],
  // F (row 14): the composer at one line and at four.
  ['composer-one', write('Put the lane map beside the list.'), 'chat'],
  ['composer-four', write('Put the lane map beside the list,\nand below it on a phone.\nLight the stalls that are open,\nand grey out the rest.'), 'chat'],
  // C (row 5): the Director's own chat (project Orchard), its first message the factory's long prompt, folded.
  ['fold-director', toTop, '4a', { director: true }],
  // (Last: a held command and an upload the front never answers stay.)
  ['upload-alert', chain(upload('lanes.pdf'), () => until('the alert line', (s) => s.composer?.alert, 8000)), 'upload-failed'],
  ['uploads', chain(() => ui('alert-dismiss'), upload('lanes of the market, drawn by hand.pdf', 1024), upload('stalls.csv', 4096), () => sleep(1300)), 'upload-going'],
  ['composer-held', chain(() => ui('alert-dismiss'), write('/autocompact 600k'), () => ui('composer-send'), () => sleep(700)), 'held'],
  // 9.5: the head's key opens the popover; "Pre-authorise a secret" opens the form, the first switched on.
  ['secrets', chain(() => ui('sec-open'), () => until('the popover', (s) => s.secretsDialog && s.secretsDialog.grants?.length, 6000)), 'head'],
  ['secrets-none', chain(() => ui('sec-open'), () => until('the popover, loaded', (s) => s.secretsDialog && !s.secretsDialog.loading, 6000)), 'secrets-none'],
  ['secrets-form', chain(() => ui('sec-open'), () => until('the popover, loaded', (s) => s.secretsDialog && !s.secretsDialog.loading, 6000), () => ui('sec-form'), () => ui('sec-tick', 'MAP_TILES_KEY')), 'secrets-none'],
  // 9.1: voice mode on (the front's listen socket says the words): the recorder in the field's place.
  ['recorder', chain(() => ui('mic-tap'), () => until('recording', (s) => s.composer?.recording, 6000), () => sleep(2500)), 'recorder'],
  ['recorder-silent', chain(() => ui('mic-tap'), () => until('recording', (s) => s.composer?.recording, 6000), () => sleep(1500)), 'recorder-silent'],
];

for (const [name, how, sc, o = {}] of STATES) {
  if (only.length && !only.some((x) => (x.endsWith('*') ? name.startsWith(x.slice(0, -1)) : x === name))) continue;
  for (const size of o.small ? [[1440, 900], [1024, 700]] : [[1440, 900]]) {
    await d.send({ cmd: 'resize', w: size[0], h: size[1] });
    await scene(sc);
    // (The mic is asked about once a minute: asked again in this scene, as the web's page loads it.)
    await ui('voice-recheck');
    await ui('tab', 'workbench');
    await sleep(1200);
    if (o.director) { await ui('select-project', 'orchard'); await until('Orchard open', (s) => s.project === 'orchard'); await ui('tab', 'workbench'); await lay(null, `live:${seed.director}`); await until('the log', (s) => s.log?.rows?.length || s.log, 8000); }
    else await lay(o.px);
    await until('the composer', (s) => s.composer, 8000);
    await ui('composer-text', '');
    await ui('composer-blur');
    await sleep(300);
    missing = '';
    if (how) await how();
    await sleep(700);
    if (missing) console.log(`SKIP  ${name}: the driver has no ${missing} yet`);
    else await picture(size[0] === 1440 ? `${name}-native` : `${name}-${size[0]}-native`);
    if (name === 'fold-largest') await ui('chat-font', 'reset');
    if (o.director) { await ui('select-project', 'lantern'); await until('Lantern open', (s) => s.project === 'lantern'); }
    await d.send({ cmd: 'key', text: 'Escape', mods: [] });
    await ui('later-list-close');
    await ui('sec-close');
    await ui('chat-pop-close');
    await ui('agent-close');
    if (name === 'plan-panel') await ui('chat-head', 'chat-plan');
    await ui('voice-escape');
    await ui('composer-text', '');
  }
}
await d.send({ cmd: 'resize', w: 1440, h: 900 });
await scene('base');
try { app.kill(); } catch { /* gone */ }
d.close();
process.exit(0);
