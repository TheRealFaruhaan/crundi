/**
 * crundi-secrets.js — the Secrets tab, and what Claude asks for over every tab, web (docs/build/redesign-7c.md, 3.11).
 *
 * A plain script served from /vendor/, on the main page only. Styles: the sec- rules of src/design-system/secrets.css, the
 * request card's in chat-log.css (the compact chat page has it too). The dialogs that ask for a lock, add and edit are
 * crundi-secret-lock.js; the request card and the chat's own popover are crundi-chat-secrets.js.
 *
 *   CrundiSecrets.mount(el, ctx) -> { load(), show(), leave(), event({ requests }), list }
 *     ctx: apiFetch, toast(text, kind), visible() (the tab is in front), count(n) (the tab's badge),
 *     who(request) (which chat or project asks, in words), canAllow(request) ("Allow for this chat" may be offered).
 *
 * A value shown is on the page only: 30 s after it was shown, and when the tab is left, it is gone. One timeout a value,
 * nothing on a clock. The same answer from the server again writes nothing.
 */
(function () {
  'use strict';
  if (window.CrundiSecrets) return;

  var SHOWN_MS = 30000, SEARCH_FROM = 8, DAY = 86400000;
  function DS() { return window.CrundiDS; }
  function L() { return window.CrundiSecretLock; }
  function make(tag, cls, parent, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    if (parent) parent.appendChild(n);
    return n;
  }
  function ib(icon, label, parent, run) {
    var b = make('button', 'ds-ib ds-ib--row', parent);
    b.type = 'button'; b.title = label; b.setAttribute('aria-label', label); b.innerHTML = DS().ic(icon);
    b.addEventListener('click', run);
    return b;
  }
  /** "today", "yesterday", "5 days ago", then the date: true for as long as the day lasts. */
  function age(at, now) {
    var a = typeof at === 'number' ? at : Date.parse(at || ''), n = now === undefined ? Date.now() : now;
    if (!a) return '';
    var x = new Date(a), y = new Date(n);
    var d = Math.round((new Date(y.getFullYear(), y.getMonth(), y.getDate()) - new Date(x.getFullYear(), x.getMonth(), x.getDate())) / DAY);
    return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d < 30 ? d + ' days ago' : DS().dayLabel(a, n);
  }

  function mount(root, ctx) {
    var S = { list: [], requests: [], loaded: false, err: '', missing: false, q: '', shown: {}, seq: 0 };
    var P = null, dock = null, dockCards = null;
    L().configure({ apiFetch: ctx.apiFetch, toast: ctx.toast });

    async function load() {
      var seq = ++S.seq, bad = '';
      try {
        var r = await ctx.apiFetch('/api/secrets'), d = await r.json().catch(function () { return null; });
        if (seq !== S.seq) return;
        // An older server without the route: said as that, not as its "Not found".
        if (r.status === 404 && (!d || !d.error || d.error === 'Not found')) { var no = new Error('missing'); no.missing = true; throw no; }
        if (!d || !d.ok) throw new Error((d && d.error) || 'the server answered ' + r.status);
        S.list = d.secrets || []; S.requests = d.requests || []; S.loaded = true;
        Object.keys(S.shown).forEach(function (id) { if (!S.list.some(function (s) { return s.id === id; })) hide(id, true); });
      } catch (e) { bad = (e && e.message) || String(e); S.missing = !!(e && e.missing); }
      if (seq !== S.seq) return;
      if (!bad) S.missing = false;
      S.err = bad;
      draw();
    }
    /** The server's event has the requests, never the list. */
    function event(d) { S.requests = (d && d.requests) || []; draw(); }

    // ─── A value on the page ───
    function reveal(s, v) {
      if (S.shown[s.id]) clearTimeout(S.shown[s.id].t);
      S.shown[s.id] = { v: v, t: setTimeout(function () { hide(s.id); }, SHOWN_MS) };
      draw();
    }
    function hide(id, quiet) {
      if (!S.shown[id]) return;
      clearTimeout(S.shown[id].t);
      delete S.shown[id];
      if (!quiet) draw();
    }
    function leave() {
      Object.keys(S.shown).forEach(function (id) { hide(id, true); });
      if (P) draw();
    }
    // The lock is asked for, then use(value). An old lock: a new one is offered once this is done.
    function unlock(s, title, okLabel, use) {
      L().ask({
        title: title, okLabel: okLabel, lock: L().kindOf(s),
        words: L().kindOf(s) === 'passphrase' ? 'Enter the passphrase of ' + s.name + '.' : 'Enter the PIN of ' + s.name + '.',
        run: function (pin) { return L().post({ action: 'reveal', id: s.id, pin: pin }); },
        onDone: function (d, pin) {
          use(d.value);
          if (d.needsUpgrade) L().upgrade({ id: s.id, name: s.name, lock: s.lock, pin: pin, onUpdated: load });
        },
      });
    }
    function eye(s) { if (S.shown[s.id]) hide(s.id); else unlock(s, 'Show the value', 'Show', function (v) { reveal(s, v); }); }
    function copy(s) {
      if (S.shown[s.id]) { DS().copy(S.shown[s.id].v); return; }
      unlock(s, 'Copy the value', 'Copy', function (v) { DS().copy(v); });
    }
    function edit(s) {
      L().supports('secret-edit').then(function (yes) {
        if (!yes) { ctx.toast(L().UNSUPPORTED, 'error'); return; }
        L().edit(s, { onSaved: function () { hide(s.id, true); load(); } });
      });
    }
    function add() { L().add({ onSaved: load }); }
    function remove(s) {
      DS().ask({ title: 'Delete ' + s.name + '?', body: 'Its value cannot be brought back. Chats and factories that use it will no longer find it.', confirm: 'Delete', danger: true }, {
        icon: 'trash',
        onOk: async function () {
          var d = await L().post({ action: 'delete', id: s.id });
          if (!d || !d.ok) return { ok: false, error: (d && d.error) || 'Could not delete it' };
          hide(s.id, true);
          await load();
        },
      });
    }
    function menu(s, x, y, at) {
      var on = !!S.shown[s.id];
      DS().menuAt(x, y, (at ? [] : [
        { label: on ? 'Hide the value' : 'Show the value', icon: on ? 'eye-off' : 'eye', run: function () { eye(s); } },
        { label: 'Copy the value', icon: 'copy', run: function () { copy(s); } }, '-',
      ]).concat([
        { label: 'Edit', icon: 'pencil', run: function () { edit(s); } },
        { label: 'Delete', icon: 'trash', danger: true, run: function () { remove(s); } },
      ]), { title: s.name, trigger: at, align: at ? 'end' : 'start' });
    }

    // ─── The tab ───
    function shell() {
      P = { rows: {} };
      var v = make('div', 'ds ds-view', root);
      P.bar = make('div', 'ds-bar', v);
      make('span', 'ds-bar__t', P.bar, 'Secrets');
      make('span', 'ds-bar__sp', P.bar);
      P.search = DS().search({ placeholder: 'Search secrets', onInput: function (q) { S.q = q.toLowerCase(); draw(); } });
      P.search.hidden = true;
      P.bar.appendChild(P.search);
      var b = make('button', 'ds-btn ds-btn--sm ds-btn--primary', P.bar); b.type = 'button'; b.innerHTML = DS().ic('plus'); make('span', '', b, 'Add');
      b.addEventListener('click', add);
      P.page = make('div', 'ds-page', v);
      P.col = make('div', 'ds-page__col', P.page);
      P.ask = make('section', 'ds-card ds-card--list ds-card--warn sec-ask'); P.ask.setAttribute('aria-label', 'Waiting for you');
      P.askHead = make('div', 'ds-card__head', P.ask);
      // The shared warn card's head: its dot, the words and the count (as Factory's "Waiting for you").
      make('span', 'ds-dot ds-dot--warn', P.askHead).setAttribute('aria-hidden', 'true');
      make('span', '', P.askHead, 'Waiting for you'); P.askN = make('span', 'ds-card__n', P.askHead);
      P.cards = window.CrundiChatSecrets.requests(make('div', 'sec-ask__l', P.ask), asker());
      P.list = make('div', 'ds-card ds-card--list');
      P.state = '';
      P.wait = DS().loading();
      P.col.appendChild(P.wait);
    }
    function asker() { return { who: ctx.who, canAllow: ctx.canAllow, onDone: load }; }

    function row(s) {
      var on = false, sig = '', r = make('div', 'sec-row'), top = make('div', 'sec-row__m', r), pre = null;
      var ic = make('span', 'sec-row__ic', top); ic.innerHTML = DS().ic('key');
      var b = make('div', 'sec-row__b', top), nm = make('div', 'sec-row__n', b), name = make('span', 'sec-row__name ds-mono', nm), tag = make('span', 'ds-tag', nm), desc = make('div', 'sec-row__d', b);
      var at = make('span', 'sec-row__at', top), acts = make('span', 'sec-row__a', top);
      var eb = ib('eye', '', acts, function () { eye(s); });
      var cb = ib('copy', '', acts, function () { copy(s); });
      var mb = ib('more', '', acts, function () { menu(s, 0, 0, mb); }); mb.setAttribute('aria-haspopup', 'menu');
      r.addEventListener('contextmenu', function (e) {
        if (e.target.closest('.ds-pre') && String(window.getSelection())) return;      // chosen words: the browser's own menu
        e.preventDefault(); menu(s, e.clientX, e.clientY, null);
      });
      return {
        el: r,
        draw: function (x) {
          s = x;
          var now = JSON.stringify([x.name, x.description, x.lock, !!x.needsUpgrade, age(x.createdAt)]);
          if (now !== sig) {
            sig = now;
            name.textContent = x.name; name.title = x.name;
            tag.hidden = !x.needsUpgrade; tag.textContent = x.lock === 'passphrase' ? 'Old lock' : 'Old PIN';
            tag.title = x.lock === 'passphrase' ? 'Sealed with an older, weaker lock. Edit it to seal it again.' : 'Locked with an old 6-digit PIN. Edit it to set a passphrase.';
            desc.textContent = x.description || ''; desc.hidden = !x.description;
            at.textContent = age(x.createdAt);
            cb.title = 'Copy'; cb.setAttribute('aria-label', 'Copy the value of ' + x.name);
            mb.title = 'More'; mb.setAttribute('aria-label', 'More for ' + x.name);
            label();
          }
          var open = S.shown[x.id];
          if (!!open !== on) { on = !!open; eb.innerHTML = DS().ic(on ? 'eye-off' : 'eye'); label(); }
          if (open && !pre) { pre = DS().pre({ text: open.v, label: 'The value of ' + x.name, copy: false }); r.appendChild(pre); }
          else if (open) pre.set(open.v);
          else if (pre) { pre.set(''); pre.remove(); pre = null; }
        },
      };
      function label() { eb.title = on ? 'Hide' : 'Show'; eb.setAttribute('aria-label', (on ? 'Hide' : 'Show') + ' the value of ' + s.name); }
    }

    function draw() {
      ctx.count(S.requests.length);
      drawDock();
      if (!ctx.visible() && !P) return;
      if (!P) shell();
      // What waits, first.
      P.cards.set(S.requests);
      if (P.askN.textContent !== String(S.requests.length)) P.askN.textContent = S.requests.length;
      put(P.ask, S.requests.length > 0, 0);
      var find = S.list.length >= SEARCH_FROM || !!S.q;
      if (P.search.hidden === find) P.search.hidden = !find;
      if (!S.loaded && !S.err) return;
      if (P.wait) { P.wait.remove(); P.wait = null; }
      var list = S.list.filter(function (s) { return !S.q || (s.name + ' ' + (s.description || '')).toLowerCase().indexOf(S.q) >= 0; });
      var state = S.err ? 'err' + S.err : !S.list.length ? 'none' : !list.length ? 'q' + S.q : '';
      if (state !== P.state) {
        if (P.said) { P.said.remove(); P.said = null; }
        P.state = state;
        if (S.err && S.missing) P.said = DS().empty({ icon: 'key', title: 'This server does not support secrets', body: 'Update the server to use it.' });
        else if (S.err) P.said = DS().failed(S.loaded ? 'Could not refresh the secrets: ' + S.err : 'Could not load the secrets: ' + S.err, load);
        else if (state === 'none') P.said = DS().empty({ icon: 'key', title: 'No secrets yet', body: 'A key or a password kept here is sealed with your passphrase. Claude has to ask before it uses one.', actions: [{ label: 'Add', icon: 'plus', primary: true, onClick: add }] });
        else if (state) P.said = DS().empty({ icon: 'search', title: 'Nothing matches \u201c' + P.search.value.trim() + '\u201d' });
        if (P.said) P.col.insertBefore(P.said, P.list.parentNode ? P.list : null);
      }
      var had = P.rows; P.rows = {};
      list.forEach(function (s, i) {
        var r = P.rows[s.id] = had[s.id] || row(s);
        delete had[s.id];
        r.draw(s);
        if (P.list.children[i] !== r.el) P.list.insertBefore(r.el, P.list.children[i] || null);
      });
      Object.keys(had).forEach(function (k) { had[k].el.remove(); });
      put(P.list, list.length > 0);
    }
    function put(n, on, at) {
      if (on === !!n.parentNode) return;
      if (on) P.col.insertBefore(n, at === undefined ? null : P.col.children[at] || null); else n.remove();
    }

    // Wherever one is, but in the tab itself, which has them in its page.
    function drawDock() {
      var on = S.requests.length > 0 && !ctx.visible();
      if (!on) { if (dock) { dock.remove(); dock = dockCards = null; } return; }
      if (!dock) {
        dock = make('div', 'ds sec-dock', document.body);
        dock.setAttribute('role', 'region'); dock.setAttribute('aria-label', 'Secrets Claude asks for'); dock.setAttribute('aria-live', 'polite');
        dockCards = window.CrundiChatSecrets.requests(dock, asker());
      }
      dockCards.set(S.requests);
    }

    return {
      load: load, leave: leave, event: event, draw: draw,
      show: function () { draw(); return load(); },
      get list() { return S.list; },
    };
  }

  window.CrundiSecrets = { mount: mount, age: age };
})();
