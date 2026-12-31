/**
 * webapp-html.js — Crundi web terminal UI.
 *
 * Returns a self-contained HTML string with embedded CSS and JS.
 * xterm.js and addon-fit are loaded from /vendor/ routes served by webapp.js.
 * Telegram Login Widget is used for authentication.
 */

import { statSync } from 'fs';
import { join, dirname } from 'path';
import { miniSvg, headSvg, wordSvg, BRAND_CSS } from './brand.js';
import { DS_CSS, SHELL_CSS, CHAT_CSS, WIDGETS_CSS, WIDGET_NATIVE_CSS, CRU_CSS, KANBAN_CSS, FACTORY_CSS, GIT_CSS, FILES_CSS, TABS_CSS } from './design-system.js';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

// The mark is inline markup (src/brand.js), not an image: it paints with the
// first byte of the page, which the start-up screen relies on, it can be
// animated with CSS, and it renders inside Telegram's in-app browser, which
// fails to load a separate /assets request.
// ICON_V is bumped when the icon files change: /assets/ is cached for a day
// and browsers hold on to favicons far longer than that.
const ICON_V = '2';

// /vendor/ files are served with a 24h Cache-Control, so a shipped update to
// one is ignored until the cache expires unless its URL changes.
//
// Keying that on the app version is NOT enough: several builds can ship under
// the same version during development, leaving the URL identical while the file
// changes underneath — the browser then runs stale JS against a new server,
// which is invisible and extremely confusing to debug. Fingerprint each file by
// its own size + mtime so ANY change busts the cache, version bump or not.
function vendorTag(file) {
  for (const dir of [join(__dirname, '..', 'app', 'vendor'), join(__dirname, '..', '..', 'app', 'vendor')]) {
    try {
      const st = statSync(join(dir, file));
      return Math.floor(st.mtimeMs).toString(36) + '-' + st.size.toString(36);
    } catch { /* try next */ }
  }
  return String(Date.now()); // unknown file: never cache it wrongly
}

export function getWebappHtml(botUsername, appVersion = '') {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover, interactive-widget=resizes-content">
  <title>Crundi</title>
  <!-- PWA -->
  <link rel="manifest" href="/manifest.webmanifest">
  <meta name="theme-color" content="#0e0f11">
  <meta name="mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
  <meta name="apple-mobile-web-app-title" content="Crundi">
  <link rel="icon" type="image/svg+xml" href="/assets/logo-head.svg?v=${ICON_V}">
  <link rel="icon" type="image/png" sizes="256x256" href="/assets/icon_256x256.png?v=${ICON_V}">
  <link rel="icon" type="image/png" sizes="32x32" href="/assets/icon_32x32.png?v=${ICON_V}">
  <link rel="apple-touch-icon" href="/assets/apple_touch_180.png?v=${ICON_V}">
  <script src="https://telegram.org/js/telegram-web-app.js"><\/script>
  <link rel="stylesheet" href="/vendor/xterm.css?v=${vendorTag('xterm.css')}">
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

    /* Flat inline icons — sized to surrounding text, inherit color. */
    .ic { width: 1em; height: 1em; display: inline-block; vertical-align: -0.125em; flex-shrink: 0; pointer-events: none; }

    :root {
      /* The design system's tokens (docs/design-system.md). The names of before it are gone from the app: a widget's
         frame still has them (src/widget-runtime/kit.css), and What's new its own list (src/whatsnew.js). */
      --accent: #8b8ef5;  --mono: "Geist Mono", ui-monospace, "Cascadia Code", monospace;
      --bg0: #0e0f11;  --bg1: #141518;  --bg2: #1a1b1f;  --bg3: #212226;
      --line: rgba(230,232,238,.07);  --line-2: rgba(230,232,238,.12);
      --t1: #e7e8eb;  --t2: #a2a4ac;  --t3: #6b6e77;
      --ok: #5fb98a;  --warn: #d6a24a;  --bad: #d0736c;
      --ok-dim: rgba(95,185,138,.14);  --warn-dim: rgba(214,162,74,.14);  --bad-dim: rgba(208,115,108,.14);
      --brand-1: #818cf8;  --brand-2: #4f46e5;  --brand-warm: #fbbf24;
      --cru-listen: #38bdf8;  --cru-think: #c084fc;  --cru-speak: #10b981;
      --r-ctl: 8px;  --r-card: 12px;  --r-panel: 12px;  --r-sheet: 16px;
      --shadow-float: 0 12px 32px rgba(0,0,0,.45);  --scrim: rgba(0,0,0,.55);
      --sans: "Geist", ui-sans-serif, system-ui, sans-serif;
      --ease: cubic-bezier(.2,.7,.2,1);  --t-fast: 120ms;  --t-enter: 180ms;
      --s-05: 2px;  --s-1: 4px;  --s-2: 8px;  --s-3: 12px;  --s-4: 16px;  --s-5: 20px;  --s-6: 24px;  --s-8: 32px;
      --h-pill: 24px;  --h-sm: 28px;  --h-ctl: 32px;  --h-field: 40px;  --h-row: 48px;
      --series-1: #68b2ef;  --series-2: #e5955d;  --series-3: #52bfb9;  --series-4: #e38ab5;
      --series-5: #b699eb;  --series-6: #c0aa54;  --series-7: #7dbd7f;  --series-8: #e39096;
    }
${DS_CSS}
${SHELL_CSS}
${CHAT_CSS}
${WIDGETS_CSS}
${WIDGET_NATIVE_CSS}
${CRU_CSS}
${KANBAN_CSS}
${FACTORY_CSS}
${GIT_CSS}
${FILES_CSS}
${TABS_CSS}

    body {
      font: 400 13px/1.5 var(--sans);
      background: var(--bg0);
      color: var(--t1);
      -webkit-font-smoothing: antialiased;
      height: 100dvh;
      overflow: hidden;
      -webkit-tap-highlight-color: transparent;
    }

    /* The keyboard's focus, where a thing has no rule of its own: the design system's ring, at no weight. */
    :where(a, button, input, textarea, select, summary, [tabindex]):focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

    /* ─── The mark, and how it moves ─── */
    ${BRAND_CSS}

    /* Start-up, signing in and the first run, the notices, the download tray, Connect a phone: src/design-system/around.css. */

    /* ─── Reconnecting ─── the line is ds-reconn in the top bar (src/design-system/shell.css). */

    /* ─── Main App ─── */
    #app {
      display: none;
      height: 100dvh;
      flex-direction: column;
    }
    #app.visible { display: flex; }

    /* ─── Top Bar ─── the shell's top bar is .shl-top (src/design-system/shell.css). */

    /* ─── Layout ─── */
    .main-layout {
      display: flex;
      flex: 1;
      overflow: hidden;
    }

    /* ─── Sidebar ─── the project rail is .shl-rail (src/design-system/shell.css). */

    /* ─── Terminal Area ─── */
    .terminal-area {
      flex: 1;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      position: relative;
    }
    .terminal-wrap { position: relative; overflow: hidden; }

    /* Multi-terminal grid: columns side-by-side on desktop (min-width +
       horizontal scroll), stacked on mobile (min-height + vertical scroll).
       With few terminals each flexes to fill the available space. */
    .term-grid {
      flex: 1;
      display: flex;
      flex-direction: row;
      gap: 6px;
      padding: 6px;
      overflow-x: auto;
      overflow-y: hidden;
      min-height: 0;
    }
    /* The frame is ds-pn (--bg1, a hairline, radius 12; --line-2 when focused, no accent) on every cell. */
    .term-cell {
      flex: 1 1 0;
      min-width: 340px;
      display: flex;
      flex-direction: column;
      min-height: 0;
      overflow: hidden;
    }
    .term-cell.term-drop-hover { outline: 2px dashed var(--accent); outline-offset: -2px; }
    .fl-f[data-drag-ref] { cursor: grab; }
    body.wb-drag-armed .term-cell[data-tid] { outline: 2px dashed var(--accent); outline-offset: -2px; }
    .term-cell.pane-full {
      position: fixed !important; inset: 0 !important; z-index: 390;
      width: auto !important; height: auto !important; max-width: none !important; max-height: none !important;
      margin: 0 !important; border-radius: 0 !important; transform: none !important;
      background: var(--bg0);
      padding: 0 env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
    }
    /* A chat over the whole screen reads in a column of at most 820, centred (3.6; phase 3 refines it). */
    .term-cell.pane-full .chat-mount { max-width: 820px; margin-inline: auto; }
    /* The strip beside a phone's camera hole is used by the header instead of
       being left empty above it: the title is at the left and the buttons at
       the right, and the hole falls in the gap between them. The header is at
       least as tall as the strip, so the conversation starts below the hole. */
    .term-cell.pane-full > .term-head { min-height: env(safe-area-inset-top); box-sizing: border-box; }
    /* Nothing to drag, split or close into while it covers the screen. */
    /* Nor the close button: too easy to hit where the full screen button was a moment ago. Leave full screen first. */
    .term-cell.pane-full .term-close { display: none; }
    /* On a phone the mosaic's floating split buttons sat over the header, on top of the title and the buttons. */
    @media (max-width: 640px) { .term-grid.mosaic.mobile .leaf-ctrls { display: none; } }
    .term-body { position: relative; flex: 1; padding: 4px; overflow: hidden; min-height: 0; }
    .term-mount { height: 100%; }
    .term-body .xterm { height: 100%; }
    /* The launcher (Q24, phase 3's 3.12): the shared buttons inside the ds scope (term-launch carries it), and
       nothing that moves on its own. Empty shell, then "Claude": Chat (primary) and Terminal side by side, one button
       per mode (the skip-permissions shields are gone: every Claude starts able to switch to Bypass checks), and
       under them, 12 --t3, the mode a new one starts in (Settings › Chats). */
    .term-launch { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--s-3); height: 100%; color: var(--t3); }
    .term-launch .ds-btn { min-width: 190px; }
    .term-launch .term-agent-group { display: flex; flex-direction: column; align-items: center; gap: var(--s-2); margin-top: var(--s-1); padding: var(--s-4) var(--s-5); border: 1px solid var(--line); border-radius: var(--r-card); }
    .term-launch .term-agent-label { font-size: 12px; line-height: 1.5; color: var(--t3); }
    /* Explicit width, not 100%: the row's parent is shrink-to-fit. The two buttons share it evenly. */
    .term-launch .tl-row { display: flex; gap: var(--s-2); width: 300px; max-width: 100%; }
    .term-launch .tl-row .ds-btn { min-width: 0; height: var(--h-field); }
    .term-launch .tl-main { flex: 1 1 0; overflow: hidden; }
    .term-launch .tl-txt { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    .term-launch .tl-starts { max-width: 300px; font-size: 12px; line-height: 1.5; color: var(--t3); text-align: center; }
    .term-launch .tl-starts[hidden] { display: none; }
    /* The mode this project launched last (its title says so). */
    .term-launch .tl-last::after { content: ''; position: absolute; top: var(--s-1); right: var(--s-1); width: 6px; height: 6px; border-radius: 50%; background: var(--t2); pointer-events: none; }
    .term-launch .ds-btn--primary.tl-last::after { background: var(--bg0); }
    /* The resume chooser is the shell's (shl-cr in shell.css, phase 4). What stays here is the launch's own busy look. */
    /* Launching: the pressed button gets a spinner, the rest grey out. */
    button:disabled:not(.cr-busy) { cursor: default; }
    .term-launch button:disabled:not(.cr-busy) { opacity: 0.4; }
    /* Any button that spawns a terminal or chat, not just the resume choice. */
    button.cr-busy {
      position: relative; color: transparent !important;
    }
    button.cr-busy svg, button.cr-busy .tl-txt { visibility: hidden; }
    button.cr-busy::after {
      content: ''; position: absolute; top: 50%; left: 50%;
      width: 14px; height: 14px; margin: -7px 0 0 -7px; box-sizing: border-box;
      border: 1.5px solid var(--line-2); border-top-color: var(--t2);
      border-radius: 50%; animation: crSpin 0.7s linear infinite;
    }
    /* On the white button it is dark, as ds-spin there. */
    button.ds-btn--primary.cr-busy::after { border-color: rgba(0,0,0,.2); border-top-color: var(--bg0); }
    @keyframes crSpin { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) {
      button.cr-busy::after { animation: none; }
    }
    /* Chat cells fill their body edge-to-edge (the renderer owns its own padding). */
    .term-cell[data-chat] .term-body { padding: 0; }
    .chat-mount { height: 100%; min-height: 0; }
    /* Runs on: the launcher's first choice, above everything (it applies to all three). A ds-seg as wide as the
       launch rows; it wraps in a narrow cell. */
    .term-launch .tl-where { display: flex; flex-direction: column; gap: var(--s-2); width: 300px; max-width: 100%; margin-bottom: var(--s-1); }
    .term-launch .tl-where[hidden] { display: none; }
    .term-launch .tl-where-label { font-size: 12px; line-height: 1.5; color: var(--t3); }
    .term-launch .tl-places { display: flex; flex-wrap: wrap; width: 100%; }
    .term-launch .tl-place { flex: 1 1 auto; min-width: 0; gap: 6px; }
    .term-launch .tl-place .ic { width: 13px; height: 13px; flex: none; }
    .term-launch .tl-place .tl-pname { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .term-launch .tl-where-hint { font-size: 12px; line-height: 1.5; color: var(--t3); }
    .term-launch .tl-where-hint[hidden] { display: none; }
    /* Collaborator: everything the owner has that they must not. Hidden with a
       class rather than removed, so one place decides and nothing else has to
       remember. Presentation only — the server refuses these regardless. */
    body.is-collab .collab-hide { display: none !important; }
    /* A collaborator's only way into the CLI is Chat. The shell and terminal
       launchers hit routes that refuse them: offering them is offering a dead end. */
    body.is-collab [data-action="add-project"], body.is-collab .shl-empty__s,
    body.is-collab .term-launch .btn-shell,
    body.is-collab .term-launch [data-mode="normal"] { display: none !important; }

    /* "+ new terminal" lives in the tab bar (next to the Terminal tab) to save
       space instead of floating over the terminals. */
    .term-drop-line { width: 3px; align-self: stretch; background: var(--accent); border-radius: 2px; flex-shrink: 0; }

    /* ─── Live panel headers (phase 2, Web chat) ───
       The chat and terminal headers are panelHeadHtml's (ds-ph, docs/build/redesign-2.md 3.6). What is theirs alone:
       the kind's company (whose chat, Factory, the PC and its note), the long title, the rename field and the chat's
       folds. The fold numbers are panel widths (Q13: 591, 531, 496, 439, 396); the header is the container and is 19
       less than its panel (Design system README, 9), hence 572, 512, 477, 420, 377. Folded tools join the "…" as rows
       (shlPanelMore reads what is hidden). */
    /* No display here: ds.css's fold (under a panel of 520) and the phone hide the kind; this only lays out its parts. */
    :where(.term-head.ds-ph) .ds-ph__kind:not([hidden]) { align-items: center; gap: var(--s-1); min-width: 0; }
    @media (min-width: 641px) { @container ds-ph (min-width: 502px) { :where(.term-head.ds-ph) .ds-ph__kind { display: inline-flex; } } }
    /* The phone's header is the title, the state, "…" and Close (3.6, as Android): the kind is not drawn there. */
    @media (max-width: 640px) { :where(.term-head.ds-ph) .ds-ph__kind { display: none; } }
    .term-head.ds-ph .ds-ph__kind > * + *::before { content: "\\00b7"; margin-right: var(--s-1); color: var(--t3); }
    .term-collab-tag, .term-factory-tag { white-space: nowrap; color: var(--t2); }
    .term-collab-tag { max-width: 120px; overflow: hidden; text-overflow: ellipsis; }
    /* The PC a chat or terminal runs on: its name (a click brings its changes back), dimmed while it is away. */
    .term-pc-tag {
      display: inline-flex; align-items: center; gap: var(--s-1); max-width: 170px; margin: 0; padding: 0; border: 0; border-radius: var(--r-ctl);
      background: none; color: var(--t2); font: inherit; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer;
    }
    .term-pc-tag .ic { width: 12px; height: 12px; flex: none; }
    @media (hover: hover) { .term-pc-tag:hover { color: var(--t1); } }
    .term-pc-tag:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    .term-pc-tag.off { color: var(--t3); }
    .term-pc-tag.busy { opacity: 0.6; cursor: progress; }
    .term-pc-note { min-width: 0; max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--t3); }
    /* A title has two forms: short (20 characters) and long (50). Where the panel is 560 or wider (and never on a
       phone) the long one is drawn from its attribute; the short text stays in the element (rename reads it). */
    @media (min-width: 641px) {
      @container ds-ph (min-width: 542px) {
        .term-head .ds-ph__title[data-long] { font-size: 0; }
        .term-head .ds-ph__title[data-long]::after { content: attr(data-long); font-size: 13px; }
      }
    }
    /* Renaming: the shared field in the title's place, at the header's small height. */
    .term-head .shl-lh-rename { flex: 0 1 240px; min-width: 120px; height: var(--h-sm); }
    /* The chat's folds (Q13). The title keeps its room by the tools folding first (it is the one item that shrinks);
       a fixed 120 floor left a short title ("Chat") standing in an empty 120 box, so it is not written. */
    @container ds-ph (max-width: 572px) { .term-cell[data-chat="1"] .shl-lh-font, .term-cell[data-chat="1"] .pane-pin, .term-cell[data-chat="1"] .term-full { display: none; } .fac-dchat > .ds-ph .shl-lh-font, .fac-dchat > .ds-ph .pane-pin, .fac-dchat > .ds-ph .term-full { display: none; } }
    @container ds-ph (max-width: 512px) { .term-cell[data-chat="1"] .ds-ph__kind { display: none; } }
    @container ds-ph (max-width: 477px) { .term-cell[data-chat="1"] .ds-ph__state .shl-ph__word { display: none; } }
    @container ds-ph (max-width: 420px) { .term-cell[data-chat="1"] .chat-secrets-btn { display: none; } .fac-dchat > .ds-ph .chat-secrets-btn { display: none; } }
    /* Last, under a panel of 396, the title gives way with an ellipsis (the design's fifth fold, Panels): it is the one
       item that shrinks, and here it may shrink to nothing but its ellipsis; Agents and Background commands stay. */
    @container ds-ph (max-width: 377px) { .term-cell[data-chat="1"] .ds-ph__title { flex: 0 1 auto; min-width: 1.5em; overflow: hidden; text-overflow: ellipsis; } }

    /* ─── Interactive browser panel ─── */

    /* ─── Mosaic layout (desktop) ─── */
    /* Overflow-x:auto so that once panes hit their min-width the row scrolls
       horizontally instead of squashing further. */
    .term-grid.mosaic { display: flex; overflow-x: auto; overflow-y: hidden; padding: 6px; }
    /* The phone shows one panel full width: no space round it (3.8). */
    @media (max-width: 640px) { .term-grid.mosaic, .term-grid { padding: 0; gap: 0; } }
    /* The root node (leaf OR split) always grows to fill the grid — so a single
       panel takes the full width + height, never compact. */
    .term-grid.mosaic > .mosaic-leaf,
    .term-grid.mosaic > .mosaic-split { flex: 1 1 0; }
    /* Nested splits get an inline flex from their proportion; align-items:stretch
       fills the cross axis. */
    .mosaic-split { display: flex; flex: 1 1 0; min-width: 0; min-height: 0; }
    .mosaic-split.row { flex-direction: row; }
    /* Only while a size change is being eased in (see mosaicResizeInPlace):
       left on, it would make dragging a divider lag behind the pointer. */
    .term-grid.mosaic-easing .mosaic-split > .mosaic-leaf,
    .term-grid.mosaic-easing .mosaic-split > .mosaic-split { transition: flex-grow 0.22s cubic-bezier(.2,.7,.2,1), flex-basis 0.22s cubic-bezier(.2,.7,.2,1); }
    .mosaic-split.col { flex-direction: column; }
    .mosaic-leaf { position: relative; display: flex; min-width: 0; min-height: 0; overflow: hidden; }
    .mosaic-leaf > .term-cell { flex: 1 1 0; min-width: 0; min-height: 0; }
    /* Desktop: every pane has a min-width floor; splits size to their content so
       the grid scrolls when the floors exceed the viewport. (Mobile overrides
       these with full-width snap columns.) */
    /* contain:inline-size makes a leaf's min-content its 340px floor and nothing
       more. Without it, one unbreakable line anywhere inside (a long command,
       a <pre>) became the split's min-content, every pane widened together,
       and the row ran off the right edge even with room for all of them. */
    .term-grid.mosaic:not(.mobile) .mosaic-leaf { min-width: 340px; contain: inline-size; }
    .term-grid.mosaic:not(.mobile) .mosaic-split { min-width: min-content; }
    .mosaic-gutter { flex: 0 0 7px; position: relative; z-index: 3; touch-action: none; }
    /* Parked pane (phase 4, docs/build/redesign-4.md 3.1). The body is the parked card's host (ds-pk-host, ds.css):
       the transcript, or the terminal's last screen, above at 45% with its fade (ds-pk-log: no blur, no filter), the
       parked card (CrundiDS.parkedCard) in the composer's place. Peeking (pk-peek on the cell, is-peek on the body) the
       transcript is whole, selectable and scrollable, and the chat's own composer shows under the peek strip.
       Until the copy comes (or with none) a few still ghost lines stand in. Nothing here moves. */
    .parked-cell .term-body.ds-pk-host { display: flex; flex-direction: column; position: relative; overflow: hidden; padding: 0; }
    .parked-cell .pk-view .xterm { height: 100%; padding: 4px 6px; }
    .parked-cell.pk-peek .pk-view { user-select: text; }
    .parked-cell .pk-ghost { display: flex; flex-direction: column; gap: var(--s-3); max-width: 820px; margin: 0 auto; padding: var(--s-4); }
    .parked-cell .pk-ghost > i { display: block; width: 92%; height: 10px; border-radius: 5px; background: var(--bg3); }
    .parked-cell .pk-ghost > i:nth-child(2n) { width: 64%; }
    .parked-cell .pk-ghost > i:nth-child(3n) { width: 78%; }
    /* A divider next to a pinned pane does not move it. */
    .mosaic-split > .mosaic-gutter.locked { cursor: not-allowed; }
    .mosaic-gutter.locked::after { opacity: 0.4; }
    /* Pin button: desktop mosaic only, where sizes are pixels on screen. */
    .term-grid:not(.mosaic) .pane-pin.ds-ph__tool, .term-grid.mosaic.mobile .pane-pin.ds-ph__tool { display: none; }
    .pane-pin .ic { width: 13px; height: 13px; }
    .term-cell.pinned .pane-pin.ds-ib { color: var(--t1); background: var(--bg3); }
    .term-cell.pinned .pane-pin .ic { transform: rotate(-30deg); }
    .mosaic-split.row > .mosaic-gutter { cursor: col-resize; }
    .mosaic-split.col > .mosaic-gutter { cursor: row-resize; }
    .mosaic-gutter::after { content: ''; position: absolute; background: var(--line-2); transition: background-color var(--t-fast) var(--ease); }
    .mosaic-split.row > .mosaic-gutter::after { top: 0; bottom: 0; left: 3px; width: 1px; }
    .mosaic-split.col > .mosaic-gutter::after { left: 0; right: 0; top: 3px; height: 1px; }
    .mosaic-gutter:hover::after, body.mosaic-resizing .mosaic-gutter::after { background: var(--t3); }
    .mosaic-empty {
      flex: 1 1 0; position: relative; margin: 3px; display: flex; flex-direction: column; gap: 10px;
      align-items: center; justify-content: center; border: 1px dashed var(--line-2);
      border-radius: var(--r-panel); color: var(--t3); font-size: 13px;
    }
    .mosaic-empty.drop-hover { border-color: var(--t2); color: var(--t1); background: var(--bg2); }
    /* Inline panel launcher inside an empty leaf. */
    .mosaic-empty .me-chips {
      display: flex; flex-wrap: wrap; gap: 6px; justify-content: center;
      max-width: 300px; margin-bottom: 2px;
    }
    .mosaic-empty .me-acts { display: flex; gap: 6px; }
    /* per-leaf split controls (hover) */
    .leaf-ctrls { position: absolute; top: 3px; left: 50%; transform: translateX(-50%); z-index: 6; display: flex; gap: 3px; opacity: 0; transition: opacity 0.12s; }
    .mosaic-leaf:hover .leaf-ctrls { opacity: 1; }
    .leaf-ctrls button {
      display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 20px;
      padding: 0; cursor: pointer; border: 1px solid var(--line-2); background: var(--bg2);
      color: var(--t2); border-radius: 6px;
    }
    @media (hover: hover) { .leaf-ctrls button:hover { background: var(--bg3); color: var(--t1); } }
    .leaf-ctrls button:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
    .leaf-ctrls button .lay-ic { width: 14px; height: 11px; }
    body.mosaic-cell-drag .mosaic-leaf { outline: 1px dashed var(--line-2); outline-offset: -2px; }
    body.mosaic-cell-drag .mosaic-leaf.drop-hover { outline: 2px solid var(--accent); }
    /* ── Mobile mosaic: horizontal scroll of fixed full-width columns that snap;
       only the rows (vertical splits) inside a column are resizable. ── */
    /* Force horizontal layout — override the flat-stack flex-direction:column the
       mobile media query sets on .term-grid (else a column grid collapses panes). */
    .term-grid.mosaic.mobile { flex-direction: row; overflow: hidden; }
    /* The single root node (leaf OR split) always fills the grid — so a
       non-split column takes the full width AND height. */
    .term-grid.mosaic.mobile > .mosaic-leaf,
    .term-grid.mosaic.mobile > .mosaic-split { flex: 1 1 auto !important; min-width: 0; min-height: 0; }
    /* A top-level ROW split is the horizontal snap-scroller of full-width columns. */
    /* No finger swipes between them (owner's try, issue 5): a strip chip brings its column in (shlShowCell). */
    .term-grid.mosaic.mobile > .mosaic-split.row { overflow-x: hidden; scroll-snap-type: x mandatory; scrollbar-width: none; }
    .term-grid.mosaic.mobile > .mosaic-split.row::-webkit-scrollbar { display: none; }
    .term-grid.mosaic.mobile > .mosaic-split.row > .mosaic-leaf,
    .term-grid.mosaic.mobile > .mosaic-split.row > .mosaic-split {
      flex: 0 0 100% !important; min-width: 100%; scroll-snap-align: start;
    }
    /* No horizontal (between-column) resizing anywhere on mobile — only rows. */
    .term-grid.mosaic.mobile .mosaic-split.row > .mosaic-gutter { display: none; }
    /* Pane split controls have no hover on touch — always show them. */
    .term-grid.mosaic.mobile .leaf-ctrls { opacity: 1; }

    /* Workbench panel cells (Files / Git / Kanban / Mindmap embedded in the grid).
       The real tab-panel node is relocated into .wb-cell-body while the Workbench
       tab is active, then parked back to its tab slot when you leave. */
    .term-cell.wb-cell .term-body { padding: 0; overflow: hidden; }
    .wb-cell-body { overflow: hidden; }
    /* Files: the panel's own header has Refresh. */
    .wb-embedded .fl-ref { display: none; }
    .wb-cell-body > .tab-panel.wb-embedded {
      display: flex !important; flex-direction: column;
      position: absolute; inset: 0; overflow: auto; -webkit-overflow-scrolling: touch;
    }

    .terminal-placeholder {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      height: 100%;
      color: var(--t3);
      gap: var(--s-4);
    }
    /* ─── Tab Bar ─── the tabs are .shl-tabs (src/design-system/shell.css). */

    /* ─── Tab Panels ─── */
    .tab-panel { display: none; flex: 1; overflow: auto; }
    /* Notes: the tab and the panes host crundi-notes.js, which scrolls itself (src/design-system/notes.css). */
    .notes-tab { overflow: hidden; }
    .widgets-tab, .settings-tab { overflow: hidden; }
    /* Services, Docker, Homepool, Workers: each view (ds-view) scrolls its own page, so its bar stays put. */
    #services-panel, #docker-panel, #homepool-panel, #workers-panel { overflow: hidden; }
    /* Factories: crundi-factories.js scrolls its own body; the editor and live graph fill it. */
    .factories-tab { overflow: hidden; }
    .factories-tab.visible { display: flex; flex-direction: column; }
    .factory-panel { overflow-y: auto; }
    .tab-btn.dk-absent { display: none !important; }
    .wb-cell-body.nt-cell-body { overflow: hidden; }
    .tab-panel.visible { display: flex; flex-direction: column; }

    /* The short message (toast) is the design system's: ds-toast, app/vendor/crundi-toast.js. */

    /* ─── Git Panel & Files Panel layout ─── */
    .git-panel, .files-panel { flex-direction: column; height: 100%; overflow: hidden; }

    /* The Files tab, its file windows and the menus are the design system's: src/design-system/files.css, ds.css. */
    body.file-dragging iframe { pointer-events: none !important; }

    /* ─── Terminal overlays (outside media query) ─── */
    .term-select-overlay {
      position: absolute; inset: 0; z-index: 10;
      overflow: auto; -webkit-overflow-scrolling: touch;
      white-space: pre; font-family: var(--mono); font-size: 14px;
      line-height: 1.2; color: var(--t1);
      background: var(--bg0); padding: 4px;
      user-select: text; -webkit-user-select: text;
      display: none;
    }
    .term-select-overlay.visible { display: block; }
    /* Select (a ds-btn--sm) and Scroll to bottom (a ds-ib), over a terminal's output. Select is where the key
       tools are (a phone or a touch screen), as the hold ring is. */
    .term-select-toggle { display: none; position: absolute; top: 8px; right: 8px; z-index: 11; }
    .term-select-toggle.active { background: var(--t1); color: var(--bg0); }
    @media (max-width: 640px), (pointer: coarse) { .term-select-toggle { display: inline-flex; } }
    .term-scroll-bottom { display: none; position: absolute; bottom: 16px; left: 50%; transform: translateX(-50%); z-index: 11; background: var(--bg2); border: 1px solid var(--line-2); }
    .term-scroll-bottom.visible { display: inline-flex; }
    /* Phone: the panels are stacked (All stacked) with a floor on their height; a lone one still fills the space.
       One at a time is the mosaic's phone form (.term-grid.mosaic.mobile). */
    @media (max-width: 640px) {
      .term-grid { flex-direction: column; overflow-x: hidden; overflow-y: auto; }
      /* flex-basis 0 (not auto) so cell height is driven by available space + the
         min-height floor, NOT by xterm content — otherwise bumping the font size
         makes the terminal taller and grows the whole container. */
      .term-cell { min-width: 0; min-height: 320px; flex: 1 0 0; }
      .term-drop-line { width: auto; height: 3px; }
    }

    /* ─── Kanban ─── */
    .kanban-panel { padding: 0; container-type: inline-size; }
    /* The board itself: src/design-system/kanban.css (kan-, phase 7a). */

    /* Schedule: app/vendor/crundi-schedule.js, which scrolls its own list and editor (src/design-system/schedule.css). */
    .schedule-panel { padding: 0; overflow: hidden; }

    /* Mindmap: app/vendor/crundi-mindmap.js; Media: crundi-media.js (their own stylesheets, src/design-system). */
    /* Cru pointing at something on the page (show_in_crundi) */
    #cru-spot { position: fixed; z-index: 2147483000; pointer-events: none; border: 2px solid var(--accent); border-radius: 10px; box-shadow: 0 0 0 4px color-mix(in srgb, var(--accent) 20%, transparent); }
    #cru-spot-note { position: fixed; z-index: 2147483001; pointer-events: none; max-width: 320px; padding: var(--s-2) var(--s-3); border-radius: var(--r-card); background: var(--bg2); border: 1px solid var(--line-2); color: var(--t1); font: 400 13px/1.5 var(--sans); box-shadow: var(--shadow-float); display: flex; gap: var(--s-2); align-items: baseline; }
    #cru-spot-note b { color: var(--accent); font-weight: 500; flex: none; }
    /* What a jump landed on, ringed once and let go. */
    .jump-flash { animation: jumpFlash 2.2s ease-out; }
    @keyframes jumpFlash {
      0%, 60% { box-shadow: 0 0 0 2px var(--accent); }
      100% { box-shadow: 0 0 0 0 transparent; }
    }
    /* ─── Drag & drop (kanban cards; mouse + long-press touch) ─── */
    .drag-clone { box-shadow: var(--shadow-float); pointer-events: none; }
    body.dragging-active, body.dragging-active * { cursor: grabbing !important; }
    body.dragging-active { user-select: none; -webkit-user-select: none; }

    /* ─── Scrollbar ─── */
    ::-webkit-scrollbar { width: 6px; height: 6px; }
    ::-webkit-scrollbar-track { background: transparent; }
    ::-webkit-scrollbar-thumb { background: var(--line-2); border-radius: 3px; }
    ::-webkit-scrollbar-thumb:hover { background: var(--t3); }

  </style>
</head>
<body>
  <!-- ─── Start-up screen ─── -->
  <div id="boot" class="ds ar-boot" role="status" aria-live="polite">
    ${miniSvg('bt', 'cb-load', 'Crundi is loading')}
    ${wordSvg()}
    <div class="ar-boot__note" id="boot-note"></div>
  </div>
  <!-- ─── Signing in, the first run ─── the screens are drawn in the column by app/vendor/crundi-signin.js. -->
  <div id="login-screen" class="ds ar-in">
    <div class="ar-in__mark">
      ${miniSvg('lg', '', 'Crundi')}
      ${wordSvg()}
    </div>
    <div class="ar-col"></div>
  </div>

  <!-- ─── Main App ─── -->
  <div id="app" class="shl-app">
    <!-- ─── The shell: top bar (docs/build/redesign-2.md 3.1). Icons are drawn by shlPaintIcons at start-up. ─── -->
    <header class="ds shl-top topbar" id="topbar">
      <button type="button" class="shl-mark logo" id="shl-mark" data-action="voice-open" title="Talk to Cru" aria-label="Talk to Cru"><span class="shl-mark__in">${headSvg('tb')}</span><span class="shl-mark__un" aria-hidden="true"></span></button>
      <div class="shl-where">
        <span class="shl-word" id="shl-word">crundi</span><span class="shl-slash" aria-hidden="true">/</span>
        <button type="button" class="shl-proj" id="shl-proj" data-action="shl-proj" aria-haspopup="menu" aria-expanded="false" title="Switch project"><span class="ds-pic ds-pic--16" id="shl-proj-pic" aria-hidden="true"></span><span class="shl-proj__n" id="current-project">No project</span><span class="shl-proj__wt" id="current-worktree" hidden></span><i data-ic="chevron-down"></i></button>
      </div>
      <button type="button" class="shl-search" id="shl-search" data-action="jump-open" title="Jump to a panel, card or chat" aria-label="Jump to a panel, card or chat"><i data-ic="search"></i><span class="shl-search__t">Jump to a panel, card or chat</span><kbd class="ds-kbd" id="shl-search-k">Ctrl K</kbd></button>
      <span class="shl-fill" aria-hidden="true"></span>
      <span class="wf-chips shl-chips" id="wg-chips" hidden></span>
      <button type="button" class="shl-chipfold" id="shl-chipfold" data-action="shl-chipfold" aria-haspopup="menu" aria-expanded="false" title="Widgets" hidden><span class="ds-dot ds-dot--warn" id="shl-chipfold-dot" aria-hidden="true" hidden></span><span class="shl-chipfold__l">Widgets</span><span class="shl-chipfold__n" id="shl-chipfold-n"></span></button>
      <button type="button" class="ds-btn ds-btn--sm shl-collab" id="collab-push" data-action="collab-push" title="Push your branch so the owner can see it" hidden><i data-ic="upload"></i><span>Push</span></button>
      <button type="button" class="ds-btn ds-btn--sm shl-collab" id="collab-merge" data-action="collab-merge" title="Ask the owner to merge your branch" hidden><i data-ic="git-branch"></i><span>Ask to merge</span></button>
      <span class="shl-tg" id="tg-badge" title="The Telegram bot is set up but not connected" hidden>Telegram offline</span>
      <button type="button" class="ds-ib ds-ib--count shl-appr" id="approvals-btn" data-action="approvals-toggle" title="Things waiting on you" aria-label="Things waiting on you" aria-haspopup="dialog" aria-expanded="false" hidden><i data-ic="shield"></i><span class="ds-ib__n" id="approvals-count">0</span></button>
      <button type="button" class="ds-meters shl-meters" id="shl-meters" data-action="usage-open" aria-haspopup="dialog" title="Claude usage: loading"></button>
      <span class="shl-sep" aria-hidden="true"></span>
      <button type="button" class="ds-conn shl-conn" id="conn-badge" data-action="conn-open" aria-haspopup="dialog" aria-expanded="false" title="Connection"><span class="ds-dot ds-dot--warn" id="shl-conn-dot"></span><span class="ds-conn__t" id="shl-conn-t">Connecting</span></button>
      <div class="shl-win" id="win-controls" style="display:none">
        <button type="button" class="ds-ib" onclick="window.api?.minimize()" title="Minimize" aria-label="Minimize"><i data-ic="minus"></i></button>
        <button type="button" class="ds-ib" onclick="window.api?.maximize()" title="Maximize" aria-label="Maximize"><i data-ic="square"></i></button>
        <button type="button" class="ds-ib shl-win__x" onclick="window.api?.close()" title="Close" aria-label="Close"><i data-ic="x"></i></button>
      </div>
      <div class="ds-reconn" id="reconn-line" aria-hidden="true" hidden></div>
      <span class="shl-sr" id="reconn-say" role="status" aria-live="polite"></span>
    </header>
    <!-- Things waiting on you: a dialog under its button (desktop), a sheet on the phone. -->
    <div class="ds shl-appr-panel appr-panel" id="appr-panel" role="dialog" aria-label="Things waiting on you" hidden></div>
    <div class="main-layout">
      <!-- ─── The rail (3.3): a picture per project; the names toggle widens it to a list ─── -->
      <nav class="ds ds-rail shl-rail sidebar" id="sidebar" aria-label="Projects">
        <div class="shl-rail__list" id="project-list"></div>
        <button type="button" class="ds-rail__it ds-rail__add shl-rail__add" data-action="add-project" title="Add project" aria-label="Add project"><i data-ic="plus"></i><span class="shl-rail__name">Add project</span></button>
        <div class="ds-rail__foot shl-rail__foot">
          <button type="button" class="ds-ib" id="app-settings-btn" data-action="app-settings" title="Settings for the app on this phone" aria-label="App settings" style="display:none"><i data-ic="settings"></i></button>
          <button type="button" class="ds-ib shl-names" id="shl-names" data-action="shl-names" title="Show project names" aria-label="Show project names" aria-pressed="false"><i data-ic="chevrons-left"></i></button>
          <button type="button" class="ds-ib inbox-btn" id="inbox-btn" data-ibx="show" title="Inbox" aria-label="Inbox"><i data-ic="mail"></i><span class="ds-count inbox-badge" id="inbox-badge" style="display:none">0</span></button>
        </div>
      </nav>
      <div class="terminal-area">
        <!-- ─── Tabs (3.5): the project's, then This server's; what does not fit folds into More ─── -->
        <div class="ds ds-tabs shl-tabs tab-bar" id="tab-bar" role="tablist" aria-label="Tabs">
          <button type="button" class="ds-tab tab-btn active" role="tab" aria-selected="true" data-tab="workbench" title="Workbench"><i data-ic="terminal"></i><span class="tab-label">Workbench</span></button>
          <button type="button" class="ds-ib shl-tabs__add" id="tab-add-term" data-action="wb-add-menu" title="Add to the workbench" aria-label="Add to the workbench" aria-haspopup="menu" aria-expanded="false" style="display:none;"><i data-ic="plus"></i></button>
          <button type="button" class="ds-tab tab-btn" role="tab" aria-selected="false" data-tab="git" data-grp="project" title="Git"><i data-ic="git-branch"></i><span class="tab-label">Git</span></button>
          <button type="button" class="ds-tab tab-btn" role="tab" aria-selected="false" data-tab="files" data-grp="project" title="Files"><i data-ic="folder"></i><span class="tab-label">Files</span></button>
          <button type="button" class="ds-tab tab-btn" role="tab" aria-selected="false" data-tab="kanban" data-grp="project" title="Kanban"><i data-ic="kanban"></i><span class="tab-label">Kanban</span></button>
          <button type="button" class="ds-tab tab-btn" role="tab" aria-selected="false" data-tab="notes" data-grp="project" title="Notes"><i data-ic="note"></i><span class="tab-label">Notes</span></button>
          <button type="button" class="ds-tab tab-btn" role="tab" aria-selected="false" data-tab="mindmap" data-grp="project" title="Mindmap"><i data-ic="mindmap"></i><span class="tab-label">Mindmap</span></button>
          <button type="button" class="ds-tab tab-btn" role="tab" aria-selected="false" data-tab="media" data-grp="project" title="Media"><i data-ic="images"></i><span class="tab-label">Media</span></button>
          <button type="button" class="ds-tab tab-btn" role="tab" aria-selected="false" data-tab="widgets" data-grp="project" title="Widgets built by Claude"><i data-ic="grid"></i><span class="tab-label">Widgets</span></button>
          <button type="button" class="ds-tab tab-btn" role="tab" aria-selected="false" data-tab="factories" data-grp="project" title="Factories: teams of Claude employees"><i data-ic="factory"></i><span class="tab-label">Factories</span><span class="shl-tab__n" id="factory-badge" style="display:none"></span></button>
          <button type="button" class="ds-tab tab-btn" role="tab" aria-selected="false" data-tab="schedule" data-grp="project" title="Schedule"><i data-ic="clock"></i><span class="tab-label">Schedule</span></button>
          <span class="shl-tabs__grp" id="shl-tabs-grp" aria-hidden="true">This server</span>
          <button type="button" class="ds-tab tab-btn" role="tab" aria-selected="false" data-tab="services" data-grp="server" title="Services"><i data-ic="server"></i><span class="tab-label">Services</span></button>
          <button type="button" class="ds-tab tab-btn" role="tab" aria-selected="false" data-tab="docker" data-grp="server" title="Docker"><i data-ic="docker"></i><span class="tab-label">Docker</span></button>
          <button type="button" class="ds-tab tab-btn" role="tab" aria-selected="false" data-tab="homepool" data-grp="server" title="Homepool: where traffic leaves from"><i data-ic="homepool"></i><span class="tab-label">Homepool</span></button>
          <button type="button" class="ds-tab tab-btn" role="tab" aria-selected="false" data-tab="workers" data-grp="server" title="Workers: your PCs that do heavy work for this server"><i data-ic="workers"></i><span class="tab-label">Workers</span></button>
          <button type="button" class="ds-tab tab-btn" role="tab" aria-selected="false" data-tab="browsers" data-grp="server" title="Browsers"><i data-ic="globe"></i><span class="tab-label">Browsers</span></button>
          <button type="button" class="ds-tab tab-btn" role="tab" aria-selected="false" data-tab="info" data-grp="server" title="Info"><i data-ic="info"></i><span class="tab-label">Info</span></button>
          <button type="button" class="ds-tab tab-btn" role="tab" aria-selected="false" data-tab="secrets" data-grp="server" title="Secrets"><i data-ic="lock"></i><span class="tab-label">Secrets</span><span class="shl-tab__n" id="secret-badge" style="display:none"></span></button>
          <button type="button" class="ds-tab tab-btn" role="tab" aria-selected="false" data-tab="settings" data-grp="server" title="Settings"><i data-ic="settings"></i><span class="tab-label">Settings</span><span class="ds-dot ds-dot--ok shl-tab__dot" id="update-badge" style="display:none" title="Update available"></span></button>
          <button type="button" class="ds-tab shl-tabs__more" id="shl-tabs-more" data-action="shl-tabs-more" aria-haspopup="menu" aria-expanded="false" title="More tabs" hidden><i data-ic="grid"></i><span>More</span><span class="ds-dot shl-tab__dot" id="shl-more-mark" hidden></span><i data-ic="chevron-down"></i></button>
          <span class="shl-tabs__sp" aria-hidden="true"></span>
          <button type="button" class="ds-tab brd-toggle" id="brd-toggle" title="Browser (desktop app)" style="display:none"><i data-ic="globe"></i><span class="tab-label">Browser</span></button>
        </div>
        <!-- The + menu (3.12) and its Layout submenu: ds-menus, opened by CrundiDS.openMenu. -->
        <div class="ds-menu shl-addmenu" id="wb-add-menu" role="menu" aria-label="Add to the workbench" hidden>
          <button type="button" class="ds-mi" role="menuitem" data-action="wb-add" data-kind="terminal"><i data-ic="terminal"></i><span class="ds-mi__body"><span class="ds-mi__title">Terminal</span></span></button>
          <button type="button" class="ds-mi" role="menuitem" data-action="wb-add" data-kind="files"><i data-ic="folder"></i><span class="ds-mi__body"><span class="ds-mi__title">Files</span></span></button>
          <button type="button" class="ds-mi" role="menuitem" data-action="wb-add" data-kind="git"><i data-ic="git-branch"></i><span class="ds-mi__body"><span class="ds-mi__title">Git</span></span></button>
          <button type="button" class="ds-mi" role="menuitem" data-action="wb-add" data-kind="kanban"><i data-ic="kanban"></i><span class="ds-mi__body"><span class="ds-mi__title">Kanban</span></span></button>
          <button type="button" class="ds-mi" role="menuitem" data-action="wb-add" data-kind="notes"><i data-ic="note"></i><span class="ds-mi__body"><span class="ds-mi__title">Notes</span></span></button>
          <button type="button" class="ds-mi" role="menuitem" data-action="wb-add" data-kind="mindmap"><i data-ic="mindmap"></i><span class="ds-mi__body"><span class="ds-mi__title">Mindmap</span></span></button>
          <button type="button" class="ds-mi" role="menuitem" data-action="wb-add" data-kind="media"><i data-ic="images"></i><span class="ds-mi__body"><span class="ds-mi__title">Media</span></span></button>
          <button type="button" class="ds-mi" role="menuitem" data-action="wb-add" data-kind="factory" title="This project's factory run"><i data-ic="factory"></i><span class="ds-mi__body"><span class="ds-mi__title">Factory</span></span></button>
          <button type="button" class="ds-mi" role="menuitem" data-action="wb-add" data-kind="widget" title="Open a widget Claude built"><i data-ic="grid"></i><span class="ds-mi__body"><span class="ds-mi__title">Widget</span></span></button>
          <div class="ds-menu__sep" role="separator"></div>
          <button type="button" class="ds-mi" role="menuitem" data-action="wb-fit" title="Share the width out again so every pane fits the window (pinned panes keep their size)"><i data-ic="move"></i><span class="ds-mi__body"><span class="ds-mi__title">Share the width out again</span></span></button>
          <button type="button" class="ds-mi" role="menuitem" data-action="wb-layout-menu" aria-haspopup="menu"><i data-ic="grid"></i><span class="ds-mi__body"><span class="ds-mi__title">Layout</span></span><span class="ds-mi__value"><i data-ic="chevron-right"></i></span></button>
        </div>
        <div class="ds-menu shl-laymenu" id="wb-layout-menu" role="menu" aria-label="Layout" hidden>
          <button type="button" class="ds-mi" role="menuitem" data-action="wb-layout" data-mlayout="cols2"><svg class="lay-ic" viewBox="0 0 24 18" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="1" y="1" width="10" height="16" rx="1.5"/><rect x="13" y="1" width="10" height="16" rx="1.5"/></svg><span class="ds-mi__body"><span class="ds-mi__title">2 columns</span></span></button>
          <button type="button" class="ds-mi" role="menuitem" data-action="wb-layout" data-mlayout="cols3"><svg class="lay-ic" viewBox="0 0 24 18" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="1" y="1" width="6.3" height="16" rx="1.2"/><rect x="8.85" y="1" width="6.3" height="16" rx="1.2"/><rect x="16.7" y="1" width="6.3" height="16" rx="1.2"/></svg><span class="ds-mi__body"><span class="ds-mi__title">3 columns</span></span></button>
          <button type="button" class="ds-mi" role="menuitem" data-action="wb-layout" data-mlayout="cross4"><svg class="lay-ic" viewBox="0 0 24 18" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="1" y="1" width="10" height="7.5" rx="1.2"/><rect x="13" y="1" width="10" height="7.5" rx="1.2"/><rect x="1" y="9.5" width="10" height="7.5" rx="1.2"/><rect x="13" y="9.5" width="10" height="7.5" rx="1.2"/></svg><span class="ds-mi__body"><span class="ds-mi__title">2&#215;2 cross</span></span></button>
          <button type="button" class="ds-mi" role="menuitem" data-action="wb-layout" data-mlayout="left-right2"><svg class="lay-ic" viewBox="0 0 24 18" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="1" y="1" width="10" height="16" rx="1.2"/><rect x="13" y="1" width="10" height="7.5" rx="1.2"/><rect x="13" y="9.5" width="10" height="7.5" rx="1.2"/></svg><span class="ds-mi__body"><span class="ds-mi__title">Left + right split</span></span></button>
          <button type="button" class="ds-mi" role="menuitem" data-action="wb-layout" data-mlayout="top-bottom2"><svg class="lay-ic" viewBox="0 0 24 18" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="1" y="1" width="22" height="7.5" rx="1.2"/><rect x="1" y="9.5" width="10" height="7.5" rx="1.2"/><rect x="13" y="9.5" width="10" height="7.5" rx="1.2"/></svg><span class="ds-mi__body"><span class="ds-mi__title">Top + bottom split</span></span></button>
        </div>
        <!-- Kid mode's card and "A backup is due": over every tab, in a place of their own. -->
        <div class="ds shl-notices" id="shl-notices"></div>
        <div class="terminal-wrap tab-panel visible" data-panel="workbench">
          <!-- The phone's open-panels strip (3.8), on the Workbench only. -->
          <div class="ds ds-strip shl-strip" id="shl-strip" role="tablist" aria-label="Open panels" hidden></div>
          <div class="ds shl-empty terminal-placeholder" id="terminal-placeholder"></div>
          <div class="term-grid" id="term-grid" style="display:none;"></div>
          <input type="file" id="term-attach-input" hidden>
        </div>
        <div class="git-panel tab-panel" id="git-panel" data-panel="git"></div>
        <div class="files-panel tab-panel" id="files-panel" data-panel="files"></div>
        <div class="ds kanban-panel tab-panel" id="kanban-panel" data-panel="kanban"></div>
        <div class="notes-tab tab-panel" id="notes-panel" data-panel="notes"></div>
        <div class="tab-panel" id="secrets-panel" data-panel="secrets"></div>
        <div class="mindmap-panel tab-panel" id="mindmap-panel" data-panel="mindmap"></div>
        <div class="ds media-panel md-panel tab-panel" id="media-panel" data-panel="media"></div>
        <div class="widgets-tab tab-panel" id="widgets-panel" data-panel="widgets"></div>
        <div class="schedule-panel tab-panel" id="schedule-panel" data-panel="schedule"></div>
        <div class="tab-panel" id="services-panel" data-panel="services"></div>
        <div class="tab-panel" id="docker-panel" data-panel="docker"></div>
        <div class="tab-panel" id="homepool-panel" data-panel="homepool"></div>
        <div class="tab-panel" id="workers-panel" data-panel="workers"></div>
        <div class="tab-panel factories-tab" id="factories-panel" data-panel="factories"></div>
        <div class="factory-panel tab-panel" id="factory-panel" data-panel="factory"></div>
        <div class="tab-panel" id="browsers-panel" data-panel="browsers"></div>
        <div class="tab-panel" id="info-panel" data-panel="info"></div>
        <div class="settings-tab tab-panel" id="settings-panel" data-panel="settings"></div>
        <div class="inbox-panel tab-panel" id="inbox-panel" data-panel="inbox"></div>
      </div>
      <!-- The browser drawer (desktop app): beside the whole project area, below the top bar.
           Built by app/vendor/crundi-browser-drawer.js. Never re-rendered: its webviews must not move. -->
      <div class="brd-split shl-colsplit brd-closed" id="brd-split" title="Drag to resize; double-click to reset"></div>
      <aside class="brd brd-closed" id="brd" aria-label="Browser" aria-hidden="true"></aside>
      <!-- Cru docked as a side panel (phase 5, 3.3): at the window's edge, after the browser drawer, its own splitter
           before it. Shown only while Cru is open in its docked form; Cru draws into .shl-cru__host. -->
      <div class="shl-colsplit" id="shl-cru-split" role="separator" aria-orientation="vertical" aria-label="Cru's width" aria-valuemin="320" aria-valuemax="560" aria-valuenow="380" tabindex="0" title="Drag to resize; double-click to reset" hidden></div>
      <aside class="ds shl-cru shl-cru-dock" id="shl-cru-dock" aria-label="Cru" hidden><div class="shl-cru__host"></div></aside>
    </div>
    <!-- Cru floating under the mark (3.2), and on the phone over the whole screen with Back top left (3.4). -->
    <div class="ds shl-cru shl-cru-float" id="shl-cru-float" role="dialog" aria-label="Cru" hidden><div class="shl-cru__host"></div></div>
    <div class="ds shl-cru shl-cru-phone" id="shl-cru-phone" role="dialog" aria-label="Cru" hidden><div class="shl-cru__host"></div><button type="button" class="shl-cru-back" id="shl-cru-back" data-action="cru-back" title="Back" aria-label="Back"><i data-ic="arrow-left"></i></button></div>
    <!-- ─── The phone's bottom bar (3.8): Workbench, Kanban, Git, Inbox, More ─── -->
    <nav class="ds ds-nav shl-nav" id="shl-nav" aria-label="Sections">
      <button type="button" class="ds-nav__it" data-shl-nav="workbench" aria-current="page"><i data-ic="terminal"></i><span>Workbench</span></button>
      <button type="button" class="ds-nav__it" data-shl-nav="kanban"><i data-ic="kanban"></i><span>Kanban</span></button>
      <button type="button" class="ds-nav__it" data-shl-nav="git"><i data-ic="git-branch"></i><span>Git</span></button>
      <button type="button" class="ds-nav__it" data-shl-nav="inbox"><i data-ic="mail"></i><span>Inbox</span><span class="ds-count ds-nav__n" id="shl-nav-inbox-n" hidden></span></button>
      <button type="button" class="ds-nav__it" data-shl-nav="more" aria-haspopup="dialog"><i data-ic="grid"></i><span>More</span></button>
    </nav>
  </div>


  <!-- The media viewer (#media-lightbox) and one card's or idea's media (#media-modal) are made by crundi-media.js. -->

  <!-- ─── Usage History Chart Modal ─── -->
  <div class="shl-usage" id="usage-modal">
    <div class="ds shl-usage__box" role="dialog" aria-modal="true" aria-labelledby="shl-usage-h">
      <div class="shl-usage__body" id="shl-usage-body">
        <h3 class="shl-usage__h" id="shl-usage-h">Usage</h3>
        <div class="shl-usage__meters" id="shl-usage-meters"></div>
        <div class="uc-controls">
          <span class="shl-usage__ctl"><span class="shl-usage__ctl-l" id="uc-metric-l">Window</span>
          <div class="ds-seg uc-seg uc-toggle" id="uc-metric" role="group" aria-labelledby="uc-metric-l" title="Show each window's line, one or both">
            <button type="button" class="ds-seg__item active" role="checkbox" aria-checked="true" data-metric="week">Week</button>
            <button type="button" class="ds-seg__item" role="checkbox" aria-checked="false" data-metric="five">5 hours</button>
          </div></span>
          <span class="shl-usage__ctl"><span class="shl-usage__ctl-l" id="uc-ranges-l">Range</span>
          <div class="ds-seg uc-seg" id="uc-ranges" role="radiogroup" aria-labelledby="uc-ranges-l" data-ds-roving>
            <button type="button" class="ds-seg__item" role="radio" aria-checked="false" data-range="5h">5h</button>
            <button type="button" class="ds-seg__item" role="radio" aria-checked="false" data-range="day">Day</button>
            <button type="button" class="ds-seg__item active" role="radio" aria-checked="true" data-range="week">Week</button>
            <button type="button" class="ds-seg__item" role="radio" aria-checked="false" data-range="month">Month</button>
          </div></span>
        </div>
        <div class="inf-ucw"><div id="uc-chart"></div><div class="inf-uc__tip" id="uc-tip"></div></div>
        <div class="inf-uc__legend" id="uc-legend"></div>
        <div class="shl-usage__models" id="shl-usage-models" hidden></div>
        <div class="shl-spend" id="uc-api" hidden>
          <div class="shl-spend__head"><span class="shl-spend__t ds-t-label">Claude API · voice assistant</span><span class="shl-spend__amt" id="uc-api-amount"></span></div>
          <div class="shl-spend__bar"><i id="uc-api-fill"></i></div>
          <div class="shl-spend__meta ds-t-meta" id="uc-api-meta"></div>
          <div class="shl-spend__warn ds-t-meta" id="uc-api-warn" hidden></div>
          <div class="shl-spend__meta ds-t-meta" id="uc-api-account" hidden></div>
        </div>
        <div class="shl-spend" id="uc-dg" hidden>
          <div class="shl-spend__head"><span class="shl-spend__t ds-t-label">Deepgram · voice assistant</span><span class="shl-spend__amt" id="uc-dg-amount"></span></div>
          <div class="shl-spend__bar"><i id="uc-dg-fill"></i></div>
          <div class="shl-spend__meta ds-t-meta" id="uc-dg-meta"></div>
          <div class="shl-spend__warn ds-t-meta" id="uc-dg-warn" hidden></div>
        </div>
      </div>
      <div class="shl-usage__foot"><button type="button" class="ds-btn" id="uc-close">Close</button></div>
    </div>
  </div>

  <script src="/vendor/xterm.js?v=${vendorTag('xterm.js')}"><\/script>
  <script src="/vendor/addon-fit.js?v=${vendorTag('addon-fit.js')}"><\/script>
  <script src="/vendor/codemirror.js?v=${vendorTag('codemirror.js')}"><\/script>
  <script src="/vendor/claude-chat.js?v=${vendorTag('claude-chat.js')}"><\/script>
  <script src="/vendor/crundi-chat-icons.js?v=${vendorTag('crundi-chat-icons.js')}"><\/script>
  <script src="/vendor/crundi-chat-homepool.js?v=${vendorTag('crundi-chat-homepool.js')}"><\/script>
  <script src="/vendor/crundi-secret-lock.js?v=${vendorTag('crundi-secret-lock.js')}"><\/script>
  <script src="/vendor/crundi-chat-secrets.js?v=${vendorTag('crundi-chat-secrets.js')}"><\/script>
  <script src="/vendor/crundi-pc-pull.js?v=${vendorTag('crundi-pc-pull.js')}"><\/script>
  <script src="/vendor/crundi-notes.js?v=${vendorTag('crundi-notes.js')}"><\/script>
  <script src="/vendor/crundi-schedule.js?v=${vendorTag('crundi-schedule.js')}"><\/script>
  <script src="/vendor/crundi-mindmap.js?v=${vendorTag('crundi-mindmap.js')}"><\/script>
  <script src="/vendor/crundi-media.js?v=${vendorTag('crundi-media.js')}"><\/script>
  <script src="/vendor/crundi-docker.js?v=${vendorTag('crundi-docker.js')}"><\/script>
  <script src="/vendor/crundi-homepool.js?v=${vendorTag('crundi-homepool.js')}"><\/script>
  <script src="/vendor/crundi-workers.js?v=${vendorTag('crundi-workers.js')}"><\/script>
  <script src="/vendor/crundi-forward-form.js?v=${vendorTag('crundi-forward-form.js')}"><\/script>
  <script src="/vendor/crundi-services.js?v=${vendorTag('crundi-services.js')}"><\/script>
  <script src="/vendor/crundi-browser-drawer.js?v=${vendorTag('crundi-browser-drawer.js')}"><\/script>
  <script src="/vendor/crundi-factories.js?v=${vendorTag('crundi-factories.js')}"><\/script>
  <script src="/vendor/crundi-factory-cards.js?v=${vendorTag('crundi-factory-cards.js')}"><\/script>
  <script src="/vendor/crundi-factory-bench.js?v=${vendorTag('crundi-factory-bench.js')}"><\/script>
  <script src="/vendor/crundi-diff.js?v=${vendorTag('crundi-diff.js')}"><\/script>
  <script src="/vendor/crundi-git.js?v=${vendorTag('crundi-git.js')}"><\/script>
  <script src="/vendor/crundi-worktrees.js?v=${vendorTag('crundi-worktrees.js')}"><\/script>
  <script src="/vendor/crundi-files.js?v=${vendorTag('crundi-files.js')}"><\/script>
  <script src="/vendor/crundi-inbox.js?v=${vendorTag('crundi-inbox.js')}"><\/script>
  <script src="/vendor/crundi-secrets.js?v=${vendorTag('crundi-secrets.js')}"><\/script>
  <script src="/vendor/crundi-browsers.js?v=${vendorTag('crundi-browsers.js')}"><\/script>
  <script src="/vendor/crundi-info.js?v=${vendorTag('crundi-info.js')}"><\/script>
  <script src="/vendor/crundi-widgets.js?v=${vendorTag('crundi-widgets.js')}"><\/script>
  <script src="/vendor/crundi-native-widgets.js?v=${vendorTag('crundi-native-widgets.js')}"><\/script>
  <script src="/vendor/crundi-whatsnew.js?v=${vendorTag('crundi-whatsnew.js')}"><\/script>
  <script src="/vendor/crundi-voice.js?v=${vendorTag('crundi-voice.js')}"><\/script>
  <script src="/vendor/crundi-phone.js?v=${vendorTag('crundi-phone.js')}"><\/script>
  <script src="/vendor/crundi-icons.js?v=${vendorTag('crundi-icons.js')}"><\/script>
  <script src="/vendor/crundi-ds.js?v=${vendorTag('crundi-ds.js')}"><\/script>
  <script src="/vendor/crundi-settings.js?v=${vendorTag('crundi-settings.js')}"><\/script>
  <script src="/vendor/crundi-settings-cru.js?v=${vendorTag('crundi-settings-cru.js')}"><\/script>
  <script src="/vendor/crundi-settings-store.js?v=${vendorTag('crundi-settings-store.js')}"><\/script>
  <script src="/vendor/crundi-kid.js?v=${vendorTag('crundi-kid.js')}"><\/script>
  <script src="/vendor/crundi-toast.js?v=${vendorTag('crundi-toast.js')}"><\/script>
  <script src="/vendor/crundi-signin.js?v=${vendorTag('crundi-signin.js')}"><\/script>
  <script src="/vendor/crundi-notices.js?v=${vendorTag('crundi-notices.js')}"><\/script>
  <script>
    // ─── The shell's breakpoints (docs/build/redesign-2.md 2.1) ───
    // One phone breakpoint for the whole shell, the design system's 640. The key tools and the hold ring follow
    // the device instead: a phone, or any touch screen without a mouse (a tablet in the desktop shell needs them).
    const PHONE_MQ = '(max-width: 640px)';
    const KEYS_MQ = '(max-width: 640px), (pointer: coarse)';
    const phoneMql = window.matchMedia(PHONE_MQ);
    const keysMql = window.matchMedia(KEYS_MQ);
    function isPhone() { return phoneMql.matches; }
    function wantsKeyTools() { return keysMql.matches; }

  (function() {
    'use strict';

    // ─── State ───
    let token = localStorage.getItem('crundi_token');
    let refreshToken = localStorage.getItem('crundi_refresh');
    // Inside the phone app, with a server that offers it, the app keeps this
    // page's login and renews it for every page it shows (PageLogin in the
    // app). The page then holds only the access token, in memory, and asks
    // the app for a new one over window.CrundiLogin, a channel only this
    // server's own frames can see. It never holds a refresh token, so no two
    // pages of the app can spend the same one: that is what used to get a
    // phone cut off as if its login had been stolen.
    const APP_LOGIN = !!window.CrundiLogin;
    if (APP_LOGIN) {
      token = null; refreshToken = null;
      // A login this page kept before (a password typed into an older
      // version) must not linger beside the app's.
      try { localStorage.removeItem('crundi_token'); localStorage.removeItem('crundi_refresh'); } catch (e) { /* no storage */ }
    }
    let appLoginSeq = 0;
    const appLoginWait = new Map();
    if (APP_LOGIN) {
      window.CrundiLogin.onmessage = (e) => {
        let m = null;
        try { m = JSON.parse(e.data); } catch (err) { return; }
        const done = m && appLoginWait.get(m.id);
        if (!done) return;
        appLoginWait.delete(m.id);
        done(m);
      };
    }
    /** Ask the app for the login: op "get" (what it has) or "renew". Resolves null if it does not answer. */
    function askAppLogin(op) {
      return new Promise((resolve) => {
        const id = 'l' + (++appLoginSeq);
        const timer = setTimeout(() => { appLoginWait.delete(id); resolve(null); }, 30000);
        appLoginWait.set(id, (m) => { clearTimeout(timer); resolve(m); });
        try { window.CrundiLogin.postMessage(JSON.stringify({ id, op, stale: token || '' })); }
        catch (err) { clearTimeout(timer); appLoginWait.delete(id); resolve(null); }
      });
    }
    function takeAppLogin(m) {
      if (!m || !m.token) return false;
      token = m.token;
      scheduleRefresh(m.expiresIn);
      return true;
    }
    // One shared in-flight refresh. Without this, a burst of concurrent 401s
    // would each rotate the refresh token; the second rotation would look like
    // a replay to the server and revoke the whole login.
    let refreshInFlight = null;
    let refreshTimer = null;
    // Another tab rotating the session writes the new tokens here. Picking them
    // up as they land keeps this tab from ever holding a spent copy.
    window.addEventListener('storage', (e) => {
      if (APP_LOGIN) return;
      if (e.key === 'crundi_refresh' && e.newValue) refreshToken = e.newValue;
      if (e.key === 'crundi_token' && e.newValue) token = e.newValue;
    });
    let appReady = false;   // set by showApp(); gates the 401 reload recovery

    function storeSession(d) {
      if (!d || !d.token) return false;
      // The app keeps the login: nothing of it goes into this page's storage.
      if (APP_LOGIN) { token = d.token; scheduleRefresh(d.expiresIn); return true; }
      token = d.token;
      localStorage.setItem('crundi_token', token);
      if (d.refreshToken) {
        refreshToken = d.refreshToken;
        localStorage.setItem('crundi_refresh', refreshToken);
      }
      scheduleRefresh(d.expiresIn);
      // Running inside the desktop app attached to a REMOTE server: hand it the
      // session so it can register as that server's native host and provide the
      // browser panel. Re-sent on every refresh, since the socket is built on
      // whichever token was current. No-op in a browser, or in the all-in-one
      // install where the server is reached over the parent process channel.
      try { window.api?.setServerToken?.(token); } catch (e) {}
      return true;
    }

    // Crundi's own pages embedded in this one (a factory transcript in the
    // live graph) borrow this page's sign-in rather than look for their own:
    // inside the phone app it is not in this page's storage at all.
    window.crundiFrameSession = { token: function () { return token || ''; }, renew: function () { return refreshSession(); } };

    function clearSession() {
      token = null; refreshToken = null;
      localStorage.removeItem('crundi_token');
      localStorage.removeItem('crundi_refresh');
      clearTimeout(refreshTimer);
    }

    // Renew a little before expiry so an idle tab rarely serves a 401 at all;
    // apiFetch's retry is the safety net for sleep/suspend, where timers stall.
    function scheduleRefresh(expiresIn) {
      clearTimeout(refreshTimer);
      const secs = Number(expiresIn);
      if (!secs || !isFinite(secs)) return;
      refreshTimer = setTimeout(refreshSession, Math.max(30, secs * 0.8) * 1000);
    }

    function refreshSession() {
      if (refreshInFlight) return refreshInFlight;
      if (APP_LOGIN) {
        refreshInFlight = askAppLogin('renew')
          .then(m => takeAppLogin(m))
          .then(ok => { refreshInFlight = null; return ok; });
        return refreshInFlight;
      }
      // Take the freshest token, not the one captured at page load. Another tab
      // may have rotated it since, and refreshInFlight only serialises refreshes
      // WITHIN this tab. Sending a copy a sibling already spent looked like a
      // leaked token to the server, which revoked the whole login — so simply
      // returning to a backgrounded tab could sign you out everywhere.
      const stored = localStorage.getItem('crundi_refresh');
      if (stored && stored !== refreshToken) refreshToken = stored;
      if (!refreshToken) return Promise.resolve(false);
      refreshInFlight = fetch('/api/auth/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      })
        .then(r => r.json())
        .then(d => (d && d.ok) ? storeSession(d) : false)
        .catch(() => false)
        .then(ok => { refreshInFlight = null; return ok; });
      return refreshInFlight;
    }
    let ws = null;
    // Multi-terminal state: each live terminal gets an xterm view; the unified
    // input box / tool buttons act on whichever terminal is focused. Pending
    // cells are client-only placeholders that show the launch buttons.
    const termViews = new Map();   // termId → { term, fit, mount, cellEl, scrollBtn }
    const chatViews = new Map();   // ui session id → CrundiChat view
    let focusedTermId = null;
    let pendingCells = [];         // local ids of un-launched cells for the current project
    let pendingProject = null;     // which project pendingCells belong to
    let lastTermSig = '';          // signature of the last-rendered server terminal set (skip redundant grid rebuilds)
    let wbCells = [];              // client-only workbench panel cells: { id, kind:'files'|'git', dir }
    let wbStateProject = null;     // which project wbCells/wbOrder belong to
    let wbOrder = [];             // unified display order of cell keys (live:/pend:/panel:) for the current project
    // Per-project workbench cell state (open panels, ordering, un-launched
    // placeholders), persisted so switching projects — or reloading — no longer
    // wipes the layout. The mosaic *tree* (splits/sizes) is stored separately in
    // crundi_wb_mosaic and references these cells by key, so both must survive.
    // A kept object as it is stored, or an empty one: what is there may be anything (a number, a list, null), and is
    // then as good as nothing kept (F224).
    function keptObject(key) {
      try { const v = JSON.parse(localStorage.getItem(key) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
    }
    let wbByProject = keptObject('crundi_wb_cells');
    function persistWbState() {
      if (wbStateProject != null) wbByProject[wbStateProject] = { cells: wbCells, order: wbOrder, pending: pendingCells };
      try { localStorage.setItem('crundi_wb_cells', JSON.stringify(wbByProject)); } catch { /* ignore */ }
    }
    // Save the outgoing project's workbench state and restore the incoming one.
    // Replaces the old "reset to empty on project change" behaviour.
    function syncWbStateProject() {
      if (wbStateProject === currentProject && pendingProject === currentProject) return;
      if (wbStateProject != null && wbStateProject !== currentProject) {
        wbByProject[wbStateProject] = { cells: wbCells, order: wbOrder, pending: pendingCells };
      }
      const s = wbByProject[currentProject] || {};
      // The browser is no longer a workbench pane (it is the drawer now).
      wbCells = Array.isArray(s.cells) ? s.cells.filter(c => c && c.kind !== 'browser' && !wbHidden(c.kind)) : [];
      wbOrder = Array.isArray(s.order) ? s.order.slice() : [];
      pendingCells = Array.isArray(s.pending) ? s.pending.slice() : [];
      wbStateProject = currentProject; pendingProject = currentProject;
      persistWbState();
    }
    // Where the person was in each project's workbench, on this device (crundi_wb_place): the panel shown one at a
    // time (the strip's chip), the chat or terminal in focus, how far the grid was scrolled, and a panel laid over
    // the whole screen. A reload, a restart of the server or a switch of project comes back to it. Written only when
    // one of them changes. A panel that is not there falls back to the usual choice (the first one), which is not
    // the person's and so is never written; when the panel does come (a widget's pane, whose list arrives later), it
    // is shown again unless they have gone somewhere else since.
    let wbPlaces = keptObject('crundi_wb_place');
    let wbFocusFell = false, shlShownFell = false;
    let wbCameTo = null, wbScrollWant = null, wbFullWant = '';   // what the project just opened has still to be put back
    function wbPlace(project) { const at = wbPlaces[project || currentProject]; return at && typeof at === 'object' ? at : {}; }
    function wbPlaceSet(patch, project) {
      const p = project || currentProject;
      if (!p) return;
      const at = wbPlace(p);
      if (Object.keys(patch).every(k => at[k] === patch[k] || (!at[k] && !patch[k]))) return;
      const next = Object.assign({}, at, patch);
      for (const k of Object.keys(next)) if (!next[k]) delete next[k];
      // Read again (kept here where the browser keeps nothing): another window of this browser may have written its own project.
      wbPlaces = Object.assign({}, wbPlaces, keptObject('crundi_wb_place'));
      wbPlaces[p] = next;
      try { localStorage.setItem('crundi_wb_place', JSON.stringify(wbPlaces)); } catch { /* private mode: kept for this page only */ }
    }
    // A link, a notification or Cru opens this chat: the workbench comes up at it, not at the place it was left at,
    // and a chat drawn for it opens at its newest message.
    function wbPlaceAim(project, tid) {
      wbPlaceSet({ shown: 'live:' + tid, focus: String(tid), full: '' }, project);
      if (!chatViews.has(tid) && window.CrundiChat) window.CrundiChat.place(tid, localStorage).set(null);
      if (project !== currentProject) return;
      if (paneFull.key && paneFull.key !== 'live:' + tid) setPaneFull(null, false);
      wbFullWant = ''; wbScrollWant = null;
    }
    function shlSetShown(key) { shlShownKey = key; shlShownFell = false; wbPlaceSet({ shown: key }); }
    // The kept panel is the shown one again whenever the shown one is only a stand-in for it.
    function shlShownKeep() {
      if (shlShownKey && !shlShownFell && shlPanelEl(shlShownKey)) return;
      const kept = String(wbPlace().shown || '');
      if (kept && shlPanelEl(kept)) { shlShownKey = kept; shlShownFell = false; }
    }
    function shlShownFallback(key) { shlShownKey = key; shlShownFell = true; }
    // Every redraw of the grid: the first one of a project puts the place back, at once and before anything is
    // painted; later ones only what was still to come. It never moves the keyboard's focus.
    function wbPlaceRestore(grid) {
      if (wbCameTo !== currentProject) {
        wbCameTo = currentProject;
        // What was shown, and which panels were there, belong to the project just left: a global widget's pane is in
        // both, and would else stay the shown one here, with every other panel taken for one just added (F224).
        shlShownKey = ''; shlShownFell = false; shlNarrowKeys = null; shlNarrowWk = false;
        const strip = document.getElementById('shl-strip');
        if (strip) { strip.__keys = null; strip.__seen = null; strip.__launched = 0; }
        const at = wbPlace();
        wbScrollWant = { left: Number(at.left) || 0, top: Number(at.top) || 0 };
        wbFullWant = String(at.full || '');
      }
      const waiting = wbLateKeys.size > 0;
      if (wbFullWant) {
        const cell = paneFull.key ? null : shlPanelEl(wbFullWant);
        if (cell) { const c = cell; wbFullWant = ''; setPaneFull(c, true, true); }
        else if (paneFull.key || !waiting) wbFullWant = '';
      }
      if (wbScrollWant && grid.clientWidth) {
        const w = wbScrollWant;
        grid.scrollLeft = w.left; grid.scrollTop = w.top;
        if (!waiting || (Math.abs(grid.scrollLeft - w.left) < 2 && Math.abs(grid.scrollTop - w.top) < 2)) wbScrollWant = null;
      }
    }
    const termFont = keptObject('crundi_term_font'); // termId → px
    // Text size: every terminal and chat keeps its own size in termFont. A new
    // one starts at its kind's default and is pinned to it on first mount, so a
    // later default change does not move it. Changing any cell's size (reset
    // included) also makes that size the default for its kind.
    const TERM_FONT_BASE = 14;
    const CHAT_FONT_BASE = 13; // claude-chat.js root font-size
    const fontDefaults = Object.assign({ term: TERM_FONT_BASE, chat: CHAT_FONT_BASE },
      keptObject('crundi_font_default'));
    // ─── Auto-update (desktop app only; driven by Electron main via window.api) ───
    let updateState = { enabled: true, available: false, downloading: false, downloaded: false, percent: 0, version: '', current: '', launch: false };
    // Who draws from it: the badge here, and Settings, This device (crundi-settings.js) while it is open.
    const updateHears = new Set();
    function applyUpdateState(s) {
      if (s) updateState = Object.assign(updateState, s);
      const b = document.getElementById('update-badge');
      if (b) b.style.display = updateState.available ? '' : 'none';
      updateHears.forEach((f) => { try { f(updateState); } catch { /* that page is gone */ } });
    }
    async function initUpdateUi() {
      if (!window.api || !window.api.getUpdateState) return;
      try { applyUpdateState(await window.api.getUpdateState()); } catch { /* ignore */ }
      if (window.api.onUpdateStatus) { try { window.api.onUpdateStatus(applyUpdateState); } catch { /* ignore */ } }
    }
    // Which key inserts a newline (vs. submitting) in the terminal: 'shift' or 'ctrl'.
    let termNewlineKey = localStorage.getItem('crundi_term_newline_key') === 'ctrl' ? 'ctrl' : 'shift';
    function setTermNewlineKey(v) {
      termNewlineKey = v === 'ctrl' ? 'ctrl' : 'shift';
      try { localStorage.setItem('crundi_term_newline_key', termNewlineKey); } catch { /* ignore */ }
    }
    let currentProject = null;
    let currentTab = 'workbench';
    let projects = [];
    let terminals = []; // { id, project, title, order, status }
    let services = [];
    let scheduledProjects = []; // aliases with at least one enabled schedule
    let factoryRuns = [];       // unfinished factory runs: { id, project, status, waitingOn, factoryName }
    let reconnectTimer = null;
    let sse = null;             // EventSource (kept so we can health-check it)
    let sseReconnectTimer = null;
    let resizeTimer = null;
    let projectMode = 'multi'; // 'single' or 'multi'
    let projectsDir = '';
    let kanbanBoard = null;
    let kanbanView = 'board'; // 'board' | 'trash' | 'history'
    let secretsView = null;     // crundi-secrets.js, made when it is first needed (secretsTab)
    let mindmapNodes = [];        // the map's ideas as crundi-mindmap.js last had them (Cru, Brainstorm read them)
    let mindmapTab = null;        // crundi-mindmap.js, mounted once into #mindmap-panel (mindmapMount)

    const $ = (s) => document.querySelector(s);
    const $$ = (s) => document.querySelectorAll(s);

    // ─── Flat icon set (stroke icons, inherit currentColor) ───
    const ICON_PATHS = {
      square: '<rect x="4" y="4" width="16" height="16" rx="2"/>',
      factory: '<path d="M2 20a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8l-7 5V8l-7 5V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/><path d="M17 18h1"/><path d="M12 18h1"/><path d="M7 18h1"/>',
      'message-square': '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
      'message-circle': '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1.1-4.6A8 8 0 1 1 21 12z"/>',
      eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><path d="M9 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z"/>',
      'eye-off': '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><path d="M1 1L23 23"/>',
      scissors: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><line x1="20" y1="4" x2="8.12" y2="15.88"/><line x1="14.47" y1="14.48" x2="20" y2="20"/><line x1="8.12" y1="8.12" x2="12" y2="12"/>',
      clipboard: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
      panel: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
      note: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/>',
      pages: '<path d="M20 7h-3a2 2 0 0 1-2-2V2"/><path d="M9 18a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h7l4 4v10a2 2 0 0 1-2 2Z"/><path d="M3 7.6v12.8A1.6 1.6 0 0 0 4.6 22h9.8"/>',
      more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
      pin: '<line x1="12" y1="17" x2="12" y2="22"/><path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24z"/>',
      menu: '<line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/>',
      folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
      file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
      'arrow-up': '<line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/>',
      'shield-alert': '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><line x1="12" y1="8" x2="12" y2="12.5"/><line x1="12" y1="16" x2="12.01" y2="16"/>',
      upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
      download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
      copy: '<rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
      trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
      paperclip: '<path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/>',
      settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
      globe: '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
      terminal: '<polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/>',
      'rotate-ccw': '<polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>',
      pencil: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/>',
      check: '<polyline points="20 6 9 17 4 12"/>',
      lock: '<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
      image: '<rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
      archive: '<polyline points="21 8 21 21 3 21 3 8"/><rect x="1" y="3" width="22" height="5"/><line x1="10" y1="12" x2="14" y2="12"/>',
      'file-text': '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
      list: '<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>',
      docker: '<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/>',
      'git-branch': '<line x1="6" y1="3" x2="6" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/>',
      'git-merge': '<circle cx="6" cy="6" r="3"/><circle cx="18" cy="18" r="3"/><path d="M6 21V9a9 9 0 0 0 9 9"/>',
      'git-commit': '<circle cx="12" cy="12" r="4"/><path d="M2 12h6M16 12h6"/>',
      'git-compare': '<circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M13 6h3a2 2 0 0 1 2 2v7M11 18H8a2 2 0 0 1-2-2V9"/>',
      'git-cherry-pick': '<circle cx="6" cy="12" r="3"/><path d="M9 12h12M17 8l4 4-4 4"/>',
      'git-rebase': '<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><path d="M6 7v10M18 20V9M14 13l4-4 4 4"/>',
      'swap': '<path d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4"/>',
      'tree': '<path d="M4 5h6M4 5v13a1 1 0 0 0 1 1h5M4 12h6"/><path d="M14 5h6M14 12h6M14 19h6"/>',
      'window': '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/>',
      'filter': '<path d="M4 6h16M7 12h10M10 18h4"/>',
      refresh: '<polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>',
      plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
      bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
      kanban: '<rect x="3" y="3" width="18" height="18" rx="2"/><line x1="9" y1="3" x2="9" y2="21"/><line x1="15" y1="3" x2="15" y2="21"/>',
      'chevrons-left': '<polyline points="11 17 6 12 11 7"/><polyline points="18 17 13 12 18 7"/>',
      'chevron-left': '<polyline points="15 18 9 12 15 6"/>',
      'chevron-right': '<polyline points="9 18 15 12 9 6"/>',
      'bar-chart': '<line x1="6" y1="20" x2="6" y2="14"/><line x1="12" y1="20" x2="12" y2="9"/><line x1="18" y1="20" x2="18" y2="4"/>',
      clock: '<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 16 14"/>',
      mindmap: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>',
      film: '<rect x="2" y="2" width="20" height="20" rx="2.18"/><line x1="7" y1="2" x2="7" y2="22"/><line x1="17" y1="2" x2="17" y2="22"/><line x1="2" y1="12" x2="22" y2="12"/><line x1="2" y1="7" x2="7" y2="7"/><line x1="2" y1="17" x2="7" y2="17"/><line x1="17" y1="17" x2="22" y2="17"/><line x1="17" y1="7" x2="22" y2="7"/>',
      music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
      'external-link': '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>',
      x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
      images: '<rect x="7" y="3" width="14" height="14" rx="2"/><circle cx="11" cy="7.5" r="1.3"/><polyline points="21 13 17 9.5 9 17"/><path d="M3 7v12a2 2 0 0 0 2 2h12"/>',
      info: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="11" x2="12" y2="16"/><line x1="12" y1="8" x2="12.01" y2="8"/>',
      server: '<rect x="2" y="3" width="20" height="6" rx="1.5"/><rect x="2" y="13" width="20" height="6" rx="1.5"/><line x1="6" y1="6" x2="6.01" y2="6"/><line x1="6" y1="16" x2="6.01" y2="16"/>',
      send: '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
      maximize: '<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M16 3h3a2 2 0 0 1 2 2v3"/><path d="M21 16v3a2 2 0 0 1-2 2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/>',
      play: '<polygon points="6 4 20 12 6 20 6 4"/>',
      stop: '<rect x="5" y="5" width="14" height="14" rx="2"/>',
      pause: '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>',
      zap: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
      layers: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
      'hard-drive': '<line x1="22" y1="12" x2="2" y2="12"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/><line x1="6" y1="16" x2="6.01" y2="16"/><line x1="10" y1="16" x2="10.01" y2="16"/>',
      mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><polyline points="22 6 12 13 2 6"/>',
      'help-circle': '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
      mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v1a7 7 0 0 0 14 0v-1"/><line x1="12" y1="18" x2="12" y2="22"/>',
      network: '<rect x="9" y="2" width="6" height="6" rx="1"/><rect x="2" y="16" width="6" height="6" rx="1"/><rect x="16" y="16" width="6" height="6" rx="1"/><path d="M5 16v-3h14v3"/><line x1="12" y1="8" x2="12" y2="13"/>',
      search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
      'chevron-down': '<polyline points="6 9 12 15 18 9"/>',
      keyboard: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01"/><path d="M10 9h.01"/><path d="M14 9h.01"/><path d="M18 9h.01"/><path d="M6 12.5h.01"/><path d="M18 12.5h.01"/><path d="M10 12.5h.01"/><path d="M14 12.5h.01"/><path d="M7 16h10"/>',
      key: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="M21 2l-9.6 9.6"/><path d="M15.5 7.5l3 3L22 7l-3-3"/>',
      shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
      minimize: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
      homepool: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M9 16a4 4 0 0 1 6 0"/><path d="M11 19h2"/>',
      workers: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8"/><path d="M12 17v4"/><path d="M7 9l2 2-2 2"/><path d="M12 13h4"/>',
      grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
      crop: '<path d="M6.13 1L6 16a2 2 0 0 0 2 2h15"/><path d="M1 6.13L16 6a2 2 0 0 1 2 2v15"/>',
      'zoom-in': '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/>',
      'zoom-out': '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="8" y1="11" x2="14" y2="11"/>',
      move: '<polyline points="5 9 2 12 5 15"/><polyline points="9 5 12 2 15 5"/><polyline points="15 19 12 22 9 19"/><polyline points="19 9 22 12 19 15"/><line x1="2" y1="12" x2="22" y2="12"/><line x1="12" y1="2" x2="12" y2="22"/>',
      'arrow-down': '<line x1="12" y1="5" x2="12" y2="19"/><polyline points="19 12 12 19 5 12"/>',
      'arrow-left': '<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>',
      // Cru's header (phase 5, 1.4): dock as a side panel, float again; and the bottom bar's Stop listening.
      dock: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>',
      float: '<rect x="3" y="4" width="18" height="16" rx="2"/><rect x="12" y="7" width="6" height="6" rx="1"/>',
      'mic-off': '<path d="M2 2l20 20"/><path d="M18.9 13.4A7 7 0 0 0 19 12v-2"/><path d="M5 10v2a7 7 0 0 0 12 5"/><path d="M15 9.3V5a3 3 0 0 0-5.7-1.3"/><path d="M9 9v3a3 3 0 0 0 5.1 2.1"/><path d="M12 19v3"/>',
      minus: '<line x1="5" y1="12" x2="19" y2="12"/>',
      // Cru's menu (Cru's voice off) and a reply's Say it aloud: Android's drawings, the same paths.
      'volume-x': '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/>',
      'speaking-head': '<path d="M4 21v-4.4C2.2 15.2 1.5 13 1.5 11 1.5 6.6 4.9 3.5 9 3.5c3.6 0 5.8 2.5 6 5.5l1.5 3-1.5.5v2c0 .8-.6 1.5-1.5 1.5h-2V21"/><path d="M18.5 10.5a4 4 0 0 1 0 5"/><path d="M21 8.5a7 7 0 0 1 0 9"/>',
      heartbeat: '<path d="M1 12 H6.5 L8.3 8.8 L11 16 L13.3 10.5 L14.7 12 H23"/>',
      // A panel's Split right and Split down (its "…" and an empty pane), the drawings Android's set has.
      'split-right': '<rect x="3" y="4" width="18" height="16" rx="2"/><line x1="12" y1="4" x2="12" y2="20"/>',
      'split-down': '<rect x="3" y="4" width="18" height="16" rx="2"/><line x1="3" y1="12" x2="21" y2="12"/>',
      // Text size (a chat's and the compact page's Text size row).
      type: '<polyline points="4 7 4 4 20 4 20 7"/><line x1="9" y1="20" x2="15" y2="20"/><line x1="12" y1="4" x2="12" y2="20"/>',
      // Phase 3, the chat panel (docs/build/redesign-3.md, 1.2). Where Android's extra set already drew one, the same drawing.
      aside: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1.1-4.6A8 8 0 1 1 21 12z"/>',
      'alert-triangle': '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
      circle: '<circle cx="12" cy="12" r="9"/>',
      'check-square': '<polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
      slash: '<circle cx="12" cy="12" r="9"/><line x1="5.6" y1="5.6" x2="18.4" y2="18.4"/>',
      'corner-down-left': '<polyline points="9 10 4 15 9 20"/><path d="M20 4v7a4 4 0 0 1-4 4H4"/>',
      'chevron-up': '<polyline points="18 15 12 9 6 15"/>',
      code: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
      // The chat icons' picker (Work, Topics, Status): the ones the set did not have.
      bug: '<path d="M8 2l1.88 1.88"/><path d="M14.12 3.88L16 2"/><path d="M9 7.13v-1a3 3 0 1 1 6 0v1"/><path d="M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6"/><path d="M12 20v-9"/><path d="M6.53 9C4.6 8.8 3 7.1 3 5"/><path d="M6 13H2"/><path d="M3 21c0-2.1 1.7-3.9 3.8-4"/><path d="M20.97 5c0 2.1-1.6 3.8-3.5 4"/><path d="M22 13h-4"/><path d="M17.2 17c2.1.1 3.8 1.9 3.8 4"/>',
      rocket: '<path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z"/><path d="M12 15l-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z"/><path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0"/><path d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5"/>',
      flask: '<path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3M7.5 15h9"/>',
      book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
      'pen-tool': '<path d="M12 19l7-7 3 3-7 7-3-3z"/><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"/><path d="M2 2l7.59 7.59"/><circle cx="11" cy="11" r="2"/>',
      database: '<path d="M3 5a9 3 0 1 0 18 0a9 3 0 1 0-18 0"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/>',
      tag: '<path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/>',
      cpu: '<rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><line x1="9" y1="1" x2="9" y2="4"/><line x1="15" y1="1" x2="15" y2="4"/><line x1="9" y1="20" x2="9" y2="23"/><line x1="15" y1="20" x2="15" y2="23"/><line x1="20" y1="9" x2="23" y2="9"/><line x1="20" y1="14" x2="23" y2="14"/><line x1="1" y1="9" x2="4" y2="9"/><line x1="1" y1="14" x2="4" y2="14"/>',
      cloud: '<path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"/>',
      package: '<line x1="16.5" y1="9.4" x2="7.5" y2="4.21"/><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/>',
      tool: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
      lightbulb: '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>',
      'dollar-sign': '<line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
      'shopping-bag': '<path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/>',
      home: '<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
      heart: '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>',
      smile: '<circle cx="12" cy="12" r="9"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/>',
      gamepad: '<line x1="6" y1="11" x2="10" y2="11"/><line x1="8" y1="9" x2="8" y2="13"/><line x1="15" y1="12" x2="15.01" y2="12"/><line x1="18" y1="10" x2="18.01" y2="10"/><path d="M17.32 5H6.68a4 4 0 0 0-3.98 3.59C2.6 9.42 2 14.46 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.41-1.41A2 2 0 0 1 9.83 16h4.34a2 2 0 0 1 1.41.59L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.55-.6-6.58-.69-7.26A4 4 0 0 0 17.32 5z"/>',
      calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
      users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
      star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
      flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/>',
      // Phase 7a, Kanban and Factory (docs/build/redesign-7a.md, 1.4): drawn on the same 24 grid, as the approved mockup draws them.
      crown: '<path d="M4 18h16M5 15 3.5 7l5 3.5L12 5l3.5 5.5 5-3.5L19 15z"/>',
      user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5"/>',
      branch: '<path d="M12 4v5M12 9c0 4-6 3-6 8M12 9c0 4 6 3 6 8"/><circle cx="12" cy="4" r="1.5"/><circle cx="6" cy="19" r="1.5"/><circle cx="18" cy="19" r="1.5"/>',
      decide: '<path d="m12 3 9 9-9 9-9-9z"/>',
      join: '<path d="M6 4c0 5 6 4 6 9v7M18 4c0 5-6 4-6 9"/>',
      ask: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01"/>',
      wait: '<path d="M7 3h10M7 21h10M8 3c0 5 8 6 8 9s-8 4-8 9M16 3c0 5-8 6-8 9"/>',
      fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/><rect x="9" y="9" width="6" height="6" rx="1"/>',
      history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 8v4l3 2"/>',
      'alert-circle': '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5M12 16h.01"/>',
      // The spec's max and min (Open in Factories, a department's Open and Close): the set's maximize and minimize, one drawing each.
      max: '<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M16 3h3a2 2 0 0 1 2 2v3"/><path d="M21 16v3a2 2 0 0 1-2 2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/>',
      min: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
      undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-4"/>',
      redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h4"/>',
      layout: '<rect x="9" y="2" width="6" height="5" rx="1"/><rect x="2" y="17" width="6" height="5" rx="1"/><rect x="16" y="17" width="6" height="5" rx="1"/><path d="M12 7v5M5 17v-2a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v2"/>',
      loop: '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>',
      // A webhook trigger's row (phase 7a, 3.2): two links of a chain.
      link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
      // The tabs of phase 7c (docs/build/redesign-7c.md, 3): the notes' marks and blocks, a machine, a phone, a network, a way out.
      bold: '<path d="M6 4h8a4 4 0 0 1 0 8H6z"/><path d="M6 12h9a4 4 0 0 1 0 8H6z"/>',
      italic: '<path d="M19 4h-9M14 20H5M15 4 9 20"/>',
      underline: '<path d="M6 3v7a6 6 0 0 0 12 0V3"/><path d="M4 21h16"/>',
      strikethrough: '<path d="M16 4H9a3 3 0 0 0-2.83 4"/><path d="M14 12a4 4 0 0 1 0 8H6"/><path d="M4 12h16"/>',
      quote: '<path d="M17 6H3"/><path d="M21 12H8"/><path d="M21 18H8"/><path d="M3 12v6"/>',
      'list-ordered': '<path d="M10 6h11M10 12h11M10 18h11"/><path d="M4 6h1v4M4 10h2"/><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/>',
      table: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M12 3v18"/>',
      grip: '<path d="M9 5h.01M9 12h.01M9 19h.01M15 5h.01M15 12h.01M15 19h.01"/>',
      indent: '<path d="M3 8l4 4-4 4"/><path d="M21 12H11M21 6H11M21 18H11"/>',
      outdent: '<path d="M7 8l-4 4 4 4"/><path d="M21 12H11M21 6H11M21 18H11"/>',
      unlink: '<path d="M18.84 12.25l1.72-1.71a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M5.17 11.75l-1.71 1.71a5 5 0 0 0 7.07 7.07l1.71-1.71"/><path d="M8 2v3M2 8h3M16 19v3M19 16h3"/>',
      monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
      smartphone: '<rect x="5" y="2" width="14" height="20" rx="2" ry="2"/><line x1="12" y1="18" x2="12.01" y2="18"/>',
      share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>',
      'volume-2': '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>',
      battery: '<rect x="2" y="7" width="16" height="10" rx="2"/><path d="M22 11v2"/>',
      wifi: '<path d="M5 12.55a11 11 0 0 1 14.08 0M1.42 9a16 16 0 0 1 21.16 0M8.53 16.11a6 6 0 0 1 6.95 0M12 20h.01"/>',
      qr: '<rect x="3" y="3" width="6" height="6" rx="1"/><rect x="15" y="3" width="6" height="6" rx="1"/><rect x="3" y="15" width="6" height="6" rx="1"/><path d="M15 15h2v2M21 15v.01M21 19v2h-2M15 21v-2M12 3v6M12 12h9M3 12h9v9"/>',
      unlock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>',
      'log-out': '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/>',
      'user-plus': '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>',
    };
    function ic(name) {
      const p = ICON_PATHS[name]; if (!p) return '';
      return '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>';
    }

    // ─── Signing in ───
    // The screens are app/vendor/crundi-signin.js. What stays here is this page's own: keeping the session, opening the
    // app, and what a sign-in that left the page brings back in the address.
    let signinView = null;
    function signin() {
      if (!signinView) signinView = window.CrundiSignin.mount($('#login-screen'), {
        store: storeSession, desktop: isDesktopApp, bot: ${JSON.stringify(botUsername || '')}, bytes: fmtBytes,
        problem: window.__crundiAuthErr || '', refused: onClientRefused,
        done: () => { showApp(); connectSSE(); checkImport(); },
      });
      return signinView;
    }
    function isDesktopApp() {
      return !!(window.api && typeof window.api === 'object') || navigator.userAgent.indexOf('Electron/') >= 0;
    }
    /** Trade what a provider sent back for a session. Why not, when it was refused, is said over the sign-in. */
    async function tradeForSession(path, body) {
      try {
        const d = await window.CrundiSignin.send(path, body, { what: 'this way of signing in' });
        if (d.ok) return storeSession(d);
        window.__crundiAuthErr = d.error || 'Sign-in failed';
      } catch (ex) { window.__crundiAuthErr = ex.message; }
      return false;
    }
    // Harmless leftover: a page that comes back with #tgAuthResult (Telegram
    // can do that when its popup opens as a tab) is still signed in.
    async function consumeTelegramResult() {
      const m = location.hash.match(/[#&?]tgAuthResult=([A-Za-z0-9_=-]*)/);
      if (!m) return false;
      history.replaceState(null, '', location.pathname);
      let data = null;
      try { data = JSON.parse(decodeURIComponent(escape(atob(m[1].replace(/-/g, '+').replace(/_/g, '/'))))); } catch (e) { data = null; }
      if (!data || typeof data !== 'object') { window.__crundiAuthErr = 'Telegram sign-in was cancelled.'; return false; }
      return tradeForSession('/api/auth', { telegramLogin: data });
    }

    // Arrived back from the provider: swap the one-time code for a session.
    // The code is cleared from the address bar before anything else.
    async function consumeOAuthHandoff() {
      const m = location.hash.match(/(?:^#|&)oauth=([A-Za-z0-9_-]+)/);
      if (!m) return false;
      history.replaceState(null, '', location.pathname);
      return tradeForSession('/api/auth/oauth/exchange', { code: m[1] });
    }

    // ─── Browser push ───
    // The permission prompt must come from a user gesture, so this is only ever
    // called from the button in Settings, never on load.
    // A denied origin is never re-prompted, so the button can do nothing until
    // the user clears it themselves. Where that switch lives differs per
    // platform, and getting it wrong wastes their time - on Android the app
    // is a WebAPK whose Android-level toggle can be ON while the ORIGIN is
    // still blocked, and only "Reset permissions" clears that.
    function explainBlockedPush() {
      var ua = navigator.userAgent || '';
      var android = /Android/i.test(ua);
      var ios = /iPad|iPhone|iPod/.test(ua);
      var installed = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
        || window.navigator.standalone === true;
      var say = 'The browser does not ask again until the block is taken off.', steps, note = '';
      if (android) {
        say = 'There are two switches on Android: the site’s own, and the browser’s in Android’s settings.';
        steps = ['Tap the icon beside the address (in the installed app: the menu, then Permissions) and choose Reset permissions.',
          'If it says “Turned off in Android settings”: open Android settings, Apps, Chrome, Notifications, turn them on, then turn on ' + location.host + ' in the list there.',
          'Close the app completely, open it again and press Allow.'];
        note = 'The Crundi app and Chrome each have their own notification settings.';
      } else if (ios) {
        say = 'An iPhone or iPad sends web notifications only to a site on the Home Screen.';
        steps = ['Add Crundi to the Home Screen.', 'Open it from that icon and press Allow.'];
      } else if (installed) {
        say = 'Crundi is installed as an app, so the permission belongs to the app, not to the site.';
        steps = ['Open the menu at the top right, then App info.', 'Set Notifications to Allow.'];
        note = 'If that is not offered: uninstall the app, reset the permission for ' + location.host + ' in the browser’s settings, then install it again.';
      } else {
        steps = ['Open the browser’s notification settings (in Chrome: chrome://settings/content/notifications).', 'Find ' + location.host + ' among the blocked sites and allow it.', 'Press Allow here again.'];
      }
      const list = document.createElement('ol');
      list.className = 'st-steps';
      steps.forEach((t) => { const li = document.createElement('li'); li.textContent = t; list.appendChild(li); });
      if (note) { const n = document.createElement('p'); n.className = 'ds-dlg__p'; n.textContent = note; const w = document.createElement('div'); w.append(list, n); CrundiDS.ask({ title: 'Notifications are blocked here', body: say, confirm: 'OK' }, { extra: w }); return; }
      CrundiDS.ask({ title: 'Notifications are blocked here', body: say, confirm: 'OK' }, { extra: list });
    }

    async function subscribeToPush() {
      try {
        if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
          toast('This browser cannot do push notifications', 'error');
          return;
        }
        // Once a site is denied, requestPermission() resolves 'denied'
        // immediately and shows nothing — so telling the user to "allow it in
        // settings" and stopping is a dead end. Say where the switch actually
        // is, which differs once Crundi is installed as an app: Chrome scopes
        // the permission to the app and the site entry reads "managed by".
        if (Notification.permission === 'denied') { explainBlockedPush(); return; }
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') {
          if (perm === 'denied') explainBlockedPush();
          else toast('Notifications were not allowed', 'error');
          return;
        }
        // navigator.serviceWorker.ready NEVER rejects and never times out. If the
        // worker does not become active - a failed registration, a worker stuck
        // installing, a stale one from a bad deploy - this await simply hangs,
        // and the button looks dead with no error anywhere. Race it.
        // The registration at page load has no error path — if it failed, the
        // rejection went nowhere and push simply never worked. Register here
        // too, so this both recovers and reports what actually went wrong.
        let reg = await navigator.serviceWorker.getRegistration().catch(() => null);
        if (!reg) {
          try {
            reg = await navigator.serviceWorker.register('/sw.js');
          } catch (err) {
            toast('The service worker could not be registered: ' + err.message
              + '. This is usually private browsing, or site data being blocked for this site.', 'error');
            return;
          }
        }
        try {
          reg = await Promise.race([
            navigator.serviceWorker.ready,
            new Promise((_, rej) => setTimeout(
              () => rej(new Error('it never became active')), 10000)),
          ]);
        } catch (err) {
          toast('The service worker registered but ' + err.message
            + '. Reload the page; if this is an installed app, reinstall it.', 'error');
          return;
        }
        const kr = await apiFetch('/api/push/key');
        const kd = await kr.json();
        if (!kd.ok) { toast('Could not get the push key', 'error'); return; }

        // applicationServerKey wants raw bytes, not the base64url string.
        const raw = atob(kd.key.replace(/-/g, '+').replace(/_/g, '/'));
        const bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);

        // Re-subscribing with a different key throws, so drop any old one first.
        const existing = await reg.pushManager.getSubscription();
        if (existing) await existing.unsubscribe();

        const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
        const r = await apiFetch('/api/push/subscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ subscription: sub.toJSON(), label: navigator.userAgent.slice(0, 80) }),
        });
        const dd = await r.json();
        if (!dd.ok) { toast(dd.error || 'Could not subscribe', 'error'); return; }
        toast('This browser will now receive notifications', 'success');
      } catch (err) {
        toast('Could not subscribe: ' + err.message, 'error');
      }
    }

    // ─── Client version gate ───
    // The server states the oldest client it will talk to and answers 426 below
    // that (src/client-version.js). Two things can be out of date here: this
    // PAGE, which a reload fixes, and the desktop or phone SHELL around it,
    // which somebody has to update. PAGE_VERSION is the server version this
    // page was built by, sent with every call so the server can tell.
    const PAGE_VERSION = '${String(appVersion).replace(/[^0-9A-Za-z.+-]/g, '')}';
    let clientRefused = false;

    function onClientRefused(body) {
      if (clientRefused || !body || body.error !== 'client_too_old') return;
      const kind = (body.client && body.client.kind) || '';
      if (kind === 'web') {
        // The page is served network-first, so a reload IS the update. Once per
        // minimum, though: if the reload did not help, reloading again will not
        // either, and a page that reloads forever cannot even say why.
        let tried = true;
        try {
          tried = sessionStorage.getItem('crundi_gate_reload') === String(body.minimum);
          sessionStorage.setItem('crundi_gate_reload', String(body.minimum));
        } catch (e) { /* no storage: do not risk a loop */ }
        if (!tried) { clientRefused = true; location.reload(); return; }
      }
      clientRefused = true;
      showUpdateRequired(body, kind);
    }

    function showUpdateRequired(body, kind) {
      window.CrundiNotices.outdated({
        kind, have: (body.client && body.client.version) || 'unknown', needs: body.minimum, mark: ${JSON.stringify(miniSvg('ur', '', 'Crundi') + wordSvg())},
        updater: kind === 'desktop' && window.api && window.api.checkForUpdates ? window.api : null,
        reload: () => { try { sessionStorage.removeItem('crundi_gate_reload'); } catch (e) { /* ignore */ } location.reload(); },
      });
    }

    // ─── API ───
    function apiFetch(path, opts = {}, _retried = false) {
      opts.headers = opts.headers || {};
      if (token) opts.headers['Authorization'] = 'Bearer ' + token;
      if (PAGE_VERSION) opts.headers['X-Crundi-Web'] = PAGE_VERSION;
      return fetch(path, opts).then(res => {
        // 426: the server will not talk to a client this old. Read a COPY of
        // the body so whoever called still gets a response they can read.
        if (res.status === 426) { res.clone().json().then(onClientRefused).catch(() => {}); return res; }
        // A 401 means the access token aged out. Renew once and replay. Bodies
        // here are strings/JSON (never streams), so the request is safe to
        // re-send; _retried stops a revoked session from looping.
        if (res.status !== 401 || _retried || path.indexOf('/api/auth/') === 0) return res;
        return refreshSession().then(ok => {
          if (ok) return apiFetch(path, opts, true);
          // Refresh is gone too — the session is genuinely over. Reloading
          // re-runs init(), which re-authenticates from the stashed local key
          // under Electron or shows the login screen on the web. Suppressed
          // until the app is up: init() calls checkAuth() through here, and
          // reloading from inside it would loop.
          clearSession();
          if (appReady) location.reload();
          return res;
        });
      }, err => { throw CrundiDS.unreached(err); });
    }

    // ─── Auth Check ───
    async function checkAuth() {
      if (!token) return false;
      try {
        const res = await apiFetch('/api/status');
        return res.ok;
      } catch { return false; }
    }

    // ─── Toast ───
    function toast(msg, type = '') { if (window.CrundiToast) CrundiToast.show(msg, type); }

    // ─── Show App ───
    // ─── Claude usage meter (real, account-wide) ───
    // The pacing meters (docs/build/redesign-2.md 3.2, the rules in 2.7): five hours then the week, each a
    // track of segments with a tick where the window has got to, the stretch past the tick in the over-pace
    // colour. CrundiDS.meters draws them and writes only what changed. Nothing here runs on a clock: they are
    // worked out again when a sample arrives (SSE, the start-up fetch, the 90 s poll), and the hover sentence's
    // "Updated 2 minutes ago" is worked out when it is read, never ticking.
    let usageData = null;
    let usageUpdatedAt = 0; // epoch ms of the currently-shown sample
    let usageStale = null;  // { error } while the last refresh failed after a good one
    let usageNever = '';    // why there has never been a sample, when there has not
    const USAGE_OFFLINE = 'The server cannot be reached. Check the connection and try again.';
    const MS_HOUR = 3600000, MS_DAY = 24 * MS_HOUR;
    const PACE_WINDOWS = { five: 5 * MS_HOUR, week: 7 * MS_DAY };

    function paceOf(win, windowMs, segments) {
      return CrundiDS.pace({ used: win ? (Number(win.utilization) || 0) : 0, resetsAt: win ? win.resetsAt : null, windowMs, segments });
    }
    // A window the sample does not have is left out (null): its meter is drawn empty, with no percentage, never
    // "0%" (design system README 14), and it is read as "unknown".
    function usageWin(w) { return w && typeof w.utilization === 'number' ? w : null; }
    function usagePair(u) {
      return {
        five: usageWin(u.fiveHour) ? { label: '5 hours', short: '5h', model: paceOf(u.fiveHour, PACE_WINDOWS.five, 5), showReset: false } : null,
        week: usageWin(u.week) ? { label: 'Week', short: 'Wk', model: paceOf(u.week, PACE_WINDOWS.week, 7), showReset: true } : null,
      };
    }
    function drawMeters() {
      const btn = document.getElementById('shl-meters');
      if (!btn || !window.CrundiDS) return;
      if (userRole === 'collaborator') { btn.hidden = true; renderCollabBar(); return; }
      btn.hidden = false;
      // The phone's stacked pair on the phone, and on a desktop whose row does not fit otherwise (shlTopFit, 3).
      const compact = isPhone() || shlTopLevel >= 3;
      // A side the sample lacks is drawn empty and read "unknown" by CrundiDS.meters itself (the one writer of
      // the pair's title and label).
      if (!usageData) {
        CrundiDS.meters(btn, null, { compact, unavailable: true, reason: usageNever || 'no sample yet' });
        return;
      }
      CrundiDS.meters(btn, usagePair(usageData), {
        // Why it is stale: CrundiDS words it as one plain clause in the sentence (F284).
        compact, stale: !!usageStale, error: usageStale ? usageStale.error : '', updatedAt: usageUpdatedAt,
      });
    }

    async function loadUsage() {
      // 1) instant: paint last stored sample right away (no network round-trip)
      try {
        const r = await apiFetch('/api/usage/latest');
        const d = await r.json();
        if (d && d.ok) renderUsage(d);
      } catch { /* ignore */ }
      // 2) live refresh (may be slow or rate-limited; SSE also pushes updates)
      try {
        const res = await apiFetch('/api/usage');
        renderUsage(await res.json());
      } catch {
        // SSE will retry. With nothing to show yet, say why rather than 'loading' for ever (F348), in Android's
        // words for a server that cannot be reached (ErrorWords.OFFLINE, F349).
        if (!usageData && !usageNever) renderUsage({ ok: false, error: USAGE_OFFLINE });
      }
    }

    // Periodic refresh that works even when SSE is down/backgrounded. Hits the
    // LIVE endpoint, which is server-cached for 60s — so this 90s poll causes at
    // most one real Anthropic call per minute (same rate as the SSE interval, no
    // extra rate-limit risk, never forced). It fetches; the meters redraw only
    // where a drawn value changed.
    async function pollStoredUsage() {
      if (document.visibilityState === 'hidden') return;
      try {
        const res = await apiFetch('/api/usage');
        const d = await res.json();
        if (d && d.ok) renderUsage(d);
      } catch { /* ignore */ }
    }

    // A collaborator's top bar shows THEIR limits, not the account's: one meter, "Access", whose tick is how much
    // of their access window has gone and whose fill is how much of their token limit is spent (3.2.4).
    function renderCollabBar() {
      const box = document.getElementById('shl-access');
      if (userRole !== 'collaborator' || !collabInfo || !window.CrundiDS) { if (box) box.hidden = true; return; }
      const meters = document.getElementById('shl-meters'); if (meters) meters.hidden = true;
      const modal = $('#usage-modal'); if (modal) modal.classList.remove('visible');
      let el = box;
      if (!el) {
        el = document.createElement('span');
        el.id = 'shl-access';
        el.className = 'ds-meters shl-meters shl-access';
        el.setAttribute('role', 'img');
        el.innerHTML = '<span class="ds-meter"></span>';
        const at = document.getElementById('shl-meters');
        if (at && at.parentNode) at.parentNode.insertBefore(el, at);
      }
      el.hidden = false;
      // The stacked form on the phone, and at the top bar's third fold, as the usage meters (shlTopFit).
      const compact = isPhone() || shlTopLevel >= 3;
      if (el.classList.contains('ds-meters--compact') !== compact) el.classList.toggle('ds-meters--compact', compact);
      const invs = (collabInfo.invitations || []).slice().sort(function (a, b) { return (a.expiresAt || 0) - (b.expiresAt || 0); });
      const inv = invs[0] || {};
      const end = inv.expiresAt || collabInfo.expiresAt || 0;
      const start = inv.createdAt || 0;
      const u = collabInfo.usage || null;
      const hasLimit = !!(u && u.limit);
      const up = hasLimit ? Math.min(100, Math.round(u.used / u.limit * 100)) : 0;
      const model = CrundiDS.pace({ used: up, resetsAt: end || null, windowMs: (end > start && start) ? end - start : 0, segments: 7 });
      if (model.reset) model.reset = model.reset + ' left';
      CrundiDS.meter(el.firstChild, { label: 'Access', short: 'Access', model, showReset: true, empty: !hasLimit }, { compact });
      const gone = model.known ? Math.round(model.gone) : null;
      const sentence = (end ? 'Access: ' + (gone !== null ? gone + '% of your time used, ' : '') + 'ends ' + CrundiDS.dateText(end, { today: true }) : 'Access')
        + '. ' + (hasLimit ? 'Tokens: ' + fmtTok(u.used) + ' of ' + fmtTok(u.limit) + ' (' + up + '%)' : 'No token limit');
      if (el.title !== sentence) { el.title = sentence; el.setAttribute('aria-label', sentence); }
    }

    function renderUsage(u) {
      // The account's usage is not a collaborator's to see (the server no
      // longer sends it to them; this covers anything already in flight).
      if (userRole === 'collaborator') { renderCollabBar(); return; }
      if (!u || !u.ok) {
        // A failed refresh after a good one keeps the last sample, marked as the last known one (Q7);
        // never having had one says why.
        if (usageData && usageData.ok) usageStale = { error: (u && u.error) || '?' };
        else usageNever = (u && u.error) || 'unknown';
        drawMeters();
        cruUsageChanged();
        if (usageSheetShown()) drawUsageSheetMeters();
        return;
      }
      usageData = u;
      usageUpdatedAt = Date.parse(u.fetchedAt) || Date.now();
      usageStale = u.stale ? { error: u.error || '?' } : null;
      drawMeters();
      if (usageSheetShown()) drawUsageSheetMeters();
      cruUsageChanged();
    }
    // Cru's rings redraw on a new sample only (1.3): the sample's own change event, never a timer.
    function cruUsageChanged() { try { window.dispatchEvent(new CustomEvent('crundi-usage', { detail: cruUsage() })); } catch { /* an old browser */ } }

    // The meters in the usage history (desktop dialog, phone sheet): each full meter with its sentence and its
    // reset as a day and time, then Opus and Sonnet weekly where the server sends them (Q9a).
    // "Sat 14:00": the day in words, the time on a 24-hour clock (F162), one format on every client.
    function usageWhen(iso) {
      const t = Date.parse(iso || '');
      if (!isFinite(t)) return null;
      const d = new Date(t);
      return { day: d.toLocaleDateString(undefined, { weekday: 'short' }), time: String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') };
    }
    function usageMeterRow(host, key, label, win, windowMs, segs, note) {
      let row = host.querySelector('[data-um="' + key + '"]');
      if (!row) {
        row = document.createElement('div');
        row.className = 'shl-um';
        row.dataset.um = key;
        row.innerHTML = '<span class="ds-meter"></span><div class="shl-um__s"></div>';
        host.appendChild(row);
      }
      const known = !!usageWin(win);
      const model = paceOf(known ? win : null, windowMs, segs);
      // A window with no sample: an empty track, no percentage, and the words say it is not known.
      CrundiDS.meter(row.firstChild, { label, short: label, model, empty: !known });
      row.firstChild.setAttribute('role', 'img');
      const said = CrundiDS.meterLabel({ label, model, empty: !known });
      if (row.firstChild.getAttribute('aria-label') !== said) row.firstChild.setAttribute('aria-label', said);
      // Each fact once: the meter has what is used and the pace; under it the window's share gone and its end,
      // "72% of the window gone. Resets in 1h 23m, Wed 15:59", the figures in mono; then, once, how old the sample is.
      const when = model.known ? usageWhen(win.resetsAt) : null;
      const left = model.known && model.reset !== '<1m' ? model.reset : '';
      const m = (t) => '<span class="shl-um__fig">' + escHtml(t) + '</span>';
      const html = (!known ? 'Not known yet' : !model.known ? (model.past ? 'It has reset since this sample' : 'When it resets is not known') : m(Math.round(model.gone) + '%') + ' of ' + (key === 'five' ? 'the window' : 'the week') + ' gone. Resets in ' + (left ? m(left) : 'under a minute') + (when ? ', ' + escHtml(when.day) + ' ' + m(when.time) : ''))
        + (note ? '<div class="shl-um__n">' + escHtml(note) + '</div>' : '');
      const sEl = row.children[1];
      if (sEl.__html !== html) { sEl.__html = html; sEl.innerHTML = html; }
      if (sEl.hidden !== !html) sEl.hidden = !html;
    }
    // The plan the server reports ('max', 'pro') in words, 'Max plan'; '' when it sends none (Android: usagePlanWords).
    function usagePlanWords(type) {
      const t = typeof type === 'string' ? type.trim() : '';
      return t ? t.charAt(0).toUpperCase() + t.slice(1) + ' plan' : '';
    }
    function usageSheetShown() {
      const m = $('#usage-modal'), sh = document.getElementById('shl-usage-sheet');
      return !!((m && m.classList.contains('visible')) || (sh && !sh.hidden));
    }
    // Retry in the sheet's failed row: the usage, its history, the voice spend and the account, all again.
    let usageRetrying = false;
    async function usageRetry(btn) {
      if (usageRetrying) return;
      usageRetrying = true;
      // Never disabled (a disabled button drops its focus, F347): the guard above holds a second press off, and
      // aria-busy says it is loading.
      if (btn) btn.setAttribute('aria-busy', 'true');
      try {
        await Promise.all([loadUsage(), loadUsageChart(usageChartRange), loadApiSpend()]);
      } finally {
        usageRetrying = false;
        if (btn && btn.isConnected) btn.removeAttribute('aria-busy');
        if (usageSheetShown()) drawUsageSheetMeters();
      }
    }
    function drawUsageSheetMeters() {
      const host = document.getElementById('shl-usage-meters');
      if (!host || !window.CrundiDS) return;
      // The first reading not here yet, and nothing has failed: loading, with no Retry (F348, Android's Load.Loading).
      if (!usageData && !usageNever) {
        const first = host.firstElementChild;
        if (!first || !first.classList.contains('shl-um__load') || host.children.length !== 1) host.innerHTML = '<div class="shl-um__none shl-um__load">Claude usage: loading\u2026</div>';
        return;
      }
      // Never a sample: why, in a row with Retry, which loads the whole sheet again (F345, as Android's sheet).
      // The row is built once and only its words change, so a focused Retry keeps its focus.
      if (!usageData) {
        let fail = host.firstElementChild;
        if (!fail || !fail.classList.contains('shl-um__fail') || host.children.length !== 1) {
          host.innerHTML = '<div class="shl-um__fail"><span class="shl-um__none"></span><button type="button" class="ds-btn ds-btn--sm" data-action="usage-retry" data-keep="1">' + ic('refresh') + '<span>Retry</span></button></div>';
          fail = host.firstElementChild;
        }
        const said = 'Usage unavailable' + (usageNever ? ': ' + usageNever : '');
        if (fail.firstChild.textContent !== said) fail.firstChild.textContent = said;
        return;
      }
      const load = host.querySelector('.shl-um__load'); if (load) load.remove();
      const fail = host.querySelector('.shl-um__fail');
      if (fail) {
        // A Retry that worked goes with its row: its focus moves to the sheet's next control, not to the page.
        const had = fail.contains(document.activeElement);
        fail.remove();
        if (had) { const next = document.querySelector('#uc-metric .ds-seg__item.active') || document.querySelector('#uc-metric .ds-seg__item'); if (next) next.focus({ preventScroll: true }); }
      }
      const last = CrundiDS.paceAge({ updatedAt: usageUpdatedAt, stale: !!usageStale, error: usageStale ? usageStale.error : '' });
      usageMeterRow(host, 'five', '5 hours', usageData.fiveHour, PACE_WINDOWS.five, 5);
      usageMeterRow(host, 'week', 'Week', usageData.week, PACE_WINDOWS.week, 7, last);
      // The account's plan under the two meters, 'Max plan' (F345, Android's usagePlanWords); nothing without one.
      const plan = usagePlanWords(usageData.subscriptionType);
      let planEl = host.querySelector('.shl-um__plan');
      if (!planEl) { planEl = document.createElement('div'); planEl.className = 'shl-um__plan ds-t-meta'; }
      if (host.lastElementChild !== planEl) host.appendChild(planEl);
      if (planEl.textContent !== plan) planEl.textContent = plan;
      if (planEl.hidden !== !plan) planEl.hidden = !plan;
      const models = document.getElementById('shl-usage-models');
      if (models) {
        const any = !!(usageData.weekOpus || usageData.weekSonnet);
        models.hidden = !any;
        if (usageData.weekOpus) usageMeterRow(models, 'opus', 'Week, Opus', usageData.weekOpus, PACE_WINDOWS.week, 7);
        else { const o = models.querySelector('[data-um="opus"]'); if (o) o.remove(); }
        if (usageData.weekSonnet) usageMeterRow(models, 'sonnet', 'Week, Sonnet', usageData.weekSonnet, PACE_WINDOWS.week, 7);
        else { const o = models.querySelector('[data-um="sonnet"]'); if (o) o.remove(); }
      }
    }

    // ─── Usage history chart (hand-drawn SVG: smooth monotone curves with a
    // transparent over/under band — actual vs optimal pace) ───
    let usageChartRange = 'week';
    // Each metric toggles independently so both can be viewed at once or alone.
    const usageChartShow = { week: true, five: false };
    let usageChartRecords = [];
    // The lines draw in once when the chart opens or its range changes (O5), never when the same data is drawn again.
    let ucDrawIn = false, ucAsked = 0;
    const UC = { W: 660, H: 300, padL: 40, padR: 58, padT: 16, padB: 28 };
    // Each window has a colour of the chart palette; what lies between the lines is good (under pace) or the over-pace ramp.
    const UC_PAL = {
      week: { key: 'week', name: 'Week', short: 'Wk', aKey: 'week', oKey: 'weekOpt', line: 'var(--series-1)' },
      five: { key: 'five', name: '5 hours', short: '5h', aKey: 'five', oKey: 'fiveOpt', line: 'var(--series-2)' },
    };

    // The voice assistant (D39), Cru: the mark opens it in its form (phase 5, docs/build/redesign-5.md 1.1, 3.1 to 3.4).
    function openVoice() {
      if (userRole === 'collaborator' || !window.CrundiVoice) return;
      window.CrundiVoice.open(voiceOpts());
    }
    function cruIsOpen() { const V = window.CrundiVoice; return !!V && (typeof V.isOpen === 'function' ? !!V.isOpen() : !!V.isOpen); }
    function cruClose() { const V = window.CrundiVoice; if (!V || !cruIsOpen()) return false; V.close(); return true; }

    // ─── Cru's frames ───
    // The shell owns where Cru is; crundi-voice.js draws Cru into the host it is given (D1). The form comes from
    // CrundiDS.cruForm on every change (Cru opened, its dock button, the drawer opened or closed, a resize): the
    // phone's whole screen, floating under the mark, or docked as a column at the window's edge after the browser
    // drawer. Under 1280 with the drawer open, or without 420 left for the workbench, a docked Cru floats and keeps
    // the choice (D2, D3). The choice and the docked width are this device's (crundi_cru_dock, crundi_cru_w).
    const CRU_W = { def: 380, min: 320, max: 560 }, CRU_SPLIT = 6, CRU_AREA = 420, CRU_BRD_W = 480;
    const cruFrame = { on: false, form: '', why: '' };
    function cruDocked() { try { return localStorage.getItem('crundi_cru_dock') === '1'; } catch { return false; } }
    function cruWidth() {
      let n = 0;
      try { n = parseInt(localStorage.getItem('crundi_cru_w') || '', 10); } catch { /* private mode */ }
      return n >= CRU_W.min && n <= CRU_W.max ? n : CRU_W.def;
    }
    function cruRailW() { const r = document.getElementById('sidebar'); return r && !isPhone() ? Math.round(r.getBoundingClientRect().width) : 0; }
    function cruDrawerOpen() { return !!(brd && brd.isOpen()); }
    // One model for every client (1.1): CrundiDS.cruForm, which crundi-ds.js (loaded before this script) always has.
    function cruFormNow() {
      if (pcLockOn() && !isPhone()) return { form: 'float', why: '' };
      const a = { width: window.innerWidth, phone: isPhone(), dock: cruDocked(), drawerOpen: cruDrawerOpen(), rail: cruRailW(), cru: cruWidth(), browser: brd && brd.width ? brd.width() : CRU_BRD_W };
      const r = CrundiDS.cruForm(a);
      return { form: r.form, why: r.why || '' };
    }
    function cruFrameEl(form) { return document.getElementById('shl-cru-' + form); }
    function cruHost(form) { const f = cruFrameEl(form); return f ? f.querySelector('.shl-cru__host') : null; }
    // What the drawer leaves the workbench: Cru's column and its splitter while docked.
    function cruReserve() { return cruFrame.on && cruFrame.form === 'dock' ? cruWidth() + CRU_SPLIT : 0; }
    function cruShowFrames(form, entering) {
      ['float', 'dock', 'phone'].forEach((k) => {
        const f = cruFrameEl(k); if (!f) return;
        const hide = k !== form;
        if (f.hidden !== hide) f.hidden = hide;
        if (hide) f.classList.remove('is-in');
        else if (entering && k !== 'dock') f.classList.add('is-in');
      });
      const sp = document.getElementById('shl-cru-split');
      if (sp && sp.hidden !== (form !== 'dock')) sp.hidden = form !== 'dock';
      const dk = cruFrameEl('dock');
      if (dk && form === 'dock') cruSetWidth(cruWidth());
      const b = document.getElementById('shl-mark');
      if (b) {
        if (b.classList.contains('is-open') !== !!form) b.classList.toggle('is-open', !!form);
        if (b.classList.contains('is-float') !== (form === 'float')) b.classList.toggle('is-float', form === 'float');
      }
      // The columns changed: the drawer refits its width, the workbench its panels.
      if (brd && brd.fit) brd.fit();
      try { fitAllTerms(); } catch { /* no terminals */ }
    }
    // A change that may move Cru: find its form again and, when it differs, move the live session (no animation).
    function cruRefit() {
      if (!cruFrame.on) return;
      const f = cruFormNow();
      if (f.form === cruFrame.form && f.why === cruFrame.why) return;
      const moved = f.form !== cruFrame.form;
      cruFrame.form = f.form; cruFrame.why = f.why;
      if (moved) cruShowFrames(f.form, false);
      const V = window.CrundiVoice;
      if (V && V.setForm) V.setForm(f.form, cruHost(f.form), f.why);
    }
    // Cru's dock button: the choice is kept on this device, then Cru goes where it now belongs.
    function cruOnDock(form) {
      try { localStorage.setItem('crundi_cru_dock', form === 'dock' ? '1' : '0'); } catch { /* private mode */ }
      cruRefit();
    }
    function cruOnClose() {
      if (!cruFrame.on && !document.querySelector('#shl-mark.is-open')) return;
      // Focus that was in Cru (or went with it) goes back to the mark it opened from (F22, F61).
      const fr = cruFrame.form ? cruFrameEl(cruFrame.form) : null, a = document.activeElement;
      const lost = !a || a === document.body || !!(fr && fr.contains(a));
      cruFrame.on = false; cruFrame.form = ''; cruFrame.why = '';
      cruShowFrames('', false);
      const b = document.getElementById('shl-mark');
      if (lost && b) b.focus({ preventScroll: true });
    }
    // The keys back to the workbench (D16, F66): Cru calls it (opts.focusWorkbench) on Esc while docked. The active
    // panel's input, else the active tab; false when there is neither, and Cru lets focus go.
    function cruFocusWorkbench() {
      const cell = document.querySelector('#term-grid .term-cell.is-focus') || document.querySelector('#term-grid .term-cell');
      const t = cell && cell.querySelector('textarea:not([disabled]), input:not([type=hidden]):not([disabled]), [contenteditable="true"]');
      const tab = document.querySelector('#tab-bar .ds-tab[aria-selected="true"]');
      const to = t && t.offsetParent !== null ? t : tab && tab.offsetParent !== null ? tab : null;
      if (!to) return false;
      to.focus({ preventScroll: true });
      return true;
    }
    // The top bar's usage sample, as the meters read it (utilization in percent), for Cru's rings.
    function cruUsage() {
      if (!usageData) return null;
      const w = (x) => (usageWin(x) ? { used: Number(x.utilization) || 0, resetsAt: x.resetsAt || null } : null);
      return { five: w(usageData.fiveHour), week: w(usageData.week), updatedAt: usageUpdatedAt, stale: !!usageStale };
    }
    // The menu's spending line is Cru's own, from the voice settings it loads as it starts (one rule on every client,
    // F11): the page passes no spend. Its rings open the usage dialog, and focus comes back to them (F61).
    function cruFrameOpts() {
      const f = cruFormNow();
      return { host: cruHost(f.form), form: f.form, formWhy: f.why, onDock: cruOnDock, onClose: cruOnClose, usage: cruUsage, openUsage: (from) => openUsageModal(from), focusWorkbench: cruFocusWorkbench };
    }
    // Cru's own open and close (3.1): the frame shows, and the mark is pressed (with a ring while floating). An older
    // crundi-voice.js names no form: it draws its own layer, and only the mark follows.
    window.addEventListener('crundi-voice-open', (e) => {
      const form = e && e.detail && e.detail.form;
      if (form !== 'float' && form !== 'dock' && form !== 'phone') {
        const b = document.getElementById('shl-mark'); if (b && !b.classList.contains('is-open')) b.classList.add('is-open');
        return;
      }
      const f = cruFormNow();
      cruFrame.on = true; cruFrame.form = form; cruFrame.why = f.form === form ? f.why : '';
      cruShowFrames(form, true);
    });
    window.addEventListener('crundi-voice-close', cruOnClose);
    window.addEventListener('resize', cruRefit);
    document.addEventListener('animationend', (e) => { const t = e.target; if (t && t.classList && t.classList.contains('shl-cru') && t.classList.contains('is-in')) t.classList.remove('is-in'); });
    // The docked column's width, and its splitter's value for assistive tech.
    function cruSetWidth(w) {
      const dk = cruFrameEl('dock'), sp = document.getElementById('shl-cru-split');
      if (dk) dk.style.setProperty('--shl-cru-w', w + 'px');
      if (sp && sp.getAttribute('aria-valuenow') !== String(w)) sp.setAttribute('aria-valuenow', String(w));
    }
    // The docked column's splitter: 320 to 560, the workbench keeping 420; double-click goes back to 380. A separator
    // in the tab order: the arrow keys move it 16 at a time (Left widens Cru, which sits at the right), Home resets.
    (function cruSplitInit() {
      const sp = document.getElementById('shl-cru-split'), dk = cruFrameEl('dock');
      if (!sp || !dk) return;
      const most = () => {
        const d = document.getElementById('brd');
        const used = cruRailW() + (cruDrawerOpen() && d ? Math.round(d.getBoundingClientRect().width) + CRU_SPLIT : 0) + CRU_SPLIT;
        return Math.max(CRU_W.min, Math.min(CRU_W.max, window.innerWidth - used - CRU_AREA));
      };
      sp.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        const x0 = e.clientX, w0 = Math.round(dk.getBoundingClientRect().width) || cruWidth(), top = most();
        let w = w0;
        // A full-window shield: the drawer's pages under the pointer would swallow the moves.
        const shield = document.createElement('div'); shield.className = 'shl-cru-shield';
        document.body.appendChild(shield); sp.classList.add('is-drag');
        const move = (ev) => { w = Math.max(CRU_W.min, Math.min(top, Math.round(w0 + x0 - ev.clientX))); cruSetWidth(w); };
        // Let go, or the pointer taken away (pointercancel): the shield never stays behind.
        const up = () => {
          window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
          shield.remove(); sp.classList.remove('is-drag');
          kept(w);
        };
        window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
      });
      const kept = (w) => {
        try { if (w === CRU_W.def) localStorage.removeItem('crundi_cru_w'); else localStorage.setItem('crundi_cru_w', String(w)); } catch { /* private mode */ }
        if (brd && brd.fit) brd.fit();
        try { fitAllTerms(); } catch { /* no terminals */ }
      };
      sp.addEventListener('dblclick', () => { cruSetWidth(CRU_W.def); kept(CRU_W.def); });
      sp.addEventListener('keydown', (e) => {
        const w0 = Math.round(dk.getBoundingClientRect().width) || cruWidth();
        let w = w0;
        if (e.key === 'ArrowLeft') w = w0 + 16;
        else if (e.key === 'ArrowRight') w = w0 - 16;
        else if (e.key === 'Home') w = CRU_W.def;
        else return;
        e.preventDefault();
        w = Math.max(CRU_W.min, Math.min(most(), w));
        if (w === w0) return;
        cruSetWidth(w); kept(w);
      });
    })();
    // Mini is retired (phase 5, D7): its settings on this device go.
    try { ['crundi_mini_off', 'crundi_mini_pct', 'crundi_mini_update_at'].forEach((k) => localStorage.removeItem(k)); } catch { /* private mode */ }

    // The mark in the top bar is Cru's button (Q6): a click opens Cru in its form, hovering opens it floating, and
    // holding Ctrl+Space anywhere is push to talk. Attached once the page knows the role; the owner's alone.
    let voiceAttached = false;
    function attachVoice() {
      if (voiceAttached || userRole === 'collaborator' || !window.CrundiVoice || !window.CrundiVoice.attach) return;
      const b = document.getElementById('shl-mark');
      if (!b) return;
      window.CrundiVoice.attach(b, voiceOpts);
      // An older crundi-voice.js draws its wordmark into the button: the mark stays.
      shlMarkHead(b);
      voiceAttached = true;
      shlMarkLabel();
      // Kid mode on (started from another screen, or before this page loaded): the kid screen comes up.
      checkKidMode();
      // Unread messages from Cru, and a notification that asked for Cru's chat view (?cru=chat).
      apiFetch('/api/voice/unread').then((r) => r.json()).then((d) => { if (d && d.ok && window.CrundiVoice.setUnread) window.CrundiVoice.setUnread(d.count || 0); }).catch(() => {});
      try {
        const q = new URLSearchParams(location.search);
        if (q.get('cru') === 'chat') {
          try { localStorage.setItem('crundi_cru_chat_view', '1'); } catch (err) { /* private mode */ }
          q.delete('cru'); history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q.toString() : '') + location.hash);
          setTimeout(() => b.click(), 300);
        }
      } catch (err) { /* ignore */ }
    }
    // The PC's wake word opens voice through this (app/voice-wake/controller.js).
    window.crundiOpenVoice = () => { if (window.CrundiVoice && !cruIsOpen()) openVoice(); };
    async function vsPost(path, body) { const r = await apiFetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }); return r.json(); }
    // The kid screen comes up on the device kid mode runs on: the PC app, or
    // the browser that started it. Every other signed-in device gets the
    // parent's card instead: what is on, time used, Pause, Add time, End.
    const KID_DEVICE_KEY = 'crundi_kid_device';
    function isKidDevice() {
      if (window.api && window.api.kidLock) return true;
      try { return localStorage.getItem(KID_DEVICE_KEY) === '1'; } catch { return false; }
    }
    function markKidDevice(on) { try { if (on) localStorage.setItem(KID_DEVICE_KEY, '1'); else localStorage.removeItem(KID_DEVICE_KEY); } catch { /* private mode */ } }
    // The card and Cru's note are drawn by app/vendor/crundi-kid.js.
    let kidFrames = null;
    function kidParent() {
      if (!kidFrames && window.CrundiKid) kidFrames = window.CrundiKid.frames({ post: vsPost, openAsk: () => shlApprOpen(), host: $('#shl-notices') });
      return kidFrames;
    }
    function applyKidMode(st) {
      if (userRole === 'collaborator' || !window.CrundiVoice || !window.CrundiVoice.kidMode) return;
      st = st || {};
      if (!st.on) markKidDevice(false);
      if (isKidDevice() || !st.on) window.CrundiVoice.kidMode(st, voiceOpts());
      if (window.CrundiVoice.kidPaused) window.CrundiVoice.kidPaused(!!st.paused);
      const f = kidParent();
      if (f) f.put(st.on && !isKidDevice() ? st : null);
      settingsEvent('voice-kid', st);
    }
    function checkKidMode() {
      if (userRole === 'collaborator') return;
      apiFetch('/api/voice/kid').then((r) => (r.ok ? r.json() : null)).then((d) => { if (d && d.ok) applyKidMode(d); }).catch(() => {});
    }
    // The PC app's tray "Kid mode" item.
    // ─── The PC lock (capability 'pc-lock'): this app's window locked behind the owner's PIN ───
    // "visible": the app stays in view behind a see-through overlay; "full": an
    // opaque lock screen. Hey Cru still works as always (Cru's screen sits above
    // it; the owner's voice check decides what it may change).
    // The screen itself is app/vendor/crundi-kid.js's.
    let pcLock = null;
    function pcLockOn() { return !!pcLock && pcLock.isOn(); }
    function applyPcLock(st) {
      if (!window.api || !window.api.kidLock || !window.CrundiKid || userRole === 'collaborator') return;
      st = st || {};
      if (st.auto && window.api.setAutoLock) window.api.setAutoLock(st.auto);
      const was = pcLockOn();
      if (!pcLock) pcLock = window.CrundiKid.lock({ post: vsPost, onOpen: applyPcLock });
      pcLock.put(st);
      // Cru stays usable: it floats above the lock while it is up (cruFormNow, .shl-locked in shell.css).
      document.body.classList.toggle('shl-locked', pcLockOn());
      cruRefit();
      if (st.on) window.api.kidLock(true);
      else if (was && !kidDeviceLocked()) window.api.kidLock(false);
    }
    function kidDeviceLocked() { try { return !!(window.CrundiVoice && window.CrundiVoice.isKid); } catch { return false; } }
    // Every key and click outside the lock screen and Cru's screen goes nowhere while it is locked.
    ['keydown', 'keyup', 'keypress'].forEach((t) => document.addEventListener(t, (e) => {
      if (!pcLockOn()) return;
      const ok = e.target && e.target.closest && (e.target.closest('#pc-lock') || e.target.closest('.cv-ov'));
      if (!ok) { e.stopPropagation(); e.preventDefault(); }
    }, true));
    // After the whole page script has run (userRole is declared further down:
    // reading it here, at load, stopped the PC app's page at its splash screen).
    if (window.api && window.api.kidLock) setTimeout(() => {
      if (userRole === 'collaborator') return;
      apiFetch('/api/lock').then((r) => r.ok ? r.json() : null).then((st) => { if (st && st.ok) { if (st.on) applyPcLock(st); else if (st.auto && window.api.setAutoLock) window.api.setAutoLock(st.auto); } }).catch(() => {});
    }, 0);
    // The PC app's shortcuts (Ctrl+Shift+L visible, Super+Shift+L full) and its tray items.
    if (window.api && window.api.onPcLock) window.api.onPcLock((mode, by) => {
      if (pcLockOn()) return;
      vsPost('/api/lock/start', { mode: mode === 'visible' ? 'visible' : 'full', by: by === 'auto' ? 'auto' : 'shortcut' }).then((d) => { if (d && d.ok) applyPcLock(d); else toast((d && d.error) || 'The PC lock needs your PIN: set it in Settings, PIN and PC lock', 'error'); }).catch(() => {});
    });
    if (window.api && window.api.onKidStart) window.api.onKidStart(() => { vsPost('/api/voice/kid/start', { by: 'tray' }).then((d) => { if (d && d.ok) { markKidDevice(true); applyKidMode(d); } else toast((d && d.error) || 'Kid mode needs your PIN: set it in Settings, PIN and PC lock'); }).catch(() => {}); });
    // ─── Cru shows the owner things on this page (show_in_crundi, voice/ui-nav.js) ───
    // This page's own id, sent with each turn: Cru moves only the page the owner talked from.
    const crundiPageId = 'pg' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    /** What the page shows, for Cru's "looking at": project, tab, and the focused chat. */
    function cruUiWhere() {
      const p = currentProject ? projOf(currentProject) : null;
      const bits = [];
      bits.push(p ? 'project ' + (p.name || p.alias) + (isWtAlias(currentProject) ? ', its worktree ' + currentProject + ' (branch ' + wtBranchOf(currentProject) + ')' : '') : 'no project open');
      bits.push(currentTab + ' tab');
      if (currentTab === 'workbench' && focusedTermId) {
        const t = terminals.find(x => x.id === focusedTermId);
        if (t && t.kind === 'ui') bits.push('chat "' + String(t.title || '').slice(0, 60) + '"');
      }
      return bits.join(', ');
    }
    const cruSleep = (ms) => new Promise(r => setTimeout(r, ms));
    /** fn() until it gives something, for up to ms (a tab's content loads after the switch). */
    async function cruWaitFor(fn, ms) {
      const end = Date.now() + ms;
      for (;;) { const v = fn(); if (v || Date.now() > end) return v || null; await cruSleep(150); }
    }
    function cruVisible(el) {
      if (!el || !el.getBoundingClientRect || el.closest('.cv-ov, #cru-spot, #cru-spot-note')) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return false;
      const cs = getComputedStyle(el);
      return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05;
    }
    /** The element on the page that best shows [text]: exact text first, then the smallest that holds it. */
    function cruFindText(text) {
      const norm = (s) => String(s || '').replace(/\\s+/g, ' ').trim().toLowerCase();
      const want = norm(text);
      if (!want) return null;
      const root = document.body;
      const seen = new Set(), found = [];
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (norm(n.nodeValue).indexOf(want) < 0) continue;
        const el = n.parentElement;
        if (!el || seen.has(el) || /^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA)$/.test(el.tagName)) continue;
        seen.add(el); found.push(el);
      }
      document.querySelectorAll('[title], [aria-label], [placeholder]').forEach(el => {
        if (seen.has(el)) return;
        const a = norm(el.getAttribute('aria-label')), t = norm(el.getAttribute('title')), ph = norm(el.getAttribute('placeholder'));
        if (a.indexOf(want) >= 0 || t.indexOf(want) >= 0 || ph.indexOf(want) >= 0) { seen.add(el); found.push(el); }
      });
      let best = null, bestScore = Infinity;
      for (const el of found) {
        if (!cruVisible(el) || el === document.body || el === document.documentElement) continue;
        // A whole panel that merely contains the words is not the thing: small elements only.
        const br = el.getBoundingClientRect();
        if (br.width * br.height > window.innerWidth * window.innerHeight * 0.4) continue;
        const own = norm(el.textContent);
        if (own.length > want.length * 6 + 200) continue;
        const label = norm(el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('placeholder'));
        const score = (own === want || label === want ? 0 : own.indexOf(want) === 0 ? 1 : 2) * 100000 + (own.length || label.length);
        if (score < bestScore) { best = el; bestScore = score; }
      }
      if (!best) return null;
      // Ring the thing itself (the button, the card, the row), not a word inside it, while it stays small.
      const up = best.closest('button, a, label, .tab-btn, .kan-card, .kan-li, .fl-f, .term-cell, .mm-node, tr, li, .card, [role="button"]');
      if (up && cruVisible(up)) { const r = up.getBoundingClientRect(); if (r.height <= 260 && r.width <= window.innerWidth * 0.9) return up; }
      return best;
    }
    /** A ring around [el] with Cru's note beside it, following it as the page scrolls or its size changes; gone after a while or on a press.
     *  It is still: placed when something moved, never frame by frame. */
    function cruSpotlight(el, note) {
      cruSpotOff();
      try { el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' }); } catch { el.scrollIntoView(); }
      const ring = document.createElement('div'); ring.id = 'cru-spot';
      document.body.appendChild(ring);
      let tip = null;
      if (note) { tip = document.createElement('div'); tip.id = 'cru-spot-note'; tip.innerHTML = '<b>Cru</b><span></span>'; tip.querySelector('span').textContent = note; document.body.appendChild(tip); }
      let was = '';
      const place = () => {
        if (!el.isConnected) { cruSpotOff(); return; }
        const r = el.getBoundingClientRect(), pad = 6, now = [r.left, r.top, r.width, r.height, window.innerWidth, window.innerHeight].join(' ');
        if (now === was) return;
        was = now;
        ring.style.left = (r.left - pad) + 'px'; ring.style.top = (r.top - pad) + 'px';
        ring.style.width = (r.width + pad * 2) + 'px'; ring.style.height = (r.height + pad * 2) + 'px';
        if (tip) {
          const tw = tip.offsetWidth, th = tip.offsetHeight;
          let top = r.bottom + 12; if (top + th > window.innerHeight - 8) top = Math.max(8, r.top - th - 12);
          tip.style.top = top + 'px'; tip.style.left = Math.max(8, Math.min(window.innerWidth - tw - 8, r.left)) + 'px';
        }
      };
      place();
      const quiet = new AbortController(), on = { capture: true, passive: true, signal: quiet.signal };
      window.addEventListener('scroll', place, on); window.addEventListener('resize', place, on);
      // What moves it with neither (rows arriving above it): looked at twice a second, written only when it moved.
      const look = setInterval(place, 500), end = setTimeout(cruSpotOff, 12000);
      const press = setTimeout(() => document.addEventListener('pointerdown', cruSpotOff, on), 300);
      cruSpotEnd = () => { quiet.abort(); clearInterval(look); clearTimeout(end); clearTimeout(press); };
    }
    let cruSpotEnd = null;
    function cruSpotOff() {
      if (cruSpotEnd) { cruSpotEnd(); cruSpotEnd = null; }
      ['cru-spot', 'cru-spot-note'].forEach(id => { const e = document.getElementById(id); if (e) e.remove(); });
    }
    /** One move from Cru: project, tab, then what to open, then what to ring. Answers the server. */
    async function cruUiGo(d) {
      const ack = (r) => apiFetch('/api/voice/ui/ack', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: d.id, where: cruUiWhere(), ...r }) }).catch(() => {});
      try {
        // What would hide the move: the What's new tour, a picture shown large, the media browser.
        if (window.CrundiWhatsNew && window.CrundiWhatsNew.isOpen()) window.CrundiWhatsNew.close();
        const lb = document.getElementById('media-lightbox');
        if (lb && lb.classList.contains('visible')) closeMediaLightbox();
        if ($('#media-modal') && $('#media-modal').classList.contains('visible')) closeMediaModal();
        const tab = d.tab || '';
        // A chat of a worktree: its folder (or its project, where it shows too); the project's things stay where a
        // worktree of it is open.
        const ct = d.chat ? terminals.find(t => t.id === d.chat) : null;
        const goTo = ct ? chatHome(ct) : d.project;
        if (ct) wbPlaceAim(goTo, ct.id);
        if (goTo && !wtAt(goTo, !!(ct || d.file || WT_FOLDER_TABS.indexOf(tab) >= 0))) {
          if (!projOf(goTo)) return ack({ ok: false, error: 'That project is not on this page' });
          if (isWtAlias(goTo)) { if (!await goFolder(goTo)) return ack({ ok: false, error: 'That worktree is gone; its project is open' }); }
          else await selectProject(goTo);
        }
        if (tab) {
          if (!currentProject && GLOBAL_TABS.indexOf(tab) < 0 && tab !== 'inbox') return ack({ ok: false, error: 'No project is open on the page: say which project' });
          const btn = document.querySelector('.tab-btn[data-tab="' + tab + '"]');
          if (btn && btn.style.display === 'none') return ack({ ok: false, error: 'The ' + tab + ' tab is not shown here' });
          if (tab !== currentTab) switchTab(tab);
        }
        let target = null;
        if (d.chat) {
          target = await cruWaitFor(() => wbReveal(d.chat), 2500);
          if (target && !d.highlight) flashEl(target);
        }
        if (d.card) {
          await loadKanban();
          target = await cruWaitFor(() => { const p = $('#kanban-panel'); return p && p.querySelector('[data-ktask="' + d.card + '"]'); }, 2500);
          if (!target) return ack({ ok: false, error: 'No such card on this project\\'s board' });
          kanUnfoldAround(target);
          if (!d.highlight) flashKanbanTarget({ type: 'task', taskId: d.card });
          // The card's details (its Edit dialog) only when Cru asked to open it.
          if (d.open) kanOpenEdit(d.card);
        }
        if (d.node) {
          await loadMindmap();
          await cruSleep(250);
          if (!mindmapNodes.some(x => x.id === d.node)) return ack({ ok: false, error: 'No such idea on this project\\'s mindmap' });
          // Shown and flashed; its note opens only when Cru asked to open it.
          target = flashMindmapNode(d.node, !!d.open);
        }
        if (d.widget && window.CrundiWidgets && window.CrundiWidgets.selectInTab) window.CrundiWidgets.selectInTab(d.widget);
        if (d.file) {
          if (!currentProject) return ack({ ok: false, error: 'No project is open on the page' });
          // The window says what went wrong; Cru is told too, so it can look the path up (search_files) and try again.
          if (!await CrundiFiles.open(currentProject, d.file)) return ack({ ok: false, error: 'Could not open ' + d.file + ' in ' + folderLabel(currentProject) + ': give its path from the project folder (search_files finds it)' });
        }
        if (d.highlight) {
          const el = await cruWaitFor(() => cruFindText(d.highlight), 2500);
          if (el) { cruSpotlight(el, d.note || ''); return ack({ ok: true, found: true }); }
          if (target) cruSpotlight(target, d.note || '');
          return ack({ ok: true, found: false });
        }
        // An opened note or card dialog sits over the ring: say the note in a toast then.
        if (d.note && target && !d.open) cruSpotlight(target, d.note);
        else if (d.note) toast('Cru: ' + d.note);
        return ack({ ok: true });
      } catch (err) { return ack({ ok: false, error: String((err && err.message) || err) }); }
    }
    // What Cru is given (1.1): the page's means, then the frame it draws into, its form and the shell's callbacks.
    function voiceOpts() {
      return Object.assign({
        // serverHost: this server's name, for the device label (host is now the element Cru draws into).
        apiFetch, token: () => token, serverHost: location.host,
        // Cru may move this page and ring things on it (show_in_crundi); it knows where the page is.
        pageId: crundiPageId, uiWhere: cruUiWhere,
        // The PC lock: Cru works as usual; only its history and files are out of view.
        isLocked: () => pcLockOn(),
        // Cru's own screen on a phone covers the kid mode card: the same frame at its top.
        kidNote: (host) => { const f = kidParent(); return f ? f.note(host) : null; },
        cells: () => projects.map(p => {
          const ts = terminals.filter(t => t.project === p.alias && t.status === 'running');
          const svc = services.filter(sv => sv.alias === p.alias);
          const kind = ts.some(t => t.agentState === 'needs-input') ? 'needs'
            : ts.some(t => t.agentState === 'working') ? 'working'
            : ts.some(t => t.agentState === 'waiting') ? 'waiting'
            : svc.some(sv => sv.status === 'running') || ts.length ? 'running' : 'idle';
          return { name: p.name || p.alias, kind, service: svc.length ? svc.some(sv => sv.status === 'running') : null };
        }),
        // What Cru showed in a reply, drawn by the chat panel's code (crundi-widgets.js), set up first if need be.
        replyMedia: (items) => ((widgetsReady || widgetsOn()) && window.CrundiWidgets.replyMedia ? window.CrundiWidgets.replyMedia('cru-voice', items) : null),
      }, cruFrameOpts());
    }
    // The usage history (3.2.3): a dialog on the desktop, a sheet titled "Usage" on the phone, the same content
    // (#shl-usage-body) moved into whichever is shown. from: what opened it (Cru's rings), where focus goes back to
    // when it closes; the meters otherwise.
    let usageFrom = null;
    function openUsageModal(from) {
      // The chart is the account's usage history. Collaborators get their own
      // bar and nothing else (the server refuses /api/usage to them as well).
      if (userRole === 'collaborator') return;
      const body = document.getElementById('shl-usage-body');
      if (isPhone()) {
        const sh = shlSheet('shl-usage-sheet', 'Usage');
        sh.classList.add('shl-sheet--long');
        const slot = sh.querySelector('.shl-sheet__body');
        if (body && body.parentNode !== slot) slot.appendChild(body);
        drawUsageSheetMeters();
        CrundiDS.openSheet(sh);
        shlSheetTrigger(sh, document.getElementById('shl-meters'));
      } else {
        const box = document.querySelector('#usage-modal .shl-usage__box');
        if (body && box && body.parentNode !== box) box.insertBefore(body, box.firstChild);
        drawUsageSheetMeters();
        CrundiDS.overCru($('#usage-modal'), from);
        $('#usage-modal').classList.add('visible');
        const meters = document.getElementById('shl-meters'); if (meters) meters.setAttribute('aria-expanded', 'true');
        usageFrom = from && from.focus ? from : null;
        const c = document.getElementById('uc-close'); if (c) c.focus();
      }
      ucDrawIn = true;
      loadUsageChart(usageChartRange);
      loadApiSpend();
    }
    // The voice assistant's spend on the Claude API (and Deepgram), this
    // month, under the subscription chart. Owner only; hidden on a server
    // without the voice assistant (404) or on any error.
    function fmtUsd(n) {
      const v = Number(n) || 0;
      return '$' + (v > 0 && v < 0.01 ? v.toFixed(4) : v.toFixed(2));
    }
    // A spend's day, '1 Jan': the day first, as every date (ruling 29); it is never a year away, so without the year.
    function spendDay(iso) {
      return CrundiDS.dateText(String(iso || '').slice(0, 10) + 'T12:00', { clock: false, year: false }) || String(iso || '');
    }
    // The most the server takes for a limit is what Settings saves for none.
    function spendOf(used, limit) { return limit >= 100000 ? fmtUsd(used) + ', no limit' : fmtUsd(used) + ' of ' + fmtUsd(limit); }
    async function loadApiSpend() {
      const box = $('#uc-api');
      if (!box) return;
      if (userRole === 'collaborator') { box.hidden = true; return; }
      try {
        const r = await apiFetch('/api/voice/settings');
        if (!r.ok) { box.hidden = true; return; }
        const d = await r.json();
        if (!d || !d.ok || !d.spend) { box.hidden = true; return; }
        const sp = d.spend;
        const day = spendDay;
        // Claude and Deepgram bill apart: each its own month, bar and limit (D46).
        const bar = (fillId, used, limit) => { const pct = limit > 0 ? Math.min(100, (used / limit) * 100) : (used > 0 ? 100 : 0); $(fillId).style.width = pct.toFixed(1) + '%'; };
        const climit = Number(d.monthlyLimitUsd) || 0, cused = Number(sp.claudeUsd) || 0;
        const dlimit = Number(d.deepgramLimitUsd) || 0, dused = Number(sp.deepgramUsd) || 0;
        const turns = Number(sp.turns) || 0;
        $('#uc-api-amount').textContent = spendOf(cused, climit);
        bar('#uc-api-fill', cused, climit);
        const meta = $('#uc-api-meta');
        meta.textContent = turns + (turns === 1 ? ' request' : ' requests') + (d.nextReset ? ' · restarts ' + day(d.nextReset) : '');
        // Past a limit, a line of its own under the meta, in --bad, in Android's words (F337).
        const warn = (id, on, words) => { const w = $(id); if (!w) return; if (w.textContent !== (on ? words : '')) w.textContent = on ? words : ''; w.hidden = !on; };
        warn('#uc-api-warn', !!d.limitReached, 'Limit reached: voice stops until it restarts');
        const dg = $('#uc-dg');
        if (dg) {
          $('#uc-dg-amount').textContent = spendOf(dused, dlimit);
          bar('#uc-dg-fill', dused, dlimit);
          $('#uc-dg-meta').textContent = 'Listening and speaking' + (d.deepgramNextReset ? ' · restarts ' + day(d.deepgramNextReset) : '');
          warn('#uc-dg-warn', !!d.deepgramLimitReached, 'Limit reached: the phone\\'s own voice and recogniser take over');
          dg.classList.toggle('over', !!d.deepgramLimitReached);
          dg.hidden = false;
        }
        box.classList.toggle('over', !!d.limitReached);
        box.hidden = false;
        loadAccountUsage(d);
      } catch { box.hidden = true; }
    }
    // What Anthropic itself reports the whole account has cost this billing
    // month (every key, not only the voice assistant). Needs an Admin API key;
    // without one, a hint where to add it.
    async function loadAccountUsage(d) {
      const el = $('#uc-api-account');
      if (!el) return;
      el.hidden = true;
      try {
        const r = await apiFetch('/api/voice/account-usage');
        if (!r.ok) return;
        const a = await r.json();
        if (a && a.ok) {
          const since = spendDay(a.since);
          el.textContent = 'Anthropic, whole account: ' + fmtUsd(a.totalUsd) + ' since ' + since;
        } else if (a && a.needsKey) {
          el.textContent = 'To see the whole account as Anthropic reports it, add an Admin API key in Settings, Voice assistant';
        } else {
          el.textContent = 'Anthropic account usage: ' + ((a && a.error) || 'unavailable');
        }
        el.hidden = false;
      } catch { /* leave it hidden */ }
    }
    function closeUsageModal() {
      const m = $('#usage-modal');
      if (!m || !m.classList.contains('visible')) return;
      m.classList.remove('visible');
      const meters = document.getElementById('shl-meters');
      if (meters) meters.setAttribute('aria-expanded', 'false');
      const back = usageFrom && usageFrom.isConnected && usageFrom.offsetParent !== null ? usageFrom : meters;
      usageFrom = null;
      if (back) back.focus();
    }
    async function loadUsageChart(range) {
      usageChartRange = range;
      $$('#uc-ranges button').forEach(b => { const on = b.dataset.range === range; b.classList.toggle('active', on); b.setAttribute('aria-checked', on ? 'true' : 'false'); });
      $$('#uc-metric button').forEach(b => { const on = !!usageChartShow[b.dataset.metric]; b.classList.toggle('active', on); b.setAttribute('aria-checked', on ? 'true' : 'false'); });
      const asked = ++ucAsked, host = $('#uc-chart');
      if (host && !host.querySelector('.inf-uc')) { host.textContent = ''; host.appendChild(CrundiDS.loading('Loading the chart')); }
      let got = [];
      try {
        const r = await apiFetch('/api/usage/history?range=' + encodeURIComponent(range));
        const d = await r.json();
        got = (d && d.records) || [];
      } catch { /* drawn as nothing recorded */ }
      if (asked !== ucAsked) return;   // another range was chosen meanwhile
      usageChartRecords = got;
      renderUsageChart();
    }

    // Fritsch–Carlson monotone cubic interpolation → smooth, non-overshooting.
    function monotoneFn(xs, ys) {
      const n = xs.length;
      if (n < 2) return () => ys[0];
      const dx = [], slope = [];
      for (let i = 0; i < n - 1; i++) { dx[i] = xs[i + 1] - xs[i]; slope[i] = (ys[i + 1] - ys[i]) / dx[i]; }
      const m = new Array(n);
      m[0] = slope[0]; m[n - 1] = slope[n - 2];
      for (let i = 1; i < n - 1; i++) {
        if (slope[i - 1] * slope[i] <= 0) m[i] = 0;
        else { const w1 = 2 * dx[i] + dx[i - 1], w2 = dx[i] + 2 * dx[i - 1]; m[i] = (w1 + w2) / (w1 / slope[i - 1] + w2 / slope[i]); }
      }
      return (x) => {
        if (x <= xs[0]) return ys[0];
        if (x >= xs[n - 1]) return ys[n - 1];
        let i = 0; while (x > xs[i + 1]) i++;
        const h = dx[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t;
        return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i]
          + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
      };
    }

    // Build the band + line + dot layers for one metric. Returns null when there
    // isn't enough data to draw a curve (the caller shows a friendly empty state).
    function buildMetricLayers(pal, t0, span, x, y) {
      const aKey = pal.aKey, oKey = pal.oKey;
      const recs = Array.isArray(usageChartRecords) ? usageChartRecords : [];
      // strictly-increasing timestamps (drop dupes) so the interpolator is safe
      const pts = recs
        .filter(r => r && r.at >= t0 && r[aKey] != null && r[oKey] != null)
        .filter((p, i, a) => i === 0 || p.at !== a[i - 1].at);
      if (pts.length < 2) return null; // need at least two samples for a curve
      const xs = pts.map(p => p.at);
      const fA = monotoneFn(xs, pts.map(p => p[aKey]));
      const fO = monotoneFn(xs, pts.map(p => p[oKey]));
      const x0p = x(xs[0]), x1p = x(xs[xs.length - 1]);
      const steps = Math.max(2, Math.min(260, Math.round((x1p - x0p) / 2)));
      const S = [];
      for (let i = 0; i <= steps; i++) {
        const t = xs[0] + (xs[xs.length - 1] - xs[0]) * (i / steps);
        const a = Math.max(0, Math.min(100, fA(t))), o = Math.max(0, Math.min(100, fO(t)));
        S.push({ px: x(t), ay: y(a), oy: y(o), d: a - o });
      }
      let overP = '', underP = '';
      const quad = (x0, oy0, ay0, x1, ay1, oy1) => 'M' + x0 + ',' + oy0 + ' L' + x0 + ',' + ay0 + ' L' + x1 + ',' + ay1 + ' L' + x1 + ',' + oy1 + ' Z ';
      const tri = (ax, ay, bx, by, cx, cy) => 'M' + ax + ',' + ay + ' L' + bx + ',' + by + ' L' + cx + ',' + cy + ' Z ';
      for (let i = 0; i < S.length - 1; i++) {
        const p = S[i], q = S[i + 1];
        if (p.d === 0 && q.d === 0) continue;
        if ((p.d >= 0 && q.d >= 0) || (p.d <= 0 && q.d <= 0)) {
          const seg = quad(p.px, p.oy, p.ay, q.px, q.ay, q.oy);
          if ((p.d + q.d) > 0) overP += seg; else underP += seg;
        } else {
          const fr = p.d / (p.d - q.d);
          const cx = p.px + (q.px - p.px) * fr, cy = p.ay + (q.ay - p.ay) * fr;
          const left = tri(p.px, p.oy, p.px, p.ay, cx, cy);
          const right = tri(cx, cy, q.px, q.ay, q.px, q.oy);
          if (p.d > 0) { overP += left; underP += right; } else { underP += left; overP += right; }
        }
      }
      const linePath = (key) => 'M' + S.map(s => s.px + ',' + s[key]).join(' L');
      // No per-point dots (they clutter); exact values come from the hover tooltip.
      const last = pts[pts.length - 1];
      const label = '<text x="' + (x(last.at) + 8) + '" y="' + (y(last[aKey]) + 4) + '" class="inf-uc__lbl" style="fill:' + pal.line + '">' + pal.short + '</text>';
      const band = '<path d="' + underP + '" fill="url(#uc-g-' + pal.key + '-under)"/>'
        + '<path d="' + overP + '" fill="url(#uc-g-' + pal.key + '-over)"/>';
      const lines = '<path d="' + linePath('oy') + '" class="inf-uc__line inf-uc__line--target" style="stroke:' + pal.line + '"/>'
        + '<path d="' + linePath('ay') + '" class="inf-uc__line" style="stroke:' + pal.line + '"/>';
      return { band, lines, dotsLabel: label };
    }

    function renderUsageChart() {
      const host = $('#uc-chart'); if (!host) return;
      // Drawn at the size it shows, one unit a pixel, so its words are 12 px at any width (the phone sheet scaled a
      // 660-wide drawing down to 5 px words, F216). Drawn again when its width changes, never on a timer.
      const hw = Math.round(host.clientWidth || 0);
      if (hw >= 200) { UC.W = hw; UC.H = isPhone() ? 240 : 300; }
      ucWatchSize(host);
      const { W, H, padL, padR, padT, padB } = UC;
      const spans = { '5h': 5 * MS_HOUR, day: MS_DAY, week: 7 * MS_DAY, month: 30 * MS_DAY };
      const span = spans[usageChartRange] || spans.week;
      // For the 5h / week ranges, frame the CURRENT window (start → reset) using
      // the reset time of the latest sample, rather than a trailing window — so
      // you see the whole live window with the remaining time to reset.
      const recsAll = Array.isArray(usageChartRecords) ? usageChartRecords : [];
      const lastRec = recsAll[recsAll.length - 1];
      let t1 = Date.now();
      if (usageChartRange === '5h' && lastRec && lastRec.fiveReset) t1 = new Date(lastRec.fiveReset).getTime();
      else if (usageChartRange === 'week' && lastRec && lastRec.weekReset) t1 = new Date(lastRec.weekReset).getTime();
      const t0 = t1 - span;
      const x = (t) => padL + (W - padL - padR) * Math.max(0, Math.min(1, (t - t0) / span));
      const y = (v) => padT + (H - padT - padB) * (1 - Math.max(0, Math.min(100, v)) / 100);
      const now = Date.now();
      const nowMark = (now > t0 && now < t1)
        ? '<line x1="' + x(now) + '" y1="' + padT + '" x2="' + x(now) + '" y2="' + (H - padB) + '" class="inf-uc__mark"/>'
          + '<text x="' + x(now) + '" y="' + (padT + 9) + '" text-anchor="middle" class="inf-uc__now">now</text>'
        : '';

      $$('#uc-metric button').forEach(b => { const on = !!usageChartShow[b.dataset.metric]; b.classList.toggle('active', on); b.setAttribute('aria-checked', on ? 'true' : 'false'); });

      let grid = '';
      for (let v = 0; v <= 100; v += 25) {
        const yy = y(v);
        grid += '<line x1="' + padL + '" y1="' + yy + '" x2="' + (W - padR) + '" y2="' + yy + '" class="inf-uc__grid"/>';
        grid += '<text x="' + (padL - 6) + '" y="' + (yy + 3) + '" text-anchor="end" class="inf-uc__axis">' + v + '%</text>';
      }
      // A day or less: the time on a 24-hour clock, HH:mm, whatever the browser's locale (F335, as Android's chart).
      const hhmm = (dt) => String(dt.getHours()).padStart(2, '0') + ':' + String(dt.getMinutes()).padStart(2, '0');
      const fmtT = (t) => { const dt = new Date(t); return span <= MS_DAY ? hhmm(dt) : CrundiDS.dateText(dt, { clock: false, year: false }); };
      let xlabels = '';
      const tick = (t) => { xlabels += '<text x="' + x(t) + '" y="' + (H - 8) + '" text-anchor="middle" class="inf-uc__axis">' + fmtT(t) + '</text>'; };
      if (span <= MS_DAY) { for (let i = 0; i <= 4; i++) tick(t0 + span * i / 4); }
      else {
        // Days on local midnights, as Android's chart (F283, F300): a midnight takes its date where its day number
        // (local days since the epoch) is a multiple of the step, the step being the fewest days that are 48 wide.
        // So every day, every other day, or fewer on a narrow Month; and the same days at every redraw.
        const dayPx = (W - padL - padR) * MS_DAY / span;
        const step = Math.max(1, Math.ceil(48 / dayPx));
        const d = new Date(t0); d.setHours(0, 0, 0, 0); if (d.getTime() < t0) d.setDate(d.getDate() + 1);
        for (; d.getTime() <= t1; d.setDate(d.getDate() + 1)) {
          const dayNo = Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / MS_DAY);
          if (dayNo % step === 0) tick(d.getTime());
        }
      }

      const enabled = ['week', 'five'].filter(m => usageChartShow[m]);
      const lg = $('#uc-legend');
      if (!enabled.length) {
        host.innerHTML = ''; host.appendChild(CrundiDS.empty({ icon: 'bar-chart', title: 'No window chosen', body: 'Choose Week or 5 hours under Window to see the chart.' }));
        if (lg) lg.innerHTML = '';
        return;
      }

      // bands underneath, lines/dots on top — so the two metrics don't bury each other
      let bands = '', lines = '', dotsLabels = '', legend = '';
      const activePals = [];
      for (const m of enabled) {
        const pal = UC_PAL[m];
        const layers = buildMetricLayers(pal, t0, span, x, y);
        if (!layers) continue;
        bands += layers.band; lines += layers.lines; dotsLabels += layers.dotsLabel;
        activePals.push(pal);
        legend += '<span class="inf-uc__lg"><b>' + pal.name + '</b>'
          + '<i style="background:' + pal.line + '"></i>actual'
          + '<i class="is-dash" style="border-color:' + pal.line + '"></i>target</span>';
      }
      if (!activePals.length) {
        host.innerHTML = ''; host.appendChild(CrundiDS.empty({ icon: 'bar-chart', title: 'No usage recorded in this range yet', body: 'The chart fills in as samples come in.' }));
        if (lg) lg.innerHTML = '';
        return;
      }

      const grad = (id, stops) => '<linearGradient id="' + id + '" x1="0" y1="' + padT + '" x2="0" y2="' + (H - padB)
        + '" gradientUnits="userSpaceOnUse"><stop offset="0" style="stop-color:' + stops[0] + '"/><stop offset="1" style="stop-color:' + stops[1] + '"/></linearGradient>';
      let defs = '';
      for (const pal of activePals) {
        // Over pace: the ramp's far end (--bad) at the top, fading to its near end, as the meters colour it.
        defs += grad('uc-g-' + pal.key + '-under', ['color-mix(in srgb, var(--ok) 40%, transparent)', 'color-mix(in srgb, var(--ok) 6%, transparent)']) + grad('uc-g-' + pal.key + '-over', [ucAlpha(ucOverColor(25), 0.5), ucAlpha(ucOverColor(0.01), 0.1)]);
      }
      host.innerHTML =
        '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" class="inf-uc">'
        + '<defs>' + defs + '</defs>'
        + '<g>' + grid + xlabels + '</g><g' + (ucDrawIn ? ' class="ds-draw"' : '') + '>' + bands + lines + '</g>' + dotsLabels + nowMark
        + '<line id="uc-guide" x1="0" y1="' + padT + '" x2="0" y2="' + (H - padB) + '" class="inf-uc__mark" style="display:none"/>'
        + '</svg>';
      if (lg) lg.innerHTML = legend + '<span class="inf-uc__lg"><i class="is-band is-under"></i>under pace</span><span class="inf-uc__lg"><i class="is-band" style="background:linear-gradient(90deg,' + ucOverColor(0.01) + ',' + ucOverColor(25) + ')"></i>over pace</span>';

      ucDrawIn = false;
      bindUsageHover(host, activePals, x, t0, span);
    }

    let ucSizeObs = null;
    function ucWatchSize(host) {
      if (ucSizeObs || !window.ResizeObserver) return;
      ucSizeObs = new ResizeObserver(() => {
        const w = Math.round(host.clientWidth || 0);
        if (w >= 200 && Math.abs(w - UC.W) > 4 && host.querySelector('.inf-uc')) renderUsageChart();
      });
      ucSizeObs.observe(host);
    }
    // The over-pace ramp (just ahead to --bad at 25 points) asked of the design system's own pace model, never a
    // copy of its colours (F241): the colour a meter would take for this many points ahead.
    function ucOverColor(gap) {
      const now = Date.now();
      const m = window.CrundiDS ? CrundiDS.pace({ used: 50 + Math.max(0.01, Math.min(50, gap)), resetsAt: now + 50000, windowMs: 100000, now, segments: 5 }) : null;
      return (m && m.overColor) || 'var(--bad)';
    }
    // A colour of the ramp ('#rrggbb') at an alpha, for the chart's band.
    function ucAlpha(hex, a) {
      const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex || ''));
      return m ? 'rgba(' + parseInt(m[1], 16) + ',' + parseInt(m[2], 16) + ',' + parseInt(m[3], 16) + ',' + a + ')' : hex;
    }
    function bindUsageHover(host, pals, x, t0, span) {
      const svg = host.querySelector('.inf-uc');
      const guide = host.querySelector('#uc-guide');
      const tip = $('#uc-tip');
      if (!svg) return;
      const inRange = usageChartRecords.filter(r => r.at >= t0);
      const fmtFull = (t) => CrundiDS.dateText(t, { today: span > MS_DAY, year: false });
      const onMove = (ev) => {
        const rect = svg.getBoundingClientRect();
        const relX = (ev.clientX - rect.left) / rect.width * UC.W;
        let best = null, bestDx = Infinity;
        for (const p of inRange) { const dxp = Math.abs(x(p.at) - relX); if (dxp < bestDx) { bestDx = dxp; best = p; } }
        if (!best) return;
        const gx = x(best.at);
        guide.setAttribute('x1', gx); guide.setAttribute('x2', gx); guide.style.display = '';
        let rows = '<div class="inf-uc__tip-t">' + fmtFull(best.at) + '</div>';
        for (const pal of pals) {
          const a = best[pal.aKey], o = best[pal.oKey];
          if (a == null || o == null) continue;
          const over = a - o;
          // Ahead of pace takes the over-pace ramp (just ahead to --bad at 25 points), as the meters do.
          const verdict = over > 0 ? '<span style="color:' + ucOverColor(over) + '">' + over + '% over pace</span>' : (over < 0 ? '<span>' + (-over) + '% under pace</span>' : 'on pace');
          rows += '<div class="inf-uc__tip-r"><i style="background:' + pal.line + '"></i><span>' + pal.name + '</span><span class="inf-uc__tip-f">' + a + '%, target ' + o + '%</span></div>'
            + '<div class="inf-uc__tip-v">' + verdict + '</div>';
        }
        tip.innerHTML = rows;
        tip.style.display = 'block';
        const px = gx / UC.W * host.clientWidth;
        tip.style.left = Math.min(host.clientWidth - tip.offsetWidth - 6, Math.max(6, px + 10)) + 'px';
        tip.style.top = '10px';
      };
      const onLeave = () => { guide.style.display = 'none'; tip.style.display = 'none'; };
      svg.addEventListener('mousemove', onMove);
      svg.addEventListener('mouseleave', onLeave);
      svg.addEventListener('touchend', onLeave);
      svg.addEventListener('touchcancel', onLeave);
      svg.addEventListener('touchstart', (e) => { if (e.touches[0]) onMove(e.touches[0]); }, { passive: true });
      svg.addEventListener('touchmove', (e) => { if (e.touches[0]) onMove(e.touches[0]); }, { passive: true });
    }

    function setupUsageModal() {
      // The meters button opens it through the click switch (usage-open); Escape closes it.
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeUsageModal(); });
      $('#uc-close').addEventListener('click', closeUsageModal);
      $('#usage-modal').addEventListener('click', (e) => { if (e.target.id === 'usage-modal') closeUsageModal(); });
      $('#uc-ranges').addEventListener('click', (e) => { const b = e.target.closest('button[data-range]'); if (b && b.dataset.range !== usageChartRange) { ucDrawIn = true; loadUsageChart(b.dataset.range); } });
      $('#uc-metric').addEventListener('click', (e) => {
        const b = e.target.closest('button[data-metric]');
        if (!b) return;
        usageChartShow[b.dataset.metric] = !usageChartShow[b.dataset.metric]; // independent on/off
        renderUsageChart();
      });
    }

    // ─── What's new ───
    // Shown once after an install or an update, when the app has had time to
    // finish loading and nothing else is asking for attention. The server
    // decides what there is to show (and that it is the owner asking); Skip
    // and Done both mark it seen. "all" is the Settings button: the latest
    // edition again, whenever asked.
    let whatsNewTries = 0;
    function scheduleWhatsNew() { whatsNewTries = 0; setTimeout(maybeShowWhatsNew, 1600); }
    async function maybeShowWhatsNew() {
      if (!window.CrundiWhatsNew || window.CrundiWhatsNew.isOpen()) return;
      // Not on top of a dialog, a full-screen pane, or a page still loading.
      const busy = document.readyState !== 'complete' || document.querySelector('.ds-dlg.is-open, .ds-sheet.is-open, .shl-usage.visible, #media-lightbox.visible') || document.fullscreenElement;
      if (busy) { if (++whatsNewTries < 20) setTimeout(maybeShowWhatsNew, 1500); return; }
      openWhatsNew(false);
    }
    async function openWhatsNew(all) {
      if (!window.CrundiWhatsNew) return;
      let d;
      try { d = await (await apiFetch('/api/whatsnew' + (all ? '?all=1' : ''))).json(); } catch { return; }
      if (!d || !d.ok || !d.steps || !d.steps.length) { if (all) toast('Nothing new to show for this version.'); return; }
      window.CrundiWhatsNew.open(d, {
        // Its row, for the last page's words: on a phone Settings is in More (F54).
        where: isPhone() ? 'More, then Settings' : 'Settings',
        onClose: () => { if (!all) apiFetch('/api/whatsnew/seen', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(() => {}); },
      });
    }

    // The start-up screen goes once there is something real to show: the app,
    // or the sign-in form. If start-up is slow it says so, so a stuck server
    // does not look like a frozen page.
    const bootNote = (text) => { const n = document.getElementById('boot-note'); if (n) n.textContent = text; };
    const bootSlowTimers = [setTimeout(bootNote, 1500, 'Starting your workbench'), setTimeout(bootNote, 6000, 'The server is taking a while to answer')];
    function hideBoot() {
      bootSlowTimers.forEach(clearTimeout);
      const b = document.getElementById('boot');
      if (b) {
        b.classList.add('gone');
        // Once it has faded, out of the layout: hidden only by visibility, its robot went on blinking and waving
        // behind the app for good (rule 2: nothing drawn while idle).
        setTimeout(() => { if (b.classList.contains('gone')) b.style.display = 'none'; }, 320);
      }
    }
    // ─── An app signing in through this page (src/app-login.js) ───
    // The native PC client opens <server>/?app=<id>. Kept across a sign-in
    // provider's redirect, and taken out of the address bar.
    (function () {
      try {
        var m = location.search.match(/[?&]app=([a-f0-9]{24})/);
        if (m) { sessionStorage.setItem('crundi_app_login', m[1]); history.replaceState(null, '', location.pathname + location.hash); }
      } catch (e) { /* no storage: the request just waits for another try */ }
    })();
    // Once signed in: "Sign in Crundi on <device>?", with the code to compare.
    async function checkAppLogin() {
      var id = null;
      try { id = sessionStorage.getItem('crundi_app_login'); sessionStorage.removeItem('crundi_app_login'); } catch (e) { /* none */ }
      if (!id || userRole === 'collaborator') return;
      var r = null;
      try { r = await (await apiFetch('/api/auth/app/info', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: id }) })).json(); } catch (e) { return; }
      askInTurn(async function () {
        var name = (r && r.device && r.device.name) || 'this computer';
        if (!r || !r.ok) { await CrundiDS.form({ title: 'Sign-in request', intro: (r && r.error) || 'This sign-in request has expired.', noOk: true, cancel: 'Close' }); return; }
        var code = document.createElement('div');
        code.className = 'ar-code ar-code--ask ds-mono';
        code.textContent = r.confirmCode;
        var answer = async function (how) {
          var a = await postJson('/api/auth/app/' + how, { id: id }).catch(function () { throw new Error('Could not reach the server'); });
          if (!a.ok) throw new Error(a.error || 'That did not work');
        };
        var yes = await CrundiDS.ask({
          title: 'Sign in Crundi on ' + name + '?', confirm: 'Allow',
          body: 'The Crundi app on ' + name + ' asked to sign in as you. Allow it only if you started this, and the code below matches the one the app shows.',
        }, { cancel: 'Deny', extra: code, onOk: function () { return answer('approve'); } });
        // Put away without a yes is a no: the request does not stay open.
        if (yes) { toast('Crundi on ' + name + ' is signed in. You can go back to the app.', 'success'); return; }
        try { await answer('deny'); toast('Sign-in denied'); } catch (e) { toast(e.message, 'error'); }
      });
    }
    // What start-up has to ask (an app signing in, an older bot's data) is asked one after the other.
    var startAsk = Promise.resolve();
    function askInTurn(fn) { startAsk = startAsk.then(fn, fn); return startAsk; }

    // ─── The top bar (docs/build/redesign-2.md 3.1, 3.11) ───
    // Drawn from the static markup once; afterwards each part is written only when what it shows changes.
    // Nothing here runs on a clock: the Telegram poll fetches every 15 s (as it did) and writes only a change.
    function shlTopInit() {
      shlPaintIcons(document.getElementById('app'));
      const k = document.getElementById('shl-search-k');
      if (k && /Mac|iPhone|iPad/.test(navigator.platform || '')) k.textContent = '\\u2318 K';
      const word = document.getElementById('shl-word');
      if (word) word.title = 'Crundi on ' + location.host;
      shlWatchMark();
      shlWatchChips();
      shlWatchTopFit();
      // The server's list, asked once at start, so menus rarely have to say 'Checking…' (they never wait for it).
      shlCaps.ready();
      shlWatchTabMarks();
      // The tabs' widths are measured again once the web fonts have come (a cold load measures the fallback font).
      if (document.fonts) {
        if (document.fonts.ready) document.fonts.ready.then(() => shlTabsFit(true));
        if (document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', () => shlTabsFit(true));
      }
      shlWatchGridScroll();
      shlWatchKeyboard();
      // "Updated 2 minutes ago" is worked out when it is read: on hover or focus of the meters, and on coming back
      // to the page. Never on a clock.
      const layItem = document.querySelector('#wb-add-menu [data-action="wb-layout-menu"]');
      if (layItem) layItem.addEventListener('click', () => { openWbLayoutMenu.rect = layItem.getBoundingClientRect(); });
      const mt = document.getElementById('shl-meters');
      if (mt) { mt.addEventListener('pointerenter', drawMeters); mt.addEventListener('focus', drawMeters); }
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') drawMeters(); });
      // Crossing the phone breakpoint switches the meters' form and the shell's phone parts.
      const onBp = () => {
        drawMeters(); renderCollabBar(); shlChipsFit(); shlPhoneSync(); shlTabsFit();
        if (currentProject && currentTab === 'workbench') {
          renderTermGrid();
          // The strip and the body agree across the switch (F329): the phone shows the panel the strip marks as
          // current (the one shown on the narrow desktop, or the focused one), once the new layout is drawn.
          if (isPhone()) {
            const key = shlShownKey || (focusedTermId ? 'live:' + focusedTermId : '');
            if (key) requestAnimationFrame(() => { if (isPhone() && shlPanelEl(key)) shlShowCell(key); });
          }
        }
      };
      if (phoneMql.addEventListener) phoneMql.addEventListener('change', onBp); else if (phoneMql.addListener) phoneMql.addListener(onBp);
      // The key tools follow the device: each terminal's foot is drawn again in its new form (the draft stays).
      const onKeys = () => {
        document.querySelectorAll('#term-grid .term-cell[data-ctype="live"]').forEach((cell) => {
          const old = cell.querySelector(':scope > .shl-tin');
          const t = terminals.find(x => x.id === cell.dataset.tid);
          if (old && t) old.replaceWith(shlTermFoot(t));
        });
      };
      if (keysMql.addEventListener) keysMql.addEventListener('change', onKeys); else if (keysMql.addListener) keysMql.addListener(onKeys);
      drawMeters();
      shlNamesApply();
    }

    // The mark is Cru's button (Q6, phase 5 3.1). CrundiVoice.attach gives it the click, hover and push to talk; the
    // mark keeps the head (an older crundi-voice.js drew its wordmark into it). Unheard reports: the sky dot, with the
    // count in the tooltip and the label. Cru open: the mark is pressed, by Cru's own open and close (cruShowFrames).
    function shlMarkHead(b) {
      if (!b || b.querySelector('.shl-mark__in .cb-headmark')) return;
      b.innerHTML = '<span class="shl-mark__in">' + SHL_HEAD + '</span><span class="shl-mark__un" aria-hidden="true"></span>';
    }
    let SHL_HEAD = '';
    function shlMarkLabel() {
      const b = document.getElementById('shl-mark'); if (!b || userRole === 'collaborator') return;
      const n = window.CrundiVoice && voiceAttached ? (window.CrundiVoice.unread || 0) : 0;
      // The same words on every client (phase 5, F57): 'Talk to Cru', and the count of reports nobody heard.
      const label = n ? 'Talk to Cru, ' + n + ' unheard' : 'Talk to Cru';
      if (b.title !== label) b.title = label;
      if (b.getAttribute('aria-label') !== label) b.setAttribute('aria-label', label);
    }
    function shlWatchMark() {
      const b = document.getElementById('shl-mark'); if (!b) return;
      const head = b.querySelector('.shl-mark__in');
      SHL_HEAD = head ? head.innerHTML : '';
      if (window.MutationObserver) {
        // crundi-voice.js toggles cru-unread on the button when the unread count changes (an older one wrote its title): ours goes back.
        new MutationObserver(() => shlMarkLabel()).observe(b, { attributes: true, attributeFilter: ['title', 'class'] });
      }
    }

    // crundi / Project ▾: the name truncates first (P10); its picture is the project's own, or its letters.
    function shlPicHtml(p, size) {
      const src = p ? projIconSrc(p.icon) : '';
      const cls = 'ds-pic ds-pic--' + size;
      if (src) return '<span class="' + cls + '" aria-hidden="true"><img class="ds-pic__img" src="' + escHtml(src) + '" alt=""></span>';
      return '<span class="' + cls + '" aria-hidden="true">' + escHtml(p ? projectInitials(p.name || p.alias) : '') + '</span>';
    }
    let shlFlashing = false;
    function paintProjectIcon() {
      // A worktree open: its project's picture and name, then "/ branch" (cut first when the bar is short).
      const p = projOf(currentProject);
      const wb = p && isWtAlias(currentProject) ? wtBranchOf(currentProject) : '';
      const wtEl = document.getElementById('current-worktree');
      if (wtEl) {
        // The slash is its own span: on a phone, short of room, the name and the slash go and the branch is cut last.
        const wtText = wb && !shlFlashing ? '/ ' + wb : '';
        if (wtEl.textContent !== wtText) wtEl.innerHTML = wtText ? '<span class="shl-proj__sl">/ </span>' + escHtml(wb) : '';
        if (wtEl.hidden !== !wtText) wtEl.hidden = !wtText;
        const pb = document.getElementById('shl-proj');
        if (pb && pb.classList.contains('has-wt') !== !!wtText) pb.classList.toggle('has-wt', !!wtText);
        // On a phone the word crundi and its slash go too (the robot stays), so the branch has their room.
        const where = pb && pb.parentElement;
        if (where && where.classList.contains('has-wt') !== !!wtText) where.classList.toggle('has-wt', !!wtText);
      }
      const pic = document.getElementById('shl-proj-pic');
      if (pic) {
        const html = p ? shlPicHtml(p, 16) : '';
        if (pic.__html !== html) {
          pic.__html = html;
          if (!html) { pic.hidden = true; pic.innerHTML = ''; }
          else { pic.hidden = false; const tmp = document.createElement('div'); tmp.innerHTML = html; pic.innerHTML = tmp.firstChild.innerHTML; }
        }
      }
      const name = document.getElementById('current-project');
      const want = p ? (p.name || p.alias) : (currentProject || 'No project');
      if (name && !shlFlashing && name.textContent !== want) name.textContent = want;
      const btn = document.getElementById('shl-proj');
      // Written only when it changes (rule 2, F219), and not over the flash's own title.
      const tip = p ? (p.name || p.alias) + (wb ? ' / ' + wb : '') + ': switch project' : 'Choose a project';
      if (btn && !shlFlashing && btn.title !== tip) btn.title = tip;
    }
    // A new message in the inbox shows its first line in place of the project's name for 3.5 s, once (Q9a).
    let shlFlashTimer = null;
    function shlFlash(item) {
      const name = document.getElementById('current-project');
      if (!name || !item) return;
      const line = String(item.title || item.text || '').split(/\\r?\\n/)[0].trim();
      if (!line) return;
      clearTimeout(shlFlashTimer);
      shlFlashing = true;
      name.textContent = line;
      name.classList.add('is-flash');
      const wtEl = document.getElementById('current-worktree');
      if (wtEl) wtEl.hidden = true;
      const btn = document.getElementById('shl-proj');
      if (btn) { btn.title = 'New message: open the Inbox'; btn.classList.remove('has-wt'); }
      shlFlashTimer = setTimeout(shlFlashEnd, 3500);
    }
    function shlFlashEnd() {
      clearTimeout(shlFlashTimer);
      if (!shlFlashing) return;
      shlFlashing = false;
      const name = document.getElementById('current-project');
      if (name) name.classList.remove('is-flash');
      paintProjectIcon();
    }

    // The connection dot (Q8): still, never pulsing; its word goes on the phone, and on a desktop by fit (shlTopFit, 4).
    let shlConnState = '';
    function shlSetConn(state, title) {
      const b = document.getElementById('conn-badge'); if (!b) return;
      const dot = document.getElementById('shl-conn-dot'), t = document.getElementById('shl-conn-t');
      const word = state === 'ok' ? 'Connected' : state === 'warn' ? 'Reconnecting' : 'Offline';
      if (shlConnState !== state) {
        shlConnState = state;
        if (dot) dot.className = 'ds-dot ds-dot--' + state;
        if (t) t.textContent = word;
      }
      const tip = title || word;
      if (b.title !== tip) b.title = tip;
    }
    // What the connection dot opens: the server this page is connected to, and Telegram's state.
    function shlConnRows() {
      const rows = [];
      rows.push({ info: (shlConnState === 'ok' ? 'Connected to ' : shlConnState === 'warn' ? 'Reconnecting to ' : 'Not connected to ') + location.host });
      if (shlTg.configured) rows.push({ info: shlTg.connected ? 'Telegram: @' + (shlTg.username || 'bot') : 'Telegram: offline' });
      return rows;
    }

    // Telegram (Q8): the pill only while a bot is set up and offline. Polled as before, written only on a change.
    const shlTg = { configured: false, connected: false, username: '', sig: '' };
    // A collaborator has no reason to see the owner's Telegram bot: no pill, no line in the connection popover.
    function shlTgForget() {
      shlTg.sig = ''; shlTg.configured = false; shlTg.connected = false; shlTg.username = '';
      const el = document.getElementById('tg-badge');
      if (el && !el.hidden) el.hidden = true;
      shlPhoneSync();
    }
    async function updateTgBadge() {
      if (document.visibilityState === 'hidden' || userRole === 'collaborator') return;
      try {
        const r = await apiFetch('/api/status');
        if (!r.ok) return;
        const d = await r.json();
        // The role may have been learnt while this was asked: a collaborator never sees the owner's bot (F222).
        if (userRole === 'collaborator') { shlTgForget(); return; }
        const configured = !(d.botConfigured === false && !d.botConnected);
        const sig = configured + '|' + !!d.botConnected + '|' + (d.botUsername || '');
        if (sig === shlTg.sig) return;
        shlTg.sig = sig;
        shlTg.configured = configured;
        shlTg.connected = !!d.botConnected;
        shlTg.username = d.botUsername || '';
        const el = document.getElementById('tg-badge');
        if (el) el.hidden = !(configured && !d.botConnected);
        shlPhoneSync();
      } catch { /* the next poll */ }
    }

    // Widget chips (Q23): all of them in the bar, until the top bar's first fold by fit (shlTopFit) puts them into
    // one "Widgets n" chip that opens a menu of them; on the phone always, as rows of the More sheet's Widgets group.
    // The chips are crundi-widgets.js's; this only says how many fit. A folded chip's frame is removed there, not
    // hidden (D13), so no live face runs unseen; its labelled value still comes from the data events.
    function shlChipCount() { return widgetsReady && window.CrundiWidgets && window.CrundiWidgets.chipCount ? window.CrundiWidgets.chipCount() : 0; }
    function shlChipsFit() {
      const host = document.getElementById('wg-chips'), fold = document.getElementById('shl-chipfold');
      if (!host || !fold) return;
      const n = shlChipCount();
      // All of them in the bar, unless the row does not fit (shlTopFit's first fold) or this is the phone.
      const room = isPhone() || shlTopLevel >= 1 ? 0 : n;
      if (n && window.CrundiWidgets.setChipRoom) window.CrundiWidgets.setChipRoom(room);
      const folded = isPhone() ? 0 : Math.max(0, n - room);
      fold.hidden = !folded;
      const c = document.getElementById('shl-chipfold-n');
      const txt = folded ? String(folded) : '';
      if (c && c.textContent !== txt) c.textContent = txt;
      // No dot of its own: a --warn one only while a folded widget waits for approval (a dot is a status).
      const wait = !!folded && window.CrundiWidgets.chipRows().some((r) => !r.shown && r.needsGrant);
      const dot = document.getElementById('shl-chipfold-dot');
      if (dot && dot.hidden === wait) dot.hidden = !wait;
      const tip = 'Widgets' + (wait ? ', one waiting for your approval' : '');
      if (fold.title !== tip) { fold.title = tip; fold.setAttribute('aria-label', tip + (folded ? ': ' + folded : '')); }
      shlPhoneSync();
    }
    // A chip as a row (the fold's menu, the phone's More sheet): the grid icon, the title, and on the right its
    // labelled value (at most 200) and "approve" when it waits for the owner. A tap opens the widget.
    function shlChipRows() {
      if (!widgetsReady || !window.CrundiWidgets || !window.CrundiWidgets.chipRows) return [];
      return window.CrundiWidgets.chipRows().map((c) => {
        const label = c.label && c.label !== c.title ? '<span class="wf-chip-row__l">' + escHtml(c.label) + ' </span>' : '';
        // A native widget's own face in place of the value (at most 200), drawn into the slot by mountChipFaces.
        // A face that comes up empty gives way to the labelled value (data-wf-face-alt), or to the title alone.
        const lv = c.value ? '<span class="wf-chip-row__v"' + (c.face ? ' data-wf-face-alt hidden' : '') + '>' + label + escHtml(c.value) + '</span>' : '';
        const v = c.face ? '<span class="wf-chip-row__face" data-wf-face="' + escHtml(c.id) + '"></span>' + lv : lv;
        const badge = c.needsGrant ? '<span class="wf-badge wf-badge--warn">approve</span>' : '';
        return { icon: 'grid', title: c.title, valueHtml: v + badge, tip: c.title + (c.needsGrant ? ', waiting for your approval' : ''), act: 'shl-chip', data: { wid: c.id } };
      });
    }
    function shlWatchChips() {
      const host = document.getElementById('wg-chips'); if (!host) return;
      // A chip came or went, was shown or folded, its label or value changed (the More sheet's rows say it too), or its
      // "approve" showed or went (the fold's dot): fit again. Only the row, the chips and their own parts count; a
      // face's insides (a widget's parts showing and hiding as its data changes) never fit the bar again. shlChipsFit
      // writes only what changed, and nothing it writes is under the row, so it settles at once.
      const mine = (r) => { const t = r.target, p = t.parentNode; return t === host || p === host || (!!p && p.parentNode === host); };
      if (window.MutationObserver) new MutationObserver((recs) => { if (recs.some(mine)) shlChipsFit(); }).observe(host, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    }

    // ─── The top bar's fold by fit (F236, F243: one rule for the web and Android) ───
    // When the row does not fit, fold, in order and only as far as needed: 1 the widget chips into "Widgets n",
    // 2 the meters' pace word and reset, 3 the meters into the stacked pair, 4 the connection's word, 5 the Telegram
    // pill (the connection's popover still says 'Telegram: offline', F255), 6 a stale sample's 'last known' words,
    // for the phone's dot (only if they truly cannot fit, F330). The project's
    // name never goes under 36 (its place is held at 152 in shell.css), so a row too full overflows, and that
    // overflow is what is measured. It runs when something in the bar or the window changes, never on a clock: a
    // still screen is never measured or written (rule 2).
    let shlTopLevel = 0, shlTopObs = null, shlTopPending = false;
    function shlTopSet(top, L) {
      const was = shlTopLevel;
      for (let i = 1; i <= 6; i++) { const on = i <= L; if (top.classList.contains('shl-top--f' + i) !== on) top.classList.toggle('shl-top--f' + i, on); }
      shlTopLevel = L;
      if ((was >= 1) !== (L >= 1)) shlChipsFit();
      // drawMeters draws the stacked pair, or a collaborator's Access meter in the same form (renderCollabBar).
      if ((was >= 3) !== (L >= 3)) drawMeters();
    }
    function shlTopFit() {
      const top = document.getElementById('topbar');
      if (!top) return;
      if (isPhone()) { if (shlTopLevel) shlTopSet(top, 0); }
      else {
        const conn = document.getElementById('conn-badge');
        // The connection ends inside the bar's own right padding (8, as Android's), not merely inside the window:
        // the row's last item can run into that padding before the bar itself overflows.
        const edge = () => top.getBoundingClientRect().left + top.clientLeft + top.clientWidth - (parseFloat(getComputedStyle(top).paddingRight) || 0);
        const fits = () => top.scrollWidth <= top.clientWidth + 1 && (!conn || conn.getBoundingClientRect().right <= Math.min(document.documentElement.clientWidth, edge()) + 0.5);
        let L = shlTopLevel;
        if (fits()) { while (L > 0) { shlTopSet(top, L - 1); if (fits()) L--; else { shlTopSet(top, L); break; } } }
        else { while (L < 6 && !fits()) shlTopSet(top, ++L); }
      }
      // What this wrote (the folds, the chips, a redrawn pair) is not a change to answer.
      if (shlTopObs) shlTopObs.takeRecords();
    }
    function shlTopFitSoon() {
      if (shlTopPending) return;
      shlTopPending = true;
      requestAnimationFrame(() => { shlTopPending = false; shlTopFit(); });
    }
    function shlWatchTopFit() {
      const top = document.getElementById('topbar');
      if (!top || shlTopObs) return;
      // Something in the bar came, went or changed its words (a chip, the approvals, the Telegram pill, the meters'
      // figures, the connection, the name): fit again. Class changes are left out: the folds are classes.
      if (window.MutationObserver) {
        shlTopObs = new MutationObserver(shlTopFitSoon);
        shlTopObs.observe(top, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'style'] });
      }
      window.addEventListener('resize', shlTopFitSoon);
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(shlTopFitSoon);
      shlTopFit();
    }

    // /?widget=<id> (and &project=<alias>): the Widgets tab at that widget (O8). The compact chat page's "Open in the
    // Widgets tab" and "Open as a pane" open the workbench this way. Read once, then taken out of the address.
    function widgetLinkFromUrl() {
      let q;
      try { q = new URLSearchParams(location.search); } catch { return null; }
      const id = String(q.get('widget') || '').toLowerCase();
      if (!/^[a-z0-9][a-z0-9._-]{0,79}$/.test(id)) return null;
      const project = String(q.get('project') || '');
      q.delete('widget'); q.delete('project');
      const rest = q.toString();
      history.replaceState(null, '', location.pathname + (rest ? '?' + rest : '') + location.hash);
      return { id, project };
    }
    async function widgetHome(id) {
      const has = async (alias) => {
        try { const r = await apiFetch('/api/widgets?project=' + encodeURIComponent(alias)); const d = await r.json(); return !!(d && d.ok && (d.widgets || []).some(w => w.id === id)); } catch { return false; }
      };
      const order = [curBase()].concat(projects.map(p => p.alias).filter(a => a && a !== curBase())).filter(Boolean);
      for (const alias of order) if (await has(alias)) return alias;
      return '';
    }
    async function openWidgetLink(link) {
      if (!link || userRole === 'collaborator') return;
      // A link without a project (the compact chat page sends only the id): the project that has it, this one first.
      if (!link.project) link.project = await widgetHome(link.id);
      if (link.project && !wtAt(link.project, false) && projects.some(p => p.alias === link.project)) await selectProject(link.project);
      if (!widgetsOn()) return;
      await window.CrundiWidgets.refresh();
      window.CrundiWidgets.selectInTab(link.id);
      switchTab('widgets');
    }

    function showApp() {
      hideBoot();
      appReady = true;
      if (!showApp.shellReady) { showApp.shellReady = true; shlTopInit(); }
      // An app waiting to be signed in through this page.
      setTimeout(checkAppLogin, 400);
      // The mark opens Cru, the voice assistant: only once signed in, the owner's alone.
      setTimeout(attachVoice, 0);
      // Arrived from the chat page's "Open the folder" after a pull from a PC: that folder, once the projects are known.
      const pcOpen = pcPullFromHash(), gitOpen = gitOpenFromHash();
      // Arrived from a factory link (the phone's chat page): open that run.
      const fxRun = (location.hash.match(/^#factory-run=([A-Za-z0-9_-]+)$/) || [])[1];
      if (fxRun) {
        history.replaceState(null, '', location.pathname + location.search);
        setTimeout(() => { if (userRole !== 'collaborator') { switchTab('factories'); loadFactoriesTab(); if (factoriesView) factoriesView.openRun(fxRun); } }, 1200);
      }
      $('#login-screen').style.display = 'none';
      $('#app').classList.add('visible');
      connectWS();
      loadProjectConfig();
      const wgLink = widgetLinkFromUrl();
      loadProjects().then(() => { if (pcOpen && userRole !== 'collaborator') openPcPullPlace(pcOpen); if (wgLink) openWidgetLink(wgLink); if (gitOpen) openGitLink(gitOpen); });
      // Don't wait for the first SSE push to learn what is running. Until it
      // arrives the workbench looks empty, and someone whose chat is already
      // open on the server starts a second one.
      loadState();
      syncTabScope();
      setupTerminalArea();
      loadUsage();
      scheduleWhatsNew();
      // Electron: enable drag region and window controls
      if (window.api) {
        document.querySelector('.topbar').style.webkitAppRegion = 'drag';
        $('#win-controls').style.display = 'flex';
      }
      // Telegram's state for the pill and the connection dot (Q8), on every client now. Shown only where a bot
      // is set up: Telegram is one optional channel, and its absence is not a fault.
      updateTgBadge();
      if (!showApp.tgTimer) showApp.tgTimer = setInterval(updateTgBadge, 15000);
    }

    // ─── Project Config (mode) ───
    async function loadProjectConfig() {
      try {
        const res = await apiFetch('/api/projects/config');
        const data = await res.json();
        projectMode = data.mode || 'multi';
        projectsDir = data.projectsDir || '';
      } catch { /* ignore, default to multi */ }
    }

    // ─── Projects ───
    async function loadState() {
      try {
        const res = await apiFetch('/api/state');
        if (!res.ok) return;                  // SSE will fill it in shortly
        applyState(await res.json());
      } catch { /* SSE is the fallback */ }
    }

    async function loadProjects() {
      try {
        const res = await apiFetch('/api/projects');
        const data = await res.json();
        projects = data.projects || [];
        renderProjects();
      } catch (err) {
        toast('Failed to load projects: ' + err.message, 'error');
      }
    }

    // Initials for the collapsed-rail avatar. Split on space / _ / . / - and take
    // the first letter of the first two parts; a single word uses its first two
    // letters (Dhivo -> DH). Always 2 letters when possible, gracefully handles
    // leading specials (".name"/"_name" -> NA), one-letter names, and symbol-only
    // names (-> "?").
    function projectInitials(name) {
      const raw = String(name || '');
      const parts = raw.split(/[\\s_.\\-]+/).filter(Boolean);
      let ini = '';
      if (parts.length >= 2) ini = (parts[0][0] || '') + (parts[1][0] || '');
      else if (parts.length === 1) ini = parts[0].slice(0, 2);
      ini = ini.replace(/[^A-Za-z0-9]/g, '');
      if (ini.length < 2) {
        const an = raw.replace(/[^A-Za-z0-9]/g, '');
        if (an) ini = an.slice(0, 2);
      }
      return (ini || '?').toUpperCase();
    }

    // A project's own icon. Fetched once per address as this page's login
    // and kept as a picture in memory: the address changes when the file
    // does, so a new icon is simply a new entry. Until it has arrived, and
    // for good if it cannot be had, the project keeps its letters.
    const projIcons = new Map();
    // A project's picture, from its address as soon as the project list has it (F331): the copy kept from an
    // earlier visit first, so a cold load draws it at once (the address carries the file's version, ?v=, so a kept
    // copy is never an old picture); otherwise it is fetched (signed in) and kept. Whatever is open then draws it:
    // the rail, the top bar, an open switcher or project menu, the Icon… sheet. Nothing waits on the capabilities,
    // which only decide whether Icon… is offered.
    const PROJ_ICON_KEEP = 'crundi_pic:', PROJ_ICON_MAX = 150000;
    function projIconKept(u) { try { return localStorage.getItem(PROJ_ICON_KEEP + u) || ''; } catch { return ''; } }
    function projIconKeep(u, dataUrl) {
      try {
        if (!dataUrl || dataUrl.length > PROJ_ICON_MAX) return;
        // At most 40 kept: the oldest go first (their keys are in the order kept).
        const list = JSON.parse(localStorage.getItem(PROJ_ICON_KEEP + 'list') || '[]').filter(k => k !== u);
        list.push(u);
        while (list.length > 40) localStorage.removeItem(PROJ_ICON_KEEP + list.shift());
        localStorage.setItem(PROJ_ICON_KEEP + u, dataUrl);
        localStorage.setItem(PROJ_ICON_KEEP + 'list', JSON.stringify(list));
      } catch { /* no room, or private mode: fetched again next time */ }
    }
    function projIconSrc(u) {
      if (!u) return '';
      if (projIcons.has(u)) return projIcons.get(u) || '';
      const kept = projIconKept(u);
      if (kept) { projIcons.set(u, kept); return kept; }
      projIcons.set(u, '');
      apiFetch(u).then(r => (r && r.ok ? r.blob() : null)).then(b => {
        if (!b || !b.size) return;
        projIcons.set(u, URL.createObjectURL(b));
        if (b.size <= PROJ_ICON_MAX * 0.7) { const fr = new FileReader(); fr.onload = () => projIconKeep(u, String(fr.result || '')); fr.readAsDataURL(b); }
        renderProjects();
        paintProjectIcon();
        // Open menus and sheets that list projects draw the picture now, not the next time they open.
        shlRedrawOpen();
        // The Icon… sheet shows the picture as soon as it has come (not only the next time it opens).
        const sh = document.getElementById('shl-icon');
        if (sh && !sh.hidden && !shlIcon.file) shlIconDraw();
      }).catch(() => { /* the letters stay */ });
      return '';
    }
    // ─── The rail (docs/build/redesign-2.md 3.3) ───
    // A square per project, in the person's order: its picture or letters, and its status dot (Q4). The names
    // toggle at the foot widens the rail into a 240 list (name, schedule mark, factory mark, services), kept
    // per device. Same elements either way, so drag to reorder works on both.
    function shlProjectFacts(p) {
      const k = p.alias.toLowerCase();
      const projTerms = terminals.filter(t => String(t.project || '').toLowerCase() === k);
      const running = projTerms.filter(t => t.status === 'running' && t.kind !== 'parked');
      let st = '';
      if (running.some(t => t.agentState === 'needs-input')) st = 'input';
      else if (running.some(t => t.agentState === 'working')) st = 'working';
      else if (running.some(t => t.agentState === 'waiting')) st = 'waiting';
      else if (running.length) st = 'running';
      else if (projTerms.some(t => t.kind === 'parked')) st = 'parked';
      const svcs = services.filter(s => String(s.alias || '').toLowerCase() === k);
      const svcRun = svcs.filter(s => s.status === 'running').length;
      const sched = scheduledProjects.includes(k);
      const fr = factoryRuns.find(r => String(r.project || '').toLowerCase() === k);
      const frNeeds = !!(fr && factoryNeedsYou(fr));
      return { st, svcs: svcs.length, svcRun, sched, fr, frNeeds };
    }
    // Q4: needs input and waiting amber, working green and live, running green and still, parked hollow.
    function shlDotCls(st) {
      return st === 'input' || st === 'waiting' ? 'ds-dot--warn' : st === 'working' ? 'ds-dot--ok is-live' : st === 'running' ? 'ds-dot--ok' : st === 'parked' ? 'ds-dot--parked' : '';
    }
    function shlStateWord(st) {
      return st === 'input' ? 'Needs input' : st === 'working' ? 'Working' : st === 'waiting' ? 'Waiting' : st === 'running' ? 'Running' : st === 'parked' ? 'Closed while idle' : '';
    }
    // "Atlas · 2 of 3 services running · Has scheduled tasks · Factory sprint: needs you", only the parts that apply.
    function shlProjectLine(p, f, withName) {
      const parts = [];
      if (withName) parts.push(p.name || p.alias);
      if (f.st && f.st !== 'running') parts.push(shlStateWord(f.st));
      if (f.svcs) parts.push(f.svcRun ? f.svcRun + ' of ' + f.svcs + ' service' + (f.svcs === 1 ? '' : 's') + ' running' : f.svcs + ' service' + (f.svcs === 1 ? '' : 's') + ', all stopped');
      if (f.sched) parts.push('Has scheduled tasks');
      if (f.fr) parts.push('Factory ' + (f.fr.factoryName || '') + ': ' + (f.frNeeds ? 'needs you' : (f.fr.status || 'running')));
      return parts.join(' \\u00b7 ');
    }
    // data-g: the order the marks give way in when the name is short of room (shlMarksFit): the schedule first,
    // then the services, then a factory that does not need you; one that needs you stays (the shared look).
    function shlMarksHtml(f) {
      let h = '';
      if (f.sched) h += '<span class="shl-mk" data-g="1" title="Has scheduled tasks">' + ic('clock') + '</span>';
      if (f.fr) h += '<span class="shl-mk' + (f.frNeeds ? ' shl-mk--warn' : '') + '"' + (f.frNeeds ? '' : ' data-g="3"') + ' title="Factory ' + escHtml(f.fr.factoryName || '') + ': ' + escHtml(f.frNeeds ? 'needs you' : (f.fr.status || 'running')) + '">' + ic('factory') + '</span>';
      if (f.svcs) h += '<span class="shl-mk shl-mk--svc' + (f.svcRun ? ' shl-mk--ok' : '') + '" data-g="2" title="' + (f.svcRun ? f.svcRun + ' of ' + f.svcs + ' services running' : f.svcs + ' services, all stopped') + '">' + ic('heartbeat') + '<span class="ds-mono">' + f.svcRun + '/' + f.svcs + '</span></span>';
      return h;
    }
    // A project's row keeps at least 64 px for its name: its marks go first, in their data-g order. The arrow and the
    // dot never go. Once per draw, and only rows that have marks are measured.
    function shlMarksFit(root) {
      if (!root) return;
      root.querySelectorAll('.shl-rail__marks').forEach((m) => {
        if (!m.firstElementChild) return;
        m.querySelectorAll('.shl-mk.is-gv').forEach(x => x.classList.remove('is-gv'));
        const row = m.parentElement;
        const name = row && row.querySelector('.shl-rail__name, .shl-row__title');
        if (!name || !name.getClientRects().length) return;
        const room = () => (name.closest('.shl-row__t') || name).getBoundingClientRect().width;
        for (const g of ['1', '2', '3']) {
          if (room() >= 64 || name.scrollWidth <= name.clientWidth) break;
          m.querySelectorAll('.shl-mk[data-g="' + g + '"]').forEach(x => x.classList.add('is-gv'));
        }
      });
    }

    function renderProjects() {
      paintProjectIcon();
      const list = $('#project-list');
      if (!list) return;
      // Rebuilt only when what it shows changed: a state push that changes nothing here leaves the DOM alone.
      const rows = projects.map((p) => {
        const f = shlProjectFacts(p);
        return { p, f, sig: [p.alias, p.name, p.icon, projIconSrc(p.icon), lc(curBase()) === lc(p.alias), f.st, f.svcs, f.svcRun, f.sched, f.fr ? f.fr.factoryName + f.fr.status : '', f.frNeeds, p.worktrees, wtSig(p)].join('|') };
      });
      const wide = !!($('#sidebar') && $('#sidebar').classList.contains('shl-rail--wide'));
      // An open arrow's rows are asked when they come on screen (once: a failure waits for the next open or event).
      if (wide && wtStore()) for (const { p } of rows) if (wtHas(p) && wtIsOpen(p.alias) && !wtStore().get(p.alias) && !wtStore().error(p.alias)) wtWant(p.alias);
      const sig = (wide ? 'w' : 'r') + rows.map(r => r.sig).join('\\u0001');
      if (list.__sig === sig) { shlPhoneProjectsRefresh(); return; }
      list.__sig = sig;
      const back = focusKeep(list);
      list.innerHTML = '';
      for (const { p, f } of rows) {
        // A worktree open: its project's square is the one lit, the worktree's row too.
        const on = lc(curBase()) === lc(p.alias);
        const item = document.createElement('button');
        item.type = 'button';
        // The rail draws a square (ds-rail__it, picture 36); the wide list a row (ds-row, picture 24).
        item.className = (wide ? 'ds-row ds-row--click shl-rail__row' : 'ds-rail__it') + ' shl-rail__it' + (on ? ' is-on active' : '');
        if (on) item.setAttribute('aria-current', 'true');
        item.dataset.project = p.alias;
        item.title = shlProjectLine(p, f, true);
        item.setAttribute('aria-label', item.title);
        const dot = shlDotCls(f.st);
        const st = dot ? '<span class="ds-dot ds-dot--rail ds-rail__st ' + dot + '" aria-hidden="true"></span>' : '';
        item.innerHTML = (wide ? '<span class="shl-rail__pw">' + shlPicHtml(p, 24) + st + '</span>' : shlPicHtml(p, 36) + st)
          + '<span class="shl-rail__name">' + escHtml(p.name || p.alias) + '</span>'
          + '<span class="shl-rail__marks">' + shlMarksHtml(f) + '</span>'
          // The arrow's room in the row; the arrow itself is a button of its own over it, next to the row (no button
          // in a button, review F55).
          + (wide && wtHas(p) ? '<span class="shl-wt-arrow-room" aria-hidden="true"></span>' : '');
        item.addEventListener('click', (e) => {
          // Ignore the click that trails a drag-reorder.
          if (Date.now() - _projDragEndAt < 300) return;
          selectProject(p.alias);
        });
        const drag = makeDraggable(item, projectDragHandlers(p.alias));
        // A right click, or a long press on a touch screen: the menu, unless the press has become a drag that
        // moved; a drag held still is called off for the menu (F203).
        item.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          if (drag.dragging()) { if (drag.moved()) return; drag.cancel(); }
          shlProjectMenu(item, p.alias, true);
        });
        list.appendChild(item);
        if (wide && wtHas(p)) list.insertAdjacentHTML('beforeend', wtArrowHtml(p));
        // Its worktrees: in the 240 list the rows under it when its arrow is open; in the 56 rail a small arrow under
        // the square that opens them as a menu beside the rail. A server without them: nothing here.
        if (wtHas(p)) {
          if (wide) { if (wtIsOpen(p.alias)) list.insertAdjacentHTML('beforeend', wtBlockHtml(p.alias, false)); }
          else list.insertAdjacentHTML('beforeend', '<button type="button" class="shl-wt-rarrow" data-action="shl-wt-menu" data-wtp="' + escHtml(p.alias) + '" data-worktree-menu="' + escHtml(p.alias) + '" aria-haspopup="menu" title="Its worktrees (' + p.worktrees + ')" aria-label="The worktrees of ' + escHtml(p.name || p.alias) + ' (' + p.worktrees + ')">' + ic('chevron-right') + '</button>');
        }
      }
      if (wide) { wtFit(list); shlMarksFit(list); }
      back();
      shlPhoneProjectsRefresh();
    }
    // Focus in a list that is drawn again stays on the same item (review F91): the arrow, the project, a worktree's
    // row, a group, whichever had it, found again by what it is about, and nothing scrolled. Only focus that was in
    // the list and fell to the page when it was drawn again: never taken from anything else (an input, a dialog, a menu).
    function focusSig(n) {
      const d = (n && n.dataset) || {};
      const k = [d.worktreeRow ? '' : d.action, d.project, d.alias, d.wtp, d.kind, d.worktreeToggle, d.worktreeRow, d.worktreeGroup, d.worktreeMenu].map(x => x || '').join('|');
      return k.replace(/[|]/g, '') ? n.tagName + '|' + k : '';
    }
    function focusKeep(box) {
      const a = document.activeElement;
      const k = box && a && a !== box && box.contains(a) ? focusSig(a) : '';
      return () => {
        if (!k || !box.isConnected) return;
        const now = document.activeElement;
        if (now && now !== document.body && now !== document.documentElement) return;
        const n = [...box.querySelectorAll('[data-project], [data-wtp], [data-alias], [data-worktree-toggle], [data-worktree-menu]')].find(x => focusSig(x) === k);
        if (n) try { n.focus({ preventScroll: true }); } catch { /* gone */ }
      };
    }

    // The project menu (from a rail square, right-click or long-press; and from Project ▾, which also lists
    // every project, so the switcher is a switcher). Icon… is unavailable, saying why, on a server without
    // 'project-icon-own'. Remove asks first.
    let shlCapsP = null;
    function shlCaps() {
      // A failed fetch is "not known" (null), not "not supported": Icon… then stays unavailable with 'Checking what
      // this server supports…', and the list is asked again the next time a menu is drawn (F182, F289).
      if (!shlCapsP) shlCapsP = apiFetch('/api/handshake').then(r => r.json()).then(hs => (hs && hs.server && hs.server.capabilities) || []).catch(() => { shlCapsP = null; return null; });
      return shlCapsP;
    }
    let shlCapsNow = null;
    shlCaps.ready = () => shlCaps().then(c => { const first = !shlCapsNow && !!c; shlCapsNow = c; if (first) shlCapsRefresh(); return c; });
    // The server's list has come: a menu or sheet open meanwhile draws its rows again where they hang on it (Icon…,
    // Ask on the side), in place. Nothing waits for the list to open (F289).
    function shlCapsRefresh() { shlRedrawOpen(); }
    // Every open menu or sheet that can draw itself again does, in place (its rows changed: the capabilities came,
    // a project's picture came).
    function shlRedrawOpen() {
      document.querySelectorAll('.shl-menu, .shl-sheet').forEach((el) => { if (!el.hidden && el.__shlRebuild) el.__shlRebuild(); });
    }
    function shlProjectRows(alias, fromRail) {
      const p = projects.find(x => x.alias === alias);
      if (!p) return [];
      const rows = [];
      if (fromRail) rows.push({ icon: 'folder', title: 'Open', act: 'shl-proj-open', data: { project: alias } });
      if (userRole !== 'collaborator') {
        // Worktrees (next-4.md E): only on a server that has them, for the owner. After Open, as the PC client and Android (F117).
        if (wtCapable(p)) {
          rows.push({ icon: 'git-branch', title: 'New worktree\\u2026', act: 'shl-wt-new', data: { wtp: alias } });
          const body = wtStore() && wtStore().get(alias);
          if (body && body.gone) rows.push({ icon: 'trash', title: 'Clean up ' + body.gone + ' gone', tip: 'Forget the worktrees whose folders are gone', act: 'shl-wt-clean', data: { wtp: alias } });
        }
        // Unavailable while the server's list is not known yet, saying so, then offered or not (F182, as Android).
        const known = !!shlCapsNow, can = known && shlCapsNow.indexOf('project-icon-own') >= 0;
        if (!known) shlCaps.ready();
        rows.push({ icon: 'image', title: 'Icon\\u2026', act: 'shl-icon', data: { project: alias }, unavailable: !can, reason: known ? 'This server does not support your own icons' : 'Checking what this server supports\\u2026' });
        if (projectMode === 'multi') rows.push({ icon: 'trash', title: 'Remove project\\u2026', act: 'shl-proj-remove', data: { project: alias }, danger: true });
      }
      return rows;
    }
    function shlProjectMenu(trigger, alias, fromRail) {
      const p = projects.find(x => x.alias === alias); if (!p) return;
      const f = shlProjectFacts(p);
      // Open at once: Icon… says 'Checking…' until the server's list comes, then its row is drawn again (F289).
      shlOpenRows(trigger, 'shl-proj-menu', { title: p.name || p.alias, desc: shlProjectLine(p, f, false), rows: shlProjectRows(alias, fromRail), align: 'start', side: fromRail ? 'right' : '',
        rebuild: () => ({ title: p.name || p.alias, desc: shlProjectLine(p, shlProjectFacts(p), false), rows: shlProjectRows(alias, fromRail), align: 'start', side: fromRail ? 'right' : '' }) });
      // Clean up is offered when something is gone (review F60 b): its list is read when this page has none, and the
      // menu drawn again in place when it comes.
      const s = wtStore();
      if (s && wtHas(p) && !s.get(alias)) s.load(alias).then(() => { const m = document.getElementById('shl-proj-menu'); if (m && !m.hidden && m.__shlRebuild) m.__shlRebuild(); });
    }
    // Project ▾: on the desktop the switcher menu; on the phone the project sheet (3.4).
    function shlSwitcher(trigger) {
      if (isPhone()) { shlPhoneProjects(); return; }
      // Open at once, as the project menu (F289).
      const build = () => {
        const rows = projects.map((p) => {
          const f = shlProjectFacts(p);
          const dot = shlDotCls(f.st);
          return { iconHtml: shlPicHtml(p, 16), title: p.name || p.alias, tip: p.name || p.alias, radio: lc(currentProject) === lc(p.alias), act: 'shl-proj-open', data: { project: p.alias },
            valueHtml: dot ? '<span class="ds-mi__value"><span class="ds-dot ' + dot + '"></span></span>' : '' };
        });
        // The open project's worktrees, under a group (the list in the rail's order): one opens like a project.
        const base = curBase();
        const bp = projOf(base);
        const wg = wtHas(bp) && wtStore() ? window.CrundiWorktrees.words.groups(wtStore().rows(base)) : null;
        const W = wg ? window.CrundiWorktrees.words : null;
        const wl = wg ? wg.own.concat(...wg.groups.map(x => x.rows)) : [];
        if (wl.length) {
          rows.push({ group: 'Worktrees of ' + (bp.name || bp.alias) });
          for (const r of wl.slice(0, 12)) {
            const st = wtFolderSt(r.alias), line = W.line(r);
            // Every worktree row carries the branch icon; a group's icon is its heading's only (F98).
            rows.push({ icon: 'git-branch', title: W.label(r), tip: W.tipFull(r), radio: lc(currentProject) === lc(r.alias), act: 'shl-wt-open', data: { alias: r.alias },
              valueHtml: '<span class="ds-mi__value">' + (st ? '<span class="ds-dot ' + shlDotCls(st) + '"></span> ' : '') + (line ? '<span class="ds-mono">' + escHtml(line) + '</span>' : '') + '</span>' });
          }
          if (wl.length > 12) rows.push({ icon: 'more', title: 'All ' + wl.length + ' worktrees', act: 'shl-wt-menu', data: { wtp: base } });
        }
        const own = base ? shlProjectRows(base, false) : [];
        if (own.length) rows.push({ sep: true }, ...own);
        // Adding a project is the owner's (the server refuses a collaborator).
        if (userRole !== 'collaborator') rows.push({ sep: true }, { icon: 'plus', title: 'Add project', act: 'add-project' });
        const p = projOf(currentProject);
        const wb = isWtAlias(currentProject) ? wtBranchOf(currentProject) : '';
        return { title: p ? (p.name || p.alias) + (wb ? ' / ' + wb : '') : 'Projects', desc: p ? shlProjectLine(p, shlProjectFacts(p), false) : '', rows, label: 'Switch project' };
      };
      if (curBase()) wtWant(curBase());
      shlOpenRows(trigger, 'shl-switch-menu', Object.assign(build(), { rebuild: build }));
    }
    function shlRemoveProject(alias) {
      const p = projects.find(x => x.alias === alias); if (!p) return;
      const name = p.name || p.alias;
      // Under what the menu was opened from: the rail's square, or Project ▾.
      const at = shlOpenRows.lastTrigger && document.contains(shlOpenRows.lastTrigger) ? shlOpenRows.lastTrigger : document.getElementById('shl-proj');
      shlOpenRows(at, 'shl-remove-ask', {
        // A long name is cut, never the question (F227): the name alone truncates between "Remove" and "?".
        sheet: isPhone(), title: 'Remove ' + name + '?', titleHtml: 'Remove <span class="shl-title__cut">' + escHtml(name) + '</span>?', desc: 'Its files stay where they are',
        rows: [{ icon: 'trash', title: 'Remove', act: 'shl-proj-remove-yes', data: { project: alias }, danger: true }, { icon: 'x', title: 'Cancel', act: 'shl-close' }],
        side: at && at.closest && at.closest('.shl-rail') ? 'right' : '',
      });
    }

    // The phone's project sheet (3.4): full rows always, a grip on each to reorder, long-press for the project
    // menu; then Add project and, in the app, App settings.
    function shlPhoneProjectRow(p, f) {
      const dot = shlDotCls(f.st);
      const on = lc(curBase()) === lc(p.alias);
      return '<div class="shl-prow' + (on ? ' is-on' : '') + '" data-project="' + escHtml(p.alias) + '">'
        + '<button type="button" class="ds-sheet__row shl-prow__go" data-action="shl-proj-open" data-project="' + escHtml(p.alias) + '" title="' + escHtml(shlProjectLine(p, f, true)) + '"' + (on ? ' aria-current="true"' : '') + '>'
        + shlPicHtml(p, 24)
        + '<span class="shl-row__t"><span class="shl-row__title">' + escHtml(p.name || p.alias) + '</span></span>'
        + (dot ? '<span class="ds-dot ' + dot + '" aria-hidden="true"></span>' : '')
        + '<span class="shl-rail__marks">' + shlMarksHtml(f) + '</span>'
        + (on ? '<span class="ds-sheet__value">' + ic('check') + '</span>' : '')
        + '</button>'
        + (wtHas(p) ? '<button type="button" class="ds-ib ds-ib--row shl-prow__wt" data-action="shl-wt-toggle" data-keep="1" data-wtp="' + escHtml(p.alias) + '" data-worktree-toggle="' + escHtml(p.alias) + '" aria-expanded="' + (wtIsOpen(p.alias) ? 'true' : 'false') + '" title="Its worktrees (' + p.worktrees + ')" aria-label="The worktrees of ' + escHtml(p.name || p.alias) + ' (' + p.worktrees + ')">' + ic(wtIsOpen(p.alias) ? 'chevron-down' : 'chevron-right') + '</button>' : '')
        + '<button type="button" class="ds-ib ds-ib--row shl-prow__grip" title="Drag to reorder" aria-label="Drag to reorder">' + ic('menu') + '</button>'
        + '</div>'
        + (wtHas(p) && wtIsOpen(p.alias) ? wtBlockHtml(p.alias, true) : '');
    }
    function shlPhoneProjectsHtml() {
      let h = projects.map(p => shlPhoneProjectRow(p, shlProjectFacts(p))).join('');
      h += '<div class="ds-sheet__sep" role="separator"></div>';
      if (userRole !== 'collaborator') h += shlRowHtml({ icon: 'plus', title: 'Add project', act: 'add-project' }, true);
      if (NATIVE_CAN.indexOf('settings') >= 0) h += shlRowHtml({ icon: 'settings', title: 'App settings', act: 'app-settings' }, true);
      return h;
    }
    function shlPhoneProjects() {
      for (const p of projects) if (wtHas(p) && wtIsOpen(p.alias) && wtStore() && !wtStore().get(p.alias)) wtWant(p.alias);
      const sh = shlSheet('shl-projects', 'Projects');
      const body = sh.querySelector('.shl-sheet__body');
      body.innerHTML = shlPhoneProjectsHtml();
      shlWireProjectRows(body);
      CrundiDS.openSheet(sh);
      wtFit(body); shlMarksFit(body);
      // The open worktree's row in view, as in the rail (F100).
      requestAnimationFrame(() => wtRevealRow(body));
    }
    function shlPhoneProjectsRefresh() {
      const sh = document.getElementById('shl-projects');
      if (!sh || sh.hidden) return;
      const body = sh.querySelector('.shl-sheet__body');
      const html = shlPhoneProjectsHtml();
      if (body.__html === html) return;
      body.__html = html;
      const back = focusKeep(body);
      body.innerHTML = html;
      shlWireProjectRows(body);
      wtFit(body); shlMarksFit(body);
      back();
    }
    function shlWireProjectRows(body) {
      body.querySelectorAll('.shl-prow').forEach((row) => {
        const alias = row.dataset.project;
        const grip = row.querySelector('.shl-prow__grip');
        if (grip) {
          makeDraggable(row, Object.assign({ handle: grip }, projectDragHandlers(alias, body)));
          // A finger on the grip reorders the project; it must not also drag the sheet down to close it
          // (crundi-ds.js listens for that on the document, so the touch stops here).
          grip.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
        }
        // Long-press a row: the project menu, as a sheet.
        const go = row.querySelector('.shl-prow__go');
        let lp = null;
        go.addEventListener('touchstart', () => { clearTimeout(lp); lp = setTimeout(() => { lp = 'fired'; const build = () => ({ sheet: true, title: projects.find(x => x.alias === alias)?.name || alias, rows: shlProjectRows(alias, false) }); shlOpenRows(go, 'shl-proj-menu', Object.assign(build(), { rebuild: build })); }, 450); }, { passive: true });
        const cancel = () => { if (lp !== 'fired') clearTimeout(lp); };
        go.addEventListener('touchmove', cancel, { passive: true });
        go.addEventListener('touchend', (e) => { if (lp === 'fired') { e.preventDefault(); } lp = null; });
        go.addEventListener('contextmenu', (e) => { e.preventDefault(); });
      });
    }

    // ─── Worktrees under each project (app/vendor/crundi-worktrees.js, docs/build/next-4.md E) ───
    // A worktree opens like a project: currentProject is then its alias, <project>@<id>, the folder's for everything
    // the folder owns (the workbench and its layout, Files, Git, services, terminals). What belongs to the project
    // (Kanban, the mind map, notes, media, schedules, secrets, widgets, factories, settings) takes curBase(). Chats
    // and terminals name their project in t.project and their worktree in t.worktree (changed after the plan's
    // review, 2): their folder is tFolder(t). The rows are asked only when they come on screen; nothing on a timer.
    let wtStoreV = null;
    function wtStore() {
      if (!wtStoreV && window.CrundiWorktrees) {
        wtStoreV = window.CrundiWorktrees.store({
          apiFetch,
          // Asked only of a server that has them: its projects carry a count, or it says so.
          caps: () => (userRole !== 'collaborator' && (projects.some(p => typeof p.worktrees === 'number') || (shlCapsNow || []).indexOf('worktrees') >= 0)) ? ['worktrees'] : [],
          changed: (p) => wtChanged(p),
          shown: (p) => wtShown(p),
        });
      }
      return wtStoreV;
    }
    /** Does this project have worktrees to show (the server's count, no git)? Owner only; a server without them never. */
    function wtHas(p) { return !!p && userRole !== 'collaborator' && typeof p.worktrees === 'number' && p.worktrees > 0 && !!window.CrundiWorktrees; }
    function wtCapable(p) { return !!p && userRole !== 'collaborator' && typeof p.worktrees === 'number' && !!window.CrundiWorktrees; }
    const lc = (s) => String(s || '').toLowerCase();
    /** The project an alias belongs to: itself, or for <project>@<id> the project. */
    function baseOf(alias) {
      const a = String(alias || '');
      if (!a || projects.some(p => lc(p.alias) === lc(a))) return a;
      const i = a.lastIndexOf('@');
      if (i > 0) { const p = projects.find(x => lc(x.alias) === lc(a.slice(0, i))); if (p) return p.alias; }
      return a;
    }
    function isWtAlias(a) { return !!a && lc(baseOf(a)) !== lc(a); }
    function curBase() { return currentProject ? baseOf(currentProject) : currentProject; }
    function projOf(alias) { const b = lc(baseOf(alias)); return projects.find(x => lc(x.alias) === b) || null; }
    /** A chat's or terminal's folder: its worktree's alias, or its project's. */
    /** A folder as people read it: a project's name, or a worktree's "Project · branch" (never its @ alias). */
    function folderLabel(alias, wt) {
      if (!alias) return '';
      if (!isWtAlias(alias)) { const p = projOf(alias); return p ? (p.name || p.alias) : alias; }
      const b = baseOf(alias); const p = projOf(b);
      const br = (wt && wt.branch) || wtBranchOf(alias) || (wt && wt.id) || String(alias).slice(String(alias).lastIndexOf('@') + 1);
      return (p ? (p.name || p.alias) : b) + ' \u00b7 ' + br;
    }
    function tFolder(t) { return String((t && t.worktree && t.worktree.alias) || (t && t.project) || ''); }
    function wtRow(alias) { const s = wtStore(); return s ? s.row(alias) : null; }
    /** In a project's workbench, a worktree's chat says its branch beside its title (in the worktree's own, the top bar does). */
    function wtTagBranch(t) {
      if (!t || !t.worktree || isWtAlias(currentProject)) return '';
      return t.worktree.branch || wtBranchOf(t.worktree.alias) || t.worktree.id || '';
    }
    function wtTagHtml(t) {
      const b = wtTagBranch(t);
      return b ? '<span class="shl-wt-tag" data-b="' + escHtml(b) + '" title="' + escHtml('In the worktree ' + b + ' of ' + folderLabel(baseOf(t.worktree.alias))) + '">' + ic('git-branch') + '<span>' + escHtml(b) + '</span></span>' : '';
    }
    /** A header kept across a switch between a project and its worktree: its branch tag comes or goes (only when it changes). */
    function wtTagSync(head, t) {
      const b = wtTagBranch(t);
      const el = head.querySelector(':scope > .shl-wt-tag');
      if ((el ? el.dataset.b : '') === b) return;
      if (el) el.remove();
      const at = head.querySelector(':scope > .ds-ph__mark') || head.querySelector(':scope > .ds-ph__title');
      if (b && at) at.insertAdjacentHTML('afterend', wtTagHtml(t));
    }
    /** A folder's path on the server: a worktree's from its row (the list), a project's its own. */
    function folderRoot(alias) { const w = isWtAlias(alias) ? wtRow(alias) : null; return w ? w.dir || '' : ((projects || []).find(p => p.alias === alias) || {}).path || ''; }
    // The tabs whose content is the folder's (a worktree's own); the others are the project's.
    const WT_FOLDER_TABS = ['workbench', 'git', 'files', 'services', 'browsers'];
    /** A chat (not a terminal): a worktree's shows in its project's workbench too. */
    function wtIsChat(t) { return !!t && (t.kind === 'ui' || (t.kind === 'parked' && t.paneKind === 'ui')); }
    /**
     * Where a chat is opened from elsewhere (a link, a notification, the inbox, Cru): where the page is when it shows
     * there (a worktree's chat shows in its project's workbench too), else its own folder: a link to a worktree's chat
     * opens the worktree.
     */
    function chatHome(t) {
      const f = tFolder(t);
      if (!t || !t.worktree) return f;
      return wtInView(t) ? currentProject : f;
    }
    /** Is the page where alias is? The alias itself; or, for what is the project's (not folderLevel), a worktree of it open. */
    function wtAt(alias, folderLevel) {
      if (!alias) return true;
      if (lc(alias) === lc(currentProject)) return true;
      return !folderLevel && !isWtAlias(alias) && lc(alias) === lc(curBase());
    }
    /** Does a chat or terminal show in the workbench open now? */
    function wtInView(t) {
      if (!currentProject || !t) return false;
      const k = lc(currentProject);
      if (isWtAlias(currentProject)) return lc(tFolder(t)) === k;
      return lc(t.project) === k && (!t.worktree || wtIsChat(t));
    }
    /** A worktree's branch (or short commit), from its row, a chat of it, or its alias. */
    function wtBranchOf(alias) {
      const r = wtRow(alias);
      if (r) return r.branch || r.name;
      const t = terminals.find(x => x.worktree && lc(x.worktree.alias) === lc(alias));
      if (t) return t.worktree.branch || t.worktree.id || '';
      const id = String(alias || '').slice(String(alias || '').lastIndexOf('@') + 1);
      return id.replace(/-[0-9a-f]{6}$/, '');
    }
    /** The worktree field a chat made here carries until the server's list comes (as the server gives it). */
    function wtFieldOf(alias) { return isWtAlias(alias) ? { alias: lc(alias), id: String(alias).slice(String(alias).lastIndexOf('@') + 1), branch: wtBranchOf(alias) || null } : null; }
    /** The status of the chats in a folder (Q4's order: needs input, waiting, working, running, parked). */
    function wtFolderSt(alias) {
      const k = lc(alias);
      const ts = terminals.filter(t => lc(tFolder(t)) === k);
      const running = ts.filter(t => t.status === 'running' && t.kind !== 'parked');
      if (running.some(t => t.agentState === 'needs-input')) return 'input';
      if (running.some(t => t.agentState === 'waiting')) return 'waiting';
      if (running.some(t => t.agentState === 'working')) return 'working';
      if (running.length) return 'running';
      if (ts.some(t => t.kind === 'parked')) return 'parked';
      return '';
    }
    const WT_ST_RANK = { input: 5, waiting: 4, working: 3, running: 2, parked: 1, '': 0 };
    function wtStrongest(list) { let best = ''; for (const s of list) if ((WT_ST_RANK[s] || 0) > (WT_ST_RANK[best] || 0)) best = s; return best; }

    // Open or not, per device and project (the arrow), and a group's, for this page's life (closed at first).
    let wtOpenV = null;
    function wtOpenMap() { if (!wtOpenV) { try { wtOpenV = JSON.parse(localStorage.getItem('crundi_wt_open') || '{}') || {}; } catch { wtOpenV = {}; } } return wtOpenV; }
    function wtIsOpen(project) { return !!wtOpenMap()[lc(project)]; }
    function wtSetOpen(project, on) {
      const m = wtOpenMap();
      if (on) m[lc(project)] = 1; else delete m[lc(project)];
      try { localStorage.setItem('crundi_wt_open', JSON.stringify(m)); } catch { /* private mode */ }
    }
    const wtGroupOpen = new Set();
    let wtMenuFor = '';   // the project whose rows the narrow rail's menu shows
    /** Are this project's rows on screen now (the open list or sheet, or its menu)? Only then is an event asked for. */
    function wtShown(project) {
      const p = lc(project);
      if (!p) return false;
      // A worktree of it is open: the top bar names it, and its going must be seen.
      if (isWtAlias(currentProject) && lc(curBase()) === p) return true;
      const menu = document.getElementById('shl-wt-menu');
      if (menu && !menu.hidden && lc(wtMenuFor) === p) return true;
      const sheet = document.getElementById('shl-projects');
      const wide = !!($('#sidebar') && $('#sidebar').classList.contains('shl-rail--wide'));
      return wtIsOpen(p) && (wide || (sheet && !sheet.hidden));
    }
    function wtShownProjects() { return projects.filter(p => wtHas(p) && wtShown(p.alias)).map(p => lc(p.alias)); }
    // A list came or changed: what shows it is drawn again (each only when its markup changed).
    function wtChanged(project) {
      // The arrow's count follows the list that came.
      const p = projOf(project), body = wtStore() && wtStore().get(project);
      if (p && body && typeof p.worktrees === 'number') p.worktrees = (body.worktrees || []).length;
      renderProjects();
      shlPhoneProjectsRefresh();
      const menu = document.getElementById('shl-wt-menu');
      if (menu && !menu.hidden && menu.__shlRebuild && lc(wtMenuFor) === lc(project)) menu.__shlRebuild();
      if (currentProject && lc(baseOf(currentProject)) === lc(project)) { paintProjectIcon(); wtCheckOpen(); wtRevealOnLoad(); }
    }
    // F100: a page loaded with a worktree open shows it as the PC client does: its project's rows open, its group open
    // when it is in one, its row marked (is-on) and scrolled into view. Once per page load, from the list the page
    // reads anyway for the open worktree (no request of its own): what the person closes afterwards stays closed.
    let wtRevealDone = false;
    function wtRevealOnLoad() {
      if (wtRevealDone || !currentProject) return;
      if (!isWtAlias(currentProject)) { wtRevealDone = true; return; }
      const s = wtStore(), base = baseOf(currentProject);
      if (!s || !s.get(base)) return;   // its list is on its way: wtChanged calls again
      wtRevealDone = true;
      const r = s.row(currentProject);
      if (!r || r.state === 'gone') return;
      const p = projOf(base);
      if (!wtHas(p)) return;
      wtSetOpen(p.alias, true);
      const grp = window.CrundiWorktrees.words.groups(s.rows(base)).groups.find(g => g.rows.indexOf(r) >= 0);
      if (grp) wtGroupOpen.add(lc(p.alias) + '|' + grp.kind);
      renderProjects();
      shlPhoneProjectsRefresh();
      requestAnimationFrame(() => wtRevealRow(document.getElementById('project-list')));
    }
    /** The open worktree's row brought into view in a list of rows (the rail, the phone's sheet). */
    function wtRevealRow(root) {
      if (!root || !isWtAlias(currentProject)) return;
      const row = [...root.querySelectorAll('.shl-wt__row[data-alias]')].find(n => lc(n.dataset.alias) === lc(currentProject));
      if (row && row.getClientRects().length) row.scrollIntoView({ block: 'nearest' });
    }
    // The open worktree went (removed elsewhere, its folder gone): its project instead, and said so.
    function wtCheckOpen() {
      if (!isWtAlias(currentProject)) return;
      const s = wtStore(); if (!s) return;
      const body = s.get(baseOf(currentProject));
      if (!body) return;
      const r = s.row(currentProject);
      if (!r || r.state === 'gone') { const b = baseOf(currentProject); toast('That worktree is gone: back to ' + ((projOf(b) || {}).name || b), 'info'); selectProject(b); }
    }
    /** Ask for a project's rows (they are coming on screen). */
    function wtWant(project) { const s = wtStore(); if (s && wtHas(projOf(project))) s.load(baseOf(project)); }

    /**
     * Go to a folder: a project, or a worktree when it is still there. A worktree that is gone opens its project and
     * says so. -> true when the page is at that very alias.
     */
    async function goFolder(alias) {
      const a = String(alias || '');
      if (!a) return false;
      if (!isWtAlias(a)) {
        const p = projects.find(x => lc(x.alias) === lc(a));
        if (!p) return false;
        if (lc(currentProject) !== lc(p.alias)) await selectProject(p.alias);
        return true;
      }
      const base = baseOf(a);
      if (lc(currentProject) === lc(a)) return true;
      const s = wtStore();
      let r = s ? s.row(a) : null;
      if (s && (!r || r.state === 'gone')) { await s.load(base, true); r = s.row(a); }
      // A chat of it is proof enough on a server whose list cannot be read now.
      const viaChat = !r && terminals.some(t => t.worktree && lc(t.worktree.alias) === lc(a));
      if ((r && r.state !== 'gone') || (viaChat && !(s && s.get(base)))) { await selectProject(r ? r.alias : lc(a)); return true; }
      toast('That worktree is gone: here is ' + ((projOf(base) || {}).name || base), 'info');
      if (lc(currentProject) !== lc(base)) await selectProject(base);
      return false;
    }

    // ─── The rows (the 240 list and the phone's sheet: the same rows) ───
    function wtRowHtml(r, project, sheet, sub) {
      const W = window.CrundiWorktrees.words;
      const on = lc(currentProject) === lc(r.alias);
      const gone = r.state === 'gone';
      const st = gone ? '' : wtFolderSt(r.alias);
      const dot = st ? '<span class="ds-dot ' + shlDotCls(st) + '" aria-hidden="true"></span>' : '';
      const line = W.line(r);
      const name = sub ? W.label(r) : (r.branch || r.name);
      const cls = (sheet ? 'ds-sheet__row ' : 'ds-row ds-row--click ') + 'shl-wt__row' + (on ? ' is-on' : '') + (gone ? ' is-gone' : '') + (sub ? ' is-sub' : '');
      const tip = wtTip(r, sub);
      return '<button type="button" class="' + cls + '" data-action="' + (gone ? 'shl-wt-item' : 'shl-wt-open') + '" data-alias="' + escHtml(r.alias) + '" data-wtp="' + escHtml(project) + '" data-worktree-row="' + escHtml(r.alias) + '" data-worktree-kind="' + escHtml(r.kind || '') + '" title="' + escHtml(tip) + '" aria-label="' + escHtml(name + (line ? ', ' + line : '')) + '"' + (on ? ' aria-current="true"' : '') + '>'
        + ic('git-branch') + '<span class="shl-wt__name">' + escHtml(name) + '</span>' + dot
        + wtLineHtml(r) + '</button>';
    }
    // A row's tooltip: its branch once (a group's row shows its owner's name, then the branch; review F60 c).
    function wtTip(r, sub) {
      const W = window.CrundiWorktrees.words;
      return sub && W.label(r) !== (r.branch || r.name) ? W.label(r) + (r.branch ? ' \\u00b7 branch ' + r.branch : '') + ' \\u00b7 ' + W.tip(r) : W.tipFull(r);
    }
    // The line in parts (CrundiWorktrees.words.lineParts): a row short of room gives up ahead/behind first, and then,
    // only when its name would otherwise be cut under its minimum, the word "changed" (wtFit, after layout).
    function wtLineHtml(r) {
      const parts = window.CrundiWorktrees.words.lineParts(r);
      if (!parts.length) return '';
      return '<span class="shl-wt__st ds-mono">' + parts.map(x => x.part ? '<span data-p="' + x.part + '">' + escHtml(x.text) + '</span>' : escHtml(x.text)).join('') + '</span>';
    }
    // The name keeps at least this much before "changed" gives way (as a project's name, shlMarksFit).
    const WT_NAME_MIN = 64;
    function wtFit(root) {
      if (!root) return;
      const rows = [...root.querySelectorAll('.shl-wt__row, .ds-mi')].filter(r => r.querySelector('.shl-wt__st [data-p]'));
      if (!rows.length) return;
      rows.forEach(r => { if (r.classList.contains('is-tight1')) r.classList.remove('is-tight1', 'is-tight2', 'is-tight3'); });
      // Not laid out (a sheet or menu not shown yet, a font not in): measured again on the next frame (review F57).
      if (rows.some(r => !r.getClientRects().length || !r.getBoundingClientRect().width)) { if (!root.__wtFitLater) { root.__wtFitLater = true; requestAnimationFrame(() => { root.__wtFitLater = false; if (root.isConnected && rows.some(r => r.getClientRects().length)) wtFit(root); }); } return; }
      const nameOf = (r) => r.querySelector('.shl-wt__name, .ds-mi__title');
      const cut = (n) => !!n && n.scrollWidth > n.clientWidth + 1;
      // Short of room (the name is cut): ahead/behind go first.
      let t = rows.filter(r => cut(nameOf(r)));
      t.forEach(r => r.classList.add('is-tight1'));
      // "changed" stays while the name keeps its minimum, cut or not; else a bare count, its tooltip saying it. Only
      // then is the line itself capped (is-tight3), so the name keeps some room whatever the line says.
      const under = (r) => { const n = nameOf(r); return cut(n) && n.getBoundingClientRect().width < WT_NAME_MIN; };
      t = t.filter(under);
      t.forEach(r => { if (r.querySelector('.shl-wt__st [data-p="word"]')) r.classList.add('is-tight2'); });
      t.filter(under).forEach(r => r.classList.add('is-tight3'));
      rows.forEach(r => {
        const st = r.querySelector('.shl-wt__st');
        const hid = r.classList.contains('is-tight1') && [...st.querySelectorAll('[data-p]')].some(x => !x.getClientRects().length && x.textContent.trim().replace(/^\\u00b7\\s*/, ''));
        if (hid) st.title = st.textContent.replace(/\\s+/g, ' ').trim(); else st.removeAttribute('title');
      });
    }
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { const l = $('#project-list'); if (l) wtFit(l); const m = document.getElementById('shl-wt-menu'); if (m && !m.hidden) wtFit(m); });
    function wtBlockHtml(project, sheet) {
      const s = wtStore();
      if (!s) return '';
      const body = s.get(project);
      const err = s.error(project);
      let h = '';
      if (!body) {
        h = err ? '<div class="shl-wt__say is-bad" role="status">' + escHtml(err) + '</div>' : '<div class="shl-wt__say" role="status">Reading the worktrees\\u2026</div>';
        return '<div class="shl-wt" data-wtp="' + escHtml(project) + '">' + h + '</div>';
      }
      const W = window.CrundiWorktrees.words;
      const g = W.groups(body.worktrees || []);
      for (const r of g.own) h += wtRowHtml(r, project, sheet, false);
      for (const grp of g.groups) {
        const open = wtGroupOpen.has(lc(project) + '|' + grp.kind);
        const st = wtStrongest(grp.rows.map(r => wtFolderSt(r.alias)));
        const dot = st ? '<span class="ds-dot ' + shlDotCls(st) + '" aria-hidden="true"></span>' : '';
        h += '<button type="button" class="' + (sheet ? 'ds-sheet__row ' : 'ds-row ds-row--click ') + 'shl-wt__row shl-wt__grp" data-action="shl-wt-group" data-keep="1" data-wtp="' + escHtml(project) + '" data-kind="' + grp.kind + '" data-worktree-group="' + grp.kind + '" aria-expanded="' + (open ? 'true' : 'false') + '" title="' + escHtml(grp.label + ': ' + grp.rows.length) + '">'
          + ic(grp.icon) + '<span class="shl-wt__name">' + escHtml(grp.label) + '</span>' + dot + '<span class="shl-wt__st ds-mono">' + grp.rows.length + '</span><span class="shl-wt__chev">' + ic(open ? 'chevron-down' : 'chevron-right') + '</span></button>';
        if (open) for (const r of grp.rows) h += wtRowHtml(r, project, sheet, true);
      }
      for (const r of g.gone) h += wtRowHtml(r, project, sheet, false);
      if (!(body.worktrees || []).length) h += '<div class="shl-wt__say">No worktrees now</div>';
      if (err) h += '<div class="shl-wt__say is-bad" role="status">' + escHtml(err) + '</div>';
      return '<div class="shl-wt" data-wtp="' + escHtml(project) + '">' + h + '</div>';
    }
    /** What the rail's signature needs of a project's rows: its list, its chats' dots, what is open. */
    function wtSig(p) {
      if (!wtHas(p)) return '';
      const s = wtStore();
      const open = wtIsOpen(p.alias);
      if (!open || !s) return 'a' + (open ? 1 : 0);
      const body = s.get(p.alias);
      const rows = (body && body.worktrees) || [];
      return ['o', body ? body.rev : '-', s.error(p.alias), lc(currentProject), rows.map(r => wtFolderSt(r.alias)).join(','), [...wtGroupOpen].filter(k => k.indexOf(lc(p.alias) + '|') === 0).join(',')].join('/');
    }
    function wtArrowHtml(p) {
      const open = wtIsOpen(p.alias);
      return '<button type="button" class="shl-wt-arrow" data-action="shl-wt-toggle" data-keep="1" data-wtp="' + escHtml(p.alias) + '" data-worktree-toggle="' + escHtml(p.alias) + '" aria-expanded="' + (open ? 'true' : 'false') + '" title="' + (open ? 'Hide' : 'Show') + ' its worktrees (' + p.worktrees + ')" aria-label="' + (open ? 'Hide' : 'Show') + ' the worktrees of ' + escHtml(p.name || p.alias) + '">' + ic(open ? 'chevron-down' : 'chevron-right') + '</button>';
    }

    // ─── The narrow rail's menu: the same rows beside the rail ───
    function wtMenuRows(project) {
      const s = wtStore();
      const body = s ? s.get(project) : null;
      const W = window.CrundiWorktrees.words;
      const rows = [];
      if (!body) rows.push({ info: (s && s.error(project)) || 'Reading the worktrees\\u2026' });
      else {
        const g = W.groups(body.worktrees || []);
        const item = (r, sub) => {
          const gone = r.state === 'gone';
          const st = gone ? '' : wtFolderSt(r.alias);
          return { icon: 'git-branch', title: sub ? W.label(r) : (r.branch || r.name), tip: wtTip(r, sub), act: gone ? 'shl-wt-item' : 'shl-wt-open', data: { alias: r.alias, wtp: project, 'worktree-row': r.alias, 'worktree-kind': r.kind || '' }, radio: lc(currentProject) === lc(r.alias) ? true : undefined, tick: true,
            valueHtml: '<span class="ds-mi__value shl-wt__mv">' + (st ? '<span class="ds-dot ' + shlDotCls(st) + '"></span> ' : '') + wtLineHtml(r) + '</span>' };
        };
        for (const r of g.own) rows.push(item(r, false));
        for (const grp of g.groups) {
          const open = wtGroupOpen.has(lc(project) + '|' + grp.kind);
          const st = wtStrongest(grp.rows.map(r => wtFolderSt(r.alias)));
          rows.push({ icon: grp.icon, title: grp.label, act: 'shl-wt-group', stay: true, expanded: open, data: { wtp: project, kind: grp.kind, menu: '1', 'worktree-group': grp.kind }, valueHtml: '<span class="ds-mi__value">' + (st ? '<span class="ds-dot ' + shlDotCls(st) + '"></span> ' : '') + '<span class="ds-mono">' + grp.rows.length + '</span><span class="shl-wt__chev">' + ic(open ? 'chevron-down' : 'chevron-right') + '</span></span>' });
          if (open) for (const r of grp.rows) rows.push(item(r, true));
        }
        for (const r of g.gone) rows.push(item(r, false));
      }
      rows.push({ sep: true }, { icon: 'plus', title: 'New worktree\\u2026', act: 'shl-wt-new', data: { wtp: project } });
      if (body && body.gone) rows.push({ icon: 'trash', title: 'Clean up ' + body.gone + ' gone', act: 'shl-wt-clean', data: { wtp: project } });
      return rows;
    }
    function wtMenu(trigger, project) {
      wtMenuFor = project;
      const p = projOf(project);
      const build = () => ({ title: (p && (p.name || p.alias)) || project, rows: wtMenuRows(project), align: 'start', side: 'right', label: 'Worktrees' });
      const el = shlOpenRows(trigger, 'shl-wt-menu', Object.assign(build(), { rebuild: () => { setTimeout(() => wtFit(document.getElementById('shl-wt-menu')), 0); return build(); } }));
      wtFit(el);
      // Its tooltip is hidden while its menu is open (the shared look); the next hover over it brings it back.
      if (trigger && trigger.title) { trigger.dataset.tip = trigger.title; trigger.removeAttribute('title'); }
      wtWant(project);
    }

    // ─── A worktree's menu (right-click, long press, the switcher) ───
    function wtItemRows(alias) {
      const r = wtRow(alias);
      const rows = [];
      if (!r) return [{ info: 'Reading the worktree\\u2026' }];
      if (r.state === 'gone') {
        rows.push({ info: 'Its folder is gone' + (window.CrundiWorktrees ? window.CrundiWorktrees.words.looseWords(r, ': ', '') : '') });
        rows.push({ icon: 'trash', title: 'Clean up', act: 'shl-wt-clean', data: { wtp: baseOf(alias) } });
        return rows;
      }
      const base = baseOf(alias);
      const body = (wtStore() && wtStore().get(base)) || {};
      rows.push({ icon: 'folder', title: 'Open', act: 'shl-wt-open', data: { alias } });
      rows.push({ icon: 'message-square', title: 'New chat', act: 'shl-wt-chat', data: { alias } });
      rows.push({ icon: 'terminal', title: 'New terminal', act: 'shl-wt-term', data: { alias } });
      rows.push({ icon: 'folder', title: 'Open in Files', act: 'shl-wt-files', data: { alias } });
      // Merge back: the Git tab's compare and merge in the project. Not for a detached one, nor with nothing to merge.
      const nothing = r.against && r.against === body.branch && !r.ahead;
      const why = !r.branch ? 'It is not on a branch' : r.branch === body.branch ? 'It is on the project\\u2019s own branch' : !body.branch ? 'The project is not on a branch' : nothing ? 'It has no commits ' + body.branch + ' does not have' : '';
      rows.push({ sep: true }, { icon: 'git-merge', title: 'Merge back\\u2026', act: 'shl-wt-merge', data: { alias }, unavailable: !!why, reason: why });
      if (r.kind === 'factory' && r.owner && r.owner.runId) rows.push({ icon: 'factory', title: 'Open the run', act: 'shl-wt-run', data: { run: r.owner.runId } });
      rows.push({ sep: true }, { icon: 'trash', title: 'Remove\\u2026', act: 'shl-wt-remove', data: { alias }, danger: true });
      return rows;
    }
    function wtItemMenu(trigger, alias, sheet) {
      const r = wtRow(alias);
      const W = window.CrundiWorktrees.words;
      const build = () => { const x = wtRow(alias) || r; return { title: x ? (x.branch || x.name) : alias, desc: x ? W.tip(x) : '', rows: wtItemRows(alias), align: 'start', side: trigger && trigger.closest && trigger.closest('.shl-rail') ? 'right' : '', sheet: !!sheet }; };
      shlOpenRows(trigger, 'shl-wt-item', Object.assign(build(), { rebuild: build }));
      // Its row is read fresh (that one only, review F50): what it says, Merge back's reason, come from now.
      const s = wtStore(), base = baseOf(alias);
      if (s && s.get(base)) s.load(base, true, alias).then(() => { const m = document.getElementById('shl-wt-item'); if (m && !m.hidden && m.__shlRebuild) m.__shlRebuild(); });
    }
    function wtCtx() {
      return {
        apiFetch, toast, store: wtStore(),
        projectOf: (a) => baseOf(a),
        opened: (alias) => { goFolder(alias); },
        done: (alias) => { if (lc(currentProject) === lc(alias)) selectProject(baseOf(alias)); renderProjects(); },
      };
    }
    async function wtNew(project) {
      const base = baseOf(project);
      const s = wtStore();
      if (!s) return;
      const body = s.get(base) || await s.load(base);
      await window.CrundiWorktrees.newWorktree(wtCtx(), base, body);
    }
    async function wtNewChat(alias, mode) {
      if (!await goFolder(alias)) return;
      switchTab('workbench');
      launchTerminal(mode, undefined, '', mode === 'chat' ? 'new' : undefined);
    }
    async function wtOpenFiles(alias) {
      if (!await goFolder(alias)) return;
      switchTab('files');
    }
    // Merge back (next-4.md C): the Git tab's own compare (the project's branch against the worktree's) and its merge,
    // in the project. Changes not committed in the worktree are said first: the merge does not bring them.
    async function wtMerge(alias) {
      const s = wtStore();
      const base = baseOf(alias);
      if (s) await s.load(base, true);
      const r = wtRow(alias);
      const body = (s && s.get(base)) || {};
      if (!r || !r.branch || !body.branch) { toast('This worktree cannot be merged back now', 'error'); return; }
      if (r.changes) {
        const go = await CrundiDS.ask({ title: 'Merge ' + r.branch + ' back?', body: r.branch + ' has ' + r.changes + ' change' + (r.changes === 1 ? '' : 's') + ' that ' + (r.changes === 1 ? 'is' : 'are') + ' not committed: the merge brings only its commits. Commit them in the worktree first to bring them too.', confirm: 'Merge its commits' });
        if (!go) return;
      }
      if (lc(currentProject) !== lc(base)) await selectProject(base);
      switchTab('git');
      const v = gitTabView();
      if (v && v.compare) v.compare(body.branch, r.branch);
      else toast('Open Git, then compare ' + body.branch + ' with ' + r.branch, 'info');
    }
    function wtAct(act, d, el, e) {
      switch (act) {
        case 'shl-wt-toggle': {
          if (e) e.stopPropagation();
          const p = d.wtp;
          const on = !wtIsOpen(p);
          wtSetOpen(p, on);
          if (on) wtWant(p);
          // Drawn again: focus stays on the arrow that was pressed (review F55, F91: focusKeep in the redraw itself).
          renderProjects();
          shlPhoneProjectsRefresh();
          return true;
        }
        case 'shl-wt-menu': if (e) e.stopPropagation(); wtMenu(el, d.wtp); return true;
        case 'shl-wt-open': CrundiDS.closeMenu(); CrundiDS.closeSheet(); shlNamesClose(); goFolder(d.alias); return true;
        case 'shl-wt-item': wtItemMenu(el, d.alias, isPhone()); return true;
        case 'shl-wt-group': {
          const k = lc(d.wtp) + '|' + d.kind;
          if (wtGroupOpen.has(k)) wtGroupOpen.delete(k); else wtGroupOpen.add(k);
          renderProjects();
          shlPhoneProjectsRefresh();
          const m = document.getElementById('shl-wt-menu');
          if (d.menu && m && m.__shlRebuild) {
            // Drawn again in place: where it was scrolled stays, and the group's rows come into view under it.
            const sc = [m, ...m.querySelectorAll('*')].filter(n => n.scrollHeight > n.clientHeight + 1 && n.scrollTop);
            const tops = sc.map(n => n.scrollTop);
            m.__shlRebuild(true);
            sc.forEach((n, i) => { if (n.isConnected) n.scrollTop = tops[i]; });
            const g = [...m.querySelectorAll('.ds-mi[data-action="shl-wt-group"]')].find(n => n.dataset.kind === d.kind);
            const last = g && wtGroupOpen.has(k) ? (() => { let n = g; for (let i = 0; i < 4 && n.nextElementSibling && n.nextElementSibling.dataset.alias; i++) n = n.nextElementSibling; return n; })() : g;
            if (last) last.scrollIntoView({ block: 'nearest' });
          }
          return true;
        }
        case 'shl-wt-new': CrundiDS.closeMenu(); CrundiDS.closeSheet(); wtNew(d.wtp); return true;
        case 'shl-wt-clean': { CrundiDS.closeMenu(); CrundiDS.closeSheet(); const s = wtStore(); if (s) window.CrundiWorktrees.cleanUp(wtCtx(), baseOf(d.wtp), s.get(baseOf(d.wtp))); return true; }
        case 'shl-wt-chat': CrundiDS.closeMenu(); CrundiDS.closeSheet(); wtNewChat(d.alias, 'chat'); return true;
        case 'shl-wt-term': CrundiDS.closeMenu(); CrundiDS.closeSheet(); wtNewChat(d.alias, 'shell'); return true;
        case 'shl-wt-files': CrundiDS.closeMenu(); CrundiDS.closeSheet(); wtOpenFiles(d.alias); return true;
        case 'shl-wt-merge': CrundiDS.closeMenu(); CrundiDS.closeSheet(); wtMerge(d.alias); return true;
        case 'shl-wt-remove': { CrundiDS.closeMenu(); CrundiDS.closeSheet(); const r = wtRow(d.alias); if (r) window.CrundiWorktrees.remove(wtCtx(), r); return true; }
        case 'shl-wt-run': CrundiDS.closeMenu(); CrundiDS.closeSheet(); switchTab('factories'); if (typeof factoriesView !== 'undefined' && factoriesView && factoriesView.openRun) factoriesView.openRun(d.run); return true;
      }
      return false;
    }
    // A worktree row's menu by right-click or a long press, wherever the rows are (the list, the sheet).
    document.addEventListener('contextmenu', (e) => {
      const row = e.target && e.target.closest ? e.target.closest('.shl-wt__row[data-alias]') : null;
      if (!row) return;
      e.preventDefault();
      e.stopPropagation();
      wtItemMenu(row, row.dataset.alias, !!row.closest('.shl-sheet'));
    }, true);
    // The narrow rail's arrow has its tooltip back once its menu is closed.
    document.addEventListener('pointerover', (e) => {
      const a = e.target && e.target.closest ? e.target.closest('.shl-wt-rarrow[data-tip]') : null;
      if (!a) return;
      const m = document.getElementById('shl-wt-menu');
      if (m && !m.hidden && m.classList.contains('is-open')) return;
      a.title = a.dataset.tip;
      delete a.dataset.tip;
    });
    // The window came back: the rows on screen are asked again (since= keeps it to a word when nothing changed).
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      const s = wtStore();
      if (s && s.enabled()) s.awake(wtShownProjects());
    });

    // The names toggle (Q3): the rail, or the 240 list; remembered per device.
    const shlNamesMq = window.matchMedia('(min-width: 641px) and (max-width: 1023px)');
    let shlNamesOver = false;
    function shlNamesApply() {
      const sb = $('#sidebar'); if (!sb) return;
      // The old sidebar's choice, carried over once (F225): names shown there ('0', its default once toggled) is
      // names shown here; collapsed ('1') is the rail. Someone who never touched it gets Q3's rail.
      try {
        if (localStorage.getItem('crundi_rail_names') === null) {
          const old = localStorage.getItem('crundi_sidebar_collapsed');
          if (old === '0' || old === '1') localStorage.setItem('crundi_rail_names', old === '0' ? '1' : '0');
        }
      } catch { /* private mode */ }
      let wide = false;
      try { wide = localStorage.getItem('crundi_rail_names') === '1'; } catch { /* private mode */ }
      // From 641 to 1023 the list lies over the workbench (F224), so it is never opened by the remembered choice,
      // which applies at 1024 and wider, as on Android (F252): it opens there only when asked, and goes on a press
      // outside, Esc, or a project chosen (F239).
      if (shlNamesMq.matches) wide = shlNamesOver;
      if (sb.classList.contains('shl-rail--wide') !== wide) sb.classList.toggle('shl-rail--wide', wide);
      renderProjects();
      const b = $('#shl-names');
      if (b) {
        const t = wide ? 'Hide project names' : 'Show project names';
        b.title = t; b.setAttribute('aria-label', t); b.setAttribute('aria-pressed', wide ? 'true' : 'false');
      }
    }
    function shlNamesToggle() {
      if (shlNamesMq.matches) { shlNamesOver = !shlNamesOver; shlNamesApply(); return; }
      let wide = false;
      try { wide = localStorage.getItem('crundi_rail_names') === '1'; } catch { /* private mode */ }
      try { localStorage.setItem('crundi_rail_names', wide ? '0' : '1'); } catch { /* not kept */ }
      shlNamesApply();
      fitAllTerms();
    }
    // The overlay's way out: a press outside the rail, Esc, a project chosen (selectProject), or the window
    // leaving 641 to 1023 (the remembered choice then applies again).
    function shlNamesClose() { if (shlNamesOver) { shlNamesOver = false; shlNamesApply(); } }
    document.addEventListener('pointerdown', (e) => { if (shlNamesOver && !(e.target && e.target.closest && e.target.closest('#sidebar'))) shlNamesClose(); }, true);
    document.addEventListener('keydown', (e) => { if (shlNamesOver && e.key === 'Escape') shlNamesClose(); });
    shlNamesMq.addEventListener('change', () => { shlNamesOver = false; shlNamesApply(); fitAllTerms(); });

    // ─── Your own project icon: the Icon… sheet (3.10) ───
    // A dialog on the desktop, a sheet on the phone: the picture at 64 and where it comes from, Upload (or
    // Replace), then a square crop and Save; Remove yours when it is yours. The server is
    // PUT / DELETE /api/project-icon/own?project=<alias> (2.6); an older one answers 404 or 405, which is said.
    const shlIcon = { alias: '', crop: null, file: null, busy: false, err: '' };
    function shlIconSource(p) {
      if (!p) return 'Letters';
      if (p.iconSource === 'own') return 'Your own';
      if (p.iconSource === 'found' || (p.icon && !p.iconSource)) {
        // Just after Remove yours, on a server whose reply did not say where: nothing until the state says (F204).
        if (!p.iconFoundAt && p.__iconFoundWait) return '';
        return p.iconFoundAt ? 'Found in ' + p.iconFoundAt : 'Found in the project folder';
      }
      return 'Letters';
    }
    // The source line, with a path in mono and the words in the sans (F159).
    function shlIconSourceHtml(p) {
      const s = shlIconSource(p);
      const m = /^Found in (.+)$/.exec(s);
      if (m && p && p.iconFoundAt) return 'Found in <span class="shl-icon__path">' + escHtml(m[1]) + '</span>';
      return escHtml(s);
    }
    function shlIconOpen(alias) {
      const p = projects.find(x => x.alias === alias); if (!p) return;
      shlIcon.alias = alias; shlIcon.err = ''; shlIconDropCrop();
      const sh = shlSheet('shl-icon', 'Icon for ' + (p.name || p.alias));
      sh.classList.add('shl-sheet--dialog');
      // However it closes (Esc, the scrim, Back, a drag), the crop and its listeners go with it.
      if (!sh.__shlCropWatch && window.MutationObserver) {
        sh.__shlCropWatch = true;
        new MutationObserver(() => { if (sh.hidden) shlIconDropCrop(); }).observe(sh, { attributes: true, attributeFilter: ['hidden'] });
      }
      shlIconDraw();
      CrundiDS.openSheet(sh);
    }
    function shlIconDropCrop() {
      if (shlIcon.crop) { try { shlIcon.crop.destroy(); } catch { /* gone */ } }
      shlIcon.crop = null; shlIcon.file = null;
    }
    function shlIconDraw() {
      const sh = document.getElementById('shl-icon'); if (!sh) return;
      const body = sh.querySelector('.shl-sheet__body');
      const p = projects.find(x => x.alias === shlIcon.alias);
      if (!p) { body.innerHTML = ''; return; }
      const own = p.iconSource === 'own';
      if (shlIcon.file) {
        body.innerHTML = '<div class="shl-icon__step">' + ic('crop') + '<span>Crop to a square</span></div>'
          + '<div class="ds-crop shl-icon__crop"><div class="ds-crop__stage"><div class="ds-crop__frame"></div></div>'
          + '<div class="ds-crop__bar">' + ic('zoom-out') + '<input type="range" class="ds-crop__zoom" min="1" max="8" step="0.01" value="1" aria-label="Zoom">' + ic('zoom-in') + '</div>'
          + '<div class="ds-crop__hint shl-icon__hint">' + ic('move') + '<span>Drag to place, pinch or scroll to zoom</span></div></div>'
          + '<div class="shl-icon__acts shl-icon__acts--crop"><button type="button" class="ds-btn ds-btn--primary" data-action="shl-icon-save" data-keep="1"' + (shlIcon.busy ? ' aria-busy="true"' : '') + '>' + (shlIcon.busy ? '<span class="ds-spin"></span>Saving\\u2026' : ic('check') + 'Save') + '</button>'
          + '<button type="button" class="ds-btn" data-action="shl-icon-cancel" data-keep="1">Cancel</button></div>'
          + (shlIcon.err ? '<div class="shl-icon__err" role="alert">' + escHtml(shlIcon.err) + '</div>' : '');
        const stage = body.querySelector('.ds-crop__stage');
        shlIcon.crop = CrundiDS.crop(stage, shlIcon.file, { min: 32, out: 512 });
        shlIcon.crop.ready.catch((e) => { shlIcon.err = (e && e.message) || 'That picture could not be read'; shlIconDropCrop(); shlIconDraw(); });
        return;
      }
      body.innerHTML = '<div class="shl-icon__now">' + shlPicHtml(p, 64) + '<div class="shl-icon__src">' + shlIconSourceHtml(p) + '</div></div>'
        + '<div class="shl-icon__acts"><button type="button" class="ds-btn" data-action="shl-icon-pick" data-keep="1">' + ic('upload') + (own ? 'Replace' : 'Upload an image') + '</button>'
        + (own ? '<button type="button" class="ds-btn ds-btn--danger" data-action="shl-icon-remove" data-keep="1"' + (shlIcon.busy ? ' aria-busy="true"' : '') + '>' + (shlIcon.busy ? '<span class="ds-spin"></span>' : ic('trash')) + 'Remove yours</button>' : '') + '</div>'
        + (shlIcon.err ? '<div class="shl-icon__err" role="alert">' + escHtml(shlIcon.err) + '</div>' : '')
        // A way out a mouse can see (F158, F226): Done at the foot, as the phone's sheet closes by its own drag or Back.
        + '<div class="shl-icon__foot"><button type="button" class="ds-btn ds-btn--ghost" data-action="shl-icon-done">Done</button></div>'
        + '<input type="file" class="shl-icon__file" accept="image/png,image/jpeg,image/webp,image/svg+xml,image/x-icon,.ico" hidden>';
      const input = body.querySelector('.shl-icon__file');
      input.addEventListener('change', () => {
        const f = input.files && input.files[0];
        input.value = '';
        if (!f) return;
        if (f.size > 2 * 1024 * 1024) { shlIcon.err = 'The picture is over 2 MB'; shlIconDraw(); return; }
        shlIcon.err = ''; shlIcon.file = f; shlIconDraw();
      });
    }
    // An older server has no such route: a 405, or a 404 from the router itself ('Not found', or no error at all).
    // This server's own 404s say what is wrong ('Unknown project') and are said as they are (F318, as Android's
    // ProjectIconApi.missing).
    async function shlIconNotSupported(r) {
      if (r.status === 405) return true;
      if (r.status !== 404) return false;
      let d = null;
      try { d = await r.clone().json(); } catch { d = null; }
      return !d || !d.error || d.error === 'Not found';
    }
    async function shlIconSave() {
      if (!shlIcon.crop || shlIcon.busy) return;
      shlIcon.busy = true; shlIcon.err = '';
      const btn = document.querySelector('#shl-icon [data-action="shl-icon-save"]');
      if (btn) { btn.setAttribute('aria-busy', 'true'); btn.innerHTML = '<span class="ds-spin"></span>Saving\\u2026'; }
      try {
        // Untouched and already square: the file as it is, so an SVG or ICO stays itself (Q17).
        const raw = shlIcon.crop.untouched() && shlIcon.file;
        const blob = raw ? null : await shlIcon.crop.blob();
        let body = blob, type = 'image/png';
        if (raw) { body = shlIcon.file; type = shlIcon.file.type || 'application/octet-stream'; }
        if (raw) {
          // Square or not is the server's to say; a non-square original is cropped instead.
          const sq = await new Promise((res) => { const im = new Image(); const u = URL.createObjectURL(shlIcon.file); im.onload = () => { URL.revokeObjectURL(u); res(Math.abs(im.naturalWidth - im.naturalHeight) <= 1); }; im.onerror = () => { URL.revokeObjectURL(u); res(true); }; im.src = u; });
          if (!sq) { body = await shlIcon.crop.blob(); type = 'image/png'; }
        }
        const r = await apiFetch('/api/project-icon/own?project=' + encodeURIComponent(shlIcon.alias), { method: 'PUT', headers: { 'Content-Type': type }, body });
        if (await shlIconNotSupported(r)) throw new Error('Your own icon is not supported by this server');
        const d = await r.json().catch(() => ({}));
        if (!r.ok || !d.ok) throw new Error(d.error || (r.status === 413 ? 'The picture is over 2 MB' : 'The picture was not saved (' + r.status + ')'));
        const p = projects.find(x => x.alias === shlIcon.alias);
        if (p) { p.icon = d.icon || p.icon; p.iconSource = 'own'; delete p.iconFoundAt; }
        shlIconDropCrop();
        renderProjects();
        shlIcon.busy = false;
        shlIconDraw();
      } catch (err) {
        // The crop stays as it was placed: only the button and the words change.
        shlIcon.busy = false;
        shlIcon.err = err.message;
        if (btn && btn.isConnected) { btn.removeAttribute('aria-busy'); btn.innerHTML = ic('check') + 'Save'; }
        const body = document.querySelector('#shl-icon .shl-sheet__body');
        if (body) {
          let e = body.querySelector('.shl-icon__err');
          if (!e) { e = document.createElement('div'); e.className = 'shl-icon__err'; e.setAttribute('role', 'alert'); body.appendChild(e); }
          e.textContent = shlIcon.err;
        }
      }
    }
    async function shlIconRemove() {
      if (shlIcon.busy) return;
      shlIcon.busy = true; shlIcon.err = '';
      shlIconDraw();
      try {
        const r = await apiFetch('/api/project-icon/own?project=' + encodeURIComponent(shlIcon.alias), { method: 'DELETE' });
        if (await shlIconNotSupported(r)) throw new Error('Your own icon is not supported by this server');
        const d = await r.json().catch(() => ({}));
        if (!r.ok || !d.ok) throw new Error(d.error || 'Your icon was not removed (' + r.status + ')');
        const p = projects.find(x => x.alias === shlIcon.alias);
        if (p) {
          p.icon = d.icon || null; p.iconSource = d.iconSource || undefined; if (!d.iconSource) delete p.iconSource;
          // Where the found picture is, when the reply says (F204); until the state says, the line stays empty.
          if (d.iconFoundAt) { p.iconFoundAt = d.iconFoundAt; delete p.__iconFoundWait; }
          else { delete p.iconFoundAt; p.__iconFoundWait = d.iconSource === 'found'; }
        }
        renderProjects();
      } catch (err) { shlIcon.err = err.message; }
      shlIcon.busy = false;
      shlIconDraw();
    }

    // ─── Sidebar project reordering (drag to rearrange; persisted server-side) ──
    // On the rail and its list (top to bottom), and in the phone's project sheet by each row's grip.
    let _projDropLine = null, _projDragEndAt = 0;
    function projectReorderTarget(y, draggedAlias, box) {
      const list = box || $('#project-list'); if (!list) return null;
      const items = [...list.children].filter(c => c.dataset && c.dataset.project && c.dataset.project !== draggedAlias && c !== _projDropLine);
      for (let i = 0; i < items.length; i++) {
        const r = items[i].getBoundingClientRect();
        if (y < r.top + r.height / 2) return { index: i, before: items[i] };
      }
      return { index: items.length, before: null };
    }
    function projectDragHandlers(alias, box) {
      let target = null;
      return {
        onMove: (x, y) => {
          const list = box || $('#project-list'); if (!list) return;
          if (!_projDropLine) { _projDropLine = document.createElement('div'); _projDropLine.className = 'shl-dropline'; }
          target = projectReorderTarget(y, alias, list);
          if (!target) { if (_projDropLine.parentNode) _projDropLine.remove(); return; }
          if (target.before) list.insertBefore(_projDropLine, target.before);
          else {
            // After the last project and what hangs on it (its arrow, its worktree rows).
            let after = [...list.children].filter(c => c.dataset && c.dataset.project).pop();
            while (after && after.nextElementSibling && after.nextElementSibling !== _projDropLine && !(after.nextElementSibling.dataset && after.nextElementSibling.dataset.project)) after = after.nextElementSibling;
            if (after) after.after(_projDropLine); else list.appendChild(_projDropLine);
          }
        },
        onEnd: async (commit) => {
          if (_projDropLine && _projDropLine.parentNode) _projDropLine.remove();
          _projDragEndAt = Date.now();
          if (commit && target) {
            const order = projects.map(p => p.alias).filter(a => a !== alias);
            order.splice(Math.min(target.index, order.length), 0, alias);
            projects.sort((a, b) => order.indexOf(a.alias) - order.indexOf(b.alias));
            renderProjects();
            try { await apiFetch('/api/projects/reorder', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ order }) }); } catch { /* ignore */ }
          }
          target = null;
        },
      };
    }

    async function selectProject(alias) {
      // A panel over the whole screen belongs to the project being left; it is there again on coming back.
      if (paneFull.key && alias !== currentProject) setPaneFull(null, false, true);
      const arriving = alias !== currentProject;
      currentProject = alias;
      // A worktree: its project's list (its branch, its folder) when this page has not read it yet.
      if (isWtAlias(alias)) wtWant(baseOf(alias));
      if (typeof brdSetProject === 'function') brdSetProject(alias);
      // Being at a project is what keeps its chats awake: say where we are now.
      reportPresence(true);
      widgetsOn();
      // So a reload, or a second browser, lands where you left off instead of
      // on an empty workbench.
      try { localStorage.setItem('crundi_last_project', alias); } catch { /* private mode */ }
      // There from the first project on: a path clicked in a chat opens before the Files tab was ever looked at.
      if (filesTab()) filesView.setProject(alias);
      if (gitTab) gitTab.setProject(alias);
      paintProjectIcon();
      shlNamesClose();
      // Switching project: save the outgoing workbench state and restore this
      // project's (open panels, ordering, placeholders) instead of wiping it.
      syncWbStateProject();
      if (arriving) focusedTermId = null;   // the project's own is put back by the redraw
      renderProjects();
      syncTabScope();
      wbArriving = true;
      try { switchTab('workbench'); } finally { wbArriving = false; }
      renderTermGrid();
      wtRevealOnLoad();
    }
    // While a project is being opened: on the phone nothing takes the keyboard's focus then (it would open the keyboard).
    let wbArriving = false;

    // Launch a terminal into a pending cell: create a server terminal, then swap
    // the placeholder for the live terminal (SSE state will reconcile shortly).
    // mode: 'shell' (plain shell), 'normal' / 'skip' (Claude in a PTY),
    // 'chat' (Claude driven over stream-json, rendered as a UI chat).
    // Which launcher button this project used last, so the next visit can lead
    // with it. 'shell' is deliberately not recorded — it is not a Claude mode.
    // Phase 3 (3.12): one button per mode. A mode remembered from the shields ('chat-skip', 'skip') reads as its
    // button's (Chat, Terminal), and an older launch call that still names one starts that button's mode.
    const LAUNCH_MODES = ['chat', 'chat-skip', 'normal', 'skip'];
    function launchModeOf(m) { return m === 'chat-skip' ? 'chat' : m === 'skip' ? 'normal' : m; }
    function lastLaunchKey() { return 'crundi_last_mode_' + (currentProject || ''); }
    function lastLaunchMode() {
      try {
        const m = localStorage.getItem(lastLaunchKey());
        return LAUNCH_MODES.indexOf(m) >= 0 ? launchModeOf(m) : '';
      } catch { return ''; }
    }
    function rememberLaunchMode(mode) {
      if (LAUNCH_MODES.indexOf(mode) < 0) return;
      try { localStorage.setItem(lastLaunchKey(), mode); } catch { /* ignore */ }
    }

    // Spawning a CLI can take many seconds. Until it returns the button looks
    // inert, so the click reads as ignored and gets repeated — and a second
    // click really does spawn a second session. Every button that opens a
    // terminal or a chat goes through this: the pressed one spins, its
    // neighbours grey out, and the cell is locked until the attempt settles.
    const launchInFlight = new Set();

    function beginLaunch(btn, localId) {
      const key = localId || '_global';
      if (launchInFlight.has(key)) return null;          // already spawning here
      if (btn && btn.classList.contains('cr-busy')) return null;
      launchInFlight.add(key);
      // Grey out the whole launcher, not just the pressed control — the others
      // spawn into the same cell and would race it.
      const scope = btn && (btn.closest('.cr-choice') || btn.closest('.term-launch') || btn.closest('.term-body'));
      const siblings = scope ? [...scope.querySelectorAll('button')] : (btn ? [btn] : []);
      siblings.forEach(b => { b.disabled = true; });
      if (btn) btn.classList.add('cr-busy');
      let done = false;
      return () => {
        if (done) return;
        done = true;
        launchInFlight.delete(key);
        // The cell is usually replaced wholesale on success; this matters on
        // FAILURE, where leaving everything disabled would strand the user with
        // a dead launcher and no way back.
        if (btn) btn.classList.remove('cr-busy');
        siblings.forEach(b => { b.disabled = false; });
      };
    }

    // ─── What new chats start with (capability 'chat-defaults', 3.12, D6) ───
    // The stored default, asked once and again after a minute or a change in Settings › Chats. It answers
    // { ok, permissionMode, autocompact }; { unsupported } where the server has no such route (404 or 405: an older
    // one); { error } for anything else (a 500, a dropped connection), which is asked again next time (F42).
    const CHAT_MODE_WORDS = { default: 'Manual', acceptEdits: 'Accept edits', plan: 'Plan', auto: 'Auto', dontAsk: 'Don’t ask', bypassPermissions: 'Bypass checks' };
    let chatDefaultsAsk = null, chatDefaultsAt = 0;
    function chatDefaultsGet(fresh) {
      if (chatDefaultsAsk && !fresh && Date.now() - chatDefaultsAt < 60000) return chatDefaultsAsk;
      chatDefaultsAt = Date.now();
      chatDefaultsAsk = apiFetch('/api/chat-defaults')
        .then((r) => {
          if (r.status === 404 || r.status === 405) return { unsupported: true };
          return r.json().catch(() => null).then((d) => (r.ok && d && d.ok ? { ok: true, permissionMode: d.permissionMode || '', autocompact: d.autocompact || '' } : { error: (d && d.error) || 'Could not load it' }));
        })
        .catch(() => ({ error: 'Could not load it' }))
        .then((d) => { if (!d.ok) chatDefaultsAt = 0; return d; });
      return chatDefaultsAsk;
    }
    function chatStartsWords(d) {
      return d.permissionMode && CHAT_MODE_WORDS[d.permissionMode] ? 'Starts in ' + CHAT_MODE_WORDS[d.permissionMode] : 'Starts with Claude Code’s own setting';
    }
    function fillStarts(scope) {
      const el = scope && scope.querySelector('.tl-starts');
      if (!el || userRole === 'collaborator') return;
      chatDefaultsGet(false).then((d) => {
        if (!el.isConnected) return;
        const say = d.ok ? chatStartsWords(d) : '';
        if (el.textContent !== say) el.textContent = say;
        if (el.hidden !== !say) el.hidden = !say;
      });
    }
    function fillStartsAll() { document.querySelectorAll('#term-grid .term-launch').forEach((x) => fillStarts(x)); }

    // ─── Runs on: a new chat on this server, or on one of the owner's PCs ───
    // The PCs offered are the ones online, with chats allowed and claude
    // installed (POST /api/workers chat-places). Owner only; an older server
    // answers without places, and the choice simply never shows.
    let chatPlaces = [];
    let chatPlacesAt = 0;
    let chatPlacesLoading = null;
    const chatWhereByLid = {};
    function loadChatPlaces(force) {
      if (userRole === 'collaborator') return Promise.resolve([]);
      if (!force && Date.now() - chatPlacesAt < 30000) return Promise.resolve(chatPlaces);
      if (chatPlacesLoading) return chatPlacesLoading;
      chatPlacesLoading = apiFetch('/api/workers', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'chat-places' }) })
        .then(r => r.json()).then(d => { chatPlaces = (d && d.ok && Array.isArray(d.places)) ? d.places : []; })
        .catch(() => { chatPlaces = []; })
        .then(() => { chatPlacesAt = Date.now(); chatPlacesLoading = null; document.querySelectorAll('.term-launch').forEach(fillRunsOnNow); return chatPlaces; });
      return chatPlacesLoading;
    }
    function fillRunsOnNow(scope) {
      const box = scope && scope.querySelector('.tl-where');
      if (!box) return;
      const lid = box.dataset.lid || '';
      if (!chatPlaces.length) { box.hidden = true; box.innerHTML = ''; delete chatWhereByLid[lid]; return; }
      const want = chatWhereByLid[lid] || '';
      if (want && !chatPlaces.some(p => p.where === want)) delete chatWhereByLid[lid];
      const cur = chatWhereByLid[lid] || '';
      const pill = (where, icon, name, title, dot) => '<button type="button" class="ds-seg__item tl-place" role="radio" data-where="' + escHtml(where) + '"'
        + ' aria-checked="' + (cur === where ? 'true' : 'false') + '" title="' + escHtml(title) + '">'
        + ic(icon) + '<span class="tl-pname">' + escHtml(name) + '</span>' + (dot ? '<span class="ds-dot ds-dot--ok" aria-label="online"></span>' : '') + '</button>';
      const picked = chatPlaces.find(p => p.where === cur);
      box.innerHTML = '<div class="tl-where-label" id="tl-where-' + escHtml(lid) + '">Runs on</div>'
        + '<div class="ds-seg tl-places" role="radiogroup" data-ds-roving aria-labelledby="tl-where-' + escHtml(lid) + '">'
        + pill('', 'server', 'This server', 'Runs here, on the Crundi server', false)
        + chatPlaces.map(p => pill(p.where, 'hard-drive', p.name, p.name + ' is online: runs there', true)).join('')
        + '</div>'
        + '<div class="tl-where-hint"' + (picked ? '' : ' hidden') + '>' + (picked
          ? 'Runs on ' + escHtml(picked.name) + ': its own Claude, the project cloned there; changes come back to a branch here.'
          : '') + '</div>';
      box.hidden = false;
      box.querySelectorAll('.tl-place').forEach((b) => b.addEventListener('click', (e) => {
        e.stopPropagation();
        chatWhereByLid[lid] = b.dataset.where || '';
        fillRunsOnNow(scope);
      }));
    }
    function fillRunsOn(scope) {
      fillRunsOnNow(scope);
      loadChatPlaces(false).then(() => fillRunsOnNow(scope));
    }
    // "Bring changes back" from a chat or a terminal on a PC: look first (what
    // would come, with sizes; untick what stays there), then the transfer in
    // the background with a bar and Cancel, then where it went and a button
    // that opens the place. app/vendor/crundi-pc-pull.js, shared with the
    // compact chat page; the server says how it goes as {type:"pc-pull"}.
    let pcPullReady = false;
    function pcPullInit() {
      const PP = window.CrundiPcPull;
      if (!PP || pcPullReady) return PP || null;
      pcPullReady = true;
      PP.configure({ apiFetch, toast, openPlace: openPcPullPlace });
      return PP;
    }
    /** Open where a pull put the files: that folder, in Files. */
    async function openPcPullPlace(dest) {
      if (!dest || !dest.path) return;
      // A worktree's folder (an @ alias): opened when it is still there; gone, its project, said so, and no further.
      if (dest.project && lc(dest.project) !== lc(currentProject)) {
        if (!projOf(dest.project)) return;
        try { if (!await goFolder(dest.project)) return; } catch (err) { /* stays where it is */ }
      }
      if (!currentProject) return;
      // One load, of that folder: the Files tab loads the folder it is told to be at when it is switched to.
      const view = filesTab();
      if (view) view.openFolder(dest.path);
      switchTab('files');
    }
    // Arrived from the compact chat page's "Open the folder" (#pc-open=<project>&path=<path>, each encoded):
    // read (and taken off the address) at once, opened when the project list is here.
    function pcPullFromHash() {
      const m = String(location.hash || '').match(/^#pc-open=([^&]*)&path=(.+)$/);
      if (!m) return null;
      try { history.replaceState(null, '', location.pathname + location.search); } catch (err) { /* fine */ }
      try { return { project: decodeURIComponent(m[1]), path: decodeURIComponent(m[2]) }; } catch (err) { return null; }
    }
    // Arrived from a file open on the compact chat page (#git-open=<project>&<path>&<view>&<repo>&<file>, each encoded):
    // its history, its blame or what it changed, in the Git tab.
    function gitOpenFromHash() {
      const m = String(location.hash || '').match(/^#git-open=([^&]*)&([^&]+)&([^&]*)&([^&]*)&([^&]*)$/);
      if (!m) return null;
      try { history.replaceState(null, '', location.pathname + location.search); } catch (err) { /* fine */ }
      try { const p = m.slice(1).map(decodeURIComponent); return { project: p[0], path: p[1], view: p[2], at: p[4] ? { repo: p[3], file: p[4] } : null }; } catch (err) { return null; }
    }
    async function openGitLink(link) {
      if (link.project && lc(link.project) !== lc(currentProject) && projOf(link.project)) { if (!await goFolder(link.project)) return; }
      const v = gitTabView();
      switchTab('git');
      if (v) v.openFile(link.path, link.view, link.at);
    }
    // The chat page in a frame of this one changes only the address.
    window.addEventListener('hashchange', () => { const l = appReady ? gitOpenFromHash() : null; if (l) openGitLink(l); });
    async function pullPcChat(tid, btn) {
      const PP = pcPullInit();
      const name = btn && btn.dataset.pc ? btn.dataset.pc : '';
      if (PP) { PP.open(tid, { pcName: name }); return; }
      // The dialog's script did not load: the old way, in one request.
      if (btn) { if (btn.dataset.busy === '1') return; btn.dataset.busy = '1'; btn.classList.add('busy'); }
      try {
        const r = await apiFetch('/api/workers', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'chat-pull', chat: tid }) });
        const d = await r.json();
        if (!d.ok) { toast(d.error || 'Could not bring the changes back', 'error'); return; }
        toast('Changes brought back' + (d.branch ? ' on branch ' + d.branch : '') + (d.worktree ? ' (' + d.worktree + ')' : ''), 'success');
      } catch (err) { toast('Could not bring the changes back: ' + err.message, 'error'); }
      finally { if (btn) { delete btn.dataset.busy; btn.classList.remove('busy'); } }
    }

    async function launchTerminal(mode, localId, resumeId, sessionMode, release) {
      const done = release || (() => {});
      if (!currentProject) { done(); return; }
      mode = launchModeOf(mode);
      rememberLaunchMode(mode);
      // Phase 3 (3.12, D6): no permissionMode and no skipPermissions. The server starts every Claude able to
      // switch to Bypass checks later (--allow-dangerously-skip-permissions) and in the default of Settings ›
      // Chats, or, with none set, in Claude Code's own permissions.defaultMode.
      const isChat = mode === 'chat';
      const shellOnly = mode === 'shell';
      try {
        const chatBody = { project: currentProject };
        // Runs on a PC, when one was picked in this cell's launcher: a chat, a
        // terminal or an empty shell alike.
        const pickedWhere = localId ? (chatWhereByLid[localId] || '') : '';
        const where = pickedWhere && chatPlaces.some(p => p.where === pickedWhere) ? pickedWhere : '';
        if (isChat && where) chatBody.where = where;
        // Resuming replays a prior transcript into a fresh CLI process
        // (claude --resume <id>), so it must be decided at spawn time.
        if (isChat && sessionMode) {
          chatBody.sessionMode = sessionMode;
          if (resumeId) chatBody.resumeId = resumeId;
          if (sessionMode === 'compact') chatBody.title = 'Chat (compacted)';
          else if (sessionMode === 'new') chatBody.title = 'Chat (new)';
        } else if (isChat && resumeId) {
          chatBody.sessionMode = 'resume'; chatBody.resumeId = resumeId; chatBody.title = 'Chat (resumed)';
        }
        const r = await apiFetch(isChat ? '/api/ui-sessions/create' : '/api/terminals/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(isChat
            ? chatBody
            : Object.assign(
                { project: currentProject, shell: shellOnly },
                where ? { where } : {},
                // A shell-only cell runs no Claude, so a conversation id would
                // mean nothing there.
                (!shellOnly && sessionMode) ? { sessionMode, resumeId: resumeId || '' } : {})),
        });
        const data = await r.json();
        if (!data.ok) { toast(data.error || 'Failed to launch', 'error'); done(); return; }
        if (localId) pendingCells = pendingCells.filter(x => x !== localId);
        if (!terminals.some(t => t.id === data.id)) {
          // As the server will give it: project the parent, and in a worktree the worktree beside it.
          const wtF = wtFieldOf(currentProject);
          terminals.push(Object.assign({ id: data.id, project: curBase(), title: data.title || (isChat ? 'Chat' : 'Terminal'), order: data.order || 0, status: 'running', kind: isChat ? 'ui' : 'terminal' }, wtF ? { worktree: wtF } : {}));
        }
        focusedTermId = data.id; wbFocusFell = false;
        wbPlaceSet({ focus: String(data.id), shown: 'live:' + data.id });
        done();
        renderTermGrid();
        renderProjects();
      } catch (err) {
        toast('Failed to launch terminal: ' + err.message, 'error');
        done();
      }
    }

    // ─── Choosing a conversation (phase 4, docs/build/redesign-4.md 3.4) ───
    //
    // Every Claude launch asks first: a new session, or an earlier one in this
    // project. The mode is whichever button was pressed, so chat-or-terminal
    // survives the choice rather than being guessed afterwards. A conversation
    // already open elsewhere still opens: the server passes --fork-session, so
    // it arrives as a copy and neither cell overwrites the other's turns.
    // Prior transcripts come from ~/.claude/projects; /continue and /resume are
    // start-up flags, applied when the session is spawned, which is what this does.
    //
    // The shell's sheet, a dialog on the desktop (centred, 560) and a bottom sheet on the phone: New session, then
    // "Earlier in this project", one two-line row each (icon, last title, "1a2b3c4d · 3h ago · Opus 5.5", the
    // context meter right, --warn when long). Up and Down move, Enter opens, Esc closes and gives focus back. A long
    // conversation in chat mode goes to the long step: its gauge against its model, the parked card's note,
    // Compact and resume (primary), then Resume. A terminal resumes at once: the CLI asks its own question.
    let crPendingLid = null;
    let crList = [];
    let crLaunchMode = 'chat';
    let crOpening = false;
    let crState = { loading: false, failed: '', step: '' };
    const CR_MODE_LABEL = {
      'chat': 'Chat', 'chat-skip': 'Chat',
      'normal': 'Terminal', 'skip': 'Terminal',
    };
    function crIsLong(s) { return !!s && (s.long && typeof s.long === 'object' ? !!s.long.tokens : (s.tokens || 0) > 100000); }
    function crSheet() {
      const sh = shlSheet('shl-cr', 'Open ' + CR_MODE_LABEL[crLaunchMode]);
      if (!sh.classList.contains('shl-cr')) {
        sh.classList.add('shl-sheet--dialog', 'shl-cr');
        sh.addEventListener('keydown', crKeys);
      }
      return sh;
    }
    function crOpenNow() { const sh = document.getElementById('shl-cr'); return !!sh && !sh.hidden; }
    // Up and Down among the rows (and the long step's buttons); the sheet's own keys do Tab and Esc.
    function crKeys(e) {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const rows = [...e.currentTarget.querySelectorAll('.shl-cr__list button:not([disabled])')];
      if (!rows.length) return;
      e.preventDefault();
      const at = rows.indexOf(document.activeElement);
      rows[e.key === 'ArrowDown' ? (at < 0 ? 0 : (at + 1) % rows.length) : (at < 0 ? rows.length - 1 : (at - 1 + rows.length) % rows.length)].focus();
    }
    async function openSessionChooser(localId, mode, btn) {
      if (!currentProject) { toast('Select a project first', 'error'); return; }
      if (crOpening) return;
      crOpening = true;
      crPendingLid = localId || null;
      crLaunchMode = CR_MODE_LABEL[mode] ? mode : 'chat';
      crList = [];
      crState = { loading: true, failed: '', step: '' };
      // Shown at once only when the list is slow to come: then the rows' place says it is loading.
      let shown = false;
      const slow = setTimeout(() => { if (crState.loading) { shown = true; crShow(); } }, 250);
      let failed = '';
      try {
        const r = await apiFetch('/api/ui-sessions/resumable?project=' + encodeURIComponent(currentProject));
        const d = await r.json().catch(() => null);
        // A refusal (an error status, or no list in the answer) is the failed state, never "nothing earlier".
        if (!r.ok || !d || !Array.isArray(d.sessions)) failed = (d && d.error) || ('the server answered ' + r.status);
        else crList = d.sessions;
      } catch (err) { failed = (err && err.message) || 'unknown error'; }
      clearTimeout(slow);
      crOpening = false;
      crState = { loading: false, failed, step: '' };
      // Closed while it loaded: nothing more to do.
      if (shown && !crOpenNow()) { crPendingLid = null; return; }
      // Nothing earlier to pick: the dialog would hold a single button.
      if (!failed && !crList.length) {
        if (shown) CrundiDS.closeSheet();
        const rel = beginLaunch(btn, localId);
        if (rel) launchTerminal(crLaunchMode, localId, '', 'new', rel);
        crPendingLid = null;
        return;
      }
      if (shown) crDraw(); else crShow();
    }
    function crShow() {
      const sh = crSheet();
      crDraw();
      CrundiDS.openSheet(sh);
    }
    function crRow(o) {
      return '<div class="ds-row ds-row--2 shl-cr__row"><button type="button" class="ds-row__main" data-action="' + o.act + '" data-keep="1"' + (o.sid ? ' data-sid="' + escHtml(o.sid) + '"' : '') + '>'
        + '<span class="ds-row__st">' + o.icon + '</span><span class="ds-row__name">' + o.name + '</span><span class="ds-row__sub">' + o.sub + '</span>'
        + (o.right ? '<span class="ds-row__time">' + o.right + '</span>' : '') + '</button></div>';
    }
    function crSessionRow(s, i) {
      const sub = '<span class="ds-mono">' + escHtml(String(s.id || '').slice(0, 8)) + '</span> \\u00b7 ' + escHtml(crWhen(s.updatedAt || s.lastUsedAt))
        + (s.modelName ? ' \\u00b7 ' + escHtml(s.modelName) : '')
        + (s.inUse ? '<span class="shl-cr__copy"> \\u00b7 Open elsewhere, opens a copy</span>' : '');
      const right = s.tokens ? '<span class="ds-ctx" data-cr-ctx="' + i + '"></span>' : '<span class="ds-mono">' + Math.max(1, Math.round((s.sizeBytes || 0) / 1024)) + ' KB</span>';
      return crRow({ act: 'chat-resume-pick', sid: s.id, icon: chatIconHtml(s, 13) || ic('message-square'), name: escHtml(s.title || 'Untitled conversation'), sub, right });
    }
    function crDraw() {
      const sh = document.getElementById('shl-cr');
      if (!sh) return;
      shlSheet('shl-cr', 'Open ' + CR_MODE_LABEL[crLaunchMode]);
      const body = sh.querySelector('.shl-sheet__body');
      const x = '<button type="button" class="ds-ib shl-cr__x" data-action="chat-resume-cancel" data-keep="1" title="Close" aria-label="Close">' + ic('x') + '</button>';
      const step = crState.step ? crList.find((s) => s.id === crState.step) : null;
      if (step) { crDrawLong(body, x, step); return; }
      let h = x + '<p class="shl-cr__desc">A new conversation, or an earlier one from this project</p><div class="shl-cr__list">'
        + crRow({ act: 'cr-new', icon: ic('plus'), name: 'New session', sub: 'Start a fresh conversation' });
      if (crState.loading) h += '<div class="shl-cr__wait" role="status"><span class="ds-spin" aria-hidden="true"></span>Loading earlier conversations</div>';
      else if (crState.failed) h += '<div class="shl-cr__wait" role="alert">Could not load earlier conversations: ' + escHtml(crState.failed) + '</div>';
      else h += '<div class="ds-sheet__grp">Earlier in this project</div>' + crList.slice(0, 30).map(crSessionRow).join('');
      body.innerHTML = h + '</div>';
      // The context meter of each row (O3): the figure, the tick at the auto-compact point, --warn past 100k.
      body.querySelectorAll('[data-cr-ctx]').forEach((el) => {
        const s = crList[Number(el.dataset.crCtx)];
        if (s) CrundiDS.ctx(el, { tokens: s.tokens, window: s.window || 0, compactAt: s.compactAt || 0 });
      });
    }
    // The long step: the same choices as the parked card, in the card's words.
    function crDrawLong(body, x, s) {
      const W = CrundiDS.parkedWords;
      body.innerHTML = x + '<div class="shl-cr__step"><div class="shl-cr__list">'
        + '<button type="button" class="ds-btn ds-btn--ghost ds-btn--sm shl-cr__back" data-action="cr-back" data-keep="1" title="Back to the list">' + ic('arrow-left') + 'Back to the list</button>'
        + '<div class="shl-cr__title">' + (chatIconHtml(s, 13) || '') + '<span>' + escHtml(s.title || 'Untitled conversation') + '</span></div>'
        + '<div class="shl-cr__gauge"></div>'
        + '<div class="ds-pk__note shl-cr__note"><span class="ds-pk__lead">' + escHtml(W.lead) + '</span>' + escHtml(W.note) + '</div>'
        + (s.inUse ? '<div class="shl-cr__copy">Open elsewhere, opens a copy</div>' : '')
        + '<div class="shl-cr__acts">'
        + '<button type="button" class="ds-btn ds-btn--primary ds-btn--sm" data-action="cr-resume" data-keep="1" data-how="compact" data-sid="' + escHtml(s.id) + '">' + escHtml(W.label.compact) + '</button>'
        + '<button type="button" class="ds-btn ds-btn--sm" data-action="cr-resume" data-keep="1" data-how="resume" data-sid="' + escHtml(s.id) + '">' + ic('play') + escHtml(W.label.resume) + '</button>'
        + '</div></div></div>';
      CrundiDS.gauge(body.querySelector('.shl-cr__gauge'), { tokens: s.tokens || 0, window: s.window || 0, compactAt: s.compactAt || 0, modelName: s.modelName || '' });
    }
    function closeChatResume() {
      if (crOpenNow()) CrundiDS.closeSheet();
      crPendingLid = null;
      crList = [];
      crState = { loading: false, failed: '', step: '' };
    }
    // A chooser row's when, as every client writes it: "just now", "5m ago", "3h ago", then calendar days ("1d ago"
    // is yesterday) up to six, then "11 Dec" ("11 Dec 2025" another year).
    const CR_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    function crWhen(iso) {
      const t = new Date(iso).getTime();
      if (!t) return '';
      const now = Date.now(), s = Math.max(0, (now - t) / 1000);
      if (s < 60) return 'just now';
      if (s < 3600) return Math.floor(s / 60) + 'm ago';
      if (s < 86400) return Math.floor(s / 3600) + 'h ago';
      const at = new Date(t), today = new Date(now);
      const days = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()) - new Date(at.getFullYear(), at.getMonth(), at.getDate())) / 86400000);
      if (days < 7) return Math.max(1, days) + 'd ago';
      return at.getDate() + ' ' + CR_MONTHS[at.getMonth()] + (at.getFullYear() !== today.getFullYear() ? ' ' + at.getFullYear() : '');
    }

    // Base path for a live cell's REST actions — chat cells and PTY terminals
    // are managed by different server-side collections.
    function cellApiBase(id) {
      const t = terminals.find(x => x.id === id);
      return (t && t.kind === 'ui' ? '/api/ui-sessions/' : '/api/terminals/') + encodeURIComponent(id);
    }

    async function closeTerminal(id) {
      const pk = terminals.find(t => t.id === id && t.kind === 'parked');
      if (pk) {
        try {
          await apiFetch('/api/panes/' + id + '/discard', { method: 'POST' });
          terminals = terminals.filter(t => t.id !== id);
          renderTermGrid(); renderProjects();
        } catch (err) { toast('Failed to close: ' + err.message, 'error'); }
        return;
      }
      try {
        const res = await apiFetch(cellApiBase(id) + '/close', { method: 'POST' });
        // Refused (a factory's chat while its run is going): say why, keep it.
        if (res.status === 409) {
          const j = await res.json().catch(() => ({}));
          toast(j.error || 'This chat cannot be closed right now.', 'error');
          return;
        }
        terminals = terminals.filter(t => t.id !== id);
        if (focusedTermId === id) { focusedTermId = null; wbPlaceSet({ focus: '' }); }
        delete termFont[id];
        localStorage.setItem('crundi_term_font', JSON.stringify(termFont));
        renderTermGrid();
        renderProjects();
      } catch (err) {
        toast('Failed to close terminal: ' + err.message, 'error');
      }
    }

    // Closing a live cell kills the session, and the X sits a few pixels from
    // the controls you actually want mid-turn. Same two-step as the chat Stop
    // button: the first click arms and says "Sure?", the second closes, and it
    // disarms itself so a stray tap cannot leave it primed.
    const CLOSE_ARM_MS = 3000;
    let closeArmTid = null, closeArmTimer = null;

    function disarmClose() {
      closeArmTid = null;
      clearTimeout(closeArmTimer); closeArmTimer = null;
      document.querySelectorAll('.ds-ph__close.is-armed').forEach(b => {
        b.classList.remove('is-armed');
        b.innerHTML = ic('x');
        if (b.dataset.title0) b.title = b.dataset.title0;
      });
    }

    function tryCloseTerminal(btn, id) {
      if (closeArmTid === id) { disarmClose(); closeTerminal(id); return; }
      disarmClose();
      closeArmTid = id;
      if (btn) {
        btn.dataset.title0 = btn.title;
        btn.classList.add('is-armed');
        btn.textContent = 'Sure?';
        btn.title = 'Click again to close';
      }
      closeArmTimer = setTimeout(disarmClose, CLOSE_ARM_MS);
    }

    // Discard an un-launched placeholder cell.
    function closePendingCell(localId) {
      pendingCells = pendingCells.filter(x => x !== localId);
      persistWbState();
      renderTermGrid();
    }

    // Add another un-launched terminal cell for this project.
    function addTerminalCell() {
      if (!currentProject) { toast('Select a project first', 'error'); return; }
      if (currentTab !== 'workbench') { switchTab('workbench'); }
      syncWbStateProject();
      pendingCells.push(genLocalId());
      persistWbState();
      renderTermGrid();
    }

    // Remove a project reference (files on disk are kept). Stops + deletes its
    // services and closes its terminal server-side.
    // Asked first by the project menu's Remove project… (shl-proj-remove, then shl-proj-remove-yes).
    async function removeProject(alias, name) {
      try {
        const res = await apiFetch('/api/projects/' + encodeURIComponent(alias), { method: 'DELETE' });
        const data = await res.json();
        if (!data.ok) { toast('Failed to remove project: ' + (data.error || 'Unknown error'), 'error'); return; }
        terminals = terminals.filter(t => t.project !== alias);
        if (currentProject && lc(curBase()) === lc(alias)) {
          currentProject = null;
          paintProjectIcon();
          focusedTermId = null;
          syncTabScope();
          renderTermGrid();
        }
        await loadProjects();
        toast('Removed "' + (name || alias) + '"' + (data.servicesRemoved ? ' and ' + data.servicesRemoved + ' service(s)' : ''), 'success');
      } catch (err) {
        toast('Failed to remove project: ' + err.message, 'error');
      }
    }

    // ─── Terminal grid (multiple Claude terminals per project) ───
    // The output on --bg0, as Android's (F170): the canvas, the viewport under it and the panel's body are one colour.
    // Read from the page's own token, not copied (F241); the stylesheet is in place before this script runs.
    const TERM_BG = getComputedStyle(document.documentElement).getPropertyValue('--bg0').trim();
    const TERM_THEME = {
      background: TERM_BG, foreground: '#e8e8f0', cursor: '#6366f1', cursorAccent: TERM_BG,
      selectionBackground: 'rgba(99, 102, 241, 0.3)',
      black: '#1a1a28', brightBlack: '#5a5a78', red: '#ef4444', brightRed: '#f87171',
      green: '#10b981', brightGreen: '#34d399', yellow: '#f59e0b', brightYellow: '#fbbf24',
      blue: '#6366f1', brightBlue: '#818cf8', magenta: '#a855f7', brightMagenta: '#c084fc',
      cyan: '#06b6d4', brightCyan: '#22d3ee', white: '#e8e8f0', brightWhite: '#ffffff',
    };
    const TERM_FONT_FAMILY = '"Cascadia Code", "Fira Code", "JetBrains Mono", "Consolas", monospace';

    function genLocalId() { let s = 'p'; for (let i = 0; i < 12; i++) s += Math.floor(Math.random() * 16).toString(16); return s; }
    // ─── Shell helpers: icons in the static markup, menus that are sheets on the phone ───
    // The shell's static markup names its icons (an i element with data-ic); they are drawn once from the one set.
    function shlPaintIcons(root) {
      (root || document).querySelectorAll('i[data-ic]').forEach((n) => {
        const html = ic(n.getAttribute('data-ic'));
        if (html) n.outerHTML = html; else n.remove();
      });
    }
    // A bottom sheet of the shell's, made once and kept on <body> (CrundiDS.openSheet moves it there anyway).
    function shlSheet(id, title) {
      let el = document.getElementById(id);
      if (!el) {
        el = document.createElement('div');
        el.id = id;
        el.className = 'ds ds-sheet shl-sheet';
        el.setAttribute('role', 'dialog');
        el.setAttribute('aria-modal', 'true');
        el.hidden = true;
        el.innerHTML = '<div class="ds-sheet__grab"></div><div class="ds-sheet__title"></div><div class="shl-sheet__body"></div>';
        document.body.appendChild(el);
      }
      const t = el.querySelector('.ds-sheet__title');
      if (t && t.textContent !== (title || '')) t.textContent = title || '';
      if (t) t.hidden = !title;
      el.setAttribute('aria-label', title || '');
      return el;
    }
    function shlAttrs(data) {
      let h = '';
      for (const k in (data || {})) {
        if (data[k] === undefined || data[k] === null || data[k] === false) continue;
        h += ' data-' + k + '="' + escHtml(String(data[k])) + '"';
      }
      return h;
    }
    // One row model for a menu (desktop) and a sheet (phone): the same rows, in the same order, either way.
    //   { icon | iconHtml, title, desc, value | valueHtml, mono (the value is a figure), act, data: {..}, danger, unavailable, reason,
    //     check: true|false (a switch), radio: true|false (picked; tick: its icon is the tick column), monoTitle (a figure: 200k), tip, keep (the sheet stays open) }
    //   { sep: true }   { group: 'This server' }   { info: 'a line of text' }
    function shlRowHtml(r, sheet) {
      if (r.sep) return sheet ? '<div class="ds-sheet__sep" role="separator"></div>' : '<div class="ds-menu__sep" role="separator"></div>';
      if (r.group) return '<div class="' + (sheet ? 'ds-sheet__grp' : 'shl-menu__grp') + '">' + escHtml(r.group) + '</div>';
      if (r.info) return '<div class="' + (sheet ? 'ds-sheet__info' : 'ds-menu__desc') + '">' + escHtml(r.info) + '</div>';
      const data = Object.assign({}, r.data || {});
      if (r.act) data.action = r.act;
      if (r.keep) data.keep = '1';
      // stay: a menu's row that opens or closes rows of the same menu (a group), so the menu stays open.
      if (r.stay) data.stay = '1';
      const icon = r.iconHtml || (r.icon ? ic(r.icon) : '');
      const sw = r.check !== undefined ? '<span class="ds-switch" aria-hidden="true"><span class="ds-switch__knob"></span></span>' : '';
      const off = r.unavailable ? ' aria-disabled="true"' : '';
      const tip = r.tip ? ' title="' + escHtml(r.tip) + '"' : '';
      // descHtml: a second line with a figure in mono ("$0.4210 so far"), escaped by the caller.
      const descH = r.unavailable && r.reason ? escHtml(r.reason) : r.descHtml ? r.descHtml : r.desc ? escHtml(r.desc) : '';
      if (sheet) {
        const role = r.check !== undefined ? ' role="switch" aria-checked="' + (r.check ? 'true' : 'false') + '"' : r.radio !== undefined ? ' aria-current="' + (r.radio ? 'true' : 'false') + '"' : '';
        return '<button type="button" class="ds-sheet__row shl-row' + (r.danger ? ' ds-sheet__row--danger' : '') + (r.radio ? ' is-on' : '') + (r.unavailable ? ' is-unavailable' : '') + '"' + role + off + tip + shlAttrs(data) + '>'
          + icon + '<span class="shl-row__t"><span class="shl-row__title' + (r.monoTitle ? ' ds-mono' : '') + '">' + escHtml(r.title || '') + '</span>' + (descH ? '<span class="shl-row__desc">' + descH + '</span>' : '') + '</span>'
          + (r.valueHtml || (r.value !== undefined && r.value !== '' ? '<span class="ds-sheet__value' + (r.mono ? ' ds-mono' : '') + '">' + escHtml(String(r.value)) + '</span>' : ''))
          + (r.radio && !r.tick ? '<span class="ds-sheet__value">' + ic('check') + '</span>' : '') + sw + (r.sub ? '<span class="ds-sheet__value">' + ic('chevron-right') + '</span>' : '') + '</button>';
      }
      const role = r.check !== undefined ? 'menuitemcheckbox' : r.radio !== undefined ? 'menuitemradio' : 'menuitem';
      const checked = r.check !== undefined ? ' aria-checked="' + (r.check ? 'true' : 'false') + '"' : r.radio !== undefined ? ' aria-checked="' + (r.radio ? 'true' : 'false') + '"' : '';
      // sub: the row opens a submenu beside the menu (crundi-ds keeps the menu open for it), a chevron at its end.
      const sub = r.sub ? ' aria-haspopup="menu" aria-expanded="false"' : r.expanded !== undefined ? ' aria-expanded="' + (r.expanded ? 'true' : 'false') + '"' : '';
      return '<button type="button" class="ds-mi' + (r.check !== undefined ? ' ds-mi--switch' : '') + (r.danger ? ' ds-mi--danger' : '') + '" role="' + role + '"' + checked + off + sub + tip + shlAttrs(data) + '>'
        + icon + '<span class="ds-mi__body"><span class="ds-mi__title' + (r.monoTitle ? ' ds-mono' : '') + '">' + escHtml(r.title || '') + '</span>' + (descH ? '<span class="ds-mi__desc">' + descH + '</span>' : '') + '</span>'
        + (r.valueHtml || (r.value !== undefined && r.value !== '' ? '<span class="ds-mi__value' + (r.mono ? ' ds-mono' : '') + '">' + escHtml(String(r.value)) + '</span>' : '')) + sw + (r.sub ? '<span class="ds-mi__value">' + ic('chevron-right') + '</span>' : '') + '</button>';
    }
    // Opens the rows as a menu under the trigger (desktop) or as a sheet (phone; or o.sheet). A second press of
    // the trigger closes the menu. The element is kept by id and redrawn each time.
    // A menu's trigger as it is drawn now: the same item of the rail, when the rail was drawn again under the menu.
    function shlLiveTrigger(t) {
      if (!t || t.isConnected) return t;
      const k = focusSig(t), list = $('#project-list');
      return (k && list && [...list.querySelectorAll(t.tagName)].find(n => focusSig(n) === k)) || t;
    }
    function shlOpenRows(trigger, id, o) {
      const sheet = !!(o.sheet || isPhone());
      if (id !== 'shl-remove-ask') shlOpenRows.lastTrigger = trigger;
      const want = sheet ? 'sheet' : 'menu';
      let el = document.getElementById(id);
      // refresh: the same layer drawn again in place, open as it is (a row that changed, F289).
      if (o.refresh) { if (!el || el.hidden || el.dataset.shlAs !== want) return el; }
      else if (el && !sheet && !el.hidden && el.classList.contains('is-open')) { CrundiDS.closeMenu(); return el; }
      if (el && el.dataset.shlAs !== want) { el.remove(); el = null; }
      if (!el) {
        el = document.createElement('div');
        el.id = id;
        el.dataset.shlAs = want;
        el.hidden = true;
        el.className = sheet ? 'ds ds-sheet shl-sheet' : 'ds ds-menu shl-menu';
        document.body.appendChild(el);
      }
      // A popover of information only (the connection) is a dialog, not a menu.
      el.setAttribute('role', sheet || o.role === 'dialog' ? 'dialog' : 'menu');
      if (sheet) el.setAttribute('aria-modal', 'true'); else el.removeAttribute('aria-modal');
      if (o.cls) el.classList.add(o.cls);
      el.setAttribute('aria-label', o.label || o.title || '');
      // titleHtml: a title with a part marked to be the one that truncates (escaped by the caller).
      const tHtml = o.titleHtml || escHtml(o.title || ''), tCls = o.titleHtml ? ' shl-title--cut' : '';
      const head = sheet
        ? '<div class="ds-sheet__grab"></div>' + (o.title ? '<div class="ds-sheet__title' + tCls + '">' + tHtml + '</div>' : '') + (o.desc ? '<div class="ds-sheet__info">' + escHtml(o.desc) + '</div>' : '')
        : (o.title ? '<div class="ds-menu__title' + tCls + '">' + tHtml + '</div>' : '') + (o.desc ? '<div class="ds-menu__desc">' + escHtml(o.desc) + '</div>' : '');
      // What had focus, by all its data (Move left and right share an action, folded tools differ only in their
      // index, F308), so a redraw in place keeps it on the same row.
      const rowKey = (n) => JSON.stringify(Object.keys(n.dataset).sort().map((k) => [k, n.dataset[k]]));
      const had = o.refresh && el.contains(document.activeElement) && document.activeElement !== el ? document.activeElement : null;
      const hadKey = had ? rowKey(had) : '';
      el.innerHTML = head + (o.rows || []).map((r) => shlRowHtml(r, sheet)).join('');
      // How to draw it again when what it shows changes while it is open (shlCapsRefresh).
      // stay: rows opened or closed in it, so it keeps its place. The rail may have been drawn again since it opened,
      // its trigger with it: the one there now is what it hangs on (owner, 31 Dec: it jumped to the page's corner).
      el.__shlRebuild = o.rebuild ? (stay) => shlOpenRows(shlLiveTrigger(trigger), id, Object.assign(o.rebuild(), { refresh: true, rebuild: o.rebuild, stay: stay === true })) : null;
      if (o.refresh) {
        // A menu that grew or shrank (a row came or went) is placed again by openMenu's own rule (F309).
        if (!sheet) CrundiDS.placeMenu(trigger, el, { align: o.align || 'start', beside: o.side === 'right' && trigger ? (trigger.closest('.shl-rail') || true) : false, stay: o.stay });
        if (had) { const again = [...el.querySelectorAll('[data-action]')].find((n) => rowKey(n) === hadKey); if (again) again.focus(); else el.focus(); }
        return el;
      }
      // A sheet gives focus back to where focus was when it opened. A tap does not always focus its trigger
      // (iOS Safari), and focus then sat in another panel (a terminal's input), which, focused again on close,
      // switched the phone to that panel. So the trigger takes focus first.
      if (sheet && trigger && trigger.focus && document.activeElement !== trigger && trigger.offsetParent !== null) { try { trigger.focus({ preventScroll: true }); } catch { /* not focusable */ } }
      if (sheet) CrundiDS.openSheet(el);
      // Beside its source, not over it (F167, F274): a rail item's menu opens past the rail itself (its 56, or the
      // 240 list), 8 clear of it, its top on the item's: openMenu's beside, measured from the rail.
      else CrundiDS.openMenu(trigger, el, { align: o.align || 'start', beside: o.side === 'right' && trigger ? (trigger.closest('.shl-rail') || true) : false });
      el.querySelectorAll('.shl-title__cut').forEach(shlFitCut);
      return el;
    }
    // A title's part that is cut to fit ('Remove <name>?'): cut by its letters, once, when it is shown, so its
    // ellipsis ends the name and the '?' comes right after it. text-overflow left up to a letter's width of space
    // between them (F285). The whole name stays in the element's title.
    function shlFitCut(span) {
      const full = span.dataset.full || span.textContent;
      span.dataset.full = full;
      span.textContent = full;
      if (span.scrollWidth <= span.clientWidth + 0.5) { span.removeAttribute('title'); return; }
      span.title = full;
      // The room is what the full name was given; a shorter text would shrink the span with it.
      const room = span.clientWidth;
      let lo = 0, hi = full.length;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        span.textContent = full.slice(0, mid).trimEnd() + '\u2026';
        if (span.scrollWidth <= room + 0.5) lo = mid; else hi = mid - 1;
      }
      span.textContent = full.slice(0, lo).trimEnd() + '\u2026';
    }


    // The workbench's: a worktree's own chats and terminals; a project's own, and its worktrees' chats (next-4.md E).
    function liveTermsForProject() {
      if (!currentProject) return [];
      return terminals.filter(wtInView).sort((a, b) => (a.order || 0) - (b.order || 0));
    }

    // Reconcile the grid DOM against the desired set of cells (live terminals +
    // un-launched placeholders). Existing xterm views are preserved; cells are
    // re-appended in order (moving a cell within its parent doesn't disturb the
    // embedded terminal).
    // ─── Layout motion ───
    // A change of layout used to be an instant swap: panes jumped to their new
    // places. Two cases, two treatments.
    //
    // Sizes only (double-click a header or a divider): nothing moves in the
    // DOM at all. The splits get their new shares and CSS eases between them.
    // No pane is re-parented, so no terminal refits twice and no frame reloads.
    //
    // Structure (a pane closed, added or moved): the DOM does have to be
    // rebuilt, so each surviving pane is animated from where it was to where
    // it is now (first-last-invert-play), and a new one fades in.
    const LAYOUT_MS = 220;
    // Always on, whatever the system's "reduce motion" setting says. That
    // setting is one switch for the whole machine; the owner turned off the
    // operating system's effects and still wants panes here to glide, and asked
    // for no switch of Crundi's own. Only held back while a divider is being
    // dragged, where easing would lag behind the pointer.
    function motionOk() { return !document.body.classList.contains('mosaic-resizing'); }
    /** Apply the tree's sizes to the splits already on screen. False if they do not match. */
    function mosaicResizeInPlace() {
      const grid = document.getElementById('term-grid');
      const tree = currentMosaic();
      if (!grid || !tree || !grid.classList.contains('mosaic')) return false;
      const jobs = [];
      const walk = (node) => {
        if (node.t !== 'split') return true;
        const dom = grid.querySelector('.mosaic-split[data-split-id="' + node._id + '"]');
        if (!dom) return false;
        const kids = [...dom.children].filter(c => !c.classList.contains('mosaic-gutter'));
        if (kids.length !== node.kids.length) return false;
        for (let i = 0; i < kids.length; i++) {
          const kid = node.kids[i];
          const fx = pinsOn() ? mosaicFixed(kid) : null;
          const px = fx ? (node.dir === 'row' ? fx.w : fx.h) : null;
          const size = (node.sizes && node.sizes[i] != null) ? node.sizes[i] : (100 / node.kids.length);
          jobs.push([kids[i], px ? '0 0 ' + px + 'px' : size + ' 1 0']);
          if (!walk(kid)) return false;
        }
        return true;
      };
      if (!walk(tree)) return false;
      const animate = motionOk();
      if (animate) grid.classList.add('mosaic-easing');
      for (const [el, flex] of jobs) el.style.flex = flex;
      clearTimeout(grid._easeTimer);
      grid._easeTimer = setTimeout(() => { grid.classList.remove('mosaic-easing'); fitAllTerms(); }, animate ? LAYOUT_MS + 40 : 0);
      return true;
    }
    /** Where every pane is right now, by key. */
    function captureCellRects() {
      const out = new Map();
      const grid = document.getElementById('term-grid');
      if (!grid || currentTab !== 'workbench' || !motionOk()) return out;
      grid.querySelectorAll('.term-cell[data-cellkey]').forEach(c => {
        const r = c.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) out.set(c.dataset.cellkey, r);
      });
      return out;
    }
    /** Animate each pane from where it was (before) to where the rebuild put it. */
    function playCellMotion(before) {
      if (!before || !before.size || !motionOk()) return;
      const grid = document.getElementById('term-grid');
      if (!grid) return;
      grid.querySelectorAll('.term-cell[data-cellkey]').forEach(c => {
        if (!c.animate) return;
        const now = c.getBoundingClientRect();
        if (now.width < 1 || now.height < 1) return;
        const was = before.get(c.dataset.cellkey);
        if (!was) {
          // New to the layout: arrive, rather than appear.
          c.animate([{ opacity: 0, transform: 'scale(0.985)' }, { opacity: 1, transform: 'none' }], { duration: LAYOUT_MS, easing: 'ease-out' });
          return;
        }
        const dx = was.left - now.left, dy = was.top - now.top;
        const sx = was.width / now.width, sy = was.height / now.height;
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) return;
        c.animate(
          [{ transformOrigin: '0 0', transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + sx + ',' + sy + ')' }, { transformOrigin: '0 0', transform: 'none' }],
          { duration: LAYOUT_MS, easing: 'cubic-bezier(.2,.7,.2,1)' });
      });
    }

    function renderTermGrid() {
      // A re-render replaces the armed button, so the visual warning would
      // vanish while the timer still ran — the next click would close with no
      // confirmation at all. Drop the arm with the DOM that showed it.
      disarmClose();
      const grid = $('#term-grid'); const ph = $('#terminal-placeholder');
      const addBtn = $('#tab-add-term');
      if (!grid) return;
      if (!currentProject) {
        grid.style.display = 'none';
        // The empty workbench (3.12), in the system's look; the phone has its bottom bar under it.
        if (ph) {
          ph.style.display = '';
          if (!ph.firstChild) ph.innerHTML = '<div class="shl-empty__ic">' + ic('terminal') + '</div>'
            + '<div class="shl-empty__t">Select a project to open the workbench</div>'
            + '<div class="shl-empty__s">Or add a new project</div>'
            + '<button type="button" class="ds-btn" data-action="add-project">' + ic('plus') + 'Add project</button>';
        }
        if (addBtn) addBtn.style.display = 'none';
        shlStripSync();
        return;
      }
      if (ph) ph.style.display = 'none';
      grid.style.display = '';
      if (addBtn) addBtn.style.display = '';

      syncWbStateProject();
      applyWidgetPickSwaps();
      // Where the panes are before anything moves (see playCellMotion).
      const cellsBefore = captureCellRects();
      // Re-parenting cells below (replaceChildren / arrangeMosaic) blurs whatever
      // descendant had focus — so a state push that rebuilds the grid would steal
      // the cursor out of the terminal you're typing in. Remember the focused
      // terminal now and restore it after the cells are re-attached.
      const _ae = document.activeElement;
      const _focusedCell = _ae && _ae.closest ? _ae.closest('.term-cell[data-tid]') : null;
      const refocusTid = _focusedCell ? _focusedCell.dataset.tid : null;
      // A chat's composer (or any field in a cell) is not a terminal: remember the
      // element itself, so typing in a chat survives a rebuild too (one runs
      // whenever any chat opens, closes or changes, in any project).
      const refocusEl = _ae && _ae !== document.body ? _ae : null;
      const live = liveTermsForProject();
      // "Terminal by default opens in one column": seed a single placeholder when
      // a project has no cells of any kind yet.
      if (!live.length && !pendingCells.length && !wbCells.length) pendingCells = [genLocalId()];

      // Unordered set of every cell the grid should contain. A live cell is
      // either a PTY terminal or a Claude chat session — same key namespace, so
      // stored ordering/mosaic layouts survive either kind.
      const items = [
        ...live.map(t => ({ key: 'live:' + t.id, type: t.kind === 'parked' ? 'parked' : t.kind === 'ui' ? 'chat' : 'live', t })),
        ...pendingCells.map(lid => ({ key: 'pend:' + lid, type: 'pending', localId: lid })),
        ...wbCells.map(c => ({ key: 'panel:' + c.id, type: 'panel', cell: c })),
        // Panels Claude placed in the workbench. Which ones exist is the
        // server's knowledge, not this browser's, so they are not in wbCells.
        ...widgetCellIds().map(id => ({ key: 'widget:' + id, type: 'widget', wid: id })),
      ];
      placeNewWidgetCells(items);
      // Apply the unified display order (wbOrder); new cells append in natural order.
      const byKey = new Map(items.map(d => [d.key, d]));
      const ordered = [];
      for (const k of wbOrder) if (byKey.has(k)) { ordered.push(byKey.get(k)); byKey.delete(k); }
      for (const d of items) if (byKey.has(d.key)) ordered.push(d);
      // A widget's pane the layout knows and whose list has not arrived yet keeps its place in the order.
      wbLateKeys = wbLateOf(currentMosaic(), wbOrder, items);
      const keysNow = ordered.map(d => d.key);
      wbOrder = wbLateKeys.size ? wbOrder.filter(k => wbLateKeys.has(k) || keysNow.includes(k)).concat(keysNow.filter(k => !wbOrder.includes(k))) : keysNow;
      const desired = ordered;
      wbLastKeys = desired.map(d => d.key);
      persistWbState(); // capture latest panels/order/placeholders for this project

      // Reconcile the set of cell elements (search the WHOLE grid, since in mosaic
      // mode cells live nested inside leaves — not just top-level children).
      const wanted = new Set(desired.map(d => d.key));
      grid.querySelectorAll('[data-cellkey]').forEach(ch => { const k = ch.dataset.cellkey; if (k && !wanted.has(k)) destroyCell(ch); });
      const elByKey = {};
      const newLive = [];
      for (const d of desired) {
        let el = grid.querySelector('[data-cellkey="' + d.key + '"]');
        // Parked <-> running keeps the key (so the layout slot holds) but is a
        // different cell inside: rebuild it in place.
        if (el && (el.dataset.ctype === 'parked') !== (d.type === 'parked')) { destroyCell(el); el = null; }
        if (!el) { el = buildCellEl(d); if (d.type === 'live' || d.type === 'chat' || d.type === 'parked') newLive.push([d, el]); }
        else if (d.type === 'live' || d.type === 'chat') updateCellHead(el, d.t);
        else if (d.type === 'parked') parkedDraw(el, d.t);
        elByKey[d.key] = el;
      }

      // Arrange: mosaic on desktop (always); on mobile only when the user opts in
      // via the bottom-tools toggle (otherwise the classic flat vertical stack).
      if (mosaicActive()) {
        grid.classList.add('mosaic');
        grid.classList.toggle('mobile', isPhone()); // mobile = fixed full-width snap columns, only rows resize
        // One at a time on the phone: its panels have no header row, the shown chip carries their tools (shell.css).
        grid.classList.toggle('shl-one', isPhone());
        arrangeMosaic(grid, desired, elByKey);
      } else {
        // All stacked keeps every panel's header (owner, 17 Dec).
        grid.classList.remove('mosaic', 'mobile', 'shl-one');
        // replaceChildren moves the cells in order and drops any leftover mosaic
        // skeleton from a previous desktop render.
        grid.replaceChildren(...desired.map(d => elByKey[d.key]));
      }

      // Mount xterm / the chat view for newly built live cells AFTER they're
      // attached to the DOM (both measure their container on mount).
      mountNotesCells();
      mountWidgetCells();
      for (const [d, el] of newLive) {
        if (d.type === 'chat') mountChat(d.t, el);
        else if (d.type === 'parked') mountParked(d.t, el);
        else mountXterm(d.t, el);
      }

      // Restore the cursor to the terminal the user was typing in, if it survived
      // the rebuild — the re-parent above blurred it.
      if (refocusEl && refocusEl.isConnected && document.activeElement !== refocusEl) {
        wbByPage(() => refocusEl.focus({ preventScroll: true }));
      } else if (refocusTid && document.activeElement !== refocusEl && live.some(t => t.id === refocusTid)) {
        const v = termViews.get(refocusTid);
        if (v && v.term) wbByPage(() => v.term.focus());
      }

      if (wbFocusFell || !focusedTermId || !live.some(t => t.id === focusedTermId)) {
        const kept = wbPlace().focus;
        if (kept && live.some(t => t.id === kept)) { focusedTermId = kept; wbFocusFell = false; }
        else { if (!live.some(t => t.id === focusedTermId)) focusedTermId = live[0] ? live[0].id : null; wbFocusFell = !!kept; }
      }
      updateFocusStyles();
      embedWbPanels();
      syncWidgetDocks();
      // The shown panel's column and the grid's scroll are in place before the motion is measured: a new row of
      // columns starts at its first one, and every panel would glide in from there.
      wbPlaceRestore(grid);
      shlStripSync();
      // The re-parent above also reset scrollTop on every scrollable descendant,
      // which would drop each chat back to the top of its transcript (a parked one to its first lines).
      // Only now: a narrow desktop has just dropped the columns that do not fit, and a chat put back before that, in
      // a column of another width, ends up lines away.
      for (const [, c] of chatViews) { try { c.restoreScroll(); } catch { /* ignore */ } }
      for (const [, pv] of parkedViews) { if (pv.restore) pv.restore(); }
      playCellMotion(cellsBefore);
      setTimeout(fitAllTerms, 30);
      // Once more when the motion has finished: a terminal fitted mid-flight
      // was measured while scaled.
      if (cellsBefore.size) setTimeout(fitAllTerms, LAYOUT_MS + 60);
    }
    let wbLastKeys = [];
    function currentDesiredKeys() { return wbLastKeys.slice(); }

    // Build the mosaic DOM from the (synced) tree and relocate each cell element
    // into its leaf. Empty leaves render as drop targets. Cells are MOVED (not
    // rebuilt), so running terminals survive.
    function arrangeMosaic(grid, desired, elByKey) {
      const tree = mosaicSync(desired.map(d => d.key));
      const leafMap = [];
      const skeleton = buildMosaicDom(tree, leafMap);
      for (const { node, dom } of leafMap) {
        if (node.key && elByKey[node.key]) {
          const cell = elByKey[node.key];
          cell.classList.toggle('pinned', !!node.pin);
          const pb = cell.querySelector('.pane-pin');
          if (pb) pb.title = node.pin ? 'Unpin (size and position are locked)' : 'Pin size and position';
          shlPinState(cell, !!node.pin);
          dom.appendChild(cell);
          // A header in the new look has Split in its "…"; the hovering split buttons stay for the old ones only.
          if (!cell.querySelector(':scope > .term-head.ds-ph')) dom.insertAdjacentHTML('beforeend', leafCtrlsHtml(node._id));
        } else {
          dom.innerHTML = emptyLeafHtml(node._id);
        }
      }
      grid.replaceChildren(skeleton); // old skeleton dropped; cells already moved into new one
    }
    function buildMosaicDom(node, leafMap) {
      if (node.t === 'leaf') {
        const d = document.createElement('div');
        d.className = 'mosaic-leaf'; d.dataset.leafId = node._id;
        leafMap.push({ node, dom: d });
        return d;
      }
      const s = document.createElement('div');
      s.className = 'mosaic-split ' + node.dir; s.dataset.splitId = node._id;
      node.kids.forEach((kid, i) => {
        if (i > 0) {
          const g = document.createElement('div');
          g.className = 'mosaic-gutter'; g.dataset.splitId = node._id; g.dataset.gutter = i;
          s.appendChild(g);
        }
        const kEl = buildMosaicDom(kid, leafMap);
        const size = (node.sizes && node.sizes[i] != null) ? node.sizes[i] : (100 / node.kids.length);
        // A pinned pane (or a split that holds one) takes its pixel size along
        // this split's axis instead of a share, so nothing else moves it.
        const fx = pinsOn() ? mosaicFixed(kid) : null;
        const px = fx ? (node.dir === 'row' ? fx.w : fx.h) : null;
        kEl.style.flex = px ? '0 0 ' + px + 'px' : size + ' 1 0';
        s.appendChild(kEl);
      });
      // Lock the dividers that touch a fixed-size neighbour.
      if (pinsOn()) {
        const fixedAt = node.kids.map(k => { const f = mosaicFixed(k); return !!(node.dir === 'row' ? f.w : f.h); });
        s.querySelectorAll(':scope > .mosaic-gutter').forEach(g => {
          const gi = parseInt(g.dataset.gutter, 10);
          if (fixedAt[gi - 1] || fixedAt[gi]) { g.classList.add('locked'); g.title = 'A pinned pane is next to this divider'; }
        });
      }
      return s;
    }
    // Pins only mean anything in the desktop mosaic; the phone layout is full-width columns.
    function pinsOn() { return !isPhone(); }
    // Fixed pixel size of a mosaic node, per axis, or null where it flexes.
    // A pinned leaf fixes both. A split is fixed along its own axis only when
    // every child is, and across it by its widest/tallest fixed child.
    function mosaicFixed(node) {
      if (node.t === 'leaf') return node.pin ? { w: node.pin.w, h: node.pin.h } : { w: null, h: null };
      const fs = node.kids.map(mosaicFixed);
      const gut = 7 * (node.kids.length - 1);
      const along = node.dir === 'row' ? 'w' : 'h', across = node.dir === 'row' ? 'h' : 'w';
      const out = { w: null, h: null };
      if (fs.every(f => f[along])) out[along] = fs.reduce((a, f) => a + f[along], 0) + gut;
      const xs = fs.map(f => f[across]).filter(Boolean);
      if (xs.length) out[across] = Math.max(...xs);
      return out;
    }
    function mosaicHasPin(node) { return mosaicLeaves(node).some(l => !!l.pin); }
    // Toggle the pin on the pane the button sits in, capturing its size now.
    // On a desktop it pins the size the pane has now. On the phone (the panel sheet's Pin row) it holds the
    // pane's place: it cannot be moved or swapped, and its size stays whatever a desktop set.
    function togglePanePin(btn) {
      const cell = btn.closest('.term-cell'); const tree = currentMosaic();
      if (!cell || !tree) return;
      const leaf = mosaicLeaves(tree).find(l => l.key === cell.dataset.cellkey);
      if (!leaf) return;
      if (leaf.pin) delete leaf.pin;
      else if (mosaicDesktop()) {
        const r = (btn.closest('.mosaic-leaf') || cell).getBoundingClientRect();
        leaf.pin = { w: Math.round(r.width), h: Math.round(r.height) };
      } else leaf.pin = { w: null, h: null };
      setMosaic(tree);
      renderTermGrid();
      cell.classList.toggle('pinned', !!leaf.pin);
      shlPinState(cell, !!leaf.pin);
      setTimeout(fitAllTerms, 0);
    }
    // Plus-menu "Fit to screen": even out every split's free panes so the
    // whole workbench sits inside the window. Pinned panes keep their size;
    // if the panes' minimum widths still do not fit, the row scrolls and we
    // say so.
    function mosaicFitToScreen() {
      const tree = currentMosaic(); if (!tree) return;
      (function even(n) {
        if (n.t !== 'split') return;
        n.sizes = n.kids.map(() => 100 / n.kids.length);
        n.kids.forEach(even);
      })(tree);
      setMosaic(tree);
      renderTermGrid();
      const grid = document.getElementById('term-grid');
      if (grid) grid.scrollLeft = 0;
      setTimeout(() => {
        fitAllTerms();
       
        const g = document.getElementById('term-grid');
        // On the phone the columns scroll sideways by design: nothing to warn about there.
        if (g && !isPhone() && g.scrollWidth > g.clientWidth + 2) {
          toast(mosaicHasPin(tree) ? 'Does not fit: the pinned panes plus the others at their minimum width are wider than the window'
            : 'Does not fit: too many panes side by side for this window, even at their minimum width', 'error');
        }
      }, 60);
    }
    function leafCtrlsHtml(id) {
      const sr = '<svg class="lay-ic" viewBox="0 0 24 18" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="1" y="1" width="22" height="16" rx="1.5"/><line x1="12" y1="1" x2="12" y2="17"/></svg>';
      const sd = '<svg class="lay-ic" viewBox="0 0 24 18" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="1" y="1" width="22" height="16" rx="1.5"/><line x1="1" y1="9" x2="23" y2="9"/></svg>';
      return '<div class="leaf-ctrls">'
        + '<button data-action="leaf-split" data-leaf="' + id + '|row" title="Split right">' + sr + '</button>'
        + '<button data-action="leaf-split" data-leaf="' + id + '|col" title="Split down">' + sd + '</button>'
        + '</div>';
    }
    function emptyLeafHtml(id) {
      // Dragging an existing panel in was the only way to fill a leaf, which
      // meant you had to already have one open. Offer the launchable kinds
      // here too; a new panel lands in the empty leaf on its own. Kinds already
      // in the workbench are omitted, since addWbPanel refuses duplicates.
      const open = new Set(wbCells.map(c => c.kind));
      const chip = (kind, icon, label, tip) =>
        '<button type="button" class="ds-btn ds-btn--sm me-chip" data-action="wb-add" data-kind="' + kind + '" title="' + (tip || 'Add ' + label) + '">'
        + ic(icon) + '<span>' + label + '</span></button>';
      const chips = Object.keys(WB_KIND_META).filter(k => (!open.has(k) || k === 'notes') && !wbHidden(k))
        .map(k => chip(k, WB_KIND_META[k].icon, WB_KIND_META[k].label)).join('');
      return '<div class="ds mosaic-empty" data-leaf-drop="' + id + '">'
        + '<div class="me-msg">Drop a panel here or launch a new one</div>'
        + '<div class="me-chips">' + chip('terminal', 'terminal', 'Terminal') + chips + (widgetsOn() ? chip('widget', 'grid', 'Widget', 'Add a widget') : '') + '</div>'
        + '<div class="me-acts">'
        + '<button type="button" class="ds-btn ds-btn--sm ds-btn--ghost" data-action="leaf-split" data-leaf="' + id + '|row" title="Split right">' + ic('split-right') + 'Split right</button>'
        + '<button type="button" class="ds-btn ds-btn--sm ds-btn--ghost" data-action="leaf-split" data-leaf="' + id + '|col" title="Split down">' + ic('split-down') + 'Split down</button>'
        + '<button type="button" class="ds-btn ds-btn--sm ds-btn--ghost" data-action="leaf-remove" data-leaf="' + id + '" title="Remove pane">' + ic('x') + 'Remove pane</button>'
        + '</div></div>';
    }

    function buildCellEl(d) {
      const el = document.createElement('div');
      // The frame is the design system's panel (ds-pn); its header becomes ds-ph once it is built by panelHeadHtml.
      el.className = 'term-cell ds-pn shl-panel' + (paneFull.key && d.key === paneFull.key ? ' pane-full ds-pn--full' : '');   // a redraw keeps it full
      el.dataset.cellkey = d.key;
      el.dataset.ctype = d.type;
      const head = document.createElement('div'); head.className = 'term-head';
      const body = document.createElement('div'); body.className = 'term-body';
      if (d.type === 'pending') {
        el.dataset.lid = d.localId;
        head.innerHTML = panelHeadHtml({ icon: 'plus', title: 'New panel', more: shlPaneMore(), pin: true, full: true,
          close: { act: 'term-close-pending', data: { lid: d.localId }, label: 'Remove' } });
        // The launcher (Q24): today's layout and words, in the shared button's look, and nothing moving on its own.
        body.innerHTML = '<div class="ds term-launch shl-launch">'
          + '<div class="shl-launch__ic">' + ic('terminal') + '</div>'
          // Runs on: this server, or a PC that takes chats (filled in by
          // fillRunsOn; hidden when there is none). At the very top: it is the
          // first choice, and applies to Empty shell, UI mode and Terminal alike.
          + '<div class="tl-where" data-lid="' + d.localId + '" hidden></div>'
          + '<button class="ds-btn btn-shell" data-action="launch-terminal" data-mode="shell" data-lid="' + d.localId + '">Empty shell</button>'
          + '<div class="term-agent-group">'
          + '<div class="term-agent-label">Claude</div>'
          // One button per mode (3.12): Chat (Claude in the chat panel) and Terminal (Claude in a terminal).
          + '<div class="tl-row">'
          + '<button class="ds-btn ds-btn--primary btn-chat tl-main' + lastCls('chat') + '" data-action="launch-terminal" data-mode="chat" data-lid="' + d.localId + '">'
          + ic('message-square') + '<span class="tl-txt">Chat</span></button>'
          + '<button class="ds-btn btn-normal tl-main' + lastCls('normal') + '" data-action="launch-terminal" data-mode="normal" data-lid="' + d.localId + '">'
          + ic('terminal') + '<span class="tl-txt">Terminal</span></button>'
          + '</div>'
          // The mode a new one starts in (Settings › Chats), filled in by fillStarts; hidden on a server without it.
          + '<div class="tl-starts" hidden></div>'
          + '</div>'
          + '</div>';
        markLastUsed(body);
        fillRunsOn(body);
        fillStarts(body);
      } else if (d.type === 'parked') {
        el.dataset.tid = d.t.id;
        el.classList.add('parked-cell');
        if (d.t.paneKind === 'ui') el.dataset.chat = '1';
        head.innerHTML = headHtmlParked(d.t);
        // The parked card (phase 4, redesign-4.md 3.1): the transcript above at 45% with its fade, the card in the
        // composer's place. A pane parked again starts clean: a resume of its last time is over.
        parkedBusy.delete(d.t.id);
        body.classList.add('ds-pk-host');
        body.innerHTML = '<div class="pk-view ds-pk-log"><div class="pk-ghost" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div></div><div class="ds-card ds-pk"></div>';
        parkedDraw(el, d.t, body);   // body is not in the cell yet: it is appended after this
      } else if (d.type === 'chat') {
        el.dataset.tid = d.t.id;
        el.dataset.chat = '1';
        head.innerHTML = headHtmlLive(d.t);
        body.innerHTML = '<div class="chat-mount"></div>';
      } else if (d.type === 'panel') {
        el.classList.add('wb-cell');
        el.dataset.wbid = d.cell.id;
        head.innerHTML = d.cell.kind === 'notes' ? headHtmlNotes(d.cell) : d.cell.kind === 'wpick' ? headHtmlWidgetPick(d.cell) : headHtmlPanel(d.cell);
        body.classList.add('wb-cell-body');
        if (d.cell.kind === 'notes') body.classList.add('nt-cell-body');
        body.dataset.wb = d.cell.id;
        // The real tab-panel node is moved in by embedWbPanels().
      } else if (d.type === 'widget') {
        el.classList.add('wb-cell');
        el.dataset.wgid = d.wid;
        head.innerHTML = window.CrundiWidgets.cellHeadHtml(d.wid);
        body.classList.add('wb-cell-body', 'wf-cell');
        // The frame is mounted by mountWidgetCells() once the cell is in the page.
      } else {
        el.dataset.tid = d.t.id;
        head.innerHTML = headHtmlLive(d.t);
        body.innerHTML = '<div class="term-mount"></div>'
          + '<button type="button" class="ds ds-btn ds-btn--sm term-select-toggle" data-action="term-select" data-tid="' + d.t.id + '" title="Toggle text selection">Select</button>'
          + '<button type="button" class="ds ds-ib term-scroll-bottom" data-action="term-scroll-bottom" data-tid="' + d.t.id + '" title="Scroll to bottom" aria-label="Scroll to bottom">' + ic('arrow-down') + '</button>'
          + '<div class="term-select-overlay"></div>';
      }
      shlHeadClass(head);
      el.appendChild(head);
      el.appendChild(body);
      // A terminal's own input, at its foot (3.7): no shared bar under the workbench.
      if (d.type === 'live') el.appendChild(shlTermFoot(d.t));
      if (d.type === 'chat') {
        // Clicking a chat cell focuses it, same as a terminal, so the shared
        // header controls and close button act on the right cell.
        el.addEventListener('mousedown', () => focusTerm(d.t.id), true);
        el.addEventListener('touchstart', () => focusTerm(d.t.id), { passive: true, capture: true });
      }
      if (d.type === 'live') {
        // Clicking a cell focuses it (so the unified input targets it).
        el.addEventListener('mousedown', () => focusTerm(d.t.id), true);
        el.addEventListener('touchstart', () => focusTerm(d.t.id), { passive: true, capture: true });
        // Native drop target: dropping a dragged path/ref here sends it to THIS
        // terminal (stopPropagation so the wrap-level handler doesn't also fire).
        el.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; el.classList.add('term-drop-hover'); });
        // Where the pointer is, not relatedTarget, which is often null for a drag from outside the window.
        el.addEventListener('dragleave', (e) => { const r = el.getBoundingClientRect(); if (!(e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom)) el.classList.remove('term-drop-hover'); });
        el.addEventListener('drop', (e) => {
          const txt = e.dataTransfer && e.dataTransfer.getData('text/plain');
          el.classList.remove('term-drop-hover');
          if (txt) { e.preventDefault(); e.stopPropagation(); insertRefToTarget({ kind: 'term', id: d.t.id }, txt); }
        });
      }
      if (d.type === 'live' || d.type === 'chat' || d.type === 'panel' || d.type === 'widget') {
        // Drag the header to reorder (reuses the kanban drag controller): its icon is the handle, and its empty
        // part works too; its buttons never start a drag.
        makeDraggable(el, Object.assign({ handle: head }, termDragHandlers(d.key)));
      }
      return el;
    }

    function lastCls(mode) { return lastLaunchMode() === mode ? ' tl-last' : ''; }

    // The mode this project used last says so in its title (its dot is drawn by CSS).
    function markLastUsed(scope) {
      scope.querySelectorAll('.tl-last').forEach(b => {
        b.title = (b.title ? b.title + ' — ' : '') + 'Last used for this project';
      });
    }

    // A path clicked in a chat opens in the file viewer, the same as from the
    // Files panel. Absolute paths open in the project that holds them (or as an
    // absolute path, which the owner may read anywhere); relative ones are
    // relative to the chat's project. A trailing :line(:col) is where it opens.
    function openPathFromChat(chatProject, raw) {
      const at = String(raw || '').trim().match(/:(\\d+)(:\\d+)?$/), o = at ? { line: Number(at[1]) } : {};
      const p = String(raw || '').trim().replace(/:\\d+(:\\d+)?$/, '').replace(/^\\.\\//, '');
      if (!p) return;
      if (p.startsWith('/')) {
        const owner = projects
          .filter(x => x.path && (p === x.path || p.startsWith(String(x.path).replace(/\\/+$/, '') + '/')))
          .sort((a, b) => b.path.length - a.path.length)[0];
        if (owner) return CrundiFiles.open(owner.alias, p.slice(String(owner.path).replace(/\\/+$/, '').length + 1), o);
      }
      // Anything else is asked about first: a path with a slash in front is
      // as often meant from the project ("/assets/a.png") as from the disk.
      const proj = chatProject || currentProject;
      apiFetch('/api/files/resolve?project=' + encodeURIComponent(proj) + '&path=' + encodeURIComponent(p))
        .then(r => r.json())
        .then(d => {
          if (!d || !d.ok) { toast('File not found: ' + p, 'error'); return; }
          if (d.dir) { toast('That is a folder: ' + p); return; }
          CrundiFiles.open(proj, d.file, o);
        })
        .catch(() => CrundiFiles.open(proj, p, o));
    }

    // Mount the Claude chat renderer (served from /vendor/claude-chat.js) into a
    // freshly built cell. The view owns everything below the header; we only
    // hand it the auth-aware fetch and the shared WebSocket.
    function mountChat(t, cellEl) {
      if (chatViews.has(t.id)) return;
      const mountEl = cellEl.querySelector('.chat-mount');
      if (!mountEl || !window.CrundiChat) return;
      const view = window.CrundiChat.mount(mountEl, {
        sessionId: t.id,
        // The folder's (a worktree's chat: its worktree): its attachments, drafts and scheduled messages.
        project: tFolder(t) || currentProject,
        // Where the reader stopped, kept across a reload and a switch of project.
        place: window.CrundiChat.place(t.id, localStorage),
        apiFetch,
        // fetch() cannot report upload progress, so attachments go over XHR.
        // The token lives here, not in the chat component, so the uploader is
        // passed in rather than the credential.
        apiUpload: uploadWithProgress,
        // For the voice input's own socket (/api/voice/listen), as Cru's screen has it.
        token: () => token,
        toast,
        wsSend: (obj) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); },
        onChatMeta: (patch) => applyChatMeta(t.id, patch),
        // Phase 3 (1.4): what the header shows of this chat, each when it changes.
        onAgents: (s) => { chatLiveOf(t.id).agents = s; chatHeadsOf(t.id).forEach((h) => chatAgPaint(h, t.id)); },
        onState: (x) => { const lv = chatLiveOf(t.id); lv.state = x && x.state || ''; lv.since = x && x.state === 'working' ? Number(x.since) || 0 : 0; chatRepaint(t.id); },
        onWaiting: (w) => { chatLiveOf(t.id).waiting = w || null; chatRepaint(t.id); },
        onWaitingOpen: (w) => chatWaitOpen(t.id, w),
        openAside: () => shlAsideOpen(t.id),
        openPath: (p) => openPathFromChat(tFolder(t), p),
        toolExtra: (entry) => widgetToolExtra(t, entry),
      });
      chatViews.set(t.id, view);
      cellEl.style.setProperty('--cc-fs', String(cellFont(t.id, 'chat') / CHAT_FONT_BASE));
      chatAgPaint(cellEl.querySelector(':scope > .term-head'), t.id);
    }

    // ─── Widgets Claude builds (app/vendor/crundi-widgets.js) ───
    // The vendor file draws them; this decides where they go. Their markup
    // only ever reaches the page inside a sandboxed frame, never as DOM here.
    let widgetsReady = false;
    function widgetsOn() {
      if (!window.CrundiWidgets || userRole === 'collaborator') return false;
      if (!widgetsReady) {
        widgetsReady = true;
        window.CrundiWidgets.configure({
          apiFetch, toast,
          isMobile: isPhone,
          // Chats on screen for this project: a docked widget needs its chat.
          liveChats: () => liveTermsForProject().filter(t => t.kind === 'ui').map(t => t.id),
          // The set of widget panes changed: the grid has to be rebuilt.
          onChange: () => { if (currentTab === 'workbench') renderTermGrid(); },
          // Anything smaller (a dock opening or closing, a new title, an edit
          // by Claude): update that corner in place, move nothing.
          onChrome: () => { if (currentTab === 'workbench') { mountWidgetCells(); syncWidgetDocks(); } },
          openTab: (id) => { window.CrundiWidgets.selectInTab(id); switchTab('widgets'); },
          // "Open as a pane" on an inline card: the widget is a pane now (the server said so); put it beside its chat
          // the first time it appears, as a widget Claude placed beside: 'right' is, and on the phone show it.
          openPane: (id, chat) => { if (chat) widgetBesideWish[id] = chat; widgetShowWish = id; if (currentTab !== 'workbench') switchTab('workbench'); },
          // The card's Go to pane, once it is one: show that pane (the phone's one at a time brings it in).
          goToPane: (id) => {
            const k = 'widget:' + id;
            widgetShowWish = id;
            if (currentTab !== 'workbench') switchTab('workbench');
            const cell = shlPanelEl(k);
            if (!cell) return;
            widgetShowWish = '';
            if (isPhone()) shlShowCell(k);
            else { try { cell.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch { /* old engine */ } }
          },
          // A <video> or <audio> fetches by itself and cannot send the sign-in
          // header, so its URL carries the token (as the media library's do).
          mediaUrl: (u) => u + (u.indexOf('?') < 0 ? '?' : '&') + 'token=' + encodeURIComponent(token || ''),
          refreshAuth: () => refreshSession(),
          // The sign-in an upload's own request carries (it reports its progress, which a fetch cannot).
          authHeaders: () => Object.assign({}, token ? { Authorization: 'Bearer ' + token } : {}, PAGE_VERSION ? { 'X-Crundi-Web': PAGE_VERSION } : {}),
          fileIcon: (n) => CrundiFiles.icon(n),
          download: (o) => crundiDownload(o),
        });
        window.CrundiWidgets.setChipHost(document.getElementById('wg-chips'));
      }
      window.CrundiWidgets.setProject(curBase() || '');
      return true;
    }
    function widgetCellIds() { return widgetsOn() && currentProject ? window.CrundiWidgets.cellIds() : []; }
    // An inline card's "Open as a pane": the chat it goes beside, and the widget to show once its pane is there.
    const widgetBesideWish = {};   // widget id -> chat id
    let widgetShowWish = '';
    // "Widget" in the + menu opens a pane first; the widget is chosen inside it.
    // Once chosen (and the server agrees it is a pane), the chooser's slot in
    // the layout is handed to the widget, so it appears exactly where you put it.
    const widgetPickSwaps = {};   // widget id -> chooser cell id
    function addWidgetPickCell() {
      if (!currentProject) { toast('Select a project first', 'error'); return; }
      if (!widgetsOn()) return;
      if (currentTab !== 'workbench') switchTab('workbench');
      syncWbStateProject();
      wbCells.push({ id: genLocalId(), kind: 'wpick' });
      persistWbState();
      renderTermGrid();
    }
    function headHtmlWidgetPick(cell) {
      return panelHeadHtml({ icon: 'grid', title: 'Choose a widget', more: shlPaneMore(), pin: true, full: true,
        close: { act: 'wb-close', data: { wbid: cell.id }, label: 'Close panel' } });
    }
    function applyWidgetPickSwaps() {
      const ready = widgetCellIds();
      for (const wid of Object.keys(widgetPickSwaps)) {
        if (ready.indexOf(wid) < 0) continue;
        const wbid = widgetPickSwaps[wid];
        delete widgetPickSwaps[wid];
        const from = 'panel:' + wbid, to = 'widget:' + wid;
        const tree = currentMosaic();
        if (tree && !mosaicHasKey(tree, to)) {
          const leaf = mosaicLeaves(tree).find(l => l.key === from);
          if (leaf) { leaf.key = to; setMosaic(tree); }
        }
        if (wbOrder.indexOf(to) < 0) wbOrder = wbOrder.map(k => (k === from ? to : k));
        wbCells = wbCells.filter(c => c.id !== wbid);
        persistWbState();
      }
    }
    function mountWidgetCells() {
      if (!widgetsOn()) return;
      for (const c of wbCells) {
        if (c.kind !== 'wpick') continue;
        const body = document.querySelector('.wb-cell-body[data-wb="' + c.id + '"]');
        if (body) window.CrundiWidgets.mountPicker(body, { onPick: (wid) => { widgetPickSwaps[wid] = c.id; } });
      }
      document.querySelectorAll('.term-cell[data-wgid]').forEach(cell => window.CrundiWidgets.mountCell(cell, cell.dataset.wgid));
      if (widgetShowWish && document.querySelector('.term-cell[data-wgid="' + widgetShowWish + '"]')) {
        const k = 'widget:' + widgetShowWish;
        widgetShowWish = '';
        if (isPhone()) shlShowCell(k);
      }
    }
    function syncWidgetDocks() {
      if (!widgetsOn()) return;
      document.querySelectorAll('.term-cell[data-chat][data-tid]').forEach(cell => {
        if (cell.dataset.ctype !== 'chat') return;
        const body = cell.querySelector('.term-body');
        if (body) window.CrundiWidgets.syncDock(body, cell.dataset.tid);
      });
    }
    // A widget Claude asked to sit beside its chat (or one opened as a pane from its inline card): split that chat's
    // pane the first time the widget appears, so it lands there and not at the far end.
    function placeNewWidgetCells(items) {
      if (!mosaicActive() || !window.CrundiWidgets) return;
      let tree = currentMosaic();
      if (!tree) return;
      let changed = false;
      for (const d of items) {
        if (d.type !== 'widget' || mosaicHasKey(tree, d.key)) continue;
        const w = window.CrundiWidgets.get(d.wid);
        const wish = widgetBesideWish[d.wid];
        delete widgetBesideWish[d.wid];
        const chat = w && w.beside && w.chat ? w.chat : wish;
        if (!w || !chat) continue;
        const leaf = mosaicLeaves(tree).find(l => l.key === 'live:' + chat);
        if (!leaf) continue;
        tree = mosaicSplitLeaf(tree, leaf._id, w.beside === 'below' ? 'col' : 'row');
        const empty = mosaicLeaves(tree).find(l => !l.key);
        if (empty) empty.key = d.key;
        changed = true;
      }
      if (changed) setMosaic(tree);
    }
    function loadWidgetsTab() {
      const panel = document.getElementById('widgets-panel');
      if (!panel) return;
      if (!widgetsOn()) { panel.innerHTML = '<div class="ds wf-empty"><div class="wf-empty__t">Widgets did not load</div><div class="wf-empty__d">Reload the page.</div></div>'; return; }
      window.CrundiWidgets.mountTab(panel);
      window.CrundiWidgets.refresh();
    }
    // What a chat shows under a widget tool call: the widget itself when it was
    // opened inline, and the screenshots from a check.
    function widgetToolExtra(t, entry) {
      if (!widgetsOn() || !entry || entry.status !== 'done' || entry.isError) return null;
      const name = String(entry.name || '');
      // Pictures, video, sound, files and frames Claude showed in the chat
      // are drawn by the widgets file, which the compact chat page shares.
      if (/show_(image|video|audio|file|embed)$/.test(name)) return window.CrundiWidgets.toolMedia(t.id, entry);
      const id = String((entry.input && entry.input.id) || '').toLowerCase();
      if (!id) return null;
      if (/widget_render$/.test(name)) return window.CrundiWidgets.shotsNode(t.project || currentProject, id);
      if (/widget_open$/.test(name) && entry.input.slot === 'inline') return window.CrundiWidgets.inlineNode(t.project || currentProject, id, { chat: t.id });
      return null;
    }

    const WB_KIND_META = {
      files: { icon: 'folder', label: 'Files' },
      git: { icon: 'git-branch', label: 'Git' },
      kanban: { icon: 'kanban', label: 'Kanban' },
      notes: { icon: 'note', label: 'Notes' },
      mindmap: { icon: 'mindmap', label: 'Mindmap' },
      media: { icon: 'images', label: 'Media' },
      factory: { icon: 'factory', label: 'Factory' },
    };
    function headHtmlNotes(cell) {
      const text = cell.pageId ? (cell.title || 'Untitled') : 'Notes';
      const buttons = [];
      if (cell.pageId) buttons.push({ icon: 'pages', label: 'Pages: open another page here', act: 'notes-switch', data: { wbid: cell.id } });
      buttons.push({ icon: 'zoom-out', label: 'Smaller text (all notes)', act: 'notes-font', data: { dir: '-1' } });
      buttons.push({ icon: 'rotate-ccw', label: 'Reset text size', act: 'notes-font', data: { dir: '0' } });
      buttons.push({ icon: 'zoom-in', label: 'Larger text (all notes)', act: 'notes-font', data: { dir: '1' } });
      return panelHeadHtml({ icon: 'note', title: { html: '<span class="ds-ph__title" data-nt-title="' + cell.id + '">' + escHtml(text) + '</span>' },
        buttons, more: shlPaneMore(), pin: true, full: true, close: { act: 'wb-close', data: { wbid: cell.id }, label: 'Close panel' } });
    }

    // ─── Notes (app/vendor/crundi-notes.js) ───
    // Panes in the workbench (one page each) and the Notes tab (every page).
    // A page is open in one place at a time; the text size is shared by all.
    const NOTES_FONT_BASE = 14;
    let notesFont = parseInt(localStorage.getItem('crundi_notes_font') || '', 10) || NOTES_FONT_BASE;
    function applyNotesFont() { document.documentElement.style.setProperty('--nt-fs', String(notesFont / NOTES_FONT_BASE)); }
    applyNotesFont();
    function setNotesFont(dir) {
      notesFont = dir === 0 ? NOTES_FONT_BASE : Math.max(11, Math.min(26, notesFont + (dir < 0 ? -1 : 1)));
      if (notesFont === NOTES_FONT_BASE) localStorage.removeItem('crundi_notes_font');
      else localStorage.setItem('crundi_notes_font', String(notesFont));
      applyNotesFont();
    }
    const notesClientId = Array.from({ length: 16 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
    const notesViews = new Map();      // wbid -> { kind: 'picker'|'editor', view, body, pageId }
    const notesFresh = new Set();      // wbids whose page was just created: put the caret in the title
    let notesTab = null;               // { project, mgr } while the Notes tab is showing

    /** Pages open somewhere else, keyed by id. */
    function notesBusyIds(exceptWbid, includeTab) {
      const out = {};
      for (const c of wbCells) if (c.kind === 'notes' && c.pageId && c.id !== exceptWbid) out[c.pageId] = true;
      if (includeTab && notesTab && notesTab.mgr && notesTab.mgr.currentId) out[notesTab.mgr.currentId] = true;
      return out;
    }
    function setNotesCellTitle(wbid, title) {
      const cell = wbCells.find(c => c.id === wbid);
      if (cell) { cell.title = title || ''; persistWbState(); }
      const t = document.querySelector('[data-nt-title="' + wbid + '"]');
      if (t) t.textContent = cell && cell.pageId ? (title || 'Untitled') : 'Notes';
    }
    // Dragging a block's grip onto a chat or terminal sends it as Markdown.
    // Over its own page the drag rearranges blocks (local); anywhere else it
    // drops as Markdown, like any other dragged item.
    function notesDragBlock(blockEl, grip, getMarkdown, local) {
      let target = null;
      makeDraggable(blockEl, {
        handle: grip,
        onMove: (x, y) => {
          if (local && local.preview(x, y)) target = { kind: 'local' };
          else target = wbDropTargetAt(x, y);
          document.body.classList.toggle('wb-drag-armed', !!target && target.kind !== 'parked');
        },
        onEnd: (commit) => {
          document.body.classList.remove('wb-drag-armed');
          if (commit && target && target.kind === 'local') local.drop();
          else { if (local) local.clear(); if (commit && target) insertRefToTarget(target, getMarkdown()); }
          target = null;
        },
      });
    }
    // Send to a chat (a block's menu, the selection's bar): the project's chats; the Markdown goes into the chosen one's
    // message box, as a block dropped on it does (insertRefToTarget), and that chat comes into view. A parked chat takes
    // no words until it is resumed, as with a drop.
    function notesChats() { return liveTermsForProject().filter(t => t.kind === 'ui' || (t.kind === 'parked' && t.paneKind === 'ui')); }
    function notesSendWhy() { return notesChats().length ? '' : 'This project has no chat open'; }
    function notesSendBlock(md, trigger) {
      if (!md || !md.trim()) { toast('Nothing to send: it is empty', ''); return; }
      const why = notesSendWhy();
      if (why) { toast(why, ''); return; }
      const r = trigger.getBoundingClientRect();
      CrundiDS.menuAt(r.left, r.bottom + 4, notesChats().map(t => ({
        label: t.title || 'Chat', icon: 'message-square', off: t.kind === 'parked', desc: t.kind === 'parked' ? 'Resume this pane first' : '',
        run: () => {
          if (goToChat(t.id) && chatViews.has(t.id)) insertRefToTarget({ kind: 'term', id: t.id }, md);
          else toast('Could not open ' + (t.title || 'that chat'), 'error');
        },
      })), { trigger, title: 'Send to a chat', desc: "It goes into the chat's message box, to send from there." });
    }
    function notesCommon() { return { project: curBase(), apiFetch, toast, clientId: notesClientId, dragBlock: notesDragBlock, sendBlock: notesSendBlock, sendWhy: notesSendWhy }; }
    function mountNotesCell(cell, body) {
      const prev = notesViews.get(cell.id);
      if (prev && prev.body === body && prev.pageId === (cell.pageId || null)) return;
      if (prev) { try { prev.view.destroy(); } catch { /* ignore */ } notesViews.delete(cell.id); }
      body.innerHTML = '';
      if (!window.CrundiNotes) { body.innerHTML = ''; if (window.CrundiDS) body.appendChild(CrundiDS.empty({ icon: 'alert-triangle', title: 'Notes did not load', body: 'Reload the page.' })); return; }
      if (cell.pageId) {
        const view = window.CrundiNotes.mountEditor(body, Object.assign(notesCommon(), {
          pageId: cell.pageId, focus: notesFresh.delete(cell.id),
          onTitle: (t) => setNotesCellTitle(cell.id, t),
          onMoved: (id) => { cell.pageId = id; persistWbState(); renderNotesCellHead(cell); mountNotesCell(cell, body); },
          onMissing: () => { cell.pageId = null; persistWbState(); renderNotesCellHead(cell); mountNotesCell(cell, body); },
        }));
        notesViews.set(cell.id, { kind: 'editor', view, body, pageId: cell.pageId });
      } else {
        const view = window.CrundiNotes.mountPicker(body, Object.assign(notesCommon(), {
          busyIds: () => notesBusyIds(cell.id, true),
          onPick: (id, title, fresh) => {
            if (notesBusyIds(cell.id, true)[id]) { toast('That page is open in another pane', 'error'); return; }
            cell.pageId = id; cell.title = title || '';
            if (fresh) notesFresh.add(cell.id);
            persistWbState(); renderNotesCellHead(cell); mountNotesCell(cell, body); refreshNotesPickers();
          },
        }));
        notesViews.set(cell.id, { kind: 'picker', view, body, pageId: null });
      }
    }
    function renderNotesCellHead(cell) {
      const head = document.querySelector('.term-cell[data-wbid="' + cell.id + '"] .term-head');
      if (head) head.innerHTML = headHtmlNotes(cell);
    }
    function mountNotesCells() {
      for (const c of wbCells) {
        if (c.kind !== 'notes') continue;
        const body = document.querySelector('.wb-cell-body[data-wb="' + c.id + '"]');
        if (body) mountNotesCell(c, body);
      }
    }
    function refreshNotesPickers() {
      notesViews.forEach(v => { if (v.kind === 'picker') { try { v.view.redraw(); } catch { /* ignore */ } } });
      if (notesTab && notesTab.mgr) notesTab.mgr.redraw();
    }
    // "Pages" in a pane's header: back to the picker (the page stays as it is).
    function notesSwitchPage(wbid) {
      const cell = wbCells.find(c => c.id === wbid); if (!cell) return;
      cell.pageId = null; cell.title = '';
      persistWbState(); renderNotesCellHead(cell);
      const body = document.querySelector('.wb-cell-body[data-wb="' + wbid + '"]');
      if (body) mountNotesCell(cell, body);
      refreshNotesPickers();
    }
    function loadNotesTab() {
      const panel = document.getElementById('notes-panel');
      if (!panel) return;
      const say = (o) => { panel.innerHTML = ''; const v = document.createElement('div'); v.className = 'ds ds-view'; if (window.CrundiDS) v.appendChild(CrundiDS.empty(o)); panel.appendChild(v); };
      if (!currentProject) { closeNotesTab(); say({ icon: 'file-text', title: 'Choose a project to see its notes' }); return; }
      // The project's notes, a worktree of it open or not.
      if (notesTab && notesTab.project === curBase()) return;
      closeNotesTab();
      if (!window.CrundiNotes) { say({ icon: 'alert-triangle', title: 'Notes did not load', body: 'Reload the page.' }); return; }
      panel.innerHTML = '';
      const key = 'crundi_notes_last_' + curBase();
      const mgr = window.CrundiNotes.mountManager(panel, Object.assign(notesCommon(), {
        onFont: (dir) => setNotesFont(dir),
        initialPageId: (() => { const id = localStorage.getItem(key); return id && !notesBusyIds(null, false)[id] ? id : null; })(),
        busyIds: () => notesBusyIds(null, false),
        onCurrent: (id) => { try { localStorage.setItem(key, id); } catch { /* ignore */ } },
      }));
      notesTab = { project: curBase(), mgr };
    }
    // Leaving the tab closes its page (saving it first), so the tab never
    // holds a page out of a workbench pane while it is not even on screen.
    function closeNotesTab() {
      if (notesTab && notesTab.mgr) { try { notesTab.mgr.destroy(); } catch { /* ignore */ } }
      notesTab = null;
      refreshNotesPickers();
    }

    function headHtmlPanel(cell) {
      // A factory's panel while a run goes (3.6): the run's name and id, its live dot and timer (the shared chat clock),
      // Tree | Canvas and Open in Factories, from crundi-factory-bench.js. While nothing runs: Factory and Refresh.
      const fh = cell.kind === 'factory' && factoryPanelView && factoryPanelView.head ? factoryPanelView.head() : null;
      if (fh) return panelHeadHtml({ icon: 'factory', title: { html: fh.titleHtml }, state: fh.state, buttons: fh.buttons, more: (fh.more || []).concat(shlPaneMore()), pin: true, full: true,
        close: { act: 'wb-close', data: { wbid: cell.id }, label: 'Close panel' } });
      const m = WB_KIND_META[cell.kind] || { icon: 'file', label: cell.kind };
      const buttons = [];
      if (cell.kind === 'mindmap') buttons.push({ icon: 'help-circle', html: '<span class="shl-ph__txt">?</span>', label: 'Mindmap shortcuts', act: 'mm-help', cls: 'mm-help-head' });
      buttons.push({ icon: 'refresh', label: 'Refresh', act: 'wb-refresh', data: { wbid: cell.id } });
      return panelHeadHtml({ icon: m.icon, title: m.label, buttons, more: shlPaneMore(), pin: true, full: true,
        close: { act: 'wb-close', data: { wbid: cell.id }, label: 'Close panel' } });
    }

    /**
     * The chat header's plan pill, or null when there is nothing to say.
     *
     * Two different facts, deliberately one pill: being IN plan mode (Claude is
     * still working one out, nothing to read yet) and HAVING a plan (readable).
     * Only the readable states get a data-action, so a dead click is impossible.
     */
    function planTagFor(t) {
      const st = t.planStatus || '';
      if (st === 'proposed') return { cls: 'proposed', label: 'Plan', read: true, title: 'Plan awaiting your approval: click to read it' };
      if (st === 'executing') return { cls: 'executing', label: 'Plan', read: true, title: 'Approved plan: click to read it' };
      if (st === 'rejected') return { cls: 'rejected', label: 'Plan', read: true, title: 'Plan sent back for revision: click to read it' };
      if (t.permissionMode === 'plan') return { cls: 'planning', label: 'Planning', read: false, title: 'Plan mode: Claude is working one out' };
      return null;
    }

    // The plan pill (ds-pill--plan), first among a chat header's tools. A plan to read is a button that opens it
    // (and a row, "Show the plan", where the header folds its tools away); "Planning" is a plain pill.
    function planTagHtml(t) {
      const p = planTagFor(t);
      if (!p) return '';
      const inner = '<span class="ds-dot" aria-hidden="true"></span>' + escHtml(p.label);
      return p.read
        ? '<button type="button" class="ds-pill ds-pill--plan is-' + p.cls + ' ds-ph__tool term-plan-tag" data-action="chat-plan" data-tid="' + t.id + '" data-ic="list" data-st="' + p.cls + '" title="' + escHtml(p.title) + '" aria-label="Show the plan">' + inner + '</button>'
        : '<span class="ds-pill ds-pill--plan is-planning ds-ph__tool term-plan-tag" data-st="planning" title="' + escHtml(p.title) + '">' + inner + '</span>';
    }

    // A parked pane's header: the same frame, so it reads as the same pane, but
    // only what still applies to it — move, pin, close for good.
    // Why a pane is parked, in the words its body uses.
    function parkedWhy(t) { return t.reason === 'idle' ? 'Closed while idle' : t.reason === 'manual' ? 'Closed' : 'Closed when Crundi restarted'; }
    // The header's kind (O5): why it closed, or while it comes back the pressed button's echo ("Resuming…").
    function parkedHeadWord(t) {
      const st = parkedBusy.get(t.id);
      const words = window.CrundiDS && CrundiDS.parkedWords ? CrundiDS.parkedWords.busy : null;
      return st && st.busy && words && words[st.busy] ? words[st.busy] : parkedWhy(t);
    }
    function headHtmlParked(t) {
      const isChat = t.paneKind === 'ui';
      return panelHeadHtml({ icon: isChat ? 'message-square' : 'terminal', iconHtml: chatIconHtml(t, 15), iconSig: chatIconSig(t), title: { text: t.title || (isChat ? 'Chat' : 'Terminal'), tip: t.title || '', mark: tbyMarked(t) },
        tagHtml: wtTagHtml(t), kind: parkedHeadWord(t), state: { st: 'parked', word: '', tip: parkedWhy(t) }, more: shlPaneMore(), pin: true, full: true,
        close: { act: 'term-close', data: { tid: t.id }, label: 'Close this pane for good' } });
    }

    // What a parked pane shows behind its Resume button: the conversation, or
    // the terminal's last screen. Read-only; dropped when the pane resumes.
    const parkedViews = new Map(); // tid -> { peek (a chat with a composer), restore, dispose }
    async function mountParked(t, cellEl) {
      const view = cellEl.querySelector('.pk-view');
      if (!view || parkedViews.has(t.id)) return;
      parkedViews.set(t.id, { dispose() {} });
      let d;
      try { d = await (await apiFetch('/api/panes/' + t.id + '/preview')).json(); } catch { d = null; }
      if (!d || !d.ok || !cellEl.isConnected || !parkedViews.has(t.id)) return;
      // The still ghost lines stay where there is nothing to show (no copy of the screen, no messages).
      if (d.kind === 'terminal' ? !d.screen : !(d.messages && d.messages.length) || !window.CrundiChat) return;
      const ghost = view.querySelector('.pk-ghost');
      if (ghost) ghost.remove();
      if (d.kind === 'terminal') {
        const xt = new Terminal({
          fontSize: cellFont(t.id, 'term'), fontFamily: TERM_FONT_FAMILY, theme: TERM_THEME,
          convertEol: true, disableStdin: true, cursorBlink: false, scrollback: 3000,
        });
        const fit = new FitAddon.FitAddon();
        xt.loadAddon(fit);
        xt.open(view);
        try { fit.fit(); } catch { /* not laid out yet */ }
        xt.write(d.screen || '');
        let ro = null;
        if (window.ResizeObserver) { ro = new ResizeObserver(() => { try { fit.fit(); } catch { /* ignore */ } }); ro.observe(view); }
        // Its last lines show above the card, on every mount and re-attach (a re-parent sets the viewport to its top).
        const restore = () => {
          try { const vp = view.querySelector('.xterm-viewport'); if (vp) vp.scrollTop = vp.scrollHeight; xt.scrollToBottom(); } catch { /* gone */ }
        };
        parkedViews.set(t.id, { restore, dispose() { try { if (ro) ro.disconnect(); xt.dispose(); } catch { /* ignore */ } } });
        restore();
      } else if (window.CrundiChat) {
        // The chat view itself, fed the stored transcript and never connected.
        // Its draft is keyed by this same id, so what you had typed shows too.
        // Peeking (the Peek button): a reply, a prompt, an answer, anything that would change the chat,
        // resumes it first and then goes through as usual. Reads while parked come back empty.
        // The send goes through Resume's own path (parkedResume): the header says "Resuming…" and the card's buttons
        // are dead while it comes back; a refusal puts the card back with the server's words under its buttons.
        // Reads that are not about this chat (the capabilities, the models, the auto-compact settings) go to the
        // server as they would for a live chat, so the peek composer is the real one; reads about it come back empty.
        const peekFetch = (path, init) => {
          const changes = init && init.method && String(init.method).toUpperCase() !== 'GET';
          if (!changes) return String(path).indexOf('/' + t.id) >= 0 ? Promise.resolve(new Response('{}')) : apiFetch(path, init);
          if (!cellEl.classList.contains('pk-peek')) return Promise.resolve(new Response('{}'));
          return parkedResume(t.id, 'resume').then((d) => {
            if (!d || !d.ok) { parkedPeek(cellEl, false); throw new Error((d && d.error) || 'Could not resume'); }
            return apiFetch(path, init);
          });
        };
        const v = window.CrundiChat.mount(view, {
          sessionId: t.id, project: tFolder(t) || t.project,
          // Shut, its last lines show above the card and nothing is kept; Peek opens it where the reader stopped, as Resume does.
          place: ((keep) => ({ get: () => (cellEl.classList.contains('pk-peek') ? keep.get() : null), set: (at) => { if (cellEl.classList.contains('pk-peek')) keep.set(at); } }))(window.CrundiChat.place(t.id, localStorage)),
          apiFetch: peekFetch,
          wsSend: () => {}, toast: () => {},
          // What Claude showed in the chat is part of the conversation, so it
          // is here too. Live panels are not: nothing is running behind this.
          toolExtra: (entry) => (entry && /show_(image|video|audio|file|embed)$/.test(String(entry.name || '')) ? widgetToolExtra(t, entry) : null),
        });
        // Shut while parked; Peek opens the composer (status running: the field takes words, and a send goes through
        // peekFetch, which resumes the chat first), Hide shuts it again.
        // The composer's model pill reads the chat's own model (the row's gauge), as the live chat's would.
        const msgs = d.messages || [];
        const row = () => cellEl.__pkRow || t;
        const model = () => { const r = row(); return String((r.gauge && r.gauge.model) || r.model || ''); };
        const open = (on) => { try { v.applyHistory({ status: on ? 'running' : 'parked', state: 'idle', messages: msgs, model: model(), modelId: model() }); if (on) v.toPlace(); } catch { /* gone */ } };
        // Shut, its last messages show above the card (pinned to the end on every mount and re-attach); peeking, the
        // chat keeps its own place, as a live one does.
        const restore = () => {
          try {
            if (cellEl.classList.contains('pk-peek')) { v.restoreScroll(); return; }
            const log = view.querySelector('.cc-log');
            if (log) log.scrollTop = log.scrollHeight;
          } catch { /* gone */ }
        };
        open(false);
        cellEl.style.setProperty('--cc-fs', String(cellFont(t.id, 'chat') / CHAT_FONT_BASE));
        parkedViews.set(t.id, { peek: open, restore, dispose() { try { v.destroy(); } catch { /* ignore */ } } });
        restore();
        parkedDraw(cellEl);   // Peek is offered now that there is a composer to peek into
      }
    }

    // The parked card, drawn by CrundiDS (redesign-4.md 1.2) from the pane's row: why and when, what Resume does,
    // the gauge against the chat's own model, the note when it is long, Resume, Compact and resume (primary when
    // long), New session. Drawn when the cell is built and with every state push (the same model writes nothing).
    // parkedBusy holds a resume under way (its button's echo, the others dead) or the words of one that failed.
    const parkedBusy = new Map();   // tid -> { busy: mode } | { error }
    function parkedDraw(cellEl, t, body) {
      if (t) cellEl.__pkRow = t; else t = cellEl.__pkRow;
      body = body || cellEl.querySelector(':scope > .term-body');
      const card = body && body.querySelector(':scope > .ds-pk');
      if (!card || !t || !window.CrundiDS) return;
      const st = parkedBusy.get(t.id) || {};
      const m = CrundiDS.parkedModel(t, Date.now());
      // Peek only where there is a composer to peek into: once the stored transcript is in the chat view (no messages,
      // or no chat view on this page, and the card offers no Peek).
      const pv = parkedViews.get(t.id);
      if (!(pv && pv.peek)) m.peek = false;
      CrundiDS.parkedCard(card, Object.assign(m, { busy: st.busy || '', error: st.error || '' }), {
        act: (mode, btn) => resumePane(t.id, btn, mode),
        peek: (btn) => parkedPeek(cellEl, true, btn),
        dismiss: () => { parkedBusy.delete(t.id); },
      });
      const strip = body.querySelector('.ds-pk-strip');
      if (strip) CrundiDS.peekStrip(strip, m, { hide: (btn) => parkedPeek(cellEl, false, btn) });
      // The header's kind follows (O5): the echo while it comes back, why it closed otherwise.
      const kindEl = cellEl.querySelector(':scope > .term-head .ds-ph__kind');
      const word = parkedHeadWord(t);
      if (kindEl && kindEl.textContent !== word) kindEl.textContent = word;
      const pHead = cellEl.querySelector(':scope > .term-head');
      if (pHead) wtTagSync(pHead, t);
    }
    function parkedRedraw(id) { document.querySelectorAll('.parked-cell').forEach((c) => { if (c.dataset.tid === id) parkedDraw(c); }); }
    // Peek (O7): the transcript at full strength, the card gives way to the peek strip over the chat's own composer.
    // Anything done in it resumes the chat first (peekFetch). Hide puts the card back.
    // Focus moves with the step; a pointer or a tap shows no ring there (only the keyboard does): btn is the pressed
    // button, and a click with no position (detail 0) came from the keyboard.
    function parkedFocus(el, ev, scroll) {
      if (!el) return;
      const byPointer = !!(ev && ev.detail > 0);
      try { el.focus({ preventScroll: !scroll, focusVisible: !byPointer }); } catch { /* not focusable */ }
    }
    function parkedPeek(cellEl, on, btn) {
      const body = cellEl.querySelector(':scope > .term-body.ds-pk-host');
      if (!body || !cellEl.__pkRow) return;
      const pv = parkedViews.get(cellEl.dataset.tid);
      if (on && !(pv && pv.peek)) return;   // no composer yet: nothing to peek into
      const ev = window.event && window.event.type === 'click' ? window.event : null;
      cellEl.classList.toggle('pk-peek', !!on);
      body.classList.toggle('is-peek', !!on);
      if (pv && pv.peek) pv.peek(!!on);
      let strip = cellEl.querySelector('.ds-pk-strip');
      if (!on) {
        // Focus goes to Peek before Hide leaves (focus from nowhere would show the ring after a click).
        if (btn !== undefined) parkedFocus(body.querySelector('.ds-pk__peek'), ev);
        if (strip) strip.remove();
        if (pv && pv.restore) pv.restore();
        return;
      }
      // The strip sits right above the chat's own composer (and what sits over it), in its column.
      if (!strip) strip = document.createElement('div');
      const above = body.querySelector('.cc-root .cc-above') || body.querySelector('.cc-root .cc-composer');
      if (!above) return;
      above.parentNode.insertBefore(strip, above);
      CrundiDS.peekStrip(strip, CrundiDS.parkedModel(cellEl.__pkRow, Date.now()), { hide: (b) => parkedPeek(cellEl, false, b) });
      parkedFocus(body.querySelector('.cc-composer textarea'), ev);
    }
    // A resume, from a button or a send in Peek: the echo in the header and on the button until the state push
    // swaps the pane for the live one; a refusal's words under the buttons. -> the server's answer.
    async function parkedResume(id, mode) {
      parkedBusy.set(id, { busy: mode });
      parkedRedraw(id);
      let d = null;
      try {
        const r = await apiFetch('/api/panes/' + id + '/resume', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode }) });
        if (r.status === 404 || r.status === 405) d = { ok: false, error: 'This server does not support it' };
        else d = await r.json().catch(() => ({ ok: false, error: 'The server answered with something unreadable' }));
      } catch {
        d = { ok: false, error: 'Could not resume: the server cannot be reached. Check the connection and try again' };
      }
      if (!d || !d.ok) {
        parkedBusy.set(id, { error: (d && d.error) || 'Could not resume' });
        parkedRedraw(id);
      }
      return d;
    }
    async function resumePane(id, btn, mode) {
      const was = parkedBusy.get(id);
      if (was && was.busy) return;   // one choice at a time: the others are dead until this one answers
      // The state push swaps the parked pane for the live one in place; until then the button keeps its echo.
      await parkedResume(id, mode || 'resume');
    }

    // ─── One panel header for every kind (docs/build/redesign-2.md 3.6, Q11) ───
    //
    // panelHeadHtml({ icon, title, kind, state, buttons, more, pin, full, close }) -> the inner markup of a
    // panel's .term-head, which then carries "ds ds-ph" (shlHeadClass). The fixed order: icon (the drag
    // handle), title, kind, state, then the tools: per-panel buttons, "…", Pin, Full screen, Close. Under a
    // panel of 520 the kind goes, under 360 every ds-ph__tool joins the "…" (ds.css, by the header's own width);
    // on the phone only "…" and Close stay, and "…" opens the panel's sheet.
    //   icon: a name of the icon set.
    //   title: a string, or { text, act, data, tip, long, cls, mark } (act: a click renames; mark: the pencil
    //     "You named this" is shown; cls: extra classes, e.g. a hook a vendor file reads), or { html }.
    //   kind: a string ("Chat", "Terminal"), or { html } (a PC's name after it).
    //   state: { st: 'working'|'input'|'waiting'|'running'|'exited'|'parked', word } or null. No timer (Q12).
    //   buttons: per-panel tools, each { icon | html, label, act, data, cls, pressed, hide } -> a ds-ib ds-ph__tool;
    //     or { raw } for markup that is not a tool (the plan pill, a widget's slot).
    //   more: rows for the "…" menu (Split, Move, Rename, ...), shlRowHtml's model. The cell they act on is
    //     added when the menu opens.
    //   pin, full: true to show them. close: { act, data, label, tip } (act empty: no Close).
    // Web chat's live chat and terminal headers call this too (C2).
    function panelHeadHtml(o) {
      o = o || {};
      const t = typeof o.title === 'string' ? { text: o.title } : (o.title || {});
      let h = '<span class="ds-ph__ic" title="Drag to move" aria-hidden="true"' + (o.iconSig !== undefined ? ' data-sig="' + escHtml(o.iconSig) + '"' : '') + '>' + (o.iconHtml || ic(o.icon || 'square')) + '</span>';
      if (t.html) h += t.html;
      else if (t.act) h += '<button type="button" class="ds-ph__title' + (t.cls ? ' ' + t.cls : '') + '"' + shlAttrs(Object.assign({ action: t.act }, t.data || {})) + ' title="' + escHtml(t.tip || 'Click to rename') + '"' + (t.long ? ' data-long="' + escHtml(t.long) + '"' : '') + '>' + escHtml(t.text || '') + '</button>';
      else h += '<span class="ds-ph__title' + (t.cls ? ' ' + t.cls : '') + '"' + (t.tip ? ' title="' + escHtml(t.tip) + '"' : '') + '>' + escHtml(t.text || '') + '</span>';
      if (t.mark !== undefined) h += '<span class="ds-ph__mark tby-mark" title="' + TBY_MARK_TITLE + '" aria-label="' + TBY_MARK_TITLE + '"' + (t.mark ? '' : ' hidden') + '>' + ic('pencil') + '</span>';
      // tagHtml: what stays beside the title at every width (a worktree's branch), escaped by the caller.
      if (o.tagHtml) h += o.tagHtml;
      if (o.kind) h += '<span class="ds-ph__kind">' + (typeof o.kind === 'string' ? escHtml(o.kind) : (o.kind.html || '')) + '</span>';
      if (o.state && o.state.st) h += phStateHtml(o.state);
      h += '<span class="ds-ph__sp"></span><span class="ds-ph__tools">';
      for (const b of (o.buttons || [])) {
        // { raw } is markup that is not a tool; an empty one (no plan, no Secrets) draws nothing.
        if ('raw' in b) { h += b.raw || ''; continue; }
        h += '<button type="button" class="ds-ib ds-ph__tool' + (b.cls ? ' ' + b.cls : '') + '"' + shlAttrs(Object.assign({ action: b.act, ic: b.icon || '' }, b.data || {}))
          + ' title="' + escHtml(b.label || '') + '" aria-label="' + escHtml(b.label || '') + '"' + (b.pressed !== undefined ? ' aria-pressed="' + (b.pressed ? 'true' : 'false') + '"' : '') + (b.hide ? ' hidden' : '') + '>'
          + (b.html || ic(b.icon || 'square')) + '</button>';
      }
      h += '<button type="button" class="ds-ib ds-ph__fold" data-action="ph-more" title="More" aria-label="More" aria-haspopup="menu" aria-expanded="false" data-more="' + escHtml(JSON.stringify(o.more || [])) + '">' + ic('more') + '</button>';
      if (o.pin) h += '<button type="button" class="ds-ib ds-ph__tool pane-pin" data-action="pane-pin" data-ic="pin" title="Pin size and position" aria-label="Pin size and position" aria-pressed="false">' + ic('pin') + '</button>';
      if (o.full) h += '<button type="button" class="ds-ib ds-ph__tool term-full" data-action="pane-full" data-ic="maximize" title="Full screen" aria-label="Full screen">' + ic('maximize') + '</button>';
      if (o.close && o.close.act) h += '<button type="button" class="ds-ib ds-ph__close term-close"' + shlAttrs(Object.assign({ action: o.close.act }, o.close.data || {})) + ' title="' + escHtml(o.close.tip || o.close.label || 'Close panel') + '" aria-label="' + escHtml(o.close.label || 'Close panel') + '">' + ic('x') + '</button>';
      return h + '</span>';
    }
    // A header's state: Q4's dot and Q12's word. word: '' draws the dot alone (the kind already says it). It carries
    // its signature (data-sig), so a live header redraws it only when it changes (updateCellHead).
    function phStateHtml(state) {
      const dot = state.st === 'exited' ? 'ds-dot--idle' : shlDotCls(state.st);
      const word = state.word !== undefined ? state.word : (state.st === 'exited' ? 'Exited' : shlStateWord(state.st));
      // Phase 3 (D15): a working chat's timer, mono, after the word ("Working 0:42"); the figures are not read out as
      // they change (aria-live off). The shared timer (chatClockTick) writes it once a second while it is shown.
      const since = Number(state.since) || 0;
      const tip = state.tip || (word ? '' : shlStateWord(state.st));
      return '<span class="ds-ph__state" data-sig="' + escHtml(phStateSig(state)) + '"' + (since ? ' data-since="' + since + '"' : '') + (tip ? ' title="' + escHtml(tip) + '"' : '') + '><span class="ds-dot ' + dot + '" aria-hidden="true"></span>' + (word ? '<span class="shl-ph__word">' + escHtml(word) + '</span>' : '')
        + (since ? '<span class="shl-ph__time ds-mono" aria-live="off">' + chatClock(Date.now() - since) + '</span>' : '') + '</span>';
    }
    function phStateSig(state) {
      const word = state.word !== undefined ? state.word : (state.st === 'exited' ? 'Exited' : shlStateWord(state.st));
      return state.st + '|' + word + '|' + (Number(state.since) || 0) + '|' + (state.tip || '');
    }
    // The page's own header builder, for the vendor files that draw a header (crundi-widgets.js cellHeadHtml).
    window.crundiPanelHead = panelHeadHtml;
    // A header built by panelHeadHtml is in the system's look: the scope and the component on the header only.
    function shlHeadClass(head) {
      const on = !!head.querySelector(':scope > .ds-ph__tools');
      head.classList.toggle('ds', on);
      head.classList.toggle('ds-ph', on);
    }
    // What every panel's "…" holds besides its own (Q11): Split right, Split down, Move left, Move right.
    function shlPaneMore(extra) {
      return (extra || []).concat([
        { icon: 'split-right', title: 'Split right', act: 'pane-split', data: { dir: 'row' } },
        { icon: 'split-down', title: 'Split down', act: 'pane-split', data: { dir: 'col' } },
        { icon: 'chevron-left', title: 'Move left', act: 'pane-move', data: { dir: '-1' } },
        { icon: 'chevron-right', title: 'Move right', act: 'pane-move', data: { dir: '1' } },
      ]);
    }
    // The "…" of a header: as a menu (desktop), or the panel's sheet (phone). Rows: the per-panel tools the
    // header has folded away, then Pin and Full screen when folded, then the "…" items, and on the phone
    // Close panel last.
    // onlyRows: what it would show, not shown (to draw it again in place).
    // The Factory panel's phone sheet in O5's order: the info row, Tree and Canvas, Run detail, Pause or Resume; then
    // the panel's own rows (Pin, Full screen, Split, Move); Stop, the destructive row, last of them (docs/build/redesign-7a.md O5).
    function facPhoneOrder(rows) {
      const fac = (r) => !!r && !r.sep && (String(r.act || '').indexOf('fac-') === 0 || (!!r.info && !!r.phoneOnly));
      const lead = rows.filter((r) => fac(r) && r.act !== 'fac-stop');
      const stop = rows.filter((r) => r && r.act === 'fac-stop');
      const rest = rows.filter((r) => r && !r.sep && !fac(r) && r.act !== 'fac-stop');
      return [...lead, ...(rest.length ? [{ sep: true }, ...rest] : []), ...(stop.length ? [{ sep: true }, ...stop] : [])];
    }
    function shlPanelMore(btn, onlyRows) {
      const head = btn.closest('.term-head'), cell = btn.closest('.term-cell, .fac-dchat');
      if (!head || !cell) return null;
      const key = cell.dataset.cellkey || '';
      const phone = isPhone();
      const rows = [];
      const tools = [...head.querySelectorAll('.ds-ph__tool')];
      tools.forEach((b, i) => {
        if (b.hidden) return;
        // Only buttons become rows (a widget's Move to is in its "…" rows).
        if (b.tagName !== 'BUTTON') return;
        if (!phone && getComputedStyle(b).display !== 'none') return;
        // The Factory panel's Open in Factories is Run detail's place on the phone (O5): not a second row for it.
        if (phone && b.classList.contains('fac-ph-open')) return;
        // A tool may carry a plain label and a value (Secrets' count, Text size's size): a folded tool's row shows
        // both, the value in mono, as the compact page's sheet does.
        const label = b.dataset.label || b.getAttribute('aria-label') || b.title || '';
        const value = b.dataset.value || '';
        if (b.classList.contains('pane-pin')) {
          rows.push({ icon: 'pin', title: phone ? 'Pin: keep its place' : 'Pin size and position', act: 'ph-do', data: { cellkey: key, i }, check: b.getAttribute('aria-pressed') === 'true', keep: false });
          return;
        }
        rows.push({ icon: b.dataset.ic || 'square', title: label, act: 'ph-do', data: { cellkey: key, i }, value: value || undefined, mono: !!value });
      });
      // What the header's kind slot and plan state say, when they are folded away (the phone, a narrow panel):
      // the PC a chat runs on (a row that opens Bring changes back, as the tag does) and its note, whose chat it
      // is, that it is a factory's Director, and "Planning" before there is a plan to read.
      const infos = [];
      const kindEl = head.querySelector('.ds-ph__kind');
      if (kindEl && (phone || getComputedStyle(kindEl).display === 'none')) {
        const pc = kindEl.querySelector('.term-pc-tag');
        if (pc && pc.textContent.trim()) infos.push({ icon: 'hard-drive', title: 'Runs on ' + pc.textContent.trim(), desc: pc.title || '', act: 'ph-kind', data: { cellkey: key, part: 'pc' } });
        kindEl.querySelectorAll('.term-pc-note, .term-collab-tag, .term-factory-tag').forEach((n) => {
          const t = (n.title || n.textContent || '').trim();
          if (t) infos.push({ info: t });
        });
      }
      const planning = head.querySelector('.term-plan-tag[data-st="planning"]');
      if (planning && (phone || getComputedStyle(planning).display === 'none')) infos.push({ info: planning.title || 'Planning' });
      // A chat's own rows (phase 3, 3.7.6 and 3.8). On the phone Context and the two counts before the folded tools,
      // then Scheduled messages and Enter sends, Copy session id, the "…" items, Stop Claude and Put away, and Close
      // last. On a desktop the session row first, Enter sends with the folded tools, and Scheduled messages after
      // phase 2's items (and Icon…).
      const own = cell.dataset.chat === '1' ? chatOwnRows(cell, phone) : null;
      let ownAfter = [];
      if (own) {
        rows.unshift(...own.top);
        if (phone) rows.push(...own.mid, ...own.sid);
        else { rows.push(...own.mid.filter((r) => r.act !== 'chat-sched'), ...own.sid); ownAfter = own.mid.filter((r) => r.act === 'chat-sched'); }
        infos.unshift(...own.info);
      }
      if (infos.length) rows.unshift(...infos, ...(rows.length ? [{ sep: true }] : []));
      let more = [];
      try { more = JSON.parse(btn.dataset.more || '[]'); } catch { more = []; }
      if (more.length && rows.length) rows.push({ sep: true });
      for (let r of more) {
        if (r.sep) { rows.push(r); continue; }
        // A row for the phone's sheet only (the Factory panel's figures, Run detail, Pause and Stop: its foot has them).
        if (r.phoneOnly && !phone) continue;
        // A row whose capability the server lacks is left out; one marked capOff stays, unavailable, saying why
        // (as the model, mode and Settings rows do, F69), once the server's list is known.
        if (r.cap && !(shlCapsNow && shlCapsNow.indexOf(r.cap) >= 0)) {
          if (!(r.capOff && shlCapsNow)) continue;
          r = Object.assign({}, r, { unavailable: true, reason: 'This server does not support it' });
        }
        if (r.need === 'icons' && !(window.CrundiChatIcons && typeof window.CrundiChatIcons.open === 'function')) continue;
        const row = Object.assign({}, r, { data: Object.assign({}, r.data || {}, { cellkey: key }) });
        if (r.act === 'pane-move') {
          const dir = parseInt(r.data && r.data.dir, 10) || 1;
          if (!shlPaneCanMove(key, dir)) { row.unavailable = true; row.reason = dir < 0 ? 'Nothing to its left' : 'Nothing to its right'; }
        }
        rows.push(row);
      }
      if (ownAfter.length) rows.push(...ownAfter);
      if (own && own.end.length) rows.push(...(rows.length ? [{ sep: true }] : []), ...own.end);
      if (phone && head.querySelector('.fac-ph-run')) { const fo = facPhoneOrder(rows); rows.length = 0; rows.push(...fo); }
      const close = head.querySelector('.ds-ph__close');
      if (phone && close) {
        rows.push({ sep: true });
        rows.push({ icon: 'x', title: close.getAttribute('aria-label') || 'Close panel', act: 'ph-do', data: { cellkey: key, close: '1' }, danger: true, keep: true });
      }
      const title = (head.querySelector('.ds-ph__title') || {}).textContent || '';
      const o = { title: phone ? title : '', rows, align: 'end', label: (title ? title + ': ' : '') + 'More' };
      if (onlyRows) return o;
      // A row may hang on a capability (Ask on the side): the menu opens at once without it, and is drawn again in
      // place if the server's list comes while it is open (F289).
      shlOpenRows(btn, 'shl-panel-menu', Object.assign(o, { rebuild: () => shlPanelMore(btn, true) || o }));
      if (shlCapsNow === null && /"cap"/.test(btn.dataset.more || '')) shlCaps.ready();
      return o;
    }
    // A row of the "…" that stands for a header tool: press the tool itself, so it acts in its own place.
    function shlPanelDo(d, row) {
      const cell = document.querySelector('#term-grid .term-cell[data-cellkey="' + CSS.escape(d.cellkey || '') + '"]') || document.querySelector('.fac-dchat[data-cellkey="' + CSS.escape(d.cellkey || '') + '"]');
      if (!cell) return;
      if (d.close) {
        const c = cell.querySelector('.term-head .ds-ph__close');
        if (!c) return;
        // Chats and terminals close in two steps: the row says "Sure?" first (the sheet stays open).
        if (c.dataset.action === 'term-close' && row) {
          if (row.dataset.armed === '1') { CrundiDS.closeSheet(); c.click(); c.click(); return; }
          row.dataset.armed = '1';
          row.classList.add('is-armed');   // the shared armed look (ds.css, F99)
          // Q20's words, as the compact chat page says them.
          const t = row.querySelector('.shl-row__title'); if (t) t.textContent = cell.dataset.chat ? 'Tap again to close the chat' : 'Tap again to close the terminal';
          setTimeout(() => { if (row.isConnected) { row.dataset.armed = ''; row.classList.remove('is-armed'); if (t) t.textContent = c.getAttribute('aria-label') || 'Close panel'; } }, CLOSE_ARM_MS);
          return;
        }
        CrundiDS.closeSheet();
        c.click();
        return;
      }
      const tools = [...cell.querySelectorAll('.term-head .ds-ph__tool')];
      const b = tools[parseInt(d.i, 10)];
      if (!b) return;
      b.click();
      // A switch row (Pin) shows what it did: the menu or sheet stays open on it.
      const role = row && row.getAttribute('role');
      if (role === 'menuitemcheckbox' || role === 'switch') row.setAttribute('aria-checked', b.getAttribute('aria-pressed') === 'true' ? 'true' : 'false');
    }
    // The cell a "…" row acts on.
    function shlCellOf(actionEl, d) {
      const own = actionEl && actionEl.closest ? actionEl.closest('.term-cell') : null;
      if (own) return own;
      return d && d.cellkey ? document.querySelector('#term-grid .term-cell[data-cellkey="' + CSS.escape(d.cellkey) + '"]') : null;
    }
    function shlPaneSplit(cell, dir) {
      const tree = currentMosaic();
      const leaf = cell && cell.closest('.mosaic-leaf');
      if (!tree || !leaf || !leaf.dataset.leafId) { toast('This layout cannot be split here', ''); return; }
      setMosaic(mosaicSplitLeaf(tree, leaf.dataset.leafId, dir === 'col' ? 'col' : 'row'));
      renderTermGrid();
    }
    // Move left / right (Q9a, from Android): the panel trades places with its neighbour in reading order.
    // Whether there is a neighbour that way: an edge panel's other way stays in the menu, unavailable, saying why.
    function shlPaneCanMove(key, dir) {
      const tree = currentMosaic();
      const keys = tree && mosaicActive() ? mosaicLeaves(tree).filter(l => l.key).map(l => l.key) : wbOrder;
      const i = keys.indexOf(key), j = i + dir;
      return i >= 0 && j >= 0 && j < keys.length;
    }
    function shlPaneMove(cell, dir) {
      if (!cell) return;
      const key = cell.dataset.cellkey;
      const tree = currentMosaic();
      if (tree && mosaicActive()) {
        const leaves = mosaicLeaves(tree).filter(l => l.key);
        const i = leaves.findIndex(l => l.key === key), j = i + dir;
        if (i < 0 || j < 0 || j >= leaves.length) return;
        if (leaves[i].pin || leaves[j].pin) { toast('A pinned pane stays where it is. Unpin it to move it.', ''); return; }
        const k = leaves[i].key; leaves[i].key = leaves[j].key; leaves[j].key = k;
        setMosaic(tree);
        renderTermGrid();
        return;
      }
      const i = wbOrder.indexOf(key), j = i + dir;
      if (i < 0 || j < 0 || j >= wbOrder.length) return;
      const k = wbOrder[i]; wbOrder[i] = wbOrder[j]; wbOrder[j] = k;
      persistWbState();
      renderTermGrid();
    }
    // Pin's pressed state follows the mosaic (arrangeMosaic sets it on each render).
    function shlPinState(cell, pinned) {
      const pb = cell.querySelector('.term-head .pane-pin');
      if (!pb) return;
      pb.setAttribute('aria-pressed', pinned ? 'true' : 'false');
      pb.title = pinned ? 'Unpin (size and position are locked)' : 'Pin size and position';
      pb.setAttribute('aria-label', pb.title);
    }

    // ─── One pane over the whole screen ───
    // The pane is laid over everything with CSS, and the page (not the pane)
    // is put in the browser's full screen. Full-screening the pane itself would
    // hide every dialog, menu, message and enlarged picture, which live on the
    // page beside it, and would end whenever the layout redrew.
    const paneFull = { key: '', real: false };
    function shlFullButton(cell, on) {
      if (cell) cell.classList.toggle('ds-pn--full', !!on);
      const head = cell && cell.querySelector('.term-head');
      if (head) head.classList.toggle('ds-ph--full', !!on);
      const b = cell && cell.querySelector('.term-head .term-full');
      if (!b || !b.classList.contains('ds-ph__tool')) return;
      const label = on ? 'Leave full screen' : 'Full screen';
      b.innerHTML = ic(on ? 'minimize' : 'maximize');
      b.dataset.ic = on ? 'minimize' : 'maximize';
      b.title = label; b.setAttribute('aria-label', label);
    }
    // In the browser's own full screen the browser takes Esc to leave it, and the page never sees the key (F314).
    // Where the Keyboard Lock API is (Chromium), Esc is asked for while the pane is full, so it reaches the page and
    // one Esc does one thing there too (holding Esc still leaves full screen). Elsewhere it is the browser's: a
    // limit written in redesign-2.md (as built).
    function shlEscLock() { try { if (paneFull.key && navigator.keyboard && navigator.keyboard.lock) navigator.keyboard.lock(['Escape']).catch(() => {}); } catch { /* not offered */ } }
    function shlEscUnlock() { try { if (navigator.keyboard && navigator.keyboard.unlock) navigator.keyboard.unlock(); } catch { /* not offered */ } }
    // quiet: the page itself puts a panel back over the screen, or takes it off because another project opens. It
    // covers the app as it does on an iPhone (the browser gives its own full screen only to a press), and the kept
    // place is not touched.
    function setPaneFull(cell, on, quiet) {
      if (!quiet) {
        wbFullWant = '';
        if (on && cell && cell.closest('#term-grid')) wbPlaceSet({ full: cell.dataset.cellkey || '' });
        else if (paneFull.key && paneFull.key === wbPlace().full) wbPlaceSet({ full: '' });
      }
      document.querySelectorAll('.term-cell.pane-full, .fac-dchat.pane-full').forEach(c => { c.classList.remove('pane-full'); shlFullButton(c, false); });
      const d = document, root = d.documentElement;
      if (on && cell) {
        paneFull.key = cell.dataset.cellkey || '';
        cell.classList.add('pane-full');
        shlFullButton(cell, true);
        d.body.classList.add('has-pane-full');
        if (!quiet && !window.api && !(d.fullscreenElement || d.webkitFullscreenElement)) {
          const req = root.requestFullscreen || root.webkitRequestFullscreen;
          // An iPhone has no full screen for a page: the pane still covers the app.
          if (req) { try { const p = req.call(root); paneFull.real = true; if (p && p.catch) p.catch(() => { paneFull.real = false; }); if (p && p.then) p.then(shlEscLock, () => {}); } catch { paneFull.real = false; } }
        }
      } else {
        paneFull.key = '';
        d.body.classList.remove('has-pane-full');
        const fs = d.fullscreenElement || d.webkitFullscreenElement;
        shlEscUnlock();
        if (paneFull.real && fs === root) { try { (d.exitFullscreen || d.webkitExitFullscreen).call(d); } catch { /* already out */ } }
        paneFull.real = false;
      }
      setTimeout(() => { try { fitAllTerms(); } catch { /* nothing to fit */ } }, 60);
    }
    // Leaving the browser's full screen another way (Escape, the system
    // gesture) takes the pane back to its place too.
    const onPaneFullEnd = () => { if (paneFull.key && paneFull.real && !(document.fullscreenElement || document.webkitFullscreenElement)) setPaneFull(null, false); };
    document.addEventListener('fullscreenchange', onPaneFullEnd);
    document.addEventListener('webkitfullscreenchange', onPaneFullEnd);
    // Esc leaves it too, also where the browser's own full screen was refused or the page is embedded (spec 3.6,
    // F172), but only an Esc nothing else used: one Esc does one thing (F271, F307, F311).
    // - In the capture phase, before anything closes, it notes whether a layer of the page is open over the pane (a
    //   menu, sheet, dialog, the jump list, the approvals panel) or the Esc is in a field that has its own (Rename) or
    //   in a terminal (a key for the program there).
    // - It decides once the key's whole dispatch is over (a task later): every listener, whenever it was added, has
    //   had its turn then (the chat adds its voice listener on window when it mounts, after this one). It leaves full
    //   screen only if none of that held and nothing used the Esc: the chat (claude-chat.js) marks every Esc it uses
    //   with preventDefault (its slash list, its agent and task list, its mode dialog, voice mode or a hold), and the
    //   shared menus stop theirs. One timer per Esc press, none at rest (rule 2).
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !paneFull.key) return;
      const t = e.target;
      // (A link's context menu, a file window and the media viewer can be opened from inside a full-screen chat,
      // and close on Esc of their own, F316.)
      const held = !!(document.querySelector('.ds-menu.is-open, .ds-sheet.is-open, .shl-usage.visible, #shl-jump.is-open, #appr-panel:not([hidden]), .fw, .media-lightbox.visible')
        || (t && t.closest && t.closest('.xterm, .shl-lh-rename')));
      if (held) return;
      setTimeout(() => { if (paneFull.key && !e.defaultPrevented) setPaneFull(null, false); }, 0);
    }, true);
    // The old header's folded tools menu is gone (every header is panelHeadHtml's): what still closes "a header
    // menu" closes the shared one.
    function closeHeadMenus() { if (window.CrundiDS) CrundiDS.closeMenu(); }

    // What the phone app round this page can do, if there is one: a list such
    // as "bubble,settings" from its bridge. Empty in a browser, where neither
    // exists, so the buttons below are simply not drawn.
    // The phone app's bridge, or null. The widget renderer is window.CrundiNative too (it has mount) and keeps an app's as CrundiApp.
    function appBridge() { const b = window.CrundiApp || window.CrundiNative; return b && typeof b.mount !== 'function' ? b : null; }
    const NATIVE_CAN = (() => {
      try { const b = appBridge(); return (b && b.can) ? String(b.can()).split(',') : []; } catch (e) { return []; }
    })();
    // The app's own settings (permissions, paired servers) are a screen of the
    // app's, not of this page. The way to it is here, where a hand already is.
    if (NATIVE_CAN.indexOf('settings') >= 0) {
      const b = document.getElementById('app-settings-btn');
      if (b) b.style.display = '';
    }
    // "Go to this chat", asked from outside the page: the phone app calls it
    // when a notification is tapped or a bubble says "open in Crundi". The
    // alternative was for the app to load an address, which threw this whole
    // page away and built it again to show one chat.
    //
    // It can be asked before the page knows its chats (the app was not
    // running), so it is remembered and tried again until the chat is there,
    // for a few seconds.
    // The panel of a chat or terminal comes into view wherever it is: one at a time and on a narrow desktop as its
    // chip brings it, else by scrolling the grid to it. It wins over the kept place, and becomes it.
    function wbReveal(tid, smooth) {
      const cell = shlPanelEl('live:' + tid);
      if (!cell) return null;
      if (paneFull.key && paneFull.key !== 'live:' + tid) setPaneFull(null, false);
      wbScrollWant = null; wbFullWant = '';
      if (isPhone() || shlNarrowOn) shlShowCell('live:' + tid);
      else { focusTerm(tid); try { cell.scrollIntoView({ block: 'center', inline: 'nearest', behavior: smooth ? 'smooth' : 'auto' }); } catch { cell.scrollIntoView(); } }
      return cell;
    }
    function goToChat(sid) {
      const goTerm = terminals.find(t => String(t.id) === String(sid));
      if (!goTerm) return false;
      const reveal = () => {
        if (wbReveal(goTerm.id)) { const v = chatViews.get(goTerm.id); if (v && v.focus) v.focus(); }
      };
      // A worktree's chat: where it shows now, else its project's workbench (a chat) or its own (a terminal).
      const home = chatHome(goTerm);
      wbPlaceAim(home, goTerm.id);
      if (home && lc(home) !== lc(currentProject)) {
        Promise.resolve(isWtAlias(home) ? goFolder(home) : selectProject(home)).then(() => requestAnimationFrame(reveal));
      } else {
        switchTab('workbench');
        reveal();
      }
      return true;
    }
    // Tell the phone app which chats are actually on screen, so it can take
    // their notifications down: a notification for a chat you are reading is
    // only clutter. "On screen" is measured, not assumed. On a phone the
    // chats of a project are stacked, and one further down the page has not
    // been seen just because it exists.
    if (appBridge() && appBridge().seen) {
      setInterval(() => {
        if (document.visibilityState !== 'visible' || currentTab !== 'workbench') return;
        for (const id of chatViews.keys()) {
          const cell = document.querySelector('[data-cellkey="live:' + id + '"]');
          if (!cell) continue;
          const r = cell.getBoundingClientRect();
          const shown = Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0);
          if (r.height > 0 && shown / Math.min(r.height, window.innerHeight) >= 0.4) {
            try { appBridge().seen(String(id)); } catch (e) { /* the app's problem */ }
          }
        }
      }, 3000);
    }
    window.crundiOpenChat = (sid) => {
      let tries = 0;
      const attempt = () => {
        let done = false;
        try { done = goToChat(String(sid)); } catch (e) { done = false; }
        if (!done && ++tries < 24) setTimeout(attempt, 250);
      };
      attempt();
      return true;
    };
    // ─── Ask on the side (capability 'chat-aside') ───
    // A question answered from the conversation so far, without adding to it, even while Claude is working: the
    // compact page's sheet (crundi-chat-page.js), in the same words and states. A sheet on the phone, a centred
    // dialog wider.
    let shlAsideSt = { tid: '', q: '', asking: false, answer: null, error: null, seq: 0 };
    function shlAsideDraw(focus) {
      const sh = document.getElementById('shl-aside');
      if (!sh) return;
      const st = shlAsideSt;
      const host = sh.querySelector('.shl-sheet__body');
      host.textContent = '';
      const el = (tag, cls, text, parent) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; (parent || host).appendChild(n); return n; };
      const button = (label, cls, fn, parent) => { const b = el('button', 'ds-btn' + (cls ? ' ' + cls : ''), label, parent); b.type = 'button'; b.onclick = fn; return b; };
      if (!st.asking && st.answer === null && st.error === null) {
        el('div', 'shl-ask__why ds-t-desc', 'Ask about this chat without adding to it. It is answered from the conversation so far, even while Claude is working.');
        const comp = el('div', 'ds-composer shl-ask__comp');
        const box = el('textarea', 'ds-composer__text', null, comp);
        box.value = st.q; box.placeholder = 'Your question'; box.maxLength = 2000; box.setAttribute('aria-label', 'Your question');
        const row = el('div', 'shl-ask__row');
        button('Close', 'ds-btn--ghost', () => CrundiDS.closeSheet(), row);
        const go = button('Ask', 'ds-btn--primary', () => shlAsideAsk(box.value), row);
        go.disabled = !box.value.trim();
        box.addEventListener('input', () => { st.q = box.value; go.disabled = !box.value.trim(); });
        box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && box.value.trim()) { e.preventDefault(); shlAsideAsk(box.value); } });
        if (focus) requestAnimationFrame(() => { try { box.focus(); } catch { /* not yet */ } });
        return;
      }
      el('div', 'shl-ask__q ds-t-desc', st.q);
      if (st.error !== null) el('div', 'shl-ask__err ds-t-desc', st.error);
      else if (st.answer === null) {
        // The shared spinner while it is asked, as Android's sheet (F305); it turns only while this line shows.
        const w = el('div', 'shl-ask__wait ds-t-meta');
        el('span', 'ds-spin', null, w);
        el('span', null, 'Asking\u2026 this can take a few seconds', w);
      } else {
        // The answer as Markdown, as the chat draws Claude's words (the chat's own safe renderer, which escapes
        // everything first), where this page has it; as plain text otherwise (F305).
        const md = window.CrundiChat && typeof window.CrundiChat.md === 'function' ? window.CrundiChat.md : null;
        const a = el('div', 'shl-ask__a' + (md ? ' ds-md' : ''), md ? null : st.answer);
        if (md) {
          a.innerHTML = md(st.answer);
          // A file path is a button in the chat (it opens the file there); here it is only words, shown as code.
          a.querySelectorAll('.cc-path').forEach((n) => { n.classList.remove('cc-path'); n.removeAttribute('title'); n.removeAttribute('data-path'); n.classList.add('ds-md__path'); });
        }
      }
      const foot = el('div', 'shl-ask__row');
      el('span', 'shl-ask__note ds-t-meta', 'Not added to the conversation', foot);
      if (st.answer !== null || st.error !== null) button('Ask another', 'ds-btn--ghost', () => { const keep = st.error !== null ? st.q : ''; shlAsideSt = { tid: st.tid, q: keep, asking: false, answer: null, error: null, seq: st.seq }; shlAsideDraw(true); }, foot);
      button('Close', '', () => CrundiDS.closeSheet(), foot);
    }
    function shlAsideOpen(tid) {
      if (!window.CrundiDS || !tid) return;
      const t = terminals.find(x => x.id === tid);
      const sh = shlSheet('shl-aside', 'Ask on the side');
      sh.classList.add('shl-sheet--dialog', 'shl-ask');
      const st = shlAsideSt;
      // The same chat keeps a question being asked, or one typed and not asked; another chat starts clean.
      if (st.tid !== tid) shlAsideSt = { tid, q: '', asking: false, answer: null, error: null, seq: st.seq + 1 };
      else if (!st.asking) shlAsideSt = { tid, q: st.answer === null && st.error === null ? st.q : '', asking: false, answer: null, error: null, seq: st.seq };
      sh.setAttribute('aria-label', 'Ask on the side' + (t && t.title ? ': ' + t.title : ''));
      shlAsideDraw(true);
      CrundiDS.openSheet(sh);
    }
    function shlAsideAsk(q) {
      q = String(q || '').trim();
      if (!q) return;
      const tid = shlAsideSt.tid, mine = shlAsideSt.seq + 1;
      shlAsideSt = { tid, q, asking: true, answer: null, error: null, seq: mine };
      shlAsideDraw(false);
      apiFetch('/api/ui-sessions/' + encodeURIComponent(tid) + '/aside', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question: q }) })
        .then((r) => (r.status === 404 || r.status === 405) ? { ok: false, error: 'This server does not support side questions. Update the server to use it.' } : r.json())
        .then((d) => {
          if (shlAsideSt.seq !== mine) return;
          shlAsideSt.asking = false;
          if (d && d.ok && typeof d.answer === 'string') shlAsideSt.answer = d.answer; else shlAsideSt.error = (d && d.error) || 'No answer';
          shlAsideDraw(false);
        })
        .catch(() => { if (shlAsideSt.seq !== mine) return; shlAsideSt.asking = false; shlAsideSt.error = 'Could not ask: check the connection and try again.'; shlAsideDraw(false); });
    }
    // Open as a bubble (the phone app, NATIVE_CAN 'bubble'): a row of the chat's "…" (liveMoreRows).
    function nativeChatRows(t) {
      return t.kind === 'ui' && NATIVE_CAN.indexOf('bubble') >= 0 ? [{ icon: 'message-circle', title: 'Open as a bubble', tip: 'Open this chat as a floating bubble', act: 'chat-bubble', data: { tid: t.id } }] : [];
    }

    // ─── Secrets pre-authorised for one chat ───
    // The dialog and the PIN prompt's choice are app/vendor/crundi-chat-secrets.js,
    // shared with the compact chat page. Offered only when the server lists
    // 'chat-secret-preauth', to the owner, on the owner's own chats.
    let chatSecretsReady = false;
    function chatSecretsInit() {
      const CS = window.CrundiChatSecrets;
      if (!CS || userRole === 'collaborator') return;
      if (!chatSecretsReady) {
        chatSecretsReady = true;
        CS.configure({ apiFetch, toast });
        CS.onChange(paintChatSecretBtns);
      }
      CS.supported().then((yes) => { if (yes) CS.load(); paintChatSecretBtns(); });
    }
    function chatSecretsFor(t) {
      const CS = window.CrundiChatSecrets;
      return !!(CS && CS.isSupported() && userRole !== 'collaborator' && t && t.kind === 'ui' && !t.collaborator);
    }
    // Who named a pane. The mark shows for a title the person typed; "Let Claude
    // name it" is offered for one that is held (typed, or from a save that
    // does not say who typed it), where there is a Claude to name it.
    const TBY_MARK_TITLE = 'You named this. Claude will not rename it.';
    function tbyMarked(t) { return !!t && t.titleBy === 'person'; }
    function tbyOffered(t) { return !!t && (t.titleBy === 'person' || t.titleBy === 'unknown') && !t.shellOnly && t.kind !== 'parked' && userRole !== 'collaborator' && !t.collaborator; }
    async function letClaudeNameIt(id) {
      const t = terminals.find(x => x.id === id);
      try {
        const r = await apiFetch(cellApiBase(id) + '/auto-title', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
        const d = await r.json();
        if (!d.ok) { toast(d.error || 'Could not give the title back to Claude', 'error'); return; }
        if (t) { t.titleBy = d.titleBy || 'auto'; t.title = d.title || t.title; t.longTitle = d.long || ''; }
        const cell = document.querySelector('#term-grid .term-cell[data-tid="' + id + '"]');
        if (cell && t) updateCellHead(cell, t);
        toast(d.when === 'now' ? 'Claude named it: ' + (d.long || d.title) : (t && t.kind === 'ui' ? 'Claude will name it when its next turn ends' : 'Claude will name it when Claude Code next shows a title'), 'success');
      } catch (err) { toast('Could not give the title back to Claude: ' + err.message, 'error'); }
    }
    // Secrets for this chat: a ds-ib with its count among the chat header's tools (a row, with the count, where the
    // header folds it away). Hidden for a collaborator, and while the server does not offer it.
    function chatSecretsBtnHtml(t) {
      if (!window.CrundiChatSecrets || userRole === 'collaborator' || t.collaborator) return '';
      return '<button type="button" class="ds-ib ds-ib--count ds-ph__tool chat-secrets-btn" data-action="chat-secrets" data-tid="' + t.id + '" data-ic="key" data-label="Secrets for this chat" data-value="" title="Secrets for this chat" aria-label="Secrets for this chat"' + (chatSecretsFor(t) ? '' : ' hidden') + '>'
        + ic('key') + '<span class="ds-ib__n ds-mono"></span></button>';
    }
    function paintChatSecretBtns() {
      const CS = window.CrundiChatSecrets;
      document.querySelectorAll('.chat-secrets-btn').forEach((b) => {
        const t = terminals.find(x => x.id === b.dataset.tid);
        const on = chatSecretsFor(t);
        if (b.hidden === on) b.hidden = !on;
        if (!on) return;
        const n = CS.grants(b.dataset.tid).length;
        const cnt = b.querySelector('.ds-ib__n');
        if (cnt && cnt.textContent !== (n ? String(n) : '')) cnt.textContent = n ? String(n) : '';
        if (b.dataset.value !== (n ? String(n) : '')) b.dataset.value = n ? String(n) : '';
        const label = n ? 'Secrets for this chat, ' + n : 'Secrets for this chat';
        if (b.getAttribute('aria-label') !== label) { b.setAttribute('aria-label', label); b.title = n ? n + ' secret' + (n === 1 ? '' : 's') + ' pre-authorised for this chat' : 'Pre-authorise secrets for this chat'; }
      });
    }

    // ─── The live chat and terminal headers (phase 2, Web chat: docs/build/redesign-2.md 3.6, Q11 to Q13) ───
    // panelHeadHtml's one header: the kind's icon (the drag handle), the title (click to rename; the pencil when
    // the person named it), the kind ("Chat" or "Terminal", with the PC, whose chat it is, "Factory"), the state
    // (Q4's dot and Q12's word: Working, Needs input, Waiting, Exited; no timer), then the per-panel tools (a chat:
    // the plan pill, Secrets, Text size; a terminal: Text size), "…" (Q11: Split right, Split down, Move left,
    // Move right, Rename, Let Claude name it, Open as a bubble, Bring changes back), Pin, Full screen and the
    // two-step Close. The chat folds by the design's numbers (Q13) in the Live panel headers block of the CSS.
    // What a chat waits on, as a header state (D14, D15): "Needs input" when it waits on the owner (a permission, a
    // question, the plan, homepool, the PC), "Waiting" on a background task or the usage limit; the --warn dot in
    // both, no timer, the wait's words as the tooltip. Android's ChatWaitingOn.stateWord says the same.
    function chatWaitState(w) {
      const onYou = w.kind !== 'task' && w.kind !== 'limit';
      return { st: onYou ? 'input' : 'waiting', word: onYou ? 'Needs input' : 'Waiting', tip: chatWaitWords(w) };
    }
    function chatWaitOf(t) {
      const lv = t && t.kind === 'ui' ? chatLive.get(t.id) : null;
      const w = lv && lv.waiting !== undefined ? lv.waiting : ((t && t.waitingOn) || null);
      return t && t.kind === 'ui' && t.status !== 'exited' && w && w.words ? w : null;
    }
    function liveState(t) {
      if (t.status === 'exited') return { st: 'exited', word: 'Exited' };
      let as = t.agentState || 'idle';
      // Phase 3: a chat's own view says first whether it works (its events come before the state push), since when
      // (D15's timer) and what it waits on (chatWaitState).
      const lv = t.kind === 'ui' ? chatLive.get(t.id) : null;
      if (lv && lv.state) as = lv.state === 'working' ? 'working' : (as === 'working' ? 'idle' : as);
      const w = chatWaitOf(t);
      if (w) return chatWaitState(w);
      if (as === 'working') return { st: 'working', word: 'Working', since: (lv && lv.since) || Number(t.workingSince) || 0 };
      if (as === 'needs-input') return { st: 'input', word: 'Needs input' };
      if (as === 'waiting') return { st: 'waiting', word: 'Waiting' };
      return { st: 'running', word: '' };   // idle: the still green dot alone
    }
    function liveMoreRows(t) {
      const rows = shlPaneMore();
      rows.push({ sep: true });
      rows.push({ icon: 'pencil', title: 'Rename', act: 'term-rename', data: { tid: t.id } });
      if (tbyOffered(t)) rows.push({ icon: 'zap', title: 'Let Claude name it', tip: 'You give this title back, and Claude names it again', act: 'title-auto', data: { tid: t.id } });
      // The icon of a chat or a Claude terminal (3.13): part X's picker (window.CrundiChatIcons), only where the
      // server lists 'chat-icons'; without the picker the row is left out.
      if ((t.kind === 'ui' ? (userRole !== 'collaborator' || t.collaborator) : !t.shellOnly)) rows.push({ icon: 'smile', title: 'Icon…', tip: t.kind === 'ui' ? 'Choose this chat\u2019s icon' : 'Choose this terminal\u2019s icon', act: 'chat-icon', data: { tid: t.id }, need: 'icons', cap: 'chat-icons', capOff: true });
      for (const r of nativeChatRows(t)) rows.push(r);
      const pc = t.pc && t.where ? t.pc : null;
      if (pc) rows.push({ icon: 'download', title: pc.pulling ? 'Bringing changes back from ' + (pc.name || 'the PC') + ': see how far it is' : 'Bring changes back from ' + (pc.name || 'the PC'), act: 'chat-pc-pull', data: { tid: t.id } });
      // Ask on the side, as Android's pane menu and the compact page have it: last of the chat's own rows, before
      // Close. Only where the server lists 'chat-aside' (shlPanelMore drops a row whose cap is not listed).
      if (t.kind === 'ui' && t.status !== 'exited') rows.push({ icon: 'message-square', title: 'Ask on the side', act: 'chat-aside', data: { tid: t.id }, cap: 'chat-aside' });
      return rows;
    }
    function liveFontBtnHtml(t) {
      // Its value is the pane's size, for its row where it folds; kept up to date by applyCellFont.
      return '<button type="button" class="ds-ib ds-ph__tool shl-lh-font" data-action="lh-font" data-tid="' + t.id + '" data-ic="type" data-value="' + cellFont(t.id, t.kind === 'ui' ? 'chat' : 'term') + ' px" title="Text size" aria-label="Text size" aria-haspopup="menu" aria-expanded="false"><span class="shl-ph__txt">Aa</span></button>';
    }
    // ─── Phase 3: what a chat tells its header (docs/build/redesign-3.md 3.7, 3.8) ───
    // A mounted chat says what it has of agents and background commands (onAgents), whether it works and since when
    // (onState), and what it waits on (onWaiting); the page's socket hands over its session id and its cost (D10).
    // Kept here per chat, so a header drawn again draws the same.
    const chatLive = new Map();
    function chatLiveOf(tid) {
      let v = chatLive.get(tid);
      if (!v) { v = { agents: null, state: '', since: 0, waiting: undefined, sid: '', cost: 0 }; chatLive.set(tid, v); }
      return v;
    }
    // Agents, then Background commands (O3b): two icon buttons with a count, hidden at 0, the live green dot after
    // the count while one of its kind runs. They never fold on a desktop; on the phone the "…" carries one mark.
    const AG_KINDS = [
      { kind: 'agent', part: 'agents', icon: 'network', name: 'Agents', row: 'Agents' },
      { kind: 'task', part: 'tasks', icon: 'terminal', name: 'Background commands', row: 'Background commands' },
    ];
    function chatAgBtnHtml(t, k) {
      const lv = chatLive.get(t.id), p = lv && lv.agents ? lv.agents[k.part] : null, n = p ? p.n : 0;
      return '<button type="button" class="ds-ib ds-ib--count shl-ph-ag" data-action="chat-agents" data-tid="' + escHtml(t.id) + '" data-kind="' + k.kind + '" aria-haspopup="dialog" aria-expanded="false"'
        + ' title="' + escHtml(n ? p.label : k.name) + '" aria-label="' + escHtml(k.name + (n ? ': ' + p.label : '')) + '"' + (n ? '' : ' hidden') + '>'
        + ic(k.icon) + '<span class="ds-ib__n ds-mono">' + (n ? n : '') + '</span><span class="ds-dot ds-dot--ok is-live" aria-hidden="true"' + (p && p.running ? '' : ' hidden') + '></span></button>';
    }
    // The two buttons and the phone's mark, each written only when it changed (rule 2).
    function chatAgPaint(head, tid) {
      if (!head) return;
      const lv = chatLive.get(tid), s = lv ? lv.agents : null;
      for (const k of AG_KINDS) {
        const b = head.querySelector('.shl-ph-ag[data-kind="' + k.kind + '"]');
        if (!b) continue;
        const p = s ? s[k.part] : null, n = p ? p.n : 0;
        if (b.hidden !== !n) b.hidden = !n;
        const num = b.querySelector('.ds-ib__n');
        if (num && num.textContent !== (n ? String(n) : '')) num.textContent = n ? String(n) : '';
        const dot = b.querySelector('.ds-dot'), run = !!(p && p.running);
        if (dot && dot.hidden === run) dot.hidden = !run;
        const tip = n ? p.label : k.name;
        if (b.title !== tip) b.title = tip;
        const al = k.name + (n ? ': ' + p.label : '');
        if (b.getAttribute('aria-label') !== al) b.setAttribute('aria-label', al);
      }
      // O3e: on the phone the "…" carries one mark, live green while any runs, --t3 when all listed have finished.
      const fold = head.querySelector('.ds-ph__fold');
      if (!fold) return;
      const any = !!s && s.agents.n + s.tasks.n > 0, live = !!s && s.agents.running + s.tasks.running > 0;
      let mk = fold.querySelector('.shl-ph__mk');
      if (!mk && !any) return;
      if (!mk) { mk = document.createElement('span'); mk.setAttribute('aria-hidden', 'true'); fold.appendChild(mk); }
      const c = 'ds-dot ds-dot--rail shl-ph__mk ' + (live ? 'ds-dot--ok is-live' : 'ds-dot--idle');
      if (mk.className !== c) mk.className = c;
      if (mk.hidden === any) mk.hidden = !any;
      const fl = 'More' + (live ? ', agents or commands running' : any ? ', agents or commands finished' : '');
      if (fold.getAttribute('aria-label') !== fl) fold.setAttribute('aria-label', fl);
    }
    // A chat's view: the workbench's, else the run screen's docked copy (3.4.4), which carries the same header.
    function chatViewOf(tid) { return chatViews.get(tid) || facDockViews.get(tid) || null; }
    // The docked Director chat (a run screen's right column, 3.4.4): its element and its header.
    function facDockOf(tid) { return document.querySelector('.fac-dchat[data-tid="' + CSS.escape(tid) + '"]'); }
    function facDockHead(tid) { const el = facDockOf(tid); return el ? el.querySelector(':scope > .term-head') : null; }
    // Every header a chat has on the page (the workbench's and the dock's), for what paints them all.
    function chatHeadsOf(tid) {
      const grid = document.getElementById('term-grid');
      const cell = grid && grid.querySelector('[data-cellkey="live:' + CSS.escape(tid) + '"]');
      return [cell ? cell.querySelector(':scope > .term-head') : null, facDockHead(tid)].filter(Boolean);
    }
    // The header a chat's popovers hang on: the one on screen (the dock's while a run screen shows it).
    function chatHeadOf(tid) {
      const heads = chatHeadsOf(tid);
      return heads.find((h) => h.offsetParent !== null) || heads[0] || null;
    }
    function chatRepaint(tid) {
      const t = terminals.find((x) => x.id === tid);
      const grid = document.getElementById('term-grid');
      const cell = grid && grid.querySelector('[data-cellkey="live:' + CSS.escape(tid) + '"]');
      if (t && cell) updateCellHead(cell, t);
      const dock = facDockOf(tid);
      if (t && dock) updateCellHead(dock, t);
      // The phone strip's chip says the same state (drawn only when its signature changed).
      shlStripSync();
      chatClockTick();
    }
    // What it waits on, as the header's tooltip says it (the words are the server's, 2.4).
    function chatWaitWords(w) { return w && w.words ? w.words + (w.more ? ' and ' + w.more + ' more' : '') : ''; }
    // A press on the wait line that points outside the log (3.2.6): a background task opens the Commands list, the
    // usage limit the usage meters, a prompt on a PC the Workers tab. (A card in the log the chat finds itself.)
    // Where a chat's popover (Agents, Commands, Secrets) opens: its own header button when that shows, else the
    // header's "…" when that shows (the tool folded into it), else nothing: a bottom sheet (the phone).
    function chatPopTrigger(tid, own) {
      if (own && own.offsetParent !== null) return own;
      const head = chatHeadOf(tid);
      const fold = head && !isPhone() ? head.querySelector(':scope > .ds-ph__tools .ds-ph__fold') : null;
      return fold && fold.offsetParent !== null ? fold : null;
    }
    function chatWaitOpen(tid, w) {
      if (!w) return;
      const view = chatViewOf(tid);
      if (w.kind === 'task' && view && view.openAgents) {
        const h = chatHeadOf(tid), b = h && h.querySelector('.shl-ph-ag[data-kind="task"]');
        view.openAgents('task', chatPopTrigger(tid, b));
        return;
      }
      if (w.kind === 'limit') { openUsageModal(); return; }
      if (w.kind === 'pc') switchTab('workers');
      // A factory's Director waits on the person (D4): the run screen at the item's card, in its Director's chat,
      // where the permission or the Ask is answered (the card is brought up in place when that screen shows already).
      if (w.kind === 'factory' && w.target && w.target.runId && userRole !== 'collaborator') {
        if (window.CrundiFactoryBench && window.CrundiFactoryBench.openRunAt) window.CrundiFactoryBench.openRunAt(factoryCtx(), w.target.runId, { id: w.target.id || '' });
        else { switchTab('factories'); loadFactoriesTab(); if (factoriesView) factoriesView.openRun(w.target.runId); }
      }
    }

    // ─── The header's timer (D15): "Working 0:42" ───
    // One shared timer for every chat and terminal header, once a second, running only while a header that is shown
    // (its panel on screen, the page in front) counts a working chat. A header that comes back into view (another
    // tab, a panel shown again) starts it again through the observer; nothing runs while all are still.
    function chatClock(ms) {
      const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60;
      return (h ? h + ':' + (m < 10 ? '0' : '') + m : String(m)) + ':' + (x < 10 ? '0' : '') + x;
    }
    let chatClockTimer = 0;
    function chatClockTick() {
      clearTimeout(chatClockTimer);
      chatClockTimer = 0;
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      let any = false;
      document.querySelectorAll('#term-grid .term-head .ds-ph__state[data-since], .fac-dchat > .term-head .ds-ph__state[data-since]').forEach((st) => {
        const since = Number(st.dataset.since) || 0;
        if (!since || st.offsetParent === null) return;   // a hidden panel or tab is not drawn
        any = true;
        const tm = st.querySelector('.shl-ph__time'), txt = chatClock(now - since);
        if (tm && tm.textContent !== txt) tm.textContent = txt;
      });
      // The phone's shown chip says it too, as its header does not show there (owner's try, issue 5).
      document.querySelectorAll('#shl-strip .ds-chip__time[data-since]').forEach((tm) => {
        const since = Number(tm.dataset.since) || 0;
        if (!since || tm.offsetParent === null) return;
        any = true;
        const txt = chatClock(now - since);
        if (tm.textContent !== txt) tm.textContent = txt;
      });
      if (any) chatClockTimer = setTimeout(chatClockTick, 1000 - (Date.now() % 1000) + 5);
    }
    const chatClockSeen = window.IntersectionObserver ? new IntersectionObserver((list) => { if (list.some((x) => x.isIntersecting)) chatClockTick(); }) : null;
    document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'hidden') chatClockTick(); });

    // ─── The chat's own rows in its "…" (3.7.6) and the phone's sheet (3.8) ───
    // Worked out as the menu opens, from the chat itself: the session id and cost (D10), Context (the phone), Agents
    // and Background commands (the phone), Scheduled messages, Enter sends (the phone, or where the bar folded its
    // hint), Stop Claude while it works, Put away. shlPanelMore puts them in 3.8's order.
    function chatCtxHtml(c) {
      const span = document.createElement('span');
      if (window.CrundiDS && CrundiDS.ctx) CrundiDS.ctx(span, { tokens: c.tokens, window: c.window, compactAt: c.compactAt, long: true });
      return '<span class="ds-sheet__value">' + span.outerHTML + '</span>';
    }
    function chatSidShort(sid) { return String(sid || '').slice(0, 8); }
    function chatCostText(cost) { return cost > 0 ? '$' + Number(cost).toFixed(4) : ''; }
    const CHAT_ENTER_DESC = 'When off, Enter makes a new line';
    function chatOwnRows(cell, phone) {
      const tid = cell.dataset.tid || '';
      const t = terminals.find((x) => x.id === tid);
      const view = chatViewOf(tid);
      const lv = chatLive.get(tid) || {};
      const out = { info: [], top: [], mid: [], sid: [], end: [] };
      if (!t) return out;
      const running = t.status !== 'exited';
      // D10: the desktop menu's info row "Session 1a2b3c4d · $0.4210" heads it; the phone's sheet has "Copy session
      // id" after Enter sends instead (3.8): the id mono on the right, the cost as its second line, as the compact
      // page and Android draw it (shared/agreed-chat-sheet-rows.md). A press copies the id either way.
      if (lv.sid) {
        const cost = chatCostText(lv.cost);
        if (phone) out.sid.push({ icon: 'copy', title: 'Copy session id', descHtml: cost ? '<span class="ds-mono">' + escHtml(cost) + '</span> so far' : '', value: chatSidShort(lv.sid), mono: true, act: 'chat-sid', data: { tid } });
        else out.info.push({ icon: 'copy', title: 'Session ' + chatSidShort(lv.sid) + (cost ? ' · ' + cost : ''), tip: 'Copy the session id', act: 'chat-sid', data: { tid } });
      }
      // Context: in the phone's sheet, and in a desktop menu once the composer's meter has folded (a panel under
      // 520, F75), so a narrow panel still shows how full it is.
      const meter = cell.querySelector('.ds-composer__bar > .ds-ctx');
      if (view && view.context && (phone || (meter && !meter.hidden && getComputedStyle(meter).display === 'none'))) {
        const c = view.context();
        if (c && (c.tokens > 0 || c.window > 0)) out.top.push({ icon: 'layers', title: 'Context', valueHtml: chatCtxHtml(c), act: 'chat-ctx', data: { tid }, keep: true });
      }
      if (phone && lv.agents) {
        for (const k of AG_KINDS) {
          const p = lv.agents[k.part];
          if (!p || !p.n) continue;
          out.top.push({ icon: k.icon, title: k.row, valueHtml: '<span class="ds-sheet__value"><span class="ds-mono">' + p.n + '</span>' + (p.running ? '<span class="ds-dot ds-dot--ok is-live" role="img" aria-label="' + p.running + ' running"></span>' : '') + '</span>', tip: p.label, act: 'chat-agents', data: { tid, kind: k.kind } });
        }
      }
      if (view && view.openScheduled) {
        const n = view.scheduledCount ? view.scheduledCount() : 0;
        out.mid.push({ icon: 'clock', title: 'Scheduled messages', value: n ? String(n) : '', mono: true, act: 'chat-sched', data: { tid } });
      }
      const keys = cell.querySelector('.ds-keys-tg');
      if (view && view.enterSends && running && (phone || (keys && getComputedStyle(keys).display === 'none'))) {
        // One description on every client and width, true on a phone too (shared/agreed-chat-sheet-rows.md).
        out.mid.push({ icon: 'corner-down-left', title: 'Enter sends', desc: CHAT_ENTER_DESC, act: 'chat-enter', data: { tid }, check: !!view.enterSends(), keep: true });
      }
      if (running && (lv.state === 'working' || t.agentState === 'working')) out.end.push({ icon: 'stop', title: 'Stop Claude', tip: 'Stop this turn (press twice)', act: 'chat-stop', data: { tid }, keep: true });
      if (running && userRole !== 'collaborator' && !t.collaborator && !(t.factory && t.factory.role === 'manager')) out.end.push({ icon: 'archive', title: 'Put away', tip: 'End its Claude now and keep it to resume later', act: 'chat-park', data: { tid } });
      return out;
    }
    // A two-press row (Stop Claude): the first press arms it for 3 s, the second acts.
    function chatArm(row, words, then) {
      if (!row) { then(); return; }
      if (row.dataset.armed === '1') { row.dataset.armed = ''; row.classList.remove('is-armed'); then(); return; }
      const t = row.querySelector('.shl-row__title, .ds-mi__title');
      const was = t ? t.textContent : '';
      row.dataset.armed = '1';
      row.classList.add('is-armed');
      if (t) t.textContent = (row.classList.contains('ds-sheet__row') ? 'Tap ' : 'Click ') + words;
      setTimeout(() => { if (row.isConnected && row.dataset.armed === '1') { row.dataset.armed = ''; row.classList.remove('is-armed'); if (t) t.textContent = was; } }, CLOSE_ARM_MS);
    }
    async function chatStop(tid) {
      try {
        const r = await apiFetch('/api/ui-sessions/' + encodeURIComponent(tid) + '/interrupt', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
        const d = await r.json().catch(() => ({}));
        if (d && d.ok === false) toast(d.error || 'Could not stop Claude', 'error'); else toast('Stopped');
      } catch { toast('Could not stop Claude', 'error'); }
    }
    async function chatPark(tid) {
      try {
        const r = await apiFetch('/api/panes/' + encodeURIComponent(tid) + '/park', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
        if (r.status === 404 || r.status === 405) { toast('This server does not support putting a chat away. Update the server to use it.', 'error'); return; }
        const d = await r.json().catch(() => ({}));
        if (!d || d.ok === false) toast((d && d.error) || 'Could not put it away', 'error'); else toast('Put away. Resume it from the workbench.');
      } catch { toast('Could not put it away', 'error'); }
    }
    // The socket's frames for a chat, read for what the "…" info row says (D10): its session id and its cost.
    function chatLiveFromWs(tid, session, ev) {
      const lv = chatLiveOf(tid);
      if (session) {
        if (session.sessionId) lv.sid = session.sessionId;
        if (typeof session.totalCostUsd === 'number') lv.cost = session.totalCostUsd;
        if (session.waitingOn !== undefined && lv.waiting === undefined) lv.waiting = session.waitingOn || null;
      }
      if (ev) {
        if (ev.type === 'init' && ev.sessionId) lv.sid = ev.sessionId;
        if (ev.type === 'meta' && typeof ev.totalCostUsd === 'number') lv.cost = ev.totalCostUsd;
        // A new icon picked here or elsewhere shows at once, before the next state push carries it.
        if (ev.type === 'meta' && ev.icon !== undefined) {
          const t = terminals.find(x => x.id === tid);
          if (t && chatIconSig(t) !== chatIconSig({ icon: ev.icon })) { t.icon = ev.icon && ev.icon.name ? ev.icon : undefined; const cell = document.querySelector('#term-grid .term-cell[data-cellkey="live:' + CSS.escape(tid) + '"]'); if (cell) updateCellHead(cell, t); if (typeof shlStripSync === 'function') shlStripSync(); }
        }
      }
    }

    // A chat's own icon (3.13, capability 'chat-icons'): drawn before its title wherever the title shows, at 15 in a
    // header and 13 in the strip and the jump list; '' when it has none, so the kind's icon stays.
    function chatIconHtml(t, size) {
      const icon = t && t.icon;
      return icon && icon.name && window.CrundiDS && CrundiDS.chatIcon ? CrundiDS.chatIcon(icon, size || 15) : '';
    }
    function chatIconSig(t) { const i = t && t.icon; return i && i.name ? i.name + '/' + (i.color || '') : ''; }
    function chatIconEl(t, size) { const h = chatIconHtml(t, size); if (!h) return null; const tp = document.createElement('template'); tp.innerHTML = h; return tp.content.firstChild; }

    function headHtmlLive(t) {
      const isChat = t.kind === 'ui';
      const buttons = isChat
        ? [{ raw: planTagHtml(t) }, { raw: chatAgBtnHtml(t, AG_KINDS[0]) }, { raw: chatAgBtnHtml(t, AG_KINDS[1]) }, { raw: chatSecretsBtnHtml(t) }, { raw: liveFontBtnHtml(t) }]
        : [{ raw: liveFontBtnHtml(t) }];
      return panelHeadHtml({
        icon: isChat ? 'message-square' : 'terminal', iconHtml: chatIconHtml(t, 15), iconSig: chatIconSig(t),
        title: { text: t.title || (isChat ? 'Chat' : 'Terminal'), act: 'term-rename', data: { tid: t.id }, tip: 'Click to rename', long: t.longTitle || '', cls: 'term-title', mark: tbyMarked(t) },
        tagHtml: wtTagHtml(t),
        kind: { html: '<span class="term-kind-tag">' + (isChat ? 'Chat' : 'Terminal') + '</span>' },
        state: liveState(t),
        buttons, more: liveMoreRows(t), pin: true, full: true,
        close: { act: 'term-close', data: { tid: t.id }, label: isChat ? 'Close chat' : 'Close terminal' },
      });
    }

    // ─── The Director's chat docked in a run screen (phase 7a, 3.4.4) ───
    // The chat panel itself: the live chat header's tools (the plan pill, Agents, Background commands, Secrets, Text
    // size), its "…" rows (with Bring changes back and Ask on the side), Pin, Full screen and Close, titled by its role
    // (crown, "Director", the run and its mono id). Split and Move are the workbench's own; Open in the workbench
    // takes their place. updateCellHead keeps it current with the workbench's header (head.dataset.dock).
    function facDockMoreRows(t) {
      const rows = liveMoreRows(t).filter((r) => r.act !== 'pane-split' && r.act !== 'pane-move');
      while (rows.length && rows[0].sep) rows.shift();
      return [{ icon: 'dock', title: 'Open in the workbench', act: 'fac-dock-open', data: { tid: t.id } }].concat(rows.length ? [{ sep: true }] : [], rows);
    }
    function facDockRunHtml(run) {
      return '<span class="fac-idn">' + escHtml(run.name || 'Factory') + (run.id ? ',' : '') + '</span>' + (run.id ? '<span class="fac-idk"> <span class="ds-mono">' + escHtml(run.id) + '</span></span>' : '');
    }
    function headHtmlDock(t, run) {
      const buttons = [{ raw: planTagHtml(t) }, { raw: chatAgBtnHtml(t, AG_KINDS[0]) }, { raw: chatAgBtnHtml(t, AG_KINDS[1]) }, { raw: chatSecretsBtnHtml(t) }, { raw: liveFontBtnHtml(t) }];
      return panelHeadHtml({
        icon: 'crown', title: { text: 'Director', tip: t.title || '', cls: 'fac-dchat__role' },
        kind: { html: '<span class="term-kind-tag fac-dchat__run">' + facDockRunHtml(run || {}) + '</span>' },
        state: liveState(t), buttons, more: facDockMoreRows(t), pin: true, full: true,
        close: { act: 'fac-dock-close', data: { tid: t.id }, label: 'Close the Director’s chat', tip: 'Close the Director’s chat (the run screen brings it back)' },
      });
    }
    // Rename from the dock: its header shows the role, so the chat's name is asked for in the shared form.
    async function facDockRename(id) {
      const t = terminals.find((x) => x.id === id);
      const cur = (t && t.title) || 'Chat';
      const got = await CrundiDS.form({ title: 'Rename chat', okLabel: 'Rename', required: 'name', fields: [{ name: 'name', label: 'Name', value: cur, select: true }] });
      const v = String((got && got.name) || '').trim();
      if (!v || v === cur) return;
      if (t) { t.title = v; t.longTitle = ''; t.titleBy = 'person'; }
      try { await apiFetch(cellApiBase(id) + '/rename', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: v }) }); } catch { /* ignore */ }
      updateLiveCellHeads();
    }

    function updateCellHead(el, t) {
      const head = el.querySelector(':scope > .term-head');
      if (!head || !head.classList.contains('ds-ph')) return;
      // The run screen's docked Director chat (3.4.4) is titled by its role, not the chat's title.
      const docked = head.dataset.dock === '1';
      if (!docked) wtTagSync(head, t);
      // The title, unless it is being renamed (hidden while its field is out).
      const titleEl = head.querySelector('.ds-ph__title');
      if (titleEl && !titleEl.hidden && !docked) {
        const text = t.title || (t.kind === 'ui' ? 'Chat' : 'Terminal');
        if (titleEl.textContent !== text) titleEl.textContent = text;
        // The long form rides along as an attribute; CSS shows it where this header is wide enough.
        const long = t.longTitle || '';
        if ((titleEl.dataset.long || '') !== long) { if (long) titleEl.dataset.long = long; else delete titleEl.dataset.long; }
      }
      if (docked && titleEl && titleEl.title !== (t.title || '')) titleEl.title = t.title || '';
      const mark = head.querySelector('.ds-ph__mark');
      if (mark && titleEl && !titleEl.hidden && mark.hidden === tbyMarked(t)) mark.hidden = !tbyMarked(t);
      // The chat's icon, redrawn only when it changes (a pick on another screen arrives with the state).
      const icEl = head.querySelector('.ds-ph__ic');
      if (icEl && icEl.dataset.sig !== undefined && icEl.dataset.sig !== chatIconSig(t)) { icEl.dataset.sig = chatIconSig(t); icEl.innerHTML = chatIconHtml(t, 15) || ic(t.kind === 'ui' ? 'message-square' : 'terminal'); }
      // Q4's dot and Q12's word, redrawn only when the state changes.
      const ls = liveState(t);
      const stEl = head.querySelector('.ds-ph__state');
      if (stEl && stEl.dataset.sig !== phStateSig(ls)) stEl.outerHTML = phStateHtml(ls);
      // The "…" rows that come and go (Let Claude name it, Bring changes back and its progress).
      const fold = head.querySelector('.ds-ph__fold');
      if (fold) { const m = JSON.stringify(docked ? facDockMoreRows(t) : liveMoreRows(t)); if (fold.dataset.more !== m) fold.dataset.more = m; }
      // The kind: "Chat" or "Terminal", then whose chat it is, "Factory", the PC and what the PC said.
      const kindEl = head.querySelector('.ds-ph__kind');
      const kindTag = kindEl && kindEl.querySelector('.term-kind-tag');
      if (kindTag) {
        // A collaborator's chat, on the owner's screen: say whose it is. The owner can still type into it; what
        // they send runs in the collaborator's sandbox and counts toward the collaborator's tokens.
        let ctag = kindEl.querySelector('.term-collab-tag');
        const whose = t.kind === 'ui' && userRole !== 'collaborator' && t.collaborator ? (t.collaborator.name || 'Collaborator') : '';
        if (!whose) { if (ctag) ctag.remove(); }
        else {
          if (!ctag) { ctag = document.createElement('span'); ctag.className = 'term-collab-tag'; kindTag.after(ctag); }
          if (ctag.textContent !== whose) ctag.textContent = whose;
          // Each written only when it changed (rule 2: a state push every few seconds is mostly the same, F272, F290).
          const ctip = whose + '’s chat (outside collaborator). You can type here; it runs in their sandbox and counts toward their tokens.';
          if (ctag.title !== ctip) ctag.title = ctip;
        }
        // A factory's Director: this chat is the run's control point, and it cannot be closed while the run is going.
        let ftag = kindEl.querySelector('.term-factory-tag');
        const isFactory = !docked && t.kind === 'ui' && !!(t.factory && t.factory.role === 'manager');
        if (!isFactory) { if (ftag) ftag.remove(); }
        else if (!ftag) {
          ftag = document.createElement('span'); ftag.className = 'term-factory-tag'; ftag.textContent = 'Factory';
          ftag.title = 'The Director of a factory run. It stays open while the run is going: stop the factory to close it.';
          (ctag || kindTag).after(ftag);
        }
        // A chat or a terminal on one of the owner's PCs: its name, "PC offline" while it is away, and a click
        // brings its changes back (the title says where); also the "…" row "Bring changes back from <PC>".
        let pctag = kindEl.querySelector('.term-pc-tag');
        const pc = t.pc && t.where ? t.pc : null;
        if (!pc) { if (pctag) pctag.remove(); }
        else {
          if (!pctag) { pctag = document.createElement('button'); pctag.type = 'button'; pctag.dataset.action = 'chat-pc-pull'; (ftag || ctag || kindTag).after(pctag); }
          // Each written only when it changed (rule 2, F272).
          if (pctag.dataset.tid !== t.id) pctag.dataset.tid = t.id;
          if (pctag.dataset.pc !== (pc.name || '')) pctag.dataset.pc = pc.name || '';
          // Busy while a pull is under way on the server (pc.pulling: started here, on another page or on the phone), and while the one-request fallback runs (data-busy).
          // (Written out in full where it is set: scripts/test-pc-pull-dialog.mjs reads this line.)
          if (pctag.className !== 'term-pc-tag' + (pc.online ? '' : ' off') + (pc.pulling || pctag.dataset.busy === '1' ? ' busy' : '')) pctag.className = 'term-pc-tag' + (pc.online ? '' : ' off') + (pc.pulling || pctag.dataset.busy === '1' ? ' busy' : '');
          const label = (pc.name || 'PC') + (pc.online ? '' : ' · PC offline');
          if (pctag.dataset.label !== label) { pctag.dataset.label = label; pctag.innerHTML = ic('hard-drive') + '<span>' + escHtml(label) + '</span>'; }
          const ptip = 'Runs on ' + (pc.name || 'a PC') + (pc.online ? '' : ' (offline: what you send waits for it)')
            + (pc.pulling ? '. Bringing changes back now. Click: see how far it is' : '. Click: see what would come back, and bring it') + (pc.branch ? ' (branch ' + pc.branch + (pc.worktree ? ' in ' + pc.worktree : '') + ')' : '') + '.';
          if (pctag.title !== ptip) pctag.title = ptip;
        }
        // What the PC said about a terminal (chat.notice): after its name. A chat shows it as a line in the conversation instead.
        let pnote = kindEl.querySelector('.term-pc-note');
        const note = pc && t.kind !== 'ui' ? (t.notice || '') : '';
        if (!note) { if (pnote) pnote.remove(); }
        else if (pctag) {
          if (!pnote) { pnote = document.createElement('span'); pnote.className = 'term-pc-note'; pctag.after(pnote); }
          if (pnote.textContent !== note) { pnote.textContent = note; pnote.title = note; }
        }
      }
      if (t.kind === 'ui') {
        chatAgPaint(head, t.id);
        if (chatClockSeen) chatClockSeen.observe(head);
        if (head.querySelector('.chat-secrets-btn')) paintChatSecretBtns();
        // The plan pill, swapped in place (not via headHtmlLive) so a state push never wipes a rename in progress or
        // the armed close button.
        const tools = head.querySelector('.ds-ph__tools');
        const pill = tools && tools.querySelector('.term-plan-tag');
        const p = planTagFor(t);
        if (tools && (pill ? pill.dataset.st : '') !== (p ? p.cls : '')) {
          if (pill) pill.remove();
          if (p) tools.insertAdjacentHTML('afterbegin', planTagHtml(t));
        }
      }
    }

    // Text size ("Aa"): a menu of A−, A+ (each with the size it gives) and Reset, or the same as a sheet on the phone,
    // where it is a row of the panel's sheet. The size is kept per pane (cellFont), as before.
    function liveFontRows(tid) {
      const isChat = !!chatViewOf(tid);
      const base = isChat ? CHAT_FONT_BASE : TERM_FONT_BASE, lo = isChat ? 9 : 8, hi = isChat ? 24 : 28;
      const cur = cellFont(tid, isChat ? 'chat' : 'term');
      return { desc: cur + ' px', rows: [
        { icon: 'minus', title: 'A−', tip: 'Smaller text', value: Math.max(lo, cur - 1) + ' px', mono: true, act: 'lh-font-set', data: { tid, dir: '-1' }, keep: true, unavailable: cur <= lo },
        { icon: 'plus', title: 'A+', tip: 'Larger text', value: Math.min(hi, cur + 1) + ' px', mono: true, act: 'lh-font-set', data: { tid, dir: '1' }, keep: true, unavailable: cur >= hi },
        { sep: true },
        { icon: 'rotate-ccw', title: 'Reset to ' + base + ' px', act: 'lh-font-set', data: { tid, dir: '0' } },
      ] };
    }
    function liveFontMenu(btn, tid) {
      const head = btn && btn.closest('.term-head');
      // Folded away, the button has no place on screen: the menu opens under "…" instead.
      const trigger = btn && btn.offsetParent !== null ? btn : (head && head.querySelector('.ds-ph__fold')) || btn;
      const f = liveFontRows(tid);
      shlOpenRows(trigger, 'shl-lh-font-menu', { title: 'Text size', desc: f.desc, rows: f.rows, align: 'end', label: 'Text size' });
    }
    function liveFontSet(tid, dir) {
      if (dir === 0) resetTermFont(tid); else setTermFont(tid, dir);
      // The phone's sheet stays open on A− and A+: what it says is brought up to date in place.
      const el = document.getElementById('shl-lh-font-menu');
      if (!el || el.hidden || el.dataset.shlAs !== 'sheet') return;
      const f = liveFontRows(tid);
      const info = el.querySelector('.ds-sheet__info');
      if (info) info.textContent = f.desc;
      for (const r of f.rows) {
        if (!r.act) continue;
        const row = el.querySelector('[data-action="lh-font-set"][data-dir="' + r.data.dir + '"]');
        if (!row) continue;
        const v = row.querySelector('.ds-sheet__value');
        if (v && r.value) v.textContent = r.value;
        if (r.unavailable) row.setAttribute('aria-disabled', 'true'); else row.removeAttribute('aria-disabled');
        row.classList.toggle('is-unavailable', !!r.unavailable);
      }
    }

    // Refresh just the status dot / badge of each live grid cell in place. Used on
    // every state push so an agent status change (working → done) never triggers a
    // full renderTermGrid() — a rebuild re-parents the cells and would blur the
    // terminal you're currently typing in.
    function updateLiveCellHeads() {
      const grid = document.getElementById('term-grid');
      if (!grid) return;
      for (const t of terminals) {
        if (t.kind === 'parked') continue;
        const el = grid.querySelector('[data-cellkey="live:' + t.id + '"]');
        if (el) updateCellHead(el, t);
      }
      document.querySelectorAll('.fac-dchat[data-tid]').forEach((el) => { const t = terminals.find((x) => x.id === el.dataset.tid); if (t) updateCellHead(el, t); });
    }

    /**
     * Header-visible facts pushed straight from a chat cell.
     *
     * Plan state changes no agent state, so it rides no state broadcast. The
     * cached record is patched too, so the next updateLiveCellHeads() agrees
     * with what we just drew instead of reverting it.
     */
    function applyChatMeta(tid, patch) {
      if (!patch) return;
      const rec = terminals.find((x) => x.id === tid);
      if (!rec) return;
      if ('plan' in patch) rec.planStatus = patch.plan ? patch.plan.status : '';
      if (patch.permissionMode) rec.permissionMode = patch.permissionMode;
      const grid = document.getElementById('term-grid');
      const el = grid && grid.querySelector('[data-cellkey="live:' + tid + '"]');
      if (el) updateCellHead(el, rec);
      const dock = facDockOf(tid);
      if (dock) updateCellHead(dock, rec);
    }

    function mountXterm(t, cellEl) {
      if (termViews.has(t.id)) return;
      const mount = cellEl.querySelector('.term-mount');
      if (!mount) return;
      const xterm = new Terminal({
        cursorBlink: true,
        fontSize: cellFont(t.id, 'term'),
        fontFamily: TERM_FONT_FAMILY,
        theme: TERM_THEME,
        allowProposedApi: true,
        scrollback: 10000,
        convertEol: true,
      });
      xterm.onSelectionChange(() => { const sel = xterm.getSelection(); if (sel) navigator.clipboard.writeText(sel).catch(() => {}); });
      const fit = new FitAddon.FitAddon();
      xterm.loadAddon(fit);
      xterm.open(mount);
      xterm.onData((data) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'input', id: t.id, data })); });
      if (xterm.textarea) xterm.textarea.addEventListener('focus', () => { focusTerm(t.id, wbPageFocus); scrollFocusIntoView(cellEl); });

      // Ctrl/Cmd+V image paste → upload + paste path; text left to xterm (paste once).
      xterm.attachCustomKeyEventHandler((e) => {
        // Configurable newline key (Settings -> Terminal): Shift+Enter (default)
        // or Ctrl/Cmd+Enter inserts a newline instead of submitting. Terminals
        // send the SAME byte (CR, 0x0d) for Enter and Shift+Enter, so xterm would
        // just submit. We instead send ESC+CR (0x1b 0x0d) -- the sequence Claude
        // Code (and terminal Shift+Enter keybindings) treat as "insert newline".
        // Read live so the toggle applies to already-open terminals.
        if (e.type === 'keydown' && e.key === 'Enter' && !e.altKey) {
          const wantNewline = termNewlineKey === 'ctrl'
            ? ((e.ctrlKey || e.metaKey) && !e.shiftKey)
            : (e.shiftKey && !e.ctrlKey && !e.metaKey);
          if (wantNewline) {
            e.preventDefault();
            if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'input', id: t.id, data: '\\x1b\\r' }));
            return false;
          }
        }
        if (e.type === 'keydown' && e.key === 'v' && (e.ctrlKey || e.metaKey) && currentProject) {
          (async () => {
            try {
              if (!navigator.clipboard || !navigator.clipboard.read) return;
              const items = await navigator.clipboard.read();
              for (const item of items) {
                const imageType = item.types.find(tp => tp.startsWith('image/'));
                if (!imageType) continue;
                const blob = await item.getType(imageType);
                const b64 = arrayBufferToBase64(await blob.arrayBuffer());
                const r = await apiFetch('/api/clipboard/paste-image', {
                  method: 'POST', headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ project: paneFolder(t.id), data: b64 }),
                });
                const data = await r.json();
                if (data.ok && data.path && ws && ws.readyState === 1) {
                  ws.send(JSON.stringify({ type: 'input', id: t.id, data: data.path }));
                  toast('Screenshot saved: ' + data.name);
                }
                return;
              }
            } catch { /* no clipboard image / permission denied */ }
          })();
          return false;
        }
        return true;
      });

      // Touch scroll interceptor + long-press radial quick-tools (mobile).
      let tsy = 0, tsx = 0, acc = 0, scrolling = false, sx = 0, sy = 0, lpTimer = null, radialActive = false;
      const TH = 12, START = 10, LP_MS = 380, LP_MOVE = 12;
      mount.addEventListener('touchstart', (e) => {
        if (e.touches.length !== 1) { clearTimeout(lpTimer); lpTimer = null; return; }
        sx = tsx = e.touches[0].clientX; sy = tsy = e.touches[0].clientY; acc = 0; scrolling = false; radialActive = false;
        clearTimeout(lpTimer);
        if (wantsKeyTools()) lpTimer = setTimeout(() => { radialActive = true; focusTerm(t.id); openRadial(sx, sy, t.id); }, LP_MS);
      }, { passive: true });
      mount.addEventListener('touchmove', (e) => {
        if (e.touches.length !== 1) return;
        const cx = e.touches[0].clientX, cy = e.touches[0].clientY;
        if (radialActive) { updateRadial(cx, cy); e.preventDefault(); return; }
        // A pending long-press is cancelled once the finger travels (it's a scroll).
        if (lpTimer && Math.hypot(cx - sx, cy - sy) > LP_MOVE) { clearTimeout(lpTimer); lpTimer = null; }
        const dy = tsy - cy; const dx = Math.abs(cx - tsx);
        if (!scrolling) { if (Math.abs(dy) > START && Math.abs(dy) > dx) scrolling = true; else return; }
        acc += dy; tsy = cy;
        const lines = Math.trunc(acc / TH);
        if (lines !== 0) { xterm.scrollLines(lines); acc -= lines * TH; }
        e.preventDefault();
      }, { passive: false });
      mount.addEventListener('touchend', (e) => {
        clearTimeout(lpTimer); lpTimer = null;
        if (radialActive) { finishRadial(); radialActive = false; e.preventDefault(); }
      });
      mount.addEventListener('touchcancel', () => { clearTimeout(lpTimer); lpTimer = null; if (radialActive) { closeRadial(); radialActive = false; } });

      // Scroll-to-bottom button.
      const scrollBtn = cellEl.querySelector('.term-scroll-bottom');
      const updateScrollBtn = () => { if (!scrollBtn) return; const buf = xterm.buffer.active; scrollBtn.classList.toggle('visible', buf.viewportY < buf.baseY); };
      xterm.onScroll(updateScrollBtn);
      xterm.onWriteParsed(updateScrollBtn);

      const view = { term: xterm, fit, mount, cellEl, scrollBtn };
      termViews.set(t.id, view);
      // Auto-refit whenever this terminal's drawable area changes size — covers
      // the input box auto-growing, a sibling terminal being added, the tools
      // panel opening, orientation changes, etc. (debounced to coalesce bursts).
      if (window.ResizeObserver) {
        const ro = new ResizeObserver(() => { clearTimeout(view._roTimer); view._roTimer = setTimeout(() => fitTerm(t.id), 60); });
        ro.observe(mount);
        view.ro = ro;
      }
      if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'subscribe', id: t.id }));
      setTimeout(() => fitTerm(t.id), 30);
    }

    function destroyCell(cellEl) {
      if (window.CrundiWidgets) window.CrundiWidgets.destroyIn(cellEl);
      const tid = cellEl.dataset.tid;
      const nwb = cellEl.dataset.wbid;
      if (nwb && notesViews.has(nwb)) { try { notesViews.get(nwb).view.destroy(); } catch { /* ignore */ } notesViews.delete(nwb); }
      if (tid && cellEl.dataset.ctype === 'parked' && parkedViews.has(tid)) {
        parkedViews.get(tid).dispose();
        parkedViews.delete(tid);
      }
      if (tid && termViews.has(tid)) {
        const v = termViews.get(tid);
        try { if (v.ro) v.ro.disconnect(); } catch { /* ignore */ }
        try { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'unsubscribe', id: tid })); } catch { /* ignore */ }
        try { v.term.dispose(); } catch { /* ignore */ }
        termViews.delete(tid);
      }
      if (tid && chatViews.has(tid)) {
        try { chatViews.get(tid).destroy(); } catch { /* ignore */ }
        chatViews.delete(tid);
        // The run screen's docked copy still shows it: ask for its stream again (the workbench's view let it go).
        if (facDockViews.has(tid)) { try { facDockViews.get(tid).resubscribe(); } catch { /* gone */ } }
        chatLive.delete(tid);
        const ch = cellEl.querySelector(':scope > .term-head');
        if (ch && chatClockSeen) chatClockSeen.unobserve(ch);
      }
      // Panel cell: park any relocated tab-panel back to its tab slot first so we
      // don't delete the real panel node along with the cell.
      const hosted = cellEl.querySelector('.wb-cell-body > .tab-panel');
      if (hosted) parkPanelNode(hosted);
      cellEl.remove();
    }

    // ─── Workbench panel cells (Files / Git / Kanban / Mindmap) ───
    function parkPanelNode(node) {
      const area = document.querySelector('.terminal-area');
      if (!node || !area) return;
      node.classList.remove('wb-embedded', 'visible');
      area.appendChild(node);
    }
    function parkWbPanels() {
      document.querySelectorAll('.wb-cell-body > .tab-panel').forEach(parkPanelNode);
    }
    function wbLoad(kind) {
      if (kind === 'files') filesShow();
      else if (kind === 'git') gitTabShow();
      else if (kind === 'kanban') loadKanban();
      else if (kind === 'mindmap') loadMindmap();
      else if (kind === 'media') loadMedia();
      else if (kind === 'factory') loadFactoryPanel();
    }
    // Move each workbench cell's panel node into its body (if not already there)
    // and refresh it. Only loads when it actually (re)mounts to avoid churn.
    function embedWbPanels() {
      // Only relocate while the Workbench tab is active — otherwise we'd yank a
      // panel node out of the tab the user is currently viewing.
      if (currentTab !== 'workbench') return;
      for (const c of wbCells) {
        if (c.kind === 'notes') continue;   // its own editor: see mountNotesCells
        const body = document.querySelector('.wb-cell-body[data-wb="' + c.id + '"]');
        const node = document.getElementById(c.kind + '-panel');
        if (!body || !node) continue;
        if (node.parentNode !== body) {
          node.classList.add('wb-embedded');
          body.appendChild(node);
          wbLoad(c.kind);
        }
      }
    }
    function addWbPanel(kind) {
      if (!currentProject) { toast('Select a project first', 'error'); return; }
      if (!WB_KIND_META[kind]) return;
      if (currentTab !== 'workbench') switchTab('workbench');
      syncWbStateProject();
      // Notes panes are many (one page each); the other panels are one-offs.
      const existing = kind !== 'notes' && wbCells.find(c => c.kind === kind);
      if (existing) { toast(WB_KIND_META[kind].label + ' is already in the workbench', ''); return; }
      wbCells.push(kind === 'notes' ? { id: genLocalId(), kind, pageId: null } : { id: genLocalId(), kind });
      persistWbState();
      renderTermGrid();
    }
    function closeWbCell(wbid) {
      const cell = wbCells.find(c => c.id === wbid);
      if (cell) {
        const node = cell.kind === 'notes' ? null : document.getElementById(cell.kind + '-panel');
        const body = document.querySelector('.wb-cell-body[data-wb="' + wbid + '"]');
        if (node && body && node.parentNode === body) parkPanelNode(node);
      }
      wbCells = wbCells.filter(c => c.id !== wbid);
      wbOrder = wbOrder.filter(k => k !== 'panel:' + wbid);
      persistWbState();
      renderTermGrid();
    }
    function refreshWbCell(wbid) {
      const cell = wbCells.find(c => c.id === wbid);
      if (cell) wbLoad(cell.kind);
    }

    // ─── Browser drawer (desktop app only; app/vendor/crundi-browser-drawer.js) ───
    // A drawer at the right of the project area, below the top bar. Its tabs
    // are Electron <webview>s owned by the drawer: nothing here may move or
    // re-render #brd, or the pages in it reload.
    const BRD_API = (window.api && window.api.wbrowser) || null;
    let brd = null;
    function brdChats(project) {
      const chats = terminals.filter(t => t.kind === 'ui' && t.status !== 'exited' && chatViews.has(t.id) && String(t.project || '').toLowerCase() === project)
        .map(t => ({ id: t.id, title: t.title || 'Chat', focused: t.id === focusedTermId }));
      // Cru too, the owner's assistant across every project.
      if (window.CrundiVoice && window.CrundiVoice.share && userRole !== 'collaborator') chats.unshift({ id: 'cru', title: 'Cru' });
      return chats;
    }
    async function brdSendToChat(chatId, text, png) {
      if (chatId === 'cru') {
        // Cru's screen opens in typing mode with the picture attached and the words typed, for the owner to send.
        const V = window.CrundiVoice;
        if (!V || !V.share) throw new Error('Cru is not available here');
        if (!V.share('', [])) V.open(voiceOpts());
        const files = [];
        if (png) {
          const bin = atob(png); const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          files.push(new File([bytes], 'browser-' + Date.now() + '.png', { type: 'image/png' }));
        }
        if (!V.share(text, files)) throw new Error('Could not open Cru');
        return;
      }
      const view = chatViews.get(chatId);
      const t = terminals.find(x => x.id === chatId);
      if (!view || !t) throw new Error('That chat is not open');
      let path = '';
      if (png) {
        const d = await uploadWithProgress('/api/attachments/upload', { project: tFolder(t) || currentProject, name: 'browser-' + Date.now() + '.png', data: png }, null);
        if (!d || !d.ok || !d.path) throw new Error((d && d.error) || 'upload failed');
        path = d.path;
      }
      view.insertText(text + (path ? ' ' + path : ''));
      view.focus();
    }
    function initBrowserDrawer() {
      const btn = document.getElementById('brd-toggle');
      if (!BRD_API || !btn) return;   // a web browser: there is no drawer
      btn.style.display = '';
      if (!BRD_API.drawer || !window.CrundiBrowserDrawer) {
        // An older desktop app: it has only the old panel API.
        btn.addEventListener('click', () => toast('The browser drawer needs a newer Crundi desktop app. Update the app.', 'error'));
        return;
      }
      brd = window.CrundiBrowserDrawer.init({
        root: document.getElementById('brd'),
        split: document.getElementById('brd-split'),
        toggleBtn: btn,
        api: BRD_API.drawer,
        projects: () => projects || [],
        ic, esc: escHtml, toast,
        // Opened, closed or resized: Cru may change form (under 1280 a docked Cru floats beside it, D2).
        onLayout: () => { try { fitAllTerms(); } catch { /* no terminals */ } cruRefit(); },
        // The workbench keeps 420 beside the rail, the drawer and Cru's column (3.3).
        reserve: () => cruRailW() + cruReserve(),
        listChats: brdChats,
        sendToChat: brdSendToChat,
        // Homepool for this browser (owner only; an older server has none).
        apiFetch: (path, init) => (userRole === 'collaborator' ? Promise.reject(new Error('owner only')) : apiFetch(path, init)),
        deviceId: () => (window.api && window.api.homepool && window.api.homepool.status) ? window.api.homepool.status().then(s => (s && s.deviceId) || '', () => '') : '',
      });
      btn.addEventListener('click', () => { if (!currentProject) { toast('Select a project first', 'error'); return; } brd.toggle(); });
      if (currentProject) brd.setProject(currentProject);
    }
    function brdSetProject(alias) { if (brd) brd.setProject(alias || null); }
    initBrowserDrawer();

    // ─── Mosaic workbench layout (desktop only; always-on; persisted per project) ─
    // Tree node: { t:'split', dir:'row'|'col', sizes:[%..], kids:[node..] }
    //          | { t:'leaf', key:<cellKey>|null }
    let wbMosaicByProject = keptObject('crundi_wb_mosaic');
    // A stored layout that is not one (damaged storage) is dropped: the panels are laid out anew instead of a blank Workbench.
    function mosaicSound(n) { return !!n && typeof n === 'object' && (n.t === 'leaf' ? n.key === null || typeof n.key === 'string' : n.t === 'split' && Array.isArray(n.kids) && n.kids.length > 0 && Array.isArray(n.sizes) && n.kids.every(mosaicSound)); }
    Object.keys(wbMosaicByProject).forEach((p) => { if (wbMosaicByProject[p] && !mosaicSound(wbMosaicByProject[p])) delete wbMosaicByProject[p]; });
    function saveMosaic() { try { localStorage.setItem('crundi_wb_mosaic', JSON.stringify(wbMosaicByProject)); } catch { /* ignore */ } }
    let _mosSeq = 0;
    function genMosId() { return 'm' + Date.now().toString(36) + (_mosSeq++).toString(36); }
    function mosaicDesktop() { return !isPhone(); }
    // Global mobile preference: opt into the mosaic on phone-width screens (fixed
    // full-width snap columns, only rows resizable). Off by default → flat stack.
    // One at a time (the phone's columns, Q2) unless the person chose All stacked.
    let mobileMosaic = true;
    try { mobileMosaic = localStorage.getItem('crundi_mobile_mosaic') !== '0'; } catch { mobileMosaic = true; }
    // Mosaic is used on desktop always, and on mobile only when opted in.
    function mosaicActive() { return !isPhone() || mobileMosaic; }
    function currentMosaic() { return currentProject ? (wbMosaicByProject[currentProject] || null) : null; }
    function setMosaic(tree) { if (currentProject) { wbMosaicByProject[currentProject] = tree; saveMosaic(); } }
    function mosLeaf(key) { return { t: 'leaf', _id: genMosId(), key: key || null }; }
    function mosSplit(dir, kids) { return { t: 'split', _id: genMosId(), dir, kids, sizes: kids.map(() => 100 / kids.length) }; }
    function mosaicLeaves(node, out = []) {
      if (!node) return out;
      if (node.t === 'leaf') out.push(node); else node.kids.forEach(k => mosaicLeaves(k, out));
      return out;
    }
    function mosaicKeySet(node) { return new Set(mosaicLeaves(node).filter(l => l.key).map(l => l.key)); }
    function mosaicHasKey(node, key) { return mosaicLeaves(node).some(l => l.key === key); }
    function mosaicLeafById(node, id) { return mosaicLeaves(node).find(l => l._id === id) || null; }
    function mosaicFind(root, id, parent = null, index = -1) {
      if (!root) return null;
      if (root._id === id) return { node: root, parent, index };
      if (root.t === 'split') for (let i = 0; i < root.kids.length; i++) { const r = mosaicFind(root.kids[i], id, root, i); if (r) return r; }
      return null;
    }
    function mosaicDefault(keys) {
      if (!keys.length) return mosLeaf(null);
      if (keys.length === 1) return mosLeaf(keys[0]);
      return mosSplit('row', keys.map(k => mosLeaf(k)));
    }
    // Keep the tree in sync with the live cell-key set: drop gone cells (collapse),
    // add new cells into an empty leaf or append a column.
    // The widget panes' list arrives after the first drawing (a request of its own). Taking them out of the layout
    // until then would lose their place and even out every size beside them, so that drawing is made from a copy
    // and the kept layout waits for the list.
    let wbLateKeys = new Set();
    function wbLateOf(tree, order, items) {
      if (!window.CrundiWidgets || !widgetsOn() || !CrundiWidgets.known || CrundiWidgets.known()) return new Set();
      const here = new Set(items.map(d => d.key));
      return new Set([...(tree ? mosaicKeySet(tree) : []), ...order].filter(k => k.indexOf('widget:') === 0 && !here.has(k)));
    }
    function mosaicSync(keys) {
      let tree = currentMosaic();
      if (!tree) { tree = mosaicDefault(keys); setMosaic(tree); return tree; }
      if ([...mosaicKeySet(tree)].some(k => wbLateKeys.has(k))) {
        for (const k of keys) if (!mosaicHasKey(tree, k)) tree = mosaicAddKey(tree, k);
        setMosaic(tree);
        let now = JSON.parse(JSON.stringify(tree));
        for (const k of [...mosaicKeySet(now)]) if (!keys.includes(k)) now = mosaicRemoveKey(now, k);
        return now;
      }
      for (const k of [...mosaicKeySet(tree)]) if (!keys.includes(k)) tree = mosaicRemoveKey(tree, k);
      for (const k of keys) if (!mosaicHasKey(tree, k)) tree = mosaicAddKey(tree, k);
      setMosaic(tree);
      return tree;
    }
    function mosaicAddKey(tree, key) {
      const empty = mosaicLeaves(tree).find(l => !l.key);
      if (empty) { empty.key = key; return tree; }
      if (tree.t === 'leaf') return mosSplit('row', [tree, mosLeaf(key)]);
      tree.kids.push(mosLeaf(key));
      tree.sizes = tree.kids.map(() => 100 / tree.kids.length);
      return tree;
    }
    function mosaicRemoveKey(tree, key) {
      const leaf = mosaicLeaves(tree).find(l => l.key === key);
      return leaf ? mosaicCollapseLeaf(tree, leaf._id) : tree;
    }
    // Remove a leaf, collapsing its parent if it drops to a single child.
    function mosaicCollapseLeaf(tree, leafId) {
      const f = mosaicFind(tree, leafId);
      if (!f) return tree;
      if (!f.parent) return mosLeaf(null); // root leaf -> empty
      const parent = f.parent;
      parent.kids.splice(f.index, 1);
      parent.sizes = parent.kids.map(() => 100 / parent.kids.length);
      if (parent.kids.length === 1) {
        const only = parent.kids[0];
        const pf = mosaicFind(tree, parent._id);
        if (!pf.parent) return only;            // parent was root
        pf.parent.kids[pf.index] = only;        // hoist the single child
      }
      return tree;
    }
    // Split a leaf: keep its cell, add an empty leaf beside it (drop target).
    function mosaicSplitLeaf(tree, leafId, dir) {
      const f = mosaicFind(tree, leafId);
      if (!f || f.node.t !== 'leaf') return tree;
      const leaf = f.node, parent = f.parent, newLeaf = mosLeaf(null);
      if (parent && parent.dir === dir) {
        parent.kids.splice(f.index + 1, 0, newLeaf);
        parent.sizes = parent.kids.map(() => 100 / parent.kids.length);
        return tree;
      }
      const split = mosSplit(dir, [leaf, newLeaf]);
      if (!parent) return split;
      parent.kids[f.index] = split;
      return tree;
    }
    // Drag a cell onto a leaf: swap if occupied, else move (collapse source slot).
    function mosaicAssignToLeaf(tree, leafId, key) {
      const target = mosaicLeafById(tree, leafId);
      if (!target) return tree;
      const source = mosaicLeaves(tree).find(l => l.key === key);
      if (source && source._id === target._id) return tree;
      if (!source) { target.key = key; return tree; }
      if (target.key) { const tmp = target.key; target.key = source.key; source.key = tmp; return tree; }
      target.key = key; source.key = null;
      return mosaicCollapseLeaf(tree, source._id);
    }
    // Double-click a pane → expand it to fill its parent split (siblings drop to
    // their min-width floor); double-click again → even split.
    function mosaicMaximizeLeaf(tree, leafId) {
      const f = mosaicFind(tree, leafId);
      if (!f || !f.parent) return tree; // a lone root pane is already full
      const parent = f.parent, n = parent.kids.length;
      const big = 100 - (n - 1) * 8;
      const alreadyMax = parent.sizes[f.index] >= big - 0.5;
      parent.sizes = parent.kids.map((_, i) => alreadyMax ? 100 / n : (i === f.index ? big : 8));
      return tree;
    }
    // Double-click a gutter → reset that split to an even distribution.
    function mosaicEvenSplit(tree, splitId) {
      const f = mosaicFind(tree, splitId);
      if (f && f.node.t === 'split') f.node.sizes = f.node.kids.map(() => 100 / f.node.kids.length);
      return tree;
    }
    function mosaicApplyPreset(preset) {
      const keys = currentDesiredKeys();
      // A preset rearranges the slots; a pinned pane keeps its size wherever it lands.
      const pinsByKey = {};
      for (const l of mosaicLeaves(currentMosaic())) if (l.key && l.pin) pinsByKey[l.key] = l.pin;
      const L = (i) => mosLeaf(keys[i] || null);
      let tree;
      switch (preset) {
        case 'cols2': tree = mosSplit('row', [L(0), L(1)]); break;
        case 'cols3': tree = mosSplit('row', [L(0), L(1), L(2)]); break;
        case 'cross4': tree = mosSplit('row', [mosSplit('col', [L(0), L(2)]), mosSplit('col', [L(1), L(3)])]); break;
        case 'left-right2': tree = mosSplit('row', [L(0), mosSplit('col', [L(1), L(2)])]); break;
        case 'top-bottom2': tree = mosSplit('col', [L(0), mosSplit('row', [L(1), L(2)])]); break;
        default: return;
      }
      setMosaic(tree);
      // place any cells beyond the preset's slots
      let t = currentMosaic();
      for (const k of keys) if (!mosaicHasKey(t, k)) t = mosaicAddKey(t, k);
      for (const l of mosaicLeaves(t)) if (l.key && pinsByKey[l.key]) l.pin = pinsByKey[l.key];
      setMosaic(t);
      renderTermGrid();
    }
    // The "+" menu by the Workbench tab (3.12): a ds-menu; its Layout item opens the presets as a second menu.
    function toggleWbAddMenu() {
      const menu = $('#wb-add-menu'); const btn = $('#tab-add-term');
      if (!menu || !btn) return;
      if (!menu.hidden && menu.classList.contains('is-open')) { CrundiDS.closeMenu(); return; }
      menu.querySelectorAll('[data-kind="widget"]').forEach(b => { b.hidden = !widgetsOn(); });
      CrundiDS.openMenu(btn, menu, { align: 'start' });
    }
    function hideWbAddMenu() { const menu = $('#wb-add-menu'); if (menu && !menu.hidden) CrundiDS.closeMenu(); }
    // The presets open as a second menu beside the Layout item (3.12). One menu shows at a time, so it is placed
    // by an anchor where the item was, and the + menu makes way.
    // Its trigger is the "+" (focus goes back there when it closes, and "+" says it is expanded); it is then
    // moved beside the Layout item, whose place was taken as it was pressed (the + menu has closed since).
    function openWbLayoutMenu() {
      const menu = $('#wb-layout-menu'); const btn = $('#tab-add-term');
      if (!menu || !btn) return;
      CrundiDS.openMenu(btn, menu, { align: 'start' });
      const r = openWbLayoutMenu.rect;
      if (!r) return;
      const vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
      const w = menu.offsetWidth, h = menu.offsetHeight;
      menu.style.left = Math.round(Math.max(8, Math.min(r.right + 4, vw - w - 8))) + 'px';
      menu.style.top = Math.round(Math.max(8, Math.min(r.top - 8, vh - h - 8))) + 'px';
    }

    // byPage: the page puts the keyboard's focus there by itself (a tab opened again, a redraw), so it is not the
    // person's place and is not kept as one (F224).
    let wbPageFocus = false;
    function wbByPage(fn) { wbPageFocus = true; try { fn(); } catch { /* gone */ } finally { wbPageFocus = false; } }
    function focusTerm(id, byPage) {
      if (!id) return;
      if (focusedTermId !== id) { focusedTermId = id; updateFocusStyles(); }
      if (byPage) return;
      wbFocusFell = false;
      wbPlaceSet({ focus: String(id), shown: 'live:' + id });
      // On a narrow desktop the strip's chip follows the panel being worked in.
      if (shlNarrowOn && !isPhone() && shlShownKey !== 'live:' + id) { shlSetShown('live:' + id); shlStripSync(); }
    }
    function updateFocusStyles() {
      const grid = $('#term-grid'); if (!grid) return;
      // Cells may be nested inside mosaic leaves, so query deep (not just direct
      // children) for the terminal cells.
      grid.querySelectorAll('.term-cell[data-tid]').forEach(ch => { const on = ch.dataset.tid === focusedTermId; ch.classList.toggle('focused', on); ch.classList.toggle('is-focus', on); });
    }

    function fitTerm(id) {
      const v = termViews.get(id); if (!v) return;
      try { v.fit.fit(); if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'resize', id, cols: v.term.cols, rows: v.term.rows })); } catch { /* ignore */ }
    }
    function fitAllTerms() { for (const id of termViews.keys()) fitTerm(id); }

    // A cell's own size, pinning the current default for its kind the first
    // time it is asked for.
    function cellFont(id, kind) {
      if (!termFont[id]) {
        termFont[id] = fontDefaults[kind];
        localStorage.setItem('crundi_term_font', JSON.stringify(termFont));
      }
      return termFont[id];
    }

    // Store a cell's new size, make it its kind's default, and apply it. Chat
    // text scales via --cc-fs, which every font-size in claude-chat.js
    // multiplies by; a terminal sets xterm's fontSize and refits.
    function applyCellFont(id, px) {
      const isChat = !!chatViewOf(id);
      if (!isChat && !termViews.has(id)) return;
      termFont[id] = px;
      fontDefaults[isChat ? 'chat' : 'term'] = px;
      localStorage.setItem('crundi_term_font', JSON.stringify(termFont));
      localStorage.setItem('crundi_font_default', JSON.stringify(fontDefaults));
      const fontBtn = document.querySelector('#term-grid .term-cell[data-tid="' + id + '"] .shl-lh-font');
      if (fontBtn) fontBtn.dataset.value = px + ' px';
      if (isChat) {
        const el = document.querySelector('.term-cell[data-tid="' + id + '"][data-chat="1"]');
        if (el) el.style.setProperty('--cc-fs', String(px / CHAT_FONT_BASE));
        const dock = facDockOf(id);
        if (dock) { dock.style.setProperty('--cc-fs', String(px / CHAT_FONT_BASE)); const db = dock.querySelector('.term-head .shl-lh-font'); if (db) db.dataset.value = px + ' px'; }
        return;
      }
      try { termViews.get(id).term.options.fontSize = px; } catch { /* ignore */ }
      fitTerm(id);
    }

    function setTermFont(id, dir) {
      const isChat = !!chatViewOf(id);
      const cur = cellFont(id, isChat ? 'chat' : 'term');
      const next = isChat ? Math.max(9, Math.min(24, cur + (dir < 0 ? -1 : 1)))
        : Math.max(8, Math.min(28, cur + (dir < 0 ? -1 : 1)));
      applyCellFont(id, next);
    }

    function resetTermFont(id) {
      applyCellFont(id, chatViewOf(id) ? CHAT_FONT_BASE : TERM_FONT_BASE);
    }

    // Renaming a chat or a terminal: the shared field (ds-field) takes the title's place in the header while it is
    // typed in (its focus ring is drawn outside it, where the title, which cuts what overflows it, would hide it).
    function renameTerminal(id) {
      const grid = $('#term-grid'); if (!grid) return;
      const el = grid.querySelector('.term-cell[data-tid="' + id + '"]');
      if (!el || !el.getClientRects().length) { if (facDockOf(id)) facDockRename(id); return; }
      const titleEl = el.querySelector('.term-head .ds-ph__title');
      if (!titleEl || titleEl.hidden) return;
      const t0 = terminals.find(t => t.id === id) || {};
      const cur = t0.title || (t0.kind === 'ui' ? 'Chat' : 'Terminal');
      const field = document.createElement('label');
      field.className = 'ds-field shl-lh-rename';
      const input = document.createElement('input');
      input.className = 'ds-field__input';
      input.value = cur;
      input.maxLength = 80;
      input.setAttribute('aria-label', t0.kind === 'ui' ? 'Chat name' : 'Terminal name');
      field.appendChild(input);
      const mark = el.querySelector('.term-head .ds-ph__mark');
      titleEl.hidden = true;
      if (mark) mark.hidden = true;
      titleEl.after(field);
      input.focus(); input.select();
      let done = false;
      const commit = async (save) => {
        if (done) return; done = true;
        const val = (input.value || '').trim() || cur;
        field.remove();
        titleEl.hidden = false;
        const tt = terminals.find(t => t.id === id);
        if (save && val !== cur && tt) { tt.title = val; tt.longTitle = ''; tt.titleBy = 'person'; }
        if (tt) updateCellHead(el, tt); else titleEl.textContent = cur;
        if (save && val !== cur) {
          try { await apiFetch(cellApiBase(id) + '/rename', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: val }) }); } catch { /* ignore */ }
        }
      };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); commit(true); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); commit(false); } });
      input.addEventListener('blur', () => commit(true));
    }

    // Drag-to-reorder terminals (horizontal on desktop, vertical on mobile).
    let _termDropLine = null;
    // Reorder among ALL grid cells (terminals + panels), identified by cellkey.
    function termReorderTarget(x, y, draggedKey) {
      const grid = $('#term-grid'); if (!grid) return null;
      const cells = [...grid.children].filter(c => c.dataset.cellkey && c.dataset.cellkey !== draggedKey && c !== _termDropLine);
      const mobile = isPhone();
      for (let i = 0; i < cells.length; i++) {
        const r = cells[i].getBoundingClientRect();
        const mid = mobile ? r.top + r.height / 2 : r.left + r.width / 2;
        if ((mobile ? y : x) < mid) return { index: i, before: cells[i] };
      }
      return { index: cells.length, before: null };
    }
    function termDragHandlers(key) {
      let target = null;
      let leafEl = null; // mosaic drop-target leaf
      const mosaicMode = () => currentMosaic() && mosaicDesktop();
      // On mobile mosaic, header-drag does nothing (drag-to-place is desktop-only,
      // and the flat reorder must not run against the mosaic skeleton).
      const mobileMosaicOn = () => mosaicActive() && isPhone();
      const clearLeaf = () => { if (leafEl) { leafEl.classList.remove('drop-hover'); leafEl = null; } };
      return {
        onStart: () => { if (mosaicMode()) { document.body.classList.add('mosaic-cell-drag'); } },
        onMove: (x, y) => {
          if (mobileMosaicOn()) return;
          // Mosaic: highlight the leaf under the pointer (drop = place cell there).
          if (mosaicMode()) {
            clearLeaf();
            const under = document.elementFromPoint(x, y);
            const lf = under && under.closest('.mosaic-leaf');
            const lfNode = lf && lf.dataset.leafId ? mosaicLeafById(currentMosaic(), lf.dataset.leafId) : null;
            if (lf && lf.dataset.leafId && !(lfNode && lfNode.pin)) { leafEl = lf; lf.classList.add('drop-hover'); }
            return;
          }
          const grid = $('#term-grid'); if (!grid) return;
          if (!_termDropLine) { _termDropLine = document.createElement('div'); _termDropLine.className = 'term-drop-line'; }
          target = termReorderTarget(x, y, key);
          if (!target) { if (_termDropLine.parentNode) _termDropLine.remove(); return; }
          if (target.before) grid.insertBefore(_termDropLine, target.before);
          else grid.appendChild(_termDropLine);
        },
        onEnd: async (commit) => {
          if (mobileMosaicOn()) return;
          if (mosaicMode()) {
            document.body.classList.remove('mosaic-cell-drag');
            
            const lid = leafEl && leafEl.dataset.leafId;
            clearLeaf();
            const srcLeaf = mosaicLeaves(currentMosaic()).find(l => l.key === key);
            if (commit && srcLeaf && srcLeaf.pin) { toast('This pane is pinned. Unpin it to move it.', ''); target = null; return; }
            if (commit && lid) { setMosaic(mosaicAssignToLeaf(currentMosaic(), lid, key)); renderTermGrid(); }
            target = null;
            return;
          }
          if (_termDropLine && _termDropLine.parentNode) _termDropLine.remove();
          if (commit && target) {
            // Reorder the unified key list, then persist terminal-relative order.
            const keys = wbOrder.slice();
            const from = keys.indexOf(key);
            if (from !== -1) {
              keys.splice(from, 1);
              keys.splice(Math.min(target.index, keys.length), 0, key);
              wbOrder = keys;
              const termOrder = keys.filter(k => k.startsWith('live:')).map(k => k.slice(5));
              termOrder.forEach((tid, i) => { const tt = terminals.find(t => t.id === tid); if (tt) tt.order = i; });
              renderTermGrid();
              // The unified list mixes PTY terminals and chat sessions, which
              // live in separate server-side collections. Each side ignores ids
              // it does not own, so the same sequence can go to both.
              if (termOrder.length) {
                const body = JSON.stringify({ project: currentProject, order: termOrder });
                const opts = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body };
                try { await apiFetch('/api/terminals/reorder', opts); } catch { /* ignore */ }
                if (terminals.some(t => t.kind === 'ui')) {
                  try { await apiFetch('/api/ui-sessions/reorder', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }); } catch { /* ignore */ }
                }
              }
            }
          }
          target = null;
        },
      };
    }

    // One-time wiring for the terminal area: unified-input paste (images), file
    // drag-drop onto the grid, and a debounced refit on window resize.
    // Drag a mosaic gutter to resize the two adjacent panes. Uses pointer events
    // so it works with both mouse and touch (touch-action:none on the gutter
    // stops the page from scrolling while dragging a row divider on mobile).
    function setupMosaicResize() {
      const grid = document.getElementById('term-grid');
      if (!grid || grid._mosResize) return; grid._mosResize = true;
      // Double-click: a gutter → even split; a pane header / empty pane → expand
      // that pane to fill its split (toggle).
      grid.addEventListener('dblclick', (e) => {
        if (!currentMosaic() || !mosaicActive()) return;
        const g = e.target.closest('.mosaic-gutter');
        if (g) { setMosaic(mosaicEvenSplit(currentMosaic(), g.dataset.splitId)); if (!mosaicResizeInPlace()) renderTermGrid(); return; }
        const leaf = e.target.closest('.mosaic-leaf'); if (!leaf) return;
        // Only via the header or an empty pane — never from inside a terminal
        // (where double-click selects a word).
        if (!e.target.closest('.term-head') && !e.target.closest('.mosaic-empty')) return;
        setMosaic(mosaicMaximizeLeaf(currentMosaic(), leaf.dataset.leafId)); if (!mosaicResizeInPlace()) renderTermGrid();
      });
      grid.addEventListener('pointerdown', (e) => {
        const g = e.target.closest('.mosaic-gutter'); if (!g) return;
        if (g.classList.contains('locked')) { e.preventDefault(); return; }
        const split = g.parentNode; const node = mosaicFind(currentMosaic(), g.dataset.splitId);
        if (!node) return;
        e.preventDefault();
        const gi = parseInt(g.dataset.gutter, 10);
        const kids = [...split.children].filter(c => !c.classList.contains('mosaic-gutter'));
        const a = kids[gi - 1], b = kids[gi];
        const horiz = node.node.dir === 'row';
        const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
        const totalPx = horiz ? (ra.width + rb.width) : (ra.height + rb.height);
        const sizes = node.node.sizes;
        const sA0 = sizes[gi - 1], sB0 = sizes[gi], totalS = sA0 + sB0;
        const start = horiz ? e.clientX : e.clientY;
        document.body.classList.add('mosaic-resizing');
       
        const mv = (ev) => {
          const cur = horiz ? ev.clientX : ev.clientY;
          const frac = totalPx ? (cur - start) / totalPx : 0;
          let nA = sA0 + frac * totalS;
          nA = Math.max(totalS * 0.1, Math.min(totalS * 0.9, nA));
          const nB = totalS - nA;
          sizes[gi - 1] = nA; sizes[gi] = nB;
          a.style.flex = nA + ' 1 0'; b.style.flex = nB + ' 1 0';
        };
        const up = () => {
          document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up);
          document.body.classList.remove('mosaic-resizing');
          
          saveMosaic(); fitAllTerms();
        };
        document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up);
      });
    }

    function setupTerminalArea() {
      setupMosaicResize();
      // The file picker of every terminal's Attach (one input on the page; termAttachFor says whose).
      const attachInput = document.getElementById('term-attach-input');
      if (attachInput && !attachInput._wired) {
        attachInput._wired = true;
        attachInput.addEventListener('change', (e) => {
          const file = e.target.files && e.target.files[0];
          if (file) uploadAttachment(file, termAttachFor);
          e.target.value = ''; // allow re-selecting the same file
        });
      }

      const wrap = document.querySelector('.terminal-wrap');
      if (wrap) {
        wrap.addEventListener('dragover', (e) => {
          if (!currentProject) return;
          e.preventDefault();
          // Over a parked pane no drop look: a drop there is refused (dropParkedAt), as an in-page drag is.
          const parked = !!dropParkedAt(e.target);
          e.dataTransfer.dropEffect = 'copy';
          wrap.style.outline = parked ? '' : '2px solid var(--accent)'; wrap.style.outlineOffset = parked ? '' : '-2px';
        });
        wrap.addEventListener('dragleave', () => { wrap.style.outline = ''; wrap.style.outlineOffset = ''; });
        wrap.addEventListener('drop', async (e) => {
          e.preventDefault(); wrap.style.outline = ''; wrap.style.outlineOffset = '';
          if (!currentProject) return;
          // A parked pane runs nothing: a file or text from outside the page is neither uploaded nor put anywhere
          // (it used to be uploaded into no visible input, "Attached: name"), it says to resume first (F133).
          if (dropParkedAt(e.target)) { toast(DROP_PARKED_SAYS, ''); return; }
          const files = e.dataTransfer?.files;
          // The pane it was dropped on takes it (its folder, its input); elsewhere the focused one, as before.
          const onCell = e.target && e.target.closest ? e.target.closest('.term-cell[data-tid]') : null;
          const dropTid = (onCell && onCell.dataset.tid) || focusedTermId;
          // A chat's cell: its own view takes it (its folder: a worktree's chat saves into the worktree).
          const chatV = dropTid ? chatViews.get(dropTid) : null;
          if (chatV && chatV.attach) {
            const sameHost = ['localhost', '127.0.0.1', '[::1]', '::1'].includes(location.hostname);
            for (const file of (files || [])) { const local = sameHost ? (window.api?.getPathForFile?.(file) || file.path || '') : ''; if (local) chatV.insertText(local); else chatV.attach(file); }
            const tx = files && files.length ? '' : e.dataTransfer?.getData('text/plain');
            if (tx) chatV.insertText(tx);
            return;
          }
          if (files && files.length > 0) {
            const paths = [];
            for (const file of files) {
              // A local path only means something when this page is on the
              // machine Crundi runs on. Through the desktop app connected
              // to a server elsewhere, or a browser, the file is uploaded.
              const sameMachine = ['localhost', '127.0.0.1', '[::1]', '::1'].includes(location.hostname);
              const local = sameMachine ? (window.api?.getPathForFile?.(file) || file.path || '') : '';
              // (Nothing is uploaded on the same machine, pictures included.)
              if (local) paths.push(local);
              else await uploadAttachment(file, dropTid);
            }
            if (paths.length) { insertIntoTermInput(paths.join(' '), dropTid); toast(paths.length === 1 ? 'File added' : paths.length + ' files added'); }
            return;
          }
          const text = e.dataTransfer?.getData('text/plain');
          if (text) insertIntoTermInput(text, dropTid);
        });
      }

      // Refit on resize; if we cross the desktop/mobile breakpoint, re-render the
      // grid so it switches between the mosaic layout and the mobile flat stack.
      // Not while something is full screen, though: a phone turned sideways
      // under a full-screen video crosses the breakpoint, and rebuilding the
      // grid moves the video's node, which throws the browser out of full
      // screen (and undoes the turn). The check waits until full screen ends.
      let _wasMobile = isPhone();
      const inFullScreen = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
      const onResized = () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
          if (inFullScreen()) return;
          const m = isPhone();
          if (m !== _wasMobile) { _wasMobile = m; if (currentProject && currentTab === 'workbench') renderTermGrid(); }
          fitAllTerms();
        }, 100);
      };
      window.addEventListener('resize', onResized);
      // Leaving full screen: give the screen a moment to turn back first.
      const onFullScreenEnd = () => { if (!inFullScreen()) { clearTimeout(resizeTimer); resizeTimer = setTimeout(onResized, 350); } };
      document.addEventListener('fullscreenchange', onFullScreenEnd);
      document.addEventListener('webkitfullscreenchange', onFullScreenEnd);

      // Mobile: when the on-screen keyboard opens it shrinks the visual viewport.
      // On Chromium the viewport meta's interactive-widget=resizes-content already
      // collapses the whole layout. iOS Safari ignores that, so bind html/body/#app
      // to the visual-viewport height ourselves — not just #app, or the full-height
      // body left behind it creates an empty, scrollable dead zone below the input.
      const vv = window.visualViewport;
      if (vv) {
        const root = document.documentElement;
        const syncViewport = () => {
          const app = document.getElementById('app');
          if (!app) return;
          // Wherever the key tools are (a phone, or a touch screen: an iPad mini held upright too).
          if (wantsKeyTools()) {
            const h = vv.height + 'px';
            root.style.height = h;
            document.body.style.height = h;
            app.style.height = h;
            // If the browser already scrolled the layout viewport to reveal the
            // focused field, undo it — we've resized to fit, so there's nothing
            // below to scroll to, and pinning avoids the empty gap.
            if (window.scrollY !== 0 || vv.offsetTop !== 0) window.scrollTo(0, 0);
            clearTimeout(resizeTimer); resizeTimer = setTimeout(fitAllTerms, 80);
          } else if (app.style.height) {
            root.style.height = '';
            document.body.style.height = '';
            app.style.height = '';
          }
        };
        vv.addEventListener('resize', syncViewport);
        vv.addEventListener('scroll', syncViewport);
      }
    }

    // ─── A terminal's own input (docs/build/redesign-2.md 3.7) ───
    // Each terminal panel has its field at its foot, in the composer pattern: the field on top, the tools row
    // under it (Attach, the send hint on the desktop, Send). Where the key tools are wanted (a phone, or a
    // touch screen) a keyboard button opens the tray of seventeen keys above the field, and a long press on the
    // output opens the hold ring. Drafts are kept per terminal while the page lives.
    const termDrafts = new Map();
    let termKeysOpen = false;
    try { termKeysOpen = localStorage.getItem('crundi_term_keys') === '1'; } catch { /* private mode */ }
    let termAttachFor = null;
    const TERM_KEY_GROUPS = [
      [['Escape', 'Esc'], ['Tab', 'Tab'], ['shift+tab', 'Shift Tab']],
      [['ctrl+c', 'Ctrl C'], ['ctrl+z', 'Ctrl Z'], ['ctrl+a', 'Ctrl A'], ['ctrl+e', 'Ctrl E'], ['ctrl+d', 'Ctrl D'], ['ctrl+l', 'Ctrl L'], ['Space', 'Space']],
      [['Home', 'Home'], ['End', 'End'], ['ArrowUp', 'Up'], ['ArrowLeft', 'Left'], ['Enter', 'Enter'], ['ArrowRight', 'Right'], ['ArrowDown', 'Down']],
    ];
    // The arrows are the set's arrow-up, turned.
    function termArrow(key) {
      const turn = key === 'ArrowRight' ? ' ds-arw--r' : key === 'ArrowDown' ? ' ds-arw--d' : key === 'ArrowLeft' ? ' ds-arw--l' : '';
      return '<span class="shl-arw' + turn + '">' + ic('arrow-up') + '</span>';
    }
    function termKeysHtml(tid) {
      return TERM_KEY_GROUPS.map(g => '<div class="ds-keys__grp">' + g.map(([k, label]) => {
        const arrow = /^Arrow/.test(k);
        return '<button type="button" class="ds-kbd ds-kbd--key" data-action="term-key" data-key="' + k + '" data-tid="' + tid + '" title="' + label + '" aria-label="' + label + '">' + (arrow ? termArrow(k) : escHtml(label)) + '</button>';
      }).join('') + '</div>').join('');
    }
    function termSendHint() {
      return termNewlineKey === 'ctrl'
        ? '<kbd class="ds-kbd">Enter</kbd> sends'
        : '<kbd class="ds-kbd">Ctrl</kbd><kbd class="ds-kbd">Enter</kbd> sends';
    }
    function shlTermHints() { document.querySelectorAll('.shl-tin__hint').forEach(h => { h.innerHTML = termSendHint(); }); }
    function termFootOf(tid) { return document.querySelector('#term-grid .shl-tin[data-tid="' + CSS.escape(String(tid || '')) + '"]'); }
    function termFieldOf(tid) { const f = termFootOf(tid); return f ? f.querySelector('.shl-tin__text') : null; }
    function termGrow(ta) {
      const cell = ta.closest('.term-cell');
      const max = cell ? Math.max(40, Math.round(cell.clientHeight * 0.4)) : 160;
      ta.style.height = 'auto';
      ta.style.height = Math.min(ta.scrollHeight, max) + 'px';
    }
    function shlTermFoot(t) {
      const keys = wantsKeyTools();
      const foot = document.createElement('div');
      foot.className = 'ds shl-tin';
      foot.dataset.tid = t.id;
      foot.innerHTML = (keys ? '<div class="ds-keys shl-tin__keys"' + (termKeysOpen ? '' : ' hidden') + '>' + termKeysHtml(t.id) + '</div>' : '')
        + '<div class="term-upload shl-tin__up"><span class="tu-name"></span><span class="tu-bar"><span class="tu-fill"></span></span><span class="tu-pct"></span></div>'
        + '<div class="ds-composer shl-tin__box">'
        + '<textarea class="ds-composer__text shl-tin__text" rows="1" placeholder="Type to this terminal" aria-label="Type to this terminal" autocomplete="on" autocorrect="on" autocapitalize="sentences" spellcheck="true"></textarea>'
        + '<div class="ds-composer__bar">'
        + (keys ? '<button type="button" class="ds-ib shl-tin__kb" data-action="term-keys" data-tid="' + t.id + '" title="Key tools" aria-label="Key tools" aria-expanded="' + (termKeysOpen ? 'true' : 'false') + '">' + ic('keyboard') + '</button>' : '')
        + '<button type="button" class="ds-ib shl-tin__att term-attach-btn" data-action="term-attach" data-tid="' + t.id + '" title="Attach a file (uploads to crundi_attachments)" aria-label="Attach a file">' + ic('paperclip') + '</button>'
        + '<span class="shl-tin__sp"></span>'
        + (keys ? '' : '<span class="shl-tin__hint">' + termSendHint() + '</span>')
        + '<span class="ds-split"><button type="button" class="ds-split__main" data-action="term-send" data-tid="' + t.id + '" title="Send to terminal" aria-label="Send to terminal">' + ic('send') + '</button></span>'
        + '</div></div>';
      const ta = foot.querySelector('.shl-tin__text');
      ta.value = termDrafts.get(t.id) || '';
      if (ta.value) requestAnimationFrame(() => termGrow(ta));
      ta.addEventListener('input', () => { termDrafts.set(t.id, ta.value); termGrow(ta); });
      ta.addEventListener('focus', () => { focusTerm(t.id, wbPageFocus); scrollFocusIntoView(foot); });
      ta.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.isComposing) return;
        const mod = e.ctrlKey || e.metaKey;
        // The Settings' New line key: Shift+Enter (the default) keeps Ctrl+Enter for Send; Ctrl+Enter makes it a
        // new line, and Enter sends.
        if (termNewlineKey === 'ctrl') {
          if (mod) { e.preventDefault(); termInsertAtCaret(ta, String.fromCharCode(10)); return; }
          if (!e.shiftKey && !e.altKey) { e.preventDefault(); termSendInput(t.id); }
          return;
        }
        if (mod) { e.preventDefault(); termSendInput(t.id); }
      });
      ta.addEventListener('paste', async (e) => {
        if (!currentProject) return;
        let imgFile = null;
        const items = e.clipboardData?.items || [];
        for (const item of items) { if (item.type && item.type.startsWith('image/')) { imgFile = item.getAsFile(); break; } }
        if (!imgFile && e.clipboardData?.files?.length) { for (const f of e.clipboardData.files) { if (f.type && f.type.startsWith('image/')) { imgFile = f; break; } } }
        if (imgFile) { e.preventDefault(); await uploadAttachment(imgFile, t.id); return; }
        if (!e.clipboardData?.getData('text/plain') && window.api) {
          e.preventDefault();
          try {
            const filePaths = await window.api.getClipboardFilePaths();
            if (filePaths?.length) { insertIntoTermInput(filePaths.join(' '), t.id); return; }
            const image = await window.api.getClipboardImage();
            if (image) { insertIntoTermInput(image.tmpPath, t.id); toast('Screenshot from clipboard: ' + image.name); }
          } catch { /* ignore */ }
        }
      });
      return foot;
    }
    function termInsertAtCaret(ta, text) {
      const s = ta.selectionStart, e = ta.selectionEnd;
      ta.value = ta.value.slice(0, s) + text + ta.value.slice(e);
      try { ta.setSelectionRange(s + text.length, s + text.length); } catch { /* ignore */ }
      ta.dispatchEvent(new Event('input'));
    }
    // The key tray's state is per device: one press opens it on every terminal.
    function termToggleKeys() {
      termKeysOpen = !termKeysOpen;
      try { localStorage.setItem('crundi_term_keys', termKeysOpen ? '1' : '0'); } catch { /* not kept */ }
      document.querySelectorAll('#term-grid .shl-tin__keys').forEach(k => { k.hidden = !termKeysOpen; });
      document.querySelectorAll('#term-grid .shl-tin__kb').forEach(b => b.setAttribute('aria-expanded', termKeysOpen ? 'true' : 'false'));
    }

    // Bring a freshly-focused field/terminal into view above the keyboard.
    function scrollFocusIntoView(el) {
      if (!el || !isPhone()) return;
      setTimeout(() => { try { el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch { /* ignore */ } }, 250);
    }

    function termSendKey(key, tid) {
      const id = tid || focusedTermId;
      if (!ws || ws.readyState !== 1 || !id) return;
      const keyMap = {
        'Escape': '\\x1b',
        'Tab': '\\t',
        'shift+tab': '\\x1b[Z',
        'ArrowUp': '\\x1b[A',
        'ArrowDown': '\\x1b[B',
        'ArrowRight': '\\x1b[C',
        'ArrowLeft': '\\x1b[D',
        'Home': '\\x1b[H',
        'End': '\\x1b[F',
        'ctrl+c': '\\x03',
        'ctrl+z': '\\x1a',
        'ctrl+a': '\\x01',
        'ctrl+e': '\\x05',
        'ctrl+l': '\\x0c',
        'ctrl+d': '\\x04',
        'Enter': '\\r',
        'Space': ' ',
      };
      const seq = keyMap[key];
      if (seq) ws.send(JSON.stringify({ type: 'input', id, data: seq }));
    }

    // ─── Mobile radial quick-tools overlay (long-press a terminal) ───
    // The hold ring (ds-ring): the arrows on the four sides, Esc, Tab, Ctrl C and Enter on the diagonals, 80 out
    // from the finger. Release over a slot sends that key; release in the middle (or off any slot) cancels.
    let _radial = null;
    const RADIAL_SLOTS = [
      { key: 'ArrowUp', ang: -90 },
      { key: 'ArrowDown', ang: 90 },
      { key: 'ArrowLeft', ang: 180 },
      { key: 'ArrowRight', ang: 0 },
      { key: 'Escape', text: 'Esc', ang: -135 },
      { key: 'Tab', text: 'Tab', ang: -45 },
      { key: 'ctrl+c', text: 'Ctrl C', ang: 135 },
      { key: 'Enter', text: 'Enter', ang: 45 },
    ];
    function openRadial(x, y, termId) {
      closeRadial();
      const R = 80;
      const cx = Math.max(R + 26, Math.min(x, window.innerWidth - R - 26));
      const cy = Math.max(R + 26, Math.min(y, window.innerHeight - R - 26));
      const el = document.createElement('div'); el.className = 'ds ds-ring is-open';
      el.setAttribute('aria-hidden', 'true');
      const center = document.createElement('div'); center.className = 'ds-ring__mid';
      center.style.left = (cx - 18) + 'px'; center.style.top = (cy - 18) + 'px';
      el.appendChild(center);
      const slots = RADIAL_SLOTS.map(s => {
        const a = s.ang * Math.PI / 180;
        const bx = cx + R * Math.cos(a), by = cy + R * Math.sin(a);
        const b = document.createElement('div'); b.className = 'ds-ring__slot';
        b.innerHTML = s.text ? escHtml(s.text) : termArrow(s.key);
        // Every slot says its key, the arrows too (F229).
        b.setAttribute('aria-label', s.text || ({ ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right' })[s.key] || s.key);
        b.style.left = (bx - 24) + 'px'; b.style.top = (by - 24) + 'px';
        el.appendChild(b);
        return { key: s.key, el: b, x: bx, y: by };
      });
      document.body.appendChild(el);
      _radial = { el, slots, cx, cy, termId, active: null };
    }
    function updateRadial(x, y) {
      if (!_radial) return;
      const dx = x - _radial.cx, dy = y - _radial.cy;
      let active = null;
      if (Math.hypot(dx, dy) >= 30) {
        const ang = Math.atan2(dy, dx);
        let best = Infinity;
        for (const s of _radial.slots) {
          const sa = Math.atan2(s.y - _radial.cy, s.x - _radial.cx);
          let d = Math.abs(ang - sa); if (d > Math.PI) d = 2 * Math.PI - d;
          if (d < best) { best = d; active = s; }
        }
      }
      if (_radial.active === active) return;
      _radial.active = active;
      for (const s of _radial.slots) s.el.classList.toggle('is-on', s === active);
    }
    function finishRadial() {
      if (!_radial) return;
      const a = _radial.active, tid = _radial.termId;
      closeRadial();
      if (a && tid) { focusTerm(tid); termSendKey(a.key, tid); }
    }
    function closeRadial() { if (_radial) { _radial.el.remove(); _radial = null; } }

    // Send: the field's text, then Enter as a write of its own. An empty Send sends Enter.
    function termSendInput(tid) {
      const id = tid || focusedTermId;
      const ta = termFieldOf(id);
      if (!ws || ws.readyState !== 1 || !id) return;
      const text = ta ? ta.value : '';
      // Send the text first, then the Enter as a SEPARATE write. For a large or
      // multi-line chunk the agent TUI treats the burst as a paste and would
      // otherwise swallow a trailing CR into the pasted buffer instead of
      // submitting — so the carriage return must arrive on its own.
      if (text) ws.send(JSON.stringify({ type: 'input', id, data: text }));
      setTimeout(() => {
        if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'input', id, data: '\\r' }));
      }, text ? 60 : 0);
      if (ta) { ta.value = ''; termDrafts.delete(id); ta.style.height = ''; }
      const v = termViews.get(id);
      if (v) v.term.scrollToBottom();
    }

    // Insert text at the caret in a terminal's field (the one named, else the focused terminal's, else the first),
    // padding with spaces so a path doesn't fuse onto adjacent words.
    function insertIntoTermInput(text, tid) {
      const ta = termFieldOf(tid || focusedTermId) || document.querySelector('#term-grid .shl-tin__text');
      if (!ta) { toast('Open a terminal to send this to', ''); return; }
      const focused = document.activeElement === ta && typeof ta.selectionStart === 'number';
      const s = focused ? ta.selectionStart : ta.value.length;
      const e = focused ? ta.selectionEnd : ta.value.length;
      const before = ta.value.slice(0, s), after = ta.value.slice(e);
      const lead = (before && !/\\s$/.test(before)) ? ' ' : '';
      const trail = (!after || !/^\\s/.test(after)) ? ' ' : '';
      const ins = lead + text + trail;
      ta.value = before + ins + after;
      const pos = s + ins.length;
      ta.focus();
      try { ta.setSelectionRange(pos, pos); } catch { /* ignore */ }
      const foot = ta.closest('.shl-tin');
      if (foot) termDrafts.set(foot.dataset.tid, ta.value);
      termGrow(ta);
    }

    // ─── Drag a workbench-panel item onto a terminal / the input box ───
    // Returns where a screen point lands: a specific terminal, the input, or null.
    // A parked pane that is not being peeked (peeking, the chat view takes a drop itself and resumes the chat).
    const DROP_PARKED_SAYS = 'Resume this pane first, then drop it in';
    function dropParkedAt(el) {
      const cell = el && el.closest ? el.closest('.term-cell.parked-cell[data-tid]') : null;
      return cell && !cell.classList.contains('pk-peek') ? cell : null;
    }
    function wbDropTargetAt(x, y, dragEl) {
      const el = document.elementFromPoint(x, y);
      if (!el || !el.closest) return null;
      // A file row over a folder (a row, "..", or a folder in the path bar):
      // that is a move or a copy, not a path to insert.
      if (dragEl && window.CrundiFiles) { const t = CrundiFiles.dropTarget(el, dragEl); if (t) return Object.assign({ kind: 'folder' }, t); }
      // A notes page takes text too; the caret follows the pointer there.
      if (el.closest('.nt-root') && window.CrundiNotes && window.CrundiNotes.dropPreview(x, y)) return { kind: 'notes', x, y };
      const field = el.closest('.shl-tin__text');
      if (field) { const f = field.closest('.shl-tin'); return { kind: 'input', tid: f ? f.dataset.tid : '' }; }
      // Cru's screen (voice and chat view): the reference goes to Cru (crundi-voice.js dropRef).
      if (el.closest('.cv-ov') && window.CrundiVoice && window.CrundiVoice.dropRef) return { kind: 'cru' };
      const cell = el.closest('.term-cell[data-tid]');
      // A parked pane runs nothing: what is dropped there would go nowhere (it used to be sent as terminal input and
      // lost, with "Sent to terminal"), so it says to resume first and the dragged thing stays where it was.
      if (cell && cell.classList.contains('parked-cell')) return { kind: 'parked', id: cell.dataset.tid };
      if (cell) return { kind: 'term', id: cell.dataset.tid };
      return null;
    }
    function insertRefToTarget(target, ref) {
      if (!ref || !target) return;
      if (target.kind === 'cru') { if (window.CrundiVoice.dropRef(ref)) toast('Added for Cru'); return; }
      if (target.kind === 'parked') { toast(DROP_PARKED_SAYS, ''); return; }
      if (target.kind === 'notes') {
        if (window.CrundiNotes && window.CrundiNotes.dropText(target.x, target.y, ref)) toast('Added to the note');
        return;
      }
      // A chat cell shares the .term-cell[data-tid] shape that wbDropTargetAt
      // matches, but it has no PTY — sending 'input' would silently go nowhere.
      // Drop it into that chat's composer instead.
      if (target.kind === 'term' && chatViews.has(target.id)) {
        chatViews.get(target.id).insertText(ref);
        focusTerm(target.id);
        toast('Added to chat');
        return;
      }
      if (target.kind === 'term' && ws && ws.readyState === 1) {
        // Trailing space so the next token doesn't fuse onto the ref, then focus
        // the terminal so the user can keep typing right away.
        // Several lines (a notes block) go as one bracketed paste, or the
        // terminal would submit at the first newline.
        const data = /\\n/.test(ref) ? '\\x1b[200~' + ref + '\\x1b[201~' : ref + ' ';
        ws.send(JSON.stringify({ type: 'input', id: target.id, data }));
        focusTerm(target.id);
        const v = termViews.get(target.id);
        if (v && v.term) { try { v.term.focus(); } catch { /* ignore */ } }
        toast('Sent to terminal');
      } else {
        insertIntoTermInput(ref, target.tid); // already pads with spaces + focuses the input
      }
    }
    // Pointer-based drag for panel rows (Files / Git / Kanban subtasks) so they
    // can be dropped onto a terminal/input on BOTH desktop AND mobile. (Native
    // HTML5 drag doesn't fire on touch, which is why this previously only worked
    // on PC.) Each row carries data-drag-ref / -kind / -abs.
    function dragRefHandlers(el) {
      let target = null, first = null, moved = false, viaTouch = false, lastXY = [20, 20], lit = null;
      el.addEventListener('touchstart', () => { viaTouch = true; }, { passive: true });
      el.addEventListener('mousedown', () => { viaTouch = false; });
      return {
        ghost: el.matches('.fl-f[data-fpath]') ? () => CrundiFiles.ghost(el) : null,
        onStart: () => { first = null; moved = false; },
        onMove: (x, y) => {
          lastXY = [x, y];
          if (!first) first = [x, y]; else if (Math.abs(x - first[0]) > 10 || Math.abs(y - first[1]) > 10) moved = true;
          target = wbDropTargetAt(x, y, el); document.body.classList.toggle('wb-drag-armed', !!target && target.kind !== 'parked');
          if (lit && (!target || lit !== target.el)) { lit.classList.remove('is-drop'); lit = null; }
          if (target && target.kind === 'folder' && lit !== target.el) { lit = target.el; lit.classList.add('is-drop'); }
        },
        onEnd: (commit) => {
          document.body.classList.remove('wb-drag-armed');
          // Press and hold on a file row, then let go without dragging: that
          // is the phone's right-click. (Hold and drag still inserts the path.)
          if (lit) { lit.classList.remove('is-drop'); lit = null; }
          if (viaTouch && !moved && el.matches('.fl-f[data-fpath]')) {
            target = null;
            CrundiFiles.rowMenu(el, first ? first[0] : 20, first ? first[1] : 20);
            return;
          }
          if (commit && target && target.kind === 'folder') {
            const t = target; target = null;
            CrundiFiles.dropMenu(el, t, lastXY[0], lastXY[1]);
            return;
          }
          if (commit && target && el.matches('.fl-f[data-fpath]')) {
            // Every row that was chosen goes with the one that was dragged.
            insertRefToTarget(target, CrundiFiles.dragRefs(el).map(f => target.kind === 'notes' ? f.path : formatDragRef(f.kind, f.path)).join(target.kind === 'notes' ? '\\n' : ' '));
          } else if (commit && target) {
            let v = el.dataset.dragRef || '';
            if (el.dataset.dragAbs === '1') v = absProjectPath(v);
            // A note gets the plain value (a path reads as a path); an agent
            // gets it labelled with its kind.
            insertRefToTarget(target, target.kind === 'notes' && /^(file|folder|media)$/.test(el.dataset.dragKind || 'file') ? v : formatDragRef(el.dataset.dragKind, v));
          }
          target = null;
        },
      };
    }
    // Attach the pointer-drag to every [data-drag-ref] row inside a container.
    function wireDragRefs(container) {
      (container || document).querySelectorAll('[data-drag-ref]').forEach(el => {
        if (el._dragRefWired) return;
        el._dragRefWired = true;
        makeDraggable(el, dragRefHandlers(el));
      });
    }

    // Tag a dragged reference with its type so the agent knows what it received,
    // e.g. "[File Path: C:\\proj\\x.js]", "[Kanban Task ID: ab12]".
    const DRAG_LABELS = {
      file: 'File Path', folder: 'Folder Path',
      'kanban-task': 'Kanban Task ID', 'kanban-subtask': 'Kanban Subtask ID',
      mindmap: 'Mindmap Idea ID', media: 'Media Path',
    };
    function formatDragRef(kind, value) {
      const label = DRAG_LABELS[kind];
      return label ? '[' + label + ': ' + value + ']' : value;
    }
    // Native HTML5 drag from Files/Git rows + Kanban subtasks (elements carry
    // data-drag-ref; data-drag-abs="1" = resolve to an absolute path; data-drag-kind
    // selects the type label).
    document.addEventListener('dragstart', (e) => {
      const item = e.target.closest && e.target.closest('[data-drag-ref]');
      if (!item || !e.dataTransfer) return;
      let val = item.dataset.dragRef;
      if (item.dataset.dragAbs === '1') val = absProjectPath(val);
      e.dataTransfer.setData('text/plain', formatDragRef(item.dataset.dragKind, val));
      e.dataTransfer.effectAllowed = 'copy';
    });

    // Attach button → pick a file, upload to crundi_attachments, insert its path.
    async function termAttachFile(tid) {
      if (!currentProject) { toast('Select a project first', 'error'); return; }
      termAttachFor = tid || focusedTermId;
      const input = document.getElementById('term-attach-input');
      if (input) input.click();
    }
    function arrayBufferToBase64(buf) {
      // chunked to stay clear of the call-stack/arg limits big images hit
      const bytes = new Uint8Array(buf); let bin = ''; const CH = 0x8000;
      for (let i = 0; i < bytes.length; i += CH) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
      return btoa(bin);
    }
    /**
     * POST JSON and report how much of it has gone.
     *
     * XHR rather than fetch, which cannot report upload progress at all. Shared
     * by the chat composer and the terminal input bar so both behave the same.
     */
    function uploadWithProgress(path, payload, onProgress, handle) {
      return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        if (handle) handle.abort = () => xhr.abort();
        xhr.open('POST', path);
        xhr.setRequestHeader('Content-Type', 'application/json');
        if (token) xhr.setRequestHeader('Authorization', 'Bearer ' + token);
        if (PAGE_VERSION) xhr.setRequestHeader('X-Crundi-Web', PAGE_VERSION);
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable && onProgress) onProgress(ev.loaded / ev.total);
        };
        // Once the body is sent the server still has to store it; report that
        // as sent rather than leaving the bar stuck just short of full.
        xhr.upload.onload = () => { if (onProgress) onProgress(1); };
        xhr.onload = () => {
          // A refusal in JSON keeps its HTTP status beside what it said, so the upload's alert words it right (U3).
          let d;
          try { d = JSON.parse(xhr.responseText); } catch { d = undefined; }
          if (d !== undefined) { if (xhr.status >= 400 && d && typeof d === 'object') { d.ok = false; if (!d.status) d.status = xhr.status; } resolve(d); return; }
          // Not JSON, so not this server's own answer: something between
          // here and it (a proxy, a firewall) answered instead. Say what
          // came back, or "bad response" is all anyone has to go on.
          const said = String(xhr.responseText || '').replace(/<[^>]*>/g, ' ').split(' ').filter(Boolean).join(' ').slice(0, 80);
          reject(new Error('The upload was answered with HTTP ' + xhr.status + (said ? ' (' + said + ')' : ', and nothing else') + ', not by Crundi. Something between this device and the server may have blocked it.'));
        };
        xhr.onerror = () => reject(new Error('Network error'));
        xhr.onabort = () => reject(new Error('Upload cancelled'));
        xhr.send(JSON.stringify(payload));
      });
    }

    /** Draw a terminal field's upload progress, above the field. pct null hides it. */
    function showTermUpload(name, pct, tid) {
      const foot = termFootOf(tid || focusedTermId);
      const row = foot ? foot.querySelector('.term-upload') : null;
      if (!row) return;
      if (pct === null) { row.classList.remove('on'); return; }
      row.classList.add('on');
      const p = Math.max(0, Math.min(1, pct));
      row.querySelector('.tu-name').textContent = name;
      row.querySelector('.tu-fill').style.width = (p * 100).toFixed(0) + '%';
      row.querySelector('.tu-pct').textContent = p >= 1 ? 'saving' : (p * 100).toFixed(0) + '%';
    }

    // The folder of the pane a file goes to (review F46): a worktree's chat in its project's workbench saves into the
    // worktree, never the project the page shows.
    function paneFolder(tid) {
      const t = tid ? terminals.find(x => x.id === tid) : null;
      return (t && tFolder(t)) || currentProject;
    }
    async function uploadAttachment(file, tid) {
      if (!file || !currentProject) return;
      tid = tid || focusedTermId;
      const foot = termFootOf(tid);
      const btn = foot ? foot.querySelector('.term-attach-btn') : null;
      if (btn) btn.disabled = true;
      let name = file.name || ('image.' + ((file.type || 'image/png').split('/')[1] || 'png'));
      showTermUpload(name, 0, tid);
      try {
        const b64 = arrayBufferToBase64(await file.arrayBuffer());
        const d = await uploadWithProgress('/api/attachments/upload',
          { project: paneFolder(tid), name, data: b64 },
          (p) => showTermUpload(name, p, tid));
        if (d.ok && d.path) { insertIntoTermInput(d.path, tid); toast('Attached: ' + d.name); }
        else toast('Upload failed: ' + (d.error || '?'), 'error');
      } catch (err) { toast('Upload failed: ' + err.message, 'error'); }
      finally {
        if (btn) btn.disabled = false;
        // Held briefly so a fast upload does not just flicker.
        setTimeout(() => showTermUpload(name, null, tid), 400);
      }
    }

    // Back-compat alias: a few callers still say "fit the terminal".

    // Per-terminal selection overlay (mobile: lets you select/copy text without
    // the touch-scroll interceptor fighting the selection).
    function termToggleSelect(id) {
      const v = termViews.get(id); if (!v) return;
      const overlay = v.cellEl.querySelector('.term-select-overlay');
      const btn = v.cellEl.querySelector('.term-select-toggle');
      if (!overlay) return;
      const isActive = overlay.classList.contains('visible');
      if (isActive) {
        overlay.classList.remove('visible');
        if (btn) { btn.classList.remove('active'); btn.textContent = 'Select'; }
        return;
      }
      const buf = v.term.buffer.active;
      const lines = [];
      for (let i = 0; i < buf.length; i++) {
        const line = buf.getLine(i);
        if (line) lines.push(line.translateToString(true));
      }
      overlay.textContent = lines.join('\\n');
      overlay.classList.add('visible');
      const lineH = overlay.scrollHeight / Math.max(lines.length, 1);
      overlay.scrollTop = buf.viewportY * lineH;
      if (btn) { btn.classList.add('active'); btn.textContent = 'Done'; }
    }

    // ─── Reconnecting line ───
    // A dropped connection that comes straight back (a phone waking, a tab
    // returning) should not show anything, so the line and the pill wait a
    // moment before they change. After a while the pill's tooltip and the
    // screen-reader text say more, since by then it is the network or the
    // server and not a blip.
    let reconnShowTimer = null, reconnSlowTimer = null, reconnBackTimer = null, reconnShown = false;
    // The line is ds-reconn at the top bar's foot: a sweep while it tries (the one loop it has, and only while
    // the state lasts), still red while this device is offline, green once when it is back, then hidden.
    function reconnLine(cls) {
      const line = $('#reconn-line');
      if (!line) return;
      const want = cls ? 'ds-reconn ' + cls : 'ds-reconn';
      if (line.className !== want) line.className = want;
      line.hidden = !cls;
    }
    function reconnPaint(slow) {
      const offline = navigator.onLine === false;
      const say = $('#reconn-say');
      const text = offline ? 'This device is offline.'
        : slow ? 'Still trying. Crundi may be restarting, or the network may be down.' : 'Reconnecting';
      shlSetConn(offline ? 'bad' : 'warn', text);
      reconnLine(offline ? 'is-off' : 'is-busy');
      if (say && say.textContent !== text) say.textContent = text;
    }
    function reconnShow() {
      if (!appReady || reconnShowTimer || reconnShown) return;
      reconnShowTimer = setTimeout(function () {
        reconnShowTimer = null;
        reconnShown = true;
        clearTimeout(reconnBackTimer);
        reconnPaint(false);
        reconnSlowTimer = setTimeout(function () { reconnPaint(true); }, 9000);
      }, 1200);
    }
    function reconnHide() {
      clearTimeout(reconnShowTimer); clearTimeout(reconnSlowTimer);
      reconnShowTimer = reconnSlowTimer = null;
      const say = $('#reconn-say');
      shlSetConn('ok', 'Connected to ' + location.host);
      if (!reconnShown) return;
      reconnShown = false;
      // A moment of green, so the person who saw it go sees it come back; then the line is hidden.
      reconnLine('is-back');
      clearTimeout(reconnBackTimer);
      reconnBackTimer = setTimeout(function () { reconnLine(''); }, 1700);
      if (say) say.textContent = 'Connected again.';
    }
    // Going offline or back online while the line is up changes what it says.
    window.addEventListener('offline', function () { if (reconnShown) reconnPaint(false); });
    window.addEventListener('online', function () { if (reconnShown) reconnPaint(false); });

    // ─── WebSocket ───
    function connectWS() {
      clearTimeout(reconnectTimer);
      // Refused for being out of date: the socket is refused too, and retrying
      // behind the update screen would only knock on a closed door.
      if (clientRefused) return;
      // Detach the previous socket's handlers BEFORE closing it, so replacing a
      // (possibly still-open) socket can't fire a stray onclose that schedules
      // another reconnect — which would loop every few seconds and flap the badge.
      if (ws) { ws.onopen = ws.onmessage = ws.onerror = null; ws.onclose = null; try { ws.close(); } catch {} }

      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = proto + '//' + location.host + '/ws?token=' + encodeURIComponent(token) + (PAGE_VERSION ? '&web=' + encodeURIComponent(PAGE_VERSION) : '');
      ws = new WebSocket(url);

      ws.onopen = () => {
        reconnHide();
        // Re-subscribe every mounted terminal. Reset each first so the scrollback
        // the server re-sends on subscribe replaces (not duplicates) the buffer.
        for (const [id, v] of termViews) {
          try { v.term.reset(); } catch { /* ignore */ }
          ws.send(JSON.stringify({ type: 'subscribe', id }));
        }
        // Chat cells re-subscribe too; the server replays the conversation, so
        // applyHistory() rebuilds the log and re-arms any parked prompt.
        for (const [, c] of chatViews) { try { c.resubscribe(); } catch { /* ignore */ } }
        fitAllTerms();
        if (window.CrundiDocker) window.CrundiDocker.onReconnect();
        // Cru's own socket comes back with the page's (crundi-voice.js).
        try { window.dispatchEvent(new CustomEvent('crundi-connected')); } catch { /* an old browser: Cru tries on its own */ }
        if (infoView && currentTab === 'info') infoView.live();
        reportPresence(true); // re-assert presence on a fresh socket
      };

      ws.onmessage = (e) => {
        let msg;
        try { msg = JSON.parse(e.data); } catch { return; }
        if (msg.type === 'output' && msg.id) {
          const v = termViews.get(msg.id);
          if (v) v.term.write(msg.data);
        }
        if (msg.type === 'ui-history' && msg.id) {
          const c = chatViews.get(msg.id);
          if (c) { chatLiveFromWs(msg.id, msg.session, null); c.applyHistory(msg.session); }
          const dv = facDockViews.get(msg.id);
          if (dv) { try { dv.applyHistory(msg.session); } catch { /* gone */ } }
        }
        if (msg.type === 'ui-event' && msg.id) {
          const c = chatViews.get(msg.id);
          if (c) { chatLiveFromWs(msg.id, null, msg.event); c.applyEvent(msg.event); }
          const dv = facDockViews.get(msg.id);
          if (dv) { try { dv.applyEvent(msg.event); } catch { /* gone */ } }
        }
        if (msg.type === 'server-log') {
          if (infoView) infoView.log(msg);
        }
        // The PC app: Cru has news (a watched chat finished or waits on the
        // owner) and no voice screen is open, so it opens and says it.
        if (msg.type === 'voice-report' && window.api && window.CrundiVoice && window.CrundiVoice.report && userRole !== 'collaborator') {
          // Only a question or a permission comes to the front (as Hey Cru does); a finished turn is just said.
          if (msg.needsOwner && window.api.showWindow) window.api.showWindow();
          window.CrundiVoice.report(String(msg.speak || ''), String(msg.show || ''), voiceOpts(), Array.isArray(msg.media) ? msg.media : null);
        }
        if (msg.type === 'kid-mode' && msg.kid) applyKidMode(msg.kid);
        if (msg.type === 'pc-lock' && msg.lock) { applyPcLock(msg.lock); settingsEvent('pc-lock', msg.lock); }
        if (typeof msg.type === 'string' && msg.type.indexOf('docker-') === 0 && window.CrundiDocker) {
          window.CrundiDocker.handleMessage(msg);
        }
        if ((msg.type === 'workers' || msg.type === 'worker-storage' || (typeof msg.type === 'string' && msg.type.indexOf('worker-term-') === 0)) && window.CrundiWorkers) {
          window.CrundiWorkers.handleMessage(msg);
        }
        // A PC came, went or changed its switches: the "Runs on" choice follows.
        if (msg.type === 'workers') loadChatPlaces(true);
        // "Bring changes back" from a PC, as it goes and how it ended.
        if (msg.type === 'pc-pull' && pcPullInit()) window.CrundiPcPull.handleEvent(msg);
      };

      ws.onclose = () => {
        reconnShow();
        reconnectTimer = setTimeout(connectWS, 3000);
      };

      ws.onerror = () => { /* onclose will fire */ };
    }

    // ─── Presence ───
    // Tell the server whether the user is actively focused on this window (the
    // browser tab or the Electron app). When present, the server skips the
    // agent-done / needs-input Telegram ping — the user is already here.
    // hasFocus() is true only while THIS tab/window holds OS focus, so a tab in
    // the background, or a window left open on a LOCKED PC (lock drops focus),
    // both report not-present and still get the Telegram alert.
    //
    // Two more facts ride along, for parking idle chats (server: projectSeenAt):
    // which project this window is showing, and whether anyone has touched it
    // lately. Focus alone said "here" for a window left in front on a machine
    // nobody was at, and "here" in one project kept every other project awake.
    // The active flag itself is unchanged, so Telegram's "when away" behaves as before.
    const ENGAGED_MS = 10 * 60 * 1000;
    let _present = null;
    let _lastInputAt = Date.now();
    let _sentProject = null;
    const noteInput = () => { _lastInputAt = Date.now(); };
    ['pointerdown', 'keydown', 'wheel', 'touchstart', 'mousemove'].forEach(ev => window.addEventListener(ev, noteInput, { passive: true, capture: true }));
    // A panel's frame swallows the pointer and keys inside it; it says so here.
    window.crundiNoteInput = noteInput;
    function reportPresence(force) {
      const active = document.hasFocus() && document.visibilityState === 'visible';
      const project = currentProject || '';
      if (!force && active === _present && project === _sentProject) return;
      _present = active;
      _sentProject = project;
      const engaged = active && (Date.now() - _lastInputAt) < ENGAGED_MS;
      if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'presence', active, engaged, project }));
    }
    window.addEventListener('focus', () => reportPresence());
    window.addEventListener('blur', () => reportPresence());
    document.addEventListener('visibilitychange', () => reportPresence());
    // Heartbeat refreshes the server's presence TTL while focused, so a silently
    // dropped socket's presence lapses (server stops muting) instead of sticking.
    // Kept well under the server TTL (150s) so a few slipped/dropped beats during
    // a busy session don't expire presence and leak "away" notifications.
    setInterval(() => { if (_present) reportPresence(true); }, 25000);

    // ─── SSE for state updates ───
    // One place both the SSE push and the startup fetch land, so a browser's
    // first paint and its later updates cannot disagree about what is running.
    // What this browser is allowed to be. Server-enforced either way; this
    // only decides what is worth showing.
    let userRole = 'owner';
    let collabInfo = null;
    let collabAutoPicked = false;   // once per page load, so choosing "none" later sticks

    /**
     * Hide what a collaborator has no route to.
     *
     * Presentation only. Every one of these is refused server-side as well, and
     * that is the control — this exists so they are not shown doors that open
     * onto a 403.
     */
    const COLLAB_HIDDEN_TABS = ['secrets', 'schedule', 'docker', 'homepool', 'workers', 'info', 'settings', 'widgets', 'factories', 'notes'];
    const COLLAB_HIDDEN_WB = ['factory', 'notes'];
    const wbHidden = (kind) => userRole === 'collaborator' && COLLAB_HIDDEN_WB.indexOf(kind) >= 0;

    function applyRoleToUi() {
      const collab = userRole === 'collaborator';
      document.body.classList.toggle('is-collab', collab);
      if (collab) shlTgForget();
      for (const b of $$('.tab-btn')) {
        const hide = collab && COLLAB_HIDDEN_TABS.indexOf(b.dataset.tab) >= 0;
        b.classList.toggle('collab-hide', hide);
      }
      // The workbench add menu and the empty-leaf chips both offer panels; a
      // collaborator gets no terminal cell and no git panel.
      for (const el of $$('[data-action="wb-add"]')) {
        el.classList.toggle('collab-hide', wbHidden(el.dataset.kind));
      }
      if (wbCells.some(c => wbHidden(c.kind))) { wbCells = wbCells.filter(c => !wbHidden(c.kind)); renderTermGrid(); }   // kept from the owner's visit
      // Standing on a tab that has just been taken away.
      if (collab && COLLAB_HIDDEN_TABS.indexOf(currentTab) >= 0) switchTab('workbench');
      const push = document.getElementById('collab-push');
      const merge = document.getElementById('collab-merge');
      if (push) push.hidden = !collab;
      if (merge) merge.hidden = !collab;
      const appr = document.getElementById('approvals-btn');
      if (appr && collab) appr.hidden = true;   // the inbox is the owner's
      // Cru is the owner's: for a collaborator the mark is the logo, not a button that does nothing.
      const mark = document.getElementById('shl-mark');
      if (mark) {
        mark.classList.toggle('shl-mark--logo', collab);
        if (collab) { mark.removeAttribute('data-action'); mark.setAttribute('role', 'img'); mark.tabIndex = -1; mark.title = 'Crundi'; mark.setAttribute('aria-label', 'Crundi'); }
        else if (!mark.dataset.action) { mark.dataset.action = 'voice-open'; mark.removeAttribute('role'); mark.removeAttribute('tabindex'); shlMarkLabel(); }
      }
      shlTabsFit();
      shlPhoneSync();
    }

    // ─── Crundi's inbox ───
    //
    // Everything the server meant for the owner, kept on the server whatever
    // channels are on, in THREADS: one per chat, one per project (what came
    // with no chat), Cru's reports, and Crundi itself. Opened from the
    // envelope. The server pushes
    // 'inbox' { unread, item?, thread? } whenever it changes.
    // The list, the conversations and Copy are app/vendor/crundi-inbox.js (ibx- in src/design-system/inbox.css).
    let ibxView = null;
    let ibxHashDone = false;
    function ibx() {
      if (!ibxView && window.CrundiInbox) {
        ibxView = CrundiInbox.mount(document.getElementById('inbox-panel'), {
          apiFetch: (path, o) => apiFetch(path, o),
          toast: (text, kind) => toast(text, kind),
          copy: (text) => CrundiDS.copy(text),
          visible: () => currentTab === 'inbox',
          allowed: () => userRole !== 'collaborator',
          count: ibxBadge,
          mediaUrl: (m, download) => m.url + (m.url.indexOf('?') >= 0 ? '&' : '?') + 'token=' + encodeURIComponent(token || '') + (download ? '&download=1' : ''),
          download: (o) => crundiDownload(o),
          picture: (m) => {
            const q = m.url + (m.url.indexOf('?') >= 0 ? '&' : '?');
            openMediaLightbox({ kind: 'image', originalName: m.name, url: q + 'token=' + encodeURIComponent(token || ''), save: () => crundiDownload({ url: q + 'download=1', name: m.name, size: m.size }) });
          },
          pic: (t) => {
            const key = String(t.project || '').toLowerCase();
            const p = projects.find(x => String(x.alias || '').toLowerCase() === key) || projects.find(x => String(x.name || '').toLowerCase() === key);
            return shlPicHtml(p || { name: t.project }, 16);
          },
          openChat: (id, project) => {
            if (goToChat(id)) return;
            switchTab('workbench');
            if (project) selectProject(project);
            toast('That chat is not open any more');
          },
          openLink: (link) => {
            const run = (/^\\/factories\\/run\\/([\\w-]+)\\/?$/.exec(link) || [])[1];
            if (run && window.CrundiFactoryBench && window.CrundiFactoryBench.openRunAt) window.CrundiFactoryBench.openRunAt(factoryCtx(), run, {});
            else window.open(link, '_blank', 'noopener');
          },
        });
      }
      return ibxView;
    }
    function ibxHere() { return userRole !== 'collaborator' && !(ibxView && !ibxView.supported); }
    function ibxBadge(unread) {
      const n = ibxHere() ? unread : 0;
      const btn = document.getElementById('inbox-btn');
      const b = document.getElementById('inbox-badge');
      if (btn) {
        btn.style.display = ibxHere() ? '' : 'none';
        btn.classList.toggle('has-unread', n > 0);
        btn.title = n ? 'Inbox: ' + n + ' unread' : 'Inbox';
        ibxLit();
      }
      if (b) { b.textContent = n > 99 ? '99+' : String(n); b.style.display = n > 0 ? '' : 'none'; }
      shlInboxCount(n);
    }
    // The envelope is lit while the inbox is open, on the desktop as in the phone's bottom bar.
    function ibxLit() {
      const btn = document.getElementById('inbox-btn'), on = currentTab === 'inbox';
      if (!btn || btn.classList.contains('is-on') === on) return;
      btn.classList.toggle('is-on', on); btn.classList.toggle('is-active', on);
      if (on) btn.setAttribute('aria-current', 'page'); else btn.removeAttribute('aria-current');
    }
    function openInbox(itemId) {
      switchTab('inbox');
      if (ibx()) ibx().open(itemId);
      // Opened at a message, by a link: Back goes to the list even when nothing was touched first.
      if (itemId) backArm();
    }
    // #inbox or #inbox/<id> (the link in a Telegram copy, a browser push).
    function ibxFromHash() {
      const h = String(location.hash || '');
      if (h.indexOf('#inbox') !== 0) return;
      let id = h.length > 7 ? h.slice(7) : '';
      try { id = decodeURIComponent(id); } catch (err) { id = ''; }
      try { history.replaceState(null, '', location.pathname + location.search); } catch (err) { /* fine */ }
      openInbox(id);
    }
    window.addEventListener('hashchange', ibxFromHash);
    function ibxOnEvent(d) {
      if (!d) return;
      // A new message: its first line in the project name's place, once (Q9a).
      if (d.item && userRole !== 'collaborator') shlFlash(d.item);
      if (ibx()) ibx().event(d);
    }
    document.addEventListener('click', (e) => {
      if (e.target && e.target.closest && e.target.closest('[data-ibx="show"]')) openInbox('');
    });

    // ─── Approvals inbox ───
    //
    // Secrets, chat permission cards and collaborator requests in one list. It
    // deliberately does not replace any of them: a chat card still works in
    // the chat, which is why "Open" here jumps to it rather than answering.
    // A chat's homepool request (capability 'homepool-in-chat') is the one chat
    // item answered here too: as asked, or refused; its limits are set on its
    // card in the chat, which "Open the chat" goes to.
    let approvalItems = [];

    function renderApprovals() {
      const btn = document.getElementById('approvals-btn');
      const cnt = document.getElementById('approvals-count');
      const panel = document.getElementById('appr-panel');
      if (!btn || !cnt || !panel) return;
      const n = approvalItems.length;
      // Hidden entirely at zero: a permanent icon that is usually grey teaches
      // you to stop looking at it.
      btn.hidden = !(n > 0 && userRole !== 'collaborator');
      if (cnt.textContent !== String(n)) cnt.textContent = String(n);
      btn.setAttribute('aria-label', n ? n + ' waiting on you' : 'Things waiting on you');
      if (!n) shlApprClose();
      shlPhoneSync();
      let h = '';
      // The rows as the phone draws them (Approvals.kt): where it comes from in a word, ds buttons, the first yes primary.
      const SRC = { secret: 'Secret', collab: 'Collaborator', kid: 'Kid', cru: 'Cru', chat: 'Chat', homepool: 'Homepool' };
      const B = (cls) => 'ds-btn ds-btn--sm' + (cls ? ' ' + cls : '');
      if (!n) { panel.textContent = ''; panel.appendChild(CrundiDS.empty({ icon: 'shield', title: 'Nothing is waiting' })); return; }
      h = '<div class="shl-appr__bar"><span>' + n + ' waiting</span>'
        + '<button type="button" class="' + B('ds-btn--ghost') + '" data-action="appr-clear-all" title="Dismiss everything in this list">Clear all</button></div>';
      for (const it of approvalItems) {
        const who = it.name ? escHtml(it.name) + ': ' : '';
        const src = SRC[it.source] || String(it.source || '').replace(/^./, (c) => c.toUpperCase());
        h += '<div class="shl-appr__it" data-appr="' + escHtml(it.id) + '">'
          + '<div class="shl-appr__head"><span class="shl-appr__src">' + escHtml(src) + '</span>'
          + '<span class="shl-appr__t">' + who + escHtml(it.title || '') + '</span></div>';
        if (it.project) h += '<div class="shl-appr__proj">' + escHtml(it.project) + '</div>';
        if (it.detail) h += '<div class="shl-appr__detail' + (it.command || (it.source === 'collab' && it.kind === 'command') ? ' is-code' : '') + '">' + escHtml(String(it.detail).slice(0, 1200)) + '</div>';
        h += '<div class="shl-appr__acts">';
        if (it.source === 'collab' && it.host) {
          // A website. Once is often not what you mean: allowing it for the
          // chat, or for this person from now on, saves the next wait.
          h += '<button type="button" class="' + B('ds-btn--primary') + '" data-action="appr-yes" data-id="' + escHtml(it.id) + '" title="Only this request">Allow once</button>'
            + '<button type="button" class="' + B() + '" data-action="appr-yes-session" data-id="' + escHtml(it.id) + '" title="Until this chat closes">This session</button>'
            + '<button type="button" class="' + B() + '" data-action="appr-yes-always" data-id="' + escHtml(it.id) + '" title="Add ' + escHtml(it.host) + ' to their allowed sites">Always</button>'
            + '<button type="button" class="' + B() + '" data-action="appr-no" data-id="' + escHtml(it.id) + '">Decline</button>';
        } else if (it.source === 'collab' && it.kind === 'command') {
          // A command you asked for in a collaborator's chat. Runs outside the
          // sandbox; the output goes to their chat.
          h += '<button type="button" class="' + B('ds-btn--primary') + '" data-action="appr-yes" data-id="' + escHtml(it.id) + '" title="Runs outside the sandbox as the server user; the output goes to their chat">Run</button>'
            + '<button type="button" class="' + B() + '" data-action="appr-no" data-id="' + escHtml(it.id) + '">Decline</button>';
        } else if (it.source === 'collab' && it.kind === 'tool') {
          // Any other permission from a collaborator's chat: once, or for the
          // rest of that chat (the CLI keeps the rule until the chat closes).
          h += '<button type="button" class="' + B('ds-btn--primary') + '" data-action="appr-yes" data-id="' + escHtml(it.id) + '" title="Only this request">Allow once</button>'
            + '<button type="button" class="' + B() + '" data-action="appr-yes-session" data-id="' + escHtml(it.id) + '" title="Allow this kind of request until the chat closes">This session</button>'
            + '<button type="button" class="' + B() + '" data-action="appr-no" data-id="' + escHtml(it.id) + '">Decline</button>';
        } else if (it.source === 'collab') {
          h += '<button type="button" class="' + B('ds-btn--primary') + '" data-action="appr-yes" data-id="' + escHtml(it.id) + '">Approve</button>'
            + '<button type="button" class="' + B() + '" data-action="appr-no" data-id="' + escHtml(it.id) + '">Decline</button>';
        } else if (it.source === 'kid' || it.source === 'cru') {
          // Kid Cru asking the parent, or Cru asking from a wake-up: each answer the question offers.
          h += (it.choices || []).map(function (c, k) { return '<button type="button" class="' + B(k === 0 && c.id !== 'no' ? 'ds-btn--primary' : '') + '" data-action="' + (it.source === 'cru' ? 'appr-cru' : 'appr-kid') + '" data-id="' + escHtml(it.id) + '" data-choice="' + escHtml(c.id) + '">' + escHtml(c.label) + '</button>'; }).join('');
        } else if (it.source === 'homepool') {
          h += '<button type="button" class="' + B('ds-btn--primary') + '" data-action="appr-yes" data-id="' + escHtml(it.id) + '" title="As the chat asked: its networks, no expiry, no cap">Approve</button>'
            + '<button type="button" class="' + B() + '" data-action="appr-no" data-id="' + escHtml(it.id) + '">Refuse</button>'
            + '<button type="button" class="' + B('ds-btn--ghost') + '" data-action="appr-goto" data-sid="' + escHtml(it.sessionId || '')
            + '" data-proj="' + escHtml(it.project || '') + '" title="Its card in the chat sets the networks, the expiry and a daily cap">Open the chat</button>';
          h += '</div></div>';
          continue;
        } else if (it.source === 'chat') {
          // Answered in the chat, where the full input and the always-allow
          // choice live. Duplicating that here would mean two half-answers.
          h += '<button type="button" class="' + B() + '" data-action="appr-goto" data-sid="' + escHtml(it.sessionId || '')
            + '" data-proj="' + escHtml(it.project || '') + '">Open the chat</button>';
        } else {
          h += '<button type="button" class="' + B() + '" data-action="appr-goto-secrets">Open secrets</button>';
        }
        // Everything can be dismissed. A chat card only leaves this list (it is
        // still answerable in its chat); anything that exists only here — a
        // secret request, a collaborator request — is declined, so nothing is
        // left waiting on an answer that can no longer be given.
        h += '<button type="button" class="' + B('ds-btn--ghost') + '" data-action="appr-dismiss" data-id="' + escHtml(it.id) + '" data-src="' + escHtml(it.source) + '"'
          + ' title="' + (it.source === 'chat' ? 'Hide here; still answerable in the chat' : 'Decline and remove') + '">Dismiss</button>';
        h += '</div></div>';
      }
      panel.innerHTML = h;
    }

    async function dismissApprovals(list) {
      if (!list.length) return;
      // Take them out straight away; the server's broadcast confirms it.
      const ids = new Set(list.map(function (x) { return x.id; }));
      approvalItems = approvalItems.filter(function (it) { return !ids.has(it.id); });
      renderApprovals();
      try {
        const r = await apiFetch('/api/approvals', {
          method: 'POST', body: JSON.stringify({ action: 'dismiss', items: list }),
        }).then(x => x.json());
        if (!r.ok) toast(r.error || 'Could not dismiss that', 'error');
      } catch (e) { toast('Could not dismiss that', 'error'); }
    }

    async function decideApproval(id, approve, scope) {
      // A homepool request is decided by its source; the others by their id alone, as before.
      const item = approvalItems.find(function (x) { return x.id === id; });
      const hp = !!(item && item.source === 'homepool');
      try {
        const r = await apiFetch('/api/approvals', {
          method: 'POST', body: JSON.stringify(hp ? { id, approve, source: 'homepool' } : { id, approve, scope: scope || 'once' }),
        }).then(x => x.json());
        if (hp) { toast(!r.ok ? (r.error || 'That could not be applied') : approve ? 'Homepool access approved' : 'Homepool request refused', r.ok ? 'success' : 'error'); return; }
        if (!r.ok) toast(r.error || 'That could not be applied', 'error');
        else if (r.merge && !r.merge.ok) toast(r.merge.error || 'The merge failed', 'error');
        else if (r.merge) toast('Merged ' + r.merge.merged + ' into ' + r.merge.into, 'success');
        else if (r.running) toast('Running. The output will go to their chat.', 'success');
        else if (r.service && !r.service.ok) toast('Approved, but it could not be registered: ' + (r.service.error || 'unknown error'), 'error');
        else if (r.service) toast('Service registered', 'success');
        else if (r.forward && !r.forward.ok) toast('Approved, but the forward could not be created: ' + (r.forward.error || 'unknown error'), 'error');
        else if (r.forward) toast('Published ' + (r.forward.forward && r.forward.forward.url ? r.forward.forward.url : ''), 'success');
        else if (r.tunnel && !r.tunnel.ok) toast('Approved, but the tunnel could not be turned on: ' + (r.tunnel.error || 'unknown error'), 'error');
        else if (r.tunnel) toast(r.tunnel.running ? 'Tunnel starting' : 'Tunnel on: it starts when the service runs', 'success');
        else toast(approve ? 'Approved' : 'Declined', 'success');
      } catch (e) { toast('That could not be applied', 'error'); }
    }

    // The panel of things waiting on you: a dialog under its button on the desktop, a sheet on the phone.
    // A trigger says whether its sheet is open (aria-expanded), whatever closes the sheet (a row, the scrim, Esc,
    // a drag, Back): it watches the sheet's hidden attribute, set once per sheet.
    function shlSheetTrigger(sheet, trigger) {
      if (!sheet || !trigger) return;
      trigger.setAttribute('aria-expanded', 'true');
      if (sheet.__shlTrig) { sheet.__shlTrig.t = trigger; return; }
      const box = sheet.__shlTrig = { t: trigger };
      if (window.MutationObserver) new MutationObserver(() => { if (sheet.hidden && box.t) box.t.setAttribute('aria-expanded', 'false'); })
        .observe(sheet, { attributes: true, attributeFilter: ['hidden'] });
    }
    // The panel of things waiting on you: a dialog under its button on the desktop (Esc closes it, focus goes in
    // when it opens and back to the button when it closes), a sheet on the phone.
    function shlApprOpen(trigger) {
      const panel = document.getElementById('appr-panel');
      const btn = document.getElementById('approvals-btn');
      if (!panel) return;
      if (isPhone()) {
        const sh = shlSheet('shl-appr-sheet', 'Things waiting on you');
        const slot = sh.querySelector('.shl-sheet__body');
        if (panel.parentNode !== slot) slot.appendChild(panel);
        panel.hidden = false;
        CrundiDS.openSheet(sh);
        if (btn && !btn.hidden) shlSheetTrigger(sh, btn);
        return;
      }
      if (panel.parentNode !== document.body) document.body.appendChild(panel);
      if (!panel.hidden) { shlApprClose(); return; }
      panel.hidden = false;
      const at = trigger || btn;
      if (at) {
        at.setAttribute('aria-expanded', 'true');
        const r = at.getBoundingClientRect();
        panel.style.top = Math.round(r.bottom + 4) + 'px';
        panel.style.right = Math.max(8, Math.round(document.documentElement.clientWidth - r.right)) + 'px';
      }
      if (!panel.hasAttribute('tabindex')) panel.tabIndex = -1;
      const first = panel.querySelector('button, [href], input, select, textarea');
      (first || panel).focus();
      document.addEventListener('pointerdown', shlApprOutside, true);
      document.addEventListener('keydown', shlApprKey, true);
    }
    function shlApprKey(e) {
      if (e.key !== 'Escape') return;
      e.preventDefault(); e.stopPropagation();
      shlApprClose(true);
    }
    function shlApprOutside(e) {
      const panel = document.getElementById('appr-panel'), btn = document.getElementById('approvals-btn');
      if (panel && panel.contains(e.target)) return;
      if (btn && btn.contains(e.target)) return;
      shlApprClose(false);
    }
    function shlApprClose(giveBack) {
      document.removeEventListener('pointerdown', shlApprOutside, true);
      document.removeEventListener('keydown', shlApprKey, true);
      const panel = document.getElementById('appr-panel');
      const btn = document.getElementById('approvals-btn');
      if (btn) btn.setAttribute('aria-expanded', 'false');
      const sh = document.getElementById('shl-appr-sheet');
      if (sh && !sh.hidden) { CrundiDS.closeSheet(); return; }
      if (!panel || panel.parentNode !== document.body || panel.hidden) return;
      const inside = panel.contains(document.activeElement);
      panel.hidden = true;
      // Back to the button: by Esc, or when the focus was in the panel (its last item was just answered).
      if (btn && !btn.hidden && (giveBack !== false || inside)) btn.focus();
    }

    // ─── A collaborator's own actions ───

    // Push and Ask to merge ask first in the system's dialog (a sheet on the phone), not the browser's prompt(),
    // which blocked the page (F230). Ask to merge has a field for a note to the owner; it may stay empty.
    function shlCollabAsk(kind, btn) {
      if (!collabInfo || !window.CrundiDS) return;
      const merge = kind === 'merge';
      const sh = shlSheet('shl-collab-ask', merge ? 'Ask the owner to merge' : 'Push your branch');
      sh.classList.add('shl-sheet--dialog', 'shl-ask');
      const body = sh.querySelector('.shl-sheet__body');
      body.innerHTML = '<div class="shl-ask__why ds-t-desc">' + (merge
          ? 'The owner gets your request with your note, and merges your branch when it is ready.'
          : 'Your branch goes up so the owner can see your work. Nothing is merged.') + '</div>'
        + (merge ? '<div class="ds-composer shl-ask__comp"><textarea class="ds-composer__text" maxlength="2000" placeholder="Anything the owner should know before merging? (optional)" aria-label="A note for the owner"></textarea></div>' : '')
        + '<div class="shl-ask__row"><button type="button" class="ds-btn ds-btn--ghost" data-action="shl-close">Cancel</button>'
        + '<button type="button" class="ds-btn ds-btn--primary shl-ask__go">' + ic(merge ? 'git-branch' : 'upload') + (merge ? 'Ask to merge' : 'Push') + '</button></div>';
      const go = body.querySelector('.shl-ask__go'), box = body.querySelector('textarea');
      go.addEventListener('click', () => {
        const note = box ? box.value : '';
        CrundiDS.closeSheet();
        if (merge) collabAskMerge(btn, note); else collabPush(btn);
      });
      if (box) box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); go.click(); } });
      CrundiDS.openSheet(sh);
      if (btn) shlSheetTrigger(sh, btn);
      requestAnimationFrame(() => { try { (box || go).focus(); } catch { /* not yet */ } });
    }
    async function collabPush(btn) {
      if (!collabInfo) return;
      const proj = (collabInfo.projects && collabInfo.projects[0]) || currentProject;
      if (btn) btn.setAttribute('aria-busy', 'true');
      try {
        const r = await apiFetch('/api/collab/push', {
          method: 'POST', body: JSON.stringify({ project: currentProject || proj }),
        }).then(x => x.json());
        if (r.ok) toast('Pushed ' + r.branch, 'success');
        else toast(r.error || 'Push failed', 'error');
      } catch (e) { toast('Push failed', 'error'); }
      if (btn) btn.removeAttribute('aria-busy');
    }

    async function collabAskMerge(btn, msg) {
      if (!collabInfo) return;
      if (btn) btn.setAttribute('aria-busy', 'true');
      try {
        const r = await apiFetch('/api/collab/request', {
          method: 'POST',
          body: JSON.stringify({ kind: 'merge', project: currentProject, message: msg }),
        }).then(x => x.json());
        if (r.ok) toast('Sent to the owner', 'success');
        else toast(r.error || 'Could not send that', 'error');
      } catch (e) { toast('Could not send that', 'error'); }
      if (btn) btn.removeAttribute('aria-busy');
    }

    function applyState(state) {
      if (!state) return;
      if (state.role && state.role !== userRole) { userRole = state.role; applyRoleToUi(); }
      collabInfo = state.collab || null;
      renderCollabBar();
      checkDockerPresence();
      terminals = state.terminals || [];
      if (state.services) { services = state.services; if (servicesView) servicesView.state(services); }   // the sidebar's marks, and the tab follows
      if (state.scheduled) scheduledProjects = state.scheduled;
      if (state.factoryRuns) { factoryRuns = state.factoryRuns; renderFactoryBadge(); }
      if (state.projects) projects = state.projects;
      // A collaborator signing in landed on "No project" with only Mindmap and
      // Media showing, and had to discover the sidebar before anything worked.
      // They hold a known, short list — open the first one for them.
      if (userRole === 'collaborator' && !currentProject && projects && projects.length && !collabAutoPicked) {
        collabAutoPicked = true;
        selectProject(projects[0].alias);
      }
      autoPickProject();
      renderProjects();
      // Status dots/badges update in place every push (cheap, no focus loss).
      updateLiveCellHeads();
      // The phone's strip follows the same dots and titles (it compares before it writes).
      shlStripSync();
      // Only rebuild the grid when the terminal SET/layout actually changes -
      // NOT for agent-status changes (working<->done), which are excluded from
      // the signature so a rebuild cannot re-parent cells and steal typing focus.
      // Titles are left out as well: updateLiveCellHeads() above has already
      // written a new one into its header, and a chat that names itself must
      // not make every pane on screen reload.
      const termSig = JSON.stringify(terminals.map(t => [t.id, t.project, t.order, t.status]));
      if (termSig !== lastTermSig) { lastTermSig = termSig; renderTermGrid(); }
    }

    function connectSSE() {
      clearTimeout(sseReconnectTimer);
      if (sse) { try { sse.close(); } catch {} }
      const es = sse = new EventSource('/api/events?token=' + encodeURIComponent(token));
      es.addEventListener('state', (e) => {
        try {
          applyState(JSON.parse(e.data));
        } catch { /* ignore */ }
      });

      es.addEventListener('backup', (e) => {
        let d; try { d = JSON.parse(e.data); } catch { return; }
        onBackupStatus(d);
      });
      refreshBackupNotice();
      es.addEventListener('notes', (e) => {
        let d; try { d = JSON.parse(e.data); } catch { return; }
        if (!currentProject || d.project !== lc(curBase())) return;
        notesViews.forEach(v => { try { if (v.kind === 'editor') v.view.remoteChange(d); else v.view.reload(); } catch { /* ignore */ } });
        if (notesTab && notesTab.mgr) notesTab.mgr.remoteChange(d);
      });
      es.addEventListener('kanban', (e) => {
        try {
          const d = JSON.parse(e.data);
          // On its tab or in a workbench panel (D9): wherever the board is on screen, it follows.
          if (kanbanVisible() && currentProject && d.project === lc(curBase())) {
            loadKanban();
          }
        } catch { /* ignore */ }
      });
      // The Git tab's two events (3.7): a write by any route, and an operation that started, moved or ended.
      es.addEventListener('git', (e) => {
        try { if (gitTab) gitTab.event('git', JSON.parse(e.data)); } catch (err) { /* a malformed frame must not stop the stream */ }
      });
      // A project's worktrees changed (next-4.md B): a list this page has is asked again only while it shows; a
      // project whose list it never read takes its count from the event (the arrow comes or goes), nothing read
      // (review F60 d). A server whose event has no count: the projects are read again, once for a burst.
      let wtCountT = null;
      es.addEventListener('worktrees', (e) => {
        try {
          const d = JSON.parse(e.data);
          const s = wtStore();
          if (!s || !s.enabled() || !d || !d.project) return;
          const p = projOf(d.project);
          if (p && !s.get(d.project) && typeof d.count === 'number' && typeof p.worktrees === 'number' && p.worktrees !== d.count) { p.worktrees = d.count; renderProjects(); }
          if (s.get(d.project) || s.error(d.project)) s.event(d);
          else if (typeof d.count !== 'number') { clearTimeout(wtCountT); wtCountT = setTimeout(loadProjects, 400); }
        } catch (err) { /* a malformed frame must not stop the stream */ }
      });
      es.addEventListener('git-op', (e) => {
        try { if (gitTab) gitTab.event('git-op', JSON.parse(e.data)); } catch (err) { /* a malformed frame must not stop the stream */ }
      });
      es.addEventListener('inbox', (e) => {
        try { ibxOnEvent(JSON.parse(e.data)); } catch (err) { /* a malformed frame must not stop the stream */ }
      });
      // The unread count now (and again after every reconnect), and a link
      // that opened the page on #inbox.
      if (ibx()) ibx().load().then(() => { if (!ibxHashDone) { ibxHashDone = true; ibxFromHash(); } });
      es.addEventListener('approvals', (e) => {
        try {
          const d = JSON.parse(e.data);
          approvalItems = d.items || [];
          renderApprovals();
        } catch (err) { /* a malformed frame must not stop the stream */ }
      });
      chatSecretsInit();
      // What Claude asked for before the page opened (or while it was cut off) floats over the page now, as the PC
      // client's does (F50), and the Secrets badge is right: the list and its requests, once per stream.
      if (secretsTab()) secretsTab().load();
      es.addEventListener('chat-secrets', (e) => {
        try { if (window.CrundiChatSecrets) window.CrundiChatSecrets.handleEvent(JSON.parse(e.data)); } catch (err) { /* a malformed frame must not stop the stream */ }
      });
      es.addEventListener('secret-requests', (e) => {
        try {
          const d = JSON.parse(e.data);
          if (secretsTab()) secretsTab().event(d);
        } catch { /* ignore */ }
      });
      es.addEventListener('schedule', () => { if (currentTab === 'schedule') loadSchedules(); });
      // A scheduled message was added, edited, cancelled or sent: {projects, chats}. The open chats hear it on their own stream; an open Scheduled messages list (claude-chat.js, Region C) listens here, as it does in a chat whose Claude has ended.
      es.addEventListener('chat-schedule', (e) => { let d = {}; try { d = JSON.parse(e.data || '{}'); } catch (err) { /* ignore */ } try { window.dispatchEvent(new CustomEvent('crundi-chat-schedule', { detail: d })); } catch (err) { /* old browser */ } });
      es.addEventListener('voice-wakeups', () => settingsEvent('voice-wakeups'));
      es.addEventListener('claude-autocompact', (e) => { let d = null; try { d = JSON.parse(e.data); } catch (err) { /* read again */ } settingsEvent('claude-autocompact', d); });
      // Kid mode switched on or off anywhere: the kid screen follows.
      es.addEventListener('pc-lock', (e) => { try { const st = JSON.parse(e.data || '{}'); applyPcLock(st); settingsEvent('pc-lock', st); } catch (err) { /* ignore */ } });
      es.addEventListener('voice-kid', (e) => { try { applyKidMode(JSON.parse(e.data || '{}')); } catch (err) { /* ignore */ } });
      es.addEventListener('voice-kid-games', () => settingsEvent('voice-kid-games'));
      // Cru moving a page (show_in_crundi): only the page the owner talked to Cru from acts.
      es.addEventListener('cru-ui', (e) => { try { const d = JSON.parse(e.data || '{}'); if (d && d.page === crundiPageId && userRole !== 'collaborator') cruUiGo(d); } catch (err) { /* malformed */ } });
      // Cru's unread messages: the dot on its mark.
      // Cru's workings (capability 'cru-workings'): each step of the turn it is answering, as it starts and ends.
      es.addEventListener('voice-step', (e) => { try { const d = JSON.parse(e.data || '{}'); if (window.CrundiVoice && window.CrundiVoice.step) window.CrundiVoice.step(d); } catch (err) { /* ignore */ } });
      es.addEventListener('voice-unread', (e) => { try { const d = JSON.parse(e.data || '{}'); if (window.CrundiVoice && window.CrundiVoice.setUnread) window.CrundiVoice.setUnread(d.count || 0); } catch (err) { /* ignore */ } });
      // Factory runs and the factory library: the views refresh what they show.
      es.addEventListener('factoryRun', (e) => { try { if (window.CrundiFactories) window.CrundiFactories.runEvent(JSON.parse(e.data)); } catch (err) { /* malformed */ } });
      es.addEventListener('factories', () => { if (window.CrundiFactories) window.CrundiFactories.runEvent({ kind: 'factories' }); });
      es.addEventListener('widget', (e) => {
        let d; try { d = JSON.parse(e.data); } catch { return; }
        if (window.CrundiWidgets) window.CrundiWidgets.handleEvent(d);
      });
      es.addEventListener('mindmap', () => {
        // Also when the map is in a workbench pane rather than the tab.
        if (currentTab === 'mindmap' || mindmapInPane()) loadMindmap();
      });
      es.addEventListener('media', () => {
        // Refresh any open media browser (tab/panel or modal) and embedded views.
        refreshAllMediaViews();
      });
      es.addEventListener('usage', (e) => {
        try { renderUsage(JSON.parse(e.data)); } catch { /* ignore */ }
      });
      es.onerror = () => {
        es.onerror = null; // avoid re-entrancy while we reschedule
        try { es.close(); } catch {}
        clearTimeout(sseReconnectTimer);
        sseReconnectTimer = setTimeout(connectSSE, 5000);
      };
    }

    // ─── Reconnect ONLY when actually disconnected ───
    // Mobile PWAs suspend backgrounded tabs and can silently drop the socket; on
    // return we reconnect *only if it's closed*. We never touch a live socket
    // (forcing a reconnect on a healthy connection makes the badge flap).
    function wsHealthy() { return ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING); }
    function sseHealthy() { return sse && sse.readyState !== EventSource.CLOSED; }
    async function ensureConnections() {
      if (!token) return false;
      // WS/SSE authenticate from the query string at connect time and have no
      // 401 retry of their own, so a token that aged out while the machine was
      // asleep (timers don't fire there, so the proactive refresh was skipped)
      // would make the socket 401 and flap on the 3s reconnect loop. Renew
      // first when either side is actually down.
      // Inside the app: check the token instead of renewing it. A dropped
      // connection is usually the network changing hands, not the login
      // ageing; apiFetch renews by itself if the check is refused.
      if ((!wsHealthy() || !sseHealthy()) && APP_LOGIN) await apiFetch('/api/session-check').catch(() => {});
      else if ((!wsHealthy() || !sseHealthy()) && refreshToken) await refreshSession();
      let reconnected = false;
      if (!wsHealthy()) { connectWS(); reconnected = true; }   // re-subscribes on open
      if (!sseHealthy()) { connectSSE(); reconnected = true; } // server re-pushes state + usage
      return reconnected;
    }
    let resumeTimer = null;
    async function onResume() {
      // Runs on every visibilitychange, both directions — so this is also where
      // polling stops when the tab is backgrounded. A phone in a pocket has no
      // use for a stats request every two seconds.
      ensureStatsPolling();
      if (document.visibilityState === 'hidden') return;
      reportPresence(true); // re-assert in case a heartbeat lapsed while the thread was busy/backgrounded
      if (token) loadUsage(); // always refresh usage on resume (cheap, server-cached, no force)
      if (!await ensureConnections()) return; // connections already alive → don't touch them
      clearTimeout(resumeTimer);
      resumeTimer = setTimeout(() => { // we actually had to reconnect → refresh the active view
        if (!token || !$('#app').classList.contains('visible')) return;
        if (kanbanVisible()) loadKanban();
        else if (currentTab === 'mindmap') loadMindmap();
        else if (currentTab === 'secrets' && secretsTab()) secretsTab().load();
        else if (currentTab === 'services') loadServices();
      }, 400);
    }
    // L3 (docs/build/redesign-3.md 3.11.1): the device changed network (Wi-Fi to mobile data and back, or came back
    // online). The open socket was made on the old network and is dead without knowing it, so what a reply still had
    // to say, and the turn's end, would go nowhere until something noticed. A new socket at once (it re-subscribes
    // every panel, which replays each), at most once a second, as the compact page's netChanged does. The one
    // exception to "never touch a live socket" above: on a new network a live-looking socket is not.
    let netChangedAt = 0;
    function netChanged() {
      if (!token || clientRefused || Date.now() - netChangedAt < 1000) return;
      netChangedAt = Date.now();
      connectWS();
      if (!sseHealthy()) connectSSE();
    }
    function setupReconnectHandlers() {
      document.addEventListener('visibilitychange', onResume);
      window.addEventListener('online', netChanged); // a network again: a new socket on it (L3)
      window.addEventListener('online', onResume); // network returned → reconnect if dropped
      window.addEventListener('pageshow', onResume); // bfcache restore
      // Only a change of kind (wifi, cellular): the event also fires when just its speed estimate moves.
      try {
        const nc = navigator.connection;
        let ncType = nc && nc.type;
        if (nc && nc.addEventListener) nc.addEventListener('change', () => { if (nc.type !== ncType) { ncType = nc.type; netChanged(); } });
      } catch { /* not offered */ }
    }


    // The back button (a phone's, or the browser's) closes the shell's top layer first: a menu, a sheet, the
    // jump list, the usage history or the panel of things waiting on you.
    function shlBackClose() {
      if (shlJump && shlJump.isOpen && shlJump.isOpen()) { shlJump.close(); return true; }
      if (document.querySelector('.ds-menu.is-open, .ds-sheet.is-open')) { CrundiDS.back(); return true; }
      // Cru on the phone's whole screen: Back leaves it, as its own Back arrow does (3.4).
      if (cruFrame.on && cruFrame.form === 'phone' && cruClose()) return true;
      const ap = document.getElementById('appr-panel');
      if (ap && !ap.hidden && ap.parentNode === document.body) { shlApprClose(); return true; }
      const um = document.getElementById('usage-modal');
      if (um && um.classList.contains('visible')) { closeUsageModal(); return true; }
      return false;
    }

    // ─── Add a project ───
    const slug = (s) => String(s || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
    const postJson = async (path, body) => (await apiFetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
    /** One folder of projects: a name is enough. Projects anywhere: an alias and the folder, made if it is not there. */
    async function showAddModal() {
      const single = projectMode === 'single';
      const sep = projectsDir.includes('/') ? '/' : '\\\\';
      const v = await CrundiDS.form(single ? {
        title: 'Add project', okLabel: 'Add',
        fields: [{ name: 'name', label: 'Name', placeholder: 'my-project', required: true, desc: 'Its folder is made in ' + projectsDir + sep, check: (t) => /[\\\\/]/.test(t) ? 'Its name only, not a path' : slug(t) ? '' : 'A name needs a letter or a number' }],
        onOk: (f) => postJson('/api/projects', { alias: slug(f.name), name: f.name.trim(), create: true }),
      } : {
        title: 'Add project', okLabel: 'Add',
        fields: [
          { name: 'alias', label: 'Alias', placeholder: 'my-project', required: true, mono: true, desc: 'Letters, numbers, _ and -', check: (t) => t.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '') ? '' : 'An alias needs a letter or a number' },
          { name: 'path', label: 'Folder', placeholder: navigator.platform.indexOf('Win') === 0 ? 'C:\\\\Projects\\\\my-project' : '/home/me/my-project', required: true, mono: true },
          { name: 'name', label: 'Name', placeholder: 'My project', desc: 'What it is called on screen. Empty: the alias.' },
        ],
        onOk: async (f) => {
          const alias = f.alias.trim().toLowerCase().replace(/[^a-z0-9_-]/g, ''), path = f.path.trim();
          let there = true;
          try { there = (await postJson('/api/projects/check-path', { path })).exists; } catch { /* the server says it when it adds it */ }
          if (there === false && !(await CrundiDS.ask({ title: 'Make this folder?', body: path + ' is not there yet.', confirm: 'Make it' }))) return { ok: false, error: 'This folder is not there', field: 'path' };
          return postJson('/api/projects', { alias, path, name: f.name.trim() || alias, create: there === false });
        },
      });
      if (!v) return;
      toast(single ? 'Project created' : 'Project added', 'success');
      await loadProjects();
      selectProject(single ? slug(v.name) : v.alias.trim().toLowerCase().replace(/[^a-z0-9_-]/g, ''));
    }

    // ─── Import from an older install ───
    async function checkImport() {
      try {
        const res = await apiFetch('/api/import/check');
        if (!res.ok || !(await res.json()).available) return;
      } catch { return; }
      let got = null;
      askInTurn(async () => {
        const yes = await CrundiDS.ask({
          title: 'Import your projects and services?', confirm: 'Import',
          body: 'There is data here from an earlier Claude Telegram Bot install.',
        }, { cancel: 'Skip', onOk: async () => { got = await postJson('/api/import'); return got; } });
        if (!yes) return;
        const n = (got && got.projects) || 0;
        toast('Imported ' + n + (n === 1 ? ' project' : ' projects'), 'success');
        await loadProjects();
      });
    }

    // ─── Tabs ───
    // Tabs that mean something with no project open. Media and Mindmap have a
    // global scope of their own; Docker, Info, Secrets and Settings are
    // machine- or app-level. The
    // rest are meaningless without a project, so they stay hidden rather than
    // being shown and then erroring.
    const GLOBAL_TABS = ['media', 'mindmap', 'widgets', 'docker', 'homepool', 'workers', 'info', 'secrets', 'settings'];

    function syncTabScope() {
      // Global panels (and their top bar chips) exist with or without a
      // project, so the panel list follows the selection from here.
      widgetsOn();
      const bar = $('#tab-bar');
      if (!bar) return;
      const global = !currentProject;
      bar.classList.toggle('global-only', global);
      $$('#tab-bar .tab-btn').forEach(b => {
        const ok = !global || GLOBAL_TABS.indexOf(b.dataset.tab) >= 0;
        b.style.display = ok ? '' : 'none';
      });
      // Stranded on a tab that just became meaningless — fall back to Info,
      // which is the one that explains the state you are in.
      if (global && GLOBAL_TABS.indexOf(currentTab) < 0) switchTab('info');
      shlTabsFit();
      shlPhoneSync();
    }

    // Is the person typing in a field (Cru's box, a chat's composer, a form)?
    // Then a switch that Cru or a state change made must not take the cursor.
    // A terminal's own input does not count: moving between terminals is fine.
    function typingElsewhere() {
      const a = document.activeElement;
      if (!a || a === document.body) return false;
      if (a.classList && a.classList.contains('xterm-helper-textarea')) return false;
      if (a.tagName === 'TEXTAREA' || a.isContentEditable) return true;
      return a.tagName === 'INPUT' && !/^(button|submit|reset|checkbox|radio|range|color|file|image|hidden)$/i.test(a.type || '');
    }
    function switchTab(tab) {
      // A panel's menu or popover (a chat's "…", Agents, Secrets) belongs to the tab being left: it closes with it,
      // never staying over the next one (F70).
      if (tab !== currentTab && window.CrundiDS) { try { CrundiDS.closeMenu(false); if (CrundiDS.closePop) CrundiDS.closePop(false); } catch { /* none open */ } }
      // Return any workbench-embedded panel nodes to their tab slots before we
      // toggle tab visibility (so the destination tab can show its panel). When
      // re-entering the Workbench tab, renderTermGrid() re-embeds them.
      parkWbPanels();
      if (currentTab === 'notes' && tab !== 'notes') closeNotesTab();
      if (currentTab === 'widgets' && tab !== 'widgets' && window.CrundiWidgets) window.CrundiWidgets.unmountTab();
      if (currentTab === 'docker' && tab !== 'docker' && dockerView) dockerView.hide();
      if (currentTab === 'homepool' && tab !== 'homepool' && homepoolView) homepoolView.hide();
      if (currentTab === 'workers' && tab !== 'workers' && workersView) workersView.hide();
      if (currentTab === 'settings' && tab !== 'settings' && settingsView) settingsView.hide();
      if (currentTab === 'factories' && tab !== 'factories' && factoriesView) factoriesView.hide();
      if (gitTab && tab !== 'git' && !(tab === 'workbench' && wbCells.some(c => c.kind === 'git'))) gitTab.hide();
      if (filesView && tab !== 'files' && !(tab === 'workbench' && wbCells.some(c => c.kind === 'files'))) filesView.hide();
      if (servicesView && tab !== 'services') servicesView.hide();
      currentTab = tab;
      ibxLit();
      // Secrets left: a value shown is gone from the page. What Claude waits for floats over every tab but that one.
      if (secretsView && tab !== 'secrets') secretsView.leave(); else if (secretsView) secretsView.draw();
      $$('#tab-bar .tab-btn').forEach(b => { const on = b.dataset.tab === tab; b.classList.toggle('active', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
      $$('.tab-panel').forEach(p => p.classList.toggle('visible', p.dataset.panel === tab));
      // The open tab never folds into More, and the phone's bottom bar and strip follow it.
      shlTabsFit();
      shlPhoneSync();
      const arriving = wbArriving && isPhone();
      if (tab === 'workbench') { renderTermGrid(); setTimeout(() => { fitAllTerms(); if (arriving || typingElsewhere()) return; if ((isPhone() || shlNarrowOn) && shlShownKey !== 'live:' + focusedTermId) return; const v = focusedTermId && termViews.get(focusedTermId); if (v) wbByPage(() => v.term.focus()); }, 30); }
      if (tab === 'services') loadServices();
      if (tab === 'docker') loadDockerTab();
      if (tab === 'homepool') loadHomepoolTab();
      if (tab === 'workers') loadWorkersTab();
      if (tab === 'factories') loadFactoriesTab();
      if (tab === 'browsers' && browsersTab()) browsersTab().show();
      if (tab === 'git') gitTabShow();
      if (tab === 'files') filesShow();
      if (tab === 'kanban') loadKanban();
      if (tab === 'notes') loadNotesTab();
      if (tab === 'secrets' && secretsTab()) secretsTab().show();
      if (tab === 'mindmap') loadMindmap();
      if (tab === 'media') loadMedia();
      if (tab === 'widgets') loadWidgetsTab();
      if (tab === 'schedule') loadSchedules();
      if (tab === 'info' && infoTab()) infoTab().show();
      if (tab === 'settings') settingsShow();
      noticesFit();
      ensureStatsPolling();
    }

    // While the on-screen keyboard is up (a field has focus on the phone) the bottom bar steps aside.
    // The keyboard is taken to be up when the visual viewport is well short of the tallest it has been at this
    // width (spec 3.8, as the keyboard room rule): a focused field alone (a terminal taking focus, a hardware
    // keyboard) does not hide the bar, and the bar comes back as soon as the viewport does.
    function shlWatchKeyboard() {
      const vv = window.visualViewport;
      const app = document.getElementById('app');
      if (!vv || !app) return;
      let baseW = 0, baseH = 0;
      const check = () => {
        const w = Math.round(vv.width);
        if (w !== baseW) { baseW = w; baseH = vv.height; }
        if (vv.height > baseH) baseH = vv.height;
        const up = isPhone() && vv.height < baseH - 120;
        if (app.classList.contains('shl-kb') !== up) app.classList.toggle('shl-kb', up);
      };
      vv.addEventListener('resize', check);
      check();
    }

    // ─── Tabs fold into More (docs/build/redesign-2.md 3.5) ───
    // When the tabs do not fit, This server's fold first from the right (Settings first), then the project's from
    // the right (Schedule ... Git). Workbench, "+" and the open tab never fold (the open one keeps its place and
    // the next one folds instead). Measured on a resize of the bar (one ResizeObserver) and when a tab's mark
    // changes, never on a timer.
    const SHL_FOLD_ORDER = ['settings', 'secrets', 'info', 'browsers', 'workers', 'homepool', 'docker', 'services',
      'schedule', 'factories', 'widgets', 'media', 'mindmap', 'notes', 'kanban', 'files', 'git'];
    let shlTabsRO = null;
    function shlTabAvailable(b) {
      if (!b || b.style.display === 'none') return false;
      if (b.classList.contains('dk-absent')) return false;
      if (b.classList.contains('collab-hide') && document.body.classList.contains('is-collab')) return false;
      return true;
    }
    // Widths are measured once and cached (each tab, the group's label, More); a full measure only when a tab's
    // mark changed (shlTabsFit(true)) or a tab has never been measured.
    const shlTabW = {};
    function shlTabsFit(full) {
      const bar = $('#tab-bar'), more = $('#shl-tabs-more'), grp = $('#shl-tabs-grp');
      if (!bar || !more) return;
      if (!shlTabsRO && window.ResizeObserver) { shlTabsRO = new ResizeObserver(() => shlTabsFit()); shlTabsRO.observe(bar); }
      const tabs = [...bar.querySelectorAll('.tab-btn[data-tab]')];
      const setFold = (b, on) => { if (b.classList.contains('shl-folded') !== on) b.classList.toggle('shl-folded', on); };
      const setHidden = (el, on) => { if (el && el.hidden !== on) el.hidden = on; };
      if (isPhone() || bar.clientWidth === 0) { tabs.forEach(b => setFold(b, false)); setHidden(more, true); setHidden(grp, false); shlMoreMarks(); return; }
      const avail = tabs.filter(shlTabAvailable);
      const width = (el) => el.getBoundingClientRect().width + 2;      // 2: the bar's gap
      if (full || avail.some(b => !shlTabW[b.dataset.tab]) || !shlTabW.__grp || !shlTabW.__more) {
        tabs.forEach(b => setFold(b, false));
        setHidden(grp, false); setHidden(more, false);
        avail.forEach(b => { shlTabW[b.dataset.tab] = width(b); });
        if (grp) shlTabW.__grp = width(grp);
        shlTabW.__more = width(more);
      }
      // What never folds and is not a tab: "+" and the desktop app's Browser toggle, when they show.
      const fixed = [...bar.children].filter(c => !c.classList.contains('tab-btn') && c !== grp && c !== more && !c.classList.contains('shl-tabs__sp') && c.offsetParent !== null)
        .reduce((a, c) => a + width(c), 0);
      const room = bar.clientWidth - 24;
      const server = avail.filter(b => b.dataset.grp === 'server');
      let used = fixed + avail.reduce((a, b) => a + shlTabW[b.dataset.tab], 0) + (server.length ? shlTabW.__grp || 0 : 0);
      const folded = new Set();
      if (used > room) {
        used += shlTabW.__more;
        let serverLeft = server.length;
        for (const name of SHL_FOLD_ORDER) {
          if (used <= room) break;
          const b = avail.find(x => x.dataset.tab === name);
          if (!b || b.dataset.tab === currentTab) continue;
          folded.add(b);
          used -= shlTabW[name];
          // The group's label and divider go with the last of its tabs, and give their room back.
          if (b.dataset.grp === 'server' && --serverLeft === 0) used -= shlTabW.__grp || 0;
        }
      }
      tabs.forEach(b => setFold(b, folded.has(b)));
      setHidden(more, !folded.size);
      setHidden(grp, !server.some(b => !folded.has(b)));
      // More stays inside the bar: if the bar still overflows (a width measured before a font or a mark settled),
      // the next tab in the order folds too, until it fits. Each read follows the writes once; no timer.
      for (const name of SHL_FOLD_ORDER) {
        if (bar.scrollWidth <= bar.clientWidth + 1) break;
        const b = avail.find(x => x.dataset.tab === name);
        if (!b || folded.has(b) || b.dataset.tab === currentTab) continue;
        folded.add(b);
        setFold(b, true);
        setHidden(more, false);
        setHidden(grp, !server.some(x => !folded.has(x)));
      }
      shlMoreMarks();
    }
    // The More tab is pressed while the open tab is one of those it holds.
    // It also carries a mark while a tab it holds has one (a count, or the update dot), so a folded mark is seen.
    function shlMoreMarks() {
      const more = $('#shl-tabs-more'); if (!more) return;
      const b = document.querySelector('#tab-bar .tab-btn[data-tab="' + currentTab + '"]');
      const inside = !!(b && b.classList.contains('shl-folded'));
      if (more.classList.contains('is-on') !== inside) more.classList.toggle('is-on', inside);
      if (more.getAttribute('aria-selected') !== String(inside)) more.setAttribute('aria-selected', inside ? 'true' : 'false');
      const marks = [...document.querySelectorAll('#tab-bar .tab-btn.shl-folded')].filter(shlTabAvailable)
        .map(t => ({ label: (t.querySelector('.tab-label') || {}).textContent || t.dataset.tab, m: shlTabMark(t) }))
        .filter(x => x.m.value || x.m.valueHtml);
      const dot = document.getElementById('shl-more-mark');
      if (dot) {
        const cls = marks.some(x => x.m.value) ? 'ds-dot ds-dot--warn shl-tab__dot' : 'ds-dot ds-dot--ok shl-tab__dot';
        if (dot.className !== cls) dot.className = cls;
        if (dot.hidden !== !marks.length) dot.hidden = !marks.length;
      }
      const title = 'More tabs' + (marks.length ? ': ' + marks.map(x => x.label + (x.m.value ? ' ' + x.m.value : ', update available')).join('; ') : '');
      if (more.title !== title) { more.title = title; more.setAttribute('aria-label', title); }
    }
    function shlTabMark(b) {
      const n = b.querySelector('.shl-tab__n');
      if (n && n.style.display !== 'none' && n.textContent) return { value: n.textContent };
      const dot = b.querySelector('.shl-tab__dot');
      if (dot && dot.style.display !== 'none') return { valueHtml: '<span class="ds-mi__value"><span class="ds-dot ds-dot--ok" title="Update available"></span></span>' };
      return {};
    }
    function shlTabRow(b) {
      const label = (b.querySelector('.tab-label') || {}).textContent || b.dataset.tab;
      const icon = b.querySelector('svg') ? b.querySelector('svg').outerHTML : '';
      return Object.assign({ iconHtml: icon, title: label, act: 'shl-tab', data: { tab: b.dataset.tab }, radio: currentTab === b.dataset.tab, tip: b.title }, shlTabMark(b));
    }
    function shlTabsMoreMenu(trigger) {
      const tabs = [...document.querySelectorAll('#tab-bar .tab-btn.shl-folded')].filter(shlTabAvailable);
      const proj = tabs.filter(b => b.dataset.grp === 'project'), srv = tabs.filter(b => b.dataset.grp === 'server');
      const rows = proj.map(shlTabRow);
      if (srv.length) { if (rows.length) rows.push({ sep: true }); rows.push({ group: 'This server' }); rows.push(...srv.map(shlTabRow)); }
      shlOpenRows(trigger, 'shl-more-menu', { rows, align: 'end', label: 'More tabs' });
    }
    // The tabs' marks (Factories' and Secrets' counts, Settings' update dot) change their width: fit again.
    function shlWatchTabMarks() {
      if (!window.MutationObserver) return;
      const docker = document.querySelector('#tab-bar .tab-btn[data-tab="docker"]');
      let dkWas = docker ? docker.classList.contains('dk-absent') : false;
      // A mark's count or dot changes a tab's width: measure again. Docker's tab counts only when it comes or
      // goes (dk-absent), not when the fit itself writes its classes. What the fit queues is taken away, so it
      // never feeds itself.
      const mo = new MutationObserver((recs) => {
        const dk = docker ? docker.classList.contains('dk-absent') : false;
        const marks = recs.some(r => r.target !== docker);
        if (!marks && dk === dkWas) return;
        dkWas = dk;
        shlTabsFit(marks);
        shlPhoneSync();
        mo.takeRecords();
      });
      ['factory-badge', 'secret-badge', 'update-badge'].forEach(id => { const el = document.getElementById(id); if (el) mo.observe(el, { attributes: true, attributeFilter: ['style'], childList: true, characterData: true, subtree: true }); });
      if (docker) mo.observe(docker, { attributes: true, attributeFilter: ['class'] });
    }

    // ─── The phone shell (docs/build/redesign-2.md 3.8) ───
    // Under 640: the open-panels strip over the Workbench, one panel at a time (or all stacked), the bottom bar
    // (Workbench, Kanban, Git, Inbox, More), the More sheet and the Workbench sheet. Each is drawn when what it
    // shows changes (a tab, a panel, a count), never on a clock.
    let shlInboxN = 0;
    function shlInboxCount(n) {
      shlInboxN = Math.max(0, Number(n) || 0);
      const el = document.getElementById('shl-nav-inbox-n');
      if (!el) return;
      const t = shlInboxN > 99 ? '99+' : String(shlInboxN);
      if (el.textContent !== t) el.textContent = t;
      el.hidden = !shlInboxN;
      const it = el.closest('.ds-nav__it');
      if (it) it.setAttribute('aria-label', shlInboxN ? 'Inbox, ' + shlInboxN + ' unread' : 'Inbox');
    }
    function shlNavCurrent() {
      return ['workbench', 'kanban', 'git', 'inbox'].indexOf(currentTab) >= 0 ? currentTab : 'more';
    }
    function shlPhoneSync() {
      const nav = document.getElementById('shl-nav');
      if (nav) {
        const cur = shlNavCurrent();
        nav.querySelectorAll('.ds-nav__it').forEach(b => {
          const on = b.dataset.shlNav === cur;
          if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
          // Only what this person has: a collaborator has no Git tab and no inbox (both the owner's).
          const which = b.dataset.shlNav;
          const tab = document.querySelector('#tab-bar .tab-btn[data-tab="' + which + '"]');
          const off = which === 'inbox' ? !ibxHere()
            : (which === 'git' || which === 'kanban') ? !!(tab && (tab.classList.contains('collab-hide') && document.body.classList.contains('is-collab'))) : false;
          if (b.hidden !== off) b.hidden = off;
        });
      }
      shlStripSync();
      const more = document.getElementById('shl-more');
      if (more && !more.hidden && more.classList.contains('is-open')) shlMoreDraw(more);
    }
    function shlNavGo(which) {
      if (which === 'more') { shlMoreSheet(); return; }
      if (which === 'inbox') { openInbox(''); return; }
      const b = document.querySelector('#tab-bar .tab-btn[data-tab="' + which + '"]');
      if (which !== 'workbench' && (!currentProject || !shlTabAvailable(b))) { shlPhoneProjects(); return; }
      switchTab(which);
    }

    // The strip: a chip per open panel of this project, in layout order; the one shown is selected. Tapping a chip
    // shows its panel (One at a time scrolls to its column; All stacked scrolls to it). At its end "…" opens
    // the Workbench sheet.
    function shlCellTitle(cell) {
      const k = cell.dataset.cellkey || '';
      if (k.indexOf('live:') === 0) {
        const t = terminals.find(x => 'live:' + x.id === k);
        // A chat that waits says so as its header does (chatWaitState), with the wait's words in the chip's tooltip.
        const ws = chatWaitOf(t) ? chatWaitState(chatWaitOf(t)) : null;
        const title = (t && t.title) || (cell.dataset.chat ? 'Chat' : 'Terminal');
        // The shown chip says the header's state (owner's try, issue 5): "Needs input" or "Waiting" in place of the
        // title while it shows, and a working panel's timer (D15) after the title.
        const ls = t && t.kind !== 'parked' ? liveState(t) : null;
        const word = ls && (ls.st === 'input' || ls.st === 'waiting') ? ls.word : '';
        const since = ls && ls.st === 'working' ? Number(ls.since) || 0 : 0;
        // A worktree's chat in its project's workbench: its branch after the title (wtTagHtml's rule).
        const wtb = t && t.worktree && !isWtAlias(currentProject) ? (t.worktree.branch || wtBranchOf(t.worktree.alias) || t.worktree.id || '') : '';
        return { title, word, since, wtb, mark: tbyMarked(t), tip: (ws ? title + ' \\u00b7 ' + ws.tip : '') || (wtb ? title + ' \\u00b7 ' + wtb : ''), chic: chatIconSig(t), chicHtml: chatIconHtml(t, 13), st: t ? (t.kind === 'parked' ? 'parked' : t.status === 'exited' ? '' : ws ? ws.st : (t.agentState === 'needs-input' ? 'input' : t.agentState === 'working' ? 'working' : t.agentState === 'waiting' ? 'waiting' : 'running')) : '' };
      }
      const titleEl = cell.querySelector('.term-head .ds-ph__title, .term-head .term-title');
      return { title: (titleEl && titleEl.textContent) || (cell.dataset.wgid ? 'Widget' : 'Panel'), st: '' };
    }
    // The workbench's panels in layout order, each with its key: a panel's cell, and an empty pane of the mosaic
    // (Split right or down makes one) as 'leaf:<id>', "Empty pane" in the strip (as its Remove pane says; "New panel"
    // is a launcher's title), so it is never out of reach (F237, F251).
    function shlPanelEls() {
      const out = [];
      document.querySelectorAll('#term-grid .term-cell[data-cellkey], #term-grid .mosaic-leaf[data-leaf-id]').forEach((el) => {
        if (el.classList.contains('mosaic-leaf')) { if (!el.querySelector('.term-cell[data-cellkey]')) out.push({ key: 'leaf:' + el.dataset.leafId, el }); return; }
        out.push({ key: el.dataset.cellkey, el });
      });
      return out;
    }
    function shlPanelEl(key) {
      if (String(key).indexOf('leaf:') === 0) return document.querySelector('#term-grid .mosaic-leaf[data-leaf-id="' + CSS.escape(String(key).slice(5)) + '"]');
      return document.querySelector('#term-grid .term-cell[data-cellkey="' + CSS.escape(String(key)) + '"]');
    }
    let shlShownKey = '';
    // The shown chip's close asking "Sure?" (shlChipClose), a chip being dragged (shlWireStripDrag), and a dragged
    // thing held over a chip (shlDwellAt).
    const shlChipArm = { key: '', timer: 0 };
    const shlChipDrag = { key: '', at: 0, place: null };
    const SHL_DWELL_MS = 600, SHL_STRIP_EDGE = 40;
    const shlDwell = { key: '', timer: 0, from: '' };
    // A narrow desktop (641 to 1024, F176, F224): the workbench never scrolls sideways and no panel is cut off. When
    // its columns cannot each have 360, the columns that do not fit drop out of view, the shown panel's column
    // always among those kept, and the open-panels strip lists every panel, so a dropped one is a tap away (its
    // chip brings its column in). Wider than 1024 the mosaic is as it was; the phone has its own form.
    const SHL_PANEL_MIN = 360, SHL_NARROW_MAX = 1024;
    let shlNarrowFrom = 0, shlNarrowOn = false, shlNarrowKeys = null, shlNarrowWk = false;
    function shlNarrowFit() {
      const grid = document.getElementById('term-grid');
      if (!grid) return false;
      const root = grid.firstElementChild;
      const can = !isPhone() && window.innerWidth <= SHL_NARROW_MAX && currentTab === 'workbench' && grid.classList.contains('mosaic')
        && !!root && root.classList.contains('mosaic-split') && root.classList.contains('row') && !document.body.classList.contains('has-pane-full');
      const kids = root ? [...root.children] : [];
      const cols = can ? kids.filter(c => !c.classList.contains('mosaic-gutter')) : [];
      const n = Math.max(1, Math.floor((grid.clientWidth - 12 + 7) / (SHL_PANEL_MIN + 7)));
      const drop = can && grid.clientWidth > 0 && cols.length > n;
      // A panel just added is the one to show, as on the phone: it would otherwise open out of view.
      const panels = shlPanelEls(), keys = panels.map(x => x.key);
      // Nor are the ones the project's first list brings (F224).
      const wk = !window.CrundiWidgets || !window.CrundiWidgets.known || window.CrundiWidgets.known();
      if (shlNarrowKeys && wk && !shlNarrowWk) keys.forEach(k => { if (k.indexOf('widget:') === 0) shlNarrowKeys.add(k); });
      shlNarrowWk = wk;
      if (shlNarrowKeys && can) { const fresh = keys.filter(k => !shlNarrowKeys.has(k)); if (fresh.length && fresh.length < keys.length) shlSetShown(fresh[fresh.length - 1]); }
      // A widget's pane still to come (its list is on the way) is not a panel just added when it arrives.
      shlNarrowKeys = new Set([...keys, ...wbLateKeys]);
      if (drop) {
        const keyOf = (c) => { const x = panels.find(pp => c.contains(pp.el)); return x ? x.key : ''; };
        const shownEl = shlShownKey ? shlPanelEl(shlShownKey) : null;
        let want = shownEl ? cols.findIndex(c => c.contains(shownEl)) : -1;
        if (want < 0) { want = cols.findIndex(c => c.querySelector('.term-cell.focused')); if (want < 0) want = 0; shlShownFallback(keyOf(cols[want]) || shlShownKey); }
        let a = Math.max(0, Math.min(shlNarrowFrom, cols.length - n));
        if (want < a) a = want; else if (want > a + n - 1) a = want - n + 1;
        shlNarrowFrom = a;
        cols.forEach((c, i) => { const off = i < a || i >= a + n; if (c.classList.contains('shl-dropped') !== off) c.classList.toggle('shl-dropped', off); });
        // A divider shows only between two columns that are both in view.
        let ci = -1;
        kids.forEach((k) => {
          if (!k.classList.contains('mosaic-gutter')) { ci++; return; }
          const off = ci < a || ci + 1 > a + n - 1;
          if (k.classList.contains('shl-dropped') !== off) k.classList.toggle('shl-dropped', off);
        });
      } else {
        grid.querySelectorAll('.shl-dropped').forEach(el => el.classList.remove('shl-dropped'));
      }
      if (grid.classList.contains('shl-narrow') !== drop) grid.classList.toggle('shl-narrow', drop);
      shlNarrowOn = drop;
      if (!grid.__shlNarrowObs && window.ResizeObserver) {
        // Told by the layout when the workbench changes width (a window, the names list): never on a timer.
        let w = grid.clientWidth;
        grid.__shlNarrowObs = new ResizeObserver(() => { if (Math.abs(grid.clientWidth - w) < 2) return; w = grid.clientWidth; shlStripSync(); });
        grid.__shlNarrowObs.observe(grid);
      }
      return drop;
    }
    function shlStripSync() {
      const strip = document.getElementById('shl-strip');
      if (!strip) return;
      // A chip being dragged keeps the strip as it is until it is let go (shlChipDragEnd draws it again).
      if (shlChipDrag.key) return;
      if (currentTab === 'workbench') shlShownKeep();
      const narrow = shlNarrowFit();
      const show = (isPhone() || narrow) && !!currentProject && currentTab === 'workbench';
      // Shown again (back from another tab): the shown chip's timer carries on, as it stopped while hidden.
      if (strip.hidden === show) { strip.hidden = !show; if (show && strip.querySelector('.ds-chip__time')) chatClockTick(); }
      if (!show) return;
      const panels = shlPanelEls();
      // On the phone a panel added here is the one shown (a finger no longer swipes to it): a new panel or launcher
      // ('pend:', 'panel:'), and what a shown launcher turned into, its chat or terminal, which the server's list
      // brings just before or just after the launcher goes (within 15 s). One that came from elsewhere does not move
      // the view.
      const keysNow = panels.map(x => x.key), prev = strip.__keys, now = Date.now();
      const seen = strip.__seen || (strip.__seen = new Map());
      strip.__keys = keysNow;
      if (isPhone() && prev && prev.length) {
        const fresh = keysNow.filter(k => prev.indexOf(k) < 0);
        fresh.forEach(k => seen.set(k, now));
        if (keysNow.indexOf(shlShownKey) < 0 && String(shlShownKey).indexOf('pend:') === 0) strip.__launched = now;
        const launched = now - (strip.__launched || 0) < 15000;
        const recent = launched ? keysNow.filter(k => k.indexOf('live:') === 0 && now - (seen.get(k) || 0) < 15000) : [];
        const pick = fresh.filter(k => k.indexOf('pend:') === 0 || k.indexOf('panel:') === 0).pop() || recent.pop();
        if (pick && fresh.length < keysNow.length) { if (pick.indexOf('live:') === 0) strip.__launched = 0; shlShowCell(pick); return; }
      }
      for (const [k, t] of seen) if (now - t > 15000) seen.delete(k);
      if (!panels.some(x => x.key === shlShownKey)) shlShownFallback(panels[0] ? panels[0].key : '');
      const items = panels.map(x => x.el.classList.contains('mosaic-leaf') ? { key: x.key, title: 'Empty pane', st: '' } : Object.assign({ key: x.key }, shlCellTitle(x.el)));
      // On the phone a panel alone on screen has no header row (owner's try, issue 5): the shown panel's chip carries
      // its "…" and its close, and says its state. Two or more on screen at once (a stack of several, a column split
      // top and bottom) keep their headers and the chips stay plain (owner, 17 Dec); so does a narrow desktop.
      shlMarkAlone();
      const shownEl = shlPanelEl(shlShownKey);
      // One at a time: a redraw (a split, a move, a panel closed) may leave the row of columns elsewhere; a finger
      // cannot swipe it back, so the shown panel's column is brought in again, at once, only when it is out of place.
      if (isPhone() && mosaicActive() && shownEl) {
        const row = document.querySelector('#term-grid.mosaic.mobile > .mosaic-split.row');
        const col = row ? [...row.children].find(c => c.contains(shownEl)) : null;
        if (col && Math.abs(col.getBoundingClientRect().left - row.getBoundingClientRect().left) > 1) row.scrollLeft += col.getBoundingClientRect().left - row.getBoundingClientRect().left;
      }
      const tools = isPhone() && !!shownEl && shownEl.classList.contains('shl-alone');
      const shown = items.find(i => i.key === shlShownKey);
      if (tools && shown) Object.assign(shown, shlChipTools(shown.key));
      const sig = items.map(i => i.key + '|' + i.title + '|' + i.st + '|' + (i.chic || '') + '|' + (i.tip || '') + '|' + (i.wtb || '')).join('\\u0001') + '|' + shlShownKey + '|' + (narrow ? 'n' : 'p')
        + (tools && shown ? '|' + (shown.word || '') + '|' + (shown.since || 0) + '|' + (shown.mark ? 'k' : '') + '|' + (shown.more ? 'm' : '') + '|' + (shown.close ? shown.close.label + shown.close.act : '') + '|' + (shlChipArm.key === shown.key ? 'armed' : '') : '');
      if (strip.__sig === sig) return;
      strip.__sig = sig;
      let timer = false;
      strip.innerHTML = items.map(i => {
        const dot = shlDotCls(i.st);
        const on = i.key === shlShownKey;
        const lead = (dot ? '<span class="ds-dot ds-chip__dot ' + dot + '" aria-hidden="true"></span>' : '') + (i.chicHtml || '');
        if (!(tools && on)) {
          return '<button type="button" class="ds-chip" role="tab" aria-selected="' + (on ? 'true' : 'false') + '" data-action="shl-chip-go" data-key="' + escHtml(i.key) + '" title="' + escHtml(i.tip || i.title) + '">'
            + lead + '<span class="ds-chip__t">' + escHtml(i.title) + '</span>' + (i.wtb ? '<span class="ds-chip__wt">' + escHtml(i.wtb) + '</span>' : '') + '</button>';
        }
        // The shown chip: a tab holding two buttons, so it is not a button itself.
        if (i.since) timer = true;
        const armed = shlChipArm.key === i.key;
        const x = i.close;
        return '<div class="ds-chip ds-chip--tools" role="tab" tabindex="0" aria-selected="true" data-action="shl-chip-go" data-key="' + escHtml(i.key) + '" title="' + escHtml(i.tip || i.title) + '">'
          + lead + '<span class="ds-chip__t">' + escHtml(i.word || i.title) + '</span>' + (i.wtb && !i.word ? '<span class="ds-chip__wt">' + escHtml(i.wtb) + '</span>' : '')
          // "You named this": the header's pencil, after the title (it goes with the title while the word shows).
          + (i.mark && !i.word ? '<span class="ds-chip__mark" title="' + TBY_MARK_TITLE + '" aria-label="' + TBY_MARK_TITLE + '">' + ic('pencil') + '</span>' : '')
          + (i.since ? '<span class="ds-chip__time" data-since="' + i.since + '" aria-live="off">' + chatClock(Date.now() - i.since) + '</span>' : '')
          + '<span class="ds-chip__tools">'
          + (i.more ? '<button type="button" class="ds-ib ds-ib--row ds-chip__ib" data-action="shl-chip-more" data-key="' + escHtml(i.key) + '" title="More" aria-label="More" aria-haspopup="dialog">' + ic('more') + '</button>' : '')
          + (x ? '<button type="button" class="ds-ib ds-ib--row ds-chip__ib ds-chip__x' + (armed ? ' is-armed' : '') + '" data-action="' + x.act + '" data-key="' + escHtml(i.key) + '"' + (x.leaf ? ' data-leaf="' + escHtml(x.leaf) + '"' : '')
            + ' title="' + escHtml(armed ? 'Tap again to close' : x.label) + '" aria-label="' + escHtml(x.label) + '">' + (armed ? 'Sure?' : ic('x')) + '</button>' : '')
          + '</span></div>';
      }).join('') + (narrow ? '' : '<span class="shl-strip__sp"></span><button type="button" class="ds-ib shl-strip__more" data-action="shl-wb-sheet" title="Workbench" aria-label="Workbench">' + ic('more') + '</button>');
      shlWireStripDrag(strip);
      if (timer) chatClockTick();
      // The selected chip is brought into view once, when it changes.
      const sel = strip.querySelector('[aria-selected="true"]');
      if (sel && sel.scrollIntoView) sel.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    // Which panel is alone on the phone's screen (as Android's Mosaic.phoneAlone): One at a time, the only panel of
    // its column (not one of a column split top and bottom); All stacked, the only panel of the stack. Only an alone
    // panel loses its header row (shell.css, .shl-alone) and gives the chip its tools.
    const SHL_PANES = '.term-cell[data-cellkey], .mosaic-leaf:not(:has(.term-cell))';
    function shlMarkAlone() {
      const grid = document.getElementById('term-grid');
      if (!grid) return;
      const phone = isPhone(), one = grid.classList.contains('shl-one');
      const root = grid.firstElementChild;
      const all = grid.querySelectorAll(SHL_PANES);
      all.forEach((cell) => {
        let n = all.length;
        if (one && root) {
          const col = root.classList.contains('mosaic-split') && root.classList.contains('row') ? [...root.children].find(c => c.contains(cell)) : root;
          n = col ? col.querySelectorAll(SHL_PANES).length : 0;
        }
        const on = phone && n === 1;
        if (cell.classList.contains('shl-alone') !== on) cell.classList.toggle('shl-alone', on);
      });
    }
    // What the shown chip carries: the panel header's "…" and close (the same menu and the same close), or for an
    // empty pane its Remove pane.
    function shlChipTools(key) {
      if (String(key).indexOf('leaf:') === 0) return { more: false, close: { act: 'leaf-remove', leaf: String(key).slice(5), label: 'Remove pane' } };
      const cell = shlPanelEl(key);
      const head = cell && cell.querySelector(':scope > .term-head');
      const more = !!(head && head.querySelector('[data-action="ph-more"]'));
      const c = head && head.querySelector('.ds-ph__close');
      return { more, close: c && !c.hidden ? { act: 'shl-chip-close', label: c.getAttribute('aria-label') || 'Close panel' } : null };
    }
    // The chip's "…": the panel's own menu (shlPanelMore, a sheet on the phone), focus coming back to the chip.
    function shlChipMore(key, btn) {
      const cell = shlPanelEl(key);
      const more = cell && cell.querySelector(':scope > .term-head [data-action="ph-more"]');
      if (!more) return;
      shlPanelMore(more);
      if (btn) shlOpenRows.lastTrigger = btn;
    }
    // The chip's close: the header's own. A chat or a terminal asks once, "Sure?" on the chip's close for 3 s,
    // as the header's close does (CLOSE_ARM_MS); any other panel closes at once.
    function shlChipDisarm() {
      clearTimeout(shlChipArm.timer); shlChipArm.timer = 0;
      if (!shlChipArm.key) return;
      shlChipArm.key = '';
      shlStripSync();
    }
    function shlChipClose(key) {
      const cell = shlPanelEl(key);
      const c = cell && cell.querySelector(':scope > .term-head .ds-ph__close');
      if (!c) return;
      if (c.dataset.action === 'term-close') {
        if (shlChipArm.key === key) { shlChipDisarm(); c.click(); c.click(); return; }
        clearTimeout(shlChipArm.timer);
        shlChipArm.key = key;
        shlChipArm.timer = setTimeout(shlChipDisarm, CLOSE_ARM_MS);
        shlStripSync();
        return;
      }
      c.click();
    }
    // Long-press a chip (or drag it with a mouse) to put its panel elsewhere in the order: the chips make room as it
    // passes them, and letting go keeps the order as Move left and right do (the layout, or the stack's order).
    // makeDraggable is the page's one drag: its clone follows the finger, and it scrolls what it is near.
    function shlWireStripDrag(strip) {
      strip.querySelectorAll('.ds-chip[data-key]').forEach((chip) => {
        const key = chip.dataset.key;
        if (key.indexOf('leaf:') === 0) return;   // an empty pane is not in the order
        chip.addEventListener('contextmenu', (e) => { if (e.pointerType !== 'mouse') e.preventDefault(); });
        // The chip goes before the first chip whose middle is right of the finger.
        const place = (x) => {
          const others = [...strip.querySelectorAll('.ds-chip[data-key]')].filter(c => c !== chip);
          let before = null;
          for (const o of others) { const r = o.getBoundingClientRect(); if (x < r.left + r.width / 2) { before = o; break; } }
          const want = before || strip.querySelector('.shl-strip__sp');
          if (want ? chip.nextElementSibling !== want : chip !== strip.lastElementChild) strip.insertBefore(chip, want);
        };
        makeDraggable(chip, {
          // place again when the strip scrolls under a finger held at its end (shlStripEdgeScroll).
          onStart: () => { shlChipDrag.key = key; shlChipDrag.place = place; shlDwell.from = key; },
          onMove: place,
          onEnd: (commit) => {
            const keys = [...strip.querySelectorAll('.ds-chip[data-key]')].map(c => c.dataset.key).filter(k => k.indexOf('leaf:') !== 0);
            shlChipDrag.key = ''; shlChipDrag.place = null; shlChipDrag.at = Date.now();
            shlDwell.from = '';
            strip.__sig = '';
            if (!commit || !shlPaneOrder(keys, key)) shlStripSync();
          },
        });
      });
    }
    // Put the dragged panel where it was let go (keys: the strip's order after the drag). In the layout it takes the
    // place of the panel that was there and the panels between shift one place towards where it was, as Android's
    // Mosaic.moveInOrder: a pinned pane keeps its panel and is stepped over (F104); dragging a pinned pane, or onto
    // one, changes nothing and says why. In the stack the order is the strip's. False when nothing changed.
    // The keys the panes hold after [key] is let go where the strip shows it (leaves: [{ key, pin }] in layout order):
    // null when nothing moves, 'pinned' when a pinned pane is dragged or dropped onto.
    function shlOrderStep(leaves, keys, key) {
      const from = leaves.find(l => l.key === key), to = leaves[keys.indexOf(key)];
      if (!from || !to || from === to) return null;
      if (from.pin || to.pin) return 'pinned';
      const free = leaves.filter(l => !l.pin);
      const order = free.map(l => l.key);
      order.splice(free.indexOf(from), 1);
      order.splice(free.indexOf(to), 0, key);
      let n = 0;
      return leaves.map(l => l.pin ? l.key : order[n++]);
    }
    function shlPaneOrder(keys, key) {
      const tree = currentMosaic();
      if (tree && mosaicActive()) {
        const leaves = mosaicLeaves(tree).filter(l => l.key);
        const have = leaves.map(l => l.key);
        if (have.length !== keys.length || keys.some(k => have.indexOf(k) < 0) || have.join('\\u0001') === keys.join('\\u0001')) return false;
        const next = shlOrderStep(leaves, keys, key);
        if (next === 'pinned') { toast('A pinned pane stays where it is. Unpin it to move it.', ''); return false; }
        if (!next) return false;
        leaves.forEach((l, n) => { l.key = next[n]; });
        setMosaic(tree);
        renderTermGrid();
        return true;
      }
      const at = wbOrder.map((k, n) => keys.indexOf(k) >= 0 ? n : -1).filter(n => n >= 0);
      if (at.length !== keys.length) return false;
      const next = wbOrder.slice();
      at.forEach((n, m) => { next[n] = keys[m]; });
      if (next.join('\\u0001') === wbOrder.join('\\u0001')) return false;
      wbOrder = next;
      persistWbState();
      renderTermGrid();
      return true;
    }
    // Holding something dragged (a chip, a file, a card, a reference) over another chip for a moment (600 ms) shows
    // that panel, so it can be dropped there; near the strip's ends the strip scrolls (wbScrollTick, while a drag
    // lasts and only then). A file from outside does the same through the page's dragover.
    function shlDwellAt(x, y) {
      const strip = document.getElementById('shl-strip');
      let key = '';
      if (strip && !strip.hidden) {
        const r = strip.getBoundingClientRect();
        if (y >= r.top && y <= r.bottom && x >= r.left && x <= r.right) {
          const hit = [...strip.querySelectorAll('.ds-chip[data-key]')].find((c) => { const b = c.getBoundingClientRect(); return x >= b.left && x <= b.right; });
          key = hit ? hit.dataset.key : '';
        }
      }
      if (key === shlDwell.from || key === shlShownKey) key = '';
      if (key === shlDwell.key) return;
      shlDwellPaint(shlDwell.key, false);
      clearTimeout(shlDwell.timer); shlDwell.timer = 0;
      shlDwell.key = key;
      if (!key) return;
      shlDwellPaint(key, true);
      shlDwell.timer = setTimeout(() => {
        const k = shlDwell.key; shlDwell.key = ''; shlDwell.timer = 0;
        shlDwellPaint(k, false);
        if (k && shlPanelEl(k)) { shlShowCell(k); if (shlChipDrag.key) shlStripMark(k); }
      }, SHL_DWELL_MS);
    }
    function shlDwellStop() { shlDwellAt(-1, -1); }
    // The chip held over shows it is about to open (the pressed look); a chip being dragged keeps the strip as it
    // is, so the one shown is marked in place.
    function shlDwellPaint(key, on) {
      const c = key ? document.querySelector('#shl-strip .ds-chip[data-key="' + CSS.escape(key) + '"]') : null;
      if (c && c.classList.contains('is-active') !== on) c.classList.toggle('is-active', on);
    }
    function shlStripMark(key) {
      document.querySelectorAll('#shl-strip .ds-chip[data-key]').forEach((c) => { const on = c.dataset.key === key; if ((c.getAttribute('aria-selected') === 'true') !== on) c.setAttribute('aria-selected', on ? 'true' : 'false'); });
    }
    // The strip's own scrolling near its ends while something is dragged over it: faster nearer the end.
    function shlStripEdgeScroll(x, y, step) {
      const strip = document.getElementById('shl-strip');
      if (!strip || strip.hidden || strip.scrollWidth <= strip.clientWidth + 2) return false;
      const r = strip.getBoundingClientRect();
      if (y < r.top || y > r.bottom) return false;
      const was = strip.scrollLeft;
      if (x > r.right - SHL_STRIP_EDGE) strip.scrollLeft += step * Math.min(1, (x - (r.right - SHL_STRIP_EDGE)) / SHL_STRIP_EDGE);
      else if (x < r.left + SHL_STRIP_EDGE) strip.scrollLeft -= step * Math.min(1, ((r.left + SHL_STRIP_EDGE) - x) / SHL_STRIP_EDGE);
      if (strip.scrollLeft !== was) {
        if (shlChipDrag.place) shlChipDrag.place(x);
        shlDwellAt(x, y);
      }
      return true;
    }
    function shlShowCell(key) {
      const cell = shlPanelEl(key);
      if (!cell) return;
      shlSetShown(key);
      const col = cell.closest('#term-grid.mosaic.mobile > .mosaic-split > *') || cell.closest('.mosaic-leaf') || cell;
      try { col.scrollIntoView({ block: 'nearest', inline: 'start' }); } catch { /* old engine */ }
      if (!document.querySelector('#term-grid.mosaic')) { try { cell.scrollIntoView({ block: 'start' }); } catch { /* old engine */ } }
      if (cell.dataset.tid) focusTerm(cell.dataset.tid);
      shlStripSync();
    }
    // Scrolling the stack (All stacked): the chip follows what is shown. One at a time has no swiping between panels
    // (owner's try, issue 5), so its columns move only when a chip or a redraw brings one in.
    function shlWatchGridScroll() {
      const grid = document.getElementById('term-grid');
      if (!grid || grid._shlScroll) return;
      grid._shlScroll = true;
      // On the phone a touch in a panel makes it the shown one (the other half of a split column, a panel in the
      // stack), so the chip's "…" and close are that panel's.
      grid.addEventListener('pointerdown', (e) => {
        if (!isPhone() || !e.target || !e.target.closest) return;
        const cell = e.target.closest('.term-cell[data-cellkey]');
        const leaf = cell ? null : e.target.closest('.mosaic-leaf[data-leaf-id]');
        const key = cell ? cell.dataset.cellkey : leaf && !leaf.querySelector('.term-cell') ? 'leaf:' + leaf.dataset.leafId : '';
        if (key && (key !== shlShownKey || shlShownFell)) { shlSetShown(key); shlStripSync(); }
      }, { passive: true, capture: true });
      // How far the grid itself is scrolled (panels wider than the window, the phone's stack), kept once it stops.
      let keepTimer = 0;
      const keepScroll = () => {
        clearTimeout(keepTimer); keepTimer = 0;
        if (currentTab !== 'workbench' || !grid.clientWidth || wbCameTo !== currentProject || wbScrollWant) return;
        wbPlaceSet(isPhone() ? { top: Math.round(grid.scrollTop) } : { left: Math.round(grid.scrollLeft) });
      };
      window.addEventListener('pagehide', () => { if (keepTimer) keepScroll(); });
      // A person's own scroll ends what was still to be put back.
      for (const ev of ['wheel', 'touchmove', 'pointerdown']) grid.addEventListener(ev, () => { wbScrollWant = null; }, { passive: true, capture: true });
      grid.addEventListener('scroll', (e) => { if (e.target === grid) { clearTimeout(keepTimer); keepTimer = setTimeout(keepScroll, 300); } }, { passive: true });
      let pending = false;
      grid.addEventListener('scroll', (e) => {
        // Only the workbench's own scrolling (the stack, or a row of columns): a transcript or a terminal scrolling
        // inside a panel does not move which panel is shown (F201).
        const t = e.target;
        if (t !== grid && !(t && t.parentElement === grid)) return;
        // One at a time: only this page scrolls the columns (a chip, a redraw), and it has set the shown panel
        // already; a reading mid-motion (playCellMotion) would pick the wrong one.
        if (pending || !isPhone() || grid.classList.contains('shl-one')) return;
        pending = true;
        requestAnimationFrame(() => {
          pending = false;
          const g = grid.getBoundingClientRect();
          let best = null, bestD = Infinity;
          for (const x of shlPanelEls()) {
            const r = x.el.getBoundingClientRect();
            if (r.width < 1 || r.height < 1) continue;
            const d = Math.abs(r.left - g.left) + Math.abs(r.top - g.top);
            if (d < bestD) { bestD = d; best = x; }
          }
          if (best && best.key !== shlShownKey) { shlSetShown(best.key); shlStripSync(); }
        });
      }, { passive: true, capture: true });
    }

    // The More sheet: Jump to…, the project's tools not in the bottom bar, This server's, then what applies.
    function shlMoreSheet() {
      const sh = shlSheet('shl-more', 'More');
      shlMoreDraw(sh);
      CrundiDS.openSheet(sh);
    }
    function shlMoreDraw(sh) {
      const tab = (name) => document.querySelector('#tab-bar .tab-btn[data-tab="' + name + '"]');
      const row = (name) => { const b = tab(name); return b && shlTabAvailable(b) ? shlTabRow(b) : null; };
      const rows = [{ icon: 'search', title: 'Jump to\\u2026', act: 'jump-open' }];
      const proj = ['files', 'notes', 'mindmap', 'media', 'widgets', 'factories', 'schedule'].map(row).filter(Boolean);
      if (proj.length) rows.push({ sep: true }, ...proj);
      const srv = ['services', 'docker', 'homepool', 'workers', 'browsers', 'info', 'secrets', 'settings'].map(row).filter(Boolean);
      if (srv.length) rows.push({ group: 'This server' }, ...srv);
      const chips = shlChipRows();
      if (chips.length) rows.push({ group: 'Widgets' }, ...chips);
      const extra = [];
      const ab = document.getElementById('approvals-btn');
      if (ab && !ab.hidden) extra.push({ icon: 'shield', title: 'Things waiting on you', act: 'approvals-toggle', value: (document.getElementById('approvals-count') || {}).textContent || '' });
      if (userRole === 'collaborator') {
        extra.push({ icon: 'upload', title: 'Push your branch', act: 'collab-push' });
        extra.push({ icon: 'git-branch', title: 'Ask the owner to merge', act: 'collab-merge' });
      }
      if (shlTg.configured && !shlTg.connected) extra.push({ icon: 'send', title: 'Telegram offline', act: 'conn-open', desc: 'The bot is set up but not connected' });
      if (userRole !== 'collaborator') extra.push({ icon: 'star', title: 'What\\u2019s new', act: 'whats-new' });
      if (extra.length) rows.push({ sep: true }, ...extra);
      const body = sh.querySelector('.shl-sheet__body');
      const html = rows.map(r => shlRowHtml(r, true)).join('');
      if (body.__html !== html) {
        if (window.CrundiWidgets) window.CrundiWidgets.destroyIn(body);
        body.__html = html; body.innerHTML = html;
        if (chips.length && window.CrundiWidgets && window.CrundiWidgets.mountChipFaces) window.CrundiWidgets.mountChipFaces(body);
      }
    }

    // The Workbench sheet: add a panel, One at a time or All stacked (Q2), share the width out again, the presets.
    function shlWbSheet() {
      const sh = shlSheet('shl-wb', 'Workbench');
      const kinds = [['terminal', 'terminal', 'Terminal'], ['files', 'folder', 'Files'], ['git', 'git-branch', 'Git'], ['kanban', 'kanban', 'Kanban'], ['notes', 'note', 'Notes'],
        ['mindmap', 'mindmap', 'Mindmap'], ['media', 'images', 'Media'], ['factory', 'factory', 'Factory']];
      if (widgetsOn()) kinds.push(['widget', 'grid', 'Widget']);
      const rows = [{ group: 'Add a panel' }];
      for (const [k, icn, label] of kinds) if (!wbHidden(k)) rows.push({ icon: icn, title: label, act: 'wb-add', data: { kind: k } });
      rows.push({ group: 'Layout' });
      rows.push({ icon: 'square', title: 'One at a time', act: 'shl-wb-layout', data: { v: 'cols' }, radio: mobileMosaic });
      rows.push({ icon: 'layers', title: 'All stacked', act: 'shl-wb-layout', data: { v: 'stack' }, radio: !mobileMosaic });
      rows.push({ icon: 'move', title: 'Share the width out again', act: 'wb-fit', tip: 'Share the space out again so every pane fits (pinned panes keep their size)' });
      const presets = [['cols2', '2 columns'], ['cols3', '3 columns'], ['cross4', '2\\u00d72 cross'], ['left-right2', 'Left + right split'], ['top-bottom2', 'Top + bottom split']];
      rows.push({ info: 'Layouts: how the panels are grouped into columns' });
      for (const [v, label] of presets) rows.push({ iconHtml: (document.querySelector('#wb-layout-menu [data-mlayout="' + v + '"] .lay-ic') || {}).outerHTML || '', title: label, act: 'wb-layout', data: { mlayout: v } });
      sh.querySelector('.shl-sheet__body').innerHTML = rows.map(r => shlRowHtml(r, true)).join('');
      CrundiDS.openSheet(sh);
    }
    function shlSetPhoneLayout(cols) {
      mobileMosaic = !!cols;
      try { localStorage.setItem('crundi_mobile_mosaic', mobileMosaic ? '1' : '0'); } catch { /* ignore */ }
      renderTermGrid();
    }

    // ─── The Git tab (app/vendor/crundi-git.js, docs/build/redesign-7b.md 1.1) ───
    // Mounted once on #git-panel, which the workbench moves between the tab and its panel.
    let gitTab = null;
    function gitTabOn() { return !!window.CrundiGit; }
    function gitCtx() {
      const D = window.CrundiDS || {};
      const c = Object.assign(factoryCtx(), {
        ic: ic,
        project: () => currentProject || '',
        root: (alias) => folderRoot(alias),
        role: () => userRole,
        caps: () => shlCapsNow || [],
        canDrag: true,
        openMenu: (x, y, items) => openCtxMenu(x, y, items),
        download: (o) => crundiDownload(o),
        openFile: (p) => { if (currentProject && filesTab()) CrundiFiles.open(currentProject, p); },
        showInFiles: (p) => { const i = String(p).lastIndexOf('/'); switchTab('files'); const f = filesTab(); if (f) f.openFolder(i > 0 ? String(p).slice(0, i) : ''); },
        openWindow: (title) => {
          if (!filesTab()) return null;   // the windows are the Files tab's, one set for the whole page
          const el = document.createElement('div');
          el.className = 'ds gt-win';
          const done = [];
          const at = String(title || '').lastIndexOf('/');
          const w = CrundiFiles.openWindow({ title: String(title || 'Changes').slice(at + 1), sub: at > 0 ? String(title).slice(0, at) : '', icon: 'git-compare', body: el,
            onClose: () => done.splice(0).forEach((fn) => { try { fn(); } catch { /* the tab's own */ } }) });
          return { el: el, onClose: (fn) => done.push(fn), close: () => w.close() };
        },
        wireDrag: (el) => wireDragRefs(el),
        openTerminal: () => { switchTab('workbench'); addTerminalCell(); },
      });
      if (userRole === 'collaborator') {
        c.collabPush = () => shlCollabAsk('push', null);
        c.collabMerge = () => shlCollabAsk('merge', null);
      }
      if (typeof D.ask === 'function') c.ask = D.ask;
      if (typeof D.form === 'function') c.form = D.form;
      return c;
    }
    function gitTabView() {
      if (!gitTabOn()) return null;
      if (!gitTab) {
        const el = document.getElementById('git-panel');
        if (!el) return null;
        gitTab = window.CrundiGit.mount(el, gitCtx());
        // The server's capabilities decide the routes: once they are known, ask again by them.
        if (shlCapsNow === null) shlCaps.ready().then((c) => { if (c && gitTab) gitTab.store.refresh(); });
      }
      return gitTab;
    }
    function gitVisible() { const el = document.getElementById('git-panel'); return !!el && el.getClientRects().length > 0; }
    function gitTabShow() {
      const v = gitTabView();
      if (!v) {
        const el = document.getElementById('git-panel');
        if (el) el.innerHTML = '<div class="ds-empty"><div class="ds-empty__t">The Git tab could not load</div><div class="ds-empty__s">Reload the page</div></div>';
        return false;
      }
      v.show();
      return true;
    }

    // ─── The Files tab and the file windows (app/vendor/crundi-files.js, docs/build/redesign-7b.md 1.1, 7.2) ───
    // Mounted once on #files-panel, which the workbench moves between the tab and its panel.
    let filesView = null;
    function filesCtx() {
      const git = () => gitTabOn();
      return Object.assign(factoryCtx(), {
        project: () => currentProject || '',
        role: () => userRole,
        // A file's history and blame are the new Git tab's: without it they are not offered.
        caps: () => (shlCapsNow || []).filter(c => c !== 'git-graph' || git()),
        root: (alias) => folderRoot(alias),
        // A worktree's file window says its branch (review F60 a).
        mark: (alias) => isWtAlias(alias) ? (wtBranchOf(alias) || String(alias).slice(String(alias).lastIndexOf('@') + 1)) : '',
        upload: uploadWithProgress,
        download: (o) => crundiDownload(o),
        wireDrag: (el) => wireDragRefs(el),
        copy: (text, said) => copyText(text, said),
        openInGit: (path, view, at) => {
          if (window.CrundiGit && window.CrundiGit.openFile) { window.CrundiGit.openFile(path, view, at); return; }
          switchTab('git');
          const v = git() ? gitTabView() : null;
          if (v) v.openFile(path, view, at);
        },
        showTab: () => { if (!filesVisible()) switchTab('files'); },
      });
    }
    function filesVisible() { const el = document.getElementById('files-panel'); return !!el && el.getClientRects().length > 0; }
    function filesTab() {
      if (!filesView && window.CrundiFiles) {
        const el = document.getElementById('files-panel');
        if (el) filesView = CrundiFiles.mount(el, filesCtx());
        // What this server can do decides what the menus offer: asked once, drawn again when it is known.
        if (filesView && shlCapsNow === null) shlCaps.ready().then((c) => { if (c) filesView.changed(); });
      }
      return filesView;
    }
    function filesShow() { const v = filesTab(); if (v) v.show(); }
    // ─── Downloads that stay in the app ───
    //
    // A download used to be a link opened in a new tab. In an installed app
    // (and on a phone generally) that throws you out to the browser's own
    // download screen, away from what you were doing. So the file is fetched
    // here, with its progress shown here, and handed to the browser only at
    // the end, as a save of bytes it already has: no new tab, no navigation.
    //
    // The whole file is held in memory to do that, so past a size it is not
    // worth the risk on a phone and the old way is used.
    const DL_INAPP_MAX = 600 * 1024 * 1024;
    function fmtDlSize(n) { const v = Number(n) || 0; return v >= 1048576 ? (v / 1048576).toFixed(1) + ' MB' : v >= 1024 ? Math.round(v / 1024) + ' KB' : v + ' B'; }
    /** @param {{url:string, name:string, size?:number, quiet?:boolean}} o  url is an /api path; the sign-in header is added
     *  here. quiet: the caller says a failure itself, so the tray's row goes without one. -> { ok, error?, cancelled? } */
    async function crundiDownload(o) {
      const name = String(o.name || 'download');
      // Inside the phone app, the phone does the download: it goes to the
      // Downloads folder with the system's own progress and "open" button.
      // What this page would otherwise do (fetch the file, then save it from
      // memory) ends in an address only this page can read, which the phone
      // has no way to fetch.
      if (appBridge() && appBridge().download && typeof NATIVE_CAN !== 'undefined' && NATIVE_CAN.indexOf('download') >= 0) {
        try {
          const abs = new URL(o.url + (o.url.indexOf('?') < 0 ? '?' : '&') + 'token=' + encodeURIComponent(token || ''), location.href).href;
          appBridge().download(abs, name);
          return { ok: true };
        } catch (err) { /* fall through to the page's own way */ }
      }
      if (Number(o.size) > DL_INAPP_MAX) {
        // Too big to hold in memory: let the browser stream it to disk itself.
        const a = document.createElement('a');
        a.href = o.url + (o.url.indexOf('?') < 0 ? '?' : '&') + 'token=' + encodeURIComponent(token || '');
        a.download = name; a.rel = 'noopener';
        document.body.appendChild(a); a.click(); a.remove();
        toast('Downloading ' + name + ' in the browser (too large to do in the app)');
        return { ok: true };
      }
      const ctl = new AbortController();
      const row = window.CrundiNotices.download(name, () => ctl.abort());
      try {
        const res = await apiFetch(o.url, { signal: ctl.signal });
        if (!res.ok) {
          let msg = 'Download failed (' + res.status + ')';
          try { const j = await res.json(); if (j && j.error) msg = j.error; } catch { /* not JSON */ }
          throw new Error(msg);
        }
        const total = Number(res.headers.get('Content-Length')) || Number(o.size) || 0;
        const chunks = []; let got = 0, lastPaint = 0;
        if (res.body && res.body.getReader) {
          const reader = res.body.getReader();
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            chunks.push(value); got += value.length;
            const now = Date.now();
            if (now - lastPaint > 120) {
              lastPaint = now;
              row.going(total ? fmtDlSize(got) + ' of ' + fmtDlSize(total) : fmtDlSize(got), total ? got / total : null);
            }
          }
        } else { const b = await res.blob(); chunks.push(b); got = b.size; }
        const blob = new Blob(chunks, { type: 'application/octet-stream' });
        const href = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = href; a.download = name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(href), 60000);
        row.saved('Saved, ' + fmtDlSize(got));
        return { ok: true };
      } catch (err) {
        const cancelled = !!(err && err.name === 'AbortError');
        // A caller that shows the failure itself (a widget's alert line with Retry, o.quiet) gets it said once, there.
        if (o.quiet && !cancelled) { row.gone(); return { ok: false, error: (err && err.message) || 'Download failed' }; }
        if (cancelled) row.cancelled(); else row.failed((err && err.message) || 'Download failed');
        // What it says, for a caller that shows it (a widget's alert line with Retry); a cancel is no failure.
        return cancelled ? { ok: true, cancelled: true } : { ok: false, error: (err && err.message) || 'Download failed' };
      }
    }
    window.crundiDownload = crundiDownload;

    // ─── Context menu (a file's row, a link, a changed file) ───
    // The shared menu at the pointer; on a phone it is a sheet. items: [{ label, icon, run, danger }] or '-'.
    function openCtxMenu(x, y, items, o) { return CrundiDS.menuAt(x, y, items, o); }

    // ─── A file dragged in from outside, and frames ───
    // A frame (an embed in a chat, a panel) is its own document: a drag over
    // it sends this page nothing, so a chat full of embeds had no place to
    // drop a file except its message box. While a file is over the window
    // the frames stop taking the pointer, and whatever is behind them does.
    let fileDragT = 0;
    const fileDragOff = () => { clearTimeout(fileDragT); document.body.classList.remove('file-dragging'); shlDwellStop(); };
    const fileDragOn = (e) => {
      const t = e.dataTransfer && e.dataTransfer.types;
      if (!t || !Array.prototype.includes.call(t, 'Files')) return;
      document.body.classList.add('file-dragging');
      // Held over a strip chip it opens that panel; near the strip's ends the strip scrolls (each dragover, which
      // the browser sends while the file is held, so nothing runs once it is gone).
      if (e.type === 'dragover') { shlDwellAt(e.clientX, e.clientY); shlStripEdgeScroll(e.clientX, e.clientY, 12); }
      clearTimeout(fileDragT);
      fileDragT = setTimeout(fileDragOff, 700);       // no more drag events: it left the window, or ended
    };
    window.addEventListener('dragenter', fileDragOn, true);
    window.addEventListener('dragover', fileDragOn, true);
    window.addEventListener('drop', fileDragOff, true);
    window.addEventListener('dragend', fileDragOff, true);

    // ─── The back button (a phone's, or the browser's) ───
    // Back closes what is open on top (an enlarged picture, a file being
    // viewed, a menu, the project list) instead of leaving the page. In the
    // installed app, back with nothing open asks for a second press rather
    // than closing Crundi under your thumb.
    // How: one spare history entry is kept in front of the page. Back lands on
    // the entry behind it, we do the closing, and put the spare one back.
    // It is added on the first touch or key, not at load: Chrome skips
    // entries a page added before anyone had interacted with it.
    const backState = { armed: false, exitAt: 0, leaving: false };
    function backIsInstalled() {
      return (window.matchMedia && (window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: fullscreen)').matches || window.matchMedia('(display-mode: minimal-ui)').matches))
        || window.navigator.standalone === true;
    }
    function backArm() {
      if (backState.armed || backState.leaving || window.api) return;   // the desktop app has no back button
      try { history.pushState({ crundiBack: 1 }, ''); backState.armed = true; } catch { /* history is not ours to touch here */ }
    }
    /** Close the topmost thing that is open. True if something was. */
    function backCloseTop() {
      if (shlBackClose()) return true;
      const lb = document.getElementById('media-lightbox');
      if (lb && lb.classList.contains('visible')) { closeMediaLightbox(); return true; }
      const fs = document.fullscreenElement || document.webkitFullscreenElement;
      if (fs && fs !== document.documentElement) { if (fs._wgLeaveFull) fs._wgLeaveFull(); else { try { (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch { /* already out */ } } return true; }
      if (window.CrundiFiles && CrundiFiles.back()) return true;
      if (currentTab === 'workers' && workersView && workersView.back()) return true;
      if (currentTab === 'services' && servicesView && servicesView.back()) return true;
      if (currentTab === 'docker' && dockerView && dockerView.back()) return true;
      if (currentTab === 'homepool' && homepoolView && homepoolView.back()) return true;
      if (currentTab === 'inbox' && ibxView && ibxView.back()) return true;
      if (currentTab === 'notes' && notesTab && notesTab.mgr && notesTab.mgr.back()) return true;
      if (currentTab === 'schedule' && scheduleTab && scheduleTab.back()) return true;
      if (currentTab === 'mindmap' && mindmapTab && mindmapTab.back()) return true;
      if (currentTab === 'settings' && settingsView && settingsView.back()) return true;
      if (gitVisible()) {   // only the tab on view
        if (gitTab && gitTab.back && gitTab.back()) return true;
      }
      if (window.CrundiWhatsNew && window.CrundiWhatsNew.isOpen()) { window.CrundiWhatsNew.close(); return true; }
      if (paneFull.key) { setPaneFull(null, false); return true; }
      return false;
    }
    window.addEventListener('popstate', () => {
      if (!backState.armed || backState.leaving) return;
      backState.armed = false;
      if (backCloseTop()) { backArm(); return; }
      if (backIsInstalled()) {
        const now = Date.now();
        if (now - backState.exitAt > 2500) {
          backState.exitAt = now;
          toast('Press back again to close Crundi');
          backArm();
          return;
        }
      }
      // Really leaving: the entry behind ours is the one to go back from.
      backState.leaving = true;
      history.back();
    });
    document.addEventListener('pointerdown', backArm, true);
    document.addEventListener('keydown', backArm, true);

    // Links anywhere in the app: a chat reply, a note, a kanban card.
    //   Mouse: right-click gives Open / Copy link (the desktop app had no menu
    //          at all, so a link could not be copied).
    //   Touch: a TAP gives that same menu instead of leaving straight away, and
    //          press-and-hold is left alone, because holding is how text is
    //          selected on a touch screen and a menu there would fight it.
    // Only real web links are touched; in-app anchors behave as before.
    function copyText(text, done) {
      const ok = () => toast(done || 'Copied');
      const fallback = () => {
        const ta = document.createElement('textarea');
        ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); ok(); } catch { toast('Could not copy', 'error'); }
        ta.remove();
      };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(ok, fallback);
      else fallback();
    }
    let lastPointerType = '';
    document.addEventListener('pointerdown', (e) => { lastPointerType = e.pointerType || ''; }, true);
    function isTouchEvent(e) {
      const t = e.pointerType || lastPointerType;
      if (t) return t === 'touch' || t === 'pen';
      return !!(window.matchMedia && window.matchMedia('(hover: none)').matches);
    }
    function webLinkOf(e) {
      const a = e.target.closest && e.target.closest('a[href]');
      if (!a || a.hasAttribute('download') || e.target.closest('.fl-f, .ds-menu')) return null;
      const raw = a.getAttribute('href') || '';
      if (raw.indexOf('http://') !== 0 && raw.indexOf('https://') !== 0) return null;
      return a;
    }
    function openLinkMenu(a, x, y) {
      const href = a.href;
      // In the desktop app a new window IS the system browser (see main.js);
      // in a browser it is a new tab.
      const outside = window.api ? 'Open in browser' : 'Open in new tab';
      openCtxMenu(x, y, [
        { label: outside, icon: 'external-link', run: () => window.open(href, '_blank', 'noopener,noreferrer') },
        { label: 'Copy link', icon: 'copy', run: () => copyText(href, 'Link copied') },
      ]);
    }
    document.addEventListener('contextmenu', (e) => {
      const a = webLinkOf(e);
      if (!a || isTouchEvent(e)) return;   // a held finger keeps the system's own behaviour
      e.preventDefault();
      openLinkMenu(a, e.clientX, e.clientY);
    });
    document.addEventListener('click', (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const a = webLinkOf(e);
      if (!a || !isTouchEvent(e)) return;
      e.preventDefault();
      const r = a.getBoundingClientRect();
      openLinkMenu(a, e.clientX || r.left, (e.clientY || r.bottom) + 10);
    }, true);

    // ─── Services (app/vendor/crundi-services.js) ───
    //
    // The project's services, how each is reached from outside, and the forwards no service shows: the module draws the
    // tab (docs/design-system.md, Patterns, Services). The page keeps the list in services for the sidebar's marks, hands
    // it the state pushes, and feeds it the stats poll below, which Info shares.
    let servicesView = null;
    function loadServices() {
      if (!window.CrundiServices) { toast('The Services view did not load. Reload the page.', 'error'); return; }
      if (!servicesView) {
        servicesView = window.CrundiServices.mount(document.getElementById('services-panel'), {
          apiFetch: apiFetch,
          toast: toast,
          icon: ic,
          role: () => userRole,
          project: () => currentProject || '',
          projects: () => (projects || []).map(p => ({ alias: p.alias, name: p.name })),
          // A worktree said as "Project · branch", never its @ alias (review F54).
          folderName: (alias, wt) => folderLabel(alias, wt),
          changed: (list) => { services = list; renderProjects(); },
        });
      }
      servicesView.show();
      if (lastStats) servicesView.stats(lastStats.services);
    }

    // ─── Live usage ───
    //
    // One /api/stats poll feeds both the Services strip and the Info panel, and
    // only runs while one of those tabs is actually on screen.

    var statsTimer = null;
    var lastStats = null;

    function fmtBytes(n) {
      if (n == null || !isFinite(n)) return '\\u2014';
      if (n < 1024) return Math.round(n) + ' B';
      var u = ['KB', 'MB', 'GB', 'TB'];
      var v = n / 1024, i = 0;
      while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
      return (v >= 100 ? Math.round(v) : v.toFixed(1)) + ' ' + u[i];
    }

    /** The services' numbers go to the tab, which writes only what changed. */
    function applyServiceStats(map) { if (servicesView) servicesView.stats(map); }

    function fmtTok(n) {
      n = Number(n) || 0;
      if (n >= 1e6) return (Math.round(n / 1e5) / 10) + 'M';
      if (n >= 1e3) return Math.round(n / 1e3) + 'k';
      return String(n);
    }

    async function pollStats() {
      try {
        const res = await apiFetch('/api/stats');
        // A refused or failed poll says nothing about the services. Treating
        // it as "no stats" blanked every card's strip, which then came back on
        // the next render — the status flickering a collaborator saw.
        if (!res.ok) return;
        const d = await res.json();
        if (!d || typeof d !== 'object' || d.error) return;
        lastStats = d;
        if (currentTab === 'services') applyServiceStats(d.services);
        if (currentTab === 'info' && infoView) infoView.stats(d.system);
      } catch (err) { /* one dropped tick is not worth interrupting anyone */ }
    }

    /** Poll only while a tab that shows numbers is actually on screen. */
    function ensureStatsPolling() {
      const want = (currentTab === 'services' || currentTab === 'info')
        && !document.hidden && document.visibilityState !== 'hidden';
      if (want && !statsTimer) {
        pollStats();
        statsTimer = setInterval(pollStats, 2000);
      } else if (!want && statsTimer) {
        clearInterval(statsTimer);
        statsTimer = null;
      }
    }

    // ─── Browsers (app/vendor/crundi-browsers.js, br- in src/design-system/browsers.css) ───
    let browsersView = null;
    function browsersTab() {
      if (!browsersView && window.CrundiBrowsers) {
        browsersView = CrundiBrowsers.mount(document.getElementById('browsers-panel'), {
          apiFetch: (path, o) => apiFetch(path, o),
          toast: (text, kind) => toast(text, kind),
          project: () => currentProject,
          projectName: (alias) => (projects.find(p => p.alias === alias) || {}).name || alias,
          drawer: () => brd,
          picture: (o) => openMediaLightbox({ kind: 'image', originalName: o.name, url: o.url, save: o.save }),
        });
      }
      return browsersView;
    }

    // ─── Docker (app/vendor/crundi-docker.js) ───
    //
    // The whole machine's Docker, owner-only. The tab only exists where Docker
    // is installed: one status call per page load decides, and hides the
    // button otherwise rather than offering a tab that can only say no.
    let dockerView = null;
    let dockerChecked = false;

    async function checkDockerPresence() {
      if (dockerChecked || userRole === 'collaborator') return;
      dockerChecked = true;
      const btn = document.querySelector('.tab-btn[data-tab="docker"]');
      try {
        const r = await apiFetch('/api/docker/status');
        const d = await r.json();
        if (btn) btn.classList.toggle('dk-absent', !d.installed);
        if (!d.installed && currentTab === 'docker') switchTab('info');
      } catch (err) { dockerChecked = false; /* asked again on the next state push */ }
    }

    function loadDockerTab() {
      if (!window.CrundiDocker) { toast('The Docker view did not load. Reload the page.', 'error'); return; }
      if (!dockerView) {
        dockerView = window.CrundiDocker.mount(document.getElementById('docker-panel'), {
          projects: () => projects || [],
          apiFetch: apiFetch,
          toast: toast,
          icon: ic,
          send: (m) => { if (ws && ws.readyState === 1) { ws.send(JSON.stringify(m)); return true; } return false; },
          Terminal: window.Terminal,
          FitAddon: window.FitAddon,
          termTheme: TERM_THEME,
          termFont: TERM_FONT_FAMILY,
        });
      }
      dockerView.show();
    }

    // ─── Workers (app/vendor/crundi-workers.js, src/workers.js) ───
    //
    // The owner's PCs joined as workers: what each is, its switches, labels,
    // what Crundi keeps on it and cleaning it up (capability worker-storage),
    // and a terminal on it. Owner only (the routes refuse anyone else too).
    let workersView = null;
    function loadWorkersTab() {
      if (!window.CrundiWorkers) { toast('The Workers view did not load. Reload the page.', 'error'); return; }
      if (!workersView) {
        workersView = window.CrundiWorkers.mount(document.getElementById('workers-panel'), {
          apiFetch: apiFetch,
          toast: toast,
          icon: ic,
          send: (m) => { if (ws && ws.readyState === 1) { ws.send(JSON.stringify(m)); return true; } return false; },
          Terminal: window.Terminal,
          FitAddon: window.FitAddon,
          termTheme: TERM_THEME,
          termFont: TERM_FONT_FAMILY,
          serverUrl: () => location.origin,
          caps: shlCaps,
        });
      }
      workersView.show();
    }

    // ─── Homepool (app/vendor/crundi-homepool.js) ───
    //
    // The shared exit: networks, nodes, who may leave through which, and the
    // requests chats made. Owner only (the routes refuse anyone else too).
    let homepoolView = null;
    function loadHomepoolTab() {
      if (!window.CrundiHomepool) { toast('The Homepool view did not load. Reload the page.', 'error'); return; }
      if (!homepoolView) {
        homepoolView = window.CrundiHomepool.mount(document.getElementById('homepool-panel'), {
          apiFetch: apiFetch,
          toast: toast,
          icon: ic,
          projects: () => (projects || []).map(p => ({ alias: p.alias, name: p.name })),
          desktop: (window.api && window.api.homepool) || null,
        });
      }
      homepoolView.show();
    }
    // #homepool (the link in a request's notification).
    function homepoolFromHash() {
      if (String(location.hash || '').indexOf('#homepool') !== 0) return;
      try { history.replaceState(null, '', location.pathname + location.search); } catch (err) { /* fine */ }
      if (userRole !== 'collaborator') switchTab('homepool');
    }
    window.addEventListener('hashchange', homepoolFromHash);
    setTimeout(homepoolFromHash, 1500);

    // ─── Factories (app/vendor/crundi-factories.js) ───
    //
    // The Factories tab (library, runs, cleanup, and the editor and live graph
    // from factory-flow.js, loaded on first use) and the project's Factory
    // panel in the workbench. Owner only.
    let factoriesView = null;
    let factoryPanelView = null;
    // The Director's chat docked in a run screen (3.4.4): a second view of a chat the workbench may show too. It hears
    // the same socket frames; its own unsubscribe is held back while the workbench still shows the chat.
    const facDockViews = new Map();
    // The docked chat's view, fed as the workbench's is: what its header shows (agents, state, waits, plan) goes to
    // chatLive, so the dock's header and the workbench's say the same.
    function facDockChat(el, chatId, o) {
      if (!window.CrundiChat || !el || !chatId) return null;
      o = o || {};
      const t = terminals.find(x => x.id === chatId) || { id: chatId, project: currentProject };
      const send = (obj) => { if (obj && obj.type === 'unsubscribe-ui' && chatViews.has(chatId)) return; if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); };
      const view = window.CrundiChat.mount(el, {
        sessionId: chatId, project: tFolder(t) || currentProject, apiFetch, apiUpload: uploadWithProgress, token: () => token, toast, wsSend: send,
        band: o.band,
        onChatMeta: (patch) => applyChatMeta(chatId, patch),
        onAgents: (s) => { chatLiveOf(chatId).agents = s; chatHeadsOf(chatId).forEach((h) => chatAgPaint(h, chatId)); },
        onState: (x) => { const lv = chatLiveOf(chatId); lv.state = x && x.state || ''; lv.since = x && x.state === 'working' ? Number(x.since) || 0 : 0; chatRepaint(chatId); if (o.onState) o.onState(x); },
        onWaiting: (w) => { chatLiveOf(chatId).waiting = w || null; chatRepaint(chatId); if (o.onWaiting) o.onWaiting(w); },
        onWaitingOpen: (w) => chatWaitOpen(chatId, w),
        openAside: () => shlAsideOpen(chatId),
        openPath: (p) => openPathFromChat(tFolder(t), p), toolExtra: (entry) => widgetToolExtra(t, entry),
      });
      facDockViews.set(chatId, view);
      return { view, destroy() { if (facDockViews.get(chatId) === view) facDockViews.delete(chatId); try { view.destroy(); } catch { /* gone */ } } };
    }
    // The whole column (3.4.4): the header, then the chat. o: { run: { name, id }, band, onState, onWaiting, pinned,
    // onPin(on), onClose() }. Pin is the run screen's to keep (the column's width); Full screen is the workbench's own
    // (setPaneFull); Close hides the column.
    function facDockPanel(el, chatId, o) {
      if (!window.CrundiChat || !el || !chatId) return null;
      o = o || {};
      const tOf = () => terminals.find(x => x.id === chatId) || { id: chatId, kind: 'ui', project: currentProject, status: 'running' };
      let pinned = !!o.pinned, runSig = JSON.stringify(o.run || {});
      el.dataset.tid = chatId; el.dataset.chat = '1'; el.dataset.cellkey = 'facdock:' + chatId;
      const head = document.createElement('div');
      head.className = 'term-head'; head.dataset.dock = '1';
      head.innerHTML = headHtmlDock(tOf(), o.run || {});
      const hic = head.querySelector('.ds-ph__ic'); if (hic) hic.removeAttribute('title');
      el.appendChild(head);
      shlHeadClass(head);
      shlPinState(el, pinned);
      const body = document.createElement('div'); body.className = 'fac-dchat__body'; el.appendChild(body);
      const chat = facDockChat(body, chatId, o);
      el.style.setProperty('--cc-fs', String(cellFont(chatId, 'chat') / CHAT_FONT_BASE));
      updateCellHead(el, tOf());
      if (chatClockSeen) chatClockSeen.observe(head);
      const onClick = (e) => {
        const b = e.target.closest('[data-action]');
        if (!b || !head.contains(b)) return;
        const a = b.dataset.action;
        if (a === 'pane-pin') { e.stopPropagation(); pinned = !pinned; shlPinState(el, pinned); if (o.onPin) o.onPin(pinned); }
        else if (a === 'pane-full') { e.stopPropagation(); closeHeadMenus(null); setPaneFull(el, !el.classList.contains('pane-full')); }
        else if (a === 'fac-dock-close') { e.stopPropagation(); if (el.classList.contains('pane-full')) setPaneFull(null, false); if (o.onClose) o.onClose(); }
      };
      el.addEventListener('click', onClick);
      return {
        view: chat && chat.view,
        // The run's name and id in the kind slot, written only when they change (rule 2).
        setRun(run) {
          const sig = JSON.stringify(run || {});
          if (sig === runSig) return;
          runSig = sig;
          const k = head.querySelector('.fac-dchat__run');
          if (k) k.innerHTML = facDockRunHtml(run || {});
        },
        setPinned(on) { pinned = !!on; shlPinState(el, pinned); },
        destroy() {
          el.removeEventListener('click', onClick);
          if (el.classList.contains('pane-full')) setPaneFull(null, false);
          if (chatClockSeen) chatClockSeen.unobserve(head);
          if (chat) chat.destroy();
          head.remove(); body.remove();
          delete el.dataset.tid; delete el.dataset.chat; delete el.dataset.cellkey;
          el.style.removeProperty('--cc-fs');
        },
      };
    }
    const FACTORY_FLOW_JS = '/vendor/factory-flow.js?v=${vendorTag('factory-flow.js')}';
    const FACTORY_FLOW_CSS = '/vendor/factory-flow.css?v=${vendorTag('factory-flow.css')}';

    function factoryNeedsYou(r) {
      return r.status === 'crashed' || r.status === 'finishing' || r.status === 'waiting' || !!r.waitingOn;
    }
    function renderFactoryBadge() {
      const b = document.getElementById('factory-badge');
      if (!b) return;
      const n = factoryRuns.filter(factoryNeedsYou).length;
      // Each on a change only: the state comes every few seconds and is mostly the same (rule 2, F219).
      const text = n ? String(n) : '', show = n ? '' : 'none', tip = n ? n + ' factory run' + (n === 1 ? '' : 's') + ' waiting for you' : '';
      if (b.textContent !== text) b.textContent = text;
      if (b.style.display !== show) b.style.display = show;
      if (b.title !== tip) b.title = tip;
    }
    function factoryCtx() {
      return {
        apiFetch: apiFetch,
        toast: toast,
        icon: ic,
        currentProject: () => curBase() || '',
        projects: () => (projects || []).map(p => ({ alias: p.alias, name: p.name || p.alias })),
        flowJs: FACTORY_FLOW_JS,
        flowCss: FACTORY_FLOW_CSS,
        // The Director's chat is a workbench chat: go to it rather than open a copy.
        openManagerChat: (chatId) => {
          // A put-away (parked) Director chat is a pane of the workbench too: its Resume is there.
          const t = terminals.find(x => x.id === chatId && (x.kind === 'ui' || x.paneKind === 'ui'));
          if (!t) return false;
          const go = () => { switchTab('workbench'); wbReveal(chatId); };
          const home = chatHome(t);
          wbPlaceAim(home, t.id);
          if (lc(home) !== lc(currentProject)) Promise.resolve(isWtAlias(home) ? goFolder(home) : selectProject(home)).then(go);
          else go();
          return true;
        },
        openTab: (runId) => { switchTab('factories'); if (factoriesView) factoriesView.openRun(runId); },
        // The real chat, mounted in the run screen's column, with the factory's cards in its band (opts.band).
        mountChat: (el, chatId, o) => facDockChat(el, chatId, o),
        // The Director's chat as the chat panel (3.4.4): its header with every chat-header tool, over the chat.
        mountChatPanel: (el, chatId, o) => facDockPanel(el, chatId, o),
        // The Factory panel's header changed (a run started or ended, its state, Tree or Canvas): draw it again.
        panelHead: () => {
          for (const c of wbCells) {
            if (c.kind !== 'factory') continue;
            const cellEl = document.querySelector('#term-grid .term-cell[data-wbid="' + c.id + '"]');
            const head = cellEl && cellEl.querySelector(':scope > .term-head');
            if (!head) continue;
            const h = headHtmlPanel(c);
            if (head.__facHead === h) continue;
            head.__facHead = h;
            head.innerHTML = h;
            shlHeadClass(head);
          }
          chatClockTick();
        },
      };
    }
    function loadFactoriesTab() {
      if (!window.CrundiFactories) { toast('The Factories view did not load. Reload the page.', 'error'); return; }
      if (!factoriesView) factoriesView = window.CrundiFactories.mountTab(document.getElementById('factories-panel'), factoryCtx());
      factoriesView.show();
    }
    function loadFactoryPanel() {
      // The panel is crundi-factory-bench.js's (phase 7a); the Factories file's own panel where that did not load.
      const B = window.CrundiFactoryBench || window.CrundiFactories;
      if (!B) return;
      if (!factoryPanelView) factoryPanelView = B.mountPanel(document.getElementById('factory-panel'), factoryCtx());
      factoryPanelView.load(curBase());
    }

    // ─── Info (app/vendor/crundi-info.js, inf- in src/design-system/info.css) ───
    let infoView = null;
    function infoTab() {
      if (!infoView && window.CrundiInfo) {
        infoView = CrundiInfo.mount(document.getElementById('info-panel'), {
          apiFetch: (path, o) => apiFetch(path, o),
          toast: (text, kind) => toast(text, kind),
          project: () => projOf(currentProject),
          projects: () => projects.map(p => ({ alias: p.alias, name: p.name || p.alias })),
          counts: () => {
            const mine = services.filter(s => lc(s.alias) === lc(curBase()));
            return { chats: terminals.filter(t => lc(t.project) === lc(curBase()) && t.kind !== 'parked').length, services: mine.length, running: mine.filter(s => s.status === 'running').length };
          },
          subscribe: () => { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'subscribe-logs' })); },
          polled: () => pollStats(),
        });
        // The last poll's figures at once, so the tab does not open empty.
        if (lastStats) infoView.stats(lastStats.system);
      }
      return infoView;
    }

    // ─── Settings ───
    // The view is app/vendor/crundi-settings.js (its list and pages), -cru.js (Cru, Kid mode, the PIN) and -store.js
    // (Skills, Backup). The page gives it what is this page's own, and sends it the server's events.
    let settingsView = null, settingsProject = '';
    function settingsEvent(type, data) { if (settingsView) settingsView.event(type, data || null); }
    function settingsTab() {
      if (settingsView || !window.CrundiSettings) return settingsView;
      const api = window.api || {}, V = window.CrundiVoice;
      settingsView = window.CrundiSettings.mount($('#settings-panel'), {
        apiFetch, toast,
        role: () => userRole,
        caps: () => shlCaps.ready(),
        // The system prompt's second box is the open project's; its text is kept in step with what is saved.
        project: () => { const p = projOf(currentProject); return p ? { alias: p.alias, name: p.name || p.alias, systemPrompt: p.systemPrompt || '', saved: (t) => { p.systemPrompt = t; } } : null; },
        updates: api.getUpdateState ? { api, get: () => updateState, put: applyUpdateState, on: (f) => { updateHears.add(f); return () => updateHears.delete(f); } } : null,
        worker: api.worker || null,
        newlineKey: { get: () => termNewlineKey, set: (v) => { setTermNewlineKey(v); shlTermHints(); } },
        clearSession,
        whatsNew: () => openWhatsNew(true),
        chatDefaults: chatDefaultsGet,
        chatDefaultsChanged: fillStartsAll,
        pushSubscribe: subscribeToPush,
        // The PC app cannot open a blank window first, so it opens the provider's page once it has the address.
        oauth: { desktop: isDesktopApp() },
        voice: Object.assign({ wake: api.voiceWake || null }, V && V.shortcutLabel ? { shortcutLabel: V.shortcutLabel, recordShortcut: V.recordShortcut, resetShortcut: V.resetShortcut } : {}),
        kid: { started: (d) => { markKidDevice(true); applyKidMode(d); }, note: (host) => { const f = kidParent(); return f ? f.note(host) : null; } },
        paged: noticesFit,
      });
      return settingsView;
    }
    // A notice over the tabs is not there while the Settings page that says the same is open.
    function noticesFit() { const n = $('#shl-notices'), id = currentTab === 'settings' && settingsView ? settingsView.page : ''; if (n && (n.dataset.page || '') !== id) n.dataset.page = id; }
    function settingsShow() {
      const v = settingsTab();
      if (!v) return;
      if (settingsProject !== (curBase() || '')) { settingsProject = curBase() || ''; settingsEvent('project'); }
      v.show();
    }

    // ─── Backup: what is said over any tab ───
    let backupState = null, backupDue = null;
    function backupNotice() {
      if (!backupDue && window.CrundiSettings && window.CrundiSettings.backupNotice) backupDue = window.CrundiSettings.backupNotice({ apiFetch, toast, host: $('#shl-notices') });
      if (backupDue) backupDue.put(backupState);
    }
    function onBackupStatus(st) {
      const ran = backupState && backupState.running;
      backupState = Object.assign(backupState || {}, st);
      if (ran && ran.reason !== 'restore' && !st.running && st.last) toast(st.last.ok ? 'Backup uploaded' : 'Backup failed: ' + st.last.error, st.last.ok ? 'success' : 'error');
      if (st.restarting) toast('Restore ready. Crundi is restarting…');
      if (st.restoreAttempt && !st.restoreAttempt.ok && ran && ran.reason === 'restore') toast('Restore failed: ' + st.restoreAttempt.error, 'error');
      backupNotice();
      settingsEvent('backup', st);
    }
    async function refreshBackupNotice() {
      if (userRole !== 'owner') return;
      try { const d = await (await apiFetch('/api/backup')).json(); if (d.ok) { backupState = Object.assign(backupState || {}, d); backupNotice(); } } catch { /* ignore */ }
    }

    // ─── Jump search (phase 2) ───
    // Ctrl K (⌘ K on a Mac) anywhere, the top bar's search, or More › Jump to… (docs/build/redesign-2.md 3.9, Q5).
    // One list, grouped: the open panels of this project, chats of every project (live, then parked), this
    // project's Kanban cards (fetched once when it opens), projects, tabs. CrundiDS.jump keeps its keys; this
    // gives it the items and goes where Enter says. An empty query shows the last five places gone to, then the
    // open panels. No server change: it reads what the page has.
    let shlJump = null;
    let shlJumpCards = [];
    let shlJumpRecent = [];
    try { shlJumpRecent = JSON.parse(localStorage.getItem('crundi_jump_recent') || '[]') || []; } catch { shlJumpRecent = []; }
    function shlJumpIcon(name) { const t = document.createElement('template'); t.innerHTML = ic(name); return t.content.firstChild; }
    function shlJumpPic(p) { const t = document.createElement('template'); t.innerHTML = shlPicHtml(p, 16); return t.content.firstChild; }
    function shlJumpItems() {
      const out = [];
      const cells = [...document.querySelectorAll('#term-grid .term-cell[data-cellkey]')];
      const inGrid = new Set();
      for (const c of cells) {
        const k = c.dataset.cellkey;
        const f = shlCellTitle(c);
        // The kind as the header says it ("New panel" says nothing more), and the icon the header draws.
        // A parked pane, chat or terminal, says why it closed (its header's kind), before a chat says Chat.
        const kind = c.dataset.ctype === 'parked' ? parkedWhy(terminals.find(t => 'live:' + t.id === k) || {}) : c.dataset.chat ? 'Chat' : c.dataset.ctype === 'live' ? 'Terminal' : c.dataset.ctype === 'pending' ? ''
          : (c.querySelector('.ds-ph__kind') || {}).textContent || 'Panel';
        if (k.indexOf('live:') === 0) inGrid.add(k.slice(5));
        const ct = k.indexOf('live:') === 0 ? terminals.find(t => 'live:' + t.id === k) : null;
        const headIc = chatIconEl(ct, 13) || c.querySelector(':scope > .term-head .ds-ph__ic svg');
        out.push({ group: 'Panels', id: 'p:' + k, key: k, title: f.title, meta: kind, icon: headIc || shlJumpIcon(c.dataset.chat ? 'message-square' : 'terminal'), hay: f.title + ' ' + kind });
      }
      const pname = (a) => { const p = projects.find(x => String(x.alias).toLowerCase() === String(a || '').toLowerCase()); return p ? (p.name || p.alias) : (a || ''); };
      const chats = terminals.filter(t => !inGrid.has(t.id));
      chats.sort((a, b) => (a.kind === 'parked') - (b.kind === 'parked'));
      for (const t of chats) {
        const isChat = t.kind === 'ui' || t.paneKind === 'ui';
        const st = t.kind === 'parked' ? parkedWhy(t) : t.status === 'exited' ? 'Exited' : shlStateWord(t.agentState === 'needs-input' ? 'input' : t.agentState || 'running') || 'Idle';
        const title = t.title || (isChat ? 'Chat' : 'Terminal');
        out.push({ group: 'Chats', id: 'c:' + t.id, tid: t.id, title, meta: pname(t.project) + ' \\u00b7 ' + st, icon: chatIconEl(t, 13) || shlJumpIcon(isChat ? 'message-square' : 'terminal'), hay: title + ' ' + pname(t.project) });
      }
      for (const c of shlJumpCards) out.push({ group: 'Cards', id: 'k:' + c.id, card: c.id, title: c.title || 'Untitled', meta: c.status || '', icon: shlJumpIcon('kanban'), hay: c.title || '' });
      // A project draws its own picture, as everywhere else (ds-pic at 16: its icon, or its letters).
      for (const p of projects) {
        const src = projIconSrc(p.icon);
        out.push({ group: 'Projects', id: 'j:' + p.alias, project: p.alias, title: p.name || p.alias, meta: lc(curBase()) === lc(p.alias) ? 'Open' : '',
          pic: { icon: src || '', letters: projectInitials(p.name || p.alias) }, icon: shlJumpPic(p), hay: (p.name || '') + ' ' + p.alias });
      }
      document.querySelectorAll('#tab-bar .tab-btn[data-tab]').forEach((b) => {
        if (!shlTabAvailable(b)) return;
        const label = (b.querySelector('.tab-label') || {}).textContent || b.dataset.tab;
        out.push({ group: 'Tabs', id: 't:' + b.dataset.tab, tab: b.dataset.tab, title: label, meta: b.dataset.grp === 'server' ? 'This server' : '', icon: b.querySelector('svg') || shlJumpIcon('grid'), hay: label });
      });
      return out;
    }
    function shlJumpEmpty() {
      const all = shlJumpItems();
      const byId = new Map(all.map(i => [i.id, i]));
      const recent = shlJumpRecent.map(id => byId.get(id)).filter(Boolean).slice(0, 5).map(i => Object.assign({}, i, { group: 'Recent' }));
      const seen = new Set(recent.map(i => i.id));
      return recent.concat(all.filter(i => i.group === 'Panels' && !seen.has(i.id)));
    }
    function shlJumpGo(it) {
      shlJumpRecent = [it.id].concat(shlJumpRecent.filter(x => x !== it.id)).slice(0, 5);
      try { localStorage.setItem('crundi_jump_recent', JSON.stringify(shlJumpRecent)); } catch { /* not kept */ }
      if (it.key) {
        if (currentTab !== 'workbench') switchTab('workbench');
        const cell = document.querySelector('#term-grid .term-cell[data-cellkey="' + CSS.escape(it.key) + '"]');
        if (!cell) return;
        // The phone, and a narrow desktop whose column may be out of view, bring its panel in as its chip does.
        if (isPhone() || shlNarrowOn) shlShowCell(it.key);
        else { try { cell.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch { /* old engine */ } }
        if (cell.dataset.tid) { focusTerm(cell.dataset.tid); const v = chatViews.get(cell.dataset.tid) || termViews.get(cell.dataset.tid); if (v && v.focus) v.focus(); else if (v && v.term) v.term.focus(); }
        return;
      }
      if (it.tid) { goToChat(it.tid); return; }
      if (it.card) {
        switchTab('kanban');
        cruWaitFor(() => { const p = $('#kanban-panel'); return p && p.querySelector('[data-ktask="' + it.card + '"]'); }, 2500).then((card) => {
          if (!card) return;
          flashKanbanTarget({ type: 'task', taskId: it.card });
          kanOpenEdit(it.card);
        });
        return;
      }
      if (it.project) { selectProject(it.project); return; }
      if (it.tab) switchTab(it.tab);
    }
    function shlJumpOpen() {
      let dlg = document.getElementById('shl-jump');
      if (!dlg) {
        dlg = document.createElement('div');
        dlg.id = 'shl-jump';
        dlg.className = 'ds ds-jump';
        dlg.hidden = true;
        dlg.setAttribute('aria-label', 'Jump to');
        dlg.innerHTML = '<div class="ds-jump__bar">'
          + '<button type="button" class="ds-ib ds-jump__back" data-ds-close aria-label="Back" title="Back">' + ic('arrow-left') + '</button>'
          + '<label class="ds-field ds-jump__field">' + ic('search') + '<input class="ds-field__input" type="text" placeholder="Jump to a panel, card or chat" aria-label="Jump to a panel, card or chat"><kbd class="ds-kbd ds-jump__esc" data-ds-close>Esc</kbd></label>'
          + '</div><div class="ds-jump__list"></div>';
        document.body.appendChild(dlg);
        // Matching (3.9): every word of the query, any case, in the title (or, for a chat, its project).
        const match = (q) => { const w = String(q || '').toLowerCase().split(' ').filter(Boolean); return shlJumpItems().filter(it => { const hay = String(it.hay || it.title || '').toLowerCase(); return w.every(x => hay.indexOf(x) >= 0); }); };
        shlJump = CrundiDS.jump(dlg, { items: match, empty: () => shlJumpEmpty(), onGo: shlJumpGo, limit: 8 });
      }
      CrundiDS.closeMenu();
      CrundiDS.closeSheet();
      shlJump.open();
      // This project's cards, fetched once each time it opens; the list is redrawn when they arrive.
      shlJumpCards = [];
      if (curBase() && userRole !== 'collaborator') {
        const proj = curBase();
        apiFetch('/api/kanban?project=' + encodeURIComponent(proj)).then(r => r.json()).then((d) => {
          if (!d || !d.ok || !d.board || proj !== curBase()) return;
          shlJumpCards = (d.board.tasks || []).map(t => ({ id: t.id, title: t.title, status: (KANBAN_STATUS_LABELS[t.status] || t.status || '') }));
          if (!shlJump || !shlJump.isOpen()) return;
          // The cards join the list where it is: the item under the keyboard stays the one chosen.
          shlJump.refresh({ keep: true });
        }).catch(() => { /* cards are left out */ });
      }
    }
    // Ctrl K / ⌘ K anywhere opens it, also while the top bar's search is folded away.
    document.addEventListener('keydown', (e) => {
      // On a Mac only Cmd K, as its hint says: Ctrl K there is the system's delete to the end of the line (F195).
      const shlMac = /Mac|iPhone|iPad/.test(navigator.platform || '');
      if ((shlMac ? e.metaKey && !e.ctrlKey : e.ctrlKey) && !e.altKey && !e.shiftKey && (e.key === 'k' || e.key === 'K')) {
        if (!appReady || !$('#app').classList.contains('visible')) return;
        e.preventDefault();
        if (shlJump && shlJump.isOpen()) shlJump.close(); else shlJumpOpen();
      }
    });

    // ─── Event Delegation ───
    document.addEventListener('click', (e) => {
      // Tab clicks (tolerate clicks on the icon/label inside the button). Only
      // the project's own tab buttons: the browser drawer's tabs carry
      // data-tab too, and taking one for a project tab blanked the page.
      const tabEl = e.target.closest('.tab-btn[data-tab]');
      if (tabEl) { switchTab(tabEl.dataset.tab); return; }
      // The phone's bottom bar.
      const navEl = e.target.closest('[data-shl-nav]');
      if (navEl) { shlNavGo(navEl.dataset.shlNav); return; }
      const actionEl = e.target.closest('[data-action]');
      const action = e.target.dataset.action || actionEl?.dataset.action;
      if (!action) return;
      const d = actionEl ? actionEl.dataset : e.target.dataset;
      // An unavailable row stays, says why, and does nothing.
      if (actionEl && actionEl.getAttribute('aria-disabled') === 'true') return;
      // A row of one of the shell's sheets closes its sheet before it acts (so what it opens is not closed with
      // it); a switch row, or one marked data-keep, keeps the sheet open.
      if (actionEl && actionEl.closest('.ds-sheet.shl-sheet') && !d.keep && actionEl.getAttribute('role') !== 'switch') CrundiDS.closeSheet();
      if (action.indexOf('shl-wt-') === 0 && wtAct(action, d, actionEl, e)) return;
      switch (action) {
        case 'add-project': showAddModal(); break;
        case 'term-select': if (d.tid) termToggleSelect(d.tid); break;
        case 'term-scroll-bottom': { const v = d.tid && termViews.get(d.tid); if (v) v.term.scrollToBottom(); break; }
        case 'term-send': termSendInput(d.tid); break;
        case 'term-attach': termAttachFile(d.tid); break;
        case 'term-keys': termToggleKeys(); break;
        case 'term-key': termSendKey(d.key, d.tid); break;
        case 'term-add': addTerminalCell(); break;
        case 'wb-add-menu': e.stopPropagation(); toggleWbAddMenu(); break;
        // stopPropagation: these buttons now also live inside an empty mosaic
        // leaf, which is itself a click/drop target.
        case 'wb-add': { e.stopPropagation(); hideWbAddMenu(); if (d.kind === 'terminal') addTerminalCell(); else if (d.kind === 'widget') addWidgetPickCell(); else addWbPanel(d.kind); break; }
        case 'wb-layout': { hideWbAddMenu(); mosaicApplyPreset(d.mlayout); break; }
        case 'wb-fit': { hideWbAddMenu(); mosaicFitToScreen(); break; }
        case 'wb-layout-menu': { e.stopPropagation(); openWbLayoutMenu(); break; }
        case 'notes-font': { setNotesFont(parseInt(d.dir, 10) || 0); break; }
        case 'notes-switch': { if (d.wbid) notesSwitchPage(d.wbid); break; }
        case 'pane-resume': { if (d.tid) resumePane(d.tid, actionEl, d.mode || 'resume'); break; }
        case 'pane-peek': { const c = actionEl.closest('.parked-cell'); if (c) parkedPeek(c, true); break; }
        case 'pane-unpeek': { const c = actionEl.closest('.parked-cell'); if (c) parkedPeek(c, false); break; }
        case 'pane-pin': { if (actionEl) togglePanePin(actionEl); break; }
        case 'pane-full': {
          e.stopPropagation();
          const cell = actionEl && actionEl.closest('.term-cell');
          if (cell) { closeHeadMenus(null); setPaneFull(cell, !cell.classList.contains('pane-full')); }
          break;
        }
        case 'title-auto': {
          e.stopPropagation();
          closeHeadMenus(null);
          if (d.tid) letClaudeNameIt(d.tid);
          break;
        }
        case 'chat-secrets': {
          e.stopPropagation();
          closeHeadMenus(null);
          if (d.tid && window.CrundiChatSecrets) {
            // Under the header's key where it shows; folded into the "…", under the "…" (a sheet on the phone).
            window.CrundiChatSecrets.open(d.tid, { trigger: chatPopTrigger(d.tid, actionEl && actionEl.classList.contains('chat-secrets-btn') ? actionEl : null) });
          }
          break;
        }
        case 'leaf-split': { e.stopPropagation(); const [id, dir] = (d.leaf || '').split('|'); setMosaic(mosaicSplitLeaf(currentMosaic(), id, dir)); renderTermGrid(); break; }
        case 'leaf-remove': { e.stopPropagation(); setMosaic(mosaicCollapseLeaf(currentMosaic(), d.leaf)); renderTermGrid(); break; }
        case 'wb-close': if (d.wbid) { e.stopPropagation(); closeWbCell(d.wbid); } break;
        case 'widget-close': if (d.wgid && window.CrundiWidgets) { e.stopPropagation(); window.CrundiWidgets.close(d.wgid); } break;
        case 'widget-reload': if (d.wgid && window.CrundiWidgets) { e.stopPropagation(); window.CrundiWidgets.reload(d.wgid); } break;
        // A widget pane's "…" rows (Move to…, Open in the Widgets tab, Keep), drawn by crundi-widgets.js.
        case 'widget-move': if (d.wgid && window.CrundiWidgets && window.CrundiWidgets.moveMenu) {
          e.stopPropagation();
          const cellEl = [...document.querySelectorAll('.term-cell[data-wgid]')].find(c => c.dataset.wgid === d.wgid);
          const at = cellEl && cellEl.querySelector('.term-head .ds-ph__fold');
          // Desktop: a submenu beside its row in the open menu. The phone: the sheet drills in, its back row opens "…" again.
          if (isPhone()) window.CrundiWidgets.moveMenu(at || actionEl, d.wgid, at ? () => at.click() : null);
          else window.CrundiWidgets.moveMenu(actionEl.closest('.ds-menu.is-open') ? actionEl : (at || actionEl), d.wgid);
        } break;
        case 'widget-open-tab': if (d.wgid && window.CrundiWidgets) { e.stopPropagation(); window.CrundiWidgets.selectInTab(d.wgid); switchTab('widgets'); } break;
        case 'widget-keep': if (d.wgid && window.CrundiWidgets && window.CrundiWidgets.toggleKeep) { e.stopPropagation(); window.CrundiWidgets.toggleKeep(d.wgid); } break;
        case 'widget-mute': if (d.wgid && window.CrundiWidgets && window.CrundiWidgets.toggleMute) { e.stopPropagation(); window.CrundiWidgets.toggleMute(d.wgid); } break;
        case 'mm-help': e.stopPropagation(); openMmHelp(); break;
        case 'whats-new': openWhatsNew(true); break;
        case 'wb-refresh': if (d.wbid) { e.stopPropagation(); refreshWbCell(d.wbid); } break;
        // The Factory panel's header and "…" rows (crundi-factory-bench.js, 3.6).
        case 'fac-view': if (factoryPanelView && factoryPanelView.setView) { e.stopPropagation(); factoryPanelView.setView(d.view); } break;
        case 'fac-open': if (factoryPanelView && factoryPanelView.openTab) { e.stopPropagation(); factoryPanelView.openTab(); } break;
        case 'fac-pause': case 'fac-resume': case 'fac-recover': case 'fac-stop': if (factoryPanelView && factoryPanelView.act) { e.stopPropagation(); factoryPanelView.act(action.slice(4), actionEl); } break;
        case 'term-close': if (d.tid) { e.stopPropagation(); tryCloseTerminal(e.target.closest('.term-close'), d.tid); } break;
        case 'term-close-pending': if (d.lid) { e.stopPropagation(); closePendingCell(d.lid); } break;
        case 'term-rename': if (d.tid) renameTerminal(d.tid); break;
        case 'voice-open': if (!(window.CrundiVoice && window.CrundiVoice.attach && voiceAttached)) openVoice(); break;
        case 'cru-back': cruClose(); break;
        case 'approvals-toggle': {
          e.stopPropagation();
          shlApprOpen(actionEl && actionEl.id === 'approvals-btn' ? actionEl : null);
          break;
        }
        case 'appr-dismiss': if (d.id) dismissApprovals([{ id: d.id, source: d.src || '' }]); break;
        case 'appr-clear-all': {
          const all = approvalItems.map(function (it) { return { id: it.id, source: it.source }; });
          const declines = all.filter(function (x) { return x.source !== 'chat'; }).length;
          if (!declines) { dismissApprovals(all); break; }
          CrundiDS.ask({ title: 'Clear all ' + all.length + '?', body: declines + ' of them will be declined. Chat cards are only hidden: they can still be answered in their chats.', confirm: 'Clear all', danger: true }).then((yes) => { if (yes) dismissApprovals(all); });
          break;
        }
        case 'appr-yes': if (d.id) decideApproval(d.id, true); break;
        case 'appr-cru': if (d.id) vsPost('/api/voice/ask', { id: d.id, choice: d.choice || 'no' }).then(function (r) { if (!(r && r.ok)) toast((r && r.error) || 'That could not be applied', 'error'); }).catch(function () { toast('That could not be applied', 'error'); }); break;
        case 'appr-kid': if (d.id) vsPost('/api/voice/kid/ask', { id: d.id, choice: d.choice || 'no' }).then(function (r) { if (!(r && r.ok)) toast((r && r.error) || 'That could not be applied', 'error'); }).catch(function () { toast('That could not be applied', 'error'); }); break;
        case 'appr-yes-session': if (d.id) decideApproval(d.id, true, 'session'); break;
        case 'appr-yes-always': if (d.id) decideApproval(d.id, true, 'always'); break;
        case 'appr-no': if (d.id) decideApproval(d.id, false); break;
        case 'appr-goto': {
          // The card is answered where it has all its context. This just takes
          // you to it, and closes the panel so the chat is not behind it.
          shlApprClose(false);
          if (d.sid) {
            // The chat is usually in ANOTHER project — that is the whole point
            // of the inbox. Without switching to it first, the cell simply does
            // not exist in this project's grid and the click did nothing at all.
            // Prefer the live session's own project over the one recorded on the
            // card, which can be stale if the chat outlived the request.
            const goTerm = terminals.find(t => String(t.id) === String(d.sid));
            // A worktree's chat: where it shows (chatHome).
            const goProj = (goTerm && chatHome(goTerm)) || d.proj || '';
            const reveal = () => {
              // Scroll it into view rather than assuming it is on screen: the
              // whole point of the inbox is that you were looking elsewhere.
              if (wbReveal(d.sid, true)) { const v = chatViews.get(d.sid); if (v && v.focus) v.focus(); }
            };
            if (goTerm) wbPlaceAim(goProj, goTerm.id);
            if (goProj && String(goProj).toLowerCase() !== String(currentProject || '').toLowerCase()) {
              // selectProject rebuilds the grid; the chat cell mounts with it,
              // so wait a frame before reaching for it.
              Promise.resolve(isWtAlias(goProj) ? goFolder(goProj) : selectProject(goProj)).then(() => requestAnimationFrame(reveal));
            } else {
              switchTab('workbench');
              reveal();
            }
          }
          break;
        }
        case 'appr-goto-secrets': {
          shlApprClose(false);
          switchTab('secrets');
          break;
        }
        case 'usage-retry': usageRetry(actionEl); break;
        case 'collab-push': shlCollabAsk('push', actionEl); break;
        case 'collab-merge': shlCollabAsk('merge', actionEl); break;
        case 'app-settings':
          try { appBridge().openSettings(); } catch (err) { toast('This app has no settings screen', 'error'); }
          break;
        case 'chat-bubble':
          try { appBridge().openBubble(String(d.tid)); } catch (err) { toast('This app cannot open a bubble', 'error'); }
          closeHeadMenus(null);
          break;
        case 'chat-aside': shlAsideOpen(String(d.tid || '')); break;
        // The docked Director chat's "…" (3.4.4): the same chat in the workbench.
        case 'fac-dock-open': { if (d.tid && !factoryCtx().openManagerChat(d.tid)) window.open('/chat/' + encodeURIComponent(d.tid), '_blank', 'noopener'); break; }
        case 'chat-plan': {
          e.stopPropagation();
          const view = chatViewOf(d.tid);
          if (view && view.togglePlan) view.togglePlan();
          break;
        }
        case 'chat-pc-pull': {
          e.stopPropagation();
          // From the PC's name in the header, or from the "…" row (the name is then found in the same header).
          if (d.tid) pullPcChat(d.tid, e.target.closest('.term-pc-tag') || document.querySelector('#term-grid .term-cell[data-tid="' + CSS.escape(d.tid) + '"] .term-pc-tag') || (facDockHead(d.tid) && facDockHead(d.tid).querySelector('.term-pc-tag')));
          break;
        }
        case 'launch-terminal': {
          const btn = e.target.closest('[data-action="launch-terminal"]');
          // An empty shell runs no Claude, so there is no conversation to choose.
          if (d.mode === 'shell') {
            const rel = beginLaunch(btn, d.lid);
            if (!rel) break;
            launchTerminal('shell', d.lid, undefined, undefined, rel);
            break;
          }
          // Every Claude launch asks which conversation first: a new one, or an
          // earlier one in this project. See openSessionChooser.
          if (launchInFlight.has(d.lid || '_global')) break;
          openSessionChooser(d.lid, d.mode, btn);
          break;
        }
        case 'cr-new': {
          const lid = crPendingLid;
          const rel = beginLaunch(e.target.closest('[data-action="cr-new"]'), lid);
          if (!rel) break;
          const mode = crLaunchMode;
          closeChatResume();
          launchTerminal(mode, lid, '', 'new', rel);
          break;
        }
        case 'chat-resume-cancel': closeChatResume(); break;
        case 'cr-back': {
          const was = crState.step;
          crState.step = '';
          crDraw();
          const row = [...document.querySelectorAll('#shl-cr [data-action="chat-resume-pick"]')].find((b) => b.dataset.sid === was);
          parkedFocus(row, e, true);
          break;
        }
        case 'chat-resume-pick': {
          const s = crList.find(x => x.id === d.sid);
          if (!s) break;
          const isChatMode = crLaunchMode === 'chat' || crLaunchMode === 'chat-skip';
          // Terminal mode resumes directly: the interactive CLI asks its own
          // "resume from a summary?" question for a large session.
          if (isChatMode && crIsLong(s)) {
            crState.step = s.id;
            crDraw();
            // Focus moves with the step; after a click or a tap it shows no ring (only the keyboard's does).
            parkedFocus(document.querySelector('#shl-cr .shl-cr__acts .ds-btn--primary'), e);
            break;
          }
          const lid = crPendingLid;
          const rel = beginLaunch(e.target.closest('[data-action="chat-resume-pick"]'), lid);
          if (!rel) break;
          const mode = crLaunchMode;
          closeChatResume();
          launchTerminal(mode, lid, s.id, 'resume', rel);
          break;
        }
        case 'cr-resume': {
          const lid = crPendingLid;
          const rel = beginLaunch(e.target.closest('[data-action="cr-resume"]'), lid);
          if (!rel) break;
          const mode = crLaunchMode;
          closeChatResume();
          launchTerminal(mode, lid, d.sid, d.how === 'compact' ? 'compact' : 'resume', rel);
          break;
        }
        // ─── The shell (phase 2, Web shell): top bar, rail, tabs, panel headers, phone shell ───
        // While a new message shows in the name's place, a tap on it opens the Inbox (as the phone app does).
        case 'shl-proj': if (shlFlashing) { shlFlashEnd(); openInbox(''); } else shlSwitcher(actionEl); break;
        case 'shl-proj-open': if (d.project) selectProject(d.project); break;
        case 'shl-proj-remove': if (d.project) shlRemoveProject(d.project); break;
        case 'shl-proj-remove-yes': {
          const p = projects.find(x => x.alias === d.project);
          if (p) removeProject(p.alias, p.name || p.alias);
          break;
        }
        case 'shl-close': CrundiDS.closeMenu(); CrundiDS.closeSheet(); break;
        case 'shl-names': shlNamesToggle(); break;
        case 'shl-icon': if (d.project) shlIconOpen(d.project); break;
        case 'shl-icon-pick': { const f = document.querySelector('#shl-icon .shl-icon__file'); if (f) f.click(); break; }
        case 'shl-icon-save': shlIconSave(); break;
        case 'shl-icon-cancel': shlIconDropCrop(); shlIcon.err = ''; shlIconDraw(); break;
        case 'shl-icon-done': CrundiDS.closeSheet(); break;
        case 'shl-icon-remove': shlIconRemove(); break;
        case 'jump-open': shlJumpOpen(); break;
        case 'usage-open': openUsageModal(); break;
        case 'conn-open': shlOpenRows(document.getElementById('conn-badge'), 'shl-conn-menu', { title: 'Connection', rows: shlConnRows(), align: 'end', role: 'dialog' }); break;
        case 'shl-chipfold': { const m = shlOpenRows(actionEl, 'shl-chip-menu', { label: 'Widgets', rows: shlChipRows(), align: 'end' }); if (m && window.CrundiWidgets && window.CrundiWidgets.mountChipFaces) window.CrundiWidgets.mountChipFaces(m); break; }
        case 'shl-chip': if (d.wid && window.CrundiWidgets && window.CrundiWidgets.openChip) window.CrundiWidgets.openChip(d.wid); break;
        case 'shl-tabs-more': shlTabsMoreMenu(actionEl); break;
        case 'shl-tab': if (d.tab) switchTab(d.tab); break;
        case 'shl-chip-go': if (d.key && Date.now() - shlChipDrag.at > 400) shlShowCell(d.key); break;
        case 'shl-chip-more': e.stopPropagation(); if (d.key) shlChipMore(d.key, actionEl); break;
        case 'shl-chip-close': e.stopPropagation(); if (d.key) shlChipClose(d.key); break;
        case 'shl-wb-sheet': shlWbSheet(); break;
        case 'shl-wb-layout': shlSetPhoneLayout(d.v === 'cols'); break;
        case 'ph-more': e.stopPropagation(); shlPanelMore(actionEl); break;
        case 'ph-do': shlPanelDo(d, actionEl); break;
        // A row for a part of the header's kind slot (the PC tag): press that part.
        case 'ph-kind': {
          const cell = document.querySelector('#term-grid .term-cell[data-cellkey="' + CSS.escape(d.cellkey || '') + '"]') || document.querySelector('.fac-dchat[data-cellkey="' + CSS.escape(d.cellkey || '') + '"]');
          const part = cell && d.part === 'pc' ? cell.querySelector('.term-head .term-pc-tag') : null;
          if (part) part.click();
          break;
        }
        case 'pane-split': shlPaneSplit(shlCellOf(actionEl, d), d.dir); break;
        case 'pane-move': shlPaneMove(shlCellOf(actionEl, d), parseInt(d.dir, 10) || 1); break;
        // Web chat (phase 2): the live chat and terminal headers' new cases go in this block.
        // Text size: "Aa" opens its menu (a sheet on the phone); a row sets the size.
        case 'lh-font': e.stopPropagation(); if (d.tid) liveFontMenu(actionEl, d.tid); break;
        case 'lh-font-set': if (d.tid) liveFontSet(d.tid, parseInt(d.dir, 10) || 0); break;
        // Phase 3 (3.7, 3.8): the counts' lists, the chat's own "…" rows.
        case 'chat-agents': {
          e.stopPropagation();
          const view = chatViewOf(d.tid);
          if (!view || !view.openAgents) break;
          // From a header button, under it; from the "…", under the "…"; from the phone's sheet, a sheet of its own.
          const fromRow = !actionEl.classList.contains('shl-ph-ag');
          if (fromRow) { try { CrundiDS.closeSheet(false); CrundiDS.closeMenu(false); } catch { /* none open */ } }
          view.openAgents(d.kind === 'task' ? 'task' : 'agent', chatPopTrigger(d.tid, fromRow ? null : actionEl));
          break;
        }
        case 'chat-ctx': break;   // Context is a row of information (3.8)
        case 'chat-sched': {
          const view = chatViewOf(d.tid);
          if (!view || !view.openScheduled) break;
          const fold = chatHeadOf(d.tid) && chatHeadOf(d.tid).querySelector('.ds-ph__fold');
          setTimeout(() => view.openScheduled(fold && fold.offsetParent !== null && !isPhone() ? fold : null), 0);
          break;
        }
        case 'chat-enter': {
          const view = chatViewOf(d.tid);
          if (!view || !view.setEnterSends) break;
          view.setEnterSends(!view.enterSends());
          const on = view.enterSends();
          actionEl.setAttribute('aria-checked', on ? 'true' : 'false');
          break;
        }
        case 'chat-sid': { const lv = chatLive.get(d.tid); if (lv && lv.sid) copyText(lv.sid, 'Session id copied'); break; }
        case 'chat-icon': {
          const t = terminals.find((x) => x.id === d.tid);
          const fold = chatHeadOf(d.tid) && chatHeadOf(d.tid).querySelector('.ds-ph__fold');
          const iconOpts = { apiFetch, toast, kind: t && t.kind !== 'ui' ? 'terminal' : 'chat' };
          if (window.CrundiChatIcons && window.CrundiChatIcons.open) setTimeout(() => window.CrundiChatIcons.open(d.tid, fold && fold.offsetParent !== null ? fold : null, (t && t.icon) || null, iconOpts), 0);
          break;
        }
        case 'chat-stop': e.stopPropagation(); chatArm(actionEl, 'again to stop Claude', () => { try { CrundiDS.closeSheet(); CrundiDS.closeMenu(); } catch { /* fine */ } chatStop(d.tid); }); break;
        case 'chat-park': if (d.tid) chatPark(d.tid); break;
        // (end of the Web chat block)
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        // A menu, a question or the editor's own search took this Esc already.
        if (!e.defaultPrevented && window.CrundiFiles) CrundiFiles.closeTop();
      }
      // Ctrl S saves the file in front (in the text itself the editor has done it).
      if (e.key === 's' && (e.ctrlKey || e.metaKey) && !e.defaultPrevented && window.CrundiFiles && CrundiFiles.saveTop()) e.preventDefault();
    });

    // ─── Kanban (phase 7a, docs/build/redesign-7a.md 3.1) ───
    // The board, the list, Trash and History in the design system's parts (ds-sect, ds-card, ds-lrow, ds-check,
    // ds-mline, ds-seg, the shared menus, sheets and dialog); the Kanban's own layout is kan- in
    // src/design-system/kanban.css. Nothing here runs on a clock: it draws when the board changes or is used.
    const KANBAN_STATUS_LABELS = { backlog: 'Backlog', todo: 'To do', in_progress: 'In progress', done: 'Done' };
    const KAN_LAYOUT_KEY = 'crundi_kanban_layout', KAN_FOLD_KEY = 'crundi_kanban_fold';
    // Board or List, per device: the phone starts on the List, where columns side by side do not fit (O2).
    let kanLayout = (() => { try { const v = localStorage.getItem(KAN_LAYOUT_KEY); if (v === 'board' || v === 'list') return v; } catch { /* blocked */ } return isPhone() ? 'list' : 'board'; })();
    // Folded sections (the list's groups, the stacked board's columns, Trash's two), kept per device.
    const kanFold = (() => { try { return new Set(JSON.parse(localStorage.getItem(KAN_FOLD_KEY) || '[]')); } catch { return new Set(); } })();
    function kanFoldSave() { try { localStorage.setItem(KAN_FOLD_KEY, JSON.stringify([...kanFold])); } catch { /* blocked */ } }
    // Under 700 wide the columns stack as folding sections; a ResizeObserver says when the width crosses it
    // (no clock: it calls only on a resize).
    let kanStack = false, kanRO = null, kanLoadedFor = '';
    function kanWatchWidth(panel) {
      if (kanRO || typeof ResizeObserver !== 'function') return;
      kanRO = new ResizeObserver(() => {
        const w = panel.clientWidth;
        if (w > 0 && (w < 700) !== kanStack && kanbanBoard) renderKanban();
      });
      kanRO.observe(panel);
    }
    function kanLabel(st) { return KANBAN_STATUS_LABELS[st] || st; }
    function kanAgo(iso) {
      const t = new Date(iso).getTime();
      if (!t) return '';
      const s = Math.max(0, (Date.now() - t) / 1000);
      const n = (v, w) => v + ' ' + w + (v === 1 ? '' : 's') + ' ago';
      if (s < 60) return 'just now';
      if (s < 3600) return n(Math.floor(s / 60), 'minute');
      if (s < 86400) return n(Math.floor(s / 3600), 'hour');
      if (s < 2592000) return n(Math.floor(s / 86400), 'day');
      return 'on ' + CrundiDS.dateText(t, { clock: false });
    }
    function kanWhen(ts) {
      return CrundiDS.dateText(ts);
    }
    function kanTask(id) { return kanbanBoard ? (kanbanBoard.tasks || []).find(t => t.id === id) : null; }
    function kanTodos(t) { return (t.todos || []).filter(td => !td.deleted); }
    function kanStatuses() { return (kanbanBoard && kanbanBoard.statuses) || Object.keys(KANBAN_STATUS_LABELS); }

    async function loadKanban() {
      const panel = $('#kanban-panel');
      if (!panel) return;
      panel.classList.add('ds');
      kanWatchWidth(panel);
      if (!curBase()) {
        kanbanBoard = null; kanLoadedFor = '';
        panel.innerHTML = '<div class="kan-root"><p class="kan-state">Select a project to use its Kanban board</p></div>';
        return;
      }
      // Another project's board never shows under this one's name: the text alone while it loads (no spinner loop).
      if (kanLoadedFor !== curBase()) { kanbanBoard = null; panel.innerHTML = '<div class="kan-root"><p class="kan-state">Loading the board</p></div>'; }
      const want = curBase();
      try {
        const inc = kanbanView === 'trash' ? '&includeDeleted=1' : '';
        const res = await apiFetch('/api/kanban?project=' + encodeURIComponent(want) + inc);
        const data = await res.json();
        if (want !== curBase()) return;
        if (!data.ok) { kanShowError(data.error || 'the server did not say why'); return; }
        // Attachments are extra: a board whose media list fails still shows, without its counts.
        try { await loadKanbanMedia(); } catch (e) { /* drawn without attachment counts */ }
        if (want !== curBase()) return;
        kanbanBoard = data.board;
        kanLoadedFor = want;
        renderKanban();
      } catch (err) {
        if (want === curBase()) kanShowError(err.message);
      }
    }
    function kanShowError(why) {
      const panel = $('#kanban-panel');
      // A board already on screen stays where it is; the failure is said once.
      if (kanbanBoard && kanLoadedFor === curBase() && !panel.querySelector('.kan-state')) { toast('Could not refresh the board: ' + why, 'error'); return; }
      panel.innerHTML = '<div class="kan-root"><div class="kan-state kan-state--bad"></div></div>';
      panel.querySelector('.kan-state').appendChild(CrundiDS.notLoaded('the board', why, () => loadKanban()));
    }

    // Attached media for the current board, grouped by task id and todo id, so
    // cards can show their counts without a request per card.
    let kanbanMediaByTask = {}, kanbanMediaByTodo = {};
    async function loadKanbanMedia() {
      if (!curBase()) { kanbanMediaByTask = {}; kanbanMediaByTodo = {}; return; }
      const items = (await fetchMedia({ scope: 'project', kind: 'kanban' })) || [];
      // Built aside and swapped in whole: two loads in flight at once (an
      // upload reloads the board from two places) each filled the shared maps
      // after the other had cleared them, and every attachment showed twice.
      const byTask = {}, byTodo = {};
      for (const it of items) {
        // The viewer looks items up by id; without this a card's thumbnail
        // opened nothing unless a media browser had been shown first.
        _mediaCache.set(it.id, it);
        if (!it.link) continue;
        if (it.link.type === 'task') (byTask[it.link.taskId] = byTask[it.link.taskId] || []).push(it);
        else if (it.link.type === 'todo') (byTodo[it.link.todoId] = byTodo[it.link.todoId] || []).push(it);
      }
      kanbanMediaByTask = byTask; kanbanMediaByTodo = byTodo;
    }

    // ─── The toolbar ───
    // Add task, then Trash, History and Media, then Board | List at the right. It folds by its own width
    // (kanban.css, container kan-bar): under 480 the three are icon buttons with their counts, under 360 Board | List
    // is its two icons, under 300 Add task is its plus. Both forms are drawn; the container query shows one.
    function kanBarHtml(b, view) {
      const nTrash = (b.deletedTasks || []).length;
      const tool = (act, icon, label, on, n) =>
        '<button type="button" class="ds-btn ds-btn--sm ds-btn--ghost kan-bar__w" data-kact="' + act + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + ic(icon) + '<span>' + label + '</span>' + (n ? '<span class="ds-mono kan-bar__n">' + n + '</span>' : '') + '</button>'
        + '<button type="button" class="ds-ib ds-ib--count kan-bar__i" data-kact="' + act + '" aria-pressed="' + (on ? 'true' : 'false') + '" title="' + label + '" aria-label="' + label + (n ? ', ' + n : '') + '">' + ic(icon) + (n ? '<span class="ds-ib__n ds-mono">' + n + '</span>' : '') + '</button>';
      const segIt = (lay, icon, label) => {
        const on = view === lay;
        return '<button type="button" class="ds-seg__item kan-seg__it" role="radio" data-kact="layout" data-layout="' + lay + '" aria-checked="' + (on ? 'true' : 'false') + '" tabindex="' + (on || ((view === 'trash' || view === 'history') && lay === kanLayout) ? '0' : '-1') + '" title="' + label + '">'
          + ic(icon).replace('class="ic"', 'class="ic ds-seg__ic"') + '<span class="kan-seg__l">' + label + '</span></button>';
      };
      return '<div class="kan-bar" role="toolbar" aria-label="Kanban">'
        + '<button type="button" class="ds-btn ds-btn--sm ds-btn--primary kan-bar__add" data-kact="add-task" aria-label="Add task">' + ic('plus') + '<span class="kan-bar__l">Add task</span></button>'
        + tool('view-trash', 'trash', 'Trash', view === 'trash', nTrash)
        + tool('view-history', 'history', 'History', view === 'history', 0)
        + tool('media', 'image', 'Media', false, 0)
        + '<div class="ds-seg kan-seg" role="radiogroup" aria-label="Board or list" data-ds-roving>' + segIt('board', 'kanban', 'Board') + segIt('list', 'list', 'List') + '</div>'
        + '</div>';
    }

    function renderKanban() {
      const panel = $('#kanban-panel');
      const b = kanbanBoard;
      if (!panel || !b) return;
      const w = panel.clientWidth;
      if (w > 0) kanStack = w < 700;
      const view = kanbanView === 'trash' || kanbanView === 'history' ? kanbanView : kanLayout;
      let h = '<div class="kan-root kan-root--' + view + (kanStack ? ' kan-root--stack' : '') + '">' + kanBarHtml(b, view);
      if (view === 'history') h += renderKanbanHistory();
      else if (view === 'trash') h += renderKanbanTrash();
      else if (view === 'list') h += renderKanbanList();
      else h += renderKanbanBoard();
      h += '</div>';
      // A refresh while typing a new subtask or task must not take the caret away.
      const ae = document.activeElement;
      const typing = !!(ae && ae.matches && ae.matches('#kanban-panel [data-ktodo-input]'));
      const typingTask = !!(ae && ae.matches && ae.matches('#kanban-panel [data-ktask-input]'));
      // Every change draws the board again, and replacing the HTML resets every scroller in it to the top:
      // where each one was is put back.
      const keep = [];
      const mark = (el, key) => { if (el) keep.push([key, el.scrollTop, el.scrollLeft]); };
      mark(panel, 'panel');
      panel.querySelectorAll('[data-kscroll]').forEach(el => mark(el, el.dataset.kscroll));
      // A menu or the attachments' popover open on a card follows the card into the new drawing (the phone's sheets
      // are not tied to a button and stay as they are).
      const reopen = kanDetach();
      panel.innerHTML = h;
      const sameView = panel.dataset.kview === view;
      panel.dataset.kview = view;
      if (sameView) {
        for (const [key, top, left] of keep) {
          const el = key === 'panel' ? panel : panel.querySelector('[data-kscroll="' + key + '"]');
          if (el) { el.scrollTop = top; el.scrollLeft = left; }
        }
      }
      if (view === 'board' || view === 'list') attachKanbanDrag();
      if (typing) focusKanbanAdd();
      if (typingTask) focusKanbanTaskAdd();
      if (reopen) reopen();
    }

    // ─── Board ───
    function kanColHead(key, label, n, cls) {
      // Stacked (under 700) a column folds; side by side its head is a plain section head.
      if (!kanStack) return '<div class="ds-sect kan-col__h' + (cls ? ' ' + cls : '') + '"><span class="ds-sect__tg"><span class="ds-sect__t">' + escHtml(label) + '</span><span class="ds-sect__n">' + n + '</span></span></div>';
      const open = !kanFold.has(key);
      return '<div class="ds-sect kan-col__h' + (cls ? ' ' + cls : '') + '"><button type="button" class="ds-sect__tg" data-kfold="' + escHtml(key) + '" aria-expanded="' + (open ? 'true' : 'false') + '">'
        + ic('chevron-down').replace('class="ic"', 'class="ic ds-sect__chev"') + '<span class="ds-sect__t">' + escHtml(label) + '</span><span class="ds-sect__n">' + n + '</span></button></div>';
    }
    function renderKanbanBoard() {
      const b = kanbanBoard;
      // Trash's load carries the deleted cards too: never on the board.
      const tasks = b.tasks.filter(t => !t.deleted);
      let h = '<div class="kan-board" data-kscroll="board">';
      const col = (st, key, label, tasks, cls, drop) => {
        const folded = kanStack && kanFold.has(key);
        return '<section class="kan-col' + (folded ? ' is-folded' : '') + '" data-kcol="' + escHtml(drop) + '">'
          + kanColHead(key, label, tasks.length, cls)
          + '<div class="kan-col__body" data-status="' + escHtml(drop) + '" data-kscroll="col:' + escHtml(key) + '"' + (folded ? ' hidden' : '') + '>'
          + tasks.map(renderKanbanCard).join('')
          + (st ? renderKanbanAddTask(st) : '')
          + '</div></section>';
      };
      for (const st of b.statuses) h += col(st, 'col:' + st, kanLabel(st), tasks.filter(t => t.status === st), '', st);
      // A card whose status the board does not know: shown under "Other" (its head --warn); dropped there it goes to
      // the first column, as before.
      const orphans = tasks.filter(t => !b.statuses.includes(t.status));
      if (orphans.length) h += col('', 'col:other', 'Other', orphans, 'kan-col__h--other', b.statuses[0] || 'backlog');
      return h + '</div>';
    }

    // The dashed "Add task" at a column's foot, and the blank card it opens: Enter adds and stays open for the next
    // one, Esc closes it, leaving it saves what was typed, and the draft lives through a redraw. It sits outside
    // .kan-card, so it is never dragged or counted as a place to drop.
    let kanbanAddingTask = null;        // column status with an open blank card
    let kanbanTaskDraft = '';
    function renderKanbanAddTask(st) {
      if (kanbanAddingTask === st) {
        return '<div class="ds-card kan-new"><input type="text" class="kan-new__in" data-ktask-input="' + escHtml(st) + '" placeholder="Task title, Enter to add" aria-label="New task in ' + escHtml(kanLabel(st)) + '" value="' + escHtml(kanbanTaskDraft) + '" autocomplete="off"></div>';
      }
      return '<button type="button" class="kan-slot" data-kact="add-task-inline" data-status="' + escHtml(st) + '">' + ic('plus') + '<span>Add task</span></button>';
    }
    function focusKanbanTaskAdd() {
      if (!kanbanAddingTask) return;
      const inp = document.querySelector('#kanban-panel [data-ktask-input="' + kanbanAddingTask + '"]');
      if (inp) { inp.focus({ preventScroll: false }); inp.setSelectionRange(inp.value.length, inp.value.length); }
    }
    async function saveKanbanTaskAdd(st, keepOpen) {
      const title = kanbanTaskDraft.trim();
      kanbanTaskDraft = '';
      if (!keepOpen) kanbanAddingTask = null;
      if (title) await kanbanPost({ action: 'addTask', title, status: st });
      await loadKanban();
      if (keepOpen) {
        focusKanbanTaskAdd();
        const inp = document.querySelector('#kanban-panel [data-ktask-input="' + st + '"]');
        if (inp) inp.scrollIntoView({ block: 'nearest' });
      }
    }

    let kanbanAdding = null;            // task id with an open "new subtask" row
    let kanbanAddDraft = '';            // what is typed in it

    // The run a card's move started (O3, capability kanban-card-run): its dot, "Factory r7" and its line. The dot is
    // still: green running, --warn waiting on you, --t3 over, --bad failed.
    function kanRunDot(run) {
      const tone = run.tone || '';
      return tone === 'warn' ? 'ds-dot--warn' : tone === 'bad' ? 'ds-dot--bad' : tone === 'over' ? 'ds-dot--idle' : 'ds-dot--ok';
    }
    const KAN_RUN_WORD = { starting: 'starting', running: 'running', waiting: 'waiting on you', paused: 'paused', crashed: 'crashed', failed: 'failed', finishing: 'your decision', finished: 'finished', stopped: 'stopped' };
    function kanRunHtml(run) {
      const inner = '<span class="ds-dot ' + kanRunDot(run) + '" aria-hidden="true"></span><span class="kan-run__f">Factory <span class="ds-mono">' + escHtml(run.short || run.id) + '</span></span>'
        + (run.line ? '<span class="kan-run__l' + (run.tone === 'warn' ? ' kan-run__l--warn' : run.tone === 'bad' ? ' kan-run__l--bad' : '') + '">' + escHtml(run.line) + '</span>' : '');
      if (userRole === 'collaborator') return '<span class="kan-run"' + (run.line ? ' title="' + escHtml(run.line) + '"' : '') + '>' + inner + '</span>';
      return '<button type="button" class="kan-run" data-krun="' + escHtml(run.id) + '" title="Open the run' + (run.line ? ': ' + escHtml(run.line) : '') + '">' + inner + '</button>';
    }

    function renderKanbanCard(t) {
      const todos = kanTodos(t);
      const done = todos.filter(td => td.done).length;
      const adding = kanbanAdding === t.id;
      const compact = !todos.length && !adding;
      const nMedia = (kanbanMediaByTask[t.id] || []).length;
      const mmCount = (t.mindmapNodes || []).length;
      const more = '<button type="button" class="ds-ib ds-ib--row kan-card__more" data-kmenu="' + t.id + '" aria-haspopup="menu" aria-expanded="false" title="Task actions" aria-label="Task actions">' + ic('more') + '</button>';
      let h = '<article class="ds-card kan-card' + (compact ? ' kan-card--compact' : '') + '" data-task="' + t.id + '" data-ktask="' + t.id + '" aria-label="' + escHtml(t.title) + '">';
      h += '<div class="kan-card__top"><h4 class="ds-card__title kan-card__t">' + escHtml(t.title) + '</h4>' + (compact ? more : '') + '</div>';
      if (t.description) h += '<p class="ds-card__body kan-card__body">' + escHtml(t.description) + '</p>';
      if (todos.length || adding) {
        h += '<div class="kan-subs">';
        for (const td of todos) {
          const tdm = (kanbanMediaByTodo[td.id] || []).length;
          const ref = t.id + '|' + td.id;
          h += '<div class="kan-sub" data-drag-ref="' + td.id + '" data-drag-kind="kanban-subtask" title="Drag onto a chat or terminal to insert this subtask id">'
            + '<label class="ds-check kan-sub__ck"><input class="ds-check__input" type="checkbox" data-ktodo-toggle="' + ref + '"' + (td.done ? ' checked' : '') + ' aria-label="Done: ' + escHtml(td.text) + '"><span class="ds-check__box" aria-hidden="true">' + ic('check') + '</span></label>'
            + '<span class="kan-sub__t' + (td.done ? ' is-done' : '') + '">' + escHtml(td.text) + '</span>'
            + (tdm ? '<button type="button" class="kan-meta__b kan-sub__clip" data-kmedia-todo="' + ref + '" title="Subtask media" aria-label="Subtask media, ' + tdm + '">' + ic('paperclip') + '<span class="ds-mono">' + tdm + '</span></button>' : '')
            + '<button type="button" class="ds-ib ds-ib--row kan-sub__more" data-ktodo-menu="' + ref + '" aria-haspopup="menu" aria-expanded="false" title="Subtask actions" aria-label="Subtask actions">' + ic('more') + '</button>'
            + '</div>';
        }
        if (adding) {
          h += '<div class="kan-sub kan-sub--new"><span class="kan-sub__ghost" aria-hidden="true"></span>'
            + '<input type="text" class="kan-sub__in" data-ktodo-input="' + t.id + '" placeholder="New subtask, Enter to add" aria-label="New subtask" value="' + escHtml(kanbanAddDraft) + '" autocomplete="off">'
            + '</div>';
        }
        h += '</div>';
      }
      let meta = '';
      if (todos.length) {
        const pct = Math.round(done / todos.length * 100);
        meta += '<span class="ds-card__stat" title="Subtasks done">' + ic('check') + '<span class="ds-mono">' + done + '/' + todos.length + '</span></span>'
          + '<span class="ds-mline kan-mline' + (done === todos.length ? ' ds-mline--ok' : '') + '" role="img" aria-label="' + done + ' of ' + todos.length + ' done"><span class="ds-mline__fill" style="width:' + pct + '%"></span></span>';
      }
      if (nMedia) meta += '<button type="button" class="kan-meta__b" data-kclip="' + t.id + '" aria-haspopup="dialog" aria-expanded="false" title="Attachments" aria-label="Attachments, ' + nMedia + '">' + ic('paperclip') + '<span class="ds-mono">' + nMedia + '</span></button>';
      if (mmCount) meta += '<button type="button" class="kan-meta__b" data-kact="goto-mindmap" title="Linked ideas in the Mind map" aria-label="Linked ideas in the Mind map, ' + mmCount + '">' + ic('network') + '<span class="ds-mono">' + mmCount + '</span></button>';
      if (t.run && t.run.id) meta += kanRunHtml(t.run);
      // The progress line takes the room between; without one a spacer puts "…" or "+ Subtask" at the end.
      if (!todos.length) meta += '<span class="kan-meta__sp"></span>';
      if (compact) meta += '<button type="button" class="ds-btn ds-btn--sm ds-btn--ghost kan-card__addsub" data-kact="add-subtask" data-task="' + t.id + '">' + ic('plus') + '<span>Subtask</span></button>';
      else meta += more;
      h += '<div class="ds-card__meta kan-meta">' + meta + '</div>';
      return h + '</article>';
    }

    // ─── List (O2) ───
    // One section per column (folding), a two-line row per card: tap opens Edit, "…" the card's menu, and rows drag
    // to reorder or move between groups.
    function kanListSub(t) {
      const todos = kanTodos(t);
      const bits = [];
      if (todos.length) bits.push('Subtasks ' + todos.filter(td => td.done).length + '/' + todos.length);
      const n = (kanbanMediaByTask[t.id] || []).length;
      if (n) bits.push(n + ' attachment' + (n === 1 ? '' : 's'));
      if (t.run && t.run.id) bits.push('Factory ' + (t.run.short || t.run.id) + ' ' + (KAN_RUN_WORD[t.run.status] || t.run.status || ''));
      if (!bits.length && t.description) bits.push(t.description.split(String.fromCharCode(10))[0]);
      return bits.join(' · ');
    }
    function renderKanbanList() {
      const b = kanbanBoard;
      const tasks = b.tasks.filter(t => !t.deleted);
      let h = '<div class="kan-list" data-kscroll="list">';
      const grp = (key, label, tasks, drop, cls) => {
        const open = !kanFold.has(key);
        let g = '<section class="kan-grp" data-kcol="' + escHtml(drop) + '">'
          + '<div class="ds-sect kan-grp__h' + (cls ? ' ' + cls : '') + '"><button type="button" class="ds-sect__tg" data-kfold="' + escHtml(key) + '" aria-expanded="' + (open ? 'true' : 'false') + '">'
          + ic('chevron-down').replace('class="ic"', 'class="ic ds-sect__chev"') + '<span class="ds-sect__t">' + escHtml(label) + '</span><span class="ds-sect__n">' + tasks.length + '</span></button></div>'
          + '<div class="kan-grp__body" data-status="' + escHtml(drop) + '"' + (open ? '' : ' hidden') + '>';
        for (const t of tasks) {
          const sub = kanListSub(t);
          g += '<div class="kan-li" data-task="' + t.id + '" data-ktask="' + t.id + '">'
            // A row that drags is no button (a button never starts a drag): Enter and Space open it as a click does.
            + '<div class="ds-lrow kan-li__row" role="button" tabindex="0" data-kedit="' + t.id + '">'
            + '<span class="ds-lrow__lead">' + ic('kanban') + '</span><span class="ds-lrow__name">' + escHtml(t.title) + '</span>'
            + '<span class="ds-lrow__sub' + (t.run && t.run.tone === 'warn' ? ' ds-lrow__sub--warn' : t.run && t.run.tone === 'bad' ? ' ds-lrow__sub--bad' : '') + '">' + escHtml(sub) + '</span></div>'
            + '<button type="button" class="ds-ib ds-ib--row kan-li__more" data-kmenu="' + t.id + '" aria-haspopup="menu" aria-expanded="false" title="Task actions" aria-label="Task actions">' + ic('more') + '</button>'
            + '</div>';
        }
        if (!tasks.length) g += '<p class="kan-empty">No cards</p>';
        return g + '</div></section>';
      };
      for (const st of b.statuses) h += grp('col:' + st, kanLabel(st), tasks.filter(t => t.status === st), st, '');
      const orphans = tasks.filter(t => !b.statuses.includes(t.status));
      if (orphans.length) h += grp('col:other', 'Other', orphans, b.statuses[0] || 'backlog', 'kan-col__h--other');
      return h + '</div>';
    }

    // ─── Trash and History ───
    function renderKanbanTrash() {
      const b = kanbanBoard;
      // Deleted subtasks live inside (possibly not deleted) tasks.
      const deletedTodos = [];
      // With the deleted ones asked for, a deleted task is in both lists: each once.
      const seen = new Set();
      for (const t of b.tasks.concat(b.deletedTasks || [])) {
        if (seen.has(t.id)) continue;
        seen.add(t.id);
        for (const td of (t.todos || [])) if (td.deleted) deletedTodos.push({ task: t, todo: td });
      }
      const sect = (key, label, n, body) => {
        const open = !kanFold.has(key);
        return '<section class="kan-tsec"><div class="ds-sect"><button type="button" class="ds-sect__tg" data-kfold="' + key + '" aria-expanded="' + (open ? 'true' : 'false') + '">'
          + ic('chevron-down').replace('class="ic"', 'class="ic ds-sect__chev"') + '<span class="ds-sect__t">' + label + '</span><span class="ds-sect__n">' + n + '</span></button></div>'
          + '<div class="kan-tsec__body"' + (open ? '' : ' hidden') + '>' + body + '</div></section>';
      };
      const row = (name, sub, act, data) => '<div class="kan-li"><div class="ds-lrow ds-lrow--quiet kan-li__row"><span class="ds-lrow__lead">' + ic('trash') + '</span><span class="ds-lrow__name">' + escHtml(name) + '</span><span class="ds-lrow__sub">' + escHtml(sub) + '</span></div>'
        + '<button type="button" class="ds-btn ds-btn--sm kan-li__act" data-kact="' + act + '"' + data + '>Restore</button></div>';
      let tasks = '';
      for (const t of (b.deletedTasks || [])) tasks += row(t.title, kanLabel(t.status) + ' · deleted ' + kanAgo(t.deletedAt), 'restore-task', ' data-task="' + t.id + '"');
      if (!(b.deletedTasks || []).length) tasks = '<p class="kan-empty">No deleted tasks</p>';
      let subs = '';
      for (const { task, todo } of deletedTodos) subs += row(todo.text, 'in ' + task.title + (todo.deletedAt ? ' · deleted ' + kanAgo(todo.deletedAt) : ''), 'restore-todo', ' data-task="' + task.id + '" data-todo="' + todo.id + '"');
      if (!deletedTodos.length) subs = '<p class="kan-empty">No deleted subtasks</p>';
      return '<div class="kan-page" data-kscroll="trash">' + sect('trash:tasks', 'Deleted tasks', (b.deletedTasks || []).length, tasks) + sect('trash:subs', 'Deleted subtasks', deletedTodos.length, subs) + '</div>';
    }

    function renderKanbanHistory() {
      const hist = (kanbanBoard.history || []).slice().reverse();
      let h = '<div class="kan-page" data-kscroll="history">';
      if (!hist.length) h += '<p class="kan-empty">No history yet</p>';
      for (const e of hist) h += '<div class="kan-hist"><span class="ds-mono kan-hist__t">' + escHtml(kanWhen(e.ts)) + '</span><span class="kan-hist__m">' + escHtml(e.message) + '</span></div>';
      return h + '</div>';
    }

    async function kanbanPost(payload) {
      payload.project = curBase();
      try {
        const res = await apiFetch('/api/kanban', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        const d = await res.json();
        if (!d.ok) toast(d.error || 'That did not go through', 'error');
        return d;
      } catch (err) { toast('That did not go through: ' + err.message, 'error'); return { ok: false }; }
    }

    // ─── Menus (ds-menu on the desktop, a sheet on the phone) ───
    // rows: { icon, title, danger, tick (a radio's state), sub: () => ({ title, rows }), run } | { sep: true }. A row with
    // sub opens its rows beside the menu (the parent stays); on the phone the sheet drills in, with a way back.
    let kanRowsEl = null, kanSubEl = null, kanRowsKey = null;
    function kanCloseRows(quiet) {
      const m = kanSubEl || kanRowsEl;
      if (m && !m.hidden) { if (m.classList.contains('ds-sheet')) CrundiDS.closeSheet(); else if (quiet) { m.hidden = true; m.classList.remove('is-open'); } else CrundiDS.closeMenu(); }
      [kanRowsEl, kanSubEl].forEach(g => { if (g) setTimeout(() => { if (g.hidden) g.remove(); }, 400); });
      kanRowsEl = null; kanSubEl = null; kanRowsKey = null;
    }
    function kanOpenRows(trigger, o) {
      const sheet = !!(o.sheet || isPhone());
      const asSub = !!o.sub && !sheet && !!trigger && !!trigger.closest && !!trigger.closest('.ds-menu.is-open');
      if (asSub) { if (kanSubEl) { kanSubEl.remove(); kanSubEl = null; } }
      else {
        if (kanSubEl) { kanSubEl.remove(); kanSubEl = null; }
        if (kanRowsEl) { const old = kanRowsEl; kanRowsEl = null; if (old.classList.contains('ds-sheet') && sheet) setTimeout(() => { if (old.hidden) old.remove(); }, 400); else old.remove(); }
      }
      const m = document.createElement('div');
      m.className = sheet ? 'ds ds-sheet kan-rows' : 'ds ds-menu kan-rows';
      m.hidden = true;
      m.setAttribute('role', sheet ? 'dialog' : 'menu');
      if (sheet) m.setAttribute('aria-modal', 'true');
      m.setAttribute('aria-label', o.title || '');
      let h = sheet ? '<div class="ds-sheet__grab"></div>' + (o.title ? '<div class="ds-sheet__title">' + escHtml(o.title) + '</div>' : '')
        : (o.title ? '<div class="ds-menu__title">' + escHtml(o.title) + '</div>' : '');
      if (sheet && o.back) h += '<button type="button" class="ds-sheet__row" data-back="1">' + ic('chevron-left') + '<span class="ds-sheet__body">' + escHtml(o.backTitle || 'Back') + '</span></button><div class="ds-sheet__sep" role="separator"></div>';
      (o.rows || []).forEach((r, i) => {
        if (r.sep) { h += '<div class="' + (sheet ? 'ds-sheet__sep' : 'ds-menu__sep') + '" role="separator"></div>'; return; }
        const picked = r.tick !== undefined;
        const state = picked ? ' aria-checked="' + (r.tick ? 'true' : 'false') + '"' : '';
        const tick = picked ? ic('check').replace('class="ic"', 'class="ic ' + (sheet ? 'ds-sheet__tick' : 'ds-mi__tick') + '"') : '';
        const go = r.sub ? '<span class="' + (sheet ? 'ds-sheet__value' : 'ds-mi__value') + '">' + ic('chevron-right') + '</span>' : '';
        if (sheet) {
          h += '<button type="button" class="ds-sheet__row' + (r.danger ? ' ds-sheet__row--danger' : '') + '" role="' + (picked ? 'menuitemradio' : 'menuitem') + '"' + state + ' data-i="' + i + '">'
            + (r.icon ? ic(r.icon) : '') + '<span class="ds-sheet__body">' + escHtml(r.title) + '</span>' + tick + go + '</button>';
        } else {
          h += '<button type="button" class="ds-mi' + (r.danger ? ' ds-mi--danger' : '') + '" role="' + (picked ? 'menuitemradio' : 'menuitem') + '"' + state + (r.sub ? ' aria-haspopup="menu" aria-expanded="false"' : '') + ' data-i="' + i + '">'
            + (picked ? tick : (r.icon ? ic(r.icon) : '')) + '<span class="ds-mi__body"><span class="ds-mi__title">' + escHtml(r.title) + '</span></span>' + go + '</button>';
        }
      });
      m.innerHTML = h;
      m.addEventListener('click', (e) => {
        if (e.target.closest('[data-back]')) { if (o.back) o.back(); return; }
        const b = e.target.closest('[data-i]');
        if (!b) return;
        const r = o.rows[Number(b.getAttribute('data-i'))];
        if (r && r.sub) {
          const s2 = r.sub(); if (!s2) return;
          if (sheet) kanOpenRows(trigger, Object.assign({}, s2, { key: o.key, back: () => kanOpenRows(trigger, o) }));
          else kanOpenRows(b, Object.assign({}, s2, { sub: true }));
          return;
        }
        kanCloseRows();
        if (r && r.run) { try { r.run(); } catch (x) { /* the row's own problem */ } }
      });
      document.body.appendChild(m);
      if (asSub) kanSubEl = m; else { kanRowsEl = m; kanRowsKey = o.key || null; }
      if (sheet) CrundiDS.openSheet(m);
      else CrundiDS.openMenu(trigger, m, asSub ? { sub: true } : { align: 'end' });
    }
    // The card's menu: Add subtask, Attach media, Brainstorm in the Mind map, Edit, Move to (the current column
    // ticked), then Delete, which goes to Trash with no question, as before.
    function kanCardRows(taskId) {
      const t = kanTask(taskId);
      if (!t) return null;
      const cols = () => ({ title: 'Move to', rows: kanStatuses().map(st => ({ title: kanLabel(st), tick: t.status === st, run: () => kanMove(taskId, st) })) });
      return { title: t.title, key: 'card:' + taskId, rows: [
        { icon: 'plus', title: 'Add subtask', run: () => kanStartSubtask(taskId) },
        { icon: 'paperclip', title: 'Attach media', run: () => kanTaskMedia(taskId) },
        { icon: 'mindmap', title: 'Brainstorm in the Mind map', run: () => kanBrainstorm(taskId) },
        { icon: 'pencil', title: 'Edit', run: () => kanOpenEdit(taskId) },
        { icon: 'move', title: 'Move to', sub: cols },
        { sep: true },
        { icon: 'trash', title: 'Delete', danger: true, run: async () => { await kanbanPost({ action: 'deleteTask', taskId }); loadKanban(); } },
      ] };
    }
    function kanTodoRows(taskId, todoId) {
      const t = kanTask(taskId);
      const td = t && (t.todos || []).find(x => x.id === todoId);
      if (!td) return null;
      return { title: td.text, key: 'todo:' + taskId + '|' + todoId, rows: [
        { icon: 'check', title: td.done ? 'Mark not done' : 'Mark done', run: async () => { await kanbanPost({ action: 'updateTodo', taskId, todoId, done: !td.done }); loadKanban(); } },
        { icon: 'paperclip', title: 'Attach media', run: () => openMediaModal('Subtask media', { scope: 'project', kind: 'all', linkFilter: { type: 'todo', taskId, todoId }, uploadLink: { type: 'todo', taskId, todoId }, uploadProject: curBase() }) },
        { icon: 'pencil', title: 'Rename', run: () => kanRenameTodo(taskId, todoId) },
        { sep: true },
        { icon: 'trash', title: 'Delete', danger: true, run: async () => { await kanbanPost({ action: 'deleteTodo', taskId, todoId }); loadKanban(); } },
      ] };
    }
    // The attachments of a card: thumbnails (56 square) that open the viewer, then "+" to attach more. A popover on
    // the desktop, a sheet on the phone.
    let kanClipEl = null;
    let kanbanClipOpen = null;          // task id whose attachments are open
    function openClipPop(btn, keep) {
      const taskId = btn.dataset.kclip;
      if (!keep && kanClipEl && !kanClipEl.hidden && kanbanClipOpen === taskId) { CrundiDS.closePop(); return; }
      const items = kanbanMediaByTask[taskId] || [];
      if (kanClipEl) kanClipEl.remove();
      const pop = document.createElement('div');
      pop.className = 'ds ds-pop kan-clip';
      pop.hidden = true;
      pop.setAttribute('role', 'dialog');
      pop.setAttribute('aria-label', 'Attachments');
      pop.innerHTML = '<div class="ds-pop__title">Attachments</div><div class="kan-clip__grid">'
        + items.map(it => '<button type="button" class="kan-thumb" data-media-open="' + it.id + '" title="' + escHtml(it.originalName) + '" aria-label="Open ' + escHtml(it.originalName) + '">'
          + (it.kind === 'image' ? '<img loading="lazy" alt="" src="' + mediaRawUrl(it.id) + '">' : ic(MEDIA_KIND_ICON[it.kind] || 'file')) + '</button>').join('')
        + '<button type="button" class="kan-thumb kan-thumb--add" data-kclip-add="' + taskId + '" title="Attach" aria-label="Attach">' + ic('plus') + '</button></div>';
      pop.addEventListener('click', (e) => {
        const add = e.target.closest('[data-kclip-add]');
        if (add) { CrundiDS.closePop(); kanTaskMedia(add.dataset.kclipAdd); return; }
        if (e.target.closest('[data-media-open]')) setTimeout(() => CrundiDS.closePop(), 0);
      });
      document.body.appendChild(pop);
      kanClipEl = pop;
      kanbanClipOpen = taskId;
      const mo = new MutationObserver(() => { if (pop.hidden) { mo.disconnect(); if (kanbanClipOpen === taskId && kanClipEl === pop) kanbanClipOpen = null; } });
      mo.observe(pop, { attributes: true, attributeFilter: ['hidden'] });
      CrundiDS.openPop(btn, pop, { align: 'end', sheet: isPhone() });
    }
    // Before the board is drawn again: a menu or popover open on a card is closed quietly and opened again on the
    // card's new button once it is there (a sheet is left as it is).
    function kanDetach() {
      let again = null;
      const clip = kanbanClipOpen;
      if (clip && kanClipEl && !kanClipEl.hidden && !kanClipEl.classList.contains('ds-pop--sheet')) {
        CrundiDS.closePop();
        again = () => { const b = document.querySelector('#kanban-panel [data-kclip="' + clip + '"]'); if (b) openClipPop(b, true); };
      }
      const key = kanRowsKey;
      if (key && kanRowsEl && !kanRowsEl.hidden && !kanRowsEl.classList.contains('ds-sheet')) {
        kanCloseRows(true);
        CrundiDS.closeMenu();
        const prev = again;
        again = () => {
          if (prev) prev();
          if (key.indexOf('card:') === 0) { const id = key.slice(5); const b = document.querySelector('#kanban-panel [data-kmenu="' + id + '"]'); const o = kanCardRows(id); if (b && o) kanOpenRows(b, o); }
          else { const ref = key.slice(5); const b = document.querySelector('#kanban-panel [data-ktodo-menu="' + ref + '"]'); const p = ref.split('|'); const o = kanTodoRows(p[0], p[1]); if (b && o) kanOpenRows(b, o); }
        };
      }
      return again;
    }

    async function kanOpenEdit(taskId) {
      const task = kanTask(taskId);
      if (!task) return;
      const sts = kanStatuses();
      const opts = sts.map(st => [st, kanLabel(st)]);
      if (!sts.includes(task.status)) opts.unshift([task.status, 'Other (' + task.status + ')']);
      const r = await CrundiDS.form({ title: 'Edit task', okLabel: 'Save', required: 'title', fields: [
        { name: 'title', label: 'Title', kind: 'text', value: task.title },
        { name: 'status', label: 'Column', kind: 'select', value: task.status, options: opts },
        { name: 'description', label: 'Description', kind: 'area', value: task.description || '' },
      ] });
      if (!r) return;
      await kanbanPost({ action: 'updateTask', taskId, title: r.title.trim(), description: r.description });
      if (r.status && r.status !== task.status) await kanbanPost({ action: 'moveTask', taskId, status: r.status });
      loadKanban();
    }
    async function kanAddTask() {
      // Which column it lands in; the last one picked is remembered.
      const sts = kanStatuses();
      let last = null;
      try { last = localStorage.getItem('crundi_kanban_add_status'); } catch { /* blocked */ }
      if (!sts.includes(last)) last = sts[0];
      const r = await CrundiDS.form({ title: 'Add task', okLabel: 'Add task', required: 'title', fields: [
        { name: 'title', label: 'Title', kind: 'text', value: '' },
        { name: 'status', label: 'Column', kind: 'select', value: last, options: sts.map(st => [st, kanLabel(st)]) },
        { name: 'description', label: 'Description', kind: 'area', value: '' },
      ] });
      if (!r) return;
      try { localStorage.setItem('crundi_kanban_add_status', r.status); } catch { /* blocked */ }
      await kanbanPost({ action: 'addTask', title: r.title.trim(), status: r.status, description: r.description || undefined });
      loadKanban();
    }
    async function kanRenameTodo(taskId, todoId) {
      const task = kanTask(taskId);
      const td = task && (task.todos || []).find(x => x.id === todoId);
      if (!td) return;
      const r = await CrundiDS.form({ title: 'Rename subtask', okLabel: 'Save', required: 'text', fields: [{ name: 'text', label: 'Subtask', kind: 'text', value: td.text }] });
      if (r && r.text.trim()) { await kanbanPost({ action: 'updateTodo', taskId, todoId, text: r.text.trim() }); loadKanban(); }
    }
    async function kanMove(taskId, status, index) {
      const t = kanTask(taskId);
      if (!t || (t.status === status && index === undefined)) return;
      await kanbanPost(index === undefined ? { action: 'moveTask', taskId, status } : { action: 'moveTask', taskId, status, index });
      loadKanban();
    }
    function kanTaskMedia(taskId) {
      openMediaModal('Task media', { scope: 'project', kind: 'all', linkFilter: { type: 'task', taskId }, uploadLink: { type: 'task', taskId }, uploadProject: curBase() });
    }
    async function kanStartSubtask(taskId) {
      // Another card's open row keeps what was typed in it.
      if (kanbanAdding && kanbanAdding !== taskId && kanbanAddDraft.trim()) {
        const prev = kanbanAdding, text = kanbanAddDraft.trim();
        kanbanAdding = taskId; kanbanAddDraft = '';
        await kanbanPost({ action: 'addTodo', taskId: prev, text });
        await loadKanban();
      } else { kanbanAdding = taskId; kanbanAddDraft = ''; }
      // In the List a card has no subtask rows: the subtask is added on the board, for this visit only (the List stays
      // the saved layout), and the switch is said rather than done silently.
      if (kanLayout === 'list' && kanbanView === 'board') { kanLayout = 'board'; toast('Showing the board to add a subtask'); }
      renderKanban(); focusKanbanAdd();
    }
    async function kanBrainstorm(taskId) {
      const task = kanTask(taskId);
      if (!task) return;
      const r = await mindmapPost({ action: 'addNode', text: task.title, project: curBase(), taskId });
      if (r.ok && r.node) {
        // The task's subtasks come over as child ideas.
        const todos = kanTodos(task);
        for (const td of todos) await mindmapPost({ action: 'addNode', text: td.text, parentId: r.node.id, project: curBase(), taskId, todoId: td.id });
        toast('Added to the Mind map' + (todos.length ? ' with ' + todos.length + ' subtask' + (todos.length === 1 ? '' : 's') : ''), 'success');
        switchTab('mindmap');
      }
    }
    // Open the inline "new subtask" row on a card and put the caret in it.
    function focusKanbanAdd() {
      if (!kanbanAdding) return;
      const inp = document.querySelector('#kanban-panel [data-ktodo-input="' + kanbanAdding + '"]');
      if (inp) { inp.focus({ preventScroll: false }); inp.setSelectionRange(inp.value.length, inp.value.length); }
    }
    async function saveKanbanAdd(taskId, keepOpen) {
      const text = kanbanAddDraft.trim();
      kanbanAddDraft = '';
      if (!keepOpen) kanbanAdding = null;
      if (text) await kanbanPost({ action: 'addTodo', taskId, text });
      await loadKanban();
      if (keepOpen) focusKanbanAdd();
    }

    // ─── Auto-scroll the workbench while dragging near its edges ───
    // Lets a drag reach panels that are currently off-screen. Targets only the
    // workbench scrollers: #term-grid (desktop horizontal / mobile column) and
    // the mobile snap rows (.mosaic-split.row). Snap rows jump exactly one screen
    // then sit out a 1s cooldown so the scroll-snap can settle before the next jump.
    const WB_EDGE = 60;        // px hot-zone from each edge
    const WB_SPEED = 22;       // px/frame max continuous scroll
    const WB_SNAP_COOLDOWN = 1000; // ms between one-screen snap jumps
    let _wbScrollRAF = null, _wbSnapUntil = 0;
    const _wbPtr = { x: 0, y: 0, active: false };
    function wbDragScroller(x, y) {
      let el = document.elementFromPoint(x, y);
      while (el && el !== document.body) {
        if (el.id === 'term-grid' || (el.classList && el.classList.contains('mosaic-split'))) {
          const cs = getComputedStyle(el);
          const canX = el.scrollWidth > el.clientWidth + 2 && /(auto|scroll)/.test(cs.overflowX);
          const canY = el.scrollHeight > el.clientHeight + 2 && /(auto|scroll)/.test(cs.overflowY);
          if (canX || canY) return { el, canX, canY, snap: !!cs.scrollSnapType && cs.scrollSnapType !== 'none' };
        }
        el = el.parentElement;
      }
      return null;
    }
    function wbScrollTick() {
      _wbScrollRAF = _wbPtr.active ? requestAnimationFrame(wbScrollTick) : null;
      if (!_wbPtr.active) return;
      // Over the open-panels strip: the strip scrolls near its ends, and nothing behind it does.
      if (shlStripEdgeScroll(_wbPtr.x, _wbPtr.y, WB_SPEED)) return;
      const s = wbDragScroller(_wbPtr.x, _wbPtr.y);
      if (!s) return;
      const r = s.el.getBoundingClientRect(), x = _wbPtr.x, y = _wbPtr.y;
      if (s.snap) {
        // Snap container (mobile horizontal): one screen per jump, then cooldown.
        if (performance.now() < _wbSnapUntil) return;
        let dx = 0, dy = 0;
        if (s.canX && x > r.right - WB_EDGE) dx = r.width;
        else if (s.canX && x < r.left + WB_EDGE) dx = -r.width;
        else if (s.canY && y > r.bottom - WB_EDGE) dy = r.height;
        else if (s.canY && y < r.top + WB_EDGE) dy = -r.height;
        if (dx || dy) { s.el.scrollBy({ left: dx, top: dy, behavior: 'smooth' }); _wbSnapUntil = performance.now() + WB_SNAP_COOLDOWN; }
      } else {
        // Normal container (desktop): continuous, ramps up nearer the edge.
        if (s.canX) {
          if (x > r.right - WB_EDGE) s.el.scrollLeft += WB_SPEED * Math.min(1, (x - (r.right - WB_EDGE)) / WB_EDGE);
          else if (x < r.left + WB_EDGE) s.el.scrollLeft -= WB_SPEED * Math.min(1, ((r.left + WB_EDGE) - x) / WB_EDGE);
        }
        if (s.canY) {
          if (y > r.bottom - WB_EDGE) s.el.scrollTop += WB_SPEED * Math.min(1, (y - (r.bottom - WB_EDGE)) / WB_EDGE);
          else if (y < r.top + WB_EDGE) s.el.scrollTop -= WB_SPEED * Math.min(1, ((r.top + WB_EDGE) - y) / WB_EDGE);
        }
      }
    }
    function wbAutoScroll(x, y) {
      _wbPtr.x = x; _wbPtr.y = y; _wbPtr.active = true;
      if (_wbScrollRAF == null) _wbScrollRAF = requestAnimationFrame(wbScrollTick);
      shlDwellAt(x, y);
    }
    function wbAutoScrollStop() {
      shlDwellStop();
      _wbPtr.active = false; _wbSnapUntil = 0;
      if (_wbScrollRAF != null) { cancelAnimationFrame(_wbScrollRAF); _wbScrollRAF = null; }
    }

    // ─── Unified drag controller (mouse drag + mobile long-press) ───
    // h: { onStart?(), onMove(x,y), onEnd(commit), handle? }. Ignores drags that
    // begin on interactive controls (buttons/inputs/etc.) so those keep working.
    // When h.handle is given, the pointer listeners attach to that element while
    // the whole cell element is what gets cloned/dragged.
    function makeDraggable(el, h) {
      const trigger = h.handle || el;
      const THRESH = 6, HOLD = 320;
      let armed = false, dragging = false, sx = 0, sy = 0, holdTimer = null, clone = null, cdx = 0, cdy = 0, bx = 0, by = 0, wandered = false;
      // Buttons/fields never start a drag. A parent can also pass
      // h.interactiveSelector to exclude its own draggable children (e.g. a
      // kanban card excludes its subtask rows, which have their own drag).
      const sel = 'button, input, select, textarea, a, label' + (h.interactiveSelector ? ', ' + h.interactiveSelector : '');
      // A press on the trigger itself starts a drag even when the trigger is a button (a project in the rail,
      // the project sheet's grip); a button or field inside it does not.
      const interactive = (t) => { const hit = t && t.closest && t.closest(sel); return !!hit && hit !== trigger && hit !== el && !hit.contains(trigger); };
      function begin(x, y) {
        const r = el.getBoundingClientRect();
        // h.ghost: something smaller than the thing itself goes with the pointer, beside it.
        const ghost = h.ghost && h.ghost();
        clone = ghost || el.cloneNode(true);
        clone.classList.add('drag-clone');
        // Drawn as large as it is on screen: on a zoomed map its own size and the zoom, so its words are the zoom's size too.
        const k = !ghost && el.offsetWidth ? r.width / el.offsetWidth : 1, zoomed = Math.abs(k - 1) > 0.02;
        Object.assign(clone.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: (zoomed ? el.offsetWidth : r.width) + 'px', height: (zoomed ? el.offsetHeight : r.height) + 'px', margin: '0', pointerEvents: 'none', zIndex: '9999', opacity: '0.92', transform: (zoomed ? 'scale(' + k + ') ' : '') + 'rotate(1.5deg)', transformOrigin: zoomed ? '0 0' : '' });
        cdx = r.left - x; cdy = r.top - y;
        if (ghost) { Object.assign(clone.style, { left: (x + 12) + 'px', top: (y + 8) + 'px', width: '', height: '', opacity: '', transform: '' }); cdx = 12; cdy = 8; }
        bx = x; by = y; wandered = false;
        document.body.appendChild(clone);
        dragging = true;
        el.classList.add('dragging');
        document.body.classList.add('dragging-active');
        h.onStart && h.onStart();
        move(x, y);
      }
      function move(x, y) { if (!wandered && (Math.abs(x - bx) > THRESH || Math.abs(y - by) > THRESH)) wandered = true; if (clone) { clone.style.left = (x + cdx) + 'px'; clone.style.top = (y + cdy) + 'px'; } wbAutoScroll(x, y); h.onMove && h.onMove(x, y); }
      function finish(commit) {
        wbAutoScrollStop();
        if (clone) { clone.remove(); clone = null; }
        el.classList.remove('dragging');
        document.body.classList.remove('dragging-active');
        if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
        const was = dragging; dragging = false; armed = false;
        document.removeEventListener('mousemove', onMM); document.removeEventListener('mouseup', onMU);
        if (was) h.onEnd && h.onEnd(commit);
      }
      function onMD(e) { if (e.button !== 0 || interactive(e.target)) return; armed = true; sx = e.clientX; sy = e.clientY; document.addEventListener('mousemove', onMM); document.addEventListener('mouseup', onMU); }
      function onMM(e) { if (dragging) { e.preventDefault(); move(e.clientX, e.clientY); } else if (armed && (Math.abs(e.clientX - sx) > THRESH || Math.abs(e.clientY - sy) > THRESH)) begin(e.clientX, e.clientY); }
      function onMU() { if (dragging) finish(true); else { armed = false; document.removeEventListener('mousemove', onMM); document.removeEventListener('mouseup', onMU); } }
      // A touch sends all its events to the element it began on, also once a redraw has taken that off the page, and
      // then they no longer come up here: they are listened for there too, so a drag always ends.
      function follow(node) {
        const gone = () => !trigger.contains(node);
        const mv = (e) => { if (gone()) onTM(e); };
        const end = (e) => { if (e.touches.length) return; node.removeEventListener('touchmove', mv); node.removeEventListener('touchend', end); node.removeEventListener('touchcancel', end); if (gone()) onTE(e); };
        node.addEventListener('touchmove', mv, { passive: false }); node.addEventListener('touchend', end); node.addEventListener('touchcancel', end);
      }
      function onTS(e) { if (e.touches.length !== 1 || interactive(e.target)) return; if (e.target !== trigger) follow(e.target); const t = e.touches[0]; armed = true; sx = t.clientX; sy = t.clientY; holdTimer = setTimeout(() => { holdTimer = null; if (armed) begin(sx, sy); }, HOLD); }
      function onTM(e) { const t = e.touches[0]; if (dragging) { e.preventDefault(); move(t.clientX, t.clientY); } else if (armed && (Math.abs(t.clientX - sx) > 10 || Math.abs(t.clientY - sy) > 10)) { if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; } armed = false; } }
      function onTE(e) { if (dragging) { e.preventDefault(); finish(true); } else { if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; } armed = false; } }
      trigger.addEventListener('mousedown', onMD);
      trigger.addEventListener('touchstart', onTS, { passive: true });
      trigger.addEventListener('touchmove', onTM, { passive: false });
      trigger.addEventListener('touchend', onTE);
      trigger.addEventListener('touchcancel', onTE);
      // For a trigger that also has a menu on a long press (a rail square, F203): a drag that has not moved yet
      // can be called off, so a long press opens the menu or drags, never both.
      return { dragging: () => dragging, moved: () => wandered, cancel: () => { if (dragging || armed) finish(false); } };
    }

    // ─── Kanban drag (reorder within and across columns, on the board and in the list) ───
    // A card (or a list row) drags after 6 px, or a 320 ms hold on touch, as a tilted clone; a 2 px --accent line shows
    // where it lands. Dropped on a chat or terminal it inserts its task id.
    let _kbDropLine = null, kanDragEnded = 0;
    function kanItems(body, draggedId) { return [...body.querySelectorAll('[data-ktask]')].filter(c => c.dataset.ktask !== draggedId); }
    function kanbanDropIndex(body, y, draggedId) {
      const cards = kanItems(body, draggedId);
      for (let i = 0; i < cards.length; i++) {
        const r = cards[i].getBoundingClientRect();
        if (y < r.top + r.height / 2) return i;
      }
      return cards.length;
    }
    function showKbDropLine(body, idx, draggedId) {
      if (!_kbDropLine) { _kbDropLine = document.createElement('div'); _kbDropLine.className = 'kan-drop'; }
      const cards = kanItems(body, draggedId);
      if (idx >= cards.length) {
        // Before the column's "Add task" (or its blank card), not under it.
        const slot = body.querySelector(':scope > .kan-slot, :scope > .kan-new');
        if (slot) body.insertBefore(_kbDropLine, slot); else body.appendChild(_kbDropLine);
      } else body.insertBefore(_kbDropLine, cards[idx]);
    }
    function clearKbDropLine() { if (_kbDropLine && _kbDropLine.parentNode) _kbDropLine.parentNode.removeChild(_kbDropLine); }
    function kanbanDragHandlers(taskId) {
      let target = null;
      return {
        onMove: (x, y) => {
          clearKbDropLine();
          // Dragging a card out onto a terminal or a chat inserts its task id.
          const ext = wbDropTargetAt(x, y);
          if (ext) { target = { ext }; return; }
          const elAt = document.elementFromPoint(x, y);
          const col = elAt && elAt.closest ? elAt.closest('#kanban-panel [data-kcol]') : null;
          if (!col) { target = null; return; }
          const body = col.querySelector('.kan-col__body, .kan-grp__body');
          if (!body || body.hidden) { target = { status: col.dataset.kcol }; return; }
          const idx = kanbanDropIndex(body, y, taskId);
          showKbDropLine(body, idx, taskId);
          target = { status: col.dataset.kcol, index: idx };
        },
        onEnd: async (commit) => {
          clearKbDropLine();
          kanDragEnded = Date.now(); // the click a drag ends with opens nothing
          const t = target; target = null;
          if (!commit || !t) return;
          if (t.ext) insertRefToTarget(t.ext, formatDragRef('kanban-task', taskId));
          else await kanMove(taskId, t.status, t.index);
        },
      };
    }
    function attachKanbanDrag() {
      const panel = $('#kanban-panel');
      // Cards and list rows reorder or drop onto a chat; the interactiveSelector keeps a card from arming when one of
      // its (separately draggable) subtasks is grabbed.
      panel.querySelectorAll('.kan-card[data-ktask], .kan-li[data-ktask]').forEach(card => makeDraggable(card, Object.assign({ interactiveSelector: '[data-drag-ref]' }, kanbanDragHandlers(card.dataset.ktask))));
      wireDragRefs(panel); // subtasks: onto a chat or terminal
    }

    function setupKanbanHandlers() {
      const panel = $('#kanban-panel');
      panel.classList.add('ds');
      setupMediaHandlers(); // thumbnail clicks; idempotent, also called by the mindmap
      panel.addEventListener('click', async (e) => {
        const t = e.target;
        if (Date.now() - kanDragEnded < 350 && t.closest('[data-ktask]')) return;
        let b;
        if ((b = t.closest('[data-kmenu]'))) { const o = kanCardRows(b.dataset.kmenu); if (o) kanOpenRows(b, o); return; }
        if ((b = t.closest('[data-ktodo-menu]'))) { const p = b.dataset.ktodoMenu.split('|'); const o = kanTodoRows(p[0], p[1]); if (o) kanOpenRows(b, o); return; }
        if ((b = t.closest('[data-kclip]'))) { openClipPop(b); return; }
        if ((b = t.closest('[data-kmedia-todo]'))) {
          const [taskId, todoId] = b.dataset.kmediaTodo.split('|');
          openMediaModal('Subtask media', { scope: 'project', kind: 'all', linkFilter: { type: 'todo', taskId, todoId }, uploadLink: { type: 'todo', taskId, todoId }, uploadProject: curBase() });
          return;
        }
        if ((b = t.closest('[data-krun]'))) {
          // The run this card started, in the Factories tab.
          const id = b.dataset.krun;
          switchTab('factories');
          if (factoriesView && factoriesView.openRun) factoriesView.openRun(id);
          return;
        }
        if ((b = t.closest('[data-kedit]'))) { kanOpenEdit(b.dataset.kedit); return; }
        if ((b = t.closest('[data-kfold]'))) {
          const key = b.dataset.kfold;
          if (kanFold.has(key)) kanFold.delete(key); else kanFold.add(key);
          kanFoldSave();
          const open = !kanFold.has(key);
          b.setAttribute('aria-expanded', open ? 'true' : 'false');
          const sec = b.closest('section');
          const body = sec && sec.querySelector(':scope > .kan-col__body, :scope > .kan-grp__body, :scope > .kan-tsec__body');
          if (body) body.hidden = !open;
          if (sec) sec.classList.toggle('is-folded', !open);
          return;
        }
        const btn = t.closest('[data-kact]');
        if (!btn) return;
        const act = btn.dataset.kact;
        const taskId = btn.dataset.task;
        if (act === 'media') { openMediaModal('Media · Kanban', { scope: 'project', kind: 'kanban' }); return; }
        if (act === 'layout') {
          const lay = btn.dataset.layout === 'list' ? 'list' : 'board';
          kanLayout = lay;
          try { localStorage.setItem(KAN_LAYOUT_KEY, lay); } catch { /* blocked */ }
          if (kanbanView !== 'board') { kanbanView = 'board'; loadKanban(); } else renderKanban();
          const again = document.querySelector('#kanban-panel .kan-seg [data-layout="' + lay + '"]');
          if (again) again.focus();
          return;
        }
        if (act === 'add-task-inline') {
          const st = btn.dataset.status;
          // Another column's open card keeps what was typed in it.
          if (kanbanAddingTask && kanbanAddingTask !== st && kanbanTaskDraft.trim()) {
            const prev = kanbanAddingTask, title = kanbanTaskDraft.trim();
            kanbanAddingTask = st; kanbanTaskDraft = '';
            await kanbanPost({ action: 'addTask', title, status: prev });
            await loadKanban();
          } else { kanbanAddingTask = st; kanbanTaskDraft = ''; renderKanban(); }
          focusKanbanTaskAdd();
          return;
        }
        if (act === 'add-subtask') { kanStartSubtask(taskId); return; }
        if (act === 'view-trash') { kanbanView = kanbanView === 'trash' ? 'board' : 'trash'; loadKanban(); }
        else if (act === 'view-history') { const was = kanbanView; kanbanView = was === 'history' ? 'board' : 'history'; if (was === 'trash') loadKanban(); else renderKanban(); }
        else if (act === 'add-task') kanAddTask();
        else if (act === 'restore-task') { await kanbanPost({ action: 'restoreTask', taskId }); loadKanban(); }
        else if (act === 'restore-todo') { await kanbanPost({ action: 'restoreTodo', taskId, todoId: btn.dataset.todo }); loadKanban(); }
        else if (act === 'goto-mindmap') switchTab('mindmap');
      });
      panel.addEventListener('change', async (e) => {
        const cb = e.target.closest('[data-ktodo-toggle]');
        if (cb) {
          const [taskId, todoId] = cb.dataset.ktodoToggle.split('|');
          await kanbanPost({ action: 'updateTodo', taskId, todoId, done: cb.checked }); loadKanban();
        }
      });
      // New-subtask row and the blank task card: Enter adds and opens the next one, Escape closes it, and leaving
      // it saves whatever was typed. A list row opens on Enter or Space, as a button would.
      panel.addEventListener('input', (e) => {
        if (e.target.closest('[data-ktodo-input]')) kanbanAddDraft = e.target.value;
        if (e.target.closest('[data-ktask-input]')) kanbanTaskDraft = e.target.value;
      });
      panel.addEventListener('keydown', async (e) => {
        const row = e.target.closest && e.target.closest('[data-kedit]');
        if (row && e.target === row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); kanOpenEdit(row.dataset.kedit); return; }
        const tin = e.target.closest('[data-ktask-input]');
        if (tin) {
          if (e.key === 'Escape') { e.preventDefault(); kanbanAddingTask = null; kanbanTaskDraft = ''; renderKanban(); return; }
          if (e.key !== 'Enter' || e.isComposing) return;
          e.preventDefault();
          if (!tin.value.trim()) return;
          kanbanTaskDraft = tin.value;
          tin.dataset.saving = '1';
          await saveKanbanTaskAdd(tin.dataset.ktaskInput, true);
          return;
        }
        const inp = e.target.closest('[data-ktodo-input]');
        if (!inp) return;
        if (e.key === 'Escape') { e.preventDefault(); kanbanAdding = null; kanbanAddDraft = ''; renderKanban(); return; }
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        if (!inp.value.trim()) return;
        kanbanAddDraft = inp.value;
        inp.dataset.saving = '1';
        await saveKanbanAdd(inp.dataset.ktodoInput, true);
      });
      panel.addEventListener('focusout', (e) => {
        const tin = e.target.closest && e.target.closest('[data-ktask-input]');
        if (tin && !tin.dataset.saving) {
          setTimeout(() => {
            if (!tin.isConnected || kanbanAddingTask !== tin.dataset.ktaskInput) return;
            if (document.activeElement && document.activeElement.closest && document.activeElement.closest('[data-ktask-input]')) return;
            saveKanbanTaskAdd(tin.dataset.ktaskInput, false);
          }, 0);
          return;
        }
        const inp = e.target.closest && e.target.closest('[data-ktodo-input]');
        if (!inp || inp.dataset.saving) return;
        // Drawing again replaces the row; only a real move elsewhere counts.
        setTimeout(() => {
          if (!inp.isConnected || kanbanAdding !== inp.dataset.ktodoInput) return;
          if (document.activeElement && document.activeElement.closest && document.activeElement.closest('[data-ktodo-input]')) return;
          saveKanbanAdd(inp.dataset.ktodoInput, false);
        }, 0);
      });
    }

    // ─── Secrets ───
    // The tab and what Claude asks for over every other tab: app/vendor/crundi-secrets.js (sec- in src/design-system/secrets.css).
    // The lock's dialogs are crundi-secret-lock.js, the request card crundi-chat-secrets.js, both on the compact page too.
    function secretsTab() {
      if (!secretsView && window.CrundiSecrets && window.CrundiSecretLock && window.CrundiChatSecrets && userRole !== 'collaborator') {
        secretsView = CrundiSecrets.mount(document.getElementById('secrets-panel'), {
          apiFetch: (path, o) => apiFetch(path, o),
          toast: (text, kind) => toast(text, kind),
          visible: () => currentTab === 'secrets',
          count: (n) => {
            const el = $('#secret-badge');
            if (!el || el.textContent === String(n || '')) return;
            el.style.display = n ? '' : 'none';
            el.textContent = n ? String(n) : '';
          },
          // Known when a chat asked; a request made outside one has the project only.
          who: (r) => {
            const t = r.sessionId && terminals.find(x => x.id === r.sessionId);
            const p = r.project && projects.find(x => String(x.alias || '').toLowerCase() === String(r.project).toLowerCase());
            return [t && (t.longTitle || t.title), r.project && ((p && p.name) || r.project)].filter(Boolean).join(', ');
          },
          // On a run request a chat of the owner's made.
          canAllow: (r) => !!r && r.kind === 'run' && !!r.sessionId && chatSecretsFor(terminals.find(x => x.id === r.sessionId) || { kind: 'ui' }),
        });
      }
      return secretsView;
    }

    // ─── Mindmap (global) ───

    // ─── Mindmap tab (app/vendor/crundi-mindmap.js) ───
    // Mounted once into the panel, which the workbench may move into a pane and back; loadMindmap() asks the server
    // again (the tab opening, the "mindmap" event) and the module writes only what changed.
    function mindmapMount() {
      const panel = $('#mindmap-panel'); if (!panel || !window.CrundiMindmap) return null;
      if (mindmapTab && panel.contains(mindmapTab.root)) return mindmapTab;
      if (mindmapTab) mindmapTab.destroy();
      panel.textContent = '';
      mindmapTab = CrundiMindmap.mount(panel, {
        apiFetch: (u, i) => apiFetch(u, i),
        projects: () => projects,
        project: () => curBase() || '',
        collab: () => userRole === 'collaborator',
        toast: (t, k) => toast(t, k),
        onNodes: (n) => { mindmapNodes = n; },
        draggable: (el, h) => makeDraggable(el, h),
        dropTarget: (x, y) => wbDropTargetAt(x, y),
        dropRef: (target, id) => insertRefToTarget(target, formatDragRef('mindmap', id)),
        openCard: (project, taskId) => mmOpenCard(project, taskId),
        openMapMedia: () => openMediaModal('Media \\u00b7 Mindmap', { scope: 'project', kind: 'mindmap' }),
        attachMedia: (id) => openNodeMediaModal(id),
        openViewer: (items, i) => openMediaLightbox(items, i),
        flashEl: (el) => flashEl(el),
      });
      return mindmapTab;
    }
    /** Ask the server for the map again; resolves once it is drawn (Cru waits for it, then looks for an idea). */
    function loadMindmap() {
      const was = mindmapTab, t = mindmapMount();
      if (!t) return Promise.resolve();
      return t === was ? t.load() : t.ready;
    }
    function mindmapInPane() { const p = $('#mindmap-panel'); return !!(p && p.closest('.wb-cell-body')); }
    async function mindmapPost(payload) {
      try {
        const res = await apiFetch('/api/mindmap', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        const d = await res.json();
        if (!d.ok) toast(d.error || 'Action failed', 'error');
        return d;
      } catch (err) { toast('Action failed: ' + err.message, 'error'); return { ok: false }; }
    }
    /** The help: from the pane's own button too. */
    function openMmHelp() { const t = mindmapMount(); if (t) t.help(); }
    /** The media changed (refreshAllMediaViews): the open idea's strip loads again. */
    function mmMediaChanged() { if (mindmapTab) mindmapTab.mediaChanged(); }
    /** An idea's linked card, on its board: its project first if it is another, then the card, flashed. */
    async function mmOpenCard(project, taskId) {
      if (project && !wtAt(project, false)) {
        if (projects.find(p => p.alias === project)) await selectProject(project);
        else { toast('That project is not available here', 'error'); return; }
      }
      switchTab('kanban');
      await loadKanban();
      setTimeout(() => flashKanbanTarget({ type: 'task', taskId }), 250);
    }

    // ─── Media library ───
    // The tab (#media-panel, also the workbench's Media pane), the media viewer, one card's or idea's media in a dialog
    // and an idea's strip are app/vendor/crundi-media.js (window.CrundiMedia, src/design-system/media.css). These are the
    // page's names for them, which Kanban, Mindmap, the Inbox and the chats call: fetchMedia, openMediaModal,
    // openNodeMediaModal, openMediaLightbox, mediaDownload, mediaRawUrl,
    // refreshAllMediaViews, loadMedia, mediaJump.
    const _mediaCache = new Map(); // id -> last-seen enriched item (for click handlers)
    function findLoadedMedia(id) { return _mediaCache.get(id) || null; }
    const MEDIA_KIND_ICON = { image: 'image', pdf: 'file-text', video: 'film', audio: 'music', other: 'file' };
    // The page's addresses (with its token), download and jump, for a strip or a viewer opened without them.
    if (window.CrundiMedia) CrundiMedia.setup({ rawUrl: (id, dl) => mediaRawUrl(id, dl), download: (it) => mediaDownload(it.id), jump: (it) => mediaJump(it) });

    function mediaRawUrl(id, download) {
      return '/api/media/raw/' + encodeURIComponent(id) + '?token=' + encodeURIComponent(token || '') + (download ? '&download=1' : '');
    }
    function mediaListUrl(state) {
      const p = new URLSearchParams();
      if (state.scope === 'project' && curBase()) { p.set('project', curBase()); p.set('includeGeneral', '1'); }
      if (state.linkFilter) {
        const f = state.linkFilter;
        p.set('linkType', f.type);
        if (f.taskId) p.set('taskId', f.taskId);
        if (f.todoId) p.set('todoId', f.todoId);
        if (f.nodeId) p.set('nodeId', f.nodeId);
      } else if (state.kind && state.kind !== 'all') {
        p.set('kind', state.kind);
      }
      return '/api/media/list?' + p.toString();
    }
    async function fetchMedia(state) {
      try {
        const res = await apiFetch(mediaListUrl(state));
        const d = await res.json();
        if (!d.ok) return [];
        for (const it of d.items) _mediaCache.set(it.id, it);
        return d.items;
      } catch { return []; }
    }
    // What crundi-media.js needs from the page, for the tab and for the dialog.
    function mediaOpts(extra) {
      return Object.assign({
        apiFetch: (u, i) => apiFetch(u, i),
        project: () => curBase() || '',
        projects: () => projects,
        rawUrl: mediaRawUrl,
        toast: (t, k) => toast(t, k || 'success'),
        jump: (it) => mediaJump(it),
        download: (it) => mediaDownload(it.id),
        // A tile dragged onto a terminal or a chat puts in its path, as a Files row does.
        drawn: (root) => wireDragRefs(root),
        seen: (items) => { for (const it of items) _mediaCache.set(it.id, it); },
        // An upload or a delete changes the board's thumbnails.
        changed: () => { if (kanbanVisible()) loadKanban(); },
      }, extra || {});
    }
    // The Media tab and the workbench's Media pane: one #media-panel node, moved like the other panels, mounted once;
    // loadMedia() asks the server again (the tab opening, the "media" event) and the module writes only what changed.
    let mediaTab = null, mediaModal = null;
    function loadMedia() {
      const host = $('#media-panel'); if (!host || !window.CrundiMedia) return;
      if (!mediaTab || !host.contains(mediaTab.root)) {
        host.textContent = '';
        // With no project open, "this project" can only ever be empty: it starts on All.
        mediaTab = CrundiMedia.mount(host, mediaOpts({ state: { scope: currentProject ? 'project' : 'all' } }));
        return;
      }
      mediaTab.load();
    }
    // The board is on screen on its own tab, or embedded in a workbench pane.
    function kanbanVisible() {
      if (currentTab === 'kanban') return true;
      const kp = document.getElementById('kanban-panel');
      return !!(kp && kp.classList.contains('wb-embedded') && currentTab === 'workbench');
    }
    // After a change: the tab or pane, the open dialog, and the Mindmap's own (its details column's strip).
    function refreshAllMediaViews() {
      if (mediaTab && document.contains(mediaTab.root)) mediaTab.load();
      if (mediaModal) mediaModal.load();
      if (typeof mmMediaChanged === 'function') mmMediaChanged();
    }

    // ── Upload: ctx { project, link, reload }, onto a card or an idea, or into the open project ──
    async function mediaUploadFiles(files, ctx) {
      ctx = ctx || {};
      // Scope: an explicit ctx.project wins; else the open project (so it shows under it), unless it is a link (the
      // server derives it then).
      const project = ctx.project || (!ctx.link && curBase()) || null;
      const r = await CrundiMedia.upload(files, { apiFetch: (u, i) => apiFetch(u, i), project, link: ctx.link || null });
      if (r.done) toast('Uploaded ' + r.done + ' file' + (r.done === 1 ? '' : 's'), 'success');
      if (r.failed.length) toast('Could not upload ' + r.failed[0].file.name + ': ' + r.failed[0].error, 'error');
      if (ctx.reload) ctx.reload();
      refreshAllMediaViews();
      // The attachment strips on cards and ideas, where they are shown.
      if (kanbanVisible()) loadKanban();
    }

    function mediaDownload(id) {
      const a = document.createElement('a');
      a.href = mediaRawUrl(id, true); a.download = '';
      document.body.appendChild(a); a.click(); a.remove();
    }

    // ── The media viewer (CrundiMedia.view): it is { kind, originalName, url, save } (the Inbox's and a chat's pictures)
    // or a media item with an id; list and index, when given, are what Previous and Next go through. ──
    function openMediaLightbox(it, list, index) {
      // (items, index), as the Mindmap's strip calls it.
      if (Array.isArray(it)) { index = typeof list === 'number' ? list : 0; list = it; it = list[index]; }
      if (!it || !window.CrundiMedia) return;
      let all = Array.isArray(list) && list.length ? list.filter(Boolean) : [it];
      let at = typeof index === 'number' && all[index] === it ? index : all.indexOf(it);
      if (at < 0) { all = [it]; at = 0; }
      CrundiMedia.view(all, at, { rawUrl: mediaRawUrl, download: (x) => mediaDownload(x.id), jump: (x) => mediaJump(x) });
    }
    function closeMediaLightbox() { if (window.CrundiMedia) CrundiMedia.closeView(); }

    // ── One card's, subtask's or idea's media, or the board's, in a dialog (Kanban's and Mindmap's "Media") ──
    function openMediaModal(title, state) {
      if (!window.CrundiMedia) return;
      closeMediaModal();
      const m = CrundiMedia.dialog(title || 'Media', mediaOpts({ state: state || {}, onClose: () => { if (mediaModal === m) mediaModal = null; } }));
      mediaModal = m;
    }
    function closeMediaModal() {
      const m = mediaModal; mediaModal = null;
      if (m) m.close();
    }
    function openNodeMediaModal(nodeId) {
      openMediaModal('Idea media', { scope: 'project', kind: 'all', linkFilter: { type: 'node', nodeId }, uploadLink: { type: 'node', nodeId } });
    }

    // ── Jump to source (switch project + tab, scroll & flash the target) ──
    async function mediaJump(it) {
      if (!it || !it.link) return;
      if (it.linkStatus === 'deleted') { toast('The original was deleted', 'error'); return; }
      closeMediaModal(); closeMediaLightbox();
      if (it.project && !wtAt(it.project, false)) {
        if (projects.find(p => p.alias === it.project)) await selectProject(it.project);
        else { toast('Source project not available', 'error'); return; }
      }
      if (it.link.type === 'node') {
        switchTab('mindmap');
        await loadMindmap();
        // Jumping from a picture to the idea it hangs on: open the idea, where that picture is.
        setTimeout(() => flashMindmapNode(it.link.nodeId, true), 250);
      } else {
        switchTab('kanban');
        await loadKanban();
        setTimeout(() => flashKanbanTarget(it.link), 250);
      }
    }
    function flashEl(el) {
      if (!el) return;
      try { el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' }); } catch { el.scrollIntoView(); }
      el.classList.remove('jump-flash'); void el.offsetWidth; el.classList.add('jump-flash');
      setTimeout(() => el.classList.remove('jump-flash'), 2400);
    }
    // A card (or a row) inside a folded column or group is unfolded first, so what is shown or flashed is on screen.
    function kanUnfoldAround(el) {
      const sec = el && el.closest('section.kan-col, section.kan-grp');
      const tg = sec && sec.querySelector(':scope > .ds-sect [data-kfold]');
      if (!tg || tg.getAttribute('aria-expanded') !== 'false') return;
      kanFold.delete(tg.dataset.kfold);
      kanFoldSave();
      tg.setAttribute('aria-expanded', 'true');
      const body = sec.querySelector(':scope > .kan-col__body, :scope > .kan-grp__body');
      if (body) body.hidden = false;
      sec.classList.remove('is-folded');
    }
    function flashKanbanTarget(link) {
      const panel = $('#kanban-panel'); if (!panel) return;
      if (link.type === 'todo') {
        const row = panel.querySelector('[data-drag-ref="' + link.todoId + '"]');
        if (row) { kanUnfoldAround(row); flashEl(row); return; }
      }
      const card = panel.querySelector('[data-ktask="' + link.taskId + '"]');
      kanUnfoldAround(card);
      flashEl(card);
    }
    /** Scroll to an idea, select and flash it; its details open only when [open] says so. Folded ideas above it unfold. */
    function flashMindmapNode(nodeId, open) { const t = mindmapMount(); return t ? t.flash(nodeId, open) : null; }

    // ── Thumbnails elsewhere (a card's, an idea's): [data-media-open] opens the viewer among its neighbours, and
    // [data-kmedia-node] an idea's media. The tab and the dialog have their own listeners (crundi-media.js). ──
    let _mediaBound = false;
    function setupMediaHandlers() {
      if (_mediaBound) return; _mediaBound = true;
      document.addEventListener('click', (e) => {
        const t = e.target;
        let m;
        if ((m = t.closest('[data-kmedia-node]'))) { openNodeMediaModal(m.dataset.kmediaNode); return; }
        if ((m = t.closest('[data-media-open]'))) {
          const it = findLoadedMedia(m.dataset.mediaOpen); if (!it) return;
          const row = m.parentElement ? [...m.parentElement.querySelectorAll(':scope > [data-media-open]')].map(n => findLoadedMedia(n.dataset.mediaOpen)).filter(Boolean) : [];
          openMediaLightbox(it, row.length ? row : [it], Math.max(0, row.indexOf(it)));
        }
      });
    }

    // Wire panel + modal handlers once.
    setupKanbanHandlers();
    setupMediaHandlers();
    setupUsageModal();
    setupReconnectHandlers();
    // The meters have no clock of their own (rule 2): they redraw when a sample arrives, this poll included.
    setInterval(pollStoredUsage, 90000);  // periodic check against the stored sample

    // ─── Schedule tab (app/vendor/crundi-schedule.js) ───
    // The list and its editor, mounted once into the panel; loadSchedules() asks the server again (the tab opening, the
    // "schedule" event), and the module writes only the rows that changed.
    let scheduleTab = null;
    function loadSchedules() {
      const panel = $('#schedule-panel'); if (!panel || !window.CrundiSchedule) return;
      if (!scheduleTab || !panel.contains(scheduleTab.root || panel.firstChild)) {
        panel.textContent = '';
        scheduleTab = CrundiSchedule.mount(panel, {
          apiFetch: (u, i) => apiFetch(u, i),
          project: () => curBase() || '',
          projects: () => projects,
          statusLabel: (st) => KANBAN_STATUS_LABELS[st] || st,
          toast: (t, k) => toast(t, k),
        });
        return;
      }
      scheduleTab.load();
    }

    // ─── Util ───
    function escHtml(s) {
      return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }

    // ─── Telegram WebApp auth (opened inside Telegram) ───
    async function tryTelegramWebAppAuth() {
      const tg = window.Telegram?.WebApp;
      if (!tg || !tg.initData) return false;
      try {
        const res = await fetch('/api/auth/webapp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ initData: tg.initData }),
        });
        const data = await res.json();
        if (data.ok && storeSession(data)) {
          tg.ready();
          tg.expand();
          return true;
        }
      } catch { /* ignore */ }
      return false;
    }

    // ─── Local auth (Electron / localhost) ───
    async function tryLocalAuth() {
      const params = new URLSearchParams(location.search);
      // Electron only puts ?key= on the URL at first load and we strip it
      // below, so stash it for the lifetime of this window. Without it a
      // reload after the refresh token dies has no way to re-authenticate,
      // which is what used to force a full app restart. sessionStorage (not
      // local) so it dies with the window; the server only accepts this key
      // from localhost anyway.
      const key = params.get('key') || sessionStorage.getItem('crundi_local_key');
      if (!key) return false;
      try {
        const res = await fetch('/api/auth/local', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ key }),
        });
        const data = await res.json();
        if (data.ok && storeSession(data)) {
          try { sessionStorage.setItem('crundi_local_key', key); } catch { /* ignore */ }
          // Clean key from URL
          history.replaceState(null, '', location.pathname);
          return true;
        }
      } catch { /* ignore */ }
      return false;
    }

    // ─── Telegram Login redirect flow ───
    // After the widget's data-auth-url redirect, the server bounces back with
    // the session token in the URL fragment (#token=...). Pull it out, persist
    // it, and clean the URL so it isn't left in history.
    function consumeRedirectToken() {
      const m = location.hash.match(/(?:^#|&)token=([a-f0-9]+)/);
      if (m) {
        const r = location.hash.match(/(?:^#|&)refresh=([a-f0-9]+)/);
        storeSession({ token: m[1], refreshToken: r ? r[1] : null });
        history.replaceState(null, '', location.pathname);
        return true;
      }
      const params = new URLSearchParams(location.search);
      const err = params.get('auth_error');
      if (err) {
        history.replaceState(null, '', location.pathname);
        window.__crundiAuthErr = err;   // said over the sign-in
      }
      return false;
    }

    // ─── Init ───
    // A browser with nothing stored selects no project, so the workbench looks
    // empty even while a chat is running on the server - and the natural
    // response is to start a second one. Pick a project on first state instead:
    // where you were last, or failing that wherever something is actually live.
    let autoPicked = false;
    function autoPickProject() {
      if (autoPicked || currentProject || !projects.length) return;
      autoPicked = true;
      let pick = null;
      try {
        const last = localStorage.getItem('crundi_last_project');
        if (last && projects.some(p => p.alias === last)) pick = last;
        // A worktree that was open (review F59): opened again when it is still there, on a server that has them, for
        // its owner; gone, its project, said so (goFolder). Else its project.
        else if (last && isWtAlias(last) && projOf(last)) {
          if (userRole !== 'collaborator' && wtCapable(projOf(last))) { const b = projOf(last).alias; goFolder(last).catch(() => selectProject(b)); return; }
          pick = projOf(last).alias;
        }
      } catch { /* private mode: fall through to the live session */ }
      if (!pick) {
        const live = terminals.find(t => t && t.project && projects.some(p => p.alias === t.project));
        if (live) pick = live.project;
      }
      if (pick) selectProject(pick);
    }

    /** The sign-in screen as the phone app sees it: no form, one way forward. */
    function showPairAgain() {
      const can = (typeof NATIVE_CAN !== 'undefined') ? NATIVE_CAN : [];
      const canPair = can.indexOf('pair') >= 0;
      signin().pair({ can: canPair, go: () => { if (canPair) appBridge().pair(); else appBridge().openSettings(); } });
      // The app is told as well, so it can stop offering what cannot work
      // (bubbles, replies) until the phone is paired again.
      try { if (canPair && appBridge() && appBridge().unpaired) appBridge().unpaired(); } catch (err) { /* an older app */ }
    }

    async function init() {
      // The app's login, before anything asks whether we are signed in.
      if (APP_LOGIN && !token) {
        if (!takeAppLogin(await askAppLogin('get'))) takeAppLogin(await askAppLogin('renew'));
      }
      if (((await consumeOAuthHandoff()) || (await consumeTelegramResult()) || consumeRedirectToken()) && await checkAuth()) {
        showApp(); connectSSE(); checkImport();
        return;
      }
      if (token && await checkAuth()) {
        showApp(); connectSSE(); checkImport();
      } else if (await tryTelegramWebAppAuth()) {
        showApp(); connectSSE(); checkImport();
      } else if (await tryLocalAuth()) {
        showApp(); connectSSE(); checkImport();
      } else {
        clearSession();
        $('#login-screen').style.display = '';
        hideBoot();
        // Inside the phone app there is no signing in here. The app is two
        // logins, this page's and its own, and only pairing makes both; a
        // password typed here would leave an app that looks signed in and
        // gets no notifications. The server refuses it as well.
        if (appBridge() || navigator.userAgent.indexOf('CrundiAndroid/') >= 0) { showPairAgain(); return; }
        signin().start();
      }
    }

    // Whatever happens during start-up, never leave the start-up screen over a
    // page that failed to finish: show what is underneath instead.
    // With no answer from the server that is the way in, saying so.
    function bootGaveUp() { hideBoot(); if (!appReady) signin().stuck(); }
    init().catch(function (e) { bootGaveUp(); throw e; });
    setTimeout(() => { if (!appReady) bootGaveUp(); }, 12000);
    initUpdateUi();

    // ─── PWA service worker + update watcher ───
    // Skip under Electron (window.api present) — the desktop app has its own
    // updater. This is PWA-scoped: prompt while running, force on next launch.
    if ('serviceWorker' in navigator && !window.api) {
      // If load has ALREADY fired — a bfcache restore, or simply a slow page
      // that finished before this script got here — adding the listener
      // registers nothing, ever. The worker is then permanently absent and the
      // only symptom is that push cannot be enabled.
      if (document.readyState === 'complete') initPwaUpdates();
      else window.addEventListener('load', initPwaUpdates);
    }

    function initPwaUpdates() {
      let updating = false;   // true only once we ask a waiting worker to take over
      let reloaded = false;   // guard against a reload loop
      let prompted = false;

      // The new worker took control → load the fresh shell. Gated on the
      // updating flag so first-install control (or claims) never reloads.
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!updating || reloaded) return;
        reloaded = true;
        location.reload();
      });

      const applyUpdate = (reg) => {
        const w = reg.waiting;
        if (!w) { location.reload(); return; }
        updating = true;
        w.postMessage({ type: 'SKIP_WAITING' }); // → activate → controllerchange → reload
      };

      navigator.serviceWorker.register('/sw.js').catch((err) => {
        // Silent before: a rejected registration meant push never worked and
        // nothing anywhere said why.
        console.warn('[sw] registration failed:', err && err.message);
        return null;
      }).then((reg) => {
        if (!reg) return;
        // A worker left waiting from a previous session → apply it now, silently.
        // This is the "forcefully update on next launch" path.
        if (reg.waiting && navigator.serviceWorker.controller) { applyUpdate(reg); return; }

        // A new worker appearing while the app is open → prompt (don't yank them).
        reg.addEventListener('updatefound', () => {
          const sw = reg.installing;
          if (!sw) return;
          sw.addEventListener('statechange', () => {
            if (sw.state === 'installed' && navigator.serviceWorker.controller && !prompted) {
              prompted = true;
              window.CrundiNotices.sync(() => applyUpdate(reg));
            }
          });
        });

        // Poll for a new worker: on load, whenever the app is brought forward,
        // and hourly while it stays open.
        const poll = () => { reg.update().catch(() => { /* offline / non-fatal */ }); };
        poll();
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') poll(); });
        setInterval(poll, 60 * 60 * 1000);
      }).catch(() => { /* non-fatal */ });
    }
  })();
  <\/script>
</body>
</html>`;
}
