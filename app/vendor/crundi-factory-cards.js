// The factory's cards: what a run waits on the person for (docs/build/redesign-7a.md, 3.4.4).
//
// One drawing for every place that shows them: the run view's Director chat (through the chat's opts.band), the
// workbench Factory panel, and the compact chat page. Their styles are src/design-system/factory.css (fac-) and the
// shared components (ds-), the ask card the chat's own question card (cc-q, chat-log.css).
//
//   CrundiFactoryCards.render(el, waiting, { onAnswer, onOpen, only })  -> how many cards it drew
//   CrundiFactoryCards.focus(el, item)  brings item's card (or the first) into view and focuses its first control
//     waiting: the run's view.waiting (1.5.2), what needs the person, the most blocking first:
//       { kind: 'permission', id, title, mono, sub, head, who, dept, passedBy, why, cwd, canRule, secret }
//       { kind: 'ask', tokenId, nodeId, title, sub, prompt, branch, replies: [{ id, label, hint }], other, skip }
//       { kind: 'secret' | 'cap' | 'crash' | 'finish' | 'pc-away', title, sub, action }
//     onAnswer(item, answer) -> a Promise of { ok, error } or { cancelled: true } (or a plain value), where answer is
//       permission: { allow: true | false, scope: 'once' | 'run' }      (POST /api/factory-runs action permission)
//       ask:        { replyId, note }  or  { other }  or  { skip: true }   (today's ask action)
//       the rest:   { action: 'unlock' | 'carry-on' | 'recover' | 'open' | 'move' }
//     onOpen(item): a card's title was pressed (the host opens what it is about); optional.
//     only: a list of kinds to draw (the band draws all; a place may want fewer).
//   Called again with new data it keeps every card whose data did not change, so a half-written note, a pressed
//   button's echo and the focus survive a refresh; a card that is gone from the data goes. It keeps no clock and
//   reaches no network: the host does both.
//
// "Allow for this run" is left out for a secret, and wherever the request cannot become a rule (canRule false).
(function () {
  'use strict';
  if (window.CrundiFactoryCards) return;

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var SVG_ATTRS = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' };

  function make(tag, cls, parent, text) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined && text !== null) el.textContent = String(text);
    if (parent) parent.appendChild(el);
    return el;
  }
  // An icon of the one set (window.CRUNDI_ICONS), built as nodes: no markup is written.
  function icon(parent, name, cls) {
    var set = window.CRUNDI_ICONS;
    var p = set && Object.prototype.hasOwnProperty.call(set, name) ? set[name] : '';
    if (!p || typeof p !== 'string' || !document.createElementNS) return null;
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
  function button(parent, cls, label, ic) {
    var b = make('button', 'ds-btn ds-btn--sm' + (cls ? ' ' + cls : ''), parent);
    b.setAttribute('type', 'button');
    if (ic) icon(b, ic);
    var sp = make('span', 'ds-spin', b);
    sp.setAttribute('aria-hidden', 'true');
    var t = make('span', 'fac-bt', b, label);
    return { b: b, t: t, label: label };
  }
  function str(v) { return v === undefined || v === null ? '' : String(v); }
  function sentence(s) { s = str(s).trim(); return !s ? '' : /[.!?…]$/.test(s) ? s : s + '.'; }
  function keyOf(w) {
    if (w.kind === 'permission') return 'p:' + str(w.id);
    if (w.kind === 'ask') return 'a:' + str(w.tokenId || w.nodeId);
    return w.kind + ':' + str(w.id || w.title);
  }

  // ─── The words the server leaves to the card ───
  // The head: "Panel dev, in Web shell, wants to run a command". The server may send it whole (head); else it is
  // made from who and dept, or from the sub line "Panel dev, Web shell".
  function permHead(w) {
    if (w.head) return str(w.head);
    var who = str(w.who), dept = str(w.dept);
    if (!who && w.sub) { var parts = str(w.sub).split(', '); who = parts[0] || ''; dept = dept || parts.slice(1).join(', '); }
    var what = w.secret ? 'wants to use a secret' : w.mono ? 'wants to run a command' : 'asks for permission';
    if (!who) return w.title ? str(w.title) : 'A team member ' + what;
    return who + (dept ? ', in ' + dept + ',' : '') + ' ' + what;
  }
  // The why: "In apps/web. Passed up by Web lead, who cannot allow commands in this run."
  function permWhy(w) {
    var out = [];
    // The server's own sentence (DIRECTOR-DECISIONS 2: "In apps/web. Passed up by Web lead, who …") is shown as it is.
    if (/^(In |Passed up by )/.test(str(w.why).trim())) return str(w.why).trim();
    if (w.cwd) out.push('In ' + str(w.cwd) + '.');
    var by = str(w.passedBy), why = str(w.why).trim();
    if (by && why && why.indexOf(by + ' ') === 0) out.push('Passed up by ' + by + ', who ' + sentence(why.slice(by.length + 1)));
    else {
      if (by) out.push('Passed up by ' + by + '.');
      if (why) out.push(sentence(why));
    }
    return out.join(' ');
  }
  var ACTIONS = {
    secret: { action: 'unlock', label: 'Unlock', icon: 'key' },
    cap: { action: 'carry-on', label: 'Let it carry on', icon: 'play' },
    crash: { action: 'recover', label: 'Recover', icon: 'rotate-ccw' },
    finish: { action: 'open', label: 'Open the result', icon: 'flag' },
    'pc-away': { action: 'move', label: 'Move to this server', icon: 'server' },
  };
  var BUSY = { 'allow-once': 'Allowing…', 'allow-run': 'Allowing…', deny: 'Denying…', unlock: 'Unlocking…', 'carry-on': 'Carrying on…', recover: 'Recovering…', open: 'Opening…', move: 'Moving…', ask: 'Sending…' };

  // ─── Answering: one at a time per card, the pressed button's echo, the server's words on failure ───
  function answer(card, item, ans, btn, busyKey, opts) {
    var k = card.__fac;
    if (k.busy || !opts.onAnswer) return;
    k.busy = true;
    setAlert(card, '');
    var btns = card.querySelectorAll('button');
    for (var i = 0; i < btns.length; i++) btns[i].disabled = true;
    if (btn) { btn.b.disabled = false; btn.b.setAttribute('aria-busy', 'true'); btn.t.textContent = BUSY[busyKey] || 'Sending…'; }
    var done = function (res) {
      k.busy = false;
      var bad = res && res.ok === false;
      if (btn) { btn.b.removeAttribute('aria-busy'); btn.t.textContent = btn.label; }
      if (res && res.cancelled) {
        // The person said no in a confirmation: nothing was sent, nothing to say.
        for (var c = 0; c < btns.length; c++) btns[c].disabled = false;
        return;
      }
      if (bad) {
        for (var j = 0; j < btns.length; j++) btns[j].disabled = false;
        setAlert(card, (res && res.error) || 'That did not go through. Try again.');
      } else {
        // Answered: the card stays, still, until the host's next data takes it away.
        k.answered = true;
        card.classList.add('is-answered');
      }
    };
    var out;
    try { out = opts.onAnswer(item, ans); } catch (e) { done({ ok: false, error: e && e.message }); return; }
    if (out && typeof out.then === 'function') out.then(done, function (e) { done({ ok: false, error: e && e.message }); });
    else done(out);
  }
  function setAlert(card, text) {
    var k = card.__fac;
    if (!text) { if (k.alert) k.alert.hidden = true; return; }
    if (!k.alert) {
      k.alert = make('div', 'ds-alert fac-card__alert', null);
      k.alert.setAttribute('role', 'alert');
      icon(k.alert, 'alert-triangle', 'ds-alert__ic');
      k.alertT = make('span', 'ds-alert__t', k.alert);
      var x = make('button', 'ds-ib ds-ib--row ds-alert__x', k.alert);
      x.setAttribute('type', 'button');
      x.setAttribute('title', 'Dismiss');
      x.setAttribute('aria-label', 'Dismiss');
      icon(x, 'x');
      x.addEventListener('click', function () { k.alert.hidden = true; });
      card.appendChild(k.alert);
    }
    k.alertT.textContent = text;
    k.alert.hidden = false;
  }

  // ─── The permission card ───
  function permCard(w, opts) {
    var card = make('div', 'ds-card ds-card--edge2 fac-perm');
    card.setAttribute('role', 'group');
    card.__fac = {};
    var h = make('div', 'fac-perm__h', card);
    icon(h, 'shield', 'fac-perm__ic');
    var ht = make(opts.onOpen ? 'button' : 'span', 'fac-perm__t', h, permHead(w));
    if (opts.onOpen) { ht.setAttribute('type', 'button'); ht.addEventListener('click', function () { opts.onOpen(w); }); }
    var id = 'fac-perm-' + str(w.id).replace(/[^\w-]/g, '');
    ht.id = id;
    card.setAttribute('aria-labelledby', id);
    if (w.mono) make('code', 'fac-perm__cmd', card, w.mono);
    else if (w.title) make('div', 'fac-perm__what', card, w.title);
    var why = permWhy(w);
    if (why) make('div', 'fac-perm__why', card, why);
    var acts = make('div', 'fac-perm__acts', card);
    var once = button(acts, '', 'Allow once');
    once.b.addEventListener('click', function () { answer(card, w, { allow: true, scope: 'once' }, once, 'allow-once', opts); });
    if (!w.secret && w.canRule !== false) {
      var run = button(acts, 'ds-btn--ghost', 'Allow for this run');
      run.b.addEventListener('click', function () { answer(card, w, { allow: true, scope: 'run' }, run, 'allow-run', opts); });
    }
    var deny = button(acts, 'ds-btn--ghost ds-btn--danger', 'Deny');
    deny.b.addEventListener('click', function () { answer(card, w, { allow: false, scope: 'once' }, deny, 'deny', opts); });
    return card;
  }

  // ─── The Ask me card: the chat's question card ───
  // The choices are numbered keycaps with their hint; the pencil opens a note under a choice (sent with it); a choice
  // with no note goes at once. "Something else" and Skip are there when the run takes them (other, skip).
  // A waiting item's branch: {home, id, name} since the view's 1.5.2, a plain name from older servers.
  function branchName(b) { return !b ? '' : typeof b === 'string' ? b : str(b.name || b.id); }
  function askCard(w, opts, was) {
    var card = make('div', 'cc-card cc-q fac-ask');
    card.setAttribute('role', 'group');
    var k = card.__fac = { note: (was && was.note) || '', noteFor: (was && was.noteFor) || '', other: (was && was.other) || '' };
    function draw() {
      while (card.firstChild) card.removeChild(card.firstChild);
      k.alert = null;
      var meta = make('div', 'cc-q__meta', card);
      icon(meta, 'ask', 'fac-ask__ic');
      make('span', 'cc-q__hdr', meta, branchName(w.branch) ? 'Ask me, in the ' + branchName(w.branch) + ' branch' : (w.sub || 'Ask me'));
      var tid = 'fac-ask-' + str(w.tokenId || w.nodeId).replace(/[^\w-]/g, '');
      var title = make('h3', 'cc-q__title', card, w.prompt || w.title || '');
      title.id = tid;
      card.setAttribute('aria-labelledby', tid);
      (w.replies || []).forEach(function (rp, i) {
        var row = make('div', 'cc-q__opt' + (k.noteFor === rp.id ? ' is-picked' : ''), card);
        var pick = make('button', 'cc-q__pick', row);
        pick.setAttribute('type', 'button');
        pick.setAttribute('aria-pressed', k.noteFor === rp.id ? 'true' : 'false');
        var key = make('span', 'cc-q__key', pick);
        if (k.noteFor === rp.id) icon(key, 'check'); else key.textContent = i < 9 ? String(i + 1) : '';
        var body = make('span', 'cc-q__body', pick);
        make('span', 'cc-q__label', body, rp.label);
        if (rp.hint) make('span', 'cc-q__desc', body, rp.hint);
        var btn = { b: pick, t: body.firstChild, label: str(rp.label) };
        pick.addEventListener('click', function () {
          if (k.noteFor && k.noteFor !== rp.id) { k.noteFor = rp.id; draw(); return; }
          answer(card, w, { replyId: rp.id, note: k.noteFor === rp.id ? k.note.trim() : '' }, btn, 'ask', opts);
        });
        var nb = make('button', 'ds-ib cc-q__nb' + (k.noteFor === rp.id ? ' is-on' : ''), row);
        nb.setAttribute('type', 'button');
        nb.setAttribute('title', 'Add a note to this choice');
        nb.setAttribute('aria-label', 'Add a note to this choice');
        nb.setAttribute('aria-pressed', k.noteFor === rp.id ? 'true' : 'false');
        icon(nb, 'pencil');
        nb.addEventListener('click', function () { k.noteFor = rp.id; draw(); focusNote(); });
        if (k.noteFor === rp.id) {
          var nf = make('label', 'ds-field cc-q__note', row);
          var ni = make('input', 'ds-field__input', nf);
          ni.type = 'text';
          ni.placeholder = 'Note for the team about this choice';
          ni.setAttribute('aria-label', 'Note for the team about this choice');
          ni.value = k.note;
          ni.addEventListener('input', function () { k.note = ni.value; });
          ni.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); answer(card, w, { replyId: rp.id, note: k.note.trim() }, btn, 'ask', opts); } });
          var nx = make('button', 'ds-ib ds-ib--row', nf);
          nx.setAttribute('type', 'button');
          nx.setAttribute('title', 'Remove the note');
          nx.setAttribute('aria-label', 'Remove the note');
          icon(nx, 'x');
          nx.addEventListener('click', function (e) { e.preventDefault(); k.note = ''; k.noteFor = ''; draw(); });
          k.noteInput = ni;
        }
      });
      if (w.other || w.skip) {
        var other = make('div', 'cc-q__else', card);
        var acts = make('span', 'cc-q__acts', null);
        var send = null;
        if (w.other) {
          var ok = make('span', 'cc-q__key', other);
          icon(ok, 'pencil');
          var oi = make('input', 'cc-q__input', other);
          oi.type = 'text';
          oi.placeholder = 'Something else';
          oi.setAttribute('aria-label', 'Something else');
          oi.value = k.other;
          send = button(acts, 'ds-btn--primary', 'Send');
          send.b.hidden = !k.other.trim();
          oi.addEventListener('input', function () { k.other = oi.value; send.b.hidden = !k.other.trim(); });
          oi.addEventListener('keydown', function (e) { if (e.key === 'Enter' && k.other.trim()) { e.preventDefault(); answer(card, w, { other: k.other.trim() }, send, 'ask', opts); } });
          send.b.addEventListener('click', function () { if (k.other.trim()) answer(card, w, { other: k.other.trim() }, send, 'ask', opts); });
        }
        if (w.skip) {
          var skip = button(acts, 'ds-btn--ghost', 'Skip');
          if (send) acts.insertBefore(skip.b, send.b);
          skip.b.addEventListener('click', function () { answer(card, w, { skip: true }, skip, 'ask', opts); });
        }
        other.appendChild(acts);
      }
    }
    function focusNote() { var ni = k.noteInput; if (ni && ni.focus) setTimeout(function () { try { ni.focus(); } catch (e) {} }, 0); }
    draw();
    return card;
  }

  // ─── The rest: a secret's PIN, a limit hit, a crash, the finished run, a PC away ───
  function lineCard(w, opts) {
    var a = ACTIONS[w.kind] || { action: str(w.action) || 'open', label: 'Open', icon: 'chevron-right' };
    var card = make('div', 'ds-alert fac-wait fac-wait--' + str(w.kind).replace(/[^\w-]/g, ''));
    card.setAttribute('role', 'group');
    card.__fac = {};
    icon(card, w.kind === 'finish' ? 'flag' : w.kind === 'secret' ? 'key' : 'alert-triangle', 'ds-alert__ic');
    var t = make('span', 'ds-alert__t', card);
    make('span', 'fac-wait__t', t, w.title);
    if (w.sub) { t.appendChild(document.createTextNode(' ')); make('span', 'fac-wait__sub', t, w.sub); }
    var b = button(card, 'ds-alert__act', w.label || a.label);
    b.b.addEventListener('click', function () { answer(card, w, { action: w.action || a.action }, b, w.action || a.action, opts); });
    return card;
  }

  function sig(w) { try { return JSON.stringify(w); } catch (e) { return String(Math.random()); } }
  function render(el, waiting, opts) {
    if (!el) return 0;
    opts = opts || {};
    var list = Array.isArray(waiting) ? waiting.filter(function (w) { return w && w.kind && (!opts.only || opts.only.indexOf(w.kind) >= 0); }) : [];
    var host = el.__facCards || (el.__facCards = { cards: {}, sig: {} });
    if (!el.classList.contains('fac-cards')) el.classList.add('fac-cards');
    var seen = {}, order = [];
    list.forEach(function (w) {
      var key = keyOf(w), s = sig(w);
      if (seen[key]) return;
      seen[key] = true;
      if (!host.cards[key] || host.sig[key] !== s) {
        var old = host.cards[key];
        // An ask card drawn again keeps what the person had written: only its data's look is new.
        var card = w.kind === 'permission' ? permCard(w, opts) : w.kind === 'ask' ? askCard(w, opts, old && old.__fac) : lineCard(w, opts);
        card.setAttribute('data-fac-key', key);
        if (old && old.parentNode === el) el.replaceChild(card, old);
        host.cards[key] = card;
        host.sig[key] = s;
      }
      order.push(key);
    });
    for (var key in host.cards) if (!seen[key]) { if (host.cards[key].parentNode === el) el.removeChild(host.cards[key]); delete host.cards[key]; delete host.sig[key]; }
    var at = el.firstChild;
    order.forEach(function (key) {
      var c = host.cards[key];
      if (c === at) { at = at.nextSibling; return; }
      el.insertBefore(c, at);
    });
    el.hidden = order.length === 0;
    return order.length;
  }

  // Brings an item's card (or the first card) into view in its scrolling column and puts the focus on its first
  // control, without moving anything else: a wait line or a Waiting row pressed elsewhere lands on what answers it.
  function focus(el, item) {
    if (!el) return false;
    // An item of unknown kind (a wait line knows only the id): a permission's key or an ask's.
    var keys = !item ? [] : item.kind ? [keyOf(item)] : ['p:' + (item.id || ''), 'a:' + (item.id || '')];
    var card = null;
    for (var i = 0; i < keys.length && !card; i++) card = el.querySelector('[data-fac-key="' + String(keys[i]).replace(/["\\]/g, '') + '"]');
    if (!card) card = el.querySelector('[data-fac-key]');
    if (!card) return false;
    if (card.scrollIntoView) card.scrollIntoView({ block: 'nearest' });
    var c = card.querySelector('button:not([disabled]), input, textarea');
    if (c && c.focus) { try { c.focus({ preventScroll: true }); } catch (e) { c.focus(); } }
    return true;
  }
  window.CrundiFactoryCards = { render: render, focus: focus, keyOf: keyOf, permHead: permHead, permWhy: permWhy };
})();
