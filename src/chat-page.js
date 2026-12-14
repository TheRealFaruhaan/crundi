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

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * @param {{ version: string, rootCss: string, dsCss?: string, tag: (file: string) => string }} o
 *   rootCss is the main page's :root block, so both pages share one palette
 *   and a change to it reaches both. dsCss is the design system's stylesheet
 *   (src/design-system.js): inert until this page uses its classes.
 */
export function getChatPageHtml({ version, rootCss, dsCss = '', tag }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover, interactive-widget=resizes-content">
<meta name="theme-color" content="#0a0a0f">
<title>Crundi</title>
<link rel="icon" href="/assets/icon_32x32.png">
<style>
${rootCss}
${dsCss}
*{box-sizing:border-box}
html,body{margin:0;height:100%;background:var(--bg-primary);color:var(--text-primary);font-family:-apple-system,"Segoe UI",system-ui,sans-serif;-webkit-text-size-adjust:100%;overscroll-behavior:none}
::-webkit-scrollbar{width:6px;height:6px}::-webkit-scrollbar-track{background:transparent}::-webkit-scrollbar-thumb{background:var(--border);border-radius:3px}::-webkit-scrollbar-thumb:hover{background:var(--text-muted)}
button{font:inherit;color:inherit}
#cp{display:flex;flex-direction:column;height:100dvh;min-height:0}
#cp-factory{display:block;width:100%;text-align:left;padding:7px 12px;background:rgba(99,102,241,.12);color:var(--text-secondary);border:0;border-bottom:1px solid var(--border-subtle);font:inherit;font-size:.82rem;cursor:pointer;flex:none}#cp-factory b{color:var(--accent-hover,#818cf8);font-weight:600}#cp-factory[hidden]{display:none}
#cp-head{display:flex;align-items:center;gap:10px;padding:calc(8px + env(safe-area-inset-top)) 10px 8px;background:var(--bg-secondary);border-bottom:1px solid var(--border-subtle);flex:none}
.cp-btn{width:38px;height:38px;flex:none;display:inline-flex;align-items:center;justify-content:center;border:0;border-radius:50%;background:transparent;cursor:pointer;color:var(--text-secondary)}
.cp-btn:active{background:var(--bg-hover)}
/* Secrets pre-authorised for this chat (crundi-chat-secrets.js): a lock in
   the header when there is room, a line in the menu when there is not. */
#cp-lock{display:none;position:relative}
#cp-lock.on{color:var(--yellow)}
#cp-lock b{position:absolute;top:4px;right:3px;min-width:14px;height:14px;border-radius:7px;background:var(--yellow);color:#000;font-size:10px;line-height:14px;font-weight:700}
#cp-lock b:empty{display:none}
@media (min-width:600px){#cp-lock.ok{display:inline-flex}#cp-menu [data-do="secrets"]{display:none!important}}
/* A chat on a PC: "bring changes back" (crundi-pc-pull.js). In the header when
   there is room, in the menu when there is not, as the lock is. */
#cp-pc{display:none;color:var(--green)}
#cp-pc.off{color:var(--text-muted)}
#cp-pc.busy{opacity:.6;cursor:progress}
@media (min-width:600px){#cp-pc.ok{display:inline-flex}#cp-menu [data-do="pull"]{display:none!important}}
.cp-btn svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
#cp-mark{width:38px;height:38px;flex:none;border-radius:12px;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:15px;letter-spacing:.3px;color:#fff;background:var(--bg-tertiary)}
#cp-mark img{width:100%;height:100%;object-fit:cover;border-radius:12px;display:block}
#cp-names{flex:1;min-width:0;line-height:1.25}
#cp-title{font-size:15px;font-weight:650;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
/* Who named the chat (capability 'title-by'): a small pencil after a title the
   person typed, which Claude leaves alone. "Let Claude name it" is in the menu. */
#cp-trow{display:flex;align-items:center;gap:5px;min-width:0}
#cp-by{flex:none;display:inline-flex;color:var(--text-muted)}
#cp-by[hidden]{display:none}
#cp-by svg{width:12px;height:12px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
#cp-sub{font-size:12px;color:var(--text-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:flex;align-items:center;gap:6px}
#cp-dot{width:7px;height:7px;border-radius:50%;background:var(--text-muted);flex:none}
#cp-dot.working{background:var(--amber);animation:cp-pulse 1.2s ease-in-out infinite}
#cp-dot.needs-input{background:var(--accent-hover)}
#cp-dot.idle{background:var(--green)}
@keyframes cp-pulse{50%{opacity:.35}}
/* A column, so a panel docked to this chat can sit above the conversation
   (crundi-widgets.js puts it there), exactly as it does in the workbench. */
#cp-body{flex:1;min-height:0;position:relative;display:flex;flex-direction:column}
#cp-chat{flex:1 1 0;min-height:0;min-width:0;position:relative}
/* Every icon in the app is an inline SVG sized by this one rule. The main
   page has it; without it here a panel's icon filled the whole bubble. */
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
#cp-note button{padding:9px 18px;border-radius:8px;border:1px solid var(--accent);background:var(--accent);color:#fff;cursor:pointer}
#cp-menu{position:absolute;right:8px;top:calc(52px + env(safe-area-inset-top));z-index:30;display:none;min-width:190px;padding:6px;background:var(--bg-tertiary);border:1px solid var(--border);border-radius:var(--radius);box-shadow:var(--shadow-md)}
#cp-menu.on{display:block}
#cp-menu button{display:block;width:100%;padding:10px 12px;border:0;border-radius:var(--radius-sm);background:transparent;text-align:left;font-size:14px;cursor:pointer}
#cp-menu button:active{background:var(--bg-hover)}
#cp-menu button[disabled]{color:var(--text-muted);cursor:default}
#cp-toast{position:fixed;left:50%;bottom:calc(86px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:40;max-width:86vw;padding:9px 14px;border-radius:8px;background:var(--bg-tertiary);border:1px solid var(--border);font-size:13px;opacity:0;pointer-events:none;transition:opacity .2s}
#cp-toast.on{opacity:1}
#cp-toast.error{border-color:var(--red)}
/* A secret Claude is asking for. It sits over the top of the chat, where it
   cannot be missed: an unanswered one times out and fails the work. */
#cp-ask{flex:none;display:none;flex-direction:column;gap:8px;padding:10px;background:var(--bg-secondary);border-bottom:1px solid var(--border);max-height:60vh;overflow:auto}
#cp-ask.on{display:flex}
.cp-ask-card{border:1px solid var(--yellow);background:var(--yellow-dim);border-radius:var(--radius);padding:12px}
.cp-ask-head{font-weight:650;font-size:14px}
.cp-ask-why{font-size:12.5px;color:var(--text-secondary);margin-top:4px;line-height:1.4}
.cp-ask-cmd{font-family:var(--mono);font-size:12px;background:var(--bg-primary);border:1px solid var(--border);border-radius:var(--radius-sm);padding:8px;margin-top:8px;white-space:pre-wrap;word-break:break-word;max-height:28vh;overflow:auto}
.cp-ask-row{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}
.cp-ask-row button{padding:9px 16px;border-radius:8px;border:1px solid var(--border);background:var(--bg-tertiary);cursor:pointer;font-size:14px}
.cp-ask-row button.go{background:var(--accent);border-color:var(--accent);color:#fff}
.cp-ask-row input{flex:1;min-width:110px;padding:9px 10px;border-radius:8px;border:1px solid var(--border);background:var(--bg-primary);color:var(--text-primary);font:inherit;font-size:16px;letter-spacing:3px}
.cp-ask-row input.pass{letter-spacing:normal}
.cp-ask-err{color:var(--red);font-size:12.5px;margin-top:6px}
/* Reconnecting: a thin line under the header, as on the main page. Waits a
   moment so a blip shows nothing; amber and moving while it tries, red when
   the device is offline, a moment of green when it is back. The words are for
   screen readers. */
#cp-conn{position:relative;height:2px;margin-top:-2px;overflow:hidden;flex:none;opacity:0;pointer-events:none;z-index:2}
#cp-conn i{position:absolute;top:0;bottom:0;left:-40%;width:40%;background:linear-gradient(90deg,transparent,#f59e0b,transparent);animation:cp-sweep 1.4s ease-in-out infinite}
#cp-conn span{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
#cp-conn.on{animation:cp-connin .3s ease 1.2s both}
#cp-conn.offline i{left:0;width:100%;background:#ef4444;opacity:.75;animation:none}
#cp-conn.back{opacity:1;animation:cp-connback 1.6s ease forwards}
#cp-conn.back i{left:0;width:100%;background:#10b981;animation:none}
@keyframes cp-sweep{from{left:-40%}to{left:100%}}
@keyframes cp-connin{from{opacity:0}to{opacity:1}}
@keyframes cp-connback{0%,50%{opacity:1}100%{opacity:0}}
@media (prefers-reduced-motion:reduce){#cp-dot.working{animation:none}#cp-conn i{left:0;width:100%;animation:none;opacity:.8}#cp-conn.back{animation:none;opacity:0}}
</style>
</head>
<body data-version="${esc(version)}">
<div id="cp">
  <div id="cp-head">
    <button class="cp-btn" id="cp-back" type="button" aria-label="Back"><svg viewBox="0 0 24 24"><path d="M19 12H5M11 6l-6 6 6 6"/></svg></button>
    <div id="cp-mark" aria-hidden="true"></div>
    <div id="cp-names"><div id="cp-trow"><div id="cp-title">Crundi</div><span id="cp-by" hidden title="You named this. Claude will not rename it." aria-label="You named this. Claude will not rename it."><svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg></span></div><div id="cp-sub"><span id="cp-dot"></span><span id="cp-proj"></span></div></div>
    <button class="cp-btn" id="cp-pc" type="button" aria-label="Bring changes back from the PC" title="Bring changes back from the PC"><svg viewBox="0 0 24 24"><line x1="22" y1="12" x2="2" y2="12"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/><line x1="6" y1="16" x2="6.01" y2="16"/><line x1="10" y1="16" x2="10.01" y2="16"/></svg></button>
    <button class="cp-btn" id="cp-lock" type="button" aria-label="Secrets for this chat" title="Secrets for this chat"><svg viewBox="0 0 24 24"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg><b></b></button>
    <button class="cp-btn" id="cp-more" type="button" aria-label="More" aria-haspopup="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="12" cy="19" r="1.4"/></svg></button>
  </div>
  <div id="cp-conn"><i></i><span role="status" aria-live="polite"></span></div>
  <div id="cp-ask" role="alert"></div>
  <button id="cp-factory" type="button" hidden>Part of a factory · <b>Open the live graph</b></button>
  <div id="cp-body">
    <div id="cp-chat" class="chat-mount"></div>
    <div id="cp-note" role="status"></div>
    <div id="cp-file" role="dialog" aria-label="File">
      <div id="cp-file-head"><span id="cp-file-name"></span><button type="button" id="cp-file-save">Download</button><button type="button" id="cp-file-close">Close</button></div>
      <div id="cp-file-body"></div>
    </div>
  </div>
</div>
<div id="cp-menu" role="menu">
  <button type="button" data-do="plan" role="menuitem" style="display:none">Show the plan</button>
  <button type="button" data-do="rename" role="menuitem">Rename chat</button>
  <button type="button" data-do="autotitle" role="menuitem" style="display:none">Let Claude name it</button>
  <button type="button" data-do="secrets" role="menuitem" style="display:none">Secrets for this chat</button>
  <button type="button" data-do="pull" role="menuitem" style="display:none">Bring changes back</button>
  <button type="button" data-do="stop" role="menuitem">Stop Claude</button>
  <button type="button" data-do="open" role="menuitem">Open in Crundi</button>
</div>
<div id="cp-toast" role="status"></div>
<script src="/vendor/crundi-mini.js?v=${esc(tag('crundi-mini.js'))}"></script>
<script src="/vendor/crundi-voice.js?v=${esc(tag('crundi-voice.js'))}"></script>
<script src="/vendor/claude-chat.js?v=${esc(tag('claude-chat.js'))}"></script>
<script src="/vendor/crundi-widgets.js?v=${esc(tag('crundi-widgets.js'))}"></script>
<script src="/vendor/crundi-secret-lock.js?v=${esc(tag('crundi-secret-lock.js'))}"></script>
<script src="/vendor/crundi-chat-secrets.js?v=${esc(tag('crundi-chat-secrets.js'))}"></script>
<script src="/vendor/crundi-pc-pull.js?v=${esc(tag('crundi-pc-pull.js'))}"></script>
<script src="/vendor/crundi-chat-page.js?v=${esc(tag('crundi-chat-page.js'))}"></script>
</body>
</html>`;
}
