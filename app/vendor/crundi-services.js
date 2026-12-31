/**
 * The Services tab (docs/build/redesign-7c.md 3.6; docs/design-system.md, Patterns, Services): the project's services
 * (dev servers, workers, compose stacks) to start, stop and reach from outside, and the forwards no service shows.
 * Drawn on the page frame: ds-view, its ds-bar, ds-cols with the list and a service's page (ds-page). Styles:
 * src/design-system/services.css (sv-).
 *
 *   window.CrundiServices.mount(el, opts) -> view { show, hide, back, refresh, state(services), stats(map) }
 *     opts: apiFetch, toast(text, kind), icon(name) -> svg markup, role() -> 'owner' | 'collaborator',
 *           project() -> the open project's alias or '', projects() -> [{ alias, name }],
 *           changed(services) (the list is new: the sidebar's marks follow it).
 *     state(list): the services as the server's state push has them (a running service is followed live).
 *     stats(map): /api/stats's services (CPU, memory and their last minutes), polled by the page while the tab shows.
 *   window.CrundiServices._ : the words and numbers, for tests.
 *
 * Nothing is drawn at rest: each part of a row and of the page is written only when its markup changed; the page has no
 * timer of its own (the page's stats poll runs only while this tab or Info shows, and a same answer writes nothing).
 */
(function () {
  'use strict';

  function esc(s) { return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  // ── Words and numbers (pure) ──
  function bytes(n) {
    if (n == null || !isFinite(n)) return '';
    if (n < 1024) return Math.round(n) + ' B';
    var u = ['KB', 'MB', 'GB', 'TB'], v = n / 1024, i = 0;
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    return (v >= 100 ? Math.round(v) : String(Math.round(v * 10) / 10)) + ' ' + u[i];
  }
  function pct(n) { return n == null || !isFinite(n) ? '' : (n >= 100 ? Math.round(n) : Math.round(n * 10) / 10) + '%'; }
  var HOT = 85;     // CPU past this (of one core) is the one figure in colour
  /** A service's state: its dot and its word. busy: what was just asked of it ('start', 'stop', 'restart'). */
  function stateOf(s, busy) {
    if (busy === 'start' || busy === 'restart') return { dot: 'warn', word: busy === 'start' ? 'Starting' : 'Restarting' };
    if (busy === 'stop') return { dot: 'warn', word: 'Stopping' };
    if (s.status === 'running') return { dot: 'ok', word: 'Running' };
    if (s.status === 'crashed' || s.status === 'error') return { dot: 'bad', word: 'Failed' };
    return { dot: 'idle', word: 'Stopped' };
  }
  /**
   * The services a view shows: the open folder's, or all of them. A worktree's service names its project in `alias`
   * and the worktree beside it (docs/build/next-4.md A): it is the worktree's, shown there, not in the project.
   */
  function folderOf(s) { return String((s && s.worktree && s.worktree.alias) || (s && s.alias) || '').toLowerCase(); }
  function shown(list, project, all) {
    var k = String(project || '').toLowerCase();
    return (list || []).filter(function (s) { return all || !project || folderOf(s) === k; });
  }
  function countLine(list) {
    var on = list.filter(function (s) { return s.status === 'running'; }).length;
    return list.length ? on + ' of ' + list.length + ' running' : '';
  }
  /** "playground:Test" cannot be a host name: lowercase letters, digits and hyphens. */
  function defaultName(s) {
    var raw = String(s.name || s.key || '').split(':').pop();
    return raw.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'app';
  }
  function forwardFor(forwards, port) { return port ? (forwards || []).filter(function (f) { return Number(f.port) === Number(port); })[0] || null : null; }
  /** How a service is reached from outside: { mode: '' | 'tunnel' | 'subdomain' | 'path', url, words, pub, fwd }. */
  function exposure(s, forwards) {
    var fwd = forwardFor(forwards, s.tunnelPort), on = !!s.tunnelEnabled;
    if (fwd) return { mode: fwd.mode === 'path' ? 'path' : 'subdomain', url: fwd.url || '', words: '', pub: !!fwd.public, fwd: fwd };
    if (!on) return { mode: '', url: '', words: s.tunnelPort ? 'Not reachable from outside' : '', pub: false, fwd: null };
    var st = s.tunnelStatus;
    if (st === 'active' && s.tunnelUrl) return { mode: 'tunnel', url: s.tunnelUrl, words: '', pub: true, fwd: null };
    return { mode: 'tunnel', url: '', words: st === 'connecting' ? 'The tunnel is starting' : st === 'error' ? 'The tunnel failed. Choose Tunnel again to retry.' : 'The tunnel starts with the service', pub: true, fwd: null };
  }
  /** The forwards no service shows (none matches their port), in this view's project. */
  function loose(forwards, services, project) {
    var ports = {};
    (services || []).forEach(function (s) { if (s.tunnelPort) ports[Number(s.tunnelPort)] = 1; });
    return (forwards || []).filter(function (f) { return !ports[Number(f.port)] && (!project || !f.project || f.project === project); });
  }
  /** A log's lines, the ones from stderr marked: [{ text, err }]. */
  function logLines(lines) {
    return (lines || []).map(function (l) { l = String(l); var e = l.indexOf('[err] ') === 0; return { text: e ? l.slice(6) : l, err: e }; });
  }
  /** A 1.5 line over the last minutes, 48 wide in a row; grey unless past its limit. */
  function spark(vals, max, hot, w, h) {
    w = w || 48; h = h || 12;
    var open = '<svg class="sv-spark' + (hot ? ' sv-spark--hot' : '') + '" viewBox="0 0 ' + w + ' ' + h + '" width="' + w + '" height="' + h + '" preserveAspectRatio="none" aria-hidden="true">';
    if (!vals || vals.length < 2 || !(max > 0)) return open + '</svg>';
    var d = '';
    for (var i = 0; i < vals.length; i++) {
      var x = (i / (vals.length - 1)) * w, y = (h - 1) - Math.max(0, Math.min(1, (Number(vals[i]) || 0) / max)) * (h - 2);
      d += (i ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1);
    }
    return open + '<path d="' + d + '"/></svg>';
  }
  function maxOf(vals, floor) { var m = floor || 0; (vals || []).forEach(function (v) { if (v > m) m = v; }); return m; }
  /** What /api/stats says of a service, over what the list says. */
  function usage(s, stats) {
    var x = (stats && stats[s.key]) || {};
    return { cpu: x.cpuPct != null ? x.cpuPct : s.cpuPct, mem: x.memory != null ? x.memory : s.memory, cpuH: x.cpuHistory || [], memH: x.memHistory || [], pid: x.pid || s.pid, containers: x.containers || s.containers || null };
  }

  var _ = { bytes: bytes, pct: pct, stateOf: stateOf, shown: shown, countLine: countLine, defaultName: defaultName, exposure: exposure, loose: loose, logLines: logLines, usage: usage };

  function mount(el, opts) {
    var icon = opts.icon || function () { return ''; };
    var DS = window.CrundiDS || null;
    function role() { return opts.role ? opts.role() : 'owner'; }
    function owner() { return role() !== 'collaborator'; }
    var st = {
      visible: false, list: null, err: '', forwards: [], fopts: null, stats: null, sel: null, wide: true, all: false,
      busy: {}, logs: {}, note: '', noteGone: null, missing: false, proj: null,
    };

    el.innerHTML = '';
    var root = document.createElement('div');
    root.className = 'ds ds-view sv-tab';
    root.innerHTML = '<div class="ds-bar sv-bar" data-r="bar"></div>'
      + '<div class="ds-cols sv-cols" data-r="cols"><div class="ds-cols__list sv-left" data-r="left"><div data-r="note"></div><div data-r="lstate"></div><div class="sv-list" role="list" data-r="list"></div><div data-r="fwds"></div></div>'
      + '<div class="ds-cols__main"><div class="ds-bar sv-dbar" data-r="dbar"></div><div class="ds-page sv-page" data-r="page"><div class="ds-page__col sv-col">'
      + '<div data-r="p-head"></div><div data-r="p-figs"></div><div data-r="p-use"></div><div data-r="p-reach"></div><div data-r="p-ctrs"></div>'
      + '<section class="sv-sec" data-r="p-log"><div data-r="p-loghead"></div><div data-r="p-logbox"></div></section></div></div></div></div>';
    el.appendChild(root);
    var R = {};
    Array.prototype.forEach.call(root.querySelectorAll('[data-r]'), function (n) { R[n.getAttribute('data-r')] = n; });
    var rows = {};        // key -> { el, parts }
    var pre = DS && DS.pre ? DS.pre({ label: 'Log' }) : null;
    if (pre) R['p-logbox'].appendChild(pre);

    /** Writes a part only when its markup changed; the focus stays on the control it was on. */
    function put(node, html) {
      if (node.__h === html) return false;
      var a = document.activeElement, k = a && node.contains(a) ? a.getAttribute('data-k') : null;
      node.__h = html;
      node.innerHTML = html;
      if (k) { var n = node.querySelector('[data-k="' + k + '"]'); if (n) n.focus({ preventScroll: true }); }
      return true;
    }
    function hide(node, on) { if (node.hidden !== !!on) node.hidden = !!on; }
    function cls(node, c, on) { if (node.classList.contains(c) !== !!on) node.classList.toggle(c, !!on); }
    function icon2(n, c) { return String(icon(n) || '').replace('class="ic"', 'class="ic ' + c + '"'); }
    function btn(a, label, ic, extra, attrs) {
      return '<button type="button" class="ds-btn ds-btn--sm' + (extra ? ' ' + extra : '') + '" data-a="' + a + '" data-k="' + a + '"' + (attrs || '') + '>' + (ic ? icon(ic) : '') + '<span class="ds-spin" aria-hidden="true"></span><span>' + esc(label) + '</span></button>';
    }
    function ib(a, label, ic, attrs, extra) {
      if (!/data-k=/.test(attrs || '')) attrs = ' data-k="' + a + '"' + (attrs || '');
      return '<button type="button" class="ds-ib ds-ib--row' + (extra ? ' ' + extra : '') + '" data-a="' + a + '" title="' + esc(label) + '" aria-label="' + esc(label) + '"' + (attrs || '') + '>' + icon(ic) + '</button>';
    }
    function sect(title, right, n) {
      return '<div class="ds-sect sv-sect"><span class="ds-sect__tg"><span class="ds-sect__t">' + esc(title) + '</span>' + (n ? '<span class="ds-sect__n">' + esc(n) + '</span>' : '') + '</span>' + (right ? '<span class="ds-sect__r">' + right + '</span>' : '') + '</div>';
    }
    function alertHtml(tone, text, act, ic) {
      var I = { bad: 'alert-triangle', warn: 'alert-triangle', info: 'info', done: 'check' };
      return '<div class="ds-alert ds-alert--' + tone + '" role="' + (tone === 'bad' ? 'alert' : 'status') + '">' + icon2(ic || I[tone], 'ds-alert__ic') + '<span class="ds-alert__t">' + esc(text) + '</span>' + (act || '') + '</div>';
    }
    function emptyHtml(ic, title, body, acts) {
      return '<div class="ds-empty"><span class="ds-empty__ic">' + icon(ic) + '</span><div class="ds-empty__t">' + esc(title) + '</div>' + (body ? '<div class="ds-empty__s">' + esc(body) + '</div>' : '') + (acts ? '<div class="ds-empty__a">' + acts + '</div>' : '') + '</div>';
    }
    function loadHtml() { return '<div class="ds-load" role="status" aria-label="Loading"><span class="ds-spin" aria-hidden="true"></span></div>'; }
    function say(text, kind) { if (opts.toast) opts.toast(text, kind); }

    // ── Talking to the server ──
    /** JSON from a route. A 202 that waits for the owner comes back as it is ({ pendingApproval }), not as a failure. */
    async function call(path, init) {
      var r = await opts.apiFetch(path, init || {});
      var d = await r.json().catch(function () { return {}; });
      if (d && d.pendingApproval) return d;
      // A route the server does not have answers 404 with no words of its own, or its last "Not found".
      if (r.status === 404 && !(d && d.error && d.error !== 'Not found')) { var m = new Error('This server does not support this yet. Update the server to use it.'); m.missing = true; throw m; }
      if (!r.ok || (d && d.ok === false)) throw new Error((d && d.error) || ('Failed (' + r.status + ')'));
      return d || {};
    }
    function post(path, body, method) { return call(path, { method: method || 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }); }
    function svcPath(key, what) { return '/api/services/' + encodeURIComponent(key) + '/' + what; }

    async function load() {
      var d;
      try { d = await call('/api/services'); }
      catch (e) { st.err = e.message; st.missing = !!e.missing; draw(); return; }
      st.err = ''; st.missing = false;
      setList(d.services || []);
      await loadForwards();
      draw();
    }
    async function loadForwards() {
      try {
        var q = [call('/api/forwards')];
        if (!st.fopts) q.push(call('/api/forwards/options').catch(function () { return null; }));
        var got = await Promise.all(q);
        st.forwards = (got[0] && got[0].forwards) || [];
        if (got[1]) st.fopts = got[1];
        noteThere();
      } catch (e) { st.forwards = st.forwards || []; /* an older server: the page goes without, and asks again next time */ }
    }
    function setList(list) {
      var was = JSON.stringify(st.list);
      st.list = list;
      if (st.sel && !svc(st.sel)) st.sel = null;
      if (was !== JSON.stringify(list) && opts.changed) opts.changed(list);
      // What was asked has happened once the state says so, and is said then: started (a new start time), or ended
      // again at once (with an error, or done), or stopped. A service that fails at once is not "Starting" for 15 s.
      Object.keys(st.busy).forEach(function (k) {
        var s = svc(k), b = st.busy[k], name = s ? s.name || k : k;
        if (!s) { delete st.busy[k]; return; }
        if (b === 'stop') { if (s.status !== 'running') { delete st.busy[k]; say('Stopped ' + name, 'success'); } return; }
        if (startMark(s) === st.busyAt[k]) return;
        delete st.busy[k];
        if (s.status === 'running') say((b === 'start' ? 'Started ' : 'Restarted ') + name, 'success');
        else if (stateOf(s).dot === 'bad') say(name + ' ended with an error. Its log says why.', 'error');
        else say(name + ' has ended. Its log says more.', 'info');
      });
      // A note that waited for something says nothing more once it is there (the owner approved it).
      noteThere();
    }
    function noteThere() { if (st.note && st.noteGone && st.noteGone(st.list || [])) { st.note = ''; st.noteGone = null; st.noteFwd = false; } }
    /** Does the server name this capability? Asked once; null when it could not be asked. */
    async function can(cap) {
      if (!st.caps) {
        try { var r = await opts.apiFetch('/api/handshake'), h = await r.json(); if (r.ok) st.caps = (h && h.server && h.server.capabilities) || []; else if (r.status === 404) st.caps = []; }
        catch (e) { /* asked again next time */ }
      }
      return st.caps ? st.caps.indexOf(cap) >= 0 : null;
    }
    /** When it last started: a new one means it started again (an older server gives only its uptime). */
    function startMark(s) { return s.startedAt || s.uptime || null; }
    st.busyAt = {};
    function svc(key) { return (st.list || []).filter(function (s) { return s.key === key; })[0] || null; }
    function view() { return shown(st.list, opts.project ? opts.project() : '', st.all); }

    /** A project by its name; its alias where this page does not know it. */
    // A worktree (its `<project>@<id>` alias, or a service's `worktree` beside its project's alias) by its project's
    // name and its branch, "Harbour · login-page", never the @ alias (review F54): opts.folderName, given by the page.
    function projName(alias, wt) {
      var a = wt && wt.alias ? wt.alias : alias;
      if (a && String(a).indexOf('@') > 0 && opts.folderName) { var n = opts.folderName(a, wt); if (n) return n; }
      var p = ((opts.projects && opts.projects()) || []).filter(function (x) { return x.alias === alias; })[0]; return (p && p.name) || alias || '';
    }

    // ── Drawing ──
    function draw() {
      if (!st.visible) return;
      var list = view(), p = opts.project ? opts.project() : '';
      // Another project: what was open in the last one closes (on the phone its Stop and Delete would act on it).
      if (st.proj !== null && p !== st.proj && !st.all) { st.sel = null; R.page.scrollTop = 0; }
      st.proj = p;
      if (st.sel && !list.some(function (s) { return s.key === st.sel; })) st.sel = null;
      if (st.wide && !st.sel) st.sel = list.length ? list[0].key : null;
      var s = st.sel && svc(st.sel);
      cls(root, 'is-wide', st.wide);
      cls(R.cols, 'is-open', !!s);
      hide(R.dbar, !s); hide(R.page, !s);
      drawBar(list);
      drawList(list);
      drawForwards();
      if (s) drawPage(s);
    }
    function drawBar(list) {
      var p = opts.project ? opts.project() : '';
      var h = '<span class="ds-bar__t">Services</span>';
      var c = countLine(list);
      if (c) h += '<span class="ds-bar__meta sv-count"><span><span class="ds-mono">' + c.replace(/^(\d+) of (\d+)/, '$1</span> of <span class="ds-mono">$2</span>') + '</span></span>';
      if (p) {
        h += '<div class="ds-seg sv-scope" role="radiogroup" aria-label="Which services">'
          + '<button type="button" class="ds-seg__item" role="radio" data-a="scope" data-v="one" data-k="scope-one" aria-checked="' + (!st.all) + '">' + esc(projName(p)) + '</button>'
          + '<button type="button" class="ds-seg__item" role="radio" data-a="scope" data-v="all" data-k="scope-all" aria-checked="' + st.all + '">All projects</button></div>';
      }
      h += '<span class="ds-bar__sp"></span>' + btn('add', 'Add', 'plus', 'ds-btn--primary sv-add', ' title="Register a service" aria-label="Register a service"');
      put(R.bar, h);
    }
    function drawList(list) {
      var p = opts.project ? opts.project() : '';
      put(R.note, st.note ? alertHtml('info', st.note, ib('note-x', 'Put it away', 'x', '', 'ds-alert__x')) : '');
      if (st.err && (!st.list || !st.missing)) put(R.lstate, st.missing ? emptyHtml('server', 'This server does not support services', 'Update the server to use it.') : alertHtml('bad', 'Could not load the services: ' + st.err, btn('retry', 'Retry', 'refresh', 'ds-alert__act')));
      else if (!st.list) put(R.lstate, loadHtml());
      else if (!list.length) put(R.lstate, emptyHtml('server', p && !st.all ? 'No services in ' + projName(p) : 'No services yet', 'Register a dev server, a worker or a compose stack to start, stop and reach it from here.', btn('add', 'Register a service', 'plus', 'ds-btn--primary')));
      else put(R.lstate, '');
      // Rows by key: made once, each part written when it changed.
      var keep = {};
      list.forEach(function (s, i) {
        keep[s.key] = 1;
        var r = rows[s.key];
        if (!r) {
          r = rows[s.key] = { el: document.createElement('div') };
          r.el.className = 'sv-row';
          r.el.setAttribute('role', 'listitem');
          r.el.innerHTML = '<button type="button" class="ds-lrow sv-open" data-a="open"><span class="ds-lrow__lead" data-p="lead"></span><span class="ds-lrow__name" data-p="name"></span><span class="ds-lrow__sub ds-mono" data-p="sub"></span><span class="ds-lrow__rt" data-p="rt"></span></button><span class="sv-row__acts" data-p="acts"></span>';
          r.p = {};
          Array.prototype.forEach.call(r.el.querySelectorAll('[data-p]'), function (n) { r.p[n.getAttribute('data-p')] = n; });
          r.btn = r.el.firstChild;
          r.el.setAttribute('data-key', s.key);
        }
        if (R.list.children[i] !== r.el) R.list.insertBefore(r.el, R.list.children[i] || null);
        drawRow(r, s);
      });
      Object.keys(rows).forEach(function (k) { if (!keep[k]) { if (rows[k].el.parentNode) rows[k].el.parentNode.removeChild(rows[k].el); delete rows[k]; } });
    }
    function drawRow(r, s) {
      var stt = stateOf(s, st.busy[s.key]), u = usage(s, st.stats), on = s.status === 'running', sel = st.wide && st.sel === s.key;
      cls(r.btn, 'ds-lrow--sel', sel);
      if ((r.btn.getAttribute('aria-current') === 'true') !== sel) { if (sel) r.btn.setAttribute('aria-current', 'true'); else r.btn.removeAttribute('aria-current'); }
      var name = s.name || s.key;
      if (r.btn.getAttribute('aria-label') !== name + ', ' + stt.word) r.btn.setAttribute('aria-label', name + ', ' + stt.word);
      put(r.p.lead, '<span class="ds-dot ds-dot--' + stt.dot + '" title="' + esc(stt.word) + '"></span>');
      put(r.p.name, esc(name) + (st.all || !(opts.project && opts.project()) ? '<span class="ds-lrow__note">' + esc(projName(s.alias, s.worktree)) + '</span>' : ''));
      put(r.p.sub, esc(s.command || ''));
      put(r.p.rt, on && (u.cpu != null || u.mem != null) ? '<span class="sv-fig' + ((u.cpu || 0) >= HOT ? ' sv-fig--hot' : '') + '"><span class="ds-mono">' + esc(pct(u.cpu)) + '</span>' + spark(u.cpuH, maxOf(u.cpuH, 100), (u.cpu || 0) >= HOT) + '</span>'
        + '<span class="sv-fig"><span class="ds-mono">' + esc(bytes(u.mem)) + '</span>' + spark(u.memH, maxOf(u.memH, 0) * 1.25, false) + '</span>' : '');
      var busy = !!st.busy[s.key];
      put(r.p.acts, (on ? ib('stop', 'Stop ' + name, 'stop', ' data-k="toggle"' + (busy ? ' disabled' : '')) : ib('start', 'Start ' + name, 'play', ' data-k="toggle"' + (busy ? ' disabled' : '')))
        + ib('menu', 'What to do with ' + name, 'more', ' data-k="menu" aria-haspopup="menu"', 'sv-more'));
    }

    // The forwards no service shows: made directly (by Claude, say) on a port no service records.
    function drawForwards() {
      if (!owner() || !st.list) return put(R.fwds, '');
      var p = st.all ? '' : (opts.project ? opts.project() : '');
      var fs = loose(st.forwards, st.list, p);
      if (!fs.length) return put(R.fwds, '');
      var h = '<section class="sv-fwds" aria-label="Forwards">' + sect('Forwards', '', fs.length) + '<p class="sv-meta sv-fwds__p">Not tied to a service. Outside collaborators on a forward’s project can open it.</p><div class="sv-list" role="list">';
      fs.forEach(function (f) {
        h += '<div class="sv-row" role="listitem"><button type="button" class="ds-lrow sv-open" data-a="fwd-menu" data-host="' + esc(f.host) + '" aria-haspopup="menu">'
          + '<span class="ds-lrow__lead">' + icon('globe') + '</span><span class="ds-lrow__name">' + esc(f.host) + (f.public ? '<span class="ds-lrow__note">public</span>' : '') + '</span>'
          + '<span class="ds-lrow__sub ds-mono">' + esc(f.url || '') + '</span>'
          + '<span class="ds-lrow__rt"><span>port <span class="ds-mono">' + esc(f.port) + '</span></span><span>' + esc(projName(f.project) || 'No project') + '</span></span></button>'
          + '<span class="sv-row__acts">' + ib('fwd-copy', 'Copy the address of ' + f.host, 'copy', ' data-text="' + esc(f.url || '') + '"') + ib('fwd-menu', 'What to do with ' + f.host, 'more', ' data-host="' + esc(f.host) + '" aria-haspopup="menu"', 'sv-more') + '</span></div>';
      });
      put(R.fwds, h + '</div></section>');
    }

    // ── A service's page ──
    function canEdit(s) { return owner() || !!s.mine; }
    function drawPage(s) {
      var stt = stateOf(s, st.busy[s.key]), u = usage(s, st.stats), on = s.status === 'running', name = s.name || s.key, busy = !!st.busy[s.key];
      put(R.dbar, '<button type="button" class="ds-ib ds-bar__back" data-a="back" data-k="back" title="Back to the services" aria-label="Back to the services">' + icon('arrow-left') + '</button>'
        + '<nav class="ds-crumbs" aria-label="Where you are"><span class="ds-crumbs__cur" aria-current="page">' + esc(name) + '</span></nav><span class="ds-bar__sp"></span>'
        + (on ? btn('stop', 'Stop', 'stop', '', busy ? ' aria-busy="true"' : '') + (st.wide ? btn('restart', 'Restart', 'refresh', '', busy ? ' disabled' : '') : '') : btn('start', 'Start', 'play', 'ds-btn--primary', busy ? ' aria-busy="true"' : ''))
        + '<button type="button" class="ds-ib" data-a="menu" data-k="pmenu" title="What to do with ' + esc(name) + '" aria-label="What to do with ' + esc(name) + '" aria-haspopup="menu">' + icon('more') + '</button>');
      var who = owner() ? (s.byCollaborator ? 'Added by ' + (s.createdByName || 'an outside collaborator') : '') : (s.mine ? 'Added by you' : 'Added by the owner: you can start and stop it and read its log');
      put(R['p-head'], '<header class="sv-head"><span class="ds-dot ds-dot--' + stt.dot + '" aria-hidden="true"></span><span class="sv-head__s">' + esc(stt.word + (on && s.uptime ? ', up ' + s.uptime : '') + (s.status === 'crashed' ? ': it ended with an error. Its log says why.' : '')) + (who ? ' · ' + esc(who) : '') + '</span></header>');
      // Figures: what it runs, where, and as what.
      var cs = u.containers;
      var figs = [
        ['Project', projName(s.alias, s.worktree), 0, 1],
        ['Command', s.command || '', 1],
        ['Folder', s.projectPath || '', 1],
        ['Port', s.tunnelPort ? String(s.tunnelPort) : 'Not set', 0, !s.tunnelPort],
        on ? ['Measured', cs ? (cs.length ? cs.length + (cs.length === 1 ? ' container' : ' containers') : 'No container is up') : (u.pid ? 'pid ' + u.pid : ''), 0, !!cs] : null,
      ].filter(function (x) { return x && x[1]; });
      put(R['p-figs'], '<div class="ds-card ds-card--list sv-figs"><div class="ds-kv">' + figs.map(function (x) {
        return '<div class="ds-kv__r"><span class="ds-kv__k">' + esc(x[0]) + '</span><span class="ds-kv__v' + (x[3] ? ' ds-kv__v--words' : '') + '">' + esc(x[1]) + '</span>' + (x[2] ? ib('copy', 'Copy ' + x[0].toLowerCase(), 'copy', ' data-text="' + esc(x[1]) + '"') : '') + '</div>';
      }).join('') + '</div></div>');
      // Usage, while it runs: CPU (a share of one core, as top says) and memory, with their last minutes.
      put(R['p-use'], on ? '<section class="sv-sec">' + sect('Usage') + '<div class="ds-card ds-card--list"><div class="ds-kv">'
        + '<div class="ds-kv__r" title="Share of one CPU core, as top reports it"><span class="ds-kv__k">CPU</span><span class="ds-kv__v">' + esc(pct(u.cpu) || '—') + '</span>' + spark(u.cpuH, maxOf(u.cpuH, 100), (u.cpu || 0) >= HOT, 160, 20) + '</div>'
        + '<div class="ds-kv__r" title="' + (cs ? 'Total across the containers this service started' : 'Resident memory across the whole process tree') + '"><span class="ds-kv__k">Memory</span><span class="ds-kv__v">' + esc(bytes(u.mem) || '—') + '</span>' + spark(u.memH, maxOf(u.memH, 0) * 1.25, false, 160, 20) + '</div>'
        + '</div></div></section>' : '');
      drawReach(s);
      put(R['p-ctrs'], on && cs && cs.length ? '<section class="sv-sec">' + sect('Containers', '', cs.length) + '<div class="ds-card ds-card--list"><div class="ds-kv">' + cs.map(function (c) {
        return '<div class="ds-kv__r"><span class="ds-kv__k ds-mono">' + esc(c.name || c.id || '') + '</span><span class="ds-kv__v">' + esc([c.cpuPct != null ? pct(c.cpuPct) : '', c.memory != null ? bytes(c.memory) : ''].filter(Boolean).join(' · ')) + '</span></div>';
      }).join('') + '</div></div></section>' : '');
      put(R['p-loghead'], sect('Log', btn('log', 'Refresh', 'refresh', 'ds-btn--ghost', st.logs[s.key] && st.logs[s.key].busy ? ' aria-busy="true"' : '')));
      drawLog(s);
    }
    function drawReach(s) {
      var x = exposure(s, st.forwards), edit = canEdit(s), port = s.tunnelPort || 0;
      var sub = st.fopts && (st.fopts.choices || []).filter(function (c) { return c.id === 'subdomain'; })[0];
      var subOk = !!(sub && sub.available), dom = (sub && sub.suggestedDomain) || (st.fopts && st.fopts.domain) || '';
      var h = '<section class="sv-sec" aria-label="Reach it from outside">' + sect('Reach it from outside') + '<div class="ds-card ds-card--list sv-reach">';
      h += '<div class="ds-set"><span class="ds-set__w"><span class="ds-set__l">Port</span>' + (port ? '' : '<span class="ds-set__d">The local port it listens on. Set it to reach the service from outside.</span>') + '</span><span class="ds-set__c">'
        + '<span class="ds-set__v ds-mono">' + (port ? esc(port) : '') + '</span>' + (edit ? btn('port', port ? 'Change' : 'Set port', '', '') : '') + '</span></div>';
      if (port && (edit || x.mode)) {
        var cur = x.mode || 'off';
        var seg = function (id, label, off, why) { return '<button type="button" class="ds-seg__item" role="radio" data-a="expose" data-v="' + id + '" data-k="ex-' + id + '" aria-checked="' + (cur === id) + '"' + (off ? ' disabled' : '') + (why ? ' title="' + esc(why) + '"' : '') + '>' + label + '</button>'; };
        h += '<div class="ds-set ds-set--stack sv-how"><span class="ds-set__w"><span class="ds-set__l" id="sv-how-l">How</span>'
          + '<span class="ds-set__d">' + esc(cur === 'tunnel' ? 'A cloudflared process with a random trycloudflare.com address.' : cur === 'subdomain' ? 'name.' + (dom || 'your domain') + ', served by this server on its own certificate.' : cur === 'path' ? 'A path on this server: /tunnel/name/.' : 'Not reachable from outside.') + (subOk || !edit ? '' : ' Subdomain needs a domain: set TLS_DOMAIN or FORWARD_DOMAIN.') + '</span></span>'
          + '<span class="ds-set__c"><span class="ds-seg" role="radiogroup" aria-labelledby="sv-how-l">' + seg('off', 'Off', !edit) + seg('tunnel', 'Tunnel', !edit) + seg('subdomain', 'Subdomain', !edit || !subOk, subOk ? '' : 'Needs a domain: set TLS_DOMAIN or FORWARD_DOMAIN') + seg('path', 'Path', !edit) + '</span></span></div>';
      }
      if (x.url) {
        h += '<div class="ds-kv"><div class="ds-kv__r"><span class="ds-kv__k">Address</span><span class="ds-kv__v"><a class="sv-link" href="' + esc(x.url) + '" target="_blank" rel="noopener">' + esc(x.url) + '</a>'
          + (x.pub ? ' <span class="ds-tag sv-pub" title="Reachable without signing in to Crundi">public</span>' : '') + '</span>'
          + '<span class="sv-kv__acts">' + ib('copy', 'Copy the address', 'copy', ' data-text="' + esc(x.url) + '"') + (x.fwd && edit ? ib('fwd-remove', 'Remove this forward', 'trash', ' data-host="' + esc(x.fwd.host) + '"') : '') + '</span></div></div>';
      } else if (x.words && port) {
        h += '<div class="ds-kv"><div class="ds-kv__r"><span class="ds-kv__k">Address</span><span class="ds-kv__v ds-kv__v--words sv-quiet">' + esc(x.words) + '</span></div></div>';
      }
      put(R['p-reach'], h + '</div></section>');
    }
    // The log: the last 100 lines, stderr in --bad; written again only when it changed.
    function drawLog(s) {
      var L = st.logs[s.key];
      if (!L) { L = st.logs[s.key] = { lines: null, busy: false }; fetchLog(s.key); }
      if (!pre) return;
      var sig = s.key + '|' + (L.error || '') + '|' + JSON.stringify(L.lines);
      if (pre.__sig === sig) return;
      pre.__sig = sig;
      pre.clear();
      if (L.error) { pre.append(L.error + '\n', 'err'); return; }
      if (!L.lines) return;
      if (!L.lines.length) { pre.append(s.status === 'running' ? '(nothing logged yet)\n' : '(no log: it has not run since Crundi started)\n'); return; }
      logLines(L.lines).forEach(function (l) { pre.append(l.text + '\n', l.err ? 'err' : undefined); });
    }
    async function fetchLog(key) {
      var L = st.logs[key] || (st.logs[key] = { lines: null });
      L.busy = true;
      if (st.sel === key) draw();
      try { var d = await call(svcPath(key, 'logs')); L.lines = d.logs || []; L.error = ''; }
      catch (e) { L.error = 'Could not read the log: ' + e.message; }
      L.busy = false;
      if (st.sel === key) draw();
    }

    // ── Doing things ──
    async function act(key, what) {
      var s = svc(key); if (!s) return;
      st.busy[key] = what; st.busyAt[key] = startMark(s);
      draw();
      try { await call(svcPath(key, what), { method: 'POST' }); }
      catch (e) { delete st.busy[key]; say(e.message, 'error'); draw(); return; }
      // The state push says when it has happened; the list is asked too, for an older server.
      setTimeout(function () { load().then(function () { if (st.logs[key]) fetchLog(key); }); }, 600);
      setTimeout(function () { if (st.busy[key]) { delete st.busy[key]; draw(); } }, 15000);
    }
    function del(s) {
      if (!DS) return;
      DS.ask({ title: 'Delete ' + (s.name || s.key) + '?', body: 'It is stopped and taken off this list. Its project and files stay.', confirm: 'Delete', danger: true }, {
        icon: 'trash',
        onOk: async function () { await call(svcPath(s.key, 'delete'), { method: 'POST' }); return true; },
      }).then(function (ok) { if (ok === true) { say('Deleted ' + (s.name || s.key), 'success'); if (st.sel === s.key) st.sel = null; load(); } });
    }
    function setPort(s) {
      if (!DS) return;
      var cur = s.tunnelPort || 0;
      DS.form({
        title: 'Port of ' + (s.name || s.key), intro: 'The local port it listens on, to reach it from outside. Leave it empty to clear it, which also takes the tunnel down.',
        fields: [{ name: 'port', label: 'Port', kind: 'number', min: 0, max: 65535, value: cur || null }], okLabel: 'Save',
        onOk: async function (v) { await post(svcPath(s.key, 'tunnel'), { port: Number(v.port) || 0 }); return true; },
      }).then(function (v) { if (v) { var p = Number(v.port) || 0; say(p ? 'Port set to ' + p : 'Port cleared', 'success'); load(); } });
    }
    /** A tunnel, or off from one: at once. A subdomain or a path: named first (drawEdit), then Save. One way at a time. */
    function expose(s, mode) {
      if (!canEdit(s)) return;
      var port = s.tunnelPort || 0, x = exposure(s, st.forwards);
      if (!port) { say('Set a port first', 'error'); return; }
      if (mode === 'subdomain' || mode === 'path') {
        // Named in the shared add-forward form (crundi-forward-form.js), as Info and Docker add one.
        var f = x.fwd, old = null;
        if (!window.CrundiForwardForm) { say('The forward form did not load. Reload the page.', 'error'); return; }
        window.CrundiForwardForm.open({
          apiFetch: opts.apiFetch, options: st.fopts, port: port, fixedPort: true, name: (f && f.host) || defaultName(s), nameRequired: true,
          mode: mode, public: !!(f && f.public), watch: false, project: String(s.key).split(':')[0], okLabel: 'Save', title: 'The address of ' + (s.name || s.key),
          description: (f && f.description) || '',
          // The new address is there before the old one goes: refused, or while the owner is asked, the service keeps the
          // one it has. One of the same name is changed by the server in one step (forward-replace). An older server holds
          // one of a name: there the old one goes first, and is put back when the new one is refused or has to wait.
          before: async function (name, pub) {
            var had = exposure(s, st.forwards).fwd;
            old = null;
            if (!had || had.host !== name) return null;
            // Could not be asked: replace too, as an older server then only says that the name is in use.
            if (await can('forward-replace') !== false) return { replace: true };
            // A public one can be put back only by the owner, so a collaborator's is not taken down for a question.
            if (!owner() && pub && had.public) throw new Error('This server would take ' + name + ' down until the owner answers. Give the new address another name.');
            await dropForward(had);
            return { undo: function () { old = had; return putBack(had); } };
          },
          after: async function (d) {
            var had = exposure(s, st.forwards), made = d.forward && d.forward.host, gone = had.fwd && had.fwd.host !== made ? had.fwd : null;
            await clearRoutes(s, { fwd: gone }).catch(function (e) { say(e.message, 'error'); });
            // Its watch goes with it to the new name (the owner's to set).
            if (made && had.fwd && had.fwd.watch && !(d.forward && d.forward.watch) && owner()) await watchAgain(made);
          },
          done: function (d, asked) {
            if (d.pendingApproval) {
              note(old ? 'Sent to the owner to approve. ' + old.host + ' stays as it is; if this server then says the name is in use, ask again with another name.' : 'Sent to the owner to approve: a public address needs their OK.',
                function () { return st.forwards.some(function (y) { return y.host === asked.name && y.public && (y.mode === 'path') === (asked.mode === 'path') && Number(y.port) === asked.port; }); });
              st.noteFwd = true;
            } else say('Reachable at ' + ((d.forward && d.forward.url) || ''), 'success');
            load();
          },
        });
        return;
      }
      // A tunnel that failed is started again by choosing it again, as its Address says.
      if ((mode === 'off' && !x.mode) || (mode === 'tunnel' && x.mode === 'tunnel' && s.tunnelStatus !== 'error')) { draw(); return; }
      // Turning a forward off removes it, as its bin does: asked first.
      if (mode === 'off' && x.fwd) { draw(); removeForward(x.fwd.host); return; }
      run(async function () {
        if (mode === 'off') { await clearRoutes(s, x); return 'No longer reachable from outside'; }
        var d = await post(svcPath(s.key, 'tunnel'), { enabled: true, port: port });
        if (d.pendingApproval) { note('Sent to the owner to approve: a tunnel is public, so it needs their OK.', function (l) { var x = l.filter(function (y) { return y.key === s.key; })[0]; return !!(x && x.tunnelEnabled); }); return ''; }
        if (x.fwd) await dropForward(x.fwd);
        return 'Starting a tunnel';
      });
    }
    function dropForward(f) { return call('/api/forwards/' + encodeURIComponent(f.host), { method: 'DELETE' }).catch(function () { /* already gone */ }); }
    /** The forward that was, made again after a refused change: its name, its way, who may open it, and its watch. */
    async function putBack(f) {
      try {
        await post('/api/forwards', { name: f.host, port: f.port, mode: f.mode, public: !!f.public, project: f.project || '', description: f.description || '' });
      } catch (e) { say('Could not put ' + f.host + ' back: ' + e.message, 'error'); load(); return; }
      if (f.watch) await watchAgain(f.host);
    }
    /** "Warn me if it goes down", on an address made in place of one that had it. */
    async function watchAgain(host) {
      try { await post('/api/forwards/' + encodeURIComponent(host), { watch: true }, 'PATCH'); }
      catch (e) { say('Crundi does not warn when ' + host + ' goes down any more: ' + e.message, 'error'); }
    }
    async function clearRoutes(s, x) {
      if (x.fwd) await dropForward(x.fwd);
      if (s.tunnelEnabled) await post(svcPath(s.key, 'tunnel'), { enabled: false, port: s.tunnelPort || 0 });
    }
    function removeForward(host) {
      if (!DS || !host) return;
      DS.ask({ title: 'Remove ' + host + '?', body: 'Its address stops working. The service itself keeps running.', confirm: 'Remove', danger: true }, {
        icon: 'trash',
        onOk: async function () { await call('/api/forwards/' + encodeURIComponent(host), { method: 'DELETE' }); return true; },
      }).then(function (ok) { if (ok === true) { say('Removed ' + host, 'success'); load(); } });
    }
    function forwardProject(f) {
      if (!DS) return;
      var ps = (opts.projects ? opts.projects() : []).map(function (p) { return [p.alias, p.name || p.alias]; });
      if (f.project && !ps.some(function (p) { return p[0] === f.project; })) ps.push([f.project, f.project]);
      DS.form({
        title: 'Which project does ' + f.host + ' serve?', intro: 'Outside collaborators on that project may open it while it is private.',
        fields: [{ name: 'project', label: 'Project', kind: 'select', options: [['', 'No project']].concat(ps), value: f.project || '' }], okLabel: 'Save',
        onOk: async function (v) { await post('/api/forwards/' + encodeURIComponent(f.host), { project: v.project || '' }, 'PATCH'); return true; },
      }).then(function (v) { if (v) { say(v.project ? f.host + ' now serves ' + projName(v.project) : f.host + ' is not linked to a project', 'success'); load(); } });
    }
    function watchForward(f) {
      run(async function () {
        await post('/api/forwards/' + encodeURIComponent(f.host), { watch: !f.watch }, 'PATCH');
        return f.watch ? 'No longer watching ' + f.host : 'You will be warned when ' + f.host + ' goes down';
      });
    }
    function register() {
      if (!DS) return;
      var p = opts.project ? opts.project() : '';
      DS.form({
        title: 'Register a service', intro: p ? 'In ' + projName(p) + '. It is not started until you start it.' : 'It is not started until you start it.',
        fields: [
          { name: 'name', label: 'Name', placeholder: 'web', required: true },
          { name: 'command', label: 'Command', placeholder: 'npm run dev', mono: true, required: true },
          { name: 'cwd', label: 'Working folder', placeholder: 'The project’s folder', mono: true, desc: 'Optional' },
          { name: 'stop', label: 'Stop command', placeholder: 'docker compose down', mono: true, desc: 'Optional: what stops it, when stopping the process is not enough' },
          { name: 'port', label: 'Port', kind: 'number', min: 0, max: 65535, desc: 'Optional: the port it listens on, to reach it from outside' },
        ],
        okLabel: 'Register', okIcon: 'check', required: 'name',
        onOk: async function (v) {
          if (!String(v.command || '').trim()) return { ok: false, error: 'A command is required', field: 'command' };
          var d = await post('/api/services', { alias: p, name: String(v.name).trim(), command: String(v.command).trim(), cwd: String(v.cwd || '').trim(), stopCommand: String(v.stop || '').trim(), tunnelPort: Number(v.port) || 0 });
          return d.pendingApproval ? { sent: true } : true;
        },
      }).then(function (v) {
        if (!v) return;
        var nm = String(v.name).trim();
        if (role() === 'collaborator') note('Sent to the owner to approve. The service is registered once they do.', function (l) { return l.some(function (y) { return (y.name || '') === nm && (!p || y.alias === p); }); });
        else say('Registered ' + nm, 'success');
        load();
      });
    }
    /** One change, then the list again; what it says on success comes back from f ('' says nothing). */
    async function run(f) {
      try { var m = await f(); if (m) say(m, 'success'); }
      catch (e) { say(e.message, 'error'); }
      await load();
    }
    /** A line over the list; gone(list) says when what it waits for is there (then it goes by itself). */
    function note(t, gone) { st.note = t; st.noteGone = gone || null; st.noteFwd = false; draw(); }

    function menu(s, trigger, x, y) {
      if (!DS || !DS.menuAt) return;
      var on = s.status === 'running', edit = canEdit(s);
      var items = [
        on ? { label: 'Stop', icon: 'stop', run: function () { act(s.key, 'stop'); } } : { label: 'Start', icon: 'play', run: function () { act(s.key, 'start'); } },
        { label: 'Restart', icon: 'refresh', off: !on, desc: on ? '' : 'It is not running', run: function () { act(s.key, 'restart'); } },
        '-',
        { label: 'Port…', icon: 'globe', value: s.tunnelPort ? String(s.tunnelPort) : '', off: !edit, desc: edit ? '' : 'Only for services you added', run: function () { setPort(s); } },
        { label: 'Log', icon: 'file-text', run: function () { open(s.key); setTimeout(function () { var n = R['p-log']; if (n && n.scrollIntoView) n.scrollIntoView({ block: 'start' }); }, 0); } },
        '-',
        { label: 'Delete…', icon: 'trash', danger: true, off: !edit, desc: edit ? '' : 'Only for services you added', run: function () { del(s); } },
      ];
      DS.menuAt(x || 0, y || 0, items, { trigger: trigger || null, title: s.name || s.key });
    }
    function fwdMenu(f, trigger, x, y) {
      if (!DS || !DS.menuAt) return;
      DS.menuAt(x || 0, y || 0, [
        { label: 'Open', icon: 'external-link', run: function () { window.open(f.url, '_blank', 'noopener'); } },
        { label: 'Copy the address', icon: 'copy', run: function () { copy(f.url); } },
        { label: 'Project…', icon: 'folder', value: projName(f.project) || 'None', run: function () { forwardProject(f); } },
        { label: f.watch ? 'Stop warning' : 'Warn me if it goes down', icon: 'bell', run: function () { watchForward(f); } },
        '-',
        { label: 'Remove…', icon: 'trash', danger: true, run: function () { removeForward(f.host); } },
      ], { trigger: trigger || null, title: f.host });
    }
    function copy(t) { if (DS && DS.copy) DS.copy(t); }
    function open(key) {
      if (st.sel !== key) R.page.scrollTop = 0;
      st.sel = key;
      draw();
      // Read again on every open: what was read before is old by now.
      if (st.logs[key] && !st.logs[key].busy) fetchLog(key);
      if (!st.wide) { var b = R.dbar.querySelector('.ds-bar__back'); if (b) b.focus({ preventScroll: true }); }
    }
    function back() {
      if (!st.wide && st.sel) {
        var k = st.sel; st.sel = null; draw();
        var r = rows[k]; if (r) r.btn.focus({ preventScroll: true });
        return true;
      }
      return false;
    }

    root.addEventListener('click', function (ev) {
      var t = ev.target.closest('[data-a]');
      if (!t || !root.contains(t) || t.disabled) return;
      var a = t.getAttribute('data-a'), row = t.closest('.sv-row'), key = row && row.getAttribute('data-key');
      var s = key ? svc(key) : (st.sel ? svc(st.sel) : null);
      var f = function (h) { return (st.forwards || []).filter(function (x) { return x.host === h; })[0]; };
      switch (a) {
        case 'open': if (key) open(key); break;
        case 'back': back(); break;
        case 'retry': st.err = ''; draw(); load(); break;
        case 'add': register(); break;
        case 'scope': st.all = t.getAttribute('data-v') === 'all'; st.sel = null; draw(); break;
        case 'start': if (s) act(s.key, 'start'); break;
        case 'stop': if (s) act(s.key, 'stop'); break;
        case 'restart': if (s) act(s.key, 'restart'); break;
        case 'menu': if (s) menu(s, t); break;
        case 'log': if (s) fetchLog(s.key); break;
        case 'port': if (s) setPort(s); break;
        case 'expose': if (s) expose(s, t.getAttribute('data-v')); break;
        case 'fwd-remove': removeForward(t.getAttribute('data-host')); break;
        case 'copy': copy(t.getAttribute('data-text')); break;
        case 'fwd-copy': copy(t.getAttribute('data-text')); break;
        case 'fwd-menu': { var fw = f(t.getAttribute('data-host')); if (fw) fwdMenu(fw, t.classList.contains('ds-ib') || !ev.detail ? t : null, ev.clientX, ev.clientY); break; }
        case 'note-x': st.note = ''; draw(); break;
      }
    });
    // The same menu on a right-click or a hold, on a service's row.
    root.addEventListener('contextmenu', function (ev) {
      var row = ev.target.closest('.sv-row'), key = row && row.getAttribute('data-key');
      if (!key || !svc(key)) return;
      ev.preventDefault();
      menu(svc(key), null, ev.clientX, ev.clientY);
    });

    // Wide or narrow by the columns' own box, as ds-cols decides: the list beside a service from 760.
    function measure() {
      var wd = R.cols.getBoundingClientRect().width;
      if (!wd) return;
      var wide = wd >= 760;
      if (wide === st.wide) return;
      st.wide = wide;
      if (!wide) st.sel = null;
      draw();
    }
    if (window.ResizeObserver) new ResizeObserver(measure).observe(R.cols);

    var viewApi = {
      show: function () { st.visible = true; measure(); draw(); load(); if (st.sel && st.logs[st.sel] && !st.logs[st.sel].busy) fetchLog(st.sel); },
      hide: function () { st.visible = false; },
      refresh: function () { return load(); },
      back: function () { return st.visible && back(); },
      /** The server's state push: the services as they are now (a running one is followed without asking). */
      state: function (list) {
        if (!list || !st.list) return;
        var was = {};
        (st.list || []).forEach(function (s) { was[s.key] = s.status; });
        setList(list);
        // The owner may have approved an address: the forwards are not in the push.
        if (st.noteFwd && st.visible) loadForwards().then(draw);
        if (!st.visible) return;
        draw();
        // A service that started, stopped or failed has a new log.
        if (st.sel && st.logs[st.sel] && was[st.sel] !== (svc(st.sel) || {}).status) fetchLog(st.sel);
      },
      /** /api/stats's services: CPU and memory, written where they changed. */
      stats: function (map) {
        var sig = JSON.stringify(map || {});
        if (sig === st.statsSig) return;
        st.statsSig = sig; st.stats = map || {};
        if (st.visible && st.list) draw();
      },
    };
    return viewApi;
  }

  window.CrundiServices = { mount: mount, _: _ };
})();
