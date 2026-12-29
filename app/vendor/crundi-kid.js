/**
 * crundi-kid.js — what the shell shows over every tab because of kid mode and the PIN (docs/build/redesign-7c.md, 2.3 and
 * 2.4): the parent's kid mode card, the same as a note in Cru's own screen on a phone, and the PC lock's screen.
 * window.CrundiKid. Its styles are the kid- rules of src/design-system/kid.css.
 *
 *   CrundiKid.line(st, now) -> "On the PC, farhan-pc · 12 min, +15 added · Letters · paused" (Android's kidLine, KidCard.kt)
 *   CrundiKid.frames({ post(path, body), openAsk(), host }) -> { put(st), note(host) -> undo }
 *     host: where the card stands (the page's .shl-notices). put(null) or put({ on: false }): the card goes. note(host): the same
 *     frame in Cru's screen or in Settings, while it is there.
 *   CrundiKid.lock({ post(path, body), onOpen(st) }) -> { put(st), isOn() }
 *
 * Nothing here ticks but the minute: one timer, set for the next one, and only what reads differently is written.
 */
(function () {
  'use strict';
  if (window.CrundiKid) return;

  function DS() { return window.CrundiDS; }
  function h(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; }
  function put(n, text) { if (n.textContent !== text) n.textContent = text; }
  function show(n, on) { if (n.hidden === !!on) n.hidden = !on; }
  function glyph(name) { var t = h('span'); t.innerHTML = DS().ic(name); return t.firstChild; }
  function why(e) { return String((e && e.message) || e || 'That did not work'); }
  function button(cls, label, icon, fn) {
    var b = h('button', cls);
    b.type = 'button';
    if (icon) b.appendChild(glyph(icon));
    var spin = h('span', 'ds-spin'); spin.setAttribute('aria-hidden', 'true'); b.appendChild(spin);
    var w = h('span', '', label); b.appendChild(w);
    b.say = function (t) { put(w, t); };
    b.addEventListener('click', function (e) { e.stopPropagation(); fn(b); });
    return b;
  }

  function minutes(st, now) { return st && st.on && st.since > 0 ? Math.max(0, Math.floor(((now || Date.now()) - st.since) / 60000)) : 0; }
  // Where the kid screen runs (st.screen, capability 'voice-kid-screen'): the same words as src/voice/kid-screen.js screenWhere.
  function where(st) {
    var sc = (st && st.screen) || {}, dev = String(sc.device || '').trim();
    return sc.kind === 'pc' ? (dev ? 'On the PC, ' + dev : 'On the PC') : sc.kind === 'web' ? 'In a browser' : '';
  }
  function line(st, now) {
    return [where(st), minutes(st, now) + ' min' + (st.extraMinutes > 0 ? ', +' + st.extraMinutes + ' added' : ''), st.playing || '', st.paused ? 'paused' : ''].filter(Boolean).join(' · ');
  }

  // ─── The card, and Cru's note ───

  var FOLD = 'crundi_kid_folded';
  function foldGet() { try { return sessionStorage.getItem(FOLD) === '1'; } catch (e) { return false; } }
  function foldPut(on) { try { if (on) sessionStorage.setItem(FOLD, '1'); else sessionStorage.removeItem(FOLD); } catch (e) { /* private mode */ } }

  function frames(o) {
    var st = null, card = null, notes = [], timer = 0, folded = foldGet(), failed = '', going = false;

    /** One at a time: a second press while the first is on its way does nothing (two of "Add 15 min" are 30). */
    async function act(b, path, body) {
      if (going) return;
      going = true;
      b.setAttribute('aria-busy', 'true');
      failed = '';
      paint();
      try {
        var d = await o.post(path, body);
        if (!d || d.ok === false) throw new Error((d && d.error) || 'That did not work');
      } catch (err) { failed = why(err); paint(); }
      going = false;
      b.removeAttribute('aria-busy');
    }
    /** The frame: made once, then only what reads differently is written. `inside`: Cru's note, which does not fold. */
    function build(inside) {
      var root = h('div', 'ds kid-card' + (inside ? ' kid-card--note' : ''));
      root.setAttribute('role', 'status');
      var pill = null, box = h('div', 'kid-box'), top = h('div', 'kid-top'), dot = h('span', 'kid-dot'), l = h('div', 'kid-line');
      top.appendChild(dot);
      top.appendChild(h('span', 'kid-name', 'Kid mode is on'));
      if (!inside) {
        var up = h('button', 'ds-ib ds-ib--row');
        up.type = 'button'; up.title = 'Fold'; up.setAttribute('aria-label', 'Fold the kid mode card'); up.setAttribute('aria-expanded', 'true');
        up.appendChild(glyph('chevron-up'));
        up.addEventListener('click', function () { fold(true); });
        top.appendChild(up);
      }
      box.appendChild(top); box.appendChild(l);
      var ask = h('div', 'ds-alert ds-alert--info kid-ask'), at = h('span', 'ds-alert__t');
      var ai = glyph('message-square'); if (ai) ai.classList.add('ds-alert__ic');
      if (ai) ask.appendChild(ai);
      ask.appendChild(at);
      var see = button('ds-btn ds-btn--sm ds-alert__act', 'Open', '', function (b) { if (o.openAsk) o.openAsk(b); });
      ask.appendChild(see);
      box.appendChild(ask);
      var row = h('div', 'kid-acts'), sm = 'ds-btn ds-btn--sm';
      var pause = button(sm, 'Pause', '', function (b) { return act(b, '/api/voice/kid/pause', { paused: !(st && st.paused) }); });
      row.appendChild(pause);
      row.appendChild(button(sm, 'Add 15 min', '', function (b) { return act(b, '/api/voice/kid/time', { minutes: 15 }); }));
      row.appendChild(button(sm + ' ds-btn--danger', 'End kid mode', '', async function (b) {
        if (await DS().ask({ title: 'End kid mode on the kid screen now?', confirm: 'End kid mode', danger: true })) act(b, '/api/voice/kid/end', {});
      }));
      box.appendChild(row);
      var err = h('div', 'kid-err'); err.setAttribute('role', 'alert'); box.appendChild(err);
      root.appendChild(box);
      if (!inside) {
        pill = h('button', 'kid-pill');
        pill.type = 'button'; pill.setAttribute('aria-expanded', 'false'); pill.setAttribute('aria-label', 'Show the kid mode card');
        var pd = h('span', 'kid-dot'), pt = h('span', '');
        pill.appendChild(pd); pill.appendChild(pt);
        pill.addEventListener('click', function () { fold(false); });
        root.appendChild(pill);
      }
      return { el: root, put: function () {
        var asks = Array.isArray(st.asks) ? st.asks : [], off = !!st.paused;
        [dot, pd].forEach(function (x) { if (x && x.classList.contains('is-off') !== off) x.classList.toggle('is-off', off); });
        put(l, line(st));
        show(ask, asks.length > 0);
        put(at, asks.length ? 'Asking you: ' + (asks[0].title || '') : '');
        pause.say(off ? 'Resume' : 'Pause');
        show(err, !!failed);
        put(err, failed);
        if (pill) { put(pt, 'Kid mode · ' + minutes(st) + ' min'); show(pill, folded); show(box, !folded); }
      } };
    }
    function fold(on) {
      folded = on; foldPut(on); paint();
      var to = card && card.el.querySelector(on ? '.kid-pill' : '.kid-top .ds-ib');
      if (to) to.focus({ preventScroll: true });
    }
    /** Cru's or Settings' note, made when there is something to say. */
    function raise(n) {
      if (!st || n.el) return;
      var f = build(true);
      n.el = f.el; n.put = f.put;
      n.put(); n.host.appendChild(n.el);
    }
    function paint() { if (!st) return; if (card) card.put(); notes.forEach(function (n) { if (n.put) n.put(); }); }
    function tick() {
      clearTimeout(timer);
      if (!st || !st.since) return;
      timer = setTimeout(function () { paint(); tick(); }, 60000 - ((Date.now() - st.since) % 60000) + 50);
    }
    return {
      put: function (next) {
        st = next && next.on ? next : null;
        if (!st) {
          failed = '';
          clearTimeout(timer);
          if (card) { card.el.remove(); card = null; }
          notes.forEach(function (n) { if (n.el) n.el.remove(); n.el = n.put = null; });
          return;
        }
        if (!card) { card = build(false); card.put(); (o.host || document.body).appendChild(card.el); }
        notes.forEach(raise);
        paint(); tick();
      },
      /** The same frame in Cru's own screen, which covers the card on a phone, and in Settings' kid mode page. */
      note: function (host) {
        notes = notes.filter(function (n) { if (n.host === host && n.el) n.el.remove(); return n.host !== host; });
        var n = { host: host, el: null, put: null };
        notes.push(n);
        raise(n);
        return function () { if (n.el) n.el.remove(); notes = notes.filter(function (x) { return x !== n; }); };
      },
    };
  }

  // ─── The PC lock's screen ───
  //
  // Full: the clock, the PIN and a keypad on the page's own ground. Screen visible: the app stays in view, a strip at the
  // foot asks for the PIN, and a clear sheet over the rest takes every press.

  function lock(o) {
    var st = null, el = null, timer = 0, input = null, err = null, clock = null, date = null, busy = false;

    async function enter() {
      var v = input.value.trim();
      if (!v || busy) return;
      busy = true;
      var d = null;
      try { d = await o.post('/api/lock/unlock', { pin: v }); } catch (e) { d = { ok: false, error: why(e) }; }
      busy = false;
      if (!el) return;
      input.value = '';
      if (d && d.ok) { o.onOpen(d); return; }
      put(err, (d && d.error) || 'That did not work');
      input.focus();
    }
    function key(k) {
      var b = h('button', 'ds-btn', /^\d$/.test(k) ? k : '');
      b.type = 'button';
      if (k === 'del') { b.appendChild(glyph('chevron-left')); b.setAttribute('aria-label', 'Delete the last digit'); }
      if (k === 'ok') { b.appendChild(glyph('check')); b.setAttribute('aria-label', 'Unlock'); }
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        if (k === 'ok') { enter(); return; }
        if (k === 'del') input.value = input.value.slice(0, -1); else if (input.value.length < 8) input.value += k;
        put(err, '');
        input.focus();
      });
      return b;
    }
    function build(visible) {
      el = h('div', 'ds kid-lock' + (visible ? ' kid-lock--visible' : ''));
      el.id = 'pc-lock';      // every key and click outside this, and outside Cru, goes nowhere while it is up
      el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Locked');
      var f = DS().field({ kind: 'secret', numeric: true, max: 8, label: 'PIN', placeholder: 'PIN' });
      input = f.input || f.querySelector('input');
      err = h('div', 'kid-err'); err.setAttribute('role', 'alert');
      input.addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); enter(); } else put(err, ''); });
      if (visible) {
        clock = date = null;
        var bar = h('div', 'kid-strip');
        bar.appendChild(glyph('lock')); bar.appendChild(h('span', 'kid-name', 'Locked'));
        bar.appendChild(f); bar.appendChild(button('ds-btn', 'Unlock', '', enter)); bar.appendChild(err);
        el.appendChild(bar);
      } else {
        clock = h('div', 'kid-clock'); date = h('div', 'kid-date');
        var pad = h('div', 'kid-pad');
        ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'ok'].forEach(function (k) { pad.appendChild(key(k)); });
        [clock, date, f, pad, err, h('div', 'kid-hint', 'Say Hey Cru to talk to Cru')].forEach(function (x) { el.appendChild(x); });
      }
      el.addEventListener('mousedown', function (e) {
        if (!(e.target.closest && e.target.closest('button, .ds-field'))) e.preventDefault();
        setTimeout(function () { if (el) input.focus(); }, 0);
      });
      document.body.appendChild(el);
      setTimeout(function () { if (el) input.focus(); }, 50);
    }
    function tick() {
      clearTimeout(timer);
      if (!clock) return;
      var n = new Date();
      put(clock, DS().dateText(n, { now: n }));      // 13:40, and under it Wednesday 23 December
      put(date, n.toLocaleDateString('en-GB', { weekday: 'long' }) + ' ' + n.getDate() + ' ' + n.toLocaleDateString('en-GB', { month: 'long' }));
      timer = setTimeout(tick, 60000 - (n.getSeconds() * 1000 + n.getMilliseconds()) + 20);   // the next minute
    }
    return {
      isOn: function () { return !!st; },
      put: function (next) {
        var was = st ? st.mode === 'visible' : null;
        st = next && next.on ? next : null;
        var is = st ? st.mode === 'visible' : null;
        if (st && el && was === is) return;
        clearTimeout(timer);
        if (el) { el.remove(); el = null; }
        if (!st) return;
        build(is);
        tick();
      },
    };
  }

  window.CrundiKid = { frames: frames, lock: lock, line: line, minutes: minutes };
})();
