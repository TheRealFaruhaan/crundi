#!/usr/bin/env node
// T14: the shell of the main page (docs/build/redesign-2.md 8.1), held in the page as it is served and in the
// shell's stylesheet. A static check, as scripts/test-design-system.mjs is: the behaviour is the browser
// check's (scripts/ui-self-check.mjs) and the reviewer's.
//
// It holds: the old shared input bar, its tool panel, the mic button and the hamburger are gone; crundi-ds.js is
// loaded once; the phone breakpoint is 640 and no shell section of the page has a 768 rule; src/design-system/
// shell.css stays inside its own names, with no loop, no :root and no "important"; the 30 s usage timers are
// gone; every tab of today is in the tab bar and in the phone's More sheet; the bottom bar has its five items in
// order; the project menu offers Icon… and Remove project; the icon set has the names the shell draws; the
// fixes of UAT round 1 are in place; and CrundiDS.crop, run on a stand-in page, crops the square it shows.
//
// Windows-safe: every file is read with CR LF turned into LF before anything is compared; nothing is written.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
let failed = 0, passed = 0;
function ok(cond, what, detail) {
  if (cond) { passed++; console.log('  PASS  ' + what); }
  else { failed++; console.log('  FAIL  ' + what + (detail ? '\n        ' + detail : '')); }
}

const { getWebappHtml } = await import(pathToFileURL(join(ROOT, 'src', 'webapp-html.js')).href);
const page = getWebappHtml({}).replace(/\r\n/g, '\n');
const src = read('src/webapp-html.js');
const shell = read('src/design-system/shell.css');

// ─── What went ───
ok(!/id="term-input-bar"/.test(page), 'the shared input bar under the workbench is gone (#term-input-bar)');
ok(!/id="term-tool-panel"/.test(page), 'its tool panel is gone (#term-tool-panel)');
ok(!/id="voice-btn"/.test(page), 'the mic button is gone: the mark is Cru\'s button (#voice-btn)');
ok(!/class="[^"]*\bhamburger\b/.test(page), 'the hamburger and the overlay drawer are gone (.hamburger)');
ok(!/id="sidebar-overlay"/.test(page), 'the drawer\'s overlay is gone (#sidebar-overlay)');
ok(/<button[^>]*class="shl-mark logo"[^>]*data-action="voice-open"/.test(page), 'the mark opens Cru, and keeps the hook Mini finds it by (.topbar .logo)');

// ─── crundi-ds.js, once ───
const dsTags = page.match(/<script src="\/vendor\/crundi-ds\.js\?v=[^"]*"><\/script>/g) || [];
ok(dsTags.length === 1, 'crundi-ds.js is loaded once', String(dsTags.length));
ok(page.indexOf('/vendor/crundi-ds.js') < page.indexOf('<script>\n'), 'and before the page\'s own script');

// ─── One phone breakpoint ───
ok(/PHONE_MQ\s*=\s*'\(max-width: 640px\)'/.test(page), 'PHONE_MQ is (max-width: 640px)');
ok(/const KEYS_MQ = '\(max-width: 640px\), \(pointer: coarse\)';/.test(page), 'the key tools follow the device: 640 or a coarse pointer');
ok(!/isMobileTerm/.test(src), 'isMobileTerm() is replaced by isPhone() and wantsKeyTools()');
// The shell's sections of the page, from each marker to the next marker comment.
function section(text, marker) {
  const a = text.indexOf(marker);
  if (a < 0) return null;
  const rest = text.slice(a + marker.length);
  const m = rest.search(/\n {4}(\/\* ─── |\/\/ ─── )/);
  return m < 0 ? rest : rest.slice(0, m);
}
const SHELL_SECTIONS = ['/* ─── Top Bar', '/* ─── Sidebar', '/* ─── Tab Bar', '/* ─── Terminal Area ─── */', '/* ─── Mosaic layout (desktop) ─── */',
  '// ─── The top bar (docs/build/redesign-2.md 3.1, 3.11) ───', '// ─── The rail (docs/build/redesign-2.md 3.3) ───',
  '// ─── Tabs fold into More', '// ─── The phone shell', '// ─── One panel header for every kind', '// ─── A terminal\'s own input',
  '// ─── Jump search (phase 2) ───', '// ─── Claude usage meter (real, account-wide) ───'];
for (const m of SHELL_SECTIONS) {
  const body = section(page, m);
  ok(body !== null, 'the shell section "' + m.replace(/^\/[*/] ─── /, '').slice(0, 48) + '" is in the page');
  if (body !== null) ok(!/max-width:\s*768px|min-width:\s*769px/.test(body), '  and it has no 768 rule');
}
ok(!/768px/.test(shell), 'shell.css has no 768 rule');

// ─── shell.css keeps to itself ───
const css = shell.replace(/\/\*[\s\S]*?\*\//g, '');
const selectors = [];
css.replace(/(^|[{}])\s*([^{}@]+?)\s*\{/g, (all, p, sel) => { if (!/^(from|to|\d+%)/.test(sel.trim())) sel.split(',').forEach((x) => selectors.push(x.trim())); return all; });
const stray = selectors.filter((x) => x && !/^\.(shl-|ds)/.test(x));
ok(selectors.length > 50 && !stray.length, 'every selector in shell.css starts with .shl- or .ds', stray.slice(0, 6).join(' | '));
ok(!/infinite/.test(css), 'shell.css has no infinite animation');
ok(!/:root/.test(css), 'shell.css has no :root');
ok(!/!important/.test(css), 'shell.css has no "important"');
ok(!/--topbar-height|--sidebar-width/.test(css), 'shell.css reads the shell\'s own sizes, never --topbar-height or --sidebar-width');
ok(page.indexOf(shell.slice(0, 80)) > 0 && page.split(shell.slice(0, 80)).length === 2, 'shell.css is in the page once');

// ─── Nothing drawn while idle ───
ok(!/setInterval\(tickResets/.test(page), 'no 30 s timer moves the reset lines (setInterval(tickResets)');
ok(!/setInterval\(updateUsageBadge/.test(page), 'no 30 s timer redraws the "updated" badge (setInterval(updateUsageBadge)');
ok(!/id="usage-updated"/.test(page), 'the "updated" badge is gone (Q7)');
for (const m of ['// ─── The top bar (docs/build/redesign-2.md 3.1, 3.11) ───', '// ─── The rail (docs/build/redesign-2.md 3.3) ───', '// ─── Tabs fold into More',
  '// ─── The phone shell', '// ─── One panel header for every kind', '// ─── A terminal\'s own input', '// ─── Jump search (phase 2) ───', '// ─── Claude usage meter (real, account-wide) ───']) {
  const body = section(page, m) || '';
  // The Telegram poll stays as it was (it fetches; the pill is written only on a change, 2.7/section 5).
  ok(!/setInterval\((?!updateTgBadge, 15000)|requestAnimationFrame\(\s*function\s+\w+[\s\S]{0,200}requestAnimationFrame/.test(body), '"' + m.replace(/^\/\/ ─── /, '').slice(0, 40) + '" runs no interval or frame loop');
}

// ─── Tabs: every one of today's, in the bar and in More ───
const TABS = ['workbench', 'git', 'files', 'kanban', 'notes', 'mindmap', 'media', 'widgets', 'factories', 'schedule',
  'services', 'docker', 'homepool', 'workers', 'browsers', 'info', 'secrets', 'settings'];
const bar = (page.match(/<div class="ds ds-tabs shl-tabs tab-bar" id="tab-bar"[\s\S]*?\n {8}<\/div>/) || [''])[0];
const inBar = [...bar.matchAll(/data-tab="([a-z]+)"/g)].map((m) => m[1]);
ok(TABS.every((t) => inBar.includes(t)) && inBar.length === TABS.length, 'the tab bar has all 18 of today\'s tabs', inBar.join(' '));
ok(inBar.join(' ') === TABS.join(' '), 'in the order: Workbench, the project\'s, then This server\'s');
ok(/class="shl-tabs__grp"[^>]*>This server</.test(bar), 'with "This server" between the two groups');
ok(/id="shl-tabs-more"/.test(bar) && /id="brd-toggle"/.test(bar), 'More, and the desktop app\'s Browser toggle at the end');
const moreDraw = section(page, '// ─── The phone shell') || '';
const moreTabs = [...(moreDraw.match(/function shlMoreDraw[\s\S]*?\n {4}\}/) || [''])[0].matchAll(/'([a-z]+)'/g)].map((m) => m[1]);
const navOrder = [...page.matchAll(/data-shl-nav="([a-z]+)"/g)].map((m) => m[1]);
const inPhone = new Set(moreTabs.concat(navOrder));
ok(TABS.every((t) => inPhone.has(t)), 'on the phone every tab is in the bottom bar or the More sheet', TABS.filter((t) => !inPhone.has(t)).join(' '));
ok(/title: 'Jump to\\u2026', act: 'jump-open'/.test(moreDraw), 'the More sheet starts with "Jump to…"');

// ─── The bottom bar ───
ok(navOrder.join(' ') === 'workbench kanban git inbox more', 'the bottom bar: Workbench, Kanban, Git, Inbox, More, in that order', navOrder.join(' '));
ok(/id="shl-nav-inbox-n"/.test(page), 'Inbox carries its count');

// ─── The project menu ───
const rail = (section(page, '// ─── The rail (docs/build/redesign-2.md 3.3) ───') || '') + (section(page, '// ─── Your own project icon') || '');
ok(/title: 'Icon\\u2026', act: 'shl-icon'/.test(rail), 'the project menu has Icon…');
ok(rail.includes('unavailable: !can') && rail.includes('This server does not support your own icons'), 'Icon… stays, unavailable with the reason, on a server without project-icon-own');
ok(/title: 'Remove project\\u2026', act: 'shl-proj-remove'/.test(rail), 'the project menu has Remove project…');
ok(/makeDraggable\(row, Object\.assign\(\{ handle: grip \}, projectDragHandlers\(alias, body\)\)\);\s*\/\/[^\n]*\n(\s*\/\/[^\n]*\n)*\s*grip\.addEventListener\('touchstart', \(e\) => e\.stopPropagation\(\), \{ passive: true \}\);/.test(rail),
  'the project sheet\'s grip reorders by drag and keeps its touch from the sheet\'s own drag-to-close');
ok(/const interactive = \(t\) => \{ const hit = t && t\.closest && t\.closest\(sel\); return !!hit && hit !== trigger && hit !== el/.test(page),
  'a drag may start on a trigger that is itself a button (a rail square, a grip)');
ok(/\/api\/project-icon\/own\?project=/.test(rail) && /method: 'PUT'/.test(rail) && /method: 'DELETE'/.test(rail), 'Icon… uploads with PUT and removes with DELETE on /api/project-icon/own');
ok(rail.includes('r.status === 405') && rail.includes("d.error === 'Not found'") && rail.includes('await shlIconNotSupported(r)'), 'a missing route (405, or the router\'s 404) says it is not supported by this server; this server\'s own 404 is said as it is (F318)');

// ─── The icon set has what the shell draws ───
const icons = (src.match(/const ICON_PATHS = \{[\s\S]*?\n {4}\};/) || [''])[0];
const NEED = ['split-right', 'split-down', 'type', 'search', 'chevron-down', 'keyboard', 'key', 'shield', 'minimize', 'homepool', 'workers', 'grid', 'crop', 'zoom-in', 'zoom-out', 'move', 'arrow-down', 'arrow-left', 'minus', 'heartbeat'];
const missing = NEED.filter((n) => !new RegExp("['\"]?" + n + "['\"]?\\s*:").test(icons));
ok(!missing.length, 'ICON_PATHS has the names of 2.3', missing.join(' '));
const used = new Set([...page.matchAll(/data-ic="([a-z0-9-]+)"/g)].map((m) => m[1]));
const unknown = [...used].filter((n) => !new RegExp("['\"]?" + n + "['\"]?\\s*:").test(icons));
ok(!unknown.length, 'every icon the shell\'s markup names is in the set', unknown.join(' '));
ok(!/<svg class="ic"/.test(bar), 'the tab bar draws its icons from the set, no inline drawings');

// ─── panelHeadHtml, for Web chat ───
ok(/function panelHeadHtml\(o\)/.test(page) && /data-action="ph-more"/.test(page), 'panelHeadHtml({ icon, title, kind, state, buttons, more, pin, full, close }) is there, with its "…"');
ok(/\/\/ Web chat \(phase 2\)/.test(page), 'the click switch keeps a marked block for Web chat');

// ─── UAT round 1 ───
// Key words only, not whole lines (F242): a rule is found by a part of its selector and a part of its body, a
// function by its name, and what it does by the words it must contain.
const has = (text, ...parts) => parts.every((x) => text.includes(x));
const cssRule = (css, sel, body) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].some((m) => m[1].includes(sel) && m[2].replace(/\s+/g, ' ').includes(body));
// A function's text, up to the next function at its level.
const fnBody = (name) => { const i = src.indexOf('function ' + name + '('); if (i < 0) return ''; const j = src.indexOf('\n    function ', i + 10); return src.slice(i, j < 0 ? i + 4000 : j); };
ok(has(src, "title: 'Ask on the side'", "act: 'chat-aside'", "cap: 'chat-aside'") && /case 'chat-aside':\s*shlAsideOpen/.test(src), 'a chat panel\'s "…" offers Ask on the side where the server lists chat-aside (F150, F212)');
ok(has(src, "'Nothing to its left'", "'Nothing to its right'") && has(fnBody('shlPaneCanMove'), 'mosaicLeaves'), 'an edge panel\'s other Move is unavailable, saying why (F164)');
ok(has(fnBody('shlNarrowFit'), 'shl-dropped', 'shl-narrow') && /SHL_PANEL_MIN\s*=\s*360/.test(src) && cssRule(shell, '.shl-dropped', 'display: none') && cssRule(shell, '.shl-narrow', 'overflow-x: hidden'),
  'a narrow desktop drops the columns that cannot have 360 into the strip, and never scrolls sideways (F176)');
ok(has(fnBody('shlPanelEls'), 'mosaic-leaf', "'leaf:'") && has(fnBody('shlStripSync'), 'shlPanelEls', "'Empty pane'"), 'an empty pane (Split right) is a panel of the strip, "Empty pane", and is brought into view (F237, F251)');
// The owner's try, issue 5: the phone strip carries the shown panel's "…" and close, no header row, no swipe.
{
  const dsCss = read('src/design-system/ds.css');
  const strip = fnBody('shlStripSync');
  ok(has(strip, 'ds-chip--tools', "data-action=\"shl-chip-more\"", 'shlChipTools(', 'isPhone()') && has(fnBody('shlChipTools'), "'[data-action=\"ph-more\"]'", '.ds-ph__close', "'leaf-remove'"),
    'on the phone the shown chip carries its panel\'s "…" and close (the header\'s own), an empty pane\'s its Remove pane (owner\'s try, issue 5)');
  ok(has(fnBody('shlChipMore'), 'shlPanelMore(more)') && has(fnBody('shlChipClose'), "'term-close'", 'CLOSE_ARM_MS', 'c.click(); c.click();') && /case 'shl-chip-more':/.test(src) && /case 'shl-chip-close':/.test(src),
    'the chip\'s "…" opens the panel\'s own menu, and its close asks "Sure?" for a chat or terminal as the header\'s does');
  ok(has(strip, 'i.word || i.title', 'ds-chip__time', 'data-since') && has(fnBody('shlCellTitle'), 'liveState(t)', "ls.st === 'input' || ls.st === 'waiting'", "ls.st === 'working'"),
    'the shown chip says "Needs input" or "Waiting" in place of its title, and a working panel\'s timer after it (D15)');
  ok(has(fnBody('chatClockTick'), "'#shl-strip .ds-chip__time[data-since]'", 'offsetParent === null'),
    'the chip\'s timer is written by the one shared clock, only while it is shown (no timer of its own)');
  ok(/@media \(max-width: 640px\) \{[\s\S]*\.shl-panel\.shl-alone:not\(\.pane-full\):not\(:has\(\.shl-lh-rename\)\) > \.term-head \{ display: none; \}/.test(shell),
    'under 641 a panel alone on screen has no header row; one in full screen or being renamed keeps it');
  ok(/grid\.classList\.toggle\('shl-one', isPhone\(\)\)/.test(src) && /grid\.classList\.remove\('mosaic', 'mobile', 'shl-one'\)/.test(src)
    && has(fnBody('shlMarkAlone'), "contains('row')", 'all.length', 'phone && n === 1') && /SHL_PANES = '\.term-cell\[data-cellkey\], \.mosaic-leaf:not\(:has\(\.term-cell\)\)'/.test(src),
    'alone means the only panel of its column (One at a time) or of the stack (All stacked), as Android\'s Mosaic.phoneAlone');
  ok(has(strip, 'shlMarkAlone()', "isPhone() && !!shownEl && shownEl.classList.contains('shl-alone')"),
    'two or more panels on screen at once (a stack of several, a column split top and bottom) keep their headers and the chips stay plain (owner, 17 Dec)');
  ok(has(strip, "i.mark && !i.word", 'ds-chip__mark', 'TBY_MARK_TITLE') && has(fnBody('shlCellTitle'), 'mark: tbyMarked(t)'),
    'the shown chip carries the header\'s "You named this" pencil after its title, gone with the title while the word shows');
  ok(/\.term-grid\.mosaic\.mobile > \.mosaic-split\.row \{ overflow-x: hidden;/.test(src) && !/\.term-grid\.mosaic\.mobile > \.mosaic-split\.row \{ overflow-x: auto/.test(src),
    'a finger no longer swipes between the phone\'s panels: a chip switches');
  ok(has(fnBody('shlWireStripDrag'), 'makeDraggable(chip', 'shlPaneOrder(keys, key)') && has(fnBody('shlPaneOrder'), 'mosaicLeaves', 'shlOrderStep(leaves, keys, key)', "'pinned'", 'persistWbState()'),
    'a long press on a chip drags it to reorder, kept as Move left and right keep the order');
  {
    // F104: as Android's Mosaic.moveInOrder, a pinned pane is stepped over; dragging it, or onto it, changes nothing.
    const step = new Function(fnBody('shlOrderStep') + '\nreturn shlOrderStep;')();
    const L = (pins) => ['a', 'b', 'c', 'd'].map((k) => ({ key: k, pin: pins.includes(k) }));
    ok(JSON.stringify(step(L(['b']), ['b', 'c', 'a', 'd'], 'a')) === JSON.stringify(['c', 'b', 'a', 'd']),
      'F104: dragging a past a pinned b to c\'s place: b keeps its pane and is stepped over (c b a d)', JSON.stringify(step(L(['b']), ['b', 'c', 'a', 'd'], 'a')));
    ok(step(L(['b']), ['a', 'c', 'b', 'd'], 'b') === 'pinned' && step(L(['c']), ['b', 'c', 'a', 'd'], 'a') === 'pinned',
      'F104: dragging a pinned pane, or dropping onto one, is refused');
    ok(JSON.stringify(step(L([]), ['b', 'c', 'a', 'd'], 'a')) === JSON.stringify(['b', 'c', 'a', 'd']) && step(L([]), ['a', 'b', 'c', 'd'], 'a') === null,
      'with nothing pinned the strip\'s order is the layout\'s; letting go where it was moves nothing');
  }
  ok(/SHL_DWELL_MS = 600/.test(src) && has(fnBody('wbAutoScroll'), 'shlDwellAt(x, y)') && has(fnBody('wbAutoScrollStop'), 'shlDwellStop()') && /if \(e\.type === 'dragover'\) \{ shlDwellAt\(e\.clientX, e\.clientY\); shlStripEdgeScroll/.test(src),
    'anything dragged (a chip, a card, a file) and held 600 ms over another chip shows that panel');
  {
    // Issue 13 (owner's second try): a file, card or reference dragged from one panel and held over another panel's
    // chip survives the switch and drops into the panel now shown. On the web the drag is held above the panels:
    // the ghost is on the page's body, the finger's moves and its lift are heard on the row it started on (a touch
    // keeps its first target, wherever that has scrolled to), and the dwell only shows the panel, never ends the drag.
    const drag = fnBody('makeDraggable');
    ok(has(drag, 'document.body.appendChild(clone)', "trigger.addEventListener('touchmove', onTM", "trigger.addEventListener('touchend', onTE", "document.addEventListener('mousemove', onMM)")
      && !/finish|cancel|wbAutoScrollStop/.test(fnBody('shlDwellAt')) && !/renderTermGrid/.test(fnBody('shlShowCell')),
      'Issue 13: a drag held over a chip lives on through the switch (ghost on the body, moves on the row it began on; the dwell only shows the panel)');
    // The drop lands in the chat now shown: its composer takes the reference ("Added to chat"); a parked pane, which
    // runs nothing, says to resume it first instead of sending it nowhere as "Sent to terminal".
    const cellOf = (cls, tid) => ({ classList: { contains: (c) => cls.split(' ').includes(c) }, dataset: { tid } });
    const at = (cell) => ({ closest: (sel) => (sel === '.term-cell[data-tid]' ? cell : null) });
    const dropAt = (cell) => new Function('document', 'window', fnBody('wbDropTargetAt') + '\nreturn wbDropTargetAt(10, 10, null);')({ elementFromPoint: () => at(cell) }, {});
    ok(JSON.stringify(dropAt(cellOf('term-cell shl-panel', 'c1'))) === JSON.stringify({ kind: 'term', id: 'c1' })
      && JSON.stringify(dropAt(cellOf('term-cell shl-panel parked-cell', 'p1'))) === JSON.stringify({ kind: 'parked', id: 'p1' }),
      'Issue 13: over a chat its cell is the target; over a parked pane the target says it is parked');
    const said = [], put = [], sent = [];
    const says = (/const DROP_PARKED_SAYS = '([^']+)';/.exec(src) || [])[1] || '';
    const insert = new Function('chatViews', 'toast', 'focusTerm', 'ws', 'termViews', 'insertIntoTermInput', 'window', 'focusedTermId', 'DROP_PARKED_SAYS',
      fnBody('insertRefToTarget') + '\nreturn insertRefToTarget;')(new Map([['c1', { insertText: (t) => put.push(t) }]]), (m) => said.push(m), () => {},
      { readyState: 1, send: (m) => sent.push(m) }, new Map(), () => {}, {}, '', says);
    insert({ kind: 'term', id: 'c1' }, '[File Path: /p/a.txt]');
    insert({ kind: 'parked', id: 'p1' }, '[File Path: /p/b.txt]');
    ok(put.join() === '[File Path: /p/a.txt]' && !sent.length && said[0] === 'Added to chat' && /^Resume this pane first/.test(said[1] || ''),
      'Issue 13: dropped on the chat it is added to its composer; dropped on a parked pane nothing is sent and it says to resume first', JSON.stringify({ put, said, sent }));
    ok(/toggle\('wb-drag-armed', !!target && target\.kind !== 'parked'\)/.test(src), 'a parked pane is not shown as a place to drop');
    // F133: a file from outside the page (an OS drag) dropped on a parked pane is refused the same way: no upload,
    // the same words, and no drop look while it is over the pane. Peeking, the chat view takes the drop itself.
    const parkedAt = new Function(fnBody('dropParkedAt') + '\nreturn dropParkedAt;')();
    const inCell = (cls) => { const cell = { classList: { contains: (c) => cls.split(' ').includes(c) } }; return { cell, el: { closest: (sel) => (sel === '.term-cell.parked-cell[data-tid]' && cls.split(' ').includes('parked-cell') ? cell : null) } }; };
    const pk = inCell('term-cell parked-cell'), peek = inCell('term-cell parked-cell pk-peek'), live = inCell('term-cell');
    ok(parkedAt(pk.el) === pk.cell && parkedAt(peek.el) === null && parkedAt(live.el) === null && parkedAt(null) === null,
      'F133: a parked pane is where an outside file is refused; a peeked one and a live one are not');
    const wrapDrop = src.slice(src.indexOf("wrap.addEventListener('drop'"), src.indexOf("wrap.addEventListener('drop'") + 2400);
    const wrapOver = src.slice(src.indexOf("wrap.addEventListener('dragover'"), src.indexOf("wrap.addEventListener('dragleave'"));
    ok(/if \(dropParkedAt\(e\.target\)\) \{ toast\(DROP_PARKED_SAYS, ''\); return; \}/.test(wrapDrop) && wrapDrop.indexOf('dropParkedAt(e.target)') < wrapDrop.indexOf('uploadAttachment(')
      && wrapDrop.indexOf('dropParkedAt(e.target)') < wrapDrop.indexOf('insertIntoTermInput(') && has(wrapOver, 'dropParkedAt(e.target)', "parked ? '' : '2px solid var(--accent)'")
      && has(fnBody('insertRefToTarget'), 'toast(DROP_PARKED_SAYS'),
      'F133: dropped from outside on a parked pane, nothing is uploaded or inserted, it says "' + says + '", and no outline shows over it');
  }
  ok(has(fnBody('wbScrollTick'), 'shlStripEdgeScroll(_wbPtr.x, _wbPtr.y, WB_SPEED)') && !/setInterval\(/.test(fnBody('shlStripEdgeScroll') + fnBody('shlDwellAt')),
    'the strip scrolls near its ends only while a drag lasts (the drag\'s own frame, or each dragover)');
  ok(cssRule(dsCss, '.ds-chip--tools', 'max-width: 260px') && cssRule(dsCss, '.ds-chip__x.is-armed', 'var(--bad-dim)') && cssRule(dsCss, '.ds-chip__time', 'var(--mono)') && cssRule(dsCss, '.ds-chip.dragging', 'opacity: .4'),
    'the shown chip, its armed close, its timer and a lifted chip are the design system\'s (ds.css)');
  ok(cssRule(dsCss, '.ds-strip', 'scroll-padding-inline: var(--s-3)') && has(strip, "sel.scrollIntoView({ block: 'nearest', inline: 'nearest' })"),
    'F117: a chip scrolled into view keeps the strip\'s 12 at either end (scroll-padding-inline)');
  const stylePage = read('src/style-page.js');
  ok(/row2s\(\{ title: 'Manual', desc: 'Asks before edits and most commands', on: true, icon: 'shield' \}\)/.test(stylePage) && /title: 'Use as default for new chats', desc: 'New chats start in Manual', role: 'menuitemcheckbox', icon: 'star'/.test(stylePage)
    && /\(icon \? I\('check', 'ds-sheet__tick'\) : ''\)/.test(stylePage),
    'F115: /dev/style\'s mode sheet leads each row with its mode\'s icon, ends it with the tick, and gives Use as default the star (Issue 2)');
}
ok(cssRule(shell, '.shl-rail--wide', 'margin-right') && cssRule(shell, '.shl-rail--wide', '240px') && has(fnBody('shlNamesApply'), 'shlNamesMq', 'shlNamesOver') && /pointerdown[\s\S]{0,200}shlNamesClose/.test(src),
  'under 1024 the names list lies over the workbench, opens only when asked, and closes outside, on Esc, on a project (F224, F239)');
ok(!src.includes("prompt('Anything the owner should know") && /function shlCollabAsk\(/.test(src), 'Push and Ask to merge ask in the system\'s dialog, not prompt() (F230)');
ok(!/case 'term-font':|case 'remove-project':|function toggleMobileMosaic|function closeSidebar/.test(src), 'the old shell\'s dead cases and functions are gone (F190)');
ok(!/wg-chip-toggle|term-head-btn term-close/.test(read('app/vendor/crundi-widgets.js')), 'the widgets\' old phone chip popover and fallback header are gone (F191, F192)');
ok(/metaKey/.test(src.slice(src.indexOf('const shlMac'), src.indexOf('const shlMac') + 200)), 'on a Mac only Cmd K opens the jump list (F195)');
ok(cssRule(shell, '.xterm-viewport', 'var(--bg0)') && /getPropertyValue\('--bg0'\)/.test(src) && !/background: '#0e0f11'/.test(src), 'a terminal\'s output is on --bg0, read from the token, to its full height (F170, F241)');
ok(!/208,\s*115,\s*108|245,\s*158,\s*11|#f59e0b,var\(--bad\)/.test(fnBody('renderUsageChart') + fnBody('ucOverColor') + (src.match(/const UC_PAL = \{[\s\S]*?\n {4}\};/) || [''])[0]), 'the chart\'s over-pace colours come from the design system, not copied (F241)');
ok(has(fnBody('openUsageModal'), 'ucDrawIn = true') && has(fnBody('renderUsageChart'), "ucDrawIn ? ' class=\"ds-draw\"' : ''", 'ucDrawIn = false') && !/@keyframes uc/.test(src), 'the chart\'s lines draw in when it opens or its range changes, once, never on a refresh (phase 7c, O5)');
ok(!/class="(?:[^"]*\s)?lh-(font|rename)\b/.test(page) && !src.includes("'ds-field lh-rename'"), 'the live header\'s classes carry the shl- prefix (F200)');
ok(src.includes('Checking what this server supports'), 'Icon… waits, unavailable, while the server\'s list is not known (F182)');
ok(has(fnBody('shlTopFit'), 'shlTopSet', 'scrollWidth', 'takeRecords') && !/setInterval|setTimeout/.test(fnBody('shlTopFit')) && cssRule(shell, '.shl-top--f2', 'display: none') && cssRule(shell, '.shl-top--f4 .ds-conn__t', 'display: none') && cssRule(shell, '.shl-top--f5 .shl-tg', 'display: none') && /\b5\b/.test(fnBody('shlTopFit')) && cssRule(shell, '.shl-where', 'min-width: 152px') && /shlTopLevel >= 3/.test(fnBody('drawMeters')) && /shlTopLevel >= 1/.test(fnBody('shlChipsFit')),
  'the top bar folds by fit, in order (chips, pace word and reset, the stacked pair, the connection\'s word, the Telegram pill), never on a clock, and the name keeps its place (F236, F243, F255; the layout itself: scripts/shell-check.mjs)');
ok(/id="shl-search"[^>]* aria-label="Jump to a panel, card or chat"/.test(page), 'the search keeps its name when its words are hidden (round 11)');

// ─── UAT round 2 ───
ok(!/shlCaps\.ready\(\)\.then/.test(fnBody('shlProjectMenu') + fnBody('shlSwitcher') + fnBody('shlPanelMore')) && has(fnBody('shlProjectMenu'), 'rebuild') && has(fnBody('shlSwitcher'), 'rebuild') && has(fnBody('shlCapsRefresh'), 'shlRedrawOpen') && has(fnBody('shlRedrawOpen'), '__shlRebuild') && has(fnBody('shlOpenRows'), 'refresh', '__shlRebuild'),
  'the project menus and the panel\'s "…" open at once, and draw their rows again in place when the server\'s list comes (F289)');
ok(has(fnBody('shlFitCut'), 'scrollWidth', 'room') && cssRule(shell, '.shl-title__cut', 'max-width'), 'a cut title ends its name in an ellipsis with the "?" right after it (F285)');
ok(!src.includes("desc: 'Its files stay where they are.'") && src.includes("desc: 'Its files stay where they are'"), 'the Remove confirm\'s one-line description has no full stop (F292)');
ok(!/'Answered from this chat without adding to it'/.test(src) && src.includes("'shl-ask__why ds-t-desc'"), 'Ask on the side is one row with no subtitle, its explanation in --t2 (ds-t-desc) (F280)');
ok(has(fnBody('renderUsageChart'), 'setHours(0, 0, 0, 0)', 'Math.ceil(48 / dayPx)', '% step === 0') && src.includes("title: 'No usage recorded in this range yet', body: 'The chart fills in as samples come in.'"), 'the chart\'s days fall on local midnights, and the empty chart says so plainly (F283, F284)');
ok(!/blur\(/.test(src.slice(src.indexOf('/* Parked pane (phase 4'), src.indexOf('/* A divider next to a pinned pane'))) && src.includes('<div class="pk-view ds-pk-log">') && /\.ds-pk-host:not\(\.is-peek\) > \.ds-pk-log \{[^}]*opacity: \.45;/.test(read('src/design-system/ds.css')),
  'a parked panel\'s transcript is at 45% with a fade (ds-pk-log), never blurred (F287, phase 4)');
ok(cssRule(shell, '.shl-icon__path', 'var(--t2)'), 'the found picture\'s path is mono in --t2 (F286)');
// Mini is retired (phase 5): its endless scenes went with it (F278, F291, F276, F317 held them while it lived).
ok(!/crundi-mini\.js|CrundiMini/.test(page), 'no Mini on the main page (phase 5, T2)');

// ─── UAT round 3 ───
ok(has(fnBody('projIconSrc'), 'projIconKept(u)', 'shlRedrawOpen()') && has(fnBody('projIconKeep'), 'localStorage.setItem') && !/shlCaps/.test(fnBody('projIconSrc')), 'a project\'s picture is drawn from its address at once (a kept copy, or when it comes, open menus too), never waiting on the capabilities (F331)');
ok(/\b6\b/.test(fnBody('shlTopFit')) && cssRule(shell, ':not(.shl-top--f6) .ds-meters--compact.is-stale > .ds-meter__stale', 'position: static'), '\'last known\' stays in words beside the stacked pair at every desktop width, folding to the dot only last (F330)');

ok(src.includes("'Not added to the conversation'") && src.includes("this can take a few seconds'") && !src.includes("Not added to the conversation.'") && read('app/vendor/crundi-chat-page.js').includes("'Not added to the conversation'"), 'Ask on the side\'s one-line notes have no full stop, on both pages (F332)');
ok(!/\.uc-api/.test(src) && src.includes('class="shl-spend"') && cssRule(shell, '.shl-spend', 'var(--line-2)') && cssRule(shell, '.shl-spend__amt', 'var(--mono)') && src.includes('shl-spend__meta ds-t-meta'), 'the voice spend blocks are built from tokens, as Android\'s (F333)');
ok(has(fnBody('renderUsageChart'), 'getHours()', "padStart(2, '0')") && !/toLocaleTimeString\(\[\], \{ hour: '2-digit', minute: '2-digit' \}\)/.test(fnBody('renderUsageChart')) && fnBody('bindUsageHover').includes('CrundiDS.dateText(t, { today: span > MS_DAY') && fnBody('renderUsageChart').includes('CrundiDS.dateText(dt, { clock: false'), 'the chart\'s times are 24-hour, HH:mm, its days the day first (F335, ruling 29)');
ok(has(fnBody('shlIconNotSupported'), "r.status === 405", "'Not found'"), 'a 404 is not supported only from the router; this server\'s own error is said (F318)');

ok(src.includes('id="uc-api-warn"') && src.includes('id="uc-dg-warn"') && src.includes("'Limit reached: voice stops until it restarts'") && src.includes('recogniser take over') && !src.includes('limit reached: the phone voice') && cssRule(shell, '.shl-spend__warn', 'var(--bad)') && !cssRule(shell, '.shl-spend__warn', '6px'),
  'past a limit, each spend block has its own warning line in --bad, in Android\'s words (F337)');
{
  // The page is one template literal: a pattern's \\d with one backslash reaches the browser as a plain d and never matches.
  const script = src.slice(src.indexOf('<body'));
  const lost = [...script.matchAll(/(?<!\\)\\[dswDSWB.()[\]*+?^$|]/g)].map((m) => src.slice(0, src.indexOf('<body') + m.index).split('\n').length);
  ok(lost.length === 0, 'no pattern in the page loses its backslash on the way to the browser' + (lost.length ? ': lines ' + lost.join(', ') : ''));
}
ok(fnBody('spendDay').includes('CrundiDS.dateText(') && !/toLocaleDateString\(|toLocaleString\(\)/.test(fnBody('spendDay') + fnBody('renderCollabBar') + fnBody('kanWhen') + fnBody('kanAgo') + fnBody('renderUsageChart') + fnBody('bindUsageHover')) && fnBody('loadAccountUsage').includes('spendDay(a.since)'), 'spend dates, the chart\'s and the board\'s are the shared ones, day first (F339, ruling 29)');
ok(!/Voice assistant\.'/.test(src), 'the account line has no full stop (F341)');
ok(!/shl-sheet__info/.test(src + shell) && cssRule(read('src/design-system/ds.css'), '.ds-sheet__info', 'var(--t2)') && read('src/chat-page.js').includes('class="ds-sheet__info" id="cp-plan-info"'), 'a sheet\'s info line is one shared ds-sheet__info on both pages (F340)');

// ─── UAT round 4, parity with Android ───
{
  // F345: the plan under the meters ('Max plan', nothing without one) and Retry on the failed row.
  const words = new Function(fnBody('usagePlanWords') + '; return usagePlanWords;')();
  ok(words('max') === 'Max plan' && words(' pro ') === 'Pro plan' && words('') === '' && words('  ') === '' && words(null) === '' && words(undefined) === '',
    'the plan is \'<type, first letter capitalised> plan\', nothing when the type is missing or blank (F345, Android\'s usagePlanWords)');
  const draw = fnBody('drawUsageSheetMeters');
  ok(has(draw, 'shl-um__plan ds-t-meta', 'usagePlanWords(usageData.subscriptionType)', 'shl-um__fail', 'data-action="usage-retry" data-keep="1"', "ic('refresh')", 'ds-btn ds-btn--sm', "'Usage unavailable'"),
    'the sheet shows the plan as a 12 --t3 meta line under the meters, and the failed state is a row with a small Retry and the refresh icon, which keeps the phone\'s sheet open (F345)');
  ok(has(fnBody('usageRetry'), 'loadUsage()', 'loadUsageChart(usageChartRange)', 'loadApiSpend()') && src.includes("case 'usage-retry': usageRetry(actionEl)") && fnBody('loadApiSpend').includes('loadAccountUsage(d)'),
    'Retry loads the usage, its history, the voice spend and the account again (F345)');
  ok(!/\.disabled\b/.test(fnBody('usageRetry')) && has(fnBody('usageRetry'), 'usageRetrying', "'aria-busy'"), 'Retry is never disabled, so a focused Retry keeps its focus; a guard and aria-busy hold a second press off (F347)');
  ok(has(draw, 'if (!usageData && !usageNever)', "'<div class=\"shl-um__none shl-um__load\">Claude usage: loading\\u2026</div>'") && draw.indexOf('shl-um__load') < draw.indexOf('shl-um__fail') && /shl-um__load">[^<]*<\/div>';\s*return;/.test(draw),
    'before the first reading, the sheet says \'Claude usage: loading\u2026\' with no Retry, as Android\'s Load.Loading; the failed row only once it has failed (F348)');
  {
    // F349: a first fetch that cannot reach the server says so in Android's words (ErrorWords.OFFLINE), the same string.
    // The words live in the api package's ErrorWords.
    const words = (f) => (read(f).match(/const val OFFLINE = "([^"]*)"/) || [])[1];
    const android = words('android/app/src/main/java/mv/obitech/crundi/api/ErrorText.kt');
    const web = (src.match(/const USAGE_OFFLINE = '([^']*)';/) || [])[1];
    ok(!!android && web === android && /renderUsage\(\{ ok: false, error: USAGE_OFFLINE \}\)/.test(fnBody('loadUsage')) && !src.includes("'could not reach this server'"),
      'a server that cannot be reached reads as Android\'s ErrorWords.OFFLINE, word for word (F349)', JSON.stringify({ android, web }));
  }
  ok(has(draw, 'fail.contains(document.activeElement)', '#uc-metric'), 'a Retry that worked hands its focus to the sheet\'s next control, never to the page (F347)');
  ok(/if \(usageSheetShown\(\)\) drawUsageSheetMeters\(\);\s*return;/.test(fnBody('renderUsage')), 'a failed reading redraws an open sheet too, so a failed Retry says why again (F345)');
  ok(cssRule(shell, '.shl-um__fail', 'display: flex') && cssRule(shell, '.shl-um__plan[hidden]', 'display: none'), 'the failed row and the plan line are laid out in shell.css');
  // F330: the words sit 16 after the stacked pair, the dot-only connection is a 28 square as Android's, and the fit
  // keeps the bar's right padding.
  const ds = read('src/design-system/ds.css');
  ok(cssRule(shell, ':not(.shl-top--f6) .ds-meters--compact.is-stale', 'column-gap: var(--s-4)'), '\'last known\' sits 16 after the stacked pair, as Android\'s MetersGap (F330)');
  ok(cssRule(ds, '.ds-conn', 'min-width: var(--h-sm)') && cssRule(ds, '.ds-conn', 'justify-content: center'), 'the connection is at least a 28 square, its dot centred, as Android\'s DsConnection (F330)');
  ok(has(fnBody('shlTopFit'), 'paddingRight', 'edge()'), 'the fold keeps the top bar\'s own right padding: the connection never runs into it (F330)');
}

// ─── Review round 13 ───
{
  // F271, F307, F311: the capture phase notes what holds this Esc; the bubble phase leaves full screen only when
  // nothing did and nothing used it, deciding once the whole dispatch is over (a listener the chat adds later, on
  // window, has had its turn then); the chat marks every Esc it uses.
  const i = src.indexOf("if (e.key !== 'Escape' || !paneFull.key) return;");
  const esc = i < 0 ? '' : src.slice(i, src.indexOf('}, true);', i));
  const chat = read('app/vendor/claude-chat.js');
  const used = (re) => re.test(chat);
  ok(esc && has(esc, '.xterm', '.shl-lh-rename', '.ds-menu.is-open', '.fw', '.media-lightbox.visible', 'e.defaultPrevented') && /setTimeout\(\(\) => \{ if \(paneFull\.key && !e\.defaultPrevented\)/.test(esc)
    && used(/if \(ev\.key === 'Escape'\) \{ ev\.preventDefault\(\); hideSlash\(\)/) && used(/agentPanel\.addEventListener\('keydown', function \(ev\) \{\s*if \(ev\.key === 'Escape'\) \{ ev\.preventDefault\(\)/)
    && /if \(e\.key === 'Escape'\) \{\s*if \(closeTop\(\)\) \{ e\.preventDefault\(\)/.test(read('app/vendor/crundi-ds.js'))
    && used(/function modeModalKey\(e\) \{ if \(e\.key === 'Escape'\) \{ e\.preventDefault\(\)/) && /function onVoiceKey[\s\S]{0,400}e\.preventDefault\(\)/.test(chat),
    'Esc in a full-screen pane leaves it only when nothing used it, decided after the whole dispatch: Rename, a terminal, an open layer, and the chat\'s slash list, agent and task list, mode dialog and voice mode, a file window and the media viewer keep their Esc (F271, F307, F311, F316)');
  ok(has(fnBody('shlEscLock'), "navigator.keyboard.lock(['Escape'])") && has(fnBody('setPaneFull'), 'shlEscUnlock', 'shlEscLock'), 'in the browser\'s own full screen Esc is asked for (Keyboard Lock) so it reaches the page, and given back on leaving (F314)');
  ok(src.includes("'shl-ask__why ds-t-desc'") && src.includes("'shl-ask__q ds-t-desc'") && src.includes("'shl-ask__wait ds-t-meta'") && src.includes("'shl-ask__note ds-t-meta'") && src.includes("'shl-ask__err ds-t-desc'") && !cssRule(shell, '.shl-ask__why', 'font-size') && !cssRule(shell, '.shl-ask__err', 'font-size') && cssRule(shell, '.shl-ask__err', 'var(--bad)'), 'the workbench Ask sheet uses the type styles, as the compact page, its error line too (F313, F315)');
}
{ const ds = read('src/design-system/ds.css'); const cp = read('src/chat-page.js');
ok(cssRule(ds, '.ds-md :where(blockquote)', 'var(--line-2)') && cssRule(ds, '.ds-md :where(h1', '14px') && cssRule(ds, '.ds-md :where(a)', 'var(--accent)') && cssRule(ds, '.ds-md :where(hr)', 'var(--line)')
  && !/is-md/.test(shell) && !/is-md/.test(cp) && src.includes("'shl-ask__a' + (md ? ' ds-md' : '')") && read('app/vendor/crundi-chat-page.js').includes("'cp-aside-a' + (mdf ? ' ds-md' : '')")
  && has(fnBody('shlAsideDraw'), 'ds-spin', 'CrundiChat.md', "classList.remove('cc-path')") && /md: md,/.test(read('app/vendor/claude-chat.js')),
  'Ask on the side spins while asking, and draws the answer with the chat\'s Markdown in the one shared ds-md, on both pages, a file path as plain code (F305, F312, F321)'); }
ok(has(fnBody('shlOpenRows'), 'rowKey', 'Object.keys(n.dataset)', 'CrundiDS.placeMenu') && /placeMenu: function/.test(read('app/vendor/crundi-ds.js')),
  'a menu drawn again in place keeps focus on the same row by all its data, and is placed again (F308, F309)');

// ─── The crop (CrundiDS.crop), run on a small stand-in page (F211, F193) ───
// The crop's sums need only boxes: a stage and its frame with the sizes the stylesheet gives them (240 square,
// the frame 16 in with a 1 border), a picture of a known size, and a canvas that writes down what it was asked
// to draw. Whatever the crop sends is then checked for the square it takes from the picture.
{
  const vm = await import('node:vm');
  const handlers = (el) => { el.on = {}; el.addEventListener = (t, f) => { el.on[t] = f; }; el.removeEventListener = (t) => { delete el.on[t]; }; return el; };
  function fake(tag) {
    const el = handlers({ tagName: tag.toUpperCase(), className: '', style: {}, children: [], attrs: {}, clientLeft: 0, clientTop: 0 });
    el.classList = { add() {}, remove() {}, contains: () => false };
    el.appendChild = (c) => { el.children.push(c); c.parentNode = el; return c; };
    el.insertBefore = (c) => { el.children.unshift(c); c.parentNode = el; return c; };
    el.querySelector = (sel) => el.children.find((c) => ('.' + c.className.split(' ').join('.')).includes(sel)) || null;
    el.closest = () => null;
    el.hasAttribute = (n) => n in el.attrs; el.getAttribute = (n) => el.attrs[n] ?? null; el.setAttribute = (n, v) => { el.attrs[n] = String(v); };
    el.setPointerCapture = () => {};
    el.rect = { left: 0, top: 0, width: 0, height: 0 };
    el.getBoundingClientRect = () => el.rect;
    if (tag === 'canvas') {
      el.calls = [];
      el.getContext = () => ({ drawImage: (...a) => el.calls.push(a) });
      el.toBlob = (cb) => cb({ canvas: el });
      fake.lastCanvas = el;
    }
    if (tag === 'img') {
      Object.defineProperty(el, 'src', { set(v) { el._src = v; queueMicrotask(() => { el.naturalWidth = fake.pic[0]; el.naturalHeight = fake.pic[1]; el.onload && el.onload(); }); }, get() { return el._src; } });
    }
    return el;
  }
  const document = handlers({ createElement: fake, documentElement: { contains: () => true } });
  const win = { document, URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} }, getComputedStyle: () => ({}), matchMedia: () => ({ matches: false, addEventListener() {} }) };
  win.window = handlers(win);
  vm.createContext(win);
  vm.runInContext(read('app/vendor/crundi-ds.js'), win);
  const DS = win.CrundiDS;
  // stage w × h at (100, 50); its frame 16 in on each side, with a 1 px border.
  function stageOf(w, h) {
    const stage = fake('div');
    stage.rect = { left: 100, top: 50, width: w, height: h };
    const frame = fake('div'); frame.className = 'ds-crop__frame'; frame.clientLeft = 1; frame.clientTop = 1;
    frame.rect = { left: 116, top: 66, width: w - 32, height: h - 32 };
    // The crop measures by layout: the frame's place in the stage and its size inside its border.
    frame.offsetLeft = 16; frame.offsetTop = 16; frame.clientWidth = w - 34; frame.clientHeight = h - 34;
    stage.appendChild(frame);
    return stage;
  }
  const file = { name: 'pic.png' };
  const pick = async (pic, w, h, act) => {
    fake.pic = pic; fake.lastCanvas = null;
    const c = DS.crop(stageOf(w, h), file, { out: 512 });
    await c.ready;
    if (act) act(c);
    return { c, out: await c.blob() };
  };
  // A 300 × 200 picture saved as it came: the whole height, centred across, a 200 square, no empty band.
  {
    const { out } = await pick([300, 200], 240, 240);
    const cv = out && out.canvas, call = cv && cv.calls[0];
    const [, sx, sy, sw, sh] = call || [];
    ok(cv && cv.width === 200 && cv.height === 200, 'a 300 by 200 picture saved untouched makes a 200 by 200 icon', cv ? cv.width + 'x' + cv.height : 'no canvas');
    ok(call && Math.abs(sy) < 0.01 && Math.abs(sh - 200) < 0.01 && Math.abs(sx - 50) < 0.01 && Math.abs(sw - 200) < 0.01,
      'it takes the full 200 high from the top, centred across: no transparent band (F211)', call ? [sx, sy, sw, sh].map((v) => +v.toFixed(2)).join(', ') : '');
  }
  // A stage squeezed narrower than it is high: the crop still stays inside the picture.
  {
    const { out } = await pick([300, 200], 220, 240);
    const call = out && out.canvas && out.canvas.calls[0];
    const [, sx, sy, sw, sh] = call || [];
    ok(call && sy >= -0.01 && sy + sh <= 200.01 && sx >= -0.01 && sx + sw <= 300.01 && Math.abs(sw - sh) < 0.01,
      'a frame that is not square still crops a square inside the picture', call ? [sx, sy, sw, sh].map((v) => +v.toFixed(2)).join(', ') : '');
  }
  // A square picture at 1x cannot move: a drag or an arrow key held straight back leaves the file as it is (F193).
  {
    fake.pic = [200, 200];
    const stage = stageOf(240, 240);
    const c = DS.crop(stage, file, {});
    await c.ready;
    stage.on.pointerdown({ pointerId: 1, pointerType: 'mouse', button: 0, clientX: 150, clientY: 150, preventDefault() {} });
    stage.on.pointermove({ pointerId: 1, clientX: 160, clientY: 155 });
    stage.on.pointerup({ pointerId: 1 });
    stage.on.keydown({ key: 'ArrowLeft', shiftKey: false, preventDefault() {} });
    ok(c.untouched() && (await c.blob()) === file, 'a square picture dragged or nudged at 1x is held back and goes as its own file (F193)');
    c.zoom(1.5);
    stage.on.pointerdown({ pointerId: 2, pointerType: 'mouse', button: 0, clientX: 150, clientY: 150, preventDefault() {} });
    stage.on.pointermove({ pointerId: 2, clientX: 160, clientY: 150 });
    const b = await c.blob();
    ok(!c.untouched() && b !== file && b.canvas, 'zoomed in, the same picture really moves and is cropped');
  }
}

// ─── Phase 5: Cru on the mark (docs/build/redesign-5.md 3.1 to 3.4, 6.1) ───
{
  const icons = (src.match(/const ICON_PATHS = \{[\s\S]*?\n {4}\};/) || [''])[0];
  ok(icons.includes(`      dock: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>',`)
    && icons.includes(`      float: '<rect x="3" y="4" width="18" height="16" rx="2"/><rect x="12" y="7" width="6" height="6" rx="1"/>',`)
    && icons.includes(`      'mic-off': '<path d="M2 2l20 20"/><path d="M18.9 13.4A7 7 0 0 0 19 12v-2"/><path d="M5 10v2a7 7 0 0 0 12 5"/><path d="M15 9.3V5a3 3 0 0 0-5.7-1.3"/><path d="M9 9v3a3 3 0 0 0 5.1 2.1"/><path d="M12 19v3"/>',`),
    'the three icons of 1.4 are in ICON_PATHS (dock, float, mic-off), the paths Android copies');
  const lay = page.slice(page.indexOf('<div class="main-layout">'), page.indexOf('id="shl-nav"'));
  const iBrd = lay.indexOf('id="brd"'), iSplit = lay.indexOf('id="shl-cru-split"'), iDock = lay.indexOf('id="shl-cru-dock"');
  ok(iBrd > 0 && iSplit > iBrd && iDock > iSplit, 'Cru\'s docked column (#shl-cru-dock) comes after the browser drawer, its own splitter before it (3.3)');
  ok(page.includes('<aside class="ds shl-cru shl-cru-dock" id="shl-cru-dock" aria-label="Cru" hidden><div class="shl-cru__host"></div></aside>'), 'the docked column starts hidden, with the host Cru draws into');
  ok(/id="shl-cru-float"[^>]*hidden><div class="shl-cru__host">/.test(page)
    && page.includes('hidden><div class="shl-cru__host"></div><button type="button" class="shl-cru-back" id="shl-cru-back" data-action="cru-back" title="Back" aria-label="Back"><i data-ic="arrow-left"></i></button></div>'),
    'the floating and phone frames are there, hidden; the phone\'s has Back (arrow-left, "Back") and no close (3.4, T8)');
  ok(page.includes('class="brd-split shl-colsplit brd-closed"') && page.includes('class="shl-colsplit" id="shl-cru-split"') && cssRule(shell, '.shl-colsplit', 'flex: 0 0 6px'), 'the drawer\'s splitter and Cru\'s are one 6 px splitter (shl-colsplit)');
  ok(cssRule(shell, '.shl-cru-float', 'width: 400px') && cssRule(shell, '.shl-cru-float', 'height: min(600px, calc(100vh - 60px))') && cssRule(shell, '.shl-cru-float', 'left: 10px') && cssRule(shell, '.shl-cru-float', 'top: 52px')
    && cssRule(shell, '.shl-cru-float', 'var(--shadow-cru)') && cssRule(shell, '.shl-cru-float', 'var(--r-sheet)'), 'floating: 400 x min(600, window less 60) at 10, 52, radius 16, the one large shadow (3.2)');
  ok(cssRule(shell, '.shl-cru-float.is-in', 'shl-cru-drop') && shell.includes('@keyframes shl-cru-drop { from { opacity: 0; transform: translateY(-4px); } }')
    && shell.includes('@media (prefers-reduced-motion: reduce) { .shl-cru-float.is-in, .shl-cru-phone.is-in { animation: none; } }'), 'it opens with the 180 ms fade and a 4 px drop, at once under reduced motion');
  ok(cssRule(shell, '.shl-cru-dock', 'var(--shl-cru-w, 380px)') && cssRule(shell, '.shl-cru-dock', 'var(--bg1)') && cssRule(shell, '.shl-cru-dock', 'border-left: 1px solid var(--line)'), 'docked: 380 (or the person\'s width), --bg1, a hairline left border (3.3)');
  ok(cssRule(shell, '.shl-cru-phone', 'inset: 0') && cssRule(shell, '.shl-cru-phone', 'safe-area-inset-top') && cssRule(shell, '.shl-cru-back', 'width: 40px') && cssRule(shell, '.shl-cru-back', 'background: none') && cssRule(shell, '.shl-cru-back', 'border: 0')
    && cssRule(shell, '.shl-cru-back > .ic', 'width: 20px'), 'phone: the whole screen inside the safe areas; Back the 20 arrow alone in a 40 round area, no background or border (3.4)');
  ok(cssRule(shell, '.shl-mark.is-float .shl-mark__in', 'var(--cru-listen)') && cssRule(shell, '.shl-mark.is-open .shl-mark__in', 'var(--bg3)'), 'the mark: --bg3 while Cru is open, a 1 px --cru-listen ring while it floats (3.1)');
  ok(read('src/design-system/ds.css').includes('--shadow-cru: 0 18px 60px rgba(0,0,0,.6);'), '--shadow-cru is the design system\'s (ds.css)');
  const show = fnBody('cruShowFrames'), refit = fnBody('cruRefit'), form = fnBody('cruFormNow');
  ok(has(form, 'CrundiDS.cruForm(a)', 'isPhone()', 'cruDocked()', 'cruDrawerOpen()', 'cruRailW()', 'cruWidth()', 'brd.width()'), 'the form is CrundiDS.cruForm\'s, from the width, the phone, the dock choice, the rail and both columns\' widths (1.1, D2, D3)');
  ok(!/1280|CRU_AREA|why: '(browser|narrow)'/.test(form), '  and the shell has no second copy of its rules: one model (crundi-ds.js, held to cru-forms.json)');
  ok(has(refit, 'cruFormNow()', 'V.setForm(f.form, cruHost(f.form), f.why)') && !/setInterval|setTimeout|requestAnimationFrame/.test(refit + show + form), 'a change moves the live session with setForm, on events only (no timer, no frame loop)');
  ok(has(show, "classList.toggle('is-open'", "classList.toggle('is-float'", 'brd.fit()', 'fitAllTerms()'), 'the frames set the mark\'s open and floating states and refit the drawer and the panels');
  ok(src.includes("window.addEventListener('crundi-voice-open'") && src.includes("window.addEventListener('crundi-voice-close', cruOnClose)") && !src.includes('body > .cv-ov'), 'the mark follows Cru\'s own open and close events, not a watch for its layer (3.1)');
  ok(has(fnBody('cruOnDock'), "localStorage.setItem('crundi_cru_dock'") && has(fnBody('cruWidth'), "'crundi_cru_w'", 'CRU_W.min', 'CRU_W.max'), 'the dock choice and the docked width are kept on this device (crundi_cru_dock, crundi_cru_w)');
  ok(has(fnBody('cruFrameOpts'), 'host: cruHost(f.form)', 'form: f.form', 'formWhy: f.why', 'onDock: cruOnDock', 'onClose: cruOnClose', 'usage: cruUsage', 'openUsage: (from) => openUsageModal(from)', 'focusWorkbench: cruFocusWorkbench') && has(fnBody('voiceOpts'), 'cruFrameOpts()', 'serverHost: location.host'),
    'Cru is opened with the contract of 1.1: host, form, formWhy, onDock, onClose, usage, the rings\' usage dialog and the way back to the workbench');
  ok(!/spend:|cruSpend/.test(fnBody('cruFrameOpts')) && !src.includes('function cruSpend'), '  and no spend: the menu\'s spending line is Cru\'s own, one rule on both clients (F11)');
  ok(has(fnBody('openUsageModal'), 'usageFrom = from && from.focus ? from : null') && has(fnBody('closeUsageModal'), 'usageFrom.isConnected', 'back.focus()'), 'the usage dialog opened from the rings gives focus back to them when it closes (F61)');
  // Floating Cru stands over the page's dialogs (redesign-8-3.md 6, "Floating"); what is opened from her stands over her.
  const level = (css, sel) => { const m = new RegExp('(?:^|\\n)[^{}\\n]*' + sel.replace(/[.\-]/g, '\\$&') + '(?![\\w-])[^{}\\n]*\\{[^}]*?z-index: (\\d+)').exec(css); return m ? Number(m[1]) : 0; };
  const cruZ = level(shell, '.shl-cru-float'), dsCss = read('src/design-system/ds.css'), mdCss = read('src/design-system/media.css');
  ok([level(dsCss, '.ds-sheet--over'), level(dsCss, '.ds-menu'), level(mdCss, '.md-v'), level(shell, '.shl-usage')].every((z) => z >= 1000 && z < cruZ) && cruZ < level(dsCss, '.ds-toast'), 'floating Cru stands over the page\'s dialogs, menus, pictures and usage, under a toast');
  ok([level(shell, '.shl-usage.is-over-cru'), level(dsCss, '.ds-scrim.is-over-cru'), level(dsCss, '.ds-sheet.is-over-cru'), level(dsCss, '.ds-menu.is-over-cru'), level(mdCss, '.md-v.is-over-cru')].every((z) => z > cruZ && z < level(dsCss, '.ds-toast'))
    && has(fnBody('openUsageModal'), "CrundiDS.overCru($('#usage-modal'), from)"), '  and what is opened from her (is-over-cru) over her: the usage from her rings (F47), a menu, a sheet, a picture');
  const mark = fnBody('shlMarkLabel');
  ok(has(mark, "'Talk to Cru, ' + n + ' unheard'", "'Talk to Cru'", 'b.title !== label') && !mark.includes('Hey Cru, or tap') && src.includes("attributeFilter: ['title', 'class']"), 'the mark says "Talk to Cru" or "Talk to Cru, N unheard", title and label alike, following the unread class (F57)');
  ok(page.includes('id="shl-cru-split" role="separator" aria-orientation="vertical"') && page.includes('aria-valuenow="380" tabindex="0"') && has(fnBody('cruSetWidth'), "setAttribute('aria-valuenow'")
    && src.includes("window.addEventListener('pointercancel', up)") && src.includes("if (e.key === 'ArrowLeft') w = w0 + 16;"), 'Cru\'s splitter is a separator with its value, moved by the arrow keys, and a cancelled drag ends it (F22)');
  ok(has(fnBody('cruOnClose'), "b.focus({ preventScroll: true })", 'fr.contains(a)') && has(fnBody('cruFocusWorkbench'), '.term-cell.is-focus', '#tab-bar .ds-tab[aria-selected="true"]', 'return false'),
    'focus: closing floating or phone Cru gives it to the mark; Esc in docked Cru gives it to the workbench (D16, F22, F61)');
  ok(cssRule(shell, '.shl-cru-dock .crv--dock .crv-head', 'height: var(--shl-tabs)'), 'the docked header is the tab rows\' 40 band, on their line (F44)');
  ok(has(fnBody('cruUsage'), 'resetsAt', 'updatedAt: usageUpdatedAt', 'stale: !!usageStale') && has(fnBody('renderUsage'), 'cruUsageChanged()'), 'the rings get the top bar\'s sample, and its change as an event');
  ok(has(fnBody('shlBackClose'), "cruFrame.form === 'phone'", 'cruClose()') && src.includes("case 'cru-back': cruClose(); break;"), 'Back, the arrow or the phone\'s own, leaves Cru on the phone (T8)');
  ok(src.includes('reserve: () => cruRailW() + cruReserve()') && src.includes('cruRefit(); },'), 'the drawer leaves the workbench 420 beside Cru\'s column, and a drawer change refits Cru');
  const drw = read('app/vendor/crundi-browser-drawer.js');
  ok(drw.includes('DEFAULT_W = 480') && drw.includes('host.reserve()') && drw.includes('fit: function () { applyWidth(); layout(); }') && drw.includes('width: function ()'), 'the drawer: 480 by default, counts the other columns, and refits on request');
  ok(!/mini-toggle|id="mini-on"/.test(src) && src.includes("['crundi_mini_off', 'crundi_mini_pct', 'crundi_mini_update_at'].forEach((k) => localStorage.removeItem(k))"), 'Settings has no "Show Mini"; Mini\'s keys are cleared on this device (D7)');
  ok(!/ts-input|sidebar-item/.test(src), 'the rail\'s Mini hooks are gone (D8)');
}

/** The body of a function declared in a file's text, from its name to the next top-level function of the file. */
function fnBodyOf(text, name) { const i = text.indexOf('function ' + name + '('); if (i < 0) return ''; const j = text.indexOf('\n  function ', i + 10); return text.slice(i, j < 0 ? undefined : j); }

// ─── Phase 6a: widgets in the shell (docs/build/redesign-6.md 3.4, 3.8, 3.10, 3.14, O8, D13) ───
{
  const wjs = read('app/vendor/crundi-widgets.js');
  const wcss = read('src/design-system/widgets.css');
  ok(/data-tab="widgets"[^>]*title="Widgets built by Claude"><i data-ic="grid"><\/i><span class="tab-label">Widgets<\/span>/.test(page), 'the tab says Widgets, with the grid icon (R1)');
  ok(!/Panels tab|>Panels<|Open a panel Claude built|panel Claude built/.test(src) && !/Panels tab|in the Panels/.test(wjs), 'no screen of the page or the widgets file calls a widget a panel (R1)');
  ok(/<span class="wf-chips shl-chips" id="wg-chips" hidden><\/span>/.test(page), 'the chip slot is the widget frames\' wf-chips, hidden until a chip is there (the id the stored layout knows stays, R6)');
  ok(!/wg-chip|shl-chips--all|shl-out/.test(shell) && cssRule(shell, '.shl-top .wf-chips', 'gap: 6px'), 'shell.css has no copy of the chip\'s look and no "all folded" hiding place: the chip is widgets.css\'s (D13)');
  ok(has(fnBody('shlChipsFit'), 'CrundiWidgets.setChipRoom(room)', "isPhone() || shlTopLevel >= 1 ? 0 : n") && !/shl-out|shl-chips--all/.test(src), 'the fold by fit tells the widgets file how many chips have room; a folded chip is not hidden in place (Q23, D13)');
  ok(has(wjs, 'function applyChipRoom()', 'dropChipView(c)', 'var out = i >= chipRoom;') && /var chipRoom = 0;/.test(wjs), 'a chip with no room loses its frame (removed, not hidden), and none is drawn before the shell says how many fit (D13)');
  ok(has(fnBody('shlChipRows'), 'CrundiWidgets.chipRows()', "icon: 'grid'", 'wf-chip-row__v', 'wf-badge wf-badge--warn', "act: 'shl-chip'") && src.includes("case 'shl-chip':"), 'the fold\'s menu and the phone\'s More sheet list the chips as rows: grid, title, the labelled value, approve (O7)');
  ok(has(fnBody('widgetLinkFromUrl'), "get('widget')", "get('project')", 'history.replaceState') && has(fnBody('openWidgetLink'), 'selectInTab', "switchTab('widgets')"), '/?widget=<id> opens the widget in the Widgets tab, and the address is cleaned (O8)');
  ok(has(src, "case 'widget-move':", "case 'widget-open-tab':", "case 'widget-keep':"), 'a pane\'s "…" has Move to, Open in the Widgets tab and Keep (O5)');
  ok(has(wjs, "'Open as a pane'", 'cfg.openPane', 'openInTab(id)') && src.includes('openPane: (id, chat) =>'), 'the inline card opens its widget as a pane beside its chat (O4)');
  ok(has(wjs, "'Keep'", 'Keep after the task') && !/'Pin'|"Pin"|Pin to the workbench/.test(wjs), 'Keep replaces the widget\'s Pin (O5), the stored lifecycle unchanged (R6)');
  ok(!/window\.confirm|confirm\(/.test(wjs) && has(fnBodyOf(wjs, 'askDelete'), "'ds ds-sheet shl-sheet shl-sheet--dialog wf-ask'", "'Its source files go too. This cannot be undone.'", "'ds-btn ds-btn--danger', icn('trash')", 'D.openSheet(d)')
    && /@media not all and \(max-width: 640px\) \{ \.wf-ask\.wf-ask \{ width: 560px; \} \}/.test(wcss), 'deleting a widget asks in the shell\'s shared dialog (560 centred, a sheet under 641): Cancel, then Delete in --bad with the trash icon (F1)');
  ok(cssRule(wcss, '.wf-ask > .wf-ask__t', 'font-weight: 500; color: var(--t1)') && fnBodyOf(wjs, 'askDelete').includes("'wf-ask__body ds-t-desc'") && !/aria-label="Close"|ib\('x'/.test(fnBodyOf(wjs, 'askDelete')),
    'the Delete dialog\'s head: the title 500 in --t1 (the dialog title style), the body in --t2 under it, no close X (F76)');
  ok(cssRule(wcss, '.wf-sheet > .wf-pop__list > .ds-row > .ic', 'width: 18px; height: 18px'), 'the phone\'s chip list sheet draws its rows\' icons at the sheet row\'s 18, as Android (F77)');
  ok(cssRule(wcss, '.wf-pop--list > .wf-head > .wf-head__ic', 'width: 13px; justify-content: center') && cssRule(wcss, '.wf-sheet.wf-pop--list > .wf-head > .wf-head__ic', 'width: 18px')
    && cssRule(wcss, '.ds-row > .ic', '18px') && /\.ds-row > \.ic \{ width: 13px; height: 13px;/.test(read('src/design-system/ds.css')),
    'the chip list\'s header icon is centred in a box as wide as its rows\' icons (13 in the popover, 18 on the sheet), so all the icon centres sit on one line (F87, decided)');
  ok(!/\.wg-dock|\.wg-chip|\.wg-cell|\.wg-tab|\.wg-pick|\.wg-head/.test(wjs), 'the widgets file injects no frame CSS of its own: the frames are widgets.css\'s');
  ok(/\.wf-chip > \[hidden\]/.test(wcss) && /\.wf-badge\[hidden\]/.test(wcss), 'a hidden dot, value or badge of a chip is really hidden (its own display does not win)');
  {
    // The one place the 8 s wait is set (F28: sliced from where it is, so the check is not vacuous).
    const at = wjs.indexOf('v.startTimer = setTimeout');
    const around = at < 0 ? '' : wjs.slice(at, at + 400);
    ok(at > 0 && around.includes("'This widget did not start'") && !/setInterval|requestAnimationFrame/.test(around) && wjs.split('v.startTimer = setTimeout').length === 2, 'a widget that never says ready gets "did not start" once, from a single timeout, not a loop');
  }
  // Round 3 (6a integration).
  ok(has(wjs, "'Go to pane'", "'In a pane'", 'function syncInlines()', 'view.destroy(); view = null;', 'syncInlines();') && has(src, 'goToPane: (id) =>'), 'an inline card opened as a pane is its header only, "In a pane" and Go to pane, its frame removed; it draws again when the pane closes (Director, 19 Dec)');
  ok(/\.wf-card--inline\.wf-collapsed \.wf-head__meta \{ flex-shrink: 0; \}/.test(wcss), 'the placeholder\'s "In a pane" keeps its room; the title gives way');
  ok(has(wjs, 'function foldTabBar(', 'new ResizeObserver(function () { if (tabState.fold) tabState.fold(); })', "more.classList.add('is-fold')") && /\.wf-tab__more\.is-fold \{ display: inline-flex; \}/.test(wcss) && !/setInterval|requestAnimationFrame/.test(fnBodyOf(wjs, 'foldTabBar')), 'the Widgets tab\'s bar folds what does not fit into "…", on a resize only (Director, 19 Dec)');
  ok(has(wjs, 'function paintCellMeta(', 'class="wf-head__meta" hidden') && has(wjs, "if (window.CrundiNative && window.CrundiNative.format && f)", "case 'money':", "case 'duration':", "case 'clock':", "case 'bytes':", "f === 'ago'"), 'a pane\'s header shows the meta beside the title, in every format a widget may name (O9)');
  ok(has(wjs, "/^(ok|warn|bad|info|default|muted)$/.test(tone)") && /\.wf-chip__dot--info \{ background: var\(--t2\); \}/.test(wcss) && !/wf-chip__dot--info \{ background: var\(--accent\)/.test(wcss), 'a chip\'s dot takes the tone its data names, info the neutral --t2 (accent is focus only, F27), default and muted the plain dot');
  ok(has(fnBody('widgetHome'), "apiFetch('/api/widgets?project='") && has(fnBody('openWidgetLink'), 'if (!link.project) link.project = await widgetHome(link.id);'), '/?widget=<id> with no project (the compact chat page\'s) finds the project that has it, this one first');
}

// ─── Phase 6a fix round: what crundi-widgets.js does, not what its text says (F30) ───
// A small stand-in DOM (elements, classes, attributes, a selector of classes and ":scope >"), enough to run the
// widgets file and watch the chips, the inline card and the popover's steps.
{
  const vm = await import('node:vm');
  function miniDom() {
    const byId = (root, id) => { if (root.id === id) return root; for (const c of root.children) { const f = byId(c, id); if (f) return f; } return null; };
    const parse = (sel) => sel.trim().split(/\s+/).map((part) => {
      const m = { tag: '', cls: [], attrs: [] };
      part.replace(/\[([a-z-]+)(?:="([^"]*)")?\]/g, (a, n, v) => { m.attrs.push([n, v]); return ''; })
        .replace(/^([a-z0-9]+)/i, (a, t) => { m.tag = t.toUpperCase(); return ''; })
        .replace(/\.([\w-]+)/g, (a, c) => { m.cls.push(c); return ''; });
      return m;
    });
    const fits = (n, m) => (!m.tag || n.tagName === m.tag) && m.cls.every((c) => n.classList.contains(c)) && m.attrs.every(([a, v]) => (a in n.attrs) && (v === undefined || n.attrs[a] === v));
    const all = (root, sel) => {
      const out = [];
      sel.split(',').forEach((one) => {
        one = one.trim();
        const direct = one.startsWith(':scope >');
        const chain = parse(direct ? one.slice(8) : one);
        const walk = (n, depth) => n.children.forEach((c) => {
          const last = chain[chain.length - 1];
          if (fits(c, last) && (chain.length === 1 || (() => { let p = c.parentNode, i = chain.length - 2; while (p && p !== root.parentNode && i >= 0) { if (fits(p, chain[i])) i--; p = p.parentNode; } return i < 0; })()) && (!direct || depth === 0) && out.indexOf(c) < 0) out.push(c);
          if (!direct) walk(c, depth + 1);
        });
        walk(root, 0);
      });
      return out;
    };
    let doc;
    function make(tag) {
      const n = { tagName: String(tag).toUpperCase(), children: [], parentNode: null, attrs: {}, style: {}, dataset: {}, _cls: new Set(), _l: {}, hidden: false, id: '', textContentRaw: '', type: '', title: '', disabled: false };
      n.classList = {
        add: (...c) => c.forEach((x) => n._cls.add(x)), remove: (...c) => c.forEach((x) => n._cls.delete(x)), contains: (c) => n._cls.has(c),
        toggle: (c, on) => { const want = on === undefined ? !n._cls.has(c) : !!on; if (want) n._cls.add(c); else n._cls.delete(c); return want; },
      };
      Object.defineProperty(n, 'className', { get: () => [...n._cls].join(' '), set: (v) => { n._cls = new Set(String(v).split(/\s+/).filter(Boolean)); } });
      Object.defineProperty(n, 'innerHTML', { get: () => n._html || '', set: (v) => { n.children.forEach((c) => { c.parentNode = null; }); n.children = []; n._html = String(v); } });
      Object.defineProperty(n, 'textContent', { get: () => n._text != null ? n._text : n.children.map((c) => c.textContent).join(''), set: (v) => { n.children = []; n._text = String(v); } });
      Object.defineProperty(n, 'isConnected', { get: () => { let p = n; while (p.parentNode) p = p.parentNode; return p === doc; } });
      Object.defineProperty(n, 'offsetParent', { get: () => (n.isConnected && !n.hidden ? doc.body : null) });
      n.appendChild = (c) => { if (c.parentNode) c.remove(); c.parentNode = n; n.children.push(c); n._text = null; return c; };
      n.insertBefore = (c, ref) => { if (c.parentNode) c.remove(); c.parentNode = n; const i = ref ? n.children.indexOf(ref) : -1; if (i < 0) n.children.push(c); else n.children.splice(i, 0, c); return c; };
      n.remove = () => { if (n.parentNode) { const p = n.parentNode; p.children = p.children.filter((x) => x !== n); n.parentNode = null; } };
      n.setAttribute = (a, v) => { n.attrs[a] = String(v); if (a === 'id') n.id = String(v); };
      n.getAttribute = (a) => (a in n.attrs ? n.attrs[a] : null);
      n.hasAttribute = (a) => a in n.attrs; n.removeAttribute = (a) => { delete n.attrs[a]; };
      n.addEventListener = (t, f) => { (n._l[t] = n._l[t] || []).push(f); }; n.removeEventListener = () => {};
      n.click = (detail = 1) => (n._l.click || []).forEach((f) => f({ target: n, detail, stopPropagation() {}, preventDefault() {} }));
      n.querySelectorAll = (sel) => all(n, sel); n.querySelector = (sel) => all(n, sel)[0] || null;
      n.contains = (x) => { while (x) { if (x === n) return true; x = x.parentNode; } return false; };
      n.closest = (sel) => { let p = n; const m = parse(sel)[0]; while (p && p.tagName) { if (fits(p, m)) return p; p = p.parentNode; } return null; };
      n.focus = () => { doc.activeElement = n; }; n.blur = () => {};
      n.getBoundingClientRect = () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 });
      n.scrollIntoView = () => {};
      if (n.tagName === 'IFRAME') n.contentWindow = { postMessage() {} };
      return n;
    }
    doc = make('#document');
    doc.createElement = make; doc.createTextNode = (t) => { const x = make('#text'); x._text = String(t); return x; };
    doc.documentElement = doc.appendChild(make('html'));
    doc.head = doc.documentElement.appendChild(make('head'));
    doc.body = doc.documentElement.appendChild(make('body'));
    doc.getElementById = (id) => byId(doc, id);
    doc.activeElement = doc.body;
    doc.addEventListener = () => {}; doc.removeEventListener = () => {};
    return doc;
  }
  async function loadWidgets(list, data = {}, extra = {}) {
    const document = miniDom();
    const win = { document, console, Promise, JSON, Math, Date, Object, Array, String, Number, encodeURIComponent, isFinite,
      setTimeout: (f) => { f(); return 0; }, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
      getComputedStyle: () => ({ display: 'flex', overflowY: 'visible' }), matchMedia: () => ({ matches: false }), addEventListener() {}, location: { host: 'x' } };
    // The shared layers as the page has them, reduced to showing and hiding.
    win.CrundiDS = { ic: () => '', openPop: (t, box) => { box.hidden = false; }, closePop() {}, openSheet: (box) => { box.hidden = false; }, closeSheet() {}, openMenu() {}, closeMenu() {} };
    win.MutationObserver = class { observe() {} disconnect() {} };
    const kept = {};
    win.localStorage = { getItem: (k) => (k in kept ? kept[k] : null), setItem: (k, v) => { kept[k] = String(v); }, removeItem: (k) => { delete kept[k]; } };
    if (extra.native) win.CrundiNative = extra.native;
    win.window = win;
    vm.createContext(win);
    vm.runInContext(read('app/vendor/crundi-widgets.js'), win);
    const W = win.CrundiWidgets;
    const state = { list, asked: [] };
    const reply = (path, init) => {
      state.asked.push({ path, body: init && init.body ? JSON.parse(init.body) : null });
      if (path.startsWith('/api/widgets?')) return { ok: true, widgets: state.list };
      if (path.startsWith('/api/widgets/doc')) return extra.doc ? extra.doc(path) : { ok: true, html: '<p>x</p>', widget: {} };
      if (path.startsWith('/api/widgets/data')) return { ok: true, data };
      if (path.startsWith('/api/widgets/user')) return { ok: true };
      return { ok: true };
    };
    W.configure({ apiFetch: (path, init) => Promise.resolve({ json: () => Promise.resolve(reply(path, init)) }), liveChats: () => [], mediaUrl: (u) => u + '&token=T', ...(extra.cfg || {}) });
    await W.setProject('demo');
    return { W, win, document, state, kept, settle: () => new Promise((res) => setImmediate(res)) };
  }
  const frames = (root) => root.querySelectorAll('iframe');
  // The chip room: a chip with no room has no frame (D13), one that gets room has its face again.
  {
    const t = await loadWidgets([
      { id: 'a', title: 'Alpha', state: 'open', slot: 'chip', chipLive: true },
      { id: 'b', title: 'Beta', state: 'open', slot: 'chip', chipLive: true },
    ]);
    const host = t.document.body.appendChild(t.document.createElement('span'));
    t.W.setChipHost(host);
    await t.settle();
    const chips = host.querySelectorAll(':scope > .wf-chip');
    ok(chips.length === 2 && chips.every((c) => c.hidden) && frames(host).length === 0, 'before the shell says how many fit, no chip shows and none has a frame (D13)', chips.length + ' chips, ' + frames(host).length + ' frames');
    t.W.setChipRoom(2);
    ok(chips.every((c) => !c.hidden) && frames(host).length === 2, 'with room for both, each chip shows its face (one frame each)', frames(host).length + ' frames');
    t.W.setChipRoom(1);
    const rows = t.W.chipRows();
    ok(!chips[0].hidden && chips[1].hidden && frames(host).length === 1 && rows[1] && rows[1].shown === false, 'room for one: the second chip is folded and its frame removed, not hidden', frames(host).length + ' frames');
    // The popover's steps (F6): a chip opens its widget, ‹ goes to the list of the top-bar widgets, then All widgets.
    t.W.openChip('a');
    const box = t.document.body.querySelector('.wf-card--pop');
    const back = box && box.querySelector('.wf-head__tools').children.find((b) => b.getAttribute('aria-label') === 'All top bar widgets');
    ok(!!box && !!back && frames(box).length === 1, 'a chip opens its widget in the popover, with ‹ to the list in its header');
    if (back) back.click();
    const list = box && box.querySelector('.wf-pop__list');
    const names = list ? list.querySelectorAll('.ds-row__name').map((n) => n.textContent) : [];
    ok(!!list && frames(box).length === 0 && names.join(',') === 'Alpha,Beta,All widgets' && box.classList.contains('wf-pop--list'), 'the list step: each top-bar widget, then All widgets; the widget\'s frame is gone', names.join(','));
  }
  // The inline card: "Widget" until the list says its title (F57); opened as a pane, its header only at once (F20).
  {
    const t = await loadWidgets([]);
    const card = t.W.inlineNode('demo', 'shop', {});
    t.document.body.appendChild(card);
    ok(card.querySelector('.wf-head__t').textContent === 'Widget', 'an inline card shows "Widget" before the list arrives, never the raw id', card.querySelector('.wf-head__t').textContent);
    t.state.list = [{ id: 'shop', title: 'Shop board', state: 'open', slot: 'inline' }];
    await t.W.refresh();
    ok(card.querySelector('.wf-head__t').textContent === 'Shop board' && frames(card).length === 1, 'with the list, its title, and the widget drawn in it');
    const open = card.querySelector('.wf-head__tools').children.find((b) => b.getAttribute('aria-label') === 'Open as a pane');
    open.click();
    await t.settle(); await t.settle();
    ok(card.classList.contains('wf-collapsed') && frames(card).length === 0 && card.querySelector('.wf-head__meta').textContent === 'In a pane', 'Open as a pane: the card is its placeholder at once, "In a pane", its frame removed (the widget never runs twice)', frames(card).length + ' frames');
    t.state.list = [{ id: 'shop', title: 'Shop board', state: 'open', slot: 'inline' }];
    await t.W.refresh();
    ok(!card.classList.contains('wf-collapsed') && frames(card).length === 1, 'the pane closed: the card draws its widget again');
  }
  // ─── 6b's last round: the page hooks (docs/build/redesign-6.md 4.11, D9) ───
  // A stand-in renderer that writes down what the host gives it and asks of it.
  const stubNative = () => {
    const N = { mounts: [] };
    N.mount = (host, o) => {
      const m = { host, o, el: null, data: [], store: [], ctx: [], destroyed: false };
      N.mounts.push(m);
      return m;
    };
    N.format = (v) => String(v);
    return N;
  };
  const nativeDoc = (path) => ({ ok: true, kind: 'native', html: '<p>needs a newer Crundi</p>', widget: { title: 'Native' },
    view: { type: 'text', text: '{src.s}' }, chipView: /chip=1/.test(path) ? [{ type: 'text', text: '{src.s}' }] : [], when: [], state: { tab: 1 }, storeDefaults: { n: 0 }, voice: false });
  {
    const N = stubNative();
    const t = await loadWidgets([{ id: 'nv', title: 'Native', state: 'open', slot: 'inline', kind: 'native' }], { s: { value: 7 }, bad: { value: null, error: 'it failed' } }, { native: N, doc: nativeDoc });
    // The stub returns no element of its own: give each mount one, as the renderer does (its div.wv-root in host).
    const real = N.mount;
    N.mount = (host, o) => { const m = real(host, o); m.el = t.document.createElement('div'); m.el.className = 'wv-root'; host.appendChild(m.el);
      return { el: m.el, data: (n, v, e) => m.data.push([n, v, e]), store: (x) => m.store.push(x), context: (c) => m.ctx.push(c), destroy: () => { m.destroyed = true; m.el.remove(); } }; };
    const card = t.W.inlineNode('demo', 'nv', {});
    t.document.body.appendChild(card);
    await t.settle(); await t.settle(); await t.settle();
    const m = N.mounts[0];
    ok(!!m && frames(card).length === 0 && m.host.classList.contains('wf-view') && card.querySelector('.wv-root') === m.el, 'a native widget is drawn by CrundiNative in the same slot frame, its root in the view (after the alert lines), with no iframe', (m ? 'mounted' : 'not mounted') + ', ' + frames(card).length + ' frames');
    ok(!!m && m.o.chip === false && m.o.context.frame === 'inline' && m.o.data.s === 7 && m.o.errors.bad === 'it failed' && m.o.storeDefaults.n === 0 && m.o.state.tab === 1 && m.o.view.type === 'text',
      'it is fed the doc (view, state, store defaults) and the first data, values and errors apart, in its frame (inline)', m ? JSON.stringify(m.o.context) : '');
    if (m) {
      ok(m.o.fileUrl('files/a b.png') === '/api/widgets/file?project=demo&id=nv&path=files%2Fa%20b.png&token=T' && /&download=1&token=T$/.test(m.o.fileUrl('x', { download: true })), 'a file\'s address is /api/widgets/file, signed in as the page\'s media are (a picture or a player fetches it itself)');
      await m.o.call('store.set', { key: 'n', value: 2 });
      const call = t.state.asked.find((a) => a.path === '/api/widgets/call');
      ok(!!call && call.body.op === 'store.set' && call.body.id === 'nv' && call.body.args.value === 2, 'its actions and saves go to /api/widgets/call with the widget\'s project and id');
      let opened = '';
      t.win.open = (u) => { opened = u; };
      m.o.openLink('javascript:alert(1)'); m.o.openLink('https://example.com/');
      ok(opened === 'https://example.com/', 'it opens http and https links only');
      t.W.handleEvent({ kind: 'data', project: 'demo', id: 'nv', source: 's' });
      await t.settle(); await t.settle();
      ok(m.data.some((d) => d[0] === 's' && d[1] === 7), 'new data reaches the view through its data(), not a reload', JSON.stringify(m.data));
      t.W.handleEvent({ kind: 'store', project: 'demo', id: 'nv' });
      await t.settle(); await t.settle();
      ok(m.store.length === 1, 'a save from any copy hands the view the store');
      t.W.toggleMute('nv');
      ok(t.kept['crundi_widget_muted:demo/nv'] === '1' && m.ctx.some((c) => c.muted === true), '"Mute sounds" is kept on this device and tells the view at once');
      t.W.toggleMute('nv');
      ok(!('crundi_widget_muted:demo/nv' in t.kept) && m.ctx.some((c) => c.muted === false), '...and again unmutes it');
      t.W.handleEvent({ kind: 'doc', project: 'demo', id: 'nv' });
      await t.settle(); await t.settle(); await t.settle();
      ok(m.destroyed && N.mounts.length === 2 && !N.mounts[1].destroyed && card.querySelectorAll('.wv-root').length === 1, 'Claude\'s save draws it again: the old view is destroyed first');
    }
  }
  {
    // A chip's face and its popover: the renderer's chip and pop frames.
    const N = stubNative();
    const t = await loadWidgets([{ id: 'nc', title: 'Native chip', state: 'open', slot: 'chip', chipLive: true, kind: 'native' }], { s: { value: 3 } }, { native: N, doc: nativeDoc });
    N.mount = ((real) => (host, o) => { const m = real(host, o); m.el = t.document.createElement('div'); host.appendChild(m.el); return { el: m.el, data() {}, store() {}, context() {}, destroy() { m.el.remove(); } }; })(N.mount);
    const host = t.document.body.appendChild(t.document.createElement('span'));
    t.W.setChipHost(host);
    t.W.setChipRoom(1);
    await t.settle(); await t.settle(); await t.settle();
    const face = N.mounts[0];
    ok(!!face && face.o.chip === true && face.o.context.frame === 'chip' && face.o.chipView.length === 1 && frames(host).length === 0, 'a native chip\'s face is its chipView, drawn on one line in the chip (frame chip), no iframe');
    t.W.openChip('nc');
    await t.settle(); await t.settle(); await t.settle();
    const popm = N.mounts[1];
    ok(!!popm && popm.o.chip === false && popm.o.context.frame === 'pop', 'its popover draws the whole view (frame pop)');
  }
  {
    // A complex widget, a page without the renderer, and the phone app's old bridge of the same name: all the frame.
    const N = stubNative();
    const a = await loadWidgets([], {}, { native: N, doc: () => ({ ok: true, kind: 'complex', html: '<p>x</p>', widget: {} }) });
    const c1 = a.W.inlineNode('demo', 'cx', {}); a.document.body.appendChild(c1); await a.settle(); await a.settle();
    const b = await loadWidgets([], {}, { doc: nativeDoc });
    const c2 = b.W.inlineNode('demo', 'nv', {}); b.document.body.appendChild(c2); await b.settle(); await b.settle();
    const c = await loadWidgets([], {}, { native: { can: () => 'bubble', close() {} }, doc: nativeDoc });
    const c3 = c.W.inlineNode('demo', 'nv', {}); c.document.body.appendChild(c3); await c.settle(); await c.settle();
    ok(N.mounts.length === 0 && frames(c1).length === 1, 'a complex widget stays in its sandboxed frame, as before');
    ok(frames(c2).length === 1 && frames(c3).length === 1, 'without the renderer (a page loaded before 6b) or beside the phone app\'s old CrundiNative bridge, a native widget\'s doc html shows in the frame, as an older client');
  }
  {
    // A view the lint refused: its first problem, in the body; no mount.
    const N = stubNative();
    const t = await loadWidgets([], {}, { native: N, doc: () => ({ ok: true, kind: 'native', html: '', widget: {}, view: null, error: 'view.children[0]: "chart" needs series.' }) });
    const card = t.W.inlineNode('demo', 'nb', {}); t.document.body.appendChild(card); await t.settle(); await t.settle();
    const al = card.querySelector('.wf-alert');
    ok(N.mounts.length === 0 && frames(card).length === 0 && !!al && /could not be drawn: view\.children\[0\]: "chart" needs series$/.test(al.textContent), 'a native view the lint refused shows its first problem in the body, the frame kept', al ? al.textContent : 'no alert');
  }
}

// ─── 6b's last round: the hooks on the pages (docs/build/redesign-6.md 6.1, PB1) ───
{
  const ds = read('src/design-system.js');
  const chatPage = read('src/chat-page.js');
  const sp = read('src/style-page.js');
  const wcss = read('src/design-system/widgets.css');
  const wjs = read('app/vendor/crundi-widgets.js');
  ok(/export const WIDGET_NATIVE_CSS = readFileSync\(join\(here, 'design-system', 'widget-native\.css'\)/.test(ds) && ds.indexOf('WIDGET_NATIVE_CSS') > ds.indexOf('export const WIDGETS_CSS'), 'design-system.js exports WIDGET_NATIVE_CSS (widget-native.css) after WIDGETS_CSS');
  ok(src.includes('${WIDGETS_CSS}\n${WIDGET_NATIVE_CSS}\n') && chatPage.includes('${widgetsCss}\n${WIDGET_NATIVE_CSS}\n'), 'the workbench and the compact chat page carry the native CSS right after the frames\'');
  // The line right after the one that loads crundi-widgets.js (its \n normalised by read()).
  const tagAt = (t, a, b) => { const i = t.indexOf(a), nl = i < 0 ? -1 : t.indexOf('\n', i); return nl > 0 && t.slice(nl + 1, t.indexOf('\n', nl + 1)).trim() === b; };
  ok(tagAt(src, "crundi-widgets.js?v=${vendorTag('crundi-widgets.js')}", "<script src=\"/vendor/crundi-native-widgets.js?v=${vendorTag('crundi-native-widgets.js')}\"><\\/script>")
    && tagAt(chatPage, "crundi-widgets.js?v=${esc(tag('crundi-widgets.js'))}", "<script src=\"/vendor/crundi-native-widgets.js?v=${esc(tag('crundi-native-widgets.js'))}\"></script>"), 'both pages load the renderer right after crundi-widgets.js');
  ok(/if \(appBridge\(\) \|\| navigator\.userAgent\.indexOf\('CrundiAndroid\/'\) >= 0\) \{ showPairAgain\(\); return; \}/.test(src) && !/if \(window\.CrundiNative \|\|/.test(src)
    && src.includes("function appBridge() { const b = window.CrundiApp || window.CrundiNative; return b && typeof b.mount !== 'function' ? b : null; }"),
    'the renderer (window.CrundiNative, with mount) is not taken for the phone app\'s old page bridge: a browser\'s sign-in is not "pair this phone"');
  ok(has(sp, "import { nativeWidgetsSection, NATIVE_STYLE_CSS } from './style-native-widgets.js';", '${nativeWidgetsSection({ tag, inert: true })}', "['native-widgets', 'Native widgets']", '${WIDGET_NATIVE_CSS}', "crundi-icons.js?v=") && sp.indexOf('${nativeWidgetsSection({ tag, inert: true })}') > sp.indexOf('id="widgets"'), '/dev/style shows the native section after Widgets, with its CSS and the icon set it draws from');
  ok(read('scripts/check-syntax.mjs').includes("join(root, 'app', 'vendor', 'crundi-native-widgets.js'),"), 'npm run check parses the renderer');
  ok(cssRule(wcss, '.wf-card > .wf-body > .wf-view > .wv-root', 'padding: 0 var(--s-3) var(--s-3)') && cssRule(wcss, '.wf-sheet > .wf-body > .wf-view > .wv-root', 'padding: 0 var(--s-3) var(--s-3)') && cssRule(wcss, '.wf-cell > .wf-view > .wv-root', 'padding: var(--s-3)') && cssRule(wcss, '.wf-tab__stage > .wf-view > .wv-root', 'padding: var(--s-4)')
    && cssRule(wcss, '.wf-view > .wv-root', 'overflow-y: auto') && cssRule(wcss, '.wf-view > .wv-root', 'overflow-x: hidden') && cssRule(wcss, '.wf-chip__face .wf-view > .wv-root', 'pointer-events: none'), 'a native root sits as widget_render draws it: 0 12 12 in a card and the phone\'s sheet, 12 in a pane, 16 on the tab, the body\'s one scroll, never sideways; a chip\'s face lets the press through');
  ok(has(fnBodyOf(wjs, 'createView'), "if (d.kind === 'native' && nativeOn()) { v.mountNative(d, mine); return; }", 'v.nroot.style.maxHeight', 'v.dropNative();') && !/setInterval|requestAnimationFrame/.test(fnBodyOf(wjs, 'createView')),
    'createView draws a native doc with CrundiNative and caps it as the frame (no timer, no loop)');
  ok(has(src, "case 'widget-mute':") && has(wjs, "title: 'Mute sounds'", "act: 'widget-mute'", 'function muteRows('), 'a native widget\'s "…" has Mute sounds on every frame (the pane\'s by the page\'s widget-mute)');
}

console.log('\n' + (failed ? failed + ' of ' + (passed + failed) + ' shell checks failed.' : 'All ' + passed + ' shell checks passed.'));
process.exit(failed ? 1 : 0);
