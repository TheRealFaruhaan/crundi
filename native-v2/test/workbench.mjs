// The workbench's suite (F80, F77, F64, F83; redesign-8 N2): the "+" menu
// and its items, add-pane, Share the width out again and Layout, moving a
// pane by its head (swap, a pinned one refused, the ghost drawn and not the
// bodies), renaming a chat by its title, the header's kind word, folds and
// "…" in the web's order, "Sure?", Move left and right, full screen over the
// whole window and the order Esc leaves it in, the double-click on an empty
// pane, the launcher's last-used mark, and a still workbench of five panels
// drawing nothing. Run as test/lib.mjs's header says (a FRESH stub server
// each run).

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as t from './lib.mjs';

const T = await t.begin('workbench');
const snap = (f) => T.snap('workbench', f);
const leafOf = (s, key) => s.leaves?.find((l) => l.key === key);
const keyAt = (s, id) => s.leaves?.find((l) => l.id === id)?.key;

await T.until('a fresh project shows the New terminal launcher', (s) => s.panes?.length === 1 && s.panes[0].startsWith('pend:'), 10000);

// ─── The "+" menu (F77) ───
// (Found by its label, "Add to workbench": the project bar is the shell's.)
const plusAt = async () => { const f = await T.ui('find', 'Add to workbench'); return f?.ok ? { x: f.x + f.w / 2, y: f.y + f.h / 2, bottom: f.y + f.h, left: f.x } : { x: 379, y: 64, bottom: 78, left: 365 }; };
let PLUS = await plusAt();
await T.mouse('click', PLUS.x, PLUS.y);
const m0 = await T.until('the project bar\'s "+" opens the menu', (s) => s.addMenu?.open, 5000);
t.check('the menu has the web\'s items, Panel among them (F64)', JSON.stringify(m0?.addMenu.items.map((i) => i.label)) === JSON.stringify(['Terminal', 'Files', 'Git', 'Kanban', 'Notes', 'Mindmap', 'Media', 'Factory', 'Widget', 'Share the width out again', 'Layout']), m0?.addMenu.items);
// (The "+" is 28 square about its centre.)
t.check('it sits 4px under the "+", level with its left edge', m0 && Math.abs(m0.addMenu.y - (PLUS.y + 14 + 4)) <= 1.5 && Math.abs(m0.addMenu.x - (PLUS.x - 14)) <= 1.5, { menu: m0?.addMenu && { x: m0.addMenu.x, y: m0.addMenu.y }, plus: PLUS });
await snap('add-menu');
const lay = m0.addMenu.items.find((i) => i.id === 'layout');
await T.mouse('move', lay.x + 20, lay.y + lay.h / 2);
const m1 = await T.until('hovering Layout opens its presets', (s) => s.addMenu?.layouts, 3000);
await snap('add-menu-layout');
t.check('the presets are the web\'s', JSON.stringify(m1?.addMenu.sub.map((i) => i.label)) === JSON.stringify(['2 columns', '3 columns', '2×2 cross', 'Left + right split', 'Top + bottom split']), m1?.addMenu.sub);
// A press outside closes it.
await T.mouse('click', 900, 600);
await T.until('a press outside closes the menu', (s) => !s.addMenu?.open, 3000);

// Files through the menu, by a click on the item.
await T.mouse('click', PLUS.x, PLUS.y);
const m2 = await T.until('the menu opens again', (s) => s.addMenu?.open, 3000);
const files = m2.addMenu.items.find((i) => i.id === 'files');
await T.mouse('click', files.x + 20, files.y + files.h / 2);
await T.until('Files from the menu opens a Files pane, the menu closed', (s) => s.panes?.includes('panel:files') && !s.addMenu?.open, 8000);
// Files again: refused with the web's words.
await T.ui('add-pane', 'files');
await T.until('a second Files is refused: "Files is already in the workbench"', (s) => /Files is already in the workbench/.test(s.toast || ''), 3000);
// Panel (the add-pane driver action, F64).
await T.ui('add-pane', 'panel');
await T.until('Panel adds a panel pane', (s) => s.panes?.some((k) => k.startsWith('panel:widget')), 8000);
await T.ui('add-pane', 'terminal');
// (Files took the first launcher's place, as the next pane placed does.)
await T.until('Terminal adds a launcher', (s) => s.panes?.some((k) => k.startsWith('pend:')) && s.panes.length >= 3, 5000);
await T.ui('add-pane', 'layout:cols2');
await T.until('Layout: 2 columns lays the panes out again', (s) => s.leaves?.length >= 3 && s.leaves.every((l) => l.y === s.leaves[0].y), 3000);
await T.ui('add-pane', 'fit');
await t.sleep(300);
await snap('after-add');

// ─── A chat (rename, tags, "…", full screen) ───
// Start clean: only the chat and one launcher.
let s = await T.state();
for (const k of s.panes.filter((k) => k.startsWith('panel:'))) { await T.ui('pane-close', k); }
await T.ui('new-chat');
s = await T.until('a chat pane', (s) => s.chat && s.panes?.includes(`live:${s.chat}`), 30000);
const chat = `live:${s.chat}`;
await T.until('the chat\'s header names its kind "Chat" (redesign-2 3.6)', (s) => s.headProps?.[chat]?.kind === 'Chat', 5000);
await T.ui('add-pane', 'layout:cols2');
await T.ui('add-pane', 'fit');
s = await T.until('the chat and a launcher side by side', (s) => s.leaves?.filter((l) => l.key).length >= 2, 5000);
await snap('chat-head-wide');
{
  const hp = s.headProps[chat], ids = hp.more.map((r) => r.id), w = hp.rect.w;
  // The web's folds for a chat: size, Pin and Full under 591, the kind under 531, the word under 496, Secrets under 439.
  const want = { size: w < 591, controls: w < 591, kind: w < 531, word: w < 496, secrets: w < 439 };
  t.check(`a chat ${Math.round(w)} wide folds as the web`, Object.entries(want).every(([k, v]) => hp.folds[k] === v), { w, folds: hp.folds });
  // (Open in its own window: the PC's, before Rename; DS › Panels in their own window.)
  const tail = ['split-right', 'split-down', 'move-left', 'move-right', 'own-window', 'rename'];
  // (The chat's own rows follow, as the web's chatOwnRows: Scheduled messages after phase 2's items, then Put away.)
  const panel = ids.filter((i) => !/^(own|top):/.test(i));
  t.check('…its panel rows end with the web\'s in order: Split right, Split down, Move left, Move right, (Open in its own window,) Rename', JSON.stringify(panel.slice(-6)) === JSON.stringify(tail) && (!want.controls || (ids.includes('pin') && ids.includes('full'))), ids);
  t.check('…then the chat\'s own rows: Scheduled messages among them, Put away last', hp.more.some((r) => r.label === 'Scheduled messages') && hp.more[hp.more.length - 1].label === 'Put away', hp.more.map((r) => r.label));
}

// Rename: a click on the title, type, Enter.
let cl = leafOf(s, chat);
await T.mouse('click', cl.x + 45, cl.y + 20);
await T.until('a click on the chat\'s title opens the rename box', (s) => s.headProps?.[chat]?.renaming, 3000);
await snap('rename-box');
await T.key('Renamed chat');
await T.key('Return');
await T.until('Enter saves: the head shows the new title at once', (s) => !s.headProps?.[chat]?.renaming && s.heads?.[chat] === 'Renamed chat', 3000);
await T.until('…with the pencil after it: "You named this" (the web\'s tbyMarked)', (s) => s.headProps?.[chat]?.mark === true, 5000);
await t.sleep(800);
const list = await T.api.http('GET', '/api/ui-sessions');
const onServer = JSON.stringify(list.body || '').includes('Renamed chat');
t.check('the server got the rename (POST /api/ui-sessions/:id/rename)', onServer, list.body);
// Escape cancels.
s = await T.state(); cl = leafOf(s, chat);
await T.mouse('click', cl.x + 45, cl.y + 20);
await T.until('the box again', (s) => s.headProps?.[chat]?.renaming, 3000);
await T.key('Nope');
await T.key('Escape');
await T.until('Escape puts the title back', (s) => !s.headProps?.[chat]?.renaming && s.heads?.[chat] === 'Renamed chat', 3000);

// ─── "Sure?": a chat's × asks once, and lets go after 3 s ───
{
  s = await T.state(); const r = s.headProps[chat].rect;
  await T.mouse('click', r.x + r.w - 4 - 14, r.y + 20);
  await T.until('a chat\'s × turns into "Sure?"', (s) => s.headProps?.[chat]?.armed && leafOf(s, chat)?.armed, 3000);
  await snap('sure');
  await T.until('…and goes back after 3 s, the chat still open', (s) => !s.headProps?.[chat]?.armed && s.panes.includes(chat), 5000);
}
// ─── Move left and right ("…", the web's wbMovePane) ───
{
  s = await T.state();
  const other = s.leaves.find((l) => l.key && l.key !== chat), before = leafOf(s, chat);
  const dir = before.x < other.x ? 'right' : 'left';
  const hp = s.headProps[chat];
  t.check(`…Move ${dir === 'right' ? 'left' : 'right'} is off at the end of the row`, hp.more.find((r) => r.id === (dir === 'right' ? 'move-left' : 'move-right'))?.off === true, hp.more);
  await T.ui('pane-move', chat, dir);
  await T.until(`Move ${dir} swaps the chat with its neighbour`, (s) => keyAt(s, other.id) === chat && keyAt(s, before.id) === other.key, 3000);
  await T.ui('pane-move', chat, dir === 'right' ? 'left' : 'right');
  await T.until('…and back', (s) => keyAt(s, before.id) === chat, 3000);
}

// ─── Moving a pane (F80): swap by a real drag on the head ───
s = await T.state();
const a = leafOf(s, chat);
const b = s.leaves.find((l) => l.key && l.key !== chat);
const bKey = b.key;
// Pick it up and move; look mid-drag. (Counted from just after the press:
// the press itself may clear the head's own tooltip, which redraws that
// head alone, GPUI patch (c).)
await T.mouse('down', a.x + 200, a.y + 12);
await t.sleep(150);
const r0 = (await T.state()).renders || {};
for (let i = 1; i <= 6; i++) await T.mouse('move', a.x + 200 + i * ((b.x + b.w / 2 - a.x - 200) / 6), a.y + 12 + i * 40, { buttons: ['left'] });
const mid = await T.state();
t.check('mid-drag: the pane is picked up and the other lit', mid.drag && mid.drag.src === a.id && mid.drag.target === b.id, mid.drag);
await snap('drag-mid');
await T.mouse('up', b.x + b.w / 2, a.y + 12 + 240);
const r1 = (await T.state()).renders || {};
t.check('moving a pane redrew no head (only the card and the layout views)', (r1.head || 0) - (r0.head || 0) <= 2, { head: [r0.head, r1.head], workbench: [r0.workbench, r1.workbench] });
{
  // (Counted mid-drag: the drop then lays the two panes out again.)
  const rm = mid.renders || {};
  t.check('…a drag draws the ghost, not the panels\' bodies', (r1['drag-card'] || 0) > (r0['drag-card'] || 0) && (rm['pane-body'] || 0) === (r0['pane-body'] || 0), { card: [r0['drag-card'], rm['drag-card'], r1['drag-card']], body: [r0['pane-body'], rm['pane-body']] });
}
s = await T.until('the drop swaps the two panes', (s) => keyAt(s, a.id) === bKey && keyAt(s, b.id) === chat, 3000);
// Back with the driver's drag (one go, as a hand fast).
s = await T.state();
const a2 = leafOf(s, chat); const b2 = leafOf(s, bKey);
await T.mouse('drag', a2.x + 200, a2.y + 12, { toX: b2.x + b2.w / 2, toY: b2.y + 300, steps: 10 });
await T.until('a drag back swaps them again', (s) => keyAt(s, a.id) === chat && keyAt(s, b.id) === bKey, 3000);
// A pinned pane does not move.
await T.ui('pane-pin', chat);
s = await T.state();
const p = leafOf(s, chat);
await T.mouse('drag', p.x + 200, p.y + 12, { toX: b.x + b.w / 2, toY: b.y + 300, steps: 10 });
await T.until('a pinned pane is refused: "This pane is pinned. Unpin it to move it."', (s) => /This pane is pinned/.test(s.toast || '') && keyAt(s, a.id) === chat, 3000);
await T.ui('pane-pin', chat);

await T.ui('pane-split', bKey, 'right');
await T.ui('add-pane', 'fit');
await t.sleep(300);
// ─── Double-click on an empty pane maximises it (F80) ───
s = await T.state();
const empty = s.leaves.find((l) => !l.key);
await T.mouse('dblclick', empty.x + empty.w / 2, empty.y + 20);
s = await T.until('a double-click on an empty pane fills its split', (s) => (s.leaves.find((l) => l.id === empty.id)?.w || 0) > empty.w + 50, 3000);
await snap('empty-maximised');

// ─── The divider's double click shares two panes evenly; a pane header's fills its split (read until round 13) ───
// (Here, in the split layout: the empty pane, maximised, and the pane it was split from beside it. Put back as it was after.)
{
  let s = await T.state();
  const e = s.leaves.find((l) => l.id === empty.id);
  const nb = s.leaves.find((l) => l.key === bKey);
  const beside = !!e && !!nb && Math.abs(nb.y - e.y) < 2 && nb.x < e.x && e.x - (nb.x + nb.w) < 16;
  t.check('the empty pane and the pane it was split from, side by side', beside, s.leaves);
  if (beside) {
    await T.mouse('dblclick', nb.x + nb.w + (e.x - (nb.x + nb.w)) / 2, e.y + Math.min(e.h, nb.h) / 2);
    s = await T.until('a double click on the divider between them shares the two out evenly', (s) => { const a = s.leaves.find((x) => x.id === e.id), b = s.leaves.find((x) => x.id === nb.id); return a && b && Math.abs(a.w - b.w) <= 3; }, 3000);
    const even = s && s.leaves.find((x) => x.id === nb.id);
    if (even) {
      // (Right of its title, clear of its buttons: a press on the title renames.)
      await T.mouse('dblclick', even.x + even.w * 0.6, even.y + 14);
      s = await T.until('a double click on a pane\'s header fills its split', (s) => (s.leaves.find((l) => l.id === nb.id)?.w || 0) > even.w + 50, 3000);
      await snap('header-maximised');
    }
    const e2 = (await T.state()).leaves.find((l) => l.id === empty.id);
    if (e2) await T.mouse('dblclick', e2.x + e2.w / 2, e2.y + 20);
    await T.until('…put back: the empty pane fills its split again', (s) => (s.leaves.find((l) => l.id === empty.id)?.w || 0) > (e2?.w || 0) + 50, 3000);
  }
}

// ─── A narrow chat folds as the web, its "…" in the web's order (F80, N2) ───
s = await T.until('the chat pane is narrow', (s) => leafOf(s, chat)?.narrow, 5000);
cl = leafOf(s, chat);
{
  const hp = s.headProps[chat], ids = hp.more.map((r) => r.id);
  t.check('under 439 a chat folds its kind, its word, its size, Pin, Full screen and Secrets', ['kind', 'word', 'size', 'controls', 'secrets'].every((k) => hp.folds[k]) && hp.kind == null && hp.state === '', hp);
  const want = ['fold-size', 'pin', 'full', 'split-right', 'split-down', 'move-left', 'move-right', 'rename'];
  // The chat's own rows (the web's chatOwnRows): Enter sends where the bar folded its hint, Scheduled messages.
  const labels = hp.more.map((r) => r.label);
  t.check('…"…" has Enter sends (the bar folded it) and Scheduled messages', labels.includes('Enter sends') && labels.includes('Scheduled messages'), labels);
  t.check('…"…" holds what folded first (not the kind\'s word, as the web), then the web\'s rows', JSON.stringify(ids.filter((i) => want.includes(i))) === JSON.stringify(want.filter((i) => i !== 'fold-size' || ids.includes('fold-size'))) && !ids.includes('info-kind'), ids);
}
// "…": left of × (Pin and Full screen folded): × 28 wide, 4 from the edge, 2 between.
const headR = () => s.headProps[chat].rect;
const moreX = headR().x + headR().w - 4 - 28 - 2 - 14, moreY = headR().y + 20;
await T.mouse('click', moreX, moreY);
await T.until('"…" opens the folded tools', (s) => s.headProps?.[chat]?.menu, 3000);
await snap('narrow-more-menu');
await T.mouse('click', moreX, moreY);
await T.until('"…" again closes them', (s) => !s.headProps?.[chat]?.menu, 3000);
await t.sleep(400);
await T.mouse('click', moreX, moreY);
await T.until('open again', (s) => s.headProps?.[chat]?.menu, 3000);
await T.mouse('click', cl.x + 40, cl.y + 300);
await T.until('a press outside closes them', (s) => !s.headProps?.[chat]?.menu, 3000);
// A very long title never pushes the head's right side out (the owner's
// "Factory: Replace Electron…" chat): the title takes what is left, elided;
// the buttons keep their size, inside the pane.
{
  const long = 'Factory: Replace Electron with the native client, and everything the owner uses, carried over without anything lost';
  const id = chat.slice('live:'.length);
  await T.api.http('POST', `/api/ui-sessions/${id}/rename`, { title: long });
  await T.until('a very long title in a narrow pane', (s) => s.heads?.[chat] === long && leafOf(s, chat)?.narrow, 8000);
  await T.ui('composer-event', JSON.stringify({ type: 'state', state: 'working' }));
  s = await T.until('…working: its dot, the word folded', (s) => s.headProps?.[chat]?.state === '', 5000);
  cl = leafOf(s, chat);
  t.check('…the header stays inside the pane (its 1px edge each side)', Math.abs(headR().w - (cl.w - 2)) < 1, { head: headR(), cl });
  await snap('long-title-narrow');
  await T.ui('composer-event', JSON.stringify({ type: 'state', state: 'idle' }));
}
// A head button's tooltip after a click (F213): the header's buttons are the
// design system's icon buttons, whose tooltip is the kit's managed one: a
// press keeps it away until the pointer leaves (gpui-component tooltip.rs,
// its own tests); w::tip's readout does not see it, so nothing to read here.

// ─── Full screen over the whole window (F80, N2) ───
await T.ui('pane-full', chat);
await T.until('full screen', (s) => s.full === chat, 3000);
await t.sleep(300);
s = await T.state();
{
  const hp = s.headProps[chat];
  t.check('…its "…" or button says "Leave full screen", no × drawn', hp.more.every((r) => r.id !== 'full' || r.label === 'Leave full screen') && !hp.folds.controls, hp);
}
await snap('full-screen');
// Esc leaves it only when nothing else used it: a menu first, then a rename.
await T.ui('pane-menu', chat);
await T.until('(the "…" menu open in full screen)', (s) => s.headProps?.[chat]?.menu, 3000);
await T.key('Escape');
s = await T.until('Esc closes the menu, still full screen', (s) => !s.headProps?.[chat]?.menu, 3000);
await t.sleep(200);
t.check('…still full screen', (await T.state()).full === chat);
s = await T.state();
await T.mouse('click', headR().x + 45, headR().y + 20);
await T.until('(the rename box in full screen)', (s) => s.headProps?.[chat]?.renaming, 3000);
await T.key('Escape');
await T.until('Esc puts the title back, still full screen', (s) => !s.headProps?.[chat]?.renaming, 3000);
await t.sleep(200);
t.check('…still full screen', (await T.state()).full === chat);
await T.key('Escape');
await T.until('then Esc leaves full screen', (s) => !s.full, 3000);
await T.ui('pane-full', chat);
await T.until('(full again)', (s) => s.full === chat, 3000);
await T.ui('pane-full', chat);
await T.until('and the button leaves it', (s) => !s.full, 3000);

// ─── The launcher's last-used mark (F80) ───
writeFileSync(join(T.configDir, 'launch-modes.json'), JSON.stringify({ demo: 'normal' }));
await T.ui('add-pane', 'layout:cols3');
await T.ui('add-pane', 'terminal');
await T.until('the project\'s last launch mode is known', (s) => s.launchLast === 'normal', 3000);
await t.sleep(300);
await snap('launcher-last-used');

// ─── Moving a pane near the grid's edge scrolls it (F181) ───
// The web's makeDraggable runs wbAutoScroll on every move, the pane move by
// its head too (src/webapp-html.js:8388, 16998): four columns at 1400 px are
// wider than the grid, and a pane held in its 60 px edge band scrolls it.
await T.d.send({ cmd: 'resize', w: 1400, h: 860 });
// (The grid as wide as these scenes were written for, 1160: the window
// narrower by what a rail saves on the sidebar.)
{
  await t.sleep(400);
  const gw = (await T.state()).grid?.w || 1160;
  if (gw > 1170) { await T.d.send({ cmd: 'resize', w: Math.round(1400 - (gw - 1160)), h: 860 }); await t.sleep(400); }
}
await T.ui('add-pane', 'layout:cols3');
s = await T.state();
// (Columns until the strip is wider than the grid: four with the sidebar, more beside the rail.)
for (let i = 0; i < 4 && !(s.grid?.max > 100); i++) {
  const n = s.leaves.length;
  // (The first pane's: the new column opens near the strip's start, which stays in view.)
  await T.ui('pane-split', s.leaves.find((l) => l.key).key, 'right');
  s = await T.until('(a column more)', (s) => s.leaves.length > n, 5000);
  await t.sleep(300); s = await T.state();
}
s = await T.until('four columns or more, wider than the grid', (s) => s.leaves.length >= 4 && s.grid?.max > 100, 5000);
let g = s.grid;
// The chat to the third column (its head dropped on the launcher there: they
// swap), where it stays wholly in view while the grid scrolls (F213 below).
{
  const ck = s.leaves.find((l) => l.key?.startsWith('live:')), to = s.leaves.filter((l) => l.key?.startsWith('pend:')).sort((p, q) => p.x - q.x)[0];
  if (ck && to && to.x > ck.x + ck.w) {
    const [x0, y0] = [ck.x + 60, ck.y + 12], [x1, y1] = [to.x + to.w / 2, to.y + 200];
    await T.mouse('move', x0, y0); await T.mouse('down', x0, y0);
    for (let i = 1; i <= 6; i++) { await T.mouse('move', x0 + (x1 - x0) * i / 6, y0 + (y1 - y0) * i / 6, { buttons: ['left'] }); await t.sleep(30); }
    await T.mouse('up', x1, y1);
    s = await T.until('(the chat moved to the third column)', (s) => !s.drag && s.leaves.find((l) => l.key === ck.key)?.x > to.x - 2, 3000);
    await t.sleep(300);
    s = await T.state(); g = s.grid;
  }
}
const chatLeaf = s.leaves.find((l) => l.key?.startsWith('live:'));
const src = s.leaves.filter((l) => l.key && l.x >= g.x).sort((p, q) => p.x - q.x)[0];
const hx = Math.max(src.x + 60, g.x + 80), hy = src.y + 12;
await T.mouse('move', hx, hy);
await T.mouse('down', hx, hy);
const ry = hy + 200, rx = g.x + g.w - 15;
for (let i = 1; i <= 5; i++) { await T.mouse('move', hx + (rx - hx) * i / 6, ry, { buttons: ['left'] }); await t.sleep(30); }
await t.sleep(300);
const er0 = (await T.state()).renders || {}, ef = T.frames.mark();
await T.mouse('move', rx, ry, { buttons: ['left'] });
s = await T.until('held at the right edge, the grid scrolls right', (s) => s.drag && s.grid.scroll > 60, 5000);
const lit = s.leaves.find((l) => l.id === s.drag.target);
t.check('…and the lit pane is the one now under the pointer', !s.drag.target || (lit && rx >= lit.x && rx < lit.x + lit.w), { target: s.drag.target, lit, rx });
s = await T.until('…up to its end', (s) => s.drag && Math.abs(s.grid.scroll - s.grid.max) < 1, 5000);
// Each tick moves the grid by whole pixels: the panes' bodies are replayed
// moved, not drawn again (F213): the chat's log, its composer and Mini's
// layers render far less than once a tick. A pane crossing the grid's edge
// is replayed too, leaving (F241) and entering (patch e): below.
{
  const er1 = s.renders || {}, frames = T.frames.since(ef).frames;
  const d = Object.fromEntries(Object.keys(er1).map((k) => [k, (er1[k] || 0) - (er0[k] || 0)]).filter(([, v]) => v));
  console.log(`  edge scroll to the end (${Math.round(s.grid.max)} px, ${frames} frames):`, JSON.stringify(d));
  const seen = chatLeaf && chatLeaf.x - s.grid.max >= g.x && chatLeaf.x + chatLeaf.w <= g.x + g.w;
  t.check('during an edge scroll the chat (wholly in view) is moved, not drawn: its log, composer and Mini\'s layers not on every tick (F213)', seen && frames >= 5 && (d.log || 0) < frames / 2 && (d.composer || 0) < frames / 2 && (d['mini-panes'] || 0) < frames / 2, { d, frames, chat: chatLeaf, g });
}
const lx = g.x + 15;
for (let i = 1; i <= 6; i++) { await T.mouse('move', rx + (lx - rx) * i / 6, ry, { buttons: ['left'] }); await t.sleep(30); }
s = await T.until('held at the left edge, it scrolls back', (s) => s.drag && s.grid.scroll < 1, 5000);
await T.mouse('move', g.x + g.w / 2, ry, { buttons: ['left'] });
s = await T.until('away from the edges, the ramp stops', (s) => s.drag && !s.grid.edge, 3000);
const sc = s.grid.scroll;
await t.sleep(300);
s = await T.state();
t.check('…and the grid stays where it is', Math.abs(s.grid.scroll - sc) < 1, { before: sc, after: s.grid.scroll });
await T.mouse('up', g.x + g.w / 2, ry);
await T.until('let go, the move ends', (s) => !s.drag, 3000);

// A pane leaving across the grid's edge (F241): the chat swapped into the
// first column, four columns again, then a pane held at the right edge scrolls the grid, and the
// chat moves out across its left edge. Each tick brings nothing of it into
// view that was cut off, so it is replayed moved, not drawn: its log and
// composer render far less than once a tick.
{
  await t.sleep(300);
  s = await T.state();
  const ck = s.leaves.find((l) => l.key?.startsWith('live:'));
  const first = s.leaves.filter((l) => l.key).sort((p, q) => p.x - q.x)[0];
  if (ck && first && first.id !== ck.id) {
    const [x0, y0] = [ck.x + 60, ck.y + 12], [x1, y1] = [first.x + first.w / 2, first.y + 200];
    await T.mouse('move', x0, y0); await T.mouse('down', x0, y0);
    for (let i = 1; i <= 6; i++) { await T.mouse('move', x0 + (x1 - x0) * i / 6, y0 + (y1 - y0) * i / 6, { buttons: ['left'] }); await t.sleep(30); }
    await T.mouse('up', x1, y1);
    s = await T.until('(the chat moved to the first column)', (s) => !s.drag && s.leaves.find((l) => l.key === ck.key)?.x <= first.x + 2, 3000);
  }
  // (The last move took a column: four again, wider than the grid.)
  s = await T.state();
  for (let i = 0; i < 4 && !(s.grid?.max > 100); i++) {
    const n = s.leaves.length;
    await T.ui('pane-split', s.leaves.filter((l) => l.key).sort((p, q) => q.x - p.x)[0].key, 'right');
    s = await T.until('(a column more)', (s) => s.leaves.length > n, 5000);
    await t.sleep(300); s = await T.state();
  }
  t.check('(wider than the grid again)', s.grid?.max > 100, s.grid);
  await t.sleep(300);
  s = await T.state();
  // (A new column is scrolled into view (T7): the strip back at its start
  // by the wheel over a pane's head, so the edge scroll has its whole range.)
  for (let i = 0; i < 20 && s.grid.scroll > 0.5; i++) {
    const hd = s.leaves.filter((l) => l.key && l.x >= s.grid.x && l.x + 40 < s.grid.x + s.grid.w).sort((p, q) => p.x - q.x)[0];
    await T.mouse('wheel', hd.x + 30, hd.y + 12, { dx: 300 });
    s = await T.state();
  }
  t.check('(the strip back at its start before the edge scroll)', s.grid.scroll < 0.5 && s.grid.max > 100, s.grid);
  await t.sleep(300);
  s = await T.state();
  const g2 = s.grid, other = s.leaves.filter((l) => l.key && !l.key.startsWith('live:') && l.x >= g2.x).sort((p, q) => p.x - q.x)[0];
  const px0 = Math.max(other.x + 60, g2.x + 80), py0 = other.y + 12, py = py0 + 200, prx = g2.x + g2.w - 15;
  await T.mouse('move', px0, py0); await T.mouse('down', px0, py0);
  for (let i = 1; i <= 5; i++) { await T.mouse('move', px0 + (prx - px0) * i / 6, py, { buttons: ['left'] }); await t.sleep(30); }
  await t.sleep(300);
  const r0 = (await T.state()).renders || {}, f0 = T.frames.mark();
  await T.mouse('move', prx, py, { buttons: ['left'] });
  s = await T.until('held at the right edge again, the grid scrolls to its end', (s) => s.drag && Math.abs(s.grid.scroll - s.grid.max) < 1, 5000);
  const r1 = s.renders || {}, frames = T.frames.since(f0).frames;
  const d = Object.fromEntries(Object.keys(r1).map((k) => [k, (r1[k] || 0) - (r0[k] || 0)]).filter(([, v]) => v));
  const c = s.leaves.find((l) => l.key?.startsWith('live:')), cx0 = c && c.x;
  console.log(`  edge scroll, the chat leaving (${frames} frames, chat ${Math.round(cx0)}..${Math.round(cx0 + c?.w)}, grid ${g2.x}..):`, JSON.stringify(d));
  t.check('during an edge scroll the chat crossing the grid\'s edge is moved, not drawn: its log and composer not on every tick (F241)', c && cx0 < g2.x && cx0 + c.w > g2.x && frames >= 5 && (d.log || 0) < frames / 2 && (d.composer || 0) < frames / 2, { d, frames, chat: c, g: s.grid });
  // The chat entering across the left edge as the grid scrolls back.
  const plx = g2.x + 15;
  for (let i = 1; i <= 5; i++) { await T.mouse('move', prx + (plx - prx) * i / 6, py, { buttons: ['left'] }); await t.sleep(30); }
  await t.sleep(300);
  const r2 = (await T.state()).renders || {}, f2 = T.frames.mark();
  await T.mouse('move', plx, py, { buttons: ['left'] });
  s = await T.until('…and held at the left edge, back', (s) => s.drag && s.grid.scroll < 1, 5000);
  {
    const r3 = s.renders || {}, frames = T.frames.since(f2).frames;
    const d = Object.fromEntries(Object.keys(r3).map((k) => [k, (r3[k] || 0) - (r2[k] || 0)]).filter(([, v]) => v));
    console.log(`  edge scroll, the chat entering (${frames} frames):`, JSON.stringify(d));
    // Entering brings into view what the grid's clip cut off: the grid's
    // clip is a wide clip (GPUI patch (e)), so its last scene holds it and
    // the chat is replayed moved: its log, composer and Mini's layers
    // render once at most (their settle), not on every tick.
    t.check('during an edge scroll the chat entering across the grid\'s edge is moved, not drawn: its log, composer and Mini\'s layers 0-1 times (F213, patch e)', frames >= 5 && ['log', 'composer', 'mini-panes', 'chat-mini'].every((k) => (d[k] || 0) <= 1), { d, frames });
  }
  await T.mouse('move', g2.x + g2.w / 2, py, { buttons: ['left'] });
  await t.sleep(200);
  await T.mouse('up', g2.x + g2.w / 2, py);
  await T.until('let go, that move ends', (s) => !s.drag, 3000);
}
// ─── T7: over a pane's body a sideways scroll moves the strip (T8: never a panic) ───
// A pane that can't use a sideways scroll (no area in it scrolls sideways)
// leaves it to the workbench strip; up and down stay the pane's.
{
  s = await T.state();
  const G = () => s.grid;
  const body = s.leaves.filter((l) => l.key && l.x > G().x && l.x + l.w < G().x + G().w)[0] || s.leaves[0];
  const at = [body.x + body.w / 2, body.y + Math.min(body.h - 20, 120)];
  const scrollOf = async () => (s = await T.state()).grid.scroll;
  // To the strip's start (wheel steps that never glide).
  for (let i = 0; i < 40 && (await scrollOf()) > 0.5; i++) await T.mouse('wheel', at[0], at[1], { dx: 200 });
  const a0 = await scrollOf();
  await T.mouse('wheel', at[0], at[1], { dx: -120 });
  const a1 = await scrollOf();
  t.check('T7: a sideways scroll over a pane\'s body scrolls the workbench strip', a1 - a0 > 60, { a0, a1, body: body.key });
  await T.mouse('wheel', at[0], at[1], { dy: -120 });
  const a2 = await scrollOf();
  t.check('T7: …an up-and-down one stays the pane\'s (the strip does not move)', Math.abs(a2 - a1) < 0.5, { a1, a2 });
  await T.mouse('wheel', at[0], at[1], { dy: -120, mods: ['shift'] });
  const a3 = await scrollOf();
  t.check('T7: …Shift and the wheel scroll the strip sideways', a3 - a2 > 60, { a2, a3 });
  // T8: through the whole range and back, both ways, over a body and a head.
  for (let round = 0; round < 3; round++) {
    for (let i = 0; i < 12; i++) await T.mouse('wheel', at[0], at[1], { dx: -150 });
    for (let i = 0; i < 4; i++) await T.mouse('wheel', at[0], at[1], { dy: i % 2 ? 300 : -300 });
    for (let i = 0; i < 12; i++) await T.mouse('wheel', at[0], at[1], { dx: 150, mods: i % 2 ? ['shift'] : [] });
  }
  const end = await scrollOf();
  t.check('T8: scrolled sideways and down through the whole range three times, the client still answers', Number.isFinite(end), { end });
  // A new pane (the "+" menu's Terminal) opens at the strip's right and comes wholly into view.
  for (let i = 0; i < 40 && (await scrollOf()) > 0.5; i++) await T.mouse('wheel', at[0], at[1], { dx: 200 });
  const before = new Set((await T.state()).leaves.map((l) => l.key).filter(Boolean));
  PLUS = await plusAt();
  await T.mouse('click', PLUS.x, PLUS.y);
  const mt = await T.until('(the "+" menu)', (s) => s.addMenu?.open, 3000);
  const term = mt.addMenu.items.find((i) => i.label === 'Terminal');
  await T.mouse('click', term.x + 20, term.y + term.h / 2);
  s = await T.until('T7: a new pane comes wholly into view in the strip', (s) => { const l = s.leaves.find((x) => x.key && !before.has(x.key)); return l && l.x >= s.grid.x - 1 && l.x + l.w <= s.grid.x + s.grid.w + 1; }, 5000);
  { const st = await T.state(); console.log('  T7 new pane:', JSON.stringify({ grid: st.grid, leaves: st.leaves.map((l) => [l.id, l.key, Math.round(l.x), Math.round(l.w)]) })); }
  await snap('t7-strip-scrollbar');
  // The drawer opened narrows the strip: its scroll stays where it stands (the
  // web's #term-grid), the focused pane at the right is not pulled into view,
  // so the first pane does not slide off to the left.
  for (let i = 0; i < 40 && (await scrollOf()) > 0.5; i++) await T.mouse('wheel', at[0], at[1], { dx: 200 });
  const w0 = (await T.state()).grid.w;
  await T.ui('desktop:drawer', 'true');
  s = await T.until('(the drawer open, the strip narrower)', (s) => s.areas?.desktop?.drawer?.open && s.grid.w < w0 - 100, 8000);
  await t.sleep(400);
  s = await T.state();
  const first = s.leaves.filter((l) => l.key).sort((a, b) => a.x - b.x)[0];
  t.check('the drawer opened: the strip keeps its scroll, the first pane in place', s.grid.scroll < 0.5 && first && Math.abs(first.x - (s.grid.x + 6)) <= 1.5, { scroll: s.grid.scroll, grid: s.grid, first: first && [first.key, first.x] });
  await T.ui('desktop:drawer', 'false');
  await T.until('(the drawer closed)', (s) => !s.areas?.desktop?.drawer?.open && s.grid.w >= w0 - 1, 8000);
}
// ─── Kinetic scrolling: a touchpad's scroll glides on, a wheel's does not ───
// (vendor/gpui patch (f): the one scroll path every list and pane uses.)
// Precise steps over the grid (four columns, wider than it): after the
// last one it keeps moving, slows, and stops; a strong flick stops at the
// edge; the wheel's line scroll stops dead; a press catches a glide.
{
  s = await T.state();
  const G = () => s.grid;
  // Over a pane's head (nothing inside it scrolls: the grid takes the scroll).
  const hd = s.leaves.filter((l) => l.key && l.x > G().x && l.x + l.w < G().x + G().w)[0] || s.leaves[0];
  const at = [hd.x + hd.w / 2, hd.y + 12];
  const scrollOf = async () => (s = await T.state()).grid.scroll;
  const settle = async () => { let a = await scrollOf(); for (let i = 0; i < 40; i++) { await t.sleep(150); const b = await scrollOf(); if (Math.abs(b - a) < 0.5 && !s.window?.gliding) return b; a = b; } return a; };
  // A touchpad's swipe: n precise steps 12 ms apart (timed in the app, as the hardware sends them).
  const swipe = async (dx, n = 8) => { await T.mouse('wheel', at[0], at[1], { dx, precise: true, steps: n, every: 12 }); await t.sleep(n * 12 + 5); };
  const start = await settle();
  const toEnd = start < G().max / 2 ? -1 : 1;   // pixel deltas follow the fingers: negative scrolls right
  await swipe(4 * toEnd, 10);
  const g1 = await T.until('a touchpad scroll glides on after its last step', (s) => s.window?.gliding, 1500);
  const end = await settle();
  // The steps alone move it 40 px; the glide carries it further, then stops.
  t.check('…further than its steps took it, then slows and stops', Math.abs(end - start) > 40 + 10 && !s.window?.gliding, { start, during: g1?.grid?.scroll, end });
  // A strong flick: it glides to the edge and stops there.
  await swipe(40 * toEnd);
  const edge = await settle();
  t.check('…a strong one stops at the content\'s edge', Math.abs(edge - (toEnd < 0 ? G().max : 0)) < 1, { edge, max: G().max });
  // Back the other way, then a press while it glides: it stops where it is.
  await swipe(-8 * toEnd);
  await T.until('(gliding back)', (s) => s.window?.gliding && Math.abs(s.grid.scroll - edge) > 64, 1500);
  await T.mouse('down', at[0], at[1]); await T.mouse('up', at[0], at[1]);
  const caught = await scrollOf();
  await t.sleep(300);
  t.check('…a press catches the glide: it stops at once', Math.abs((await scrollOf()) - caught) < 0.5 && !s.window?.gliding, { caught, now: s.grid.scroll });
  // The mouse wheel's line scroll: it moves, and stops dead.
  const w0 = await scrollOf();
  for (let i = 0; i < 4; i++) { await T.mouse('wheel', at[0], at[1], { dx: toEnd, lines: true }); await t.sleep(14); }
  const w1 = await scrollOf();
  await t.sleep(300);
  const w2 = await scrollOf();
  t.check('a mouse wheel\'s line scroll moves the grid', Math.abs(w1 - w0) > 1, { w0, w1 });
  t.check('…and does not glide', Math.abs(w2 - w1) < 0.5 && !s.window?.gliding, { w1, w2 });
}
await T.d.send({ cmd: 'resize', w: 1440, h: 900 });

// ─── Idle: a still workbench of five panels draws nothing (rule 2) ───
{
  await T.ui('add-pane', 'layout:cols3');
  for (const k of ['files', 'git', 'kanban', 'notes']) await T.ui('add-pane', k);
  await T.ui('add-pane', 'fit');
  s = await T.until('five panels and more on the workbench', (s) => s.panes?.length >= 5, 8000);
  // (Nothing holds the keys: a press on the sidebar's empty foot; the
  // toasts cleared, whose fade-out is an animation that ends.)
  await T.mouse('click', 5, 850);
  await T.ui('toasts-clear');
  const quiet = await T.settle(1500, 15000);
  console.log(`  settled before the idle check: ${quiet}`);
  const r0 = (await T.state()).renders || {}, f0 = T.frames.mark(), w0 = await T.windows();
  await t.sleep(3000);
  const r1 = (await T.state()).renders || {}, frames = T.frames.since(f0).frames, w1 = await T.windows();
  const d = Object.fromEntries(Object.keys(r1).map((k) => [k, (r1[k] || 0) - (r0[k] || 0)]).filter(([, v]) => v));
  t.check(`a still workbench of ${s.panes.length} panels moves no counter in 3 s, and draws no frame`, Object.keys(d).length === 0 && frames === 0, { d, frames, panes: s.panes });
  // The driver's windows (windows spec 3.10): the main one, first, by name; its frames stand still.
  t.check('the driver lists the main window, first, its frames standing still while idle', w0.length === 1 && w0[0].id === 'main' && w0[0].main && w0[0].draws > 0 && w1[0]?.draws === w0[0].draws, { w0, w1 });
  await snap('five-panels');
}
await T.end();
