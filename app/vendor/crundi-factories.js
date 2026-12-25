/**
 * crundi-factories.js — the Factories tab (phase 7a, docs/build/redesign-7a.md 3.2 and 3.8) and the shared pieces the
 * workbench's Factory panel (crundi-factory-bench.js) uses.
 *
 * Lives outside webapp-html.js on purpose (that file is one template literal). Every screen is built from the design
 * system's components (ds- in ds.css, the builders of crundi-ds.js) and its own fac- rules in factory.css; nothing is
 * injected. The editor and the live graph come from factory-flow.js (React Flow), loaded only when one is opened; the
 * run screen with the Director's chat docked, and the Factory panel, are crundi-factory-bench.js's.
 *
 *   window.CrundiFactories.mountTab(el, ctx)    -> { show(), hide(), openRun(id), refresh() }
 *   window.CrundiFactories.mountPanel(el, ctx)  -> { load(project), destroy() }   (CrundiFactoryBench's)
 *   window.CrundiFactories.runEvent(d)          the host forwards its factoryRun / factories events
 *   window.CrundiFactories.kit                  the pieces the panel shares (see the end of this file)
 *
 * ctx: { apiFetch, toast, icon, currentProject(), projects(), flowJs, flowCss,
 *        openManagerChat(chatId) -> bool, openTab(runId), mountChat?(el, chatId, opts) }
 *
 * Nothing here runs on a clock but the shared 1 s tick of a shown live timer (D10): it starts when a running run's
 * figure is on screen and stops when none is.
 */
(function () {
  'use strict';

  // ─── Small builders: nodes only, text by textContent ───
  function DS() { return window.CrundiDS || null; }
  function make(tag, cls, parent, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    if (parent) parent.appendChild(e);
    return e;
  }
  // An icon of the one set (window.CRUNDI_ICONS through CrundiDS.ic): an svg node, or an empty text node.
  function icon(name, cls, parent) {
    var D = DS(), html = D ? D.ic(name, cls) : '';
    var node;
    if (html) { var t = document.createElement('template'); t.innerHTML = html; node = t.content.firstChild; }
    else node = document.createTextNode('');
    if (parent) parent.appendChild(node);
    return node;
  }
  function btn(label, cls, iconName, parent) {
    var b = make('button', 'ds-btn' + (cls ? ' ' + cls : ''), parent);
    b.type = 'button';
    if (iconName) icon(iconName, '', b);
    make('span', 'fac-bt', b, label);
    return b;
  }
  function ib(iconName, title, cls, parent) {
    var b = make('button', 'ds-ib' + (cls ? ' ' + cls : ''), parent);
    b.type = 'button';
    b.title = title; b.setAttribute('aria-label', title);
    icon(iconName, '', b);
    return b;
  }
  function label(b, text) { var t = b.querySelector('.fac-bt'); if (t) t.textContent = text; }
  function monoSpan(text, parent, cls) { return make('span', 'ds-mono' + (cls ? ' ' + cls : ''), parent, text); }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }
  function onPhone() { return !!(window.matchMedia && window.matchMedia('(max-width: 640px)').matches); }
  // Opened from the keyboard (a key went down since the last press of a pointer): a form's first field takes the
  // focus. Opened by a tap on the phone, nothing is focused: no ring, and no keyboard thrown up.
  var byKeys = false;
  document.addEventListener('keydown', function () { byKeys = true; }, true);
  document.addEventListener('pointerdown', function () { byKeys = false; }, true);
  function focusFirst() { return byKeys || !onPhone(); }

  async function getJson(ctx, path) { var r = await ctx.apiFetch(path); return r.json(); }
  async function post(ctx, path, body) { var r = await ctx.apiFetch(path, { method: 'POST', body: JSON.stringify(body) }); return r.json(); }
  function safe(p, fallback) { return p.catch(function (e) { return fallback !== undefined ? fallback : { ok: false, error: e && e.message }; }); }

  // The factories list, as last fetched: the start form and the trigger dialog open drawn from it at once.
  var facCache = null;
  function factoryList(ctx) {
    return safe(getJson(ctx, '/api/factories')).then(function (j) {
      if (j && Array.isArray(j.factories)) { facCache = j.factories; return { ok: true, factories: j.factories }; }
      return { ok: false, error: (j && j.error) || 'Could not load the factories' };
    });
  }
  /** The list now: the one kept (fetched again behind it, for next time), else fetched before the dialog opens. */
  function factoriesNow(ctx) {
    if (facCache) { var have = facCache; factoryList(ctx); return Promise.resolve({ ok: true, factories: have }); }
    return factoryList(ctx);
  }

  // ─── Times and figures ───
  function two(n) { return (n < 10 ? '0' : '') + n; }
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function hm(d) { return two(d.getHours()) + ':' + two(d.getMinutes()); }
  function dayWord(t) {
    var d = new Date(t), now = new Date();
    var start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    if (t >= start) return 'Today';
    if (t >= start - 86400000) return 'Yesterday';
    return d.getDate() + ' ' + MONTHS[d.getMonth()];
  }
  /** "Today 19:42" / "12 Dec 03:10". */
  function when(iso) { var t = Date.parse(iso || ''); return t ? dayWord(t) + ' ' + hm(new Date(t)) : ''; }
  function ago(iso) {
    var t = Date.parse(iso || ''); if (!t) return '';
    var s = Math.max(0, (Date.now() - t) / 1000);
    if (s < 60) return 'just now'; if (s < 3600) return Math.floor(s / 60) + ' min ago'; if (s < 86400) return Math.floor(s / 3600) + ' h ago';
    var d = Math.floor(s / 86400); return d === 1 ? 'yesterday' : d + ' days ago';
  }
  function elapsed(ms) { var D = DS(); if (D) return D.elapsed(ms); var s = Math.floor(ms / 1000); return Math.floor(s / 60) + ':' + two(s % 60); }
  function money(n) { return typeof n === 'number' && isFinite(n) ? '$' + n.toFixed(2) : ''; }
  function size(b) { if (!b) return '0'; var u = ['B', 'KB', 'MB', 'GB']; var i = Math.min(3, Math.floor(Math.log(b) / Math.log(1024))); return (b / Math.pow(1024, i)).toFixed(i ? 1 : 0) + ' ' + u[i]; }

  // ─── Runs: words, dots and figures (view when the server sends it, today's fields otherwise) ───
  var LIVE = ['starting', 'running', 'waiting', 'paused', 'crashed', 'finishing'];
  var STATUS = { starting: 'Starting', running: 'Running', waiting: 'Waiting on you', paused: 'Paused', crashed: 'Crashed', finishing: 'Finished: your decision', finished: 'Finished', stopped: 'Stopped', failed: 'Failed' };
  var WAITING = { ask: 'A question for you', cap: 'Reached its limit', manager: 'The Director is talking to you', paused: 'Paused', usage: 'Paused: usage limit' };
  function isLive(run) { return LIVE.indexOf(run.status) >= 0; }
  function statusWord(run) {
    if (run.status === 'running' && run.waitingOn) return WAITING[run.waitingOn] || STATUS.running;
    return STATUS[run.status] || String(run.status || '');
  }
  /** The one word of a live run where there is room for no more (a saved factory's row): its status, never what it waits for. */
  function liveWord(run) {
    if (run.status === 'running' && run.waitingOn) return run.waitingOn === 'paused' || run.waitingOn === 'usage' ? STATUS.paused : STATUS.waiting;
    return STATUS[run.status] || STATUS.running;
  }
  /**
   * The run's dot: green while it runs, amber when it waits on you, --t3 when over, --bad when it failed. It pulses
   * (live) only while somebody works (the server's view.working); a run with only a Wait out, or an older server
   * that does not say, has a still one (nothing animates on an idle screen).
   */
  function runDot(run) {
    var v = run.view || {};
    if (run.status === 'crashed' || run.status === 'failed' || v.lineTone === 'bad') return { dot: 'bad' };
    if (run.status === 'paused' || (run.status === 'running' && (run.waitingOn === 'paused' || run.waitingOn === 'usage'))) return { dot: 'parked' };
    if (run.status === 'waiting' || run.status === 'finishing' || v.lineTone === 'warn' || (run.status === 'running' && run.waitingOn)) return { dot: 'warn' };
    if (run.status === 'running' || run.status === 'starting') return { dot: 'ok', live: v.working === true };
    return { dot: 'idle' };
  }
  /** One line for a run's row: the server's view.line, or today's words. */
  function runLine(run) {
    var v = run.view || {};
    if (v.line) return { text: v.line, tone: v.lineTone === 'warn' || v.lineTone === 'bad' ? v.lineTone : '' };
    if (isLive(run)) return { text: statusWord(run) + (run.task ? ', ' + run.task : ''), tone: run.status === 'crashed' ? 'bad' : run.waitingOn || run.status === 'waiting' || run.status === 'finishing' ? 'warn' : '' };
    var how = run.outcome && run.outcome.how;
    return { text: how ? statusWord(run) + ': ' + how : statusWord(run) + (run.task ? ', ' + run.task : ''), tone: run.status === 'failed' ? 'bad' : '' };
  }
  function runShort(run) { return run.short || (run.view && run.view.short) || ''; }
  /** { ms, since } — the run's time so far: since (a live clock) while it runs, else a still figure. */
  function runTime(run) {
    var f = run.view && run.view.figures;
    if (f) return { ms: f.elapsedMs || 0, since: typeof f.since === 'number' ? f.since : null };
    var a = Date.parse(run.createdAt || ''), b = Date.parse(run.updatedAt || '');
    if (!a) return { ms: 0, since: null };
    if (run.status === 'running' || run.status === 'starting') return { ms: Date.now() - a, since: a };
    return { ms: Math.max(0, (b || a) - a), since: null };
  }
  function runCost(run) {
    var f = run.view && run.view.figures;
    if (f && typeof f.costUsd === 'number') return f.costUsd;
    return run.usage && typeof run.usage.costUsd === 'number' ? run.usage.costUsd : null;
  }

  // ─── The page's one shared tick (D10, CrundiDS.tick): only while a live timer is on screen ───
  /** Ask the tick to keep root's [data-ds-since] figures current; it stops by itself when none shows. */
  function tick(root) { var D = DS(); if (D && D.tick && root) D.tick(root); }

  // ─── Events from the host (factoryRun / factories SSE) ───
  var listeners = [];
  function runEvent(d) { listeners.slice().forEach(function (fn) { try { fn(d || {}); } catch (e) { /* a view's problem */ } }); }
  function onEvent(fn) { listeners.push(fn); return function () { listeners = listeners.filter(function (x) { return x !== fn; }); }; }

  // What the server can do (its handshake), asked once.
  var capsAsked = null;
  function serverCaps(ctx) {
    if (!capsAsked) capsAsked = getJson(ctx, '/api/handshake').then(function (hs) { return (hs && hs.server && hs.server.capabilities) || []; }).catch(function () { capsAsked = null; return []; });
    return capsAsked;
  }

  // The owner's worker PCs, offered in the editor's "Runs on" fields; null when there are none to offer.
  function fetchWorkers(ctx) {
    return ctx.apiFetch('/api/workers').then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j || !j.ok || !Array.isArray(j.workers)) return null;
      return j.workers.map(function (w) { return { id: w.id, name: w.name || w.id, online: !!w.online }; });
    }).catch(function () { return null; });
  }

  // ─── factory-flow.js, loaded on first use ───
  var flowLoading = null;
  function loadFlow(ctx) {
    if (window.CrundiFactoryFlow) return Promise.resolve(window.CrundiFactoryFlow);
    if (flowLoading) return flowLoading;
    flowLoading = new Promise(function (resolve, reject) {
      // Its styles first: a view drawn before them is one frame with everything out of place (F205).
      var link = document.createElement('link'); link.rel = 'stylesheet'; link.href = ctx.flowCss;
      var styled = new Promise(function (r) { link.onload = link.onerror = function () { r(); }; });
      document.head.appendChild(link);
      var s = document.createElement('script'); s.src = ctx.flowJs;
      s.onload = function () { styled.then(function () { window.CrundiFactoryFlow ? resolve(window.CrundiFactoryFlow) : reject(new Error('The factory editor did not load')); }); };
      s.onerror = function () { flowLoading = null; reject(new Error('The factory editor did not load. Check the connection and try again.')); };
      document.head.appendChild(s);
    });
    return flowLoading;
  }

  // ─── Layers: the shared dialog, menus and sheets (CrundiDS keeps focus, Esc and the scrim) ───

  /**
   * The shell's shared dialog (shl-sheet--dialog): centred on the desktop, a bottom sheet under 641 (a full-screen
   * sheet with full: true). Returns { el, body, foot, close() }. onClose runs once, however it closes.
   */
  function dialog(title, o) {
    o = o || {};
    var D = DS();
    var d = make('div', 'ds ds-sheet shl-sheet shl-sheet--dialog fac-dlg' + (o.wide ? ' fac-dlg--wide' : '') + (o.full ? ' fac-dlg--full' : '') + (o.cls ? ' ' + o.cls : ''));
    d.hidden = true;
    d.setAttribute('role', o.alert ? 'alertdialog' : 'dialog');
    d.setAttribute('aria-modal', 'true');
    make('div', 'ds-sheet__grab', d);
    var head = make('div', 'fac-dlg__head', d);
    var t = make('div', 'ds-sheet__title fac-dlg__t', head, title);
    t.id = 'fac-dlg-' + Math.random().toString(36).slice(2, 8);
    d.setAttribute('aria-labelledby', t.id);
    if (!o.alert) { var x = ib('x', 'Close', 'ds-ib--row fac-dlg__x', head); x.addEventListener('click', function () { close(); }); }
    var body = make('div', 'fac-dlg__body', d);
    var foot = make('div', 'fac-dlg__foot', d);
    document.body.appendChild(d);
    var closed = false;
    function close() { if (!d.hidden && D) D.closeSheet(); }
    // Gone when hidden (Esc, the scrim, Close): its own cleanup, then out of the page.
    var mo = new MutationObserver(function () {
      if (!d.hidden || closed) return;
      closed = true; mo.disconnect();
      if (o.onClose) { try { o.onClose(); } catch (e) { /* the caller's */ } }
      setTimeout(function () { if (d.hidden) d.remove(); }, 400);
    });
    mo.observe(d, { attributes: true, attributeFilter: ['hidden'] });
    if (D) D.openSheet(d); else d.hidden = false;
    return { el: d, title: t, body: body, foot: foot, close: close };
  }

  /** Asks once in the shared dialog: Cancel (default) and the action (danger: the --bad label, never a red fill). */
  function confirmDialog(o) {
    return new Promise(function (resolve) {
      var answered = false;
      var dl = dialog(o.title, { alert: true, cls: 'fac-ask', onClose: function () { if (!answered) resolve(false); } });
      if (o.body) make('p', 'ds-t-desc fac-ask__body', dl.body, o.body);
      var no = btn(o.no || 'Cancel', '', '', dl.foot);
      var yes = btn(o.yes || 'OK', o.danger ? 'ds-btn--danger' : 'ds-btn--primary', o.icon != null ? o.icon : o.danger ? 'trash' : '', dl.foot);
      no.addEventListener('click', function () { dl.close(); });
      yes.addEventListener('click', function () { answered = true; resolve(true); dl.close(); });
    });
  }

  /** A small form in the shared dialog: one text field. Resolves the text, or null. */
  function promptDialog(o) {
    return new Promise(function (resolve) {
      var done = false;
      var dl = dialog(o.title, { cls: 'fac-ask', onClose: function () { if (!done) resolve(null); } });
      var f = field(dl.body, o.label || '', 'input');
      f.input.value = o.value || ''; f.input.placeholder = o.placeholder || ''; f.input.maxLength = o.max || 80;
      var no = btn('Cancel', '', '', dl.foot);
      var yes = btn(o.yes || 'OK', 'ds-btn--primary', o.icon || '', dl.foot);
      no.addEventListener('click', function () { dl.close(); });
      function go() { done = true; resolve(f.input.value); dl.close(); }
      yes.addEventListener('click', go);
      f.input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); go(); } });
      setTimeout(function () { f.input.focus(); f.input.select(); }, 30);
    });
  }

  /**
   * A menu under its trigger on the desktop, a sheet on the phone. rows: [{ title, icon, desc, value, tick, danger,
   * sep, unavailable, run }]. One open at a time.
   */
  var rowsEl = null;
  function openRows(trigger, o) {
    var D = DS();
    if (!D) return;
    var sheet = onPhone();
    if (rowsEl) { var old = rowsEl; rowsEl = null; setTimeout(function () { if (old.hidden) old.remove(); }, 400); }
    var m = make('div', sheet ? 'ds ds-sheet fac-rows' : 'ds ds-menu fac-rows');
    m.hidden = true;
    m.setAttribute('role', sheet ? 'dialog' : 'menu');
    if (sheet) { m.setAttribute('aria-modal', 'true'); make('div', 'ds-sheet__grab', m); }
    m.setAttribute('aria-label', o.title || '');
    if (o.title) make('div', sheet ? 'ds-sheet__title' : 'ds-menu__title', m, o.title);
    if (o.info) make('div', sheet ? 'ds-sheet__info' : 'ds-menu__desc', m, o.info);
    (o.rows || []).forEach(function (r) {
      if (r.sep) { var s = make('div', sheet ? 'ds-sheet__sep' : 'ds-menu__sep', m); s.setAttribute('role', 'separator'); return; }
      var picked = r.tick !== undefined;
      var b = make('button', sheet ? 'ds-sheet__row' + (r.danger ? ' ds-sheet__row--danger' : '') + (r.desc ? ' ds-sheet__row--2' : '') : 'ds-mi' + (r.danger ? ' ds-mi--danger' : ''), m);
      b.type = 'button';
      b.setAttribute('role', picked ? 'menuitemradio' : 'menuitem');
      if (picked) b.setAttribute('aria-checked', r.tick ? 'true' : 'false');
      if (r.unavailable) b.setAttribute('aria-disabled', 'true');
      if (sheet) {
        if (r.icon) icon(r.icon, '', b);
        var body = make('span', 'ds-sheet__body', b, r.title);
        if (r.desc) make('span', 'ds-sheet__desc', body, r.desc);
        if (r.value) make('span', 'ds-sheet__value ds-mono', b, r.value);
        if (picked && r.tick) icon('check', 'ds-sheet__tick', b);
      } else {
        if (picked) { if (r.tick) icon('check', 'ds-mi__tick', b); else make('span', 'ds-mi__tick', b); }
        else if (r.icon) icon(r.icon, '', b);
        var mb = make('span', 'ds-mi__body', b);
        make('span', 'ds-mi__title', mb, r.title);
        if (r.desc) make('span', 'ds-mi__desc', mb, r.desc);
        if (r.value) make('span', 'ds-mi__value ds-mono', b, r.value);
      }
      b.addEventListener('click', function () {
        if (r.unavailable) return;
        if (sheet) D.closeSheet(); else D.closeMenu();
        if (r.run) { try { r.run(); } catch (e) { /* the row's own */ } }
      });
    });
    document.body.appendChild(m);
    rowsEl = m;
    if (sheet) D.openSheet(m); else D.openMenu(trigger, m, { align: o.align || 'end' });
  }

  // ─── Fields ───

  /** A label over a control: kind 'input' (ds-field), 'area' (ds-area), 'select' (the shared CrundiDS.select, never a native one), 'when' (CrundiDS.when; o.when: date, time or datetime). */
  function field(parent, text, kind, o) {
    o = o || {};
    var wrap = make('div', 'fac-fld' + (o.cls ? ' ' + o.cls : ''), parent);
    var id = 'fac-f-' + Math.random().toString(36).slice(2, 8);
    var lab = make('label', 'ds-label', wrap, text);
    if (kind !== 'select' && kind !== 'when') lab.htmlFor = id;
    if (o.req) make('span', 'fac-fld__req', lab, 'required');
    var input, box = null;
    if (kind === 'area') {
      input = make('textarea', 'ds-area' + (o.side ? ' ds-area--side' : ''), wrap);
      input.rows = o.rows || 2;
    } else if (kind === 'select') {
      box = input = DS().select({ labelEl: lab, icon: o.icon, iconCls: o.iconCls, note: o.note });
      wrap.appendChild(box);
    } else if (kind === 'when') {
      box = input = DS().when({ kind: o.when, labelEl: lab });
      wrap.appendChild(box);
    } else {
      box = make('div', 'ds-field ds-field--32' + (o.mono ? ' fac-fld--mono' : ''), wrap);
      if (o.icon) icon(o.icon, '', box);
      input = make('input', 'ds-field__input', box);
      input.type = o.type || 'text';
      if (o.note !== undefined) box.__note = make('span', 'ds-field__note', box, o.note);
    }
    input.id = id;
    return { wrap: wrap, box: box, input: input, label: lab };
  }
  /** The field is wrong: red edge, the words as a toast, focus on it. Cleared on the next edit. */
  function invalid(ctx, input, msg) {
    if (msg) ctx.toast(msg, 'error');
    if (!input) return;
    input.setAttribute('aria-invalid', 'true');
    var off = function () { input.removeAttribute('aria-invalid'); input.removeEventListener('input', off); };
    input.addEventListener('input', off);
    input.focus();
  }
  function grow(t) { t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight + 2, 320) + 'px'; }
  function msg(parent, text, tone, iconName) {
    var m = make('div', 'fac-msg' + (tone ? ' fac-msg--' + tone : ''), parent);
    if (tone) icon(iconName || (tone === 'bad' ? 'alert-circle' : 'alert-triangle'), 'fac-msg__ic', m);
    var t = make('span', 'fac-msg__t', m);
    if (Array.isArray(text)) text.forEach(function (p) { if (p && typeof p === 'object') monoSpan(p.mono, t); else t.appendChild(document.createTextNode(String(p))); });
    else t.textContent = text;
    return m;
  }
  /** A request that failed, in the place of what it would have filled: why, and Retry. */
  function failMsg(text, retry) {
    var m = msg(make('div'), text, 'bad');
    btn('Retry', 'ds-btn--sm fac-msg__act', 'refresh', m).addEventListener('click', retry);
    return m;
  }
  /** A checkbox (ds-check, 16). */
  function check(parent, text, checked) {
    var l = make('label', 'ds-check', parent);
    var i = make('input', 'ds-check__input', l); i.type = 'checkbox'; i.checked = !!checked;
    var box = make('span', 'ds-check__box', l); icon('check', '', box);
    make('span', 'ds-check__t', l, text);
    return i;
  }
  /** A switch (ds-switch, role switch). */
  function toggle(parent, text, on) {
    var row = make('div', 'fac-switch', parent);
    var t = make('span', 'fac-switch__t', row, text);
    var s = make('button', 'ds-switch', row); s.type = 'button';
    s.setAttribute('role', 'switch'); s.setAttribute('aria-checked', on ? 'true' : 'false');
    t.id = 'fac-sw-' + Math.random().toString(36).slice(2, 8); s.setAttribute('aria-labelledby', t.id);
    make('span', 'ds-switch__knob', s);
    s.addEventListener('click', function () { s.setAttribute('aria-checked', s.getAttribute('aria-checked') === 'true' ? 'false' : 'true'); });
    return { el: s, get: function () { return s.getAttribute('aria-checked') === 'true'; } };
  }
  /** A segmented control: [[value, label, icon]] with one checked. */
  function seg(parent, list, value, onPick, o) {
    o = o || {};
    var g = make('div', 'ds-seg' + (o.full ? ' ds-seg--full' : '') + (o.cls ? ' ' + o.cls : ''), parent);
    g.setAttribute('role', 'radiogroup');
    if (o.label) g.setAttribute('aria-label', o.label);
    var items = list.map(function (x) {
      var b = make('button', 'ds-seg__item', g); b.type = 'button';
      b.setAttribute('role', 'radio');
      if (x[2]) icon(x[2], 'ds-seg__ic', b);
      b.appendChild(document.createTextNode(x[1]));
      if (x[3] !== undefined) make('span', 'ds-seg__n', b, x[3]);
      b.addEventListener('click', function () { set(x[0]); if (onPick) onPick(x[0]); });
      return { v: x[0], b: b };
    });
    function set(v) { items.forEach(function (it) { it.b.setAttribute('aria-checked', it.v === v ? 'true' : 'false'); it.b.tabIndex = it.v === v ? 0 : -1; }); g.__v = v; }
    set(value);
    g.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      var i = items.findIndex(function (it) { return it.v === g.__v; });
      var n = items[(i + (e.key === 'ArrowRight' ? 1 : items.length - 1)) % items.length];
      e.preventDefault(); set(n.v); n.b.focus(); if (onPick) onPick(n.v);
    });
    return { el: g, get: function () { return g.__v; }, set: set };
  }

  // ─── A person's chat (an employee's transcript over the page; the Director's is the workbench's) ───
  function openChat(ctx, chatId, name) {
    if (!chatId) return;
    if (ctx.openManagerChat && ctx.openManagerChat(chatId)) return;
    var wrap = make('div', 'ds fac-chat');
    var box = make('div', 'ds-pn fac-chat__box', wrap);
    var head = make('div', 'ds-ph', box);
    var ic1 = make('span', 'ds-ph__ic', head); icon('message-square', '', ic1);
    make('span', 'ds-ph__title', head, name || 'Chat');
    make('span', 'ds-ph__sp', head);
    var tools = make('span', 'ds-ph__tools', head);
    var tab = make('a', 'ds-ib', tools); tab.href = '/chat/' + encodeURIComponent(chatId); tab.target = '_blank'; tab.rel = 'noopener';
    tab.title = 'Open in a new tab'; tab.setAttribute('aria-label', 'Open in a new tab'); icon('external-link', '', tab);
    var close = ib('x', 'Close', 'ds-ph__close', tools);
    var frame = make('iframe', 'fac-chat__frame', box); frame.src = '/chat/' + encodeURIComponent(chatId); frame.title = name || 'Chat';
    var done = function () { wrap.remove(); document.removeEventListener('keydown', key); window.removeEventListener('message', got); };
    var key = function (e) { if (e.key === 'Escape') done(); };
    // The chat page's own back arrow, inside the frame, asks to be closed.
    var got = function (e) { if (e.origin === location.origin && e.data && e.data.type === 'crundi-chat-close') done(); };
    window.addEventListener('message', got);
    close.addEventListener('click', done);
    wrap.addEventListener('click', function (e) { if (e.target === wrap) done(); });
    document.addEventListener('keydown', key);
    document.body.appendChild(wrap);
  }

  // ─── The factory's secrets: their PINs, asked at the start of a run ───
  //
  // One secret at a time, in the shared dialog. Each PIN is checked by the server (action 'check', which never
  // returns the value) before the next is asked; Skip leaves that secret locked, and the person is asked when the
  // team first uses it. Resolves { pins: { id: PIN } }, or null when the person cancels. How each is typed (a 6-digit
  // PIN, or a passphrase) is crundi-secret-lock.js.
  function SL(ctx) {
    var L = window.CrundiSecretLock || null;
    if (L && ctx) L.configure({ apiFetch: ctx.apiFetch, toast: ctx.toast });
    return L;
  }
  function askSecretPins(ctx, list) {
    var L = SL(ctx);
    return new Promise(function (resolve) {
      var pins = {}, i = 0, settled = false;
      var dl = dialog('Unlock', { cls: 'fac-pin', onClose: function () { if (!settled) { settled = true; resolve(null); } } });
      var stepEl = make('div', 'ds-t-meta fac-pin__step', dl.body);
      var sub = make('p', 'ds-t-desc fac-pin__sub', dl.body);
      var f = field(dl.body, 'PIN', 'input', { mono: true });
      var inp = f.input; inp.autocomplete = 'off';
      var err = make('div', 'fac-pin__err', dl.body); err.setAttribute('role', 'alert');
      var skip = btn('Skip', 'ds-btn--ghost', '', dl.foot);
      make('span', 'fac-sp', dl.foot);
      var cancel = btn('Cancel', '', '', dl.foot);
      var unlock = btn('Unlock', 'ds-btn--primary', 'lock', dl.foot);
      function finish(v) { settled = true; resolve(v); dl.close(); }
      function show() {
        if (i >= list.length) return finish({ pins: pins });
        var x = list[i];
        dl.title.textContent = x.name;
        stepEl.textContent = list.length > 1 ? 'Secret ' + (i + 1) + ' of ' + list.length : '';
        var pass = x.lock === 'passphrase' && L;
        sub.textContent = 'This factory may use this secret. Its ' + (pass ? 'passphrase' : 'PIN') + ' is kept in memory for this run only, so the team does not stop to ask; the value is never shown. Skip to be asked when it is first used.';
        f.label.textContent = pass ? 'Passphrase' : 'PIN';
        if (pass) { L.field(inp, 'passphrase', x.name); inp.placeholder = 'Passphrase'; }
        else { inp.type = 'password'; inp.inputMode = 'numeric'; inp.maxLength = 6; inp.placeholder = '6 digits'; inp.dataset.lock = 'pin'; }
        inp.value = ''; err.textContent = ''; inp.removeAttribute('aria-invalid');
        setTimeout(function () { inp.focus(); }, 30);
      }
      async function submit() {
        var pass = list[i].lock === 'passphrase' && L;
        var pin = pass ? inp.value : inp.value.trim();
        if (pass ? !L.lockOk('passphrase', pin) : !/^[0-9]{6}$/.test(pin)) { err.textContent = pass ? 'Enter the passphrase' : 'Enter a 6-digit PIN'; inp.setAttribute('aria-invalid', 'true'); return; }
        unlock.disabled = true;
        var r = await safe(post(ctx, '/api/secrets', { action: 'check', id: list[i].id, pin: pin }));
        unlock.disabled = false;
        if (!r || !r.ok) { err.textContent = (r && r.error) || 'That did not unlock it'; inp.setAttribute('aria-invalid', 'true'); inp.select(); inp.focus(); return; }
        pins[list[i].id] = pin; i++; show();
      }
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); submit(); } });
      cancel.addEventListener('click', function () { finish(null); });
      skip.addEventListener('click', function () { i++; show(); });
      unlock.addEventListener('click', submit);
      show();
    });
  }
  /** The factory's secrets by name, when the server can pre-authorise them; [] otherwise. */
  async function secretsToUnlock(ctx, f) {
    var ids = (f && f.secrets) || [];
    if (!ids.length) return [];
    var caps = await serverCaps(ctx);
    if (caps.indexOf('factory-secrets') < 0) return [];
    var d = await safe(getJson(ctx, '/api/secrets'), null);
    var known = (d && d.secrets) || [];
    return ids.map(function (id) { return known.find(function (x) { return x.id === id; }); }).filter(Boolean).map(function (x) { return { id: x.id, name: x.name, lock: x.lock === 'passphrase' ? 'passphrase' : 'pin' }; });
  }

  // ─── Start a factory: a change request (3.2's first column, and the shared dialog elsewhere) ───
  //
  // The run starts from a change request (CR) built from the factory's CR template: a title, the template's sections
  // and attachments. The draft is kept per factory in this browser, so closing loses nothing. Attachments upload to
  // the project's crundi_attachments folder at Start (like the chat's paperclip); the server copies them into the
  // run's shared folder.
  var CR_DRAFT = 'crundi.factoryCr.';
  var MAX_ATTACH = 10, MAX_BYTES = 25 * 1024 * 1024;
  function readDraft(fid) { try { return JSON.parse(localStorage.getItem(CR_DRAFT + fid) || 'null'); } catch (e) { return null; } }
  function saveDraft(fid, d) { try { localStorage.setItem(CR_DRAFT + fid, JSON.stringify(d)); } catch (e) { /* full or blocked */ } }
  function dropDraft(fid) { try { localStorage.removeItem(CR_DRAFT + fid); } catch (e) { /* blocked */ } }
  function fileB64(file) {
    return new Promise(function (res, rej) {
      var r = new FileReader();
      r.onload = function () { var s = String(r.result || ''); res(s.slice(s.indexOf(',') + 1)); };
      r.onerror = function () { rej(new Error('Could not read ' + file.name)); };
      r.readAsDataURL(file);
    });
  }
  var MERGE = [['', 'As the factory says'], ['ask', 'Show me first, I decide'], ['auto', 'Merge automatically (with Undo)']];
  function deptWords(f) {
    var n = (f && f.departments) ? f.departments.length : null;
    return n === null ? '' : n ? plural(n, 'department') : 'No departments';
  }

  /**
   * The start form, drawn into host. opts: { project, factoryId, onStarted(run), onCancel, inDialog, setFoot(el) }.
   * Returns { pick(factoryId), refresh(factories) }.
   */
  function startForm(host, ctx, opts) {
    opts = opts || {};
    host.classList.add('fac-start');
    var factories = [];
    var projects = (ctx.projects() || []);
    var project = opts.project || ctx.currentProject() || (projects[0] && projects[0].alias) || '';
    make('p', 'fac-lede', host, 'A factory is a team you designed: a Director, its departments and their people. It takes one change request to a merged result in its own worktree.');
    var fProj = field(host, 'Project', 'select', { icon: 'folder' });
    fProj.input.setOptions(projects.map(function (p) { return [p.alias, p.name || p.alias]; }), project);
    if (projects.length <= 1 && project) fProj.wrap.hidden = true;
    var fFac = field(host, 'Factory', 'select', { icon: 'crown', iconCls: 'fac-crown', note: '' });

    var facErr = make('div', 'fac-start__err', host); facErr.hidden = true;

    // The change request.
    var cr = make('div', 'fac-cr', host);
    var crHead = make('div', 'fac-cr__head', cr);
    make('span', 'ds-label fac-cr__t', crHead, 'Change request');
    make('span', 'fac-cr__hint', crHead, 'The Director gets all of it; every step gets the title, goal and the checks for done, and can open the rest');
    var fTitle = field(cr, 'Title', 'input', { req: true });
    fTitle.input.placeholder = 'One line: what should change'; fTitle.input.maxLength = 120;
    var secWrap = make('div', 'fac-cr__secs', cr);
    var att = make('div', 'fac-cr__att', cr);
    var chips = make('div', 'fac-cr__chips', att);
    var attB = btn('Attach', 'ds-btn--ghost ds-btn--sm', 'paperclip', att);
    var fileIn = make('input', '', att); fileIn.type = 'file'; fileIn.multiple = true; fileIn.hidden = true;
    make('div', 'fac-cr__hint', att, 'Screenshots, mockups, specs, logs. Drop or paste them here too.');

    // Start from and Permissions, as option tiles.
    var opt = make('div', 'fac-opts', host);
    var tFrom = make('div', 'fac-opt', opt);
    make('span', 'fac-opt__k', tFrom, 'Start from');
    var fromV = make('span', 'fac-opt__v ds-mono', tFrom, '…');
    var mm = make('button', 'fac-opt fac-opt--sel', opt);
    var mmK = make('span', 'fac-opt__k', mm, 'When the work is done');
    var permRow = make('span', 'fac-opt__v', mm);
    DS().select({ el: mm, labelEl: mmK, valueEl: make('span', 'ds-field__v', permRow), options: MERGE, value: '' });
    icon('chevron-down', 'fac-opt__chev', permRow);
    var auto = check(host, 'Recover by itself after a crash', false);
    auto.parentNode.classList.add('fac-start__auto');
    // On an older server the setting is the factory's only: said under it, not only in a tooltip (unseen on touch).
    var autoNote = make('p', 'ds-field__note fac-start__autonote');
    host.insertBefore(autoNote, auto.parentNode.nextSibling);
    autoNote.hidden = true;

    var info = make('div', 'fac-start__info', host);
    info.setAttribute('aria-live', 'polite');
    var acts = make('div', 'fac-start__acts', opts.inDialog ? null : host);
    var clearB = btn('Clear form', 'ds-btn--ghost ds-btn--sm', '', acts);
    var go = btn('Start a factory', 'ds-btn--primary fac-start__go', 'play', opts.inDialog ? null : host);
    var after = make('p', 'fac-start__after', host);
    if (opts.setFoot) opts.setFoot([clearB, go]);

    var inputs = {}, template = [], files = [];
    function current() { return factories.find(function (f) { return f.id === fFac.input.value; }) || null; }
    function values() {
      var v = { title: fTitle.input.value, sections: {} };
      Object.keys(inputs).forEach(function (k) { v.sections[k] = inputs[k].value; });
      return v;
    }
    var saveT = null;
    function save() { clearTimeout(saveT); saveT = setTimeout(function () { if (fFac.input.value) saveDraft(fFac.input.value, values()); }, 250); }
    function renderSections(keep) {
      var f = current();
      template = (f && f.crTemplate) || [];
      var d = keep || readDraft(fFac.input.value) || { title: '', sections: {} };
      if (!keep) fTitle.input.value = d.title || fTitle.input.value || '';
      clear(secWrap); var old = inputs; inputs = {};
      template.forEach(function (sec) {
        var x = field(secWrap, sec.label, 'area', { req: !!sec.required, rows: sec.list ? 3 : 2 });
        var t = x.input;
        t.placeholder = sec.hint + (sec.list && !/per line/i.test(sec.hint) ? '\nOne per line' : '');
        t.value = (d.sections && d.sections[sec.id]) || (old[sec.id] ? old[sec.id].value : '');
        t.addEventListener('input', function () { grow(t); save(); });
        inputs[sec.id] = t;
        setTimeout(function () { grow(t); }, 0);
      });
      fFac.input.setNote(deptWords(f));
      auto.checked = !!(f && f.autoRecover);
      auto.disabled = !f || f.autoRecover === undefined;
      auto.parentNode.classList.toggle('is-disabled', auto.disabled);
      var why = auto.disabled && f ? 'This server does not support it here: set it in the factory\'s settings' : '';
      auto.parentNode.title = why;
      autoNote.textContent = why; autoNote.hidden = !why;
    }
    fTitle.input.addEventListener('input', save);
    function renderFiles() {
      clear(chips);
      files.forEach(function (f, i) {
        var chip = make('span', 'ds-pill ds-pill--edge fac-cr__chip', chips);
        icon(/^image\//.test(f.type) ? 'image' : 'file', '', chip);
        make('span', 'fac-cr__chipt', chip, f.name).title = f.name;
        var x = make('button', 'ds-pill__x', chip); x.type = 'button'; x.title = 'Remove ' + f.name; x.setAttribute('aria-label', 'Remove ' + f.name);
        icon('x', '', x);
        x.addEventListener('click', function (e) { e.preventDefault(); files.splice(i, 1); renderFiles(); });
      });
    }
    function addFiles(list) {
      for (var i = 0; i < list.length; i++) {
        var f = list[i];
        if (files.length >= MAX_ATTACH) { ctx.toast('Up to ' + MAX_ATTACH + ' attachments', 'error'); break; }
        if (f.size > MAX_BYTES) { ctx.toast(f.name + ' is over 25 MB', 'error'); continue; }
        files.push(f);
      }
      renderFiles();
    }
    attB.addEventListener('click', function (e) { e.preventDefault(); fileIn.click(); });
    fileIn.addEventListener('change', function () { addFiles(fileIn.files); fileIn.value = ''; });
    cr.addEventListener('dragover', function (e) { if (e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0) { e.preventDefault(); cr.classList.add('is-drop'); } });
    cr.addEventListener('dragleave', function (e) { if (e.target === cr) cr.classList.remove('is-drop'); });
    cr.addEventListener('drop', function (e) { if (!e.dataTransfer || !e.dataTransfer.files.length) return; e.preventDefault(); cr.classList.remove('is-drop'); addFiles(e.dataTransfer.files); });
    cr.addEventListener('paste', function (e) {
      var items = (e.clipboardData && e.clipboardData.files) || [];
      if (!items.length) return;
      e.preventDefault();
      addFiles(Array.prototype.map.call(items, function (f, i) { return f.name && f.name !== 'image.png' ? f : new File([f], 'pasted-' + Date.now() + '-' + i + '.png', { type: f.type }); }));
    });
    clearB.addEventListener('click', async function () {
      var any = fTitle.input.value || Object.keys(inputs).some(function (k) { return inputs[k].value; });
      if (any && !(await confirmDialog({ title: 'Clear the change request?', body: 'The title, the sections and the attachments go. The factory stays chosen.', yes: 'Clear', danger: true, icon: 'x' }))) return;
      fTitle.input.value = ''; Object.keys(inputs).forEach(function (k) { inputs[k].value = ''; grow(inputs[k]); });
      files = []; renderFiles(); dropDraft(fFac.input.value); fTitle.input.focus();
    });
    // The factory's own setting, changed from here (the start form's checkbox): saved into the factory at once.
    auto.addEventListener('change', async function () {
      var f = current(); if (!f) return;
      var want = auto.checked;
      var g = await safe(getJson(ctx, '/api/factories/get?id=' + encodeURIComponent(f.id)));
      if (!g || !g.ok || !g.factory) { auto.checked = !want; ctx.toast((g && g.error) || 'Could not change it', 'error'); return; }
      var def = g.factory; def.settings = Object.assign({}, def.settings || {}, { autoRecover: want });
      var r = await safe(post(ctx, '/api/factories', { action: 'save', id: f.id, definition: def, baseVersion: def.version }));
      if (!r.ok) { auto.checked = !want; ctx.toast(r.error || 'Could not change it', 'error'); return; }
      f.autoRecover = want;
    });

    var pre = null;
    function canGo() { return !!fFac.input.value && !!pre && pre.ok && !pre.active && !!(current() && current().runnable); }
    async function precheck() {
      clear(info);
      go.disabled = true;
      fromV.textContent = '…';
      var proj = fProj.input.value;
      pre = await safe(getJson(ctx, '/api/factory-runs/precheck?project=' + encodeURIComponent(proj)), { ok: false, error: 'Could not check the project' });
      if (proj !== fProj.input.value) return;
      clear(info); clear(after);
      if (pre.active) {
        var m = msg(info, 'A factory is already ' + (pre.active.status === 'crashed' ? 'waiting to be recovered' : 'running') + ' here ("' + pre.active.factoryName + '"). One at a time per project.', 'warn');
        var open = btn('Open it', 'ds-btn--sm fac-msg__act', '', m);
        open.addEventListener('click', function () { if (opts.close) opts.close(); ctx.openTab(pre.active.id); });
        fromV.textContent = pre.branch || '';
        return;
      }
      if (!pre.ok) { msg(info, pre.error || 'Could not check the project', 'bad'); fromV.textContent = ''; return; }
      fromV.textContent = pre.branch || '';
      if (pre.dirty) msg(info, ['You have uncommitted changes. The run starts from the last commit on ', { mono: pre.branch }, ', so it will not see them.'], 'warn');
      after.appendChild(document.createTextNode('The team works in its own worktree, on a new branch cut from '));
      monoSpan(pre.branch, after);
      after.appendChild(document.createTextNode('; your checkout is not touched. The Director\'s chat opens in the workbench; nothing merges into '));
      monoSpan(pre.branch, after);
      after.appendChild(document.createTextNode(' until you approve, unless you choose otherwise above.'));
      go.disabled = !canGo();
    }
    fProj.input.addEventListener('change', precheck);
    var lastF = '';
    fFac.input.addEventListener('change', function () {
      if (lastF) saveDraft(lastF, values());
      lastF = fFac.input.value;
      // Another factory may ask different questions: keep what matches, by section.
      var mine = readDraft(fFac.input.value);
      renderSections(mine ? null : values());
      go.disabled = !canGo();
    });

    var heldPins = null;
    async function start(ignoreMissingSkills) {
      if (!fTitle.input.value.trim()) return invalid(ctx, fTitle.input, 'Give the change request a title');
      for (var i = 0; i < template.length; i++) {
        var sec = template[i];
        if (sec.required && !inputs[sec.id].value.trim()) return invalid(ctx, inputs[sec.id], 'Fill in "' + sec.label + '"');
      }
      // The factory's secrets: their PINs now, while the person is here. "Start anyway" right after keeps them.
      var secretPins = ignoreMissingSkills && heldPins ? heldPins : null;
      var toUnlock = secretPins ? [] : await secretsToUnlock(ctx, current());
      if (toUnlock.length) {
        var got = await askSecretPins(ctx, toUnlock);
        if (!got) return;
        secretPins = heldPins = got.pins;
      }
      go.disabled = true; go.setAttribute('aria-busy', 'true');
      var attachments = [];
      for (var j = 0; j < files.length; j++) {
        label(go, 'Uploading ' + (j + 1) + ' of ' + files.length + '…');
        var fj = files[j];
        var up = await safe(fileB64(fj).then(function (data) { return post(ctx, '/api/attachments/upload', { project: fProj.input.value, name: fj.name, data: data }); }));
        if (!up.ok) { label(go, 'Start a factory'); go.removeAttribute('aria-busy'); go.disabled = false; ctx.toast('Could not upload ' + fj.name + ': ' + (up.error || 'failed'), 'error'); return; }
        attachments.push({ path: up.path, name: fj.name });
      }
      label(go, 'Starting…');
      var v = values();
      var r = await safe(post(ctx, '/api/factory-runs', { action: 'start', project: fProj.input.value, factoryId: fFac.input.value, cr: { title: v.title, sections: v.sections, attachments: attachments }, mergeMode: mm.value || undefined, ignoreMissingSkills: !!ignoreMissingSkills, secretPins: secretPins || undefined }));
      label(go, 'Start a factory'); go.removeAttribute('aria-busy'); go.disabled = !canGo();
      if (r.ok || r.field === 'secrets') heldPins = null;
      if (r.ok) {
        dropDraft(fFac.input.value);
        fTitle.input.value = ''; Object.keys(inputs).forEach(function (k) { inputs[k].value = ''; }); files = []; renderFiles();
        ctx.toast('Factory started', 'success');
        if (opts.onStarted) opts.onStarted(r.run);
        // Secrets unlocked with an old lock: offer to set a passphrase now, with what was just typed.
        var L = SL(ctx);
        if (L && Array.isArray(r.upgradable) && secretPins) {
          r.upgradable.forEach(function (id) {
            var x = (toUnlock || []).find(function (s) { return s.id === id; }) || { id: id, name: '' };
            if (secretPins[id]) L.upgrade({ id: id, name: x.name, lock: x.lock, pin: secretPins[id] });
          });
        }
        precheck();
        return;
      }
      clear(info);
      if (r.field === 'secrets') { msg(info, (r.error || 'A secret could not be unlocked.') + ' Press Start to type it again.', 'bad'); return; }
      if (r.field && r.field !== 'attachments') return invalid(ctx, r.field === 'title' ? fTitle.input : inputs[r.field], r.error);
      if (r.missingSkills) {
        var m = msg(info, 'This factory names skill' + (r.missingSkills.length === 1 ? '' : 's') + ' the project does not have: ' + r.missingSkills.map(function (n) { return '/' + n; }).join(', ') + '. You can install ' + (r.missingSkills.length === 1 ? 'it' : 'them') + ' in Settings, under Skills, or start without.', 'warn');
        var anyway = btn('Start anyway', 'ds-btn--sm fac-msg__act', 'play', m);
        anyway.addEventListener('click', function () { start(true); });
        return;
      }
      msg(info, r.error || 'It could not start', 'bad');
      if (r.errors) r.errors.slice(0, 5).forEach(function (e) { make('div', 'fac-note', info, e.message); });
    }
    go.addEventListener('click', function () { start(false); });

    /** why, retry: the factories did not load (not the same as having none). */
    function refresh(list, why, retry) {
      var keep = fFac.input.value || opts.factoryId || '';
      factories = list || [];
      clear(facErr); facErr.hidden = !why;
      if (why) {
        fFac.input.setOptions([['', 'Not loaded', true]], '');
        fFac.input.setNote('');
        facErr.appendChild(failMsg('Could not load the factories: ' + why, retry));
        go.disabled = true;
        return;
      }
      if (!factories.length) {
        fFac.input.setOptions([['', 'No factories yet', true]], '');
        go.disabled = true;
        return;
      }
      var firstOk = (factories.find(function (f) { return f.runnable; }) || {}).id || '';
      var pick = factories.some(function (f) { return f.id === keep && f.runnable; }) ? keep : firstOk;
      fFac.input.setOptions(factories.map(function (f) { return [f.id, f.name + (f.runnable ? '' : ' (draft: ' + f.errorCount + ' to fix)'), !f.runnable]; }), pick);
      if (pick !== lastF) { if (lastF) saveDraft(lastF, values()); lastF = pick; renderSections(null); }
      else { var f = current(); fFac.input.setNote(deptWords(f)); }
      go.disabled = !canGo();
    }
    precheck();
    return {
      refresh: refresh,
      pick: function (id) { fFac.input.value = id; fFac.input.dispatchEvent(new Event('change', { bubbles: true })); fTitle.input.focus(); },
      focus: function () { (fTitle.input.value ? (inputs[template[0] && template[0].id] || fTitle.input) : fTitle.input).focus(); },
    };
  }

  /** The start form as the shared dialog (680; a full-screen sheet on the phone): from the panel, the jump list, a needs line. */
  async function openStart(ctx, opts) {
    opts = opts || {};
    var form = null;
    var lib = await factoriesNow(ctx);
    var dl = dialog('Start a factory', { wide: true, full: true, cls: 'fac-dlg--start' });
    var list = lib.factories || [];
    if (!lib.ok) {
      var em = msg(dl.body, 'Could not load the factories: ' + lib.error, 'bad');
      btn('Retry', 'ds-btn--sm fac-msg__act', 'refresh', em).addEventListener('click', function () { dl.close(); openStart(ctx, opts); });
      btn('Close', '', '', dl.foot).addEventListener('click', function () { dl.close(); });
      return;
    }
    if (!list.length) {
      make('p', 'ds-t-desc', dl.body, 'There are no factories yet. Create one in the Factories tab first.');
      btn('Close', '', '', dl.foot).addEventListener('click', function () { dl.close(); });
      return;
    }
    form = startForm(dl.body, ctx, {
      project: opts.project, factoryId: opts.factoryId, inDialog: true, close: dl.close,
      setFoot: function (bs) { dl.foot.appendChild(bs[0]); make('span', 'fac-sp', dl.foot); dl.foot.appendChild(bs[1]); },
      onStarted: function (run) { dl.close(); if (opts.onStarted) opts.onStarted(run); },
    });
    form.refresh(list);
    if (focusFirst()) setTimeout(function () { form.focus(); }, 60);
  }

  // ─── Triggers: what starts a run by itself ───
  var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var COLUMNS = [['backlog', 'Backlog'], ['todo', 'To do'], ['in_progress', 'In progress'], ['done', 'Done']];
  function colName(id) { return (COLUMNS.find(function (c) { return c[0] === id; }) || ['', id])[1]; }
  function triggerWhen(t) {
    var w = t.kind === 'schedule' ? 'At ' + t.schedule.at + (t.schedule.days.length && t.schedule.days.length < 7 ? ' on ' + t.schedule.days.map(function (d) { return DAYS[d]; }).join(', ') : ' every day')
      : t.kind === 'kanban' ? 'When a card enters ' + colName(t.kanban.status) : 'When its webhook is called';
    return t.needsCards ? w + ', if ' + colName(t.needsCards) + ' has a card' : w;
  }
  /** A schedule's next time from now (this browser's clock, which the server's time words match on the same day). */
  function nextAt(t) {
    if (t.kind !== 'schedule' || !t.schedule || !/^\d\d:\d\d$/.test(t.schedule.at || '')) return null;
    var hh = +t.schedule.at.slice(0, 2), mi = +t.schedule.at.slice(3, 5);
    var days = t.schedule.days && t.schedule.days.length ? t.schedule.days : [0, 1, 2, 3, 4, 5, 6];
    var now = new Date();
    for (var i = 0; i < 8; i++) {
      var d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, hh, mi);
      if (d > now && days.indexOf(d.getDay()) >= 0) return d;
    }
    return null;
  }
  var TRIGGER_ICON = { schedule: 'calendar', kanban: 'kanban', webhook: 'link', tag: 'branch' };
  /** A trigger's row (3.2): icon by kind, the name, the factory and what it does, and when it fires next or last. */
  function triggerRow(t, o) {
    o = o || {};
    var last = (t.history || [])[0];
    var nx = t.enabled ? nextAt(t) : null;
    var rt;
    if (!t.enabled) rt = 'Paused';
    else if (nx) rt = ['Next ', { mono: (nx.toDateString() === new Date().toDateString() ? '' : DAYS[nx.getDay()] + ' ') + hm(nx) }];
    else if (last) rt = ['Last ', { mono: dayWord(Date.parse(last.at)) === 'Today' ? hm(new Date(last.at)) : dayWord(Date.parse(last.at)) }];
    else rt = 'Never fired';
    var sub = (o.factoryName ? o.factoryName + ', ' : '') + triggerWhen(t).replace(/^./, function (c) { return o.factoryName ? c.toLowerCase() : c; })
      + (t.queue && t.queue.length ? ', ' + t.queue.length + ' waiting' : '');
    var name = t.name || triggerWhen(t);
    var r = DS().lrow({ icon: TRIGGER_ICON[t.kind] || 'zap', name: name, sub: sub, off: !t.enabled, rt: [rt], onClick: o.onOpen ? function () { o.onOpen(t); } : null });
    r.classList.add('fac-trow');
    var rtEl = r.querySelector('.ds-lrow__rt > span');
    if (rtEl) { var dt = make('span', 'ds-dot ' + (t.enabled ? 'ds-dot--ok' : 'ds-dot--idle') + ' fac-trow__dot'); rtEl.insertBefore(dt, rtEl.firstChild); }
    return r;
  }

  async function openTrigger(ctx, project, t, refresh) {
    refresh = refresh || function () {};
    // The list first (kept from the last fetch when there is one), so the dialog opens drawn, at its size.
    var lib = await factoriesNow(ctx), has = function (id) { return (lib.factories || []).some(function (f) { return f.id === id; }); };
    // Its factory is not in the kept list: asked again before it is said to be gone.
    if (t && !has(t.factoryId)) lib = await factoryList(ctx);
    var dl = dialog(t ? 'Trigger' : 'New trigger', { wide: true, full: true, cls: 'fac-dlg--trigger' });
    var b = dl.body;
    if (!lib.ok) {
      var em = msg(b, 'Could not load the factories: ' + lib.error, 'bad');
      btn('Retry', 'ds-btn--sm fac-msg__act', 'refresh', em).addEventListener('click', function () { dl.close(); openTrigger(ctx, project, t, refresh); });
      btn('Close', '', '', dl.foot).addEventListener('click', function () { dl.close(); });
      return;
    }
    var factories = (lib.factories || []).filter(function (f) { return f.runnable || (t && f.id === t.factoryId); });
    if (!factories.length) {
      make('p', 'ds-t-desc', b, 'There are no runnable factories yet. Create one in the Factories tab first.');
      btn('Close', '', '', dl.foot).addEventListener('click', function () { dl.close(); });
      return;
    }
    var projects = ctx.projects() || [];
    var cur = t || { name: '', enabled: true, kind: 'kanban', factoryId: factories[0].id, project: project || ctx.currentProject() || (projects[0] && projects[0].alias) || '', schedule: { at: '09:00', days: [] }, kanban: { status: 'todo' }, cr: { title: '', sections: {} }, mergeMode: '', ifBusy: 'queue' };
    function group(title, parent) {
      var g = make('section', 'fac-grp', parent || b);
      DS() && g.appendChild(DS().sect({ title: title }));
      return g;
    }
    // Name and Factory.
    var g1 = group('Name and factory');
    var row1 = make('div', 'fac-row2', g1);
    var fName = field(row1, 'Name', 'input'); fName.input.value = cur.name; fName.input.placeholder = 'Cards to the team';
    var fFac = field(row1, 'Factory', 'select', { icon: 'crown', iconCls: 'fac-crown' });
    // A factory that is gone (deleted, or no longer this server's) stays chosen in those words, and Save asks for another: never the first of the list.
    fFac.input.setOptions((has(cur.factoryId) ? [] : [[cur.factoryId, 'No longer there']]).concat(factories.map(function (f) { return [f.id, f.name]; })), cur.factoryId);
    var fProj = field(g1, 'Project', 'select', { icon: 'folder' });
    fProj.input.setOptions(projects.map(function (p) { return [p.alias, p.name || p.alias]; }), cur.project || project);
    // An existing trigger keeps its project; a new one asks only when there is more than one.
    fProj.wrap.hidden = !!t || projects.length <= 1;
    // Start when.
    var g2 = group('Start when');
    var kind = seg(g2, [['kanban', 'Kanban', 'kanban'], ['schedule', 'Time', 'calendar'], ['webhook', 'Webhook', 'link']], cur.kind, function () { renderKind(); }, { label: 'Start when', cls: 'fac-kind' });
    var kindBox = make('div', 'fac-kindbox', g2);
    var fAt = null, days = cur.schedule.days.slice();
    var fCol = null;
    // Change request.
    var g3 = group('Change request');
    var crHint = make('p', 'fac-cr__hint', g3);
    var fTitle = field(g3, 'Title', 'input', { req: true }); fTitle.input.value = cur.cr.title;
    var secs = make('div', 'fac-cr__secs', g3);
    var inputs = {};
    // When done, if a run is going, start a run.
    var g4 = group('When it runs');
    var fMm = field(g4, 'When the work is done', 'select'); fMm.input.setOptions(MERGE, cur.mergeMode);
    var fBusy = field(g4, 'If a run is already going', 'select');
    fBusy.input.setOptions([['manager', 'Tell its Director (a run of the same factory)'], ['queue', 'Wait its turn, then start'], ['skip', 'Skip it']], cur.ifBusy);
    // Only start when a column has a card: a "next card" chain stops when To do runs out.
    var fNeeds = field(g4, 'Start a run', 'select');
    fNeeds.input.setOptions([['', 'Always']].concat(COLUMNS.map(function (c) { return [c[0], 'Only if ' + c[1] + ' has a card']; })), cur.needsCards || '');
    var on = toggle(g4, 'On', cur.enabled !== false);
    // Webhook settings: how calls prove who they are from, and what makes a repeat.
    var wh = cur.webhook || {};
    var whBox = make('section', 'fac-grp', b);
    var auth = null, sigH = null, tsH = null, idem = null, sample = null, prevOut = null;
    var hookBox = make('section', 'fac-grp', b);
    var hist = make('section', 'fac-grp', b);

    function placeholders() {
      var k = kind.get();
      return k === 'kanban' ? '{{card.title}}, {{card.description}}, {{card.todos}} (one per line), {{date}}'
        : k === 'webhook' ? '{{payload.some.field}}, {{payload.alerts.0.labels.alertname}} (arrays by index), {{payload}} (all of it), {{headers.name}}, {{date}}' : '{{date}}, {{time}}';
    }
    function renderKind() {
      clear(kindBox);
      var k = kind.get();
      if (k === 'schedule') {
        fAt = field(kindBox, 'At (this server\'s time)', 'when', { when: 'time' }); fAt.input.value = cur.schedule.at;
        var dw = make('div', 'fac-fld', kindBox);
        make('span', 'ds-label', dw, 'On (none = every day)');
        var row = make('div', 'fac-days', dw); row.setAttribute('role', 'group'); row.setAttribute('aria-label', 'Days');
        DAYS.forEach(function (d, i) {
          var x = make('button', 'ds-btn ds-btn--sm fac-day', row, d); x.type = 'button';
          x.setAttribute('aria-pressed', days.indexOf(i) >= 0 ? 'true' : 'false');
          x.addEventListener('click', function () { var k2 = days.indexOf(i); if (k2 >= 0) days.splice(k2, 1); else days.push(i); x.setAttribute('aria-pressed', days.indexOf(i) >= 0 ? 'true' : 'false'); });
        });
      }
      if (k === 'kanban') { fCol = field(kindBox, 'Column', 'select', { icon: 'kanban' }); fCol.input.setOptions(COLUMNS, cur.kanban.status); }
      // New webhook triggers default to telling the running Director.
      if (k === 'webhook' && !t && fBusy.input.value === 'queue') fBusy.input.value = 'manager';
      renderWebhookSettings();
      renderCr();
    }
    function renderWebhookSettings() {
      // What was typed stays when the kind changes and comes back (Webhook, Time, Webhook).
      if (auth) wh = Object.assign({}, wh, { auth: auth.value, signatureHeader: sigH.value, timestampHeader: tsH.value, idempotency: idem.value });
      var sampleKeep = sample ? sample.value : '';
      clear(whBox);
      if (kind.get() !== 'webhook') return;
      DS() && whBox.appendChild(DS().sect({ title: 'Webhook' }));
      make('p', 'fac-cr__hint', whBox, 'A public address, so every call must prove it is from you: the key, or a signature made with the secret. Calls are answered at once; the change request above is filled from the call\'s JSON.');
      var fAuth = field(whBox, 'Security', 'select');
      auth = fAuth.input;
      auth.setOptions([['key', 'A key in the address (or X-Crundi-Key / Bearer header)'], ['signature', 'Signed with a secret (HMAC-SHA256)']], wh.auth || 'key');
      var sigRow = make('div', 'fac-row2', whBox);
      var fSig = field(sigRow, 'Signature header', 'input', { mono: true }); sigH = fSig.input; sigH.value = wh.signatureHeader || 'x-crundi-signature';
      var fTs = field(sigRow, 'Timestamp header (optional)', 'input', { mono: true }); tsH = fTs.input; tsH.value = wh.timestampHeader || ''; tsH.placeholder = 'None (Grafana: X-Grafana-Alerting-Signature-Timestamp)';
      sigRow.hidden = auth.value !== 'signature';
      auth.addEventListener('change', function () { sigRow.hidden = auth.value !== 'signature'; });
      var fIdem = field(whBox, 'Idempotency key: a call with a key already seen is not processed again', 'input', { mono: true }); idem = fIdem.input; idem.value = wh.idempotency || ''; idem.placeholder = '{{payload.messageId}}';
      // Try it with a sample payload, and Preview.
      var tryBox = make('div', 'fac-try', whBox);
      var tryBody = make('div', 'fac-try__body');
      tryBox.appendChild(DS().sect({ title: 'Try it with a sample payload', open: false, body: tryBody }));
      tryBox.appendChild(tryBody);
      var fSample = field(tryBody, 'Payload (JSON)', 'area', { rows: 4 }); sample = fSample.input; sample.classList.add('fac-mono'); sample.placeholder = '{"messageId": "a1", "message": "CPU above 90% on web-1"}'; sample.value = sampleKeep;
      var pb = btn('Preview', 'ds-btn--sm', 'play', tryBody); pb.addEventListener('click', previewSample);
      prevOut = make('div', 'fac-prev', tryBody);
    }
    async function previewSample() {
      var body;
      clear(prevOut);
      try { body = sample.value.trim() ? JSON.parse(sample.value) : {}; } catch (e) { msg(prevOut, 'That is not valid JSON: ' + e.message, 'bad'); return; }
      var r = await safe(post(ctx, '/api/factory-triggers', { action: 'preview', trigger: collect(), sample: { body: body } }));
      clear(prevOut);
      if (!r.ok || !r.cr) { msg(prevOut, r.error || 'No preview', 'warn'); return; }
      var c = r.cr;
      make('div', 'fac-prev__t', prevOut, c.title);
      Object.keys(c.sections || {}).forEach(function (k) { var l = make('div', 'fac-prev__l', prevOut); make('span', 'fac-prev__k', l, k + ': '); l.appendChild(document.createTextNode(c.sections[k])); });
      var idl = make('div', 'fac-prev__l', prevOut, 'Idempotency key: ');
      if (c.idem) monoSpan(c.idem, idl); else idl.appendChild(document.createTextNode('none in this call' + (idem.value.trim() ? ', so repeats cannot be told apart' : '')));
      var miss = (c.missing || []).concat(c.idemMissing || []);
      if (miss.length) { var ml = make('div', 'fac-prev__l', prevOut, 'Not in this payload (left empty, never an error): '); miss.forEach(function (m, i) { if (i) ml.appendChild(document.createTextNode(' ')); monoSpan('{{' + m + '}}', ml); }); }
      make('div', 'fac-prev__l', prevOut, 'The Director also gets the whole request (headers, query, body) as a file');
    }
    function renderCr() {
      var f = factories.find(function (x) { return x.id === fFac.input.value; });
      var tpl = (f && f.crTemplate) || [];
      var keep = {}; Object.keys(inputs).forEach(function (k) { keep[k] = inputs[k].value; });
      var k = kind.get();
      // Switched away from kanban: card placeholders would come out empty.
      if (k !== 'kanban') { Object.keys(keep).forEach(function (x) { if (/\{\{\s*card\./.test(keep[x])) keep[x] = ''; }); if (/\{\{\s*card\./.test(fTitle.input.value)) fTitle.input.value = ''; }
      crHint.textContent = 'Filled in when it fires. Placeholders: ' + placeholders() + '. ' + (k === 'webhook' ? 'Anything a call does not have comes out empty and never stops it; the Director gets the full request as well.' : 'Only the title has to come out filled; the Director asks you about anything missing.');
      if (!fTitle.input.value && k === 'kanban') fTitle.input.value = '{{card.title}}';
      clear(secs); inputs = {};
      tpl.forEach(function (sec) {
        var x = field(secs, sec.label, 'area', { rows: 2 });
        var ta = x.input; ta.placeholder = sec.hint;
        ta.value = keep[sec.id] != null ? keep[sec.id] : (cur.cr.sections[sec.id] || (k === 'kanban' && !t ? ({ goal: '{{card.description}}', done: '{{card.todos}}' })[sec.id] || '' : ''));
        ta.addEventListener('input', function () { grow(ta); });
        inputs[sec.id] = ta;
        setTimeout(function () { grow(ta); }, 0);
      });
    }
    var shown = false;
    function renderHook(tr) {
      clear(hookBox);
      if (!tr || tr.kind !== 'webhook') return;
      DS() && hookBox.appendChild(DS().sect({ title: 'Its address' }));
      var signed = tr.webhook.auth === 'signature';
      var base = location.origin + '/api/factory-hook/trigger/' + tr.id;
      var u = base + (signed ? '' : '?key=' + tr.webhook.key);
      function ro(lbl, value, masked) {
        var f = field(hookBox, lbl, 'input', { mono: true });
        f.input.readOnly = true;
        var put = function () { f.input.value = masked && !shown ? value.replace(/(key=)?[A-Za-z0-9_-]{8,}$/, function (m, k) { return (k || '') + '••••••••'; }) : value; };
        put();
        f.input.addEventListener('focus', function () { f.input.select(); });
        var cp = ib('copy', 'Copy', 'ds-ib--row', f.box);
        cp.addEventListener('click', function () { (navigator.clipboard ? navigator.clipboard.writeText(value) : Promise.reject()).then(function () { ctx.toast('Copied', 'success'); }, function () { f.input.value = value; f.input.select(); }); });
        if (masked) {
          var eye = ib(shown ? 'eye-off' : 'eye', shown ? 'Hide' : 'Show', 'ds-ib--row', f.box);
          eye.addEventListener('click', function () { shown = !shown; renderHook(tr); });
        }
        return f;
      }
      ro('Webhook address (POST, JSON body)', u, !signed);
      if (signed) {
        ro('Secret (sign the raw body with HMAC-SHA256)', tr.webhook.secret, true);
        var ts = tr.webhook.timestampHeader;
        make('p', 'fac-cr__hint', hookBox, 'Send the signature in ' + tr.webhook.signatureHeader + ' as hex (or sha256=<hex>)' + (ts ? ', and the time in ' + ts + '; sign "<time>:<body>"' : '') + '. Grafana: in the webhook contact point set HMAC Signature with this secret' + (ts ? ' and this timestamp header' : '') + '.');
        if (!ts) make('code', 'fac-code', hookBox, "body='{\"messageId\": \"a1\", \"message\": \"test\"}'; sig=$(printf '%s' \"$body\" | openssl dgst -sha256 -hmac '" + (shown ? tr.webhook.secret : '<secret>') + "' -hex | sed 's/.* //'); curl -X POST -H 'Content-Type: application/json' -H \"" + tr.webhook.signatureHeader + ": $sig\" -d \"$body\" '" + u + "'");
      } else {
        make('code', 'fac-code', hookBox, "curl -X POST -H 'Content-Type: application/json' -d '{\"messageId\": \"a1\", \"message\": \"test\"}' '" + (shown ? u : base + '?key=<key>') + "'");
      }
      if (tr.seenCount) make('p', 'fac-cr__hint', hookBox, plural(tr.seenCount, 'idempotency key') + ' remembered (30 days)');
      var which = signed ? 'secret' : 'key';
      var rot = btn(signed ? 'New secret' : 'New key', 'ds-btn--ghost ds-btn--sm', 'refresh', hookBox);
      rot.addEventListener('click', async function () {
        var yes = await confirmDialog({ title: signed ? 'Make a new secret?' : 'Make a new key?', body: signed ? 'Calls signed with the old secret stop working' : 'The old address stops working', yes: signed ? 'New secret' : 'New key', icon: 'refresh' });
        if (!yes) return;
        var r = await safe(post(ctx, '/api/factory-triggers', { action: 'rotate', id: tr.id, which: which }));
        if (r.ok) renderHook(r.trigger); else ctx.toast(r.error || 'Could not change it', 'error');
      });
    }
    function renderHistory(tr) {
      clear(hist);
      if (!tr || !(tr.history || []).length) return;
      var body = make('div', 'fac-hist');
      hist.appendChild(DS().sect({ title: 'What it did', n: String(tr.history.length), open: false, body: body }));
      hist.appendChild(body);
      tr.history.forEach(function (h) {
        var r = make('div', 'fac-hist__r', body);
        monoSpan(when(h.at), r, 'fac-hist__at');
        make('span', 'fac-hist__t', r, h.outcome + (h.source ? ', ' + h.source : '') + (h.title ? ': ' + h.title : '') + (h.note ? ' (' + h.note + ')' : ''));
      });
    }
    fFac.input.addEventListener('change', renderCr);
    renderKind(); renderHook(t); renderHistory(t);

    var saved = t;
    if (t) {
      var del = btn('Delete', 'ds-btn--ghost ds-btn--danger', 'trash', dl.foot);
      del.addEventListener('click', async function () {
        if (!(await confirmDialog({ title: 'Delete "' + (t.name || 'this trigger') + '"?', body: 'It stops starting runs. Runs it already started are not touched.', yes: 'Delete', danger: true }))) return;
        var r = await safe(post(ctx, '/api/factory-triggers', { action: 'delete', id: t.id }));
        if (r.ok) { dl.close(); refresh(); } else ctx.toast(r.error || 'Could not delete it', 'error');
      });
    }
    make('span', 'fac-sp', dl.foot);
    if (t) {
      var now = btn('Run now', '', 'play', dl.foot);
      now.addEventListener('click', async function () { var r = await safe(post(ctx, '/api/factory-triggers', { action: 'run', id: t.id })); ctx.toast(r.ok ? (r.queued ? 'Queued: a run is going in this project' : 'Started') : (r.error || 'It could not start'), r.ok ? 'success' : 'error'); refresh(); });
    }
    var save = btn('Save', 'ds-btn--primary', 'check', dl.foot);
    function collect() {
      var sections = {}; Object.keys(inputs).forEach(function (k) { if (inputs[k].value.trim()) sections[k] = inputs[k].value; });
      return { id: saved ? saved.id : undefined, name: fName.input.value, enabled: on.get(), project: saved ? saved.project : fProj.input.value, factoryId: fFac.input.value, kind: kind.get(),
        schedule: { at: (fAt && fAt.input.value) || cur.schedule.at || '09:00', days: days }, kanban: { status: fCol ? fCol.input.value : cur.kanban.status }, cr: { title: fTitle.input.value, sections: sections },
        mergeMode: fMm.input.value, ifBusy: fBusy.input.value, needsCards: fNeeds.input.value,
        webhook: { auth: auth ? auth.value : wh.auth || 'key', signatureHeader: sigH ? sigH.value : wh.signatureHeader, timestampHeader: tsH ? tsH.value : wh.timestampHeader, idempotency: idem ? idem.value : wh.idempotency } };
    }
    save.addEventListener('click', async function () {
      if (!has(fFac.input.value)) return invalid(ctx, fFac.input, 'This factory is no longer there: pick another');
      save.disabled = true;
      var r = await safe(post(ctx, '/api/factory-triggers', { action: 'save', trigger: collect() }));
      save.disabled = false;
      if (!r.ok) { ctx.toast(r.error || 'Could not save', 'error'); return; }
      saved = r.trigger;
      ctx.toast('Saved', 'success');
      refresh();
      if (r.trigger.kind === 'webhook') { renderHook(r.trigger); dl.title.textContent = 'Trigger'; } else dl.close();
    });
    if (focusFirst()) setTimeout(function () { if (!t) fName.input.focus(); }, 60);
  }

  // ─── Cleanup: what runs left behind (a dialog; a sheet on the phone) ───
  async function openCleanup(ctx) {
    var dl = dialog('Cleanup', { wide: true, full: true, cls: 'fac-dlg--cleanup' });
    var b = dl.body;
    make('p', 'ds-t-desc', b, 'Merging and discarding clean up after themselves. What is listed here was kept: stopped runs, kept branches, and folders no run knows about. Nothing is deleted unless you choose to.');
    var autoRow = make('div', 'fac-clean__auto', b);
    make('span', 'fac-clean__w', autoRow, 'Delete leftovers older than');
    var fDays = field(autoRow, 'Days', 'input', { type: 'number', mono: true, cls: 'fac-clean__days' });
    fDays.label.classList.add('fac-vh');
    fDays.input.min = '0'; fDays.input.max = '365';
    make('span', 'fac-clean__w', autoRow, 'days automatically (0 = never; never one with uncommitted work, never a kept branch)');
    var list = make('div', 'fac-clean__list', b);
    make('p', 'fac-note', list, 'Looking for leftovers…');
    var rm = btn('Delete selected', 'ds-btn--danger', 'trash', null);
    var closeB = btn('Close', '', '', dl.foot);
    make('span', 'fac-sp', dl.foot);
    dl.foot.appendChild(rm);
    closeB.addEventListener('click', function () { dl.close(); });
    var items = [], picks = {};
    async function load() {
      var j = await safe(getJson(ctx, '/api/factory-cleanup'), { items: [], settings: {} });
      fDays.input.value = (j.settings && j.settings.autoDeleteDays) || 0;
      items = j.items || []; picks = {};
      clear(list);
      rm.disabled = true;
      if (!items.length) { make('p', 'fac-note', list, 'Nothing to clean up'); return; }
      items.forEach(function (it) {
        var row = make('label', 'fac-clean__row', list);
        var cb = make('input', 'ds-check__input', row); cb.type = 'checkbox';
        var box = make('span', 'ds-check__box fac-clean__box', row); icon('check', '', box);
        var main = make('span', 'fac-clean__main', row);
        make('span', 'fac-clean__what', main, it.kind === 'kept-branch' ? 'Kept branch ' + it.branch : it.kind === 'orphan' ? 'Unknown worktree folder' : 'Worktree of a ' + it.status + ' run');
        make('span', 'fac-clean__sub', main, [it.project, it.factoryName, it.path].filter(Boolean).join(' · '));
        make('span', 'fac-clean__sub', main, it.why);
        if (it.uncommitted) make('span', 'fac-clean__warn', main, plural(it.uncommitted, 'uncommitted change') + ' in it: deleting loses them');
        var rt = make('span', 'fac-clean__rt', row);
        monoSpan(it.kind === 'kept-branch' ? '-' : size(it.bytes) + (it.sizeCapped ? '+' : ''), rt);
        monoSpan(Math.floor(it.ageMs / 86400000) + 'd', rt);
        row.classList.add('ds-check');
        cb.addEventListener('change', function () { picks[it.id] = cb.checked; rm.disabled = !Object.keys(picks).some(function (k) { return picks[k]; }); });
      });
    }
    fDays.input.addEventListener('change', async function () {
      var r = await safe(post(ctx, '/api/factory-cleanup', { action: 'settings', autoDeleteDays: +fDays.input.value || 0 }));
      ctx.toast(r.ok ? 'Saved' : (r.error || 'Not saved'), r.ok ? 'success' : 'error');
    });
    rm.addEventListener('click', async function () {
      var ids = Object.keys(picks).filter(function (k) { return picks[k]; });
      if (!ids.length) return;
      var lose = items.filter(function (i) { return picks[i.id] && (i.uncommitted || i.kind === 'kept-branch'); }).length;
      var yes = await confirmDialog({ title: 'Delete ' + plural(ids.length, 'item') + '?', body: lose ? lose + ' of them ' + (lose === 1 ? 'holds' : 'hold') + ' work that will be lost. This cannot be undone.' : 'This cannot be undone', yes: 'Delete', danger: true });
      if (!yes) return;
      rm.disabled = true;
      var r = await safe(post(ctx, '/api/factory-cleanup', { action: 'remove', ids: ids }));
      ctx.toast(r.ok ? 'Deleted' : (r.error || 'Some could not be deleted'), r.ok ? 'success' : 'error');
      load();
    });
    load();
  }

  // ─── Run rows (the list's Recent runs and All runs, the panel's Earlier runs) ───
  function runRow(run, o) {
    o = o || {};
    var d = runDot(run), line = runLine(run), tm = runTime(run), cost = runCost(run);
    var at = when(run.createdAt);
    var top = at ? { mono: at } : '';
    var now = Date.now();
    var r = DS().lrow({ dot: d.dot, live: d.live, name: run.factoryName || 'Factory', id: runShort(run), note: run.task || '', sub: line.text, subTone: line.tone, rt: [[top], ['']], sel: !!o.sel, title: run.task || '', onClick: o.onOpen ? function () { o.onOpen(run); } : null });
    r.classList.add('fac-rrow');
    var rt2 = r.querySelectorAll('.ds-lrow__rt > span')[1];
    if (rt2) {
      var tEl = monoSpan(elapsed(tm.since !== null ? now - tm.since : tm.ms), rt2);
      if (tm.since !== null) tEl.setAttribute('data-ds-since', String(tm.since));
      if (cost !== null) { rt2.appendChild(document.createTextNode(' · ')); monoSpan(money(cost), rt2); }
    }
    if (o.project && run.project) {
      var sub = r.querySelector('.ds-lrow__sub');
      if (sub) sub.textContent = run.project + ' · ' + sub.textContent;
    }
    return r;
  }

  // ─── Waits (a run's timed wait, signal or check: today's Wait card, restyled) ───
  function waitCard(ctx, run, t, refresh) {
    var w = t.wait;
    var left = function (iso) { var ms = Date.parse(iso) - Date.now(); if (!(ms > 0)) return 'any moment'; var m = Math.floor(ms / 60000); return m >= 60 ? Math.floor(m / 60) + ' h ' + (m % 60) + ' min' : m >= 1 ? m + ' min' : Math.ceil(ms / 1000) + ' s'; };
    var two2 = w.kind === 'command' || w.kind === 'signal';
    var c = make('div', 'ds-card fac-waitc');
    var h = make('div', 'fac-waitc__h', c);
    icon('clock', 'fac-waitc__ic', h);
    make('span', 'fac-waitc__t', h, t.label);
    make('span', 'fac-waitc__w', h, w.kind === 'time' || w.kind === 'until' ? left(w.deadline) + ' left' : w.kind === 'signal' ? (w.what || 'waiting for a signal') : 'checking (' + w.tries + ' tr' + (w.tries === 1 ? 'y' : 'ies') + ' so far)');
    if (two2) make('div', 'fac-note', c, 'Gives up in ' + left(w.timeoutAt));
    if (w.last) make('code', 'fac-code', c, w.last);
    if (w.signalPath) {
      var u = location.origin + w.signalPath;
      make('div', 'fac-note', c, 'POST to this address to end it (body optional: {"note": "…"}, or {"outcome": "failed"}):');
      var f = field(c, 'Signal address', 'input', { mono: true });
      f.label.classList.add('fac-vh');
      f.input.readOnly = true; f.input.value = u; f.input.addEventListener('focus', function () { f.input.select(); });
      var cp = ib('copy', 'Copy the curl command', 'ds-ib--row', f.box);
      cp.addEventListener('click', function () { var cmd = "curl -X POST '" + u + "'"; if (navigator.clipboard) navigator.clipboard.writeText(cmd).then(function () { ctx.toast('Copied', 'success'); }); });
    }
    var acts = make('div', 'fac-waitc__acts', c);
    var end = function (outcome) { return async function () { var r = await safe(post(ctx, '/api/factory-runs', { action: 'endWait', id: run.id, tokenId: t.id, outcome: outcome })); if (!r.ok) ctx.toast(r.error || 'That did not work', 'error'); refresh(); }; };
    btn('End the wait now', 'ds-btn--sm', '', acts).addEventListener('click', end('done'));
    if (two2) btn('Treat as timed out', 'ds-btn--ghost ds-btn--sm', '', acts).addEventListener('click', end('timeout'));
    return c;
  }

  /** What a paused run says about itself: who paused it, and whether it carries on by itself. */
  function pausedText(p) {
    if (!p) return '';
    if (p.by === 'usage') return 'Paused: usage reached the limit set for this run; it carries on by itself after the window resets';
    var head = p.by === 'manager' ? 'Paused by the Director' + (p.reason ? ': ' + p.reason : '') : 'Paused';
    return p.resumeOnReset ? head + '; it carries on by itself when the usage window resets' : head;
  }

  // ─── New factory: Blank, From a template…, A copy of… ───
  async function newFactory(ctx, trigger, data, open) {
    var tpls = data.templates || [], list = data.factories || [];
    openRows(trigger, {
      title: 'New factory',
      rows: [
        { title: 'Blank', icon: 'plus', desc: 'A Director and nothing else yet', run: async function () {
          var name = await promptDialog({ title: 'Name the new factory', label: 'Name', value: 'New factory', yes: 'Create', icon: 'plus' });
          if (name == null) return;
          var r = await safe(post(ctx, '/api/factories', { action: 'create', name: name || 'New factory' }));
          if (!r.ok) return ctx.toast(r.error || 'Could not create it', 'error');
          open(r.factory.id);
        } },
        { title: 'From a template…', icon: 'copy', desc: tpls.length ? plural(tpls.length, 'template') : 'None on this server', unavailable: !tpls.length, run: function () {
          openRows(trigger, { title: 'From a template', rows: tpls.map(function (t) { return { title: t.name, desc: t.goodFor, run: function () { useTemplate(ctx, t, open); } }; }) });
        } },
        { title: 'A copy of…', icon: 'copy', desc: list.length ? 'One of your ' + plural(list.length, 'factory', 'factories') : 'No factories yet', unavailable: !list.length, run: function () {
          openRows(trigger, { title: 'A copy of', rows: list.map(function (f) { return { title: f.name, desc: peopleWords(f), run: async function () {
            var r = await safe(post(ctx, '/api/factories', { action: 'duplicate', id: f.id }));
            if (!r.ok) return ctx.toast(r.error || 'Could not copy it', 'error');
            open(r.factory.id);
          } }; }) });
        } },
      ],
    });
  }
  async function useTemplate(ctx, t, open) {
    var r = await safe(post(ctx, '/api/factories', { action: 'fromTemplate', templateId: t.id }));
    if (!r.ok) return ctx.toast(r.error || 'Could not copy it', 'error');
    ctx.toast('"' + t.name + '" is in your factories now. Change it however you like.', 'success');
    open(r.factory.id);
  }
  function importFactory(ctx, done) {
    var input = make('input'); input.type = 'file'; input.accept = '.json,application/json';
    input.addEventListener('change', async function () {
      var f = input.files[0]; if (!f) return;
      var text = await f.text();
      var r = await safe(post(ctx, '/api/factories', { action: 'import', data: text }));
      if (!r.ok) return ctx.toast(r.error || 'Could not import it', 'error');
      ctx.toast('Imported "' + r.factory.name + '"' + (r.validation.ok ? '' : '. It is a draft: open it to fix ' + plural(r.validation.errors.length, 'problem') + '.'), 'success');
      done();
    });
    input.click();
  }
  async function exportFactory(ctx, f) {
    var r = await safe(getJson(ctx, '/api/factories/export?id=' + encodeURIComponent(f.id)));
    if (!r.ok) return ctx.toast(r.error || 'Could not export it', 'error');
    var blob = new Blob([JSON.stringify(r.data, null, 2)], { type: 'application/json' });
    var a = make('a'); a.href = URL.createObjectURL(blob); a.download = (f.name || 'factory').replace(/[^a-z0-9-]+/gi, '-').toLowerCase() + '.factory.json'; a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }
  /** A factory's steps: Start and End are not steps (the server's stepCount); an older server sends its node count only. */
  function stepsOf(f) { return plural(typeof f.stepCount === 'number' ? f.stepCount : f.nodeCount || 0, 'step'); }
  /** A saved factory's sub line: "1 department, 7 people, 10 steps · edited 3 days ago". */
  function listWords(f) {
    var w = (f.departments && f.departments.length ? plural(f.departments.length, 'department') + ', ' : '') + plural(f.employeeCount || 0, 'person', 'people') + ', ' + stepsOf(f);
    var ed = ago(f.updatedAt);
    return ed ? w + ' · edited ' + ed : w;
  }
  function peopleWords(f) {
    var people = plural(f.employeeCount || 0, 'person', 'people');
    return f.departments ? (f.departments.length ? plural(f.departments.length, 'department') : 'No departments') + ', ' + people : people + ', ' + stepsOf(f);
  }

  // ─── The Factories tab ───
  function mountTab(root, ctx) {
    clear(root);
    var wrap = make('div', 'ds fac-tab', root);
    var bar = make('div', 'ds-bar fac-tab__bar', wrap);
    var main = make('div', 'fac-tab__main', wrap);
    var full = make('div', 'fac-tab__full', wrap); full.hidden = true;

    var state = {
      factories: [], templates: [], runs: [], triggers: [], loaded: false,
      errors: { factories: '', runs: '', triggers: '' },   // why a list could not be loaded, '' when it was
      sel: '', filter: '', sort: (function () { try { return localStorage.getItem('crundi.facSort') || 'run'; } catch (e) { return 'run'; } })(),
      view: 'home', runFilter: 'all', runFactory: '', showAll: false, phone: onPhone(),
      open: (function () { try { return JSON.parse(localStorage.getItem('crundi.facOpen') || '{}') || {}; } catch (e) { return {}; } })(),
    };
    var sub = null, visible = false, form = null;
    var parts = {};

    function remember() { try { localStorage.setItem('crundi.facOpen', JSON.stringify(state.open)); localStorage.setItem('crundi.facSort', state.sort); } catch (e) { /* blocked */ } }
    function folded(key, dflt) { return state.open[key] === undefined ? dflt : state.open[key]; }

    // ── Data ──
    var loading = null;
    function load() {
      if (loading) return loading;
      loading = Promise.all([
        safe(getJson(ctx, '/api/factories')),
        safe(getJson(ctx, '/api/factory-templates'), { templates: [] }),
        safe(getJson(ctx, '/api/factory-runs')),
        safe(getJson(ctx, '/api/factory-triggers')),
      ]).then(function (all) {
        loading = null;
        // A list that did not come says so with Retry: never its empty words, nor a count of 0.
        var why = function (j, key) { return j && Array.isArray(j[key]) ? '' : (j && j.error) || 'the server did not answer'; };
        state.errors = { factories: why(all[0], 'factories'), runs: why(all[2], 'runs'), triggers: why(all[3], 'triggers') };
        state.factories = (all[0] && all[0].factories) || [];
        if (all[0] && Array.isArray(all[0].factories)) facCache = all[0].factories;
        state.templates = all[1].templates || [];
        state.runs = (all[2] && all[2].runs) || [];
        state.triggers = (all[3] && all[3].triggers) || [];
        state.loaded = true;
        draw();
      });
      return loading;
    }
    var again = null;
    var off = onEvent(function () {
      if (!visible || sub) return;
      clearTimeout(again);
      again = setTimeout(load, 250);   // a burst of events is one reload, not one per event
    });
    var mq = window.matchMedia ? window.matchMedia('(max-width: 640px)') : null;
    function onMq() { var p = onPhone(); if (p !== state.phone) { state.phone = p; form = null; build(); } }
    if (mq && mq.addEventListener) mq.addEventListener('change', onMq);

    /** "Could not load the runs: … [Retry]", in the list's place. */
    function failed(host, what, why) { host.appendChild(failMsg('Could not load the ' + what + ': ' + why, load)); }
    function countOf(list, err) { return err ? '' : String(list.length); }
    function lastRunOf(f) { return state.runs.filter(function (r) { return r.factoryId === f.id; })[0] || null; }
    function liveRunOf(f) { return state.runs.filter(function (r) { return r.factoryId === f.id && isLive(r); })[0] || null; }
    function sorted() {
      var q = state.filter.trim().toLowerCase();
      var list = state.factories.filter(function (f) {
        if (!q) return true;
        return [f.name, f.description].concat(f.departments || [], f.people || []).some(function (x) { return String(x || '').toLowerCase().indexOf(q) >= 0; });
      });
      if (state.sort === 'name') return list.sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); });
      return list.sort(function (a, b) {
        var ra = lastRunOf(a), rb = lastRunOf(b);
        if (ra && rb) return String(rb.createdAt).localeCompare(String(ra.createdAt));
        if (ra || rb) return ra ? -1 : 1;
        return String(b.updatedAt).localeCompare(String(a.updatedAt));
      });
    }

    // ── The bar ──
    function drawBar() {
      clear(bar);
      var crumbsList = [{ text: 'Factories', icon: 'factory', onClick: state.view !== 'home' ? function () { show('home'); } : null }];
      if (state.view === 'runs') crumbsList.push({ text: 'All runs' });
      var cr = DS().crumbs(crumbsList, { label: 'Factories' });
      bar.appendChild(cr);
      if (state.view === 'home') monoSpan(countOf(state.factories, state.errors.factories), cr, 'fac-tab__n');
      make('span', 'ds-bar__sp', bar);
      var tools = [
        { label: 'All runs', icon: 'history', cls: 'ds-btn--ghost', run: function () { show('runs'); }, hide: state.view === 'runs' },
        { label: 'Cleanup', icon: 'trash', cls: 'ds-btn--ghost', run: function () { openCleanup(ctx); } },
        { label: 'Import', icon: 'upload', cls: 'ds-btn--ghost', run: function () { importFactory(ctx, load); } },
      ];
      if (state.phone) {
        var more = ib('more', 'More', '', bar);
        more.setAttribute('aria-haspopup', 'menu');
        more.addEventListener('click', function () {
          openRows(more, { title: 'Factories', rows: tools.filter(function (t) { return !t.hide; }).map(function (t) { return { title: t.label, icon: t.icon, run: t.run }; })
            .concat([{ title: 'New factory', icon: 'plus', run: function () { newFactory(ctx, more, state, openEditor); } }]) });
        });
        return;
      }
      tools.forEach(function (t) { if (!t.hide) btn(t.label, 'ds-btn--sm ' + t.cls, t.icon, bar).addEventListener('click', t.run); });
      var nb = btn('New factory', 'ds-btn--sm', 'plus', bar);
      nb.setAttribute('aria-haspopup', 'menu');
      nb.addEventListener('click', function () { newFactory(ctx, nb, state, openEditor); });
    }

    // ── A framed panel with its header (ds-pn, ds-ph) ──
    function panel(parent, iconName, title, n, cls) {
      var p = make('article', 'ds-pn fac-pn' + (cls ? ' ' + cls : ''), parent);
      var h = make('div', 'ds-ph', p);
      var ic1 = make('span', 'ds-ph__ic', h); icon(iconName, '', ic1);
      var t = make('h2', 'ds-ph__title', h, title);
      var k = make('span', 'ds-ph__kind ds-mono', h, n === undefined ? '' : String(n));
      make('span', 'ds-ph__sp', h);
      var tools = make('span', 'ds-ph__tools', h);
      var body = make('div', 'fac-pn__body', p);
      return { el: p, head: h, title: t, n: k, tools: tools, body: body };
    }

    // ── Build the layout once per mode; data fills it (draw) ──
    function build() {
      clear(main);
      parts = {};
      drawBar();
      if (state.view === 'runs') { buildRuns(); draw(); return; }
      if (state.phone) buildPhone(); else buildDesk();
      draw();
    }
    function buildDesk() {
      var cols = make('div', 'fac-cols', main);
      var start = panel(cols, 'play', 'Start a factory', undefined, 'fac-cols__start');
      form = startForm(start.body, ctx, { onStarted: function (run) { openRun(run.id); } });
      var saved = panel(cols, 'factory', 'Saved factories', '', 'fac-cols__saved');
      parts.savedN = saved.n;
      var tools = make('div', 'fac-ltools', saved.body);
      var fFilter = field(tools, 'Filter', 'input', { icon: 'search', cls: 'fac-ltools__f' });
      fFilter.label.classList.add('fac-vh');
      fFilter.box.classList.remove('ds-field--32'); fFilter.box.classList.add('ds-field--28');
      fFilter.input.placeholder = 'Filter by name, department or person';
      fFilter.input.value = state.filter;
      fFilter.input.addEventListener('input', function () { state.filter = fFilter.input.value; drawSaved(); });
      seg(tools, [['run', 'Last run'], ['name', 'Name']], state.sort, function (v) { state.sort = v; remember(); drawSaved(); }, { label: 'Sort' });
      parts.flist = make('div', 'fac-flist', saved.body);
      parts.flist.setAttribute('role', 'list');
      parts.tpl = make('div', 'fac-tpls', saved.body);
      parts.foot = make('div', 'fac-lfoot', saved.el);
      var stack = make('div', 'fac-cols__stack', cols);
      var runs = panel(stack, 'history', 'Recent runs', '', 'fac-pn--runs');
      parts.runsN = runs.n;
      btn('All runs', 'ds-btn--ghost ds-btn--sm', '', runs.tools).addEventListener('click', function () { show('runs'); });
      parts.rlist = make('div', 'fac-rlist', runs.body);
      var trig = panel(stack, 'clock', 'Triggers', '', 'fac-pn--trig');
      parts.trigN = trig.n;
      btn('Add trigger', 'ds-btn--ghost ds-btn--sm', 'plus', trig.tools).addEventListener('click', function () { openTrigger(ctx, ctx.currentProject(), null, load); });
      parts.tlist = make('div', 'fac-rlist', trig.body);
    }
    function buildPhone() {
      var body = make('div', 'fac-phone', main);
      make('p', 'fac-lede', body, 'A team you designed takes one change request to a merged result in its own worktree');
      btn('Start a factory', 'ds-btn--primary fac-phone__go', 'play', body).addEventListener('click', function () { openStart(ctx, { onStarted: function (run) { openRun(run.id); } }); });
      function group(key, title, dflt) {
        var g = make('section', 'fac-pgrp', body);
        var b = make('div', 'fac-pgrp__body');
        var head = DS().sect({ title: title, n: '0', open: folded(key, dflt), body: b, onToggle: function (o) { state.open[key] = o; remember(); } });
        g.appendChild(head); g.appendChild(b);
        return { el: g, head: head, body: b, n: head.querySelector('.ds-sect__n'), right: function (node) { var r = head.querySelector('.ds-sect__r') || make('span', 'ds-sect__r', head); clear(r); if (typeof node === 'string') r.textContent = node; else if (node) r.appendChild(node); } };
      }
      parts.gRun = group('running', 'Running', true);
      parts.gSaved = group('saved', 'Saved factories', true);
      var sortB = make('button', 'fac-sortb', null, state.sort === 'name' ? 'Name' : 'Last run'); sortB.type = 'button';
      sortB.setAttribute('aria-haspopup', 'menu');
      sortB.addEventListener('click', function () {
        openRows(sortB, { title: 'Sort by', rows: [['run', 'Last run'], ['name', 'Name']].map(function (x) { return { title: x[1], tick: state.sort === x[0], run: function () { state.sort = x[0]; sortB.textContent = x[1]; remember(); drawSaved(); } }; }) });
      });
      parts.gSaved.right(sortB);
      var fFilter = field(parts.gSaved.body, 'Filter', 'input', { icon: 'search', cls: 'fac-ltools__f' });
      fFilter.label.classList.add('fac-vh');
      fFilter.input.placeholder = 'Filter factories';
      fFilter.input.value = state.filter;
      fFilter.input.addEventListener('input', function () { state.filter = fFilter.input.value; drawSaved(); });
      parts.flist = make('div', 'fac-flist', parts.gSaved.body);
      parts.more = make('div', 'fac-pgrp__more', parts.gSaved.body);
      parts.tpl = make('div', 'fac-tpls', parts.gSaved.body);
      parts.gPast = group('past', 'Earlier runs', false);
      parts.gTrig = group('triggers', 'Triggers', false);
    }
    function buildRuns() {
      var p = panel(main, 'history', 'All runs', '', 'fac-pn--all');
      parts.allN = p.n;
      parts.chips = make('div', 'fac-chips', p.body);
      parts.chips.setAttribute('role', 'group'); parts.chips.setAttribute('aria-label', 'Show');
      parts.alist = make('div', 'fac-rlist', p.body);
    }

    // ── Fill ──
    function draw() {
      if (!state.loaded) { if (parts.flist && !parts.flist.firstChild) make('p', 'fac-note', parts.flist, 'Loading the factories'); return; }
      drawBar();
      if (form) form.refresh(state.factories, state.errors.factories, load);
      if (state.view === 'runs') { drawAll(); return; }
      drawSaved();
      drawRuns();
      drawTriggers();
      tick(main);
    }
    function factoryItem(f) {
      var sel = state.sel === f.id;
      var item = make('div', 'fac-fitem' + (sel ? ' is-sel' : ''));
      item.setAttribute('role', 'listitem');
      var live = liveRunOf(f), last = lastRunOf(f);
      var rt;
      // The run's own word (decision 28): a crashed or paused run is not running.
      if (live) rt = [runShort(live) ? [liveWord(live) + ', ', { mono: runShort(live) }] : [liveWord(live)]];
      else if (last) rt = [[{ mono: state.phone ? dayWord(Date.parse(last.createdAt)) : when(last.createdAt) }]];
      else rt = [[state.errors.runs ? '' : 'Never run']];
      // The phone opens the read view (3.2, O1), whose "…" holds Edit the flow, Start, Duplicate, Export and Delete.
      var row = DS().lrow({ icon: (f.departments && f.departments.length) ? 'crown' : 'factory', name: f.name, sub: listWords(f), rt: rt, label: f.name + ', ' + listWords(f), onClick: function () { if (state.phone) { openEditor(f.id); return; } state.sel = sel ? '' : f.id; drawSaved(); } });
      if (!state.phone) row.setAttribute('aria-expanded', sel ? 'true' : 'false');
      if (f.departments && f.departments.length) row.querySelector('.ds-lrow__lead').classList.add('fac-crown');
      var rtTop = row.querySelector('.ds-lrow__rt > span');
      if (rtTop) {
        var d = live ? runDot(live) : last ? runDot(last) : { dot: '' };
        var dot = make('span', 'ds-dot fac-fitem__dot' + (d.dot ? ' ds-dot--' + d.dot : ' fac-fitem__dot--none') + (d.live ? ' is-live' : ''));
        rtTop.insertBefore(dot, rtTop.firstChild);
      }
      item.appendChild(row);
      if (!sel || state.phone) return item;
      var x = make('div', 'fac-fx', item);
      if (f.description) make('p', 'fac-fx__desc', x, f.description);
      var pills = make('div', 'fac-fx__pills', x);
      (f.departments || []).forEach(function (d2) { make('span', 'ds-pill ds-pill--dash', pills, d2); });
      var mark = make('span', 'ds-pill ds-pill--edge fac-fx__mark' + (f.runnable ? ' fac-fx__mark--ok' : ' fac-fx__mark--warn'), pills);
      icon(f.runnable ? 'check' : 'alert-triangle', '', mark);
      mark.appendChild(document.createTextNode(f.runnable ? 'Ready' : 'Draft · ' + f.errorCount + ' to fix'));
      var acts = make('div', 'fac-fx__acts', x);
      btn('Edit', 'ds-btn--sm', 'pencil', acts).addEventListener('click', function () { openEditor(f.id); });
      if (live) btn('Open run' + (runShort(live) ? ' ' + runShort(live) : ''), 'ds-btn--ghost ds-btn--sm', '', acts).addEventListener('click', function () { openRun(live.id); });
      var st = btn('Start', 'ds-btn--ghost ds-btn--sm', 'play', acts);
      st.disabled = !f.runnable; if (!f.runnable) st.title = 'Fix it in the editor first';
      st.addEventListener('click', function () { if (form && !state.phone) form.pick(f.id); else openStart(ctx, { factoryId: f.id, onStarted: function (run) { openRun(run.id); } }); });
      btn('Duplicate', 'ds-btn--ghost ds-btn--sm', 'copy', acts).addEventListener('click', async function () { var r = await safe(post(ctx, '/api/factories', { action: 'duplicate', id: f.id })); if (!r.ok) ctx.toast(r.error || 'Could not copy it', 'error'); else { state.sel = r.factory.id; load(); } });
      btn('Export', 'ds-btn--ghost ds-btn--sm', 'download', acts).addEventListener('click', function () { exportFactory(ctx, f); });
      btn('Delete', 'ds-btn--ghost ds-btn--danger ds-btn--sm', 'trash', acts).addEventListener('click', async function () {
        if (!(await confirmDialog({ title: 'Delete "' + f.name + '"?', body: 'Runs that already started keep their own copy', yes: 'Delete', danger: true }))) return;
        var r = await safe(post(ctx, '/api/factories', { action: 'delete', id: f.id }));
        if (!r.ok) ctx.toast(r.error || 'Could not delete it', 'error'); else { state.sel = ''; load(); }
      });
      return item;
    }
    function drawSaved() {
      if (!parts.flist) return;
      var list = sorted();
      // On arrival the first factory is selected, as the mockup and Android draw it; closed by the person, it stays so.
      if (!state.phone && !state.selInit && list.length) { state.selInit = true; if (!state.sel) state.sel = list[0].id; }
      clear(parts.flist);
      var facErr = state.errors.factories;
      if (parts.savedN) parts.savedN.textContent = countOf(state.factories, facErr);
      if (parts.gSaved && parts.gSaved.n) parts.gSaved.n.textContent = countOf(state.factories, facErr);
      if (facErr) failed(parts.flist, 'factories', facErr);
      else if (!state.factories.length) {
        make('p', 'fac-note', parts.flist, 'No factories of your own yet. A factory is a team: a Director who owns the change request and employees with personas, wired together as a flow of steps and decisions. Start from one of the templates, build your own with New factory, or ask any Claude chat to build one for you.');
      } else if (!list.length) make('p', 'fac-note', parts.flist, 'No factory matches "' + state.filter.trim() + '"');
      var cap = state.phone && !state.showAll && !state.filter ? 4 : Infinity;
      list.slice(0, cap).forEach(function (f) { parts.flist.appendChild(factoryItem(f)); });
      if (parts.more) {
        clear(parts.more);
        if (list.length > cap) btn('Show all ' + list.length, 'ds-btn--ghost fac-pgrp__all', '', parts.more).addEventListener('click', function () { state.showAll = true; drawSaved(); });
      }
      if (parts.foot) clear(parts.foot);
      if (parts.foot && !facErr) {
        var running = state.factories.filter(function (f) { var r = liveRunOf(f), w = r && liveWord(r); return w === STATUS.running || w === STATUS.starting; }).length;
        monoSpan(String(state.factories.length), parts.foot); parts.foot.appendChild(document.createTextNode(' ' + (state.factories.length === 1 ? 'factory' : 'factories') + (state.errors.runs ? '' : ', ')));
        if (!state.errors.runs) { monoSpan(String(running), parts.foot); parts.foot.appendChild(document.createTextNode(' running')); }
      }
      drawTemplates();
    }
    function drawTemplates() {
      var host = parts.tpl; if (!host) return;
      clear(host);
      if (!state.templates.length) return;
      var body = make('div', 'fac-tpls__body');
      host.appendChild(DS().sect({ title: 'Templates', n: String(state.templates.length), open: folded('templates', false), body: body, onToggle: function (o) { state.open.templates = o; remember(); } }));
      host.appendChild(body);
      make('p', 'fac-note', body, 'Modelled on how real teams work. Use one as it is, then change it to fit how your team works.');
      state.templates.forEach(function (t) {
        var r = DS().lrow({ tag: 'div', icon: 'copy', name: t.name, sub: t.goodFor, title: t.description + (t.team ? '\nTeam: Director, ' + t.team.join(', ') : '') });
        var rt = make('span', 'ds-lrow__rt fac-tpl__rt', r);
        var use = btn('Use this', 'ds-btn--sm', '', rt);
        use.addEventListener('click', async function () { use.disabled = true; await useTemplate(ctx, t, openEditor); use.disabled = false; });
        body.appendChild(r);
      });
    }
    function openRunFn(run) { openRun(run.id); }
    function drawRuns() {
      var err = state.errors.runs;
      var live = state.runs.filter(isLive), past = state.runs.filter(function (r) { return !isLive(r); });
      if (parts.rlist) {
        clear(parts.rlist);
        if (parts.runsN) parts.runsN.textContent = countOf(state.runs, err);
        if (err) failed(parts.rlist, 'runs', err);
        else if (!state.runs.length) make('p', 'fac-note', parts.rlist, 'No runs yet. Start a factory here, or from a project\'s Factory panel.');
        state.runs.slice(0, 30).forEach(function (r) { parts.rlist.appendChild(runRow(r, { onOpen: openRunFn })); });
      }
      if (parts.gRun) {
        parts.gRun.el.hidden = !live.length;
        parts.gRun.n.textContent = String(live.length);
        clear(parts.gRun.body);
        live.forEach(function (r) { parts.gRun.body.appendChild(runRow(r, { onOpen: openRunFn })); });
      }
      if (parts.gPast) {
        parts.gPast.n.textContent = countOf(past, err);
        clear(parts.gPast.body);
        // Folded, its head says it too: a list that failed is not an empty one.
        parts.gPast.right(err ? 'Not loaded' : '');
        if (err) failed(parts.gPast.body, 'runs', err);
        else if (!past.length) make('p', 'fac-note', parts.gPast.body, 'No earlier runs');
        past.slice(0, 30).forEach(function (r) { parts.gPast.body.appendChild(runRow(r, { onOpen: openRunFn })); });
        if (past.length > 30) btn('All runs', 'ds-btn--ghost fac-pgrp__all', '', parts.gPast.body).addEventListener('click', function () { show('runs'); });
      }
    }
    function factoryName(id) { var f = state.factories.find(function (x) { return x.id === id; }); return f ? f.name : ''; }
    function drawTriggers() {
      var host = parts.tlist || (parts.gTrig && parts.gTrig.body);
      if (!host) return;
      clear(host);
      var err = state.errors.triggers, n = countOf(state.triggers, err);
      if (parts.trigN) parts.trigN.textContent = n;
      if (parts.gTrig) {
        parts.gTrig.n.textContent = n;
        var paused = state.triggers.filter(function (t) { return !t.enabled; }).length;
        parts.gTrig.right(err ? 'Not loaded' : paused ? paused + ' paused' : '');
      }
      if (err) failed(host, 'triggers', err);
      else if (!state.triggers.length) make('p', 'fac-note', host, 'Start a factory at a time of day, when a kanban card enters a column, or when a webhook is called (CI, an issue tracker). The change request is filled in from the card or the call.');
      state.triggers.forEach(function (t) { host.appendChild(triggerRow(t, { factoryName: factoryName(t.factoryId), onOpen: function (tr) { openTrigger(ctx, tr.project, tr, load); } })); });
      if (parts.gTrig) btn('Add a trigger', 'ds-btn--ghost ds-btn--sm fac-pgrp__add', 'plus', host).addEventListener('click', function () { openTrigger(ctx, ctx.currentProject(), null, load); });
    }
    var FILTERS = [['all', 'All'], ['running', 'Running'], ['you', 'Waiting on you'], ['paused', 'Paused'], ['crashed', 'Crashed'], ['finishing', 'Finished: your decision'], ['finished', 'Finished'], ['stopped', 'Stopped'], ['failed', 'Failed']];
    function runMatches(r, k) {
      if (k === 'all') return true;
      if (k === 'you') return r.status === 'waiting' || (r.status === 'running' && !!r.waitingOn && r.waitingOn !== 'paused' && r.waitingOn !== 'usage') || (r.view && r.view.lineTone === 'warn');
      if (k === 'running') return r.status === 'running' || r.status === 'starting';
      return r.status === k;
    }
    function drawAll() {
      clear(parts.chips);
      // Opened from a factory's editor (its Runs n): that factory's runs, until its chip is cleared.
      var runs = state.runFactory ? state.runs.filter(function (r) { return r.factoryId === state.runFactory; }) : state.runs;
      parts.allN.textContent = countOf(runs, state.errors.runs);
      if (state.runFactory) {
        var fc = make('button', 'ds-pill ds-pill--edge fac-chip', parts.chips); fc.type = 'button';
        fc.setAttribute('aria-pressed', 'true');
        fc.title = 'Show every factory\'s runs';
        fc.appendChild(document.createTextNode(factoryName(state.runFactory) || 'This factory'));
        icon('x', 'ds-pill__x', fc);
        fc.addEventListener('click', function () { state.runFactory = ''; drawAll(); });
      }
      clear(parts.alist);
      if (state.errors.runs) { failed(parts.alist, 'runs', state.errors.runs); return; }
      FILTERS.forEach(function (fx) {
        var n = runs.filter(function (r) { return runMatches(r, fx[0]); }).length;
        if (!n && fx[0] !== 'all' && state.runFilter !== fx[0]) return;
        var c = make('button', 'ds-pill ds-pill--edge fac-chip', parts.chips); c.type = 'button';
        c.setAttribute('aria-pressed', state.runFilter === fx[0] ? 'true' : 'false');
        c.appendChild(document.createTextNode(fx[1]));
        make('span', 'ds-mono fac-chip__n', c, String(n));
        c.addEventListener('click', function () { state.runFilter = fx[0]; drawAll(); });
      });
      var list = runs.filter(function (r) { return runMatches(r, state.runFilter); });
      if (!list.length) make('p', 'fac-note', parts.alist, runs.length ? 'No run is in this state' : 'No runs yet. Start a factory from the list, or from a project\'s Factory panel.');
      list.forEach(function (r) { parts.alist.appendChild(runRow(r, { onOpen: openRunFn, project: true })); });
      tick(main);
    }

    // ── Views ──
    function show(view) {
      state.view = view || state.view;
      if (state.view === 'home') state.runFactory = '';
      closeSub();
      build();
      if (!state.loaded) load();
    }
    function closeSub() {
      if (sub) { try { sub.destroy(); } catch (e) { /* gone */ } sub = null; }
      full.hidden = true; clear(full);
      bar.hidden = false; main.hidden = false;
    }
    // The editor may hold changes the server refused: it asks before a run (opened from a notice, a chat, the start form)
    // takes its place. The last one asked for is the one that opens.
    var wanted = null;
    async function openSub(kind, id) {
      if (sub && sub.leave) {
        var asking = !!wanted;
        wanted = [kind, id];
        if (asking) return;
        var go = false;
        try { go = await sub.leave(); } catch (e) { go = true; }
        kind = wanted[0]; id = wanted[1]; wanted = null;
        if (!go) return;
      }
      closeSub();
      bar.hidden = true; main.hidden = true;
      full.hidden = false;
      make('p', 'fac-note fac-tab__loading', full, 'Loading');
      var back = function () { closeSub(); load(); };
      try {
        if (kind === 'run' && window.CrundiFactoryBench && window.CrundiFactoryBench.mountRun) {
          clear(full);
          var hostR = make('div', 'fac-tab__host', full);
          sub = window.CrundiFactoryBench.mountRun(hostR, ctx, id, { onClose: back });
          return;
        }
        var F = await loadFlow(ctx);
        clear(full);
        var host = make('div', 'fac-tab__host', full);
        if (kind === 'editor') {
          var pcs = await fetchWorkers(ctx);
          // The editor's bar: Start a factory opens the start form on this factory; Runs goes back to the list with it picked.
          sub = F.mountEditor(host, { apiFetch: ctx.apiFetch, factoryId: id, workers: pcs, onClose: back,
            onStart: function () { openStart(ctx, { factoryId: id, onStarted: function (run) { openRun(run.id); } }); },
            onRuns: function () { state.sel = id; state.runFactory = id; state.runFilter = 'all'; show('runs'); } });
        } else sub = F.mountViewer(host, { apiFetch: ctx.apiFetch, runId: id, subscribe: onEvent, openChat: function (chatId, name) { openChat(ctx, chatId, name); }, onClose: back });
      } catch (e) {
        clear(full);
        var m = msg(full, e.message || 'It did not load', 'bad');
        btn('Back', 'ds-btn--sm fac-msg__act', 'chevron-left', m).addEventListener('click', back);
      }
    }
    function openEditor(id) { openSub('editor', id); }
    function openRun(id) { openSub('run', id); }

    build();
    return {
      show: function () { visible = true; if (!sub) load(); },
      hide: function () { visible = false; },
      openRun: function (id) { visible = true; openRun(id); },
      refresh: function () { if (!sub) load(); },
      destroy: function () { off(); if (mq && mq.removeEventListener) mq.removeEventListener('change', onMq); closeSub(); },
    };
  }

  // ─── The project's Factory panel: crundi-factory-bench.js draws it ───
  function mountPanel(root, ctx) {
    if (window.CrundiFactoryBench && window.CrundiFactoryBench.mountPanel) return window.CrundiFactoryBench.mountPanel(root, ctx);
    clear(root);
    var box = make('div', 'ds fac-idle', root);
    msg(box, 'The Factory panel did not load. Reload the page.', 'bad');
    return { load: function () {}, destroy: function () {} };
  }

  // The pieces the Factory panel (crundi-factory-bench.js) shares with this tab.
  var kit = {
    getJson: getJson, post: post, serverCaps: serverCaps, onEvent: onEvent, loadFlow: loadFlow, openChat: openChat,
    openStart: openStart, openTrigger: openTrigger, triggerRow: triggerRow, runRow: runRow, waitCard: waitCard,
    confirm: confirmDialog, prompt: promptDialog, pausedText: pausedText, openRows: openRows, dialog: dialog,
    askSecretPins: askSecretPins, tick: tick, runDot: runDot, runLine: runLine, runTime: runTime, runCost: runCost, runShort: runShort,
    statusWord: statusWord, failMsg: failMsg, isLive: isLive, when: when, ago: ago, money: money,
  };

  window.CrundiFactories = {
    mountTab: mountTab, mountPanel: mountPanel, runEvent: runEvent, kit: kit,
    // Kept for older hosts: the start form as a dialog.
    startDialog: openStart, openChat: openChat,
  };
})();
