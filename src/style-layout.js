// The layout preview: /dev/style/layout, on a dev Crundi only (src/style-page.js).
//
// The mockup's default state (mockups/workbench-alt-controls.html: top bar,
// project rail, tabs, and the Kanban, Factory, chat and parked-chat panels;
// the phone shell under 640) rebuilt as static HTML on the real foundations:
// the page's own token block, Geist served by Crundi, and the shared ds-
// components. Where docs/design-system.md says something else than the mockup,
// the document wins.
//
// Everything that is not a shared component is page-local markup with the
// prefix dsp- and stays in this file: the shell, the panel frames, messages,
// tool rows, the diff, the gauge, the usage meters, the question card, the
// "what it waits on" line and the terminal panel. Those are later phases
// (2, 3, 4); nothing here is reused by them as it stands.
//
// States, by the address's hash, without script (a :target rule each):
//   (none)      the mockup's default: the third panel is a working chat
//   #waiting    that chat waits for an answer: the question card and the line above the composer
//   #terminal   a terminal panel with its own input takes the Factory panel's place:
//               field, attach and Send on the desktop; the phone adds the key tools
//   #terminal,ring   on the phone, the hold ring open over that terminal
//   #wide       three panels instead of four (the Factory panel is put away), so at 1920 a chat
//               panel is over 520 wide: the full composer bar and a header with its kind
//   #sheet      on the phone, the chat panel's sheet ("…") open: the context meter's home there
//   #model      on the phone, the model sheet open over the chat: what the model pill opens there
//   #agents     on the desktop, the chat's Agents list open under its header button (on the phone the
//               two lists are rows of the panel's sheet, #sheet)
//   #factory    a factory is running: the Factory panel as the approved spec draws it in the workbench
//               (mockups/factory-redesign.html, #bench), three panels on the desktop so it has the spec's room
//
// The Factory panel follows mockups/factory-redesign.html, the approved spec for the Factory screens, not the
// workbench mockup: running (#factory) it is the spec's workbench panel; idle, which the spec does not draw, it
// keeps its content (docs/design-system.md, Kanban, Factory) in the spec's look. The Factory screens themselves
// are phase 7.
//
// No script in the page, no menu entry anywhere, no existing screen touched.

import { headSvg } from './brand.js';
import { esc, icon, EXTRA_ICONS } from './style-page.js';

// A project's own picture, as src/project-icon.js would find one in its folder.
// Stand-ins drawn here: two flat app icons, so the rail shows the mix the
// document asks for (the owner's or the folder's picture, else two letters).
const dataSvg = (svg) => 'data:image/svg+xml,' + encodeURIComponent(svg);
const PICTURES = {
  atlas: dataSvg('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36"><rect width="36" height="36" fill="#22324f"/><circle cx="18" cy="18" r="9" fill="none" stroke="#e7e8eb" stroke-width="1.8"/><path d="M9 18h18M18 9c-4.5 5-4.5 13 0 18M18 9c4.5 5 4.5 13 0 18" fill="none" stroke="#e7e8eb" stroke-width="1.8"/></svg>'),
  dhivo: dataSvg('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36"><rect width="36" height="36" fill="#0f6e66"/><circle cx="16" cy="21" r="6" fill="none" stroke="#f3f4f6" stroke-width="3.2"/><path d="M22 8v19" fill="none" stroke="#f3f4f6" stroke-width="3.2" stroke-linecap="round"/></svg>'),
};

/**
 * A usage meter's track: one segment per day (week) or per hour (5 hours).
 * The fill up to the pace point is neutral, only the stretch ahead of pace is
 * coloured, and a tick stands at the share of the window already gone.
 * @returns {{track:string, over:string}} the track's markup and the over-pace colour ('' when not ahead)
 */
function meterTrack(n, use, pace) {
  const gap = use - pace;
  const t = Math.max(0, Math.min(1, gap / 25));
  // From amber just ahead of pace to --bad at 25 points ahead.
  const over = gap > 0 ? 'rgb(' + [245 + (208 - 245) * t, 158 + (115 - 158) * t, 11 + (108 - 11) * t].map(Math.round).join(',') + ')' : '';
  let h = '';
  for (let i = 0; i < n; i++) {
    const lo = i * 100 / n, hi = (i + 1) * 100 / n;
    const w = (v) => Math.max(0, Math.min(100, (v - lo) / (hi - lo) * 100));
    const u = w(Math.min(use, pace)), o = gap > 0 ? w(use) : 0;
    h += '<span class="dsp-sg">' + (o > u ? '<i style="width:' + o.toFixed(1) + '%;background:' + over + '"></i>' : '') + '<i class="dsp-sg__u" style="width:' + u.toFixed(1) + '%"></i></span>';
  }
  // The tick sits inside its own segment: whole segments and gaps before it, plus the share within.
  const si = Math.min(n - 1, Math.floor(pace * n / 100)), within = pace * n / 100 - si;
  h += '<b class="dsp-pace" style="left:calc((100% - ' + (n - 1) * 2 + 'px) / ' + n + ' * ' + (si + within).toFixed(3) + ' + ' + si * 2 + 'px)"></b>';
  return { track: '<span class="dsp-ptrack" data-n="' + n + '">' + h + '</span>', over };
}

/** The token gauge's 40 cells over a model's window: filled to k thousand, the cells past 100k in the warning colour, a tick at 100k. */
function gaugeCells(k, windowK) {
  const n = 40, per = windowK / n, lineAt = Math.round(100 / per);
  let h = '';
  for (let i = 0; i < n; i++) {
    const lo = i * per;
    const cls = [lo < k ? (lo >= 100 ? 'is-warn' : 'is-full') : '', i === lineAt ? 'is-line' : ''].filter(Boolean).join(' ');
    h += '<i' + (cls ? ' class="' + cls + '"' : '') + '></i>';
  }
  return h;
}

/**
 * @param {{ rootCss: string, dsCss: string, icons: Record<string,string>, version?: string }} o
 *   rootCss is the main page's first token block, dsCss the design system's
 *   stylesheet, icons the page's ICON_PATHS.
 */
// Factory icons the page's ICON_PATHS does not have yet, as the approved spec draws them ("factory additions,
// drawn to the same grid and stroke": 24 grid, round caps and joins, no fill). Phase 7 adds them to ICON_PATHS;
// a name the set gains wins over the drawing here.
const FACTORY_ICONS = {
  crown: '<path d="M4 18h16M5 15 3.5 7l5 3.5L12 5l3.5 5.5 5-3.5L19 15z"/>',
  branch: '<path d="M12 4v5M12 9c0 4-6 3-6 8M12 9c0 4 6 3 6 8"/><circle cx="12" cy="4" r="1.5"/><circle cx="6" cy="19" r="1.5"/><circle cx="18" cy="19" r="1.5"/>',
  flask: '<path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3M7.5 15h9"/>',
  minimize: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
};

export function getLayoutPreviewHtml({ rootCss, dsCss, icons, version = '' }) {
  const set = { ...EXTRA_ICONS, ...FACTORY_ICONS, ...(icons || {}) };
  const I = (name, cls = '') => icon(set, name, cls);
  const ib = (name, label, extra = '') => '<button type="button" class="ds-ib' + (extra ? ' ' + extra : '') + '" title="' + esc(label) + '" aria-label="' + esc(label) + '">' + I(name) + '</button>';
  const tab = (name, label, on = false) => '<button type="button" class="ds-tab" role="tab" aria-selected="' + (on ? 'true' : 'false') + '"' + (on ? '' : ' tabindex="-1"') + '>' + I(name) + esc(label) + '</button>';
  const kbd = (t) => '<kbd class="ds-kbd">' + esc(t) + '</kbd>';
  const key = (t, label = '') => '<button type="button" class="ds-kbd"' + (label ? ' title="' + esc(label) + '" aria-label="' + esc(label) + '"' : '') + '>' + esc(t) + '</button>';
  // An arrow key: the set's one arrow (arrow-up), turned to its side. No text glyph, so no second drawing of an arrow.
  const arrow = (dir) => I('arrow-up', 'dsp-arw dsp-arw--' + dir);
  const arrowKey = (dir, label) => '<button type="button" class="ds-kbd" title="' + label + '" aria-label="' + label + '">' + arrow(dir) + '</button>';

  const five = meterTrack(5, 3, 16);
  const week = meterTrack(7, 70, 51);

  const railProject = (name, letters, { on = false, dot = '', picture = '', mark = false } = {}) =>
    '<button type="button" class="dsp-rp' + (on ? ' is-on' : '') + (picture || mark ? ' dsp-rp--img' : '') + '" title="' + esc(name) + '" aria-label="' + esc(name) + '"' + (on ? ' aria-current="true"' : '') + '>'
    + (mark ? headSvg('dspr') : picture ? '<img src="' + picture + '" alt="" width="36" height="36">' : esc(letters))
    + (dot ? '<span class="ds-dot ds-dot--rail ds-dot--' + dot + ' dsp-rp__st" role="img" aria-label="' + (dot === 'ok' ? 'Running' : 'Waiting') + '"></span>' : '')
    + '</button>';

  // A row of the phone sheet. on: true or false makes the row a switch (the row is the control, the switch is drawn).
  const sheetRow = (name, label, right = '', on = null) =>
    '<button type="button" class="ds-sheet__row"' + (on === null ? '' : ' role="switch" aria-checked="' + (on ? 'true' : 'false') + '"') + '>' + (name === 'Aa' ? '<span class="dsp-aa" aria-hidden="true">Aa</span>' : I(name)) + '<span>' + esc(label) + '</span>'
    + (on === null ? right : '<span class="ds-switch" aria-hidden="true"><span class="ds-switch__knob"></span></span>') + '</button>';

  // A row of the Agents or the Background commands list, as today's is, in two lines: its name over what today's
  // row says under it (its type and its current step, or how it ended and its tokens), its running time in mono and
  // a chevron (the row opens the transcript or the output), then Dismiss. The status has a slot of its own, 12 wide,
  // so every name starts on one line. One dot, three meanings, the same everywhere in the proposal: the live green dot
  // while it runs (as a working chat's), the --t3 dot when it has finished, the --bad dot when it failed. The row is a plain container:
  // the part that opens is one button and Dismiss is another beside it, never a button inside a button.
  const agentRow = (name, sub, time, ended = '') =>
    '<div class="dsp-ar"><span class="dsp-ar__st">'
    + (ended ? '<span class="ds-dot ds-dot--' + ended + '" role="img" aria-label="' + (ended === 'idle' ? 'Finished' : 'Failed') + '"></span>' : '<span class="ds-dot ds-dot--ok is-live" role="img" aria-label="Running"></span>')
    + '</span><button type="button" class="dsp-ar__open" title="Open its transcript"><span class="dsp-ar__tx"><span class="dsp-ar__n">' + esc(name) + '</span><span class="dsp-ar__s">' + esc(sub) + '</span></span>'
    + '<span class="dsp-ar__t ds-mono">' + esc(time) + '</span>' + I('chevron-right') + '</button>'
    + '<button type="button" class="ds-ib ds-ib--row" title="Dismiss" aria-label="Dismiss ' + esc(name) + '">' + I('x') + '</button></div>';

  // The context meter's bar: the chat's 136.0k across its model's 1M window (13.6%), and a tick at the point
  // where auto-compact happens, here a window of 400k (40%), drawn as the token gauge draws its tick.
  const ctxBar = '<span class="dsp-bar"><i style="width:13.6%"></i><b style="left:40%"></b></span>';

  // A row of the model sheet: a model with its one-line description, ticked when it is the current one.
  const modelRow = (name, desc, on = false) =>
    '<button type="button" class="ds-sheet__row dsp-mr" role="radio" aria-checked="' + (on ? 'true' : 'false') + '">' + I('check')
    + '<span class="dsp-mr__b"><span>' + esc(name) + '</span><span class="ds-t-desc">' + esc(desc) + '</span></span></button>';

  // ─── The Factory panel (mockups/factory-redesign.html) ───
  const ibRow = (name, label) => '<button type="button" class="ds-ib ds-ib--row" title="' + esc(label) + '" aria-label="' + esc(label) + '">' + I(name) + '</button>';
  const mono = (t) => '<span class="ds-mono">' + esc(t) + '</span>';
  // The spec's states: the live green dot while it runs, amber while it waits for the owner, a tick when it is
  // back and read, the hollow dot for what has not started.
  const fLive = '<span class="ds-dot ds-dot--ok is-live" role="img" aria-label="Running"></span>';
  const fWait = '<span class="ds-dot ds-dot--warn" role="img" aria-label="Waiting for you"></span>';
  const fLater = '<span class="ds-dot ds-dot--parked" role="img" aria-label="Not started"></span>';
  const fDone = '<span class="dsp-tnode__ok" role="img" aria-label="Done">' + I('check') + '</span>';
  const fKind = (html) => ' <span class="dsp-tnode__k">' + html + '</span>';
  /**
   * A row of the tree of departments and branches: a toggle column 20 wide, the name (its icon, then what kind of
   * row it is in --t3) over one line of what it is doing, and its state at the right. A row with rows under it is
   * one button (it opens and closes them); the others are plain rows.
   * @param {0|1|2} lvl  how deep: 16 of indent and one guide line a level
   * @param {string} cls  dir (the Director), dept (a department), mgr (its manager), frame (inside an open department), idle (not started)
   * @param {''|'open'|'shut'} tog
   */
  const treeRow = (lvl, cls, tog, iconName, name, sub, right, warn = false) => {
    const tag = tog ? 'button type="button" aria-expanded="' + (tog === 'open' ? 'true' : 'false') + '"' : 'div';
    return '<' + tag + ' class="dsp-tnode dsp-tnode--l' + lvl + cls.split(' ').filter(Boolean).map((c) => c === 'idle' ? ' is-idle' : ' dsp-tnode--' + c).join('') + '">'
      + '<span class="dsp-tnode__tg">' + (tog ? I(tog === 'open' ? 'chevron-down' : 'chevron-right') : '') + '</span>'
      + '<span class="dsp-tnode__tx"><span class="dsp-tnode__nm">' + I(iconName) + '<span>' + name + '</span></span><span class="dsp-tnode__sb' + (warn ? ' is-warn' : '') + '">' + sub + '</span></span>'
      + '<span class="dsp-tnode__rt">' + right + '</span></' + (tog ? 'button' : 'div') + '>';
  };
  const factoryTree = '<div class="dsp-tree" role="group" aria-label="Departments and branches">'
    + treeRow(0, 'dir', 'open', 'crown', 'Director', 'Reading Design system&#39;s Finish', fLive + mono('0:38'))
    + treeRow(1, '', '', 'branch', 'Spec', 'Back 20:31, read', fDone)
    + treeRow(1, '', '', 'branch', 'Owner', 'Ask me waits for your answer', fWait + '<span class="ds-mono is-warn">18:05</span>', true)
    + treeRow(1, 'dept', 'shut', 'crown', 'Design system', 'Finished 21:02, merged', fDone)
    + treeRow(1, 'dept', 'open', 'crown', 'Web shell', '2 of 3 out, 1 to read', fLive)
    + treeRow(2, 'mgr frame', '', 'crown', 'Web lead' + fKind('manager'), 'Mid-turn; Tokens back is queued', fLive + mono('1:06'))
    + treeRow(2, 'frame', '', 'branch', 'Shell' + fKind('round ' + mono('2') + ' of ' + mono('3')), 'Web reviewer, reviewing', fLive + mono('4:12'))
    + treeRow(2, 'frame', '', 'branch', 'Panels' + fKind('round ' + mono('1')), 'Panel dev waits for a permission', fWait + '<span class="ds-mono is-warn">12:40</span>', true)
    + treeRow(2, 'frame', '', 'branch', 'Tokens' + fKind('back'), 'Queued for Web lead', '<span class="dsp-tnode__u" aria-hidden="true"></span>Unread')
    + treeRow(2, 'idle', '', 'flask', 'After Finish: Web tester', 'Then Approved?, a no sends a new round', '<span class="dsp-lim" title="At most 2 rounds">max 2</span>')
    + treeRow(1, 'dept idle', 'shut', 'crown', 'UAT', 'Reviews phase 1 after Web shell', fLater)
    + treeRow(1, 'dept idle', 'shut', 'crown', 'Web chat', 'Phase 2', fLater)
    + treeRow(1, 'dept idle', 'shut', 'crown', 'Android', 'Phase 2', fLater)
    + treeRow(1, 'dept idle', 'shut', 'crown', 'Native client', 'Phase 3', fLater)
    + '</div>';
  // "Waiting for you": what the run needs from the owner, the first thing in the panel. A permission is answered
  // in place; a question opens the Director's chat, where its card is.
  const factoryWait = '<section class="ds-card dsp-fw" aria-label="Waiting for you">'
    + '<div class="dsp-fw__h"><span class="ds-dot ds-dot--warn" aria-hidden="true"></span>Waiting for you <span class="ds-mono dsp-fw__n">2</span></div>'
    + '<div class="dsp-fw__it">' + I('shield') + '<span class="dsp-fw__tx"><b>Allow ' + mono('pnpm build') + '</b><span>Panel dev, Web shell</span></span><button type="button" class="ds-btn ds-btn--sm">Allow once</button></div>'
    + '<button type="button" class="dsp-fw__it" title="Open the Director&#39;s chat">' + I('help-circle') + '<span class="dsp-fw__tx"><b>Which goes first in phase 2?</b><span>Ask me, Owner branch. Answer in the Director&#39;s chat.</span></span>' + I('chevron-right', 'dsp-fw__go') + '</button>'
    + '</section>';
  // A run or a trigger in the idle panel: the spec's list row (#list), two lines and a right column.
  const factoryRow = (lead, name, id, sub, right, cls = '') =>
    '<button type="button" class="dsp-fr">' + lead + '<span class="dsp-fr__tx"><span class="dsp-fr__nm"><b>' + name + '</b>' + (id ? mono(id) : '') + '</span><span class="dsp-fr__sb' + (cls ? ' ' + cls : '') + '">' + sub + '</span></span><span class="dsp-fr__rt">' + right + '</span></button>';
  const runDot = (kind, label) => '<span class="ds-dot ds-dot--' + kind + '" role="img" aria-label="' + label + '"></span>';

  const panelTools = (extra = '') => '<div class="dsp-tools">' + extra + ib('pin', 'Pin to the workbench') + ib('x', 'Close') + '</div>';

  // ─── The hold ring (phones): today's eight keys round the finger, RADIAL_SLOTS in src/webapp-html.js ───
  // Arrows on the four sides, Esc, Tab, Ctrl C and Enter on the diagonals, 80 px out. Shown with the
  // finger over the up arrow: release there sends it, release in the middle cancels.
  const RING = [
    { arrow: 'up', ang: -90, under: true }, { arrow: 'down', ang: 90 },
    { arrow: 'left', ang: 180 }, { arrow: 'right', ang: 0 },
    { t: 'Esc', ang: -135 }, { t: 'Tab', ang: -45 }, { t: 'Ctrl C', ang: 135 }, { t: 'Enter', ang: 45 },
  ];
  const ring = '<div class="dsp-ring" role="img" aria-label="Hold ring: arrows, Esc, Tab, Ctrl C, Enter"><span class="dsp-ring__mid"></span>'
    + RING.map((k) => {
      const a = k.ang * Math.PI / 180;
      return '<span class="dsp-ring__slot' + (k.under ? ' is-under' : '') + '" style="left:' + Math.round(80 * Math.cos(a)) + 'px;top:' + Math.round(80 * Math.sin(a)) + 'px">' + (k.arrow ? arrow(k.arrow) : esc(k.t)) + '</span>';
    }).join('') + '</div>';

  // ─── The chat's transcript, shared by the working and the waiting state ───
  const transcriptHead = `
            <div class="dsp-day ds-t-small">Today</div>
            <div class="dsp-me">Can the long title survive a restart too? The chooser keeps showing the short one after Crundi comes back.</div>
            <div class="dsp-ai"><p>Yes. Crundi only saves the short title with each chat today, so the long one is lost on restart. I'll store both and read the long one back when the chooser opens.</p></div>
            <div class="dsp-run">
              <div class="dsp-trow">${I('search')}<span class="dsp-tn">Search</span><span class="dsp-ta ds-mono">saveTitle</span><span class="dsp-tr ds-mono">4 files</span></div>
              <div class="dsp-trow">${I('file-text')}<span class="dsp-tn">Read</span><span class="dsp-ta ds-mono">src/sessions/titles.js</span><span class="dsp-tr ds-mono">212 lines</span></div>
              <div class="dsp-trow">${I('pencil')}<span class="dsp-tn">Edit</span><span class="dsp-ta ds-mono">src/sessions/titles.js</span><span class="dsp-tr ds-mono"><span class="dsp-add">+18</span> <span class="dsp-del">−4</span></span></div>
            </div>
            <div class="dsp-diff ds-mono">
              <div class="dsp-dh">src/sessions/titles.js</div>
              <div class="dsp-dl"><span class="dsp-ln">88</span>  function saveTitle(id, t) {</div>
              <div class="dsp-dl is-del"><span class="dsp-ln">89</span>-   store.set(id, { title: t.short });</div>
              <div class="dsp-dl is-add"><span class="dsp-ln">89</span>+   store.set(id, { title: t.short, long: t.long || null });</div>
              <div class="dsp-dl"><span class="dsp-ln">90</span>  }</div>
            </div>`;

  const composerBar = (working) => `
              <div class="ds-composer__bar">
                ${ib('paperclip', 'Attach')}
                <button type="button" class="ds-pill ds-pill--select" aria-haspopup="menu" aria-expanded="false" title="Permission mode" aria-label="Permission mode: Manual">${I('shield')}<span class="dsp-pl">Manual</span><span class="dsp-ps">Ask</span>${I('chevron-down', 'ds-pill__chev')}</button>
                <button type="button" class="ds-pill ds-pill--select dsp-mp" aria-haspopup="menu" aria-expanded="false" title="Model" aria-label="Model: Opus 5.5"><span class="dsp-mn">Opus<span class="dsp-pv"> 5.5</span></span>${I('chevron-down', 'ds-pill__chev')}</button>
                <span class="dsp-ctx ds-mono" title="Context: 136.0k of 1M, auto-compact at 400k">${ctxBar}136.0k</span>
                <span class="dsp-sp"></span>
                <button type="button" class="dsp-keys" title="Click to switch to Ctrl+Enter">${kbd('Enter')}sends</button>
                ${ib('mic', 'Voice input')}
                ${working ? ib('stop', 'Stop') : ''}
                <span class="ds-split">
                  <button type="button" class="ds-split__main" title="Send" aria-label="Send">${I('arrow-up')}</button>
                  <button type="button" class="ds-split__more" aria-haspopup="menu" aria-expanded="false" title="Send later" aria-label="Send later">${I('chevron-down')}</button>
                </span>
              </div>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#0e0f11">
<meta name="robots" content="noindex">
<title>Crundi layout preview</title>
<link rel="icon" href="/assets/icon_32x32.png">
<style>
${rootCss}
${dsCss}
/* ─── The page's own layout: dsp- classes, used nowhere else ─── */
*, *::before, *::after { box-sizing: border-box; }
html, body { height: 100%; margin: 0; }
.dsp-lay { background: var(--bg0); overflow: hidden; }
.dsp-state { position: fixed; top: 0; left: 0; width: 0; height: 0; }
.dsp-app { display: grid; grid-template-columns: 56px minmax(0, 1fr); grid-template-rows: 44px minmax(0, 1fr); height: 100vh; height: 100dvh; }
.dsp-sp { flex: 1; }
.dsp-plain { margin: 0; padding: 0; border: 0; background: none; color: inherit; font: inherit; cursor: pointer; -webkit-appearance: none; appearance: none; }
.dsp-plain:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

/* top bar */
.dsp-top { grid-column: 1 / -1; display: flex; align-items: center; gap: 16px; padding: 0 16px 0 0; border-bottom: 1px solid var(--line); min-width: 0; overflow: hidden; }
.dsp-brand { width: 56px; flex: none; display: grid; place-items: center; }
.dsp-mark { position: relative; width: 36px; height: 36px; border-radius: 10px; display: grid; place-items: center; }
.dsp-mark svg { width: 26px; height: 26px; display: block; }
.dsp-mark__un { position: absolute; top: 4px; right: 4px; width: 6px; height: 6px; border-radius: 50%; background: var(--cru-listen); box-shadow: 0 0 0 2px var(--bg0); }
/* What gives way in the top bar, in this order, at every width:
   1. the search: it takes only the room that is left (up to 320), its hint truncates, its icon and keycap stay whole,
      and where it would be under 160 it is not shown at all (the fold at 1180);
   2. on a phone under 380, the server's name and the slash;
   3. last, the project's name truncates. Its chevron never does. */
.dsp-crumb { display: flex; align-items: center; gap: 8px; flex: 0 1 auto; min-width: 0; white-space: nowrap; }
.dsp-crumb__name { flex: none; font-weight: 500; }
.dsp-crumb__sep { flex: none; color: var(--t3); }
.dsp-proj { display: flex; align-items: center; gap: 6px; flex: 0 1 auto; min-width: 36px; height: 28px; padding: 0 8px; border-radius: var(--r-ctl); color: var(--t1); white-space: nowrap; }
.dsp-proj__n { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.dsp-proj .ic { flex: none; width: 14px; height: 14px; color: var(--t3); }
.dsp-search { margin-left: 16px; display: flex; align-items: center; gap: 8px; flex: 1000 1 0; max-width: 320px; min-width: 160px; overflow: hidden; height: 28px; padding: 0 8px; border-radius: var(--r-ctl); background: var(--bg1); border: 1px solid var(--line); color: var(--t3); white-space: nowrap; }
.dsp-search .ic { flex: none; width: 14px; height: 14px; }
.dsp-search__hint { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.dsp-search .ds-kbd { flex: none; margin-left: auto; }
/* The two meters are one target: a click opens the one usage history (a sheet with both full meters on the phone). Each meter keeps its own sentence on hover. */
.dsp-usage { display: flex; align-items: center; gap: 4px; flex: none; margin-left: auto; border-radius: var(--r-ctl); }
.dsp-meter { display: flex; align-items: center; gap: 8px; height: 28px; padding: 0 8px; border-radius: var(--r-ctl); color: var(--t3); font-size: 12px; white-space: nowrap; }
.dsp-meter__s { display: none; }
.dsp-meter__v { color: var(--t1); }
.dsp-ptrack { position: relative; display: flex; gap: 2px; flex: none; }
.dsp-ptrack[data-n="7"] { width: 112px; }
.dsp-ptrack[data-n="5"] { width: 80px; }
.dsp-sg { position: relative; flex: 1; height: 6px; border-radius: 2px; background: var(--bg3); overflow: hidden; }
.dsp-sg i { position: absolute; left: 0; top: 0; bottom: 0; }
.dsp-sg__u { background: var(--t2); }
.dsp-pace { position: absolute; top: -3px; bottom: -3px; width: 2px; margin-left: -1px; border-radius: 1px; background: var(--t1); }
.dsp-conn { display: flex; align-items: center; gap: 8px; flex: none; color: var(--t2); font-size: 12px; padding-left: 16px; border-left: 1px solid var(--line); }

/* rail */
.dsp-rail { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 8px 0; border-right: 1px solid var(--line); min-height: 0; }
.dsp-rp { position: relative; width: 36px; height: 36px; flex: none; border-radius: 10px; display: grid; place-items: center; font: 500 11px/1 var(--mono); color: var(--t2); background: var(--bg1); border: 1px solid var(--line); padding: 0; cursor: pointer; }
.dsp-rp.is-on { background: var(--bg3); color: var(--t1); border-color: var(--line-2); }
.dsp-rp.is-on::before { content: ""; position: absolute; left: -10px; top: 8px; bottom: 8px; width: 2px; border-radius: 2px; background: var(--t1); }
.dsp-rp--img img { width: 34px; height: 34px; border-radius: 9px; display: block; }
.dsp-rp--img svg { width: 24px; height: 24px; display: block; }
.dsp-rp__st { position: absolute; right: -2px; bottom: -2px; }
.dsp-rp--add { color: var(--t3); background: none; border-style: dashed; }
.dsp-rp--add .ic { width: 16px; height: 16px; }
.dsp-rp:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.dsp-inbox { position: relative; width: 36px; height: 36px; flex: none; border-radius: 10px; display: grid; place-items: center; color: var(--t2); }
.dsp-inbox .ic { width: 18px; height: 18px; }
.dsp-inbox .ds-count { position: absolute; top: 2px; right: 0; }

/* main column: tabs, then the workbench. No bar under the workbench: every panel has its own input. */
.dsp-main { display: grid; grid-template-rows: 40px minmax(0, 1fr); min-width: 0; min-height: 0; }
.dsp-tabs { padding: 0 12px; border-bottom: 1px solid var(--line); overflow: hidden; min-width: 0; }
.dsp-group { white-space: nowrap; margin-left: auto; padding: 0 8px 0 16px; color: var(--t3); font-size: 12px; border-left: 1px solid var(--line); height: 20px; display: flex; align-items: center; flex: none; }
.dsp-strip { display: none; }

/* workbench */
/* A panel is never squeezed under 360: a window too narrow for all four scrolls the workbench inside itself (phase 2 drops panels instead). */
.dsp-bench { display: grid; grid-template-columns: repeat(4, minmax(360px, 1fr)); gap: 8px; padding: 8px; min-height: 0; min-width: 0; overflow-x: auto; scrollbar-width: thin; scrollbar-color: var(--bg3) transparent; }
.dsp-panel { display: flex; flex-direction: column; min-width: 0; min-height: 0; background: var(--bg1); border: 1px solid var(--line); border-radius: var(--r-panel); overflow: hidden; container: dsp-panel / inline-size; }
.dsp-panel.is-focus { border-color: var(--line-2); }
.dsp-ph { display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 8px 0 12px; border-bottom: 1px solid var(--line); flex: none; min-width: 0; }
.dsp-ph > .ic { width: 16px; height: 16px; color: var(--t3); }
.dsp-ph__title { font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.dsp-ph__kind { color: var(--t3); font-size: 12px; flex: none; }
.dsp-busy { display: inline-flex; align-items: center; gap: 6px; margin-left: 8px; color: var(--t2); font-size: 12px; white-space: nowrap; flex: none; }
.dsp-tools { margin-left: auto; display: flex; gap: 2px; flex: none; }
.dsp-tools--m { display: none; }
/* the desktop "…" of a narrow panel's header, and the Agents list: both off until their fold or their state */
.dsp-more1, .dsp-pop { display: none; }
.dsp-chat { position: relative; }
/* the list sits under the header, inside the panel's edge; a menu's surface is --bg2, so its rows hover and press on --bg3 */
.dsp-pop { position: absolute; top: 44px; right: 8px; width: min(392px, calc(100% - 16px)); min-width: 0; }
.dsp-pop__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; padding-right: 2px; }
/* a row of the list: radius 6, as a menu's item (the surface is 12 with 6 padding); it hovers on --bg3 on the menu's --bg2 */
.dsp-ar { display: flex; align-items: center; gap: var(--s-2); min-width: 0; padding: 0 var(--s-2); border-radius: 6px; }
@media (hover: hover) { .dsp-ar:hover { background: var(--bg3); } }
.dsp-ar__st { flex: none; width: 12px; display: grid; place-items: center; }
.dsp-ar__open { flex: 1; min-width: 0; display: flex; align-items: center; gap: var(--s-2); margin: 0; padding: var(--s-2) 0; border: 0; border-radius: var(--s-1); background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; -webkit-appearance: none; appearance: none; }
.dsp-ar__open:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.dsp-ar__tx { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.dsp-ar__n, .dsp-ar__s { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; line-height: 1.5; }
.dsp-ar__n { font-size: 13px; font-weight: 500; color: var(--t1); }
.dsp-ar__s { font-size: 12px; color: var(--t2); }
.dsp-ar__t { flex: none; font-size: 12px; color: var(--t3); }
.dsp-ar__open > .ic { flex: none; width: 13px; height: 13px; color: var(--t3); }
/* the phone's one mark: the rail's dot (8, with a --bg0 ring) at the corner of "…" */
.dsp-more-m { position: relative; }
.dsp-more-m > .ds-dot { position: absolute; top: 3px; right: 1px; }
.dsp-pb { flex: 1; overflow: hidden; padding: 12px; min-height: 0; }
.dsp-pb--flush { padding: 0; display: flex; flex-direction: column; }

/* kanban */
.dsp-kb-bar { display: flex; align-items: center; gap: 8px; margin-bottom: 12px; }
.dsp-kb-bar .ds-seg { margin-left: auto; }
.dsp-dim { color: var(--t3); }
.dsp-col-h { display: flex; align-items: baseline; gap: 8px; padding: 4px 4px 8px; }
.dsp-col-h b { font-weight: 500; }
.dsp-col-h span { color: var(--t3); font-size: 12px; }
.dsp-kb .ds-card { margin-bottom: 8px; }
.dsp-subs { margin-top: 12px; border-top: 1px solid var(--line); padding-top: 8px; }
.dsp-sub { display: flex; gap: 8px; padding: 4px 0; color: var(--t2); font-size: 12.5px; line-height: 1.45; }
.dsp-box { width: 14px; height: 14px; border-radius: 4px; border: 1px solid var(--line-2); flex: none; margin-top: 2px; }
.dsp-prog { flex: 1; height: 2px; border-radius: 1px; background: var(--bg3); }

/* factory, idle: the content the document gives it, in the approved spec's look (its lede, its section head, its list row) */
.dsp-lede { color: var(--t2); font-size: 12.5px; line-height: 1.6; margin: 0 0 16px; max-width: 52ch; }
.dsp-wide { width: 100%; }
.dsp-sect { display: flex; align-items: center; gap: 8px; height: 32px; margin: 16px 0 0; color: var(--t2); font-size: 12px; }
.dsp-sect > .ic { width: 12px; height: 12px; color: var(--t3); }
.dsp-sect .ds-btn { margin-left: auto; }
/* the spec's list row: a 16 lead (a status dot or an icon), a name over one line, a right column of two lines; 44 at least */
.dsp-fr { box-sizing: border-box; display: grid; grid-template-columns: 16px minmax(0, 1fr) auto; align-items: center; gap: 0 12px; width: 100%; min-height: 44px; margin: 0; padding: 6px 8px; border: 0; border-radius: var(--r-ctl); background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; -webkit-appearance: none; appearance: none; }
@media (hover: hover) { .dsp-fr:hover { background: var(--bg2); } }
.dsp-fr:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.dsp-fr > .ds-dot { justify-self: center; }
.dsp-fr > .ic { width: 14px; height: 14px; color: var(--t3); }
.dsp-fr__tx { display: block; min-width: 0; }
.dsp-fr__nm { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.dsp-fr__nm b { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; color: var(--t1); }
.dsp-fr__nm .ds-mono { flex: none; color: var(--t3); font-size: 12px; }
.dsp-fr__sb { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--t2); font-size: 12px; }
.dsp-fr__sb.is-bad { color: var(--bad); }
.dsp-fr__rt { display: block; text-align: right; color: var(--t3); font-size: 12px; line-height: 1.5; white-space: nowrap; }
.dsp-fr__rt > span { display: block; }
.dsp-fr__rt .ds-mono { color: var(--t2); }
.dsp-fr__rt > .dsp-fr__rt--state { display: flex; align-items: center; gap: 6px; }

/* factory, running (#factory): the approved spec's workbench panel, mockups/factory-redesign.html at #bench */
.dsp-panel--frun, .dsp-fdock, .dsp-fmore { display: none; }
.dsp-fview .ds-seg__item { gap: 6px; }
.dsp-fview .ds-seg__item > .ic { width: 13px; height: 13px; }
.dsp-fx { flex: 1; min-height: 0; overflow: hidden; padding: 12px; }
/* "Waiting for you": the shared card without its padding (its rows have their own), its edge in --warn at 35% */
.dsp-fw { padding: 0; margin-bottom: 12px; border-color: color-mix(in srgb, var(--warn) 35%, transparent); }
.dsp-fw__h { display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 12px; border-bottom: 1px solid var(--line); color: var(--warn); font-size: 13px; font-weight: 500; }
.dsp-fw__n { color: var(--t3); font-weight: 400; }
.dsp-fw__it { box-sizing: border-box; display: grid; grid-template-columns: 18px minmax(0, 1fr) auto; align-items: center; gap: 10px; width: 100%; min-height: 48px; margin: 0; padding: 6px 12px; border: 0; background: none; color: inherit; font: inherit; text-align: left; }
.dsp-fw__it + .dsp-fw__it { border-top: 1px solid var(--line); }
button.dsp-fw__it { border-radius: 0 0 11px 11px; cursor: pointer; -webkit-appearance: none; appearance: none; }
@media (hover: hover) { button.dsp-fw__it:hover { background: var(--bg3); } }
button.dsp-fw__it:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.dsp-fw__it > .ic { width: 16px; height: 16px; color: var(--warn); }
.dsp-fw__it > .dsp-fw__go { color: var(--t3); }
.dsp-fw__tx { display: block; min-width: 0; }
.dsp-fw__tx > b { display: block; font-size: 13px; font-weight: 500; color: var(--t1); }
.dsp-fw__tx > span { display: block; font-size: 13px; color: var(--t2); }
.dsp-fw__tx > b .ds-mono { color: var(--t2); }
/* the three tiles: a label over a mono figure, "of n" muted after it */
.dsp-ft { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin: 0 0 12px; }
.dsp-ft > div { min-width: 0; padding: 8px 10px; border: 1px solid var(--line); border-radius: var(--r-ctl); }
.dsp-ft dt { color: var(--t3); font-size: 12px; }
.dsp-ft dd { margin: 0; font: 500 13px/1.4 var(--mono); font-variant-numeric: tabular-nums; color: var(--t1); white-space: nowrap; }
.dsp-ft dd i { font-style: normal; font-weight: 400; font-size: 12px; color: var(--t3); }
.dsp-fhd { display: flex; align-items: center; gap: 8px; height: 32px; color: var(--t2); font-size: 12px; }
.dsp-fhd__r { margin-left: auto; display: flex; gap: 2px; }
/* the tree: rows 44 at least between hairlines, 16 of indent and one guide line a level */
.dsp-tree { border-top: 1px solid var(--line); }
.dsp-tnode { position: relative; box-sizing: border-box; display: grid; grid-template-columns: 20px minmax(0, 1fr) auto; align-items: center; gap: 10px; width: 100%; min-height: 44px; margin: 0; padding: 4px 0; border: 0; border-bottom: 1px solid var(--line); border-radius: 0; background: none; color: inherit; font: inherit; text-align: left; }
button.dsp-tnode { cursor: pointer; -webkit-appearance: none; appearance: none; }
button.dsp-tnode:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.dsp-tnode__tg { display: grid; place-items: center; width: 20px; height: 20px; color: var(--t3); }
.dsp-tnode__tg > .ic { width: 16px; height: 16px; }
.dsp-tnode__tx { display: block; min-width: 0; }
.dsp-tnode__nm { display: flex; align-items: center; gap: 6px; overflow: hidden; white-space: nowrap; font-size: 13px; font-weight: 500; color: var(--t1); }
.dsp-tnode__nm > .ic { flex: none; width: 14px; height: 14px; color: var(--t3); }
/* the name gives way with an ellipsis: on its own span, since the name's box is a flex box, where text-overflow does nothing.
   The span's clip is 1 px wider than its text on each side (padding 1, margin -1), so the soft edge of its first and
   last letter, which a name starting between two pixels draws just outside its box, is not cut off. */
.dsp-tnode__nm > span { min-width: 0; margin: 0 -1px; padding: 0 1px; overflow: hidden; text-overflow: ellipsis; }
.dsp-tnode__k { font-size: 12.5px; font-weight: 400; color: var(--t3); }
.dsp-tnode__sb { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; color: var(--t2); }
.dsp-tnode__sb.is-warn { color: var(--warn); }
.dsp-tnode__rt { display: flex; align-items: center; gap: 8px; font-size: 12.5px; color: var(--t3); white-space: nowrap; }
.dsp-tnode__rt .ds-mono { color: var(--t2); }
.dsp-tnode__rt .ds-mono.is-warn { color: var(--warn); }
.dsp-tnode__ok { display: grid; }
.dsp-tnode__ok > .ic { width: 14px; height: 14px; color: var(--t3); }
.dsp-tnode__u { width: 6px; height: 6px; border-radius: 50%; background: var(--accent); }
.dsp-tnode--dir .dsp-tnode__nm > .ic { color: var(--warn); }
.dsp-tnode--dept .dsp-tnode__nm { color: var(--accent); font-weight: 600; }
.dsp-tnode--dept .dsp-tnode__nm > .ic, .dsp-tnode--mgr .dsp-tnode__nm > .ic { color: var(--accent); }
.dsp-tnode.is-idle { opacity: .55; }
.dsp-tnode--l1 { padding-left: 16px; }
.dsp-tnode--l2 { padding-left: 32px; }
.dsp-tnode--l1::before, .dsp-tnode--l2::before { content: ""; position: absolute; top: 0; bottom: 0; width: 1px; background: var(--line-2); }
.dsp-tnode--l1::before { left: 9px; }
.dsp-tnode--l2::before { left: 25px; }
.dsp-tnode--frame { background: color-mix(in srgb, var(--accent) 4%, transparent); }
/* a round limit: the keycap's box without its 2 px foot, in --t2 */
.dsp-lim { padding: 3px 5px; border: 1px solid var(--line-2); border-radius: 4px; color: var(--t2); font: 500 11px/1 var(--mono); }
.dsp-ffoot { display: flex; align-items: center; gap: 8px; flex: none; padding: 8px 12px; border-top: 1px solid var(--line); }
/* the phone's way to the Director: a dock at the panel's foot */
.dsp-fdock { flex: none; align-items: center; gap: 10px; height: 52px; margin: 0 8px 8px; padding: 0 12px; border: 1px solid var(--line-2); border-radius: var(--r-card); background: var(--bg2); }
.dsp-fdock > .ic { flex: none; width: 16px; height: 16px; color: var(--warn); }
.dsp-fdock__tx { flex: 1; min-width: 0; }
.dsp-fdock__tx > b { display: block; font-size: 13px; font-weight: 500; }
.dsp-fdock__tx > span { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--t2); font-size: 12.5px; }

/* live chat */
.dsp-msgs { flex: 1; overflow: hidden; padding: 16px; display: flex; flex-direction: column; gap: 12px; justify-content: flex-end; min-height: 0; }
.dsp-day { align-self: center; flex: none; }
.dsp-me { align-self: flex-end; flex: none; max-width: 85%; padding: 8px 12px; border-radius: 12px 12px 4px 12px; background: var(--bg3); border: 1px solid var(--line); line-height: 1.5; }
.dsp-ai { flex: none; }
.dsp-ai p { margin: 0; line-height: 1.6; color: var(--t1); }
.dsp-run { display: flex; flex-direction: column; flex: none; border-left: 1px solid var(--line-2); margin-left: 6px; }
.dsp-trow { display: flex; align-items: center; gap: 8px; height: 28px; padding: 0 8px 0 12px; color: var(--t2); font-size: 12px; border-radius: 0 6px 6px 0; min-width: 0; }
.dsp-trow .ic { width: 13px; height: 13px; color: var(--t3); }
.dsp-tn { color: var(--t1); font-weight: 500; }
.dsp-ta { color: var(--t2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.dsp-tr { margin-left: auto; color: var(--t3); white-space: nowrap; }
.dsp-add { color: var(--ok); }
.dsp-del { color: var(--bad); }
.dsp-trow.is-running { background: var(--bg2); }
.dsp-diff { flex: none; border: 1px solid var(--line); border-radius: 10px; overflow: hidden; font-size: 12px; line-height: 1.5; background: var(--bg0); }
.dsp-dh { padding: 6px 10px; color: var(--t3); border-bottom: 1px solid var(--line); }
.dsp-dl { padding: 1px 10px; white-space: pre; color: var(--t2); overflow: hidden; }
.dsp-dl.is-add { background: rgba(95,185,138,.08); color: var(--ok); }
.dsp-dl.is-del { background: rgba(208,115,108,.08); color: var(--bad); }
.dsp-ln { display: inline-block; width: 24px; color: var(--t3); }
/* the composer's room is measured here: what the bar folds depends on it, not on the screen (the rules are at the end) */
.dsp-pcomp { padding: 0 8px 8px; flex: none; min-width: 0; container: dsp-comp / inline-size; }
.dsp-ctx { display: flex; align-items: center; gap: 6px; color: var(--t3); font-size: 12px; white-space: nowrap; flex: none; }
.dsp-bar { position: relative; display: block; flex: none; width: 40px; height: 4px; border-radius: 2px; background: var(--bg3); }
.dsp-bar i { display: block; height: 100%; background: var(--t2); border-radius: 2px; }
/* the auto-compact point: the token gauge's tick (2 wide, 3 above and below the track, --t2) */
.dsp-bar b { position: absolute; top: -3px; bottom: -3px; width: 2px; margin-left: -1px; border-radius: 1px; background: var(--t2); }
.dsp-keys { display: inline-flex; align-items: center; gap: 6px; height: 28px; margin: 0; padding: 0 8px; border: 0; border-radius: 6px; background: none; color: var(--t3); font: inherit; font-size: 12px; white-space: nowrap; flex: none; cursor: pointer; }
.dsp-keys:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.dsp-ps { display: none; }
/* the model pill is the one piece of the bar that may shrink: its name gives way with an ellipsis, last of all */
.dsp-mp { flex: 0 1 auto; min-width: 36px; }
.dsp-mn { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* what the chat waits on: one line just above the composer */
.dsp-wait { display: flex; align-items: center; gap: 8px; margin: 0 0 8px; padding: 0 4px; border: 0; background: none; width: 100%; min-width: 0; color: var(--warn); font: 500 14px/1.5 var(--sans); text-align: left; cursor: pointer; }
.dsp-wait__ring { flex: none; width: 16px; height: 16px; border-radius: 50%; border: 1.5px solid color-mix(in srgb, var(--warn) 40%, transparent); display: grid; place-items: center; }
.dsp-wait__words { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.dsp-wait:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

/* the question card, in the transcript where the question was asked */
.dsp-q { flex: none; padding: 20px; border: 1px solid var(--line); border-radius: 16px; background: var(--bg2); }
.dsp-q__title { margin: 0 0 8px; font-size: 20px; line-height: 1.3; font-weight: 600; color: var(--t1); }
.dsp-q__opt { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; column-gap: 8px; margin: 0 -8px; padding: 0 8px; border-top: 1px solid var(--line); }
.dsp-q__opt:first-of-type { border-top: 0; }
.dsp-q__opt.is-picked { border-top-color: transparent; border-radius: 8px; background: var(--bg3); }
.dsp-q__opt.is-picked + .dsp-q__opt, .dsp-q__opt.is-picked + .dsp-q__else { border-top-color: transparent; }
.dsp-q__pick { display: flex; align-items: center; gap: 12px; min-width: 0; min-height: 56px; margin: 0; padding: 8px 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.dsp-q__pick:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.dsp-q__key { flex: none; width: 32px; height: 32px; border-radius: 8px; background: var(--bg3); color: var(--t2); display: grid; place-items: center; font: 400 14px/1 var(--mono); }
.dsp-q__key .ic { width: 14px; height: 14px; }
.dsp-q__opt.is-picked .dsp-q__key { background: var(--bg2); color: var(--t1); }
.dsp-q__body { min-width: 0; }
.dsp-q__label { display: block; font-size: 16px; line-height: 1.4; font-weight: 500; color: var(--t1); }
.dsp-q__desc { display: block; font-size: 14px; line-height: 1.45; color: var(--t2); }
/* a note with a choice, as today: its button at the end of every option's row, its field under the picked option's description */
.dsp-q__note { grid-column: 1 / -1; margin: 4px 0 12px 44px; padding-right: 6px; }
.dsp-q__else { display: flex; align-items: center; gap: 12px; min-height: 56px; padding: 8px 0 0; border-top: 1px solid var(--line); }
.dsp-q__input { flex: 1; min-width: 0; height: 32px; margin: 0; padding: 0; border: 0; outline: 0; background: none; color: var(--t1); font: 400 16px/1.4 var(--sans); }
.dsp-q__input::placeholder { color: var(--t3); opacity: 1; }
.dsp-q__acts { display: flex; align-items: center; gap: 4px; flex: none; }
/* answered: the card shrinks to one line, the question, the answer, then its note */
.dsp-qa { display: flex; align-items: center; gap: 8px; flex: none; min-width: 0; min-height: 32px; padding: 0 12px; border: 1px solid var(--line); border-radius: var(--r-ctl); background: var(--bg2); white-space: nowrap; }
.dsp-qa__q { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--t2); }
.dsp-qa__a { flex: none; color: var(--t1); }
.dsp-qa__n { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--t2); }

/* parked chat: the transcript stays readable, the way back sits where the composer was */
.dsp-log { flex: 1; overflow: hidden; padding: 16px; color: var(--t2); font-size: 12.5px; line-height: 1.6; opacity: .45; min-height: 0; -webkit-mask-image: linear-gradient(to bottom, transparent 0, #000 40px, #000 70%, transparent 100%); mask-image: linear-gradient(to bottom, transparent 0, #000 40px, #000 70%, transparent 100%); }
.dsp-log p { margin: 0 0 12px; }
.dsp-log__tool { font-size: 12px; color: var(--t3); margin-bottom: 12px; }
.dsp-log ul { margin: 0 0 12px 16px; padding: 0; }
.dsp-log li { margin-bottom: 4px; }
.dsp-log b { color: var(--t1); font-weight: 500; }
.dsp-parked { flex: none; margin: 0 8px 8px; padding: 16px; border-radius: var(--r-card); background: var(--bg2); border: 1px solid var(--line-2); }
.dsp-pk-head { display: flex; align-items: center; gap: 8px; }
.dsp-pk-head b { font-weight: 500; }
.dsp-pk-head .ds-btn { margin-left: auto; }
.dsp-pk-what { color: var(--t2); font-size: 12.5px; margin: 4px 0 0 14px; }
.dsp-gauge { margin: 16px 0; }
.dsp-gauge__row { display: flex; align-items: baseline; gap: 8px; font-size: 12px; color: var(--t3); margin-bottom: 8px; }
.dsp-gauge__row b { font: 500 13px/1.5 var(--mono); font-variant-numeric: tabular-nums; color: var(--t1); }
.dsp-gauge__lim { margin-left: auto; }
.dsp-cells { display: grid; grid-template-columns: repeat(40, 1fr); gap: 2px; }
.dsp-cells i { position: relative; height: 10px; border-radius: 2px; background: var(--bg3); }
.dsp-cells i.is-full { background: var(--t3); }
.dsp-cells i.is-warn { background: var(--warn); }
.dsp-cells i.is-line { margin-left: 4px; }
.dsp-cells i.is-line::before { content: ""; position: absolute; left: -4px; top: -3px; bottom: -3px; width: 2px; border-radius: 1px; background: var(--t2); }
.dsp-note { margin-top: 8px; color: var(--t2); font-size: 12px; line-height: 1.5; }
.dsp-note b { font-weight: 400; color: var(--warn); }
.dsp-pk-act { display: flex; gap: 8px; flex-wrap: wrap; }

/* terminal panel: its output, and its own input at its foot */
.dsp-term { flex: 1; min-height: 0; overflow: hidden; display: flex; flex-direction: column; justify-content: flex-end; padding: 12px; background: var(--bg0); color: var(--t2); font: 400 12px/1.5 var(--mono); white-space: pre-wrap; overflow-wrap: anywhere; }
.dsp-term b { font-weight: 400; color: var(--t1); }
.dsp-term i { font-style: normal; color: var(--t3); }
.dsp-term u { text-decoration: none; color: var(--ok); }
.dsp-term__cur { display: inline-block; width: 7px; height: 14px; vertical-align: -2px; background: var(--t2); }
.dsp-pcomp--term { padding-top: 8px; border-top: 1px solid var(--line); }
.dsp-term { position: relative; }
/* the key tools are the phone's: the keyboard-tools button, its tray of keys, and the hold ring */
.dsp-keytray, .dsp-phone-only, .dsp-ring { display: none; }
.dsp-keytray__g { display: flex; flex-wrap: wrap; gap: 8px; }
.dsp-ring { position: absolute; left: 50%; top: 44%; width: 0; height: 0; }
.dsp-ring__mid { position: absolute; left: -18px; top: -18px; width: 36px; height: 36px; border-radius: 50%; border: 1.5px dashed var(--t3); }
.dsp-ring__slot { position: absolute; width: 48px; height: 48px; margin: -24px 0 0 -24px; border-radius: var(--r-card); display: grid; place-items: center; background: var(--bg2); border: 1px solid var(--line-2); color: var(--t1); font: 500 11px/1 var(--mono); white-space: nowrap; }
/* an arrow is as big as the keycap text it stands for (the scope sizes an icon 1em): 11 in the ring, 12 in the phone's key tray */
.dsp-arw { display: block; }
.dsp-arw--right { transform: rotate(90deg); }
.dsp-arw--down { transform: rotate(180deg); }
.dsp-arw--left { transform: rotate(-90deg); }
.dsp-ring__slot.is-under { background: var(--t1); border-color: transparent; color: var(--bg0); transform: scale(1.2); }

/* the states that are off until their hash is in the address */
.dsp-is-waiting, .dsp-panel--term, .dsp-strip__alt, .dsp-strip__fac, .dsp-psheet, .dsp-msheet { display: none; }
/* #wide: three panels, so a chat panel is over 520 wide at 1920 and nothing in it folds */
#wide:target ~ .dsp-app .dsp-bench { grid-template-columns: repeat(3, minmax(360px, 1fr)); }
#wide:target ~ .dsp-app .dsp-panel--factory { display: none; }
#waiting:target ~ .dsp-app .dsp-is-working { display: none; }
#waiting:target ~ .dsp-app .dsp-msgs.dsp-is-waiting, #waiting:target ~ .dsp-app .dsp-wait.dsp-is-waiting { display: flex; }
#waiting:target ~ .dsp-app .ds-composer.dsp-is-waiting { display: block; }
#waiting:target ~ .dsp-app .dsp-busy.dsp-is-waiting { display: inline-flex; }
#waiting:target ~ .dsp-app .ds-dot.dsp-is-waiting { display: inline-block; }
:is(#terminal, #terminal\\,ring):target ~ .dsp-app .dsp-panel--factory { display: none; }
:is(#terminal, #terminal\\,ring):target ~ .dsp-app .dsp-panel--term { display: flex; }
/* #factory: the running Factory panel takes the idle one's place; three panels, as in the spec's #bench, so it has the
   spec's room (about 610 at 1920; the spec's is about 590). The chat put away is the parked one. */
@media (min-width: 641px) {
  #factory:target ~ .dsp-app .dsp-bench { grid-template-columns: repeat(3, minmax(360px, 1fr)); }
  #factory:target ~ .dsp-app .dsp-panel--factory, #factory:target ~ .dsp-app .dsp-chat:not(.is-focus) { display: none; }
  #factory:target ~ .dsp-app .dsp-panel--frun { display: flex; }
}

/* A narrow panel folds what does not fit, as the mockup does (docs/design-system.md, Panels): under 520 wide
   the panel's kind, the context meter and the send-key hint go, and the permission pill takes its short label. */
/* The query measures the panel inside its 1 px border, so "under 518" there is a panel under 520 outside. */
@container dsp-panel (width < 518px) {
  .dsp-ctx, .dsp-keys:not(.dsp-keys--stay) { display: none; }
  .dsp-pl { display: none; }
  .dsp-ps { display: inline; }
  .dsp-ph__kind { display: none; }
}

/* What the chat panel's header gives up, by the panel's width, so the title keeps room (120) and the two counts of
   what is running, Agents and Background commands, never fold on the desktop. The numbers are the panel's inner
   width (2 less than its outer one) for a working chat with agents and commands both running (each count then
   carries its green dot); the pieces are measured in docs/build/redesign-1.md, 6.1:
     under 589  Text size, Pin and Full screen go into a "…"            a panel under 591
     under 529  the chat's kind goes (ahead of the mockup's 520,       a panel under 531
                where the other panels' kind and the composer's
                meter and hint go, above)
     under 494  "Working" goes; its dot and its timer stay             a panel under 496
     under 437  Secrets goes into the "…" too                          a panel under 439
     then       the title gives way with an ellipsis                   a panel under 396 */
@container dsp-panel (width < 589px) { .dsp-fold1 { display: none; } .dsp-more1 { display: inline-flex; } }
@container dsp-panel (width < 529px) { .dsp-chat .dsp-ph__kind { display: none; } }
@container dsp-panel (width < 437px) { .dsp-fold3 { display: none; } }
/* What the running Factory panel's header gives up, by the panel's inner width, so "Factory", the live dot, the
   view switch and Close always show. The approved spec gives no fold for it (its panel is about 590 wide): these
   are this page's, for phase 7 to settle. The run's name is not a kind: it says which run this is, so it stays
   where the other panels' kind goes (under 520) and the timer goes before it, as on the spec's phone. The pieces:
   20 of padding, the icon 16, "Factory" 46, the run's name 106, the dot and timer 62, Tree | Canvas 150, four
   tools 118 and their gaps make 561.
     under 562  Open in Factories, Pin and Full screen go into a "…"    a panel under 564
     under 502  the timer goes; the live dot stays                      a panel under 504
     under 445  Tree | Canvas keeps its two icons, the words go         a panel under 447
     under 368  the run's name gives way with an ellipsis               a panel under 370, down to the narrowest, 360 */
.dsp-panel--frun .dsp-ph__kind { display: inline; flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsp-panel--frun .dsp-ph__title { flex: none; }
@container dsp-panel (width < 562px) { .dsp-ffold { display: none; } .dsp-fmore { display: inline-flex; } }
@container dsp-panel (width < 502px) { .dsp-panel--frun .dsp-busy > .ds-mono { display: none; } }
@container dsp-panel (width < 445px) { .dsp-fview__w { display: none; } }
/* the desktop's only: the phone's header has "…" and Close alone, and room for "Working" */
@media (min-width: 641px) { @container dsp-panel (width < 494px) { .dsp-busy__w { display: none; } } }

/* #agents: the Agents list open on the desktop, its button in the open look. On the phone the lists are rows of the sheet. */
@media (min-width: 641px) {
  #agents:target ~ .dsp-app .dsp-pop { display: block; }
  #agents:target ~ .dsp-app .dsp-ag-btn { background: var(--bg3); color: var(--t1); }
}

@media (prefers-reduced-motion: reduce) { .dsp-lay .ds-dot.is-live, .dsp-lay .ds-spin { animation: none; } }

/* between the phone and a wide desktop the top bar folds: first the search, then the meters' words (phase 2 settles the real rules) */
@media (max-width: 1180px) { .dsp-search { display: none; } }
@media (max-width: 900px) { .dsp-meter__p, .dsp-meter__r { display: none; } }
@media (max-width: 740px) {
  .dsp-meter__l, .dsp-conn__t { display: none; }
  .dsp-meter__s { display: inline; color: var(--t3); font: 500 10px/1 var(--mono); }
  .dsp-conn { border: 0; padding: 0; }
}

/* a narrow phone: the server's name and the slash give way before the project's name */
@media (max-width: 380px) { .dsp-crumb__name, .dsp-crumb__sep { display: none; } }

/* phone: top bar 48, the open-panels strip 44, one panel, the bottom bar 60 */
.dsp-nav { display: none; }
@media (max-width: 640px) {
  .dsp-app { grid-template-columns: minmax(0, 1fr); grid-template-rows: 48px minmax(0, 1fr) 60px; }
  .dsp-rail, .dsp-search, .dsp-tabs, .dsp-conn__t { display: none; }
  .dsp-top { gap: 6px; padding-right: 12px; }
  .dsp-brand { width: 48px; }
  .dsp-conn { border: 0; padding: 0; }
  /* one target, 44 high in the 48 bar: the two meters stacked in its middle */
  .dsp-usage { flex-direction: column; align-items: flex-end; justify-content: center; gap: 2px; margin-left: auto; min-height: 44px; }
  .dsp-meter { height: 16px; padding: 0 4px; gap: 6px; font-size: 11px; }
  .dsp-meter__l, .dsp-meter__p, .dsp-meter__r { display: none; }
  .dsp-meter__s { display: inline; width: 16px; color: var(--t3); font: 500 10px/1 var(--mono); }
  .dsp-meter__v { font-size: 10px; min-width: 24px; text-align: right; }
  .dsp-meter__v.is-ahead { color: var(--dsp-over); }
  .dsp-ptrack[data-n="7"], .dsp-ptrack[data-n="5"] { width: 72px; }
  .dsp-sg { height: 5px; }
  .dsp-pace { top: -2px; bottom: -2px; }
  .dsp-main { grid-template-rows: 44px minmax(0, 1fr); }
  .dsp-strip { display: flex; gap: 6px; align-items: center; padding: 0 12px; overflow-x: auto; border-bottom: 1px solid var(--line); scrollbar-width: none; }
  .dsp-strip::-webkit-scrollbar { display: none; }
  .dsp-strip__alt, .dsp-strip__fac { display: none; }
  #factory:target ~ .dsp-app .dsp-strip__std { display: none; }
  #factory:target ~ .dsp-app .dsp-strip__fac { display: flex; }
  :is(#terminal, #terminal\\,ring):target ~ .dsp-app .dsp-strip__std { display: none; }
  :is(#terminal, #terminal\\,ring):target ~ .dsp-app .dsp-strip__alt { display: flex; }
  .dsp-bench { grid-template-columns: minmax(0, 1fr); padding: 0; gap: 0; overflow-x: hidden; }
  .dsp-panel { display: none; }
  .dsp-panel.is-focus { display: flex; border: 0; border-radius: 0; background: var(--bg0); }
  :is(#terminal, #terminal\\,ring):target ~ .dsp-app .dsp-panel.is-focus { display: none; }
  :is(#terminal, #terminal\\,ring):target ~ .dsp-app .dsp-panel--term { display: flex; border: 0; border-radius: 0; background: var(--bg0); }
  /* #factory on the phone, as the spec's phone panel: the run's name stays in the header, then the waiting card and
     the tree in the phone's sizes, and the dock to the Director's chat. The tiles, Tree | Canvas, Open all and
     Close all, Pause, Stop and Run detail are not in the spec's phone panel and are not drawn. */
  #factory:target ~ .dsp-app .dsp-panel.is-focus { display: none; }
  #factory:target ~ .dsp-app .dsp-panel--frun { display: flex; border: 0; border-radius: 0; background: var(--bg0); }
  .dsp-panel--frun .dsp-ph__kind { font-size: 13px; }
  .dsp-panel--frun .dsp-busy, .dsp-ft, .dsp-fhd, .dsp-ffoot { display: none; }
  .dsp-fdock { display: flex; }
  .dsp-fx { padding: 12px 16px 16px; }
  .dsp-fw__h { font-size: 14px; }
  .dsp-fw__it { min-height: 52px; }
  .dsp-fw__tx > b { font-size: 14px; }
  .dsp-tnode { min-height: 48px; }
  .dsp-tnode__nm { font-size: 14.5px; }
  .dsp-tnode__sb { font-size: 13px; }
  .dsp-ph { height: 44px; }
  /* the model pill stays in the bar (it opens the model sheet); the context meter's home is the panel's sheet */
  .dsp-ph__kind, .dsp-tools--d, .dsp-ctx, .dsp-keys, .dsp-pl { display: none; }
  #sheet:target ~ .dsp-psheet, #model:target ~ .dsp-msheet { display: block; }
  /* The model sheet's parts the shared sheet does not have yet: a row with a name over its description and a
     tick in the icon's place (the current one on --bg3), a separator, and a closing note. They are this page's
     helpers in phase 1; phase 3, which builds the model sheet, adds them to the shared sheet on the web and on
     Android (the menu has all three: ds-mi__desc with its tick, ds-menu__sep, ds-menu__note). Spacing is on the
     scale: 12 above and below a two-line row, as a one-line row of 48 has round its 24 line. */
  .dsp-mr { align-items: flex-start; padding-top: var(--s-3); padding-bottom: var(--s-3); }
  /* 3: an 18 icon centred on the row's 24 line */
  .dsp-mr > .ic { margin-top: 3px; visibility: hidden; color: var(--t1); }
  .dsp-mr[role="radio"][aria-checked="true"] { background: var(--bg3); }
  .dsp-mr[role="radio"][aria-checked="true"] > .ic { visibility: visible; }
  .dsp-mr__b { display: flex; flex-direction: column; flex: 1; min-width: 0; }
  .dsp-mr > .ds-switch { align-self: center; }
  .dsp-mr__lead { flex: none; width: 18px; }
  .dsp-msep { height: 1px; margin: var(--s-1) 0; background: var(--line); }
  .dsp-mnote { margin: 0; padding: var(--s-2) var(--s-3) var(--s-1); }
  .dsp-psheet .dsp-bar { width: 48px; }
  .dsp-aa { flex: none; width: 18px; text-align: center; color: var(--t2); font: 500 12px/1 var(--sans); }
  .dsp-ps { display: inline; }
  .dsp-tools--m { display: flex; gap: 16px; }
  .dsp-msgs { padding: 12px 16px; }
  .dsp-me { max-width: 90%; }
  .dsp-trow { height: 32px; font-size: 12.5px; }
  .dsp-q__title { font-size: 22px; }
  /* the phone's key tools: the tray, finger-sized here (page-local; the shared keycap stays 11 px), and the ring */
  .dsp-keytray { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 8px; padding: 0 4px; }
  .dsp-phone-only { display: inline-flex; }
  #terminal\\,ring:target ~ .dsp-app .dsp-ring { display: block; }
  .dsp-keytray .ds-kbd { display: inline-flex; align-items: center; justify-content: center; min-width: 32px; height: 32px; padding: 0 8px; font-size: 12px; }
  .dsp-nav { display: grid; grid-template-columns: repeat(5, 1fr); grid-column: 1 / -1; border-top: 1px solid var(--line); background: var(--bg1); padding-bottom: 4px; }
  .dsp-nav__b { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; margin: 0; padding: 0; border: 0; background: none; color: var(--t3); font: 400 11px/1 var(--sans); cursor: pointer; }
  .dsp-nav__b .ic { width: 20px; height: 20px; }
  .dsp-nav__b.is-on { color: var(--t1); }
  .dsp-nav__b .ds-count { position: absolute; top: 6px; left: calc(50% + 6px); }
  .dsp-nav__b:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
}
/* What the composer bar gives up, by the composer's own width, so that Voice, Stop and Send never move. The
   numbers hold for the widest model name of the plan ("Sonnet 5.5") with Stop showing, so the pills do not
   change when a chat starts working; the bar needs 190 plus its two pills (the pieces are measured in
   docs/build/redesign-1.md, 6.1). In this order:
     under 588  the send-key hint goes (a panel under about 606; under 520 the panel's own fold takes the
                context meter and the kind too, and the permission pill its short label)
     under 367  the model pill reads its family alone ("Opus")         a phone under 383
     under 345  the permission pill is its icon alone                  a phone under 361
     under 318  the model pill loses its chevron                       a phone under 334
     then       the model's name gives way with an ellipsis            no phone of 320 or more
   Both pills keep their full name for a screen reader. */
@container dsp-comp (width < 588px) { .dsp-keys:not(.dsp-keys--stay) { display: none; } }
@container dsp-comp (width < 367px) { .dsp-pv { display: none; } }
@container dsp-comp (width < 345px) { .dsp-ps { display: none; } }
@container dsp-comp (width < 318px) { .dsp-mp > .ds-pill__chev { display: none; } }
</style>
</head>
<body class="ds dsp-lay" data-version="${esc(version)}" style="--dsp-over: ${week.over}">
<i id="waiting" class="dsp-state" aria-hidden="true"></i>
<i id="terminal" class="dsp-state" aria-hidden="true"></i>
<i id="terminal,ring" class="dsp-state" aria-hidden="true"></i>
<i id="wide" class="dsp-state" aria-hidden="true"></i>
<i id="sheet" class="dsp-state" aria-hidden="true"></i>
<i id="model" class="dsp-state" aria-hidden="true"></i>
<i id="agents" class="dsp-state" aria-hidden="true"></i>
<i id="factory" class="dsp-state" aria-hidden="true"></i>
<div class="dsp-app">
  <header class="dsp-top">
    <div class="dsp-brand"><button type="button" class="dsp-plain dsp-mark" title="Cru: say Hey Cru, or tap" aria-label="Talk to Cru">${headSvg('dspm')}<span class="dsp-mark__un"></span></button></div>
    <div class="dsp-crumb">
      <span class="dsp-crumb__name">crundi</span><span class="dsp-crumb__sep">/</span>
      <button type="button" class="dsp-plain dsp-proj" aria-haspopup="menu" aria-expanded="false"><span class="dsp-proj__n">Crundi</span>${I('chevron-down')}</button>
    </div>
    <div class="dsp-search">${I('search')}<span class="dsp-search__hint">Jump to a panel, card or chat</span>${kbd('Ctrl K')}</div>
    <div class="dsp-sp"></div>
    <button type="button" class="dsp-plain dsp-usage" aria-label="Usage: 5 hours 3%, week 70%. Open the usage history">
      <span class="dsp-meter" title="5-hour window: 3% used, 16% of the window gone, 13 points under pace. Resets in 4h 12m. Click for the history chart">
        <span class="dsp-meter__l">5 hours</span><span class="dsp-meter__s">5h</span>
        ${five.track}
        <span class="dsp-meter__v ds-mono">3%</span><span class="dsp-meter__p">13 under</span>
      </span>
      <span class="dsp-meter" title="Week: 70% used, 51% of the week gone, 19 points ahead of pace. Resets in 3d 10h. Click for the history chart">
        <span class="dsp-meter__l">Week</span><span class="dsp-meter__s">Wk</span>
        ${week.track}
        <span class="dsp-meter__v is-ahead ds-mono">70%</span><span class="dsp-meter__p" style="color:${week.over}">19 ahead</span><span class="dsp-meter__r ds-mono">3d 10h</span>
      </span>
    </button>
    <div class="dsp-conn"><span class="ds-dot ds-dot--ok" aria-hidden="true"></span><span class="dsp-conn__t">Connected</span></div>
  </header>

  <nav class="dsp-rail" aria-label="Projects">
    ${railProject('Atlas', 'AT', { dot: 'ok', picture: PICTURES.atlas })}
    ${railProject('Bazaar', 'BA')}
    ${railProject('Crundi', 'CR', { on: true, dot: 'ok', mark: true })}
    ${railProject('Dhivo', 'DH', { dot: 'warn', picture: PICTURES.dhivo })}
    ${railProject('dhivo-socials', 'DS')}
    ${railProject('Dev scripts', 'DV')}
    ${railProject('Farhan', 'FA')}
    ${railProject('Homelab', 'HO')}
    <button type="button" class="dsp-rp dsp-rp--add" title="Add a project" aria-label="Add a project">${I('plus')}</button>
    <div class="dsp-sp"></div>
    <button type="button" class="dsp-plain dsp-inbox" title="Inbox" aria-label="Inbox, 13 unread">${I('mail')}<span class="ds-count">13</span></button>
  </nav>

  <div class="dsp-main">
    <div class="ds-tabs dsp-tabs" role="tablist" aria-label="Tools">
      ${tab('terminal', 'Workbench', true)}
      ${ib('plus', 'New panel')}
      ${tab('git-branch', 'Git')}
      ${tab('folder', 'Files')}
      ${tab('kanban', 'Kanban')}
      ${tab('note', 'Notes')}
      ${tab('mindmap', 'Mindmap')}
      ${tab('images', 'Media')}
      ${tab('panel', 'Widgets')}
      ${tab('factory', 'Factories')}
      ${tab('clock', 'Schedule')}
      <span class="dsp-group">This server</span>
      ${tab('server', 'Services')}
      ${tab('docker', 'Docker')}
      ${tab('homepool', 'Homepool')}
      ${tab('workers', 'Workers')}
      ${tab('globe', 'Browsers')}
      ${tab('key', 'Secrets')}
      ${tab('info', 'Info')}
      ${tab('settings', 'Settings')}
    </div>

    <div class="dsp-strip dsp-strip__std ds-tabs" role="tablist" aria-label="Open panels">
      <button type="button" class="ds-tab" role="tab" aria-selected="false" tabindex="-1">Kanban</button>
      <button type="button" class="ds-tab" role="tab" aria-selected="false" tabindex="-1">Factory</button>
      <button type="button" class="ds-tab" role="tab" aria-selected="true"><span class="ds-dot ds-dot--ok is-live dsp-is-working" aria-hidden="true"></span><span class="ds-dot ds-dot--warn dsp-is-waiting" aria-hidden="true"></span>Crundi wrap, wake</button>
      <button type="button" class="ds-tab" role="tab" aria-selected="false" tabindex="-1">Crundi connection outage</button>
    </div>
    <div class="dsp-strip dsp-strip__fac ds-tabs" role="tablist" aria-label="Open panels">
      <button type="button" class="ds-tab" role="tab" aria-selected="false" tabindex="-1">Kanban</button>
      <button type="button" class="ds-tab" role="tab" aria-selected="true"><span class="ds-dot ds-dot--ok is-live" aria-hidden="true"></span>Factory, r7</button>
      <button type="button" class="ds-tab" role="tab" aria-selected="false" tabindex="-1"><span class="ds-dot ds-dot--ok is-live" aria-hidden="true"></span>Crundi wrap, wake</button>
      <button type="button" class="ds-tab" role="tab" aria-selected="false" tabindex="-1">Crundi connection outage</button>
    </div>
    <div class="dsp-strip dsp-strip__alt ds-tabs" role="tablist" aria-label="Open panels">
      <button type="button" class="ds-tab" role="tab" aria-selected="false" tabindex="-1">Kanban</button>
      <button type="button" class="ds-tab" role="tab" aria-selected="true">Shell</button>
      <button type="button" class="ds-tab" role="tab" aria-selected="false" tabindex="-1"><span class="ds-dot ds-dot--ok is-live" aria-hidden="true"></span>Crundi wrap, wake</button>
      <button type="button" class="ds-tab" role="tab" aria-selected="false" tabindex="-1">Crundi connection outage</button>
    </div>

    <section class="dsp-bench">
      <!-- Kanban -->
      <article class="dsp-panel dsp-kb">
        <div class="dsp-ph">${I('kanban')}<span class="dsp-ph__title">Kanban</span>${panelTools(ib('refresh', 'Refresh'))}</div>
        <div class="dsp-pb">
          <div class="dsp-kb-bar">
            <button type="button" class="ds-btn ds-btn--sm ds-btn--primary">${I('plus')}Add task</button>
            <button type="button" class="ds-btn ds-btn--sm ds-btn--ghost">${I('trash')}Trash <span class="ds-mono dsp-dim">12</span></button>
            <button type="button" class="ds-btn ds-btn--sm ds-btn--ghost">${I('rotate-ccw')}History</button>
            <div class="ds-seg" role="radiogroup" aria-label="View"><button type="button" class="ds-seg__item" role="radio" aria-checked="true">Board</button><button type="button" class="ds-seg__item" role="radio" aria-checked="false" tabindex="-1">List</button></div>
          </div>
          <div class="dsp-col-h"><b>Backlog</b><span class="ds-mono">19</span></div>
          <div class="ds-card">
            <h4 class="ds-card__title">Worker PC: factory step fails when the run's commit is not on GitHub</h4>
            <p class="ds-card__body">Run run_mws3de4b, 22 Nov: Prep on farhan-RP-15 failed twice with "preparing the folder failed: the bundle did not hold commit d6281ed". The branch was not on origin and its base was 4 commits ahead of GitHub. The factory then reported it as "session ended unexpectedly", hiding the cause.</p>
            <div class="dsp-subs">
              <div class="dsp-sub"><span class="dsp-box"></span>Make the server's bundle include every commit the PC lacks</div>
              <div class="dsp-sub"><span class="dsp-box"></span>Show the real error in the factory escalation</div>
              <div class="dsp-sub"><span class="dsp-box"></span>Test a PC step on a branch that is not on GitHub</div>
            </div>
            <div class="ds-card__meta"><span class="ds-card__stat">${I('check')}<span class="ds-mono">0/3</span></span><span class="dsp-prog"></span><span class="ds-card__stat">${I('paperclip')}<span class="ds-mono">1</span></span></div>
          </div>
          <div class="ds-card">
            <h4 class="ds-card__title">Native browser: lower drawing lag with GPU frames sent straight to the client</h4>
            <p class="ds-card__body">Owner, 23 Nov, on farhan-RP-15: browsing feels smooth but laggy, like a stream. GPUI 0.3.12 cannot draw a texture created by another process, so every frame takes a copy through the CPU.</p>
            <div class="ds-card__meta"><span class="ds-card__stat">${I('paperclip')}<span class="ds-mono">2</span></span></div>
          </div>
        </div>
      </article>

      <!-- Factory, idle: no factory runs. The approved spec does not draw this panel, so it keeps the content the
           document gives it (the explanation, the one primary, Earlier runs and Triggers as groups) in the spec's
           look: its lede, its section head, its list row from #list, runs above triggers as there. -->
      <article class="dsp-panel dsp-panel--factory">
        <div class="dsp-ph">${I('factory')}<span class="dsp-ph__title">Factory</span>${panelTools(ib('refresh', 'Refresh'))}</div>
        <div class="dsp-pb">
          <p class="dsp-lede">A factory is a team you designed: a Director, its departments and their people. It takes one change request to a merged result in its own worktree.</p>
          <button type="button" class="ds-btn ds-btn--primary dsp-wide">${I('play')}Start a factory</button>

          <div class="dsp-sect">${I('chevron-down')}Earlier runs <span class="ds-mono dsp-dim">8</span></div>
          ${factoryRow(runDot('bad', 'Failed'), 'Replace Electron with the native client', 'r12', 'Failed at Prep: the bundle did not hold commit d6281ed', '<span class="ds-mono">22 Nov</span><span>' + mono('0:10:44') + ', ' + mono('$1.10') + '</span>', 'is-bad')}
          ${factoryRow(runDot('idle', 'Finished'), 'Homepool access keys', 'r11', 'Merged into dev, 31 files', '<span class="ds-mono">19 Nov</span><span>' + mono('1:04:51') + ', ' + mono('$7.12') + '</span>')}
          ${factoryRow(runDot('idle', 'Finished'), 'Docker tab', 'r10', 'Merged into dev, 18 files', '<span class="ds-mono">14 Nov</span><span>' + mono('0:48:02') + ', ' + mono('$4.85') + '</span>')}
          ${factoryRow(runDot('idle', 'Stopped'), 'Widget scopes', 'r9', 'Stopped by you after phase 1', '<span class="ds-mono">9 Nov</span><span>' + mono('0:36:30') + ', ' + mono('$5.20') + '</span>')}
          ${factoryRow(runDot('idle', 'Finished'), 'Browser drawer networks', 'r8', 'Merged into dev, 9 files', '<span class="ds-mono">3 Nov</span><span>' + mono('0:31:47') + ', ' + mono('$3.30') + '</span>')}

          <div class="dsp-sect">${I('chevron-down')}Triggers <span class="ds-mono dsp-dim">1</span> <button type="button" class="ds-btn ds-btn--ghost ds-btn--sm">${I('plus')}Add trigger</button></div>
          ${factoryRow(I('kanban'), 'Next card on the crundi board', '', 'When a card enters To do', '<span class="dsp-fr__rt--state">' + runDot('ok', 'On') + 'Last ' + mono('24 Nov') + '</span>')}
        </div>
      </article>

      <!-- Factory, running (the #factory state): the approved spec's workbench panel (mockups/factory-redesign.html, #bench).
           The tree is the view shown; Canvas is the run view's flow, a phase 7 screen, and is not drawn here. -->
      <article class="dsp-panel dsp-panel--frun">
        <div class="dsp-ph">${I('factory')}<span class="dsp-ph__title">Factory</span><span class="dsp-ph__kind">Crundi redesign, <span class="ds-mono">r7</span></span>
          <span class="dsp-busy" role="status" aria-label="Running, 1:52:10"><span class="ds-dot ds-dot--ok is-live" aria-hidden="true"></span><span class="ds-mono">1:52:10</span></span>
          <div class="dsp-tools dsp-tools--d">
            <div class="ds-seg dsp-fview" role="radiogroup" aria-label="View"><button type="button" class="ds-seg__item" role="radio" aria-checked="true" title="Tree" aria-label="Tree">${I('branch')}<span class="dsp-fview__w">Tree</span></button><button type="button" class="ds-seg__item" role="radio" aria-checked="false" tabindex="-1" title="Canvas" aria-label="Canvas">${I('mindmap')}<span class="dsp-fview__w">Canvas</span></button></div>
            ${ib('factory', 'Open in Factories', 'dsp-ffold')}
            ${ib('pin', 'Pin to the workbench', 'dsp-ffold')}
            ${ib('maximize', 'Full screen', 'dsp-ffold')}
            ${ib('more', 'More', 'dsp-fmore')}
            ${ib('x', 'Close')}
          </div>
          <div class="dsp-tools dsp-tools--m">${ib('more', 'More')}${ib('x', 'Close')}</div>
        </div>
        <div class="dsp-fx">
          ${factoryWait}
          <dl class="dsp-ft"><div><dt>Phase</dt><dd>1 <i>of 3</i></dd></div><div><dt>Handoffs</dt><dd>34 <i>of 200</i></dd></div><div><dt>Cost</dt><dd>$18.40</dd></div></dl>
          <div class="dsp-fhd">Departments and branches <span class="ds-mono dsp-dim">8</span><span class="dsp-fhd__r">${ibRow('maximize', 'Open all')}${ibRow('minimize', 'Close all')}</span></div>
          ${factoryTree}
        </div>
        <div class="dsp-ffoot">
          <button type="button" class="ds-btn ds-btn--sm">${I('pause')}Pause</button>
          <button type="button" class="ds-btn ds-btn--sm ds-btn--ghost ds-btn--danger">${I('stop')}Stop</button>
          <span class="dsp-sp"></span>
          <button type="button" class="ds-btn ds-btn--sm ds-btn--ghost">${I('rotate-ccw')}Run detail</button>
        </div>
        <div class="dsp-fdock">${I('crown')}<div class="dsp-fdock__tx"><b>Director</b><span>Design system is in. Sending Web shell out…</span></div><button type="button" class="ds-btn ds-btn--sm">${I('message-square')}Chat</button></div>
      </article>

      <!-- Terminal (the #terminal state): takes the Factory panel's place -->
      <article class="dsp-panel dsp-panel--term">
        <div class="dsp-ph">${I('terminal')}<span class="dsp-ph__title">Shell</span><span class="dsp-ph__kind">Terminal</span>
          <div class="dsp-tools dsp-tools--d">${ib('pin', 'Pin to the workbench')}${ib('maximize', 'Full screen')}${ib('x', 'Close')}</div>
          <div class="dsp-tools dsp-tools--m">${ib('more', 'More')}${ib('x', 'Close')}</div>
        </div>
        <div class="dsp-pb dsp-pb--flush">
          <div class="dsp-term" role="img" aria-label="Terminal output"><div><i>crundi@dev:~/projects/crundi$</i> <b>git status --short</b>
 M src/sessions/titles.js
 M test/titles.test.js
<i>crundi@dev:~/projects/crundi$</i> <b>node --test test/titles.test.js</b>
TAP version 13
# Subtest: titles
    <u>ok</u> 1 - keeps the short title
    <u>ok</u> 2 - keeps the long title across a restart
    <u>ok</u> 3 - falls back to the short title
    1..3
<u>ok</u> 1 - titles
# tests 3
# pass 3
# fail 0
<i>crundi@dev:~/projects/crundi$</i> <span class="dsp-term__cur"></span></div>${ring}</div>
          <div class="dsp-pcomp dsp-pcomp--term">
            <div class="dsp-keytray" role="group" aria-label="Keys">
              <span class="dsp-keytray__g">${key('Esc')}${key('Tab')}${key('Shift Tab')}</span>
              <span class="dsp-keytray__g">${key('Ctrl C')}${key('Ctrl Z')}${key('Ctrl A')}${key('Ctrl E')}${key('Ctrl D')}${key('Ctrl L')}${key('Space')}</span>
              <span class="dsp-keytray__g">${key('Home')}${key('End')}${arrowKey('up', 'Up')}${arrowKey('left', 'Left')}${key('Enter')}${arrowKey('right', 'Right')}${arrowKey('down', 'Down')}</span>
            </div>
            <div class="ds-composer">
              <textarea class="ds-composer__text" rows="1" placeholder="Type to this terminal" aria-label="Type to this terminal"></textarea>
              <div class="ds-composer__bar">
                <button type="button" class="ds-ib dsp-phone-only" aria-expanded="true" title="Keyboard tools" aria-label="Keyboard tools">${I('keyboard')}</button>
                <span class="dsp-sp"></span>
                <span class="dsp-keys dsp-keys--stay">${kbd('Ctrl')}${kbd('Enter')}sends</span>
                ${ib('paperclip', 'Attach a file')}
                <span class="ds-split"><button type="button" class="ds-split__main" title="Send to the terminal" aria-label="Send to the terminal">${I('arrow-up')}</button></span>
              </div>
            </div>
          </div>
        </div>
      </article>

      <!-- Live chat: working by default, waiting for an answer with #waiting -->
      <article class="dsp-panel dsp-chat is-focus">
        <div class="dsp-ph">${I('message-square')}<span class="dsp-ph__title">Crundi wrap, wake</span><span class="dsp-ph__kind">Chat</span>
          <span class="dsp-busy dsp-is-working" role="status" aria-label="Working, 0:42"><span class="ds-dot ds-dot--ok is-live" aria-hidden="true"></span><span class="ds-mono"><span class="dsp-busy__w">Working </span>0:42</span></span>
          <span class="dsp-busy dsp-is-waiting"><span class="ds-dot ds-dot--warn" role="img" aria-label="Waiting for your answer"></span></span>
          <div class="dsp-tools dsp-tools--d">
            <!-- Each opens a dialog (a list with buttons in it), not a menu. A :target state cannot flip an attribute, so the
                 drawing leaves aria-expanded out; phase 3 sets it. A green dot after the count says some are running; a
                 count without one says all of them have finished and are still listed. Both are drawn: agents running,
                 the one command finished. The dot is the live one, as the chat's Working dot: running is the live thing. -->
            <button type="button" class="ds-ib ds-ib--count dsp-ag-btn" aria-haspopup="dialog" title="4 agents, 2 running" aria-label="Agents: 4, 2 running">${I('network')}<span class="ds-ib__n ds-mono">4</span><span class="ds-dot ds-dot--ok is-live" aria-hidden="true"></span></button>
            <button type="button" class="ds-ib ds-ib--count" aria-haspopup="dialog" title="1 background command, finished" aria-label="Background commands: 1, finished">${I('terminal')}<span class="ds-ib__n ds-mono">1</span></button>
            <button type="button" class="ds-ib ds-ib--count dsp-fold3" title="Secrets pre-authorised for this chat" aria-label="Secrets for this chat, 2">${I('key')}<span class="ds-ib__n ds-mono">2</span></button>
            <button type="button" class="ds-ib dsp-fold1" title="Text size" aria-label="Text size">Aa</button>
            <button type="button" class="ds-ib dsp-fold1" aria-pressed="true" title="Pinned to the workbench" aria-label="Pinned to the workbench">${I('pin')}</button>
            ${ib('maximize', 'Full screen', 'dsp-fold1')}
            ${ib('more', 'More', 'dsp-more1')}
            ${ib('x', 'Close')}
          </div>
          <!-- The phone's header has no room for the two counts (they would cost the title its room), so its "…" carries one
               mark while anything is listed: the live green dot while an agent or a command is running, the muted dot when all
               that are listed have finished. The sheet it opens has the two rows with their counts. -->
          <div class="dsp-tools dsp-tools--m"><button type="button" class="ds-ib dsp-more-m" title="More" aria-label="More. 2 agents running">${I('more')}<span class="ds-dot ds-dot--ok ds-dot--rail is-live" aria-hidden="true"></span></button>${ib('x', 'Close')}</div>
        </div>
        <!-- The Agents list (the #agents state): what the header's Agents button opens. Today's list, carried over
             (app/vendor/claude-chat.js, paintAgentList): running ones first, then the most recently finished (a failed
             one counts among the finished, as today's "N running, N finished" has it); a row
             opens that agent's transcript, its X dismisses it, Dismiss all clears this list only, and the server puts
             a finished one away five minutes after it ends. The Background commands list is the same with a command's
             output in place of a transcript. The surface is the shared menu's (title, description, separator, note), the
             spinner, dot, row icon button and small button are shared; the two-line row is this page's helper (dsp-ar),
             which phase 3 adds to the shared row. It is a dialog, not a menu: Tab moves through it, not the arrow keys. -->
        <div class="ds-menu dsp-pop" role="dialog" aria-label="Agents">
          <div class="dsp-pop__head"><div><div class="ds-menu__title">Agents</div><div class="ds-menu__desc">2 running, 2 finished</div></div><button type="button" class="ds-btn ds-btn--ghost ds-btn--sm">Dismiss all</button></div>
          ${agentRow('Find where titles are saved', 'Explore, Read src/sessions/titles.js', '0:38')}
          ${agentRow('Check the PC client', 'general-purpose, Grep longTitle', '0:21')}
          ${agentRow('List the tests on titles', 'Explore, finished, 12.4k tokens', '1:12', 'idle')}
          ${agentRow('Run the PC client\'s tests', 'general-purpose, failed, 9.8k tokens', '0:54', 'bad')}
          <div class="ds-menu__sep" role="separator"></div>
          <div class="ds-menu__note">A finished agent leaves this list after 5 minutes. Its transcript stays on its Agent row in the chat.</div>
        </div>
        <div class="dsp-pb dsp-pb--flush">
          <div class="dsp-msgs dsp-is-working">${transcriptHead}
            <div class="dsp-ai"><p>Saved. Now a test where a chat is closed and Crundi restarts, so this can't regress quietly.</p></div>
            <div class="dsp-run">
              <div class="dsp-trow is-running"><span class="ds-spin" aria-hidden="true"></span><span class="dsp-tn">Bash</span><span class="dsp-ta ds-mono">node --test test/titles.test.js</span><span class="dsp-tr ds-mono">0:08</span></div>
            </div>
          </div>
          <div class="dsp-msgs dsp-is-waiting">${transcriptHead}
            <div class="dsp-qa" role="group" aria-label="Answered question"><span class="dsp-qa__q">Keep the short title?</span><span class="dsp-qa__a">Both</span><span class="dsp-qa__n">Note: for sorting</span></div>
            <div class="dsp-ai"><p>Saved. Two things are left, and they touch the same file.</p></div>
            <div class="dsp-q" role="group" aria-labelledby="dsp-q-title">
              <h3 class="dsp-q__title" id="dsp-q-title">Which should I do first?</h3>
              <div class="dsp-q__opt is-picked">
                <button type="button" class="dsp-q__pick" aria-pressed="true"><span class="dsp-q__key">${I('check')}</span><span class="dsp-q__body"><span class="dsp-q__label">Write the restart test</span><span class="dsp-q__desc">A chat is closed, Crundi restarts, and the chooser must still show the long title</span></span></button>
                <button type="button" class="ds-ib dsp-q__nb" aria-pressed="true" aria-expanded="true" title="Add a note to this choice" aria-label="Add a note to this choice">${I('note')}</button>
                <label class="ds-field dsp-q__note"><input class="ds-field__input" type="text" placeholder="Note for Claude about this choice" aria-label="Note for Claude about this choice"><button type="button" class="ds-ib ds-ib--row" title="Remove the note" aria-label="Remove the note">${I('x')}</button></label>
              </div>
              <div class="dsp-q__opt">
                <button type="button" class="dsp-q__pick" aria-pressed="false"><span class="dsp-q__key">2</span><span class="dsp-q__body"><span class="dsp-q__label">Carry the long title to the PC client</span><span class="dsp-q__desc">It reads the same record, so it needs the new field too</span></span></button>
                <button type="button" class="ds-ib dsp-q__nb" title="Add a note to this choice" aria-label="Add a note to this choice">${I('note')}</button>
              </div>
              <div class="dsp-q__else"><span class="dsp-q__key">${I('pencil')}</span><input class="dsp-q__input" type="text" placeholder="Something else" aria-label="Something else"><span class="dsp-q__acts"><button type="button" class="ds-btn ds-btn--ghost ds-btn--sm">Skip</button><button type="button" class="ds-btn ds-btn--primary ds-btn--sm">Send</button></span></div>
            </div>
          </div>
          <div class="dsp-pcomp">
            <button type="button" class="dsp-wait dsp-is-waiting"><span class="dsp-wait__ring"><span class="ds-dot ds-dot--warn" aria-hidden="true"></span></span><span class="dsp-wait__words">Waiting for your answer: Which should I do first?</span></button>
            <div class="ds-composer dsp-is-working">
              <textarea class="ds-composer__text" rows="1" placeholder="Queue a message, it goes in after this step" aria-label="Message"></textarea>${composerBar(true)}
            </div>
            <div class="ds-composer dsp-is-waiting">
              <textarea class="ds-composer__text" rows="1" placeholder="Message Claude" aria-label="Message"></textarea>${composerBar(false)}
            </div>
          </div>
        </div>
      </article>

      <!-- Parked chat -->
      <article class="dsp-panel dsp-chat">
        <div class="dsp-ph">${I('message-square')}<span class="dsp-ph__title">Crundi connection outage</span><span class="dsp-ph__kind">Chat</span>${panelTools()}</div>
        <div class="dsp-pb dsp-pb--flush">
          <div class="dsp-log">
            <div class="dsp-log__tool ds-mono">Bash  git tag v1.31.0-dev.33 &amp;&amp; git push --tags</div>
            <p>v1.31.0-dev.33 is published as a dev prerelease, and all five of its builds passed. It has the same 23 files as dev.32 plus the homepool fix. One build failed to attach once and was re-run.</p>
            <p>I'm still pulling the Docker image to test it here as a final check. It runs with no network and the tunnel off, so it can't open a public tunnel.</p>
            <ul><li><b>Builds:</b> all five passed, artifacts attached</li><li><b>On GitHub:</b> marked as a prerelease, so production installs ignore it</li><li><b>Smoke test:</b> the image started in 8 seconds without errors or restarts</li></ul>
            <p>Installs on the dev channel will now be offered 1.31.0-dev.33. The live server here is still on the old code until it updates.</p>
          </div>
          <div class="dsp-parked">
            <div class="dsp-pk-head"><span class="ds-dot ds-dot--parked" aria-hidden="true"></span><b>Closed while idle</b><span class="dsp-dim">yesterday</span>
              <button type="button" class="ds-btn ds-btn--sm ds-btn--ghost">${I('eye')}Peek</button></div>
            <div class="dsp-pk-what">Resume picks up this conversation</div>
            <div class="dsp-gauge">
              <div class="dsp-gauge__row"><b>123.9k</b> tokens <span class="dsp-gauge__lim">of <span class="ds-mono">1M</span>, Opus 5.5</span></div>
              <div class="dsp-cells" role="img" aria-label="123.9k of 1M tokens">${gaugeCells(123.9, 1000)}</div>
              <div class="dsp-note"><b>A long conversation.</b> Resuming reloads all of it on every turn. Compacting summarises it once, so later turns stay small.</div>
            </div>
            <div class="dsp-pk-act">
              <button type="button" class="ds-btn">${I('play')}Resume</button>
              <button type="button" class="ds-btn ds-btn--primary">Compact and resume</button>
              <button type="button" class="ds-btn ds-btn--ghost">New session</button>
            </div>
          </div>
        </div>
      </article>
    </section>
  </div>

  <nav class="dsp-nav" aria-label="Sections">
    <button type="button" class="dsp-nav__b is-on" aria-current="page">${I('terminal')}Workbench</button>
    <button type="button" class="dsp-nav__b">${I('kanban')}Kanban</button>
    <button type="button" class="dsp-nav__b">${I('git-branch')}Git</button>
    <button type="button" class="dsp-nav__b">${I('mail')}Inbox<span class="ds-count">13</span></button>
    <button type="button" class="dsp-nav__b">${I('menu')}More</button>
  </nav>
</div>
<!-- The chat panel's sheet on the phone (the #sheet state): every desktop control of the panel has its home here.
     The context meter, which the phone's composer bar has no room for, is its first row, with its figure. -->
<div class="ds-scrim dsp-psheet"></div>
<div class="ds-sheet dsp-psheet" role="dialog" aria-modal="true" aria-labelledby="dsp-psheet-t">
  <div class="ds-sheet__grab"></div>
  <div class="ds-sheet__title" id="dsp-psheet-t">Crundi wrap, wake</div>
  ${sheetRow('bar-chart', 'Context', '<span class="ds-sheet__value">' + ctxBar + '<span class="ds-mono">136.0k of 1M</span></span>')}
  ${sheetRow('network', 'Agents', '<span class="ds-sheet__value"><span class="ds-dot ds-dot--ok is-live" role="img" aria-label="Running"></span><span class="ds-mono">4</span>' + I('chevron-right') + '</span>')}
  ${sheetRow('terminal', 'Background commands', '<span class="ds-sheet__value"><span class="ds-mono">1</span>' + I('chevron-right') + '</span>')}
  ${sheetRow('Aa', 'Text size', '<span class="ds-sheet__value"><span class="ds-mono">13</span>' + I('chevron-right') + '</span>')}
  ${sheetRow('key', 'Secrets for this chat', '<span class="ds-sheet__value"><span class="ds-mono">2</span>' + I('chevron-right') + '</span>')}
  ${sheetRow('pin', 'Pin to the workbench', '', true)}
  ${sheetRow('maximize', 'Full screen')}
  ${sheetRow('clock', 'Scheduled messages', '<span class="ds-sheet__value"><span class="ds-mono">1</span>' + I('chevron-right') + '</span>')}
  ${sheetRow('keyboard', 'Enter sends', '', false)}
  <button type="button" class="ds-sheet__row ds-sheet__row--danger">${I('x')}<span>Close panel</span></button>
</div>
<!-- The model sheet on the phone (the #model state): what the model pill opens there. The model menu's
     content (docs/design-system.md, Chat panel) in the sheet's look: the plan's models with their descriptions,
     the current one ticked on --bg3; Effort with its level; Ultracode with its switch and note; then what a
     change costs. Phase 3 wires it. -->
<div class="ds-scrim dsp-msheet"></div>
<div class="ds-sheet dsp-msheet" role="dialog" aria-modal="true" aria-labelledby="dsp-msheet-t">
  <div class="ds-sheet__grab"></div>
  <div class="ds-sheet__title" id="dsp-msheet-t">Model</div>
  <div role="radiogroup" aria-label="Model">
    ${modelRow('Opus 5.5', 'For complex work and everyday tasks', true)}
    ${modelRow('Fable 5.2', 'For your toughest challenges')}
    ${modelRow('Sonnet 5.5', 'Most efficient for simpler tasks')}
    ${modelRow('Haiku 5.5', 'Fastest for quick answers')}
  </div>
  <div class="dsp-msep" role="separator"></div>
  <button type="button" class="ds-sheet__row"><span class="dsp-mr__lead"></span><span>Effort</span><span class="ds-sheet__value"><span>High</span>${I('chevron-right')}</span></button>
  <button type="button" class="ds-sheet__row dsp-mr" role="switch" aria-checked="false"><span class="dsp-mr__lead"></span><span class="dsp-mr__b"><span>Ultracode</span><span class="ds-t-desc">For big tasks. Not available on older models.</span></span><span class="ds-switch" aria-hidden="true"><span class="ds-switch__knob"></span></span></button>
  <div class="dsp-msep" role="separator"></div>
  <p class="ds-t-desc dsp-mnote">Changing the model re-reads the whole conversation once (<span class="ds-mono">272.2k</span> tokens)</p>
</div>
</body>
</html>`;
}
