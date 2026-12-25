// The Cru set of the browser self-check (docs/build/redesign-5.md 6.3): Cru's frames on the main page, in a real
// browser, at 1440, 1348, 1347, 1300, 1280, 1279, 1024, 641, 640, 390 and 360. Run by scripts/ui-self-check.mjs <port> --cru against a
// seeded dev Crundi (node scripts/ui-capture.mjs seed, then serve), signing in with the dev instance's own key.
//
// The browser drawer lives only in the PC app (window.api.wbrowser): the page is written again with a stand-in for
// it, so the drawer lays out in Chrome (D9). Cru is the real crundi-voice.js, with the frames' contract (1.1).
//
// It checks: the floating frame at 10, 52, 400 x 600; docked, a 380 column at the window's edge; with the drawer,
// the two side by side (drawer left of Cru, no overlap, each full height, splitters 6); wherever the drawer is open
// and Cru cannot dock beside it (1279, 1280, 1300, 1347) Cru floats and is told why ('browser'), and at 1348 it docks;
// the phone's Back at 10, 10 with a 40 area and no close; the dock toggle kept on this device and the move done by
// setForm; the docked header on the tab rows' line; the usage dialog from the rings above floating Cru, focus back on
// the rings when it closes; Esc and Back giving focus to the mark, docked Esc to the workbench; the splitter as a
// separator the arrow keys move; the mark's words; nothing drawn while idle (requestAnimationFrame counted between
// 1 s and 3 s after Cru opened, and no running animation). Pictures go to <out>/p5-r2-shell-*.png when an out folder
// is given.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

// The stand-ins, put first in the page's head (one line each: they go into the page as a string).
const DRAWER_STUB = 'window.api = Object.assign(window.api || {}, { wbrowser: { drawer: new Proxy({}, { get: function (t, k) { if (k === "pw") return null; return function () { return Promise.resolve({}); }; } }) } });';
const IDLE_PROBE = 'window.__raf = 0; (function () { var r = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = function (f) { return r(function (t) { window.__raf++; f(t); }); }; })();';
// A stand-in microphone (a silent stream), voice settings that say voice works and a listening stream that stays open,
// so Cru opens listening (out of keyboard mode, not Unavailable or Offline) on a machine with no microphone and no
// Deepgram or Claude key (this server's headless browser). window.__cut: every new stream fails; __realVoice: keyboard
// mode's socket goes to the server itself.
const VOICE_STUB = '(function () { var md = navigator.mediaDevices || (navigator.mediaDevices = {}); md.getUserMedia = function () { var C = window.AudioContext || window.webkitAudioContext; return Promise.resolve(new C().createMediaStreamDestination().stream); }; var f = window.fetch.bind(window); window.fetch = function (u, o) { var p = f(u, o); if (!/\\/api\\/voice\\/settings$/.test(String(u && u.url || u)) || (o && o.method && o.method !== "GET")) return p; return p.then(function (r) { return r.clone().json().then(function (j) { if (j && typeof j === "object") { j.deepgramKeySet = true; j.anthropicKeySet = true; } return new Response(JSON.stringify(j), { status: r.status, headers: { "Content-Type": "application/json" } }); }, function () { return r; }); }); }; var W = window.WebSocket; window.WebSocket = function (u, pr) { if (!/\\/api\\/voice\\/listen/.test(String(u)) || (window.__realVoice && !window.__cut)) return pr === undefined ? new W(u) : new W(u, pr); var w = { url: String(u), readyState: 0, binaryType: "arraybuffer", send: function () {}, close: function () { this.readyState = 3; }, addEventListener: function () {}, removeEventListener: function () {} }; (window.__voiceWs = window.__voiceWs || []).push(w); setTimeout(function () { if (w.readyState) return; if (window.__cut) { w.readyState = 3; if (w.onclose) w.onclose(); return; } w.readyState = 1; if (w.onopen) w.onopen(); if (w.onmessage) w.onmessage({ data: JSON.stringify({ type: "ready", echoFilter: true }) }); }, 5); return w; }; window.WebSocket.prototype = W.prototype; window.WebSocket.OPEN = 1; window.WebSocket.CLOSED = 3; window.WebSocket.CONNECTING = 0; window.WebSocket.CLOSING = 2; })();';
// Cru's live screen without a voice server: what window.__screen holds is what GET /api/voice/screen answers.
const SCREEN_STUB = 'window.__screen = null; (function () { var f = window.fetch.bind(window); window.fetch = function (u, o) { var p = String(u && u.url || u); if (/\\/api\\/voice\\/screen(\\/|$)/.test(p)) { (window.__screenPosts = window.__screenPosts || []).push(p.replace(/^.*screen/, "")); return Promise.resolve(new Response(JSON.stringify({ ok: true, screen: window.__screen }), { status: 200, headers: { "Content-Type": "application/json" } })); } return f(u, o); }; })();';
// Counts Cru's opens and setForm's moves, so a dock or float is seen to move the live session, not reopen it.
const MOVE_PROBE = 'window.addEventListener("crundi-voice-open", function () { window.__cruOpens = (window.__cruOpens || 0) + 1; }); document.addEventListener("DOMContentLoaded", function () { var V = window.CrundiVoice; if (V && V.setForm) { var f = V.setForm; V.setForm = function () { window.__cruMoves = (window.__cruMoves || 0) + 1; return f.apply(V, arguments); }; } });';

/**
 * h: the browser module's handle wrapper. base: http://127.0.0.1:<port>. key: the dev instance's API key.
 * project: the seeded project's folder. out: a folder for the pictures, or ''.
 */
export async function runCruSet({ h, base, apiKey, project, out = '' }) {
  const results = [];
  const push = (what, okv, detail) => { results.push([what, !!okv, detail]); console.log((okv ? '  PASS  ' : '  FAIL  ') + what + (okv || !detail ? '' : '\n        ' + detail)); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const signIn = async () => {
    const a = await (await fetch(base + '/api/auth/local', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: apiKey }) })).json();
    if (!a.ok) throw new Error('sign-in refused: ' + (a.error || 'unknown'));
    return a;
  };
  const first = await signIn();
  await fetch(base + '/api/whatsnew/seen', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + first.token }, body: '{}' }).catch(() => {});
  let n = 0;

  // A page at a width, signed in, with the stand-ins, Cru's dock choice and the drawer as asked.
  async function page(width, height, { dock = false, drawer = false } = {}, fn) {
    const k = 'cru-' + (++n);
    const mobile = width <= 640;
    const o = await h.handle({ type: 'browserOpen', key: k, url: base + '/dev/null-cru-start', width, height, mobile, dpr: mobile ? 2 : 1 });
    if (!o.ok) throw new Error('could not open a page: ' + o.error);
    // The module answers a value other than a string as its JSON: it is read back here.
    const ev = async (code) => {
      const r = await h.handle({ type: 'browserEval', key: k, code });
      if (!r.ok) throw new Error('page script failed: ' + r.error + '\n' + code.slice(0, 160));
      try { return JSON.parse(r.result); } catch { return r.result; }
    };
    try {
      const me = await signIn();
      await ev('localStorage.clear(); localStorage.setItem("crundi_token", ' + JSON.stringify(me.token) + '); localStorage.setItem("crundi_refresh", ' + JSON.stringify(me.refreshToken) + '); localStorage.setItem("crundi_last_project", ' + JSON.stringify(project.toLowerCase()) + ');'
        + (dock ? ' localStorage.setItem("crundi_cru_dock", "1");' : '') + ' "ok"');
      const head = '<script>' + IDLE_PROBE + VOICE_STUB + SCREEN_STUB + (drawer ? DRAWER_STUB : '') + MOVE_PROBE + '</scr' + 'ipt>';
      await ev('fetch("/").then(function (r) { return r.text(); }).then(function (html) {'
        + ' html = html.replace("<head>", "<head>" + ' + JSON.stringify(head) + ');'
        + ' document.open(); document.write(html); document.close(); return "ok"; })');
      const until = async (code, what, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { if ((await ev(code)) === true) return; await sleep(150); } throw new Error('timed out waiting for ' + what); };
      await until('!!document.querySelector("#app.visible") && !!document.getElementById("shl-mark") && !!window.CrundiVoice && document.getElementById("shl-mark").title !== ""', 'the app');
      await sleep(600);
      if (drawer) {
        await until('getComputedStyle(document.getElementById("brd-toggle")).display !== "none"', 'the drawer button');
        await ev('document.getElementById("brd-toggle").click(); "ok"');
        await until('!document.getElementById("brd").classList.contains("brd-closed")', 'the drawer');
        await sleep(300);
      }
      return await fn({ ev, k, until });
    } finally {
      await h.handle({ type: 'browserClose', key: k }).catch(() => {});
    }
  }
  const rect = (sel) => '(function (e) { if (!e || e.hidden) return null; var r = e.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), r: Math.round(r.right), b: Math.round(r.bottom) }; })(document.querySelector(' + JSON.stringify(sel) + '))';
  const state = '({ float: ' + rect('#shl-cru-float') + ', dock: ' + rect('#shl-cru-dock') + ', split: ' + rect('#shl-cru-split') + ', phone: ' + rect('#shl-cru-phone') + ', brd: ' + rect('#brd:not(.brd-closed)') + ', brdSplit: ' + rect('#brd-split:not(.brd-closed)')
    + ', back: ' + rect('#shl-cru-back') + ', top: Math.round(document.getElementById("topbar").getBoundingClientRect().bottom), vw: innerWidth, vh: innerHeight'
    + ', open: document.getElementById("shl-mark").classList.contains("is-open"), isFloat: document.getElementById("shl-mark").classList.contains("is-float")'
    + ', why: (document.querySelector(".shl-cru:not([hidden]) .shl-cru__host") || {}).dataset ? (document.querySelector(".shl-cru:not([hidden]) .shl-cru__host").dataset.why || "") : ""'
    + ', dockTitle: (document.querySelector(".shl-cru:not([hidden]) .crv-dockb:not([hidden])") || {}).title || ""'
    + ', closeIn: !!document.querySelector(".shl-cru:not([hidden]) .crv-close"), cruOpen: window.CrundiVoice.isOpen === true, wb: ' + rect('.terminal-area') + ' })';
  const openCru = async (ev) => { await ev('document.getElementById("shl-mark").click(); "ok"'); await sleep(400); return ev(state); };
  const idle = async (ev) => {
    await sleep(1000);
    const a = await ev('window.__raf'); await sleep(2000); const b = await ev('window.__raf');
    const anims = await ev('document.getAnimations().filter(function (x) { return x.playState === "running"; }).map(function (x) { var t = x.effect && x.effect.target; return (x.animationName || "") + " on " + (t ? (t.id || t.className || t.tagName) : "?"); }).join(", ")');
    return { frames: b - a, anims };
  };
  const shot = async (k, name) => {
    if (!out) return;
    const r = await h.handle({ type: 'browserScreenshot', key: k });
    if (r.ok) { mkdirSync(out, { recursive: true }); writeFileSync(join(out, name), Buffer.from(r.data, 'base64')); }
  };
  const near = (a, b, d = 1) => Math.abs(a - b) <= d;
  // A key pressed where focus is (the headless module types text only): Cru and the shell read e.key alone.
  const key = (name) => '(function (t) { t.dispatchEvent(new KeyboardEvent("keydown", { key: ' + JSON.stringify(name) + ', bubbles: true, cancelable: true })); return "ok"; })(document.activeElement || document.body)';
  const focusIs = 'document.activeElement ? (document.activeElement.id || document.activeElement.className || document.activeElement.tagName) : ""';

  // ─── Floating (3.2) at 1440 ───
  await page(1440, 900, {}, async ({ ev, k }) => {
    const s = await openCru(ev);
    push('1440: the mark opens Cru floating, 400 x 600 at 10, 52', s.float && s.float.x === 10 && s.float.y === 52 && s.float.w === 400 && s.float.h === 600, JSON.stringify(s.float));
    push('1440: the mark is pressed with the floating ring (is-open, is-float)', s.open && s.isFloat);
    const i = await idle(ev);
    push('1440 floating: nothing drawn while idle (no frame between 1 s and 3 s, no running animation)', i.frames === 0 && !i.anims, JSON.stringify(i));
    await shot(k, 'p5-r2-shell-1440-float.png');
    // The chat view (the owner, 18 Dec): no field, the chat under the header, the state's glow behind it.
    const cv = await ev('(function () { var o = document.querySelector("#shl-cru-float .crv"); var f = o.querySelector(".crv-field"), h = o.querySelector(".crv-head"), g = getComputedStyle(h, "::before"); return { chat: o.classList.contains("chat"), field: getComputedStyle(f).display, glow: g.backgroundImage, gh: g.height, chatTop: Math.round(o.querySelector(".crv-chat").getBoundingClientRect().top - h.getBoundingClientRect().bottom) }; })()');
    push('1440 chat view: no field, the chat right under the header, the state\'s glow behind it (96 high)', cv.chat && cv.field === 'none' && /radial-gradient/.test(cv.glow) && cv.gh === '96px' && cv.chatTop >= 0 && cv.chatTop <= 16, JSON.stringify(cv));
    // The usage dialog from the rings (O5, the voice view's field) goes above floating Cru, its scrim over Cru too
    // (F47); closed, focus is back on the rings (F61).
    await ev('document.querySelector("#shl-cru-float .crv-chatb").click(); "ok"'); await sleep(300);
    await ev('document.querySelector("#shl-cru-float .crv-disc").click(); "ok"'); await sleep(300);
    const u = await ev('(function () { var m = document.getElementById("usage-modal"), f = document.getElementById("shl-cru-float").getBoundingClientRect(); var at = document.elementFromPoint(Math.round(f.left + 30), Math.round(f.top + 300)); return { shown: m.classList.contains("visible"), over: !!at && (at === m || m.contains(at)), zm: getComputedStyle(m).zIndex, zc: getComputedStyle(document.getElementById("shl-cru-float")).zIndex }; })()');
    push('1440: the rings open the usage dialog above floating Cru, its scrim over Cru', u.shown && u.over && Number(u.zm) > Number(u.zc), JSON.stringify(u));
    await shot(k, 'p5-r2-shell-1440-usage-over-cru.png');
    await ev('document.getElementById("uc-close").click(); "ok"'); await sleep(200);
    const back = await ev('!!document.activeElement && document.activeElement.classList.contains("crv-disc")');
    push('  closed, focus is back on the rings', back === true, String(await ev(focusIs)));
    await ev('document.querySelector("#shl-cru-float .crv-chatb").click(); "ok"'); await sleep(200);
    // The dock button: kept on this device, and the move is setForm's.
    await ev('document.querySelector(".shl-cru:not([hidden]) .crv-dockb").click(); "ok"');
    await sleep(300);
    const d = await ev(state);
    push('1440: the dock button docks it, a 380 column at the window\'s edge, under the top bar, full height', d.dock && d.dock.r === 1440 && d.dock.w === 380 && d.dock.y === d.top && d.dock.b === d.vh && !d.float, JSON.stringify(d.dock));
    push('  and the choice is kept on this device (crundi_cru_dock)', String(await ev('localStorage.getItem("crundi_cru_dock")')) === '1');
    push('  and the live session moved (setForm), not reopened', (await ev('window.__cruMoves || 0')) === 1 && (await ev('window.__cruOpens')) === 1);
    push('  the mark is pressed, without the floating ring', d.open && !d.isFloat);
    // Docked, the hint sits just above the bottom bar (beside the mic), as in the voice view and on the phone app.
    const hp = await ev('(function () { var o = document.querySelector(".shl-cru-dock .crv"); if (!o) return null; var h = o.querySelector(".crv-hint").getBoundingClientRect(), b = o.querySelector(".crv-bot").getBoundingClientRect(), c = o.querySelector(".crv-chat").getBoundingClientRect(); return { hint: Math.round(h.bottom), bar: Math.round(b.top), chat: Math.round(c.bottom), shown: h.height > 0, st: o.getAttribute("data-st"), kb: o.classList.contains("kb") }; })()');
    push('  docked: the hint just above the bottom bar, under the conversation', !!hp && hp.shown && hp.hint <= hp.bar && hp.bar - hp.hint <= 4 && hp.chat <= hp.hint - 10, JSON.stringify(hp));
    // Unavailable (or Offline): no mic to hold, so no hint, as in the other forms and on the phone app (F78).
    const hu = await ev('(function () { var T = window.CrundiVoice._test, S = T.peek(), o = document.querySelector(".shl-cru-dock .crv"); S.blockedWhy = "No microphone"; T.render(); var r = { st: o.getAttribute("data-st"), h: o.querySelector(".crv-hint").getBoundingClientRect().height }; S.blockedWhy = ""; T.render(); r.back = o.querySelector(".crv-hint").getBoundingClientRect().height > 0; return r; })()');
    push('  docked and Unavailable: no hint; back when the mic is', hu.st === 'problem' && hu.h === 0 && hu.back, JSON.stringify(hu));
    await ev('document.getElementById("shl-mark").click(); "ok"'); await sleep(200);
    const c = await ev(state);
    push('1440: the mark closes a docked Cru too; the column goes and the workbench has the width back', !c.dock && !c.split && !c.open && c.wb && c.wb.r === 1440, JSON.stringify(c.wb));
  });

  // ─── Docked (3.3) at 1440, alone and with the drawer ───
  await page(1440, 900, { dock: true }, async ({ ev, k }) => {
    const s = await openCru(ev);
    push('1440 docked: a 380 column at the edge, its 6 splitter before it, the workbench beside', s.dock && s.dock.w === 380 && s.dock.r === 1440 && s.split && s.split.w === 6 && s.split.r === s.dock.x && s.wb && s.wb.r === s.split.x, JSON.stringify([s.split, s.dock, s.wb]));
    const i = await idle(ev);
    push('1440 docked: nothing drawn while idle', i.frames === 0 && !i.anims, JSON.stringify(i));
    await shot(k, 'p5-r2-shell-1440-dock.png');
    // The splitter: dragged left widens Cru; double-click gives 380 back.
    await h.handle({ type: 'browserMouse', key: k, action: 'drag', x: s.split.x + 3, y: 400, toX: s.split.x - 97, toY: 400 }).catch(() => null);
    await sleep(200);
    const w = await ev(state);
    const kept = await ev('localStorage.getItem("crundi_cru_w")');
    push('  its splitter widens it (kept as crundi_cru_w)', w.dock && w.dock.w > 380 && w.dock.w <= 560 && String(kept) === String(w.dock.w), JSON.stringify({ w: w.dock && w.dock.w, kept }));
    // The splitter for the keyboard and assistive tech (F22): a separator with its value; Left widens by 16, Home resets.
    const a1 = await ev('(function (e) { e.focus(); return { role: e.getAttribute("role"), now: Number(e.getAttribute("aria-valuenow")), tab: e.tabIndex }; })(document.getElementById("shl-cru-split"))');
    await ev(key('ArrowLeft')); await sleep(100);
    const w2 = (await ev(state)).dock.w, now2 = Number(await ev('document.getElementById("shl-cru-split").getAttribute("aria-valuenow")'));
    await ev(key('Home')); await sleep(100);
    const w3 = (await ev(state)).dock.w;
    push('  its splitter is a separator in the tab order with aria-valuenow; Left widens it 16, Home gives 380 back', a1.role === 'separator' && a1.tab === 0 && a1.now === w.dock.w && w2 === w.dock.w + 16 && now2 === w2 && w3 === 380, JSON.stringify({ a1, w2, now2, w3 }));
    // Esc in docked Cru gives the keys back to the workbench; the column stays (D16, F22, F61).
    await ev('document.querySelector("#shl-cru-dock .crv-menub").focus(); "ok"');
    await ev(key('Escape')); await sleep(200);
    const e1 = await ev('({ inWb: !!document.activeElement && document.activeElement !== document.body && !!document.activeElement.closest(".terminal-area"), docked: !document.getElementById("shl-cru-dock").hidden })');
    push('  Esc gives focus back to the workbench, and the column stays', e1.inWb && e1.docked, JSON.stringify(e1) + ' ' + (await ev(focusIs)));
  });
  await page(1440, 900, { dock: true, drawer: true }, async ({ ev, k }) => {
    const s = await openCru(ev);
    const ok = s.dock && s.brd && s.split && s.brdSplit && s.dock.r === 1440 && s.split.r === s.dock.x && s.brd.r === s.split.x && s.brdSplit.r === s.brd.x && s.wb.r === s.brdSplit.x
      && s.brd.y === s.top && s.dock.y === s.top && s.brd.b === s.vh && s.dock.b === s.vh && s.brdSplit.w === 6 && s.split.w === 6;
    push('1440 docked with the drawer: workbench, splitter, drawer, splitter, Cru, side by side, each full height, no overlap', ok, JSON.stringify([s.wb, s.brdSplit, s.brd, s.split, s.dock]));
    push('  the drawer is 480 and the workbench keeps at least 420', s.brd && s.brd.w === 480 && s.wb && s.wb.w >= 420, JSON.stringify({ brd: s.brd && s.brd.w, wb: s.wb && s.wb.w }));
    // One line across the three columns (F44): Cru's header buttons centred on the workbench's tab row and the drawer's.
    const mid = (sel) => '(function (e) { if (!e) return null; var r = e.getBoundingClientRect(); return Math.round(r.top + r.height / 2); })(document.querySelector(' + JSON.stringify(sel) + '))';
    const line = await ev('({ tabs: ' + mid('#tab-bar .ds-tab.active') + ', drawer: ' + mid('#brd .brd-tabs .brd-tab, #brd .brd-tabs') + ', cru: ' + mid('#shl-cru-dock .crv-head .crv-menub') + ' })');
    push('  Cru\'s docked header sits on the tab rows\' line (centres within 1)', line.tabs !== null && line.cru !== null && near(line.cru, line.tabs) && (line.drawer === null || near(line.cru, line.drawer, 3)), JSON.stringify(line));
    await shot(k, 'p5-r2-shell-1440-dock-drawer.png');
    // Narrowed under 1280 with both: Cru floats and keeps the choice; widened again it docks.
    await h.handle({ type: 'browserResize', key: k, width: 1279, height: 900 });
    await sleep(500);
    const n2 = await ev(state);
    push('1279 with the drawer: Cru floats (never stacked), the dock choice kept, its button says why ("Too narrow to dock beside the browser")', n2.float && !n2.dock && n2.brd && n2.why === 'browser' && n2.dockTitle === 'Too narrow to dock beside the browser'
      && String(await ev('localStorage.getItem("crundi_cru_dock")')) === '1', JSON.stringify({ why: n2.why, title: n2.dockTitle, float: n2.float }));
    await shot(k, 'p5-r2-shell-1279-drawer.png');
    await h.handle({ type: 'browserResize', key: k, width: 1440, height: 900 });
    await sleep(500);
    const n3 = await ev(state);
    push('  widened to 1440 again, it docks again beside the drawer', n3.dock && n3.brd && !n3.float && n3.dock.r === 1440);
    // The drawer closed: Cru keeps its column, the workbench takes the drawer's width.
    await ev('document.querySelector("#brd .brd-hide, #brd [data-a=hide], #brd [title^=Hide]") ? document.querySelector("#brd .brd-hide, #brd [data-a=hide], #brd [title^=Hide]").click() : null; "ok"');
  });
  // With the drawer open, docking beside it needs the rail, Cru, the drawer, two splitters and 420 for the workbench
  // (56 + 380 + 486 + 6 + 420 = 1348 at the defaults): below that Cru floats, and the reason is the browser
  // (CrundiDS.cruForm: the drawer open and no room to dock gives 'browser'); at 1348 it docks.
  for (const w of [1280, 1300, 1347]) {
    await page(w, 900, { dock: true, drawer: true }, async ({ ev }) => {
      const s = await openCru(ev);
      push(w + ' with the drawer: Cru floats and its button says why ("Too narrow to dock beside the browser")', s.float && !s.dock && s.brd && s.why === 'browser' && s.dockTitle === 'Too narrow to dock beside the browser', JSON.stringify({ float: s.float, why: s.why, title: s.dockTitle }));
    });
  }
  await page(1348, 900, { dock: true, drawer: true }, async ({ ev }) => {
    const s = await openCru(ev);
    push('1348 with the drawer: Cru docks beside it, the workbench keeping 420', s.dock && s.brd && !s.float && s.dock.r === 1348 && s.brd.r === s.split.x && s.wb && s.wb.w >= 420, JSON.stringify({ dock: s.dock, brd: s.brd, wb: s.wb }));
  });
  // 1024 docked, no drawer: room for the column (1024 - 56 - 380 - 6 = 582).
  await page(1024, 800, { dock: true }, async ({ ev }) => {
    const s = await openCru(ev);
    push('1024 docked (no drawer): the column fits beside the workbench', s.dock && s.dock.r === 1024 && s.dock.w === 380, JSON.stringify(s.dock));
  });
  // 641 docked: no 420 left: floating, the choice kept, the reason given.
  await page(641, 800, { dock: true }, async ({ ev, k }) => {
    const s = await openCru(ev);
    push('641 docked: too narrow, so it floats and says why', s.float && !s.dock && s.why === 'narrow', JSON.stringify({ float: s.float, why: s.why }));
    await shot(k, 'p5-r2-shell-641.png');
  });

  // ─── Phone (3.4) at 640, 390, 360 ───
  for (const [w, hgt] of [[640, 900], [390, 844], [360, 780]]) {
    await page(w, hgt, { dock: true }, async ({ ev, k }) => {
      const s = await openCru(ev);
      push(w + ': the phone form fills the screen (the dock choice does not apply)', s.phone && s.phone.x === 0 && s.phone.y === 0 && s.phone.w === w && s.phone.h === hgt && !s.float && !s.dock, JSON.stringify(s.phone));
      push(w + ': Back at 10, 10 in a 40 round area, and no close', s.back && s.back.x === 10 && s.back.y === 10 && s.back.w === 40 && s.back.h === 40 && !s.closeIn, JSON.stringify({ back: s.back, close: s.closeIn }));
      const i = await idle(ev);
      push(w + ': nothing drawn while idle', i.frames === 0 && !i.anims, JSON.stringify(i));
      if (w === 390) await shot(k, 'p5-r2-shell-390.png');
      await ev('document.getElementById("shl-cru-back").click(); "ok"'); await sleep(250);
      const c = await ev(state);
      push(w + ': Back leaves Cru as close does, focus back on the mark', !c.phone && !c.open && !c.cruOpen && (await ev('typeof Object.getOwnPropertyDescriptor(window.CrundiVoice, "isOpen").get')) === 'function' && (await ev('document.activeElement && document.activeElement.id')) === 'shl-mark', String(await ev(focusIs)));
    });
  }

  // The phone: the chat view's conversation starts under the header (F79); Esc with the usage sheet open closes the
  // sheet only, and Cru stays; the next Esc closes Cru (F81).
  await page(390, 844, {}, async ({ ev, until }) => {
    await openCru(ev); await sleep(400);
    const m = await ev('(function () { var o = document.querySelector("#shl-cru-phone .crv"), c = o.querySelector(".crv-chat"), g = o.querySelector(".crv-msgs"); return { chat: o.classList.contains("chat"), mt: getComputedStyle(g).marginTop, top: Math.round(g.getBoundingClientRect().top - c.getBoundingClientRect().top) }; })()');
    push('390 chat view: the conversation starts right under the header, not anchored to the bottom', m.chat && m.mt === '0px' && m.top <= 24, JSON.stringify(m));
    await ev('document.querySelector("#shl-cru-phone .crv-ubars").click(); "ok"');
    await until('!!document.querySelector(".ds-sheet.is-open")', 'the usage sheet', 5000);
    await sleep(300);
    await ev(key('Escape')); await sleep(300);
    const e1 = await ev('({ sheet: !!document.querySelector(".ds-sheet.is-open"), cru: window.CrundiVoice.isOpen === true })');
    push('390, the usage sheet over Cru: Esc closes the sheet only, Cru stays', !e1.sheet && e1.cru, JSON.stringify(e1));
    await ev(key('Escape')); await sleep(300);
    push('  and the next Esc closes Cru', (await ev('window.CrundiVoice.isOpen')) === false);
  });

  // Esc in floating Cru closes it, and focus goes back to the mark it opened from (F22, F61).
  await page(1440, 900, {}, async ({ ev }) => {
    await openCru(ev);
    await ev('document.querySelector("#shl-cru-float .crv-menub").focus(); "ok"');
    await ev(key('Escape')); await sleep(300);
    const c = await ev(state);
    push('1440 floating: Esc closes Cru and focus goes back to the mark', !c.float && !c.open && (await ev('document.activeElement && document.activeElement.id')) === 'shl-mark', String(await ev(focusIs)));
  });

  // ─── A live screen's Full view and its way back, floating, docked and on the phone ───
  for (const [w, hgt, dock] of [[1440, 900, false], [1440, 900, true], [1024, 768, false], [641, 900, false], [390, 844, false], [320, 700, false]]) {
    await page(w, hgt, { dock }, async ({ ev, k }) => {
      const at = w + (dock ? ' docked' : '') + ': ';
      await ev('window.__screen = { title: "Tide times", blocks: [{ type: "heading", text: "Harbour, today" }, { type: "table", headers: ["Tide", "Time"], rows: [["High", "06:12"], ["Low", "12:31"], ["High", "18:40"]] }] }; "ok"');
      await openCru(ev); await sleep(400);
      const look = '(function () { var o = document.querySelector(".shl-cru:not([hidden]) .crv"), n = o.querySelector(".crv-fullx"), f = o.querySelector(".crv-scr-full"), h = o.querySelector(".crv-head").getBoundingClientRect(), r = n.getBoundingClientRect(); var kids = Array.prototype.filter.call(o.querySelector(".crv-head").children, function (c) { return c.getClientRects().length && getComputedStyle(c).position !== "absolute"; }).map(function (c) { return c.getBoundingClientRect(); }); var hit = r.width ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;'
        + ' return { full: o.classList.contains("full"), way: !!r.width && !!hit && n.contains(hit), words: n.textContent, inside: r.left >= h.left && r.right <= h.right, clear: kids.every(function (a, i) { return !i || a.left >= kids[i - 1].right - 0.5; }), focus: document.activeElement === n ? "back" : document.activeElement === f ? "full" : "", expand: !!f.getClientRects().length }; })()';
      const a = await ev(look);
      push(at + 'a live screen offers Full view, and no way back yet', !a.full && !a.way && a.expand, JSON.stringify(a));
      await ev('(function (b) { b.focus(); b.click(); })(document.querySelector(".shl-cru:not([hidden]) .crv-scr-full")); "ok"'); await sleep(400);
      const b = await ev(look);
      push(at + 'in Full view the header has "Normal view", whole, on nothing else, with the focus', b.full && b.way && b.words === 'Normal view' && b.inside && b.clear && b.focus === 'back', JSON.stringify(b));
      await shot(k, 'cru-full-view-' + w + (dock ? '-docked' : '') + '.png');
      await ev('document.activeElement.click(); "ok"'); await sleep(300);
      const c = await ev(look);
      push(at + '"Normal view" goes back to the panel, its content still there', !c.full && !c.way && c.expand && c.focus === 'full' && (await ev('window.__screenPosts.slice(-2).join()')) === '/full,/normal' && (await ev('/06:12/.test(document.querySelector(".shl-cru:not([hidden]) .crv-scr-b").textContent)')) === true, JSON.stringify(c));
    });
  }

  // ─── Floating Cru over a question of the page's: used by mouse and keys, and closed alone ───
  for (const w of [1440, 1024]) {
    await page(w, 900, {}, async ({ ev, k, until }) => {
      const at = w + ': ';
      await openCru(ev); await sleep(300);
      const cruUp = '(window.CrundiVoice.isOpen === true)', dlgUp = '!!document.querySelector(".ds-dlg.is-open")';
      const askIt = async () => { await ev('window.__answer = null; window.CrundiDS.ask({ title: "Close this chat?", body: "The Claude session stops. The conversation stays in the list of sessions.", confirm: "Close the chat", danger: true }).then(function (a) { window.__answer = String(a); }); "ok"'); await until(dlgUp, 'the question', 5000); await sleep(350); };
      const top = (sel) => ev('(function () { var n = document.querySelector(' + JSON.stringify(sel) + '); if (!n) return "none"; var r = n.getBoundingClientRect(), h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!h && (h === n || n.contains(h)); })()');
      const press = async (sel) => { const p = await ev('(function (r) { return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })(document.querySelector(' + JSON.stringify(sel) + ').getBoundingClientRect())'); await h.handle({ type: 'browserMouse', key: k, action: 'click', ...p }); await sleep(300); };
      const both = async () => [await ev(cruUp), await ev(dlgUp)].join();
      const inDlg = 'document.querySelector(".ds-dlg.is-open").contains(document.activeElement)';
      await askIt();
      push(at + 'a question of the page\'s opens under floating Cru: her mic, her menu and her close are on top', [await top('#shl-cru-float .crv-mic'), await top('#shl-cru-float .crv-menub'), await top('#shl-cru-float .crv-close')].join() === 'true,true,true' && (await ev(inDlg)) === true);
      await shot(k, 'cru-over-dialog-' + w + '.png');
      await press('#shl-cru-float .crv-menub');
      push('  her menu opens over her, and Esc closes that menu alone', (await top('.crv-menu .ds-mi')) === true && (await ev(key('Escape')), await sleep(250), (await ev('!!document.querySelector(".crv-menu.is-open")')) === false) && (await both()) === 'true,true', await both());
      await press('#shl-cru-float .crv-kbb');
      await ev('document.querySelector("#shl-cru-float .crv-type").focus(); "ok"');
      push('  she is typed to, the question still open', (await ev('document.activeElement.classList.contains("crv-type")')) === true && (await both()) === 'true,true');
      await ev(key('Escape')); await sleep(300);
      push('  Esc in her closes her alone, and the keys go into the question', (await both()) === 'false,true' && (await ev(inDlg)) === true, (await both()) + ' ' + await ev(focusIs));
      await ev(key('Escape')); await sleep(300);
      push('  the next Esc is the question\'s', (await both()) === 'false,false' && String(await ev('window.__answer')) === 'false', String(await ev('window.__answer')));
      await openCru(ev); await askIt();
      await ev(key('Escape')); await sleep(300);
      push('  with the focus in the question, Esc is the question\'s and Cru stays', (await both()) === 'true,false', await both());
      await askIt(); await press('#shl-cru-float .crv-close');
      push('  her close button closes her alone', (await both()) === 'false,true' && (await ev(inDlg)) === true, (await both()) + ' ' + await ev(focusIs));
      await ev('document.querySelector(".ds-dlg.is-open [data-ds-dlg=cancel]").click(); "ok"'); await sleep(250);
      // The usage from the top bar is the page's; from her rings it is hers (checked above).
      await openCru(ev); await ev('window.openUsageModal ? window.openUsageModal() : document.querySelector("[data-action=usage-open]").click(); "ok"'); await sleep(300);
      const um = await ev('({ shown: document.getElementById("usage-modal").classList.contains("visible"), cru: window.CrundiVoice.isOpen === true, hers: document.getElementById("usage-modal").classList.contains("is-over-cru") })');
      push('  the usage opened from the top bar is under her', um.shown && um.cru && !um.hers && (await top('#shl-cru-float .crv-menub')) === true, JSON.stringify([um, await top('#shl-cru-float .crv-menub')]));
    });
  }

  // ─── Her socket lost and back (round 10) ───
  for (const w of [1440, 390]) {
    await page(w, w === 390 ? 844 : 900, {}, async ({ ev, k, until }) => {
      const at = w + ': ';
      await openCru(ev); await sleep(500);
      const word = '(document.querySelector(".shl-cru:not([hidden]) .crv-st") || {}).textContent', up = '(window.CrundiVoice._test.peek().ws || {}).readyState === 1';
      push(at + 'Cru listens on her socket', (await ev(word)) === 'Listening' && (await ev(up)) === true, String(await ev(word)));
      await ev('window.__cut = true; (function (x) { x.readyState = 3; x.onclose(); })(window.CrundiVoice._test.peek().ws); "ok"');
      await until(word + ' === "Offline"', 'Offline', 5000);
      push('  lost: Offline, no notice line', (await ev('window.CrundiVoice._test.peek().notice')) === '');
      await shot(k, 'cru-socket-lost-' + w + '.png');
      const i = await idle(ev), tries = await ev('window.__voiceWs.length');
      push('  nothing drawn while it waits and tries', i.frames === 0 && !i.anims && tries >= 3 && tries <= 6, JSON.stringify([i, tries]));
      await ev('window.__cut = false; window.dispatchEvent(new Event("crundi-connected")); "ok"'); await sleep(400);
      push('  the page\'s connection back: hers too, at once', (await ev(up)) === true && (await ev(word)) !== 'Offline', String(await ev(word)));
      // Keyboard mode, on the server's own socket: closed, and open again by itself.
      await ev('window.__realVoice = true; document.querySelector(".shl-cru:not([hidden]) .crv-kbb").click(); "ok"');
      await until(up, 'the keyboard socket', 5000); await sleep(200);
      await ev('window.__was = window.CrundiVoice._test.peek().ws; window.__was.close(); "ok"');
      await until('window.CrundiVoice._test.peek().ws !== window.__was && ' + up, 'the keyboard socket back', 6000);
      push('  typing: the server\'s own socket, closed, is open again', (await ev(word)) === 'Ready', String(await ev(word)));
      await shot(k, 'cru-socket-back-' + w + '.png');
    });
  }

  // ─── Closed and hidden: nothing drawn ───
  await page(1440, 900, {}, async ({ ev }) => {
    const m = await ev('({ t: document.getElementById("shl-mark").title, a: document.getElementById("shl-mark").getAttribute("aria-label") })');
    push('the mark says "Talk to Cru", the same as its label (F57)', m.t === 'Talk to Cru' && m.a === 'Talk to Cru', JSON.stringify(m));
    const i = await idle(ev);
    push('1440, Cru closed: nothing drawn while idle', i.frames === 0 && !i.anims, JSON.stringify(i));
  });
  return results;
}

/** For ui-self-check.mjs: the dev instance's key and the seeded project. */
export function cruSetInputs(root) {
  const apiKey = readFileSync(join(root, '.dev-data', '.api-key'), 'utf8').trim();
  const fx = JSON.parse(readFileSync(join(root, 'scripts', 'fixtures', 'ui-capture', 'seed.json'), 'utf8'));
  return { apiKey, project: fx.project.folder };
}
