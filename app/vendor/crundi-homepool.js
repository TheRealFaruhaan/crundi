/**
 * crundi-homepool.js — the Homepool tab: the owner's control over the shared exit (docs/homepool.md,
 * src/homepool-service.js), on the design system (docs/design-system.md, Patterns, Homepool; redesign-7c 3.8).
 *
 *   The bar     a segment: Requests (first, with its count, only while some wait), Networks, Access, Activity; Add.
 *               On the phone the tab's name is the bar's title. It opens on Requests when one waits.
 *   Networks    this device as a node (the desktop app only, first), the server, the standalone homepool bridge,
 *               the owner's own networks, each a card with its nodes as rows: dot, name, address, its words, mobile
 *               data as a meter of its cap, a switch, "…" (Rename, Move to, New key, Remove)
 *   Access      a row for every key: who, through which networks and the exit's state ("up", "using the server",
 *               "none"), slots, expiry; "…" Edit, Switch off, New secret (software only), Revoke. A row opens the key:
 *               its figures, what it is for, how to use it (proxy lines, the port block), its slots
 *   Requests    what chats asked for, waiting: Approve, Change (the access page, filled in), Refuse
 *   Activity    the answered requests (where and when), and the change log as output
 *   Add         a node, a network, or access. Access is a page of its own (more than five fields): who, networks,
 *               falling back to the server, an expiry (1, 7, 30 days, never, or an exact one), a data cap, slots,
 *               a port block. What a node or a secret needs is shown once, with Copy the setup.
 *
 * Nothing is drawn while idle. There is no push for homepool, so while the tab shows a poll asks every 3 s; the same
 * answer writes nothing (each part of the page is written only when its markup changed), and the times it shows are
 * clock times ("14:05", "24 Dec, 14:05"), which stay true while the screen stands.
 *
 * Plain script outside webapp-html.js (that file is one template literal). Styles: src/design-system/homepool.css (hp-).
 *
 *   window.CrundiHomepool.mount(el, opts) -> view { show(), hide(), refresh(), back() -> bool }
 *
 * opts: apiFetch(path, init), toast(msg, kind), icon(name) -> svg, projects() -> [{ alias, name }],
 *       desktop: window.api.homepool in the desktop app (this PC as a node), else null; localServer: bool (optional)
 */
(function () {
  'use strict';

  var POLL_MS = 3000;
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var DAY = 86400000;

  // ═══ The pure parts ═══

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  /** 412 B, 3.1 KB, 820 MB, 14.2 GB: one decimal under 100, whole from 100. */
  function bytes(b) {
    b = Number(b) || 0;
    if (b < 1024) return Math.max(0, Math.round(b)) + ' B';
    var u = ['KB', 'MB', 'GB', 'TB'], v = b / 1024, i = 0;
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    return (v < 100 ? (Math.round(v * 10) / 10).toFixed(1).replace(/\.0$/, '') : String(Math.round(v))) + ' ' + u[i];
  }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  /** A clock time that stays true: "14:05" today, else "24 Dec, 14:05" ("24 Dec 2025, 14:05" another year). */
  function stamp(t, now) {
    if (!t) return '';
    var d = new Date(t), n = new Date(now || Date.now());
    if (isNaN(d)) return '';
    var hm = two(d.getHours()) + ':' + two(d.getMinutes());
    if (d.toDateString() === n.toDateString()) return hm;
    return d.getDate() + ' ' + MONTHS[d.getMonth()] + (d.getFullYear() !== n.getFullYear() ? ' ' + d.getFullYear() : '') + ', ' + hm;
  }
  /** For the date picker: ms to "YYYY-MM-DDTHH:MM", local. */
  function localValue(ms) {
    if (!ms) return '';
    var d = new Date(ms);
    if (isNaN(d)) return '';
    return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) + 'T' + two(d.getHours()) + ':' + two(d.getMinutes());
  }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }

  var KIND = { chat: 'Chat', project: 'Project', software: 'Software', browser: 'Browsing' };
  var QUICK = [['1', '1 day'], ['7', '7 days'], ['30', '30 days'], ['0', 'Never']];

  /** A key's exit now, in words and a dot: "up", "using the server", "none" (with why), or "off". */
  function exitOf(k) {
    var st = k.status || {};
    if (k.enabled === false) return { dot: 'idle', word: 'off' };
    if (k.refusal) return { dot: 'bad', word: 'none, ' + k.refusal };
    if (st.fallbackInUse) return { dot: 'warn', word: 'using the server' };
    if (st.egressAvailable) return { dot: 'ok', word: 'up' };
    return { dot: 'bad', word: 'none' + (st.refusal ? ', ' + st.refusal : '') };
  }
  /** A node's state: its dot and its word, never the dot alone. */
  function nodeState(n, now) {
    var i = n.info || {};
    if (n.enabled === false) return { dot: 'idle', word: 'Switched off' };
    if (n.up && n.paused) return { dot: 'warn', word: 'Paused' + (i.pauseReason ? ': ' + i.pauseReason : '') };
    if (n.up) return { dot: 'ok', word: 'Connected' };
    return { dot: 'idle', word: n.lastSeenAt ? 'Offline, last seen ' + stamp(n.lastSeenAt, now) : 'Never connected' };
  }
  /** The bridge's error in words: "connect ECONNREFUSED 127.0.0.1:1099" is not for people. */
  function poolWhy(e) {
    e = String(e || '');
    var m = /ECONNREFUSED\s+(\S+)/.exec(e);
    if (m) return 'It does not answer: nothing listens on ' + m[1] + '. Start homepool-relay there, or switch the bridge off.';
    if (/ETIMEDOUT|timed? ?out/i.test(e)) return 'It did not answer in time.';
    if (/ENOTFOUND|EAI_AGAIN/.test(e)) return 'Its address could not be found.';
    if (/ECONNRESET|socket hang up/i.test(e)) return 'It closed the connection.';
    return e;
  }
  function overCap(n) { var i = n.info || {}; return !!(i.mobileCapMb && (Number(i.mobileBytesToday) || 0) >= i.mobileCapMb * 1048576); }

  // One line of the change log, in words, as Android's logWords (ui/operations/Homepool.kt). What is gone from the
  // lists is named by its id, as the log keeps it.
  // What an entry does not say is left out ("A node connected", "Network removed"), never "undefined" or a gap.
  function logWords(e, node, key, net, proj) {
    var n = (e.node && node(e.node)) || 'A node', nd = e.node ? 'Node ' + n : 'A node', k = 'Access' + (e.key ? ' ' + key(e.key) : ''), nw = 'Network' + (e.network ? ' ' + net(e.network) : '');
    switch (e.what) {
      case 'network-added': return nw + ' added';
      case 'network-renamed': return nw + ' renamed';
      case 'network-removed': return 'Network ' + (e.network ? e.network + ' ' : '') + 'removed';
      case 'node-added': return nd + ' added' + (e.network ? ' to ' + net(e.network) : '');
      case 'node-up': return n + ' connected';
      case 'node-down': return n + ' disconnected';
      case 'node-moved': return n + ' moved' + (e.from ? ' from ' + net(e.from) : '') + ' to ' + (e.to ? net(e.to) : 'no network');
      case 'node-enabled': return n + ' switched on';
      case 'node-disabled': return n + ' switched off';
      case 'node-key-reissued': return n + ' given a new key';
      case 'node-removed': return nd + ' removed';
      case 'key-added': return k + ' granted' + (e.by ? ' by ' + e.by : '') + ((e.networks || []).length ? ' through ' + e.networks.map(net).join(', ') : '');
      case 'key-changed': return k + ' changed';
      case 'key-reissued': return k + ' given a new secret';
      case 'key-revoked': return k + ' revoked';
      case 'browser-revoked': return 'Access to the PC browser taken back';
      case 'request': return 'A chat' + (e.project ? ' in ' + (proj ? proj(e.project) : e.project) : '') + ' asked for ' + (e.kind || 'chat') + ' access';
      case 'request-approved': return 'Request approved' + (e.key ? ': ' + key(e.key) : '');
      case 'request-refused': return 'Request refused';
      case 'settings-changed': return 'Settings changed';
      case 'refused-login': return 'Refused a proxy login' + (e.user ? ' as ' + e.user : '') + (e.from ? ' from ' + e.from : '');
      default:
        // One this page does not know yet (a newer server): its own words, and its details.
        var w = String(e.what || 'an event').replace(/-/g, ' '), more = Object.keys(e).filter(function (f) { return f !== 'at' && f !== 'what' && e[f] !== null && e[f] !== '' && (typeof e[f] !== 'object' || Array.isArray(e[f])); });
        return w.charAt(0).toUpperCase() + w.slice(1) + (more.length ? ' (' + more.map(function (f) { return f + ' ' + (Array.isArray(e[f]) ? e[f].join(', ') : e[f]); }).join(', ') + ')' : '');
    }
  }

  // Where a request was answered (capability 'homepool-in-chat'): its card in the chat, here, or the list of
  // things waiting on you. A request answered before the server kept that says only when.
  var ANSWERED_IN = { chat: 'in the chat', settings: 'here', approvals: 'in Things waiting on you' };
  function answeredWhere(r) {
    var where = ANSWERED_IN[r.decidedBy] || '';
    if (!where && !r.decidedAt) return '';
    return '. ' + (r.status === 'approved' ? 'Approved' : 'Refused') + (where ? ' ' + where : '') + (r.decidedAt ? ', ' + stamp(r.decidedAt) : '');
  }
  // A chat by its title ('homepool-chat-title', F72), or by its id where the server does not know it (an ended
  // chat, an older server). Markup: escaped here.
  function chatName(x, bare) { return x.chatTitle ? (bare ? '' : 'the chat ') + '“' + esc(x.chatTitle) + '”' : x.chatId ? 'chat ' + esc(String(x.chatId).slice(0, 8)) : 'a chat'; }
  function plainOf(html) { return String(html).replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'"); }

  // ═══ The tab ═══

  function mount(el, opts) {
    opts = opts || {};
    var DS = window.CrundiDS;
    var icon = opts.icon || function (n) { return DS ? DS.ic(n) : ''; };
    var desktop = opts.desktop || null;
    var S = {
      gen: 0, tab: null, data: null, sig: '', pcSig: '', err: '', old: false, shown: false, timer: 0, pc: null, now: Date.now(),
      view: 'list', keyId: null, pcLog: false, pend: {}, top: 0, edit: null, from: 'list', busy: false,
      howOpen: {},   // key id -> How to use it is open (open for software, folded for a chat's or a project's key)
    };

    function toast(text, kind) {
      if (opts.toast) opts.toast(text, kind);
      else if (window.CrundiToast) window.CrundiToast.show(text, kind);
    }
    function ic(name, cls) { var s = String(icon(name) || ''); return cls ? s.replace('class="ic"', 'class="ic ' + cls + '"') : s; }

    el.innerHTML = '';
    var root = document.createElement('div');
    root.className = 'ds ds-view hp-tab';
    root.innerHTML = '<div class="ds-bar hp-bar" data-r="bar"></div>'
      + '<div class="ds-page hp-page" data-r="list"><div class="ds-page__col hp-col"><div data-r="note"></div><div data-r="sum"></div><div class="hp-view" data-r="body"></div></div></div>'
      + '<div class="ds-page hp-page" data-r="key" hidden><div class="ds-page__col hp-col hp-view" data-r="keycol"></div></div>'
      + '<div class="ds-page ds-page--form hp-page hp-edit" data-r="edit" hidden></div>'
      + '<div class="ds-page__foot" data-r="foot" hidden></div>';
    el.appendChild(root);
    var R = {};
    Array.prototype.forEach.call(root.querySelectorAll('[data-r]'), function (n) { R[n.getAttribute('data-r')] = n; });

    // ── Writing only what changed ──
    /** Writes a part of the page only when its markup changed; the focus stays on the control it was on. */
    function put(node, html) {
      if (node.__h === html) { node.__later = null; return false; }
      // Words being selected in it (a line of Activity, an address): it is written once the selection has left it.
      if (selectedIn(node)) { if (node.__later === undefined || node.__later === null) held.push(node); node.__later = html; return false; }
      node.__later = null;
      var a = document.activeElement, k = a && node.contains(a) ? a.getAttribute('data-k') : null;
      var tops = Array.prototype.map.call(node.querySelectorAll('.ds-pre__t'), function (t) { return t.scrollTop; });
      node.__h = html;
      node.innerHTML = html;
      Array.prototype.forEach.call(node.querySelectorAll('.ds-pre__t'), function (t, i) { if (tops[i]) t.scrollTop = tops[i]; });
      if (k) { var n = node.querySelector('[data-k="' + k + '"]'); if (n) n.focus({ preventScroll: true }); }
      return true;
    }
    var held = [];
    function selectedIn(node) {
      var sel = window.getSelection && window.getSelection();
      return !!(sel && !sel.isCollapsed && sel.anchorNode && node.contains(sel.anchorNode));
    }
    // What waited for a selection is written when it goes (an event, nothing runs meanwhile).
    document.addEventListener('selectionchange', function () {
      if (!held.length) return;
      held = held.filter(function (n) {
        if (!n.isConnected || n.__later === null || n.__later === undefined) return false;
        if (selectedIn(n)) return true;
        var h = n.__later; n.__later = null; put(n, h);
        return false;
      });
    });
    /** Blocks by key: each written only when its own markup changed, moved only when the order changed. */
    function putList(parent, items) {
      var have = {};
      Array.prototype.slice.call(parent.children).forEach(function (c) { if (c.__pk) have[c.__pk] = c; else parent.removeChild(c); });
      var prev = null;
      items.forEach(function (it) {
        var n = have[it.k];
        if (n) delete have[it.k];
        else { n = document.createElement('div'); n.__pk = it.k; n.className = 'hp-blk'; }
        put(n, it.html);
        var want = prev ? prev.nextSibling : parent.firstChild;
        if (n !== want) parent.insertBefore(n, want);
        prev = n;
      });
      Object.keys(have).forEach(function (k) { parent.removeChild(have[k]); });
    }
    function hide(node, on) { if (node.hidden !== !!on) node.hidden = !!on; }

    // ── Talking to the server ──
    async function load() {
      var d, gen = ++S.gen;
      // Numbered: a poll begun before a change (or before a newer poll) is dropped, else its old answer put a switch
      // back for up to 3 s.
      var stale = function () { return gen !== S.gen; };
      try {
        var r = await opts.apiFetch('/api/homepool');
        if (stale()) return;
        if (r.status === 404) { S.old = true; S.err = ''; draw(); return; }
        d = await r.json().catch(function () { return { ok: false, error: 'Bad reply from the server' }; });
        if (stale()) return;
        if (!d.ok) { setErr('Could not load the homepool: ' + (d.error || 'the server said no')); return; }
      } catch (e) { if (!stale()) setErr('Could not load the homepool: the server did not answer'); return; }
      // Opened again while a request waits: it opens on Requests.
      var fresh = S.fresh;
      S.fresh = false;
      if (fresh && S.view === 'list' && (d.requests || []).some(function (x) { return x.status === 'pending'; }) && S.tab !== 'requests') { S.tab = 'requests'; S.sig = ''; }
      var pc = S.pc;
      if (desktop) { try { pc = await desktop.status(); } catch (e) { pc = null; } }
      if (stale()) return;
      var sig = JSON.stringify(d), pcSig = JSON.stringify(pc || null);
      if (sig === S.sig && pcSig === S.pcSig && !S.err && !S.old) return;
      S.err = ''; S.old = false;
      setData(d, pc, sig, pcSig);
      draw();
    }
    function setErr(text) { if (S.err === text) return; S.err = text; draw(); }
    function setData(d, pc, sig, pcSig) {
      S.data = d; S.pc = pc === undefined ? S.pc : pc;
      S.sig = sig || JSON.stringify(d); S.pcSig = pcSig || JSON.stringify(S.pc || null);
      S.now = Date.now();
    }
    async function post(payload) {
      var r;
      S.gen++;                 // what a poll begun before this reads is older than this change
      try { r = await opts.apiFetch('/api/homepool', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }); }
      catch (e) { throw new Error('Could not reach the server'); }
      finally { S.gen++; }     // and one begun while it was on its way
      if (r.status === 404) throw new Error('This server does not support that yet. Update the server to use it.');
      var d = await r.json().catch(function () { return { ok: false, error: 'Bad reply from the server' }; });
      if (!d.ok) throw new Error(d.error || 'That did not work');
      if (d.overview) { var o = Object.assign({ ok: true }, d.overview); setData(o, undefined, JSON.stringify(o)); draw(); }
      return d;
    }
    /** An act from a row or a menu: said in a toast. */
    async function run(payload, okMsg) {
      try { var d = await post(payload); if (okMsg) toast(okMsg, 'success'); return d; }
      catch (e) { toast(e.message, 'error'); return null; }
    }

    // ── Reading the data ──
    function D() { return S.data || {}; }
    function nets() { return D().networks || []; }
    function homeNets() { return nets().filter(function (x) { return x.id !== 'server' && x.id !== 'pool'; }); }
    function netName(id) {
      if (!id) return 'No network';
      var n = nets().filter(function (x) { return x.id === id; })[0];
      return (n && n.name) || id;
    }
    /** A project by its name; its alias where this page does not know it. */
    function projName(alias) {
      var p = ((opts.projects && opts.projects()) || []).filter(function (x) { return x.alias === alias; })[0];
      return (p && p.name) || alias;
    }
    function nodeOf(id) { return (D().nodes || []).filter(function (n) { return n.id === id; })[0] || null; }
    function keyOf(id) { return (D().keys || []).filter(function (k) { return k.id === id; })[0] || null; }
    function reqOf(id) { return (D().requests || []).filter(function (r) { return r.id === id; })[0] || null; }
    function pending() { return (D().requests || []).filter(function (r) { return r.status === 'pending'; }); }
    function whoOf(k) {
      if (k.kind === 'chat') return chatName(k, true) + (k.project ? ' in ' + esc(projName(k.project)) : '');
      if (k.kind === 'project') return 'every chat of ' + (k.project ? esc(projName(k.project)) : 'a project');
      if (k.kind === 'browser') return 'the PC browser';
      return k.portBlock ? 'a port block' : 'its own login';
    }
    /** Who a key is for, in one line (markup): "Chat: “Read the posts” in atlas", "Software, own login". */
    function whoLine(k) {
      if (k.kind === 'software') return k.portBlock ? 'Software, port block' : 'Software, own login';
      if (k.kind === 'browser') return 'The PC browser';
      return esc(KIND[k.kind] || k.kind || 'Access') + ': ' + whoOf(k);
    }

    // ═══ Drawing ═══
    function draw() {
      if (!S.shown) return;
      var waiting = pending().length;
      if (S.data && !S.tab) S.tab = waiting ? 'requests' : 'networks';
      if (S.tab === 'requests' && !waiting) S.tab = S.data && (D().keys || []).length ? 'access' : 'networks';
      if (S.view === 'key' && !keyOf(S.keyId)) { S.view = 'list'; S.keyId = null; }
      hide(R.list, S.view !== 'list');
      hide(R.key, S.view !== 'key');
      hide(R.edit, S.view !== 'edit');
      hide(R.foot, S.view !== 'edit');
      drawBar(waiting);
      if (S.view === 'list') drawList(waiting);
      if (S.view === 'key') drawKey(keyOf(S.keyId));
    }

    function btn(a, label, ico, cls, attrs) {
      // One data-k: the one given, else the act's own.
      return '<button type="button" class="ds-btn ds-btn--sm' + (cls ? ' ' + cls : '') + '" data-a="' + a + '"' + (/data-k=/.test(attrs || '') ? '' : ' data-k="' + esc(a) + '"') + (attrs || '') + '>'
        + (ico ? ic(ico) : '') + '<span class="ds-spin" aria-hidden="true"></span><span>' + esc(label) + '</span></button>';
    }
    function more(a, id, label, k) {
      return '<button type="button" class="ds-ib ds-ib--row hp-more" data-a="' + a + '" data-id="' + esc(id) + '" data-k="' + esc(k || a + '-' + id) + '" aria-haspopup="menu" title="' + esc(label) + '" aria-label="' + esc(label) + '">' + ic('more') + '</button>';
    }
    function sw(a, id, on, label, extra) {
      return '<button type="button" class="ds-switch" role="switch" aria-checked="' + (on ? 'true' : 'false') + '" data-a="' + a + '" data-id="' + esc(id) + '" data-k="' + esc(a + '-' + id) + '" title="' + esc(label) + '" aria-label="' + esc(label) + '"' + (extra || '') + '><span class="ds-switch__knob"></span></button>';
    }
    function dot(kind, word) { return '<span class="ds-dot ds-dot--' + kind + '" aria-hidden="true"></span>' + (word ? '<span>' + esc(word) + '</span>' : ''); }
    function state(kind, word) { return '<span class="hp-state">' + dot(kind, word) + '</span>'; }
    function emptyHtml(ico, title, body, acts) {
      return '<div class="ds-empty"><span class="ds-empty__ic">' + ic(ico) + '</span><div class="ds-empty__t">' + esc(title) + '</div>'
        + (body ? '<div class="ds-empty__s">' + esc(body) + '</div>' : '') + (acts ? '<div class="ds-empty__a">' + acts + '</div>' : '') + '</div>';
    }
    function alertHtml(tone, text, act) {
      var I = { bad: 'alert-triangle', warn: 'alert-triangle', info: 'info', done: 'check' };
      return '<div class="ds-alert ds-alert--' + tone + '" role="' + (tone === 'bad' ? 'alert' : 'status') + '">' + ic(I[tone], 'ds-alert__ic') + '<span class="ds-alert__t">' + esc(text) + '</span>' + (act || '') + '</div>';
    }
    function kvHtml(rows) {
      return '<div class="ds-kv">' + rows.filter(Boolean).map(function (x) {
        var v = x.v == null ? '' : String(x.v);
        return '<div class="ds-kv__r"><span class="ds-kv__k">' + esc(x.k) + '</span><span class="ds-kv__v' + (x.words ? ' ds-kv__v--words' : '') + '">' + (x.html || esc(v)) + '</span>'
          + (x.copy ? '<button type="button" class="ds-ib ds-ib--row" data-a="copy" data-text="' + esc(x.copy === true ? v : x.copy) + '" title="Copy ' + esc(String(x.k).toLowerCase()) + '" aria-label="Copy ' + esc(String(x.k).toLowerCase()) + '">' + ic('copy') + '</button>' : '')
          + '</div>';
      }).join('') + '</div>';
    }
    function preHtml(text, label, html) {
      return '<div class="ds-pre ds-pre--copy"><pre class="ds-pre__t" tabindex="0" role="region" aria-label="' + esc(label) + '">' + (html || esc(text)) + '</pre>'
        + '<button type="button" class="ds-ib ds-ib--row ds-pre__copy" data-a="copy" data-text="' + esc(text) + '" title="Copy" aria-label="Copy">' + ic('copy') + '</button></div>';
    }

    // ── The bar ──
    var SEGS = { requests: ['Requests', 'bell'], networks: ['Networks', 'network'], access: ['Access', 'key'], activity: ['Activity', 'history'] };
    function drawBar(waiting) {
      var h;
      if (S.view === 'list') {
        h = '<span class="ds-bar__t">Homepool</span>';
        if (S.data) {
          var order = (waiting ? ['requests'] : []).concat(['networks', 'access', 'activity']);
          h += '<div class="ds-seg hp-seg" role="radiogroup" aria-label="Homepool" data-ds-roving>' + order.map(function (t) {
            var on = S.tab === t, name = SEGS[t][0], n = t === 'requests' ? waiting : '';
            return '<button type="button" class="ds-seg__item" role="radio" aria-checked="' + on + '" tabindex="' + (on ? 0 : -1) + '" data-a="tab" data-tab="' + t + '" data-k="tab-' + t + '"'
              + ' title="' + name + '" aria-label="' + name + (n ? ', ' + n + ' waiting' : '') + '">' + ic(SEGS[t][1], 'ds-seg__ic') + '<span class="hp-seg__w">' + name + '</span>'
              + (n ? '<span class="ds-seg__n">' + n + '</span>' : '') + '</button>';
          }).join('') + '</div><span class="ds-bar__sp"></span>' + btn('add', 'Add', 'plus', 'ds-btn--primary', ' aria-haspopup="menu"');
        }
      } else {
        var k = S.view === 'key' ? keyOf(S.keyId) : null;
        var title = S.view === 'key' ? (k ? k.name || k.id : '') : (S.edit ? S.edit.title : '');
        var from = S.view === 'edit' && S.edit && S.edit.from === 'requests' ? 'Requests' : 'Access';
        h = '<button type="button" class="ds-ib ds-bar__back" data-a="back" data-k="back" title="Back" aria-label="Back">' + ic('arrow-left') + '</button>'
          + '<nav class="ds-crumbs hp-crumbs" aria-label="Where you are"><button type="button" class="ds-crumbs__c" data-a="back" data-k="crumb">' + from + '</button><span class="ds-crumbs__sep" aria-hidden="true">/</span>'
          + '<span class="ds-crumbs__cur" aria-current="page">' + esc(title) + '</span></nav><span class="ds-bar__sp"></span>';
        if (k) h += btn('key-edit', 'Edit', 'pencil', 'ds-btn--ghost hp-bar__edit', ' data-id="' + esc(k.id) + '" title="Edit" aria-label="Edit"') + more('key-more', k.id, 'More for ' + (k.name || k.id), 'key-more-bar');
      }
      put(R.bar, h);
    }

    // ── The list: a notice, the summary, the view ──
    function drawList(waiting) {
      var d = D();
      if (S.old) {
        put(R.note, ''); put(R.sum, '');
        return putList(R.body, [{ k: 'old', html: emptyHtml('homepool', 'This server does not support Homepool', 'Update the server to use it.') }]);
      }
      if (!S.data) {
        put(R.note, ''); put(R.sum, '');
        return putList(R.body, [{ k: 'load', html: S.err ? alertHtml('bad', S.err, btn('retry', 'Retry', 'refresh', 'ds-alert__act')) : '<div class="ds-load" role="status" aria-label="Loading"><span class="ds-spin" aria-hidden="true"></span></div>' }]);
      }
      put(R.note, S.err ? alertHtml('bad', S.err + '. What is shown is from before.', btn('retry', 'Retry', 'refresh', 'ds-alert__act')) : '');
      var nodes = d.nodes || [], keys = d.keys || [];
      var up = nodes.filter(function (n) { return n.up && !n.paused && n.enabled !== false; }).length;
      var today = keys.reduce(function (a, k) { return a + ((k.usage && k.usage.bytes) || 0); }, 0);
      put(R.sum, '<div class="ds-stats hp-sum">'
        + stat('Nodes up', up, 'of ' + nodes.length) + stat('Keys in use', keys.filter(function (k) { return !k.refusal; }).length, 'of ' + keys.length)
        + stat('Data today', bytes(today)) + stat('Waiting for you', waiting) + '</div>');
      var items = S.tab === 'networks' ? networks(d) : S.tab === 'access' ? access(d) : S.tab === 'requests' ? requests(d) : activity(d);
      putList(R.body, items.map(function (x) { return { k: S.tab + ':' + x.k, html: x.html }; }));
    }
    function stat(k, v, of) {
      return '<div class="ds-stat"><span class="ds-stat__k">' + esc(k) + '</span><span class="ds-stat__v">' + esc(v) + (of ? '<span class="ds-stat__of">' + esc(of) + '</span>' : '') + '</span></div>';
    }

    // ── Networks ──
    function networks(d) {
      var out = [], nodes = d.nodes || [];
      var pc = pcCard(d);
      if (pc) out.push({ k: 'pc', html: pc });
      out.push({ k: 'intro', html: '<p class="hp-p">Traffic leaves only through a network a key was given. Put each node in the network it really is on: two phones on one home Wi-Fi share one address.</p>' });
      nets().forEach(function (n) {
        var members = nodes.filter(function (x) { return x.network === n.id; });
        var head = '<span class="hp-head__t">' + esc(n.name) + '</span><span class="ds-card__n">' + esc(n.id) + '</span>';
        var body = '';
        if (n.id === 'server') {
          head += state('ok', 'always up');
          body = '<p class="hp-cbody">This server’s own connection. The default for every key.</p>';
        } else if (n.id === 'pool') {
          var p = n.pool || {}, onp = S.pend.pool != null ? S.pend.pool : n.enabled !== false;
          head += n.enabled === false ? state('idle', 'bridge off') : p.up ? state('ok', plural(p.liveCount || 0, 'node') + ' up') : state('warn', 'down');
          head += '<span class="ds-bar__sp"></span>' + sw('pool-toggle', 'pool', onp, 'Use the standalone homepool');
          body = '<p class="hp-cbody">The standalone homepool (homepool-relay) as it runs today. A key on this network keeps the same slots, so the same identities keep the same home lines.'
            + (p.nodes && p.nodes.length ? ' Up: ' + p.nodes.map(function (x) { return esc(x.name || x.id); }).join(', ') + '.' : '')
            + (p.error ? ' <span class="hp-bad">' + esc(poolWhy(p.error)) + '</span>' : '') + '</p>';
        } else {
          head += state(n.live ? 'ok' : 'idle', (n.live || 0) + ' up') + '<span class="ds-bar__sp"></span>' + more('net-more', n.id, 'More for ' + n.name);
          body = members.length ? members.map(nodeRow).join('') : '<p class="hp-cbody">No node in this network yet. Add one, or move one here.</p>';
        }
        out.push({ k: 'net-' + n.id, html: '<section class="ds-card ds-card--list hp-net" aria-label="' + esc(n.name) + '"><div class="ds-card__head hp-head">' + head + '</div>' + body + '</section>' });
      });
      var loose = nodes.filter(function (x) { return !x.network || !nets().some(function (n) { return n.id === x.network; }); });
      if (loose.length) out.push({ k: 'loose', html: '<section class="ds-card ds-card--list hp-net" aria-label="Not in a network"><div class="ds-card__head hp-head"><span class="hp-head__t">Not in a network</span><span class="hp-head__s">carry nothing until you put them in one</span></div>' + loose.map(nodeRow).join('') + '</section>' });
      if (!nodes.length && !pc) out.push({ k: 'none', html: emptyHtml('network', 'No nodes yet', 'A node lends its connection to this server: a PC, a phone, a friend’s line or a box running Docker.', btn('node-add', 'Add a node', 'plus')) });
      return out;
    }

    function nodeRow(n) {
      var i = n.info || {}, s = nodeState(n, S.now), bits = [s.word];
      bits.push((n.kind === 'crundi-app' ? 'Crundi app' : 'Standalone node') + (i.platform || n.platform ? ', ' + (i.platform || n.platform) : ''));
      if (n.up) {
        if (i.network) bits.push(i.network);
        if (n.connectedAt) bits.push('up since ' + stamp(n.connectedAt, S.now));
        bits.push((n.streams || 0) + ' open');
      }
      bits.push(plural(n.slots || 0, 'slot'));
      var on = S.pend['node-' + n.id] != null ? S.pend['node-' + n.id] : n.enabled !== false;
      var mob = '';
      if (i.mobileCapMb) {
        var used = Number(i.mobileBytesToday) || 0, cap = i.mobileCapMb * 1048576, over = used >= cap, pct = Math.min(100, Math.round(used / cap * 100));
        mob = '<span class="hp-mob"><span class="ds-mline' + (over ? ' ds-mline--bad' : '') + '" role="img" aria-label="Mobile data ' + pct + '% of its cap"><span class="ds-mline__fill" style="width:' + pct + '%"></span></span>'
          + '<span class="hp-mob__t' + (over ? ' hp-bad' : '') + '">Mobile <span class="ds-mono">' + esc(bytes(used)) + '</span> of <span class="ds-mono">' + esc(bytes(cap)) + '</span>' + (over ? ', over its cap' : '') + '</span></span>';
      }
      var sub = bits.join(' · '), today = '<span class="ds-mono">' + esc(bytes(n.usage && n.usage.bytes)) + '</span> today';
      return '<div class="ds-card__row hp-row" data-a="node-ctx" data-id="' + esc(n.id) + '">'
        + '<span class="ds-card__ric">' + dot(s.dot) + '</span>'
        + '<span class="ds-card__rb"><span class="ds-card__rt hp-rt"><span class="hp-rt__n">' + esc(n.name) + '</span>' + (i.publicIp ? '<span class="hp-addr ds-mono">' + esc(i.publicIp) + '</span>' : '') + '</span>'
        + '<span class="ds-card__rs hp-rs" title="' + esc(sub) + '">' + esc(sub) + '</span><span class="hp-today hp-today--under">' + today + '</span>' + mob + '</span>'
        + '<span class="ds-card__ra"><span class="hp-today hp-today--side">' + today + '</span>' + sw('node-toggle', n.id, on, (on ? 'Switch off ' : 'Switch on ') + n.name) + more('node-more', n.id, 'More for ' + n.name) + '</span></div>';
    }

    // This device (desktop app only): lend its connection as a node. The first card, with its switch.
    function isLocal() { return opts.localServer != null ? !!opts.localServer : /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname); }
    function pcCard(d) {
      if (!desktop || !S.pc) return '';
      var p = S.pc, head = '<div class="ds-card__head hp-head"><span class="hp-head__t">This PC</span>' + (p.name ? '<span class="hp-head__s">' + esc(p.name) + '</span>' : '');
      if (isLocal()) return '<section class="ds-card ds-card--list hp-net" aria-label="This PC">' + head + '</div><p class="hp-cbody">This PC runs the server, so its connection is already the Server network.</p></section>';
      if (!p.configured) {
        return '<section class="ds-card ds-card--list hp-net" aria-label="This PC">' + head + state('idle', 'not shared') + '</div>'
          + '<div class="hp-cbody"><p class="hp-p">Lend this PC’s internet connection to the server as a node. Only keys you give the network you put it in can use it, and it never opens anything on this PC’s own network.</p>'
          + '<div class="hp-acts">' + btn('pc-share', 'Share this PC’s connection', 'share') + '</div></div></section>';
      }
      var st = p.state;
      var s = st === 'connected' ? ['ok', 'Connected'] : st === 'connecting' ? ['warn', 'Connecting'] : st === 'refused' ? ['bad', 'The server refused this node key'] : ['idle', 'Stopped'];
      var sv = p.serverView || {}, bits = [s[1]];
      if (p.node) bits.push('node ' + p.node.name + ' in ' + (p.node.networkName || netName(p.node.network)));
      if (p.connectedAt) bits.push('up since ' + stamp(p.connectedAt, S.now));
      bits.push((p.streams || 0) + ' open now');
      bits.push(bytes((p.bytesUp || 0) + (p.bytesDown || 0)) + ' since start');
      if (sv.slots != null) bits.push(plural(sv.slots, 'slot') + ' carried');
      if (sv.bytesToday != null) bits.push(bytes(sv.bytesToday) + ' and ' + plural(sv.connsToday || 0, 'connection') + ' today');
      if (sv.keys && sv.keys.length) bits.push('used by ' + sv.keys.join(', '));
      var on = S.pend.pc != null ? S.pend.pc : !!(p.enabled && st !== 'refused');
      var sub = bits.join(' · ');
      return '<section class="ds-card ds-card--list hp-net" aria-label="This PC">' + head + '</div>'
        + '<div class="ds-card__row hp-row" data-a="pc-ctx" data-id="pc"><span class="ds-card__ric">' + dot(s[0]) + '</span>'
        + '<span class="ds-card__rb"><span class="ds-card__rt hp-rt"><span class="hp-rt__n">' + esc(p.node ? p.node.name : p.name || 'This PC') + '</span>' + (p.publicIp ? '<span class="hp-addr ds-mono">' + esc(p.publicIp) + '</span>' : '') + '</span>'
        + '<span class="ds-card__rs hp-rs" title="' + esc(sub) + '">' + esc(sub) + '</span></span>'
        + '<span class="ds-card__ra">' + sw('pc-toggle', 'pc', on, on ? 'Stop sharing for now' : 'Start sharing') + more('pc-more', 'pc', 'More for this PC') + '</span></div>'
        + (S.pcLog ? '<div class="hp-cbody">' + preHtml((p.log || []).join('\n') || 'Nothing yet.', 'This PC’s activity') + '</div>' : '')
        + '</section>';
    }

    // ── Access ──
    function access(d) {
      var keys = d.keys || [], out = [];
      out.push({ k: 'intro', html: '<p class="hp-p">Nothing uses homepool unless you granted it. A chat or a project’s chats use their key through Crundi’s tools; software gets a proxy login, or a port block of its own.</p>' });
      if (!keys.length) {
        out.push({ k: 'none', html: emptyHtml('key', 'No access given yet', 'So nothing can use homepool. Give access to a chat, a project or a piece of software, or approve a request from a chat.', btn('key-add', 'Give access', 'plus')) });
        return out;
      }
      keys.forEach(function (k) {
        var x = exitOf(k), u = k.usage || {};
        var through = (k.networks || []).map(netName).join(', ') || 'no network';
        var sub = 'Through ' + through + ' · ' + x.word + ' · ' + plural(k.slots || 0, 'slot') + ' · '
          + (k.expiresAt ? (k.expiresAt <= S.now ? 'expired ' : 'expires ') + stamp(k.expiresAt, S.now) : 'no expiry');
        var who = plainOf(whoLine(k));
        out.push({ k: 'key-' + k.id, html: '<div class="hp-item" data-a="key-ctx" data-id="' + esc(k.id) + '">'
          + '<button type="button" class="ds-lrow hp-key' + (k.enabled === false ? ' ds-lrow--off' : '') + '" data-a="key-open" data-id="' + esc(k.id) + '" data-k="key-' + esc(k.id) + '">'
          + '<span class="ds-lrow__lead"><span class="ds-dot ds-dot--' + x.dot + '" aria-hidden="true"></span></span>'
          + '<span class="ds-lrow__name ds-lrow__name--id"><span class="ds-lrow__nm">' + esc(k.name || k.id) + '</span><span class="ds-lrow__note">' + esc(who) + '</span></span>'
          + '<span class="ds-lrow__sub" title="' + esc(sub) + '">' + esc(sub) + '</span>'
          + '<span class="ds-lrow__rt"><span><span class="ds-mono">' + esc(bytes(u.bytes)) + '</span> today</span><span>' + (u.lastUsedAt ? 'used ' + esc(stamp(u.lastUsedAt, S.now)) : 'never used') + '</span></span></button>'
          + more('key-more', k.id, 'More for ' + (k.name || k.id)) + '</div>' });
      });
      return out;
    }

    // One key, opened: what it is, what it is for, how to use it.
    function drawKey(k) {
      if (!k) return;
      var x = exitOf(k), u = k.usage || {}, st = k.status || {}, use = k.use || {}, out = [];
      out.push({ k: 'head', html: '<div class="hp-khead">' + dot(x.dot) + '<div class="hp-khead__b"><h2 class="hp-khead__t">' + esc(k.name || k.id) + '</h2>'
        + '<p class="hp-p">' + whoLine(k) + ' · exit ' + esc(x.word) + '</p></div>'
        + sw('key-toggle', k.id, S.pend['key-' + k.id] != null ? S.pend['key-' + k.id] : k.enabled !== false, k.enabled !== false ? 'Switch off: its connections are cut at once' : 'Switch on') + '</div>' });
      var rows = [
        { k: 'For', html: whoLine(k), words: true },
        { k: 'Networks', v: (k.networks || []).map(netName).join(', ') || 'none', words: true },
        { k: 'Exit now', v: x.word + (st.fallbackInUse ? ' (no home exit is up)' : ''), words: true },
        { k: 'Falls back', v: k.fallbackToServer ? 'To the server, when none of its networks is up' : 'No: with no exit up it is refused', words: true },
        { k: 'Slots', v: String(k.slots || 0) },
        { k: 'Expires', v: k.expiresAt ? stamp(k.expiresAt, S.now) + (k.expiresAt <= S.now ? ', expired' : '') : 'Never', words: !k.expiresAt },
        { k: 'Data cap', v: k.dailyCapMb ? k.dailyCapMb + ' MB a day' : 'None', words: !k.dailyCapMb },
        { k: 'Today', v: bytes(u.bytes) + ' · ' + plural(u.conns || 0, 'connection') + ' · ' + (u.refused || 0) + ' refused' + (k.open ? ' · ' + k.open + ' open now' : '') },
        { k: 'Last used', v: u.lastUsedAt ? stamp(u.lastUsedAt, S.now) : 'Never', words: !u.lastUsedAt },
        k.kind === 'software' && k.portBlock && k.ports ? { k: 'Port block', v: k.ports.base + '-' + (k.ports.base + (k.slots || 0)) + ', status ' + k.ports.status } : null,
        k.kind === 'software' && k.portBlock ? { k: 'Only from', v: (k.allowFrom || []).join(', ') } : null,
      ];
      out.push({ k: 'kv', html: '<section class="ds-card ds-card--list">' + kvHtml(rows) + '</section>' });
      // What a chat's or a project's key is for; how software uses its own.
      var how = '', soft = k.kind === 'software';
      // How to use it: open for software; folded for a chat's or a project's key (Crundi gives the chat its key itself).
      var open = S.howOpen[k.id] != null ? S.howOpen[k.id] : soft;
      if (!soft) {
        how = '<div class="ds-sect"><span class="ds-sect__tg"><span class="ds-sect__t">What it is for</span></span></div><p class="hp-p">'
          + (k.kind === 'project' ? 'Every chat of ' + esc(projName(k.project)) + ' leaves through it' : k.kind === 'chat' ? 'Only ' + chatName(k) + ' leaves through it' : 'The PC browser’s homepool tabs leave through it')
          + ', with the MCP tools homepool_proxy and homepool_fetch. Nothing to copy: Crundi gives the chat its key itself.</p>';
      }
      how += '<div class="ds-sect"><button type="button" class="ds-sect__tg" data-a="how-fold" data-id="' + esc(k.id) + '" aria-expanded="' + open + '">' + ic('chevron-down', 'ds-sect__chev') + '<span class="ds-sect__t">How to use it</span></button></div>';
      if (open) {
        how += '<section class="ds-card ds-card--list">' + kvHtml([
          use.login ? { k: 'Login', v: use.login, words: true } : null,
          use.socks ? { k: 'SOCKS5', v: use.socks, copy: true } : null,
          use.http ? { k: 'HTTP proxy', v: use.http, copy: true } : null,
          use.status ? { k: 'Status', v: use.status, copy: true } : null,
          use.fromDocker ? { k: 'From a container', v: use.fromDocker, words: true } : null,
        ]) + '</section>' + (soft ? '<p class="hp-p">The software checks the status before it starts. Its password is the key’s secret, shown once when it was made; New secret gives another.</p>' : '');
      }
      if (soft) {
        if (use.block) {
          how += '<div class="ds-sect"><span class="ds-sect__tg"><span class="ds-sect__t">Port block, no login</span></span></div><section class="ds-card ds-card--list">' + kvHtml([
            { k: 'Any slot', v: use.block.any, copy: true },
            { k: 'Slots', v: use.block.slots },
            { k: 'Status', v: use.block.status, copy: true },
            { k: 'Only from', v: (use.block.from || []).join(', ') },
          ]) + '</section><p class="hp-p">For docker compose:</p>' + preHtml((use.block.compose || []).join('\n'), 'Compose lines');
        }
      }
      out.push({ k: 'how', html: '<div class="hp-view">' + how + '</div>' });
      var slots = st.slots || [];
      if (slots.length) {
        out.push({ k: 'slots', html: '<div class="hp-view"><div class="ds-sect"><span class="ds-sect__tg"><span class="ds-sect__t">Slots in use</span><span class="ds-sect__n">' + slots.length + '</span></span></div>'
          + '<section class="ds-card ds-card--list">' + kvHtml(slots.map(function (b) { var n = nodeOf(b.node); return { k: 'Slot ' + b.slot, v: (n ? n.name : b.node) + ', since ' + stamp(Date.parse(b.boundAt), S.now), words: true }; })) + '</section></div>' });
      }
      putList(R.keycol, out);
    }

    // ── Requests ──
    function requests(d) {
      return pending().map(function (r) {
        var through = (r.networks || []).map(netName).join(', ');
        return { k: 'req-' + r.id, html: '<section class="ds-card ds-card--list ds-card--warn hp-req" aria-label="Request">'
          + '<div class="ds-card__head">' + ic('bell') + '<span class="hp-head__t">' + esc(KIND[r.kind] || r.kind) + (r.name ? ' “' + esc(r.name) + '”' : '') + '</span><span class="hp-head__s">waiting for you</span></div>'
          + '<div class="hp-cbody"><p class="hp-p">' + 'From ' + chatName(r) + (r.project ? ' in ' + esc(projName(r.project)) : '') + ', at ' + esc(stamp(r.createdAt, S.now)) + (through ? '. Through ' + esc(through) : '') + '</p>'
          + (r.reason ? '<p class="hp-reason">' + esc(r.reason) + '</p>' : '')
          + '<div class="hp-acts">' + btn('req-approve', 'Approve', 'check', '', ' data-id="' + esc(r.id) + '" data-k="req-approve-' + esc(r.id) + '"')
          + btn('req-change', 'Change…', 'pencil', '', ' data-id="' + esc(r.id) + '" data-k="req-change-' + esc(r.id) + '"')
          + btn('req-refuse', 'Refuse', 'x', 'ds-btn--danger', ' data-id="' + esc(r.id) + '" data-k="req-refuse-' + esc(r.id) + '"') + '</div></div></section>' };
      });
    }

    // ── Activity ──
    function activity(d) {
      var out = [], done = (d.requests || []).filter(function (r) { return r.status !== 'pending'; });
      if (done.length) {
        out.push({ k: 'reqs', html: '<div class="hp-view"><div class="ds-sect"><span class="ds-sect__tg"><span class="ds-sect__t">Requests</span><span class="ds-sect__n">' + done.length + '</span></span></div><div class="hp-list">'
          + done.map(function (r) {
            var sub = plainOf('From ' + chatName(r) + (r.project ? ' in ' + esc(projName(r.project)) : '') + ', at ' + stamp(r.createdAt, S.now) + answeredWhere(r));
            return '<div class="ds-lrow hp-ans"><span class="ds-lrow__lead">' + dot(r.status === 'approved' ? 'ok' : 'idle') + '</span>'
              + '<span class="ds-lrow__name">' + esc((KIND[r.kind] || r.kind) + (r.name ? ' “' + r.name + '”' : '')) + '</span>'
              + '<span class="ds-lrow__sub" title="' + esc(sub) + '">' + esc(sub) + '</span><span class="ds-lrow__rt"><span>' + (r.status === 'approved' ? 'Approved' : 'Refused') + '</span></span></div>';
          }).join('') + '</div></div>' });
      }
      var named = function (list) { return function (id) { var x = (list || []).find(function (y) { return y.id === id; }); return (x && x.name) || id; }; };
      var node = named(d.nodes), key = named(d.keys);
      var lines = (d.log || []).map(function (e) { return stamp(e.at, S.now) + '  ' + logWords(e, node, key, netName, projName); });
      out.push({ k: 'log', html: '<div class="hp-view"><div class="ds-sect"><span class="ds-sect__tg"><span class="ds-sect__t">Changes</span>' + (lines.length ? '<span class="ds-sect__n">' + lines.length + '</span>' : '') + '</span></div>'
        + (lines.length ? preHtml(lines.join('\n'), 'Homepool changes', lines.map(function (l, i) { return d.log[i].what === 'refused-login' ? '<span class="ds-pre__e">' + esc(l) + '</span>' : esc(l); }).join('\n')) : '<p class="hp-p">Nothing yet. Every grant and every change is written here.</p>') + '</div>' });
      return out;
    }

    // ═══ Acts ═══
    function ask(preview, o) {
      if (DS && DS.ask) return DS.ask(preview, o);
      toast('The question did not load. Reload the page.', 'error');
      return Promise.resolve(false);
    }
    function form(o) {
      if (DS && DS.form) return DS.form(o);
      toast('The form did not load. Reload the page.', 'error');
      return Promise.resolve(null);
    }
    async function tryPost(payload) { try { return await post(payload); } catch (e) { return { ok: false, error: e.message }; } }
    function menu(trigger, x, y, items, title) {
      if (!DS || !DS.menuAt) return;
      if (trigger) DS.menuAt(0, 0, items, { trigger: trigger, title: title, align: 'end' });
      else DS.menuAt(x, y, items, { title: title });
    }
    function netOptions(withNone, none) { return (withNone ? [['', none || 'No network yet']] : []).concat(homeNets().map(function (n) { return [n.id, n.name]; })); }
    function firstHome() { var h = homeNets(); return h.some(function (n) { return n.id === 'home'; }) ? 'home' : ''; }

    function addMenu(trigger) {
      menu(trigger, 0, 0, [
        { label: 'A node', icon: 'monitor', desc: 'A PC, a phone or a box that lends its connection', run: nodeAdd },
        { label: 'A network', icon: 'network', desc: 'Where nodes are: Home, Ali’s place, Office', run: netAdd },
        { label: 'Access', icon: 'key', desc: 'For a chat, a project or a piece of software', run: function () { openEditor(null, null); } },
      ], 'Add');
    }
    function netAdd() {
      form({ title: 'Add a network', okLabel: 'Add', required: 'name', fields: [{ name: 'name', label: 'Name', placeholder: 'Home, Ali’s place, Office' }],
        onOk: async function (v) { var r = await tryPost({ action: 'network-add', name: String(v.name).trim() }); return r.ok === false ? r : true; } })
        .then(function (v) { if (v) toast('Network added', 'success'); });
    }
    function netRename(n) {
      form({ title: 'Rename ' + n.name, okLabel: 'Rename', required: 'name', fields: [{ name: 'name', label: 'Name', value: n.name }],
        onOk: async function (v) { var r = await tryPost({ action: 'network-rename', id: n.id, name: String(v.name).trim() }); return r.ok === false ? r : true; } })
        .then(function (v) { if (v) toast('Renamed', 'success'); });
    }
    function netRemove(n) {
      ask({ title: 'Remove ' + n.name + '?', body: 'Its nodes stay, but carry nothing until you put them in another network. Keys lose this network.', confirm: 'Remove', danger: true },
        { icon: 'trash', onOk: async function () { var r = await tryPost({ action: 'network-remove', id: n.id }); return r.ok === false ? r : true; } })
        .then(function (y) { if (y) toast('Removed', 'success'); });
    }
    function nodeAdd() {
      var opts2 = netOptions(true);
      form({
        title: 'Add a node', okLabel: 'Make node', required: 'name',
        fields: [
          { name: 'name', label: 'Name', placeholder: 'e.g. Ali’s PC' },
          { name: 'network', label: 'Network', kind: 'select', options: opts2, value: firstHome() },
          { kind: 'note', text: 'A friend’s line is a network of its own: add one first if it is not there (Add, A network).' },
        ],
        onOk: async function (v) {
          var name = String(v.name).trim(), r = await tryPost({ action: 'node-add', name: name, network: v.network || '' });
          if (r.ok === false) return r;
          setTimeout(function () { showSetup(r.node, 'Node “' + name + '” is ready', name); }, 0);
          return true;
        },
      });
    }
    function nodeRename(n) {
      form({ title: 'Rename ' + n.name, okLabel: 'Rename', required: 'name', fields: [{ name: 'name', label: 'Name', value: n.name, check: function (x) { return String(x).length > 60 ? 'At most 60 characters' : ''; } }],
        onOk: async function (v) { var r = await tryPost({ action: 'node-update', id: n.id, name: String(v.name).trim() }); return r.ok === false ? r : true; } })
        .then(function (v) { if (v) toast('Renamed', 'success'); });
    }
    function nodeMove(n, trigger) {
      var items = [['', 'No network']].concat(homeNets().map(function (x) { return [x.id, x.name]; })).map(function (x) {
        return { label: x[1], checked: (n.network || '') === x[0], run: function () { if ((n.network || '') !== x[0]) run({ action: 'node-update', id: n.id, network: x[0] }, 'Moved to ' + x[1]); } };
      });
      menu(trigger, 0, 0, items, 'Move ' + n.name + ' to');
    }
    function nodeReissue(n) {
      ask({ title: 'New key for ' + n.name + '?', body: 'The old key stops working now and the node disconnects. Set it up again with the new code.', confirm: 'New key' },
        { icon: 'key', onOk: async function () {
          var r = await tryPost({ action: 'node-reissue', id: n.id });
          if (r.ok === false) return r;
          setTimeout(function () { showSetup(r.node, 'New key for “' + n.name + '”', n.name); }, 0);
          return true;
        } });
    }
    function nodeRemove(n) {
      ask({ title: 'Remove ' + n.name + '?', body: 'It disconnects now and its key stops working for good.', confirm: 'Remove', danger: true },
        { icon: 'trash', onOk: async function () { var r = await tryPost({ action: 'node-remove', id: n.id }); return r.ok === false ? r : true; } })
        .then(function (y) { if (y) toast('Removed', 'success'); });
    }
    function nodeMenu(n, trigger, x, y) {
      menu(trigger, x, y, [
        { label: 'Rename…', icon: 'pencil', run: function () { nodeRename(n); } },
        { label: 'Move to…', icon: 'move', value: netName(n.network), run: function () { nodeMove(n, trigger && document.contains(trigger) ? trigger : null); } },
        { label: 'New key…', icon: 'key', desc: 'The old one stops working', run: function () { nodeReissue(n); } },
        '-',
        { label: 'Remove…', icon: 'trash', danger: true, run: function () { nodeRemove(n); } },
      ], n.name);
    }

    // What a node needs, shown once: its QR, its code, the Docker line, and Copy the setup (Android shares it).
    function showSetup(node, title, name) {
      if (!node) return;
      var box = document.createElement('div');
      box.className = 'hp-once';
      var text = ['Homepool node “' + (name || '') + '”', node.code ? 'Code: ' + node.code : 'Node key: ' + node.key, node.docker ? 'With Docker: ' + node.docker : ''].filter(Boolean).join('\n');
      box.innerHTML = alertHtml('warn', 'The key is shown this once. Whoever has it can lend their connection to this server as this node, and nothing else. Give it only to the person running the node.')
        + (node.qr ? '<div class="hp-qr" role="img" aria-label="The node’s code as a QR code">' + node.qr + '</div>' : '')
        + '<div class="ds-card ds-card--list">' + kvHtml([
          node.code ? { k: 'Code', v: node.code, copy: true } : { k: 'Node key', v: node.key, copy: true },
          node.docker ? { k: 'With Docker', v: node.docker, copy: true } : null,
        ]) + '</div>'
        + (!node.server ? alertHtml('info', 'This server has no public address set, so the code has none. Set one (a TLS domain or a tunnel) for nodes outside this machine.') : '')
        + '<div class="hp-acts">' + btn('copy', 'Copy the setup', 'copy', '', ' data-text="' + esc(text) + '"') + '</div>';
      box.addEventListener('click', onCopy);
      form({ title: title || 'Node ready', intro: box, fields: [], noOk: true, cancel: 'Done', wide: true });
    }
    function showSecret(r, name) {
      var u = r.use || {}, box = document.createElement('div');
      box.className = 'hp-once';
      var login = 'user: ' + r.key.id + '\npassword: ' + r.secret;
      var text = ['Homepool access “' + name + '”', login, u.socks ? 'SOCKS5: ' + u.socks : '', u.http ? 'HTTP proxy: ' + u.http : '', u.status ? 'Status: ' + u.status : '', u.block ? u.block.compose.join('\n') : ''].filter(Boolean).join('\n');
      box.innerHTML = alertHtml('warn', 'The secret is shown this once. Keep it with the software (its .env or a Crundi secret), never in a file you commit.')
        + '<div class="ds-card ds-card--list">' + kvHtml([
          { k: 'User', v: r.key.id, copy: true }, { k: 'Password', v: r.secret, copy: true },
          u.socks ? { k: 'SOCKS5', v: u.socks, copy: true } : null, u.http ? { k: 'HTTP proxy', v: u.http, copy: true } : null,
        ]) + '</div>'
        + (u.block ? '<p class="hp-p">Port block, no login:</p>' + preHtml(u.block.compose.join('\n'), 'Compose lines') : '')
        + '<div class="hp-acts">' + btn('copy', 'Copy the setup', 'copy', '', ' data-text="' + esc(text) + '"') + '</div>';
      box.addEventListener('click', onCopy);
      form({ title: 'Access “' + name + '”', intro: box, fields: [], noOk: true, cancel: 'Done', wide: true });
    }
    function onCopy(e) { var t = e.target.closest('[data-a="copy"]'); if (t) { e.preventDefault(); copy(t.getAttribute('data-text')); } }
    function copy(text) {
      if (DS && DS.copy) { DS.copy(text); return; }
      try { navigator.clipboard.writeText(text).then(function () { toast('Copied', 'success'); }, function () { toast('Could not copy', 'error'); }); } catch (e) { toast('Could not copy', 'error'); }
    }

    // Keys
    function keyToggle(k) {
      var on = k.enabled === false;
      S.pend['key-' + k.id] = on; draw();
      run({ action: 'key-update', id: k.id, key: { enabled: on } }, on ? 'Switched on' : 'Switched off: its connections are cut').then(function () { delete S.pend['key-' + k.id]; draw(); });
    }
    function keyReissue(k) {
      ask({ title: 'New secret for ' + (k.name || k.id) + '?', body: 'The old one stops working now. The new one is shown once.', confirm: 'New secret' },
        { icon: 'key', onOk: async function () {
          var r = await tryPost({ action: 'key-reissue', id: k.id });
          if (r.ok === false) return r;
          setTimeout(function () { showSecret(r, k.name || k.id); }, 0);
          return true;
        } });
    }
    function keyRevoke(k) {
      ask({ title: 'Revoke ' + (k.name || k.id) + '?', body: 'Its open connections end now and it can never be used again.', confirm: 'Revoke', danger: true },
        { icon: 'trash', onOk: async function () { var r = await tryPost({ action: 'key-remove', id: k.id }); return r.ok === false ? r : true; } })
        .then(function (y) { if (y) toast('Revoked', 'success'); });
    }
    function keyMenu(k, trigger, x, y) {
      menu(trigger, x, y, [
        { label: 'Edit…', icon: 'pencil', run: function () { openEditor(k, null); } },
        { label: k.enabled === false ? 'Switch on' : 'Switch off', icon: k.enabled === false ? 'play' : 'pause', desc: k.enabled === false ? '' : 'Its connections are cut at once', run: function () { keyToggle(k); } },
        k.kind === 'software' ? { label: 'New secret…', icon: 'key', desc: 'The old one stops working', run: function () { keyReissue(k); } } : null,
        '-',
        { label: 'Revoke…', icon: 'trash', danger: true, run: function () { keyRevoke(k); } },
      ].filter(Boolean), k.name || k.id);
    }

    // This PC
    function pcShare() {
      form({ title: 'Share this PC’s connection', okLabel: 'Share', okIcon: 'share',
        intro: 'This PC becomes a node of this server. Only keys you give its network can leave through it.',
        fields: [{ name: 'network', label: 'Network', kind: 'select', options: netOptions(true), value: firstHome() }],
        onOk: async function (v) {
          var r = await tryPost({ action: 'self-node', deviceId: S.pc.deviceId, name: S.pc.name || 'PC', network: v.network || '' });
          if (r.ok === false) return r;
          if (!r.node) return { ok: false, error: 'The server gave no node key' };
          var d;
          try { d = await desktop.share({ server: location.origin, key: r.node.key }); } catch (e) { d = null; }
          if (!d || !d.ok) return { ok: false, error: (d && d.error) || 'The desktop app could not start the node' };
          S.pc = d.status; S.pcSig = JSON.stringify(S.pc || null); draw();
          return true;
        } }).then(function (v) { if (v) toast('This PC is now a node', 'success'); });
    }
    async function pcToggle() {
      var p = S.pc, on = !(p.enabled && p.state !== 'refused');
      S.pend.pc = on; draw();
      try { var a = await (on ? desktop.start() : desktop.stop()); if (a && a.status) { S.pc = a.status; S.pcSig = JSON.stringify(S.pc); } }
      catch (e) { toast('The desktop app did not answer', 'error'); }
      delete S.pend.pc; draw();
    }
    // This PC's node on the server: by its id once it has connected, before that by the device it was made for.
    function pcMe() {
      var p = S.pc || {};
      if (p.node) return nodeOf(p.node.id);
      if (!p.configured || !p.deviceId || (p.server && String(p.server).replace(/\/+$/, '') !== location.origin)) return null;
      return (D().nodes || []).find(function (n) { return n.deviceId === p.deviceId; }) || null;
    }
    function pcMenu(trigger, x, y) {
      var me = pcMe();
      menu(trigger, x, y, [
        { label: S.pcLog ? 'Hide its activity' : 'Show its activity', icon: 'history', run: function () { S.pcLog = !S.pcLog; draw(); } },
        me ? { label: 'Move to…', icon: 'move', value: netName(me.network), run: function () { nodeMove(me, trigger && document.contains(trigger) ? trigger : null); } } : null,
        '-',
        { label: 'Stop sharing…', icon: 'x', danger: true, run: pcForget },
      ].filter(Boolean), 'This PC');
    }
    function pcForget() {
      var me = pcMe(), id = (me && me.id) || (S.pc && S.pc.node && S.pc.node.id) || '';
      ask({ title: 'Stop sharing this PC?', body: 'The node stops, its key is removed from this PC and from the server.', confirm: 'Stop sharing', danger: true },
        { onOk: async function () {
          try { var a = await desktop.forget(); S.pc = a && a.status; S.pcSig = JSON.stringify(S.pc || null); } catch (e) { return { ok: false, error: 'The desktop app did not answer' }; }
          if (id) { var r = await tryPost({ action: 'node-remove', id: id }); if (r.ok === false) return r; } else draw();
          return true;
        } }).then(function (y) { if (y) toast('This PC no longer shares its connection', 'success'); });
    }

    // Requests
    function reqApprove(r, b) {
      busyBtn(b, true);
      run({ action: 'request-decide', id: r.id, approve: true }, 'Approved').then(function () { busyBtn(b, false); });
    }
    function reqRefuse(r) {
      ask({ title: 'Refuse this request?', body: 'From ' + plainOf(chatName(r)) + '. Nothing is made; the chat is told.', confirm: 'Refuse', danger: true },
        { onOk: async function () { var x = await tryPost({ action: 'request-decide', id: r.id, approve: false }); return x.ok === false ? x : true; } })
        .then(function (y) { if (y) toast('Refused', 'success'); });
    }
    function busyBtn(b, on) { if (!b || !document.contains(b)) return; if (on) b.setAttribute('aria-busy', 'true'); else b.removeAttribute('aria-busy'); }

    // ═══ Access, as a page: give, change, or approve with changes ═══
    function make(tag, cls, parent, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; if (parent) parent.appendChild(n); return n; }
    function mkSwitch(on, label) {
      var b = make('button', 'ds-switch');
      b.type = 'button'; b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', on ? 'true' : 'false'); b.setAttribute('aria-label', label);
      make('span', 'ds-switch__knob', b);
      b.addEventListener('click', function () { b.setAttribute('aria-checked', b.getAttribute('aria-checked') === 'true' ? 'false' : 'true'); b.dispatchEvent(new Event('change', { bubbles: true })); });
      Object.defineProperty(b, 'checked', { configurable: true, get: function () { return b.getAttribute('aria-checked') === 'true'; } });
      return b;
    }
    function openEditor(k, reqId) {
      if (!DS || !DS.set) { toast('The page did not load. Reload the page.', 'error'); return; }
      var edit = !!(k && k.id && !reqId);
      var req = reqId ? reqOf(reqId) : null;
      var base = k || { kind: 'software', networks: ['server'], slots: 8 };
      if (req) base = { kind: req.kind, name: req.name, project: req.project, chatId: req.chatId, chatTitle: req.chatTitle, networks: req.networks || ['server'], slots: 8 };
      var locked = edit || !!req;
      var title = edit ? 'Change ' + (k.name || k.id) : req ? 'Approve with changes' : 'Give access';
      S.edit = { title: title, from: req ? 'requests' : edit && S.view === 'key' ? 'key' : 'list', key: k, req: req };
      if (S.view === 'list') S.top = R.list.scrollTop;
      S.view = 'edit';

      var page = R.edit;
      page.textContent = '';
      var col = make('div', 'ds-page__col hp-col', page);
      var card = make('section', 'ds-card ds-card--list', col);
      var F = {}, rows = {};
      function row(name, o) { var r = DS.set(o); r.setAttribute('data-f', name); card.appendChild(r); rows[name] = r; return r; }

      var projects = ((opts.projects ? opts.projects() : []) || []).filter(function (p) { return p && p.alias; });
      if (locked) row('kind', { label: 'For', value: KIND[base.kind] || base.kind, desc: 'Fixed once made' });
      else {
        F.kind = DS.select({ options: [['software', 'Software'], ['project', 'Project'], ['chat', 'Chat']], value: base.kind || 'software' });
        row('kind', { label: 'For', desc: 'Software: a scraper, script or container, with a login of its own. Project: every chat of a project. Chat: one chat.', control: F.kind });
      }
      F.name = DS.field({ kind: 'text', value: base.name || '', placeholder: 'e.g. insta-scraper', label: 'Name' });
      row('name', { label: 'Name', stack: true, control: F.name }).setAttribute('data-for', 'software');
      if (locked) row('project', { label: 'Project', value: base.project ? projName(base.project) : '—' }).setAttribute('data-for', 'project chat');
      else {
        var popts = [['', '—']].concat(projects.map(function (p) { return [p.alias, p.name || p.alias]; }));
        if (base.project && !projects.some(function (p) { return p.alias === base.project; })) popts.push([base.project, base.project]);
        F.project = DS.select({ options: popts, value: base.project || '' });
        row('project', { label: 'Project', control: F.project }).setAttribute('data-for', 'project chat');
      }
      if (locked) row('chat', { label: 'Chat', value: plainOf(chatName(base, true)) }).setAttribute('data-for', 'chat');
      else {
        F.chat = DS.field({ kind: 'text', value: base.chatId || '', placeholder: 'the chat’s id', mono: true, label: 'Chat id' });
        row('chat', { label: 'Chat id', stack: true, desc: 'Easier: let the chat ask with homepool_request, then approve it.', control: F.chat }).setAttribute('data-for', 'chat');
      }
      var checks = make('div', 'hp-checks');
      F.nets = nets().map(function (n) {
        var l = make('label', 'ds-check', checks), i = make('input', 'ds-check__input', l);
        i.type = 'checkbox'; i.value = n.id; i.checked = (base.networks || []).indexOf(n.id) >= 0;
        make('span', 'ds-check__box', l).innerHTML = ic('check');
        make('span', 'ds-check__t', l, n.name);
        return i;
      });
      row('nets', { label: 'Networks it may use', stack: true, desc: 'With more than one, its slots spread over all of them and each slot stays on one exit, as the standalone homepool does. A login can pin one with user@network.', control: checks });
      F.fb = mkSwitch(!!base.fallbackToServer, 'Fall back to the server');
      row('fb', { label: 'Fall back to the server', desc: 'When none of its networks is up. Off: with no exit up, connections are refused rather than quietly leaving from the server.', control: F.fb });

      // The expiry: a quick choice beside an exact one (the shared picker, never the browser's).
      var exp = make('div', 'hp-exp');
      var seg = make('div', 'ds-seg hp-quick', exp);
      seg.setAttribute('role', 'radiogroup'); seg.setAttribute('aria-label', 'Expires in'); seg.setAttribute('data-ds-roving', '');
      F.when = DS.when({ kind: 'datetime', value: localValue(base.expiresAt), optional: true, label: 'Exact expiry', onChange: function () { quick(null); } });
      exp.appendChild(F.when);
      var qb = QUICK.map(function (q) {
        var b = make('button', 'ds-seg__item', seg, q[1]);
        b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('data-q', q[0]);
        b.addEventListener('click', function () {
          var days = Number(q[0]);
          F.when.setValue(days ? localValue(Date.now() + days * DAY) : '');
          quick(q[0]);
        });
        return b;
      });
      function quick(v) { qb.forEach(function (b) { var on = b.getAttribute('data-q') === v; b.setAttribute('aria-checked', on ? 'true' : 'false'); b.tabIndex = on || (v == null && b === qb[0]) ? 0 : -1; }); }
      quick(base.expiresAt ? null : '0');
      row('exp', { label: 'Expires', stack: true, desc: base.expiresAt ? '' : 'Never: until you revoke it.', control: exp });
      F.cap = DS.field({ kind: 'number', value: base.dailyCapMb || 0, min: 0, unit: 'MB a day', label: 'Data cap per day' });
      row('cap', { label: 'Data cap per day', desc: '0: no cap', control: F.cap });
      F.slots = DS.field({ kind: 'number', value: base.slots == null ? 8 : base.slots, min: 0, max: 32, label: 'Slots' });
      row('slots', { label: 'Slots', desc: 'Identities that should each keep one exit (one per account), from 0 to 32', control: F.slots });
      F.block = mkSwitch(!!base.portBlock, 'Port block');
      row('block', { label: 'Port block', desc: 'For software that cannot send a proxy login (Chromium with SOCKS): ports of its own, with no login.', control: F.block }).setAttribute('data-for', 'software');
      F.from = DS.field({ kind: 'text', value: (base.allowFrom || ['homepool']).join(', '), placeholder: 'homepool, loopback, 172.21.0.0/16', mono: true, label: 'Who may use the ports' });
      row('from', { label: 'Who may use the ports', stack: true, desc: 'Docker network names, loopback, or address ranges. Nothing else can.', control: F.from }).setAttribute('data-for', 'software block');
      var said = make('div', 'hp-said', col);

      function kind() { return F.kind ? F.kind.value : base.kind; }
      function sync() {
        var kd = kind(), blk = F.block.checked;
        Object.keys(rows).forEach(function (n) {
          var f = rows[n].getAttribute('data-for');
          if (!f) return;
          var want = f.split(' '), show = want.indexOf(kd) >= 0 && (want.indexOf('block') < 0 || blk);
          hide(rows[n], !show);
        });
      }
      if (F.kind) F.kind.addEventListener('change', sync);
      F.block.addEventListener('change', sync);
      sync();
      function values() {
        var kd = kind(), w = F.when.value;
        var out = {
          kind: kd, name: F.name.value.trim(), project: F.project ? F.project.value : base.project || '', chatId: F.chat ? F.chat.value.trim() : base.chatId || '',
          networks: F.nets.filter(function (i) { return i.checked; }).map(function (i) { return i.value; }),
          fallbackToServer: F.fb.checked, expiresAt: w ? (w === localValue(base.expiresAt) ? base.expiresAt : new Date(w).getTime()) : null,
          dailyCapMb: Number(F.cap.value) || 0, slots: F.slots.value == null ? 8 : Number(F.slots.value) || 0,
          portBlock: kd === 'software' && F.block.checked,
          allowFrom: F.from.value.split(',').map(function (s) { return s.trim(); }).filter(Boolean),
        };
        if (!out.name) delete out.name;
        return out;
      }
      var first = JSON.stringify(values());
      S.edit.dirty = function () { return JSON.stringify(values()) !== first; };

      var foot = R.foot;
      foot.textContent = '';
      var cancel = make('button', 'ds-btn', foot, 'Cancel');
      cancel.type = 'button';
      cancel.addEventListener('click', function () { leaveEditor(true); });
      var ok = make('button', 'ds-btn ds-btn--primary hp-save', foot);
      ok.type = 'button';
      ok.innerHTML = ic(req ? 'check' : edit ? '' : 'key') + '<span class="ds-spin" aria-hidden="true"></span><span>' + (edit ? 'Save' : req ? 'Approve' : 'Give access') + '</span>';
      ok.addEventListener('click', async function () {
        if (ok.getAttribute('aria-busy') === 'true') return;
        var v = values(), bad = false;
        rows.nets.setError(v.networks.length ? '' : 'Pick at least one network');
        if (!v.networks.length) bad = true;
        var wSlots = F.slots.wrong && F.slots.wrong(), wCap = F.cap.wrong && F.cap.wrong();
        rows.slots.setError(wSlots || ''); rows.cap.setError(wCap || '');
        if (wSlots || wCap) bad = true;
        // A software key needs a name of its own: an empty one made a key called "software".
        if (v.kind === 'software' && !v.name && !req) { rows.name.setError('Give it a name: the software it is for'); bad = true; } else rows.name.setError('');
        if (v.expiresAt && v.expiresAt !== base.expiresAt && v.expiresAt <= Date.now()) { rows.exp.setError('Pick a time still to come, or Never'); bad = true; } else rows.exp.setError('');
        if (bad) { var e = col.querySelector('.ds-set__e:not([hidden])'); if (e) e.scrollIntoView({ block: 'nearest' }); return; }
        said.innerHTML = '';
        ok.setAttribute('aria-busy', 'true');
        var r, mine = S.edit;
        if (req) r = await tryPost({ action: 'request-decide', id: req.id, approve: true, changes: v });
        else if (edit) r = await tryPost({ action: 'key-update', id: k.id, key: v });
        else r = await tryPost({ action: 'key-add', key: v });
        ok.removeAttribute('aria-busy');
        // A late answer for an editor that was left (and maybe another opened) changes nothing on screen.
        if (S.edit !== mine) { if (r.ok !== false) toast(req ? 'Approved' : edit ? 'Saved' : 'Access given', 'success'); return; }
        if (r.ok === false) { said.innerHTML = alertHtml('bad', r.error); return; }
        toast(req ? 'Approved' : edit ? 'Saved' : 'Access given', 'success');
        // A new key is shown where keys are: on Access.
        if (!edit && !req) { if (S.tab !== 'access') { S.tab = 'access'; S.top = 0; } S.sig = ''; }
        leaveEditor(false);
        if (!edit && !req && r.secret) setTimeout(function () { showSecret(r, v.name || r.key.name || 'Access'); }, 0);
      });
      page.scrollTop = 0;
      draw();
      var f1 = page.querySelector('.ds-field__input:not([disabled])');
      if (f1 && !(window.matchMedia && window.matchMedia('(max-width: 640px)').matches) && !rows.name.hidden) f1.focus({ preventScroll: true });
    }
    function leaveEditor(askFirst) {
      if (askFirst && S.edit && S.edit.dirty && S.edit.dirty()) {
        ask({ title: 'Leave this page?', body: 'What you changed here is not saved.', confirm: 'Leave', danger: true }, { cancel: 'Stay' }).then(function (y) { if (y) leaveEditor(false); });
        return;
      }
      var from = S.edit ? S.edit.from : 'list';
      S.edit = null;
      R.edit.textContent = ''; R.foot.textContent = '';
      S.view = from === 'key' && keyOf(S.keyId) ? 'key' : 'list';
      draw();
      if (S.view === 'list') R.list.scrollTop = S.top;
    }

    function openKey(id) {
      S.top = R.list.scrollTop;
      S.view = 'key'; S.keyId = id;
      R.key.scrollTop = 0;
      draw();
    }
    function back() {
      if (S.view === 'edit') { leaveEditor(true); return true; }
      if (S.view === 'key') {
        S.view = 'list'; S.keyId = null;
        draw();
        R.list.scrollTop = S.top;
        return true;
      }
      return false;
    }

    // ═══ Events ═══
    root.addEventListener('click', function (ev) {
      var t = ev.target.closest('[data-a]');
      if (!t || !root.contains(t) || t.disabled || t.getAttribute('aria-busy') === 'true') return;
      var a = t.getAttribute('data-a'), id = t.getAttribute('data-id');
      if (/-ctx$/.test(a)) return;           // a row's own: its menu opens on a right-click or a hold
      switch (a) {
        case 'tab': if (S.tab !== t.getAttribute('data-tab')) { S.tab = t.getAttribute('data-tab'); R.list.scrollTop = 0; draw(); } return;
        case 'retry': S.sig = ''; load(); return;
        case 'add': return addMenu(t);
        case 'back': back(); return;
        case 'copy': return copy(t.getAttribute('data-text'));
        case 'node-add': return nodeAdd();
        case 'key-add': return openEditor(null, null);
        case 'pool-toggle': {
          var on = t.getAttribute('aria-checked') !== 'true';
          S.pend.pool = on; draw();
          return run({ action: 'settings', settings: { poolBridge: { enabled: on } } }, on ? 'Standalone homepool on' : 'Standalone homepool off').then(function () { delete S.pend.pool; draw(); });
        }
        case 'net-more': {
          var n = nets().filter(function (x) { return x.id === id; })[0];
          if (n) menu(t, 0, 0, [{ label: 'Rename…', icon: 'pencil', run: function () { netRename(n); } }, '-', { label: 'Remove…', icon: 'trash', danger: true, run: function () { netRemove(n); } }], n.name);
          return;
        }
        case 'node-toggle': {
          var nd = nodeOf(id); if (!nd) return;
          var non = t.getAttribute('aria-checked') !== 'true';
          S.pend['node-' + id] = non; draw();
          return run({ action: 'node-update', id: id, enabled: non }).then(function () { delete S.pend['node-' + id]; draw(); });
        }
        case 'node-more': { var nm = nodeOf(id); if (nm) nodeMenu(nm, t); return; }
        case 'key-open': return openKey(id);
        case 'how-fold': { var kh = keyOf(id); if (kh) { S.howOpen[id] = t.getAttribute('aria-expanded') !== 'true'; drawKey(kh); } return; }
        case 'key-more': { var km = keyOf(id); if (km) keyMenu(km, t); return; }
        case 'key-edit': { var ke = keyOf(id); if (ke) openEditor(ke, null); return; }
        case 'key-toggle': { var kt = keyOf(id); if (kt) keyToggle(kt); return; }
        case 'req-approve': { var ra = reqOf(id); if (ra) reqApprove(ra, t); return; }
        case 'req-change': if (reqOf(id)) openEditor(null, id); return;
        case 'req-refuse': { var rr = reqOf(id); if (rr) reqRefuse(rr); return; }
        case 'pc-share': return pcShare();
        case 'pc-toggle': return pcToggle();
        case 'pc-more': return pcMenu(t);
      }
    });
    // A right-click, or a hold on touch, opens a row's menu where it was pressed.
    root.addEventListener('contextmenu', function (ev) {
      var t = ev.target.closest('[data-a="node-ctx"],[data-a="key-ctx"],[data-a="pc-ctx"]');
      if (!t || ev.target.closest('.ds-switch')) return;
      ev.preventDefault();
      var a = t.getAttribute('data-a'), id = t.getAttribute('data-id');
      if (a === 'node-ctx' && nodeOf(id)) nodeMenu(nodeOf(id), null, ev.clientX, ev.clientY);
      else if (a === 'key-ctx' && keyOf(id)) keyMenu(keyOf(id), null, ev.clientX, ev.clientY);
      else if (a === 'pc-ctx') pcMenu(null, ev.clientX, ev.clientY);
    });

    function tick() { if (S.shown && !document.hidden) load(); }
    return {
      show: function () {
        S.shown = true; S.fresh = true;
        draw();
        load();
        clearInterval(S.timer);
        // Live while shown: a same answer writes nothing (load compares it first).
        S.timer = setInterval(tick, POLL_MS);
      },
      hide: function () { S.shown = false; clearInterval(S.timer); S.timer = 0; },
      refresh: load,
      back: back,
    };
  }

  window.CrundiHomepool = { mount: mount, _: { bytes: bytes, stamp: stamp, exitOf: exitOf, nodeState: nodeState, overCap: overCap, poolWhy: poolWhy, localValue: localValue } };
})();
