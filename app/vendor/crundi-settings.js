/**
 * crundi-settings.js — Settings: the list of its pages, and the pages that are not Cru's or a list of files
 * (docs/design-system.md, Patterns, Settings; docs/build/redesign-7c.md section 2). window.CrundiSettings.
 *
 * Cru's pages, Kid mode and the PIN are crundi-settings-cru.js; Skills and Backup are crundi-settings-store.js. Both add
 * their pages here, so a page is one entry of one table. Its styles are the st- rules of src/design-system/settings.css.
 *
 *   CrundiSettings.mount(el, ctx) -> { show(), open(id), back(), event(type, data), page (the open page's id) }
 *     ctx: apiFetch, toast(text, kind), role(), caps() (a promise of the server's list, or null), project() (the open one),
 *     updates: { get(), on(fn), api } (the PC app's own), newlineKey: { get(), set(v) }, clearSession(), whatsNew(),
 *     chatDefaults(fresh), chatDefaultsChanged(), pushSubscribe(), oauth: { desktop }, kid: { started(d), note(host) -> undo }
 *     (kid mode's card, in the page), paged(id): the page open now, '' for the list
 *   CrundiSettings.add({ id, group, title, icon, when(x), sub(x), render(p) })   a page; `when` and `sub` read what the list
 *     knows: { caps, role, desktop, server, claude, kid }. `sub` is the row's second line, given only when it is news.
 *   render(p): p.col (the page's column), p.tools (the bar's right), p.kit (below), p.load(ask, draw, what), p.foot(buttons),
 *     p.on(type, fn) (an event of the server), p.leave(fn) (what to stop when the page goes), p.dirty(fn) (something here
 *     is not saved, true or the words for it: the page is then not drawn again under it, and leaving it asks first), p.title(text, back), p.again().
 *
 * Rules it keeps: nothing here runs on a timer but what a person is waiting for (an update, a restart, a sign-in test), and
 * that stops with it; an event patches the row it is about.
 */
(function () {
  'use strict';
  if (window.CrundiSettings) return;

  function DS() { return window.CrundiDS; }
  var GROUPS = ['Server', 'Claude', 'Cru', 'Notifications', 'Access', 'This device', ''];
  var PAGES = [];
  var WIDE = 760;
  // The order of the list, whatever order the files add them in.
  var ORDER = ['server', 'config', 'backup', 'chats', 'prompt', 'skills', 'general', 'voice', 'kid', 'notifications', 'signin', 'pin', 'sessions', 'phone', 'device', 'whatsnew'];

  function add(page) {
    PAGES = PAGES.filter(function (p) { return p.id !== page.id; }).concat([page]);
    PAGES.sort(function (a, b) { return ORDER.indexOf(a.id) - ORDER.indexOf(b.id); });
  }

  // ─── Small parts every page uses ───

  function h(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function icon(name, cls) { var s = h('span'); s.innerHTML = DS().ic(name, cls); return s.firstChild || document.createTextNode(''); }
  function put(node, text) { text = String(text === undefined || text === null ? '' : text); if (node.textContent !== text) node.textContent = text; }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  /** What is in `host` drawn again only when `key` is another one. */
  function swap(host, key, build) {
    if (host.__stKey === key) return;
    host.__stKey = key;
    clear(host);
    var n = build ? build() : null;
    (Array.isArray(n) ? n : [n]).forEach(function (x) { if (x) host.appendChild(x); });
    host.hidden = !host.firstChild;
  }
  function btn(label, onClick, o) {
    o = o || {};
    var b = h('button', 'ds-btn' + (o.primary ? ' ds-btn--primary' : o.danger ? ' ds-btn--danger' : '') + (o.sm ? ' ds-btn--sm' : ''));
    b.type = 'button';
    if (o.icon) b.appendChild(icon(o.icon));
    var spin = h('span', 'ds-spin'); spin.setAttribute('aria-hidden', 'true'); b.appendChild(spin);
    var words = h('span', '', label); b.appendChild(words);
    b.say = function (t) { put(words, t); };
    if (o.off) b.disabled = true;
    b.addEventListener('click', function (e) {
      if (b.getAttribute('aria-busy') === 'true') return;
      var p = onClick ? onClick(e, b) : null;
      // Nothing to wait for, or a question over the page: that has a button of its own to be busy.
      if (!p || typeof p.then !== 'function' || document.querySelector('.ds-scrim')) return;
      b.setAttribute('aria-busy', 'true');
      var done = function () { b.removeAttribute('aria-busy'); };
      p.then(done, done);
    });
    return b;
  }
  function tool(name, label, onClick, cls) {
    var b = h('button', 'ds-ib' + (cls ? ' ' + cls : ''));
    b.type = 'button'; b.title = label; b.setAttribute('aria-label', label);
    b.appendChild(icon(name));
    b.addEventListener('click', function (e) { onClick(e, b); });
    return b;
  }
  /** A switch. onChange(on) may be a promise of true or a reason: refused, it goes back and the row says why. */
  function toggle(on, onChange, o) {
    o = o || {};
    var b = h('button', 'ds-switch');
    b.type = 'button';
    b.setAttribute('role', 'switch');
    b.appendChild(h('span', 'ds-switch__knob'));
    b.set = function (v) { var w = v ? 'true' : 'false'; if (b.getAttribute('aria-checked') !== w) b.setAttribute('aria-checked', w); };
    b.get = function () { return b.getAttribute('aria-checked') === 'true'; };
    b.set(on);
    if (o.off) b.disabled = true;
    b.addEventListener('click', function () {
      if (b.__busy) return;
      var want = !b.get(), row = b.closest('.ds-set');
      b.set(want);
      b.__busy = true;
      if (row && row.setError) row.setError('');
      Promise.resolve(onChange(want)).then(function (r) {
        b.__busy = false;
        if (r === false || typeof r === 'string') { b.set(!want); if (row && row.setError && r) row.setError(r); }
      }, function (err) { b.__busy = false; b.set(!want); if (row && row.setError) row.setError(why(err)); });
    });
    return b;
  }
  /** What a choice shows while the server is asked: a refusal goes back to the last one it took, once no other is on its way. */
  function trial(value, show, rowOf) {
    var good = value, going = 0, refused = false;
    return {
      take: function (v) { good = v; if (!going) show(v); },
      ask: function (v, onPick) {
        var row = rowOf();
        show(v);
        going++;
        if (row && row.setError) row.setError('');
        function end(said, no) {
          going--;
          if (no) refused = true; else good = v;
          if (no && said && row && row.setError) row.setError(said);
          if (!going && refused) { refused = false; show(good); }
        }
        Promise.resolve(v).then(onPick).then(function (r) { end(typeof r === 'string' ? r : '', r === false || typeof r === 'string'); }, function (err) { end(why(err), true); });
      },
    };
  }
  /** Two to four choices in a row; onPick as toggle's onChange. */
  function seg(list, value, onPick, label) {
    var g = h('div', 'ds-seg'), t = trial(value, show, function () { return g.closest('.ds-set'); });
    g.setAttribute('role', 'radiogroup');
    g.setAttribute('data-ds-roving', '');
    if (label) g.setAttribute('aria-label', label);
    var items = list.map(function (x) {
      var b = h('button', 'ds-seg__item', x[1]);
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.addEventListener('click', function () { if (g.__v !== x[0]) t.ask(x[0], onPick); });
      g.appendChild(b);
      return { v: x[0], b: b };
    });
    function show(v) { g.__v = v; items.forEach(function (it) { it.b.setAttribute('aria-checked', it.v === v ? 'true' : 'false'); it.b.tabIndex = it.v === v ? 0 : -1; }); }
    g.set = t.take;
    g.set(value);
    return g;
  }
  /** A select that saves what is chosen: onPick as toggle's onChange. */
  function pick(options, value, onPick, o) {
    var s = DS().select(Object.assign({ options: options, value: String(value === undefined || value === null ? '' : value) }, o || {}));
    var t = trial(s.value, function (v) { if (s.value !== v) s.value = v; }, function () { return s.closest('.ds-set'); });
    s.addEventListener('change', function () { t.ask(s.value, onPick); });
    s.put = function (v) { t.take(String(v)); };
    return s;
  }
  function row(o) { return DS().set(o); }
  function card() { var c = h('div', 'ds-card ds-card--list'); Array.prototype.forEach.call(arguments, function (x) { if (x) c.appendChild(x); }); return c; }
  /** A part of a page: its head (when the page has more than one), what it holds, and a line of words under it. */
  function part(title, body, note, right) {
    var s = h('section', 'st-part');
    if (title) s.appendChild(DS().sect({ title: title, right: right }));
    (Array.isArray(body) ? body : [body]).forEach(function (x) { if (x) s.appendChild(x); });
    if (note) s.appendChild(words(note));
    return s;
  }
  function words(text, tone) { return h('p', 'st-words' + (tone ? ' st-words--' + tone : ''), text); }
  function link(text, href) { var a = h('a', 'st-link', text); a.href = href; a.target = '_blank'; a.rel = 'noopener'; return a; }
  /** Two or more controls at the right of one row; `main` is the one the row's name belongs to. */
  function group(list, main) { var g = h('span', 'st-ctls'); list.forEach(function (x) { if (x) g.appendChild(x); }); if (main) g.input = main; return g; }

  function why(err) { return String((err && err.message) || err || 'That did not work'); }
  /** A moment, in words that stay true while the page stands: "14:02" today, else "21 Dec, 14:02". */
  function at(t) { return DS().dateText(t); }
  /** Its day only. "2027-01-01" is that day wherever the page is read. */
  function day(t) { return DS().dateText(/^\d{4}-\d\d-\d\d$/.test(String(t)) ? t + 'T12:00' : t, { clock: false }); }

  // What the server says. A missing endpoint is a server older than this page: `missing` is set on the error.
  function api(ctx) {
    function read(res, what) { return DS().answer(res, what); }
    return {
      raw: ctx.apiFetch,
      get: async function (path, what) { return read(await ctx.apiFetch(path), what); },
      post: async function (path, body, what) { return read(await ctx.apiFetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }), what); },
      del: async function (path, what) { return read(await ctx.apiFetch(path, { method: 'DELETE' }), what); },
      /** The answer, or a throw with its reason. */
      ok: function (d) { if (d && d.ok !== false) return d; throw new Error((d && d.error) || 'That did not work'); },
    };
  }

  // ─── The frame ───

  function mount(el, ctx) {
    var A = api(ctx), root = h('div', 'ds ds-view st');
    var bar = h('div', 'ds-bar st-head'); bar.appendChild(h('span', 'ds-bar__t', 'Settings'));
    var cols = h('div', 'ds-cols ds-cols--nav'), listEl = h('nav', 'ds-cols__list st-nav'), main = h('div', 'ds-cols__main');
    listEl.setAttribute('aria-label', 'Settings');
    cols.appendChild(listEl); cols.appendChild(main);
    root.appendChild(bar); root.appendChild(cols);
    clear(el);
    el.appendChild(root);

    var know = { caps: null, role: ctx.role ? ctx.role() : 'owner', desktop: !!ctx.updates && !!ctx.updates.api, server: null, claude: null, kid: null, app: null };
    var cur = null, wanted = '', rows = {}, asked = 0, shown = false;

    function shownPages() { return PAGES.filter(function (p) { return !p.when || p.when(know); }); }
    function wide() { return cols.clientWidth >= WIDE; }

    function drawList() {
      know.role = ctx.role ? ctx.role() : 'owner';
      var pages = shownPages(), key = pages.map(function (p) { return p.id; }).join(' ');
      if (listEl.__key !== key) {
        listEl.__key = key;
        clear(listEl);
        rows = {};
        listEl.appendChild(listEl.__news = h('div', 'st-news'));
        GROUPS.forEach(function (g) {
          var in1 = pages.filter(function (p) { return p.group === g; });
          if (!in1.length) return;
          // A group of one page with the same name would say it twice.
          var head = h('div', 'st-group' + (g && !(in1.length === 1 && in1[0].title === g) ? '' : ' st-group--bare'), g);
          if (head.classList.contains('st-group--bare')) head.textContent = '';
          listEl.appendChild(head);
          in1.forEach(function (p) {
            var b = h('button', 'ds-row ds-row--click st-row');
            b.type = 'button';
            b.setAttribute('data-st-page', p.id);
            b.appendChild(icon(typeof p.icon === 'function' ? p.icon(know) : p.icon));
            var w = h('span', 'st-row__w'), t = h('span', 'st-row__t', typeof p.title === 'function' ? p.title(know) : p.title), s = h('span', 'st-row__s');
            s.hidden = true;
            w.appendChild(t); w.appendChild(s);
            b.appendChild(w);
            b.appendChild(icon(p.act ? 'external-link' : 'chevron-right', 'st-row__go'));
            b.addEventListener('click', function () { if (p.act) p.act(ctx); else open(p.id); });
            listEl.appendChild(b);
            rows[p.id] = { el: b, sub: s, page: p };
          });
        });
      }
      Object.keys(rows).forEach(function (id) {
        var r = rows[id], text = r.page.sub ? r.page.sub(know) || '' : '';
        put(r.sub, text);
        if (r.sub.hidden !== !text) r.sub.hidden = !text;
        var on = !!cur && cur.id === id;
        if ((r.el.getAttribute('aria-current') === 'page') !== on) { if (on) r.el.setAttribute('aria-current', 'page'); else r.el.removeAttribute('aria-current'); r.el.classList.toggle('is-on', on); }
      });
      var u = know.server, news = u && u.available && !u.blocker && !u.applying ? 'Crundi ' + u.latest + ' is available' : '';
      if (listEl.__news) swap(listEl.__news, news, function () { return news ? DS().notice({ tone: 'info', icon: 'download', text: news, action: { label: 'Open', onClick: function () { open('server'); } } }) : null; });
      if (ctx.paged) ctx.paged(view ? view.page : '');
    }

    function leave() {
      if (!cur) return;
      cur.gone = true;
      cur.leaves.forEach(function (f) { try { f(); } catch (e) { /* the page is going */ } });
      cur = null;
      clear(main);
    }
    function show1(p, keepScroll) {
      leave();
      var head = h('div', 'ds-bar st-bar'), back = tool('arrow-left', 'Back', function () { step(); }, 'ds-bar__back');
      var left = h('span', 'st-bar__l'), title = h('span', 'st-bar__t', typeof p.title === 'function' ? p.title(know) : p.title), tools = h('span', 'st-bar__r');
      left.appendChild(title);
      head.appendChild(back); head.appendChild(left); head.appendChild(h('span', 'ds-bar__sp')); head.appendChild(tools);
      var page = h('div', 'ds-page ds-page--form'), col = h('div', 'ds-page__col'), foot = h('div', 'ds-page__foot');
      foot.hidden = true;
      page.appendChild(col);
      main.appendChild(head); main.appendChild(page); main.appendChild(foot);
      var me = cur = { id: p.id, gone: false, leaves: [], subs: [], isDirty: null, up: null, page: page, y: keepScroll || 0 };
      function bare() { head.classList.toggle('st-bar--bare', !tools.firstChild && !me.up); }
      var it = {
        id: p.id, ctx: ctx, api: A, know: know, kit: KIT, col: col, page: page,
        get gone() { return me.gone; },
        leave: function (f) { me.leaves.push(f); },
        on: function (type, f) { me.subs.push([type, f]); },
        dirty: function (f) { me.isDirty = f; },
        tools: function (list) { clear(tools); (list || []).forEach(function (x) { if (x) tools.appendChild(x); }); bare(); },
        foot: function (list) { clear(foot); (list || []).forEach(function (x) { if (x) foot.appendChild(x); }); foot.hidden = !foot.firstChild; },
        /** One step further in (a skill, a file): its name in the bar, and what Back does first. */
        title: function (text, up) {
          me.up = up || null;
          swap(left, (text || '') + '|' + !!up, function () {
            if (!up) return h('span', 'st-bar__t', text || (typeof p.title === 'function' ? p.title(know) : p.title));
            return DS().crumbs([{ text: typeof p.title === 'function' ? p.title(know) : p.title, onClick: function () { step(); } }, { text: text }]);
          });
          bare();
        },
        clear: function () { clear(col); it.foot([]); },
        top: function () { page.scrollTop = 0; },
        news: drawList,
        open: open,
        again: function () { if (!me.gone) show1(p, page.scrollTop); },
        /** Ask, then draw. The first time a spinner (after 200 ms), a failure with Retry; asked again, what is shown stays.
         *  what: the things it asks for, for "Could not load …". */
        load: function (ask, draw, what) {
          var first = !col.firstChild, wait = first ? col.appendChild(DS().loading()) : null;
          return Promise.resolve().then(ask).then(function (d) {
            if (me.gone) return;
            if (first) clear(col);
            draw(d);
            if (me.y) { page.scrollTop = me.y; me.y = 0; }
          }).catch(function (err) {
            if (me.gone) return;
            if (wait && wait.parentNode) col.removeChild(wait);
            if (err && err.missing) { clear(col); col.appendChild(DS().empty({ icon: typeof p.icon === 'function' ? p.icon(know) : p.icon, title: why(err), body: 'Update the server to use it.' })); return; }
            if (!first) { ctx.toast('Could not refresh ' + (what || 'the settings') + ': ' + why(err), 'error'); return; }
            clear(col);
            col.appendChild(DS().notLoaded(what || 'the settings', err, function () { clear(col); return it.load(ask, draw, what); }));
          });
        },
      };
      me.it = it;
      bare();
      try { p.render(it); } catch (err) { clear(col); col.appendChild(DS().failed(why(err), function () { it.again(); })); }
    }

    function open(id) {
      var p = PAGES.filter(function (x) { return x.id === id; })[0];
      if (!p || p.act) return false;
      wanted = id;
      if (p.when && !p.when(know)) return false;    // not known yet, or not for this server: ask() opens it when it is
      leaving(cur && cur.id === id ? null : cur, function () {
        if (!cur || cur.id !== id) show1(p);
        cols.classList.add('is-open');
        drawList();
        if (!wide()) { var b = main.querySelector('.ds-bar__back'); if (b) b.focus({ preventScroll: true }); }
      });
      return true;
    }
    /** `go`, after asking when the page has something not saved. */
    function leaving(page, go) {
      var d = page && page.isDirty ? page.isDirty() : false;
      if (!d) { go(); return; }
      DS().leave(d).then(function (yes) { if (yes) { page.isDirty = null; go(); } else if (cur) wanted = cur.id; });
    }
    /** Back: out of a skill or a file, then to the list (where the two are not side by side). True when it did something. */
    function step() {
      if (cur && cur.up) { cur.up(); return true; }
      if (wide() || !cols.classList.contains('is-open')) return false;
      var id = cur && cur.id;
      leaving(cur, function () {
        cols.classList.remove('is-open');
        leave();      // the page is over: a recording stops, a poll ends, and it is read again when it is opened
        wanted = '';
        drawList();
        if (id && rows[id]) rows[id].el.focus({ preventScroll: true });
      });
      return true;
    }

    // What the list says beside its names. Asked when Settings is shown, never on a timer.
    function ask() {
      asked = Date.now();
      var jobs = [];
      jobs.push(Promise.resolve(ctx.caps ? ctx.caps() : null).then(function (c) { know.caps = c || []; }).catch(function () { know.caps = know.caps || []; }));
      jobs.push(A.get('/api/update/status').then(function (d) { if (d.ok) { know.server = d.update; know.embedded = !!d.embedded; } }).catch(function () { /* the page says why */ }));
      jobs.push(A.get('/api/voice/kid').then(function (d) { know.kid = d && d.ok ? d : false; }).catch(function () { know.kid = false; }));
      return Promise.all(jobs).then(function () {
        drawList();
        if (wanted && (!cur || cur.id !== wanted)) open(wanted);
      });
    }

    var view = {
      get page() { return cur && cols.classList.contains('is-open') ? cur.id : ''; },
      show: function () {
        shown = true;
        drawList();
        var stale = Date.now() - asked > 5000;
        if (cur && !(cur.isDirty && cur.isDirty()) && !cur.up && stale) show1(PAGES.filter(function (x) { return x.id === cur.id; })[0], cur.page.scrollTop);
        // Two columns: something is always beside the list. One: the list, until a page is opened.
        else if (!cur && !wanted) { if (wide()) { var f = shownPages()[0]; if (f) { open(f.id); } } }
        drawList();
        return ask();
      },
      open: function (id) { var did = open(id); if (!did && !shown) return ask(); return did; },
      back: step,
      event: function (type, data) {
        if (type === 'voice-kid' && data) know.kid = Object.assign({}, know.kid || {}, data);
        if (cur) cur.subs.forEach(function (s) { if (s[0] === type) s[1](data); });
        if (shown && type === 'voice-kid') drawList();
      },
      hide: function () { shown = false; if (cur) cur.subs.forEach(function (s) { if (s[0] === 'hide') s[1](); }); },
    };
    // Made wider than one column can be with nothing open: the first page beside the list. Only then is anything drawn.
    if (window.ResizeObserver) new ResizeObserver(function () { if (shown && !cur && wide()) { var f = shownPages()[0]; if (f) open(f.id); } }).observe(cols);
    return view;
  }

  var KIT = {
    h: h, icon: icon, put: put, clear: clear, swap: swap, btn: btn, tool: tool, toggle: toggle, seg: seg, pick: pick, row: row, card: card, part: part,
    words: words, link: link, group: group, why: why, at: at, day: day,
  };

  // ═══ Server › Updates ═══

  function channelRow(what, now, setChannel) {
    var s = seg([['production', 'Production'], ['dev', 'Dev']], now, async function (want) {
      // Nothing ever installs an older version, so leaving production is said before it, not found out after it.
      if (want === 'dev') {
        var yes = await DS().ask({
          title: 'Switch ' + what + ' to dev releases?', confirm: 'Switch to dev',
          body: 'Dev builds are previews of what is coming and may be less stable.',
          note: 'You cannot go back to production until a production release newer than your dev build is out: Crundi never installs an older version. A newer production release is always offered on the dev channel too.',
        });
        if (!yes) return false;
      }
      return setChannel(want);
    }, 'Release channel');
    var r = row({ label: 'Release channel', control: s });
    r.seg = s;
    return r;
  }

  /** Restart the server, then wait for it and load the page again. */
  function restart(ctx, A) {
    return DS().ask({ title: 'Restart the server?', body: 'This ends every running chat and terminal on it. It comes back by itself in a few seconds.', confirm: 'Restart', danger: true }, {
      icon: 'rotate-ccw',
      onOk: async function () {
        var d = null;
        try { d = await A.post('/api/restart', {}, 'restarting from here'); } catch (err) { if (err && err.missing) throw err; d = { ok: true }; }   // the connection dropping is the restart
        A.ok(d);
        ctx.toast('Restarting…', 'success');
        var until = Date.now() + 60000;
        var wait = async function () {
          if (Date.now() > until) { ctx.toast('The server has not come back. Check it.', 'error'); return; }
          try { var r = await fetch('/api/auth/methods', { cache: 'no-store' }); if (r.ok) { location.reload(); return; } } catch (e) { /* still down */ }
          setTimeout(wait, 1500);
        };
        setTimeout(wait, 2500);
      },
    });
  }

  function updateWords(u) {
    if (u.applying) return 'Updating. The server restarts by itself.';
    if (u.available) return u.channel === 'dev' && u.latestKind === 'production' ? 'Production release ' + u.latest + ' is available' : u.channel === 'dev' ? 'Dev build ' + u.latest + ' is available' : u.latest + ' is available';
    if (u.error) return 'The last check failed: ' + u.error;
    return 'Up to date' + (u.checkedAt ? ', checked ' + at(u.checkedAt) : '');
  }

  add({
    id: 'server', group: 'Server', title: 'Updates', icon: 'refresh',
    // The notice at the top of the list says a version is out; only one it cannot offer is said here.
    sub: function (k) { var u = k.server; return u && u.available && u.blocker ? u.latest + ' is available' : ''; },
    render: function (p) {
      var A = p.api, news = h('div', 'st-stack'), cru = h('div', 'st-stack'), cc = h('div', 'st-stack'), poll = 0;
      p.col.appendChild(news); p.col.appendChild(cru); p.col.appendChild(cc);
      p.leave(function () { clearTimeout(poll); });
      news.hidden = true;

      // Crundi itself.
      var line = row({ label: 'Crundi', desc: 'Checking…', clip: true, control: btn('Check', function () { return server(true); }) });
      var chan = null, box = card(line), extra = h('div', 'st-stack'), log = null, again = row({ label: 'Restart', desc: 'Some settings, like the port and the Telegram bot, are read when the server starts.', control: btn('Restart', function () { return restart(p.ctx, A); }, { icon: 'rotate-ccw' }) });
      extra.hidden = true; again.hidden = true;
      box.appendChild(again);
      cru.appendChild(box); cru.appendChild(extra);

      async function server(force) {
        clearTimeout(poll);
        var d;
        try { d = A.ok(await A.get('/api/update/status' + (force ? '?force=1' : ''), 'updates from here')); } catch (err) {
          if (p.gone) return;
          // Away while it installs is the update: "Updating" stays, and it is asked again until it is back.
          if ((p.know.server || {}).applying) { poll = setTimeout(function () { server(); }, 5000); return; }
          line.setDesc('Could not check: ' + why(err));
          return;
        }
        if (p.gone) return;
        var u = p.know.server = d.update || {};
        p.news();
        // The server inside the PC app is updated with the app: one update, not two.
        if (d.embedded && p.know.desktop) { line.querySelector('.ds-set__c').hidden = true; line.setDesc(u.current + ', updates with the app'); return; }
        put(line.querySelector('.ds-set__l'), 'Crundi ' + (u.current || ''));
        var can = u.available && !u.blocker && !u.applying;
        line.setDesc(can || u.applying ? '' : updateWords(u));     // the notice over it says it
        line.setOff(!!u.applying);
        swap(news, u.applying ? 'applying' : can ? 'new' + u.latest : u.available && u.blocker ? 'blocked' + u.blocker : '', function () {
          if (u.applying) return DS().notice({ tone: 'info', icon: 'download', text: 'Updating Crundi. Every chat and terminal on it ends when it restarts.' });
          if (can) return DS().notice({ tone: 'info', icon: 'download', text: 'Crundi ' + u.latest + ' is available', action: { label: 'Update', onClick: apply } });
          if (u.available && u.blocker) return DS().notice({ tone: 'warn', text: u.blocker });
          return null;
        });
        if (!chan) {
          chan = channelRow('this server', u.channel || 'production', async function (want) {
            A.ok(await A.post('/api/update/channel', { channel: want }));
            server(true);
          });
          box.insertBefore(chan, again);
        } else chan.seg.set(u.channel || 'production');
        // On production while running a dev build nothing older is installed: said, or no update looks like a fault.
        chan.setDesc(u.channel !== 'dev' && u.currentIsDev && !u.available ? 'This server runs a dev build. Updates come again once a production release is newer than ' + u.current + '.' : '');
        again.hidden = !d.canRestart;
        var failed = !u.applying && u.failure && u.failure.reason, text = (u.applying || failed) && d.log ? String(d.log).slice(-4000) : '';
        swap(extra, (u.available && u.notesUrl ? u.notesUrl : '') + '|' + (failed || '') + '|' + !!text, function () {
          log = text ? DS().pre({ label: 'The update’s log' }) : null;
          return [failed ? DS().notice({ tone: 'bad', text: u.failure.reason }) : null, log, u.available && u.notesUrl ? link('Release notes', u.notesUrl) : null];
        });
        if (log && text) log.set(text);
        // While it installs the server restarts under this page: asked again until it answers with the new version.
        if (u.applying) poll = setTimeout(function () { server(); }, 5000);
      }
      function apply() {
        return DS().ask({ title: 'Update the server now?', body: 'Crundi restarts when it finishes, which ends every running chat and terminal on it.', confirm: 'Update', danger: true }, {
          icon: 'download', onOk: async function () { var d = A.ok(await A.post('/api/update/apply', {})); p.know.server = Object.assign({}, p.know.server, { applying: true }); p.ctx.toast('Updating to ' + d.version, 'success'); server(); },
        });
      }

      // Claude Code, the other thing whose version decides what a chat can do.
      var cl = row({ label: 'Claude Code', desc: 'Checking…', clip: true, control: btn('Check', function () { return claude(true); }) }), clNews = h('div', 'st-stack'), clNote = h('div', 'st-stack');
      clNews.hidden = true; clNote.hidden = true;
      cc.appendChild(clNews); cc.appendChild(card(cl)); cc.appendChild(clNote);
      async function claude(force) {
        var c;
        try { c = A.ok(await A.get('/api/claude-update/status' + (force ? '?force=1' : ''), 'Claude Code updates from here')).claude; } catch (err) { if (!p.gone) cl.setDesc('Could not check: ' + why(err)); return; }
        if (p.gone) return;
        put(cl.querySelector('.ds-set__l'), 'Claude Code' + (c.installed ? ' ' + c.installed : ''));
        cl.setDesc(c.applying ? 'Installing' : !c.installed ? 'Not installed, or not on the server’s PATH' : c.error ? 'The last check failed: ' + c.error : c.available ? (c.canUpdate ? '' : c.latest + ' is available') : 'Up to date');
        cl.setOff(!!c.applying);
        swap(clNews, c.available && c.canUpdate && !c.applying ? c.latest + !!c.beyondTested : '', function () {
          return c.available && c.canUpdate && !c.applying ? DS().notice({ tone: c.beyondTested ? 'warn' : 'info', icon: c.beyondTested ? undefined : 'download',
            text: 'Claude Code ' + c.latest + ' is available' + (c.beyondTested ? ', newer than the ' + c.tested + ' this Crundi was tested with' : ''), action: { label: 'Update', onClick: function () { return install(c); } } }) : null;
        });
        var notes = [];
        if (!c.canUpdate && c.blocker) notes.push([c.blocker, 'warn']);
        else if (c.needsSudo) notes.push(['Installed for the whole system, so updating uses sudo. That is why Claude Code cannot update itself here.']);
        if (c.runningBeyondTested && !(c.available && c.canUpdate && c.beyondTested)) notes.push(['Newer than the ' + c.tested + ' this Crundi was tested with.', 'warn']);
        else if (c.tested && !(c.available && c.beyondTested)) notes.push(['This Crundi was tested with ' + c.tested + '.']);
        if (c.lastResult) notes.push([c.lastResult]);
        swap(clNote, JSON.stringify(notes), function () { return notes.map(function (n) { return words(n[0], n[1]); }); });
      }
      function install(c) {
        var run = async function () {
          cl.setDesc('Installing. This can take a minute.');
          cl.setOff(true);
          try { var d = A.ok(await A.post('/api/claude-update/apply', { version: c.latest, allowBeyondTested: !!c.beyondTested })); p.ctx.toast('Claude Code updated to ' + d.installed, 'success'); } catch (err) { p.ctx.toast(why(err), 'error'); }
          if (!p.gone) claude(true);
        };
        if (!c.beyondTested) return run();
        return DS().ask({ title: 'Install Claude Code ' + c.latest + '?', confirm: 'Install it anyway', danger: true,
          body: 'It is newer than the version this Crundi was tested with. Every chat and terminal runs on Claude Code, so a problem there affects all of them.' }).then(function (yes) { if (yes) return run(); });
      }
      server(!p.know.server || !p.know.server.checkedAt || Date.now() - new Date(p.know.server.checkedAt).getTime() > 60000);
      claude();
    },
  });

  // ═══ Server › Configuration ═══

  var ENV = [
    ['PROJECTS_DIR', 'Projects folder', '/home/you/projects', 'Every folder in it is a project. Empty: projects are added one by one.'],
    ['WEB_PORT', 'Web port', '0', '0 picks a free one.'],
    ['CLOUDFLARE_TUNNEL_TOKEN', 'Cloudflare tunnel token', 'Optional', 'For your own domain. Empty: a quick tunnel with a random address.', 'secret'],
    ['CLOUDFLARE_TUNNEL_URL', 'Cloudflare tunnel URL', 'https://crundi.example.com', 'The address that token serves.'],
    ['DATA_DIR', 'Data folder', 'The default folder', 'Where Crundi keeps its data.'],
  ];
  var ENV_TELEGRAM = [
    ['TELEGRAM_BOT_TOKEN', 'Telegram bot token', '123456:ABC-DEF...', 'From @BotFather. Optional.', 'secret'],
    ['ALLOWED_USERNAME', 'Allowed Telegram username', 'your-username', 'Who may sign in with it and gets its messages.'],
    ['chatId', 'Telegram chat ID', 'Filled in when you send /start to the bot', ''],
  ];
  add({
    id: 'config', group: 'Server', title: 'Configuration', icon: 'server',
    render: function (p) {
      var A = p.api;
      p.load(function () { return Promise.all([A.get('/api/settings').then(A.ok), A.get('/api/auth/config').catch(function () { return null; })]); }, function (got) {
        var d = got[0], s = d.settings || {}, list = ENV.slice(), fields = {};
        // An older server keeps the Telegram bot here; a newer one under Sign-in and Notifications.
        if (!(got[1] && got[1].telegramBot)) list = ENV_TELEGRAM.concat(list);
        var c = card();
        list.forEach(function (x) {
          var f = DS().field({ kind: x[4] || 'text', mono: true, value: (x[0] === 'chatId' ? d.chatId : s[x[0]]) || '', placeholder: x[2], label: x[1] });
          fields[x[0]] = { f: f, was: f.value };
          c.appendChild(row({ label: x[1], desc: x[3], control: f, stack: true }));
        });
        var said = h('div', 'st-stack'); said.hidden = true;
        p.col.appendChild(said);
        p.col.appendChild(part('', c, 'Saved in ' + d.envPath + '.'));
        p.dirty(function () { return Object.keys(fields).some(function (k) { return fields[k].f.value !== fields[k].was; }); });
        p.foot([btn('Save', async function () {
          var out = { settings: {} };
          Object.keys(fields).forEach(function (k) { if (k === 'chatId') out.chatId = fields[k].f.value.trim(); else out.settings[k] = fields[k].f.value.trim(); });
          if ('TELEGRAM_BOT_TOKEN' in out.settings && !!out.settings.TELEGRAM_BOT_TOKEN !== !!out.settings.ALLOWED_USERNAME) { p.ctx.toast('Give both the bot token and the username, or leave both empty', 'error'); return; }
          try { A.ok(await A.post('/api/settings', out)); } catch (err) { p.ctx.toast('Not saved: ' + why(err), 'error'); return; }
          Object.keys(fields).forEach(function (k) { fields[k].was = fields[k].f.value; });
          swap(said, 'saved', function () { return DS().notice({ tone: 'warn', text: 'Saved. The server reads it when it starts.', action: { label: 'Restart', icon: 'rotate-ccw', onClick: function () { return restart(p.ctx, A); } } }); });
          p.top();
        }, { primary: true })]);
      });
    },
  });

  // ═══ Claude › New chats ═══

  var MODES = [
    ['', 'Claude Code’s', 'As its permissions.defaultMode says'],
    ['default', 'Manual', 'Asks before edits and most commands'],
    ['acceptEdits', 'Accept edits', 'Edits and deletes project files without asking'],
    ['plan', 'Plan', 'Explores and presents a plan before editing'],
    ['auto', 'Auto', 'Runs what it judges lower-risk, blocks the rest, rarely asks'],
    ['dontAsk', 'Don’t ask', 'Never asks. Anything not already allowed is refused.'],
    ['bypassPermissions', 'Bypass checks', 'Claude never pauses, even for unsafe actions'],
  ];
  var SIZES = [200000, 300000, 400000, 600000, 800000, 1000000];
  function size(v) { return v === 'auto' || v === undefined || v === null || v === '' ? 'Auto' : DS().ctxFigures.size(Number(v)); }
  add({
    id: 'chats', group: 'Claude', title: 'New chats', icon: 'message-square',
    when: function (k) { return k.role !== 'collaborator'; },
    render: function (p) {
      var A = p.api, mode = h('div'), ac = h('section', 'st-part');
      p.load(function () { return Promise.all([p.ctx.chatDefaults(true), Promise.resolve(p.ctx.caps ? p.ctx.caps() : null)]); }, function (got) {
        var d = got[0] || {}, caps = got[1] || [];
        p.col.appendChild(mode); p.col.appendChild(ac);
        async function save(body, said) {
          var res = await A.raw('/api/chat-defaults', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
          if (res.status === 404 || res.status === 405) throw new Error('This server does not support it');
          A.ok(await res.json());
          await p.ctx.chatDefaults(true);
          p.ctx.chatDefaultsChanged();
          p.ctx.toast(said, 'success');
        }
        function off(r) { r.setOff(true); r.setDesc(d.unavailable || 'This server does not support it'); return r; }
        // Asked and not answered: what new chats start with is not known, so there is nothing to choose from yet.
        var lost = !d.ok && !d.unsupported && !d.unavailable, own = caps.indexOf('claude-autocompact-settings') >= 0;
        if (lost) mode.appendChild(DS().notLoaded('what new chats start with', d.error === 'Could not load it' ? '' : d.error, p.again));
        var now = MODES.map(function (m) { return [m[0], m[1], false, m[2]]; });
        var mr = row({ label: 'Permission mode', desc: 'A chat can still change its own in its mode menu.', control: pick(now, d.permissionMode || '', function (v) {
          var name = MODES.filter(function (m) { return m[0] === v; })[0][1];
          return save({ permissionMode: v }, v ? 'New chats start in ' + name : 'New chats start with Claude Code’s own setting');
        }) });
        if (!lost) mode.appendChild(card(d.ok ? mr : off(mr)));
        if (!own) {
          if (lost) return;
          var opts = [['', 'Auto']].concat(SIZES.map(function (n) { return [String(n), size(n)]; }));
          var cr = row({ label: 'Auto-compact', desc: 'How full the context gets before Claude Code compacts it, from the chat’s next start.', control: pick(opts, d.autocompact && d.autocompact !== 'auto' ? d.autocompact : '', function (v) { return save({ autocompact: v ? Number(v) : '' }, 'New chats: auto-compact ' + size(v)); }) });
          ac.appendChild(card(d.ok ? cr : off(cr)));
          return;
        }
        // Claude Code's own setting, one per model: every chat and terminal of that model uses it.
        ac.appendChild(DS().sect({ title: 'Auto-compact' }));
        var box = h('div'), rows = {};
        ac.appendChild(box);
        ac.appendChild(words('How full the context gets before Claude Code compacts it. Kept in Claude Code’s own settings: every chat and terminal of that model uses it, and a running chat can change it at once in its model menu.'));
        async function read(res) {
          var x = null;
          try { x = await res.json(); } catch (e) { x = null; }
          var said = (x && x.error) || '';
          if (res.status === 404 || res.status === 405) return { no: 'This server does not support it' };
          if (res.status === 403) return { no: 'Only the owner can set this' };
          if ((x && x.invalid) || /not valid JSON/i.test(said)) return { no: 'Claude Code’s settings file is not valid JSON. Fix it on the server first.' };
          if (res.status === 409 && said) return { no: said };
          if (!res.ok || !x || x.ok === false) return { no: said, retry: true };
          return x;
        }
        function draw(x) {
          if (p.gone) return;
          var no = x.retry ? 'not loaded: ' + x.no : x.no || (x.env ? 'Set on the server by CLAUDE_CODE_AUTO_COMPACT_WINDOW' : ''), models = x.models || [];
          swap(box, no + '|' + models.map(function (m) { return m.full || m.id; }).join(' ') + '|' + (x.sizes || []).join(' '), function () {
            rows = {};
            if (x.retry) return DS().notLoaded('auto-compact', x.no, get);
            if (no) return DS().notice({ tone: 'warn', text: no });
            var c = card();
            models.forEach(function (m) {
              var id = m.full || m.id, win = Number(m.window) || 0, list = (x.sizes && x.sizes.length ? x.sizes : SIZES).filter(function (n) { return !win || n <= win; });
              if (m.value && m.value !== 'auto' && list.indexOf(Number(m.value)) < 0) list = list.concat([Number(m.value)]).sort(function (a, b) { return a - b; });
              var s = pick([['auto', 'Auto']].concat(list.map(function (n) { return [String(n), size(n)]; })), m.value || 'auto', async function (v) {
                var r = await read(await A.raw('/api/claude-autocompact', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: id, value: v === 'auto' ? 'auto' : Number(v) }) }));
                if (r.no || r.retry) throw new Error(r.no || 'That did not work');
                draw(r);
                p.ctx.toast((m.name || id) + ': auto-compact ' + (v === 'auto' ? 'Auto' : 'at ' + size(v)), 'success');
              });
              rows[id] = s;
              c.appendChild(row({ label: m.name || id, control: s }));
            });
            return c;
          });
          models.forEach(function (m) { var s = rows[m.full || m.id]; if (s) s.put(m.value || 'auto'); });
        }
        async function get() { var x; try { x = await read(await A.raw('/api/claude-autocompact')); } catch (e) { x = { no: why(e), retry: true }; } draw(x); }
        // Changed elsewhere (another client, a chat's model menu).
        p.on('claude-autocompact', function (x) { if (x && Array.isArray(x.models)) draw(x); else get(); });
        get();
      });
    },
  });

  // ═══ Claude › System prompt ═══

  add({
    id: 'prompt', group: 'Claude', title: 'System prompt', icon: 'file-text',
    render: function (p) {
      var A = p.api;
      p.load(function () { return A.get('/api/settings').then(A.ok); }, function (d) {
        var max = Number(d.systemPromptMax) || 8000, proj = p.ctx.project();
        function box(value, hint, label) {
          var a = DS().field({ kind: 'area', rows: 7, value: value || '', placeholder: hint, label: label });
          // Never cut what is pasted without a word: too long is said, and Save refuses it.
          a.over = function () { return Math.max(0, a.value.length - max); };
          a.count = h('span', 'ds-t-meta');
          var say = function () { a.count.textContent = a.value.length + ' of ' + max + (a.over() ? ', ' + a.over() + ' too long' : ''); a.count.style.color = a.over() ? 'var(--bad)' : ''; };
          a.addEventListener('input', say); say();
          return a;
        }
        var all = box(d.systemPrompt, 'Prefer small commits. Ask before installing anything globally.', 'Everywhere'), was = all.value;
        p.col.appendChild(part('Everywhere', all, '', all.count));
        var one = null, oneWas = '';
        if (proj) {
          one = box(proj.systemPrompt, 'This repo deploys on merge to main. Never push directly.', 'Just ' + proj.name);
          oneWas = one.value;
          p.col.appendChild(part('Just ' + proj.name, one, 'Read last, so it wins where the two disagree.', one.count));
        } else p.col.appendChild(words('Open a project to give it a prompt of its own.'));
        p.col.appendChild(words('Added to every chat and terminal that starts from now on: one already open keeps the words it began with. Scheduled jobs do not get it, so an edit here cannot change what runs unattended.'));
        function changed() { return all.value !== was || !!(one && one.value !== oneWas); }
        p.dirty(changed);
        p.on('project', function () { if (!changed()) p.again(); });
        p.foot([btn('Save', async function () {
          if (all.over() || (one && one.over())) { p.ctx.toast('Not saved: a prompt has at most ' + max + ' characters', 'error'); return; }
          try {
            A.ok(await A.post('/api/settings', { systemPrompt: all.value }));
            was = all.value;
            if (one) { A.ok(await A.post('/api/projects/system-prompt', { project: proj.alias, text: one.value })); oneWas = proj.systemPrompt = one.value; if (proj.saved) proj.saved(one.value); }
            p.ctx.toast('Saved. New chats start with it.', 'success');
          } catch (err) { p.ctx.toast('Not saved: ' + why(err), 'error'); }
        }, { primary: true })]);
      });
    },
  });

  // ═══ Claude › Usage and idle panes ═══

  add({
    id: 'general', group: 'Claude', title: 'Usage and idle panes', icon: 'clock',
    render: function (p) {
      var A = p.api;
      p.load(function () { return A.get('/api/settings').then(A.ok); }, function (d) {
        var w = d.limitWarmup || {}, min = d.autoParkMin || 10;
        async function warm(on) {
          var ask = 0;
          // The warm-up is what notices the reset: messages waiting for it go with it. Asked now, not from when the page was drawn.
          if (!on) { try { ask = (await A.get('/api/settings')).queuedLimitReset || 0; } catch (e) { ask = 0; } }
          if (ask && !(await DS().ask({ title: 'Stop keeping the window warm?', confirm: 'Stop it', danger: true,
            body: (ask === 1 ? '1 scheduled message is' : ask + ' scheduled messages are') + ' waiting to be sent when the limit resets. This is what notices the reset, so stopping it clears ' + (ask === 1 ? 'it' : 'them') + '.' }))) return false;
          var r = A.ok(await A.post('/api/settings', { limitWarmup: on })), gone = r.clearedLimitReset || 0;
          p.ctx.toast(on ? 'Crundi keeps the 5-hour window warm' : gone ? 'Stopped, and ' + gone + (gone === 1 ? ' waiting message' : ' waiting messages') + ' cleared' : 'Stopped', 'success');
        }
        var last = w.lastWarmAt ? 'Last: ' + (w.lastWarmResult || 'no answer') + ', ' + at(w.lastWarmAt) + '. ' : '';
        var reset = w.lastKnownReset ? (Date.parse(w.lastKnownReset) > Date.now() ? 'The window open now resets ' : 'No window is open. The last one ended ') + at(w.lastKnownReset) + '.' : '';
        p.col.appendChild(part('Usage', card(row({ label: 'Keep the 5-hour window warm', desc: last + reset, control: toggle(!!w.enabled, warm) })),
          'Claude’s 5-hour allowance starts with your first message and can run out in the middle of your work. When the last window has ended while you were away, Crundi sends one word to open the next. Never while a session is working.'));
        var f = DS().field({ kind: 'number', value: d.autoParkMinutes === undefined || d.autoParkMinutes === null ? 60 : d.autoParkMinutes, min: 0, step: 5, unit: 'minutes' }), was = f.value;
        var r = row({ label: 'Close idle panes after', desc: 'At least ' + min + '. 0 never closes them.', control: f });
        f.input.addEventListener('change', async function () {
          var n = f.value;
          r.setError('');
          if (n === null || (f.wrong && f.wrong()) || (n > 0 && n < min)) { r.setError((f.wrong && f.wrong()) || '0, or ' + min + ' minutes or more'); return; }
          if (n === was) return;
          try { A.ok(await A.post('/api/settings', { autoParkMinutes: n })); was = n; p.ctx.toast(n ? 'Idle panes close after ' + n + ' minutes' : 'Idle panes stay open', 'success'); } catch (err) { r.setError(why(err)); }
        });
        p.col.appendChild(part('Idle panes', card(r), 'A chat or a Claude terminal with nothing going on closes once you have been away this long too. It keeps its place, and Resume picks the conversation up. Shells are never closed. After a restart, the panes that were open come back the same way.'));
      });
    },
  });

  // ═══ Notifications ═══

  var WHEN = [['always', 'Always'], ['away', 'When away'], ['never', 'Never']];
  var EVENTS = [
    ['finished', 'Claude finishes', 'away'], ['needsInput', 'Claude needs an answer', 'away'],
    ['kanbanTask', 'A Kanban card changes column', 'never'], ['kanbanSubtask', 'A sub task is ticked', 'never'],
    ['scheduleRun', 'A schedule runs', 'away'], ['scheduledChat', 'A scheduled chat has its result', 'always'],
    ['factory', 'A factory run starts, needs you or ends', 'always'],
    ['serviceDown', 'A service stops or crashes', 'always'], ['serviceUp', 'A service starts', 'away'],
    ['forwardDown', 'A watched forward goes down', 'always'], ['forwardUp', 'A watched forward is back', 'away'],
    ['mindmapAdd', 'A mindmap node is added', 'never'], ['mindmapDelete', 'A mindmap node is deleted', 'never'],
    ['browserLaunch', 'Claude opens a browser', 'never'], ['browserStop', 'A browser of Claude’s closes', 'never'],
    ['secretRequest', 'A secret is asked for', 'always'], ['collabPermission', 'A collaborator’s Claude asks for permission', 'away'],
    ['updateAvailable', 'A new Claude Code version is out', 'away'], ['limitReset', 'A usage limit resets', 'always'],
  ];
  function botWords(t) { return !t.tokenSet ? 'Not set up' : t.restartRequired ? 'Saved, waiting for a restart' : (t.botStatus || t.status) === 'connected' ? 'Connected' + (t.botUsername ? ' as @' + t.botUsername : '') : 'Offline'; }
  add({
    id: 'notifications', group: 'Notifications', title: 'Notifications', icon: 'bell',
    render: function (p) {
      var A = p.api;
      p.load(function () { return Promise.all([A.get('/api/settings').then(A.ok), A.get('/api/notify/channels').catch(function () { return { channels: [] }; })]); }, function (got) {
        var prefs = Object.assign({}, got[0].notifyPrefs || {}), c = card();
        (got[1].channels || []).forEach(function (ch) {
          var s = toggle(!!ch.enabled, async function (on) { A.ok(await A.post('/api/notify/channels', { id: ch.id, enabled: on })); }, { off: ch.alwaysOn || !ch.available });
          c.appendChild(row({ label: ch.label, desc: ch.alwaysOn ? String(ch.describe || '').replace(/^Always on\.\s*/, '') : ch.available ? ch.describe : String(ch.unavailableReason || ch.describe || '').replace('enter it in Settings', 'enter it under Phone app'), control: ch.alwaysOn ? undefined : s, value: ch.alwaysOn ? 'Always on' : undefined }));
          if (ch.id === 'webpush') c.appendChild(row({ label: 'This browser', control: group([
            btn('Allow', async function () { await p.ctx.pushSubscribe(); p.again(); }, { sm: true }),
            ch.available ? btn('Send a test', async function () { try { A.ok(await A.post('/api/push/test')); p.ctx.toast('Test sent', 'success'); } catch (err) { p.ctx.toast('Not sent: ' + why(err), 'error'); } }, { sm: true }) : null]) }));
          if (ch.id === 'telegram' && ch.telegram) {
            var t = ch.telegram;
            c.appendChild(row({ label: 'Telegram bot', value: botWords(t), onClick: function () { p.open('signin'); } }));
            c.appendChild(row({ label: 'Telegram chat', value: t.chatId || 'Not set', onClick: function () {
              DS().form({ title: 'Telegram chat', okLabel: 'Save', fields: [{ name: 'chatId', label: 'Chat ID', value: t.chatId || '', mono: true, desc: 'Where the messages go. Send /start to the bot and it fills itself in.' }],
                onOk: async function (v) { A.ok(await A.post('/api/notify/telegram/chat', { chatId: v.chatId.trim() })); } }).then(function (v) { if (v) p.again(); });
            } }));
          }
        });
        p.col.appendChild(part('Where', c));
        var e = card();
        EVENTS.forEach(function (x) {
          if (x[0] === 'factory' && !(x[0] in prefs)) return;     // a server from before factories tells none of it
          e.appendChild(row({ label: x[1], control: pick(WHEN, prefs[x[0]] || x[2], async function (v) {
            // Only this one: the others may have been changed from another device since the page was drawn.
            var one = {}; one[x[0]] = v;
            A.ok(await A.post('/api/settings', { notifyPrefs: one }));
          }, { cls: 'st-when' }) }));
        });
        p.col.appendChild(part('When', e, 'When away: only while no Crundi window has your attention.'));
      });
    },
  });

  // ═══ Access › Sign-in ═══

  var OAUTH = {
    google: { label: 'Google', acct: 'Allowed Google email', ph: 'you@gmail.com', make: 'In the Google Cloud console, under APIs and Services, Credentials, make an OAuth client ID of the type Web application with this redirect address:', go: ['Open Google Cloud', 'https://console.cloud.google.com/apis/credentials'] },
    github: { label: 'GitHub', acct: 'Allowed GitHub username', ph: 'your-username', make: 'On GitHub, under Settings, Developer settings, OAuth Apps, make a new app with this callback address:', go: ['Open GitHub', 'https://github.com/settings/applications/new'] },
  };
  add({
    id: 'signin', group: 'Access', title: 'Sign-in', icon: 'key',
    render: function (p) {
      var A = p.api, code = h('div', 'st-stack'), tests = {};
      code.hidden = true;
      p.leave(function () { Object.keys(tests).forEach(function (k) { tests[k].stop(); }); });
      function config(body) { return A.post('/api/auth/config', body).then(A.ok); }
      function draw(cfg) {
        // Drawn whole again after each change; a new secret on view and a test being waited for stay as they are.
        Array.prototype.slice.call(p.col.children).forEach(function (n) { if (n !== code) p.col.removeChild(n); });
        if (!code.parentNode) p.col.appendChild(code);
        var c = card();
        function method(k, label, desc, can, acts, next) {
          var on = !!cfg[k], more = acts.filter(Boolean);
          var s = toggle(on, async function (want) { await config({ action: want ? 'enable' : 'disable', method: k }); cfg[k] = want; p.ctx.toast(label + ' sign-in ' + (want ? 'on' : 'off'), 'success'); }, { off: !can && !on });
          var m = more.length > 1 || (more.length && next !== more[0].label) ? tool('more', 'More for ' + label, function (e, b) { DS().menuAt(0, 0, more, { title: label, trigger: b, align: 'end' }); }) : null;
          var first = more.filter(function (a) { return a && a.label === next; })[0];
          var r = row({ label: label, desc: desc, control: group([first ? btn(first.label, function () { return first.run(); }, { sm: true }) : null, m, s], s) });
          c.appendChild(r);
          return r;
        }
        method('password', 'Password and code', cfg.passwordSet ? 'A password and the 6-digit code of your authenticator' : 'Not set up', !!cfg.passwordSet, [
          { label: cfg.passwordSet ? 'Change' : 'Set up', icon: 'key', run: password }], cfg.passwordSet ? 'Change' : 'Set up');
        var tb = cfg.telegramBot;
        if (tb) {
          method('telegram', 'Telegram', !tb.tokenSet ? 'Not set up' : tb.restartRequired ? 'Saved. Restart Crundi to start the bot, then turn it on.' : tb.status === 'connected' ? 'Bot ' + (tb.botUsername ? '@' + tb.botUsername + ' ' : '') + 'is connected, for ' + (tb.allowedUsername ? '@' + tb.allowedUsername : 'the account you set') : 'The bot is offline. Check its token, and that no other server uses it.', !!cfg.telegramAvailable, [
            tb.restartRequired ? { label: 'Restart', icon: 'rotate-ccw', run: function () { return restart(p.ctx, A); } } : null,
            { label: tb.tokenSet ? 'Edit' : 'Set up', icon: 'pencil', run: telegram },
            tb.tokenSet ? '-' : null,
            tb.tokenSet ? { label: 'Remove', icon: 'trash', danger: true, run: function () { remove('Telegram', 'Telegram sign-in and Telegram notifications both stop after the next restart.', { action: 'telegram-clear' }); } } : null,
          ], tb.restartRequired ? 'Restart' : tb.tokenSet ? '' : 'Set up');
        } else method('telegram', 'Telegram', '', !!cfg.telegramAvailable, [], '');
        if (cfg.oauth) Object.keys(OAUTH).forEach(function (k) {
          var P = OAUTH[k], o = cfg.oauth[k] || {}, t = tests[k];
          var words1 = t ? 'Waiting for the sign-in in the other window' : !o.configured ? 'Not set up' : !o.verified ? 'Saved. Test it to turn it on.' : 'For ' + (o.verifiedAs || o.allowed) + (o.idPinned ? ', held to that account even if it is renamed' : '');
          var r = method(k, P.label, words1, !!(o.configured && o.verified), t ? [{ label: 'Stop waiting', icon: 'x', run: function () { tests[k].stop(); draw(cfg); } }] : [
            o.configured ? { label: 'Test', icon: 'check', run: function () { return test(k); } } : null,
            { label: o.configured ? 'Edit' : 'Set up', icon: 'pencil', run: function () { return oauth(k, o); } },
            o.configured && (cfg.callbackUrls || {})[k] ? { label: 'Copy the redirect address', icon: 'copy', run: function () { DS().copy(cfg.callbackUrls[k]); } } : null,
            o.configured ? '-' : null,
            o.configured ? { label: 'Remove', icon: 'trash', danger: true, run: function () { remove(P.label, 'Its client ID and secret are forgotten.', { action: 'oauth-clear', provider: k }); } } : null,
          ], t ? 'Stop waiting' : !o.configured ? 'Set up' : !o.verified ? 'Test' : '');
          if (p.said && p.said[k]) r.setError(p.said[k]);
        });
        p.col.appendChild(part('', c, 'Any one of these is enough, and one always stays on.'));

        function password() {
          return DS().form({ title: cfg.passwordSet ? 'Change the password' : 'Set a password', okLabel: cfg.passwordSet ? 'Change' : 'Set', required: 'password',
            fields: [{ name: 'password', kind: 'secret', label: 'New password', autocomplete: 'new-password', desc: 'At least 12 characters. It comes with a new code for your authenticator: the old one stops working.', check: function (v) { return v.length < 12 ? 'At least 12 characters' : ''; } }],
            onOk: async function (v) { code.got = await config({ action: 'set-password', password: v.password }); },
          }).then(function (v) { if (!v) return; secret(code.got); get(); });
        }
        function telegram() {
          return DS().form({ title: 'Telegram', okLabel: 'Save', intro: 'In Telegram, message @BotFather, send /newbot, and copy the token it gives you. The same bot sends the Telegram notifications.', extra: link('Open @BotFather', 'https://t.me/BotFather'), fields: [
            { name: 'botToken', kind: 'secret', label: 'Bot token', mono: true, placeholder: tb.tokenSet ? 'Saved. Leave empty to keep it' : '123456:ABC-DEF...' },
            { name: 'allowedUsername', label: 'Your Telegram username', value: tb.allowedUsername || '', placeholder: 'your-username', required: true }],
            onOk: async function (v) { var d = await config({ action: 'telegram-save', botToken: v.botToken, allowedUsername: v.allowedUsername }); p.ctx.toast(d.restartRequired ? 'Saved. The bot starts after a restart.' : 'Saved', 'success'); },
          }).then(function (v) { if (v) get(); });
        }
        function oauth(k, o) {
          var P = OAUTH[k], url = (cfg.callbackUrls || {})[k] || '', top = h('div', 'st-stack');
          top.appendChild(h('p', 'ds-dlg__p', P.make));
          top.appendChild(card(DS().kv([{ k: 'Address', v: url || 'Unknown until this server has a public address', copy: !!url }])));
          if (/^http:\/\/localhost[:/]/.test(url)) top.appendChild(words('A local address: it works only when signing in on this computer.'));
          top.appendChild(link(P.go[0], P.go[1]));
          return DS().form({ title: P.label, okLabel: 'Save', intro: top, fields: [
            { name: 'clientId', label: 'Client ID', value: o.clientId || '', mono: true, required: true },
            { name: 'clientSecret', kind: 'secret', label: 'Client secret', mono: true, autocomplete: 'new-password', placeholder: o.secretSet ? 'Saved. Leave empty to keep it' : '' },
            { name: 'allowed', label: P.acct, value: o.allowed || '', placeholder: P.ph, required: true }],
            onOk: async function (v) { await config({ action: 'oauth-save', provider: k, clientId: v.clientId, clientSecret: v.clientSecret, allowed: v.allowed }); },
          }).then(function (v) { if (v) { p.said = {}; get(); } });
        }
      }
      function remove(label, body, what) { return DS().ask({ title: 'Remove ' + label + ' sign-in?', body: body, confirm: 'Remove', danger: true }, { icon: 'trash', onOk: async function () { await config(what); } }).then(function (yes) { if (yes) get(); }); }
      // Shown once: it stays on the page until the person has it.
      function secret(d) {
        swap(code, d.totpSecret, function () {
          var acts = h('div', 'st-acts');
          if (d.uri) { var a = h('a', 'ds-btn'); a.href = d.uri; a.appendChild(icon('external-link')); a.appendChild(h('span', '', 'Open the authenticator')); acts.appendChild(a); }
          acts.appendChild(btn('I have it', function () { swap(code, '', null); }));
          return [DS().notice({ tone: 'warn', text: 'Add this code to your authenticator app now. It is shown once, and you cannot sign in with the new password without it.' }), card(DS().kv([{ k: 'Code', v: d.totpSecret, copy: true }])), acts];
        });
        p.top();
      }
      p.dirty(function () { return !code.hidden ? 'The new code for your authenticator is not shown again.' : Object.keys(tests).length ? 'A sign-in test is still waiting. Leaving stops it.' : false; });
      async function test(k) {
        // Opened now, while the press still counts as one, then sent on once the server has the address. The PC app
        // cannot open a blank window: it opens the real one.
        var desk = p.ctx.oauth && p.ctx.oauth.desktop, win = null, label = OAUTH[k].label;
        if (!desk) { try { win = window.open('about:blank', '_blank'); } catch (e) { win = null; } }
        var d;
        try { d = A.ok(await A.post('/api/auth/oauth/start', { provider: k, purpose: 'test', origin: location.origin, desktop: !!desk })); } catch (err) { if (win) win.close(); if (!p.gone) p.ctx.toast(why(err), 'error'); return; }
        if (p.gone) { if (win) win.close(); return; }     // left while the server was asked: nobody waits for it
        if (win && !win.closed) { try { win.opener = null; win.location.href = d.url; } catch (e) { window.open(d.url, '_blank', 'noopener'); } } else window.open(d.url, '_blank', 'noopener');
        var t = tests[k] = { timer: 0, stop: function () { clearTimeout(t.timer); if (tests[k] === t) delete tests[k]; } }, until = Date.now() + 10 * 60000;
        p.said = {};
        function over(said) { t.stop(); if (p.gone) return; p.said = p.said || {}; p.said[k] = said || ''; get(); }
        async function tick() {
          if (tests[k] !== t) return;
          if (Date.now() > until) return over('The test ran out of time');
          var r = null;
          try { r = await A.post('/api/auth/oauth/poll', { pollId: d.pollId }); } catch (e) { r = null; }
          if (tests[k] !== t) return;
          if (r && r.status === 'done') { p.ctx.toast(label + ' sign-in works' + (r.account ? ' (' + r.account + ')' : ''), 'success'); return over(''); }
          if (r && r.status === 'failed') return over((r.error || 'The test did not pass') + (r.account ? ' (signed in as ' + r.account + ')' : ''));
          if (r && r.status === 'expired') return over('The test ran out of time');
          t.timer = setTimeout(tick, 1500);
        }
        t.timer = setTimeout(tick, 1500);
        get();
      }
      function get() { return p.load(function () { return A.get('/api/auth/config').then(A.ok); }, draw, 'the sign-in settings'); }
      get();
    },
  });

  // ═══ Access › Signed-in devices ═══

  /** A user agent as the device and the browser it is. */
  function agent(ua) {
    var s = String(ua || '');
    if (!s) return 'Unknown device';
    var os = /Android/i.test(s) ? 'Android' : /iPhone|iPad|iOS/i.test(s) ? 'iOS' : /Windows/i.test(s) ? 'Windows' : /Mac OS X|Macintosh/i.test(s) ? 'macOS' : /Linux/i.test(s) ? 'Linux' : '';
    // In this order: Edge and Opera have "Chrome/" in them too, and Chrome has "Safari/".
    var b = /Edg\//.test(s) ? 'Edge' : /OPR\//.test(s) ? 'Opera' : /Electron\//.test(s) ? 'PC app' : /Chrome\//.test(s) ? 'Chrome' : /Firefox\//.test(s) ? 'Firefox' : /Safari\//.test(s) ? 'Safari' : '';
    return b && os ? b + ' on ' + os : b || os || 'Unknown device';
  }
  add({
    id: 'sessions', group: 'Access', title: 'Signed-in devices', icon: 'monitor',
    render: function (p) {
      var A = p.api;
      function out() {
        return DS().ask({ title: 'Sign out here?', body: 'You need to sign in again on this device. Private forwards opened from it stop working too.', confirm: 'Sign out', danger: true }, { icon: 'log-out', onOk: async function () {
          // The server first, so its tokens end even if the reload is cut short; the page forgets them either way.
          try { await A.raw('/api/auth/logout', { method: 'POST' }); } catch (e) { /* signed out here at least */ }
          p.ctx.clearSession();
          location.reload();
        } });
      }
      function end(title, body, what) { return DS().ask({ title: title, body: body, confirm: what.others ? 'Sign them out' : 'Sign it out', danger: true }, { icon: 'log-out', onOk: async function () { A.ok(await A.post('/api/auth/sessions/revoke', what)); } }).then(function (yes) { if (yes) get(); }); }
      function get() {
        return p.load(function () { return A.get('/api/auth/sessions').then(A.ok); }, drawn, 'the signed-in devices');
      }
      function drawn(d) {
        clear(p.col);
        var list = (d.sessions || []).slice().sort(function (a, b) { return (b.current ? 1 : 0) - (a.current ? 1 : 0); }), others = list.filter(function (x) { return !x.current; }).length;
        function name(x) { return x.device && x.device.name ? x.device.name : agent(x.userAgent); }
        function said(x) { return [x.device && x.device.name ? 'Crundi app' : '', x.ip || '', 'signed in ' + at(x.createdAt), x.lastSeenAt && !x.current ? 'last used ' + at(x.lastSeenAt) : ''].filter(Boolean).join(', '); }
        var mine = list.filter(function (x) { return x.current; })[0];
        p.col.appendChild(part('This device', card(row({ label: mine ? name(mine) : agent(navigator.userAgent), desc: mine ? said(mine) : '', control: btn('Sign out', out, { icon: 'log-out' }) }))));
        if (!others) return;
        var c = card();
        list.forEach(function (x) { if (!x.current) c.appendChild(row({ label: name(x), desc: said(x), control: btn('Revoke', function () { return end('Sign out ' + name(x) + '?', 'It has to sign in again.', { id: x.id }); }, { sm: true }) })); });
        p.col.appendChild(part('Other devices', c, '', others > 1 ? btn('Sign out the others', function () { return end('Sign out the other ' + others + ' devices?', 'Each has to sign in again.', { others: true }); }, { sm: true }) : null));
      }
      get();
    },
  });

  // ═══ Access › Phone app ═══

  add({
    id: 'phone', group: 'Access', title: 'Phone app', icon: 'smartphone',
    when: function (k) { return k.role !== 'collaborator'; },
    render: function (p) {
      var A = p.api;
      p.col.appendChild(card(row({ label: 'Connect a phone', desc: 'The Crundi app scans a picture: no password is typed on the phone.', control: btn('Connect', function () { if (window.CrundiPhone) window.CrundiPhone.connect({ apiFetch: A.raw, toast: p.ctx.toast, onPaired: get }); }) })));
      var push = h('div', 'st-stack');
      p.col.appendChild(push);
      function key(s) {
        return DS().form({ title: 'Push key', okLabel: 'Save', required: 'key', fields: [{ name: 'key', kind: 'secret', mono: true, label: 'Key', placeholder: s.hasKey ? 'Paste a new key to replace it' : 'Paste the key' }],
          onOk: async function (v) { var d = A.ok(await A.post('/api/push/mobile/key', { key: v.key.trim() })); if (d.accepted) p.ctx.toast('Push key saved' + (d.label ? ' (' + d.label + ')' : ''), 'success'); else p.ctx.toast(d.error || 'Saved, but the relay did not take it', 'error'); },
        }).then(function (v) { if (v) get(); });
      }
      async function test() {
        try { var d = A.ok(await A.post('/api/push/mobile/test')); p.ctx.toast(d.sent ? 'Test sent' : d.note || 'The key is good', 'success'); } catch (err) { p.ctx.toast(why(err), 'error'); }
        get();
      }
      function relay(s) {
        return DS().form({ title: 'Relay', okLabel: 'Use this relay', intro: 'Only for your own build of the app with its own relay: the published app works with the published relay and no other. Changing it removes the key.',
          fields: [{ name: 'relayUrl', label: 'Address', mono: true, value: s.customRelay ? s.relayUrl : '', placeholder: 'https://your-relay.example', desc: s.customRelay ? 'Empty: the published relay.' : '' }],
          onOk: async function (v) { var d = A.ok(await A.post('/api/push/mobile/relay', { relayUrl: v.relayUrl.trim() })); p.ctx.toast(d.reachable === false ? d.error || 'Saved, but that relay did not answer' : 'Relay changed', d.reachable === false ? 'error' : 'success'); },
        }).then(function (v) { if (v) get(); });
      }
      async function get() {
        var s;
        try { s = A.ok(await A.get('/api/push/mobile', 'phone notifications')); } catch (err) { if (!p.gone) swap(push, 'x' + why(err), function () { return DS().notLoaded('phone notifications', err, get, { icon: 'smartphone' }); }); return; }
        if (p.gone) return;
        var n = (s.devices || []).length;
        swap(push, JSON.stringify([s.hasKey, s.keyHint, n, s.lastError, s.relayUrl, s.customRelay, s.keyHelp]), function () {
          var c = card(
            row({ label: 'Push key', desc: s.hasKey ? s.keyHint + ', ' + (n ? n + (n === 1 ? ' phone' : ' phones') + ' registered' : 'no phone registered yet') : 'Not set', control: group([
              s.hasKey ? btn('Test', test, { sm: true }) : null,
              btn(s.hasKey ? 'Change' : 'Set', function () { return key(s); }, { sm: true }),
              s.hasKey ? tool('trash', 'Remove the push key', function () { DS().ask({ title: 'Remove the push key?', body: 'Phones stop getting notifications from this server.', confirm: 'Remove', danger: true }, { icon: 'trash', onOk: async function () { A.ok(await A.del('/api/push/mobile/key')); } }).then(function (yes) { if (yes) get(); }); }) : null]) }),
            row({ label: 'Relay', value: String(s.relayUrl || '').replace(/^https?:\/\//, '') + (s.customRelay ? ', your own' : ''), onClick: function () { relay(s); } }));
          var under = [part('Notifications on the phone', c, s.hasKey ? '' : 'They reach the app through a relay, which needs a key for this server. ' + String(s.keyHelp || '').replace(', then enter it in Settings', ''))];
          if (!s.hasKey && s.contact && s.contact.url) under.push(link(s.contact.telegram ? 'Message @' + s.contact.telegram : 'Ask for a key', s.contact.url));
          if (s.lastError) under.unshift(DS().notice({ tone: 'warn', text: s.lastError }));
          return under;
        });
      }
      get();
    },
  });

  // ═══ This device ═══

  add({
    id: 'device', group: 'This device', title: function (k) { return k.desktop ? 'This PC' : 'This browser'; }, icon: function (k) { return k.desktop ? 'monitor' : 'globe'; },
    sub: function (k) { var u = k.app; return u && u.available ? (u.version || 'An update') + ' of the app is available' : ''; },
    render: function (p) {
      var K = p.ctx.newlineKey, U = p.ctx.updates, api1 = U && U.api, mac = /Mac/.test(navigator.platform || '');
      if (api1) {
        var news = h('div', 'st-stack'), st = row({ label: 'Crundi app', desc: '', clip: true, control: btn('Check', function () { return api1.checkForUpdates ? api1.checkForUpdates().then(U.put) : null; }) }), a = card(st);
        news.hidden = true;
        var chan = api1.setUpdateChannel ? channelRow('the PC app', 'production', async function (want) { U.put(await api1.setUpdateChannel(want)); }) : null;
        if (chan) a.appendChild(chan);
        var auto = toggle(true, async function (on) { if (api1.setAutoUpdate) U.put(await api1.setAutoUpdate(on)); }), launch = toggle(false, async function (on) { if (api1.setStartup) U.put(await api1.setStartup(on)); });
        a.appendChild(row({ label: 'Look for updates by itself', desc: 'When it starts and once a day. It always asks before it installs.', control: auto }));
        a.appendChild(row({ label: 'Start with ' + (/Win/.test(navigator.platform || '') ? 'Windows' : mac ? 'the Mac' : 'Linux'), desc: 'Quietly, in the tray.', control: launch }));
        p.col.appendChild(news);
        p.col.appendChild(part('App', a));
        var paint = function (u) {
          p.know.app = u;
          put(st.querySelector('.ds-set__l'), 'Crundi app' + (u.current ? ' ' + u.current : ''));
          st.setDesc(u.downloading ? 'Downloading, ' + (u.percent || 0) + '%' : u.available ? (u.channel === 'dev' && u.latestKind !== 'production' ? 'Dev build ' : '') + u.version + (u.downloaded ? ' is ready to install' : ' is available') : 'Up to date');
          st.setOff(!!u.downloading);
          auto.set(!!u.enabled); launch.set(!!u.launch);
          if (chan) chan.seg.set(u.channel || 'production');
          swap(news, u.available && !u.downloading ? u.version + !!u.downloaded : '', function () {
            return u.available && !u.downloading ? DS().notice({ tone: 'info', icon: 'download', text: 'Crundi app ' + u.version + (u.downloaded ? ' is ready' : ' is available'), action: { label: u.downloaded ? 'Restart and install' : 'Download and install', onClick: function () { return api1.installUpdate ? api1.installUpdate() : null; } } }) : null;
          });
          p.news();
        };
        paint(U.get());
        p.leave(U.on(paint));
      }
      if (p.ctx.worker && p.know.role !== 'collaborator') worker(p);
      var keys = seg([['shift', 'Shift + Enter'], ['ctrl', (mac ? 'Control' : 'Ctrl') + ' + Enter']], K.get(), function (v) { K.set(v); }, 'New line key');
      p.col.appendChild(part(api1 || p.ctx.worker ? 'Terminals' : '', card(row({ label: 'New line key', desc: 'Starts a new line in a terminal. The other key sends.', control: keys }))));
    },
  });

  // This PC as a worker (the PC app only: it runs the worker program itself).
  var WORKER = { off: 'Off', starting: 'Starting', connecting: 'Connecting', online: 'Online', offline: 'Offline, trying again', paused: 'Paused', restarting: 'Restarting', refused: 'Removed by the server', replaced: 'Replaced by another copy', missing: 'Not in this build', error: 'Could not start', conflict: 'Another worker on this PC is connected' };
  function worker(p) {
    var W = p.ctx.worker, A = p.api, now = null;
    var sw = toggle(false, async function (on) {
      if (!on) { await W.disable(); get(); return; }
      var s = await W.status();
      if (s.configured && s.server === location.origin) { await W.start(); get(); return; }
      var d = A.ok(await A.post('/api/workers', { action: 'join-self', name: s.name, deviceId: s.deviceId, kind: 'electron', version: s.version, os: s.os }, 'workers yet'));
      var e = await W.enable({ server: location.origin, key: d.key, id: d.id, workDir: (now && now.workDir) || '' });
      if (!e.ok) throw new Error(e.error || 'Could not start');
      p.ctx.toast('This PC is a worker now', 'success');
      get();
    });
    var r = row({ label: 'Use this PC as a worker', desc: '', clip: true, control: sw });
    var dir = row({ label: 'Work folder', desc: 'Where projects are cloned or copied for the work.', value: '', onClick: function () {
      DS().form({ title: 'Work folder', okLabel: 'Save', required: 'dir', fields: [{ name: 'dir', label: 'Folder on this PC', mono: true, value: (now && now.workDir) || '' }], onOk: async function (v) { if (W.setDir) A.ok(await W.setDir(v.dir.trim())); } }).then(function (v) { if (v) get(); });
    } });
    function paint(s) {
      if (!s || p.gone) return;
      now = s;
      sw.set(!!s.enabled);
      sw.disabled = !s.available && !s.enabled;
      r.setDesc(!s.available ? 'This build of the app has no worker program in it yet' : (s.state === 'off' && s.enabled ? 'Starting' : WORKER[s.state] || s.state || '') + (s.detail ? ': ' + s.detail : '') + (s.job ? ', running ' + s.job.command : ''));
      dir.setValue(s.workDir || '');
    }
    function get() { return Promise.resolve(W.status()).then(paint).catch(function () { /* an older app */ }); }
    if (W.onStatus) { var stop = W.onStatus(paint); if (typeof stop === 'function') p.leave(stop); }
    p.col.appendChild(part('Worker', card(r, dir), 'This server then uses this PC for heavy work: builds, renders and whole chats. It shows in Workers, with a terminal on it for you.'));
    get();
  }

  add({ id: 'whatsnew', group: '', title: 'What’s new', icon: 'star', act: function (ctx) { ctx.whatsNew(); } });

  window.CrundiSettings = { mount: mount, add: add, kit: KIT, pages: function () { return PAGES.slice(); }, agent: agent, at: at, restart: restart };
})();
