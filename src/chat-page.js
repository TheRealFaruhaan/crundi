// The compact chat: one conversation and nothing else, at /chat/<id>.
//
// This is what sits inside a chat bubble on a phone. It is the same chat as in the workbench, drawn by the same
// component (app/vendor/claude-chat.js), with a small header in place of the
// whole application round it. It is its own page and not a mode of the main
// one because a bubble has to open at once, and the main page is seventeen
// thousand lines that a single conversation needs almost none of.
//
// There is no script in this file. The page's behaviour is
// app/vendor/crundi-chat-page.js, an ordinary script, so it is checked like
// any other and cannot be broken by a stray escape in a template string.
import { WIDGETS_CSS, WIDGET_NATIVE_CSS } from './design-system.js';
// The factory cards' styles (src/design-system/factory.css, phase 7a). Read through the namespace so this file
// loads on a tree that does not have them yet: then the page has the band alone, as before.
import * as DSM from './design-system.js';
const FACTORY_CSS = typeof DSM.FACTORY_CSS === 'string' ? DSM.FACTORY_CSS : '';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// The "…" list (docs/build/redesign-3.md 3.8, after phase 2's Q20): one order for this page, the phone app's bubble
// and the workbench's chat sheet, each row shown only where it applies (the page's script decides). The same rows are
// drawn twice from this one list: as sheet rows for a phone (ds-sheet) and as menu items for a wider window (ds-menu).
// Pin and Full screen are the workbench's alone. "sidinfo" is the D10 info row that opens the wider menu ("Session
// 1a2b3c4d · $0.42"); the phone's sheet has it as "Copy session id" after Enter sends (3.8). "two" rows ask for a
// second tap; "danger" rows are drawn in --bad; "value" rows end in a figure; "sw" rows end in a switch; a "desc" row has
// a second line (fixed words, or '' for one the script writes: the session's cost, why a row is unavailable).
const ROWS = [
  { act: 'sidinfo', icon: 'copy', label: 'Session', info: true },
  { act: 'ctx', icon: 'layers', label: 'Context', value: true },
  { act: 'agents', icon: 'network', label: 'Agents', value: true },
  { act: 'tasks', icon: 'terminal', label: 'Background commands', value: true },
  { act: 'plan', icon: 'list', label: 'Show the plan' },
  { act: 'secrets', icon: 'key', label: 'Secrets for this chat', value: true },
  // 'type' (Feather's "T") is the Text size icon; until the one set has it, the
  // row falls back to the next name the set does have.
  { act: 'textsize', icon: ['type', 'file-text'], label: 'Text size', value: true },
  { act: 'sched', icon: 'clock', label: 'Scheduled messages', value: true },
  { act: 'enter', icon: 'corner-down-left', label: 'Enter sends', sw: true, desc: 'When off, Enter makes a new line' },
  { act: 'sid', icon: 'copy', label: 'Copy session id', value: true, desc: '' },
  { act: 'rename', icon: 'pencil', label: 'Rename' },
  { act: 'autotitle', icon: 'zap', label: 'Let Claude name it' },
  { act: 'icon', icon: 'smile', label: 'Icon…', desc: '' },
  { act: 'pull', icon: 'download', label: 'Bring changes back' },
  { act: 'aside', icon: 'message-square', label: 'Ask on the side' },
  { act: 'stop', icon: 'stop', label: 'Stop Claude', two: true },
  { act: 'open', icon: 'external-link', label: 'Open in Crundi' },
  { act: 'away', icon: 'minimize', label: 'Put the bubble away' },
  { act: 'park', icon: 'archive', label: 'Put away' },
  { act: 'close', icon: 'x', label: 'Close chat', two: true, danger: true },
];
export const CHAT_PAGE_ROWS = Object.freeze(ROWS.map((r) => r.act));

/**
 * @param {{ version: string, rootCss: string, dsCss?: string, chatCss?: string, widgetsCss?: string, icons?: Record<string, string>, tag: (file: string) => string }} o
 *   rootCss is the main page's :root block, so both pages share one palette
 *   and a change to it reaches both. dsCss is the design system's stylesheet
 *   (src/design-system.js; factory.css comes with it, as it builds on its ds-
 *   classes, so without it neither is there), chatCss the chat's own (CHAT_CSS there: the chat body
 *   no longer injects it), widgetsCss the widget frames' (WIDGETS_CSS, phase 6). icons is the main page's icon set (ICON_PATHS, by
 *   icons.js iconPathsFromPage), so this page draws the same flat icons.
 */
export function getChatPageHtml({ version, rootCss, dsCss = '', chatCss = '', widgetsCss = WIDGETS_CSS, icons = {}, tag }) {
  // An icon from the set, as the main page's ic() writes it. A name the set
  // lacks draws nothing (never a stand-in character).
  const I = (names) => {
    const name = [].concat(names).find((n) => icons && Object.prototype.hasOwnProperty.call(icons, n)) || '';
    const p = name ? icons[name] : '';
    return p ? '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>' : '';
  };
  const SW = '<span class="ds-switch" aria-hidden="true"><span class="ds-switch__knob"></span></span>';
  const D = (r, cls) => '<span class="' + cls + ' cp-row-d"' + (r.desc ? '' : ' hidden') + '>' + esc(r.desc) + '</span>';
  const sheetRows = ROWS.map((r) => '<button type="button" class="ds-sheet__row' + (r.danger ? ' ds-sheet__row--danger' : '') + '"' + (r.sw ? ' role="switch" aria-checked="false"' : '') + ' data-do="' + r.act + '" hidden>'
    + I(r.icon) + (r.desc !== undefined ? '<span class="ds-sheet__t"><span class="cp-row-t">' + esc(r.label) + '</span>' + D(r, 'ds-sheet__sub') + '</span>' : '<span class="cp-row-t">' + esc(r.label) + '</span>') + (r.value ? '<span class="ds-sheet__value"><span class="ds-mono cp-row-v"></span></span>' : '') + (r.sw ? SW : '') + '</button>').join('');
  // The wider menu is the workbench's desktop "…" (3.7.6): Scheduled messages after the chat's own items (Ask on the
  // side), the rest in the sheet's order.
  const MENU_ROWS = ROWS.filter((r) => r.act !== 'sched');
  MENU_ROWS.splice(MENU_ROWS.findIndex((r) => r.act === 'aside') + 1, 0, ROWS.find((r) => r.act === 'sched'));
  const menuItems = MENU_ROWS.map((r) => (r.danger ? '<div class="ds-menu__sep" role="separator" data-sep="' + r.act + '" hidden></div>' : '')
    + '<button type="button" class="ds-mi' + (r.danger ? ' ds-mi--danger' : '') + (r.sw ? ' ds-mi--switch' : '') + (r.info ? ' cp-mi-info' : '') + '" role="' + (r.sw ? 'menuitemcheckbox" aria-checked="false' : 'menuitem') + '" data-do="' + r.act + '" hidden>'
    + I(r.icon) + '<span class="ds-mi__body"><span class="ds-mi__title cp-row-t">' + esc(r.label) + '</span>' + (r.desc !== undefined ? D(r, 'ds-mi__desc') : '') + '</span>' + (r.value ? '<span class="ds-mi__value ds-mono cp-row-v"></span>' : '') + (r.sw ? SW : '') + '</button>'
    + (r.info ? '<div class="ds-menu__sep" role="separator" data-sep="' + r.act + '" hidden></div>' : '')).join('');
  // The header's Agents and Background commands (3.7.2): a count, hidden at 0, and the live dot while one runs.
  const agBtn = (kind, icon, name) => '<button class="ds-ib ds-ib--count ds-ph__tool cp-ag" id="cp-ag-' + kind + '" data-kind="' + kind + '" type="button" aria-label="' + name + '" title="' + name + '" aria-haspopup="dialog" aria-expanded="false" hidden>'
    + I(icon) + '<span class="ds-ib__n ds-mono"></span><span class="ds-dot ds-dot--ok is-live" aria-hidden="true" hidden></span></button>';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover, interactive-widget=resizes-content">
<meta name="theme-color" content="#0e0f11">
<title>Crundi</title>
<link rel="icon" href="/assets/icon_32x32.png">
<style>
${rootCss}
${dsCss}
${chatCss}
${widgetsCss}
${WIDGET_NATIVE_CSS}
${dsCss ? FACTORY_CSS : ''}
*{box-sizing:border-box}
/* The page is the chat's own surface (--bg0, as the transcript): a widget dock above the messages is on it too, no darker band. */
html,body{margin:0;height:100%;background:var(--bg0, #0e0f11);color:var(--text-primary);font-family:-apple-system,"Segoe UI",system-ui,sans-serif;-webkit-text-size-adjust:100%;overscroll-behavior:none}
::-webkit-scrollbar{width:6px;height:6px}::-webkit-scrollbar-track{background:transparent}::-webkit-scrollbar-thumb{background:var(--border);border-radius:3px}::-webkit-scrollbar-thumb:hover{background:var(--text-muted)}
button{font:inherit;color:inherit}
#cp{display:flex;flex-direction:column;height:100dvh;min-height:0}
/* ─── The header: the chat panel header pattern (ds-ph), phase 2 ───
   Phone: 48 high, Back, the project's picture, the title with the pencil
   mark and under it the state dot, project, PC and state word, then "…".
   Wider than a phone (not (max-width: 640px): a desktop browser on /chat/<id>): 40 high, the line under
   the title moves beside it, and Secrets and Text size are buttons (the
   ds-ph__tool class: the shared stylesheet folds them away under 640, and
   the "…" list then shows Secrets as a row). The reconnecting line is the
   shared ds-reconn at the header's foot. */
#cp-head{height:calc(var(--h-row) + env(safe-area-inset-top));padding:env(safe-area-inset-top) var(--s-1) 0 var(--s-1);background:var(--bg1)}
#cp-head .cp-names{flex:1 1 0;min-width:0;display:flex;flex-direction:column;justify-content:center;gap:0}
#cp-head .cp-trow{display:flex;align-items:center;gap:var(--s-1);min-width:0}
/* The line under the title is the meta role (12/1.5, --t2), so the pair centres in the 48 header. */
#cp-sub{display:flex;align-items:center;gap:var(--s-2);min-width:0;font-size:12px;line-height:1.5;color:var(--t2)}
#cp-proj{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#cp-mark{margin-left:var(--s-05)}
/* Renaming: the shared field takes the title's place, at the header's small height. */
#cp-head .cp-rename{flex:1 1 auto;min-width:0;height:var(--h-sm)}
#cp-head .cp-live{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
#cp-font{width:auto;padding:0 var(--s-2)}
/* Phase 3 (3.7, 3.9): the chat's icon before its title (15), the working timer after the state's word (mono 12
   --t2, D15), the two counts (ds-ph__tool: folded under 640 with the others, the sheet has their rows), and on the
   phone the one mark on "…" (O3e: the rail dot, live while any runs, --t3 when all listed have finished). */
#cp-chic{display:inline-flex;flex:none;color:var(--t2)}
#cp-mark[hidden],#cp-chic[hidden],#cp-time[hidden],.cp-ag[hidden],.cp-ag>.ds-dot[hidden]{display:none}
#cp-time{flex:none;font-size:12px;line-height:1.5;font-variant-numeric:tabular-nums;color:var(--t2)}
#cp-more{position:relative}
#cp-mk{position:absolute;top:var(--s-1);right:var(--s-1);pointer-events:none}
@media not all and (max-width:640px){#cp-mk{display:none}}
/* The D10 info row at the top of the wider menu: the session's id and cost, a press copies the id. */
#cp-menu .cp-mi-info .ds-mi__title{font-family:var(--mono);font-size:12px;color:var(--t2)}
#cp-menu [data-do="ctx"] .ds-mi__value,#cp-sheet [data-do="ctx"] .cp-row-v{display:inline-flex}
/* Wider than a phone: the inverse of the one phone query, (max-width: 640px) (PHONE_MQ in the page's script). */
@media not all and (max-width:640px){
  #cp-head{height:calc(40px + env(safe-area-inset-top))}
  #cp-head .cp-names{flex-direction:row;align-items:center;justify-content:flex-start;gap:var(--s-2)}
  /* The title gives way last: the state line shrinks (and cuts) first. */
  #cp-head .cp-trow{flex:0 1 auto;min-width:0}
  #cp-sub{flex:0 100 auto}
}
/* The "…" list: a sheet on the phone, a menu wider. Its title is the chat's.
   Destructive rows are ds-sheet__row--danger and ds-mi--danger; a row armed
   for its second press is is-armed (both in ds.css). */
#cp-sheet .ds-sheet__title,#cp-font-sheet .ds-sheet__title{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
/* Ask on the side: a sheet of its own; on a desktop at most 520 wide, centred without a transform (the sheet rises by one). */
#cp-aside .cp-aside-why{padding:0 var(--s-3) var(--s-2);color:var(--t2)}
/* The plan pill (ds-pill--plan), first among the header's tools. It is a ds-ph__tool, so it folds with them under 640
   (as on the workbench and Android), where the "…" sheet's "Show the plan" row stands for it. */
#cp-plan-slot{display:contents}
/* Planning, where the pill is folded (the phone's sheet): the shared ds-sheet__info line, its words the pill's (F334, F340). */
#cp-plan-info[hidden]{display:none}
#cp-aside .ds-composer{margin:0 var(--s-3)}
#cp-aside .ds-composer__text{min-height:calc(var(--s-6) * 3);max-height:30vh}
#cp-aside .cp-aside-q{margin:0 var(--s-3);padding-bottom:var(--s-2);border-bottom:1px solid var(--line);color:var(--t2);white-space:pre-wrap;word-break:break-word;max-height:20vh;overflow:auto}
#cp-aside .cp-aside-a{margin:var(--s-2) var(--s-3) 0;max-height:46vh;overflow:auto;font-size:14px;line-height:1.6;color:var(--t1);word-break:break-word;user-select:text}
#cp-aside .cp-aside-a:not(.ds-md){white-space:pre-wrap}
#cp-aside .cp-aside-wait{display:flex;align-items:center;gap:var(--s-2);margin:var(--s-2) var(--s-3) 0}
#cp-aside .cp-aside-err{margin:var(--s-2) var(--s-3) 0;padding:var(--s-2);border-radius:var(--r-ctl);background:var(--bad-dim);color:var(--bad)}
#cp-aside .cp-aside-row{display:flex;align-items:center;justify-content:flex-end;gap:var(--s-2);padding:var(--s-3) var(--s-3) 0}
#cp-aside .cp-aside-note{flex:1;min-width:0}
@media not all and (max-width:640px){#cp-aside{left:0;right:0;margin-inline:auto;width:min(520px,calc(100vw - var(--s-6) * 2));border:1px solid var(--line-2);bottom:var(--s-4);border-radius:var(--r-sheet)}#cp-aside .ds-sheet__grab{display:none}}
/* Part of a factory: a row under the header that opens the live graph. */
#cp-factory.ds-row{font-family:var(--sans);height:auto;min-height:var(--h-ctl);border-radius:0;padding:var(--s-1) var(--s-3);border-bottom:1px solid var(--line);color:var(--t2);flex:none}
#cp-factory b{color:var(--t1);font-weight:500}
/* A column, so a widget docked to this chat can sit above the conversation
   (crundi-widgets.js puts it there), exactly as it does in the workbench; 900
   or wider (wf-docked--side) a row, the dock beside the messages. */
#cp-body{flex:1;min-height:0;position:relative;display:flex;flex-direction:column}
#cp-body.wf-docked--side{flex-direction:row}
#cp-chat{flex:1 1 0;min-height:0;min-width:0;position:relative}
/* A parked chat (redesign-4.md 3.2): #cp-body is the card's host (ds-pk-host), #cp-chat its transcript (ds-pk-log), and
   #cp-pk the shared parked card (ds-pk) in the composer's place; the peek strip (ds-pk-strip) sits above the chat
   body's composer while peeking. All their looks are the design system's (ds.css); here only where they hide. */
#cp-pk[hidden],#cp-pk-strip[hidden]{display:none}
#cp-pk.ds-pk{margin-bottom:calc(var(--s-2) + env(safe-area-inset-bottom))}
/* Every icon in the app is an inline SVG sized by this one rule. The main
   page has it; without it here a widget's icon filled the whole bubble. */
.ic{width:1em;height:1em;display:inline-block;vertical-align:-0.125em;flex-shrink:0;pointer-events:none}
#cp-note{position:absolute;inset:0;display:none;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:28px;text-align:center;color:var(--text-secondary);font-size:14px;line-height:1.5;background:var(--bg-primary)}
#cp-note.on{display:flex}
#cp-file{position:absolute;inset:0;display:none;flex-direction:column;background:var(--bg-primary);z-index:5}
#cp-file.on{display:flex}
#cp-file-head{display:flex;align-items:center;gap:8px;padding:8px 10px;border-bottom:1px solid var(--border);background:var(--bg-secondary)}
#cp-file-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:500 12px var(--mono,monospace);color:var(--text-primary);direction:rtl;text-align:left}
#cp-file-head button{flex:none;padding:6px 10px;border-radius:8px;border:1px solid var(--border);background:var(--bg-card);color:var(--text-primary);font-size:12px;cursor:pointer}
#cp-file-body{flex:1;min-height:0;overflow:auto;-webkit-overflow-scrolling:touch}
#cp-file-body pre{margin:0;padding:12px;font:12px/1.5 var(--mono,monospace);color:var(--text-primary);white-space:pre;tab-size:2}
#cp-file-body img{display:block;max-width:100%;margin:12px auto;background:repeating-conic-gradient(var(--bg-secondary) 0 25%,var(--bg-card) 0 50%) 0 0/16px 16px}
#cp-file-body .msg{padding:28px;text-align:center;color:var(--text-secondary);font-size:13px;line-height:1.5}
#cp-note b{color:var(--text-primary);font-size:16px;font-weight:650}
#cp-toast{position:fixed;left:50%;bottom:calc(86px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:1003;max-width:86vw;padding:var(--s-2) var(--s-3);border-radius:var(--r-ctl);background:var(--bg2);border:1px solid var(--line-2);color:var(--t1);font-size:13px;opacity:0;pointer-events:none;transition:opacity .2s}
#cp-toast.on{opacity:1}
#cp-toast.error{border-color:var(--bad)}
@media (prefers-reduced-motion:reduce){#cp-toast{transition:none}}
/* A secret Claude is asking for. It sits over the top of the chat, where it
   cannot be missed: an unanswered one times out and fails the work. */
#cp-ask{flex:none;display:none;flex-direction:column;gap:var(--s-2);padding:var(--s-2);background:var(--bg1);border-bottom:1px solid var(--line);max-height:60vh;overflow:auto}
#cp-ask.on{display:flex}
.cp-ask-card{border:1px solid var(--warn);background:var(--warn-dim);border-radius:var(--r-card);padding:var(--s-3)}
.cp-ask-card .ds-t-desc{margin-top:var(--s-1)}
.cp-ask-cmd{font-family:var(--mono);font-size:12px;background:var(--bg0);border:1px solid var(--line-2);border-radius:var(--r-ctl);padding:var(--s-2);margin-top:var(--s-2);white-space:pre-wrap;word-break:break-word;max-height:28vh;overflow:auto}
.cp-ask-row{display:flex;gap:var(--s-2);margin-top:var(--s-3);flex-wrap:wrap}
.cp-ask-row .ds-field{flex:1;min-width:112px;height:var(--h-ctl)}
/* A PIN reads as six spaced digits; a passphrase as typed. */
.cp-ask-row .cp-pin{letter-spacing:3px}
.cp-ask-err{color:var(--bad);margin-top:var(--s-2)}
</style>
</head>
<body data-version="${esc(version)}">
<div id="cp">
  <div id="cp-head" class="ds ds-ph shl-cph">
    <button class="ds-ib" id="cp-back" type="button" aria-label="Back" title="Back">${I('chevron-left')}</button>
    <span id="cp-mark" class="ds-pic ds-pic--24" aria-hidden="true"></span>
    <div class="cp-names"><div class="cp-trow"><span id="cp-chic" class="cp-chic" aria-hidden="true" hidden></span><span id="cp-title" class="ds-ph__title">Crundi</span><span id="cp-by" class="ds-ph__mark" hidden title="You named this. Claude will not rename it." aria-label="You named this. Claude will not rename it.">${I('pencil')}</span></div><div id="cp-sub"><span id="cp-dot" class="ds-dot" hidden></span><span id="cp-proj"></span><span id="cp-time" class="cp-time ds-mono" aria-live="off" hidden></span></div></div>
    <div class="ds-ph__tools">
      <span id="cp-plan-slot"></span>
      ${agBtn('agent', 'network', 'Agents')}
      ${agBtn('task', 'terminal', 'Background commands')}
      <button class="ds-ib ds-ib--count ds-ph__tool" id="cp-secrets" type="button" aria-label="Secrets for this chat" title="Secrets for this chat" hidden>${I('key')}<span class="ds-ib__n"></span></button>
      <button class="ds-ib ds-ph__tool" id="cp-font" type="button" aria-label="Text size" title="Text size" aria-haspopup="menu" aria-expanded="false">Aa</button>
      <button class="ds-ib ds-ph__fold" id="cp-more" type="button" aria-label="More" title="More" aria-haspopup="true" aria-expanded="false">${I('more')}<span id="cp-mk" class="ds-dot ds-dot--rail cp-mk" aria-hidden="true" hidden></span></button>
    </div>
    <div id="cp-conn" class="ds-reconn" hidden></div><span class="cp-live" id="cp-conn-say" role="status" aria-live="polite"></span>
  </div>
  <div id="cp-ask" class="ds" role="alert"></div>
  <button id="cp-factory" class="ds ds-row ds-row--click" type="button" hidden>${I('factory')}<span class="ds-t-desc">Part of a factory · <b>Open the live graph</b></span></button>
  <div id="cp-body">
    <div id="cp-chat" class="chat-mount"></div>
    <div id="cp-pk" hidden></div>
    <div id="cp-note" role="status"></div>
    <div id="cp-file" role="dialog" aria-label="File">
      <div id="cp-file-head"><span id="cp-file-name"></span><button type="button" id="cp-file-save">Download</button><button type="button" id="cp-file-close">Close</button></div>
      <div id="cp-file-body"></div>
    </div>
  </div>
</div>
<div id="cp-menu" class="ds ds-menu" role="menu" aria-label="Chat" hidden>${menuItems}</div>
<div id="cp-sheet" class="ds ds-sheet" role="dialog" aria-modal="true" aria-labelledby="cp-sheet-t" hidden><div class="ds-sheet__grab"></div><div class="ds-sheet__title" id="cp-sheet-t">Chat</div><div class="ds-sheet__info" id="cp-plan-info" hidden></div>${sheetRows}</div>
<div id="cp-font-menu" class="ds ds-menu" role="menu" aria-label="Text size" hidden><div class="ds-menu__title">Text size</div><div class="ds-menu__desc" id="cp-font-now">13 px</div><button type="button" class="ds-mi" role="menuitem" data-font="-1" title="Smaller text">${I('minus')}<span class="ds-mi__body"><span class="ds-mi__title">A−</span></span><span class="ds-mi__value ds-mono cp-font-v"></span></button><button type="button" class="ds-mi" role="menuitem" data-font="1" title="Larger text">${I('plus')}<span class="ds-mi__body"><span class="ds-mi__title">A+</span></span><span class="ds-mi__value ds-mono cp-font-v"></span></button><div class="ds-menu__sep" role="separator"></div><button type="button" class="ds-mi" role="menuitem" data-font="0">${I('rotate-ccw')}<span class="ds-mi__body"><span class="ds-mi__title">Reset to 13 px</span></span></button></div>
<div id="cp-font-sheet" class="ds ds-sheet" role="dialog" aria-modal="true" aria-labelledby="cp-font-sheet-t" hidden><div class="ds-sheet__grab"></div><div class="ds-sheet__title" id="cp-font-sheet-t">Text size · 13 px</div><button type="button" class="ds-sheet__row" data-font="-1" title="Smaller text">${I('minus')}<span>A−</span><span class="ds-sheet__value ds-mono cp-font-v"></span></button><button type="button" class="ds-sheet__row" data-font="1" title="Larger text">${I('plus')}<span>A+</span><span class="ds-sheet__value ds-mono cp-font-v"></span></button><button type="button" class="ds-sheet__row" data-font="0">${I('rotate-ccw')}<span>Reset to 13 px</span></button></div>
<div id="cp-aside" class="ds ds-sheet" role="dialog" aria-modal="true" aria-labelledby="cp-aside-t" hidden><div class="ds-sheet__grab"></div><div class="ds-sheet__title" id="cp-aside-t">Ask on the side</div><div id="cp-aside-body"></div></div>
<div id="cp-toast" class="ds" role="status"></div>
<script src="/vendor/crundi-icons.js?v=${esc(tag('crundi-icons.js'))}"></script>
<script src="/vendor/crundi-ds.js?v=${esc(tag('crundi-ds.js'))}"></script>
<script src="/vendor/crundi-voice.js?v=${esc(tag('crundi-voice.js'))}"></script>
<script src="/vendor/claude-chat.js?v=${esc(tag('claude-chat.js'))}"></script>
<script src="/vendor/crundi-chat-icons.js?v=${esc(tag('crundi-chat-icons.js'))}"></script>
<script src="/vendor/crundi-chat-homepool.js?v=${esc(tag('crundi-chat-homepool.js'))}"></script>
<script src="/vendor/crundi-widgets.js?v=${esc(tag('crundi-widgets.js'))}"></script>
<script src="/vendor/crundi-native-widgets.js?v=${esc(tag('crundi-native-widgets.js'))}"></script>
<script src="/vendor/crundi-secret-lock.js?v=${esc(tag('crundi-secret-lock.js'))}"></script>
<script src="/vendor/crundi-chat-secrets.js?v=${esc(tag('crundi-chat-secrets.js'))}"></script>
<script src="/vendor/crundi-pc-pull.js?v=${esc(tag('crundi-pc-pull.js'))}"></script>
<script src="/vendor/crundi-factory-cards.js?v=${esc(tag('crundi-factory-cards.js'))}"></script>
<script src="/vendor/crundi-chat-page.js?v=${esc(tag('crundi-chat-page.js'))}"></script>
</body>
</html>`;
}
