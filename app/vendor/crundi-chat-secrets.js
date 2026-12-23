/**
 * crundi-chat-secrets.js — secrets pre-authorised for one chat, in the browser.
 *
 * Shared by the workbench (src/webapp-html.js) and the compact chat page
 * (/chat/<id>, crundi-chat-page.js), so both offer the same thing:
 *
 *   - a popover (open(sid, { trigger })): what is pre-authorised for this chat (names and
 *     when each runs out, never a value or a PIN), revoke one or all, and
 *     pre-authorise more: pick secrets, a duration, type each PIN once;
 *   - the cards of what Claude asks for (requests()): who, what for, the command,
 *     the PIN or passphrase, "Allow for this chat", Reject and Allow. The same card
 *     floats over the workbench, stands in the Secrets tab and over the compact chat.
 *
 * Styles: src/design-system/chat-log.css (cc-sec, cc-req, cc-dots).
 *
 * The server keeps the PINs in memory only (src/chat-secrets.js). A
 * pre-authorised secret is used by that chat's secret_run without asking;
 * secret_get still asks every time. Offered only when the server lists the
 * capability 'chat-secret-preauth' (supported()); an older server has no
 * route for it, and a call that meets one says so in plain words.
 *
 * No prompt/confirm/alert: a web view inside the phone app shows none.
 */
(function () {
  'use strict';

  var CAP = 'chat-secret-preauth';
  var PRESETS = [
    { key: '15m', label: '15 minutes' },
    { key: '1h', label: '1 hour' },
    { key: '8h', label: '8 hours' },
    { key: 'chat', label: 'Until this chat ends' },
  ];
  var UNSUPPORTED = 'This server does not support this yet. Update the server to use it.';

  var host = { apiFetch: null, toast: function () {} };
  var cap = null;            // null unknown, then true/false
  var capAsk = null;
  var byChat = {};           // sessionId -> grants
  var listeners = [];

  function configure(o) {
    o = o || {};
    if (o.apiFetch) host.apiFetch = o.apiFetch;
    if (o.toast) host.toast = o.toast;
    if (SL()) SL().configure(o);
  }
  // How a lock is typed (6-digit PIN or passphrase) and the upgrade prompt:
  // crundi-secret-lock.js, loaded first. Without it, PINs as before.
  function SL() { return window.CrundiSecretLock || null; }
  function lockOk(s, v) { return SL() ? SL().lockOk(SL().kindOf(s), v) : /^[0-9]{6}$/.test(v || ''); }

  function api(path, opts) {
    if (!host.apiFetch) return Promise.reject(new Error('Not ready'));
    return host.apiFetch(path, opts).then(function (r) {
      if (r.status === 404) return { ok: false, error: UNSUPPORTED, unsupported: true };
      return r.json().catch(function () { return { ok: false, error: 'The server answered with HTTP ' + r.status + '.' }; });
    });
  }
  function post(body) {
    return api('/api/secrets/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .catch(function (e) { return { ok: false, error: e.message }; });
  }

  /** Whether the server offers it (asked once, from the handshake). */
  function supported() {
    if (cap !== null) return Promise.resolve(cap);
    if (capAsk) return capAsk;
    capAsk = (host.apiFetch ? host.apiFetch('/api/handshake').then(function (r) { return r.json(); }) : Promise.reject(new Error('Not ready')))
      .then(function (hs) {
        var caps = (hs && hs.server && hs.server.capabilities) || [];
        cap = caps.indexOf(CAP) >= 0;
        if (cap) load();
        notify('');
        return cap;
      })
      .catch(function () { capAsk = null; return false; });
    return capAsk;
  }
  function isSupported() { return cap === true; }

  function setGrants(sid, list) {
    byChat[sid] = Array.isArray(list) ? list : [];
    if (!byChat[sid].length) delete byChat[sid];
    notify(sid);
  }
  function grants(sid) {
    var now = Date.now();
    return (byChat[sid] || []).filter(function (g) { return !g.expiresAt || Date.parse(g.expiresAt) > now; });
  }
  /** Everything known (no sid), or one chat's list, from the server. */
  function load(sid) {
    if (cap !== true) return Promise.resolve(null);
    var q = sid ? '?sessionId=' + encodeURIComponent(sid) : '';
    return api('/api/secrets/chat' + q).then(function (d) {
      if (!d || !d.ok) return d;
      if (sid) setGrants(sid, d.grants);
      else if (d.chats) { byChat = {}; Object.keys(d.chats).forEach(function (k) { byChat[k] = d.chats[k]; }); notify(''); }
      return d;
    }).catch(function () { return null; });
  }
  /** The server's 'chat-secrets' event: { sessionId, grants }. */
  function handleEvent(d) {
    if (!d || !d.sessionId) return;
    setGrants(String(d.sessionId), d.grants);
  }
  function onChange(cb) { if (typeof cb === 'function') listeners.push(cb); }
  function notify(sid) { listeners.forEach(function (cb) { try { cb(sid); } catch (e) { /* one listener must not stop the rest */ } }); if (dlg && (!sid || sid === dlg.sid)) drawList(); }
  // Timed grants run out on the server, which says so (a 'chat-secrets' event); the times shown are worked out
  // when they are drawn, so nothing here runs on a clock (rule 2, 3.7.3).

  function describe(g) {
    if (!g || !g.expiresAt) return 'until this chat ends';
    var t = Date.parse(g.expiresAt), left = Math.max(0, t - Date.now());
    var mins = Math.round(left / 60000);
    var when = new Date(t);
    var hh = String(when.getHours()).padStart(2, '0') + ':' + String(when.getMinutes()).padStart(2, '0');
    var inWords = mins < 1 ? 'less than a minute' : mins < 60 ? mins + ' min' : Math.floor(mins / 60) + ' h' + (mins % 60 ? ' ' + (mins % 60) + ' min' : '');
    return 'until ' + hh + ' (' + inWords + ' left)';
  }

  // ─── "Allow for this chat", under a PIN prompt ───
  /**
   * state: { on: bool, duration: key }, kept by the caller so a redraw keeps it.
   * Returns the element. The approval then sends allowForChat(state).
   */
  function allowRow(state, onChange) {
    var DS = window.CrundiDS, row = el('div', 'cc-sec-allow');
    var lab = el('label', 'ds-check');
    var box = document.createElement('input'); box.type = 'checkbox'; box.className = 'ds-check__input'; box.checked = !!state.on;
    lab.appendChild(box);
    var tick = el('span', 'ds-check__box'); tick.innerHTML = ic('check'); lab.appendChild(tick);
    lab.appendChild(el('span', 'ds-check__t', 'Allow for this chat'));
    row.appendChild(lab);
    var sel = DS.select({ label: 'For how long', size: 28, value: state.duration || '1h', disabled: !state.on, options: PRESETS.map(function (p) { return [p.key, p.label]; }) });
    row.appendChild(sel);
    var hint = el('div', 'cc-sec-hint', 'It may then run commands with this secret without asking. The value is never shown.');
    hint.hidden = !state.on;
    row.appendChild(hint);
    box.onchange = function () { state.on = box.checked; sel.disabled = !box.checked; hint.hidden = !box.checked; if (onChange) onChange(state); };
    sel.addEventListener('change', function () { state.duration = sel.value; if (onChange) onChange(state); });
    return row;
  }
  function allowForChat(state) { return state && state.on ? { duration: state.duration || '1h' } : null; }

  // ─── What Claude asks for: the request cards ───
  //
  //   requests(root, { who(r) -> words, canAllow(r) -> bool, post(body) -> Promise, onDone() }) -> { set(list), clear() }
  //
  // The same card floats over the workbench, stands in the Secrets tab and over the compact chat. One card is ready to
  // be answered: its lock field is open, so typing the PIN and Enter is the answer. The first one is, by itself and
  // without taking the keyboard; Allow on another moves it there. set() again changes only what differs, so digits half
  // typed, the focus and the scroll of a long command stay.
  function requests(root, o) {
    var cards = {}, armed = '', byHand = false, list = [];
    function post1(body) { return (o.post || function (b) { return SL() ? SL().post(b) : Promise.resolve({ ok: false, error: 'Not ready' }); })(body).catch(function (e) { return { ok: false, error: e.message }; }); }
    function arm(id, hand) {
      if (armed === id) return;
      armed = id; byHand = !!hand;
      Object.keys(cards).forEach(function (k) { cards[k].arm(k === id); });
    }
    function make(r) {
      var run = r.kind === 'run', DS = window.CrundiDS, lock = SL() ? SL().kindOf(r) : 'pin', allow = { on: false, duration: '1h' };
      var card = el('section', 'cc-req'); card.setAttribute('aria-label', 'A secret Claude asks for: ' + r.secretName);
      var head = el('div', 'cc-req__h'); head.innerHTML = ic('key');
      var ht = el('span', '', run ? 'Run a command with ' : 'Read '); ht.appendChild(el('b', 'ds-mono', r.secretName)); head.appendChild(ht); card.appendChild(head);
      var who = el('div', 'cc-req__who'); card.appendChild(who);
      if (r.reason) card.appendChild(el('div', 'cc-req__why', r.reason));
      if (run) {
        card.appendChild(DS.pre({ text: r.command, label: 'The command', copy: false }));
        card.appendChild(el('div', 'cc-req__note', 'It has the value as $' + (r.envName || 'SECRET') + '. Claude does not see it.'));
      } else card.appendChild(el('div', 'cc-req__note cc-req__note--warn', 'Claude will be able to read this value.'));
      var foot = el('div', 'cc-req__f'), field = null, extra = null, err = el('div', 'cc-req__e'); err.setAttribute('role', 'alert'); err.hidden = true;
      var no = btn('ds-btn', 'Reject'), yes = btn('ds-btn ds-btn--primary', 'Allow');
      foot.appendChild(no); foot.appendChild(yes); card.appendChild(foot); card.appendChild(err);
      function say(t) { err.textContent = t || ''; err.hidden = !t; if (field) field.classList.toggle('is-invalid', !!t); }
      function busy(on) { yes.disabled = no.disabled = on; if (field) field.input.disabled = on; }
      function send() {
        if (!field) { arm(r.id, true); return; }
        var v = field.input.value;
        if (!lockOk({ lock: lock }, v)) { say(SL() ? SL().askText(lock) : 'Enter a 6-digit PIN'); field.input.focus(); return; }
        var forChat = extra && allowForChat(allow);
        say(''); busy(true);
        post1(Object.assign({ action: 'approve', reqId: r.id, pin: v }, forChat ? { allowForChat: forChat } : {})).then(function (d) {
          busy(false);
          // A wrong lock leaves the request waiting, so the card stays and says why.
          if (!d || !d.ok) { say((d && d.error) || 'Wrong PIN'); if (field) { field.input.focus(); field.input.select(); } return; }
          drop(r.id);
          host.toast(forChat && d.preauthorised ? 'Allowed, and for this chat from now on' : 'Allowed', 'success');
          if (SL() && (d.needsUpgrade || r.needsUpgrade)) SL().upgrade({ id: r.secretId, name: r.secretName, lock: r.lock, pin: v, onUpdated: o.onDone });
          if (o.onDone) o.onDone();
        });
      }
      yes.onclick = send;
      no.onclick = function () {
        busy(true);
        post1({ action: 'deny', reqId: r.id }).then(function (d) {
          busy(false);
          if (!d || !d.ok) { say((d && d.error) || 'Could not reject it'); return; }
          drop(r.id); host.toast('Rejected', 'success'); if (o.onDone) o.onDone();
        });
      };
      return {
        el: card,
        // Who asks can become known later (the chat's own title), and whether it may be allowed for the chat.
        draw: function (q) {
          var w = o.who ? o.who(q) : q.project ? 'Project ' + q.project : '';
          if (who.textContent !== w) who.textContent = w;
          who.hidden = !w;
          var can = !!field && !!(o.canAllow && o.canAllow(q));
          if (can && !extra) { extra = allowRow(allow); card.insertBefore(extra, foot); }
          if (!can && extra) { extra.remove(); extra = null; }
        },
        arm: function (on) {
          if (on === !!field) return;
          if (!on) { field.remove(); field = null; if (extra) { extra.remove(); extra = null; } say(''); return; }
          field = DS.field(Object.assign(SL() ? SL().lockField(lock) : { kind: 'secret', numeric: true, max: 6 }, { label: lock === 'passphrase' ? 'Passphrase' : '6-digit PIN', placeholder: lock === 'passphrase' ? 'Passphrase' : 'PIN' }));
          foot.insertBefore(field, foot.firstChild);
          field.input.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); send(); }
            if (e.key === 'Escape') { e.stopPropagation(); say(''); field.input.blur(); }     // the request stays waiting
          });
          field.input.addEventListener('input', function () { if (!err.hidden) say(''); });
          this.draw(r);
          if (byHand) field.input.focus();
        },
      };
    }
    function drop(id) { set(list.filter(function (x) { return x.id !== id; })); }
    function set(next) {
      list = next || [];
      var keep = {};
      list.forEach(function (r) { keep[r.id] = true; });
      Object.keys(cards).forEach(function (k) { if (!keep[k]) { cards[k].el.remove(); delete cards[k]; } });
      if (!keep[armed]) armed = '';
      list.forEach(function (r, i) {
        var c = cards[r.id] || (cards[r.id] = make(r));
        if (root.children[i] !== c.el) root.insertBefore(c.el, root.children[i] || null);
      });
      if (!armed && list.length) arm(list[0].id, false);
      list.forEach(function (r) { cards[r.id].draw(r); });
    }
    return { set: set, clear: function () { set([]); } };
  }

  // ─── The popover "Secrets for this chat" (docs/build/redesign-3.md 3.7.3) ───
  // A ds-pop under the header's key button (a bottom sheet on a phone, or with no trigger in view): a row per
  // pre-authorised secret (key, the name, until when, Revoke), "Revoke all" as the head's action when more than
  // one, then "Pre-authorise a secret", which opens the form in the same popover: the secrets to tick, the PIN or
  // passphrase of each, "For how long" as a ds-seg, Pre-authorise. The times are worked out when it draws: no clock.
  var dlg = null;
  function ic(name) { return window.CrundiDS && CrundiDS.ic ? CrundiDS.ic(name) : ''; }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function btn(cls, text, icon) { var b = el('button', cls); b.type = 'button'; if (icon) b.innerHTML = ic(icon); if (text) b.appendChild(document.createTextNode(text)); return b; }
  function close() {
    if (!dlg) return;
    var d = dlg;
    dlg = null;
    // The PINs typed are in these inputs only: cleared with them.
    d.root.querySelectorAll('input').forEach(function (i) { i.value = ''; });
    if (d.watch) d.watch.disconnect();
    if (window.CrundiDS && CrundiDS.popOpen && CrundiDS.popOpen(d.root)) CrundiDS.closePop();
    d.root.remove();
  }
  // When the until-time is, in short (mono, --t3): "until 14:05", "until it ends".
  function until(g) {
    if (!g || !g.expiresAt) return 'until it ends';
    var when = new Date(Date.parse(g.expiresAt));
    return 'until ' + String(when.getHours()).padStart(2, '0') + ':' + String(when.getMinutes()).padStart(2, '0');
  }

  function drawList() {
    if (!dlg) return;
    var box = dlg.list; box.textContent = '';
    var list = grants(dlg.sid);
    dlg.all.hidden = list.length < 2;
    // The design's words (mockups/workbench-alt-controls.html #secrets); the rows say how many.
    var desc = 'Claude can use these here without asking each time. Values stay hidden.';
    if (dlg.desc.textContent !== desc) dlg.desc.textContent = desc;
    if (!list.length) { box.appendChild(el('div', 'cc-sec-empty', 'Nothing is pre-authorised for this chat.')); return; }
    list.forEach(function (g) {
      var row = el('div', 'ds-row cc-sec-grant');
      row.title = (g.name || 'A secret') + ', ' + describe(g);
      row.insertAdjacentHTML('beforeend', ic('key'));
      row.appendChild(el('span', 'ds-row__name ds-mono', g.name || 'A secret'));
      row.appendChild(el('span', 'ds-row__value ds-mono', until(g)));
      var b = btn('ds-ib ds-ib--row', '', 'x');
      b.setAttribute('aria-label', 'Revoke ' + (g.name || 'the secret')); b.title = 'Revoke';
      b.onclick = function () {
        b.disabled = true;
        post({ action: 'revoke', sessionId: dlg.sid, secretId: g.secretId }).then(function (d) {
          if (d && d.ok) { setGrants(dlg ? dlg.sid : '', d.grants); host.toast('Revoked ' + (g.name || 'the secret')); }
          else { b.disabled = false; host.toast((d && d.error) || 'Could not revoke it', 'error'); }
        });
      };
      row.appendChild(b);
      box.appendChild(row);
    });
  }
  function revokeAll() {
    if (!dlg) return;
    var all = dlg.all; all.disabled = true;
    post({ action: 'revokeAll', sessionId: dlg.sid }).then(function (d) {
      all.disabled = false;
      if (d && d.ok) { setGrants(dlg ? dlg.sid : '', d.grants); host.toast('Revoked all for this chat'); }
      else host.toast((d && d.error) || 'Could not revoke them', 'error');
    });
  }

  function drawPick() {
    if (!dlg) return;
    var box = dlg.pick; box.textContent = '';
    if (dlg.secrets === null) { box.appendChild(el('div', 'cc-sec-empty', 'Loading the secrets…')); return; }
    if (!dlg.secrets.length) { box.appendChild(el('div', 'cc-sec-empty', 'There are no secrets yet. Add them under Secrets.')); return; }
    dlg.secrets.forEach(function (s) {
      var on = !!dlg.chosen[s.id];
      var row = el('div', 'ds-row cc-sec-pick');
      row.insertAdjacentHTML('beforeend', ic('key'));
      var name = el('span', 'ds-row__name ds-mono', s.name); row.appendChild(name);
      var sw = btn('ds-switch', ''); sw.setAttribute('role', 'switch'); sw.setAttribute('aria-checked', on ? 'true' : 'false'); sw.setAttribute('aria-label', 'Pre-authorise ' + s.name);
      sw.appendChild(el('span', 'ds-switch__knob'));
      row.appendChild(sw);
      var toggle = function () {
        if (dlg.chosen[s.id]) { delete dlg.chosen[s.id]; delete dlg.pins[s.id]; } else dlg.chosen[s.id] = true;
        drawPick();
        if (dlg.chosen[s.id]) { var mine = dlg.pick.querySelector('[data-sid="' + s.id + '"]'); if (mine) mine.focus(); }
        else { var back = dlg.pick.querySelector('[aria-label="Pre-authorise ' + s.name.replace(/"/g, '') + '"]'); if (back) back.focus(); }
      };
      sw.onclick = toggle;
      name.onclick = toggle;
      box.appendChild(row);
      if (!on) return;
      var field = el('label', 'ds-field cc-sec-pinf' + (dlg.bad === s.id ? ' is-invalid' : ''));
      var pin = document.createElement('input');
      pin.className = 'ds-field__input cc-sec-pin'; pin.setAttribute('inputmode', 'numeric'); pin.setAttribute('maxlength', '6'); pin.setAttribute('autocomplete', 'off');
      pin.type = 'password'; pin.placeholder = 'PIN'; pin.setAttribute('aria-label', 'PIN for ' + s.name); pin.setAttribute('data-sid', s.id);
      var pass = s.lock === 'passphrase' && SL();
      if (pass) { SL().field(pin, 'passphrase', s.name); pin.classList.add('cc-sec-pass'); }
      if (dlg.bad === s.id) pin.setAttribute('aria-invalid', 'true');
      pin.value = dlg.pins[s.id] || '';
      pin.oninput = function () { if (!pass) pin.value = pin.value.replace(/[^0-9]/g, '').slice(0, 6); dlg.pins[s.id] = pin.value; };
      pin.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); submit(); } };
      field.appendChild(pin);
      box.appendChild(field);
    });
  }

  function showForm(on) {
    if (!dlg) return;
    dlg.form.hidden = !on;
    dlg.add.hidden = on;
    dlg.err.textContent = '';
    if (!on) { dlg.chosen = {}; dlg.pins = {}; dlg.bad = ''; drawPick(); dlg.add.focus(); return; }
    if (dlg.ready === false) { dlg.err.textContent = UNSUPPORTED; dlg.go.disabled = true; }
    drawPick();
    var first = dlg.pick.querySelector('input, .ds-switch'); if (first) first.focus();
  }

  function submit() {
    if (!dlg || dlg.busy || dlg.form.hidden) return;
    var ids = Object.keys(dlg.chosen);
    dlg.err.textContent = '';
    if (!ids.length) { dlg.err.textContent = 'Choose at least one secret.'; return; }
    var byId = {};
    (dlg.secrets || []).forEach(function (s) { byId[s.id] = s; });
    for (var i = 0; i < ids.length; i++) if (!lockOk(byId[ids[i]], dlg.pins[ids[i]] || '')) { dlg.bad = ids[i]; drawPick(); dlg.err.textContent = 'Enter the PIN or passphrase of each secret chosen.'; return; }
    dlg.busy = true; dlg.go.disabled = true; dlg.go.textContent = 'Checking…';
    var body = { action: 'grant', sessionId: dlg.sid, duration: dlg.duration, secrets: ids.map(function (id) { return { id: id, pin: dlg.pins[id] }; }) };
    post(body).then(function (d) {
      body.secrets.forEach(function (s) { s.pin = ''; });
      if (!dlg) return;
      dlg.busy = false; dlg.go.disabled = false; dlg.go.textContent = 'Pre-authorise';
      if (!d || !d.ok) {
        dlg.bad = (d && d.secretId) || '';
        if (dlg.bad) dlg.pins[dlg.bad] = '';
        var who = dlg.bad ? (dlg.secrets.filter(function (s) { return s.id === dlg.bad; })[0] || {}).name : '';
        dlg.err.textContent = (who ? who + ': ' : '') + ((d && d.error) || 'Could not pre-authorise them.');
        drawPick();
        return;
      }
      setGrants(dlg.sid, d.grants);
      host.toast('Pre-authorised for this chat');
      // An old lock just accepted: offer to set a passphrase now, with it.
      if (Array.isArray(d.upgradable) && SL()) {
        d.upgradable.forEach(function (id) {
          var s = byId[id];
          if (s && dlg.pins[id]) SL().upgrade({ id: id, name: s.name, lock: s.lock, pin: dlg.pins[id] });
        });
      }
      showForm(false);
    });
  }

  /**
   * The popover for one chat. opts.trigger: the button it opens under (the header's key); without one in view,
   * or on a phone, it is a bottom sheet. opts.preselect: a secret id to tick (the form opens with it).
   */
  function open(sid, opts) {
    opts = opts || {};
    var DS = window.CrundiDS;
    if (dlg && dlg.sid === sid && DS && DS.popOpen(dlg.root)) { close(); return; }
    close();
    var root = el('div', 'ds ds-pop cc-sec-pop');
    root.setAttribute('role', 'dialog'); root.setAttribute('aria-labelledby', 'cc-sec-title'); root.tabIndex = -1; root.hidden = true;
    var head = el('div', 'ds-pop__head');
    var title = el('div', 'ds-pop__title', 'Secrets for this chat'); title.id = 'cc-sec-title'; head.appendChild(title);
    var desc = el('div', 'ds-pop__desc'); head.appendChild(desc);
    var all = btn('ds-btn ds-btn--ghost ds-btn--sm ds-pop__act cc-sec-all', 'Revoke all'); all.hidden = true; all.onclick = revokeAll; head.appendChild(all);
    root.appendChild(head);
    var body = el('div', 'ds-pop__body');
    var list = el('div', 'cc-sec-list'); body.appendChild(list);
    var add = btn('ds-btn ds-btn--sm cc-sec-add', 'Pre-authorise a secret', 'plus'); add.onclick = function () { showForm(true); }; body.appendChild(add);
    var form = el('div', 'cc-sec-form'); form.hidden = true;
    form.appendChild(el('div', 'ds-sheet__grp cc-sec-grp', 'Pre-authorise'));
    var pick = el('div', 'cc-sec-pickbox'); form.appendChild(pick);
    form.appendChild(el('div', 'ds-sheet__grp cc-sec-grp', 'For how long'));
    var seg = el('div', 'ds-seg cc-sec-durs'); seg.setAttribute('role', 'radiogroup'); seg.setAttribute('aria-label', 'For how long');
    PRESETS.forEach(function (p) {
      var b = btn('ds-seg__item', p.key === 'chat' ? 'Until it ends' : p.label.replace(' minutes', ' min')); b.dataset.key = p.key;
      b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', p.key === '1h' ? 'true' : 'false'); b.title = p.label; b.tabIndex = p.key === '1h' ? 0 : -1;
      b.onclick = function () { dlg.duration = p.key; seg.querySelectorAll('.ds-seg__item').forEach(function (c) { var on = c.dataset.key === p.key; c.setAttribute('aria-checked', on ? 'true' : 'false'); c.tabIndex = on ? 0 : -1; }); };
      seg.appendChild(b);
    });
    if (DS && DS.roving) DS.roving(seg);
    form.appendChild(seg);
    var err = el('div', 'cc-sec-err'); err.setAttribute('role', 'alert'); form.appendChild(err);
    var foot = el('div', 'cc-sec-foot');
    var cancel = btn('ds-btn ds-btn--ghost ds-btn--sm', 'Cancel'); cancel.onclick = function () { showForm(false); }; foot.appendChild(cancel);
    var go = btn('ds-btn ds-btn--primary ds-btn--sm', 'Pre-authorise'); go.onclick = submit; foot.appendChild(go);
    form.appendChild(foot);
    body.appendChild(form);
    root.appendChild(body);
    root.appendChild(el('div', 'ds-menu__sep'));
    root.appendChild(el('p', 'ds-pop__note', 'Only to run: a value is never shown, and Claude reading one still asks you every time. Kept in the server’s memory only, for this chat only.'));
    document.body.appendChild(root);
    dlg = { sid: sid, root: root, list: list, pick: pick, form: form, add: add, all: all, desc: desc, err: err, go: go, secrets: null, chosen: {}, pins: {}, bad: '', duration: '1h', busy: false, ready: null };
    // Esc, a press outside or the sheet's swipe close it (CrundiDS hides it): then it goes, PINs and all.
    var mine = dlg;
    if (window.MutationObserver) {
      mine.watch = new MutationObserver(function () { if (root.hidden && dlg === mine) close(); });
      mine.watch.observe(root, { attributes: true, attributeFilter: ['hidden'] });
    }
    drawList();
    var trigger = opts.trigger && opts.trigger.offsetParent !== null ? opts.trigger : null;
    if (DS && DS.openPop) DS.openPop(trigger, root, { align: 'end', sheet: trigger ? undefined : true });
    else root.hidden = false;
    if (opts.preselect) { dlg.chosen[opts.preselect] = true; showForm(true); }
    supported().then(function (yes) {
      if (dlg !== mine) return;
      mine.ready = yes;
      if (!yes) { add.disabled = true; add.title = UNSUPPORTED; if (!form.hidden) { err.textContent = UNSUPPORTED; go.disabled = true; } return; }
      load(sid).then(function (d) { if (d && !d.ok && dlg === mine) { showForm(true); err.textContent = d.error || ''; } });
      api('/api/secrets').then(function (d) {
        if (dlg !== mine) return;
        dlg.secrets = d && d.ok ? (d.secrets || []).map(function (s) { return { id: s.id, name: s.name, lock: s.lock === 'passphrase' ? 'passphrase' : 'pin', needsUpgrade: !!s.needsUpgrade }; }) : [];
        drawPick();
      }).catch(function () { if (dlg === mine) { dlg.secrets = []; drawPick(); } });
    });
  }

  window.CrundiChatSecrets = {
    CAPABILITY: CAP, PRESETS: PRESETS,
    configure: configure, supported: supported, isSupported: isSupported,
    load: load, grants: grants, handleEvent: handleEvent, onChange: onChange,
    open: open, close: close, describe: describe,
    allowRow: allowRow, allowForChat: allowForChat, requests: requests,
  };
})();
