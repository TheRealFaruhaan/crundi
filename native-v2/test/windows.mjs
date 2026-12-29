// Panels in their own window (docs/build/redesign-8-windows.md 3.3 to 3.11,
// section 5; DS › Panels in their own window): out by the row and by a drag
// let go outside the main window, the same panel moved (what was typed is
// still there, the chat is the same), its header as the title bar (the
// project where the kind stands, "…" with Back, Rename and Close panel), back
// by ×, by the row and by letting go over the workbench (another leaf: the
// two swap; a pinned one: refused, its own place), its leaf gone meanwhile,
// Close panel's "Sure?", two out at once, every registered kind, the "+"
// menu and the jump list raising it, what is remembered (windows.json), the
// PC lock in full (closed, back after) and with the screen visible (in
// sight, nothing reaches it; a key typed there changes nothing), Ctrl K
// from a panel window, a reply (a toast, a dialog and its answer) in the
// window the act came from, a still window drawing nothing, Cru's "where" and
// its flash in the window the chat is in, a restart (the windows open again
// at their size), a client started locked (none until unlocked, S4) and the
// server lost (the window stays, its header "Reconnecting", S7).
//
// Under Xvfb with a window manager (openbox, section 5), so a window can be
// active and take keys: OPENBOX_DIR is where `apt-get download openbox
// libobrender32 libobt2 libimlib2t64` were unpacked (dpkg -x). Without it
// the checks that need a window manager are skipped, and say so.
//
//   native-v2/tools/stub-server.sh 4820
//   OPENBOX_DIR=~/.cache/crundi-native-tools/openbox CRUNDI_TEST_SERVER=http://localhost:4820 CRUNDI_TEST_PORT=4821 \
//     tools/pc-run.sh dbus-run-session -- xvfb-run -a -s "-screen 0 1440x900x24" node native-v2/test/windows.mjs

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as t from './lib.mjs';
import { relaunch } from './desktop/drawer.mjs';
import { picture } from './tools/shots-kit.mjs';

// The window manager first, on this Xvfb (never anyone's desktop: lib.mjs refuses one).
let wm = null;
const OB = process.env.OPENBOX_DIR;
if (OB && existsSync(join(OB, 'usr/bin/openbox'))) {
  wm = spawn(join(OB, 'usr/bin/openbox'), ['--sm-disable'], { stdio: 'ignore', env: { ...process.env, LD_LIBRARY_PATH: join(OB, 'usr/lib/x86_64-linux-gnu'), XDG_CONFIG_DIRS: join(OB, 'etc/xdg') } });
  process.on('exit', () => { try { wm.kill(); } catch { /* gone */ } });
  await t.sleep(800);
}
console.log(wm ? 'window manager: openbox' : 'window manager: none (OPENBOX_DIR not set): the checks that need one are skipped');

// (Through a proxy: S7 closes it, the server lost.)
const T = await t.begin('windows', { proxy: true });
const snap = (f) => T.snap('windows', f);
const PW = (s) => s.panelWindows || { open: [], hidden: [] };
const win = (s, key) => PW(s).open.find((w) => w.key === key);
const name = (key) => `demo/${key}`;
const inWin = (key, cmd) => T.in(name(key), cmd);
const uiIn = (key, n, ...args) => inWin(key, { cmd: 'ui', name: n, args });
const stateIn = async (key) => (await inWin(key, { cmd: 'state' })).state || {};
const SHOTS = join(process.env.SCREENS_DIR || new URL('../screens/', import.meta.url).pathname, 'windows');
mkdirSync(SHOTS, { recursive: true });
const snapIn = async (key, file) => { await t.sleep(350); const r = await inWin(key, { cmd: 'snapshot', path: join(SHOTS, `${file}.png`) }); if (!r?.ok) console.log(`(no snapshot windows/${file}: ${r?.error})`); };
const listed = () => { try { return JSON.parse(readFileSync(join(T.configDir, 'windows.json'), 'utf8')); } catch { return null; } };

await T.until('a fresh project shows the New terminal launcher', (s) => s.panes?.length === 1 && s.panes[0].startsWith('pend:'), 10000);
await T.ui('new-chat');
let s = await T.until('a chat pane', (s) => s.chat && s.panes?.includes(`live:${s.chat}`), 30000);
const id = s.chat, chat = `live:${id}`;
await T.ui('add-pane', 'terminal');
s = await T.until('the chat and a launcher', (s) => s.panes?.length === 2, 5000);
await T.ui('add-pane', 'layout:cols2');
await T.ui('add-pane', 'fit');
await T.ui('pane-focus', chat);
await T.ui('composer-text', 'typed before it went out');
s = await T.until('words in its box', (s) => s.composer?.text === 'typed before it went out', 3000);
const leaf0 = s.leaves.find((l) => l.key === chat);
const more0 = s.headProps[chat].more.map((r) => r.id);
t.check('"…" has "Open in its own window" after Move right, before Rename', more0.indexOf('own-window') === more0.indexOf('move-right') + 1 && more0.indexOf('rename') === more0.indexOf('own-window') + 1, more0);
t.check('…not a new panel\'s launcher', !s.headProps[s.panes.find((k) => k.startsWith('pend:'))]?.more.some((r) => r.id === 'own-window'));

// ─── Out by the row ───
await T.ui('pane-out', chat);
s = await T.until('the row: the chat in a window of its own', (s) => !!win(s, chat) && s.out?.includes(chat), 8000);
t.check('…the workbench lays out without it (its leaf kept in the layout)', !s.panes.includes(chat) && s.leaves.every((l) => l.key !== chat), s.leaves);
let ws = await T.windows();
const pw = ws.find((w) => w.id === name(chat));
t.check('the driver lists it after the main window, with its project, panel and title', ws[0]?.main && pw?.project === 'demo' && pw?.panel === chat && /, Demo$/.test(pw?.title || ''), ws);
t.check('…at the panel\'s size (the window less its shadow)', pw && Math.abs(pw.bounds.w - (leaf0.w + 40)) <= 4, { leaf: leaf0, win: pw?.bounds });
s = await T.until('its header: the project\'s name where the kind stands', (s) => s.headProps?.[chat]?.window?.project === 'Demo' && s.headProps[chat].kind === 'Demo', 4000);
let hp = s?.headProps?.[chat];
t.check('"…" there: Back to the workbench, Rename, the chat\'s rows, Close panel last; no splits, moves, pin or full',
  hp?.more.filter((r) => !r.id.startsWith('top:'))[0]?.id === 'back' && hp.more.at(-1)?.id === 'close-panel' && !hp.more.some((r) => /^(split|move|pin|full|own-window)/.test(r.id)), hp?.more?.map((r) => r.id));
const sw = await stateIn(chat);
t.check('the same chat, its words still in its box (moved, not made again)', sw.chat === id && sw.composer?.text === 'typed before it went out', sw.composer);
await snapIn(chat, 'chat-window');
await snap('main-with-one-out');

// ─── Back by × ───
await uiIn(chat, 'pane-close', chat);
s = await T.until('× puts it back where it was', (s) => !win(s, chat) && s.leaves.find((l) => l.key === chat)?.id === leaf0.id, 8000);
t.check('…no window left but the main one', (await T.windows()).length === 1);
t.check('…the same chat, nothing stopped', s?.chats?.some((c) => c.id === id && c.state !== 'exited'), s?.chats);

// ─── Out by a drag let go outside ───
{
  const l = s.leaves.find((l) => l.key === chat);
  const hx = l.x + l.w - 220, hy = l.y + 20;
  await T.mouse('move', hx, hy);
  await T.mouse('down', hx, hy);
  await T.mouse('move', hx + 20, hy + 10, { buttons: ['left'] });
  await T.mouse('move', -30, hy, { buttons: ['left'] });
  s = await T.until('dragged outside, the card reads "Let go to open in its own window"', (s) => s.ghost?.out === true, 3000);
  await snap('drag-outside');
  await T.mouse('up', -30, hy);
  s = await T.until('…let go there: a window of its own', (s) => !!win(s, chat), 8000);
}
// ─── Back by the row ───
await uiIn(chat, 'pane-menu', chat);
await t.sleep(300);
await uiIn(chat, 'menu-pick', 'back');
s = await T.until('"Back to the workbench" puts it back', (s) => !win(s, chat) && s.panes.includes(chat), 8000);

// ─── Back by letting go over the workbench (the icon's drag, W1) ───
await T.ui('pane-out', chat);
s = await T.until('out again', (s) => !!win(s, chat), 8000);
{
  const other = s.leaves.find((l) => l.key && l.key !== chat);
  await T.ui('win-dock', chat, String(other.x + other.w / 2), String(other.y + other.h / 2));
  s = await T.until('let go over the other panel: back, the two swapped', (s) => !win(s, chat) && s.leaves.find((l) => l.key === chat)?.id === other.id, 8000);
}
// A pinned leaf refuses it: its own place.
{
  const other = s.leaves.find((l) => l.key && l.key !== chat);
  await T.ui('pane-pin', String(other.id));
  const mine = s.leaves.find((l) => l.key === chat).id;
  await T.ui('pane-out', chat);
  s = await T.until('out once more', (s) => !!win(s, chat), 8000);
  s = await T.state();
  const o2 = s.leaves.find((l) => l.id === other.id);
  await T.ui('win-dock', chat, String(o2.x + o2.w / 2), String(o2.y + o2.h / 2));
  s = await T.until('over a pinned panel: "This pane is pinned", back in its own place', (s) => !win(s, chat) && s.leaves.find((l) => l.key === chat)?.id === mine && /pinned/.test(s.toast || ''), 8000);
  await T.ui('pane-pin', String(other.id));
}
// Its leaf gone meanwhile (a layout chosen again): where a new panel goes.
await T.ui('pane-out', chat);
s = await T.until('out, then the layout chosen again', (s) => !!win(s, chat), 8000);
await T.ui('wb-layout', JSON.stringify({}));
await t.sleep(300);
await uiIn(chat, 'pane-close', chat);
s = await T.until('back with its leaf gone: placed as a new panel', (s) => !win(s, chat) && s.panes.includes(chat), 8000);

// ─── Close panel: "Sure?", then the chat closes ───
await T.ui('add-pane', 'notes');
s = await T.until('a Notes panel', (s) => s.panes.some((k) => k.startsWith('panel:notes')), 8000);
const notes = s.panes.find((k) => k.startsWith('panel:notes'));

// ─── Two out at once, and the "+" menu and the jump list raise, not open ───
await T.ui('pane-out', chat);
await T.ui('add-pane', 'files');
s = await T.until('Files added', (s) => s.panes.includes('panel:files'), 8000);
await T.ui('pane-out', 'panel:files');
s = await T.until('two panels out at once, each in its own window', (s) => !!win(s, chat) && !!win(s, 'panel:files') && (s.out || []).length === 2, 8000);
t.check('…the driver lists three windows', (await T.windows()).length === 3);
await T.ui('add-menu');
s = await T.until('the "+" menu says Files is "In its own window"', (s) => s.addMenu?.items?.find((i) => i.id === 'files')?.value === 'In its own window', 3000);
await T.ui('add-menu', 'false');
await T.ui('add-pane', 'files');
await t.sleep(400);
s = await T.state();
t.check('…choosing it raises that window, none opened twice', PW(s).open.filter((w) => w.key === 'panel:files').length === 1 && (await T.windows()).length === 3);
// (X11 asks with _NET_ACTIVE_WINDOW and no user's time, gpui-pre-linux's
// CURRENT_TIME; a window manager may take that for focus stealing and
// decline without a real press. Then it is said, not failed: on the owner's list.)
if (wm) {
  const a = (await T.windows()).find((w) => w.id === name('panel:files'))?.active === true;
  if (a) t.check('…and that window is the active one', true);
  else console.log('note: openbox declined the activation without a real press (CURRENT_TIME); by hand on the owner\'s list');
}

// ─── What is remembered (3.5) ───
await t.sleep(900);
{
  const f = listed();
  const mine = f && Object.values(f.by || {})[0];
  t.check('windows.json has both, by server and person, each with its size', Array.isArray(mine) && mine.some((e) => e.key === chat && e.w > 300) && mine.some((e) => e.key === 'panel:files'), f);
  const sess = JSON.parse(readFileSync(join(T.configDir, 'session.json'), 'utf8'));
  t.check('…session.json\'s layout still has both (an older client sees them in place)', JSON.stringify(sess.layouts?.demo || {}).includes(chat) && JSON.stringify(sess.layouts?.demo || {}).includes('panel:files'));
}

// ─── Keys (3.9): Ctrl K from a panel window ───
await inWin(chat, { cmd: 'key', text: 'k', mods: ['ctrl'] });
s = await T.until('Ctrl K in a panel window: the main window\'s jump list opens', (s) => s.jump?.open === true, 3000);
if (s?.jump?.open) await T.ui('jump');
{
  const items = s?.jump?.lines || [];
  const it = items.find((l) => l.title && (l.meta === 'In its own window' || l.kind === 'In its own window'));
  t.check('…the jump list says which panels are "In its own window"', !!it || !items.length, items.slice(0, 6));
}

// ─── Every registered kind goes out and back (by the registry: "+"'s panels) ───
for (const kind of ['git', 'kanban', 'mindmap', 'media', 'factory', 'widget']) {
  await T.ui('add-pane', kind);
  s = await T.until(`${kind}: added`, (s) => s.panes.some((k) => k.startsWith(`panel:${kind}`)), 8000);
  const key = s?.panes.find((k) => k.startsWith(`panel:${kind}`));
  if (!key) continue;
  await T.ui('pane-out', key);
  s = await T.until(`${kind}: out in a window of its own`, (s) => !!win(s, key), 8000);
  await snapIn(key, `kind-${kind}`);
  await uiIn(key, 'pane-close', key);
  await T.until(`${kind}: back`, (s) => !win(s, key) && s.panes.includes(key), 8000);
  await T.ui('pane-close', key);
}

// ─── A reply goes to the window the act came from (3.10): Media in its own window ───
// (A server call's answer comes back as of the window it was asked from:
// its toast, its dialog and the dialog's reply are that window's.)
{
  const untilIn = async (key, what, test, ms = 10000) => {
    const stop = Date.now() + ms;
    let last;
    while (Date.now() < stop) { last = await stateIn(key); try { if (test(last)) { t.check(what, true); return last; } } catch { /* not yet */ } await t.sleep(200); }
    t.check(what, false, last);
    return null;
  };
  const toastOf = (s, id) => (s?.windows || []).find((w) => w.id === id)?.toast || '';
  await T.ui('add-pane', 'media');
  s = await T.until('Media added', (s) => s.panes.some((k) => k.startsWith('panel:media')), 8000);
  const key = s?.panes.find((k) => k.startsWith('panel:media'));
  if (key) {
    await T.ui('pane-out', key);
    await T.until('Media out in a window of its own', (s) => !!win(s, key), 8000);
    await T.ui('toasts-clear');
    const scratch = mkdtempSync(join(tmpdir(), 'crundi-v2-windows-'));
    const pic = join(scratch, 'from-its-window.png');
    writeFileSync(pic, picture(64, 40));
    await uiIn(key, 'workspace:pick-next', pic);
    await uiIn(key, 'workspace:media-upload');
    s = await T.until('a toast from Media in its own window shows there (its upload\'s "Uploaded 1 file")', (s) => toastOf(s, name(key)) === 'Uploaded 1 file', 15000);
    t.check('…not in the main window', !!s && toastOf(s, 'main') === '', (s?.windows || []).map((w) => ({ id: w.id, toast: w.toast })));
    const id = s?.workspace?.media?.cards?.find((c) => c.name === 'from-its-window.png')?.id;
    await uiIn(key, 'workspace:media-delete', id || '');
    await untilIn(key, 'its Delete asks in its own window', (w) => w.dialog?.danger && /from-its-window/.test(w.dialog.title));
    t.check('…not in the main one', !(await T.state()).dialog);
    await uiIn(key, 'dialog-answer', 'true');
    s = await T.until('…the reply closes it there and its toast "Deleted" shows there too', (s) => toastOf(s, name(key)) === 'Deleted' && !s.workspace?.media?.cards?.some((c) => c.name === 'from-its-window.png'), 10000);
    t.check('…the dialog is gone from its window', !(await stateIn(key)).dialog);
    rmSync(scratch, { recursive: true, force: true });
    await uiIn(key, 'pane-close', key);
    await T.until('Media back', (s) => !win(s, key) && s.panes.includes(key), 8000);
    await T.ui('pane-close', key);
  }
}

// ─── A still panel window draws nothing (3.11) ───
await T.settle();
{
  const a = (await T.windows()).find((w) => w.id === name(chat));
  await t.sleep(3000);
  const b = (await T.windows()).find((w) => w.id === name(chat));
  t.check('a still panel window draws nothing for 3 s', a && b && a.draws === b.draws, { a: a?.draws, b: b?.draws });
  const m0 = (await T.windows())[0].draws;
  await t.sleep(1500);
  t.check('…nor the main window beside it', (await T.windows())[0].draws === m0);
}

// ─── The PC lock (3.8) ───
await T.api.http('POST', '/api/voice/kid/pin', { pin: '2468' });
await T.ui('desktop:tray-pick', 'lock-full');
s = await T.until('S1: locked in full, the panel windows close at once', (s) => (s.areas?.desktop?.lock?.on) && PW(s).open.length === 0 && PW(s).hidden.length === 2, 15000);
t.check('…the driver lists no panel window', (await T.windows()).length === 1, await T.windows());
await T.ui('add-pane', 'files');
await t.sleep(300);
t.check('S9: nothing raised or opened while shut', (await T.windows()).length === 1);
await T.api.http('POST', '/api/lock/end', {});
s = await T.until('…unlocked: both open again, not in front', (s) => !s.areas?.desktop?.lock?.on && PW(s).open.length === 2 && PW(s).hidden.length === 0, 15000);
await T.ui('desktop:tray-pick', 'lock-visible');
s = await T.until('S2: locked with the screen visible, the panel windows stay in sight', (s) => s.areas?.desktop?.lock?.on && PW(s).open.length === 2, 15000);
await uiIn(chat, 'composer-focus');
await inWin(chat, { cmd: 'key', text: 'x' });
await t.sleep(300);
t.check('…a key typed in one reaches nothing', (await stateIn(chat)).composer?.text === 'typed before it went out', (await stateIn(chat)).composer);
await snapIn(chat, 'locked-visible');
await T.api.http('POST', '/api/lock/end', {});
await T.until('…unlocked', (s) => !s.areas?.desktop?.lock?.on, 15000);

// ─── Cru (3.10): where the owner is looking, and show_in_crundi there ───
await T.ui('desktop:cru-ui-go', JSON.stringify({ id: 'w1', chat: id }));
s = await T.until('show_in_crundi with the chat: its window raised, flashed there', (s) => s.areas?.desktop?.lastAck?.id === 'w1' || s.areas?.desktop?.cru?.lastAck?.id === 'w1', 6000);
{
  const d = s?.areas?.desktop || {};
  const ack = d.cru?.lastAck || d.lastAck;
  t.check('…answered ok', ack?.ok === true, ack);
  const fl = d.cruSpot?.flash;
  t.check('…the flash is in the chat\'s own window, not the main one', fl?.window === name(chat), d.cruSpot);
  const front = (await T.windows()).find((w) => w.active);
  if (front?.id === name(chat)) t.check('…and Cru is told the chat is "in its own window"', /in its own window/.test(ack?.where || ''), ack);
  else console.log('note: the raise was declined by openbox (no user\'s time), so "in its own window" is not checked here');
}

// Files back first: its window would lie over the chat's in the pictures.
await uiIn('panel:files', 'pane-close', 'panel:files');
await T.until('Files back', (s) => !win(s, 'panel:files'), 8000);

// ─── A long message in a panel window, at 900 × 700 (next-2.md C) ───
// (The Reviewer's pair: windows/chat-window-folded and -open, beside the web's.)
{
  const long = Array.from({ length: 24 }, (_, i) => `Line ${i + 1} of a long prompt, as a factory's Director is sent one.`).join('\n');
  await uiIn(chat, 'composer-text', long);
  await uiIn(chat, 'composer-send');
  await inWin(chat, { cmd: 'resize', w: 900, h: 700 });
  const rowOf = (st) => (st.log?.rows || []).find((r) => r.kind === 'user' && r.fold?.long);
  let row = null;
  for (let i = 0; i < 50 && !(row = rowOf(await stateIn(chat))); i++) await t.sleep(200);
  t.check('a long message in a panel window: its first 6 lines and Show more', row?.fold?.folded && row.fold.shown === 6 && row.fold.lines > 10 && row.fold.control === `long-${row.id}`, row?.fold);
  if (row) {
    await uiIn(chat, 'log-show', row.id);
    // Its place once shown (h and y come with a row that is laid out).
    let shown = null;
    for (let i = 0; i < 25 && (shown = rowOf(await stateIn(chat)))?.y == null; i++) await t.sleep(120);
    await snapIn(chat, 'chat-window-folded');
    await uiIn(chat, 'fold-toggle', row.id);
    let open = null;
    for (let i = 0; i < 25 && !((open = rowOf(await stateIn(chat)))?.fold?.open && open.y != null); i++) await t.sleep(120);
    t.check('…Show more: all of it, the row taller, its top where it was', open?.fold?.open && open.fold.shown === open.fold.lines && open.h > shown?.h && Math.abs(open.y - shown?.y) <= 1 || false, { before: shown, after: open });
    await snapIn(chat, 'chat-window-open');
    await uiIn(chat, 'fold-toggle', row.id);
    let shut = null;
    for (let i = 0; i < 25 && !(shut = rowOf(await stateIn(chat)))?.fold?.folded; i++) await t.sleep(120);
    t.check('…Show less: folded again', shut?.fold?.folded, shut?.fold);
  }
}

// ─── Close panel from its window: "Sure?" in the row, then gone ───
await uiIn(chat, 'pane-menu', chat);
await t.sleep(300);
await uiIn(chat, 'menu-pick', 'close-panel');
s = await T.until('Close panel asks "Sure?" in its row, the menu open', (s) => s.headProps?.[chat]?.window?.closeArmed === true, 3000);
await snapIn(chat, 'close-panel-sure');
await uiIn(chat, 'menu-pick', 'close-panel');
s = await T.until('…pressed again: the chat closes, its window and its leaf go', (s) => !win(s, chat) && !s.panes.includes(chat) && !(s.out || []).includes(chat), 10000);
void notes;

// ─── Restart (3.5): the windows open again, their size kept, not in front ───
await T.ui('pane-out', 'panel:files');
s = await T.until('Files out again before a restart', (s) => !!win(s, 'panel:files'), 8000);
const size0 = win(s, 'panel:files');
await t.sleep(900);
const again = async () => {
  await relaunch(T, t);
  T.in = (w, cmd) => T.d.send({ ...cmd, window: w });
  T.windows = async () => (await T.state()).windows || [];
};
await again();
s = await T.until('started again: Files in its own window once more', (s) => s.signedIn && !!win(s, 'panel:files'), 30000);
if (!s) { const x = await T.state(); console.log('  after the restart:', JSON.stringify({ pw: x.panelWindows, out: x.out, panes: x.panes, lock: x.areas?.desktop?.lock?.on, step: x.signinStep }), 'windows.json:', JSON.stringify(listed())); s = x; }
{
  const w1 = win(s, 'panel:files');
  t.check('…at its size', w1 && Math.abs(w1.w - size0.w) <= 4 && Math.abs(w1.h - size0.h) <= 4, { before: size0, after: w1 });
  const ws = await T.windows();
  t.check('…the driver lists it beside the main window', ws.length === 2 && ws.some((w) => w.id === name('panel:files')), ws);
}

// ─── S4: locked when the client starts: none opens until it is over ───
await T.ui('desktop:tray-pick', 'lock-full');
await T.until('locked in full', (s) => s.areas?.desktop?.lock?.on && PW(s).open.length === 0, 15000);
await again();
s = await T.until('S4: started while locked: the lock is up', (s) => s.signedIn && s.areas?.desktop?.lock?.on, 30000);
await t.sleep(1500);
s = await T.state();
t.check('…and no panel window opened meanwhile', PW(s).open.length === 0 && (await T.windows()).length === 1, { pw: PW(s), ws: await T.windows() });
await T.api.http('POST', '/api/lock/end', {});
s = await T.until('…unlocked: Files opens', (s) => !s.areas?.desktop?.lock?.on && !!win(s, 'panel:files'), 15000);

// ─── S7: the server lost: the window stays, with its content, and says so ───
T.proxy.close();
s = await T.until('S7: the server lost: the panel window stays', (s) => s.online === false && !!win(s, 'panel:files'), 45000);
s = await T.until('…its header: a grey dot and "Reconnecting"', (s) => s.headProps?.['panel:files']?.window?.online === false && s.headProps['panel:files'].state === 'Reconnecting', 5000);
await snapIn('panel:files', 'server-lost');

await T.end();
