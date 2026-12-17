/**
 * crundi-chat-homepool.js — a homepool request answered in the chat (docs/build/redesign-3.md, 1.5, 2.6 and 3.14;
 * H2, H3; capability 'homepool-in-chat').
 *
 * When a chat asks for homepool access (the MCP tools homepool_request and homepool_browser), the server puts an
 * entry of kind 'homepool' in that chat: { id, requestId, req: { kind, name, networks, reason, project },
 * networks: [{ id, name }], status, decided: { by, key: { networks, expiresAt, dailyCapMb, fallbackToServer } } }.
 * The transcript hands it here and draws what comes back:
 *
 *   CrundiChatCards.homepool(entry, ctx) -> an element     ctx: { apiFetch, toast, caps, patch(entry) }
 *
 * Pending, it is a card: what is asked and why, the limits the owner can set before approving (as Settings ›
 * Homepool's "Change and approve" has them: networks, expiry, a daily cap, the server as a fallback; for the browser
 * kind, this chat or its whole project), then Approve and Refuse. Answered (here, in Settings or in "Things waiting
 * on you"), it is one line, and the server's patch makes it so in every place at once.
 *
 * Pure helpers, held to scripts/fixtures/homepool-card.json with Android's HomepoolCard.kt (HomepoolWords):
 *   CrundiChatCards.homepoolTitle(req)                  the card's title by kind
 *   CrundiChatCards.homepoolUntil(atMs, nowMs)          "14:00", "Fri 14:00", "14 Dec 14:00", "14 Dec 2027"
 *   CrundiChatCards.homepoolAnswered(entry, nowMs)      the answered line
 *
 * Nothing runs on a clock. What the owner set on a card waiting for an answer is kept by its request while the
 * page lives, so the transcript may draw the card again without losing it.
 */
(function () {
  'use strict';

  var EXPIRY = [['1h', '1 hour', 3600e3], ['1d', '1 day', 86400e3], ['7d', '7 days', 7 * 86400e3], ['30d', '30 days', 30 * 86400e3], ['never', 'Never', 0]];
  var PLACES = { settings: ' in Settings', approvals: ' in Things waiting on you' };
  var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  // ─── Words (pure) ───

  function homepoolTitle(req) {
    var r = req || {};
    if (r.kind === 'software') return 'This chat asks for a software key “' + (r.name || 'software') + '”';
    if (r.kind === 'project') return 'This chat asks for access for its whole project';
    if (r.kind === 'browser') return 'This chat asks to browse through the PC browser’s homepool tabs';
    return 'This chat asks for access';
  }

  function two(n) { return (n < 10 ? '0' : '') + n; }
  function dayStart(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); }

  /** Until when, in local time: the time today, the weekday and time within six days, else the date (and year). */
  function homepoolUntil(atMs, nowMs) {
    var at = new Date(Number(atMs)), now = new Date(Number(nowMs));
    var hm = two(at.getHours()) + ':' + two(at.getMinutes());
    var days = Math.round((dayStart(at) - dayStart(now)) / 86400e3);
    if (days === 0) return hm;
    if (days > 0 && days <= 6) return DAYS[at.getDay()] + ' ' + hm;
    if (at.getFullYear() !== now.getFullYear()) return at.getDate() + ' ' + MONTHS[at.getMonth()] + ' ' + at.getFullYear();
    return at.getDate() + ' ' + MONTHS[at.getMonth()] + ' ' + hm;
  }

  function names(ids, choices) {
    var list = (ids || []).map(function (id) {
      var c = (choices || []).filter(function (n) { return n && n.id === id; })[0];
      return (c && c.name) || id;
    });
    if (list.length < 2) return list.join('');
    return list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1];
  }

  /** The answered line: "Homepool access approved, through Home Wi-Fi, until Fri 14:00", then where, when not here (3.14). */
  function homepoolAnswered(entry, nowMs) {
    var e = entry || {};
    var d = e.decided || {};
    var where = PLACES[d.by] || '';
    if (e.status === 'refused') return 'Homepool request refused' + where;
    if (e.status !== 'approved') return '';
    var req = e.req || {};
    if (req.kind === 'browser') return 'Homepool browsing approved' + where;
    var k = d.key || {};
    var head = req.kind === 'software' ? 'Homepool key “' + (req.name || 'software') + '” approved' : 'Homepool access approved';
    var s = head;
    var through = names(k.networks, e.networks);
    if (through) s += ', through ' + through;
    if (k.expiresAt) s += ', until ' + homepoolUntil(k.expiresAt, nowMs);
    return s + (where && s !== head ? ',' : '') + where;
  }

  // ─── The look (the chat's prefix; only what the design system does not already draw) ───

  var CSS = [
    '.cc-hp{display:flex;flex-direction:column;gap:var(--s-2,8px)}',
    '.cc-hp__head{display:flex;align-items:center;gap:6px;font-size:12px;line-height:1.5;color:var(--t3)}',
    '.cc-hp__head>.ic{width:13px;height:13px}',
    '.cc-hp__why{margin:0;font-size:12.5px;line-height:1.55;color:var(--t2);overflow-wrap:anywhere}',
    '.cc-hp__lims{display:flex;flex-direction:column;gap:var(--s-2,8px)}',
    '.cc-hp__lim{display:flex;flex-direction:column;align-items:flex-start;gap:var(--s-1,4px);min-width:0;max-width:100%}',
    '.cc-hp__lbl{font-size:12px;line-height:1.5;color:var(--t3)}',
    '.cc-hp__lim>.ds-seg{flex-wrap:wrap;max-width:100%}',
    '.cc-hp__cap{width:100%;max-width:240px}',
    '.cc-hp__cap .cc-hp__mb{font:400 12px/1 var(--mono);color:var(--t3)}',
    '.cc-hp__sw{display:flex;align-items:center;gap:var(--s-2,8px);width:100%;min-height:32px;margin:0;padding:0;border:0;background:none;color:var(--t1);font:400 13px/1.5 var(--sans);text-align:left;cursor:pointer;-webkit-appearance:none;appearance:none}',
    '.cc-hp__sw>span:first-child{flex:1;min-width:0}',
    '.cc-hp__sw:focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:var(--r-ctl,8px)}',
    '.cc-hp__acts{display:flex;align-items:center;flex-wrap:wrap;gap:var(--s-2,8px);margin-top:var(--s-1,4px)}',
    '.cc-hp__note{font-size:12px;line-height:1.5;color:var(--t3)}',
    '.cc-hp__note.is-bad{color:var(--bad)}',
    '.cc-hp--done{flex-direction:row;align-items:flex-start;gap:6px}',
    '.cc-hp--done>.ic{flex:none;width:13px;height:13px;margin-top:calc((1.5em - 13px) / 2);color:var(--t3)}',
    '@media (pointer: coarse){.cc-hp__sw{min-height:44px}}'
  ].join('\n');
  function ensureCss() {
    if (document.getElementById('cc-hp-css')) return;
    var s = document.createElement('style');
    s.id = 'cc-hp-css';
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  function ic(name, cls) { return window.CrundiDS && window.CrundiDS.ic ? window.CrundiDS.ic(name, cls) : ''; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  // ─── The card ───

  var drafts = {};   // requestId -> what the owner set on its card so far

  function draftOf(e) {
    var id = e.requestId;
    if (drafts[id]) return drafts[id];
    var choices = (e.networks || []).map(function (n) { return n.id; });
    var asked = ((e.req && e.req.networks) || []).filter(function (n) { return choices.indexOf(n) >= 0; });
    drafts[id] = { networks: asked.length ? asked : (choices.indexOf('server') >= 0 ? ['server'] : choices.slice(0, 1)), expiry: 'never', cap: '', fallback: false, scope: 'chat', busy: '', error: '' };
    return drafts[id];
  }

  function capValid(v) { return /^\s*\d{0,7}\s*$/.test(String(v || '')); }

  function render(card, e, ctx) {
    if (e.status && e.status !== 'pending') {
      // Answered: the plain one-line row with no frame, as an answered permission or question is (F7).
      dropMenu(card);
      card.className = 'cc-ansline cc-hp cc-hp--done';
      card.setAttribute('data-hp-req', e.requestId || '');
      var line = esc(homepoolAnswered(e, Date.now()));
      if (card.getAttribute('data-hp-line') !== line) {
        card.setAttribute('data-hp-line', line);
        card.innerHTML = ic('homepool') + '<span>' + line + '</span>';
      }
      delete drafts[e.requestId];
      return;
    }
    card.removeAttribute('data-hp-line');
    var d = draftOf(e);
    var req = e.req || {};
    var browser = req.kind === 'browser';
    var h = '<div class="cc-hp__head">' + ic('homepool') + '<span>Homepool</span></div>'
      + '<div class="ds-card__title">' + esc(homepoolTitle(req)) + '</div>'
      + (req.reason ? '<p class="cc-hp__why">' + esc(req.reason) + '</p>' : '');
    h += '<div class="cc-hp__lims">';
    if (browser) {
      h += '<div class="cc-hp__lim"><span class="cc-hp__lbl" id="' + card.id + '-scope">For</span>'
        + '<div class="ds-seg" role="radiogroup" aria-labelledby="' + card.id + '-scope">'
        + [['chat', 'This chat'], ['project', 'The whole project']].map(function (s) {
          return '<button type="button" class="ds-seg__item" role="radio" data-hp-scope="' + s[0] + '" aria-checked="' + (d.scope === s[0] ? 'true' : 'false') + '">' + s[1] + '</button>';
        }).join('') + '</div></div>';
    } else {
      var exp = EXPIRY.filter(function (x) { return x[0] === d.expiry; })[0] || EXPIRY[EXPIRY.length - 1];
      h += '<div class="cc-hp__lim"><span class="cc-hp__lbl" id="' + card.id + '-nets">Networks</span>'
        + '<div class="ds-seg" role="group" aria-labelledby="' + card.id + '-nets">'
        + (e.networks || []).map(function (n) {
          var on = d.networks.indexOf(n.id) >= 0;
          return '<button type="button" class="ds-seg__item" role="checkbox" data-hp-net="' + esc(n.id) + '" aria-checked="' + (on ? 'true' : 'false') + '">' + esc(n.name || n.id) + '</button>';
        }).join('') + '</div></div>'
        + '<div class="cc-hp__lim"><span class="cc-hp__lbl" id="' + card.id + '-exp">Expires</span>'
        + '<button type="button" class="ds-pill ds-pill--select" data-hp-exp aria-haspopup="menu" aria-expanded="false" aria-labelledby="' + card.id + '-exp ' + card.id + '-expv">'
        + '<span id="' + card.id + '-expv">' + esc(exp[0] === 'never' ? 'Never' : 'In ' + exp[1]) + '</span>' + ic('chevron-down', 'ds-pill__chev') + '</button></div>'
        + '<div class="cc-hp__lim"><label class="cc-hp__lbl" for="' + card.id + '-cap">Daily cap</label>'
        + '<label class="ds-field cc-hp__cap"><input class="ds-field__input" id="' + card.id + '-cap" data-hp-cap inputmode="numeric" placeholder="None" value="' + esc(d.cap) + '"'
        + (capValid(d.cap) ? '' : ' aria-invalid="true"') + '><span class="cc-hp__mb">MB</span></label></div>'
        + '<button type="button" class="cc-hp__sw" role="switch" data-hp-fb aria-checked="' + (d.fallback ? 'true' : 'false') + '">'
        + '<span>Fall back to the server</span><span class="ds-switch' + (d.fallback ? ' is-on' : '') + '" aria-hidden="true"><span class="ds-switch__knob"></span></span></button>';
    }
    h += '</div>';
    var noNet = !browser && !d.networks.length;
    var badCap = !browser && !capValid(d.cap);
    var why = noNet ? 'Pick at least one network' : badCap ? 'The daily cap is a number of megabytes' : '';
    h += '<div class="cc-hp__acts">'
      + '<button type="button" class="ds-btn ds-btn--primary ds-btn--sm" data-hp-act="approve"' + (d.busy === 'approve' ? ' aria-busy="true"' : '') + (why || (d.busy && d.busy !== 'approve') ? ' disabled' : '') + (why ? ' title="' + esc(why) + '"' : '') + '>'
      + '<span class="ds-spin" aria-hidden="true"></span>Approve</button>'
      + '<button type="button" class="ds-btn ds-btn--sm" data-hp-act="refuse"' + (d.busy === 'refuse' ? ' aria-busy="true"' : '') + (d.busy && d.busy !== 'refuse' ? ' disabled' : '') + '>'
      + '<span class="ds-spin" aria-hidden="true"></span>Refuse</button>'
      + (d.error ? '<span class="cc-hp__note is-bad" role="alert">' + esc(d.error) + '</span>' : why ? '<span class="cc-hp__note">' + esc(why) + '</span>' : '')
      + '</div>';
    card.className = 'ds-card cc-hp';
    card.setAttribute('data-hp-req', e.requestId || '');
    // Focus stays where it was across a redraw (a network toggled from the keyboard).
    var had = document.activeElement && card.contains(document.activeElement) ? keyOf(document.activeElement) : '';
    card.innerHTML = h;
    if (had) { var back = card.querySelector(had); if (back) back.focus(); }
  }

  function keyOf(el) {
    var a = ['data-hp-net', 'data-hp-scope', 'data-hp-act'];
    for (var i = 0; i < a.length; i++) if (el.hasAttribute(a[i])) return '[' + a[i] + '="' + String(el.getAttribute(a[i])).replace(/"/g, '\\"') + '"]';
    if (el.hasAttribute('data-hp-exp')) return '[data-hp-exp]';
    if (el.hasAttribute('data-hp-fb')) return '[data-hp-fb]';
    return '';
  }

  function expiryMenu(card, e, ctx, trigger) {
    var d = draftOf(e);
    var m = document.getElementById(card.id + '-menu');
    if (!m) {
      m = document.createElement('div');
      m.id = card.id + '-menu';
      m.className = 'ds ds-menu';
      m.setAttribute('role', 'menu');
      m.hidden = true;
      m.addEventListener('click', function (ev) {
        var it = ev.target.closest && ev.target.closest('[data-hp-x]');
        if (!it) return;
        var cur = card._hp || { e: e, ctx: ctx };
        draftOf(cur.e).expiry = it.getAttribute('data-hp-x');
        if (window.CrundiDS) window.CrundiDS.closeMenu();
        render(card, cur.e, cur.ctx);
      });
    }
    m.innerHTML = '<div class="ds-menu__title">Expires</div>' + EXPIRY.map(function (x) {
      var on = x[0] === d.expiry;
      return '<button type="button" class="ds-mi" role="menuitemradio" data-hp-x="' + x[0] + '" aria-checked="' + (on ? 'true' : 'false') + '">'
        + ic('check', 'ds-mi__tick') + '<span class="ds-mi__body"><span class="ds-mi__title">' + (x[0] === 'never' ? 'Never' : 'In ' + x[1]) + '</span></span></button>';
    }).join('');
    if (window.CrundiDS && window.CrundiDS.openMenu) window.CrundiDS.openMenu(trigger, m, { align: 'start' });
  }

  function decide(card, e, ctx, approve) {
    var d = draftOf(e);
    if (d.busy) return;
    var req = e.req || {};
    var changes = {};
    if (approve && req.kind === 'browser') changes = { scope: d.scope };
    else if (approve) {
      var exp = EXPIRY.filter(function (x) { return x[0] === d.expiry; })[0];
      changes = {
        networks: d.networks.slice(),
        expiresAt: exp && exp[2] ? Date.now() + exp[2] : null,
        dailyCapMb: Number(String(d.cap).trim()) || 0,
        fallbackToServer: !!d.fallback
      };
    }
    var fetchFn = ctx && ctx.apiFetch;
    if (!fetchFn) { d.error = 'This page cannot reach the server'; render(card, e, ctx); return; }
    d.busy = approve ? 'approve' : 'refuse';
    d.error = '';
    render(card, e, ctx);
    Promise.resolve(fetchFn('/api/homepool', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'request-decide', id: e.requestId, approve: !!approve, changes: changes, by: 'chat' })
    })).then(function (r) {
      if (r && r.status === 403) return { ok: false, error: 'Only the owner can answer this' };
      if (r && (r.status === 404 || r.status === 405)) return { ok: false, error: 'This server does not support it' };
      return r && r.json ? r.json().catch(function () { return { ok: false, error: 'The server answered in a way this page does not understand' }; }) : r;
    }).then(function (res) {
      d.busy = '';
      if (!res || !res.ok) { d.error = (res && res.error) || 'That could not be applied'; render(card, e, ctx); return; }
      // The server's patch draws the answer everywhere; this card need not wait for it.
      var rq = res.request || {};
      var done = Object.assign({}, e, { status: rq.status || (approve ? 'approved' : 'refused'), decided: { by: 'chat', key: approve && req.kind !== 'browser' ? { networks: changes.networks, expiresAt: changes.expiresAt || 0, dailyCapMb: changes.dailyCapMb, fallbackToServer: changes.fallbackToServer } : null } });
      if (ctx && typeof ctx.patch === 'function') { try { ctx.patch(done); } catch (err) { /* drawn below */ } }
      render(card, done, ctx);
    }, function () {
      d.busy = '';
      d.error = 'The server cannot be reached. Check the connection and try again';
      render(card, e, ctx);
    });
  }

  function dropMenu(card) {
    var m = document.getElementById(card.id + '-menu');
    if (!m) return;
    if (m.classList.contains('is-open') && window.CrundiDS && window.CrundiDS.closeMenu) window.CrundiDS.closeMenu(false);
    if (m.parentNode) m.parentNode.removeChild(m);
  }

  // One card per request, kept across paints (F52): the transcript empties an entry's row before it draws it again,
  // so a card of this request that is in no page now is that row's, and is drawn again in place, with its id (and
  // so its one expiry menu) kept. A card still in a page belongs to another view of the chat (a second panel, the
  // peek), which keeps its own. Spare cards left out of every page are dropped, with their menus.
  var seq = 0;
  var cards = {};   // requestId -> the cards drawn for it
  function cardFor(e) {
    var key = String(e.requestId || '');
    var list = key ? (cards[key] || (cards[key] = [])) : [];
    var card = null;
    for (var i = 0; i < list.length; i++) {
      if (list[i].isConnected) continue;
      if (!card) { card = list[i]; continue; }
      dropMenu(list[i]);
      list.splice(i--, 1);
    }
    if (card) return card;
    card = document.createElement('div');
    card.id = 'cc-hp-' + (++seq);
    wire(card);
    if (key) list.push(card);
    return card;
  }

  function homepool(entry, ctx) {
    var e = entry || {};
    if (typeof document === 'undefined') return null;
    ensureCss();
    var card = cardFor(e);
    card._hp = { e: e, ctx: ctx };
    render(card, e, ctx);
    return card;
  }

  function wire(card) {
    card.addEventListener('click', function (ev) {
      var t = ev.target.closest ? ev.target.closest('[data-hp-net],[data-hp-scope],[data-hp-exp],[data-hp-fb],[data-hp-act]') : null;
      if (!t || t.disabled) return;
      var e = card._hp.e, ctx = card._hp.ctx;
      var d = draftOf(e);
      if (t.hasAttribute('data-hp-net')) {
        var id = t.getAttribute('data-hp-net');
        d.networks = d.networks.indexOf(id) >= 0 ? d.networks.filter(function (x) { return x !== id; }) : d.networks.concat([id]);
        d.error = '';
        render(card, e, ctx);
      } else if (t.hasAttribute('data-hp-scope')) {
        d.scope = t.getAttribute('data-hp-scope') === 'project' ? 'project' : 'chat';
        render(card, e, ctx);
      } else if (t.hasAttribute('data-hp-exp')) {
        expiryMenu(card, e, ctx, t);
      } else if (t.hasAttribute('data-hp-fb')) {
        d.fallback = !d.fallback;
        render(card, e, ctx);
      } else if (t.hasAttribute('data-hp-act')) {
        decide(card, e, ctx, t.getAttribute('data-hp-act') === 'approve');
      }
    });
    card.addEventListener('input', function (ev) {
      if (!ev.target.hasAttribute || !ev.target.hasAttribute('data-hp-cap')) return;
      var d = draftOf(card._hp.e);
      d.cap = ev.target.value;
      // Only the parts that depend on it change while typing, so the field keeps its caret.
      ev.target.setAttribute('aria-invalid', capValid(d.cap) ? 'false' : 'true');
      var ok = capValid(d.cap) && d.networks.length;
      var a = card.querySelector('[data-hp-act="approve"]');
      if (a) { a.disabled = !ok || !!d.busy; a.title = capValid(d.cap) ? '' : 'The daily cap is a number of megabytes'; }
      var note = card.querySelector('.cc-hp__note');
      var why = !capValid(d.cap) ? 'The daily cap is a number of megabytes' : !d.networks.length ? 'Pick at least one network' : '';
      if (note && !note.classList.contains('is-bad')) { if (why) note.textContent = why; else note.remove(); }
      else if (!note && why) { var n = document.createElement('span'); n.className = 'cc-hp__note'; n.textContent = why; card.querySelector('.cc-hp__acts').appendChild(n); }
    });
  }

  window.CrundiChatCards = {
    homepool: homepool,
    homepoolTitle: homepoolTitle,
    homepoolUntil: homepoolUntil,
    homepoolAnswered: homepoolAnswered
  };
})();
