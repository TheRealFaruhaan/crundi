/**
 * crundi-browser-drawer.js — the PC client's browser drawer (web UI side).
 *
 * A drawer that slides in at the right of the project area (below the app's
 * top bar). The project area narrows to make room; a divider sets the split.
 * Each project has its own tabs; switching project shows that project's.
 *
 * Every tab is an Electron <webview> in .brd-views, created once and NEVER
 * moved in the DOM: moving one reloads its page. Hidden tabs, other projects'
 * tabs and a closed drawer are not display:none either (that shrinks a page
 * to 0x0 and stops it rendering, so a chat could not use it): they stay laid
 * out at full size with opacity 0 and no pointer events. The closed drawer
 * keeps its last width, out of the flow, behind the page.
 *
 * The main process (app/browser-drawer.js) holds each tab's webContents and
 * the debugger; the server's chats reach a tab through it and ask this file,
 * via onRequest, to list, open, show, close, resize, draw on or read a tab.
 *
 * Lives outside webapp-html.js on purpose (one template literal there; a
 * stray backslash in browser JS breaks the whole page).
 *
 *   CrundiBrowserDrawer.init(host) → drawer
 *   host: { root, split, toggleBtn, api, getProject, ic, esc, toast,
 *           onLayout, listChats(project), sendToChat(chatId, text, pngB64),
 *           reserve() (px the layout's other columns take: the rail, Cru docked) }
 *   drawer: { setProject(alias), toggle(), open(), close(), isOpen(),
 *             openUrl(url, 'client' | 'server') (a new tab of this project, shown),
 *             width() (the chosen width), fit() (refit after another column changed) }
 *
 * Drawn with the shared parts (CrundiDS, crundi-ds.js) and src/design-system/browser-drawer.css (brd-…).
 */
(function () {
  'use strict';

  var PARTITIONS = { client: 'persist:crundi-browser', server: 'persist:crundi-browser-srv' };
  var START = 'https://www.google.com';
  var MAX_TABS = 12;
  var MIN_W = 320, MIN_AREA = 420, DEFAULT_W = 480;
  var STORE = 'crundi_brd';

  var DEVICES = [
    { name: 'Responsive', responsive: true },
    { name: 'iPhone SE', w: 375, h: 667, dpr: 2, mobile: true, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1' },
    { name: 'iPhone 12 Pro', w: 390, h: 844, dpr: 3, mobile: true, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1' },
    { name: 'iPhone 15 Pro', w: 393, h: 852, dpr: 3, mobile: true, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' },
    { name: 'iPhone 16 Pro', w: 393, h: 852, dpr: 3, mobile: true, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' },
    { name: 'iPhone 16 Pro Max', w: 430, h: 932, dpr: 3, mobile: true, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' },
    { name: 'iPad Mini', w: 768, h: 1024, dpr: 2, mobile: true, ua: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' },
    { name: 'iPad Air', w: 820, h: 1180, dpr: 2, mobile: true, ua: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' },
    { name: 'iPad Pro', w: 1024, h: 1366, dpr: 2, mobile: true, ua: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' },
    { name: 'Pixel 5', w: 393, h: 851, dpr: 2.75, mobile: true, ua: 'Mozilla/5.0 (Linux; Android 11; Pixel 5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/90.0.4430.91 Mobile Safari/537.36' },
    { name: 'Pixel 7', w: 412, h: 915, dpr: 2.625, mobile: true, ua: 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36' },
    { name: 'Pixel 8 Pro', w: 430, h: 932, dpr: 2.625, mobile: true, ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36' },
    { name: 'Galaxy S22', w: 360, h: 800, dpr: 3, mobile: true, ua: 'Mozilla/5.0 (Linux; Android 13; SM-S901B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36' },
    { name: 'Galaxy S24 Ultra', w: 412, h: 915, dpr: 2.625, mobile: true, ua: 'Mozilla/5.0 (Linux; Android 14; SM-S928B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36' },
    { name: 'Galaxy Z Fold 5', w: 344, h: 882, dpr: 2.8, mobile: true, ua: 'Mozilla/5.0 (Linux; Android 13; SM-F946B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Mobile Safari/537.36' },
    { name: 'Galaxy Z Flip 5', w: 264, h: 844, dpr: 2.8, mobile: true, ua: 'Mozilla/5.0 (Linux; Android 13; SM-F731B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Mobile Safari/537.36' },
    { name: 'Surface Pro 9', w: 1200, h: 1800, dpr: 2, mobile: true, ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36' },
    { name: 'Desktop 1280', w: 1280, h: 800, dpr: 1, mobile: false, ua: '' },
    { name: 'Full HD 1920', w: 1920, h: 1080, dpr: 1, mobile: false, ua: '' },
  ];

  // The marks' two colours: the chat's and the person's. They lie on pages of any colour and go into the
  // screenshots a chat is sent, so they are fixed, not the theme's; the stylesheet reads them from the drawer.
  var CLAUDE = '#6366f1', YOU = '#ea580c', INK = '#fff';

  // A homepool network's tabs have a profile of their own (a proxy is per profile).
  function partitionOf(n) {
    if (PARTITIONS[n]) return PARTITIONS[n];
    var m = /^hp:([a-z0-9][a-z0-9_-]{0,39})$/.exec(String(n || ''));
    return m ? 'persist:crundi-browser-hp-' + m[1] : PARTITIONS.client;
  }
  function isHp(n) { return /^hp:/.test(String(n || '')); }

  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  function init(host) {
    var api = host.api;
    // The app's icons, and the drawer's own few the app does not have (kept
    // here so the shared set, which the Android app mirrors, is unchanged).
    var OWN_ICONS = { smartphone: '<rect x="6" y="2" width="12" height="20" rx="2.5"/><line x1="11" y1="18" x2="13" y2="18"/>' };
    var ic = function (n) {
      if (OWN_ICONS[n]) return '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + OWN_ICONS[n] + '</svg>';
      return host.ic ? host.ic(n) : '';
    };
    var esc = host.esc || function (s) { return String(s); };
    var toast = host.toast || function () {};
    var root = host.root, split = host.split;

    // ─── State (persisted) ───
    var st = { open: false, width: DEFAULT_W, projects: {}, side: 'right' };
    try { var saved = JSON.parse(localStorage.getItem(STORE) || 'null'); if (saved && typeof saved === 'object') st = Object.assign(st, saved); } catch (e) { /* fresh */ }
    if (!st.projects || typeof st.projects !== 'object') st.projects = {};
    function persist() {
      var out = { open: st.open, width: st.width, side: st.side === 'left' ? 'left' : 'right', projects: {} };
      Object.keys(st.projects).forEach(function (p) {
        var ps = st.projects[p];
        out.projects[p] = { active: ps.active, tabs: ps.tabs.map(function (t) { return { id: t.id, url: t.url, title: t.title, device: t.device, custom: t.custom || null, network: t.network }; }) };
      });
      try { localStorage.setItem(STORE, JSON.stringify(out)); } catch (e) { /* full */ }
    }
    function proj(p) {
      if (!st.projects[p]) st.projects[p] = { active: null, tabs: [] };
      var ps = st.projects[p];
      if (!Array.isArray(ps.tabs)) ps.tabs = [];
      return ps;
    }

    var project = null;
    var runtime = {};   // tabId → { wv, attached: Promise, ready: bool, state, ann: [], scale, box }
    var info = { mode: 'local', status: 'direct', labels: { client: 'This PC', server: 'Server' } };
    var annotating = false, annTool = 'pick';

    function findTab(tabId) {
      var ps = Object.keys(st.projects);
      for (var i = 0; i < ps.length; i++) {
        var t = st.projects[ps[i]].tabs.find(function (x) { return x.id === tabId; });
        if (t) return { tab: t, project: ps[i] };
      }
      return null;
    }
    function activeTab() {
      if (!project) return null;
      var ps = proj(project);
      return ps.tabs.find(function (t) { return t.id === ps.active; }) || ps.tabs[0] || null;
    }

    // ─── DOM ───
    var DS = window.CrundiDS;
    root.classList.add('brd-box', 'ds');
    if (root.parentElement) root.parentElement.classList.add('brd-lay');
    root.style.setProperty('--brd-claude', CLAUDE); root.style.setProperty('--brd-you', YOU); root.style.setProperty('--brd-ink', INK);
    function ibtn(attr, icon, title, cls) { return '<button type="button" class="ds-ib' + (cls ? ' ' + cls : '') + '" ' + attr + ' title="' + esc(title) + '" aria-label="' + esc(title) + '">' + ic(icon) + '</button>'; }
    function btn(attr, text, cls) { return '<button type="button" class="ds-btn' + (cls ? ' ' + cls : '') + '" ' + attr + '>' + esc(text) + '</button>'; }
    function check(attr, text, desc, cls) {
      return '<label class="ds-check brd-chk"><input type="checkbox" class="ds-check__input" ' + attr + '><span class="ds-check__box">' + ic('check') + '</span><span class="ds-check__t">' + esc(text)
        + (desc ? '<span class="ds-dlg__d' + (cls ? ' ' + cls : '') + '">' + esc(desc) + '</span>' : '') + '</span></label>';
    }
    function name(b, t) { if (b.title !== t) { b.title = t; b.setAttribute('aria-label', t); } }
    function press(b, on) { if (b) b.setAttribute('aria-pressed', on ? 'true' : 'false'); }
    root.innerHTML = ''
      + '<div class="brd-tabs" role="tablist" aria-label="Browser tabs"></div>'
      + '<div class="brd-bar">'
      + ibtn('data-brd="back" disabled', 'chevron-left', 'Back')
      + ibtn('data-brd="forward" disabled', 'chevron-right', 'Forward')
      + ibtn('data-brd="reload"', 'refresh', 'Reload')
      + '<label class="ds-field ds-field--28 brd-addr"><input class="ds-field__input ds-mono brd-url" type="text" spellcheck="false" autocomplete="off" placeholder="Enter URL or search" aria-label="Address" list="brd-hist"></label><datalist id="brd-hist"></datalist>'
      + ibtn('data-brd="pw" hidden', 'lock', 'Saved passwords for this site')
      + ibtn('data-brd="netmenu" aria-haspopup="menu"', 'network', 'Network', 'brd-netbtn')
      + ibtn('data-brd="devmenu" aria-haspopup="menu"', 'smartphone', 'Device size', 'brd-devbtn')
      + ibtn('data-brd="annotate" aria-pressed="false"', 'message-square', 'Annotate the page')
      + ibtn('data-brd="devtools"', 'terminal', 'DevTools')
      + '</div>'
      + '<div class="brd-annbar" hidden>'
      + ibtn('data-tool="pick" aria-pressed="true"', 'layers', 'Select an element and annotate it (its CSS selector goes with the note)')
      + '<span class="ds-bar__sep"></span>'
      + ibtn('data-tool="pin" aria-pressed="false"', 'pin', 'Draw: a pin with a note')
      + ibtn('data-tool="box" aria-pressed="false"', 'square', 'Draw: a box')
      + ibtn('data-tool="pen" aria-pressed="false"', 'pencil', 'Draw: freehand')
      + '<span class="brd-count"></span>'
      + '<span class="brd-to">Send</span>'
      + ibtn('data-ann="send-css"', 'file-text', '', 'brd-send')
      + ibtn('data-ann="send-shot"', 'image', '', 'brd-send')
      + '<span class="ds-bar__sep"></span>'
      + ibtn('data-ann="clear"', 'trash', 'Remove your marks')
      + ibtn('data-ann="done"', 'check', 'Done annotating')
      + '</div>'
      + '<div class="brd-pwbar" hidden></div>'
      + '<div class="brd-stage"><div class="brd-views"></div><div class="brd-ann"><svg xmlns="http://www.w3.org/2000/svg"></svg></div>'
      + '<div class="brd-cur" aria-hidden="true"><span class="brd-cur-ring"></span><svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M5 2v16.4l4.2-4 2.8 6.4 3-1.3-2.8-6.3h5.9z"/></svg><span class="brd-cur-tag">Claude</span></div>'
      + '<div class="brd-diag" hidden></div>'
      + '<div class="brd-empty" hidden></div>'
      + '<div class="brd-panel" hidden></div></div>';
    var tabsEl = root.querySelector('.brd-tabs');
    var urlEl = root.querySelector('.brd-url');
    var annBar = root.querySelector('.brd-annbar');
    var chatSel = DS.select({ size: 28, label: 'Chat to send to', cls: 'brd-chat', options: [] });
    annBar.insertBefore(chatSel, root.querySelector('.brd-to'));
    chatSel.addEventListener('change', function () { renderMode(); });
    var stage = root.querySelector('.brd-stage');
    var views = root.querySelector('.brd-views');
    var annEl = root.querySelector('.brd-ann');
    var curEl = root.querySelector('.brd-cur');
    var pwBar = root.querySelector('.brd-pwbar');
    var pwApi = api.pw || null;   // an older desktop app has no saved passwords
    var svg = annEl.querySelector('svg');
    var diagEl = root.querySelector('.brd-diag');
    var emptyEl = root.querySelector('.brd-empty');
    var panelEl = root.querySelector('.brd-panel');
    var histList = root.querySelector('#brd-hist');
    emptyEl.appendChild(DS.empty({ icon: 'globe', title: 'No browser tabs in this project yet', actions: [{ label: 'Open a tab', icon: 'plus', primary: true, onClick: function () { newTab(START, 'client', true); } }] }));

    // ─── Open / close / width ───
    // st.width is the person's choice and is kept as chosen; what is drawn is
    // that, narrowed only while the window cannot fit it (and never derived
    // from a layout that has no size yet, as at startup).
    function maxWidth() {
      var lay = root.parentNode;
      var lw = lay ? lay.clientWidth : 0;
      // The workbench keeps MIN_AREA beside every side column, not only this one (Cru docked, the rail).
      var other = 0;
      try { other = host.reserve ? Math.max(0, Number(host.reserve()) || 0) : 0; } catch (e) { other = 0; }
      return lw > 0 ? Math.max(MIN_W, lw - other - MIN_AREA) : Infinity;
    }
    function applyWidth() {
      st.width = Math.max(MIN_W, Math.round(st.width || DEFAULT_W));
      var w = Math.min(st.width, maxWidth());
      root.style.setProperty('--brd-w', w + 'px');
    }
    function applyOpen() {
      root.classList.toggle('brd-closed', !st.open);
      split.classList.toggle('brd-closed', !st.open);
      root.setAttribute('aria-hidden', st.open ? 'false' : 'true');
      if (host.toggleBtn) host.toggleBtn.classList.toggle('active', st.open);
      if (!st.open) {
        setAnnotating(false);
        // Keyboard focus must not stay in an invisible page.
        var a = document.activeElement; if (a && root.contains(a)) { try { a.blur(); } catch (e) { /* ignore */ } }
      }
      applyWidth();
      applySide();
      showActive();
      updateToggle();
      if (host.onLayout) host.onLayout();
    }
    function applySide() {
      var left = st.side === 'left';
      if (root.parentElement) root.parentElement.classList.toggle('brd-on-left', left);
    }
    function updateToggle() {
      var b = host.toggleBtn; if (!b) return;
      var running = !!project && proj(project).tabs.length > 0;
      b.classList.toggle('brd-open', st.open);
      b.classList.toggle('brd-running', !st.open && running);
      b.title = !st.open && running ? 'Browser: hidden, its pages still open (click to show)' : 'Browser (desktop app)';
    }
    // The X beside hide: close this project's browser, every tab, at once.
    function closeAll() {
      if (!project) return;
      proj(project).tabs.map(function (t) { return t.id; }).forEach(closeTab);
      close();
      updateToggle();
    }
    function open() { if (!st.open) { st.open = true; persist(); applyOpen(); } if (project && !proj(project).tabs.length) newTab(START, 'client', true); else showActive(); }
    function close() { if (st.open) { st.open = false; persist(); applyOpen(); } }

    split.addEventListener('pointerdown', function (e) {
      if (e.button !== 0) return;
      e.preventDefault();
      var startX = e.clientX, startW = Math.min(st.width, maxWidth());
      // A full-window shield: the pages under the pointer would swallow the moves.
      var shield = document.createElement('div');
      shield.style.cssText = 'position:fixed;inset:0;z-index:2147483646;cursor:col-resize';
      document.body.appendChild(shield);
      document.body.classList.add('brd-dragging'); split.classList.add('on');
      var dir = st.side === 'left' ? -1 : 1;   // on the left, dragging right widens it
      function move(ev) { st.width = clamp(startW + dir * (startX - ev.clientX), MIN_W, maxWidth()); applyWidth(); layout(); }
      function up() {
        shield.remove(); document.body.classList.remove('brd-dragging'); split.classList.remove('on');
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
        persist(); if (host.onLayout) host.onLayout();
      }
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
    });
    split.addEventListener('dblclick', function () { st.width = DEFAULT_W; applyWidth(); layout(); persist(); if (host.onLayout) host.onLayout(); });

    // ─── Tabs ───
    function netLabel(n) {
      if (isHp(n)) { var h = hpNet(n); return 'Homepool: ' + (h ? h.name : n.slice(3)); }
      return n === 'server' ? (info.labels && info.labels.server) || 'Server' : (info.labels && info.labels.client) || 'This PC';
    }
    function serverBad() { return info.mode === 'remote' && info.status !== 'tunnel'; }
    var tabsHtml = '';
    function renderTabs() {
      var ps = project ? proj(project) : { tabs: [] };
      var act = activeTab();
      var h = ps.tabs.map(function (t) {
        var hn = isHp(t.network) ? hpNet(t.network) : null;
        var net = t.network === 'server' ? '<span class="ds-tag brd-net-dot server' + (serverBad() ? ' bad' : '') + '" title="' + esc('Network: ' + netLabel('server')) + '">SRV</span>'
          : isHp(t.network) ? '<span class="ds-tag brd-net-dot hp' + (!hn || !hn.exit ? ' bad' : '') + '" title="' + esc(netLabel(t.network) + ': ' + exitText(t.network)) + '">HP</span>' : '';
        var rt = runtime[t.id]; var gone = !!(rt && rt.unloaded); var zz = gone || !!(rt && rt.sleeping);
        var on = !!act && act.id === t.id;
        return '<div class="ds-tab brd-tab' + (zz ? ' sleeping' : '') + '" role="tab" tabindex="' + (on ? 0 : -1) + '" aria-selected="' + on + '" data-tab="' + esc(t.id) + '" title="' + esc((t.title || t.url || '') + '\n' + (t.url || '') + '\nNetwork: ' + netLabel(t.network) + (gone ? '\nUnloaded after an hour asleep: loads again when shown or used' : zz ? '\nAsleep: wakes, as it was, when shown or used' : '')) + '">'
          + net + '<span class="brd-t">' + esc(t.title || t.url || 'New tab') + '</span>'
          + ibtn('data-close="' + esc(t.id) + '"', 'x', 'Close tab', 'ds-ib--row brd-x') + '</div>';
      }).join('');
      h += ibtn('data-brd="new"', 'plus', 'New tab')
        + '<span class="brd-sp"></span>'
        + ibtn('data-brd="menu" aria-haspopup="menu"', 'more', 'History and browsing data')
        + ibtn('data-brd="hide"', st.side === 'left' ? 'chevron-left' : 'chevron-right', 'Hide the browser (pages keep running)')
        + ibtn('data-brd="closeall"', 'x', 'Close the browser: every tab in this project');
      // A page tells of its state often; the strip is drawn again only when it changed.
      if (h !== tabsHtml) {
        var had = tabsEl.contains(document.activeElement) && document.activeElement.classList.contains('brd-tab');
        tabsHtml = h; tabsEl.innerHTML = h;
        if (had) { var sel = tabsEl.querySelector('.brd-tab[aria-selected="true"]'); if (sel) sel.focus({ preventScroll: true }); }
      }
      updateToggle();
      emptyEl.hidden = !!ps.tabs.length;
    }
    function renderBar() {
      var t = activeTab();
      var r = t && runtime[t.id];
      var s = (r && r.state) || {};
      root.querySelector('[data-brd="back"]').disabled = !s.canGoBack;
      root.querySelector('[data-brd="forward"]').disabled = !s.canGoForward;
      // While the page loads the spinner stands in the reload icon's place.
      var rl = root.querySelector('[data-brd="reload"]');
      if (rl.classList.contains('is-loading') !== !!s.loading) { rl.classList.toggle('is-loading', !!s.loading); rl.innerHTML = s.loading ? '<span class="ds-spin" aria-hidden="true"></span>' : ic('refresh'); }
      if (document.activeElement !== urlEl) urlEl.value = t ? (t.url && t.url !== 'about:blank' ? t.url : '') : '';
      var nb = root.querySelector('.brd-netbtn');
      var netCls = !t ? '' : t.network === 'server' ? 'server' : isHp(t.network) ? 'hp' : '';
      nb.classList.toggle('server', netCls === 'server'); nb.classList.toggle('hp', netCls === 'hp');
      nb.classList.toggle('bad', !!t && ((isHp(t.network) && !(hpNet(t.network) || {}).exit) || (t.network === 'server' && serverBad())));
      name(nb, t ? 'Network: ' + netLabel(t.network) + (t.network === 'server' ? ' (its traffic goes through the server)' : isHp(t.network) ? '\n' + exitText(t.network) : '') : 'Network');
      var db = root.querySelector('.brd-devbtn');
      db.classList.toggle('on', !!t && !!t.device);
      name(db, 'Device size: ' + (t ? (t.device === 'custom' ? (t.custom ? 'Custom ' + t.custom.w + 'x' + t.custom.h : 'Custom') : (DEVICES[t.device || 0] || DEVICES[0]).name) : 'Responsive'));
      nb.disabled = db.disabled = !t;
      var diag = r && r.diag;
      diagEl.hidden = !diag; diagEl.textContent = diag || '';
      urlEl.disabled = !t;
      press(root.querySelector('[data-brd="annotate"]'), annotating);
      renderPw(); hpKick();
    }

    // ─── Homepool (the PC browser key; the server's /api/homepool/browser) ───
    /** A project by its name; its alias where the page does not know it. */
    function pname(alias) { var p = ((host.projects && host.projects()) || []).filter(function (x) { return x.alias === alias; })[0]; return (p && p.name) || alias || ''; }
    var hp = null;            // { key, networks: [{id, name, exit, refusal, selfNode}], available, chats, projects } or null
    var hpTimer = null, hpDevice = '';
    function hpNet(n) { var id = String(n).slice(3); return hp && hp.networks ? hp.networks.find(function (x) { return x.id === id; }) || null : null; }
    function exitText(n) {
      var h = hpNet(n);
      if (!hp) return 'checking\u2026';
      if (!hp.key) return 'homepool is not set up for this browser';
      if (!h) return 'the PC browser key does not allow this network';
      if (h.selfNode) return 'this PC is a node of this network';
      if (!h.exit) return 'No exit is up' + (h.refusal ? ' (' + h.refusal + ')' : '');
      return 'via ' + h.exit.name + (h.exit.publicIp ? ' \u00b7 ' + h.exit.publicIp : '') + (h.exit.fallback ? ' (server, fallback)' : '');
    }
    function refreshHp(force) {
      if (!host.apiFetch) return Promise.resolve();
      return Promise.resolve(hpDevice || (host.deviceId ? host.deviceId() : '')).then(function (dev) {
        hpDevice = dev || '';
        return host.apiFetch('/api/homepool/browser' + (hpDevice ? '?device=' + encodeURIComponent(hpDevice) : ''));
      }).then(function (r) { return r.json(); }).then(function (d) {
        var was = JSON.stringify(hp);
        hp = d && d.ok ? d : null;
        if (project) { renderTabs(); renderBar(); }
        if (!panelEl.hidden && panelEl.dataset.pan === 'hp' && (force || JSON.stringify(hp) !== was)) showHp(!force);
      }, function () { /* an older server: no homepool */ });
    }
    // The exits are asked again every 15 s only while something shows them: a homepool tab in the open drawer, or its panel.
    // Never with the window hidden (nobody sees them); asked again as soon as it is back.
    function hpNeed() {
      if (document.hidden) return false;
      return (!panelEl.hidden && panelEl.dataset.pan === 'hp')
        || !!(st.open && project && proj(project).tabs.some(function (t) { return isHp(t.network); }));
    }
    function hpKick() {
      if (hpTimer || !hpNeed()) return;
      hpTimer = setTimeout(function () { hpTimer = null; if (hpNeed()) refreshHp().then(hpKick, hpKick); }, 15000);
    }
    document.addEventListener('visibilitychange', function () { if (!document.hidden && !hpTimer && hpNeed()) refreshHp().then(hpKick, hpKick); });
    function hpAct(body) {
      return host.apiFetch('/api/homepool', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
        .then(function (r) { return r.json(); }).then(function (d) { if (!d || !d.ok) throw new Error((d && d.error) || 'failed'); return d; });
    }
    // keep: drawn again under the person's hands (an exit came or went): what they ticked and not yet saved stays.
    function showHp(keep) {
      var ticked = {};
      if (keep) panelEl.querySelectorAll('[data-hpnet],[data-hpfb],[data-hpon]').forEach(function (c) { ticked[c.dataset.hpnet || (c.hasAttribute('data-hpfb') ? ' fb' : ' on')] = c.checked; });
      if (!hp) { openPanel('hp', 'Homepool for this browser', DS.empty({ icon: 'homepool', title: 'Homepool is not available on this server' })); return; }
      var avail = (hp.available || []).filter(function (n) { return n.id !== 'server'; });
      var chk = function (n, on) {
        return check('data-hpnet="' + esc(n.id) + '"' + (on ? ' checked' : '') + (n.selfNode ? ' disabled' : ''), n.name, n.selfNode ? 'This PC is a node of this network, so its browser does not use it' : '');
      };
      if (!hp.key) {
        openPanel('hp', 'Homepool for this browser',
          para('Tabs can go out through your homepool networks: your home line, a friend\u2019s. This makes the PC browser key: you choose the networks it may use, and switch it off here or in Homepool \u203a Access at any time. Chats ask you before they use it.')
          + (avail.length ? avail.map(function (n) { return chk(n, !n.selfNode); }).join('') : para('You have no homepool networks yet: make one in the Homepool tab.'))
          + check('data-hpfb', 'Leave from the server when no exit is up', 'Off: with no node up, pages do not load (nothing leaves another way)'),
          btn('data-pan="close"', 'Cancel') + btn('data-pan="hp-create"' + (avail.length ? '' : ' disabled'), 'Make the PC browser key', 'ds-btn--primary'));
      } else {
        var k = hp.key;
        var rows = (hp.networks || []).map(function (n) {
          return line(esc(n.name), '', '<span class="' + (n.exit ? 'brd-ok' : 'brd-bad') + '">' + esc(exitText('hp:' + n.id)) + '</span>');
        }).join('');
        var chats = (hp.chats || []).map(function (c) { return line(esc(c.title || 'Chat ' + c.id.slice(0, 8)), pname(c.project), btn('data-hprm-chat="' + esc(c.id) + '"', 'Remove', 'ds-btn--sm')); }).join('')
          + (hp.projects || []).map(function (p) { return line('Every chat of ' + esc(pname(p)), '', btn('data-hprm-proj="' + esc(p) + '"', 'Remove', 'ds-btn--sm')); }).join('');
        openPanel('hp', 'Homepool for this browser',
          check('data-hpon' + (k.enabled !== false ? ' checked' : ''), 'PC browser key on', hp.refusal || 'Off: homepool tabs stop loading at once', hp.refusal ? 'brd-bad' : '')
          + head('Exits now', 'each network keeps one line, so its tabs keep one address') + (rows ? card(rows) : para('No networks.'))
          + head('Networks it may use') + avail.map(function (n) { return chk(n, k.networks.indexOf(n.id) >= 0); }).join('')
          + check('data-hpfb' + (k.fallbackToServer ? ' checked' : ''), 'Leave from the server when no exit is up')
          + head('Chats you approved', 'others ask you first, in Homepool \u203a Requests') + (chats ? card(chats) : para('None yet.')),
          btn('data-pan="close"', 'Close') + btn('data-pan="hp-save"', 'Save', 'ds-btn--primary'));
      }
      if (keep) panelEl.querySelectorAll('[data-hpnet],[data-hpfb],[data-hpon]').forEach(function (c) { var v = ticked[c.dataset.hpnet || (c.hasAttribute('data-hpfb') ? ' fb' : ' on')]; if (v !== undefined && !c.disabled) c.checked = v; });
      hpKick();
    }
    function hpPicked() {
      var nets = []; panelEl.querySelectorAll('[data-hpnet]').forEach(function (c) { if (c.checked && !c.disabled) nets.push(c.dataset.hpnet); });
      var fb = panelEl.querySelector('[data-hpfb]');
      return { networks: nets, fallbackToServer: !!(fb && fb.checked) };
    }
    panelEl.addEventListener('click', function (e) {
      var b = e.target.closest('[data-pan="hp-create"],[data-pan="hp-save"],[data-hprm-chat],[data-hprm-proj]'); if (!b) return;
      e.stopPropagation();
      var job;
      if (b.dataset.hprmChat) job = hpAct({ action: 'browser-revoke', chatId: b.dataset.hprmChat });
      else if (b.dataset.hprmProj) job = hpAct({ action: 'browser-revoke', project: b.dataset.hprmProj });
      else {
        var pick = hpPicked();
        if (!pick.networks.length) { toast('Choose at least one network', 'error'); return; }
        if (b.dataset.pan === 'hp-create') job = hpAct({ action: 'key-add', key: { kind: 'browser', name: 'PC browser', networks: pick.networks, fallbackToServer: pick.fallbackToServer, slots: 2 } });
        else { var on = panelEl.querySelector('[data-hpon]'); job = hpAct({ action: 'key-update', id: hp.key.id, key: { networks: pick.networks, fallbackToServer: pick.fallbackToServer, enabled: !!(on && on.checked) } }); }
      }
      job.then(function () { toast('Saved'); return refreshHp(true); }, function (err) { toast(String(err && err.message || err), 'error'); });
    });

    function newTab(url, network, activate, opts) {
      opts = opts || {};
      var p = opts.project || project;
      if (!p) { toast('Select a project first', 'error'); return null; }
      var ps = proj(p);
      if (ps.tabs.length >= MAX_TABS) { if (!opts.quiet) toast('At most ' + MAX_TABS + ' tabs per project', 'error'); return null; }
      var t = { id: uid(), url: url || 'about:blank', title: '', device: 0, network: network === 'server' ? 'server' : isHp(network) ? network : 'client' };
      ps.tabs.push(t);
      if (activate || !ps.active) ps.active = t.id;
      persist();
      var r = ensure(t, p, { load: opts.load !== false });
      if (p === project) { renderTabs(); showActive(); }
      return { tab: t, rt: r };
    }

    // Make the tab's <webview> if it has none. Never moves an existing one.
    function ensure(t, p, opts) {
      if (runtime[t.id] && runtime[t.id].wv) return runtime[t.id];
      opts = opts || {};
      var r = runtime[t.id] = runtime[t.id] || { ann: [], state: {} };
      r.unloaded = false; r.sleeping = false;
      var wv = document.createElement('webview');
      wv.addEventListener('focus', function () { if (curHold) setTimeout(giveBackFocus, 0); });
      wv.className = 'brd-wv';
      wv.setAttribute('partition', partitionOf(t.network));
      wv.setAttribute('src', 'about:blank');
      wv.setAttribute('tabindex', '-1');
      // Links that open a window become drawer tabs (the main process refuses the window itself).
      wv.setAttribute('allowpopups', '');
      wv.dataset.tab = t.id;
      r.wv = wv; r.network = t.network;
      var load = opts.load !== false;
      r.attached = new Promise(function (resolve, reject) {
        wv.addEventListener('dom-ready', function once() {
          wv.removeEventListener('dom-ready', once);
          var id; try { id = wv.getWebContentsId(); } catch (e) { reject(e); return; }
          api.attach({ tabId: t.id, project: p, network: t.network, wcId: id }).then(function (res) {
            if (!res || !res.ok) { reject(new Error((res && res.error) || 'attach failed')); return; }
            r.ready = true; r.emuKey = ''; r.shownSent = undefined;
            layout(); showActive();
            if (load && t.url && t.url !== 'about:blank') api.navigate(t.id, t.url);
            resolve();
          }, reject);
        });
      });
      r.attached.catch(function (err) { r.diag = 'This tab could not start: ' + (err && err.message || err); renderBar(); });
      views.appendChild(wv);
      layout();
      return r;
    }

    function closeTab(tabId) {
      var f = findTab(tabId); if (!f) return;
      var ps = proj(f.project);
      var i = ps.tabs.findIndex(function (x) { return x.id === tabId; });
      ps.tabs.splice(i, 1);
      if (ps.active === tabId) ps.active = ps.tabs[Math.max(0, i - 1)] ? ps.tabs[Math.max(0, i - 1)].id : null;
      var r = runtime[tabId];
      if (r && r.wv) { try { r.wv.remove(); } catch (e) { /* gone */ } }
      delete runtime[tabId];
      api.detach(tabId);
      persist();
      if (f.project === project) { renderTabs(); showActive(); }
    }

    function activate(tabId) {
      var f = findTab(tabId); if (!f) return;
      proj(f.project).active = tabId; persist();
      if (f.project === project) { renderTabs(); showActive(); }
    }

    // Show the current project's active tab; every other page stays laid out, invisible.
    function showActive() {
      var t = st.open ? activeTab() : null;
      if (t) ensure(t, project);
      Object.keys(runtime).forEach(function (id) {
        var r = runtime[id]; if (!r.wv) return;
        var on = !!t && id === t.id;
        r.wv.classList.toggle('on', on);
        // Which tab is on screen: the main process lets the others fall asleep.
        if (r.ready && r.shownSent !== on && api.visible) { r.shownSent = on; api.visible(id, on); }
      });
      renderBar(); renderAnn(); layout();
    }

    // ─── Layout + device emulation ───
    function boxFor(t, sw, sh) {
      var dev = t.device === 'custom' ? (t.custom ? { w: t.custom.w, h: t.custom.h, dpr: 1, mobile: false, ua: '' } : null) : DEVICES[t.device || 0];
      if (!dev || dev.responsive) return { left: 0, top: 0, width: sw, height: sh, scale: 1, config: null, pageW: sw, pageH: sh };
      var pad = 10;
      var scale = Math.min(Math.max(40, sw - pad * 2) / dev.w, Math.max(40, sh - pad * 2) / dev.h);
      var bw = Math.round(dev.w * scale), bh = Math.round(dev.h * scale);
      return { left: Math.round((sw - bw) / 2), top: Math.round((sh - bh) / 2), width: bw, height: bh, scale: scale, pageW: dev.w, pageH: dev.h,
        config: { width: dev.w, height: dev.h, deviceScaleFactor: dev.dpr || 0, mobile: !!dev.mobile, ua: dev.ua || '' } };
    }
    function layout() {
      var sw = Math.max(2, Math.round(stage.clientWidth)), sh = Math.max(2, Math.round(stage.clientHeight));
      Object.keys(runtime).forEach(function (id) {
        var r = runtime[id]; if (!r.wv) return;
        var f = findTab(id); if (!f) return;
        var b = boxFor(f.tab, sw, sh);
        r.box = b;
        var s = r.wv.style;
        var px = function (v) { return v + 'px'; };
        if (s.left !== px(b.left)) s.left = px(b.left);
        if (s.top !== px(b.top)) s.top = px(b.top);
        if (s.width !== px(b.width)) s.width = px(b.width);
        if (s.height !== px(b.height)) s.height = px(b.height);
        if (r.ready) {
          var key = JSON.stringify(b.config) + '|' + b.scale.toFixed(3);
          if (key !== r.emuKey) { r.emuKey = key; api.emulate(id, b.config, b.scale); }
        }
      });
      positionAnn();
    }
    if (window.ResizeObserver) new ResizeObserver(function () { layout(); }).observe(stage);
    window.addEventListener('resize', function () { applyWidth(); layout(); });

    // ─── Annotations ───
    // Kept per tab in page CSS pixels (viewport), so they line up at any
    // device scale: overlay px = page px * box.scale.
    function positionAnn() {
      var t = activeTab(); var r = t && runtime[t.id];
      placeCursor(0);
      if (!st.open || !r || !r.box) { annEl.style.display = 'none'; return; }
      annEl.style.display = '';
      annEl.style.left = r.box.left + 'px'; annEl.style.top = r.box.top + 'px';
      annEl.style.width = r.box.width + 'px'; annEl.style.height = r.box.height + 'px';
      renderAnn();
    }

    // ─── The chat's cursor ───
    // browser_mouse on a drawer tab (app/browser-pointer.js) asks for it
    // before each step: it glides to where the chat is about to point, shows
    // a ring while a button is held and a ripple on a press, and fades away
    // once the chat stops using the mouse (it stays while a button is held).
    // Kept per tab in page CSS pixels, like the annotations.
    var CUR_IDLE_MS = 1800, CUR_HELD_MS = 60000;
    var curTimer = null;
    function curOnScreen(f) {
      var t = activeTab();
      return st.open && !!t && f.project === project && t.id === f.tab.id && document.visibilityState === 'visible';
    }
    function placeCursor(ms, linear) {
      var t = activeTab(); var r = t && runtime[t.id]; var c = r && r.cur;
      if (!st.open || !r || !r.box || !c || c.x == null || !(c.until > Date.now())) { curEl.classList.remove('on', 'down'); return; }
      var k = r.box.scale || 1;
      curEl.style.transition = ms > 0
        ? 'transform ' + ms + 'ms ' + (linear ? 'linear' : 'cubic-bezier(.3,.7,.3,1)') + ', opacity .2s ease'
        : 'opacity .2s ease';
      curEl.style.transform = 'translate(' + Math.round(r.box.left + c.x * k) + 'px,' + Math.round(r.box.top + c.y * k) + 'px)';
      curEl.classList.add('on');
      curEl.classList.toggle('down', !!c.pressed);
    }
    function cursorRipple(r, c) {
      var k = r.box.scale || 1;
      var d = document.createElement('div');
      d.className = 'brd-rip';
      d.style.left = Math.round(r.box.left + c.x * k) + 'px'; d.style.top = Math.round(r.box.top + c.y * k) + 'px';
      stage.appendChild(d);
      var gone = function () { d.remove(); };
      if (d.animate && !(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) {
        d.animate([{ transform: 'scale(0.3)', opacity: 0.9 }, { transform: 'scale(1.3)', opacity: 0 }], { duration: 450, easing: 'ease-out', fill: 'forwards' }).onfinish = gone;
      }
      setTimeout(gone, 600);
    }
    // A chat's mouse input focuses the tab it lands in (it is real input), which
    // took the cursor out of whatever the person was typing in elsewhere in the
    // app. While a chat's mouse action runs, a text field the person is in is
    // remembered and given its focus back (the tab can still take focus when
    // nobody is typing).
    var curHold = null, curHoldTimer = null;
    function typingField(el) {
      if (!el || el === document.body || root.contains(el)) return false;
      if (el.tagName === 'TEXTAREA' || el.isContentEditable) return true;
      return el.tagName === 'INPUT' && !/^(button|submit|reset|checkbox|radio|range|color|file|image|hidden)$/i.test(el.type || '');
    }
    function holdFocus() {
      if (!curHold && typingField(document.activeElement)) curHold = { el: document.activeElement };
      clearTimeout(curHoldTimer);
      curHoldTimer = setTimeout(function () { curHold = null; }, 15000);
    }
    function giveBackFocus() {
      var h = curHold; if (!h || !h.el.isConnected || document.activeElement === h.el) return;
      try { h.el.focus({ preventScroll: true }); } catch (e) { /* gone */ }
    }
    function moveCursor(f, a) {
      var r = runtime[f.tab.id]; if (!r) return 0;
      var c = r.cur || (r.cur = {});
      var ms = clamp(Math.round(Number(a.ms) || 0), 0, 10000);
      var x = Number(a.x), y = Number(a.y);
      if (!isFinite(x) || !isFinite(y)) return 0;
      if (!curOnScreen(f) || !r.box) {
        // Nobody can see it: remember where it is, and do not hold the chat up.
        c.x = x; c.y = y; c.pressed = !!a.pressed; c.until = 0;
        return 0;
      }
      if (!curEl.classList.contains('on')) {
        // Coming back after a pause: appear where it was, then glide; the
        // first time, appear right where it is pointing.
        if (c.x != null) { c.until = Date.now() + 1000; placeCursor(0); void curEl.offsetWidth; }
        else ms = 0;
      }
      c.x = x; c.y = y; c.pressed = !!a.pressed;
      var stay = ms + (c.pressed ? CUR_HELD_MS : CUR_IDLE_MS);
      c.until = Date.now() + stay;
      placeCursor(ms, !!a.linear);
      if (a.click) cursorRipple(r, c);
      clearTimeout(curTimer);
      curTimer = setTimeout(function () { placeCursor(0); }, stay + 50);
      return ms;
    }
    var SVGNS = 'http://www.w3.org/2000/svg';
    function el(name, attrs) { var e = document.createElementNS(SVGNS, name); Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); }); return e; }
    function colorOf(a) { return a.by === 'claude' ? CLAUDE : YOU; }
    function renderAnn() {
      var t = activeTab(); var r = t && runtime[t.id];
      while (svg.firstChild) svg.removeChild(svg.firstChild);
      annEl.querySelectorAll('.brd-lbl').forEach(function (x) { x.remove(); });
      if (!r || !r.box) return;
      var k = r.box.scale || 1;
      var defs = el('defs', {});
      [CLAUDE, YOU].forEach(function (c, i) {
        var m = el('marker', { id: 'brd-arr' + i, viewBox: '0 0 10 10', refX: '9', refY: '5', markerWidth: '7', markerHeight: '7', orient: 'auto-start-reverse' });
        m.appendChild(el('path', { d: 'M0,0 L10,5 L0,10 z', fill: c })); defs.appendChild(m);
      });
      svg.appendChild(defs);
      r.ann.forEach(function (a, i) {
        var c = colorOf(a);
        if (a.kind === 'box') svg.appendChild(el('rect', { x: a.x * k, y: a.y * k, width: a.width * k, height: a.height * k, fill: c + '22', stroke: c, 'stroke-width': 2.5, rx: 3 }));
        else if (a.kind === 'element') svg.appendChild(el('rect', { x: a.x * k, y: a.y * k, width: a.width * k, height: a.height * k, fill: c + '18', stroke: c, 'stroke-width': 2, 'stroke-dasharray': '6 3', rx: 2 }));
        else if (a.kind === 'arrow') svg.appendChild(el('line', { x1: a.x * k, y1: a.y * k, x2: a.toX * k, y2: a.toY * k, stroke: c, 'stroke-width': 3, 'marker-end': 'url(#brd-arr' + (a.by === 'claude' ? 0 : 1) + ')' }));
        else if (a.kind === 'pen' && a.points) svg.appendChild(el('polyline', { points: a.points.map(function (p) { return (p[0] * k) + ',' + (p[1] * k); }).join(' '), fill: 'none', stroke: c, 'stroke-width': 3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
        else if (a.kind === 'pin') {
          var g = el('g', {});
          g.appendChild(el('circle', { cx: a.x * k, cy: a.y * k, r: 11, fill: c, stroke: INK, 'stroke-width': 2 }));
          var tx = el('text', { x: a.x * k, y: a.y * k + 4, 'text-anchor': 'middle', fill: INK, 'font-size': 11, 'font-weight': 700, 'font-family': 'system-ui, sans-serif' });
          tx.textContent = String(i + 1); g.appendChild(tx); svg.appendChild(g);
        }
        if (a.text || a.kind === 'label' || a.kind === 'element') {
          var lbl = document.createElement('div');
          lbl.className = 'brd-lbl ' + (a.by === 'claude' ? 'claude' : 'you');
          var boxy = a.kind === 'box' || a.kind === 'element';
          var ax = boxy ? a.x * k : (a.kind === 'arrow' ? a.x * k : a.x * k + 17);
          var ay = boxy ? a.y * k + a.height * k + 4 : (a.kind === 'arrow' ? a.y * k - 24 : a.y * k - 11);
          if (a.kind === 'pen' && a.points && a.points.length) { ax = a.points[a.points.length - 1][0] * k + 6; ay = a.points[a.points.length - 1][1] * k; }
          lbl.style.left = Math.max(0, Math.min(ax, r.box.width - 60)) + 'px';
          lbl.style.top = Math.max(0, Math.min(ay, r.box.height - 22)) + 'px';
          lbl.innerHTML = '<span class="brd-who">' + (i + 1) + (a.by === 'claude' ? ' Claude' : '') + '</span>' + esc(a.text || '')
            + (a.kind === 'element' && a.selector ? '<span class="brd-css">' + esc(a.selector) + '</span>' : '');
          annEl.appendChild(lbl);
        }
      });
      renderMode();
      var cnt = root.querySelector('.brd-count');
      var mine = r.ann.filter(function (a) { return a.by !== 'claude'; }).length;
      cnt.textContent = r.ann.length ? (mine + ' yours' + (r.ann.length - mine ? ', ' + (r.ann.length - mine) + ' from Claude' : '')) : 'Select an element, or draw';
    }

    function setAnnotating(on) {
      annotating = !!on && !!activeTab();
      annBar.hidden = !annotating;
      annEl.classList.toggle('drawing', annotating);
      annEl.classList.toggle('picking', annotating && annTool === 'pick');
      hideHover();
      if (annotating) fillChats();
      press(root.querySelector('[data-brd="annotate"]'), annotating);
      closeNote();
      layout();
    }
    function fillChats() {
      var list = (host.listChats && project) ? host.listChats(project) : [];
      var keep = chatSel.value;
      var pick = list.find(function (c) { return c.id === keep; }) || list.find(function (c) { return c.focused; }) || list[0];
      chatSel.setOptions(list.length ? list.map(function (c) { return [c.id, c.title || 'Chat']; }) : [['', 'No chat open in this project']], pick ? pick.id : '');
      chatSel.disabled = !list.length;
      renderMode();
    }

    // Sending: "CSS selectors" sends the selected elements' notes and
    // selectors as text; "Full screenshot" attaches the page with every mark
    // drawn in (selected elements still listed with their selectors). Drawn
    // marks (pin, box, freehand) have no selector, so once there is one only
    // the screenshot can carry it.
    function renderMode() {
      var t = activeTab(); var r = t && runtime[t.id];
      var anns = ((r && r.ann) || []).filter(function (a) { return a.by !== 'claude'; });
      var drawn = anns.some(function (a) { return a.kind !== 'element' && !a.selector; });
      var picked = anns.some(function (a) { return a.kind === 'element' || a.selector; });
      var noChat = !chatSel.value;
      var css = root.querySelector('[data-ann="send-css"]'), shot = root.querySelector('[data-ann="send-shot"]');
      css.disabled = noChat || drawn || !picked;
      name(css, noChat ? 'Open a chat in this project first'
        : drawn ? 'CSS selectors: not available while something is drawn on the page (a drawing has no selector). Send the full screenshot, or clear the drawing.'
        : !picked ? 'CSS selectors: select an element first'
        : 'Send to the chat: the selected elements, with their notes and CSS selectors (no picture)');
      shot.disabled = noChat;
      name(shot, noChat ? 'Open a chat in this project first' : 'Send to the chat: the full screenshot with your marks drawn in' + (picked ? ', and the selected elements\' selectors' : ''));
    }

    // Element picker: what is under the pointer, outlined with its selector.
    var hovEl = null, hovBusy = false, hovNext = null;
    function hideHover() { hovNext = null; if (hovEl) { hovEl.remove(); hovEl = null; } }
    function showHover(e) {
      var t = activeTab(); var r = t && runtime[t.id];
      if (!e || !r || !r.box || !annotating || annTool !== 'pick') { hideHover(); return; }
      var k = r.box.scale || 1;
      if (!hovEl) { hovEl = document.createElement('div'); hovEl.className = 'brd-hov'; hovEl.innerHTML = '<span></span>'; annEl.appendChild(hovEl); }
      hovEl.style.left = (e.rect.x * k) + 'px'; hovEl.style.top = (e.rect.y * k) + 'px';
      hovEl.style.width = Math.max(2, e.rect.width * k) + 'px'; hovEl.style.height = Math.max(2, e.rect.height * k) + 'px';
      hovEl.firstChild.textContent = e.selector;
    }
    function hoverLoop() {
      if (!hovNext || hovBusy) return;
      var t = activeTab(); if (!t) return;
      var p = hovNext; hovNext = null; hovBusy = true;
      api.describe(t.id, [p]).then(function (res) { hovBusy = false; if (annTool === 'pick' && annotating) showHover(res && res.elements && res.elements[0]); hoverLoop(); },
        function () { hovBusy = false; });
    }

    // Drawing: pointer coordinates → page CSS px.
    var drag = null;
    function toPage(ev) { var t = activeTab(); var r = runtime[t.id]; var b = annEl.getBoundingClientRect(); var k = r.box.scale || 1; return [Math.round((ev.clientX - b.left) / k), Math.round((ev.clientY - b.top) / k)]; }
    annEl.addEventListener('pointerdown', function (ev) {
      if (!annotating || ev.button !== 0 || ev.target.closest('.brd-note')) return;
      ev.preventDefault(); closeNote();
      var t = activeTab(); if (!t) return; var r = runtime[t.id];
      var p = toPage(ev);
      if (annTool === 'pin') { var a = { id: uid(), by: 'you', kind: 'pin', x: p[0], y: p[1], text: '' }; r.ann.push(a); renderAnn(); askNote(a); return; }
      if (annTool === 'pick') {
        api.describe(t.id, [p]).then(function (res) {
          var e = res && res.elements && res.elements[0]; if (!e) return;
          hideHover();
          var m = { id: uid(), by: 'you', kind: 'element', x: e.rect.x, y: e.rect.y, width: e.rect.width, height: e.rect.height, text: '', element: e, selector: e.selector };
          r.ann.push(m); renderAnn(); askNote(m);
        });
        return;
      }
      var a2 = annTool === 'pen' ? { id: uid(), by: 'you', kind: 'pen', points: [p], x: p[0], y: p[1], text: '' } : { id: uid(), by: 'you', kind: 'box', x: p[0], y: p[1], width: 1, height: 1, text: '' };
      drag = { a: a2, start: p };
      r.ann.push(a2);
      try { annEl.setPointerCapture(ev.pointerId); } catch (e) { /* synthetic pointer */ }
    });
    annEl.addEventListener('pointermove', function (ev) {
      if (!drag && annotating && annTool === 'pick' && !ev.target.closest('.brd-note')) { hovNext = toPage(ev); hoverLoop(); return; }
      if (!drag) return;
      var p = toPage(ev); var a = drag.a;
      if (a.kind === 'pen') { a.points.push(p); }
      else { a.x = Math.min(drag.start[0], p[0]); a.y = Math.min(drag.start[1], p[1]); a.width = Math.abs(p[0] - drag.start[0]); a.height = Math.abs(p[1] - drag.start[1]); }
      renderAnn();
    });
    annEl.addEventListener('pointerup', function () {
      if (!drag) return;
      var a = drag.a; drag = null;
      var t = activeTab(); var r = runtime[t.id];
      if ((a.kind === 'box' && (a.width < 4 || a.height < 4)) || (a.kind === 'pen' && a.points.length < 3)) { r.ann.splice(r.ann.indexOf(a), 1); renderAnn(); return; }
      if (a.kind === 'pen') {
        // Simplify the stroke, and anchor it at its middle point for "what is under it".
        var pts = a.points.filter(function (_, i) { return i % 2 === 0 || i === a.points.length - 1; }).slice(-400);
        a.points = pts; var mid = pts[Math.floor(pts.length / 2)]; a.x = mid[0]; a.y = mid[1];
      }
      renderAnn(); askNote(a);
    });
    var noteEl = null;
    function closeNote() { if (noteEl) { noteEl.remove(); noteEl = null; } }
    function askNote(a) {
      closeNote();
      var t = activeTab(); var r = runtime[t.id]; var k = r.box.scale || 1;
      noteEl = document.createElement('div'); noteEl.className = 'brd-note';
      noteEl.innerHTML = '<label class="ds-field ds-field--28"><input class="ds-field__input" type="text" placeholder="Note (Enter to keep, Esc to skip)" aria-label="Note"></label>';
      var boxy = a.kind === 'box' || a.kind === 'element';
      var ax = (boxy ? a.x + a.width : a.x) * k, ay = (boxy ? a.y + a.height : a.y) * k;
      noteEl.style.left = Math.max(0, Math.min(ax, r.box.width - 240)) + 'px';
      noteEl.style.top = Math.max(0, Math.min(ay + 6, r.box.height - 40)) + 'px';
      annEl.appendChild(noteEl);
      var inp = noteEl.querySelector('input');
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { a.text = inp.value.trim().slice(0, 500); closeNote(); renderAnn(); }
        else if (e.key === 'Escape') { closeNote(); }
        e.stopPropagation();
      });
      inp.addEventListener('blur', function () { if (noteEl && inp.value.trim()) { a.text = inp.value.trim().slice(0, 500); renderAnn(); } setTimeout(closeNote, 0); });
      setTimeout(function () { try { inp.focus(); } catch (e) { /* ignore */ } }, 0);
    }

    // A screenshot of the page with the marks drawn in, as base64 PNG.
    // only: which marks to draw (default all); numbered in that order.
    function composite(tabId, only) {
      var r = runtime[tabId];
      var marks = only ? r.ann.filter(only) : r.ann;
      return api.capture(tabId).then(function (cap) {
        if (!cap || !cap.ok) throw new Error((cap && cap.error) || 'capture failed');
        return new Promise(function (resolve, reject) {
          var img = new Image();
          img.onload = function () {
            var cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
            var g = cv.getContext('2d'); g.drawImage(img, 0, 0);
            var k = (img.width / (r.box.width || img.width)) * (r.box.scale || 1);
            marks.forEach(function (a, i) {
              var c = colorOf(a);
              g.lineWidth = 3 * img.width / (r.box.width || img.width); g.strokeStyle = c; g.fillStyle = c;
              if (a.kind === 'box') { g.strokeRect(a.x * k, a.y * k, a.width * k, a.height * k); }
              else if (a.kind === 'element') { g.setLineDash([6 * k, 3 * k]); g.strokeRect(a.x * k, a.y * k, a.width * k, a.height * k); g.setLineDash([]); }
              else if (a.kind === 'arrow') { g.beginPath(); g.moveTo(a.x * k, a.y * k); g.lineTo(a.toX * k, a.toY * k); g.stroke(); var ang = Math.atan2(a.toY - a.y, a.toX - a.x); var hl = 12 * k; g.beginPath(); g.moveTo(a.toX * k, a.toY * k); g.lineTo(a.toX * k - hl * Math.cos(ang - 0.45), a.toY * k - hl * Math.sin(ang - 0.45)); g.lineTo(a.toX * k - hl * Math.cos(ang + 0.45), a.toY * k - hl * Math.sin(ang + 0.45)); g.closePath(); g.fill(); }
              else if (a.kind === 'pen' && a.points) { g.beginPath(); a.points.forEach(function (p, j) { if (j) g.lineTo(p[0] * k, p[1] * k); else g.moveTo(p[0] * k, p[1] * k); }); g.stroke(); }
              var lx = a.x * k, ly = a.y * k;
              var rad = 11 * img.width / (r.box.width || img.width);
              g.beginPath(); g.arc(a.kind === 'pin' ? lx : lx + rad, a.kind === 'pin' ? ly : ly + rad, rad, 0, Math.PI * 2); g.fill();
              g.fillStyle = INK; g.font = 'bold ' + Math.round(rad * 1.1) + 'px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
              g.fillText(String(i + 1), a.kind === 'pin' ? lx : lx + rad, a.kind === 'pin' ? ly : ly + rad);
            });
            resolve(cv.toDataURL('image/png').split(',')[1]);
          };
          img.onerror = function () { reject(new Error('could not read the capture')); };
          img.src = 'data:image/png;base64,' + cap.data;
        });
      });
    }
    function anchorOf(a) {
      if (a.kind === 'box' || a.kind === 'element') return [a.x + a.width / 2, a.y + a.height / 2];
      if (a.kind === 'arrow') return [a.toX, a.toY];
      return [a.x, a.y];
    }
    function annList(r) {
      return r.ann.map(function (a, i) {
        var o = { n: i + 1, by: a.by === 'claude' ? 'claude' : 'person', kind: a.kind, text: a.text || '', x: a.x, y: a.y, anchor: anchorOf(a) };
        if (a.kind === 'box' || a.kind === 'element') { o.width = a.width; o.height = a.height; }
        if (a.kind === 'element' && a.element) o.picked = a.element;
        else if (a.selector) o.picked = { selector: a.selector };
        if (a.kind === 'arrow') { o.toX = a.toX; o.toY = a.toY; }
        if (a.kind === 'pen') o.points = a.points.length;
        return o;
      });
    }

    function sendToChat(withShot) {
      var t = activeTab(); if (!t) return;
      var r = runtime[t.id]; var chatId = chatSel.value;
      if (!chatId) { toast('Open a chat in this project first', 'error'); return; }
      // What you send is your marks (a chat knows its own), numbered 1.. in
      // the text and in the screenshot alike.
      var mineOnly = function (a) { return a.by !== 'claude'; };
      var list = annList(r).filter(function (a) { return a.by !== 'claude'; });
      list.forEach(function (a, i) { a.n = i + 1; });
      var drawn = list.filter(function (a) { return !a.picked; });
      if (!withShot && (drawn.length || !list.length)) { renderMode(); return; }
      root.querySelectorAll('.brd-send').forEach(function (b) { b.disabled = true; });
      (withShot ? composite(t.id, mineOnly) : Promise.resolve(null)).then(function (png) {
        var s = (r.state && r.state.url) || t.url || '';
        var lines = ['Browser: ' + s + (t.title ? ' (' + t.title + ')' : '') + ', viewport ' + Math.round(r.box.pageW) + 'x' + Math.round(r.box.pageH)
          + (t.network === 'server' ? ', server network' : '') + ' [drawer tab key: drawer:' + t.id + ']'
          + (withShot ? ', screenshot attached with the marks numbered' : '')];
        list.forEach(function (a) {
          var who = '';
          if (a.picked) {
            var e = a.picked;
            lines.push(a.n + '. ' + who + (a.kind === 'element' ? 'element' : a.kind) + (a.text ? ': ' + a.text : ''));
            lines.push('   selector: ' + e.selector);
            if (e.tag) lines.push('   element: <' + e.tag + '>' + (e.text ? ' "' + e.text.slice(0, 100) + '"' : ''));
            if (e.html) {
              // One line, whitespace collapsed, and cut at a tag's end where it can be (marked when cut).
              var h = String(e.html).replace(/\s+/g, ' ').trim();
              if (h.length > 200) { var cutAt = h.lastIndexOf('>', 200); h = h.slice(0, cutAt > 80 ? cutAt + 1 : 200) + ' \u2026'; }
              lines.push('   html: ' + h);
            }
          } else {
            var where = a.kind === 'box' ? 'box at ' + Math.round(a.x) + ',' + Math.round(a.y) + ' size ' + Math.round(a.width) + 'x' + Math.round(a.height)
              : a.kind === 'pen' ? 'drawing around ' + Math.round(a.anchor[0]) + ',' + Math.round(a.anchor[1])
              : a.kind + ' at ' + Math.round(a.anchor[0]) + ',' + Math.round(a.anchor[1]);
            lines.push(a.n + '. ' + who + where + ' (see the screenshot)' + (a.text ? ': ' + a.text : ''));
          }
        });
        if (!list.length) lines.push('(no marks: the page as it is)');
        return host.sendToChat(chatId, lines.join('\n'), png);
      }).then(function () { toast('Added to the chat: press Send there'); }, function (err) { toast('Could not attach: ' + (err && err.message || err), 'error'); })
        .then(function () { renderMode(); });
    }

    // ─── History and browsing data ───
    // One browser per client: every tab in every project shares cookies,
    // logins, site storage and this history (tabs on the server's network
    // have a second profile: a profile is what a proxy is set on).
    var histTimer = null;
    urlEl.addEventListener('input', function () {
      clearTimeout(histTimer);
      var q = urlEl.value.trim();
      histTimer = setTimeout(function () {
        if (!api.history || !q) { histList.innerHTML = ''; return; }
        api.history(q, 8).then(function (r) {
          histList.innerHTML = ((r && r.items) || []).map(function (h) { return '<option value="' + esc(h.url) + '" label="' + esc(h.title || '') + '"></option>'; }).join('');
        }, function () {});
      }, 120);
    });
    function ago(t) {
      var m = Math.round((Date.now() - t) / 60000);
      if (m < 1) return 'now'; if (m < 60) return m + ' min'; var h = Math.round(m / 60); if (h < 24) return h + ' h';
      return DS.dateText(t, { clock: false });
    }
    function openMenu(b) {
      DS.menuAt(0, 0, [
        { label: 'History', icon: 'clock', run: function () { showHistory(); } },
        pwApi ? { label: 'Passwords', icon: 'lock', run: function () { showPasswords(); } } : null,
        { label: 'Clear browsing data\u2026', icon: 'trash', run: showClear },
        '-',
        { label: st.side === 'left' ? 'Open on the right' : 'Open on the left', icon: st.side === 'left' ? 'chevron-right' : 'chevron-left', run: function () {
          st.side = st.side === 'left' ? 'right' : 'left'; persist(); applySide(); renderTabs(); applyWidth(); layout(); if (host.onLayout) host.onLayout();
        } },
      ], { trigger: b, align: 'end', label: 'Browser' });
    }

    // ─── The panels over the page: History, Passwords, Homepool ───
    function para(text) { return '<p class="brd-p">' + esc(text) + '</p>'; }
    function head(t, note) { return '<div class="ds-sect brd-sect"><span class="ds-sect__t">' + esc(t) + '</span>' + (note ? '<span class="ds-sect__r">' + esc(note) + '</span>' : '') + '</div>'; }
    function card(rows) { return '<div class="ds-card ds-card--list">' + rows + '</div>'; }
    // One line of a list: a name, a smaller line under it, and what stands at its right (HTML the caller escaped).
    function line(nameHtml, sub, right, attr) {
      return '<div class="brd-line"' + (attr ? ' ' + attr : '') + '><span class="brd-line__b"><span class="brd-line__t">' + nameHtml + '</span>' + (sub ? '<span class="brd-line__s">' + esc(sub) + '</span>' : '') + '</span>' + right + '</div>';
    }
    // body: HTML or an element. foot: its buttons, as HTML.
    function openPanel(pan, title, body, foot) {
      panelEl.hidden = false; panelEl.dataset.pan = pan;
      panelEl.innerHTML = '<div class="brd-ph"><span class="brd-ph__t">' + esc(title) + '</span><span class="brd-sp"></span>' + ibtn('data-pan="close"', 'x', 'Close') + '</div><div class="brd-pb"></div>'
        + (foot ? '<div class="brd-pf">' + foot + '</div>' : '');
      var pb = panelEl.querySelector('.brd-pb');
      if (typeof body === 'string') pb.innerHTML = body; else pb.appendChild(body);
      return pb;
    }
    function closePanel() { clearTimeout(pwHide); panelEl.hidden = true; panelEl.innerHTML = ''; panelEl.dataset.pan = ''; }
    panelEl.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !e.defaultPrevented) closePanel(); });
    function showHistory() {
      var box = document.createElement('div'); box.className = 'brd-hist';
      var find = DS.search({ placeholder: 'Search history', onInput: list });
      var hl = document.createElement('div'); hl.className = 'ds-card ds-card--list brd-hl';
      box.appendChild(find); box.appendChild(hl);
      openPanel('history', 'History', box, btn('data-pan="clear"', 'Clear browsing data\u2026'));
      function list(q) {
        api.history(q || '', 200).then(function (r) {
          var items = (r && r.items) || [];
          hl.textContent = '';
          if (!items.length) { hl.appendChild(DS.empty({ icon: 'clock', title: q ? 'Nothing in the history matches' : 'No history yet' })); return; }
          items.forEach(function (h) {
            var row = DS.lrow({ name: h.title || h.url, sub: h.url, rt: [ago(h.at)], title: h.url, onClick: function () {
              closePanel();
              if (activeTab()) go(h.url); else newTab(h.url, 'client', true);
            } });
            row.classList.add('brd-hrow'); row.dataset.url = h.url;
            hl.appendChild(row);
          });
        });
      }
      list('');
      setTimeout(function () { try { find.focus(); } catch (e) { /* ignore */ } }, 0);
    }
    function siteOf(v) { return String(v || '').trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/[\/?#].*$/, '').replace(/:\d+$/, '').replace(/^\.+/, ''); }
    function showClear() {
      closePanel();
      var t0 = activeTab(); var here = '';
      try { here = t0 && /^https?:/.test(t0.url || '') ? new URL(t0.url).hostname : ''; } catch (e) { here = ''; }
      DS.form({
        title: 'Clear browsing data', okLabel: 'Clear', danger: true,
        fields: [
          { name: 'scope', kind: 'radio', label: 'Where', value: 'all', options: [['all', 'Every site'], ['site', 'Only this site', 'Its subdomains too']] },
          { name: 'site', kind: 'text', label: 'Site', mono: true, value: here, placeholder: 'example.com', required: true, show: function (v) { return v.scope === 'site'; } },
          { name: 'history', kind: 'check', value: true, label: 'Browsing history', desc: 'Every address visited, and each tab\u2019s back and forward list' },
          { name: 'cookies', kind: 'check', value: false, label: 'Cookies and site data', desc: 'Logins, local storage, databases, service workers. Signs you out of sites.' },
          { name: 'cache', kind: 'check', value: true, label: 'Cached images and files', desc: 'Pages load again from the network' },
        ].concat(pwApi ? [{ name: 'passwords', kind: 'check', value: false, label: 'Saved passwords', desc: 'Every saved login, on every site (not limited to one site)' }] : [])
          .concat([{ name: 'note', kind: 'note', text: 'For this computer\u2019s browser: every tab in every project, on every network. Open tabs stay open. For one site, the back and forward lists are left as they are.' }]),
        onOk: function (v) {
          if (!v.history && !v.cookies && !v.cache && !v.passwords) return { ok: false, error: 'Choose something to clear' };
          var site = siteOf(v.site);
          if (v.scope === 'site' && (!/^[a-z0-9.-]+$/.test(site) || (site.indexOf('.') < 0 && site !== 'localhost'))) return { ok: false, field: 'site', error: 'Type a site, such as example.com' };
          if (v.passwords) return true;   // asked about first, below
          return clearNow(v, site);
        },
      }).then(function (v) {
        if (!v || !v.passwords) return;
        DS.ask({ title: 'Delete every saved password?', body: 'All of them on this computer. This cannot be undone.', confirm: 'Delete', danger: true }, { icon: 'trash', onOk: function () {
          return pwApi.clear().then(function () { toast('Saved passwords deleted'); if (v.history || v.cookies || v.cache) return clearNow(v, siteOf(v.site)); });
        } });
      });
    }
    function clearNow(v, site) {
      var what = { history: !!v.history, cookies: !!v.cookies, cache: !!v.cache };
      if (v.scope === 'site') what.site = site;
      return api.clear(what).then(function (r) { toast('Cleared' + (what.site ? ' for ' + what.site : '') + ': ' + (((r && r.cleared) || []).join(', ') || 'nothing')); return true; },
        function (err) { throw new Error('Could not clear: ' + (err && err.message || err)); });
    }
    root.addEventListener('click', function (e) {
      var pan = e.target.closest('[data-pan]');
      if (pan) {
        e.stopPropagation(); var a = pan.dataset.pan;
        if (a === 'clear') showClear(); else if (a === 'close') closePanel();
      }
    });

    // ─── The network and device menus ───
    function netItem(t, v, label, desc) {
      return { label: label, desc: desc || '', checked: (t.network || 'client') === v, run: function () { setNetwork(t.id, v); if (isHp(v)) refreshHp(); } };
    }
    function netMenu(b) {
      var t = activeTab(); if (!t) return;
      // Fresh exits first: a node may have come or gone since the last look.
      var show = function () {
        if (activeTab() !== t) return;
        var cur = t.network || 'client';
        var offered = ((hp && hp.key && hp.networks) || []).filter(function (n) { return !n.selfNode; });
        var items = [netItem(t, 'client', netLabel('client')), netItem(t, 'server', netLabel('server'))];
        offered.forEach(function (n) { items.push(netItem(t, 'hp:' + n.id, netLabel('hp:' + n.id), exitText('hp:' + n.id))); });
        if (isHp(cur) && !offered.some(function (n) { return 'hp:' + n.id === cur; })) items.push(netItem(t, cur, netLabel(cur), exitText(cur)));
        if (hp) items.push('-', { label: hp.key ? 'Homepool settings\u2026' : 'Homepool: set up\u2026', icon: 'homepool', run: function () { refreshHp().then(function () { showHp(); }); } });
        DS.menuAt(0, 0, items, { trigger: b, align: 'end', label: 'This tab\u2019s network' });
      };
      refreshHp().then(show, show);
    }
    function devMenu(b) {
      var t = activeTab(); if (!t) return;
      var pick = function (v) { return function () { t.device = v; persist(); layout(); renderBar(); }; };
      var items = DEVICES.map(function (d, i) { return { label: d.name, value: d.responsive ? '' : d.w + ' \u00d7 ' + d.h, checked: (t.device || 0) === i, run: pick(i) }; });
      if (t.device === 'custom') items.push({ label: 'Custom', value: t.custom ? t.custom.w + ' \u00d7 ' + t.custom.h : '', checked: true, run: function () {} });
      DS.menuAt(0, 0, items, { trigger: b, align: 'end', label: 'Device size' });
    }

    // ─── Toolbar ───
    function go(v) {
      var t = activeTab(); v = (v || '').trim(); if (!t || !v) return;
      var url = v;
      var hasScheme = /^https?:\/\//i.test(v) || v === 'about:blank';
      var looksHost = v.indexOf(' ') < 0 && (v.indexOf('.') > 0 || /^localhost(:\d+)?(\/|$)/i.test(v) || /^[\d.]+:\d+/.test(v));
      if (!hasScheme && !looksHost) url = 'https://www.google.com/search?q=' + encodeURIComponent(v);
      else if (!hasScheme) url = (/^(localhost|127\.|\[::1\])/i.test(v) ? 'http://' : 'https://') + v;
      t.url = url; persist();
      var r = ensure(t, project);
      r.attached.then(function () { api.navigate(t.id, url); });
      urlEl.blur();
    }
    urlEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') go(urlEl.value); else if (e.key === 'Escape') { urlEl.blur(); renderBar(); } });
    root.addEventListener('click', function (e) {
      var x = e.target.closest('[data-close]'); if (x) { e.stopPropagation(); closeTab(x.dataset.close); return; }
      var tb = e.target.closest('.brd-tab'); if (tb) { activate(tb.dataset.tab); return; }
      var tool = e.target.closest('[data-tool]');
      if (tool) { annTool = tool.dataset.tool; root.querySelectorAll('[data-tool]').forEach(function (b) { press(b, b === tool); }); annEl.classList.toggle('picking', annTool === 'pick'); hideHover(); return; }
      var an = e.target.closest('[data-ann]');
      if (an) {
        var t0 = activeTab(); var r0 = t0 && runtime[t0.id];
        if (an.dataset.ann === 'done') setAnnotating(false);
        else if (an.dataset.ann === 'clear' && r0) { r0.ann = r0.ann.filter(function (a) { return a.by === 'claude'; }); renderAnn(); }
        else if (an.dataset.ann === 'send-css') sendToChat(false);
        else if (an.dataset.ann === 'send-shot') sendToChat(true);
        return;
      }
      var b = e.target.closest('[data-brd]'); if (!b) return;
      var a = b.dataset.brd, t = activeTab();
      if (a === 'new') newTab(START, t ? t.network : 'client', true);
      else if (a === 'hide') close();
      else if (a === 'closeall') closeAll();
      else if (a === 'menu') openMenu(b);
      else if (a === 'netmenu') netMenu(b);
      else if (a === 'devmenu') devMenu(b);
      else if (!t) return;
      else if (a === 'back' || a === 'forward' || a === 'reload') api.nav(t.id, a);
      else if (a === 'pw') pwSiteMenu();
      else if (a === 'devtools') api.devtools(t.id);
      else if (a === 'annotate') setAnnotating(!annotating);
    });
    tabsEl.addEventListener('keydown', function (e) {
      var tb = e.target.closest('.brd-tab'); if (!tb || e.target !== tb) return;
      var all = [].slice.call(tabsEl.querySelectorAll('.brd-tab')), i = all.indexOf(tb), to = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : -1;
      if (e.key === 'Delete') { e.preventDefault(); closeTab(tb.dataset.tab); }
      else if (all[to]) { e.preventDefault(); activate(all[to].dataset.tab); }
    });
    tabsEl.addEventListener('auxclick', function (e) { var tb = e.target.closest('.brd-tab'); if (tb && e.button === 1) closeTab(tb.dataset.tab); });

    // Switching network: a different partition, so a new <webview> (made in
    // place of the old, not moved); the page reloads at its current address.
    function setNetwork(tabId, network) {
      var f = findTab(tabId); if (!f) return Promise.reject(new Error('no such tab'));
      var t = f.tab; network = network === 'server' ? 'server' : isHp(network) ? network : 'client';
      if (t.network === network && runtime[tabId] && runtime[tabId].wv) return Promise.resolve();
      var r = runtime[tabId];
      var url = (r && r.state && r.state.url) || t.url;
      t.network = network; t.url = url; persist();
      var ann = r ? r.ann : [];
      if (r && r.wv) { try { r.wv.remove(); } catch (e) { /* gone */ } }
      delete runtime[tabId];
      var nr = ensure(t, f.project);
      nr.ann = ann;
      if (f.project === project) { renderTabs(); showActive(); }
      return nr.attached;
    }

    // ─── Page state from the main process ───
    api.onState(function (s) {
      var f = findTab(s.tabId); var r = runtime[s.tabId];
      if (!f || !r) return;
      if (s.diag) { r.diag = s.diag; if (f.project === project) renderBar(); return; }
      if (typeof s.sleeping === 'boolean') r.sleeping = s.sleeping;
      var prev = r.state && r.state.url;
      r.state = s; r.diag = '';
      if (s.url && s.url !== 'about:blank') f.tab.url = s.url;
      if (s.title) f.tab.title = s.title;
      // A new page: the old marks no longer point at anything.
      var strip = function (u) { return String(u || '').split('#')[0]; };
      if (prev && s.url && strip(prev) !== strip(s.url) && r.ann.length) { r.ann = []; }
      persist();
      if (f.project === project) { renderTabs(); renderBar(); renderAnn(); }
    });
    function refreshInfo(i) { if (i) info = i; if (project) { renderTabs(); renderBar(); } }
    api.info().then(refreshInfo, function () {});
    if (api.onInfo) api.onInfo(refreshInfo);

    // ─── Requests from the main process (the server's chats) ───
    function tabOut(t, p) {
      var r = runtime[t.id];
      return { tabId: t.id, project: p, url: (r && r.state && r.state.url) || t.url, title: t.title || '', network: t.network || 'client', sleeping: !!(r && r.sleeping),
        exit: isHp(t.network) ? exitText(t.network) : undefined,
        active: proj(p).active === t.id, shown: st.open && p === project && (activeTab() || {}).id === t.id, loaded: !!(r && r.ready),
        device: t.device === 'custom' ? (t.custom ? 'custom ' + t.custom.w + 'x' + t.custom.h : 'custom') : (DEVICES[t.device || 0] || DEVICES[0]).name };
    }
    function mustTab(tabId) { var f = findTab(tabId); if (!f) throw new Error('No such drawer tab (it may have been closed)'); return f; }
    function showTab(f) {
      proj(f.project).active = f.tab.id; persist();
      if (f.project === project) { if (!st.open) { st.open = true; persist(); applyOpen(); } renderTabs(); showActive(); }
    }
    // ─── Saved passwords (app/drawer-passwords.js, in the desktop app) ───
    // The desktop app notices a login, and once it looks signed in offers to
    // save it (or to update a saved one whose password changed). On a page
    // with a login form and a saved login it offers to fill it. Both prompts
    // sit under the address bar, for that tab, and can be dismissed. Saving
    // needs the owner's PIN to be set; showing a saved password asks for it.
    function hostOf(o) { try { return new URL(o).host; } catch (e) { return String(o || ''); } }
    function originOfUrl(u) { try { var x = new URL(u); return /^https?:$/.test(x.protocol) ? x.origin : ''; } catch (e) { return ''; } }
    function pinState() {
      if (!host.apiFetch) return Promise.resolve({ pinSet: false });
      return host.apiFetch('/api/lock').then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; });
    }
    function checkPin(pin) {
      return host.apiFetch('/api/lock/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin: pin }) })
        .then(function (r) { return r.json().catch(function () { return { ok: false, error: 'No answer' }; }); });
    }
    function renderPw() {
      if (!pwApi) return;
      var t = activeTab(); var r = t && runtime[t.id];
      var lockBtn = root.querySelector('[data-brd="pw"]');
      var s = (r && r.state) || {};
      lockBtn.hidden = !(t && s.logins > 0);
      name(lockBtn, s.logins > 1 ? s.logins + ' saved logins for this site' : 'A saved login for this site');
      var here = t ? originOfUrl(t.url) : '';
      var offer = r && r.pwOffer && r.pwOffer.origin === here ? r.pwOffer : null;
      var fill = !offer && r && r.pwFill && r.pwFill.origin === here ? r.pwFill : null;
      if (r && r.pwOffer && !offer) r.pwOffer = null;
      if (r && r.pwFill && !fill && !offer) r.pwFill = null;
      var key = offer ? 'o' + offer.offerId : fill ? 'f' + fill.origin + fill.logins.length : '';
      if (pwBar.dataset.key === key) return;
      pwBar.dataset.key = key;
      if (!offer && !fill) { pwBar.hidden = true; pwBar.innerHTML = ''; return; }
      pwBar.hidden = false;
      if (offer) {
        var upd = offer.kind === 'update';
        pwBar.innerHTML = ic('lock')
          + '<span class="brd-pwmsg">' + (upd ? 'Update the saved password for <b>' + esc(offer.username || 'this login') + '</b> on ' + esc(hostOf(offer.origin)) + '?'
            : 'Save the password for ' + esc(hostOf(offer.origin)) + '?') + '</span>'
          + (upd ? '' : '<label class="ds-field ds-field--28 brd-pwf"><input class="ds-field__input brd-pwuser" type="text" spellcheck="false" placeholder="Username" aria-label="Username" value="' + esc(offer.username) + '"></label>')
          + btn('data-pw="save"', upd ? 'Update' : 'Save', 'ds-btn--sm ds-btn--primary')
          + (upd ? '' : btn('data-pw="never" title="Never offer to save passwords for this site"', 'Never', 'ds-btn--sm'))
          + ibtn('data-pw="dismiss"', 'x', 'Not now');
      } else {
        pwBar.innerHTML = ic('lock')
          + '<span class="brd-pwmsg">Fill your saved login for ' + esc(hostOf(fill.origin)) + '?</span>'
          + (fill.logins.length > 1 ? '' : '<b class="brd-pwone">' + esc(fill.logins[0].username || '(no username)') + '</b>')
          + btn('data-pw="fill"', 'Fill', 'ds-btn--sm ds-btn--primary')
          + ibtn('data-pw="nofill"', 'x', 'Not for this site (until the app restarts)');
        if (fill.logins.length > 1) pwBar.insertBefore(DS.select({ size: 28, label: 'Login', cls: 'brd-pwpick', options: fill.logins.map(function (l) { return [l.id, l.username || '(no username)']; }), value: fill.logins[0].id }), pwBar.querySelector('[data-pw="fill"]'));
      }
    }
    function pwFill(tabId, id) {
      return pwApi.fill(tabId, id).then(function (res) {
        if (!res || !res.ok) { toast((res && res.error) || 'Could not fill', 'error'); return; }
        var r = runtime[tabId]; if (r) r.pwFill = null; renderPw();
      });
    }
    pwBar.addEventListener('click', function (e) {
      var b = e.target.closest('[data-pw]'); if (!b) return;
      var t = activeTab(); var r = t && runtime[t.id]; if (!r) return;
      var a = b.dataset.pw;
      if (a === 'fill' && r.pwFill) {
        var pick = pwBar.querySelector('.brd-pwpick');
        pwFill(t.id, pick ? pick.value : r.pwFill.logins[0].id);
      } else if (a === 'nofill' && r.pwFill) {
        pwApi.dismissFill(r.pwFill.origin); r.pwFill = null; renderPw();
      } else if (r.pwOffer) {
        var o = r.pwOffer;
        if (a === 'dismiss' || a === 'never') { pwApi.answer(o.offerId, a); r.pwOffer = null; renderPw(); if (a === 'never') toast('Passwords for ' + hostOf(o.origin) + ' will not be offered again (Passwords, in the menu, undoes it)'); return; }
        if (a === 'save') {
          var u = pwBar.querySelector('.brd-pwuser');
          b.disabled = true;
          pinState().then(function (st) {
            if (!st || !st.pinSet) { b.disabled = false; toast('Set your PIN first (Settings, PIN and PC lock): it protects your saved passwords.', 'error'); return; }
            return pwApi.answer(o.offerId, 'save', u ? u.value : undefined).then(function (res) {
              r.pwOffer = null; renderPw();
              if (res && res.ok) toast(res.done === 'updated' ? 'Password updated' : 'Password saved'); else toast((res && res.error) || 'Not saved', 'error');
            });
          });
        }
      }
    });
    pwBar.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.classList.contains('brd-pwuser')) { var s2 = pwBar.querySelector('[data-pw="save"]'); if (s2) s2.click(); } });
    if (pwApi) {
      pwApi.onOffer(function (o) {
        var r = runtime[o.tabId]; if (!r || !findTab(o.tabId)) return;
        if (o.available === false) { toast('A login was not saved: ' + (o.reason || 'no safe storage on this computer'), 'error'); return; }
        r.pwOffer = o; r.pwFill = null; pwBar.dataset.key = ''; renderPw();
      });
      pwApi.onFillOffer(function (o) {
        var r = runtime[o.tabId]; if (!r || !findTab(o.tabId) || r.pwOffer) return;
        r.pwFill = o; pwBar.dataset.key = ''; renderPw();
      });
    }
    // The lock button: this site's saved logins, to fill.
    function pwSiteMenu() {
      var t = activeTab(); if (!t || !pwApi) return;
      var here = originOfUrl(t.url);
      pwApi.list().then(function (res) {
        var mine = ((res && res.logins) || []).filter(function (l) { return l.origin === here; });
        if (!mine.length) { toast('No saved login for this site'); return; }
        if (mine.length === 1) { pwFill(t.id, mine[0].id); return; }
        var r = runtime[t.id]; if (!r) return;
        r.pwFill = { origin: here, logins: mine.map(function (l) { return { id: l.id, username: l.username }; }) };
        r.pwOffer = null; pwBar.dataset.key = ''; renderPw();
      });
    }
    // Menu, Passwords: every saved login; show (with the PIN), delete; the
    // sites that are never offered.
    var pwUnlocked = 0;   // a correct PIN shows passwords for 5 minutes
    var pwHide = null;    // the shown one hides again after 30 s, as a secret does
    var DOTS = '\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022';
    function showPasswords() {
      if (!pwApi) return;
      pwApi.list().then(function (res) {
        if (!res || !res.ok) { openPanel('pw-list', 'Saved passwords', DS.notice({ tone: 'bad', text: (res && res.error) || 'Not available' })); return; }
        var rows = (res.logins || []).map(function (l) {
          return line(esc(l.username || '(no username)'), hostOf(l.origin),
            '<code class="ds-mono brd-pwval">' + DOTS + '</code>' + ibtn('data-pwact="show"', 'eye', 'Show') + ibtn('data-pwact="del"', 'trash', 'Delete'), 'data-pwid="' + esc(l.id) + '"');
        }).join('');
        var never = (res.never || []).map(function (o) { return line(esc(hostOf(o)), '', btn('data-pwnever="' + esc(o) + '"', 'Remove', 'ds-btn--sm')); }).join('');
        var box = document.createElement('div');
        box.innerHTML = para('Kept on this computer only, encrypted for your account on it, as Chrome keeps them. Filling needs no PIN; showing one does. Chats can never read them.')
          + (rows ? card(rows) : '') + (never ? head('Never offered for') + card(never) : '');
        if (!rows) box.appendChild(DS.empty({ icon: 'lock', title: 'No saved passwords yet', body: 'Sign in to a site in a drawer tab and choose Save.' }));
        if (res.available === false) box.insertBefore(DS.notice({ tone: 'warn', text: res.reason || '' }), box.firstChild);
        openPanel('pw-list', 'Saved passwords', box);
      });
    }
    function hideRow(row) {
      var b = row.querySelector('[data-pwact="show"]');
      row.querySelector('.brd-pwval').textContent = DOTS; row.classList.remove('is-shown');
      b.innerHTML = ic('eye'); name(b, 'Show');
    }
    function revealRow(row) {
      return pwApi.reveal(row.dataset.pwid).then(function (res) {
        if (!res || !res.ok) { toast((res && res.error) || 'Could not show it', 'error'); return; }
        clearTimeout(pwHide);
        panelEl.querySelectorAll('.brd-line.is-shown').forEach(hideRow);
        var b = row.querySelector('[data-pwact="show"]');
        row.querySelector('.brd-pwval').textContent = res.password; row.classList.add('is-shown');
        b.innerHTML = ic('eye-off'); name(b, 'Hide');
        pwHide = setTimeout(function () { if (row.isConnected) hideRow(row); }, 30000);
      });
    }
    panelEl.addEventListener('click', function (e) {
      if (panelEl.dataset.pan !== 'pw-list') return;
      var nv = e.target.closest('[data-pwnever]');
      if (nv) { pwApi.unnever(nv.dataset.pwnever).then(showPasswords); return; }
      var b = e.target.closest('[data-pwact]'); if (!b) return;
      var row = b.closest('.brd-line');
      if (b.dataset.pwact === 'del') {
        DS.ask({ title: 'Delete this saved password?', body: row.querySelector('.brd-line__t').textContent + ' on ' + row.querySelector('.brd-line__s').textContent, confirm: 'Delete', danger: true },
          { icon: 'trash', onOk: function () { return pwApi.remove(row.dataset.pwid).then(function () { showPasswords(); }); } });
      } else if (row.classList.contains('is-shown')) hideRow(row);
      else if (Date.now() - pwUnlocked < 5 * 60 * 1000) revealRow(row);
      else {
        DS.form({ title: 'Your PIN', okLabel: 'Show', okIcon: 'eye', required: 'pin', fields: [{ name: 'pin', kind: 'secret', numeric: true, max: 8, label: 'PIN' }], onOk: function (v) {
          return checkPin(v.pin).then(function (res) {
            if (!res || !res.ok) return { ok: false, field: 'pin', error: (res && res.error) || 'That is not the PIN' };
            pwUnlocked = Date.now();
            return revealRow(row).then(function () { return true; });
          });
        } });
      }
    });

    var handlers = {
      list: function (a) {
        var p = String(a.project || '').toLowerCase();
        if (!p && a.all) {
          var all = [];
          Object.keys(st.projects).forEach(function (q) { proj(q).tabs.forEach(function (t) { all.push(tabOut(t, q)); }); });
          return { tabs: all };
        }
        return { tabs: proj(p).tabs.map(function (t) { return tabOut(t, p); }) };
      },
      open: function (a) {
        var p = String(a.project || '').toLowerCase();
        if (!p) throw new Error('no project');
        var n = newTab('about:blank', a.network, !!a.activate, { project: p, load: false, quiet: true });
        if (!n) throw new Error('This project already has ' + MAX_TABS + ' drawer tabs: close one first.');
        if (a.show) showTab({ tab: n.tab, project: p });
        return n.rt.attached.then(function () { return { tabId: n.tab.id }; });
      },
      ensure: function (a) {
        var f = mustTab(a.tabId);
        if (a.project && String(a.project).toLowerCase() !== f.project) throw new Error('That drawer tab belongs to another project.');
        var r = ensure(f.tab, f.project);
        return r.attached.then(function () { return { project: f.project, network: f.tab.network }; });
      },
      close: function (a) { mustTab(a.tabId); closeTab(a.tabId); return {}; },
      // An hour asleep (the main process decides): close the page, keep the tab.
      discard: function (a) {
        var f = mustTab(a.tabId); var r = runtime[a.tabId];
        if (!r || !r.wv) return {};
        var onScreen = st.open && f.project === project && (activeTab() || {}).id === a.tabId && document.visibilityState === 'visible';
        if (onScreen) throw new Error('The tab is on screen');
        var url = (r.state && r.state.url) || f.tab.url;
        if (url && url !== 'about:blank') f.tab.url = url;
        persist();
        try { r.wv.remove(); } catch (e) { /* gone */ }
        runtime[a.tabId] = { ann: [], state: { url: f.tab.url, title: f.tab.title }, unloaded: true };
        if (f.project === project) renderTabs();
        return {};
      },
      resize: function (a) {
        var f = mustTab(a.tabId);
        var w = clamp(Math.round(Number(a.width) || 0), 200, 3840), h = clamp(Math.round(Number(a.height) || 0), 200, 3840);
        f.tab.device = 'custom'; f.tab.custom = { w: w, h: h }; persist();
        layout(); if (f.project === project) renderBar();
        return {};
      },
      'set-network': function (a) { return setNetwork(a.tabId, a.network).then(function () { return {}; }); },
      annotate: function (a) {
        var f = mustTab(a.tabId);
        var r = runtime[f.tab.id] || ensure(f.tab, f.project);
        if (a.clear) r.ann = r.ann.filter(function (x) { return x.by !== 'claude'; });
        var drawn = 0;
        (a.shapes || []).forEach(function (s) {
          var x = { id: uid(), by: 'claude', kind: s.kind, x: s.x, y: s.y, text: s.text || '' };
          if (s.selector) x.selector = s.selector;
          if (s.kind === 'box') { x.width = s.width; x.height = s.height; }
          if (s.kind === 'arrow') { x.toX = s.toX; x.toY = s.toY; }
          if (s.kind === 'label' || s.kind === 'pin' || s.kind === 'box' || s.kind === 'arrow') { r.ann.push(x); drawn++; }
        });
        if (a.show) showTab(f);
        else if (f.project === project) renderAnn();
        return { drawn: drawn, total: r.ann.length };
      },
      // browser_mouse, before each step: draw the chat's cursor, and answer
      // once it has arrived so the page gets the event as the person sees it.
      cursor: function (a) {
        holdFocus();
        if (a.end) {
          // A button is still held (browser_mouse "down", or a move while
          // held): taking the focus out of the tab now would break the drag
          // in its page. The field gets it back after "up".
          if (a.pressed) return {};
          giveBackFocus();
          // A late focus change still comes back; then the hold ends.
          setTimeout(function () { giveBackFocus(); curHold = null; clearTimeout(curHoldTimer); }, 250);
          return {};
        }
        var ms = moveCursor(mustTab(a.tabId), a);
        return ms > 0 ? new Promise(function (res) { setTimeout(function () { res({}); }, ms); }) : {};
      },
      annotations: function (a) {
        var f = mustTab(a.tabId);
        var r = runtime[f.tab.id];
        if (!r || !r.box) throw new Error('That tab is not loaded');
        var out = { annotations: annList(r), viewport: { width: Math.round(r.box.pageW), height: Math.round(r.box.pageH) } };
        if (!a.image) return out;
        return composite(f.tab.id).then(function (png) { out.image = png; return out; });
      },
    };
    api.onRequest(function (req) {
      var fn = handlers[req && req.cmd];
      if (!fn) { api.reply(req.reqId, { ok: false, error: 'unknown request ' + (req && req.cmd) }); return; }
      Promise.resolve().then(function () { return fn(req.args || {}); }).then(function (res) {
        api.reply(req.reqId, Object.assign({ ok: true }, res || {}));
      }, function (err) { api.reply(req.reqId, { ok: false, error: (err && err.message) || String(err) }); });
    });

    // ─── Project switching ───
    function setProject(alias) {
      var p = alias ? String(alias).toLowerCase() : null;
      if (p === project) return;
      setAnnotating(false);
      project = p;
      renderTabs(); showActive();
    }

    applyOpen();
    api.ready();
    refreshHp();

    return {
      setProject: setProject,
      toggle: function () { if (st.open) close(); else open(); },
      open: open, close: close,
      openUrl: function (url, network) {
        if (!newTab(url, network, true)) return;
        if (!st.open) { st.open = true; persist(); applyOpen(); }
      },
      isOpen: function () { return st.open; },
      width: function () { return Math.max(MIN_W, Math.round(st.width || DEFAULT_W)); },
      fit: function () { applyWidth(); layout(); },
    };
  }

  window.CrundiBrowserDrawer = { init: init, DEVICES: DEVICES, PARTITIONS: PARTITIONS };
})();
