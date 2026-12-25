/**
 * crundi-chat-icons.js — the chat icon picker (docs/build/redesign-3.md, 1.2, 1.5 and 3.13; I3).
 *
 * A chat (or a Claude terminal) can carry a flat icon of the one set before its title. The person picks it here,
 * from "Icon…" in the chat's "…" (the workbench and the compact page): a popover titled "Chat icon" (a bottom sheet
 * on a phone) with a search field, the icons used last on this device ("Recent"), then the groups Work, Topics and
 * Status, and "No icon" at its foot. A choice is posted (POST /api/ui-sessions/<id>/icon, or /api/terminals/<id>/icon,
 * capability 'chat-icons') and the popover closes; the header and the lists follow from the server's events.
 * No colour choice (O8): the icon is drawn in the text's own colour.
 *
 *   CrundiChatIcons.configure({ apiFetch, toast })   once per page: how to reach the server (the page's own apiFetch)
 *   CrundiChatIcons.open(id, trigger, current, { kind: 'terminal', apiFetch, toast, onPick })
 *                                                    current: { name, color } or a name, or nothing
 *   CrundiChatIcons.close()
 *   CrundiChatIcons.groups, .ids, .labels            the picker's ids (the server's CHAT_ICON_IDS, Android's ChatIcons.kt)
 *   CrundiChatIcons.matches(query)                   pure: the ids a search finds, in the picker's order
 *   CrundiChatIcons.recent()                         the last six picked on this device
 *
 * Nothing here runs on a clock: it draws when it is opened or typed in. The popover is the design system's
 * (CrundiDS.openPop), which also gives it its keys: Tab through it, Esc or a press outside closes it.
 */
(function () {
  'use strict';

  // The picker's ids, in its groups and order. Held equal to src/chat-title.js and ChatIcons.kt by tests.
  var CHAT_ICONS = {
    work: ['code', 'bug', 'rocket', 'flask', 'book', 'pen-tool', 'database', 'server', 'tag', 'shield', 'git-branch', 'terminal', 'cpu', 'cloud', 'package', 'tool'],
    topics: ['message-square', 'lightbulb', 'music', 'film', 'image', 'dollar-sign', 'shopping-bag', 'home', 'send', 'heart', 'smile', 'gamepad', 'globe', 'calendar', 'users', 'mail'],
    status: ['star', 'flag', 'pin', 'alert-triangle', 'check', 'clock', 'eye', 'zap']
  };
  var GROUPS = [['work', 'Work'], ['topics', 'Topics'], ['status', 'Status']];
  // Each icon's name in words: its tooltip, what a screen reader says, and what the search finds (with its id and
  // its group). The same words on Android (ChatIconSheet.kt LABELS).
  var LABELS = {
    'code': 'Code', 'bug': 'Bug', 'rocket': 'Launch', 'flask': 'Test', 'book': 'Docs', 'pen-tool': 'Design',
    'database': 'Data', 'server': 'Server', 'tag': 'Release', 'shield': 'Security', 'git-branch': 'Branch',
    'terminal': 'Terminal', 'cpu': 'Hardware', 'cloud': 'Cloud', 'package': 'Package', 'tool': 'Tools',
    'message-square': 'Chat', 'lightbulb': 'Idea', 'music': 'Music', 'film': 'Film', 'image': 'Pictures',
    'dollar-sign': 'Money', 'shopping-bag': 'Shopping', 'home': 'Home', 'send': 'Travel', 'heart': 'Health',
    'smile': 'Kids', 'gamepad': 'Games', 'globe': 'Web', 'calendar': 'Plans', 'users': 'People', 'mail': 'Mail',
    'star': 'Star', 'flag': 'Flag', 'pin': 'Pin', 'alert-triangle': 'Warning', 'check': 'Done', 'clock': 'Waiting',
    'eye': 'Watch', 'zap': 'Quick'
  };
  var IDS = CHAT_ICONS.work.concat(CHAT_ICONS.topics, CHAT_ICONS.status);
  var RECENT_KEY = 'crundi_chat_icon_recent';
  var RECENT_MAX = 6;
  var UNSUPPORTED = 'This server does not support chat icons';

  function groupOf(id) {
    for (var i = 0; i < GROUPS.length; i++) if (CHAT_ICONS[GROUPS[i][0]].indexOf(id) >= 0) return GROUPS[i][1];
    return '';
  }

  /** The ids a search finds: every word of it begins a word of the icon's name, its id or its group. */
  function matches(query) {
    var words = String(query || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    if (!words.length) return IDS.slice();
    return IDS.filter(function (id) {
      var hay = (LABELS[id] + ' ' + id.replace(/-/g, ' ') + ' ' + groupOf(id)).toLowerCase().split(/[^a-z0-9]+/);
      return words.every(function (w) { return hay.some(function (h) { return h.indexOf(w) === 0; }); });
    });
  }

  // ─── Recent, per device ───

  function recent() {
    var list = [];
    try { list = JSON.parse(window.localStorage.getItem(RECENT_KEY) || '[]'); } catch (e) { list = []; }
    if (!Array.isArray(list)) return [];
    var out = [];
    for (var i = 0; i < list.length && out.length < RECENT_MAX; i++) if (IDS.indexOf(list[i]) >= 0 && out.indexOf(list[i]) < 0) out.push(list[i]);
    return out;
  }
  function remember(id) {
    if (IDS.indexOf(id) < 0) return;
    var list = [id].concat(recent().filter(function (x) { return x !== id; })).slice(0, RECENT_MAX);
    try { window.localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch (e) { /* private mode: no recent row */ }
  }

  // ─── The look (the chat's prefix; only what the design system does not already draw) ───

  var CSS = [
    '.cc-chic-pop{width:min(392px,calc(100vw - 16px))}',
    '.cc-chic-pop .ds-field{margin:0 var(--s-2,8px) var(--s-1,4px)}',
    '.cc-chic-grid{display:flex;flex-wrap:wrap;gap:var(--s-1,4px);padding:var(--s-1,4px) var(--s-2,8px)}',
    '.cc-chic-cell.ds-ib{width:32px;height:32px}',
    '.cc-chic-cell.ds-ib>.ic{width:16px;height:16px}',
    '.cc-chic-cell.is-current{background:var(--bg3);color:var(--t1);box-shadow:inset 0 0 0 1px var(--line-2)}',
    '@media (pointer: coarse){.cc-chic-cell.ds-ib{width:44px;height:44px}.cc-chic-cell.ds-ib>.ic{width:18px;height:18px}}',
    // One left edge, the title's (F92): the group labels and the words of No icon start where the title, the search
    // field and the first cell do. The ghost button is pulled out by its own padding and border (10 + 1), so its hover
    // still has room round the words.
    '.cc-chic-pop .ds-sheet__grp{padding-left:var(--s-2,8px);padding-right:var(--s-2,8px)}',
    '.cc-chic-none{padding:var(--s-2,8px) var(--s-2,8px) 0}',
    '.cc-chic-none>.ds-btn{margin-left:-11px}',
    '.cc-chic-empty{padding:var(--s-3,12px) var(--s-2,8px);font-size:12.5px;line-height:1.55;color:var(--t2)}',
    '.cc-chic-pop .ds-alert{margin:var(--s-1,4px) var(--s-2,8px) 0}'
  ].join('\n');
  function ensureCss() {
    if (document.getElementById('cc-chic-css')) return;
    var s = document.createElement('style');
    s.id = 'cc-chic-css';
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  // ─── The popover ───

  var host = { apiFetch: null, toast: null };
  var pop = null;            // the one popover, made on first use
  var at = null;             // what it is open for: { id, kind, current, opts }

  function configure(o) {
    o = o || {};
    if (typeof o.apiFetch === 'function') host.apiFetch = o.apiFetch;
    if (typeof o.toast === 'function') host.toast = o.toast;
  }

  function ic(name, cls) { return window.CrundiDS && window.CrundiDS.ic ? window.CrundiDS.ic(name, cls) : ''; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  function cells(ids, current) {
    return '<div class="cc-chic-grid">' + ids.map(function (id) {
      var on = id === current;
      return '<button type="button" class="ds-ib cc-chic-cell' + (on ? ' is-current' : '') + '" data-chic="' + esc(id) + '"'
        + ' aria-label="' + esc(LABELS[id]) + '" title="' + esc(LABELS[id]) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + ic(id) + '</button>';
    }).join('') + '</div>';
  }

  function body(query) {
    var current = at && at.current;
    var q = String(query || '').trim();
    if (q) {
      var found = matches(q);
      if (!found.length) return '<div class="cc-chic-empty">Nothing matches “' + esc(q) + '”</div>';
      return cells(found, current);
    }
    var h = '';
    var rec = recent();
    if (rec.length) h += '<div class="ds-sheet__grp">Recent</div>' + cells(rec, current);
    for (var i = 0; i < GROUPS.length; i++) h += '<div class="ds-sheet__grp">' + GROUPS[i][1] + '</div>' + cells(CHAT_ICONS[GROUPS[i][0]], current);
    return h;
  }

  function make() {
    ensureCss();
    var el = document.createElement('div');
    el.className = 'ds ds-pop cc-chic-pop';
    el.id = 'cc-chic-pop';
    el.hidden = true;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-labelledby', 'cc-chic-title');
    el.innerHTML = '<div class="ds-pop__head"><div class="ds-pop__title" id="cc-chic-title">Chat icon</div></div>'
      + '<label class="ds-field">' + ic('search') + '<input class="ds-field__input cc-chic-q" type="search" placeholder="Search icons" aria-label="Search icons" autocomplete="off" spellcheck="false"></label>'
      + '<div class="cc-chic-err"></div>'
      + '<div class="ds-pop__body cc-chic-body"></div>'
      + '<div class="ds-menu__sep" role="separator"></div>'
      + '<div class="cc-chic-none"><button type="button" class="ds-btn ds-btn--ghost ds-btn--sm" data-chic="">No icon</button></div>';
    var q = el.querySelector('.cc-chic-q');
    q.addEventListener('input', function () { draw(); });
    q.addEventListener('keydown', function (e) {
      // Enter picks the first icon the search found.
      if (e.key !== 'Enter') return;
      e.preventDefault();
      var first = el.querySelector('.cc-chic-body [data-chic]');
      if (first) pick(first.getAttribute('data-chic'));
    });
    el.addEventListener('click', function (e) {
      var t = e.target.closest && e.target.closest('[data-chic],.ds-alert__x');
      if (!t) return;
      if (t.classList.contains('ds-alert__x')) { err(''); return; }
      pick(t.getAttribute('data-chic'));
    });
    return el;
  }

  function draw() {
    if (!pop) return;
    var q = pop.querySelector('.cc-chic-q');
    var b = pop.querySelector('.cc-chic-body');
    var h = body(q ? q.value : '');
    if (b.innerHTML !== h) b.innerHTML = h;
    var none = pop.querySelector('.cc-chic-none [data-chic]');
    if (none) none.setAttribute('aria-pressed', at && !at.current ? 'true' : 'false');
  }

  function err(text) {
    var box = pop && pop.querySelector('.cc-chic-err');
    if (!box) return;
    box.innerHTML = text ? '<div class="ds-alert" role="alert">' + ic('alert-triangle', 'ds-alert__ic') + '<span class="ds-alert__t">' + esc(text) + '</span>'
      + '<button type="button" class="ds-ib ds-ib--row ds-alert__x" aria-label="Dismiss" title="Dismiss">' + ic('x') + '</button></div>' : '';
  }

  function nameOf(current) {
    var n = current && typeof current === 'object' ? current.name : current;
    n = String(n || '');
    return IDS.indexOf(n) >= 0 ? n : '';
  }

  function open(id, trigger, current, opts) {
    if (!id || typeof document === 'undefined') return;
    opts = opts || {};
    if (!pop) { pop = make(); document.body.appendChild(pop); }
    if (window.CrundiDS && window.CrundiDS.popOpen && window.CrundiDS.popOpen(pop) && at && at.id === id) { close(); return; }
    at = { id: String(id), kind: opts.kind === 'terminal' ? 'terminal' : 'chat', current: nameOf(current), opts: opts, busy: false };
    var q = pop.querySelector('.cc-chic-q');
    if (q) q.value = '';
    err('');
    draw();
    if (window.CrundiDS && window.CrundiDS.openPop) window.CrundiDS.openPop(trigger || null, pop, { align: 'end' });
  }

  function close() {
    if (window.CrundiDS && window.CrundiDS.closePop && pop && window.CrundiDS.popOpen(pop)) window.CrundiDS.closePop();
  }

  function pick(name) {
    if (!at || at.busy) return;
    name = name ? nameOf(name) : '';
    var o = at.opts || {};
    var fetchFn = o.apiFetch || host.apiFetch;
    var toast = o.toast || host.toast || function () {};
    var path = (at.kind === 'terminal' ? '/api/terminals/' : '/api/ui-sessions/') + encodeURIComponent(at.id) + '/icon';
    if (name === at.current) { close(); return; }
    if (!fetchFn) { err('This page cannot reach the server'); return; }
    var mine = at;
    mine.busy = true;
    Promise.resolve(fetchFn(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: name, color: '' }) }))
      .then(function (r) {
        if (r && (r.status === 404 || r.status === 405)) return { ok: false, error: UNSUPPORTED };
        return r && r.json ? r.json().catch(function () { return { ok: false, error: 'The server answered in a way this page does not understand' }; }) : r;
      })
      .then(function (d) {
        mine.busy = false;
        if (!d || !d.ok) { if (at === mine) err((d && d.error) || 'The icon could not be saved'); else toast((d && d.error) || 'The icon could not be saved', 'error'); return; }
        if (name) remember(name);
        if (typeof o.onPick === 'function') { try { o.onPick(d.icon || null); } catch (e) { /* the host's own problem */ } }
        if (at === mine) close();
      }, function () {
        mine.busy = false;
        if (at === mine) err('The server cannot be reached. Check the connection and try again');
      });
  }

  window.CrundiChatIcons = {
    configure: configure,
    open: open,
    close: close,
    matches: matches,
    recent: recent,
    groups: CHAT_ICONS,
    ids: IDS,
    labels: LABELS
  };
})();
