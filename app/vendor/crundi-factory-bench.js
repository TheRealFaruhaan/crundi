/**
 * crundi-factory-bench.js — the workbench Factory panel and the run screen's Director column (phase 7a, WS).
 *
 * Lives outside webapp-html.js on purpose (that file is one template literal). Built from the design system's shared
 * pieces (CrundiDS.lrow, stat, sect, tree, since; ds-card--list, ds-ph, ds-seg, ds-stats) and the factory cards
 * (CrundiFactoryCards). docs/build/redesign-7a.md 3.4.4, 3.4.5, 3.6 and 3.7.
 *
 *   window.CrundiFactoryBench.mountPanel(root, ctx) -> { load(project), head(), setView(v), openTab(), destroy() }
 *       The project's Factory panel: with nothing running, the explainer, Start a factory, Earlier runs and Triggers
 *       (3.7); with a run going, Tree | Canvas, the Waiting for you card, the tiles, the tree and the foot (3.6). Its
 *       header is the workbench's: head() is what it shows (null while nothing runs), and ctx.panelHead() is called
 *       when that changes.
 *   window.CrundiFactoryBench.mountRun(host, ctx, runId, { onClose }) -> { destroy() }
 *       The Factories tab's run screen: the flow's live view in the canvas column and the Director's chat docked at
 *       the right (`1fr | 420`), its band holding the factory's cards; on the phone (under 641) the run's header,
 *       Live | Detail, the Waiting card, the tree and the dock to the Director's chat (3.4.5).
 *   window.CrundiFactoryBench.runActions   pause, resume, stop, recover, carryOn, moveToServer: the run's controls,
 *       for the Factories tab to share.
 *   window.CrundiFactoryBench.answer(ctx, run, item, ans) -> Promise<{ ok, error }>: a waiting item answered.
 *
 * ctx (the host's, factoryCtx): { apiFetch, toast, icon, currentProject(), projects(), flowJs, flowCss,
 *   openManagerChat(chatId) -> bool, openTab(runId), mountChat(el, chatId, { band, onState }) -> { destroy },
 *   mountChatPanel(el, chatId, { run, band, onState, pinned, onPin, onClose }) -> { setRun, setPinned, destroy } (the
 *   chat panel with its whole header, 3.4.4; without it the run screen draws its own header over mountChat),
 *   panelHead() }. What the Factories file shares is window.CrundiFactories.kit; each piece has a stand-in here, so
 *   the panel draws even where that file is older.
 *
 * Data: the run summary's `view` (capability factory-run-view; 1.5.2 and 1.5.3). Without it, the panel and the run
 * screen keep today's live view (the flow's Viewer). Events, not polls: the factoryRun and factories events redraw;
 * one 60 s refetch runs while a live run is shown, and draws nothing when nothing changed (D6). Timers: one shared
 * 1 s tick, only while a timer that belongs to something live is shown (D10). Nothing else runs while it is still.
 */
(function () {
  'use strict';
  if (window.CrundiFactoryBench) return;

  var LIVE = ['starting', 'running', 'waiting', 'paused', 'crashed', 'finishing'];
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var SVG_ATTRS = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' };

  // ─── Small builders: nodes only, no markup written into the page ───
  function make(tag, cls, parent, text) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined && text !== null) el.textContent = String(text);
    if (parent) parent.appendChild(el);
    return el;
  }
  function icon(parent, name, cls) {
    var set = window.CRUNDI_ICONS;
    var p = set && Object.prototype.hasOwnProperty.call(set, name) ? set[name] : '';
    if (!p || typeof p !== 'string') return null;
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'ic' + (cls ? ' ' + cls : ''));
    for (var a in SVG_ATTRS) svg.setAttribute(a, SVG_ATTRS[a]);
    var shape = /<([a-zA-Z]+)((?:\s+[a-zA-Z][a-zA-Z0-9:-]*="[^"]*")*)\s*\/?>/g, attr = /([a-zA-Z][a-zA-Z0-9:-]*)="([^"]*)"/g, m, n;
    while ((m = shape.exec(p))) {
      var node = document.createElementNS(SVG_NS, m[1]);
      attr.lastIndex = 0;
      while ((n = attr.exec(m[2]))) node.setAttribute(n[1], n[2]);
      svg.appendChild(node);
    }
    parent.appendChild(svg);
    return svg;
  }
  function btn(parent, cls, label, ic, onClick) {
    var b = make('button', 'ds-btn ds-btn--sm' + (cls ? ' ' + cls : ''), parent);
    b.type = 'button';
    if (ic) icon(b, ic);
    make('span', '', b, label);
    if (onClick) b.addEventListener('click', function (e) { onClick(b, e); });
    return b;
  }
  function ib(parent, ic, label, onClick, cls) {
    var b = make('button', 'ds-ib' + (cls ? ' ' + cls : ''), parent);
    b.type = 'button';
    b.title = label;
    b.setAttribute('aria-label', label);
    icon(b, ic);
    if (onClick) b.addEventListener('click', function (e) { onClick(b, e); });
    return b;
  }
  function mono(parent, text, cls) { return make('span', 'ds-mono' + (cls ? ' ' + cls : ''), parent, text); }
  function clear(el) { while (el && el.firstChild) el.removeChild(el.firstChild); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function D() { return window.CrundiDS; }
  function sig(x) { try { return JSON.stringify(x); } catch (e) { return String(Math.random()); } }
  function onPhone() { return !!(window.matchMedia && window.matchMedia('(max-width: 640px)').matches); }
  function store(key, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem(key) || 'null'); localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* blocked */ } return null; }

  // ─── What the Factories file shares (window.CrundiFactories.kit) ───
  // crundi-factories.js loads before this file on every page that has the panel, so its pieces are used as they are
  // (the caps, the flow bundle, the rows, the dialogs): one copy of each.
  function K(name) {
    var k = window.CrundiFactories && window.CrundiFactories.kit;
    if (k && typeof k[name] === 'function') return k[name];
    return function () { throw new Error('The Factories script did not load. Reload the page.'); };
  }
  function onEvent(fn) { return K('onEvent')(fn); }

  // ─── The page's one shared 1 s tick (D10): CrundiDS.tick, only while a live timer is on screen ───
  function tickAdd(root) { D().tick(root); }
  function tickDrop(root) { D().tickDrop(root); }
  function timer(parent, since, cls) {
    var t = mono(parent, D().elapsed(Date.now() - since), cls);
    t.setAttribute('data-ds-since', String(since));
    t.setAttribute('aria-live', 'off');
    return t;
  }

  // ─── Words ───
  // The run's short id: the server's (`short`, DIRECTOR-DECISIONS 20), never one of our own; '' from an older server.
  function short(run) { return (run && (run.short || (run.view && run.view.short))) || ''; }
  /** The run's name, which gives way where there is no room, and its short id, which never does. */
  function nameId(parent, run, sep) {
    // A comma belongs to the name: where the name is cut its dots stand for it too, never a comma alone after them (F248).
    var comma = short(run) && sep.charAt(0) === ',';
    make('span', 'fac-idn', parent, (run.factoryName || 'Factory') + (comma ? ',' : ''));
    if (!short(run)) return;
    var k = make('span', 'fac-idk', parent, comma ? sep.slice(1) : sep);
    mono(k, short(run));
  }
  function hm(ms) { return D().elapsed(ms); }
  function money(n) { return '$' + (Number(n) || 0).toFixed(2); }
  // Time, Handoffs, Cost: the figures of view.figures (O4).
  function figureWords(f) {
    f = f || {};
    var el = f.since ? Date.now() - f.since : f.elapsedMs || 0;
    return { time: hm(el), timeOf: f.maxMinutes ? 'of ' + hm(f.maxMinutes * 60000) : '', handoffs: String(f.handoffs || 0), handoffsOf: f.maxHandoffs ? 'of ' + f.maxHandoffs : '', cost: money(f.costUsd) };
  }
  function infoLine(f) {
    var w = figureWords(f);
    return 'Time ' + w.time + (w.timeOf ? ' ' + w.timeOf : '') + ' · Handoffs ' + w.handoffs + (w.handoffsOf ? ' ' + w.handoffsOf : '') + ' · ' + w.cost;
  }
  // One that is over (stopped, failed, finished) has nothing left to stop, pause or answer.
  function isOver(run) { return LIVE.indexOf(run.status) < 0; }
  /** Whether the server takes an answer or "End the wait now" (its own rule, notAnswering): never on a crashed run or one that is over. */
  function takesAnswers(run) { return !isOver(run) && run.status !== 'crashed'; }
  /** What the run waits on you for, as far as the server would take it: a crashed run only its Recover, one that is over nothing. */
  function waitingOf(run, view) {
    var list = (view && view.waiting) || [];
    return !run || takesAnswers(run) ? list : isOver(run) ? [] : list.filter(function (w) { return w.kind === 'crash'; });
  }
  // "Waiting for you: allow pnpm build and 1 more"
  function waitWords(waiting) {
    if (!waiting || !waiting.length) return null;
    var w = waiting[0], more = waiting.length - 1;
    if (w.kind === 'crash') return ['Crashed: ' + (w.sub || 'recover it to carry on')];
    var lead = w.kind === 'permission' ? ['Waiting for you: allow ', { mono: w.mono || w.title || 'a command' }]
      : w.kind === 'ask' ? ['Waiting for your answer: ' + (w.title || w.prompt || 'a question')]
      : ['Waiting for you: ' + (w.title || 'a decision')];
    if (more > 0) lead.push(' and ' + more + ' more');
    return lead;
  }
  // An older server sends no view: what the run waits on, from the run itself (its status word), so the wait line still says it.
  function oldWaitWords(run) {
    if (!run || isOver(run)) return null;
    if (run.status !== 'crashed' && run.status !== 'finishing' && run.status !== 'waiting' && !run.capHit && !(run.waitingOn && run.waitingOn !== 'paused' && run.waitingOn !== 'usage')) return null;
    var q = takesAnswers(run) && (run.asks || [])[0];
    return q && q.prompt ? ['Waiting for your answer: ' + q.prompt] : [run.capHit && run.status !== 'crashed' ? 'Reached its limit' : K('statusWord')(run)];
  }
  /**
   * What the run's buttons offer now, one rule for the foot and the phone's sheets. A crashed run offers Recover alone,
   * also when it was paused before (Resume would leave it stuck, and the server refuses it). One that is over offers none.
   */
  function runControl(run) {
    if (isOver(run)) return null;
    if (run.status === 'crashed') return { act: 'recover', icon: 'rotate-ccw', word: 'Recover' };
    if ((run.paused || run.capHit) && run.status !== 'finishing') return { act: 'resume', icon: 'play', word: run.capHit ? 'Let it carry on' : 'Resume' };
    if (run.status === 'running' || run.status === 'waiting' || run.status === 'starting') return { act: 'pause', icon: 'pause', word: 'Pause' };
    return null;
  }
  function runControlDo(what, ctx, run, trigger, done) {
    // Opened after the press is done with (as Pause's): a sheet's own row closes its sheet in the same press.
    if (what === 'recover') return Promise.resolve().then(function () { recover(ctx, run, trigger, done); });
    if (what === 'resume') return resume(ctx, run, done);
    if (what === 'pause') return pause(ctx, run, trigger, done);
    if (what === 'stop') return stop(ctx, run, done);
  }
  function parts(parent, line) {
    (Array.isArray(line) ? line : [line]).forEach(function (p) {
      if (p && typeof p === 'object') mono(parent, p.mono);
      else if (p) parent.appendChild(document.createTextNode(String(p)));
    });
  }



  // ─── The run's controls (shared with the Factories tab) ───
  function act(ctx, run, body) {
    return K('post')(ctx, '/api/factory-runs', Object.assign({ id: run.id }, body)).catch(function (e) { return { ok: false, error: e.message }; }).then(function (r) {
      if (!r || !r.ok) ctx.toast((r && r.error) || 'That did not work', 'error');
      return r || { ok: false };
    });
  }
  // Pause with its choices (capability factory-pause-options): let the steps finish their turn, or stop them now, and
  // optionally carry on by itself when the usage window resets. A popover (a sheet on the phone).
  var pausePop = null;
  function pause(ctx, run, trigger, done) {
    done = done || function () {};
    K('serverCaps')(ctx).then(function (caps) {
      if (caps.indexOf('factory-pause-options') < 0) { act(ctx, run, { action: 'pause' }).then(done); return; }
      if (pausePop) pausePop.remove();
      var pop = pausePop = make('div', 'ds ds-pop fac-pause', document.body);
      pop.hidden = true;
      pop.setAttribute('aria-labelledby', 'fac-pause-t');
      var head = make('div', 'ds-pop__head', pop);
      var t = make('div', 'ds-pop__title', head, 'Pause'); t.id = 'fac-pause-t';
      make('div', 'ds-pop__desc', head, 'Nobody new starts a step. Steps in progress can finish their turn, or stop now and carry on at Resume.');
      var body = make('div', 'ds-pop__body fac-pause__body', pop);
      var lab = make('label', 'ds-check', body);
      var cb = make('input', 'ds-check__input', lab); cb.type = 'checkbox';
      var box = make('span', 'ds-check__box', lab); box.setAttribute('aria-hidden', 'true'); icon(box, 'check');
      make('span', 'ds-check__t', lab, 'Carry on by itself when usage resets');
      var acts = make('div', 'fac-pause__acts', pop);
      var go = function (mode) { return function () { D().closePop(); act(ctx, run, { action: 'pause', mode: mode, resumeOnReset: cb.checked }).then(done); }; };
      btn(acts, '', 'Let current steps finish', '', go('finish'));
      btn(acts, 'ds-btn--ghost ds-btn--danger', 'Stop them now', '', go('now'));
      D().openPop(trigger, pop, { align: 'start' });
    });
  }
  function after(done) { return function (r) { if (done) done(r); return r; }; }
  function resume(ctx, run, done) { return act(ctx, run, { action: 'resume' }).then(after(done)); }
  function stop(ctx, run, done) {
    return K('confirm')({ title: 'Stop this factory?', body: 'Its team stops; the worktree is kept', yes: 'Stop', icon: 'stop', danger: true }).then(function (yes) {
      if (yes) return act(ctx, run, { action: 'stop' }).then(after(done));
      return null;
    });
  }
  // Recover, with an optional note for the team.
  var recoverPop = null;
  function recover(ctx, run, trigger, done) {
    // One at a time: the last one's popover goes (closed or not), so none is left behind in the page.
    if (recoverPop) recoverPop.remove();
    var pop = recoverPop = make('div', 'ds ds-pop fac-pause', document.body);
    pop.hidden = true;
    var head = make('div', 'ds-pop__head', pop);
    make('div', 'ds-pop__title', head, 'Recover');
    make('div', 'ds-pop__desc', head, 'It stopped: ' + ((run.crash && run.crash.reason) || 'it was interrupted') + '. Recover picks it up where it was.');
    var body = make('div', 'ds-pop__body fac-pause__body', pop);
    var note = make('textarea', 'ds-area ds-area--side', body); note.rows = 2; note.placeholder = 'Anything the team should know (optional)'; note.setAttribute('aria-label', 'A note for the team');
    var acts = make('div', 'fac-pause__acts', pop);
    btn(acts, 'ds-btn--primary', 'Recover', 'rotate-ccw', function () { D().closePop(); act(ctx, run, { action: 'recover', note: note.value }).then(done || function () {}); });
    D().openPop(trigger, pop, { align: 'start' });
  }
  function carryOn(ctx, run, done) { return resume(ctx, run, done); }
  function moveToServer(ctx, run, workerId, done) {
    var a = (run.pcsAway || []).filter(function (x) { return !workerId || x.workerId === workerId; })[0] || {};
    var who = (a.employees || []).join(', ') || 'Its people';
    return K('confirm')({ title: 'Move ' + who + ' from ' + (a.worker || 'the PC') + ' to this server?', body: 'Their steps start again here from the run’s worktree; work on the PC since their last handoff does not come back', yes: 'Move', danger: false }).then(function (yes) {
      if (yes) return act(ctx, run, { action: 'moveToServer', worker: workerId || a.workerId }).then(after(done));
      return { cancelled: true };
    });
  }
  var runActions = { pause: pause, resume: resume, stop: stop, recover: recover, carryOn: carryOn, moveToServer: moveToServer };

  // ─── The run screen at a card: a Waiting row or a wait line pressed elsewhere opens the run, its Director's chat
  // shown, with the item's card in view and focused (where the Ask and the permission are answered). ───
  var focusNext = null;     // { runId, item }: for the run screen that opens next, or the one open now
  var runScreens = [];      // the run screens mounted now: { runId, focus() }
  function openRunAt(ctx, runId, item) {
    if (!runId) return;
    focusNext = { runId: runId, item: item || null };
    // The run screen is on screen already (its docked chat's own wait line): the card is brought up in place.
    var open = runScreens.filter(function (x) { return x.runId === runId && x.shown(); })[0];
    if (open) { open.focus(); return; }
    ctx.openTab(runId);
  }

  // ─── A waiting item answered (the cards' onAnswer, the Waiting card's buttons) ───
  function answer(ctx, run, w, ans) {
    ans = ans || {};
    var send = function (body) { return K('post')(ctx, '/api/factory-runs', body).catch(function (e) { return { ok: false, error: e.message }; }); };
    if (w.kind === 'permission') {
      return K('serverCaps')(ctx).then(function (caps) {
        if (caps.indexOf('factory-person-permission') < 0) return { ok: false, error: 'This server does not support answering it here: the Director answers it in its chat' };
        var body = { action: 'permission', id: w.id, runId: run.id, allow: !!ans.allow, scope: ans.scope === 'run' ? 'run' : 'once' };
        if (ans.note) body.note = ans.note;
        return send(body);
      });
    }
    if (w.kind === 'ask') {
      var body = { action: 'ask', id: run.id, tokenId: w.tokenId };
      if (ans.skip) body.skip = true;
      else if (ans.other) body.other = ans.other;
      else { body.replyId = ans.replyId; body.note = ans.note || ''; }
      return send(body);
    }
    var a = ans.action;
    if (a === 'carry-on') return send({ action: 'resume', id: run.id });
    if (a === 'recover') return send({ action: 'recover', id: run.id, note: '' });
    if (a === 'move') return moveToServer(ctx, run, w.workerId || '', null);
    // Unlock (the secret's PIN is asked in the Director's chat) and Open the result (its finish card): the chat.
    K('openChat')(ctx, run.managerChatId, 'Director');
    return Promise.resolve({ ok: true });
  }

  // ─── The Waiting for you card (3.4.5, 3.6): rows 48 (52 on the phone) ───
  var ROW_IC = { permission: 'shield', ask: 'ask', secret: 'key', cap: 'alert-triangle', crash: 'alert-triangle', finish: 'flag', 'pc-away': 'server' };
  var ROW_ACT = { secret: ['Unlock', 'unlock'], cap: ['Let it carry on', 'carry-on'], crash: ['Recover', 'recover'], finish: ['Open the result', 'open'], 'pc-away': ['Move to this server', 'move'] };
  function waitingCard(ctx, getRun, waiting, o) {
    o = o || {};
    var card = make('div', 'ds-card ds-card--list ds-card--warn fac-wcard');
    card.setAttribute('role', 'group');
    card.setAttribute('aria-label', 'Waiting for you');
    var h = make('div', 'ds-card__head', card);
    make('span', 'ds-dot ds-dot--warn', h).setAttribute('aria-hidden', 'true');
    make('span', '', h, 'Waiting for you');
    make('span', 'ds-card__n', h, String(waiting.length));
    waiting.forEach(function (w) {
      var opens = w.kind === 'ask';
      var row = make(opens ? 'button' : 'div', 'ds-card__row', card);
      if (opens) row.type = 'button';
      var ri = make('span', 'ds-card__ric', row); icon(ri, ROW_IC[w.kind] || 'alert-triangle');
      var rb = make('span', 'ds-card__rb', row);
      var rt = make('span', 'ds-card__rt', rb);
      if (w.kind === 'permission' && w.mono) { rt.appendChild(document.createTextNode('Allow ')); make('code', 'ds-mono', rt, w.mono); }
      else rt.textContent = w.title || w.prompt || '';
      var sub = w.kind === 'ask' ? (w.sub || 'Ask me') + '. Answer in the Director’s chat' : (w.sub || '');
      if (sub) make('span', 'ds-card__rs', rb, sub);
      var ra = make('span', 'ds-card__ra', row);
      if (w.kind === 'ask') {
        icon(ra, 'chevron-right', 'fac-wcard__chev');
        row.addEventListener('click', function () { if (o.openChat) o.openChat(w); });
        return;
      }
      var words = w.kind === 'permission' ? ['Allow once', null] : ROW_ACT[w.kind] || ['Open', 'open'];
      var b = btn(ra, '', w.label || words[0], '', function () {
        if (b.getAttribute('aria-busy') === 'true') return;
        var run = getRun();
        if (w.kind === 'crash') { recover(ctx, run, b, o.refresh); return; }
        b.setAttribute('aria-busy', 'true'); b.disabled = true;
        answer(ctx, run, w, w.kind === 'permission' ? { allow: true, scope: 'once' } : { action: w.action || words[1] }).then(function (r) {
          b.removeAttribute('aria-busy'); b.disabled = false;
          if (r && r.cancelled) return;
          if (r && r.ok === false && r.error) ctx.toast(r.error, 'error');
          else if (o.refresh) o.refresh();
        });
      });
    });
    return card;
  }

  // ─── An employee's transcript over the panel, with "‹ Tree" or "‹ Canvas" ───
  function overChat(host, chatId, name, backWord, onBack) {
    var over = make('div', 'fac-over', host);
    var bar = make('div', 'fac-over__bar', over);
    var back = btn(bar, 'ds-btn--ghost', backWord, 'chevron-left', function () { over.remove(); if (onBack) onBack(); });
    back.classList.add('fac-over__back');
    make('span', 'fac-over__t', bar, name || 'Chat');
    var tab = make('a', 'ds-ib', bar); tab.href = '/chat/' + encodeURIComponent(chatId); tab.target = '_blank'; tab.rel = 'noopener';
    tab.title = 'Open in a new tab'; tab.setAttribute('aria-label', 'Open in a new tab'); icon(tab, 'external-link');
    var frame = make('iframe', 'fac-over__frame', over); frame.src = '/chat/' + encodeURIComponent(chatId); frame.title = name || 'Chat';
    // The chat page's own back arrow, inside the frame, asks to be closed.
    var msg = function (e) { if (e.origin === location.origin && e.source === frame.contentWindow && e.data && e.data.type === 'crundi-chat-close') { over.remove(); if (onBack) onBack(); } };
    window.addEventListener('message', msg);
    // However it goes (back, the frame's own close, or the panel replacing it), its listener goes with it.
    var remove = over.remove.bind(over);
    over.remove = function () { window.removeEventListener('message', msg); remove(); };
    return over;
  }

  // ─── The run's body from its view: Waiting card, tiles, the tree's head and the tree ───
  function treeBody(ctx, st, o) {
    // st: { run, view, folds, el (host), parts {} }; o: { phone, refresh, openChat(w|row), pick(row) }
    var v = st.view;
    var p = st.parts || (st.parts = {});
    var host = st.el;
    var waiting = waitingOf(st.run, v);
    var wsig = sig(waiting);
    if (p.wsig !== wsig) {
      p.wsig = wsig;
      var nw = waiting.length ? waitingCard(ctx, function () { return st.run; }, waiting, { refresh: o.refresh, openChat: o.openChat }) : make('div', 'fac-none');
      if (p.wait && p.wait.parentNode === host) host.replaceChild(nw, p.wait); else host.insertBefore(nw, host.firstChild);
      p.wait = nw;
    }
    // Tiles: Time, Handoffs, Cost (O4). Still unless the clock runs.
    var f = v.figures || {};
    var fsig = sig([f.since ? 'live:' + f.since : f.elapsedMs, f.maxMinutes, f.handoffs, f.maxHandoffs, f.costUsd]);
    if (p.fsig !== fsig) {
      p.fsig = fsig;
      var w = figureWords(f);
      var tiles = make('div', 'ds-stats fac-tiles');
      tiles.appendChild(D().stat({ k: 'Time', v: w.time, since: f.since || undefined, of: w.timeOf }));
      tiles.appendChild(D().stat({ k: 'Handoffs', v: w.handoffs, of: w.handoffsOf }));
      tiles.appendChild(D().stat({ k: 'Cost', v: w.cost }));
      if (p.tiles && p.tiles.parentNode === host) host.replaceChild(tiles, p.tiles); else host.insertBefore(tiles, p.wait.nextSibling);
      p.tiles = tiles;
    }
    var rows = v.tree || [];
    if (!p.head) {
      var right = make('span', 'fac-sect__tools');
      ib(right, 'max', 'Open all', function () { setAll(true); }, 'ds-ib--row');
      ib(right, 'min', 'Close all', function () { setAll(false); }, 'ds-ib--row');
      p.head = D().sect({ title: 'Departments and branches', n: '0', right: right });
      p.head.classList.add('fac-sect');
      host.appendChild(p.head);
      p.tree = make('div', 'ds-tree fac-tree', host);
      p.tree.setAttribute('role', 'tree');
    }
    var countEl = p.head.querySelector('.ds-sect__n');
    var depts = rows.filter(function (r) { return r.kind === 'department' || (r.level === 1 && r.kind === 'branch') || (r.level === 1 && r.kind === 'ask'); }).length;
    if (countEl && countEl.textContent !== String(depts)) countEl.textContent = String(depts);
    function setAll(open) {
      rows.forEach(function (r) { if (rows.some(function (c) { return c.parent === r.id; })) st.folds[r.id] = open; });
      store(st.foldKey, st.folds);
      draw();
    }
    function draw() {
      D().tree(rows, { el: p.tree, label: 'Departments and branches', folds: st.folds, now: Date.now(),
        onFold: function (id, open) { st.folds[id] = open; store(st.foldKey, st.folds); },
        onPick: function (row) { if (o.pick) o.pick(row); } });
    }
    var tsig = sig(rows);
    if (p.tsig !== tsig) { p.tsig = tsig; draw(); }
    // What stays from today's panel: the run's Wait cards and its review findings, at the foot. A crashed run says so (never
    // Paused, though it was), and one the server takes no answer for has no Wait card: its buttons would be refused.
    var crashed = st.run.status === 'crashed';
    var paused = !isOver(st.run) && !crashed && st.run.paused || null;
    var waits = takesAnswers(st.run) ? (st.run.tokens || []).filter(function (t) { return t.wait; }) : [];
    var extra = sig([waits, st.run.findings || [], paused, crashed]);
    if (p.xsig !== extra) {
      p.xsig = extra;
      if (p.extra) p.extra.remove();
      p.extra = make('div', 'fac-extra', host);
      if (paused || crashed) {
        var al = make('div', 'ds-alert fac-extra__line', p.extra);
        icon(al, crashed ? 'alert-triangle' : 'pause', 'ds-alert__ic');
        make('span', 'ds-alert__t', al, crashed ? K('statusWord')(st.run) : K('pausedText')(paused));
      }
      var wc = K('waitCard');
      waits.forEach(function (t) { if (wc) p.extra.appendChild(wc(ctx, st.run, t, o.refresh)); });
      var fs = st.run.findings || [];
      if (fs.length) {
        var body = make('div', 'fac-findings');
        var openN = fs.filter(function (i) { return i.status === 'open' || i.status === 'claimed'; }).length;
        p.extra.appendChild(D().sect({ title: 'Review findings', n: openN + ' of ' + fs.length, open: false, body: body }));
        fs.forEach(function (i) {
          var s = { open: 'open', claimed: 'said fixed', closed: 'verified', dismissed: 'dismissed' }[i.status] || i.status;
          body.appendChild(D().lrow({ tag: 'div', quiet: true, name: i.id, sub: s + (i.blocking ? ', blocking' : ', nit') + ': ' + i.text + (i.where ? ' (' + i.where + ')' : ''), dot: i.status === 'open' ? 'warn' : 'idle' }));
        });
        p.extra.appendChild(body);
      }
    }
  }

  // ─── The project's Factory panel (3.6, 3.7) ───
  function mountPanel(root, ctx) {
    root.classList.add('ds', 'fac-bench');
    var project = '';
    var busy = false, again = false;
    var state = null;          // { run, view, folds, foldKey, el, parts }
    var viewMode = store('crundi.facBench.view') === 'canvas' ? 'canvas' : 'tree';
    var flow = null;           // the flow's Viewer in the Canvas body (or the fallback)
    var safety = 0;
    var headSig = '';
    var lastSig = '';
    var over = null;
    var stale = false;
    // Events redraw only while the panel shows; one that comes while it is hidden is kept for when it shows again.
    // A project-less factories event (the editor's autosave, about every 1.2 s) changes no run: only the idle lists read it.
    var off = onEvent(function (d) {
      d = d || {};
      if (d.kind === 'factories' && !d.project && state) return;
      if (d.project && String(d.project).toLowerCase() !== project && !(state && d.id === state.run.id)) return;
      if (!shown()) { stale = true; return; }
      load(project);
    });
    function shown() { return root.isConnected && root.offsetParent !== null; }
    // Shown again (a tab switch, a fold): what came meanwhile is read, and the live run's minute refetch (D6) re-armed.
    // The shared tick (CrundiDS.tick) re-arms itself. An observer, not a clock: nothing runs while it is still.
    var io = typeof IntersectionObserver === 'function' ? new IntersectionObserver(function (es) {
      if (!es.some(function (e) { return e.isIntersecting; })) return;
      if (stale || (state && !safety)) { stale = false; load(project); }
    }) : null;
    if (io) io.observe(root);
    var dom = {};

    function dropFlow() { if (flow) { try { flow.view.destroy(); } catch (e) { /* gone */ } flow = null; } }
    function dropOver() { if (over) { over.remove(); over = null; } }
    function headChanged() {
      var h = head();
      var s = sig(h);
      if (s === headSig) return;
      headSig = s;
      if (ctx.panelHead) ctx.panelHead();
    }
    function setView(v) {
      viewMode = v === 'canvas' ? 'canvas' : 'tree';
      store('crundi.facBench.view', viewMode);
      dropOver();
      draw(true);
      headChanged();
    }
    function openTab() { if (state && state.run) ctx.openTab(state.run.id); }
    function openAt(w) { if (state && state.run) openRunAt(ctx, state.run.id, w); }

    // What the workbench's header shows (null while nothing runs: "Factory" and Refresh, as 3.7 has it).
    function head() {
      if (!state) return null;
      var run = state.run, v = state.view || {}, f = v.figures || {};
      var live = !!f.since || (!state.view && ['running', 'waiting', 'starting'].indexOf(run.status) >= 0 && !run.paused);
      var since = f.since || (live && !state.view ? Date.parse(run.createdAt) || 0 : 0);
      // Tree | Canvas needs the run's view (factory-run-view); an older server has the Canvas alone, so no choice is offered.
      var seg = state.view ? '<div class="ds-seg fac-ph-seg" role="radiogroup" aria-label="View">'
        + segItem('tree', 'list', 'Tree') + segItem('canvas', 'network', 'Canvas') + '</div>' : '';
      var waiting = waitingOf(run, v).length;
      var id = short(run);
      return {
        titleHtml: '<span class="ds-ph__title fac-ph-word">Factory</span><span class="fac-ph-run" title="' + esc((run.factoryName || 'Factory') + (id ? ', ' + id : '') + (run.task ? ': ' + run.task : '')) + '"><span class="fac-idn">' + esc(run.factoryName || 'Factory') + (id ? ',' : '') + '</span>' + (id ? '<span class="fac-idk"> <span class="ds-mono">' + esc(id) + '</span></span>' : '') + '</span>',
        // The dot pulses while somebody works (view.working), as in the Factories list; with only a Wait out it is still.
        // A run that waits on the person says so in --warn, also while its clock runs (F240, as Android's bench).
        state: { st: run.status === 'crashed' ? 'input' : run.paused && !live ? 'parked' : waiting ? 'input' : live ? (v.working === true ? 'working' : 'running') : 'parked', word: '', since: live ? since : 0, tip: run.status === 'crashed' ? 'Crashed' : run.paused && !live ? 'Paused' : waiting || !live ? 'Waiting on you' : 'Running' },
        buttons: (seg ? [{ raw: seg }] : []).concat([{ icon: 'max', label: 'Open in Factories', act: 'fac-open', cls: 'fac-ph-open' }]),
        more: moreRows(),
      };
    }
    function segItem(v, ic, label) {
      var on = viewMode === v;
      return '<button type="button" class="ds-seg__item" role="radio" data-action="fac-view" data-view="' + v + '" aria-checked="' + (on ? 'true' : 'false') + '" tabindex="' + (on ? '0' : '-1') + '" title="' + label + '">'
        + (D() ? D().ic(ic, 'ds-seg__ic') : '') + '<span class="fac-ph-seg__t">' + label + '</span></button>';
    }
    // The "…" rows (O5): the figures, Tree and Canvas ticked, Run detail, Pause or Resume, Stop (asks). On the desktop
    // the header's tools and the foot hold the rest, so only Tree and Canvas are there (phoneOnly rows are left out).
    function moreRows() {
      if (!state) return [];
      var run = state.run, f = (state.view || {}).figures;
      var rows = [];
      if (f) rows.push({ info: infoLine(f), phoneOnly: true });
      if (state.view) {
        rows.push({ icon: 'list', title: 'Tree', act: 'fac-view', data: { view: 'tree' }, radio: viewMode === 'tree' });
        rows.push({ icon: 'network', title: 'Canvas', act: 'fac-view', data: { view: 'canvas' }, radio: viewMode === 'canvas' });
      }
      rows.push({ icon: 'history', title: 'Run detail', act: 'fac-open', phoneOnly: true });
      var ctl = runControl(run);
      if (ctl) rows.push({ icon: ctl.icon, title: ctl.word, act: 'fac-' + ctl.act, phoneOnly: true });
      if (!isOver(run)) rows.push({ icon: 'stop', title: 'Stop', act: 'fac-stop', danger: true, phoneOnly: true });
      rows.push({ sep: true });
      return rows;
    }

    async function load(p) {
      var next = String(p || ctx.currentProject() || '').toLowerCase();
      if (next !== project) { dropFlow(); state = null; lastSig = ''; dropOver(); clear(root); dom = {}; }
      project = next;
      if (!project) return;
      if (busy) { again = true; return; }
      busy = true;
      try {
        var caps = await K('serverCaps')(ctx);
        var j = await K('getJson')(ctx, '/api/factory-runs?project=' + encodeURIComponent(project)).catch(function (e) { return { error: e && e.message }; });
        if (!Array.isArray(j && j.runs)) {
          // The runs did not come: what is drawn stays (a live run's minute refetch asks again); with nothing drawn, why and Retry.
          if (!state) { lastSig = ''; loadFailed('runs', (j && j.error) || 'the server did not answer'); }
          return;
        }
        var runs = j.runs;
        var active = runs.filter(function (r) { return LIVE.indexOf(r.status) >= 0; })[0];
        if (active) {
          var full = await K('getJson')(ctx, '/api/factory-runs/get?id=' + encodeURIComponent(active.id)).catch(function () { return {}; });
          var run = full.run || active;
          var view = caps.indexOf('factory-run-view') >= 0 ? run.view || full.view || null : null;
          var s = sig([run, view]);
          if (s !== lastSig) {
            lastSig = s;
            var same = state && state.run.id === run.id;
            var foldKey = 'crundi.facBench.folds.' + run.id;
            state = { run: run, view: view, folds: same ? state.folds : store(foldKey) || {}, foldKey: foldKey, el: same ? state.el : null, parts: same ? state.parts : {} };
            draw(!same);
          }
        } else {
          var trig = await K('getJson')(ctx, '/api/factory-triggers?project=' + encodeURIComponent(project)).catch(function (e) { return { error: e && e.message }; });
          var trigErr = Array.isArray(trig && trig.triggers) ? '' : (trig && trig.error) || 'the server did not answer';
          var s2 = sig(['idle', runs.slice(0, 8), trigErr || trig.triggers]);
          if (s2 !== lastSig || state) {
            lastSig = s2;
            dropFlow();
            state = null;
            idle(runs.slice(0, 8), trigErr ? [] : trig.triggers, trigErr);
          }
        }
      } finally {
        busy = false;
        headChanged();
        tickAdd(root);
        clearTimeout(safety);
        safety = 0;
        // One safety refetch a minute, only while a live run is shown (D6); it draws nothing when nothing changed.
        if (state && shown()) safety = setTimeout(function () { safety = 0; if (shown()) load(project); }, 60000);
        if (again) { again = false; load(project); }
      }
    }

    // ─── 3.7: nothing running ───
    function loadFailed(what, why) {
      dropOver();
      clear(root);
      dom = {};
      root.classList.remove('fac-bench--live');
      root.style.overflow = '';
      make('div', 'fac-idle', root).appendChild(K('failMsg')('Could not load the ' + what + ': ' + why, function () { load(project); }));
    }
    function idle(past, triggers, trigErr) {
      dropOver();
      clear(root);
      dom = {};
      root.classList.remove('fac-bench--live');
      root.style.overflow = '';
      var box = make('div', 'fac-idle', root);
      make('p', 'fac-idle__lede', box, 'A team you designed takes one change request to a merged result in its own worktree. One runs at a time per project.');
      var start = btn(box, 'ds-btn--primary fac-idle__start', 'Start a factory', 'play', function () { K('openStart')(ctx, { project: project, onStarted: function () { load(project); } }); });
      start.classList.remove('ds-btn--sm');
      if (past.length) {
        var pb = make('div', 'fac-idle__list');
        box.appendChild(D().sect({ title: 'Earlier runs', n: String(past.length), open: store('crundi.facBench.past') !== false, body: pb, onToggle: function (o) { store('crundi.facBench.past', o); } }));
        box.appendChild(pb);
        past.forEach(function (r) { pb.appendChild(K('runRow')(r, { onOpen: function () { ctx.openTab(r.id); } })); });
      }
      var tb = make('div', 'fac-idle__list');
      // Triggers, its count (0 too) and Add a trigger in the head, so it is there folded or not (3.7).
      var add = btn(null, 'ds-btn--ghost fac-idle__add', 'Add a trigger', 'plus', function (b, e) { if (e) e.stopPropagation(); K('openTrigger')(ctx, project, null, function () { load(project); }); });
      var sopen = store('crundi.facBench.trig');
      box.appendChild(D().sect({ title: 'Triggers', n: trigErr ? '' : String(triggers.length), right: add, open: trigErr ? true : sopen === null ? triggers.length > 0 : !!sopen, body: tb, onToggle: function (o) { store('crundi.facBench.trig', o); } }));
      box.appendChild(tb);
      if (trigErr) tb.appendChild(K('failMsg')('Could not load the triggers: ' + trigErr, function () { load(project); }));
      else if (!triggers.length) make('p', 'fac-idle__note', tb, 'Start a factory at a time of day, when a kanban card enters a column, or when a webhook is called. The change request is filled in from the card or the call.');
      triggers.forEach(function (t) { tb.appendChild(K('triggerRow')(t, { onOpen: function () { K('openTrigger')(ctx, project, t, function () { load(project); }); } })); });
    }

    // ─── 3.6: a run going ───
    function draw(fresh) {
      if (!state) return;
      root.classList.add('fac-bench--live');
      // The workbench's cell body scrolls a tab panel; a live bench scrolls its own body instead (its foot stays put).
      root.style.overflow = 'hidden';
      if (fresh || !dom.body) {
        dropOver();
        clear(root);
        dropFlow();
        dom = {};
        dom.body = make('div', 'fac-bench__body', root);
        dom.foot = make('div', 'fac-bench__foot', root);
        dom.dock = make('div', 'fac-dock', root);
        state.parts = {};
        state.el = null;
      }
      var run = state.run, v = state.view;
      // The foot: Pause or Resume, Stop, then Run detail.
      var footSig = sig([run.status, !!run.paused, !!run.capHit]);
      if (dom.footSig !== footSig) {
        dom.footSig = footSig;
        clear(dom.foot);
        var ctl = runControl(run);
        if (ctl) btn(dom.foot, '', ctl.word, ctl.icon, function (b) { runControlDo(ctl.act, ctx, state.run, b, function () { load(project); }); });
        if (!isOver(run)) btn(dom.foot, 'ds-btn--ghost ds-btn--danger', 'Stop', 'stop', function () { stop(ctx, state.run, function () { load(project); }); });
        make('span', 'fac-bench__sp', dom.foot);
        (run.pcsAway || []).forEach(function (a) { btn(dom.foot, 'ds-btn--ghost', 'Move to this server', 'server', function () { moveToServer(ctx, state.run, a.workerId, function () { load(project); }); }).title = a.worker + ' is offline: ' + (a.employees || []).join(', ') + ' wait for it'; });
        btn(dom.foot, 'ds-btn--ghost', 'Run detail', 'history', function () { ctx.openTab(state.run.id); });
      }
      // The dock to the Director's chat (the phone).
      var dir = v && (v.tree || []).filter(function (r) { return r.kind === 'director'; })[0];
      var dockSig = sig([run.managerChatId, dir && dir.sub]);
      if (dom.dockSig !== dockSig) {
        dom.dockSig = dockSig;
        clear(dom.dock);
        icon(dom.dock, 'crown', 'fac-dock__ic');
        var tx = make('span', 'fac-dock__t', dom.dock);
        make('span', 'fac-dock__name', tx, 'Director');
        make('span', 'fac-dock__line', tx, (dir && dir.sub) || (v && v.line) || '');
        btn(dom.dock, '', 'Chat', 'message-square', function () { K('openChat')(ctx, state.run.managerChatId, 'Director'); }).disabled = !run.managerChatId;
      }
      dom.dock.hidden = !run.managerChatId;
      if (viewMode === 'canvas' || !v) {
        if (dom.mode !== 'canvas' || (!v) !== !!dom.noView) {
          clear(dom.body);
          state.parts = {};
          dom.mode = 'canvas';
          dom.noView = !v;
          dom.body.classList.add('fac-bench__body--canvas');
          dom.waitLine = make('button', 'fac-waitline', dom.body); dom.waitLine.type = 'button';
          // The wait line opens what answers it: the run screen at its card (the Tree without the view is not there).
          dom.waitLine.addEventListener('click', function () { openAt(state && waitingOf(state.run, state.view)[0]); });
          dom.canvas = make('div', 'fac-bench__canvas', dom.body);
          mountFlow(dom.canvas, run.id);
        }
        var ww = v ? waitWords(waitingOf(run, v)) : oldWaitWords(run);
        dom.waitLine.hidden = !ww;
        var wsig = sig(ww);
        if (ww && dom.waitSig !== wsig) { dom.waitSig = wsig; clear(dom.waitLine); make('span', 'fac-waitline__ring', dom.waitLine).appendChild(make('i')); parts(make('span', 'fac-waitline__t', dom.waitLine), ww); }
      } else {
        if (dom.mode !== 'tree') {
          dropFlow();
          clear(dom.body);
          dom.body.classList.remove('fac-bench__body--canvas');
          dom.mode = 'tree';
          state.parts = {};
          state.el = dom.body;
        }
        state.el = dom.body;
        treeBody(ctx, state, {
          refresh: function () { load(project); },
          // The Ask's row: the run screen at its card, in the Director's chat (where it is answered).
          openChat: function (w) { openAt(w); },
          pick: function (row) {
            var t = row.target || {};
            if (row.kind === 'director' || (t.chatId && t.chatId === state.run.managerChatId)) { K('openChat')(ctx, state.run.managerChatId, 'Director'); return; }
            if (t.tokenId && row.kind === 'ask') { openAt({ kind: 'ask', tokenId: t.tokenId }); return; }
            if (t.chatId) { if (over) over.remove(); over = overChat(root, t.chatId, row.name, 'Tree', function () { over = null; }); }
          },
        });
      }
      tickAdd(root);
    }
    function mountFlow(el, runId) {
      dropFlow();
      flow = { runId: runId, view: { destroy: function () {} } };
      var mine = flow;
      K('loadFlow')(ctx).then(function (F) {
        if (flow !== mine) return;
        // chrome: false: the panel's header, wait line and foot are the run's bar here (decision 12), so the view draws none.
        flow.view = F.mountViewer(el, { apiFetch: ctx.apiFetch, runId: runId, subscribe: function (fn) { return onEvent(fn); }, mode: 'panel', chrome: false, openChat: function (chatId, name) {
          if (chatId === (state && state.run.managerChatId)) { K('openChat')(ctx, chatId, name); return; }
          if (over) over.remove(); over = overChat(root, chatId, name, 'Canvas', function () { over = null; });
        } });
      }).catch(function (err) {
        clear(el);
        var a = make('div', 'ds-alert fac-err', el); icon(a, 'alert-triangle', 'ds-alert__ic'); make('span', 'ds-alert__t', a, err.message || 'The live view did not load');
        btn(a, 'ds-alert__act', 'Retry', 'refresh', function () { mountFlow(el, runId); });
      });
    }

    return {
      load: load,
      head: head,
      setView: setView,
      openTab: openTab,
      // The phone's "…" rows act here.
      act: function (what, trigger) {
        if (!state) return;
        runControlDo(what, ctx, state.run, trigger || dom.foot, function () { load(project); });
      },
      destroy: function () { dropFlow(); off(); clearTimeout(safety); tickDrop(root); if (io) io.disconnect(); if (over) over.remove(); },
    };
  }

  // ─── The Factories tab's run screen (3.4.4, 3.4.5) ───
  function mountRun(host, ctx, runId, o) {
    o = o || {};
    host.classList.add('ds', 'fac-run');
    var run = null, view = null, caps = [];
    var flow = null, chat = null, band = null, lastSig = '';
    var phone = null;
    var mode = 'live';
    // The phone's Live: the tree (default) or the canvas, kept for every run screen.
    var phoneView = store('crundi.facRun.phoneView') === 'canvas' ? 'canvas' : 'tree';
    function setPhoneView(v) { phoneView = v; store('crundi.facRun.phoneView', v); phone = null; build(); paint(); }
    function foldAll(open) {
      (st.view && st.view.tree || []).forEach(function (r) { if ((st.view.tree || []).some(function (c) { return c.parent === r.id; })) st.folds[r.id] = open; });
      store(st.foldKey, st.folds);
      st.parts.tsig = '';
      paint();
    }
    var folds = store('crundi.facBench.folds.' + runId) || {};
    var st = { run: null, view: null, folds: folds, foldKey: 'crundi.facBench.folds.' + runId, el: null, parts: {} };
    var chatState = { state: '', since: 0 };
    var hidden = store('crundi.facRun.chatHidden') === true;
    // The docked chat's width (its left edge drags, 320 to 60% of the screen) and Pin, which locks it (3.4.4: the
    // column is the chat panel, and a panel's Pin keeps its size). Both kept for every run screen.
    var chatW = Number(store('crundi.facRun.chatW')) || 0;
    var chatPin = store('crundi.facRun.chatPin') === true;
    var stale = false;
    // Events redraw only while the screen shows; one that comes while it is hidden is kept for when it shows again.
    var off = onEvent(function (d) {
      if (d && d.id && d.id !== runId && d.kind !== 'factories') return;
      if (!shown()) { stale = true; return; }
      load();
    });
    function shown() { return host.isConnected && host.offsetParent !== null; }
    // The live view's events (and the phone's Detail's): only while the screen shows. One that came while it was hidden is
    // told once on show, whatever the run's status: the view reads again by itself only while the run goes (F223).
    var relayed = [];
    function relay(fn) {
      relayed.push(fn);
      var end = onEvent(function (d) { if (shown()) fn(d); });
      return function () { relayed = relayed.filter(function (x) { return x !== fn; }); end(); };
    }
    // Shown again (a tab switch): what came meanwhile is read, and a live run's minute refetch (D6) re-armed. An observer,
    // not a clock, as the panel's.
    var io = typeof IntersectionObserver === 'function' ? new IntersectionObserver(function (es) {
      if (!es.some(function (e) { return e.isIntersecting; })) return;
      var missed = stale;
      if (missed || (run && !safety && !isOver(run))) { stale = false; load(); }
      if (missed) relayed.slice().forEach(function (fn) { fn({ id: runId }); });
    }) : null;
    if (io) io.observe(host);
    var mq = window.matchMedia ? window.matchMedia('(max-width: 640px)') : null;
    var onMq = function () { build(); };
    if (mq && mq.addEventListener) mq.addEventListener('change', onMq);
    var safety = 0;
    var dom = {};

    function dropFlow() { if (flow) { try { flow.destroy(); } catch (e) { /* gone */ } flow = null; } }
    function dropChat() { if (chat) { try { chat.destroy(); } catch (e) { /* gone */ } chat = null; band = null; } }
    function viewer(el, opts) {
      var mine = { destroy: function () {} };
      flow = mine;
      K('loadFlow')(ctx).then(function (F) {
        if (flow !== mine) return;
        var v = F.mountViewer(el, Object.assign({ apiFetch: dom.aside ? watched(mine) : ctx.apiFetch, runId: runId, subscribe: relay, openChat: function (chatId, name) {
          if (chatId && run && chatId === run.managerChatId && !phone) { showChat(true); return; }
          K('openChat')(ctx, chatId, name);
        }, onClose: o.onClose }, opts || {}));
        // A run it cannot draw: the view goes for a message with "Open it again" (its error boundary's), at once or later.
        var mo = dom.aside ? new MutationObserver(function () { if (flow === mine && el.querySelector(':scope > .ff-loading > button')) ownColumn(); }) : null;
        if (mo) mo.observe(el, { childList: true });
        mine.destroy = function () { if (mo) mo.disconnect(); v.destroy(); };
        // The Viewer's own slot for the chat (PB1's chatSlot): the view holds the one chat column (under its bar, at the
        // right). Our grid has had one column from the start (build), so nothing moves when it takes it; a bundle without
        // the slot leaves the chat in our second column.
        if (dom.aside) { try { v.chatSlot(dom.aside); } catch (e) { ownColumn(); } }
      }).catch(function (err) {
        if (flow !== mine) return;
        ownColumn();
        clear(el);
        var a = make('div', 'ds-alert fac-err', el); icon(a, 'alert-triangle', 'ds-alert__ic'); make('span', 'ds-alert__t', a, err.message || 'The live view did not load');
        btn(a, 'ds-alert__act', 'Back', 'chevron-left', function () { if (o.onClose) o.onClose(); });
      });
    }
    /** The chat in our own grid's second column, with its way back: no live view holds it. A view that draws later takes it still. */
    function ownColumn() {
      if (!dom.work) return;
      dom.work.classList.remove('fac-run__work--slot');
      if (dom.reopen) dom.reopen.style.display = '';   // a view that had taken the chat put this away
    }
    /**
     * The view's own fetch, watched for what keeps it from drawing: a run whose events (or itself) do not load, or make
     * nothing to draw, leaves it at "Loading the run…", which never takes the chat, so the chat and its way back are ours
     * meanwhile (F227). Events that did load get half a second to be drawn first, once.
     */
    function watched(mine) {
      // A view that has drawn keeps the chat, whatever a later read does.
      var out = function () { if (flow === mine && dom.work && !dom.work.classList.contains('ff-chat-taken')) ownColumn(); };
      var none = function (e) { out(); throw e; };
      var given = false;
      return function (path, opts) {
        return ctx.apiFetch(path, opts).then(function (res) {
          if (!/^\/api\/factory-runs\/(events|get)\?/.test(path)) return res;
          var read = res.json;
          res.json = function () { return read.call(res).then(function (j) { if (/events/.test(path)) { if (!(j && j.ok && j.total)) out(); else if (!given) { given = true; setTimeout(out, 500); } } return j; }, none); };
          return res;
        }, none);
      };
    }
    function cardsAnswer(w, ans) { return answer(ctx, run, w, ans).then(function (r) { if (r && r.ok) load(); return r; }); }
    function drawBand() {
      var f = focusNext && focusNext.runId === runId ? focusNext : null;
      if (!band || !window.CrundiFactoryCards) return;
      // The Director's own requests (own: true) are left out: its chat shows its own prompt for them (decision 22).
      var items = waitingOf(run, view).filter(function (w) { return !w.own; });
      var n = window.CrundiFactoryCards.render(band, items, { onAnswer: cardsAnswer, onOpen: function () { showChat(true); } });
      if (!f) return;
      // Once, whatever the band holds: an item answered meanwhile must not leave a later card taking the focus (F187).
      focusNext = null;
      if (n || waitingOf(run, view).length) showChat(true);
      if (n) focusCard(f.item);
    }
    // Once the band is on screen: the chat may be on its way there (its column opens, or the view is taking it). An
    // observer that ends with the first sight of it, not a clock.
    var seen = null;
    function focusCard(item) {
      if (seen) { seen.disconnect(); seen = null; }
      if (!band) return;
      if (band.offsetParent || typeof IntersectionObserver !== 'function') { window.CrundiFactoryCards.focus(band, item); return; }
      var at = band;
      seen = new IntersectionObserver(function (es) {
        if (!es.some(function (e) { return e.isIntersecting; })) return;
        seen.disconnect(); seen = null;
        if (band === at) window.CrundiFactoryCards.focus(at, item);
      });
      seen.observe(at);
    }
    var screen = { runId: runId, shown: shown, focus: function () { if (phone) { if (focusNext && focusNext.runId === runId) { focusNext = null; phoneChat(); } return; } drawBand(); } };
    runScreens.push(screen);
    // The phone has no docked chat: the Director's chat page over the run (it draws the same cards under its transcript).
    var overEl = null;
    function phoneChat() {
      if (!run || !run.managerChatId) return;
      if (overEl) overEl.remove();
      overEl = overChat(host, run.managerChatId, 'Director', 'Run', function () { overEl = null; });
    }

    function chatHead(parent) {
      var h = make('div', 'ds-ph fac-dchat__ph', parent);
      var ic0 = make('span', 'ds-ph__ic fac-dchat__crown', h); icon(ic0, 'crown');
      make('span', 'ds-ph__title', h, 'Director');
      var k = make('span', 'fac-ph-run', h);
      dom.chatKind = k;
      dom.chatState = make('span', 'ds-ph__state', h);
      make('span', 'ds-ph__sp', h);
      var tools = make('span', 'ds-ph__tools', h);
      ib(tools, 'dock', 'Open in the workbench', function () { if (run) K('openChat')(ctx, run.managerChatId, 'Director'); }, 'ds-ph__tool');
      ib(tools, 'x', 'Close the Director’s chat', function () { showChat(false); }, 'ds-ph__close');
      paintChatHead();
    }
    function paintChatHead() {
      if (!dom.chatKind || !run) return;
      var ks = sig([run.factoryName, short(run)]);
      if (dom.chatKindSig !== ks) { dom.chatKindSig = ks; clear(dom.chatKind); nameId(dom.chatKind, run, ', '); }
      var ss = sig(chatState);
      if (dom.chatStateSig === ss) return;
      dom.chatStateSig = ss;
      clear(dom.chatState);
      var working = chatState.state === 'working';
      var d = make('span', 'ds-dot ' + (working ? 'ds-dot--ok is-live' : chatState.state === 'waiting' || chatState.state === 'input' ? 'ds-dot--warn' : 'ds-dot--parked'), dom.chatState);
      d.setAttribute('aria-hidden', 'true');
      dom.chatState.title = working ? 'Working' : chatState.state ? 'Waiting' : '';
      if (working && chatState.since) timer(dom.chatState, chatState.since);
      tickAdd(host);
    }
    // The column's width: a CSS variable on the grid, kept when it changes.
    function setChatW(w) {
      if (!dom.work) return;
      if (w) dom.work.style.setProperty('--fac-dchat-w', Math.round(w) + 'px');
      else dom.work.style.removeProperty('--fac-dchat-w');
    }
    // The left edge drags the width (pointer capture; nothing moves at rest). Pinned, it does not.
    function grip(aside) {
      var g = make('div', 'fac-dchat__grip', aside);
      g.setAttribute('aria-hidden', 'true');
      g.title = 'Drag to resize';
      g.addEventListener('pointerdown', function (e) {
        if (chatPin || e.button !== 0) return;
        e.preventDefault();
        g.setPointerCapture(e.pointerId);
        var box = dom.work.getBoundingClientRect();
        var move = function (ev) { chatW = Math.max(320, Math.min(box.width * 0.6, box.right - ev.clientX)); setChatW(chatW); };
        var up = function () { g.removeEventListener('pointermove', move); g.removeEventListener('pointerup', up); g.removeEventListener('pointercancel', up); store('crundi.facRun.chatW', Math.round(chatW)); };
        g.addEventListener('pointermove', move);
        g.addEventListener('pointerup', up);
        g.addEventListener('pointercancel', up);
      });
      g.addEventListener('dblclick', function () { if (chatPin) return; chatW = 0; setChatW(0); store('crundi.facRun.chatW', 0); });
    }
    function showChat(on) {
      hidden = !on;
      store('crundi.facRun.chatHidden', hidden);
      if (dom.work) dom.work.classList.toggle('fac-run__work--nochat', hidden);
      if (dom.reopen) dom.reopen.hidden = !hidden;
    }

    function build() {
      if (!run) return;   // built once the run is known: its first drawing is its last layout (F205)
      var nowPhone = onPhone();
      if (phone === nowPhone && dom.root) return;
      phone = nowPhone;
      dropFlow(); dropChat();
      clear(host);
      dom = { root: true };
      st.parts = {};
      if (!phone) {
        // Desktop: the live view | the Director's chat (420).
        // One column from the start: the view takes the chat into its own (chatSlot); until then the chat is not drawn.
        dom.work = make('div', 'fac-run__work fac-run__work--slot' + (hidden ? ' fac-run__work--nochat' : ''), host);
        var canvas = make('div', 'fac-run__canvas', dom.work);
        var flowEl = make('div', 'fac-run__flow', canvas);
        dom.reopen = btn(canvas, 'fac-run__reopen', 'Director’s chat', 'message-square', function () { showChat(true); });
        dom.reopen.hidden = !hidden;
        dom.aside = make('aside', 'fac-dchat', dom.work);
        dom.aside.setAttribute('aria-label', 'The Director’s chat');
        grip(dom.aside);
        setChatW(chatW);
        // The page's chat panel (its header and every chat tool) mounts in paint() once the run names its chat;
        // a host without one keeps this column's own header over the chat.
        if (!ctx.mountChatPanel) { chatHead(dom.aside); dom.chatBody = make('div', 'fac-dchat__body', dom.aside); }
        viewer(flowEl, {});
      } else {
        // The phone: the run's header, Live | Detail, then the Waiting card, the tree and the dock (3.4.5).
        var ph = make('div', 'ds-ph fac-run__ph', host);
        var pic = make('span', 'ds-ph__ic fac-dchat__crown', ph); icon(pic, 'crown');
        dom.pTitle = make('span', 'ds-ph__title', ph, '');
        dom.pState = make('span', 'ds-ph__state', ph);
        make('span', 'ds-ph__sp', ph);
        var tools = make('span', 'ds-ph__tools', ph);
        ib(tools, 'more', 'More', function (b) { phoneSheet(b); }, 'ds-ph__fold');
        if (o.onClose) ib(tools, 'x', 'Close', function () { o.onClose(); }, 'ds-ph__close');
        var segWrap = make('div', 'fac-run__seg', host);
        var seg = make('div', 'ds-seg ds-seg--full', segWrap);
        seg.setAttribute('role', 'radiogroup'); seg.setAttribute('aria-label', 'Run view');
        [['live', 'Live'], ['detail', 'Detail']].forEach(function (x) {
          var b = make('button', 'ds-seg__item', seg, x[1]); b.type = 'button'; b.setAttribute('role', 'radio');
          b.setAttribute('aria-checked', mode === x[0] ? 'true' : 'false'); b.tabIndex = mode === x[0] ? 0 : -1;
          b.addEventListener('click', function () { if (mode === x[0]) return; mode = x[0]; phone = null; build(); paint(); });
        });
        dom.pBody = make('div', 'fac-run__pbody', host);
        if (mode === 'detail') {
          // Run detail: the flow's own (PB1's mountDetail) when the bundle has it, else today's live view and its timeline.
          var det = make('div', 'fac-run__flow', dom.pBody);
          K('loadFlow')(ctx).then(function (F) {
            if (typeof F.mountDetail === 'function') { var dv = F.mountDetail(det, { apiFetch: ctx.apiFetch, runId: runId, subscribe: relay }); flow = { destroy: function () { dv.destroy(); } }; }
            else viewer(det, {});
          }).catch(function () { viewer(det, {}); });
        } else if (phoneView === 'canvas' || !view) {
          // The canvas bare (its chrome, Live | Detail too, is this screen's), under the wait line, which opens the
          // Director's chat. An older server sends no view, so no tree: it has the canvas alone.
          dom.pBody.classList.add('fac-run__pbody--canvas');
          dom.pWait = make('button', 'fac-waitline', dom.pBody); dom.pWait.type = 'button'; dom.pWait.hidden = true;
          dom.pWait.addEventListener('click', function () { phoneChat(); });
          var cv = make('div', 'fac-run__flow', dom.pBody);
          viewer(cv, { mode: 'panel', chrome: false });
        } else {
          dom.pTree = make('div', 'fac-run__tree', dom.pBody);
          st.el = dom.pTree;
        }
        dom.dock = make('div', 'fac-dock fac-dock--on', host);
      }
      paint();
    }
    function phoneSheet(trigger) {
      if (!run) return;
      var sh = make('div', 'ds ds-sheet fac-sheet', document.body);
      sh.hidden = true;
      sh.setAttribute('role', 'dialog');
      sh.setAttribute('aria-label', 'Run');
      make('div', 'ds-sheet__grab', sh);
      make('div', 'ds-sheet__title', sh, (run.factoryName || 'Factory') + (short(run) ? ', ' + short(run) : ''));
      var f = view && view.figures;
      if (f) { var info = make('div', 'ds-sheet__info fac-sheet__info', sh); parts(info, ['Time ', { mono: figureWords(f).time }, ' ' + figureWords(f).timeOf + ' · Handoffs ', { mono: figureWords(f).handoffs }, ' ' + figureWords(f).handoffsOf + ' · ', { mono: figureWords(f).cost }]); }
      var row = function (ic, title, fn, cls, checked) {
        var r = make('button', 'ds-sheet__row' + (cls ? ' ' + cls : ''), sh); r.type = 'button';
        icon(r, ic);
        make('span', 'ds-sheet__t', r, title);
        if (checked !== undefined) { r.setAttribute('role', 'menuitemradio'); r.setAttribute('aria-checked', checked ? 'true' : 'false'); if (checked) { var v = make('span', 'ds-sheet__value', r); icon(v, 'check'); } }
        r.addEventListener('click', function () { D().closeSheet(); fn(r); });
      };
      row('list', 'Live', function () { mode = 'live'; phone = null; build(); paint(); }, '', mode === 'live');
      row('history', 'Run detail', function () { mode = 'detail'; phone = null; build(); paint(); }, '', mode === 'detail');
      // Live's Tree | Canvas (O5), and Open all / Close all for the tree (in place of a section head on the phone).
      if (mode === 'live' && view) {
        row('list', 'Tree', function () { setPhoneView('tree'); }, '', phoneView === 'tree');
        row('network', 'Canvas', function () { setPhoneView('canvas'); }, '', phoneView === 'canvas');
        if (phoneView === 'tree') {
          row('max', 'Open all', function () { foldAll(true); });
          row('min', 'Close all', function () { foldAll(false); });
        }
      }
      var ctl = runControl(run);
      if (ctl) row(ctl.icon, ctl.word, function () { runControlDo(ctl.act, ctx, run, trigger, load); });
      if (!isOver(run)) row('stop', 'Stop', function () { stop(ctx, run, load); }, 'ds-sheet__row--danger');
      var mo = new MutationObserver(function () { if (sh.hidden) { mo.disconnect(); setTimeout(function () { if (sh.hidden) sh.remove(); }, 400); } });
      mo.observe(sh, { attributes: true, attributeFilter: ['hidden'] });
      D().openSheet(sh);
    }

    function paint() {
      if (!run || !dom.root) return;
      if (!phone) {
        if (ctx.mountChatPanel && dom.aside && !chat && dom.panelFor !== (run.managerChatId || '')) {
          // Tried once per chat id: the run naming its chat later puts the chat panel in the column's place.
          dom.panelFor = run.managerChatId || '';
          if (dom.chatBody) { clear(dom.aside); grip(dom.aside); dom.chatBody = dom.noChat = dom.chatKind = dom.chatState = null; dom.chatKindSig = dom.chatStateSig = ''; }
          var runWords = { name: run.factoryName || 'Factory', id: short(run) };
          if (run.managerChatId) {
            chat = ctx.mountChatPanel(dom.aside, run.managerChatId, {
              run: runWords, pinned: chatPin,
              band: function (el) { band = el; drawBand(); return function () { band = null; }; },
              onPin: function (on) { chatPin = on; store('crundi.facRun.chatPin', on); dom.aside.classList.toggle('is-pinned', on); },
              onClose: function () { showChat(false); },
            });
            dom.aside.classList.toggle('is-pinned', chatPin);
          }
          if (!chat) { chatHead(dom.aside); dom.chatBody = make('div', 'fac-dchat__body', dom.aside); }
        }
        if (chat && chat.setRun) chat.setRun({ name: run.factoryName || 'Factory', id: short(run) });
        paintChatHead();
        if (!chat && dom.chatBody && run.managerChatId) {
          if (ctx.mountChat) chat = ctx.mountChat(dom.chatBody, run.managerChatId, {
            band: function (el) { band = el; drawBand(); return function () { band = null; }; },
            onState: function (x) { chatState = { state: (x && x.state) || '', since: x && x.state === 'working' ? Number(x.since) || 0 : 0 }; paintChatHead(); },
          });
          else {
            // No chat mount on this host: the compact chat page, which shows the same cards under its transcript.
            var fr = make('iframe', 'fac-over__frame', dom.chatBody); fr.src = '/chat/' + encodeURIComponent(run.managerChatId); fr.title = 'The Director’s chat';
            chat = { destroy: function () { fr.remove(); } };
          }
        }
        if (!run.managerChatId && dom.chatBody && !dom.noChat) { dom.noChat = make('p', 'fac-dchat__none', dom.chatBody, 'The Director’s chat is not open yet'); }
        drawBand();
        tickAdd(host);
        return;
      }
      // The phone.
      var ts = sig([run.factoryName, short(run), run.task]);
      if (dom.pTitleSig !== ts) {
        dom.pTitleSig = ts; clear(dom.pTitle);
        nameId(dom.pTitle, run, ' ');
        // The change request's title after them, on the same line (WS-7); it gives way first, then the name, never the id.
        if (run.task) make('span', 'fac-ph-task', dom.pTitle, run.task);
        dom.pTitle.title = (run.factoryName || 'Factory') + (short(run) ? ' ' + short(run) : '') + (run.task ? ': ' + run.task : '');
      }
      var f = (view && view.figures) || {};
      // Waits on the person: --warn, whether its clock runs or has stopped (finished: Merge, Keep or Discard; F240), as the panel's head and Android.
      var asked = waitingOf(run, view || {}).length > 0 && run.status !== 'crashed' && !(run.paused && !f.since);
      var ss = sig([f.since || 0, run.status, !!(view && view.working), asked]);
      if (dom.pStateSig !== ss) { dom.pStateSig = ss; clear(dom.pState); var dd = make('span', 'ds-dot ' + (asked ? 'ds-dot--warn' : f.since ? 'ds-dot--ok' + (view && view.working === true ? ' is-live' : '') : run.status === 'crashed' ? 'ds-dot--bad' : 'ds-dot--parked'), dom.pState); dd.setAttribute('aria-hidden', 'true'); if (f.since) timer(dom.pState, f.since); else if (run.status === 'crashed') make('span', '', dom.pState, K('statusWord')(run)); }
      if (dom.pTree && view) {
        treeBody(ctx, st, {
          phone: true,
          refresh: load,
          openChat: function () { phoneChat(); },
          pick: function (row) { var t = row.target || {}; K('openChat')(ctx, row.kind === 'director' || row.kind === 'ask' ? run.managerChatId : t.chatId || run.managerChatId, row.name); },
        });
      }
      var dir = view && (view.tree || []).filter(function (r) { return r.kind === 'director'; })[0];
      var dsig = sig([run.managerChatId, dir && dir.sub]);
      if (dom.dockSig !== dsig) {
        dom.dockSig = dsig;
        clear(dom.dock);
        icon(dom.dock, 'crown', 'fac-dock__ic');
        var tx = make('span', 'fac-dock__t', dom.dock);
        make('span', 'fac-dock__name', tx, 'Director');
        make('span', 'fac-dock__line', tx, (dir && dir.sub) || (view && view.line) || '');
        btn(dom.dock, '', 'Chat', 'message-square', function () { K('openChat')(ctx, run.managerChatId, 'Director'); }).disabled = !run.managerChatId;
      }
      dom.dock.hidden = !run.managerChatId;
      if (dom.pWait) {
        var ww = view ? waitWords(waitingOf(run, view)) : oldWaitWords(run);
        dom.pWait.hidden = !ww;
        var wsg = sig(ww);
        if (ww && dom.pWaitSig !== wsg) { dom.pWaitSig = wsg; clear(dom.pWait); make('span', 'fac-waitline__ring', dom.pWait).appendChild(make('i')); parts(make('span', 'fac-waitline__t', dom.pWait), ww); }
      }
      if (focusNext && focusNext.runId === runId) { focusNext = null; phoneChat(); }
      tickAdd(host);
    }

    var gone = false;
    // One safety refetch a minute, only while a live run is shown (D6); hidden, the observer re-arms it on show.
    function arm(r) {
      if (LIVE.indexOf(r.status) >= 0 && shown()) safety = setTimeout(function () { safety = 0; if (shown()) load(); }, 60000);
    }
    function loadFailed(why) {
      clear(host);
      var box = make('div', 'fac-err', host);
      var m = K('failMsg')('Could not load the run: ' + why, function () { note(); load(); });
      box.appendChild(m);
      if (o.onClose) btn(m, 'fac-msg__act', 'Back', 'chevron-left', function () { o.onClose(); });
    }
    function note() { clear(host); make('p', 'fac-note fac-tab__loading', host, 'Loading'); }
    async function load() {
      caps = await K('serverCaps')(ctx);
      var j = await K('getJson')(ctx, '/api/factory-runs/get?id=' + encodeURIComponent(runId)).catch(function (e) { return { error: e && e.message }; });
      if (gone) return;
      var r = (j && j.run) || null;
      clearTimeout(safety);
      safety = 0;
      // Failed: what is drawn stays and is asked for again in a minute; with nothing drawn yet, why, Retry and the way back.
      if (!r) { if (run) arm(run); else loadFailed((j && j.error) || 'the server did not answer'); return; }
      var v = caps.indexOf('factory-run-view') >= 0 ? r.view || j.view || null : null;
      var s = sig([r, v]);
      arm(r);
      if (s === lastSig) return;
      lastSig = s;
      run = r; view = v;
      st.run = r; st.view = v;
      if (!dom.root) build(); else paint();
    }
    note();
    // The view's bundle meanwhile, so it is there when the run is.
    K('loadFlow')(ctx).catch(function () { /* said where the view goes */ });
    load();
    return {
      reload: load,
      showChat: showChat,
      destroy: function () { gone = true; off(); clearTimeout(safety); if (io) io.disconnect(); if (seen) seen.disconnect(); dropFlow(); dropChat(); tickDrop(host); if (overEl) overEl.remove(); runScreens = runScreens.filter(function (x) { return x !== screen; }); if (mq && mq.removeEventListener) mq.removeEventListener('change', onMq); clear(host); },
    };
  }

  window.CrundiFactoryBench = {
    mountPanel: mountPanel,
    mountRun: mountRun,
    runActions: runActions,
    answer: answer,
    // Opens the run screen at an item's card (a wait line elsewhere, e.g. the workbench Director chat's).
    openRunAt: openRunAt,
    // Pieces for the Factories tab and the tests.
    waitWords: waitWords,
    infoLine: infoLine,
  };
})();
