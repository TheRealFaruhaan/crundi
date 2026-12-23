/**
 * crundi-browsers.js — the Browsers tab, web (docs/build/redesign-7c.md, 3.10): the hidden browsers a project has, on this
 * server or on a desktop app, that chats open with browser_open. The drawer of the PC client is crundi-browser-drawer.js.
 *
 * A plain script served from /vendor/, on the main page only. Styles: the br- rules of src/design-system/browsers.css.
 *
 *   CrundiBrowsers.mount(el, ctx) -> { load(), show() }
 *     ctx: apiFetch, toast(text, kind), project() (the alias), projectName(alias), drawer() (the PC client's drawer: { openUrl(url) },
 *     or null), picture({ name, url, save }) (the media viewer).
 *
 * The address, the device and the place chosen are the tab's own fields, never drawn again, so a refresh keeps them. A
 * picture is taken when it is asked for, and stays with the time it was taken. No clock and no polling.
 */
(function () {
  'use strict';
  if (window.CrundiBrowsers) return;

  var DEVICES = [
    ['Desktop', 1280, 720], ['Full HD', 1920, 1080],
    ['iPhone SE', 375, 667], ['iPhone X', 375, 812], ['iPhone 12 Pro', 390, 844], ['iPhone 14 Pro', 393, 852], ['iPhone 15 Pro', 393, 852],
    ['iPhone 16 Pro', 393, 852], ['iPhone 16 Pro Max', 430, 932], ['iPad Air', 820, 1180], ['iPad Pro', 1024, 1366],
    ['Pixel 7', 412, 915], ['Pixel 9 Pro', 430, 932], ['Galaxy S24 Ultra', 412, 915], ['Galaxy Z Fold 5', 344, 882], ['Surface Pro 9', 1200, 1800],
  ];
  var FIRST = 'iPhone 16 Pro', START = 'http://localhost:3000';
  function DS() { return window.CrundiDS; }
  function make(tag, cls, parent, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    if (parent) parent.appendChild(n);
    return n;
  }
  function put(n, text) { if (n.textContent !== text) n.textContent = text; }
  function why(e) { return (e && e.message) || String(e); }
  /** An address as typed: this machine's gets http://, any other without a scheme https://. */
  function address(v) {
    v = String(v || '').trim();
    if (!v || /^[a-z][a-z0-9+.-]*:\/\//i.test(v) || /^(about|data|blob):/i.test(v)) return v;
    return (/^(localhost|127(\.\d{1,3}){3}|0\.0\.0\.0|\[::1\])(:|\/|$)/i.test(v) ? 'http://' : 'https://') + v;
  }

  function mount(root, ctx) {
    var S = { list: [], places: {}, loaded: false, err: '', seq: 0, project: null, shots: {} };
    var P = null;

    async function call(path, body) {
      var r = await ctx.apiFetch(path, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
      var d = await r.json().catch(function () { return null; });
      // An older server without the route: said as that, never as "No browsers open" or its "Not found".
      if (r.status === 404 && (!d || !d.error || d.error === 'Not found')) { var no = new Error('This server does not support browsers'); no.missing = true; throw no; }
      if (!d || d.ok === false) throw new Error((d && d.error) || 'the server answered ' + r.status);
      return d;
    }
    function at(b) { return '/api/browsers/' + encodeURIComponent(b.key); }

    async function load() {
      var seq = ++S.seq, alias = ctx.project() || '', bad = '';
      if (S.project !== alias) { S.project = alias; S.loaded = false; S.list = []; S.err = ''; if (P) draw(); }
      try {
        var d = await call('/api/browsers?alias=' + encodeURIComponent(alias));
        if (seq !== S.seq) return;
        S.list = d.browsers || []; S.places = d.places || {}; S.loaded = true;
      } catch (e) { bad = why(e); S.missing = !!(e && e.missing); }
      if (seq !== S.seq) return;
      if (!bad) S.missing = false;
      S.err = bad;
      draw();
    }

    // ─── What one can do ───
    async function open() {
      var url = address(P.url.value), dev = DEVICES[Number(P.device.value)] || DEVICES[0];
      if (!url) { P.url.classList.add('is-invalid'); P.url.input.focus(); return; }
      P.go.setAttribute('aria-busy', 'true');
      try {
        await call('/api/browsers/open', { alias: ctx.project(), name: 'browser-' + Date.now(), url: url, width: dev[1], height: dev[2], on: (!P.on.hidden && P.on.value) || undefined });
      } catch (e) { ctx.toast('Could not open it: ' + why(e), 'error'); }
      P.go.removeAttribute('aria-busy');
      await load();
    }
    async function shoot(b, big) {
      var s = S.shots[b.key] || (S.shots[b.key] = {});
      if (s.busy) return;
      s.busy = true; s.err = '';
      draw();
      try {
        var d = await call(at(b) + '/screenshot');
        if (!d.data) throw new Error('it sent no picture');
        s.url = 'data:image/png;base64,' + d.data;
        s.at = new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
      } catch (e) { s.err = why(e); }
      s.busy = false;
      draw();
      if (big && s.url && !s.err) enlarge(b);
    }
    function enlarge(b) {
      var url = S.shots[b.key].url;
      ctx.picture({ name: title(b), url: url, save: function () {
        var a = make('a', '', document.body); a.href = url; a.download = (b.name || 'browser') + '.png'; a.click(); a.remove();
      } });
    }
    function goTo(b) {
      DS().form({
        title: 'Go to', okLabel: 'Go', required: 'url',
        fields: [{ name: 'url', label: 'Address', value: b.url || '', mono: true, placeholder: 'https://example.com' }],
        onOk: async function (v) {
          try { await call(at(b) + '/navigate', { url: address(v.url) }); } catch (e) { return { ok: false, field: 'url', error: why(e) }; }
          await load();
          if (S.shots[b.key] && S.shots[b.key].url) shoot(b);
          return true;
        },
      });
    }
    function shut(b) {
      DS().ask({ title: 'Close this browser?', body: title(b) + '. A chat that is using it loses it.', confirm: 'Close', danger: true }, {
        icon: 'x',
        onOk: async function () { await call(at(b) + '/close', {}); delete S.shots[b.key]; await load(); },
      });
    }
    function menu(b, x, y, btn) {
      var d = ctx.drawer && ctx.drawer();
      DS().menuAt(x, y, [
        { label: 'Go to', icon: 'globe', run: function () { goTo(b); } },
        { label: 'Screenshot', icon: 'image', run: function () { shoot(b); } },
        d ? { label: 'Open in the drawer', icon: 'external-link', run: function () { d.openUrl(b.url, b.on === 'server' ? 'server' : 'client'); } } : null,
        '-',
        { label: 'Close', icon: 'x', danger: true, run: function () { shut(b); } },
      ], { title: title(b), trigger: btn, align: btn ? 'end' : 'start' });
    }

    // ─── Drawing ───
    function title(b) { return /^browser-\d+$/.test(b.name || '') || !b.name || b.name === 'default' ? hostOf(b.url) || 'Browser' : b.name; }
    function hostOf(u) { try { return new URL(u).host; } catch (e) { return String(u || ''); } }
    function place(b) { return b.hostName || (b.on === 'server' ? 'This server' : b.on === 'desktop' ? 'Desktop app' : ''); }

    function shell() {
      P = { cards: {} };
      var v = make('div', 'ds ds-view', root);
      P.bar = make('form', 'ds-bar br-bar', v); P.bar.setAttribute('novalidate', '');
      make('span', 'ds-bar__t', P.bar, 'Browsers');
      P.url = DS().field({ kind: 'text', label: 'Address', value: START, placeholder: 'https://example.com', mono: true });
      P.url.classList.add('br-bar__url', 'ds-field--28'); P.url.classList.remove('ds-field--32');
      P.url.input.type = 'url'; P.url.input.setAttribute('inputmode', 'url'); P.url.input.setAttribute('autocapitalize', 'off'); P.url.input.setAttribute('spellcheck', 'false');
      P.url.input.addEventListener('input', function () { P.url.classList.remove('is-invalid'); });
      P.bar.appendChild(P.url);
      P.on = DS().select({ label: 'Runs on', size: 28, cls: 'br-bar__on', value: '', options: [['', 'Runs anywhere'], ['server', 'This server'], ['desktop', 'Desktop app']] });
      P.on.title = 'This server reaches its own localhost, the desktop app reaches your network'; P.on.hidden = true;
      P.bar.appendChild(P.on);
      P.device = DS().select({ label: 'Device', size: 28, cls: 'br-bar__dev', value: String(DEVICES.findIndex(function (d) { return d[0] === FIRST; })), options: DEVICES.map(function (d, i) { return [String(i), d[0] + ' ' + d[1] + '\u00d7' + d[2]]; }) });
      P.bar.appendChild(P.device);
      P.go = make('button', 'ds-btn ds-btn--primary ds-btn--sm', P.bar); P.go.type = 'submit';
      P.go.insertAdjacentHTML('beforeend', DS().ic('plus')); make('span', 'ds-spin', P.go).setAttribute('aria-hidden', 'true'); make('span', '', P.go, 'Open');
      P.bar.addEventListener('submit', function (e) { e.preventDefault(); if (P.go.getAttribute('aria-busy') !== 'true') open(); });
      P.page = make('div', 'ds-page ds-page--wide', v);
      P.col = make('div', 'ds-page__col', P.page);
      P.said = DS().loading(); P.col.appendChild(P.said); P.state = 'wait';
      P.grid = make('div', 'br-grid');
    }

    function card(b) {
      var c = make('article', 'ds-card ds-card--list br-card'), sig = '', pic = '';
      var shot = make('button', 'br-shot', c); shot.type = 'button';
      var body = make('div', 'br-card__b', c), row = make('div', 'br-card__r', body), t = make('span', 'br-card__t', row), tag = make('span', 'ds-tag', row);
      var more = make('button', 'ds-ib ds-ib--row', row); more.type = 'button'; more.title = 'More'; more.innerHTML = DS().ic('more'); more.setAttribute('aria-haspopup', 'menu');
      var u = make('div', 'br-card__u ds-mono', body), m = make('div', 'br-card__m', body);
      shot.addEventListener('click', function () { var s = S.shots[b.key]; if (s && s.url && !s.busy && !s.err) enlarge(b); else shoot(b); });
      more.addEventListener('click', function () { menu(b, 0, 0, more); });
      c.addEventListener('contextmenu', function (e) { e.preventDefault(); menu(b, e.clientX, e.clientY, null); });
      return {
        el: c,
        draw: function (x) {
          b = x;
          var s = S.shots[b.key] || {}, n = Number(b.consoleLogCount) || 0;
          var now = JSON.stringify([b.name, b.url, b.width, b.height, n, b.alias, place(b)]);
          if (now !== sig) {
            sig = now;
            put(t, title(b)); t.title = title(b);
            put(tag, place(b)); tag.hidden = !place(b);
            put(u, b.url || ''); u.title = b.url || '';
            put(m, [b.alias && ctx.projectName(b.alias), b.width && b.width + '\u00d7' + b.height, n ? n + ' console line' + (n === 1 ? '' : 's') : ''].filter(Boolean).join(' \u00b7 '));
            more.setAttribute('aria-label', 'More for ' + title(b));
          }
          var p = JSON.stringify([!!s.busy, s.err || '', s.url ? s.url.length + s.at : '']);
          if (p === pic) return;
          pic = p;
          shot.textContent = '';
          shot.setAttribute('aria-busy', s.busy ? 'true' : 'false');
          shot.setAttribute('aria-label', s.url && !s.err ? 'Enlarge the picture of ' + title(b) + ', taken ' + s.at : 'Take a picture of ' + title(b));
          if (s.url) { var im = make('img', '', shot); im.alt = ''; im.src = s.url; }
          if (s.busy) make('span', 'ds-spin br-shot__w', shot);
          else if (s.err) make('span', 'br-shot__e', shot, 'No picture: ' + s.err);
          else if (s.url) make('span', 'br-shot__at ds-mono', shot, s.at);
          else { shot.insertAdjacentHTML('beforeend', DS().ic('image')); make('span', '', shot, 'Take a picture'); }
        },
      };
    }

    function draw() {
      if (!P) shell();
      var two = !!(S.places.server && S.places.desktop);
      if (P.on.hidden === two) P.on.hidden = !two;
      var state = S.err ? 'err' + S.err : !S.loaded ? 'wait' : S.list.length ? '' : 'none';
      if (state !== P.state) {
        if (P.said) { P.said.remove(); P.said = null; }
        P.state = state;
        P.said = S.err && S.missing ? DS().empty({ icon: 'globe', title: 'This server does not support browsers', body: 'Update the server to use it.' })
          : S.err ? DS().failed((S.loaded ? 'Could not refresh the browsers: ' : 'Could not load the browsers: ') + S.err, load)
          : state === 'wait' ? DS().loading()
            : state ? DS().empty({ icon: 'globe', title: 'No browsers open', body: 'Open one at a device\u2019s size, or ask Claude to look at a page.' }) : null;
        if (P.said) P.col.insertBefore(P.said, P.col.firstChild);
      }
      var had = P.cards; P.cards = {};
      S.list.forEach(function (b, i) {
        var c = P.cards[b.key] = had[b.key] || card(b);
        delete had[b.key];
        c.draw(b);
        if (P.grid.children[i] !== c.el) P.grid.insertBefore(c.el, P.grid.children[i] || null);
      });
      Object.keys(had).forEach(function (k) { had[k].el.remove(); });
      if (S.list.length && !P.grid.parentNode) P.col.appendChild(P.grid);
      else if (!S.list.length && P.grid.parentNode) P.grid.remove();
    }

    return { load: load, show: function () { draw(); return load(); } };
  }

  window.CrundiBrowsers = { mount: mount, address: address, DEVICES: DEVICES };
})();
