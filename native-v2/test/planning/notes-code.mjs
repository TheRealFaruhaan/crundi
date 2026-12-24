// T13 (owner): a Notes code block that doesn't wrap scrolls sideways (the
// T7 shared scroll: it claims a sideways scroll it can use), keeps its long
// lines while edited with the caret in view, and its wrap toggle (a real
// click on its button) is saved as the web saves it (wrap: true, else no key).
//
// Then what the redesign asks of the Notes tab (docs/build/redesign-8-cloud.md,
// job X): the frame at two widths, the web's keys pressed as a person presses
// them, the search that goes with its view, a page that is refused and one
// that is kept offline, the question before a page is deleted for good, blocks
// dragged by their grip (the checks of drops.mjs that are about Notes), and
// three still seconds in each state.

import { stopServer, startServer } from './notes.mjs';

const VIEWS = ['notes', 'notes-tab', 'notes-block', 'notes-side', 'notes-bar'];
const N = (p) => (p.areas?.planning ?? p.planningArea)?.notes;
const tabPage = (p) => N(p)?.places?.find((x) => x.key === '');
const blocks = (p) => tabPage(p)?.blocks || [];
const E = (p) => tabPage(p)?.edit || {};

export async function run(T, t) {
  // On a failed wait, what Notes held (the harness keeps it short).
  const until = T.until.bind(T);
  T.until = async (what, test, ms) => {
    const r = await until(what, test, ms);
    if (!r) { const n = N(await T.state()); console.log('   notes:', JSON.stringify({ tab: { ...n.tab, items: n.tab.items.length }, float: n.float, menu: n.menu && { ...n.menu, items: n.menu.items.length }, places: n.places.map((x) => ({ ...x, items: 0, boxes: 0, plus: 0, blocks: x.blocks.slice(0, 9).map((b) => `${b.kind}:${b.src.slice(0, 20)}`) })) }).slice(0, 1800)); }
    return r;
  };
  const api = (body) => T.api.http('POST', '/api/notes', { project: 'demo', clientId: 'test-other', ...body });
  const page = async (id) => (await T.api.http('GET', `/api/notes/page?project=demo&id=${id}`)).body?.page;
  const long = 'const answer = ' + Array.from({ length: 40 }, (_, i) => `part${i}`).join(' + ') + '; // the end';
  await T.ui('tab', 'notes');
  const pg = (await api({ action: 'create', title: 'Long code', blocks: [{ type: 'p', text: 'Above' }, { type: 'code', text: `${long}\nshort();`, lang: 'javascript' }] })).body.page;
  await T.act('notes-pick', '', pg.id);
  let p = await T.until('the page with a long code line opens', (p) => tabPage(p)?.title === 'Long code' && blocks(p)[1]?.kind === 'code', 8000);
  const id = blocks(p)[1].id;
  const code = (p) => E(p).code?.[id];
  p = await T.until('T13: not wrapped, the code block can scroll sideways', (p) => code(p)?.max > 100, 5000);
  t.check('T13: the block is not wrapped (the default)', !blocks(p)[1].wrap, blocks(p)[1]);
  const bx = tabPage(p).boxes.find((x) => x.id === id);
  const c0 = code(p);
  const at = [c0.left + c0.w / 2, bx.y + bx.h - 24];
  // A sideways scroll over it (wheel steps, then a touchpad's): the block scrolls.
  await T.mouse('wheel', at[0], at[1], { dx: -120 });
  p = await T.until('T13: a sideways scroll over the block scrolls its long line', (p) => code(p)?.x > 60, 3000);
  const x1 = code(p)?.x ?? 0;
  await T.mouse('wheel', at[0], at[1], { dy: -120, mods: ['shift'] });
  p = await T.until('T13: …Shift and the wheel too', (p) => code(p)?.x > x1 + 60, 3000);
  const x2 = code(p)?.x ?? 0;
  await T.mouse('wheel', at[0], at[1], { dy: 60 });
  p = await T.state();
  t.check('T13: …an up-and-down scroll leaves it where it is', Math.abs((code(p)?.x ?? 0) - x2) < 0.5, { x2, now: code(p) });
  // Back to its start.
  for (let i = 0; i < 20 && (code(await T.state())?.x ?? 0) > 0.5; i++) await T.mouse('wheel', at[0], at[1], { dx: 300 });

  // Editing keeps the mode: the box doesn't wrap; End takes the caret to the
  // line's end, scrolled into view.
  await T.mouse('click', c0.left + 40, bx.y + bx.h - 30);
  p = await T.until('T13: a click in the code puts the caret in it', (p) => E(p).on && E(p).id === id, 4000);
  t.check('T13: …the box keeps long lines (no soft wrap)', E(p).softWrap === false, E(p));
  await T.key('Up'); await T.key('Home'); await T.key('End');
  p = await T.until('T13: End goes to the long line\'s end', (p) => E(p).a === long.length, 3000);
  const cx = E(p).caretX;
  t.check('T13: …the caret stays in view (inside the block)', cx != null && cx >= c0.left - 1 && cx <= c0.left + c0.w + 1, { caretX: cx, block: c0 });
  // Into the paragraph above (a click on its words, right of its "+").
  const b0 = tabPage(p).boxes.find((x) => x.id === blocks(p)[0].id);
  await T.mouse('move', c0.left + c0.w / 2, b0.y + b0.h / 2);
  const s0 = await T.until('(the paragraph\'s "+")', (p) => tabPage(p).plus.some((x) => x.id === blocks(p)[0].id), 3000);
  const pl = tabPage(s0).plus.find((x) => x.id === blocks(s0)[0].id);
  await T.mouse('click', pl.x + 50, b0.y + b0.h / 2);
  p = await T.until('(the caret in the paragraph)', (p) => E(p).on && E(p).id === blocks(p)[0].id, 3000);
  t.check('T13: out of the code, the box wraps again (other blocks)', E(p).softWrap === true, E(p));

  // The wrap button (in the block's head, which is always there): a real click.
  const toggle = async () => {
    await T.mouse('move', c0.left + c0.w / 2, bx.y + bx.h / 2);
    await t.sleep(150);
    // Its head, over the code: 6 at its right, Copy (25), 6 between, Wrap (25).
    const right = c0.left + c0.w;
    const p0 = await T.state();
    const top = (p0 && tabPage(p0).boxes.find((x) => x.id === id)?.y) ?? bx.y;
    await T.mouse('click', right - 6 - 25 - 6 - 12, top + 6 + 1 + 11);
  };
  await toggle();
  p = await T.until('T13: a click on Wrap long lines wraps the block', (p) => blocks(p)[1].wrap, 3000);
  p = await T.until('T13: …it no longer scrolls sideways', (p) => !(code(p)?.max > 1), 3000);
  await T.until('(saved)', (p) => tabPage(p).saveText === 'Saved', 8000);
  let srv = await page(pg.id);
  t.check('T13: saved as the web saves it: wrap: true', srv.blocks[1].wrap === true, srv.blocks[1]);
  await toggle();
  p = await T.until('T13: a second click scrolls instead', (p) => !blocks(p)[1].wrap && code(p)?.max > 100, 3000);
  await T.until('(saved)', (p) => tabPage(p).saveText === 'Saved', 8000);
  srv = await page(pg.id);
  t.check('T13: …saved with no wrap key, as the web', !('wrap' in srv.blocks[1]), srv.blocks[1]);

  // (NOTES_ONLY=keys,refused: some of these, while they are worked on.)
  const some = (process.env.NOTES_ONLY || '').split(',').filter(Boolean), on = (n) => !some.length || some.includes(n);
  if (on('keys')) await keys(T, t, api);
  if (on('frame')) await frame(T, t, api);
  if (on('refused')) await refused(T, t, api);
  if (on('drags')) await drags(T, t, api);
  if (on('away')) await away(T, t, api, page);
}

/** Three seconds in which nothing of Notes is drawn (and, but where the rest
 *  of the window is known to be busy, no frame at all). */
async function still(T, t, what, frames = true) {
  if (frames) await T.settle(1000, 8000); else await t.sleep(1500);
  const a = (await T.state()).renders, m = T.frames.mark();
  await t.sleep(3000);
  const b = (await T.state()).renders, n = T.frames.since(m).frames;
  const drawn = VIEWS.filter((k) => (a[k] ?? 0) !== (b[k] ?? 0));
  t.check(`still for 3 s: ${what}`, drawn.length === 0 && (!frames || n === 0), { drawn, frames: n });
}

async function open(T, api, title, blocks, key = '') {
  const pg = (await api({ action: 'create', title, blocks })).body.page;
  const is = (p) => N(p).places.find((x) => x.key === key);
  await T.until(`"${title}" is in the list`, (p) => (key ? is(p).items : N(p).tab.items).some((i) => i.id === pg.id));
  await T.act('notes-pick', key, pg.id);
  await T.until(`"${title}" opens`, (p) => is(p)?.mode === 'editor' && is(p).title === title && is(p).boxes?.length);
  return pg;
}

/** The caret into block i, at its end, by a press on its words. */
async function into(T, i, end = true) {
  const s = await T.state(), b = blocks(s)[i], bx = tabPage(s).boxes.find((x) => x.id === b.id), pg = tabPage(s).pageBox;
  await T.mouse('click', pg.x + pg.w / 2, bx.y + bx.h - 14);
  await T.until(`the caret in block ${i}`, (p) => E(p).on && E(p).id === b.id, 4000);
  await T.key(end ? 'End' : 'Home', ['ctrl']);
}

// ── The web's keys (NT14, NT15) ──
async function keys(T, t, api) {
  await open(T, api, 'Keys', [{ type: 'p', text: 'Top' }, { type: 'code', text: 'one\ntwo', lang: 'javascript' }, { type: 'h2', text: 'Head' }, { type: 'quote', text: 'Said' },
    { type: 'bullet', text: 'Parent' }, { type: 'bullet', text: 'Child', level: 1 }, { type: 'p', text: 'Last' }]);
  const code = (p) => blocks(p)[1].src;
  await into(T, 1);
  await T.key('a', ['ctrl']);
  await T.key('Tab');
  await T.until('NT14: Tab moves the chosen lines of code in', (p) => code(p) === '  one\n  two' && E(p).on);
  await T.key('Tab', ['shift']);
  await T.until('NT14: …and Shift+Tab out', (p) => code(p) === 'one\ntwo');
  await T.key('End', ['ctrl']);
  await T.key('(');
  await T.until('NT14: a bracket closes itself, the caret inside', (p) => code(p) === 'one\ntwo()' && E(p).a === 8);
  await T.key(')');
  await T.until('NT14: …its end is stepped over', (p) => code(p) === 'one\ntwo()' && E(p).a === 9);
  await T.key('[');
  await T.key('Backspace');
  await T.until('NT14: …and Backspace in an empty pair takes both', (p) => code(p) === 'one\ntwo()' && E(p).a === 9);
  await T.key('Return', ['ctrl']);
  await T.until('NT14: Ctrl+Enter leaves the code for a line under it', (p) => blocks(p).length === 8 && blocks(p)[2].kind === 'p' && blocks(p)[2].src === '' && E(p).id === blocks(p)[2].id);
  await T.key('Backspace');
  await T.until('…Backspace takes that line away', (p) => blocks(p).length === 7 && blocks(p)[2].kind === 'h2');
  await into(T, 0);
  await T.key('Down');
  await T.until('an arrow down goes into the code', (p) => E(p).id === blocks(p)[1].id);
  await into(T, 0);
  await T.key('Return', ['shift']);
  await T.key('x');
  await T.until('Shift+Enter breaks the line inside the block', (p) => blocks(p).length === 7 && /^Top\nx$/.test(E(p).text));
  await T.key('Backspace'); await T.key('Backspace');
  await T.until('…', (p) => E(p).text === 'Top');
  // Tab on a heading and a quote types no tab into the words.
  for (const i of [2, 3]) {
    await into(T, i);
    const was = blocks(await T.state())[i].src;
    await T.key('Tab');
    await t.sleep(200);
    t.check(`Tab in a ${blocks(await T.state())[i].kind} types nothing into it`, blocks(await T.state())[i].src === was);
  }
  // Folded over the caret: it goes to the parent (NT15).
  await into(T, 5);
  await T.act('notes-fold', '', '4');
  await T.until('NT15: folding over the caret puts it on the parent', (p) => blocks(p)[4].folded && E(p).on && E(p).id === blocks(p)[4].id);
  await T.act('notes-fold', '', '4');
  await T.until('…', (p) => !blocks(p)[4].folded);
  // Duplicate from the block's menu: the caret in the copy, where it was.
  await into(T, 0);
  await T.key('Left');
  await T.act('notes-grip', '', '0');
  await T.until('the block\'s menu', (p) => p.shellMenu?.title === 'Block');
  const m = (await T.state()).shellMenu.items;
  t.check('NT8: Outdent is greyed on a line at the left', m.find((i) => i.id === 'out')?.enabled === false, m);
  await T.act('notes-menu-pick', 'dup');
  await T.until('NT15: Duplicate takes the caret along', (p) => blocks(p).length === 8 && blocks(p)[1].src === 'Top' && E(p).on && E(p).id === blocks(p)[1].id && E(p).a === 2);
  await T.key('k', ['ctrl', 'shift']);
  await T.until('…', (p) => blocks(p).length === 7);
  // "/" typed: the menu stands at the caret; its words when nothing matches.
  await into(T, 6);
  await T.key('Return');
  await T.key('/');
  const s = await T.until('"/" typed opens the menu', (p) => N(p).float === 'slash' && N(p).menu?.items.length === 11);
  await t.sleep(300);
  const q = await T.state(), bx = tabPage(q).boxes.find((x) => x.id === blocks(q)[7].id);
  t.check('NT9: …at the caret, under its line', s && Math.abs(N(q).menu.x - E(q).caretX) < 2 && N(q).menu.y > bx.y + bx.h - 4 && N(q).menu.y < bx.y + bx.h + 12, { menu: N(q).menu && [N(q).menu.x, N(q).menu.y], caretX: E(q).caretX, bx });
  await T.key('q'); await T.key('q');
  await T.until('NT9: nothing matches, it says so', (p) => N(p).menu?.items.length === 0 && N(p).menu.empty === 'Nothing matches “qq”');
  await T.key('Escape');
  await T.until('one Esc closes it', (p) => !N(p).menu && N(p).float === '');
  await T.until('(saved)', (p) => tabPage(p).saveText === 'Saved', 8000);
}

// ── The frame at two widths; the search goes with its view (NT1 to NT3, NT16) ──
async function frame(T, t, api) {
  const resize = (w, h) => T.d.send({ cmd: 'resize', w, h });
  await open(T, api, 'Wide and narrow', [{ type: 'p', text: 'Words' }]);
  await T.ui('tab', 'workbench'); await T.ui('tab', 'notes');
  await T.until('NT1: list and page beside each other', (p) => N(p).tab.wide && tabPage(p)?.title === 'Wide and narrow');
  await still(T, t, 'a page open');
  const gone = await open(T, api, 'Trashed elsewhere', [{ type: 'p', text: 'Words' }]);
  // (One more in the trash than before: notes.mjs, run first, leaves its own there.)
  const trash0 = N(await T.props()).tab.trash;
  await api({ action: 'delete', id: gone.id });
  await T.until('put in the trash by another client, the tab goes on to the first page', (p) => tabPage(p)?.mode === 'editor' && tabPage(p).title === 'Wide and narrow' && N(p).tab.trash === trash0 + 1);
  await T.act('notes-search', '', 'nowhere');
  await T.until('a search with no answer says so', (p) => N(p).tab.listMsg === 'Nothing matches “nowhere”');
  await T.act('notes-view', 'trash');
  await T.until('NT16: the search is cleared when the view changes', (p) => N(p).tab.view === 'trash' && N(p).tab.search === '');
  await T.act('notes-view', 'pages');
  await T.until('…and back', (p) => N(p).tab.view === 'pages' && N(p).tab.search === '' && N(p).tab.items.length > 1);
  await resize(800, 700);
  await T.until('NT1: under 760 one at a time: the page', (p) => !N(p).tab.wide && N(p).tab.pageOpen, 8000);
  await still(T, t, 'the page alone');
  await T.act('notes-page-open', 'false');
  await T.until('Back: the list', (p) => !N(p).tab.pageOpen);
  await t.sleep(300);
  const s = await T.state(), other = N(s).tab.items.find((i) => i.title === 'Keys');
  const f = await T.ui('find', 'Keys');
  if (f?.ok) await T.mouse('click', f.x + f.w / 2, f.y + f.h / 2); else await T.act('notes-pick', '', other.id);
  await T.until('a row opens its page alone', (p) => N(p).tab.pageOpen && tabPage(p).title === 'Keys');
  await resize(1280, 800);
  await T.until('NT1: beside each other again', (p) => N(p).tab.wide, 8000);
  await T.act('notes-page-menu');
  await T.until('NT2: the page\'s "…"', (p) => p.shellMenu?.items.map((i) => i.label).join() === 'Copy as Markdown,Reset text size,Move to trash');
  await T.act('notes-menu-close');
}

// ── A page the server refuses (NT5, NT6) ──
async function refused(T, t, api) {
  // (A hair under the server's 2 MB: a few more words are too many.)
  const i5 = Math.floor((2 * 1024 * 1024 - 8000) / 5);
  const pg = await open(T, api, 'Full', [{ type: 'p', text: 'Short' }, ...Array.from({ length: 40 }, (_, i) => ({ type: 'p', text: `Line ${i}` })), ...Array.from({ length: 5 }, () => ({ type: 'code', text: 'x'.repeat(i5), lang: 'plain' }))]);
  await T.act('notes-type', '', '0', 'y'.repeat(9000));
  await T.until('NT6: a refused save says Not saved, and why over the page', (p) => tabPage(p).saveText === 'Not saved' && /too large/.test(tabPage(p).refused), 20000);
  await T.snap('planning', 'notes-refused');
  await still(T, t, 'a page that is not saved');
  await T.act('notes-type', '', '0', 'Short again');
  await T.until('shorter, it saves: the words over it go', (p) => tabPage(p).saveText === 'Saved' && !tabPage(p).refused, 20000);
  await api({ action: 'delete', id: pg.id });
  await api({ action: 'purge', id: pg.id });
  await T.until('(gone)', (p) => !N(p).tab.items.some((i) => i.id === pg.id));
  await open(T, api, 'After it', [{ type: 'p', text: 'Words' }]);
}

// ── A block dragged by its grip onto a terminal, and the page that scrolls at
// its edge (drops.mjs, F136, F258) ──
async function drags(T, t, api) {
  const W = (p) => p.areas?.workspace ?? p.workspace;
  await T.ui('tab', 'workbench');
  for (const k of (await T.state()).panes || []) if (!k.startsWith('pend:')) await T.ui('workbench:pane-close', k);
  await T.until('an empty workbench', (p) => p.panes?.some((k) => k.startsWith('pend:')));
  await T.ui('workspace:launch', '', 'shell');
  let s = await T.until('a shell in a pane', (p) => p.panes?.some((k) => k.startsWith('term:')), 30000);
  const term = s?.panes.find((k) => k.startsWith('term:'));
  const TS = (p) => W(p)?.terms.find((x) => x.key === term);
  await T.until('it has its prompt', (p) => TS(p)?.screen.some((l) => /[$#]\s*$/.test(l) || /[$#] /.test(l)), 20000);
  await T.ui('workspace:term-send', term, 'cat > /dev/null');
  await T.ui('add-pane', 'notes');
  s = await T.until('a Notes pane beside it', (p) => p.panes?.some((k) => k.startsWith('panel:notes:')));
  const nk = s.panes.find((k) => k.startsWith('panel:notes:')), at = (p) => N(p).places.find((x) => x.key === nk), leaf = (p, k) => p.leaves?.find((l) => l.key === k);
  await open(T, api, 'Dragged', [{ type: 'p', text: 'A <b>dropped</b> line' }, ...Array.from({ length: 80 }, (_, i) => ({ type: 'p', text: `Row ${i + 1}` }))], nk);
  await still(T, t, 'a page in a panel', false);
  s = await T.state();
  t.check('in a panel the page\'s own corner says whether it is saved', at(s).saveText === 'Saved' && s.heads?.[nk] === 'Dragged', { save: at(s).saveText, heads: s.heads });
  const grip = async (i) => {
    const q = await T.state(), id = at(q).blocks[i].id, bx = at(q).boxes.find((x) => x.id === id);
    await T.mouse('move', at(q).pageBox.x + at(q).pageBox.w / 2, bx.y + bx.h / 2);
    const sh = await T.until(`the pointer on block ${i} shows its grip`, (p) => at(p).plus.some((x) => x.id === id));
    const pl = at(sh).plus.find((x) => x.id === id);
    // (Right of the "+", each 24 wide.)
    return [pl.x + 24, pl.y];
  };
  const [gx, gy] = await grip(0);
  s = await T.state();
  const tl = leaf(s, term), to = [tl.x + tl.w / 2, tl.y + tl.h / 3];
  await T.ui('toasts-clear');
  await T.mouse('move', ...to);
  await t.sleep(250);
  await T.mouse('down', gx, gy);
  for (const dx of [6, 12, 20]) await T.mouse('move', gx + dx, gy, { buttons: ['left'] });
  t.check('a press on the grip, moved at once, starts its drag (F258)', N(await T.state()).drag === true);
  for (let i = 1; i <= 8; i++) await T.mouse('move', gx + 20 + (to[0] - gx - 20) * i / 8, gy + (to[1] - gy) * i / 8, { buttons: ['left'] });
  await T.mouse('up', ...to);
  await T.until('dropped on the terminal it is typed there as Markdown', (p) => p.toast === 'Sent to terminal' && TS(p).screen.join('').includes('A **dropped** line'), 10000);
  // Held near the page's bottom edge, the page goes on by itself.
  const [hx, hy] = await grip(1);
  s = await T.state();
  const pb = at(s).pageBox, before = at(s).boxes.map((x) => x.id).join(), top = Math.min(...at(s).boxes.map((x) => x.y));
  await T.mouse('down', hx, hy);
  for (let i = 1; i <= 10; i++) await T.mouse('move', hx, hy + (pb.y + pb.h - 20 - hy) * i / 10, { buttons: ['left'] });
  await t.sleep(900);
  s = await T.state();
  t.check('held near the page\'s bottom edge, the page scrolls on by itself', at(s).boxes.map((x) => x.id).join() !== before || Math.min(...at(s).boxes.map((x) => x.y)) < top - 40);
  await T.mouse('up', hx, pb.y + pb.h - 20);
  await T.ui('workspace:term-tool', term, 'ctrl+c');
  await T.ui('workbench:pane-close', nk);
  await T.ui('workbench:pane-close', term);
  await T.ui('tab', 'notes');
  await T.until('back on the tab', (p) => N(p).tab.open && tabPage(p)?.mode === 'editor', 8000);
}

// ── The server away: kept here, said, and still; the trash says what failed (NT5, NT16, NT17) ──
async function away(T, t, api, page) {
  const old = (await api({ action: 'create', title: 'Old', blocks: [{ type: 'p', text: 'x' }] })).body.page;
  await api({ action: 'delete', id: old.id });
  const pg = await open(T, api, 'Away', [{ type: 'p', text: 'Here' }]);
  await T.act('notes-view', 'trash');
  await T.until('the trash holds it', (p) => N(p).tab.items.some((i) => i.id === old.id));
  await T.act('notes-trash', 'purge', old.id);
  await T.until('NT17: deleting for good asks', (p) => p.dialog?.title === 'Delete “Old” for good?');
  const was = await stopServer(t);
  await T.ui('dialog-answer', 'true');
  await T.until('NT17: the question stays, and says why it did not work', (p) => p.dialog?.title === 'Delete “Old” for good?' && /reach|offline|server/i.test(JSON.stringify(p.dialog)) && !p.dialog.busy, 15000);
  await T.ui('dialog-answer', 'false');
  await T.until('…', (p) => !p.dialog);
  await T.act('notes-view', 'pages');
  await T.act('notes-type', '', '0', 'Typed while it was away');
  await T.until('NT5: Offline, kept here', (p) => tabPage(p).saveText === 'Offline, kept here' && tabPage(p).save === 'err', 15000);
  await still(T, t, 'a page waiting for the server, between two tries', false);
  await T.ui('toasts-clear');
  await T.act('notes-item-menu', pg.id);
  await T.act('notes-menu-pick', 'trash');
  await T.until('NT16: a page that could not go to the trash says so', (p) => !!p.toast && !/Moved/.test(p.toast) && tabPage(p).title === 'Away', 15000);
  await startServer(T, t, was);
  let got = '';
  for (let i = 0; i < 80 && got !== 'Typed while it was away'; i++) { got = (await page(pg.id))?.blocks?.[0]?.text; await t.sleep(500); }
  t.check('once the server is back it has the words', got === 'Typed while it was away', got);
  await T.until('and the page says Saved', (p) => tabPage(p).saveText === 'Saved', 15000);
}
