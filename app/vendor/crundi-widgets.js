/* eslint-disable */
/**
 * crundi-widgets.js — the page's side of Claude-authored widgets.
 *
 * A widget is somebody else's HTML and script. It is only ever put on the page
 * inside <iframe sandbox="allow-scripts"> fed by srcdoc: an opaque origin, so
 * it cannot read this page's localStorage (where the session tokens are),
 * cannot call /api, cannot touch this DOM. Everything it gets, it gets from the
 * small postMessage bridge below, and everything it asks for goes through the
 * server, which checks it against the widget's manifest and the owner's grant.
 *
 * NEVER add allow-same-origin to that sandbox, and never write a widget's
 * markup into this document. Both undo the whole arrangement.
 *
 * Exposes window.CrundiWidgets. The host page (webapp-html.js) decides where
 * things go; this file draws them.
 */
(function () {
  'use strict';

  var cfg = { apiFetch: null, toast: function () {}, isMobile: function () { return false; }, liveChats: function () { return []; }, onChange: function () {}, onChrome: function () {} };
  var cellSig = null;        // which widgets are workbench panes, as last told to the host
  var project = '';          // alias as the host knows it
  var widgets = [];          // public meta for the current project
  var views = [];            // every mounted frame
  var loadSeq = 0;
  var tabState = { el: null, selected: '', view: null, pane: '', failed: {}, stripAt: '' };
  var listErr = null;        // the Error when the list could not be read (missing: this server has no widgets); the tab and the picker say so
  var chipEl = null;
  var chipValues = {};       // id -> text
  var chipTones = {};        // id -> 'ok' | 'warn' | 'bad' | ''
  var chipRoom = 0;          // how many chips the top bar shows (the shell says, setChipRoom); the rest are folded, their frames removed (D13)
  var pop = null;            // { id, box, view, off }

  var SLOT_LABEL = { dock: 'Docked to chat', cell: 'Workbench pane', tab: 'Widgets tab only', inline: 'Inline in chat', chip: 'Top bar chip' };
  var MOVABLE = ['dock', 'cell', 'tab', 'chip'];
  // Where a widget sits, as one word on the right of its row (the Widgets tab, the picker).
  var WHERE_WORD = { dock: 'docked', cell: 'pane', tab: 'tab', inline: 'inline', chip: 'top bar' };

  function pkey(alias) { return String(alias || '').toLowerCase().replace(/[^a-z0-9._-]/g, '_') || '_global'; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function el(tag, cls, html) { var n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; }
  function svg(body) { return '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>'; }
  var IC = {
    grid: svg('<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>'),
    // A sheet of paper: what a file is drawn as where the page has no icon per kind of file.
    file: svg('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>'),
    x: svg('<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>'),
    refresh: svg('<polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.5 9a9 9 0 0 1 14.9-3.4L23 10M1 14l4.6 4.4A9 9 0 0 0 20.5 15"/>'),
    up: svg('<polyline points="18 15 12 9 6 15"/>'),
    down: svg('<polyline points="6 9 12 15 18 9"/>'),
    pin: svg('<line x1="12" y1="17" x2="12" y2="22"/><path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24z"/>'),
    shield: svg('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>'),
    alert: svg('<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>'),
    eye: svg('<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>'),
    history: svg('<polyline points="1 4 1 10 7 10"/><path d="M3.5 15a9 9 0 1 0 2.1-9.4L1 10"/><polyline points="12 7 12 12 15 14"/>'),
    trash: svg('<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>'),
    globe: svg('<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>'),
    more: svg('<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>'),
    download: svg('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>'),
    expand: svg('<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/>')
  };

  function api(path, body) {
    var opts = body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {};
    return cfg.apiFetch(path, opts).then(function (r) { return r.json(); }).catch(function (e) { return { ok: false, error: e.message || 'Request failed', unreachable: true }; });
  }
  function qs(alias, id, extra) { return '?project=' + encodeURIComponent(alias) + '&id=' + encodeURIComponent(id) + (extra || ''); }

  // ─── Styles (once) ───

  function injectStyles() {
    if (document.getElementById('wg-styles')) return;
    var s = document.createElement('style');
    s.id = 'wg-styles';
    s.textContent = [
      // media shown in a chat
      '.wg-media{margin:6px 0 2px}',
      '.wg-media-row{display:flex;gap:8px;overflow-x:auto;padding-bottom:4px;align-items:flex-start}',
      '.wg-media.files .wg-media-row,.wg-media.audio .wg-media-row{flex-direction:column;overflow:visible}',
      '.wg-mitem{margin:0;flex:0 0 auto;display:flex;flex-direction:column;align-items:flex-start;gap:4px;max-width:100%;width:min-content;min-width:min(150px,100%)}',
      // The box has its shape from the start (aspect-ratio and width are set
      // inline from the item's size); the content fills it when it arrives.
      '.wg-mbox{position:relative;max-width:100%;border:1px solid var(--line-2);border-radius:var(--r-ctl);background:var(--bg1);overflow:hidden;flex:0 0 auto}',
      '.wg-mimg img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;display:block;opacity:0;transition:opacity .15s ease;cursor:zoom-in}',
      '.wg-mimg.ready img{opacity:1}',
      '.wg-mimg.gone{display:flex;align-items:center;justify-content:center;padding:10px;font-size:12px;color:var(--t3);text-align:center;border-style:dashed}',
      '.wg-mvid video{position:absolute;inset:0;width:100%;height:100%;display:block;background:var(--bg0);cursor:pointer}',
      // The player's own controls, as the sound card's (cc-snd): a card at the foot of the picture, a round play button of
      // --t1 in the middle until it plays, what has played in --t2 and the rest in --line-2, the times in mono.
      '.wg-pl-bar{position:absolute;left:var(--s-2);right:var(--s-2);bottom:var(--s-2);box-sizing:border-box;display:flex;align-items:center;gap:var(--s-1);height:36px;padding:0 3px;border:1px solid var(--line);border-radius:var(--r-card);background:var(--bg2);color:var(--t2);transition:opacity .2s ease}',
      '.wg-mvid.idle .wg-pl-bar{opacity:0;pointer-events:none}.wg-mvid.idle{cursor:none}',
      '.wg-pl-bar .ds-ib{flex:none}.wg-pl-bar .ds-ib.play{color:var(--t1)}',
      '.wg-pl-big{position:absolute;left:50%;top:50%;width:44px;height:44px;margin:-22px 0 0 -22px;padding:0;border:0;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;background:var(--t1);color:var(--bg0);cursor:pointer;-webkit-appearance:none;appearance:none;transition:opacity .15s ease,visibility .15s}',
      '.wg-pl-big .ic{width:18px;height:18px;margin-left:var(--s-05)}.wg-pl-big:focus-visible,.wg-pl-seek:focus-visible,.wg-pl-fit:focus-visible{outline:2px solid var(--accent);outline-offset:2px}',
      '.wg-pl:not(.paused) .wg-pl-big,.wg-mvid.busy .wg-pl-big{opacity:0;visibility:hidden;pointer-events:none}',
      '.wg-pl-time{font:400 12px/1.5 var(--mono);font-variant-numeric:tabular-nums;white-space:nowrap;flex:none}',
      '.wg-pl-seek{flex:1 1 auto;min-width:24px;margin:0 var(--s-2);height:26px;display:flex;align-items:center;border-radius:var(--r-kbd);cursor:pointer;touch-action:none}',
      '.wg-pl-track{position:relative;width:100%;height:4px;border-radius:999px;background:var(--line-2)}',
      '.wg-pl-buf,.wg-pl-fill{position:absolute;left:0;top:0;bottom:0;border-radius:999px;width:0}',
      '.wg-pl-buf{background:var(--t3);opacity:.5}.wg-pl-fill{background:var(--t2)}',
      '.wg-pl-knob{position:absolute;top:50%;left:0;width:12px;height:12px;margin:-6px 0 0 -6px;border-radius:50%;background:var(--t1)}',
      '@media (pointer:coarse){.wg-pl-bar{height:46px;padding:0 1px}.wg-pl-bar .ds-ib{width:40px;height:44px}.wg-pl-seek{height:44px}}',
      // Loading and buffering: a ring in the middle of a picture or video.
      '@keyframes wg-spin{to{transform:rotate(360deg)}}',
      '.wg-membed{background:var(--bg0)}.wg-membed iframe{position:absolute;inset:0;width:100%;height:100%;border:0;display:block;background:transparent}',
      '.wg-membed.loading::after{content:"";position:absolute;inset:0;margin:auto;box-sizing:border-box;width:34px;height:34px;border-radius:50%;border:3px solid var(--line-2);border-top-color:var(--t1);animation:wg-spin .8s linear infinite;pointer-events:none}',
      '.wg-membed.gone{display:flex;align-items:center;justify-content:center;font-size:12px;color:var(--t3);border-style:dashed}',
      '.wg-membed-open{color:var(--accent)}',
      '.wg-mimg.loading::after,.wg-mvid.busy::after{content:"";position:absolute;inset:0;margin:auto;box-sizing:border-box;width:34px;height:34px;border-radius:50%;border:3px solid var(--line-2);border-top-color:var(--t1);animation:wg-spin .8s linear infinite;pointer-events:none}',
      '.wg-mvid:fullscreen{width:100%!important;height:100%;aspect-ratio:auto!important;border:0;border-radius:0;background:var(--bg0)}',
      '.wg-mvid:fullscreen video{object-fit:contain}',
      '.wg-pl-bar .wg-pl-fit,.wg-pl-bar .ds-ib.turn{display:none}',
      '@media (hover:none){.wg-mvid:fullscreen .wg-pl-fit,.wg-mvid:fullscreen .ds-ib.turn{display:inline-flex}}',
      '.wg-mitem figcaption,.wg-media-cap{font-size:12px;color:var(--t2);line-height:1.35;max-width:440px;overflow-wrap:anywhere}',
      '.wg-media-cap{margin-top:4px;max-width:none}',
      '.wg-mfile{display:flex;align-items:center;gap:10px;width:min(100%,460px);padding:9px 10px;border:1px solid var(--line-2);border-radius:var(--r-card);background:var(--bg2)}',
      '.wg-mfile-ic{width:34px;height:34px;flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;border-radius:var(--r-ctl);background:var(--bg0);border:1px solid var(--line-2);font-size:15px;font-family:var(--mono);color:var(--t2)}',
      '.wg-mfile-meta{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:2px}',
      '.wg-mfile-n{font-size:13px;font-weight:500;color:var(--t1);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.wg-mfile-s{font-size:12px;color:var(--t2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
    ].join('\n');
    document.head.appendChild(s);
  }

  // ─── Shared pieces of the frames (src/design-system/widgets.css: wf-…) ───

  /** An icon of the one set (CrundiDS.ic over window.CRUNDI_ICONS); this file's own drawing where the set is missing. */
  var IC_FALLBACK = { grid: 'grid', x: 'x', refresh: 'refresh', star: 'pin', more: 'more', maximize: 'expand', shield: 'shield', 'alert-triangle': 'alert', eye: 'eye', history: 'history', trash: 'trash', globe: 'globe', move: 'expand', check: 'up', 'chevron-up': 'up', 'chevron-down': 'down', 'split-right': 'expand', 'rotate-ccw': 'refresh', 'chevron-left': 'up', 'chevron-right': 'down' };
  function icn(name) {
    var D = window.CrundiDS;
    var s = D && D.ic ? D.ic(name) : '';
    return s || IC[IC_FALLBACK[name] || 'grid'] || '';
  }

  /** A row icon button (24, icon 13): the frames' header tools. */
  function ib(icon, label, fn, menu) {
    var b = el('button', 'ds-ib ds-ib--row', icn(icon));
    b.type = 'button';
    b.title = label; b.setAttribute('aria-label', label);
    if (menu) { b.setAttribute('aria-haspopup', 'menu'); b.setAttribute('aria-expanded', 'false'); }
    b.addEventListener('click', function (e) { e.stopPropagation(); fn(b, e); });
    return b;
  }

  /** A small button of the design system: kind '' (default), 'primary', 'ghost'; danger adds the --bad label. */
  function sbtn(label, kind, fn, icon, danger) {
    var b = el('button', 'ds-btn ds-btn--sm' + (kind ? ' ds-btn--' + kind : '') + (danger ? ' ds-btn--danger' : ''), (icon ? icn(icon) : '') + '<span>' + esc(label) + '</span>');
    b.type = 'button';
    if (fn) b.addEventListener('click', function (e) { e.stopPropagation(); fn(b, e); });
    return b;
  }

  /** The alert line (approval in --warn, a failure in --bad): the words, an optional list, its small buttons under them. */
  function alertNode(tone, text, acts, extra) {
    var a = el('div', 'wf-alert' + (tone === 'warn' ? ' wf-alert--warn' : ''));
    a.setAttribute('role', tone === 'warn' ? 'status' : 'alert');
    a.appendChild(el('span', 'wf-alert__ic', icn(tone === 'warn' ? 'shield' : 'alert-triangle')));
    var main = el('div', 'wf-alert__main');
    var t = el('div', 'wf-alert__t'); t.textContent = text; main.appendChild(t);
    if (extra) main.appendChild(extra);
    if (acts && acts.length) { var row = el('div', 'wf-alert__acts'); acts.forEach(function (b) { row.appendChild(b); }); main.appendChild(row); }
    a.appendChild(main);
    return a;
  }

  /**
   * Rows as a menu under their trigger (desktop) or as a sheet (the phone, the compact page), drawn with the shared
   * components and opened by CrundiDS, which closes them on Esc or a press outside and gives focus back.
   *   rows: { icon, title, desc, value, tick (one of a set: true picked), check (a switch), danger, unavailable, run,
   *           sub (a function giving { title, rows }: a submenu) } | { sep: true }
   * A row with sub opens its rows beside the menu, top to top with the row (the parent stays open); on the phone the
   * sheet drills in to them, with a back row first ("‹ " and the sheet's title) that comes back.
   *   o.sub: open as the submenu of the open menu (trigger is its row). o.back: the phone's back row's action.
   */
  var rowsEl = null, subEl = null;
  function closeRows() {
    var D = window.CrundiDS;
    var m = rowsEl || subEl;
    if (m && D) { if (m.classList.contains('ds-sheet')) D.closeSheet(); else D.closeMenu(); }
    [rowsEl, subEl].forEach(function (g) { if (g) setTimeout(function () { if (g.hidden) g.remove(); }, 400); });
    rowsEl = null; subEl = null;
  }
  function openRows(trigger, o) {
    var D = window.CrundiDS;
    if (!D) return;
    var sheet = !!(o.sheet || cfg.isMobile());
    var asSub = !!o.sub && !sheet && !!trigger && !!trigger.closest && !!trigger.closest('.ds-menu.is-open');
    if (asSub) { if (subEl) { subEl.remove(); subEl = null; } }
    else {
      if (subEl) { subEl.remove(); subEl = null; }
      if (rowsEl) { var old = rowsEl; rowsEl = null; if (old.classList.contains('ds-sheet') && sheet) setTimeout(function () { if (old.hidden) old.remove(); }, 400); else old.remove(); }
    }
    var m = el('div', sheet ? 'ds ds-sheet wf-rows' : 'ds ds-menu wf-rows');
    m.hidden = true;
    m.setAttribute('role', sheet ? 'dialog' : 'menu');
    if (sheet) m.setAttribute('aria-modal', 'true');
    m.setAttribute('aria-label', o.title || '');
    var h = sheet ? '<div class="ds-sheet__grab"></div>' + (o.title ? '<div class="ds-sheet__title">' + esc(o.title) + '</div>' : '') + (o.desc ? '<div class="ds-sheet__info">' + esc(o.desc) + '</div>' : '')
      : (o.title ? '<div class="ds-menu__title">' + esc(o.title) + '</div>' : '') + (o.desc ? '<div class="ds-menu__desc">' + esc(o.desc) + '</div>' : '');
    if (sheet && o.back) h += '<button type="button" class="ds-sheet__row" data-back="1">' + icn('chevron-left') + '<span class="ds-sheet__body">' + esc(o.backTitle || 'Back') + '</span></button><div class="ds-sheet__sep" role="separator"></div>';
    (o.rows || []).forEach(function (r, i) {
      if (r.sep) { h += '<div class="' + (sheet ? 'ds-sheet__sep' : 'ds-menu__sep') + '" role="separator"></div>'; return; }
      var picked = r.tick !== undefined, sw = r.check !== undefined;
      var role = sw ? (sheet ? 'switch' : 'menuitemcheckbox') : picked ? 'menuitemradio' : 'menuitem';
      var state = sw ? ' aria-checked="' + (r.check ? 'true' : 'false') + '"' : picked ? ' aria-checked="' + (r.tick ? 'true' : 'false') + '"' : '';
      var off = r.unavailable ? ' aria-disabled="true"' : '';
      var desc = r.unavailable && r.reason ? r.reason : r.desc || '';
      var swHtml = sw ? '<span class="ds-switch" aria-hidden="true"><span class="ds-switch__knob"></span></span>' : '';
      var tick = picked ? icn('check').replace('class="ic"', 'class="ic ' + (sheet ? 'ds-sheet__tick' : 'ds-mi__tick') + '"') : '';
      var go = r.sub ? (sheet ? '<span class="ds-sheet__value">' + icn('chevron-right') + '</span>' : '<span class="ds-mi__value">' + icn('chevron-right') + '</span>') : '';
      if (sheet) {
        h += '<button type="button" class="ds-sheet__row' + (r.danger ? ' ds-sheet__row--danger' : '') + (desc ? ' ds-sheet__row--2' : '') + '" role="' + role + '"' + state + off + ' data-i="' + i + '">'
          + (r.icon ? icn(r.icon) : '') + '<span class="ds-sheet__body">' + esc(r.title) + (desc ? '<span class="ds-sheet__desc">' + esc(desc) + '</span>' : '') + '</span>'
          + (r.value ? '<span class="ds-sheet__value ds-mono">' + esc(r.value) + '</span>' : '') + tick + swHtml + go + '</button>';
      } else {
        h += '<button type="button" class="ds-mi' + (sw ? ' ds-mi--switch' : '') + (r.danger ? ' ds-mi--danger' : '') + '" role="' + role + '"' + state + off + (r.sub ? ' aria-haspopup="menu" aria-expanded="false"' : '') + ' data-i="' + i + '">'
          + (picked ? tick : (r.icon ? icn(r.icon) : '')) + '<span class="ds-mi__body"><span class="ds-mi__title">' + esc(r.title) + '</span>' + (desc ? '<span class="ds-mi__desc">' + esc(desc) + '</span>' : '') + '</span>'
          + (r.value ? '<span class="ds-mi__value ds-mono">' + esc(r.value) + '</span>' : '') + swHtml + go + '</button>';
      }
    });
    m.innerHTML = h;
    m.addEventListener('click', function (e) {
      if (e.target.closest('[data-back]')) { if (o.back) o.back(); return; }
      var b = e.target.closest('[data-i]');
      if (!b || b.getAttribute('aria-disabled') === 'true') return;
      var r = o.rows[Number(b.getAttribute('data-i'))];
      if (r && r.sub) {
        var s2 = r.sub(); if (!s2) return;
        // Beside this menu (it stays), or the sheet drilled in to them with a way back here.
        if (sheet) openRows(trigger, Object.assign({}, s2, { back: function () { openRows(trigger, o); }, backTitle: o.title }));
        else openRows(b, Object.assign({}, s2, { sub: true }));
        return;
      }
      closeRows();
      if (r && r.run) { try { r.run(); } catch (x) { /* the row's own problem */ } }
    });
    document.body.appendChild(m);
    if (asSub) subEl = m; else rowsEl = m;
    if (sheet) D.openSheet(m);
    else D.openMenu(trigger, m, asSub ? { sub: true } : { align: o.align || 'end' });
  }

  function kept(w) { return !!w && w.lifecycle === 'pinned'; }

  /** Move to: the places a widget can sit, the current one ticked. */
  function moveRows(w, after) {
    var slots = MOVABLE.filter(function (s) { return s !== 'dock' || !!w.chat; });
    if (slots.indexOf(w.slot) < 0) slots.unshift(w.slot);
    return slots.map(function (s) {
      return { title: SLOT_LABEL[s] || s, tick: s === w.slot, run: function () { if (s !== w.slot) userPatch(w.id, { slot: s, closed: false }).then(function (r) { if (r && r.ok && after) after(s); }); } };
    });
  }
  /** Move to, on its own: beside its row when that row is in an open menu (a pane's "…"), else under its trigger. back: the phone's way back. */
  function openMove(trigger, id, after, back, backTitle) {
    var w = byId(id); if (!w) return;
    openRows(trigger, { title: 'Move to', rows: moveRows(w, after), sub: true, back: back, backTitle: backTitle });
  }
  /** The "Move to…" row of a "…" menu: its places in a submenu beside it (a sheet that drills in on the phone). */
  function moveRow(id, after) {
    return { icon: 'move', title: 'Move to…', sub: function () { var w = byId(id); return w ? { title: 'Move to', rows: moveRows(w, after) } : null; } };
  }
  function keepRow(w) {
    return { icon: 'star', title: 'Keep', desc: 'Keep after the task', check: kept(w), run: function () { userPatch(w.id, { pinned: !kept(w) }); } };
  }
  function openInTab(id) { if (cfg.openTab) cfg.openTab(id); }

  // ─── The value a widget names beside its title (its meta, O9) ───
  // While crundi-native-widgets.js is not loaded (native widgets off) the page formats with its own copy of the
  // reference, src/widget-native.js format, rule for rule: rounding half away from zero, en-US grouping, the same
  // units and words. scripts/test-widgets.mjs runs one table of cases through both (UAT F33, F85).
  // FMT START
  function fmtRound(x, d) { var p = Math.pow(10, d || 0), r = (x < 0 ? -1 : x > 0 ? 1 : 0) * Math.round(Math.abs(x) * p) / p; return r === 0 ? 0 : r; }
  function fmtDecimal(x, d, fixed, ungrouped) {
    var r = fmtRound(x, d), parts = Math.abs(r).toFixed(d).split('.'), i = parts[0], f = parts[1] || '';
    if (!fixed) f = f.replace(/0+$/, '');
    if (!ungrouped) i = i.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (r < 0 ? '-' : '') + i + (f ? '.' + f : '');
  }
  function fmtText(v) {
    if (v === undefined || v === null || (typeof v === 'number' && !isFinite(v))) return '';
    if (typeof v === 'string') return v;
    if (typeof v === 'number') return v % 1 === 0 && Math.abs(v) < 1e15 ? String(v === 0 ? 0 : v) : fmtDecimal(v, 4, false, true);
    if (typeof v === 'boolean') return v ? 'true' : 'false';
    try { return JSON.stringify(v); } catch (e) { return ''; }
  }
  function fmtNumber(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    if (typeof v === 'string' && v.trim() !== '' && /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(v.trim())) return Number(v.trim());
    return null;
  }
  var FMT_ISO = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?)?(Z|[+-]\d{2}:?\d{2})?$/;
  function fmtTime(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    if (typeof v !== 'string') return null;
    var m = FMT_ISO.exec(v.trim());
    if (!m) return null;
    var ms = m[7] ? Math.floor(Number((m[7] + '00').slice(0, 3))) : 0;
    var y = Number(m[1]), mo = Number(m[2]) - 1, d = Number(m[3]), h = Number(m[4] || 0), mi = Number(m[5] || 0), s = Number(m[6] || 0);
    if (mo > 11 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 60) return null;
    if (!m[8]) return new Date(y, mo, d, h, mi, s, ms).getTime();
    var t = Date.UTC(y, mo, d, h, mi, s, ms), off = m[8];
    if (off !== 'Z') { var o = off.slice(1).replace(':', ''); t -= (off[0] === '-' ? -1 : 1) * (Number(o.slice(0, 2)) * 60 + Number(o.slice(2, 4))) * 60000; }
    return t;
  }
  function fmtFields(t) { var d = new Date(t); return { y: d.getFullYear(), mo: d.getMonth(), d: d.getDate(), h: d.getHours(), mi: d.getMinutes() }; }
  function fmtDay(f) { return Math.floor(Date.UTC(f.y, f.mo, f.d) / 86400000); }
  function fmtPlural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function pad2(x) { return (x < 10 ? '0' : '') + x; }
  /** A value in one of the formats a widget may name (nothing for a missing one); CrundiNative's own when loaded (6b). */
  function fmtValue(v, f, now) {
    if (window.CrundiNative && window.CrundiNative.format && f) { try { return String(window.CrundiNative.format(v, f, Date.now())); } catch (e) { /* its words, or ours */ } }
    if (v === undefined || v === null || v === '') return '';
    if (!f) return fmtText(v);
    if (now === undefined) now = Date.now();
    if (f === 'ago' || f === 'time' || f === 'date' || f === 'datetime') {
      // Drawn once, when the value arrives: "ago" never ticks (nothing is drawn while idle).
      var t = fmtTime(v);
      if (t === null) return fmtText(v);
      var a = fmtFields(t), b = fmtFields(now);
      var date = a.d + ' ' + MONTHS[a.mo] + (a.y !== b.y ? ' ' + a.y : ''), time = pad2(a.h) + ':' + pad2(a.mi);
      if (f === 'time') return time;
      if (f === 'date') return date;
      if (f === 'datetime') return date + ' ' + time;
      var diff = now - t, ad = Math.abs(diff), k;
      if (ad < 60000) return 'just now';
      if (ad < 3600000) { k = Math.floor(ad / 60000); return diff > 0 ? fmtPlural(k, 'minute') + ' ago' : 'in ' + fmtPlural(k, 'minute'); }
      var days = fmtDay(b) - fmtDay(a);
      if (days === 0) { k = Math.floor(ad / 3600000); return diff > 0 ? fmtPlural(k, 'hour') + ' ago' : 'in ' + fmtPlural(k, 'hour'); }
      if (days === 1) return 'yesterday';
      if (days === -1) return 'tomorrow';
      return date;
    }
    var n = fmtNumber(v);
    if (n === null) return fmtText(v);
    var sign = n < 0 ? '-' : '', u, r, s;
    switch (f) {
      case 'num': return fmtDecimal(n, 2);
      case 'int': return fmtDecimal(n, 0);
      case 'compact': {
        if (Math.abs(fmtRound(n, 1)) < 1000) return fmtDecimal(n, 1);
        var cu = ['', 'k', 'M', 'B', 'T'];
        u = Math.min(4, Math.floor(Math.log10(Math.abs(n)) / 3));
        r = fmtRound(n / Math.pow(1000, u), 1);
        if (Math.abs(r) >= 1000 && u < 4) { u++; r = fmtRound(n / Math.pow(1000, u), 1); }
        return fmtDecimal(r, 1) + cu[u];
      }
      case 'pct': return fmtDecimal(n, 0) + '%';
      case 'pct1': return fmtDecimal(n, 1, true) + '%';
      case 'money': return sign + '$' + fmtDecimal(Math.abs(n), 2, true);
      case 'bytes': {
        var bu = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'], abs = Math.abs(n);
        if (fmtRound(abs, 0) < 1024) return sign + fmtDecimal(abs, 0) + ' B';
        u = Math.max(1, Math.min(5, Math.floor(Math.log(abs) / Math.log(1024))));
        r = fmtRound(abs / Math.pow(1024, u), 1);
        if (r >= 1024 && u < 5) { u++; r = fmtRound(abs / Math.pow(1024, u), 1); }
        return sign + fmtDecimal(r, 1) + ' ' + bu[u];
      }
      case 'duration': {
        s = fmtRound(Math.abs(n) / 1000, 0);
        if (s === 0) return n === 0 ? '0s' : '<1s';
        return sign + (s < 60 ? s + 's' : s < 3600 ? Math.floor(s / 60) + 'm ' + pad2(s % 60) + 's' : s < 86400 ? Math.floor(s / 3600) + 'h ' + pad2(Math.floor(s / 60) % 60) + 'm' : Math.floor(s / 86400) + 'd ' + pad2(Math.floor(s / 3600) % 24) + 'h');
      }
      case 'clock': {
        s = Math.floor(Math.abs(n) / 1000);
        var hh = Math.floor(s / 3600);
        return sign + (hh ? hh + ':' + pad2(Math.floor(s / 60) % 60) : String(Math.floor(s / 60) % 60)) + ':' + pad2(s % 60);
      }
      default: return fmtText(v);
    }
  }
  // FMT END
  function readPath(data, path) {
    var parts = String(path || '').trim().split('.');
    var e = data && data[parts.shift()];
    return e ? pathGet(e.value, parts.join('.')) : undefined;
  }
  /** The meta's words from the data the frame already has: a template ("{{task.done|int}} of {{task.total}}") or { source, path, format }. */
  function metaFrom(w, data) {
    var m = w && w.meta;
    if (!m) return '';
    var any = false, out = '';
    if (typeof m === 'string') {
      out = m.replace(/\{\{\s*([^}|]+?)\s*(?:\|\s*([a-z0-9]+)\s*)?\}\}/gi, function (all, p, f) { var v = readPath(data, p); if (v == null) return ''; any = true; return fmtValue(v, f); });
      if (!any && /\{\{/.test(m)) return '';
    } else if (m.source) {
      var e = data && data[m.source];
      var v = e ? pathGet(e.value, m.path) : undefined;
      if (v == null) return '';
      out = fmtValue(v, m.format);
    }
    return String(out).replace(/\s+/g, ' ').trim().slice(0, 80);
  }

  /** The 36 header of a card frame: grid icon, title (a button when it folds the card), the approval badge, meta, tools. */
  function headParts(o) {
    var h = el('div', 'wf-head');
    h.appendChild(el('span', 'wf-head__ic', icn('grid')));
    var t = el(o.onTitle ? 'button' : 'span', 'wf-head__t');
    if (o.onTitle) { t.type = 'button'; t.addEventListener('click', function (e) { e.stopPropagation(); o.onTitle(); }); }
    h.appendChild(t);
    // "approve" is a button: it brings the approval line into view (a folded card opens first).
    var badge = el('button', 'wf-badge wf-badge--warn', 'approve'); badge.type = 'button'; badge.hidden = true;
    badge.title = 'Waiting for your approval: show what it asks for';
    badge.addEventListener('click', function (e) {
      e.stopPropagation();
      var card = h.parentNode;
      if (card && card.classList.contains('wf-collapsed') && o.onTitle) o.onTitle();
      var a = card && card.querySelector('.wf-alert--warn');
      if (!a) return;
      try { a.scrollIntoView({ block: 'nearest' }); } catch (x) { /* old engine */ }
      var yes = a.querySelector('.ds-btn--primary');
      if (yes) { try { yes.focus({ preventScroll: true, focusVisible: e.detail === 0 }); } catch (x) { yes.focus(); } }
    });
    h.appendChild(badge);
    var meta = el('span', 'wf-head__meta'); meta.hidden = true;
    h.appendChild(meta);
    var tools = el('span', 'wf-head__tools');
    h.appendChild(tools);
    var parts = { el: h, t: t, badge: badge, meta: meta, tools: tools, metaText: '', metaOwn: '' };
    parts.set = function (w) {
      if (!w) return;
      var title = w.title || w.id || 'Widget';
      if (t.textContent !== title) t.textContent = title;
      t.title = title;
      badge.hidden = !w.needsGrant;
      parts.paintMeta();
    };
    parts.paintMeta = function () {
      var s = parts.metaOwn || parts.metaText;
      if (meta.textContent !== s) meta.textContent = s;
      meta.hidden = !s;
    };
    return parts;
  }

  // ─── Native widgets (6b): the host's side of CrundiNative (app/vendor/crundi-native-widgets.js) ───

  /** The renderer is on this page. (The phone app's old page bridge had the same name, with no mount.) */
  function nativeOn() { var N = window.CrundiNative; return !!(N && typeof N.mount === 'function'); }
  function isNative(w) { return !!w && w.kind === 'native'; }
  /** "Mute sounds": per widget, on this device (the page's local storage), sound and speech alike. */
  function muteKey(alias, id) { return 'crundi_widget_muted:' + pkey(alias) + '/' + id; }
  function isMuted(alias, id) { try { return localStorage.getItem(muteKey(alias, id)) === '1'; } catch (e) { return false; } }
  function toggleMute(id, alias) {
    var a = alias || project, on = !isMuted(a, id);
    try { if (on) localStorage.setItem(muteKey(a, id), '1'); else localStorage.removeItem(muteKey(a, id)); } catch (e) { /* private window */ }
    views.forEach(function (v) { if (v.id === id && v.pkey === pkey(a) && v.native) v.native.context({ muted: on }); });
    // A pane's "…" says it from its header's rows: written again (only that pane's).
    document.querySelectorAll('.term-cell[data-wgid]').forEach(function (c) { if (c.getAttribute('data-wgid') === id) refreshCellHead(c, id); });
    if (tabState.el && tabState.selected === id) paintTabBar();
    return on;
  }
  /** The "Mute sounds" row of a native widget's "…" (ticked when muted); none for a complex widget. */
  function muteRows(w, alias) {
    if (!isNative(w)) return [];
    return [{ icon: 'volume-x', title: 'Mute sounds', check: isMuted(alias || project, w.id), run: function () { toggleMute(w.id, alias); } }];
  }
  /** http and https only: a widget never opens javascript: or data: in a real tab. */
  function openLink(url) {
    url = String(url || '');
    if (/^https?:\/\//i.test(url)) window.open(url, '_blank', 'noopener,noreferrer');
  }
  /** Crundi's voice (POST /api/voice/speak) for a speak action. -> { stop } while it plays, false to use the device's. */
  function speakText(text) {
    return cfg.apiFetch('/api/voice/speak', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: String(text || '').slice(0, 2000) }) }).then(function (r) {
      if (!r.ok || !/^audio\/(mpeg|mp3|wav|x-wav|ogg|webm|aac|mp4)/i.test(r.headers.get('content-type') || '')) return false;
      return r.blob().then(function (b) {
        var u = URL.createObjectURL(b), a = new Audio(u), done = false;
        var stop = function () { if (done) return; done = true; try { a.pause(); } catch (e) { /* gone */ } URL.revokeObjectURL(u); };
        a.addEventListener('ended', stop, { once: true });
        return a.play().then(function () { return { stop: stop }; }, function () { stop(); return false; });
      });
    }, function () { return false; });
  }
  /** An address on this page's own server: the only kind a widget's fetch or download may reach, since the page's fetch
   *  adds its sign-in (a widget's data must never send it elsewhere). */
  function ownOrigin(u) {
    try { var x = new URL(String(u || ''), location.href); return x.origin === location.origin && /^https?:$/.test(x.protocol); } catch (e) { return false; }
  }
  /** A file address without the sign-in it carries for a picture or a player (the page's downloader adds its own). */
  function unsigned(u) { return String(u).replace(/([?&])token=[^&#]*&?/, '$1').replace(/[?&]$/, ''); }
  function saveLink(href, name) {
    var a = document.createElement('a');
    a.href = href; a.download = name; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
  }

  // ─── One frame ───

  /**
   * @param {HTMLElement} host
   * @param {{project:string,id:string,frame:string,autoHeight?:boolean,maxHeight?:()=>number,chip?:boolean,
   *   onMeta?:(w)=>void,onData?:(data)=>void,onMetaText?:(text)=>void,onSize?:(w,h)=>void}} o
   */
  function createView(host, o) {
    injectStyles();
    var v = {
      project: o.project, pkey: pkey(o.project), id: o.id, frame: o.frame || 'cell',
      root: el('div', 'wf-view' + (o.autoHeight ? '' : ' wf-view--fill')),
      banners: el('div', 'wf-view__alerts'), iframe: document.createElement('iframe'),
      destroyed: false, started: false, ready: false, faults: 0, calls: [], height: 0, ro: null, ctxTimer: null, startTimer: null, seq: 0, data: {}
    };
    v.iframe.className = 'wf-frame' + (o.autoHeight ? ' wf-frame--auto' : '');
    // The only tokens this frame ever gets. See the note at the top of the file.
    v.iframe.setAttribute('sandbox', 'allow-scripts');
    // Sound. A frame with an opaque origin does not inherit "the person has
    // interacted with this page", so a widget could not play anything until it
    // was touched itself, and lost that again on every reload (and widgets
    // reload whenever Claude saves a change). This hands down the page's own
    // standing for audio and nothing else: it is a permissions-policy grant,
    // not a sandbox token, and gives no network, storage or origin.
    v.iframe.setAttribute('allow', 'autoplay');
    v.iframe.setAttribute('referrerpolicy', 'no-referrer');
    v.iframe.setAttribute('title', 'Widget');
    v.root.appendChild(v.banners);
    v.root.appendChild(v.iframe);
    host.appendChild(v.root);

    v.post = function (m) {
      if (v.destroyed || !v.iframe.contentWindow) return;
      m.crundi = 1;
      try { v.iframe.contentWindow.postMessage(m, '*'); } catch (e) { /* frame gone */ }
    };

    v.context = function () {
      var r = v.iframe.getBoundingClientRect();
      var mobile = !!cfg.isMobile();
      return { frame: v.frame, platform: mobile ? 'mobile' : 'desktop', touch: mobile || ('ontouchstart' in window), width: Math.round(r.width), height: Math.round(r.height) };
    };

    v.applyHeight = function () {
      if (!o.autoHeight) return;
      // Beside the messages a lone card fills the column; with others each is as tall as its content, as above them.
      var lone = !!(v.root.closest('.wf-docked--side') && v.root.closest('.wf-dock > .wf-card--side:only-child:not(.wf-collapsed)'));
      // A native view grows with its content up to the same cap, then its root is the body's one scroll.
      if (v.nroot) {
        var cap = lone ? '' : (o.maxHeight ? o.maxHeight() : 520) + 'px';
        if (v.nroot.style.maxHeight !== cap) v.nroot.style.maxHeight = cap;
        return;
      }
      if (lone) { v.iframe.style.height = '100%'; return; }
      var max = o.maxHeight ? o.maxHeight() : 520;
      var px = Math.max(36, Math.min(max, v.height || 80)) + 'px';
      if (v.iframe.style.height !== px) v.iframe.style.height = px;
    };

    v.alert = function (node) { v.banners.appendChild(node); return node; };
    /** Whether it could not be loaded or did not start, for a host that marks it (the Widgets tab's row): said on a change only. */
    v.fail = false;
    v.failed = function (on) {
      if (v.fail === on) return;
      v.fail = on;
      if (o.onFail) { try { o.onFail(on); } catch (e) { /* host's problem */ } }
    };

    /** The data the frame has, kept here too, so the frame's header can show the meta the widget names. */
    v.takeData = function (entries) {
      for (var name in entries) if (Object.prototype.hasOwnProperty.call(entries, name)) v.data[name] = entries[name];
      if (o.onData) { try { o.onData(v.data); } catch (e) { /* host's problem */ } }
    };

    v.load = function () {
      var mine = ++v.seq;
      clearTimeout(v.startTimer);
      // The chip asks for the chip build of the widget: same source, told from
      // its first byte to show only the element marked data-chip.
      return api('/api/widgets/doc' + qs(v.project, v.id, o.chip ? '&chip=1' : '')).then(function (d) {
        if (v.destroyed || mine !== v.seq) return;
        v.banners.innerHTML = '';
        v.started = false; v.ready = false; v.faults = 0; v.missed = false;
        if (o.onMetaText) { try { o.onMetaText(''); } catch (e) { /* host's problem */ } }
        v.dropNative();
        if (!d.ok) {
          v.iframe.style.display = 'none';
          v.alert(alertNode('bad', 'This widget could not be loaded' + (d.error ? ': ' + String(d.error).replace(/\.$/, '') : ''), [sbtn('Retry', '', function () { v.load(); }, 'refresh')]));
          v.failed(true);
          return;
        }
        v.failed(false);
        v.iframe.setAttribute('title', (d.widget && d.widget.title) || 'Widget');
        if (o.onMeta && d.widget) { try { o.onMeta(d.widget); } catch (e) { /* host's problem */ } }
        if (d.grant && d.grant.needed && !d.grant.granted) v.alert(grantNode(v, d.grant));
        // A native widget (6b, redesign-6.md 4.11): its view drawn here by CrundiNative, with no frame. A page without
        // the renderer (loaded before 6b) shows the doc's html in the frame instead, as an older client does.
        if (d.kind === 'native' && nativeOn()) { v.mountNative(d, mine); return; }
        if (!v.iframe.parentNode) v.root.appendChild(v.iframe);
        v.iframe.style.display = '';
        v.iframe.srcdoc = d.html;
        v.applyHeight();
        // A frame that never says it is ready (8 s) did not start: say so, once, with Retry. Not a clock that redraws.
        if (!o.chip) v.startTimer = setTimeout(function () {
          if (v.destroyed || v.ready || mine !== v.seq) return;
          v.alert(alertNode('bad', 'This widget did not start', [sbtn('Retry', '', function () { v.load(); }, 'refresh')])).setAttribute('data-wf-stall', '1');
          v.failed(true);
        }, 8000);
      });
    };

    v.sendData = function (source) {
      if (v.destroyed) return;
      // A change that lands while the frame is still starting must not be
      // dropped: remember it, and catch up once the frame has its first data.
      if (!v.started) { v.missed = true; return; }
      api('/api/widgets/data' + qs(v.project, v.id, source ? '&source=' + encodeURIComponent(source) : '')).then(function (d) {
        if (v.destroyed || !d.ok) return;
        for (var name in d.data) {
          if (!Object.prototype.hasOwnProperty.call(d.data, name)) continue;
          // A native view draws again only what read that source (and only a value that changed).
          if (v.native) v.native.data(name, d.data[name].value, d.data[name].error || '', d.data[name].rev);
          else v.post({ t: 'data', source: name, value: d.data[name].value, error: d.data[name].error || '' });
        }
        v.takeData(d.data || {});
        // A chip's face that was empty may have something to show now (or the other way round).
        if (v.native) v.measureNative();
      });
    };
    /** Another copy (or this one) saved to the widget's store: every copy gets the whole store. */
    v.takeStore = function (st) {
      if (v.destroyed) return;
      if (v.native) v.native.store(st || {});
      else v.post({ t: 'store', store: st || {} });
    };

    v.onMessage = function (m) {
      if (m.t === 'ready') {
        v.ready = true;
        clearTimeout(v.startTimer);
        var stall = v.banners.querySelector('[data-wf-stall]'); if (stall) { stall.remove(); v.failed(false); }
        api('/api/widgets/data' + qs(v.project, v.id)).then(function (d) {
          if (v.destroyed) return;
          v.started = true;
          v.post({ t: 'init', data: d.ok ? d.data : {}, store: (d.ok && d.store) || {}, context: v.context() });
          if (d.ok) v.takeData(d.data || {});
          if (v.missed) { v.missed = false; v.sendData(); }
          // Frames that size to their content (a chip, a dock, an inline card):
          // ask outright once the first data is in, not only on the next paint.
          if (o.chip || o.autoHeight) setTimeout(function () { v.post({ t: 'measure' }); }, 200);
        });
      } else if (m.t === 'height') {
        v.height = Number(m.h) || 0;
        if (o.onSize) { try { o.onSize(Number(m.w) || 0, v.height); } catch (e) { /* host's problem */ } }
        v.applyHeight();
      } else if (m.t === 'meta') {
        // crundi.meta(text): the widget's own short value beside its title, until the frame reloads.
        if (o.onMetaText) { try { o.onMetaText(String(m.text == null ? '' : m.text).replace(/\s+/g, ' ').trim().slice(0, 80)); } catch (e) { /* host's problem */ } }
      } else if (m.t === 'fault') {
        // A handful is a diagnosis; a flood is a loop. Stop reporting after a few.
        if (v.faults++ < 5) api('/api/widgets/fault', { project: v.project, id: v.id, message: String(m.message || '').slice(0, 500), where: String(m.where || '').slice(0, 120) });
      } else if (m.t === 'call') {
        v.handleCall(m);
      }
    };

    v.handleCall = function (m) {
      // Something done inside a widget is the person being here; the page
      // cannot see pointer or keys that land in the frame.
      if (window.crundiNoteInput) { try { window.crundiNoteInput(); } catch (e) { /* not this page */ } }
      if (!v.rate()) return v.post({ t: 'result', seq: m.seq, ok: false, error: 'Too many requests; slow down.' });
      var a = m.args || {};
      if (m.op === 'toast') { cfg.toast(String(a.text || '').slice(0, 200), a.kind === 'error' ? 'error' : ''); return v.post({ t: 'result', seq: m.seq, ok: true, value: true }); }
      if (m.op === 'openLink') {
        var url = String(a.url || '');
        // http(s) only: a widget must not be able to open javascript: or data: in a real tab.
        if (!/^https?:\/\//i.test(url)) return v.post({ t: 'result', seq: m.seq, ok: false, error: 'Only http and https links can be opened' });
        window.open(url, '_blank', 'noopener,noreferrer');
        return v.post({ t: 'result', seq: m.seq, ok: true, value: true });
      }
      api('/api/widgets/call', { project: v.project, id: v.id, op: String(m.op || ''), args: a }).then(function (r) {
        if (r && r.ok) v.post({ t: 'result', seq: m.seq, ok: true, value: r });
        else v.post({ t: 'result', seq: m.seq, ok: false, error: (r && r.error) || 'Failed' });
      });
    };

    /** At most 40 calls in 10 s from one widget, the frame's and a native view's alike. */
    v.rate = function () {
      var now = Date.now();
      v.calls = v.calls.filter(function (t) { return now - t < 10000; });
      if (v.calls.length >= 40) return false;
      v.calls.push(now);
      return true;
    };

    // ─── A native widget (6b): CrundiNative's view in the same slot frame, fed from the same fetches and events ───
    v.native = null;      // the mount: { el, data, store, context, destroy }
    v.nroot = null;       // its div.wv-root, in v.root after the alert lines (in place of the frame)
    v.nativeContext = function () {
      var mobile = !!cfg.isMobile();
      // The renderer's frames: the chip's face is 'chip', its popover 'pop'; the rest by their own names.
      var f = v.frame === 'chipbar' ? 'chip' : v.frame === 'chip' ? 'pop' : v.frame;
      return { frame: f, platform: mobile ? 'mobile' : 'desktop', touch: mobile || ('ontouchstart' in window), muted: isMuted(v.project, v.id) };
    };
    v.dropNative = function () {
      if (!v.native) return;
      if (v.ro && v.nroot) { try { v.ro.unobserve(v.nroot); } catch (e) { /* gone */ } }
      try { v.native.destroy(); } catch (e) { /* gone */ }
      v.native = null; v.nroot = null;
    };
    v.mountNative = function (d, mine) {
      // No frame for a native view: a frame that ran a complex version of it before is unloaded.
      if (v.iframe.parentNode) v.iframe.remove();
      if (!o.chip && !d.view) {
        // The lint refused the view: its first problem, in the body; the frame stays (Claude's next save draws it).
        v.alert(alertNode('bad', 'This widget could not be drawn' + (d.error ? ': ' + String(d.error).replace(/\.$/, '') : '')));
        v.failed(true);
        return;
      }
      // A chip with no face: the labelled chip.
      if (o.chip && !(d.chipView && d.chipView.length)) { v.started = true; if (o.onSize) { try { o.onSize(0, 0); } catch (e) { /* host's problem */ } } return; }
      api('/api/widgets/data' + qs(v.project, v.id)).then(function (dd) {
        if (v.destroyed || mine !== v.seq) return;
        var all = (dd.ok && dd.data) || {}, vals = {}, errs = {}, revs = {};
        for (var k in all) {
          if (!Object.prototype.hasOwnProperty.call(all, k) || !all[k]) continue;
          vals[k] = all[k].value; revs[k] = all[k].rev;
          if (all[k].error) errs[k] = String(all[k].error);
        }
        try {
          v.native = window.CrundiNative.mount(v.root, {
            view: d.view, chipView: d.chipView || [], chip: !!o.chip, when: d.when || [], density: d.density, widget: v.pkey + '/' + v.id,
            data: vals, errors: errs, revs: revs, store: (dd.ok && dd.store) || {}, storeDefaults: d.storeDefaults || {}, state: d.state || {},
            context: v.nativeContext(),
            call: v.nativeCall, upload: v.nativeUpload, fileUrl: v.fileUrl, download: v.nativeDownload,
            openLink: openLink, toast: function (t) { cfg.toast(String(t == null ? '' : t).slice(0, 200)); },
            // Crundi's own voice when the server has it set up, else (false) the device's.
            speak: d.voice ? speakText : function () { return Promise.resolve(false); },
            // The page's fetch, for this server's own addresses only (it carries the sign-in).
            // A fresh sign-in on the renderer's asking (an image whose address ran out in a tab that slept). -> ok
            refreshAuth: function () { return cfg.refreshAuth ? Promise.resolve(cfg.refreshAuth()).then(function (ok) { return ok !== false; }, function () { return false; }) : Promise.resolve(false); },
            fetch: function (u, init) { return ownOrigin(u) ? cfg.apiFetch(u, init || {}) : Promise.reject(new Error('only this server\'s own files')); },
            onFault: function (e) { if (v.faults++ < 5) api('/api/widgets/fault', { project: v.project, id: v.id, message: String((e && e.message) || e || '').slice(0, 500), where: 'native' }); }
          });
        } catch (e) {
          v.alert(alertNode('bad', 'This widget could not be drawn' + (e && e.message ? ': ' + String(e.message).replace(/\.$/, '') : '')));
          v.failed(true);
          return;
        }
        v.nroot = v.native.el;
        v.started = true; v.ready = true;
        v.takeData(all);
        if (v.missed) { v.missed = false; v.sendData(); }
        v.applyHeight();
        v.measureNative();
        if (v.ro) v.ro.observe(v.nroot);
      });
    };
    /** Whether anything in a native view shows: words, or a picture, a mark or a bar, outside what it hid ([hidden]). */
    function shownContent(n) {
      for (var k = n.firstChild; k; k = k.nextSibling) {
        if (k.nodeType === 3) { if (String(k.nodeValue || '').trim()) return true; continue; }
        if (k.nodeType !== 1 || k.hidden) continue;
        if (/^(svg|img|canvas|video)$/i.test(k.nodeName) || /\bwv-(badge__dot|bar|ring|dot)\b/.test(k.getAttribute('class') || '') || shownContent(k)) return true;
      }
      return false;
    }
    /** A chip's face says its width (the chip is as wide as its face); nothing else is measured. A face with nothing
     *  in it says 0, and the host shows the labelled chip in its place (as Android's WidgetFaceChip). */
    v.measureNative = function () {
      if (!o.chip || !o.onSize || !v.nroot) return;
      var empty = !shownContent(v.nroot);
      if (empty) { if (v.saidW !== 0) { v.saidW = 0; try { o.onSize(0, 0); } catch (e) { /* host's problem */ } } return; }
      var r = v.nroot.getBoundingClientRect();
      // Hidden (a folded chip, or the labelled chip showing in its place): nothing to say until it shows. The face
      // given way to the label says its width once something is in it again, from its size at the last showing.
      if (r.width > 0) { v.saidW = Math.ceil(r.width); try { o.onSize(v.saidW, Math.ceil(r.height)); } catch (e) { /* host's problem */ } }
      else if (v.saidW === 0) { v.saidW = -1; try { o.onSize(16, 24); } catch (e) { /* host's problem */ } }
    };
    v.nativeCall = function (op, args) {
      if (window.crundiNoteInput) { try { window.crundiNoteInput(); } catch (e) { /* not this page */ } }
      if (!v.rate()) return Promise.resolve({ ok: false, error: 'Too many requests; slow down' });
      return api('/api/widgets/call', { project: v.project, id: v.id, op: String(op || ''), args: args || {} });
    };
    /** A capture or a picked file, kept with the widget (POST /api/widgets/upload, base64), its progress as it goes up
     *  (the request's own upload progress, so the row's bar moves with the bytes). meta.signal: an AbortSignal; its
     *  abort (the row's Remove) stops the request, answered { ok: false, cancelled: true }. -> { ok, file } */
    v.nativeUpload = function (file, meta) {
      meta = meta || {};
      if (!v.rate()) return Promise.resolve({ ok: false, error: 'Too many requests; slow down' });
      var sig = meta.signal || null;
      var stopped = function () { return !!(sig && sig.aborted); };
      var CANCELLED = { ok: false, error: 'removed', cancelled: true };
      var progress = function (p) { if (meta.onProgress) { try { meta.onProgress(p); } catch (e) { /* the renderer's */ } } };
      return new Promise(function (res) {
        var fr = new FileReader();
        fr.onload = function () { var s = String(fr.result || ''); res(s.slice(s.indexOf(',') + 1)); };
        fr.onerror = function () { res(null); };
        fr.readAsDataURL(file);
      }).then(function (b64) {
        if (stopped()) return CANCELLED;
        if (b64 === null) return { ok: false, error: 'the file could not be read' };
        var body = JSON.stringify({ project: v.project, id: v.id, name: String(meta.name || file.name || 'file'), mime: String(meta.mime || file.type || 'application/octet-stream'), data: b64 });
        var send = function (again) {
          return new Promise(function (res) {
            var x = new XMLHttpRequest();
            x.open('POST', '/api/widgets/upload');
            x.setRequestHeader('Content-Type', 'application/json');
            var hd = cfg.authHeaders() || {};
            for (var k in hd) if (Object.prototype.hasOwnProperty.call(hd, k) && hd[k]) x.setRequestHeader(k, String(hd[k]));
            if (x.upload) x.upload.onprogress = function (e) { if (e.lengthComputable && e.total) progress(Math.min(0.99, e.loaded / e.total)); };
            x.onload = function () {
              var j = null; try { j = JSON.parse(x.responseText); } catch (e) { j = null; }
              res({ status: x.status, j: j });
            };
            x.onerror = function () { res({ status: 0, j: null }); };
            x.onabort = function () { res({ status: -1, j: null }); };
            if (sig && sig.addEventListener) sig.addEventListener('abort', function () { try { x.abort(); } catch (e) { /* done already */ } }, { once: true });
            x.send(body);
          }).then(function (r) {
            if (r.status === -1 || stopped()) return { status: -1, j: null };
            // A sign-in that ran out: once more with a fresh one, as the page's own fetch does.
            if (r.status === 401 && !again && cfg.refreshAuth) return Promise.resolve(cfg.refreshAuth()).then(function () { return send(true); }, function () { return r; });
            return r;
          });
        };
        // No way to sign an XMLHttpRequest on this page: the page's fetch (its progress then comes at the end).
        if (typeof cfg.authHeaders !== 'function') return api('/api/widgets/upload', JSON.parse(body)).then(function (r) { if (r && r.ok) progress(1); return r; });
        return send(false).then(function (r) {
          if (r.status === -1) return CANCELLED;
          if (r.status === 0) return { ok: false, error: 'the server cannot be reached', unreachable: true };
          var j = r.j || { ok: false, error: 'the server did not keep it (' + r.status + ')' };
          if (j.ok) progress(1);
          return j;
        });
      });
    };
    /** A file the widget's data names (GET /api/widgets/file). A picture, a sound or a video fetches it by itself, so
     * the address carries the sign-in, as the media library's do. */
    v.fileUrl = function (ref, opt) {
      var u = '/api/widgets/file' + qs(v.project, v.id, '&path=' + encodeURIComponent(String(ref || '')) + (opt && opt.download ? '&download=1' : ''));
      return cfg.mediaUrl ? cfg.mediaUrl(u) : u;
    };
    /** A download: a file of this server's through the page's own downloader (its answer says when it failed, so the
     *  widget shows its alert line with Retry), a file made here (a table, a chart) saved here. Never another server's. */
    v.nativeDownload = function (what, name) {
      var nm = String(name || 'download');
      if (typeof what === 'string') {
        if (!ownOrigin(what)) return Promise.resolve({ ok: false, error: 'only a file of this widget or its project downloads here' });
        if (cfg.download) {
          // quiet: the widget says a failure in its own alert line with Retry, so the page does not say it as well.
          return Promise.resolve(cfg.download({ url: unsigned(what), name: nm, quiet: true })).then(function (r) {
            return r && r.ok === false ? { ok: false, error: String(r.error || 'it could not be fetched') } : { ok: true };
          }, function (e) { return { ok: false, error: (e && e.message) || 'it could not be fetched' }; });
        }
        saveLink(what, nm);
        return Promise.resolve({ ok: true });
      }
      var u = URL.createObjectURL(what);
      saveLink(u, nm);
      setTimeout(function () { URL.revokeObjectURL(u); }, 1000);
      return Promise.resolve({ ok: true });
    };

    if (window.ResizeObserver) {
      v.ro = new ResizeObserver(function () {
        clearTimeout(v.ctxTimer);
        v.ctxTimer = setTimeout(function () {
          if (v.native) { v.applyHeight(); v.measureNative(); return; }
          if (v.started) v.post({ t: 'context', context: v.context() });
          v.applyHeight();
        }, 150);
      });
      v.ro.observe(v.iframe);
    }

    v.destroy = function () {
      if (v.destroyed) return;
      v.destroyed = true;
      clearTimeout(v.ctxTimer);
      clearTimeout(v.startTimer);
      v.dropNative();
      try { if (v.ro) v.ro.disconnect(); } catch (e) { /* ignore */ }
      var i = views.indexOf(v); if (i >= 0) views.splice(i, 1);
      try { v.root.remove(); } catch (e) { /* ignore */ }
    };

    views.push(v);
    v.load();
    return v;
  }

  /** The approval line (docs/design-system.md, Approval): what the widget asks for, Approve and Not now. */
  function grantNode(v, g) {
    var list = el('ul', 'wf-alert__list');
    (g.items || []).forEach(function (it) {
      var li = el('li', 'wf-alert__item');
      var w = el('span', 'wf-alert__w'); w.textContent = String(it.what || ''); li.appendChild(w);
      if (it.detail) { var c = el('code', 'wf-alert__code'); c.textContent = it.detail; li.appendChild(c); }
      list.appendChild(li);
    });
    var box;
    var yes = sbtn('Approve', 'primary', function () {
      yes.disabled = true;
      api('/api/widgets/grant', { project: v.project, id: v.id, hash: g.hash }).then(function (r) {
        if (!r.ok) { cfg.toast(r.error || 'Could not approve', 'error'); if (r.stale) v.load(); else yes.disabled = false; return; }
        // The result in the line itself, not a toast (one would land on a popover's header): the widget loads again
        // with the approval at once, and the line goes with that.
        if (box && box.isConnected) {
          var t = box.querySelector('.wf-alert__t'); if (t) t.textContent = 'Approved';
          box.querySelectorAll('.wf-alert__list, .wf-alert__acts').forEach(function (n) { n.remove(); });
        }
      });
    }, 'shield');
    var no = sbtn('Not now', 'ghost', function () { if (box) box.remove(); });
    box = alertNode('warn', 'This widget is asking for more than it gets by default. It keeps doing these after the chat that built it is gone.', [yes, no], (g.items || []).length ? list : null);
    return box;
  }

  // One listener for every frame: match the message to its view by window.
  window.addEventListener('message', function (e) {
    var m = e.data;
    if (!m || m.crundi !== 1) return;
    for (var i = 0; i < views.length; i++) {
      if (views[i].iframe.contentWindow === e.source) { views[i].onMessage(m); return; }
    }
  });

  // Keep-alive: tells the server which widgets are on screen (so their data
  // sources run), and drops views whose element left the page without saying.
  // A request every 25 s, never a redraw: nothing on screen changes from it.
  setInterval(function () {
    for (var i = views.length - 1; i >= 0; i--) if (!views[i].root.isConnected) views[i].destroy();
    if (document.hidden || !cfg.apiFetch) return;
    var by = {};
    views.forEach(function (v) { (by[v.project] = by[v.project] || {})[v.id] = 1; });
    widgets.forEach(function (w) { if (w.state === 'open' && w.slot === 'chip') (by[project] = by[project] || {})[w.id] = 1; });
    Object.keys(by).forEach(function (p) { api('/api/widgets/watch', { project: p, ids: Object.keys(by[p]) }); });
  }, 25000);

  // ─── List and placement ───

  function byId(id) { for (var i = 0; i < widgets.length; i++) if (widgets[i].id === id) return widgets[i]; return null; }

  /** Where a widget shows right now, given which chats are on screen. */
  function placeOf(w) {
    if (w.state !== 'open') return 'none';
    if (w.slot === 'dock') {
      if (!w.chat) return 'cell';                                   // made from a terminal: no chat to dock to
      return cfg.liveChats().indexOf(w.chat) >= 0 ? 'dock' : 'none'; // its chat is gone: the Widgets tab only
    }
    if (w.slot === 'inline' || w.slot === 'tab') return 'none';
    return w.slot;                                                   // cell | chip
  }

  function refresh() {
    var mine = ++loadSeq, p = project;
    if (!cfg.apiFetch) { widgets = []; cellSig = ''; cfg.onChange(); return Promise.resolve(); }
    // No project selected still has something to show: the global widgets.
    return cfg.apiFetch('/api/widgets?project=' + encodeURIComponent(p), {}).then(function (res) {
      var D = window.CrundiDS;
      return D && D.answer ? D.answer(res, 'widgets') : res.json();
    }, function (e) { throw e && e.name !== 'TypeError' ? e : new Error('the server cannot be reached'); }).then(null, function (e) { return { ok: false, err: e }; }).then(function (d) {
      if (mine !== loadSeq) return;
      // A list that could not be read leaves the last one as it was; the Widgets tab says why when it has none.
      listErr = d.ok ? null : d.err || new Error(String(d.error || 'the server gave no reason'));
      if (d.ok) widgets = d.widgets || [];
      // Rebuilding the workbench moves every pane, which reloads every frame
      // in it and makes the whole page blink. That is only worth it when the
      // SET of panes changed. A widget docking, closing in a dock, being
      // retitled or edited by Claude touches only its own corner (onChrome).
      var sig = widgets.filter(function (w) { return placeOf(w) === 'cell'; }).map(function (w) { return w.id; }).join(',');
      if (sig !== cellSig) { cellSig = sig; cfg.onChange(); }
      else cfg.onChrome();
      renderChips();
      renderTabList();
      repaintPickers();
      syncInlines();
      if (pop && !pop.id) repaintPopList();
      else if (pop) { var pw = byId(pop.id); if (!pw || placeOf(pw) !== 'chip') closePop(); else pop.head.set(pw); }
    });
  }

  function userPatch(id, patch) {
    return api('/api/widgets/user', { project: project, id: id, patch: patch }).then(function (r) {
      if (!r.ok) cfg.toast(r.error || 'Could not update the widget', 'error');
      return r;
    });
  }

  // ─── Workbench cell ───

  /** The "…" rows of a widget's pane: its own (Move to…, Open in the Widgets tab, Keep), then the panel's. */
  function cellMoreRows(id) {
    var w = byId(id) || {};
    return [
      { icon: 'move', title: 'Move to…', act: 'widget-move', data: { wgid: id }, sub: true, keep: true },
      { icon: 'grid', title: 'Open in the Widgets tab', act: 'widget-open-tab', data: { wgid: id } },
      { icon: 'star', title: 'Keep', desc: 'Keep after the task', act: 'widget-keep', data: { wgid: id }, check: kept(w), keep: false },
    ].concat(isNative(w) ? [{ icon: 'volume-x', title: 'Mute sounds', act: 'widget-mute', data: { wgid: id }, check: isMuted(project, id), keep: false }] : []).concat([
      { sep: true },
      { icon: 'split-right', title: 'Split right', act: 'pane-split', data: { dir: 'row' } },
      { icon: 'split-down', title: 'Split down', act: 'pane-split', data: { dir: 'col' } },
      { icon: 'chevron-left', title: 'Move left', act: 'pane-move', data: { dir: '-1' } },
      { icon: 'chevron-right', title: 'Move right', act: 'pane-move', data: { dir: '1' } },
    ]);
  }

  function cellHeadHtml(id) {
    var w = byId(id) || { title: id };
    // The page's shared panel header (docs/build/redesign-2.md 3.6; the main page always sets it): icon, title, the
    // "Widget" kind, then Refresh, "…" (Move to…, Open in the Widgets tab, Keep, split, move), Pin, Full screen and
    // Close. The title keeps term-title and the approval badge its place after it, so refreshCellHead finds both.
    return window.crundiPanelHead({
      icon: 'grid',
      title: { html: '<span class="ds-ph__title term-title">' + esc(w.title || id || 'Widget') + '</span>'
        + (w.needsGrant ? '<span class="wf-badge wf-badge--warn" title="Waiting for your approval">approve</span>' : '')
        + '<span class="wf-head__meta" hidden></span>' },
      kind: 'Widget',
      buttons: [{ icon: 'refresh', label: 'Refresh', act: 'widget-reload', data: { wgid: id } }],
      more: cellMoreRows(id),
      pin: true, full: true,
      close: { act: 'widget-close', data: { wgid: id }, label: 'Close widget' },
    });
  }

  /** Bring a pane's header up to date without rebuilding it. */
  function refreshCellHead(cellEl, id) {
    var w = byId(id); if (!w) return;
    var t = cellEl.querySelector('.term-title');
    var title = w.title || id;
    if (t && t.textContent !== title) t.textContent = title;
    var badge = cellEl.querySelector('.term-head .wf-badge');
    if (w.needsGrant && !badge) {
      badge = el('span', 'wf-badge wf-badge--warn', 'approve'); badge.title = 'Waiting for your approval';
      if (t && t.parentNode) t.parentNode.insertBefore(badge, t.nextSibling);
    } else if (!w.needsGrant && badge) badge.remove();
    // The "…" rows say whether it is kept: written again only when that changed.
    var fold = cellEl.querySelector('.term-head .ds-ph__fold');
    var more = JSON.stringify(cellMoreRows(id));
    if (fold && fold.getAttribute('data-more') !== more) fold.setAttribute('data-more', more);
    paintCellMeta(cellEl);
  }
  /** The meta beside a pane's title: the widget's own words (crundi.meta), else its meta from the data. */
  function paintCellMeta(cellEl) {
    var body = cellEl.querySelector('.wf-cell');
    var m = cellEl.querySelector('.term-head .wf-head__meta');
    if (!m || !body) return;
    if (body._wgView && !body._wgView.destroyed) body._wfMetaText = metaFrom(byId(body._wgView.id), body._wgView.data);
    var s = body._wfMetaOwn || body._wfMetaText || '';
    if (m.textContent !== s) m.textContent = s;
    m.hidden = !s;
  }

  function mountCell(cellEl, id) {
    var body = cellEl.querySelector('.wf-cell');
    if (!body) return null;
    refreshCellHead(cellEl, id);
    if (body._wgView && !body._wgView.destroyed) return body._wgView;
    body.innerHTML = '';
    body._wfMetaOwn = ''; body._wfMetaText = '';
    body._wgView = createView(body, {
      project: project, id: id, frame: 'cell',
      onData: function (data) { body._wfMetaText = metaFrom(byId(id), data); paintCellMeta(cellEl); },
      onMetaText: function (s) { body._wfMetaOwn = s; paintCellMeta(cellEl); }
    });
    return body._wgView;
  }

  function reload(id) { views.forEach(function (v) { if (v.id === id && v.pkey === pkey(project)) v.load(); }); }

  // ─── Dock (inside a chat's body) ───
  // The widgets docked to a chat, each a card (wf-card--dock) in one column above the messages (at most 44% of the
  // body, then the column scrolls), or beside them in a chat 900 or wider. Header: title (a click folds the card to
  // its header), meta, "…" (Move to, Collapse or Expand, Open in the Widgets tab, Keep) and Close.

  function syncDock(termBody, chatId) {
    injectStyles();
    var want = widgets.filter(function (w) { return w.chat === chatId && placeOf(w) === 'dock'; });
    var dock = termBody.querySelector(':scope > .wf-dock');
    if (!want.length) {
      if (dock) { dock.querySelectorAll('.wf-card').forEach(function (n) { if (n._wgView) n._wgView.destroy(); }); dock.remove(); }
      termBody.classList.remove('wf-docked', 'wf-docked--side');
      if (termBody._wgRo) { termBody._wgRo.disconnect(); termBody._wgRo = null; }
      return;
    }
    if (!dock) {
      dock = el('div', 'ds wf-dock');
      termBody.insertBefore(dock, termBody.firstChild);
      termBody.classList.add('wf-docked');
      if (window.ResizeObserver) {
        // Wide chat: the dock sits beside the conversation. Narrow: above it.
        termBody._wgRo = new ResizeObserver(function () {
          var side = termBody.clientWidth >= 900 && !cfg.isMobile();
          if (side !== termBody.classList.contains('wf-docked--side')) {
            termBody.classList.toggle('wf-docked--side', side);
            dock.querySelectorAll(':scope > .wf-card').forEach(function (n) { n.classList.toggle('wf-card--side', side); });
            views.forEach(function (v) { if (termBody.contains(v.root)) v.applyHeight(); });
          }
        });
        termBody._wgRo.observe(termBody);
      }
    }
    var side = termBody.classList.contains('wf-docked--side');
    var have = {};
    dock.querySelectorAll(':scope > .wf-card').forEach(function (n) {
      var id = n.getAttribute('data-wid');
      if (!want.some(function (w) { return w.id === id; })) { if (n._wgView) n._wgView.destroy(); n.remove(); }
      else have[id] = n;
    });
    want.forEach(function (w) {
      var card = have[w.id];
      if (!card) {
        var id = w.id;
        card = el('section', 'wf-card wf-card--dock' + (side ? ' wf-card--side' : ''));
        card.setAttribute('data-wid', id);
        var toggle = function () {
          var c = !card.classList.contains('wf-collapsed');
          card.classList.toggle('wf-collapsed', c);
          hd.t.title = c ? 'Expand' : 'Collapse';
          hd.t.setAttribute('aria-expanded', c ? 'false' : 'true');
          userPatch(id, { collapsed: c });
        };
        var hd = headParts({ onTitle: toggle });
        hd.tools.appendChild(ib('more', 'More', function (b) {
          var cw = byId(id) || w;
          var folded = card.classList.contains('wf-collapsed');
          openRows(b, { title: cw.title, rows: [
            moveRow(id),
            { icon: folded ? 'chevron-down' : 'chevron-up', title: folded ? 'Expand' : 'Collapse', run: toggle },
            { icon: 'grid', title: 'Open in the Widgets tab', run: function () { openInTab(id); } },
            keepRow(cw),
          ].concat(muteRows(cw)) });
        }, true));
        hd.tools.appendChild(ib('x', 'Close widget', function () { userPatch(id, { closed: true }); }));
        var bodyEl = el('div', 'wf-body');
        card.appendChild(hd.el);
        card.appendChild(bodyEl);
        card._wfHead = hd;
        dock.appendChild(card);
        card._wgView = createView(bodyEl, {
          project: project, id: id, frame: 'dock', autoHeight: true,
          maxHeight: function () { return Math.max(120, Math.round(termBody.classList.contains('wf-docked--side') ? dock.clientHeight : termBody.clientHeight * 0.44) - 52); },
          onData: function (data) { hd.metaText = metaFrom(byId(id), data); hd.paintMeta(); },
          onMetaText: function (s) { hd.metaOwn = s; hd.paintMeta(); }
        });
      }
      card._wfHead.set(w);
      // Waiting for approval: first in the column (CSS order, so the frame is not moved and reloaded), scrolled to.
      // Approved, it goes back to its place, and the column follows it there: what was approved stays in sight.
      var wait = !!w.needsGrant;
      if (card.classList.contains('wf-card--wait') !== wait) {
        card.classList.toggle('wf-card--wait', wait);
        if (wait) dock.scrollTop = 0;
        else dock.scrollTop += card.getBoundingClientRect().top - dock.getBoundingClientRect().top - (parseFloat(getComputedStyle(dock).paddingTop) || 0);
      }
      var isCollapsed = !!w.collapsed;
      if (card.classList.contains('wf-collapsed') !== isCollapsed) card.classList.toggle('wf-collapsed', isCollapsed);
      card._wfHead.t.title = isCollapsed ? 'Expand' : 'Collapse';
      card._wfHead.t.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
      if (card._wgView) { card._wfHead.metaText = metaFrom(w, card._wgView.data); card._wfHead.paintMeta(); }
    });
    // Beside the messages, a card that is alone (or no longer) fills the column (or no longer): its height again.
    var lone = side ? want.filter(function (w) { return !w.collapsed; }).length + ':' + want.length : '';
    if (dock._wfLone !== lone) {
      dock._wfLone = lone;
      dock.querySelectorAll(':scope > .wf-card').forEach(function (n) { if (n._wgView) n._wgView.applyHeight(); });
    }
  }

  // ─── Inline (in the chat transcript) ───
  // A card in the transcript, up to 460: header icon, title, meta, "…" (Move to, Open in the Widgets tab), then Open
  // as a pane. No close: it is part of the transcript. opts.chat: the chat it is in, so its pane opens beside it.

  // Opened as a pane, the card is its header only: "In a pane" and Go to pane in place of Open as a pane. Its frame
  // is removed, so the widget never runs twice; when the pane closes, the card draws the widget again.
  var inlines = [];          // the inline cards on screen: { card, sync }

  function inlineNode(alias, id, opts) {
    injectStyles();
    var where = alias || project;
    var card = el('section', 'ds wf-card wf-card--inline');
    card.setAttribute('data-wid', id);
    // What the doc says of it: an inline card may show a widget of another project than the page's.
    var cur = byId(id);
    var view = null, placeholder = null;
    var hd = headParts({});
    // Until the list says its title: "Widget", never the raw id.
    hd.set(cur || { id: id, title: 'Widget' });
    hd.tools.appendChild(ib('more', 'More', function (b) {
      openRows(b, { title: (cur || {}).title || id, rows: [
        moveRow(id),
        { icon: 'grid', title: 'Open in the Widgets tab', run: function () { openInTab(id); } },
      ].concat(muteRows(cur || byId(id), where)) });
    }, true));
    var openBtn = ib('maximize', 'Open as a pane', function (b) {
      b.disabled = true;
      userPatch(id, { slot: 'cell', closed: false }).then(function (r) {
        b.disabled = false;
        if (!r || !r.ok) return;
        // A pane now: the card is its placeholder at once (the widget never runs twice), not when the list comes back.
        var lw = byId(id);
        if (lw && pkey(where) === pkey(project)) { lw.slot = 'cell'; lw.state = 'open'; syncInlines(); }
        // The workbench puts it beside this chat; the compact page opens the workbench at it (O8).
        if (cfg.openPane) cfg.openPane(id, opts && opts.chat); else openInTab(id);
      });
    });
    var goBtn = ib('split-right', 'Go to pane', function () {
      if (cfg.goToPane) cfg.goToPane(id); else if (cfg.openPane) cfg.openPane(id, opts && opts.chat); else openInTab(id);
    });
    goBtn.hidden = true;
    hd.tools.appendChild(openBtn); hd.tools.appendChild(goBtn);
    var body = el('div', 'wf-body');
    card.appendChild(hd.el); card.appendChild(body);
    // In a pane: the page's own list says so (the widget of this page's project, open, placed as a pane).
    function inPane() {
      if (pkey(where) !== pkey(project)) return false;
      var w = byId(id);
      return !!w && w.state === 'open' && w.slot === 'cell';
    }
    function sync() {
      var w = byId(id);
      if (w && pkey(where) === pkey(project)) { cur = Object.assign({}, cur || {}, w); hd.set(cur); }
      var pane = inPane();
      if (pane === placeholder) return;
      placeholder = pane;
      openBtn.hidden = pane; goBtn.hidden = !pane;
      card.classList.toggle('wf-collapsed', pane);
      if (pane) {
        if (view) { view.destroy(); view = null; }
        body.innerHTML = '';
        hd.metaOwn = 'In a pane'; hd.paintMeta();
        return;
      }
      hd.metaOwn = ''; hd.metaText = ''; hd.paintMeta();
      view = createView(body, {
        project: where, id: id, frame: 'inline', autoHeight: true, maxHeight: function () { return inlineMax(card); },
        onMeta: function (m) { cur = Object.assign({}, byId(id) || {}, m); hd.set(cur); },
        onData: function (data) { hd.metaText = metaFrom(cur || byId(id), data); hd.paintMeta(); },
        onMetaText: function (t) { hd.metaOwn = t; hd.paintMeta(); }
      });
    }
    sync();
    inlines.push({ card: card, sync: sync, fit: function () { if (view) view.applyHeight(); } });
    if (inlines.length > 200) inlines = inlines.slice(-200);
    return card;
  }
  /** An inline card's body: as tall as its content, up to 460 and never taller than the transcript shows with its
   *  header (the log's 16 above and below, the card's margins and 40 header, a little of the talk around it), so its
   *  last rows are always reachable by its own scroll. Never under 120. The harness (widget-doc.js) has the same rule. */
  function inlineMax(card) {
    var log = card.closest('.cc-log');
    var h = log ? log.clientHeight : 0;
    if (log) watchLog(log);
    return h ? Math.max(120, Math.min(460, h - 104)) : 460;
  }
  // The transcripts holding inline cards: when one changes height (the window, the panel's size, the composer), its
  // cards fit again. Only on a change, never on a clock; each card writes its cap only when it differs.
  var logRO = null, logFitTimer = 0;
  function watchLog(log) {
    if (log._wfWatched || !window.ResizeObserver) return;
    log._wfWatched = true;
    if (!logRO) {
      logRO = new ResizeObserver(function (es) {
        // A transcript that went (its chat closed) is let go.
        es.forEach(function (e) { if (!e.target.isConnected) { logRO.unobserve(e.target); e.target._wfWatched = false; } });
        clearTimeout(logFitTimer);
        logFitTimer = setTimeout(function () { inlines.forEach(function (x) { if (x.card.isConnected && x.fit) x.fit(); }); }, 120);
      });
    }
    logRO.observe(log);
  }
  /** After the list changed: each inline card on screen draws its widget, or its placeholder while it is a pane. */
  function syncInlines() {
    inlines = inlines.filter(function (x) { return x.card.isConnected || !x.card._wfSeen; });
    inlines.forEach(function (x) { if (x.card.isConnected) { x.card._wfSeen = true; x.sync(); } });
  }

  /** The screenshots from Claude's last check of a widget, for the transcript and the Widgets tab's Checks. onDone(count).
   * A picture each (wf-shot, src/design-system/widgets.css), its frame and state under it; pressed, it opens large in the
   * shared media viewer (CrundiMedia.view: zoom, previous and next through the check's pictures). */
  function shotsNode(alias, id, onDone) {
    var row = el('div', 'wf-shots');
    api('/api/widgets/renders' + qs(alias || project, id)).then(function (d) {
      var shots = d.ok && d.renders && d.renders.shots || [];
      if (onDone) { try { onDone(shots.length); } catch (e) { /* host's problem */ } }
      if (!shots.length) { row.remove(); return; }
      var imgs = [];
      shots.forEach(function (s, i) {
        var name = s.frame + '--' + s.state;
        var words = s.frame + (s.state !== 'live' ? ' · ' + s.state : '');
        var fig = el('button', 'wf-shot');
        fig.type = 'button';
        fig.title = 'Open ' + words + ' large';
        fig.setAttribute('aria-label', 'Render: ' + words + ', open it large');
        var img = document.createElement('img');
        img.className = 'wf-shot__i';
        img.alt = 'Render: ' + s.frame;
        img.loading = 'lazy';
        img.draggable = false;
        img._wfName = words;
        img._wfFile = name + '.png';
        imgs.push(img);
        cfg.apiFetch('/api/widgets/render-image' + qs(alias || project, id, '&name=' + encodeURIComponent(name) + '&t=' + (d.renders.at || 0)))
          .then(function (r) { return r.ok ? r.blob() : null; })
          .then(function (b) { if (b) img.src = URL.createObjectURL(b); })
          .catch(function () {});
        fig.addEventListener('click', function () {
          if (!img.src) return;
          var M = window.CrundiMedia;
          if (!M || !M.view) { cfg.toast(NO_VIEWER, 'error'); return; }
          var shown = imgs.filter(function (x) { return !!x.src; });
          M.view(shown.map(function (x) { return { kind: 'image', name: x._wfName, url: x.src, save: function () { var a = document.createElement('a'); a.href = x.src; a.download = x._wfFile; document.body.appendChild(a); a.click(); a.remove(); } }; }), Math.max(0, shown.indexOf(img)));
        });
        fig.appendChild(img);
        var cap = el('span', 'wf-shot__t');
        cap.textContent = words;
        fig.appendChild(cap);
        row.appendChild(fig);
      });
    });
    return row;
  }

  // ─── Media shown in a chat (show_image / show_video / show_audio / show_file) ───
  //
  // Three rules shape this.
  //
  // The box comes first. Every item arrives with its size, so its place is
  // laid out at the right dimensions before a byte of it has loaded. A picture
  // that turned up late used to push the rest of the conversation down, after
  // the chat had already scrolled to where you were reading.
  //
  // Nothing loads until it is near the screen, and it is let go again when it
  // is far from it. A long transcript can hold hundreds of megabytes of
  // pictures and video; holding all of that for a conversation you are reading
  // the end of is how a phone tab gets killed.
  //
  // `items` are built by the HOST from validated names. Nothing here is taken
  // from a tool's output as markup: captions and file names are set as text.

  var mediaRoots = [];   // one pair of observers per scrolling container

  function scrollRootOf(node) {
    for (var n = node.parentElement; n && n !== document.body; n = n.parentElement) {
      var oy = getComputedStyle(n).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && n.scrollHeight > n.clientHeight + 4) return n;
    }
    return null;   // the page itself
  }

  /** Watch a box: load() when it nears the screen, unload() when it is far off. */
  function watchMedia(box, load, unload) {
    if (!window.IntersectionObserver) { load(); return; }
    box._wgLoad = load; box._wgUnload = unload; box._wgLoaded = false;
    // The scroller only exists once the node is in the page.
    var attach = function () {
      if (!box.isConnected) { if ((box._wgTries = (box._wgTries || 0) + 1) < 40) setTimeout(attach, 150); return; }
      var root = scrollRootOf(box), entry = null;
      for (var i = 0; i < mediaRoots.length; i++) if (mediaRoots[i].root === root) entry = mediaRoots[i];
      if (!entry) {
        var onNear = function (list) { list.forEach(function (e) { var t = e.target; if (e.isIntersecting && !t._wgLoaded) { t._wgLoaded = true; t._wgLoad(); } }); };
        var onFar = function (list) { list.forEach(function (e) { var t = e.target; if (!e.isIntersecting && t._wgLoaded) { t._wgLoaded = false; t._wgUnload(); } }); };
        entry = {
          root: root,
          // About a screen ahead in either direction...
          near: new IntersectionObserver(onNear, { root: root, rootMargin: '900px 0px 900px 0px' }),
          // ...and let go well past that, so scrolling back a little is free.
          far: new IntersectionObserver(onFar, { root: root, rootMargin: '4500px 0px 4500px 0px' })
        };
        mediaRoots.push(entry);
      }
      entry.near.observe(box); entry.far.observe(box);
    };
    attach();
  }

  function fmtDuration(sec) {
    var s = Math.max(0, Math.round(Number(sec) || 0)), m = Math.floor(s / 60);
    return m + ':' + ('0' + (s % 60)).slice(-2);
  }
  function fmtBytes(n) {
    var v = Number(n) || 0, u = ['B', 'KB', 'MB', 'GB'], i = 0;
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    return (i ? v.toFixed(v < 10 ? 1 : 0) : String(v)) + ' ' + u[i];
  }
  var NO_VIEWER = 'The picture viewer could not be loaded. Check the connection.';
  /** The pictures shown with [from] (the same chat), in order: what the viewer moves through. */
  function galleryOf(from) {
    if (!from || !from.closest) return [];
    var root = from.closest('.cc-root') || from.closest('.wg-media') || from.parentNode;
    if (!root) return [];
    return Array.prototype.filter.call(root.querySelectorAll('.wg-mbox img'), function (i) { return !!i._wgIt; });
  }
  /**
   * A picture of a chat, opened large in the shared viewer (CrundiMedia.view: zoom, move, Download), among the pictures
   * shown with it, in order. One that is not loaded where it sits (far up the chat) comes from its own address. The
   * loaded ones get an address of their own here, let go when the viewer closes: the chat may scroll on meanwhile.
   */
  function openPicture(img) {
    var M = window.CrundiMedia, list = galleryOf(img), made = [];
    if (!M || !M.view) { cfg.toast(NO_VIEWER, 'error'); return; }
    if (list.indexOf(img) < 0) list = [img];
    M.view(list.map(function (p) {
      var it = p._wgIt || {}, url = '';
      if (p._wgBlob) { url = URL.createObjectURL(p._wgBlob); made.push(url); } else url = cfg.mediaUrl(it.url);
      var one = { kind: 'image', name: it.filename || p.alt || 'Image', size: it.size, url: url };
      if (cfg.download) one.save = function () { savePicture(it); };
      return one;
    }), list.indexOf(img), { from: img, onClose: function () { made.forEach(function (u) { URL.revokeObjectURL(u); }); } });
  }
  function savePicture(it) {
    Promise.resolve(cfg.download({ url: it.url, name: it.filename || 'image', size: it.size })).then(function (r) {
      if (r && r.ok === false && !r.cancelled) cfg.toast(r.error || 'Could not download it', 'error');
    }, function () { cfg.toast('Could not download it', 'error'); });
  }

  /** The box an image or video sits in: the right shape from the first frame. */
  function sizedBox(it, single, cls) {
    var w = Number(it.w) || 0, h = Number(it.h) || 0;
    var box = el('div', 'wg-mbox ' + cls);
    if (w > 0 && h > 0) {
      box.style.aspectRatio = w + ' / ' + h;
      if (single) box.style.width = Math.round(Math.min(w, 420 * w / h, 640)) + 'px';   // never taller than 420
      else box.style.width = Math.round(220 * w / h) + 'px';                            // a row 220 tall
    } else {
      // Size unknown (stored by an older version, or nothing could measure it).
      box.style.aspectRatio = '16 / 9';
      box.style.width = single ? '420px' : '391px';
    }
    return box;
  }

  function imageItem(it, single) {
    var box = sizedBox(it, single, 'wg-mimg');
    var img = document.createElement('img');
    img.alt = it.caption || it.filename || 'Image';
    img.decoding = 'async';
    // What it is, so the viewer can show it even while it is scrolled out of reach (not loaded).
    if (it.url) img._wgIt = it;
    box.appendChild(img);
    var objUrl = '';
    watchMedia(box, function () {
      box.classList.add('loading');
      cfg.apiFetch(it.url)
        .then(function (r) { return r.ok ? r.blob() : null; })
        .then(function (b) {
          box.classList.remove('loading');
          if (!b) { box.classList.add('gone'); box.textContent = 'This image is no longer stored.'; return; }
          if (!box._wgLoaded) return;                 // scrolled far away while it was coming
          img._wgBlob = b; objUrl = URL.createObjectURL(b); img.src = objUrl; box.classList.add('ready');
        })
        .catch(function () { /* a network blip: it retries the next time it nears the screen */ box.classList.remove('loading'); box._wgLoaded = false; });
    }, function () {
      box.classList.remove('ready'); box.classList.remove('loading');
      img.removeAttribute('src'); img._wgBlob = null;
      if (objUrl) { URL.revokeObjectURL(objUrl); objUrl = ''; }
    });
    // A gallery (the owner, 11 Nov): the chat's other pictures are a swipe or an arrow away.
    img.addEventListener('click', function () { if (img._wgBlob) openPicture(img); });
    return box;
  }

  /**
   * A video streams from the server (so it can seek), which needs a URL the
   * element can fetch by itself. The controls are ours, so the player looks
   * like the rest of the app in every browser. A sound is soundItem, below.
   */
  function playerItem(it, single) {
    var box = sizedBox(it, single, 'wg-mvid');
    box.classList.add('wg-pl', 'paused');
    var m = document.createElement('video');
    m.preload = 'none';                 // nothing is fetched until play is pressed
    m.playsInline = true; m.setAttribute('playsinline', '');
    box.appendChild(m);

    var btn = function (cls, title, icon) { var b = el('button', cls, icn(icon)); b.type = 'button'; b.title = title; b.setAttribute('aria-label', title); return b; };
    var bar = el('div', 'wg-pl-bar');
    var bPlay = btn('ds-ib play', 'Play', 'play');
    var seek = el('div', 'wg-pl-seek'); seek.tabIndex = 0; seek.setAttribute('role', 'slider'); seek.setAttribute('aria-label', 'Position');
    var buf = el('div', 'wg-pl-buf'), fill = el('div', 'wg-pl-fill'), knob = el('div', 'wg-pl-knob');
    var track = el('div', 'wg-pl-track'); track.appendChild(buf); track.appendChild(fill); track.appendChild(knob); seek.appendChild(track);
    var time = el('span', 'wg-pl-time');
    var bMute = btn('ds-ib mute', 'Mute', 'volume-2');
    bar.appendChild(bPlay); bar.appendChild(time); bar.appendChild(seek); bar.appendChild(bMute);
    var bFull = null, big = null, bFit = null, bTurn = null;
    // How the picture fills a full screen: only shown there, and only on touch screens.
    bFit = el('button', 'ds-btn ds-btn--sm ds-btn--ghost wg-pl-fit'); bFit.type = 'button'; bFit.title = 'How the video fills the screen'; bFit.textContent = 'Fit'; bar.appendChild(bFit);
    // Turn the whole screen between upright and sideways, whichever way the
    // phone is held. Full screen on a touch screen only, and only where the
    // browser lets a page do it (Android; not iPhone).
    if (window.screen && screen.orientation && screen.orientation.lock) { bTurn = btn('ds-ib turn', 'Rotate the screen', 'rotate-ccw'); bar.appendChild(bTurn); }
    bFull = btn('ds-ib full', 'Full screen', 'maximize'); bar.appendChild(bFull);
    big = btn('wg-pl-big', 'Play', 'play'); box.appendChild(big);
    box.appendChild(bar);

    var total = function () { return (isFinite(m.duration) && m.duration > 0) ? m.duration : (Number(it.duration) || 0); };
    var dragging = false, dragAt = 0;
    var paint = function () {
      var d = total(), t = dragging ? dragAt : (m.currentTime || 0), p = d ? Math.max(0, Math.min(1, t / d)) : 0;
      fill.style.width = (p * 100) + '%'; knob.style.left = (p * 100) + '%';
      var b = 0; try { if (d && m.buffered.length) b = m.buffered.end(m.buffered.length - 1) / d; } catch (e) { /* nothing buffered */ }
      buf.style.width = (Math.min(1, b) * 100) + '%';
      time.textContent = fmtDuration(t) + (d ? ' / ' + fmtDuration(d) : '');
      seek.setAttribute('aria-valuenow', String(Math.round(p * 100)));
    };
    var state = function () {
      var off = m.paused || m.ended;
      box.classList.toggle('paused', off);
      bPlay.innerHTML = icn(off ? 'play' : 'pause'); bPlay.title = off ? 'Play' : 'Pause'; bPlay.setAttribute('aria-label', bPlay.title);
      bMute.innerHTML = icn(m.muted || m.volume === 0 ? 'volume-x' : 'volume-2'); bMute.title = m.muted ? 'Unmute' : 'Mute'; bMute.setAttribute('aria-label', bMute.title);
      if (off) box.classList.remove('idle');
    };
    var toggle = function () {
      if (!box.isConnected) return;
      // The file itself is asked for only now, on the first press.
      if (!m.getAttribute('src')) setSrc(false);
      if (m.paused || m.ended) { if (m.readyState < 3) box.classList.add('busy'); var pr = m.play(); if (pr && pr.catch) pr.catch(function () { /* the error handler below deals with it */ }); }
      else m.pause();
    };
    bPlay.addEventListener('click', toggle);
    big.addEventListener('click', toggle);
    bMute.addEventListener('click', function () { m.muted = !m.muted; });
    ['play', 'pause', 'ended', 'volumechange', 'emptied'].forEach(function (n) { m.addEventListener(n, state); });
    ['timeupdate', 'durationchange', 'progress', 'seeked', 'loadedmetadata', 'emptied'].forEach(function (n) { m.addEventListener(n, paint); });
    m.addEventListener('waiting', function () { box.classList.add('busy'); });
    m.addEventListener('seeking', function () { if (m.readyState < 3 && !m.paused) box.classList.add('busy'); });
    ['playing', 'pause', 'canplay', 'seeked', 'emptied', 'error'].forEach(function (n) { m.addEventListener(n, function () { box.classList.remove('busy'); }); });

    // Seeking: press or drag anywhere on the track; arrows from the keyboard.
    var at = function (e) { var r = track.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / (r.width || 1))) * total(); };
    var go = function (t) { if (!m.getAttribute('src')) setSrc(false); try { m.currentTime = Math.max(0, Math.min(total() || t, t)); } catch (e) { /* not seekable yet */ } paint(); };
    seek.addEventListener('pointerdown', function (e) {
      if (e.button || !total()) return;
      e.preventDefault(); dragging = true; dragAt = at(e); box.classList.add('seeking');
      try { seek.setPointerCapture(e.pointerId); } catch (err) { /* already gone */ }
      paint();
    });
    seek.addEventListener('pointermove', function (e) { if (dragging) { dragAt = at(e); paint(); } });
    var drop = function (e) { if (!dragging) return; dragging = false; box.classList.remove('seeking'); if (e.type === 'pointerup') go(dragAt); else paint(); };
    seek.addEventListener('pointerup', drop); seek.addEventListener('pointercancel', drop);
    seek.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') { e.preventDefault(); go((m.currentTime || 0) + 5); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); go((m.currentTime || 0) - 5); }
      else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(); }
    });

    // A press on the picture plays or pauses. While playing, the bar steps
    // back after a moment and returns when the pointer moves or a finger lands.
    var idleT = 0;
    var wake = function () { box.classList.remove('idle'); clearTimeout(idleT); idleT = setTimeout(function () { if (!m.paused && !dragging) box.classList.add('idle'); }, 2600); };
    m.addEventListener('click', function () {
      // A finger on a hidden bar brings it back first, rather than pausing.
      if (box.classList.contains('idle')) { wake(); return; }
      toggle();
    });
    m.addEventListener('dblclick', function () { fullscreen(); });
    box.addEventListener('pointermove', wake); box.addEventListener('pointerdown', wake);
    m.addEventListener('play', wake);
    var fullscreen = function () {
      var d = document, on = d.fullscreenElement || d.webkitFullscreenElement;
      if (on) { leaveFull(); return; }
      var req = box.requestFullscreen || box.webkitRequestFullscreen;
      if (req) { var p = req.call(box); if (p && p.catch) p.catch(function () { /* refused */ }); }
      else if (m.webkitEnterFullscreen) m.webkitEnterFullscreen();     // iPhone: only the video itself can
    };
    bFull.addEventListener('click', fullscreen);
    // Out of full screen. A screen we turned sideways is turned upright
    // first: leaving while it is still sideways makes the page lay itself
    // out for a wide screen for a moment, and the browser reports the turn
    // as failed.
    var turned = false;
    var leaveFull = function () {
      var d = document, out = function () { if (d.fullscreenElement || d.webkitFullscreenElement) { try { (d.exitFullscreen || d.webkitExitFullscreen).call(d); } catch (e) { /* already out */ } } };
      if (!turned) { out(); return; }
      turned = false;
      var done = false, once = function () { if (!done) { done = true; out(); } };
      try { var p = screen.orientation.lock('portrait'); if (p && p.then) p.then(once, once); else once(); } catch (e) { once(); }
      setTimeout(once, 700);      // never stuck in full screen if the browser does not answer
    };
    box._wgLeaveFull = leaveFull;

    // Full screen only. The bar sits just under the picture when the screen
    // is taller than the video (a wide video on an upright phone), and never
    // lower than the bottom edge: when the picture reaches it, the bar lies
    // over the picture as it does inline.
    var FITS = [['contain', 'Fit'], ['cover', 'Fill'], ['fill', 'Stretch']], fitAt = 0;
    var isFull = function () { var f = document.fullscreenElement || document.webkitFullscreenElement; return f === box; };
    var place = function () {
      if (!isFull()) { bar.style.bottom = ''; m.style.objectFit = ''; box.classList.remove('under'); return; }
      m.style.objectFit = FITS[fitAt][0];
      var bw = box.clientWidth, bh = box.clientHeight, vw = m.videoWidth || Number(it.w) || 16, vh = m.videoHeight || Number(it.h) || 9;
      var picH = fitAt === 0 ? Math.min(bh, bw * vh / vw) : bh;
      var gap = (bh - picH) / 2, barH = bar.offsetHeight || 60;
      // Room under the picture for the whole bar: put it there. Otherwise the bottom edge.
      var touch = !!(window.matchMedia && window.matchMedia('(hover: none)').matches);   // a phone or tablet; a desktop keeps the bar at the bottom
      var under = touch && gap >= barH;
      bar.style.bottom = under ? Math.round(gap - barH) + 'px' : '0px';
      box.classList.toggle('under', under);
    };
    if (bTurn) bTurn.addEventListener('click', function () {
      var sideways = String(screen.orientation.type || '').indexOf('landscape') === 0;
      var p = null;
      // Only a refusal while still in full screen is worth a message: a turn
      // cut short by leaving full screen is not a failure.
      var failed = function (e) { if (isFull() && !(e && e.name === 'AbortError')) cfg.toast('This browser will not rotate the screen', 'error'); };
      turned = !sideways;
      try { p = screen.orientation.lock(sideways ? 'portrait' : 'landscape'); } catch (e) { turned = false; failed(e); }
      if (p && p.catch) p.catch(failed);
    });
    // Leaving full screen hands the screen back to however the phone is held.
    var letGo = function () { if (!isFull() && bTurn) { turned = false; try { screen.orientation.unlock(); } catch (e) { /* nothing was held */ } } };
    document.addEventListener('fullscreenchange', letGo); document.addEventListener('webkitfullscreenchange', letGo);
    bFit.addEventListener('click', function () { fitAt = (fitAt + 1) % FITS.length; bFit.textContent = FITS[fitAt][1]; place(); });
    document.addEventListener('fullscreenchange', place); document.addEventListener('webkitfullscreenchange', place);
    window.addEventListener('resize', function () { if (isFull()) place(); });
    m.addEventListener('loadedmetadata', place);

    var retried = false;
    function setSrc(keepTime) {
      var was = keepTime ? m.currentTime : 0;
      m.src = cfg.mediaUrl(it.url);
      if (was > 0) { var once = function () { m.removeEventListener('loadedmetadata', once); try { m.currentTime = was; } catch (e) { /* not seekable yet */ } }; m.addEventListener('loadedmetadata', once); m.load(); }
    }
    // Near the screen: only the still picture a video shows before it plays.
    // Nothing of the video is fetched until play is pressed.
    watchMedia(box, function () { retried = false; if (it.posterUrl) m.poster = cfg.mediaUrl(it.posterUrl); }, function () {
      // Something still playing is being listened to: it stays, however far the page has scrolled.
      // So does a video in full screen: there it has left the chat's scrolling
      // area, which looks exactly like being scrolled far away.
      var fs = document.fullscreenElement || document.webkitFullscreenElement;
      if ((!m.paused && !m.ended) || fs === box) { box._wgLoaded = true; return; }
      m.removeAttribute('src'); m.removeAttribute('poster');
      try { m.load(); } catch (e) { /* releases the buffer */ }
      state(); paint();
    });
    // The URL carries a sign-in token that lasts minutes. A video paused for a
    // while fails on its next request: fetch a fresh one, once, where it was.
    m.addEventListener('error', function () {
      if (!box._wgLoaded || retried || !m.getAttribute('src')) return;
      retried = true;
      (cfg.refreshAuth ? cfg.refreshAuth() : Promise.resolve()).then(function () { if (box._wgLoaded) setSrc(true); });
    });
    m.addEventListener('playing', function () { retried = false; });
    state(); paint();
    return box;
  }

  // ─── A sound (show_audio, a recording, a voice-over) ───
  //
  // The same card as the Android app's (ui/chats/AudioCard.kt), drawn as a music site draws a track: a round play
  // button, the name, a waveform that fills as it plays and seeks where it is pressed or dragged, and the times. Its
  // look is chat-log.css (cc-snd).
  //
  // Nothing of it is fetched for playing until it is played. The waveform is a made-up shape, the same every time for
  // the same name, until the real one is worked out: at once for a small file that is on screen, once it is played for a
  // larger one. A file that cannot be decoded keeps the made-up shape.
  //
  // At rest nothing runs: frames are asked for only while it plays, on screen, on a page that is shown.

  var SND_BARS = 120;                       // how many bars a waveform has; the drawn bars are taken from these
  var SND_SLOT = 3.5, SND_BAR = 0.62;       // a drawn bar's room in pixels, and how much of it the bar fills
  var SND_AT_ONCE = 8 * 1024 * 1024;        // decoded as soon as it is seen
  var SND_LARGEST = 64 * 1024 * 1024;       // never fetched whole for its shape (the server takes sounds up to 60 MB)
  var SND_LONGEST = 40 * 60;                // seconds: a browser decodes the whole file into memory
  var SND_SPAN = 600;                       // the shape is of the first ten minutes
  var SND_STEP = 5;                         // seconds an arrow key moves

  /**
   * The made-up shape: bar for bar the one Android draws for the same name (pseudoWaveform), so a sound looks the same
   * on every screen. That one is Java's String.hashCode and java.util.Random, so those are written out here.
   */
  function standInWave(seed) {
    var B = window.BigInt, h = 0, i;
    for (i = 0; i < seed.length; i++) h = (Math.imul(h, 31) + seed.charCodeAt(i)) | 0;
    var MASK = (B(1) << B(48)) - B(1), MUL = B(25214903917), st = ((B(h) * B(2654435761)) ^ MUL) & MASK;
    var next = function () { st = (st * MUL + B(11)) & MASK; return Number(st >> B(24)) / 16777216; };
    var out = [], v = 0.5;
    for (i = 0; i < SND_BARS; i++) {
      // A walk, smoothed, with the quiet start and end a track has.
      v = Math.max(0.15, Math.min(1, v * 0.6 + next() * 0.4 + (next() - 0.5) * 0.25));
      out.push(v * Math.min(1, i / 6 + 0.35, (SND_BARS - 1 - i) / 6 + 0.35));
    }
    return out;
  }

  var sndWaves = new Map();   // address -> its shape, or null when it cannot be decoded; the newest 64
  var sndTurn = Promise.resolve();   // one file is decoded at a time
  function keepWave(url, wave) {
    sndWaves.delete(url); sndWaves.set(url, wave);
    if (sndWaves.size > 64) sndWaves.delete(sndWaves.keys().next().value);
    return wave;
  }
  /** The loudest sample of each of the 120 slices of [buf], the loudest of all 1; null when it is silent. In small
   * steps, so a long file never holds the page up. */
  function wavePeaks(buf) {
    var end = Math.min(buf.length, Math.floor(SND_SPAN * buf.sampleRate)), ch = [], out = [], c, i = 0, top = 0;
    for (c = 0; c < Math.min(2, buf.numberOfChannels); c++) ch.push(buf.getChannelData(c));
    return new Promise(function (done) {
      var step = function () {
        var t0 = performance.now();
        while (i < SND_BARS) {
          var a = Math.floor(i * end / SND_BARS), b = Math.max(a + 1, Math.floor((i + 1) * end / SND_BARS)), peak = 0;
          for (c = 0; c < ch.length; c++) for (var k = a, d = ch[c]; k < b && k < end; k++) { var s = d[k] < 0 ? -d[k] : d[k]; if (s > peak) peak = s; }
          out.push(peak); if (peak > top) top = peak;
          i++;
          if (performance.now() - t0 > 6 && i < SND_BARS) { setTimeout(step, 0); return; }
        }
        done(top > 0.001 ? out.map(function (v) { return v / top; }) : null);
      };
      step();
    });
  }
  /** The shape of the sound at [url], or null when there is none to be had. Rejects when the server did not give it this time. */
  function realWave(url, seconds) {
    var AC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!AC) return Promise.resolve(keepWave(url, null));
    return cfg.apiFetch(url).then(function (r) {
      if (!r.ok && r.status !== 404) throw new Error('not now: ' + r.status);   // a server restarting, a sign-in renewed: another time
      if (!r.ok || Number(r.headers.get('content-length')) > SND_LARGEST) { try { if (r.body) r.body.cancel(); } catch (e) { /* nothing to stop */ } return null; }
      return r.arrayBuffer();
    }).then(function (bytes) {
      if (!bytes) return keepWave(url, null);
      // The rate it is decoded at only sets how much memory it takes: the shape is the same.
      return new Promise(function (yes, no) {
        var p = new AC(1, 1, seconds > SND_SPAN ? 8000 : 22050).decodeAudioData(bytes, yes, no);
        if (p && p.then) p.then(yes, no);
      }).then(wavePeaks).then(function (w) { return keepWave(url, w); }, function () { return keepWave(url, null); });
    });
  }

  var sndNow = null;          // the card that plays: one sound at a time, as on Android
  var sndSeen = null, sndSized = null;
  document.addEventListener('visibilitychange', function () { if (sndNow) sndNow.shown(); });
  function watchSound(card) {
    if (window.IntersectionObserver) {
      if (!sndSeen) sndSeen = new IntersectionObserver(function (l) { l.forEach(function (e) { e.target._snd.seen(e.isIntersecting); }); });
      sndSeen.observe(card);
    } else card._snd.seen(true);
    if (window.ResizeObserver) {
      if (!sndSized) sndSized = new ResizeObserver(function (l) { l.forEach(function (e) { e.target._snd.paint(); }); });
      sndSized.observe(card);
    } else setTimeout(card._snd.paint, 0);
  }
  /** m:ss, and h:mm:ss from an hour. */
  function clockOf(sec) {
    var s = Math.max(0, Math.floor(Number(sec) || 0)), two = function (n) { return ('0' + n).slice(-2); };
    return s >= 3600 ? Math.floor(s / 3600) + ':' + two(Math.floor(s / 60) % 60) + ':' + two(s % 60) : Math.floor(s / 60) + ':' + two(s % 60);
  }

  /** The sound card by itself, for a page of its own (the media viewer): it: { url, filename, size, duration }, or direct:
   * the address is complete as it is. play: it starts by itself (a press opened it). */
  function soundCard(it, play) {
    var card = soundItem(it);
    setTimeout(function () { if (!card.isConnected) return; watchSound(card); if (play) card._snd.play(); }, 0);
    return card;
  }

  function soundItem(it) {
    var card = el('div', 'cc-snd'), m = document.createElement('audio');
    m.preload = 'none';
    var bPlay = el('button', 'cc-snd__play'); bPlay.type = 'button';
    var mid = el('div', 'cc-snd__m'), title = el('div', 'cc-snd__t'), wave = el('div', 'cc-snd__wave'), cv = document.createElement('canvas');
    title.textContent = it.caption || it.filename || 'Audio'; title.title = title.textContent;
    wave.tabIndex = 0; wave.setAttribute('role', 'slider'); wave.setAttribute('aria-label', 'Position'); wave.setAttribute('aria-valuemin', '0');
    wave.appendChild(cv);
    var foot = el('div', 'cc-snd__s'), at = el('span', 'cc-snd__at'), len = el('span', 'cc-snd__len'), again = el('button', 'cc-snd__again', 'Could not load · retry');
    again.type = 'button'; again.title = 'Try again'; again.hidden = true;
    [at, len, again].forEach(function (n) { foot.appendChild(n); });
    [title, wave, foot].forEach(function (n) { mid.appendChild(n); });
    var side = el('div', 'cc-snd__side'), tool = function (icon, label, fn) { var b = el('button', 'ds-ib', icn(icon)); b.type = 'button'; b.title = label; b.setAttribute('aria-label', label); b.addEventListener('click', fn); side.appendChild(b); return b; };
    tool('download', 'Download', function () { if (cfg.download) cfg.download({ url: it.url, name: it.filename || it.caption || 'sound', size: it.size }); });
    var bMute = tool('volume-2', 'Mute', function () { m.muted = !m.muted; });
    [m, bPlay, mid, side].forEach(function (n) { card.appendChild(n); });

    var bars = sndWaves.get(it.url) || standInWave(it.filename || it.url), real = !!sndWaves.get(it.url), getting = false;
    var want = false;           // asked to play (it may still be loading)
    var failed = false, retried = false, seen = false, raf = 0;
    var scrub = null;           // where a drag is, 0 to 1: it seeks when it is let go
    var later = null;           // a seek from before the length was known: { part } or { sec }
    var drawn = '', look = '';

    var total = function () { return (isFinite(m.duration) && m.duration > 0) ? m.duration : (Number(it.duration) || 0); };
    var place = function () {
      var d = total();
      if (scrub !== null) return scrub * d;
      if (later) return later.sec !== undefined ? later.sec : later.part * d;
      return m.currentTime || 0;
    };
    var put = function (n, text) { if (n.textContent !== text) n.textContent = text; };
    var attr = function (n, k, v) { if (n.getAttribute(k) !== v) n.setAttribute(k, v); };

    /** The bars: drawn again only when one of them changes. */
    function drawWave(p) {
      var w = wave.clientWidth, h = wave.clientHeight;
      if (!w || !h) return;
      var dpr = window.devicePixelRatio || 1, n = Math.max(8, Math.floor(w / SND_SLOT)), played = Math.max(0, Math.min(n, Math.floor(p * n + 0.5)));
      var now = [w, h, dpr, played, real].join(' ');
      if (now === drawn) return;
      drawn = now;
      var W = Math.round(w * dpr), H = Math.round(h * dpr);
      if (cv.width !== W) cv.width = W;
      if (cv.height !== H) cv.height = H;
      var g = cv.getContext('2d'), css = getComputedStyle(card), on = css.getPropertyValue('--t2').trim(), off = css.getPropertyValue('--line-2').trim(), step = W / n, bw = SND_SLOT * dpr * SND_BAR;
      g.clearRect(0, 0, W, H);
      for (var i = 0; i < n; i++) {
        // The loudest of the bars this one stands for, so a narrow card keeps its peaks.
        var a = Math.floor(i * bars.length / n), b = Math.max(a + 1, Math.floor((i + 1) * bars.length / n)), v = 0;
        for (var k = a; k < b && k < bars.length; k++) v = Math.max(v, bars[k]);
        var bh = (0.12 + 0.88 * Math.min(1, v)) * H, x = i * step + (step - bw) / 2, y = (H - bh) / 2;
        g.fillStyle = i < played ? on : off;
        g.beginPath();
        if (g.roundRect) g.roundRect(x, y, bw, bh, bw / 2); else g.rect(x, y, bw, bh);
        g.fill();
      }
    }
    function paint() {
      var d = total(), t = place(), p = scrub !== null ? scrub : later && later.part !== undefined ? later.part : d ? Math.max(0, Math.min(1, t / d)) : 0;
      drawWave(p);
      put(at, clockOf(t));
      at.classList.toggle('is-on', t > 0 || (!m.paused && !m.ended));
      put(len, d ? clockOf(d) : '--:--');
      attr(wave, 'aria-valuemax', String(Math.floor(d)));
      attr(wave, 'aria-valuenow', String(Math.floor(Math.min(t, d || t))));
      attr(wave, 'aria-valuetext', clockOf(t) + (d ? ' of ' + clockOf(d) : ''));
    }
    /** What the button says, and whether frames are asked for. */
    function state() {
      var busy = want && !failed && m.readyState < 3, now = busy ? 'busy' : want ? 'pause' : 'play';
      if (now !== look) {
        look = now;
        bPlay.innerHTML = busy ? '<span class="ds-spin" aria-hidden="true"></span>' : icn(now);
        bPlay.classList.toggle('is-paused', now === 'play');
        bPlay.title = want ? 'Pause' : 'Play'; bPlay.setAttribute('aria-label', bPlay.title);
      }
      if (bPlay.disabled !== failed) bPlay.disabled = failed;
      if (again.hidden === failed) { again.hidden = !failed; len.hidden = failed; }
      var quiet = !want && !m.muted;
      if (bMute.hidden !== quiet) bMute.hidden = quiet;
      var said = m.muted ? 'Unmute' : 'Mute';
      if (bMute.title !== said || !bMute._snd) { bMute._snd = true; bMute.innerHTML = icn(m.muted ? 'volume-x' : 'volume-2'); bMute.title = said; bMute.setAttribute('aria-label', said); }
      paint();
      frames();
    }
    function frames() {
      var on = want && !m.paused && !m.ended && seen && !document.hidden && card.isConnected;
      if (on && !raf) raf = requestAnimationFrame(function () { raf = 0; paint(); frames(); });
      else if (!on && raf) { cancelAnimationFrame(raf); raf = 0; }
    }
    function load(keep) {
      var was = keep ? m.currentTime : 0;
      if (was > 0 && !later) later = { sec: was };
      m.src = it.direct || !cfg.mediaUrl ? it.url : cfg.mediaUrl(it.url);
    }
    function play() {
      if (!card.isConnected || failed) return;
      if (sndNow && sndNow !== me) sndNow.stop();
      sndNow = me; want = true;
      if (!m.getAttribute('src')) load(false);
      var pr = m.play(); if (pr && pr.catch) pr.catch(function (e) { if (e && e.name === 'NotAllowedError') me.stop(); /* anything else: the error handler below */ });
      state(); shape();
    }
    function seek(to) {
      var d = total();
      if (m.readyState >= 1) { later = null; try { m.currentTime = to.sec !== undefined ? to.sec : to.part * d; } catch (e) { later = to; } }
      else { later = to; if (!m.getAttribute('src')) load(false); }
      paint();
    }
    /** The real shape, when it is time for it. */
    function shape() {
      if (real || getting || sndWaves.get(it.url) === null) return;
      var small = it.size > 0 && it.size <= SND_AT_ONCE;
      if (!(small ? seen : want) || it.size > SND_LARGEST || it.duration > SND_LONGEST) return;
      getting = true;
      sndTurn = sndTurn.then(function () {
        var had = sndWaves.get(it.url);
        if (had !== undefined) return had;
        if (!card.isConnected || !(seen || want)) return undefined;   // gone past meanwhile: when it is back
        return realWave(it.url, it.duration);
      }).then(function (w) { if (w) { bars = w; real = true; paint(); } }, function () { /* not reached: tried again when it is seen next */ }).then(function () { getting = false; });
    }
    var me = card._snd = {
      play: play,
      stop: function () { want = false; if (!m.paused) m.pause(); if (sndNow === me) sndNow = null; state(); },
      shown: function () { paint(); frames(); },
      seen: function (is) { seen = is; if (is) shape(); me.shown(); },
      paint: paint
    };

    bPlay.addEventListener('click', function () { if (want) me.stop(); else play(); });
    again.addEventListener('click', function () {
      failed = false; retried = false;
      (cfg.refreshAuth ? Promise.resolve(cfg.refreshAuth()) : Promise.resolve()).then(null, function () { /* the load says so */ }).then(function () { load(true); play(); });
      state();
      bPlay.focus({ preventScroll: true });
    });
    ['playing', 'waiting', 'canplay', 'seeked', 'volumechange', 'emptied', 'durationchange'].forEach(function (n) { m.addEventListener(n, state); });
    m.addEventListener('playing', function () { retried = false; });
    m.addEventListener('loadedmetadata', function () { var to = later; if (to) seek(to); });
    // Paused from outside (a headset, another app, the card taken off the page).
    m.addEventListener('pause', function () { if (want && !m.ended && !m.error) me.stop(); });
    // At the end it goes back to the start, ready to play again.
    m.addEventListener('ended', function () { try { m.currentTime = 0; } catch (e) { /* it starts again from its end */ } me.stop(); });
    // The address carries a sign-in that lasts minutes, so a sound paused for a while fails on its next request: once,
    // with a fresh one, from where it was. After that it says so.
    m.addEventListener('error', function () {
      if (!m.getAttribute('src')) return;
      if (retried) { failed = true; me.stop(); return; }
      retried = true;
      (cfg.refreshAuth ? Promise.resolve(cfg.refreshAuth()) : Promise.resolve()).then(null, function () { /* the load says so */ }).then(function () {
        if (!m.getAttribute('src')) return;
        load(true);
        if (want) play();
      });
    });

    // Seeking: a press seeks there and a drag where it is let go, and either starts it. A finger has to move sideways
    // before it is a drag, so scrolling the chat over a card moves nothing.
    var from = null;
    var partAt = function (e) { var r = wave.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / (r.width || 1))); };
    wave.addEventListener('pointerdown', function (e) {
      if (e.button || failed) return;
      from = { x: e.clientX, id: e.pointerId };
      if (e.pointerType === 'mouse') { scrub = partAt(e); paint(); }
      try { wave.setPointerCapture(e.pointerId); } catch (err) { /* already gone */ }
    });
    wave.addEventListener('pointermove', function (e) {
      if (!from || e.pointerId !== from.id || (scrub === null && Math.abs(e.clientX - from.x) < 6)) return;
      scrub = partAt(e); paint();
    });
    wave.addEventListener('pointerup', function (e) { if (!from || e.pointerId !== from.id) return; from = null; scrub = null; seek({ part: partAt(e) }); play(); });
    wave.addEventListener('pointercancel', function () { from = null; scrub = null; paint(); });
    // The keys only move it: a step that also started it would talk over the next one.
    wave.addEventListener('keydown', function (e) {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      var d = total(), t = place(), to = null, big = Math.max(SND_STEP, d / 10);
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') to = t + SND_STEP;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') to = t - SND_STEP;
      else if (e.key === 'PageUp') to = t + big;
      else if (e.key === 'PageDown') to = t - big;
      else if (e.key === 'Home') to = 0;
      else if (e.key === 'End' && d) to = d;
      else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (want) me.stop(); else play(); return; }
      if (to === null) return;
      e.preventDefault();
      // Just short of the end: at the end itself it would be back at the start.
      if (!failed) seek({ sec: Math.max(0, d ? Math.min(d - 0.25, to) : to) });
    });

    // Far from the screen its file is let go, unless it plays: that is being listened to.
    watchMedia(card, function () { retried = false; }, function () {
      if (want) { card._wgLoaded = true; return; }
      if (!m.getAttribute('src')) return;
      later = null; m.removeAttribute('src');
      try { m.load(); } catch (e) { /* releases the buffer */ }
    });
    state();
    watchSound(card);
    return card;
  }

  /**
   * A frame: a site's own embed (a video, a post, a player), any https page,
   * or HTML of Claude's own. Made when it nears the screen and removed when it
   * is far off, like the pictures. Always sandboxed:
   *  - a web address keeps its own origin (a player needs its cookies and
   *    storage) but can never navigate this page;
   *  - Claude's HTML gets no origin at all, so it can reach nothing of ours.
   */
  function embedItem(it) {
    var box = el('div', 'wg-mbox wg-membed');
    if (it.w > 0 && it.h > 0) {
      box.style.aspectRatio = it.w + ' / ' + it.h;
      box.style.width = it.w >= it.h ? '640px' : Math.round(560 * it.w / it.h) + 'px';
    } else {
      box.style.height = (it.height || 420) + 'px';
      box.style.width = (it.width || 640) + 'px';
    }
    var frame = null, seq = 0;
    watchMedia(box, function () {
      var mine = ++seq;
      box.classList.add('loading');
      var f = document.createElement('iframe');
      f.title = it.title || it.provider || 'Embedded content';
      f.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');   // YouTube refuses a frame that hides where it is
      f.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture; fullscreen; clipboard-write; web-share');
      f.setAttribute('allowfullscreen', '');
      f.addEventListener('load', function () { box.classList.remove('loading'); });
      var put = function () { if (mine !== seq) return; frame = f; box.appendChild(f); };
      if (it.htmlUrl) {
        f.setAttribute('sandbox', 'allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms allow-modals allow-pointer-lock');
        cfg.apiFetch(it.htmlUrl).then(function (r) { return r.ok ? r.text() : null; }).then(function (t) {
          if (mine !== seq) return;
          if (t == null) { box.classList.remove('loading'); box.classList.add('gone'); box.textContent = 'This embed is no longer stored.'; return; }
          f.srcdoc = t; put();
        }).catch(function () { box.classList.remove('loading'); box._wgLoaded = false; });
      } else {
        f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms allow-presentation');
        f.src = it.src; put();
      }
    }, function () {
      // Full screen is not "far away" (see the player).
      var fs = document.fullscreenElement || document.webkitFullscreenElement;
      if (fs && frame && (fs === frame || fs === box)) { box._wgLoaded = true; return; }
      seq++; box.classList.remove('loading');
      if (frame) { frame.remove(); frame = null; }
    });
    return box;
  }

  function fileItem(it) {
    var card = el('div', 'wg-mfile');
    var ic = el('span', 'wg-mfile-ic', cfg.fileIcon ? cfg.fileIcon(it.filename || 'file') : IC.file);
    var meta = el('span', 'wg-mfile-meta');
    var n = el('span', 'wg-mfile-n'); n.textContent = it.filename || 'File'; n.title = it.filename || '';
    var sz = el('span', 'wg-mfile-s'); sz.textContent = fmtBytes(it.size) + (it.caption ? ' · ' + it.caption : '');
    meta.appendChild(n); meta.appendChild(sz);
    var b = sbtn('Download', '', function () {
      if (cfg.download) cfg.download({ url: it.url, name: it.filename || 'download', size: it.size });
    }, 'download');
    card.appendChild(ic); card.appendChild(meta); card.appendChild(b);
    return card;
  }

  /**
   * @param {Array<{kind:string,url:string,posterUrl?:string,w?:number,h?:number,duration?:number,filename?:string,size?:number,caption?:string}>} items
   */
  function mediaNode(items, caption) {
    injectStyles();
    var files = items.every(function (it) { return it.kind === 'file'; });
    var audio = items.every(function (it) { return it.kind === 'audio'; });
    var single = items.length === 1;
    var box = el('div', 'wg-media' + (single ? ' one' : '') + (files ? ' files' : '') + (audio ? ' audio' : ''));
    var row = el('div', 'wg-media-row');
    items.forEach(function (it) {
      if (it.kind === 'file') { row.appendChild(fileItem(it)); return; }
      var fig = el('figure', 'wg-mitem');
      if (it.kind === 'embed') {
        fig.appendChild(embedItem(it));
        var ec = el('figcaption');
        var what = [it.title || '', it.caption || ''].filter(Boolean).join(' · ') || it.provider || (it.htmlUrl ? 'Embedded HTML' : '');
        var span = el('span'); span.textContent = what; ec.appendChild(span);
        if (it.openUrl) {
          var a = document.createElement('a'); a.href = it.openUrl; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.className = 'wg-membed-open';
          a.textContent = 'Open' + (it.provider && what !== it.provider ? ' on ' + it.provider : '');
          if (what) ec.appendChild(document.createTextNode(' · '));
          ec.appendChild(a);
        }
        fig.appendChild(ec); row.appendChild(fig);
        return;
      }
      if (it.kind === 'audio') { row.appendChild(soundItem(it)); return; }   // its card has its name and its length
      fig.appendChild(it.kind === 'image' ? imageItem(it, single) : playerItem(it, single));
      var label = it.kind === 'image' ? (it.caption || '') : [it.caption || it.filename || '', it.duration ? fmtDuration(it.duration) : ''].filter(Boolean).join(' · ');
      if (label) { var c = el('figcaption'); c.textContent = label; fig.appendChild(c); }
      row.appendChild(fig);
    });
    box.appendChild(row);
    if (caption) { var all = el('div', 'wg-media-cap'); all.textContent = caption; box.appendChild(all); }
    return box;
  }

  // ─── Chips ───
  // The top bar's chips (docs/design-system.md, Chip): 28, a hairline, up to 260: a status dot when the widget names a
  // tone, the label, the value in mono; or the widget's own live face. The shell folds them (phase 2, Q23) by telling
  // this file how many fit (setChipRoom): a folded chip stays as a hidden button, and its frame is removed (D13), so
  // no live face runs unseen. Its labelled value still comes from the data events, for the fold's rows.

  function pathGet(obj, path) {
    if (!path) return obj;
    var cur = obj, parts = String(path).split('.');
    for (var i = 0; i < parts.length; i++) { if (cur == null) return undefined; cur = cur[parts[i]]; }
    return cur;
  }

  /** The chip's tone from its data: chip.tone { path, map, else }, read from the chip's source like its value. */
  function toneOf(w, value) {
    var t = w.chip && w.chip.tone;
    if (!t || !t.map) return '';
    var key = pathGet(value, t.path);
    var tone = key != null && Object.prototype.hasOwnProperty.call(t.map, String(key)) ? t.map[String(key)] : t['else'];
    tone = String(tone || '');
    // The design system's tones: ok, warn, bad, info a coloured dot; default and muted the plain --t3 dot.
    return /^(ok|warn|bad|info|default|muted)$/.test(tone) ? tone : '';
  }

  function loadChipValue(w) {
    if (!w.chip || !w.chip.source) return;
    api('/api/widgets/data' + qs(project, w.id, '&source=' + encodeURIComponent(w.chip.source))).then(function (d) {
      var entry = d.ok && d.data && d.data[w.chip.source];
      var val = entry ? pathGet(entry.value, w.chip.path) : undefined;
      chipValues[w.id] = val == null ? '' : (typeof val === 'object' ? JSON.stringify(val) : String(val)).slice(0, 60);
      chipTones[w.id] = entry ? toneOf(w, entry.value) : '';
      paintChips();
    });
  }

  var chipNodes = {};   // id -> { el, view, live, sig, face, w (the face's last width) }
  function dropChipView(c) {
    if (c.view) { try { c.view.destroy(); } catch (e) { /* ignore */ } c.view = null; }
  }
  function dropChip(id) {
    var c = chipNodes[id]; if (!c) return;
    dropChipView(c);
    c.el.remove();
    delete chipNodes[id];
  }

  /** A live chip's face: a frame the pointer passes through, so the whole chip stays one button. */
  function mountChipFace(c, w) {
    if (c.view || !c.live) return;
    var b = c.el;
    c.view = createView(c.face, {
      project: project, id: w.id, frame: 'chipbar', chip: true,
      onSize: function (wd) {
        // The face as wide as it says, 16 to 238 (the chip's 260 less its padding).
        if (wd) c.w = Math.max(16, Math.min(238, wd));
        var px = (c.w || 16) + 'px';
        if (c.view && c.view.iframe.style.width !== px) c.view.iframe.style.width = px;
        // Nothing marked data-chip came up after all: show the label instead.
        b.classList.toggle('wf-chip--face', !!wd);
      }
    });
    // Its last width at once, so the top bar measures the same chip it showed before it was folded.
    if (c.w) c.view.iframe.style.width = c.w + 'px';
  }

  /** Show the first n chips in the bar; the others hidden, with no frame. */
  function applyChipRoom() {
    if (!chipEl) return;
    var kids = chipEl.querySelectorAll(':scope > .wf-chip');
    for (var i = 0; i < kids.length; i++) {
      var id = kids[i].getAttribute('data-wid'), c = chipNodes[id];
      if (!c) continue;
      var out = i >= chipRoom;
      if (c.el.hidden !== out) c.el.hidden = out;
      if (out) dropChipView(c);
      else if (c.live && !c.view) { var w = byId(id); if (w) mountChipFace(c, w); }
    }
  }

  /**
   * Draw the chips. Reconciled by id, never rebuilt wholesale: a live chip is
   * a frame, and replacing it on every data tick would reload it every time.
   */
  function paintChips() {
    if (!chipEl) return;
    var list = widgets.filter(function (w) { return placeOf(w) === 'chip'; });
    if (chipEl.hidden !== !list.length) chipEl.hidden = !list.length;
    var want = {};
    list.forEach(function (w) { want[w.id] = 1; });
    Object.keys(chipNodes).forEach(function (id) { if (!want[id]) dropChip(id); });
    list.forEach(function (w) {
      // A widget with a chip face draws itself; one waiting for approval, or
      // without a face, gets the labelled chip.
      var live = !!w.chipLive && !w.needsGrant;
      var c = chipNodes[w.id];
      if (c && c.live !== live) { dropChip(w.id); c = null; }
      if (!c) {
        var b = el('button', 'wf-chip' + (live ? ' wf-chip--face' : ''));
        b.type = 'button';
        b.setAttribute('data-wid', w.id);
        b.setAttribute('aria-haspopup', 'dialog');
        b.setAttribute('aria-expanded', 'false');
        b.hidden = true;   // shown by applyChipRoom when it has room
        var id = w.id;
        b.addEventListener('click', function () { if (pop && pop.id === id) closePop(); else openPop(id); });
        c = chipNodes[w.id] = { el: b, view: null, live: live, sig: '', face: null, w: 0 };
        c.dot = el('span', 'wf-chip__dot'); c.dot.hidden = true; b.appendChild(c.dot);
        c.l = el('span', 'wf-chip__l'); b.appendChild(c.l);
        c.v = el('span', 'wf-chip__v'); b.appendChild(c.v);
        c.badge = el('span', 'wf-badge wf-badge--warn', 'approve'); c.badge.hidden = true; b.appendChild(c.badge);
        if (live) { c.face = el('span', 'wf-chip__face'); b.appendChild(c.face); }
        chipEl.appendChild(b);
      }
      var label = (w.chip && w.chip.label) || w.title;
      var sig = [w.title, label, chipValues[w.id] || '', chipTones[w.id] || '', w.needsGrant ? 1 : 0].join('|');
      if (sig !== c.sig) {
        c.sig = sig;
        var words = w.title + (w.needsGrant ? ', waiting for your approval' : '');
        c.el.title = words; c.el.setAttribute('aria-label', words);
        c.l.textContent = label;
        c.v.textContent = chipValues[w.id] || '';
        c.v.hidden = !chipValues[w.id];
        var tone = chipTones[w.id] || '';
        c.dot.className = 'wf-chip__dot' + (/^(ok|warn|bad|info)$/.test(tone) ? ' wf-chip__dot--' + tone : '');
        c.dot.hidden = !tone;
        c.badge.hidden = !w.needsGrant;
      }
    });
    applyChipRoom();
    repaintPopList();
  }
  /** The popover's list, again, when what it shows changed (a value, a widget came or went). Never on a clock. */
  function repaintPopList() {
    var list = pop && !pop.id && pop.box.querySelector('.wf-pop__list');
    if (list) paintPopList(list);
  }

  function renderChips() {
    if (!chipEl) return;
    widgets.forEach(function (w) { if (placeOf(w) === 'chip') loadChipValue(w); });
    paintChips();
  }

  /** The chips in the bar's order, for the shell's fold menu and the phone's More sheet. */
  function chipRows() {
    if (!chipEl) return [];
    var out = [];
    chipEl.querySelectorAll(':scope > .wf-chip').forEach(function (b) {
      var id = b.getAttribute('data-wid'), w = byId(id);
      if (!w) return;
      // face: a native widget's own face, which a row shows in place of the value (mountChipFaces); a complex one's is
      // the top bar's only (design-system.md, Chip).
      out.push({ id: id, title: w.title || id, label: (w.chip && w.chip.label) || '', value: chipValues[id] || '', tone: chipTones[id] || '', needsGrant: !!w.needsGrant, shown: !b.hidden, face: isNative(w) && !!w.chipLive && !w.needsGrant && nativeOn() });
    });
    return out;
  }

  // ─── The chip's popover: a card under the top bar (desktop), a sheet (the phone) ───

  function closePop() {
    if (!pop) return;
    var p = pop; pop = null;
    if (p.view) { try { p.view.destroy(); } catch (e) { /* ignore */ } }
    if (p.off) p.off();
    if (p.chip) p.chip.setAttribute('aria-expanded', 'false');
    // CrundiDS gives focus back to the trigger (no ring after a pointer); the frame goes with the box.
    var D = window.CrundiDS;
    if (D && !p.box.hidden) { if (p.sheet) D.closeSheet(); else D.closePop(); }
    p.box.remove();
  }

  /** What the popover hangs from: its chip, or (a folded chip, a row of the phone's More sheet) what opened it. */
  function popTrigger(id) {
    var chip = chipNodes[id] && chipNodes[id].el;
    if (chip && !chip.hidden && chip.offsetParent !== null) return chip;
    var a = document.activeElement;
    if (a && a !== document.body && a.offsetParent !== null) return a;
    return chipEl || document.body;
  }

  /**
   * The chip's popover, by CrundiDS (Esc and a press outside close it, a menu opened in it closes first, Tab stays in
   * it, focus goes back to what opened it): a card under its chip (desktop), a sheet (the phone). Two steps, as
   * Android's: a widget ("‹" goes to the list), and the list of the top-bar widgets with their values, then All widgets.
   */
  function openPop(id) {
    closePop();
    injectStyles();
    var D = window.CrundiDS;
    if (!D || (id && !byId(id))) return;
    var phone = !!cfg.isMobile();
    var box = el('div', phone ? 'ds ds-sheet wf-sheet' : 'ds wf-card wf-card--pop');
    box.setAttribute('role', 'dialog');
    box.hidden = true;
    document.body.appendChild(box);
    pop = { id: '', box: box, sheet: phone, head: null, view: null, off: null, chip: null };
    popShow(id || '');
    if (phone) D.openSheet(box); else D.openPop(popTrigger(id), box, { align: 'end', sheet: false });
    // Closed by CrundiDS (Esc, a press outside, the sheet dragged down): the frame goes with it.
    var mo = new MutationObserver(function () { if (box.hidden && pop && pop.box === box) closePop(); });
    mo.observe(box, { attributes: true, attributeFilter: ['hidden'] });
    pop.off = function () { mo.disconnect(); };
  }

  /** One step of the popover: a widget (id), or the list (''). ev: the press that moved it, so focus follows it. */
  function popShow(id, ev) {
    var p = pop; if (!p) return;
    if (p.view) { try { p.view.destroy(); } catch (e) { /* ignore */ } p.view = null; }
    if (p.chip) { p.chip.setAttribute('aria-expanded', 'false'); p.chip = null; }
    var box = p.box, w = id ? byId(id) : null;
    p.id = w ? id : '';
    box.innerHTML = '';
    box.classList.toggle('wf-pop--list', !w);
    if (p.sheet) box.appendChild(el('div', 'ds-sheet__grab'));
    var hd = headParts({});
    p.head = hd;
    box.appendChild(hd.el);
    if (!w) {
      hd.set({ title: 'Widgets' });
      box.setAttribute('aria-label', 'Widgets');
      hd.tools.appendChild(ib('x', 'Close', function () { closePop(); }));
      var list = el('div', 'wf-body wf-pop__list');
      box.appendChild(list);
      paintPopList(list);
    } else {
      box.setAttribute('aria-label', w.title || id);
      hd.set(w);
      hd.tools.appendChild(ib('chevron-left', 'All top bar widgets', function (b, e) { popShow('', e); }));
      hd.tools.appendChild(ib('more', 'More', function (b) {
        var cw = byId(id) || w;
        openRows(b, { title: cw.title, rows: [
          moveRow(id, function () { closePop(); }),
          { icon: 'grid', title: 'Open in the Widgets tab', run: function () { closePop(); openInTab(id); } },
          keepRow(cw),
        ].concat(muteRows(cw)) });
      }, true));
      hd.tools.appendChild(ib('x', 'Close', function () { closePop(); }));
      var body = el('div', 'wf-body');
      box.appendChild(body);
      var chip = chipNodes[id] && chipNodes[id].el;
      if (chip) { chip.setAttribute('aria-expanded', 'true'); p.chip = chip; }
      p.view = createView(body, {
        project: project, id: id, frame: 'chip',
        onData: function (data) { hd.metaText = metaFrom(byId(id), data); hd.paintMeta(); },
        onMetaText: function (s) { hd.metaOwn = s; hd.paintMeta(); }
      });
    }
    // The button pressed is gone: focus stays in the popover, its first control from the keyboard, else itself (no ring).
    if (ev) {
      if (!box.hasAttribute('tabindex')) box.setAttribute('tabindex', '-1');
      var first = box.querySelector('.wf-pop__list > button, .wf-head__tools > button');
      try { if (ev.detail === 0 && first) first.focus(); else box.focus({ preventScroll: true, focusVisible: false }); } catch (x) { box.focus(); }
    }
  }

  /** The list step: each top-bar widget (its value, "approve" when it waits), then All widgets (the Widgets tab). */
  function paintPopList(list) {
    // Drawn again only when what it shows changed, focus kept on the same row.
    var rows = chipRows(), sig = JSON.stringify(rows);
    if (list._wfSig === sig) return;
    list._wfSig = sig;
    var had = list.contains(document.activeElement) ? Array.prototype.indexOf.call(list.children, document.activeElement) : -1;
    list.innerHTML = '';
    rows.forEach(function (c) {
      var b = el('button', 'ds-row ds-row--click', icn('grid'));
      b.type = 'button';
      var n = el('span', 'ds-row__name'); n.textContent = c.title; b.appendChild(n);
      if (c.value) {
        var v = el('span', 'wf-chip-row__v');
        if (c.label && c.label !== c.title) { var l = el('span', 'wf-chip-row__l'); l.textContent = c.label + ' '; v.appendChild(l); }
        v.appendChild(document.createTextNode(c.value));
        b.appendChild(v);
      }
      if (c.needsGrant) { var g = el('span', 'wf-badge wf-badge--warn wf-tab__right', 'approve'); if (c.value) g.classList.remove('wf-tab__right'); b.appendChild(g); }
      b.title = c.title + (c.needsGrant ? ', waiting for your approval' : '');
      b.addEventListener('click', function (e) { popShow(c.id, e); });
      list.appendChild(b);
    });
    var all = el('button', 'ds-row ds-row--click', icn('grid'));
    all.type = 'button';
    var an = el('span', 'ds-row__name'); an.textContent = 'All widgets'; all.appendChild(an);
    all.appendChild(el('span', 'ds-row__value', icn('chevron-right')));
    all.addEventListener('click', function () { closePop(); if (cfg.openTab) cfg.openTab(''); });
    list.appendChild(all);
    if (had >= 0 && list.children[Math.min(had, list.children.length - 1)]) list.children[Math.min(had, list.children.length - 1)].focus({ preventScroll: true });
  }

  // ─── Picker: choose a widget, inside the pane it will fill ───
  // The workbench's + menu and an empty pane open a "Widget" pane first; this
  // draws the list in it. Closed widgets are listed too: reopening is the point.

  var pickers = [];   // { host, onPick }

  function emptyNode(title, desc, acts) {
    var e = el('div', 'ds wf-empty');
    var t = el('div', 'wf-empty__t'); t.textContent = title; e.appendChild(t);
    if (desc) { var d = el('div', 'wf-empty__d'); d.textContent = desc; e.appendChild(d); }
    if (acts && acts.length) { var r = el('div', 'wf-empty__acts'); acts.forEach(function (b) { r.appendChild(b); }); e.appendChild(r); }
    return e;
  }

  /** The list could not be read and there is none to show: the red alert with Retry, or that the server has no widgets. */
  function notLoadedNode() {
    var e = el('div', 'ds wf-empty');
    e.style.textAlign = 'start';   // the alert reads from its left, as on every other tab
    e.appendChild(window.CrundiDS.notLoaded('the widgets', listErr, refresh, { icon: 'grid', name: 'widgets' }));
    return e;
  }

  function whereWord(w) {
    var where = placeOf(w);
    if (w.state !== 'open') return 'closed';
    if (where === 'cell') return 'already open';
    if (where === 'dock') return 'docked to a chat';
    if (where === 'chip') return 'in the top bar';
    return 'in the Widgets tab';
  }

  function paintPicker(p) {
    var host = p.host;
    host.innerHTML = '';
    if (!widgets.length) {
      var e = listErr ? notLoadedNode() : emptyNode('No widgets in this project yet', 'Ask Claude for one in a chat: “make a widget showing…”, or “show me a live widget of this task”.');
      e.classList.add('wf-pick');
      host.appendChild(e);
      return;
    }
    var list = el('div', 'ds wf-pick');
    host.appendChild(list);
    // The pane's header already says "Choose a widget": the list starts with the widgets.
    var sorted = widgets.slice().sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });
    sorted.forEach(function (w) {
      var open = placeOf(w) === 'cell';
      var b = el('button', 'ds-row ds-row--click', icn('grid'));
      b.type = 'button';
      var n = el('span', 'ds-row__name'); n.textContent = w.title; b.appendChild(n);
      // Its place, said once on the right (for an open one, why it cannot be picked: "already open"), and "approve"
      // when it waits for the owner, as Android's rows.
      if (w.needsGrant) b.appendChild(el('span', 'wf-badge wf-badge--warn wf-tab__right', 'approve'));
      var st = el('span', 'ds-row__value'); st.textContent = whereWord(w); b.appendChild(st);
      if (open) b.setAttribute('aria-disabled', 'true');
      b.addEventListener('click', function () {
        if (open || b.getAttribute('aria-busy') === 'true') return;
        b.setAttribute('aria-busy', 'true');
        // The host swaps this pane for the widget once the server says it is a
        // pane; told first so the swap is ready when that news arrives.
        try { p.onPick(w.id); } catch (e) { /* host's problem */ }
        userPatch(w.id, { closed: false, slot: 'cell' }).then(function (r) { if (!r || !r.ok) b.removeAttribute('aria-busy'); });
      });
      list.appendChild(b);
    });
  }

  function mountPicker(host, o) {
    injectStyles();
    for (var i = 0; i < pickers.length; i++) if (pickers[i].host === host) return;
    var p = { host: host, onPick: (o && o.onPick) || function () {} };
    pickers.push(p);
    paintPicker(p);
    // The list in memory may be stale (a widget made a moment ago in a chat).
    refresh();
  }

  function repaintPickers() {
    pickers = pickers.filter(function (p) { return p.host.isConnected; });
    pickers.forEach(paintPicker);
  }

  // ─── The Widgets tab ───
  // A 232 list on --bg1 (In the top bar, then the rest), and the stage on --bg0: a 40 bar (the title, then Move to,
  // Keep, Make global, Refresh, Checks, History, Close or Reopen, Delete) over the widget. On the phone the list is a
  // strip of chips and the bar's buttons are in a "…" sheet (the same actions, the same words).

  /** An error of its own, or its view in the tab that could not be loaded or did not start. */
  function inError(w) { return !!w.faults || !!tabState.failed[w.id]; }
  function statusDot(w) {
    if (w.needsGrant) return 'ds-dot--warn';
    if (inError(w)) return 'ds-dot--bad';
    return w.state === 'open' ? 'ds-dot--ok' : 'ds-dot--parked';
  }
  function statusWord(w) {
    if (w.needsGrant) return 'Waiting for your approval';
    if (tabState.failed[w.id]) return 'It could not be loaded';
    if (w.faults) return 'It reported an error';
    return w.state === 'open' ? 'Open' : 'Closed';
  }

  function renderTabList() {
    var host = tabState.el;
    if (!host || !host.isConnected) return;
    var listEl = host.querySelector('.wf-tab__list'), strip = host.querySelector('.wf-tab__strip');
    if (!listEl || !widgets.length) return mountTab(host);
    listEl.innerHTML = ''; strip.innerHTML = '';
    var byRecent = function (a, b) { return (a.state === 'open' ? 0 : 1) - (b.state === 'open' ? 0 : 1) || (b.updatedAt || 0) - (a.updatedAt || 0); };
    var top = widgets.filter(function (w) { return placeOf(w) === 'chip'; }).sort(byRecent);
    var rest = widgets.filter(function (w) { return top.indexOf(w) < 0; }).sort(byRecent);
    var ordered = top.concat(rest);
    if (!byId(tabState.selected)) tabState.selected = ordered[0] ? ordered[0].id : '';
    var row = function (w, inTop) {
      var on = w.id === tabState.selected;
      var b = el('button', 'ds-row ds-row--click');
      b.type = 'button';
      b.setAttribute('role', 'option');
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      var dot = el('span', 'ds-dot ' + statusDot(w)); dot.title = statusWord(w); b.appendChild(dot);
      var n = el('span', 'ds-row__name'); n.textContent = w.title; b.appendChild(n);
      if (w.needsGrant) b.appendChild(el('span', 'wf-badge wf-badge--warn wf-tab__right', 'approve'));
      else if (inError(w)) b.appendChild(el('span', 'wf-badge wf-badge--bad wf-tab__right', 'error'));
      else if (w.global) { var g = el('span', 'wf-badge wf-tab__right', 'global'); g.title = 'Shown in every project'; b.appendChild(g); }
      // In the top bar group its place goes without saying: only a badge, when there is one.
      else if (!inTop) { var s = el('span', 'ds-row__value'); s.textContent = w.state !== 'open' ? 'closed' : (WHERE_WORD[w.slot] || w.slot); b.appendChild(s); }
      b.addEventListener('click', function () { selectInTab(w.id); });
      return b;
    };
    if (top.length) {
      listEl.appendChild(el('div', 'wf-tab__group', 'In the top bar'));
      top.forEach(function (w) { listEl.appendChild(row(w, true)); });
      listEl.appendChild(el('div', 'wf-tab__group', 'Widgets'));
    }
    rest.forEach(function (w) { listEl.appendChild(row(w)); });
    // The phone's strip: the same widgets, in the same order, as chips.
    ordered.forEach(function (w) {
      var on = w.id === tabState.selected;
      var c = el('button', 'ds-chip');
      c.type = 'button';
      c.setAttribute('role', 'tab');
      c.setAttribute('aria-selected', on ? 'true' : 'false');
      var dot = el('span', 'ds-dot ds-chip__dot ' + statusDot(w)); dot.title = statusWord(w); c.appendChild(dot);
      var t = el('span', 'ds-chip__t'); t.textContent = w.title; c.appendChild(t);
      if (w.needsGrant) c.appendChild(el('span', 'wf-badge wf-badge--warn', 'approve'));
      c.addEventListener('click', function () { selectInTab(w.id); });
      strip.appendChild(c);
      // Into view when the selection changed, not on every redraw of the list (a refresh).
      if (on && tabState.stripAt !== w.id) { tabState.stripAt = w.id; setTimeout(function () { try { c.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) { /* old engine */ } }, 0); }
    });
    paintTabBar();
  }

  /** The tab bar's actions, once: the desktop's buttons and the phone's "…" sheet are drawn from the same list. */
  function tabActions(w) {
    var acts = [];
    if (w.state === 'open') acts.push({ icon: 'move', title: 'Move to', tip: 'Where this widget sits', menu: true, run: function (b) { openMove(b, w.id); } });
    acts.push({ icon: 'star', title: kept(w) ? 'Kept' : 'Keep', tip: kept(w) ? 'Kept after the task. Click to let it go with the task.' : 'Keep this widget after the task is done', pressed: kept(w), check: kept(w), sheetTitle: 'Keep', sheetDesc: 'Keep after the task', run: function () { userPatch(w.id, { pinned: !kept(w) }); } });
    // Global: shown in every project (and, as a chip, in the top bar everywhere).
    // Going back is only offered from the project it came from.
    if (!w.global) {
      acts.push({ icon: 'globe', title: 'Make global', tip: 'Show this widget in every project. As a top bar chip it then stays there across projects and chats.', run: function () {
        api('/api/widgets/scope', { project: project, id: w.id, global: true }).then(function (r) {
          if (!r.ok) return cfg.toast(r.error || 'Could not make it global', 'error');
          var n = (r.inPlace || []).length;
          cfg.toast('Now global: shown in every project' + (n ? '. It still reads ' + n + ' file' + (n === 1 ? '' : 's') + ' from this project' : ''));
        });
      } });
    } else if (!w.home || w.home === pkey(project)) {
      acts.push({ icon: 'globe', title: 'Global', tip: 'Global: shown in every project. Click to keep it in this project only.', pressed: true, run: function () {
        api('/api/widgets/scope', { project: project, id: w.id, global: false }).then(function (r) {
          if (!r.ok) return cfg.toast(r.error || 'Could not change it', 'error');
          cfg.toast('Back in this project only');
        });
      } });
    } else {
      acts.push({ note: 'global · from ' + w.home, tip: 'A global widget. Open the project it came from to make it project-only again.' });
    }
    // A native widget's sounds and speech, off on this device (ticked in the phone's sheet when muted).
    if (isNative(w)) { var mu = isMuted(project, w.id); acts.push({ icon: 'volume-x', title: 'Mute sounds', tip: mu ? 'Its sounds are muted on this device. Click to hear them again.' : 'Mute this widget’s sounds and speech on this device', pressed: mu, check: mu, sheetTitle: 'Mute sounds', sheetDesc: 'On this device', run: function () { toggleMute(w.id); } }); }
    acts.push({ icon: 'refresh', title: 'Refresh', tip: 'Load it again', run: function () { showPane(''); reload(w.id); } });
    // The phone's sheet has the widget itself as a row too: the three views as a set, the one on ticked.
    acts.push({ icon: 'grid', title: 'Widget', phoneOnly: true, view: '', run: function () { showPane(''); } });
    acts.push({ icon: 'eye', title: 'Checks', tip: 'The screenshots from Claude’s last check of this widget', pressed: tabState.pane === 'checks', view: 'checks', run: function () { showPane(tabState.pane === 'checks' ? '' : 'checks'); } });
    acts.push({ icon: 'history', title: 'History', tip: 'Earlier versions', pressed: tabState.pane === 'history', view: 'history', run: function () { showPane(tabState.pane === 'history' ? '' : 'history'); } });
    if (w.state === 'open') acts.push({ icon: 'x', title: 'Close', tip: 'Close this widget (it can be reopened)', run: function () { userPatch(w.id, { closed: true }); } });
    else acts.push({ icon: 'rotate-ccw', title: 'Reopen', tip: 'Show this widget again', run: function () { userPatch(w.id, { closed: false }); } });
    acts.push({ icon: 'trash', title: 'Delete', tip: 'Delete this widget and its files', danger: true, run: function (b) { askDelete(b, w); } });
    return acts;
  }

  /**
   * Delete asks in the shell's shared dialog (as phase 5's chooser): centred and 560 wide on the desktop and tablet, a
   * bottom sheet under 641. Its title and words, then Cancel (default) and Delete (danger: the --bad label and the
   * trash icon). By a pointer or a tap focus is the dialog's own, with no ring; from the keyboard, on Cancel.
   */
  var askEl = null;
  function askDelete(trigger, w) {
    var D = window.CrundiDS;
    if (!D) return;
    if (askEl) askEl.remove();
    var d = el('div', 'ds ds-sheet shl-sheet shl-sheet--dialog wf-ask');
    d.hidden = true;
    d.setAttribute('role', 'alertdialog');
    d.setAttribute('aria-modal', 'true');
    d.appendChild(el('div', 'ds-sheet__grab'));
    var t = el('div', 'ds-sheet__title wf-ask__t'); t.id = 'wf-ask-t'; t.textContent = 'Delete “' + (w.title || w.id) + '”?'; d.appendChild(t);
    var body = el('div', 'wf-ask__body ds-t-desc', 'Its source files go too. This cannot be undone.'); body.id = 'wf-ask-d'; d.appendChild(body);
    d.setAttribute('aria-labelledby', 'wf-ask-t'); d.setAttribute('aria-describedby', 'wf-ask-d');
    var acts = el('div', 'wf-ask__acts');
    var no = el('button', 'ds-btn', '<span>Cancel</span>'); no.type = 'button';
    no.addEventListener('click', function () { D.closeSheet(); });
    var yes = el('button', 'ds-btn ds-btn--danger', icn('trash') + '<span>Delete</span>'); yes.type = 'button';
    yes.addEventListener('click', function () {
      if (yes.getAttribute('aria-busy') === 'true') return;
      yes.setAttribute('aria-busy', 'true');
      api('/api/widgets/delete', { project: project, id: w.id }).then(function (r) {
        yes.removeAttribute('aria-busy');
        if (!r.ok) { cfg.toast(r.error || 'Could not delete', 'error'); return; }
        if (!d.hidden) D.closeSheet();
      });
    });
    acts.appendChild(no); acts.appendChild(yes);
    d.appendChild(acts);
    document.body.appendChild(d);
    askEl = d;
    D.openSheet(d);
    var mo = new MutationObserver(function () { if (d.hidden) { mo.disconnect(); setTimeout(function () { if (d.hidden) d.remove(); if (askEl === d) askEl = null; }, 400); } });
    mo.observe(d, { attributes: true, attributeFilter: ['hidden'] });
  }

  function paintTabBar() {
    var host = tabState.el; if (!host) return;
    var bar = host.querySelector('.wf-tab__bar'); if (!bar) return;
    var w = byId(tabState.selected);
    bar.innerHTML = '';
    if (!w) return;
    var t = el('span', 'wf-tab__t'); t.textContent = w.title; t.title = w.title; bar.appendChild(t);
    var acts = tabActions(w);
    var row = el('span', 'wf-tab__acts');
    var nodes = [];
    acts.forEach(function (a) {
      if (a.phoneOnly) { nodes.push(null); return; }
      if (a.note) { var n = el('span', 'wf-badge'); n.textContent = a.note; n.title = a.tip; row.appendChild(n); nodes.push(n); return; }
      var b = sbtn(a.title, 'ghost', function (btn) { a.run(btn); }, a.icon, a.danger);
      b.title = a.tip || a.title;
      if (a.pressed !== undefined) b.setAttribute('aria-pressed', a.pressed ? 'true' : 'false');
      if (a.menu) { b.setAttribute('aria-haspopup', 'menu'); b.setAttribute('aria-expanded', 'false'); }
      row.appendChild(b); nodes.push(b);
    });
    bar.appendChild(row);
    // "…" at the bar's end: on the phone every action, as a sheet; on a narrow desktop or tablet the ones that did
    // not fit, in the bar's order (Director, 19 Dec: never cut off, never scrolled).
    var more = ib('more', 'More', function (b) {
      var phone = getComputedStyle(row).display === 'none';
      var rows = [];
      acts.forEach(function (a, i) {
        if (a.phoneOnly ? !phone : !phone && !nodes[i].hidden) return;
        if (a.note) { rows.push({ icon: 'globe', title: a.note, unavailable: true, reason: a.tip }); return; }
        if (a.check !== undefined) { rows.push({ icon: a.icon, title: a.sheetTitle, desc: a.sheetDesc, check: a.check, run: function () { a.run(b); } }); return; }
        // Move to: its places beside the row (a sheet that drills in on the phone).
        if (a.menu) { rows.push(moveRow(w.id)); return; }
        // The widget, Checks, History: on the phone the one on is ticked, and a tick on it stays there.
        if (a.view !== undefined && phone) { rows.push({ icon: a.icon, title: a.title, tick: tabState.pane === a.view, run: function () { showPane(a.view); } }); return; }
        rows.push({ icon: a.icon, title: a.title, danger: a.danger, run: function () { a.run(b); } });
      });
      openRows(b, { title: w.title, rows: rows });
    }, true);
    more.classList.add('wf-tab__more');
    bar.appendChild(more);
    tabState.fold = function () { foldTabBar(bar, t, row, nodes, more); };
    tabState.fold();
    // Folded again only when the bar's width changes: a ResizeObserver, nothing on a timer.
    if (window.ResizeObserver && !bar._wfRo) {
      bar._wfRo = new ResizeObserver(function () { if (tabState.fold) tabState.fold(); });
      bar._wfRo.observe(bar);
    }
  }

  /** The bar's buttons that do not fit (the title keeping up to 120 of its width) go into "…", from the end. */
  function foldTabBar(bar, t, row, nodes, more) {
    if (!bar.isConnected) return;
    nodes = nodes.filter(Boolean);
    nodes.forEach(function (n) { if (n.hidden) n.hidden = false; });
    more.classList.remove('is-fold');
    if (getComputedStyle(row).display === 'none') return;   // the phone: all of them are in "…"
    var fits = function () { return bar.scrollWidth <= bar.clientWidth + 1 && t.clientWidth + 1 >= Math.min(t.scrollWidth, 120); };
    if (fits()) return;
    more.classList.add('is-fold');
    for (var i = nodes.length - 1; i >= 0 && !fits(); i--) nodes[i].hidden = true;
  }

  function showPane(pane) {
    tabState.pane = pane;
    var host = tabState.el; if (!host) return;
    var stage = host.querySelector('.wf-tab__stage'); if (!stage) return;
    var w = byId(tabState.selected);
    if (tabState.view) { tabState.view.destroy(); tabState.view = null; }
    stage.innerHTML = '';
    paintTabBar();
    if (!w) return;
    if (pane === 'checks') {
      var side = el('div', 'wf-tab__side');
      var card = el('div', 'ds-card');
      card.appendChild(el('div', 'ds-card__title', 'What Claude saw when it last checked this widget'));
      var none = el('div', 'ds-card__body', 'No check has been run yet. Claude renders a widget with widget_render before calling it done.');
      card.appendChild(none);
      card.appendChild(shotsNode(project, w.id, function (n) { if (n) none.remove(); }));
      side.appendChild(card);
      stage.appendChild(side);
      return;
    }
    if (pane === 'history') {
      var box = el('div', 'wf-tab__side');
      var hcard = el('div', 'ds-card');
      hcard.appendChild(el('div', 'ds-card__title', 'Earlier versions'));
      box.appendChild(hcard);
      stage.appendChild(box);
      api('/api/widgets/versions' + qs(project, w.id)).then(function (d) {
        var list = (d.ok && d.versions) || [];
        if (!list.length) { hcard.appendChild(el('div', 'ds-card__body', 'No versions yet')); return; }
        list.forEach(function (ver, i) {
          var r = el('div', 'ds-row');
          r.appendChild(el('span', 'ds-row__name ds-mono', 'v' + esc(ver.version)));
          var when = el('span', 'ds-row__sub'); when.textContent = window.CrundiDS && window.CrundiDS.dateText ? window.CrundiDS.dateText(ver.at) : new Date(ver.at).toLocaleString(); r.appendChild(when);
          if (i === 0) r.appendChild(el('span', 'ds-row__value', 'current'));
          else {
            r.appendChild(sbtn('Restore', '', function () {
              api('/api/widgets/rollback', { project: project, id: w.id, version: ver.version }).then(function (res) {
                if (!res.ok) return cfg.toast(res.error || 'Could not restore', 'error');
                cfg.toast('Restored v' + ver.version); showPane('');
              });
            }));
          }
          hcard.appendChild(r);
        });
      });
      return;
    }
    if (w.state !== 'open') {
      stage.appendChild(emptyNode('This widget is closed', 'Reopen it to see it here and wherever it was placed.', [sbtn('Reopen', 'primary', function () { userPatch(w.id, { closed: false }); }, 'rotate-ccw')]));
      return;
    }
    var wid = w.id;
    tabState.view = createView(stage, { project: project, id: wid, frame: 'tab', onFail: function (on) {
      // Its row says so: the --bad dot and "error" (said on a change only).
      if (!!tabState.failed[wid] === on) return;
      if (on) tabState.failed[wid] = true; else delete tabState.failed[wid];
      renderTabList();
    } });
  }

  function selectInTab(id) {
    tabState.selected = id;
    tabState.pane = '';
    renderTabList();
    showPane('');
  }

  function mountTab(host) {
    injectStyles();
    tabState.el = host;
    if (tabState.view) { tabState.view.destroy(); tabState.view = null; }
    host.innerHTML = '';
    if (listErr && !widgets.length) { host.appendChild(notLoadedNode()); return; }
    if (!project && !widgets.length) { host.appendChild(emptyNode('No global widgets yet', 'Select a project to see its widgets. Any of them can be made global from here, to show in every project.')); return; }
    if (!widgets.length) {
      host.appendChild(emptyNode('No widgets yet', 'Claude builds these when something is better seen than read: progress on a long task, a table from a database, a build board. Ask for one, or let it decide.'));
      return;
    }
    host.innerHTML = '<div class="ds wf-tab"><div class="wf-tab__list" role="listbox" aria-label="Widgets"></div>'
      + '<div class="wf-tab__main"><div class="ds-strip wf-tab__strip" role="tablist" aria-label="Widgets"></div><div class="wf-tab__bar"></div><div class="wf-tab__stage"></div></div></div>';
    renderTabList();
    showPane(tabState.pane);
  }

  function unmountTab() {
    if (tabState.view) { tabState.view.destroy(); tabState.view = null; }
    var bar = tabState.el && tabState.el.querySelector('.wf-tab__bar');
    if (bar && bar._wfRo) { bar._wfRo.disconnect(); bar._wfRo = null; }
    tabState.fold = null;
    tabState.el = null;
  }

  // ─── Server events ───

  function handleEvent(d) {
    // Global widgets show in every project, so their events are everyone's.
    var G = d && d.project === '_global';
    if (!d || (!G && d.project !== pkey(project))) return;
    if (d.kind === 'data') {
      views.forEach(function (v) { if (v.id === d.id && (G || v.pkey === d.project)) v.sendData(d.source); });
      var w = byId(d.id);
      if (w && placeOf(w) === 'chip' && (!d.source || !w.chip || w.chip.source === d.source)) loadChipValue(w);
      return;
    }
    if (d.kind === 'store') {
      // One copy of the widget saved something: hand every copy the store.
      views.forEach(function (v) {
        if (v.id !== d.id || !(G || v.pkey === d.project) || !v.started) return;
        api('/api/widgets/data' + qs(v.project, v.id, '&storeOnly=1')).then(function (r) { if (r.ok && !v.destroyed) v.takeStore(r.store || {}); });
      });
      return;
    }
    if (d.kind === 'doc') {
      views.forEach(function (v) { if (v.id === d.id && (G || v.pkey === d.project)) v.load(); });
      refresh();
      return;
    }
    if (d.kind === 'render') { if (tabState.pane === 'checks' && tabState.selected === d.id) showPane('checks'); return; }
    refresh().then(function () { if (tabState.el && tabState.selected === d.id) showPane(tabState.pane); });
  }

  /**
   * What Claude showed in a chat with show_image, show_video, show_audio,
   * show_file or show_embed, as something to put under that tool call. Null
   * for any other tool, or one that failed.
   *
   * It lives here, not in a page, because two pages draw chats: the
   * workbench, and the compact chat a phone's bubble opens. The compact page
   * once had no way to draw any of this, and a file Claude offered there
   * simply did not appear.
   *
   * Only stored names and ids are taken from the result, and only if they
   * look like ours; every word shown is set as text.
   */
  function toolMedia(sessionId, entry) {
    if (!entry || entry.status !== 'done' || entry.isError) return null;
    if (!/show_(image|video|audio|file|embed)$/.test(String(entry.name || ''))) return null;
    var r = null;
    try { r = JSON.parse(String(entry.result || '')); } catch (e) { return null; }
    // 1.19.19 answered show_image with { images: [{ name, caption }] }.
    var raw = r && Array.isArray(r.items) ? r.items
      : ((r && Array.isArray(r.images)) ? r.images.map(function (i) { var c = {}; for (var k in i) c[k] = i[k]; c.kind = 'image'; return c; }) : []);
    return itemsMedia(sessionId, raw, String((r && r.caption) || '').slice(0, 300));
  }

  /**
   * Stored items (as chat-media.js answers them) as the node mediaNode draws,
   * or null when none is usable. Shared by a chat's show_* calls and by
   * what Cru showed in its replies (replyMedia).
   */
  function itemsMedia(sessionId, raw, caption) {
    var sid = encodeURIComponent(sessionId);
    var NAME = /^[0-9a-f]{16}([.]poster)?[.](png|jpg|gif|webp|mp4|webm|mov|mp3|wav|ogg|m4a|flac|weba)$/;
    var EMBED = /^[0-9a-f]{16}[.]embed$/;
    var num = function (v, max) { var n = Number(v); return isFinite(n) && n > 0 && n <= max ? n : 0; };
    var items = [];
    raw.forEach(function (i) {
      if (!i) return;
      var base = { caption: String(i.caption || '').slice(0, 200), filename: String(i.filename || '').slice(0, 200), size: num(i.size, 1e13) };
      if (i.kind === 'embed') {
        // A frame: either an https address that is not this site's own (a
        // frame of our own origin could act as us), or stored HTML, which
        // the frame gets as text and runs with no origin at all.
        base.kind = 'embed';
        base.title = String(i.title || '').slice(0, 200); base.provider = String(i.provider || '').slice(0, 60);
        base.w = num(i.w, 100); base.h = num(i.h, 100); base.height = num(i.height, 1200); base.width = num(i.width, 2000);
        if (i.name) {
          if (!EMBED.test(String(i.name))) return;
          base.htmlUrl = '/api/chat-media?session=' + sid + '&name=' + encodeURIComponent(i.name);
        } else {
          var u = null; try { u = new URL(String(i.src || '')); } catch (e) { u = null; }
          if (!u || u.protocol !== 'https:' || u.host === location.host) return;
          base.src = u.href;
        }
        var open = null; try { open = new URL(String(i.url || '')); } catch (e) { open = null; }
        if (open && open.protocol === 'https:') base.openUrl = open.href;
        items.push(base);
      } else if (i.kind === 'file') {
        if (!/^[0-9a-f]{16}$/.test(String(i.id || ''))) return;
        base.kind = 'file'; base.url = '/api/chat-media/file?session=' + sid + '&id=' + i.id;
        items.push(base);
      } else if (['image', 'video', 'audio'].indexOf(i.kind) >= 0 && NAME.test(String(i.name || ''))) {
        base.kind = i.kind; base.url = '/api/chat-media?session=' + sid + '&name=' + encodeURIComponent(i.name);
        base.w = num(i.w, 20000); base.h = num(i.h, 20000); base.duration = num(i.duration, 1e6);
        if (i.poster && NAME.test(String(i.poster))) base.posterUrl = '/api/chat-media?session=' + sid + '&name=' + encodeURIComponent(i.poster);
        items.push(base);
      }
    });
    return items.length ? mediaNode(items, caption || '') : null;
  }

  /**
   * What Cru showed in one of its replies (voice/reply-media.js), drawn as a
   * chat's: the items of its media session [sessionId] ('cru-voice'). Cards
   * are Cru's own and are not drawn here.
   */
  function replyMedia(sessionId, items) {
    var list = (Array.isArray(items) ? items : []).filter(function (i) { return i && i.kind !== 'card'; });
    // As Android's MediaGroup: pictures, clips and frames share one row; sounds and files are stacked after it.
    var visual = list.filter(function (i) { return i.kind === 'image' || i.kind === 'video' || i.kind === 'embed'; });
    var rest = list.filter(function (i) { return visual.indexOf(i) < 0; });
    var nodes = [itemsMedia(sessionId, visual, '')].concat(rest.map(function (i) { return itemsMedia(sessionId, [i], ''); })).filter(Boolean);
    if (nodes.length < 2) return nodes[0] || null;
    var box = el('div', 'wg-reply-media'); box.style.cssText = 'display:flex;flex-direction:column;gap:8px;min-width:0';
    nodes.forEach(function (n) { box.appendChild(n); });
    return box;
  }
  window.CrundiWidgets = {
    configure: function (o) { for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) cfg[k] = o[k]; injectStyles(); },
    setProject: function (alias) {
      if (alias === project) return Promise.resolve();
      project = alias || '';
      // A global widget belongs to every project, so its chip is not torn down
      // when the project changes: it is a running frame, and whatever it was
      // doing (a timer counting, a sound about to play) would be lost with it.
      Object.keys(chipNodes).forEach(function (id) { var w = byId(id); if (!w || !w.global) dropChip(id); });
      widgets = widgets.filter(function (w) { return w.global; }); cellSig = null; chipValues = {}; chipTones = {}; closePop(); tabState.selected = ''; tabState.failed = {}; tabState.stripAt = ''; listErr = null; return refresh(); },
    refresh: refresh,
    list: function () { return widgets.slice(); },
    /** Ids of the widgets that are workbench panes right now. */
    cellIds: function () { return widgets.filter(function (w) { return placeOf(w) === 'cell'; }).map(function (w) { return w.id; }); },
    /** This project's list has been read (until then its panes are not known, which is not the same as having none). */
    known: function () { return cellSig !== null && !listErr; },
    get: byId,
    handleEvent: handleEvent,
    cellHeadHtml: cellHeadHtml,
    mountCell: mountCell,
    destroyIn: function (root) { views.slice().forEach(function (v) { if (root.contains(v.root)) v.destroy(); }); },
    syncDock: syncDock,
    inlineNode: inlineNode,
    shotsNode: shotsNode,
    mediaNode: mediaNode,
    toolMedia: toolMedia,
    replyMedia: replyMedia,
    soundCard: soundCard,
    setChipHost: function (n) { chipEl = n; if (chipEl) chipEl.classList.add('wf-chips'); renderChips(); },
    /** The top bar's chips: how many there are, how many fit (the rest fold, their frames removed), their rows. */
    chipCount: function () { return chipEl ? chipEl.querySelectorAll(':scope > .wf-chip').length : 0; },
    setChipRoom: function (n) { var r = Math.max(0, Number(n) || 0); if (r !== chipRoom) { chipRoom = r; } applyChipRoom(); },
    chipRows: chipRows,
    /** A native chip's face in each row's [data-wf-face] slot under root (the phone's More sheet, the fold's menu), drawn
     * once per slot; the slots' faces of rows drawn again are destroyed first by the caller (destroyIn). */
    mountChipFaces: function (root) {
      if (!root || !nativeOn()) return;
      root.querySelectorAll('[data-wf-face]').forEach(function (slot) {
        if (slot._wgView && !slot._wgView.destroyed) return;
        var id = slot.getAttribute('data-wf-face');
        if (!byId(id)) return;
        // A face that comes up empty gives way to the row's labelled value (data-wf-face-alt), as in the top bar.
        var alt = slot.parentNode ? slot.parentNode.querySelector('[data-wf-face-alt]') : null;
        slot._wgView = createView(slot, {
          project: project, id: id, frame: 'chipbar', chip: true,
          onSize: function (wd) {
            var empty = !wd;
            if (slot.classList.contains('wf-chip-row__face--none') !== empty) slot.classList.toggle('wf-chip-row__face--none', empty);
            if (alt && alt.hidden === empty) alt.hidden = !empty;
          }
        });
      });
    },
    openChip: function (id) { if (byId(id)) openPop(id); },
    mountPicker: mountPicker,
    mountTab: mountTab,
    unmountTab: unmountTab,
    selectInTab: function (id) { tabState.selected = id; tabState.pane = ''; if (tabState.el && tabState.el.isConnected) selectInTab(id); },
    /** A pane's "…" rows that act on its widget (the page's actions widget-move and widget-keep). */
    moveMenu: function (trigger, id, back) { var w = byId(id); openMove(trigger, id, null, back || null, back && w ? w.title : ''); },
    toggleKeep: function (id) { var w = byId(id); if (w) return userPatch(id, { pinned: !kept(w) }); },
    /** A native widget's "Mute sounds" (the page's action widget-mute): on this device. -> muted */
    toggleMute: function (id) { return toggleMute(id); },
    reload: reload,
    close: function (id) { return userPatch(id, { closed: true }); },
    userPatch: userPatch,
    SLOT_LABEL: SLOT_LABEL
  };
})();
