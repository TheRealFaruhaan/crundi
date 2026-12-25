/**
 * crundi-docker.js — the Docker tab, on the design system (docs/design-system.md, Patterns, Docker;
 * docs/build/redesign-7c.md, 3.7). Styles: src/design-system/docker.css (dk-).
 *
 * The bar: a segment Containers, Stacks, Images, Volumes, Networks, Forwards, System (a select under 700 of the tab's
 * own width), the filter, the view's one primary and "…" (Refresh, the clean-ups). On the phone the bar names the tab.
 * Containers (with a page each: Overview, Logs, Stats, Shell, Inspect), Compose stacks (a tree: a stack folds its
 * containers), images, volumes, networks, Crundi's forwards matched to containers by port, and the engine itself.
 * Pull and compose jobs write into a drawer at the foot that can be put away while they run.
 *
 * The machine-wide view of Docker, owner-only; the server side is src/docker.js and the /api/docker/* routes.
 * Plain script outside webapp-html.js, which is one template literal.
 *
 * Nothing is drawn while idle: a poll (only while the tab is shown, and only for a list that changes by itself) writes
 * only what differs from what is on the page; a same answer touches nothing. Stats are read only while Stats is on
 * screen. Each row is built again only when what it shows changed, so folds, the scroll, the focus and typed words stay.
 *
 *   window.CrundiDocker.mount(el, opts) -> view { show(), hide(), refresh() -> Promise, back() -> bool, onMessage(msg), onReconnect() }
 *   window.CrundiDocker.handleMessage(msg)        docker-* socket messages
 *   window.CrundiDocker.onReconnect()             after the socket comes back
 *
 * opts: apiFetch(path, init), toast(msg, kind), send(obj) -> bool (the host's socket), icon(name) -> svg (when the
 * design system's set has no such icon), Terminal, FitAddon, termTheme, termFont, poll (false: no timed reads; the
 * screen tests read by hand).
 */
(function () {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';

  // ─── Small helpers ───

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function mk(tag, cls, parent) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (parent) parent.appendChild(n);
    return n;
  }
  /** Text, written only when it differs. */
  function txt(n, s) { s = String(s == null ? '' : s); if (n.__t !== s) { n.__t = s; n.textContent = s; } }
  function attr(n, k, v) {
    if (v === null || v === undefined || v === false) { if (n.hasAttribute(k)) n.removeAttribute(k); return; }
    v = String(v);
    if (n.getAttribute(k) !== v) n.setAttribute(k, v);
  }
  function hide(n, on) { if (n.hidden !== !!on) n.hidden = !!on; }
  function cls(n, c, on) { if (n.classList.contains(c) !== !!on) n.classList.toggle(c, !!on); }
  /** A slot's content, made again only when its signature changed. */
  function swap(slot, sig, make) {
    if (slot.__sig === sig) return false;
    slot.__sig = sig;
    while (slot.firstChild) slot.removeChild(slot.firstChild);
    var e = make && make();
    if (e) [].concat(e).forEach(function (x) { if (x) slot.appendChild(x); });
    return true;
  }
  /**
   * A list of keyed children: a child is made again only when its signature changed, and moved only when the order did.
   * items: [{ key, sig, make() -> Element }].
   */
  function keyed(host, items) {
    var k = host.__dk || (host.__dk = { els: {}, sig: {}, order: [] });
    var seen = {}, order = [];
    items.forEach(function (it) {
      var key = String(it.key);
      seen[key] = true;
      order.push(key);
      if (k.sig[key] === it.sig && k.els[key]) return;
      var fresh = it.make(), old = k.els[key];
      if (old && old.parentNode === host) {
        var focusAt = old.contains(document.activeElement) ? (document.activeElement.getAttribute('data-k') || '') : null;
        host.replaceChild(fresh, old);
        if (focusAt !== null) { var f = focusAt ? fresh.querySelector('[data-k="' + focusAt + '"]') : null; (f || fresh.querySelector('button, a, [tabindex]') || fresh).focus({ preventScroll: true }); }
      }
      k.els[key] = fresh;
      k.sig[key] = it.sig;
    });
    Object.keys(k.els).forEach(function (key) {
      if (seen[key]) return;
      if (k.els[key].parentNode === host) host.removeChild(k.els[key]);
      delete k.els[key]; delete k.sig[key];
    });
    var same = order.length === k.order.length && order.every(function (key, i) { return k.order[i] === key && k.els[key].parentNode === host; })
      && host.childNodes.length === order.length;
    if (!same) {
      // Only what is out of place moves.
      var at = host.firstChild;
      order.forEach(function (key) {
        var n = k.els[key];
        if (n === at) { at = at.nextSibling; return; }
        host.insertBefore(n, at);
      });
      while (at) { var nx = at.nextSibling; host.removeChild(at); at = nx; }
    }
    k.order = order;
  }

  function bytes(n) {
    if (n == null || !isFinite(n)) return '—';
    if (n < 1024) return Math.round(n) + ' B';
    var u = ['KB', 'MB', 'GB', 'TB'], v = n / 1024, i = 0;
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    return (v >= 100 ? Math.round(v) : (Math.round(v * 10) / 10).toFixed(1).replace(/\.0$/, '')) + ' ' + u[i];
  }
  function pct(n) {
    if (n == null || !isFinite(n)) return '—';
    return (n >= 100 ? Math.round(n) : n.toFixed(1)) + '%';
  }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }
  /** "12 min ago", "5 h ago", "3 days ago" (Android's words) from a unix-seconds number or an ISO string. */
  function ago(t) {
    var ms = typeof t === 'number' ? t * 1000 : Date.parse(t);
    if (!ms || ms < 0 || isNaN(ms)) return '';
    var s = Math.max(0, Math.floor((Date.now() - ms) / 1000));
    if (s < 60) return 'just now';
    var m = Math.floor(s / 60); if (m < 60) return m + ' min ago';
    var h = Math.floor(m / 60); if (h < 48) return h + ' h ago';
    var d = Math.floor(h / 24); if (d < 60) return d + ' days ago';
    var mo = Math.floor(d / 30); if (mo < 24) return mo + ' months ago';
    return Math.floor(d / 365) + ' years ago';
  }
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  /** "24 Oct, 14:05 (3 days ago)", the year only when it is not this one ("24 Oct 2025, 14:05"), as every date in Crundi. */
  function when(iso) {
    var ms = Date.parse(iso);
    if (!ms || ms < 86400000) return '';
    var d = new Date(ms), two = function (x) { return (x < 10 ? '0' : '') + x; }, yr = d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : '';
    return d.getDate() + ' ' + MONTHS[d.getMonth()] + yr + ', ' + two(d.getHours()) + ':' + two(d.getMinutes()) + ' (' + ago(iso) + ')';
  }
  function stateKey(c) {
    if (c.health === 'unhealthy' && c.state === 'running') return 'unhealthy';
    return c.state || 'exited';
  }
  /** The dot of a container's state: it never stands alone, the status is always in words beside it. */
  function dotOf(c) {
    var k = stateKey(c);
    return k === 'running' ? 'ok' : k === 'paused' || k === 'restarting' || k === 'unhealthy' ? 'warn' : k === 'dead' ? 'bad' : 'idle';
  }
  function portText(p) {
    if (!p.public) return p.private + '/' + p.type;
    var ip = p.ip && p.ip !== '0.0.0.0' && p.ip !== '::' ? p.ip + ':' : '';
    return ip + p.public + '→' + p.private + (p.type !== 'tcp' ? '/' + p.type : '');
  }
  function matches(filter, parts) {
    if (!filter) return true;
    var hay = parts.join(' ').toLowerCase();
    return filter.toLowerCase().split(/\s+/).every(function (w) { return !w || hay.indexOf(w) >= 0; });
  }
  function slug(text) {
    return String(text || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32).replace(/-+$/, '') || 'app';
  }

  // ANSI SGR colours (the common ones) to spans of the palette's tones; everything else is dropped.
  var ESC = String.fromCharCode(27);
  var ANSI_RE = new RegExp(ESC + '\\[([0-9;?]*)([A-Za-z])', 'g');
  function ansiHtml(text, highlight) {
    var out = '', open = 0, last = 0, m, cl = [];
    ANSI_RE.lastIndex = 0;
    function piece(s) {
      if (!highlight) return esc(s);
      var lower = s.toLowerCase(), hl = highlight.toLowerCase(), at = 0, built = '', idx;
      while ((idx = lower.indexOf(hl, at)) >= 0) {
        built += esc(s.slice(at, idx)) + '<mark class="dk-mark">' + esc(s.slice(idx, idx + hl.length)) + '</mark>';
        at = idx + hl.length;
      }
      return built + esc(s.slice(at));
    }
    var colour = function (x) { return !/^dk-a-\d/.test(x); };
    while ((m = ANSI_RE.exec(text))) {
      out += piece(text.slice(last, m.index));
      last = ANSI_RE.lastIndex;
      if (m[2] !== 'm') continue;
      var codes = (m[1] || '0').split(';');
      for (var i = 0; i < codes.length; i++) {
        var c = parseInt(codes[i] || '0', 10);
        if (c === 0) cl = [];
        else if (c === 1) cl.push('dk-a-b');
        else if (c === 2) cl.push('dk-a-d');
        else if (c === 39) cl = cl.filter(colour);
        else if (c >= 30 && c <= 37) { cl = cl.filter(colour); cl.push('dk-a-' + c); }
        else if (c >= 90 && c <= 97) { cl = cl.filter(colour); cl.push('dk-a-' + (c - 60)); }
      }
      while (open) { out += '</span>'; open--; }
      if (cl.length) { out += '<span class="' + cl.join(' ') + '">'; open++; }
    }
    out += piece(text.slice(last));
    while (open) { out += '</span>'; open--; }
    return out;
  }
  function stripAnsi(s) { ANSI_RE.lastIndex = 0; return String(s).replace(ANSI_RE, ''); }

  /** A sparkline's path over a 300 by 60 box: the newest value at the right edge. */
  var SW = 300, SH = 60, SN = 90;
  function sparkPath(values, max) {
    var vals = values.slice(-SN);
    if (vals.length < 2) return '';
    if (!max) max = 1;
    var step = SW / (SN - 1), x0 = SW - (vals.length - 1) * step;
    return 'M' + vals.map(function (v, i) {
      var y = SH - 2 - (Math.min(max, v || 0) / max) * (SH - 6);
      return (x0 + i * step).toFixed(1) + ',' + y.toFixed(1);
    }).join(' L');
  }

  // ─── The views ───

  var VIEWS = [
    { key: 'containers', label: 'Containers', path: '/api/docker/containers?stats=1', field: 'containers', what: 'the list of containers' },
    { key: 'stacks', label: 'Stacks', path: '/api/docker/stacks', field: 'stacks', what: 'Compose stacks' },
    { key: 'images', label: 'Images', path: '/api/docker/images', field: 'images', what: 'images' },
    { key: 'volumes', label: 'Volumes', path: '/api/docker/volumes', field: 'volumes', what: 'volumes' },
    { key: 'networks', label: 'Networks', path: '/api/docker/networks', field: 'networks', what: 'networks' },
    { key: 'forwards', label: 'Forwards', path: '/api/docker/forwards', field: 'forwards', what: 'forwards in the Docker tab' },
    { key: 'system', label: 'System', path: '/api/docker/system', field: 'engine', what: 'the engine’s details' },
  ];
  var VIEW = {}; VIEWS.forEach(function (v) { VIEW[v.key] = v; });
  // How often a list that changes by itself is read again while it is shown; the others only when asked.
  var POLL = { containers: 3000, stacks: 5000, forwards: 10000, detail: 4000, stats: 2000 };
  var TABS = [['overview', 'Overview'], ['logs', 'Logs'], ['stats', 'Stats'], ['shell', 'Shell'], ['inspect', 'Inspect']];
  var MAX_LINES = 5000;

  var PRUNES = {
    containers: { label: 'Remove stopped containers…', title: 'Remove every stopped container?', body: 'Their writable layers go; running ones are kept. A stopped container may be one someone means to start again.', confirm: 'Remove' },
    images: { label: 'Clean untagged images…', title: 'Remove untagged images?', body: 'Images with no tag (left behind by builds and pulls) are removed.', confirm: 'Remove' },
    'images-all': { label: 'Clean unused images…', title: 'Remove every unused image?', body: 'Every image no container uses is removed, tagged or not. It is pulled or built again when it is next needed.', confirm: 'Remove' },
    volumes: { label: 'Clean unused volumes…', title: 'Delete every unused volume and its data?', body: 'Data in volumes no container uses is deleted for good, named volumes too.', confirm: 'Delete' },
    networks: { label: 'Clean unused networks…', title: 'Remove unused networks?', body: 'Networks no container is on are removed. Docker’s own stay.', confirm: 'Remove' },
    build: { label: 'Clear the build cache…', title: 'Clear the whole build cache?', body: 'It is made again by the next build, which is slower for it.', confirm: 'Clear' },
  };

  // The forwards' groups, by what is behind each: one list for Docker, Info and Android (crundi-forward-form.js).
  function fwdGroups() { return (window.CrundiForwardForm && window.CrundiForwardForm.GROUPS) || []; }

  var active = null;   // the one mounted view, for socket messages
  var refSeq = 0;

  function mount(el, opts) {
    opts = opts || {};
    var D = window.CrundiDS;
    var send = opts.send || function () { return false; };
    var pollOn = opts.poll !== false && opts.poll !== 0;
    function toast(msg, kind) {
      if (opts.toast) opts.toast(msg, kind);
      else if (window.CrundiToast) window.CrundiToast.show(msg, kind);
    }
    function ic(name) { return (D && D.ic && D.ic(name)) || (opts.icon ? opts.icon(name) : ''); }
    function ib(name, label, onClick, extra, parent) {
      var b = mk('button', 'ds-ib' + (extra ? ' ' + extra : ''), parent);
      b.type = 'button';
      b.setAttribute('title', label);
      b.setAttribute('aria-label', label);
      b.innerHTML = ic(name);
      if (onClick) b.addEventListener('click', onClick);
      return b;
    }
    function btn(label, icon, onClick, extra, parent) {
      var b = mk('button', 'ds-btn ds-btn--sm' + (extra ? ' ' + extra : ''), parent);
      b.type = 'button';
      b.innerHTML = (icon ? ic(icon) : '') + '<span class="ds-spin" aria-hidden="true"></span>';
      mk('span', '', b).textContent = label;
      if (onClick) b.addEventListener('click', function (e) {
        if (b.getAttribute('aria-busy') === 'true') return;
        var p = onClick(e);
        if (p && typeof p.then === 'function') { b.setAttribute('aria-busy', 'true'); var done = function () { b.removeAttribute('aria-busy'); }; p.then(done, done); }
      });
      return b;
    }
    function wide() { return (root.clientWidth || window.innerWidth) >= 760; }

    var st = {
      visible: false, status: null, gated: false,
      view: 'containers', filter: {}, scroll: {},
      data: {}, sig: {}, err: {}, unsup: {}, loaded: {},
      disk: null, diskErr: '', diskUnsup: false,
      fwd: { list: null, byPort: {}, at: 0, options: null, sig: '' },
      projects: null,
      detail: null, job: null, timer: 0, folds: {},
    };

    // ── The frame ──
    el.innerHTML = '';
    var root = mk('div', 'ds ds-view dk-tab', el);
    var R = {};
    R.bar = mk('div', 'ds-bar dk-bar', root);
    mk('span', 'ds-bar__t', R.bar).textContent = 'Docker';
    R.seg = mk('div', 'ds-seg dk-seg', R.bar);
    R.seg.setAttribute('role', 'radiogroup');
    R.seg.setAttribute('aria-label', 'Docker');
    if (D.roving) D.roving(R.seg); else R.seg.setAttribute('data-ds-roving', '');
    R.segItems = {};
    VIEWS.forEach(function (v) {
      var b = mk('button', 'ds-seg__item', R.seg);
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('data-v', v.key);
      b.setAttribute('aria-checked', v.key === st.view ? 'true' : 'false');
      mk('span', '', b).textContent = v.label;
      var n = mk('span', 'ds-seg__n', b);
      n.hidden = true;
      b.addEventListener('click', function () { setView(v.key); });
      R.segItems[v.key] = { b: b, n: n };
    });
    R.sel = D.select({ options: VIEWS.map(function (v) { return [v.key, v.label]; }), value: st.view, label: 'View', size: 28, cls: 'dk-sel' });
    R.bar.appendChild(R.sel);
    R.sel.addEventListener('change', function () { setView(R.sel.value); });
    mk('span', 'ds-bar__sp', R.bar);
    R.meta = mk('span', 'ds-bar__meta dk-meta', R.bar);
    R.meta.hidden = true;
    R.search = D.search({ placeholder: 'Filter', onInput: function (v) { st.filter[st.view] = v; draw(st.view); } });
    R.bar.appendChild(R.search);
    R.refresh = ib('refresh', 'Refresh', function () { manualRefresh(); }, '', R.bar);
    R.primary = mk('span', 'dk-primary', R.bar);
    R.more = ib('more', 'More', function () { barMenu(); }, '', R.bar);
    R.more.setAttribute('aria-haspopup', 'menu');

    R.page = mk('div', 'ds-page dk-page', root);
    R.col = mk('div', 'ds-page__col dk-col', R.page);
    R.gate = mk('div', 'dk-gate', R.col);
    R.notice = mk('div', 'dk-notice', R.col);
    R.sec = {};
    VIEWS.forEach(function (v) {
      var s = mk('section', 'dk-v', R.col);
      s.setAttribute('data-v', v.key);
      s.hidden = v.key !== st.view;
      var o = { el: s, sum: mk('p', 'dk-sum', s), body: mk('div', 'dk-list', s), slot: mk('div', 'dk-slot', s) };
      o.sum.hidden = true;
      R.sec[v.key] = o;
    });

    // The container's page.
    R.detail = mk('div', 'dk-detail', root);
    R.detail.hidden = true;
    R.dbar = mk('div', 'ds-bar dk-dbar', R.detail);
    R.back = ib('arrow-left', 'Back', function () { back(); }, 'ds-bar__back dk-back', R.dbar);
    R.crumbs = mk('span', 'dk-crumbs', R.dbar);
    R.dstate = mk('span', 'dk-dstate', R.dbar);
    mk('span', 'ds-bar__sp', R.dbar);
    R.dacts = mk('span', 'dk-dacts', R.dbar);
    R.dmore = ib('more', 'More', function () { detailMenu(R.dmore); }, '', R.dbar);
    R.dmore.setAttribute('aria-haspopup', 'menu');
    R.dtabs = mk('div', 'dk-dtabs', R.detail);
    R.dseg = mk('div', 'ds-seg dk-dseg', R.dtabs);
    R.dseg.setAttribute('role', 'radiogroup');
    R.dseg.setAttribute('aria-label', 'Container');
    if (D.roving) D.roving(R.dseg);
    R.dsegItems = {};
    R.pane = {};
    TABS.forEach(function (t) {
      var b = mk('button', 'ds-seg__item', R.dseg);
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('data-t', t[0]);
      b.setAttribute('aria-checked', 'false');
      b.textContent = t[1];
      b.addEventListener('click', function () { selectTab(t[0]); });
      R.dsegItems[t[0]] = b;
    });
    // Overview and Stats are pages; Logs, Shell and Inspect fill the space under the segment.
    R.pane.overview = mk('div', 'ds-page dk-pane dk-pane--page', R.detail);
    R.ov = mk('div', 'ds-page__col', R.pane.overview);
    R.ovMain = mk('div', 'dk-ov', R.ov);
    R.pane.logs = mk('div', 'dk-pane dk-pane--fill', R.detail);
    R.logbar = mk('div', 'dk-logbar', R.pane.logs);
    R.logFilter = D.field({ placeholder: 'Filter lines', label: 'Filter lines', icon: 'filter' });
    R.logFilter.classList.add('dk-logfilter');
    R.logbar.appendChild(R.logFilter);
    R.follow = ib('arrow-down', 'Follow the end', function () { toggle(R.follow); if (pressed(R.follow)) logEnd(); }, '', R.logbar);
    R.times = ib('clock', 'Times', function () { toggle(R.times); cls(R.logBox, 'dk-log--ts', pressed(R.times)); }, '', R.logbar);
    R.wrap = ib('corner-down-left', 'Wrap long lines', function () { toggle(R.wrap); cls(R.logBox, 'dk-log--nowrap', !pressed(R.wrap)); }, '', R.logbar);
    attr(R.follow, 'aria-pressed', 'true'); attr(R.times, 'aria-pressed', 'false'); attr(R.wrap, 'aria-pressed', 'true');
    mk('span', 'ds-bar__sp', R.logbar);
    ib('copy', 'Copy the log', function () { copyLog(); }, '', R.logbar);
    ib('x', 'Clear', function () { if (st.detail) { st.detail.lines = []; R.logT.textContent = ''; } }, '', R.logbar);
    R.logBox = D.pre({ fill: true, copy: false, label: 'Log' });
    R.logBox.classList.add('dk-log');
    R.pane.logs.appendChild(R.logBox);
    R.logT = R.logBox.querySelector('.ds-pre__t');
    R.pane.stats = mk('div', 'ds-page dk-pane dk-pane--page', R.detail);
    R.statsCol = mk('div', 'ds-page__col', R.pane.stats);
    R.statsBody = mk('div', 'dk-statsbody', R.statsCol);
    R.pane.shell = mk('div', 'dk-pane dk-pane--fill', R.detail);
    R.shellbar = mk('div', 'dk-shellbar', R.pane.shell);
    R.term = mk('div', 'dk-term', R.pane.shell);
    R.pane.inspect = mk('div', 'dk-pane dk-pane--fill dk-pane--pad', R.detail);
    R.inspect = D.pre({ fill: true, label: 'Inspect' });
    R.pane.inspect.appendChild(R.inspect);
    Object.keys(R.pane).forEach(function (k) { R.pane[k].hidden = true; });

    // The job drawer.
    R.job = mk('div', 'dk-job', root);
    R.job.hidden = true;
    R.job.setAttribute('role', 'region');
    R.job.setAttribute('aria-label', 'Job output');
    R.jobHead = mk('div', 'dk-job__h', R.job);
    R.jobHead.innerHTML = ic('terminal');
    R.jobTitle = mk('span', 'dk-job__t', R.jobHead);
    R.jobState = mk('span', 'dk-job__s', R.jobHead);
    R.jobSpin = mk('span', 'ds-spin dk-job__spin', R.jobState);
    R.jobSpin.setAttribute('aria-hidden', 'true');
    R.jobDot = mk('span', 'ds-dot', R.jobState);
    R.jobWord = mk('span', '', R.jobState);
    R.jobFold = ib('chevron-down', 'Hide the output (the job keeps running)', function () { st.job.folded = !st.job.folded; drawJob(); }, '', R.jobHead);
    R.jobClose = ib('x', 'Close', function () { st.job = null; drawJob(); }, '', R.jobHead);
    R.jobPre = D.pre({ label: 'Job output' });
    R.job.appendChild(R.jobPre);

    function pressed(b) { return b.getAttribute('aria-pressed') === 'true'; }
    function toggle(b) { attr(b, 'aria-pressed', pressed(b) ? 'false' : 'true'); }

    // ── Talking to the server ──
    async function getJson(path, init) {
      var res;
      try { res = await opts.apiFetch(path, init); } catch (e) { return { ok: false, error: (e && e.message) || 'No connection to the server' }; }
      var d = null;
      try { d = await res.json(); } catch (e) { d = null; }
      if (!d || typeof d !== 'object') d = { ok: !!res.ok, error: res.ok ? '' : 'Bad reply from the server' };
      if (res.status === 404 && (!d.error || d.error === 'Not found')) d.unsupported = true;
      if (!res.ok && d.ok === undefined) d.ok = false;
      return d;
    }
    function post(path, payload, method) {
      return getJson(path, { method: method || 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload || {}) });
    }
    function ask(preview, onOk) { return D.ask(preview, { onOk: onOk }); }
    /** A server's refusal as what onOk gives back: the dialog says it and stays open. */
    function refused(d, fallback) { return { ok: false, error: d.unsupported ? 'This server does not support that.' : (d.error || fallback) }; }

    // ── The status gate ──
    async function checkStatus() {
      var s = await getJson('/api/docker/status');
      st.status = s;
      var g = null;
      if (s.unsupported) g = { sig: 'unsup', make: function () { return D.empty({ icon: 'docker', title: 'This server does not support the Docker tab', body: 'Update the server to use it.' }); } };
      else if (s.ok === false && s.installed === undefined) g = { sig: 'fail:' + s.error, make: function () { return D.failed(s.error || 'Could not ask the server about Docker', function () { return view.show(); }); } };
      else if (!s.installed) g = { sig: 'none', make: function () { return D.empty({ icon: 'docker', title: 'Docker is not installed', body: 'Install Docker Engine on this machine and this tab will manage it.' }); } };
      else if (!s.reachable) g = { sig: 'unreach:' + s.error, make: function () { return D.empty({ icon: 'docker', title: 'Docker is installed, but Crundi cannot reach it', body: s.error || '', actions: [{ label: 'Try again', icon: 'refresh', onClick: function () { return getJson('/api/docker/status?force=1').then(function () { return view.show(); }); } }] }); } };
      st.gated = !!g;
      swap(R.gate, g ? g.sig : '', g ? g.make : null);
      hide(R.gate, !g);
      cls(root, 'dk-tab--gated', !!g);
      VIEWS.forEach(function (v) { hide(R.sec[v.key].el, !!g || v.key !== st.view); });
      hide(R.notice, !!g);
      drawBar();
      return !g;
    }

    // ── Loading ──
    var inflight = {};
    function loadView(v) {
      if (inflight[v]) return inflight[v];
      var spec = VIEW[v];
      inflight[v] = getJson(spec.path).then(function (d) {
        if (d.unsupported) { st.unsup[v] = true; st.err[v] = ''; }
        else if (!d.ok) { st.unsup[v] = false; st.err[v] = d.error || 'Docker did not answer'; }
        else {
          st.unsup[v] = false; st.err[v] = '';
          var payload = d[spec.field] || (v === 'system' ? null : []);
          var sig = JSON.stringify(payload);
          if (sig !== st.sig[v]) {
            st.sig[v] = sig;
            st.data[v] = payload;
            if (v === 'forwards') takeForwards(payload);
          }
        }
        st.loaded[v] = true;
      }).then(function () { inflight[v] = null; }, function () { inflight[v] = null; });
      return inflight[v];
    }
    /** What a poll or an event does: the shown list (or the open container) read again, and only what differs written. */
    async function refresh() {
      if (!st.visible || st.gated) return;
      if (st.detail) { await refreshDetail(); return; }
      var v = st.view;
      var waits = [loadView(v)];
      if (v === 'containers') waits.push(loadForwards(false));
      if (v === 'system' && !st.disk && !st.diskErr && !st.diskUnsup) loadDisk();
      await Promise.all(waits);
      if (st.view !== v || st.detail) return;
      drawBar();
      draw(v);
    }
    function manualRefresh() {
      if (st.view === 'system') { st.disk = null; st.diskErr = ''; loadDisk(); }
      st.fwd.at = 0;
      return refresh().then(function () { schedule(); });
    }
    function schedule() {
      clearTimeout(st.timer); st.timer = 0;
      if (!st.visible || !pollOn || st.gated) return;
      var every = st.detail ? POLL.detail : POLL[st.view];
      if (!every) return;
      st.timer = setTimeout(function () {
        st.timer = 0;
        if (document.hidden) { schedule(); return; }
        refresh().then(schedule, schedule);
      }, every);
    }

    // Crundi's forwards, matched to containers by port (shown on their rows and their ports).
    function takeForwards(list) {
      st.fwd.list = list || [];
      var by = {};
      st.fwd.list.forEach(function (fw) { (by[fw.port] = by[fw.port] || []).push(fw); });
      st.fwd.byPort = by;
    }
    async function loadForwards(force) {
      if (!force && st.fwd.at && Date.now() - st.fwd.at < 15000) return;
      st.fwd.at = Date.now();
      var d = await getJson('/api/docker/forwards');
      if (!d.ok) return;
      var sig = JSON.stringify(d.forwards || []);
      if (sig === st.sig.forwards) return;
      st.sig.forwards = sig;
      st.data.forwards = d.forwards || [];
      takeForwards(st.data.forwards);
      if (st.detail) drawPorts();
    }
    function fwdsOf(c) {
      var out = [];
      (c.ports || []).forEach(function (p) { if (p.public) (st.fwd.byPort[p.public] || []).forEach(function (fw) { if (out.indexOf(fw) < 0) out.push(fw); }); });
      return out;
    }

    // ── The bar ──
    function counts() {
      var d = st.data, c = d.containers;
      var stacks = d.stacks ? d.stacks.length : null;
      if (stacks === null && c) { var seen = {}; c.forEach(function (x) { if (x.project) seen[x.project] = 1; }); stacks = Object.keys(seen).length; }
      return {
        containers: c ? c.length : null, stacks: stacks, images: d.images ? d.images.length : null,
        volumes: d.volumes ? d.volumes.length : null, networks: d.networks ? d.networks.length : null,
        forwards: st.fwd.list ? st.fwd.list.length : null, system: null,
      };
    }
    function drawBar() {
      var gated = st.gated, n = counts(), v = st.view;
      hide(R.seg, gated); hide(R.sel, gated); hide(R.more, gated);
      VIEWS.forEach(function (x) {
        var it = R.segItems[x.key];
        attr(it.b, 'aria-checked', x.key === v ? 'true' : 'false');
        attr(it.b, 'tabindex', x.key === v ? '0' : '-1');
        hide(it.n, n[x.key] === null);
        txt(it.n, n[x.key] === null ? '' : n[x.key]);
      });
      var opts2 = VIEWS.map(function (x) { return [x.key, x.label + (n[x.key] === null ? '' : ' · ' + n[x.key])]; });
      var osig = JSON.stringify(opts2);
      if (R.sel.__osig !== osig) { R.sel.__osig = osig; R.sel.setOptions(opts2, v); } else if (R.sel.value !== v) R.sel.value = v;
      hide(R.search, gated || v === 'system');
      hide(R.refresh, gated || v !== 'system');
      var s = st.status;
      var eng = s && s.reachable && s.version ? 'Engine ' + s.version : '';
      hide(R.meta, gated || !eng);
      swap(R.meta, eng, function () { var a = mk('span'); a.appendChild(document.createTextNode('Engine ')); mk('span', 'ds-mono', a).textContent = s.version; return a; });
      var pr = gated ? '' : v === 'images' ? 'pull' : v === 'forwards' && st.loaded.forwards && !st.unsup.forwards ? 'fwd' : '';
      swap(R.primary, pr, function () {
        if (pr === 'pull') return btn('Pull', 'download', function () { return pullForm(); }, 'ds-btn--primary');
        if (pr === 'fwd') return btn('Add forward', 'plus', function () { return forwardForm(null); }, 'ds-btn--primary');
        return null;
      });
      hide(R.primary, !pr);
    }
    function barMenu() {
      var v = st.view, items = [{ label: 'Refresh', icon: 'refresh', run: manualRefresh }];
      var narrow = (root.clientWidth || window.innerWidth) < 900;
      var pr = function (kind) { var p = PRUNES[kind]; return { label: p.label, icon: 'trash', danger: true, run: function () { prune(kind); } }; };
      if (v === 'containers') items.push('-', pr('containers'));
      if (v === 'images') { if (narrow) items.push('-', { label: 'Pull an image…', icon: 'download', run: pullForm }); items.push('-', pr('images'), pr('images-all')); }
      if (v === 'volumes') items.push('-', pr('volumes'));
      if (v === 'networks') items.push('-', pr('networks'));
      if (v === 'forwards' && !st.unsup.forwards) {
        var orph = (st.fwd.list || []).filter(function (f) { return f.state === 'orphaned'; });
        if (narrow) items.push('-', { label: 'Add a forward…', icon: 'plus', run: function () { forwardForm(null); } });
        items.push('-', { label: orph.length ? 'Remove ' + plural(orph.length, 'orphaned forward') + '…' : 'Remove orphaned forwards…', icon: 'trash', danger: true, off: !orph.length, desc: orph.length ? '' : 'Every forward has something behind it', run: removeOrphans });
      }
      if (v === 'system') items.push('-', pr('containers'), pr('images-all'), pr('volumes'), pr('networks'), pr('build'));
      D.menuAt(0, 0, items, { trigger: R.more, title: VIEW[v].label, align: 'end' });
    }

    function setView(v) {
      if (!VIEW[v]) return;
      if (st.detail) closeDetail();
      if (v === st.view) { drawBar(); return; }
      st.scroll[st.view] = R.page.scrollTop;
      st.view = v;
      VIEWS.forEach(function (x) { hide(R.sec[x.key].el, st.gated || x.key !== v); });
      drawBar();
      R.search.value = st.filter[v] || '';
      draw(v);
      R.page.scrollTop = st.scroll[v] || 0;
      if (st.visible) refresh().then(schedule);
    }

    // ── Drawing a list view ──
    function draw(v) {
      if (st.detail || st.gated) return;
      var s = R.sec[v];
      if (!s) return;
      drawNotice(v);
      if (st.unsup[v]) {
        hide(s.sum, true); keyed(s.body, []);
        swap(s.slot, 'unsup', function () { return D.empty({ icon: 'docker', title: 'This server does not support ' + VIEW[v].what, body: 'Update the server to use it.' }); });
        return;
      }
      if (!st.data[v] && !(v === 'forwards' && st.fwd.list)) {
        hide(s.sum, true);
        if (st.err[v]) swap(s.slot, 'err:' + st.err[v], function () { return D.failed('Could not load the ' + VIEW[v].label.toLowerCase() + ': ' + st.err[v], function () { return refresh(); }); });
        else swap(s.slot, 'loading', function () { return D.loading('Loading ' + VIEW[v].label.toLowerCase()); });
        return;
      }
      ({ containers: drawContainers, stacks: drawStacks, images: drawImages, volumes: drawVolumes, networks: drawNetworks, forwards: drawForwards, system: drawSystem })[v](s);
    }
    /** A failure over what was loaded: it stays under it. */
    function drawNotice(v) {
      var e = st.data[v] && st.err[v] ? st.err[v] : '';
      swap(R.notice, e, e ? function () { return D.failed('Could not refresh the ' + VIEW[v].label.toLowerCase() + ': ' + e, function () { return refresh(); }); } : null);
      hide(R.notice, !e);
    }
    function sumLine(s, parts) {
      var sig = JSON.stringify(parts);
      hide(s.sum, !parts.length);
      swap(s.sum, sig, function () {
        var out = [];
        parts.forEach(function (p, i) {
          if (i) out.push(document.createTextNode(' · '));
          if (Array.isArray(p)) { var m = mk('span', 'ds-mono'); m.textContent = p[0]; out.push(m); out.push(document.createTextNode(p[1] ? ' ' + p[1] : '')); }
          else out.push(document.createTextNode(p));
        });
        return out;
      });
    }
    function emptyOr(s, total, shown, empty) {
      if (!total) { swap(s.slot, 'empty', function () { return D.empty(empty); }); return true; }
      var q = st.filter[st.view] || '';
      if (!shown) { swap(s.slot, 'none:' + q, function () { return D.empty({ icon: 'search', title: 'Nothing matches “' + q + '”' }); }); return true; }
      swap(s.slot, '', null);
      return false;
    }

    /**
     * One row: a ds-lrow (opens the thing, or its menu), its chips beside it where there is room, and its "…".
     * o: { dot, icon, name, id, note, sub, rt, chips: [{ text, href, open, mono, icon, title }], menu() -> items, onOpen, title }
     */
    function row(o) {
      var w = mk('div', 'dk-row');
      var menu = function (x, y, trigger) {
        var items = o.menu ? o.menu() : null;
        if (!items || !items.length) return;
        if (trigger) D.menuAt(0, 0, items, { trigger: trigger, title: o.name, align: 'end' });
        else D.menuAt(x, y, items, { title: o.name });
      };
      var r = D.lrow({ dot: o.icon ? null : o.dot, icon: o.icon, name: o.name, id: o.id, note: o.note, sub: o.sub, subTone: o.subTone, rt: o.rt, title: o.title, onClick: o.onOpen || function () { menu(0, 0, more); } });
      r.setAttribute('data-k', 'open');
      w.appendChild(r);
      if ((o.chips && o.chips.length) || o.chipCol) {
        var c = mk('div', 'dk-row__chips' + (o.chipCol ? ' dk-row__chips--col' : ''), w);
        o.chips.forEach(function (ch) { chip(ch, c); });
      }
      var more = ib('more', 'More for ' + o.name, function () { menu(0, 0, more); }, 'ds-ib--row dk-row__more', w);
      more.setAttribute('data-k', 'more');
      more.setAttribute('aria-haspopup', 'menu');
      w.addEventListener('contextmenu', function (e) { if (e.target.closest('a')) return; e.preventDefault(); menu(e.clientX, e.clientY); });
      return w;
    }
    function chip(ch, parent) {
      var n;
      if (ch.href) { n = mk('a', 'ds-tag dk-chip dk-chip--go', parent); n.href = ch.href; n.target = '_blank'; n.rel = 'noopener'; }
      else if (ch.open) { n = mk('button', 'ds-tag dk-chip dk-chip--go', parent); n.type = 'button'; n.addEventListener('click', function (e) { e.stopPropagation(); ch.open(); }); }
      else n = mk('span', 'ds-tag dk-chip' + (ch.more ? ' dk-chip--more' : ''), parent);
      if (ch.icon) n.innerHTML = ic(ch.icon);
      mk('span', '', n).textContent = ch.text;
      n.setAttribute('title', ch.title || ch.text);
      return n;
    }
    function openItems(names, max) {
      var list = (names || []).slice(0, max || 8).map(function (nm) { return { label: 'Open ' + nm, icon: 'docker', run: function () { openDetail(nm); } }; });
      if ((names || []).length > (max || 8)) list.push({ label: 'and ' + (names.length - (max || 8)) + ' more', off: true });
      return list;
    }
    function usedChips(names, max) {
      var out = (names || []).slice(0, max).map(function (nm) { return { text: nm, open: function () { openDetail(nm); }, title: 'Open ' + nm }; });
      if ((names || []).length > max) out.push({ text: '+' + (names.length - max), more: true, title: names.slice(max).join(', ') });
      return out;
    }

    // ── Containers ──
    function drawContainers(s) {
      var list = st.data.containers || [], f = st.filter.containers || '';
      var n = { running: 0, paused: 0, stopped: 0 }, cpu = 0, mem = 0, measured = false;
      list.forEach(function (c) {
        if (c.state === 'running') n.running++; else if (c.state === 'paused') n.paused++; else n.stopped++;
        if (c.stats) { measured = true; cpu += c.stats.cpuPct || 0; mem += c.stats.memory || 0; }
      });
      var parts = list.length ? [[String(list.length), list.length === 1 ? 'container' : 'containers'], [String(n.running), 'running']] : [];
      if (n.paused) parts.push([String(n.paused), 'paused']);
      if (n.stopped) parts.push([String(n.stopped), 'stopped']);
      if (measured) { parts.push([pct(cpu), 'CPU, of one core']); parts.push([bytes(mem), 'memory']); }
      sumLine(s, parts);
      var shown = list.filter(function (c) { return matches(f, [c.name, c.image, c.project, c.service, c.status, c.state, c.id]); });
      if (emptyOr(s, list.length, shown.length, { icon: 'docker', title: 'No containers', body: 'Nothing has been created on this machine yet.' })) { keyed(s.body, []); return; }
      keyed(s.body, shown.map(function (c) {
        var fws = fwdsOf(c);
        return {
          key: c.id,
          sig: JSON.stringify([c.name, c.image, c.status, c.state, c.health, c.project, c.ports, c.stats ? [pct(c.stats.cpuPct), bytes(c.stats.memory)] : null, fws.map(function (x) { return [x.host, x.url]; })]),
          make: function () { return containerRow(c, fws); },
        };
      }));
    }
    function containerRow(c, fws) {
      var pub = (c.ports || []).filter(function (p) { return p.public; });
      var chips = pub.slice(0, 3).map(function (p) { return { text: portText(p), title: 'Port ' + portText(p) }; });
      fws.slice(0, 3).forEach(function (fw) { chips.push({ text: fw.host, href: fw.url, icon: 'external-link', title: 'Forward: ' + fw.url + (fw.public ? ' (public)' : '') }); });
      return row({
        dot: dotOf(c), name: c.name, id: c.id,
        sub: [c.status, ' · ', c.image].concat(c.project ? [' · ', c.project] : []),
        subTone: stateKey(c) === 'unhealthy' || c.state === 'dead' ? 'warn' : '',
        rt: c.stats ? [[{ mono: pct(c.stats.cpuPct) }, ' CPU'], [{ mono: bytes(c.stats.memory) }]] : null,
        chips: chips, chipCol: true,
        onOpen: function () { openDetail(c.id); },
        menu: function () { return containerMenu(c, fws, true); },
      });
    }
    function verbItems(c) {
      var out = [];
      if (c.state === 'running') {
        out.push({ label: 'Stop', icon: 'stop', run: function () { verb(c, 'stop'); } });
        out.push({ label: 'Restart', icon: 'rotate-ccw', run: function () { verb(c, 'restart'); } });
        out.push({ label: 'Pause', icon: 'pause', run: function () { verb(c, 'pause'); } });
        out.push({ label: 'Kill', icon: 'zap', danger: true, run: function () { verb(c, 'kill'); } });
      } else if (c.state === 'paused') {
        out.push({ label: 'Resume', icon: 'play', run: function () { verb(c, 'unpause'); } });
        out.push({ label: 'Stop', icon: 'stop', run: function () { verb(c, 'stop'); } });
      } else out.push({ label: 'Start', icon: 'play', run: function () { verb(c, 'start'); } });
      return out;
    }
    function containerMenu(c, fws, withOpen) {
      var items = [];
      if (withOpen) items.push({ label: 'Open', icon: 'docker', run: function () { openDetail(c.id); } }, '-');
      items = items.concat(verbItems(c).filter(function (x) { return !x.danger; }));
      if ((fws || []).length) { items.push('-'); fws.forEach(function (fw) { items.push({ label: 'Open ' + fw.host, icon: 'external-link', desc: fw.url, run: function () { window.open(fw.url, '_blank', 'noopener'); } }); }); }
      items.push('-', { label: 'Rename…', icon: 'pencil', run: function () { renameForm(c); } });
      verbItems(c).filter(function (x) { return x.danger; }).forEach(function (x) { items.push(x); });
      items.push({ label: 'Remove…', icon: 'trash', danger: true, run: function () { removeForm(c); } });
      return items;
    }
    var VERB_DONE = { start: 'Started ', stop: 'Stopped ', restart: 'Restarted ', pause: 'Paused ', unpause: 'Resumed ', kill: 'Killed ' };
    function verb(c, v) {
      var go = async function () {
        var d = await post('/api/docker/containers/action', { id: c.id, action: v });
        if (!d.ok) return refused(d, 'Could not ' + v + ' it');
        toast(VERB_DONE[v] + (d.name || c.name), 'success');
        afterChange(c, v);
        return true;
      };
      var q = {
        stop: { title: 'Stop ' + c.name + '?', body: 'What runs in it ends. Docker is shared: it may be someone else’s.', confirm: 'Stop', danger: true },
        restart: { title: 'Restart ' + c.name + '?', body: 'What runs in it ends and starts again.', confirm: 'Restart', danger: true },
        kill: { title: 'Kill ' + c.name + ' now?', body: 'It is ended at once, with no time to tidy up.', confirm: 'Kill', danger: true },
      }[v];
      if (q) return ask(q, go);
      return go().then(function (r) { if (r && r.ok === false) toast(r.error, 'error'); });
    }
    function afterChange(c, v) {
      var dt = st.detail;
      if (dt && (dt.id === c.id || dt.c && dt.c.name === c.name)) {
        refreshDetail(true).then(function () {
          if (st.detail !== dt) return;
          if ((v === 'start' || v === 'restart' || v === 'unpause') && dt.logStarted) followLogs();
          if (v === 'start' || v === 'restart') { if (dt.tab === 'shell') openShell(); }
        });
      } else refresh();
    }
    function renameForm(c) {
      return D.form({
        title: 'Rename ' + c.name, okLabel: 'Rename', required: 'name',
        fields: [{ name: 'name', label: 'New name', value: c.name, mono: true }],
        onOk: async function (v) {
          var d = await post('/api/docker/containers/rename', { id: c.id, name: String(v.name || '').trim() });
          if (!d.ok) return { ok: false, error: d.error || 'Could not rename it', field: 'name' };
          toast('Renamed to ' + d.name, 'success');
          afterChange(c, 'rename');
          return true;
        },
      });
    }
    function removeForm(c) {
      var live = c.state === 'running' || c.state === 'paused';
      var fields = [{ kind: 'note', text: 'This cannot be undone.' }, { name: 'volumes', label: 'Also its anonymous volumes', kind: 'check', value: false }];
      if (live) fields.push({ name: 'force', label: 'Stop it first', kind: 'check', value: true, desc: 'It is running: without this the engine refuses.' });
      return D.form({
        title: 'Remove ' + c.name + '?', okLabel: 'Remove', danger: true, fields: fields,
        onOk: async function (v) {
          var d = await post('/api/docker/containers/remove', { id: c.id, volumes: !!v.volumes, force: !!v.force });
          if (!d.ok) return refused(d, 'Could not remove it');
          toast('Removed ' + (d.name || c.name), 'success');
          if (st.detail) closeDetail();
          refresh();
          return true;
        },
      });
    }

    // ── Stacks ──
    function drawStacks(s) {
      var list = st.data.stacks || [], f = st.filter.stacks || '';
      var live = list.reduce(function (a, x) { return a + x.live; }, 0), total = list.reduce(function (a, x) { return a + x.total; }, 0);
      sumLine(s, list.length ? [[String(list.length), list.length === 1 ? 'stack' : 'stacks'], [live + ' of ' + total, 'containers running']] : []);
      var shown = list.filter(function (x) { return matches(f, [x.name, x.directory].concat((x.containers || []).map(function (c) { return c.service + ' ' + c.name + ' ' + c.image; }))); });
      if (emptyOr(s, list.length, shown.length, { icon: 'layers', title: 'No Compose projects', body: 'Projects started with docker compose show here, with their services.' })) { hide(stackTree(s), true); return; }
      var rows = [];
      shown.forEach(function (x) {
        var where = x.files && x.files.length ? x.files.join(', ') : (x.directory || 'compose file unknown');
        if (x.files && x.files.length && !x.filesPresent) where += ' (not found on this machine)';
        rows.push({ id: 's:' + x.name, level: 0, icon: 'layers', name: x.name, sub: where, subTone: x.files && x.files.length && !x.filesPresent ? 'warn' : '',
          state: { dot: x.live === x.total ? 'ok' : x.live ? 'warn' : 'idle', text: x.live + ' of ' + x.total + ' running' } });
        (x.containers || []).forEach(function (c) {
          var ports = (c.ports || []).filter(function (p) { return p.public; }).slice(0, 3).map(portText).join('  ');
          rows.push({ id: 'c:' + c.id, parent: 's:' + x.name, level: 1, icon: 'docker', name: c.service || c.name, k: c.service ? c.name : '',
            sub: c.image + (ports ? ' · ' + ports : ''), state: { dot: dotOf(c), text: c.status }, target: c.id });
        });
      });
      var t = stackTree(s);
      hide(t, false);
      var sig = JSON.stringify(rows);
      if (t.__rows !== sig) {
        t.__rows = sig;
        D.tree(rows, { el: t, label: 'Compose stacks', folds: st.folds, onPick: function (r) { if (r.target) openDetail(r.target); },
          // A fold draws the stack's row again: its "…" goes back on once the tree is done.
          onFold: function () { Promise.resolve().then(function () { stackMores(t, shown); }); } });
      }
      stackMores(t, shown);
    }
    /** Each stack's "…": put back on a row the tree made again. */
    function stackMores(t, shown) {
      shown.forEach(function (x) {
        var n = t.__dsTree && t.__dsTree.els['s:' + x.name];
        if (!n || n.querySelector('.dk-tn__more')) return;
        var m = ib('more', 'More for ' + x.name, function (e) { e.stopPropagation(); D.menuAt(0, 0, stackMenu(x), { trigger: m, title: x.name, align: 'end' }); }, 'ds-ib--row dk-tn__more', n.querySelector('.ds-tn__rt') || n);
        m.setAttribute('aria-haspopup', 'menu');
        m.addEventListener('keydown', function (e) { e.stopPropagation(); });
        n.addEventListener('contextmenu', function (e) { e.preventDefault(); D.menuAt(e.clientX, e.clientY, stackMenu(x), { title: x.name }); });
      });
    }
    function stackTree(s) {
      if (!s.tree) { s.tree = mk('div', 'ds-tree dk-tree'); s.tree.setAttribute('role', 'tree'); s.body.appendChild(s.tree); }
      return s.tree;
    }
    function stackMenu(x) {
      var noFile = !x.filesPresent, why = 'Needs the compose file, which was not found';
      var it = function (a, label, icon, extra) { return Object.assign({ label: label, icon: icon, run: function () { stackAction(x, a); } }, extra || {}); };
      var items = [it('up', 'Up', 'arrow-up', noFile ? { off: true, desc: why } : null), it('pull', 'Pull its images', 'download', noFile ? { off: true, desc: why } : null)];
      if (x.live) items.push(it('restart', 'Restart', 'rotate-ccw'), it('stop', 'Stop', 'stop'));
      else items.push(it('start', 'Start', 'play'));
      items.push('-', it('down', 'Down…', 'trash', { danger: true, desc: 'Removes its containers' }));
      return items;
    }
    function stackAction(x, a) {
      var go = async function () {
        var d = await post('/api/docker/stacks/action', { name: x.name, action: a });
        if (!d.ok) return refused(d, 'Could not run it');
        watchJob(d.job, x.name + ': compose ' + a);
        return true;
      };
      var q = {
        stop: { title: 'Stop ' + x.name + '?', body: 'Its ' + plural(x.live, 'running container') + ' stop. Docker is shared: it may be someone else’s.', confirm: 'Stop', danger: true },
        restart: { title: 'Restart ' + x.name + '?', body: 'Its containers stop and start again.', confirm: 'Restart', danger: true },
        down: { title: 'Down ' + x.name + '?', body: 'Its containers and networks are removed. Volumes stay.', confirm: 'Down', danger: true },
      }[a];
      if (q) return ask(q, go);
      return go().then(function (r) { if (r && r.ok === false) toast(r.error, 'error'); });
    }

    // ── Images ──
    function drawImages(s) {
      var list = st.data.images || [], f = st.filter.images || '';
      var used = list.filter(function (i) { return i.usedBy.length; }).length;
      var total = list.reduce(function (a, i) { return a + (i.size || 0); }, 0);
      sumLine(s, list.length ? [[String(list.length), list.length === 1 ? 'image' : 'images'], [String(used), 'in use'], [bytes(total), '']] : []);
      var shown = list.filter(function (i) { return matches(f, [i.name, i.tags.join(' '), i.id, i.usedBy.join(' ')]); });
      if (emptyOr(s, list.length, shown.length, { icon: 'archive', title: 'No images', body: 'Pull one, or build one, and it shows here.', actions: [{ label: 'Pull', icon: 'download', primary: true, onClick: function () { return pullForm(); } }] })) { keyed(s.body, []); return; }
      keyed(s.body, shown.map(function (i) {
        return { key: i.fullId || i.id, sig: JSON.stringify([i.name, i.tags, i.size, ago(i.created), i.usedBy, i.dangling]), make: function () { return imageRow(i); } };
      }));
    }
    function imageRow(i) {
      var extra = i.tags.slice(1);
      var word = i.usedBy.length ? 'used by ' + plural(i.usedBy.length, 'container') : i.dangling ? 'untagged' : 'unused';
      return row({
        icon: 'archive', name: i.name, id: i.id,
        sub: [word, ' · ', { mono: bytes(i.size) }].concat(i.created ? [' · ', ago(i.created)] : []).concat(extra.length ? [' · also ', extra.join(', ')] : []),
        chips: usedChips(i.usedBy, 3),
        menu: function () {
          var items = openItems(i.usedBy);
          if (items.length) items.push('-');
          items.push({ label: 'Remove…', icon: 'trash', danger: true, off: !!i.usedBy.length, desc: i.usedBy.length ? 'In use: remove its containers first' : '', run: function () { removeThing('image', i.name, '/api/docker/images/remove', { id: i.fullId }); } });
          return items;
        },
      });
    }
    function pullForm() {
      return D.form({
        title: 'Pull an image', okLabel: 'Pull', okIcon: 'download', required: 'reference',
        fields: [{ name: 'reference', label: 'Image', placeholder: 'nginx:alpine', mono: true }],
        onOk: async function (v) {
          var ref = String(v.reference || '').trim();
          var d = await post('/api/docker/images/pull', { reference: ref });
          if (!d.ok) return { ok: false, error: d.unsupported ? 'This server does not support pulling.' : (d.error || 'Could not pull it'), field: 'reference' };
          watchJob(d.job, 'Pull ' + ref);
          return true;
        },
      });
    }
    function removeThing(what, name, path, payload) {
      return ask({ title: 'Remove the ' + what + ' ' + name + '?', body: what === 'volume' ? 'Its data is deleted for good.' : 'This cannot be undone.', confirm: what === 'volume' ? 'Delete' : 'Remove', danger: true }, async function () {
        var d = await post(path, payload);
        if (!d.ok) return refused(d, 'Could not remove the ' + what);
        toast('Removed ' + (d.name || name), 'success');
        refresh();
        return true;
      });
    }

    // ── Volumes ──
    function drawVolumes(s) {
      var list = st.data.volumes || [], f = st.filter.volumes || '';
      var unused = list.filter(function (v) { return !v.usedBy.length; }).length;
      sumLine(s, list.length ? [[String(list.length), list.length === 1 ? 'volume' : 'volumes'], [String(unused), 'not used by any container'], 'sizes are under System'] : []);
      var shown = list.filter(function (v) { return matches(f, [v.name, v.project, v.driver, v.mountpoint, v.usedBy.join(' ')]); });
      if (emptyOr(s, list.length, shown.length, { icon: 'hard-drive', title: 'No volumes' })) { keyed(s.body, []); return; }
      keyed(s.body, shown.map(function (v) {
        return { key: v.name, sig: JSON.stringify([v.driver, v.project, ago(v.created), v.mountpoint, v.usedBy, v.anonymous]), make: function () { return volumeRow(v); } };
      }));
    }
    function volumeRow(v) {
      var name = v.anonymous ? 'anonymous ' + v.name.slice(0, 12) : v.name;
      var bits = [v.usedBy.length ? 'used by ' + plural(v.usedBy.length, 'container') : 'unused', v.driver];
      if (v.project) bits.push(v.project);
      if (v.created) bits.push(ago(v.created));
      return row({
        icon: 'hard-drive', name: name, title: v.name,
        sub: [bits.join(' · ')].concat(v.mountpoint ? [' · ', { mono: v.mountpoint }] : []),
        chips: usedChips(v.usedBy, 3),
        menu: function () {
          var items = [];
          if (v.mountpoint) items.push({ label: 'Copy its folder', icon: 'copy', desc: v.mountpoint, run: function () { D.copy(v.mountpoint); } });
          items = items.concat(openItems(v.usedBy));
          items.push('-', { label: 'Remove…', icon: 'trash', danger: true, off: !!v.usedBy.length, desc: v.usedBy.length ? 'In use' : '', run: function () { removeThing('volume', name, '/api/docker/volumes/remove', { name: v.name }); } });
          return items;
        },
      });
    }

    // ── Networks ──
    function drawNetworks(s) {
      var list = st.data.networks || [], f = st.filter.networks || '';
      sumLine(s, list.length ? [[String(list.length), list.length === 1 ? 'network' : 'networks']] : []);
      var shown = list.filter(function (n) { return matches(f, [n.name, n.driver, n.subnet, n.project, n.usedBy.join(' ')]); });
      if (emptyOr(s, list.length, shown.length, { icon: 'network', title: 'No networks' })) { keyed(s.body, []); return; }
      keyed(s.body, shown.map(function (n) {
        return { key: n.fullId || n.id, sig: JSON.stringify([n.name, n.driver, n.scope, n.subnet, n.gateway, n.internal, n.builtin, n.usedBy]), make: function () { return networkRow(n); } };
      }));
    }
    function networkRow(n) {
      var notes = [n.builtin ? 'built in' : '', n.internal ? 'internal' : ''].filter(Boolean).join(', ');
      var bits = [n.driver, n.scope];
      if (n.subnet) bits.push(n.subnet + (n.gateway ? ' via ' + n.gateway : ''));
      bits.push(n.usedBy.length ? plural(n.usedBy.length, 'container') : 'no containers');
      var can = !n.builtin && !n.usedBy.length;
      return row({
        icon: 'network', name: n.name, id: n.id, note: notes, sub: bits.join(' · '),
        chips: usedChips(n.usedBy, 3),
        menu: function () {
          var items = openItems(n.usedBy);
          if (items.length) items.push('-');
          items.push({ label: 'Remove…', icon: 'trash', danger: true, off: !can, desc: n.builtin ? 'Docker’s own' : n.usedBy.length ? 'In use' : '', run: function () { removeThing('network', n.name, '/api/docker/networks/remove', { id: n.fullId }); } });
          return items;
        },
      });
    }

    // ── Forwards ──
    //
    // Crundi's own forwards (name.<domain> or /tunnel/name/ to 127.0.0.1:port), matched to containers by the host
    // port they publish. The server says what is behind each one: a running container, a stopped one, some other
    // program, or nothing at all, which makes the forward an orphan.
    function drawForwards(s) {
      var list = st.fwd.list || [], f = st.filter.forwards || '';
      var orphans = list.filter(function (fw) { return fw.state === 'orphaned'; }).length;
      var parts = list.length ? [[String(list.length), list.length === 1 ? 'forward' : 'forwards']] : [];
      if (orphans) parts.push([String(orphans), 'with nothing behind them']);
      sumLine(s, parts);
      var shown = list.filter(function (fw) { return matches(f, [fw.host, fw.url, String(fw.port), fw.project, projName(fw.project), fw.description, fw.container ? fw.container.name : '', fw.state]); });
      if (emptyOr(s, list.length, shown.length, { icon: 'globe', title: 'No forwards', body: 'A forward reaches a port on this machine through Crundi, by name: for a container, or for anything else listening here.', actions: [{ label: 'Add forward', icon: 'plus', primary: true, onClick: function () { return forwardForm(null); } }] })) { keyed(s.body, []); return; }
      var items = [];
      fwdGroups().forEach(function (g) {
        var rows = shown.filter(function (fw) { return fw.state === g.state; });
        if (!rows.length) return;
        items.push({ key: 'g:' + g.state, sig: String(rows.length), make: function () {
          var h = D.sect({ title: g.title, n: rows.length, right: g.state === 'orphaned' ? removeAllBtn() : '' });
          h.classList.add('dk-group');
          return h;
        } });
        if (g.help) items.push({ key: 'h:' + g.state, sig: g.help, make: function () { var p = mk('p', 'dk-help'); p.textContent = g.help; return p; } });
        rows.forEach(function (fw) {
          items.push({ key: 'f:' + fw.host, sig: JSON.stringify([fw.port, fw.mode, fw.public, fw.watch, projName(fw.project), fw.description, fw.url, fw.state, fw.container]), make: function () { return forwardRow(fw, g); } });
        });
      });
      keyed(s.body, items);
    }
    function removeAllBtn() { return btn('Remove all', 'trash', function () { return removeOrphans(); }, 'ds-btn--ghost ds-btn--danger'); }
    function forwardRow(fw, g) {
      var ctr = fw.container;
      var bits = ['port ', { mono: String(fw.port) }, ' · ' + (fw.mode === 'path' ? 'path' : 'subdomain')];
      bits.push(' · ' + (fw.project ? 'project ' + projName(fw.project) : 'no project'));
      if (ctr) bits.push(' · ' + (ctr.running ? 'container ' : 'stopped container ') + ctr.name + (ctr.health === 'unhealthy' ? ', unhealthy' : ''));
      if (fw.description && !(ctr && fw.description === 'Container ' + ctr.name)) bits.push(' · ' + fw.description);
      var chips = [];
      if (ctr) chips.push({ text: ctr.name, open: function () { openDetail(ctr.name); }, title: 'Open ' + ctr.name });
      if (fw.url) chips.push({ text: 'Open', href: fw.url, icon: 'external-link', title: fw.url });
      return row({
        dot: ctr && ctr.health === 'unhealthy' ? 'warn' : g.dot, name: fw.host,
        note: [fw.public ? 'public' : '', fw.watch ? 'watched' : ''].filter(Boolean).join(', '),
        sub: bits, chips: chips,
        menu: function () {
          var none = fw.url ? '' : 'It has no address yet';
          var items = [
            { label: 'Open ' + fw.host, icon: 'external-link', off: !!none, desc: none || fw.url, run: function () { window.open(fw.url, '_blank', 'noopener'); } },
            { label: 'Copy the address', icon: 'copy', off: !!none, desc: none, run: function () { D.copy(new URL(fw.url, location.href).href); } },
          ];
          if (ctr) items.push({ label: 'Open ' + ctr.name, icon: 'docker', run: function () { openDetail(ctr.name); } });
          items.push('-', { label: 'Warn me when it goes down', icon: 'bell', checked: !!fw.watch, desc: 'Its container stops or fails its health check, or nothing answers on the port', run: function () { setWatch(fw, !fw.watch); } });
          items.push({ label: 'Project…', icon: 'folder', value: projName(fw.project) || 'None', run: function () { projectForm(fw); } });
          items.push('-', { label: 'Remove…', icon: 'trash', danger: true, run: function () { removeForwardAsk(fw); } });
          return items;
        },
      });
    }
    async function removeForward(host) {
      var d = await getJson('/api/forwards/' + encodeURIComponent(host), { method: 'DELETE' });
      return d;
    }
    function removeForwardAsk(fw) {
      return ask({ title: 'Remove the forward ' + fw.host + '?', body: fw.url + ' stops answering. What runs behind it is left alone.', confirm: 'Remove', danger: true }, async function () {
        var d = await removeForward(fw.host);
        if (!d.ok) return refused(d, 'Could not remove ' + fw.host);
        toast('Removed ' + fw.host, 'success');
        st.fwd.at = 0;
        refresh();
        return true;
      });
    }
    function removeOrphans() {
      var orphans = (st.fwd.list || []).filter(function (fw) { return fw.state === 'orphaned'; });
      if (!orphans.length) return Promise.resolve(false);
      return ask({ title: 'Remove ' + plural(orphans.length, 'orphaned forward') + '?', body: 'Nothing is behind ' + (orphans.length === 1 ? 'it' : 'them') + ': ' + orphans.map(function (f) { return f.host; }).join(', ') + '.', confirm: 'Remove', danger: true }, async function () {
        var n = 0, why = '';
        for (var i = 0; i < orphans.length; i++) { var d = await removeForward(orphans[i].host); if (d.ok) n++; else why = d.error || why; }
        toast('Removed ' + plural(n, 'orphaned forward'), n === orphans.length ? 'success' : 'error');
        st.fwd.at = 0;
        refresh();
        if (n < orphans.length) return { ok: false, error: (orphans.length - n) + ' could not be removed' + (why ? ': ' + why : '') };
        return true;
      });
    }
    async function setWatch(fw, on) {
      var d = await post('/api/forwards/' + encodeURIComponent(fw.host), { watch: on }, 'PATCH');
      if (!d.ok) { toast(d.error || 'Could not change that', 'error'); return; }
      toast(on ? 'You will be warned when ' + fw.host + ' goes down' : 'No longer watching ' + fw.host, 'success');
      st.fwd.at = 0;
      refresh();
    }
    /** A project by its name: what the page knows (opts.projects), or what this tab asked for; else its alias. */
    function projName(alias) {
      var p = ((opts.projects && opts.projects()) || st.projects || []).filter(function (x) { return x.alias === alias; })[0];
      return (p && p.name) || alias || '';
    }
    async function projectForm(fw) {
      if (!st.projects) {
        var p = await getJson('/api/projects');
        st.projects = (p.projects || []).filter(function (x) { return x.alias; });
      }
      var options = [['', 'No project']].concat(st.projects.map(function (x) { return [x.alias, x.name || x.alias]; }));
      if (fw.project && !st.projects.some(function (x) { return x.alias === fw.project; })) options.push([fw.project, fw.project]);
      return D.form({
        title: 'Which project does ' + fw.host + ' serve?', okLabel: 'Save',
        fields: [{ name: 'project', label: 'Project', kind: 'select', options: options, value: fw.project || '', desc: 'Outside collaborators on that project can open it.' }],
        onOk: async function (v) {
          var d = await post('/api/forwards/' + encodeURIComponent(fw.host), { project: v.project || '' }, 'PATCH');
          if (!d.ok) return refused(d, 'Could not change that');
          toast(v.project ? fw.host + ' now serves ' + projName(v.project) : fw.host + ' is not linked to a project', 'success');
          st.fwd.at = 0;
          refresh();
          return true;
        },
      });
    }
    /** Add a forward: to a container's published port, or (port null) to any port on this machine. The shared form (crundi-forward-form.js). */
    async function forwardForm(port) {
      var dt = st.detail, c = port && dt ? dt.c : null;
      if (!window.CrundiForwardForm) { toast('The forward form did not load. Reload the page.', 'error'); return; }
      if (!st.fwd.options) {
        var o = await getJson('/api/forwards/options');
        st.fwd.options = o && o.ok ? o : { choices: [] };
      }
      // A container's forward serves its stack's project; any other port picks one, the open project first.
      if (!c && !st.projects) {
        var p = await getJson('/api/projects');
        st.projects = (p.projects || []).filter(function (x) { return x.alias; });
      }
      var project = c && dt.data ? (dt.data.overview.project || '') : '';
      window.CrundiForwardForm.open({
        apiFetch: opts.apiFetch, options: st.fwd.options, port: port || 0, name: c ? slug(c.service || c.name) : '',
        projects: c ? null : st.projects.map(function (x) { return [x.alias, x.name || x.alias]; }), project: project,
        description: c ? 'Container ' + c.name : '',
        done: async function (d) {
          if (d.pendingApproval) toast(d.error || 'Sent to the owner to approve', 'info');
          else toast('Forward ready: ' + (d.forward && d.forward.url || ''), 'success');
          await loadForwards(true);
          if (!st.detail) refresh();
        },
      });
    }

    // ── System ──
    var diskBusy = false;
    async function loadDisk() {
      if (diskBusy) return;
      diskBusy = true;
      var d = await getJson('/api/docker/system/df');
      diskBusy = false;
      if (d.unsupported) st.diskUnsup = true;
      else if (!d.ok) st.diskErr = d.error || 'Could not measure';
      else { st.disk = d.disk || {}; st.diskErr = ''; }
      if (st.view === 'system' && !st.detail) draw('system');
    }
    function drawSystem(s) {
      var e = st.data.system;
      hide(s.sum, true);
      if (!e) return;
      // The spinner shown while it loaded goes once there is something to show.
      swap(s.slot, '', null);
      if (!s.parts) {
        s.parts = { warn: mk('div', 'dk-warns', s.body), two: mk('div', 'dk-two', s.body), disk: mk('div', 'dk-disk', s.body) };
        s.parts.eng = mk('div', '', s.parts.two); s.parts.cont = mk('div', '', s.parts.two);
      }
      var P = s.parts;
      var warns = e.warnings || [];
      swap(P.warn, JSON.stringify(warns), function () { return warns.map(function (w) { var n = D.notice({ tone: 'warn', text: w }); n.classList.add('dk-warn'); return n; }); });
      hide(P.warn, !warns.length);
      var engine = [
        { k: 'Engine', v: e.version + (e.apiVersion ? ' (API ' + e.apiVersion + ')' : '') },
        { k: 'Compose', v: e.compose || 'not installed' },
        { k: 'System', v: e.os, words: true },
        { k: 'Kernel', v: e.kernel },
        { k: 'Machine', v: [e.cpus ? plural(e.cpus, 'CPU') : '', e.memory ? bytes(e.memory) : '', e.arch].filter(Boolean).join(' · ') },
        { k: 'Storage', v: e.storageDriver },
        { k: 'Cgroups', v: e.cgroup },
        { k: 'Data', v: e.rootDir, copy: true },
        { k: 'Name', v: e.name },
      ].filter(function (r) { return r.v; });
      swap(P.eng, JSON.stringify(engine), function () { return section('Engine', D.kv(engine)); });
      var cont = [
        { k: 'Containers', v: e.containers + ' (' + e.running + ' running, ' + e.paused + ' paused, ' + e.stopped + ' stopped)' },
        { k: 'Images', v: String(e.images) },
      ];
      swap(P.cont, JSON.stringify(cont), function () { return section('Contents', D.kv(cont)); });
      var k = st.disk;
      var sig = st.diskUnsup ? 'unsup' : st.diskErr ? 'err:' + st.diskErr : !k ? 'wait' : JSON.stringify(k);
      swap(P.disk, sig, function () {
        if (st.diskUnsup) return D.empty({ icon: 'hard-drive', title: 'This server does not support measuring disk use' });
        var out = [];
        var head = D.sect({ title: 'Disk use' });
        out.push(head);
        if (st.diskErr) { out.push(D.failed(st.diskErr, function () { st.diskErr = ''; draw('system'); return loadDisk(); })); return out; }
        if (!k) { var w = D.empty({ icon: 'hard-drive', title: 'Measuring', body: 'Docker walks every layer for this, which can take a while.' }); out.push(w); return out; }
        var card = mk('div', 'ds-card ds-card--list');
        [['Images', k.images, 'images-all', 'Cleaning removes every image no container uses'],
          ['Stopped containers', k.containers, 'containers', 'Their writable layers; running ones are kept'],
          ['Volumes', k.volumes, 'volumes', 'Data in volumes no container uses. Deleted for good'],
          ['Build cache', k.build, 'build', 'Made again by the next build']].forEach(function (r) {
          var x = r[1];
          if (!x) return;
          var desc = x.error ? x.error : plural(x.count, 'item') + ' · ' + bytes(x.size) + ', ' + bytes(x.reclaimable) + ' can be freed. ' + r[3];
          var b = btn('Clean', 'trash', function () { return prune(r[2]); }, 'ds-btn--danger');
          if (!x.error && !x.reclaimable && r[2] !== 'containers') { b.disabled = true; b.setAttribute('title', 'Nothing to free'); }
          var set = D.set({ label: r[0], desc: desc, control: b });
          if (x.error && x.detail) set.setAttribute('title', x.detail);
          card.appendChild(set);
        });
        out.push(card);
        var note = mk('p', 'dk-help');
        note.textContent = 'Docker is shared by every project on this machine. A stopped container may be one someone means to start again.';
        out.push(note);
        return out;
      });
    }
    function section(title, body) {
      var w = mk('section', 'dk-sec');
      w.appendChild(D.sect({ title: title }));
      var card = mk('div', 'ds-card ds-card--list', w);
      card.appendChild(body);
      return w;
    }
    function prune(kind) {
      var p = PRUNES[kind];
      return ask({ title: p.title, body: p.body + ' Docker is shared by every project on this machine.', confirm: p.confirm, danger: true }, async function () {
        var d = await post('/api/docker/prune', { kind: kind });
        if (!d.ok) return refused(d, 'Clean-up failed');
        toast('Removed ' + d.removed + (d.reclaimed ? ', freed ' + bytes(d.reclaimed) : ''), 'success');
        st.disk = null;
        if (st.view === 'system') loadDisk();
        refresh();
        return true;
      });
    }

    // ── A container's page ──
    async function openDetail(id, tab) {
      var fromList = !st.detail && !R.page.hidden;
      if (st.detail) closeDetail(true);
      if (fromList) st.scroll[st.view] = R.page.scrollTop;
      var known = (st.data.containers || []).filter(function (x) { return x.id === id || x.name === id; })[0] || null;
      var dt = st.detail = { id: id, tab: tab || 'overview', data: null, c: known, lines: [], partial: {}, logRef: null, logStarted: false, shellRef: null, term: null, fit: null, ro: null, samples: [], statsOn: false, statsT: 0 };
      clearTimeout(st.timer); st.timer = 0;
      hide(R.bar, true); hide(R.page, true); hide(R.detail, false);
      R.logT.textContent = '';
      R.logFilter.input.value = '';
      R.inspect.set('');
      swap(R.statsBody, '', null);
      drawHead();
      TABS.forEach(function (t) { attr(R.dsegItems[t[0]], 'aria-checked', t[0] === dt.tab ? 'true' : 'false'); hide(R.pane[t[0]], t[0] !== dt.tab); });
      swap(R.ovMain, 'loading', function () { return D.loading('Loading the container'); });
      var d = await getJson('/api/docker/containers/detail?id=' + encodeURIComponent(id));
      if (st.detail !== dt) return;
      if (d.unsupported || !d.ok) {
        swap(R.ovMain, 'fail:' + d.error, function () {
          return d.unsupported ? D.empty({ icon: 'docker', title: 'This server does not support a container’s page' }) : D.failed(d.error || 'Could not open it', function () { return openDetail(id, dt.tab); });
        });
        return;
      }
      dt.data = d; dt.id = d.container.id; dt.c = d.container;
      drawHead();
      drawOverview();
      R.inspect.set(JSON.stringify(d.inspect, null, 2));
      selectTab(dt.tab);
      loadForwards(false);
      schedule();
    }
    function closeDetail(quiet) {
      var dt = st.detail;
      if (!dt) return;
      stopLogs(); stopStats(); closeShell();
      if (dt.ro) { try { dt.ro.disconnect(); } catch (e) { /* gone */ } }
      st.detail = null;
      hide(R.detail, true);
      if (quiet) return;
      hide(R.bar, false); hide(R.page, false);
      drawBar();
      draw(st.view);
      R.page.scrollTop = st.scroll[st.view] || 0;
      var back = R.sec[st.view].body.__dk && R.sec[st.view].body.__dk.els[dt.id];
      var b = back && back.querySelector('.ds-lrow');
      if (b) b.focus({ preventScroll: true });
      if (st.visible) refresh().then(schedule);
    }
    function back() {
      if (!st.detail) return false;
      closeDetail();
      return true;
    }
    function drawHead() {
      var dt = st.detail, c = dt.c;
      var name = c ? c.name : dt.id;
      swap(R.crumbs, name, function () {
        var cr = D.crumbs([{ text: VIEW[st.view].label, onClick: back, title: 'Back to the list' }, { text: name }], { label: 'Where you are' });
        cr.classList.add('dk-crumbs__nav');
        return cr;
      });
      swap(R.dstate, c ? dotOf(c) + c.status : '', function () {
        if (!c) return null;
        var out = [];
        var d = mk('span', 'ds-dot ds-dot--' + dotOf(c)); d.setAttribute('aria-hidden', 'true'); out.push(d);
        var w = mk('span', 'dk-dstate__w'); w.textContent = c.status; out.push(w);
        return out;
      });
      var acts = c ? JSON.stringify([c.state, c.id]) : '';
      swap(R.dacts, acts, function () {
        if (!c) return null;
        if (c.state === 'running') return [btn('Stop', 'stop', function () { return verb(c, 'stop'); }), btn('Restart', 'rotate-ccw', function () { return verb(c, 'restart'); }, 'dk-wide'), btn('Pause', 'pause', function () { return verb(c, 'pause'); }, 'dk-wide')];
        if (c.state === 'paused') return [btn('Resume', 'play', function () { return verb(c, 'unpause'); }, 'ds-btn--primary'), btn('Stop', 'stop', function () { return verb(c, 'stop'); }, 'dk-wide')];
        return [btn('Start', 'play', function () { return verb(c, 'start'); }, 'ds-btn--primary')];
      });
      hide(R.dmore, !c);
    }
    function detailMenu(trigger) {
      var dt = st.detail;
      if (!dt || !dt.c) return;
      var c = dt.c, narrow = !wide();
      var shown = { running: narrow ? ['stop'] : ['stop', 'restart', 'pause'], paused: narrow ? ['unpause'] : ['unpause', 'stop'] }[c.state] || ['start'];
      var items = verbItems(c).filter(function (x) { return !x.danger && shown.indexOf({ Stop: 'stop', Restart: 'restart', Pause: 'pause', Resume: 'unpause', Start: 'start' }[x.label]) < 0; });
      if (items.length) items.push('-');
      items.push({ label: 'Refresh', icon: 'refresh', run: function () { refreshDetail(); } });
      items.push({ label: 'Rename…', icon: 'pencil', run: function () { renameForm(c); } });
      items.push('-');
      verbItems(c).filter(function (x) { return x.danger; }).forEach(function (x) { items.push(x); });
      items.push({ label: 'Remove…', icon: 'trash', danger: true, run: function () { removeForm(c); } });
      D.menuAt(0, 0, items, { trigger: trigger, title: c.name, align: 'end' });
    }
    /** The open container's state, read again: only what changed is written. Gone: back to the list. */
    async function refreshDetail(force) {
      var dt = st.detail;
      if (!dt || !dt.data) return;
      var d = await getJson('/api/docker/containers');
      if (st.detail !== dt || !d.ok) return;
      var c = (d.containers || []).filter(function (x) { return x.id === dt.id; })[0];
      if (!c) { toast((dt.c && dt.c.name || 'The container') + ' is gone', ''); closeDetail(); return; }
      var was = dt.c && dt.c.running, state = function (x) { return x ? [x.state, x.running, x.health].join('|') : ''; }, moved = state(c) !== state(dt.c);
      if (JSON.stringify(c) !== JSON.stringify(dt.c)) { dt.c = c; drawHead(); }
      // Overview and Inspect are the container's own page: read again when its state moved or something was done to it,
      // so they do not say "running" with the old start time after a Stop, Start or Restart.
      if (moved || force) await reloadDetail(dt);
      if (st.detail !== dt) return;
      if (was !== c.running && dt.tab === 'shell') { if (c.running && !dt.shellRef) openShell(); else shellBar(); }
    }
    async function reloadDetail(dt) {
      var d = await getJson('/api/docker/containers/detail?id=' + encodeURIComponent(dt.id));
      if (st.detail !== dt || !d.ok || !d.container) return;
      dt.data = d; dt.c = d.container;
      drawHead();
      drawOverview();
      var j = JSON.stringify(d.inspect, null, 2);
      if (R.inspect.all() !== j) R.inspect.set(j);
    }
    function selectTab(t) {
      var dt = st.detail;
      if (!dt) return;
      dt.tab = t;
      TABS.forEach(function (x) { attr(R.dsegItems[x[0]], 'aria-checked', x[0] === t ? 'true' : 'false'); attr(R.dsegItems[x[0]], 'tabindex', x[0] === t ? '0' : '-1'); hide(R.pane[x[0]], x[0] !== t); });
      if (!dt.data) return;
      if (t === 'logs') { if (!dt.logStarted) followLogs(); else if (pressed(R.follow)) logEnd(); }
      if (t === 'stats') startStats(); else stopStats();
      if (t === 'shell') {
        if (!dt.shellRef && !dt.term) openShell();
        else { fitShell(); if (dt.term) dt.term.focus(); }
      }
    }

    // Overview: State and Runs side by side where there is room, then Ports, Networks, Mounts, Environment, Labels.
    function drawOverview() {
      var dt = st.detail, o = dt.data.overview;
      swap(R.ovMain, 'ov:' + dt.id + ':' + JSON.stringify(o), function () {
        var out = [], two = mk('div', 'dk-two');
        two.appendChild(section('State', D.kv([
          { k: 'Status', v: o.state + (o.health ? ' (' + o.health + ')' : ''), words: true },
          (o.state === 'running' || o.state === 'paused') && when(o.startedAt) ? { k: 'Started', v: when(o.startedAt), words: true } : null,
          o.state !== 'running' && o.state !== 'paused' && when(o.finishedAt) ? { k: 'Finished', v: when(o.finishedAt), words: true } : null,
          o.state === 'exited' ? { k: 'Exit code', v: String(o.exitCode) + (o.oomKilled ? ' (out of memory)' : '') } : null,
          o.error ? { k: 'Error', v: o.error, words: true } : null,
          { k: 'Restarts', v: String(o.restartCount || 0) },
          { k: 'Restart policy', v: o.restartPolicy || 'no' },
          when(o.created) ? { k: 'Created', v: when(o.created), words: true } : null,
        ])));
        two.appendChild(section('Runs', D.kv([
          { k: 'Image', v: o.image, copy: true },
          o.imageId ? { k: 'Image id', v: String(o.imageId).replace('sha256:', '').slice(0, 12) } : null,
          o.entrypoint ? { k: 'Entrypoint', v: o.entrypoint } : null,
          o.cmd ? { k: 'Command', v: o.cmd, copy: true } : null,
          o.workingDir ? { k: 'Working dir', v: o.workingDir } : null,
          o.user ? { k: 'User', v: o.user } : null,
          o.hostname ? { k: 'Hostname', v: o.hostname } : null,
          o.project ? { k: 'Compose', v: o.project + (o.service ? ' / ' + o.service : '') } : null,
          { k: 'Id', v: o.id, copy: true },
        ])));
        out.push(two);
        R.ports = mk('section', 'dk-sec');
        R.ports.__sig = null;
        out.push(R.ports);
        out.push(section('Networks', o.networks.length ? D.kv(o.networks.map(function (n) { return { k: n.name, v: (n.ip || 'no address') + (n.gateway ? '  via ' + n.gateway : '') }; })) : quiet('Not on any network.')));
        out.push(section('Mounts', o.mounts.length ? D.kv(o.mounts.map(function (m) { return { k: m.destination, v: (m.type === 'volume' ? 'volume ' + (m.name.length > 40 ? m.name.slice(0, 12) + '…' : m.name) : m.source) + (m.rw ? '' : '  (read-only)') }; })) : quiet('No mounts.')));
        var env = section('Environment', o.env.length ? D.kv(o.env.map(function (e) { return { k: e.key, v: e.hidden ? 'hidden' : e.value, words: e.hidden }; })) : quiet('None.'));
        if (o.env.some(function (e) { return e.hidden; })) { var p = mk('p', 'dk-help', env); p.textContent = 'Values that look like secrets are hidden here. Inspect shows everything.'; }
        out.push(env);
        var labels = Object.keys(o.labels || {}).sort();
        if (labels.length) {
          var lw = mk('section', 'dk-sec'), card = mk('div', 'ds-card ds-card--list');
          card.id = 'dk-labels-' + (++refSeq);
          card.appendChild(D.kv(labels.map(function (k) { return { k: k, v: o.labels[k] }; })));
          lw.appendChild(D.sect({ title: 'Labels', n: labels.length, open: false, body: card }));
          lw.appendChild(card);
          out.push(lw);
        }
        return out;
      });
      drawPorts();
    }
    function quiet(text) { var p = mk('div', 'dk-quiet'); p.textContent = text; return p; }
    /** The ports, each with its forwards and Add forward: drawn again when the forwards change. */
    function drawPorts() {
      var dt = st.detail;
      if (!dt || !dt.data || !R.ports) return;
      var o = dt.data.overview;
      var model = o.ports.map(function (p) { return [p.private, p.type, p.ip, p.public, p.public ? (st.fwd.byPort[p.public] || []).map(function (f) { return [f.host, f.url, f.public]; }) : []]; });
      swap(R.ports, JSON.stringify(model), function () {
        if (!o.ports.length) return [D.sect({ title: 'Ports' }), quiet('No ports.')];
        var card = mk('div', 'ds-card ds-card--list');
        o.ports.forEach(function (p) {
          var ctl = mk('span', 'dk-portctl');
          if (p.public) {
            var fws = st.fwd.byPort[p.public] || [];
            fws.forEach(function (fw) { chip({ text: fw.host, href: fw.url, icon: 'external-link', title: 'Forward: ' + fw.url + (fw.public ? ' (public)' : '') }, ctl); });
            ctl.appendChild(btn(fws.length ? 'Another' : 'Add forward', 'plus', function () { return forwardForm(p.public); }));
          }
          card.appendChild(D.set({ label: p.private + '/' + p.type, desc: p.public ? (p.ip || '0.0.0.0') + ':' + p.public : 'Not published', control: p.public ? ctl : null }));
        });
        return [D.sect({ title: 'Ports' }), card];
      });
    }

    // ── Logs ──
    function followLogs() {
      var dt = st.detail;
      if (!dt) return;
      stopLogs();
      dt.lines = []; dt.partial = {}; dt.logStarted = true;
      R.logT.textContent = '';
      dt.logRef = 'l' + (++refSeq);
      if (!send({ type: 'docker-logs-follow', ref: dt.logRef, id: dt.id, tail: 500 })) {
        // No live socket: the log read once, so the page is not blank.
        dt.logRef = null;
        getJson('/api/docker/containers/logs?id=' + encodeURIComponent(dt.id) + '&tail=500').then(function (d) {
          if (st.detail !== dt) return;
          if (d.unsupported) { sysLine('This server does not support reading a log here.'); return; }
          if (!d.ok) { sysLine(d.error || 'Could not read the log'); return; }
          addFrames([{ stream: 'stdout', text: d.text || '' }]);
          flushPartial();
          sysLine('Not live: the connection to the server is down. This is the log as it was read once.');
        });
      }
    }
    function stopLogs() {
      var dt = st.detail;
      if (dt && dt.logRef) { send({ type: 'docker-logs-stop', ref: dt.logRef }); dt.logRef = null; }
    }
    function logEnd() { R.logT.scrollTop = R.logT.scrollHeight; }
    function sysLine(text) {
      var div = mk('div', 'dk-ln dk-ln--sys', R.logT);
      div.textContent = '— ' + text;
      if (pressed(R.follow)) logEnd();
    }
    function logFilter() { return String(R.logFilter.input.value || '').trim(); }
    function addFrames(frames) {
      var dt = st.detail;
      if (!dt) return;
      var fresh = [];
      frames.forEach(function (f) {
        var key = f.stream === 'stderr' ? 'e' : 'o';
        var parts = ((dt.partial[key] || '') + f.text).split('\n');
        dt.partial[key] = parts.pop();
        parts.forEach(function (line) {
          if (line.charAt(line.length - 1) === '\r') line = line.slice(0, -1);
          var m = /^(\d{4}-\d\d-\d\dT[\d:.]+Z) ?/.exec(line);
          var rec = { ts: m ? m[1] : '', text: m ? line.slice(m[0].length) : line, err: key === 'e' };
          dt.lines.push(rec);
          fresh.push(rec);
        });
      });
      var dropped = 0;
      if (dt.lines.length > MAX_LINES) { dropped = dt.lines.length - MAX_LINES; dt.lines.splice(0, dropped); }
      var filter = logFilter(), frag = document.createDocumentFragment();
      fresh.forEach(function (rec) { var n = lineNode(rec, filter); if (n) frag.appendChild(n); });
      R.logT.appendChild(frag);
      while (R.logT.childNodes.length > MAX_LINES && R.logT.firstChild) R.logT.removeChild(R.logT.firstChild);
      // Follow off only stops the scrolling: the lines still come in.
      if (pressed(R.follow)) logEnd();
    }
    function lineNode(rec, filter) {
      if (filter && stripAnsi(rec.text).toLowerCase().indexOf(filter.toLowerCase()) < 0) return null;
      var div = document.createElement('div');
      div.className = 'dk-ln' + (rec.err ? ' dk-ln--err' : '');
      div.innerHTML = (rec.ts ? '<span class="dk-ts">' + esc(rec.ts.replace('T', ' ').slice(0, 23)) + ' </span>' : '') + ansiHtml(rec.text, filter);
      return div;
    }
    function redrawLogs() {
      var dt = st.detail;
      if (!dt) return;
      var filter = logFilter(), frag = document.createDocumentFragment();
      dt.lines.forEach(function (rec) { var n = lineNode(rec, filter); if (n) frag.appendChild(n); });
      R.logT.textContent = '';
      R.logT.appendChild(frag);
      logEnd();
    }
    var logT = 0;
    R.logFilter.input.addEventListener('input', function () { clearTimeout(logT); logT = setTimeout(redrawLogs, 150); });
    R.logFilter.input.addEventListener('keydown', function (e) { if (e.key === 'Escape' && R.logFilter.input.value) { e.preventDefault(); e.stopPropagation(); R.logFilter.input.value = ''; redrawLogs(); } });
    function copyLog() {
      var dt = st.detail;
      if (!dt) return;
      var ts = pressed(R.times);
      D.copy(dt.lines.map(function (l) { return (ts && l.ts ? l.ts + ' ' : '') + stripAnsi(l.text); }).join('\n'));
    }
    function flushPartial() {
      var dt = st.detail;
      if (!dt) return;
      var rest = [];
      ['o', 'e'].forEach(function (k) { if (dt.partial[k]) { rest.push({ stream: k === 'e' ? 'stderr' : 'stdout', text: dt.partial[k] + '\n' }); dt.partial[k] = ''; } });
      if (rest.length) addFrames(rest);
    }

    // ── Stats: read every 2 s, only while Stats is on screen ──
    function startStats() {
      var dt = st.detail;
      if (!dt || dt.statsOn) return;
      dt.statsOn = true;
      var tick = async function () {
        if (st.detail !== dt || !dt.statsOn) return;
        if (st.visible && !document.hidden) {
          var d = await getJson('/api/docker/containers/stats?id=' + encodeURIComponent(dt.id));
          if (st.detail !== dt || !dt.statsOn) return;
          if (d.unsupported) { swap(R.statsBody, 'unsup', function () { return D.empty({ icon: 'bar-chart', title: 'This server does not support a container’s numbers' }); }); dt.statsOn = false; return; }
          if (!d.ok) swap(R.statsBody, 'err:' + d.error, function () { return D.failed(d.error || 'No numbers', function () { stopStats(); startStats(); }); });
          else if (!d.running) { dt.samples = []; swap(R.statsBody, 'off', function () { return D.empty({ icon: 'bar-chart', title: 'Not running', body: 'The container is not running, so there is nothing to measure.' }); }); }
          else if (d.stats) { dt.samples.push(d.stats); if (dt.samples.length > 120) dt.samples.shift(); drawStats(); }
        }
        if (st.detail === dt && dt.statsOn) dt.statsT = setTimeout(tick, POLL.stats);
      };
      if (!dt.samples.length) swap(R.statsBody, 'wait', function () { return D.loading('Measuring'); });
      tick();
    }
    function stopStats() {
      var dt = st.detail;
      if (dt) { dt.statsOn = false; clearTimeout(dt.statsT); dt.statsT = 0; }
    }
    function rates(samples, key) {
      var out = [];
      for (var i = 1; i < samples.length; i++) {
        var sec = (samples[i].at - samples[i - 1].at) / 1000;
        out.push(sec > 0 ? Math.max(0, (samples[i][key] - samples[i - 1][key]) / sec) : 0);
      }
      return out;
    }
    function chartCard(key, title, two) {
      var card = mk('div', 'ds-card dk-chart');
      card.setAttribute('data-c', key);
      var h = mk('div', 'dk-chart__h', card);
      mk('span', 'dk-chart__k', h).textContent = title;
      var v = mk('span', 'dk-chart__v', h);
      var val = mk('span', 'ds-mono', v), of = mk('span', 'dk-chart__of', v);
      var svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('class', 'dk-spark');
      svg.setAttribute('viewBox', '0 0 ' + SW + ' ' + SH);
      svg.setAttribute('preserveAspectRatio', 'none');
      svg.setAttribute('aria-hidden', 'true');
      var mid = document.createElementNS(SVG_NS, 'line');
      mid.setAttribute('class', 'dk-spark__mid');
      mid.setAttribute('x1', '0'); mid.setAttribute('x2', String(SW)); mid.setAttribute('y1', String(SH / 2)); mid.setAttribute('y2', String(SH / 2));
      svg.appendChild(mid);
      var paths = (two ? ['a', 'b'] : ['a']).map(function (k) {
        var p = document.createElementNS(SVG_NS, 'path');
        p.setAttribute('class', 'dk-spark__' + k);
        p.setAttribute('vector-effect', 'non-scaling-stroke');
        svg.appendChild(p);
        return p;
      });
      card.appendChild(svg);
      var leg = mk('div', 'dk-chart__leg', card);
      return { card: card, val: val, of: of, svg: svg, paths: paths, leg: leg };
    }
    function drawStats() {
      var dt = st.detail, s = dt.samples;
      if (!s.length) return;
      var built = R.statsBody.__charts;
      if (R.statsBody.__sig !== 'charts') {
        swap(R.statsBody, 'charts', function () {
          var grid = mk('div', 'dk-charts');
          built = { cpu: chartCard('cpu', 'CPU'), mem: chartCard('mem', 'Memory'), net: chartCard('net', 'Network', true), disk: chartCard('disk', 'Disk', true) };
          ['cpu', 'mem', 'net', 'disk'].forEach(function (k) { grid.appendChild(built[k].card); });
          var note = mk('p', 'dk-help');
          built.note = note;
          return [grid, note];
        });
        R.statsBody.__charts = built;
      }
      var last = s[s.length - 1];
      var cpu = s.map(function (x) { return x.cpuPct; }), mem = s.map(function (x) { return x.memory; });
      var rx = rates(s, 'netRx'), tx = rates(s, 'netTx'), br = rates(s, 'blkRead'), bw = rates(s, 'blkWrite');
      var lastOf = function (a) { return a.length ? a[a.length - 1] : 0; };
      var maxOf = function () { var m = 0; [].slice.call(arguments).forEach(function (a) { a.forEach(function (v) { if (v > m) m = v; }); }); return m; };
      var cpuMax = (last.cpus || 1) * 100, memPct = last.memoryLimit ? (last.memory / last.memoryLimit) * 100 : null;
      var put = function (c, value, of, series, max, over, legend) {
        txt(c.val, value); txt(c.of, of);
        c.paths.forEach(function (p, i) { attr(p, 'd', sparkPath(series[i] || [], max)); });
        // Grey unless the value is past its limit.
        attr(c.svg, 'class', 'dk-spark' + (over ? ' is-over' : ''));
        cls(c.val, 'dk-over', !!over);
        swap(c.leg, JSON.stringify(legend || []), function () {
          return (legend || []).map(function (l, i) { var sp = mk('span', 'dk-leg'); mk('i', 'dk-leg__sw dk-leg__sw--' + (i ? 'b' : 'a'), sp); sp.appendChild(document.createTextNode(l)); return sp; });
        });
      };
      put(built.cpu, pct(last.cpuPct), last.cpus ? 'of one core, ' + last.cpus + ' available' : 'of one core', [cpu], Math.max(100, maxOf(cpu)), last.cpuPct > cpuMax * 0.9);
      put(built.mem, bytes(last.memory), last.memoryLimit ? 'of ' + bytes(last.memoryLimit) + (memPct != null ? ' (' + pct(memPct) + ')' : '') : '', [mem], last.memoryLimit || maxOf(mem), memPct != null && memPct > 90);
      put(built.net, bytes(lastOf(rx)) + '/s', 'in', [rx, tx], maxOf(rx, tx), false, ['in ' + bytes(lastOf(rx)) + '/s, ' + bytes(last.netRx) + ' in all', 'out ' + bytes(lastOf(tx)) + '/s, ' + bytes(last.netTx) + ' in all']);
      put(built.disk, bytes(lastOf(br)) + '/s', 'read', [br, bw], maxOf(br, bw), false, ['read ' + bytes(last.blkRead) + ' in all', 'written ' + bytes(last.blkWrite) + ' in all']);
      // Under a minute in seconds: it said "the last 0 minutes" at first.
      var secs = s.length * 2;
      txt(built.note, plural(last.pids || 0, 'process', 'processes') + ' · a sample every 2 seconds, the last ' + (secs < 60 ? plural(secs, 'second') : plural(Math.round(secs / 60 * 10) / 10, 'minute')));
    }

    // ── Shell ──
    function shellBar(text) {
      var dt = st.detail;
      if (!dt) return;
      var c = dt.c || {};
      var sig = JSON.stringify([text || '', !!c.running, c.name]);
      swap(R.shellbar, sig, function () {
        var w = mk('span', 'dk-shellbar__t');
        var out = [w];
        if (text) { w.textContent = text; if (c.running) out.push(btn('Open again', 'terminal', function () { openShell(); })); return out; }
        if (!c.running) { w.textContent = 'Start the container to open a shell in it.'; return out; }
        w.textContent = 'A shell inside ' + c.name + ' (bash when the image has it, else sh)';
        out.push(btn('New shell', 'rotate-ccw', function () { openShell(); }));
        return out;
      });
    }
    function openShell() {
      var dt = st.detail;
      if (!dt) return;
      closeShell();
      shellBar();
      if (!dt.c || !dt.c.running) return;
      if (!opts.Terminal) { shellBar('The terminal component did not load on this page.'); return; }
      R.term.textContent = '';
      // The caret does not blink: a blink would draw a still screen.
      var term = new opts.Terminal({ cursorBlink: false, fontSize: 13, fontFamily: opts.termFont, theme: opts.termTheme, scrollback: 5000, convertEol: false, allowProposedApi: true });
      var fit = opts.FitAddon ? new opts.FitAddon.FitAddon() : null;
      if (fit) term.loadAddon(fit);
      term.open(R.term);
      dt.term = term; dt.fit = fit;
      try { if (fit) fit.fit(); } catch (e) { /* not laid out yet */ }
      var ref = 's' + (++refSeq);
      dt.shellRef = ref;
      term.onData(function (data) { send({ type: 'docker-shell-input', ref: ref, data: data }); });
      term.onResize(function (sz) { send({ type: 'docker-shell-resize', ref: ref, cols: sz.cols, rows: sz.rows }); });
      if (!send({ type: 'docker-shell-open', ref: ref, id: dt.id, cols: term.cols, rows: term.rows })) {
        shellBar('No connection to the server right now.');
        dt.shellRef = null;
        return;
      }
      if (window.ResizeObserver && !dt.ro) { dt.ro = new ResizeObserver(function () { fitShell(); }); dt.ro.observe(R.term); }
      fitShell();
      term.focus();
    }
    function fitShell() {
      var dt = st.detail;
      if (!dt || !dt.fit || !dt.term || dt.tab !== 'shell') return;
      try { dt.fit.fit(); } catch (e) { /* hidden */ }
    }
    function closeShell() {
      var dt = st.detail;
      if (!dt) return;
      if (dt.shellRef) { send({ type: 'docker-shell-close', ref: dt.shellRef }); dt.shellRef = null; }
      if (dt.term) { try { dt.term.dispose(); } catch (e) { /* gone */ } dt.term = null; dt.fit = null; }
    }

    // ── Jobs (compose and pull output), in the drawer at the foot ──
    function watchJob(id, title) {
      st.job = { id: id, title: title, next: 0, done: false, code: null, folded: false };
      R.jobPre.clear();
      drawJob();
      pollJob(st.job);
    }
    async function pollJob(job) {
      while (st.job === job && !job.done) {
        var d = await getJson('/api/docker/job?id=' + encodeURIComponent(job.id) + '&from=' + job.next);
        if (st.job !== job) return;
        if (!d.ok) { job.done = true; job.code = -1; R.jobPre.append('\n(lost track of this job)\n', 'err'); drawJob(); break; }
        if (d.text) R.jobPre.append(d.text);
        job.next = d.next; job.done = !!d.done; job.code = d.code;
        drawJob();
        if (!job.done) await new Promise(function (r) { setTimeout(r, 700); });
      }
      if (st.job === job) {
        toast(job.title + (job.code === 0 ? ' finished' : ' failed (exit ' + job.code + ')'), job.code === 0 ? 'success' : 'error');
        if (!st.detail) refresh();
      }
    }
    function drawJob() {
      var job = st.job;
      hide(R.job, !job);
      if (!job) return;
      txt(R.jobTitle, job.title);
      var tone = !job.done ? '' : job.code === 0 ? 'ok' : 'bad';
      hide(R.jobSpin, job.done);
      hide(R.jobDot, !job.done);
      attr(R.jobDot, 'class', 'ds-dot' + (tone ? ' ds-dot--' + tone : ''));
      txt(R.jobWord, !job.done ? 'Running' : job.code === 0 ? 'Done' : 'Failed, exit ' + job.code);
      cls(R.job, 'is-folded', !!job.folded);
      var fl = job.folded ? 'Show the output' : job.done ? 'Hide the output' : 'Hide the output (the job keeps running)';
      if (R.jobFold.__f !== !!job.folded) { R.jobFold.__f = !!job.folded; R.jobFold.innerHTML = ic(job.folded ? 'chevron-up' : 'chevron-down'); }
      attr(R.jobFold, 'title', fl); attr(R.jobFold, 'aria-label', fl);
      attr(R.jobFold, 'aria-expanded', job.folded ? 'false' : 'true');
      hide(R.jobClose, !job.done);
      // Not on every poll: that pulled a job scrolled up back down every 700 ms. The output's append follows the end only
      // when it was at the end; unfolded (or new) it opens at its newest line.
      var open = !job.folded;
      if (open && !job.shown) R.jobPre.toEnd();
      job.shown = open;
    }

    // ── Socket messages ──
    function onMessage(msg) {
      var dt = st.detail;
      if (!dt || !msg) return;
      switch (msg.type) {
        case 'docker-logs': if (msg.ref === dt.logRef) addFrames(msg.frames || []); break;
        case 'docker-logs-end': if (msg.ref === dt.logRef) { dt.logRef = null; flushPartial(); sysLine(dt.c && dt.c.running ? 'The log stream ended.' : 'The container stopped. Start it to follow the log again.'); } break;
        case 'docker-logs-error': if (msg.ref === dt.logRef) { dt.logRef = null; sysLine(msg.error || 'Could not follow the log'); } break;
        case 'docker-shell-data': if (msg.ref === dt.shellRef && dt.term) dt.term.write(msg.data); break;
        case 'docker-shell-exit':
          if (msg.ref === dt.shellRef) {
            dt.shellRef = null;
            shellBar(msg.code === 126 || msg.code === 127 ? 'This image may not include a shell (exit ' + msg.code + ').' : 'The shell ended (exit ' + msg.code + ').');
          }
          break;
        case 'docker-shell-error': if (msg.ref === dt.shellRef) { dt.shellRef = null; shellBar(msg.error || 'Could not open a shell'); } break;
      }
    }
    function onReconnect() {
      var dt = st.detail;
      if (!dt) return;
      // The server dropped our streams with the old socket: the shell is over, shown or not (it looked alive before).
      if (dt.shellRef) { dt.shellRef = null; shellBar('The connection dropped, which ended the shell.'); }
      var relog = !!(dt.logRef || dt.tab === 'logs');
      if (!st.visible) { dt.relog = dt.relog || relog; return; }
      if (relog) followLogs();
    }

    var view = {
      show: async function () {
        st.visible = true;
        if (!await checkStatus()) return;
        if (st.detail) {
          selectTab(st.detail.tab);
          if (st.detail.relog) { st.detail.relog = false; followLogs(); }
          await refreshDetail();
        } else {
          drawBar();
          draw(st.view);
          await refresh();
        }
        schedule();
      },
      hide: function () {
        st.visible = false;
        clearTimeout(st.timer); st.timer = 0;
        stopStats();
        // Logs stop following while nobody looks; a shell is left alone, since whatever runs in it would die with it.
        stopLogs();
        if (st.detail) st.detail.logStarted = false;
      },
      refresh: refresh,
      back: function () { return back(); },
      onMessage: onMessage,
      onReconnect: onReconnect,
    };
    active = view;
    return view;
  }

  window.CrundiDocker = {
    mount: mount,
    handleMessage: function (msg) { if (active) active.onMessage(msg); },
    onReconnect: function () { if (active) active.onReconnect(); },
    _: { bytes: bytes, pct: pct, ago: ago, portText: portText, matches: matches, slug: slug, ansiHtml: ansiHtml, sparkPath: sparkPath, dotOf: dotOf },
  };
})();
