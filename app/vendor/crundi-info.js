/**
 * crundi-info.js — the Info tab, web (docs/build/redesign-7c.md, 3.12): the machine now, this server, reclaiming space,
 * outside collaborators, forwards and the server's log. The owner's only.
 *
 * A plain script served from /vendor/, on the main page only. Styles: the inf- rules of src/design-system/info.css.
 *
 *   CrundiInfo.mount(el, ctx) -> { load(), show(), stats(system), log(entry), live() }
 *     ctx: apiFetch, toast(text, kind), project() (its row, or null), counts() ({ chats, services, running }) of that project,
 *     projects() ([{ alias, name }]), subscribe() (asks for the live log), polled() (stats were asked for again now).
 *     stats(): the figures of one poll, every 2 s while the tab shows. log(): one line of the live log. live(): the connection
 *     is new, so the log is read again.
 *
 * Every figure is a text of its own, written only when it differs: a poll with the same numbers draws nothing, and a selection
 * in a value that did not change is kept. No clock of its own.
 */
(function () {
  'use strict';
  if (window.CrundiInfo) return;

  var SVG = 'http://www.w3.org/2000/svg', YEAR = 8760, KEEP = 60;
  function DS() { return window.CrundiDS; }
  function make(tag, cls, parent, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    if (parent) parent.appendChild(n);
    return n;
  }
  function put(n, text) { if (n.textContent !== text) n.textContent = text; }
  function hide(n, v) { if (n.hidden !== !!v) n.hidden = !!v; }
  function attr(n, k, v) { if (n.getAttribute(k) !== v) n.setAttribute(k, v); }
  function why(e) { return (e && e.message) || String(e); }
  function button(label, cls, run) {
    var b = make('button', 'ds-btn' + (cls ? ' ' + cls : ''));
    b.type = 'button';
    make('span', 'ds-spin', b).setAttribute('aria-hidden', 'true');
    make('span', '', b, label);
    b.addEventListener('click', run);
    return b;
  }
  function more(label, items) {
    var b = make('button', 'ds-ib inf-more');
    b.type = 'button';
    b.title = 'More';
    b.setAttribute('aria-label', 'More for ' + label);
    b.setAttribute('aria-haspopup', 'menu');
    b.innerHTML = DS().ic('more');
    b.addEventListener('click', function () { var r = b.getBoundingClientRect(); DS().menuAt(r.right, r.bottom + 4, items(), { trigger: b, align: 'right', label: label }); });
    return b;
  }

  // ─── Words ───
  function bytes(n) {
    if (n === null || n === undefined || !isFinite(n)) return '';
    if (n < 1024) return Math.round(n) + ' B';
    var u = ['KB', 'MB', 'GB', 'TB'], v = n / 1024, i = 0;
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    return (v >= 100 ? Math.round(v) : v.toFixed(1)) + ' ' + u[i];
  }
  function lasts(sec) {
    if (sec === null || sec === undefined || !isFinite(sec)) return '';
    var d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
    return d ? d + ' d ' + h + ' h' : h ? h + ' h ' + m + ' min' : m + ' min';
  }
  /** Past a limit only: under it a meter and a line are the plain grey. */
  function tone(p) { return p >= 85 ? 'bad' : p >= 60 ? 'warn' : ''; }
  function toneClass(p) { return tone(p) ? 'is-' + tone(p) : 'is-plain'; }
  function count(n, one, many) { return n + ' ' + (n === 1 ? one : many || one + 's'); }
  function system(h) { return [({ linux: 'Linux', win32: 'Windows', darwin: 'macOS' })[h.platform] || h.platform, h.release, h.arch].filter(Boolean).join(' '); }
  function left(ms, now) {
    var s = ms - now, d = Math.floor(s / 86400000), h = Math.floor(s / 3600000);
    if (s <= 0) return 'Ended';
    // Under an hour in minutes, never rounded up to an hour: someone is about to be locked out.
    return (d >= 1 ? count(d, 'day') : h >= 1 ? count(h, 'hour') : count(Math.max(1, Math.round(s / 60000)), 'minute')) + ' left';
  }
  function tokens(n) {
    n = Number(n) || 0;
    return n >= 1e6 ? Math.round(n / 1e5) / 10 + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(n);
  }
  /** "2M", "500k", "1,500,000" as a number; null when it is none. */
  function parseTokens(t) {
    var m = String(t || '').trim().toLowerCase().replace(/,/g, '').match(/^(\d+(?:\.\d+)?)\s*([km]?)$/);
    return m ? Math.round(parseFloat(m[1]) * (m[2] === 'm' ? 1e6 : m[2] === 'k' ? 1e3 : 1)) : null;
  }
  function tokenError(t) { return parseTokens(t) ? '' : 'Try something like 2M or 500k'; }
  function hoursOf(v) { return Number(v.amount) * (v.unit === 'hours' ? 1 : 24); }
  // "Sat 26 Dec, 10:00", whatever the browser's language: the same words as Android's CollabFmt.ends.
  function ends(ms) {
    var d = new Date(ms), two = function (n) { return String(n).padStart(2, '0'); };
    return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()] + ' ' + d.getDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()] + ', ' + two(d.getHours()) + ':' + two(d.getMinutes());
  }
  /** How long, in days or hours. tell(values): said on every change, for the day it ends. */
  function lastsFields(tell) {
    return [
      { name: 'amount', label: 'Access lasts', kind: 'number', min: 1, max: YEAR, value: 7, required: true, check: function (v, all) { if (tell) tell(all); return hoursOf(all) > YEAR ? 'At most 365 days' : ''; } },
      { name: 'unit', label: 'Days or hours', kind: 'select', value: 'days', options: [['days', 'Days'], ['hours', 'Hours']] },
    ];
  }

  function mount(root, ctx) {
    var P = null, S = { sys: null, net: [], tunnel: null, seq: 0, tasks: null, people: null, forwards: null, options: null, invite: null };

    async function call(path, method, body) {
      var o = method ? { method: method } : undefined;
      if (body !== undefined) { o.headers = { 'Content-Type': 'application/json' }; o.body = JSON.stringify(body); }
      var r = await ctx.apiFetch(path, o), d = await r.json().catch(function () { return null; });
      if (!d || d.ok === false || d.error) {
        var e = new Error((d && d.error) || 'the server answered ' + r.status);
        e.data = d || {};
        // A route this server does not have: 404 with no words of its own, or its last "Not found".
        e.missing = r.status === 404 && (!d || !d.error || d.error === 'Not found');
        throw e;
      }
      return d;
    }
    function people(body) { return call('/api/collaborators', 'POST', body); }

    // ─── The page ───
    function section(side, name, title, right) {
      var s = make('section', 'inf-sec inf-sec--' + name, side), body = make('div', 'inf-body');
      s.appendChild(DS().sect({ title: title, right: right }));
      s.appendChild(body);
      return body;
    }
    function build() {
      P = {};
      root.textContent = '';
      var v = make('div', 'ds ds-view', root);
      P.view = v;
      P.main = make('div', 'inf-main', v);
      var bar = make('div', 'ds-bar', P.main);
      make('span', 'ds-bar__t', bar, 'Info');
      P.up = make('span', 'ds-bar__meta', bar);
      var page = make('div', 'ds-page ds-page--wide', P.main), col = make('div', 'ds-page__col inf-col', page);
      var a = make('div', 'inf-side', col), b = make('div', 'inf-side', col);
      P.now = make('div', 'inf-now', section(a, 'now', 'Now'));
      P.wait = make('div', 'inf-wait', P.now, 'Reading the machine');
      P.tiles = {};
      P.logBody = section(a, 'log', 'Log', button('Open', 'ds-btn--ghost ds-btn--sm', openLog));
      P.pre = DS().pre({ label: 'Server log' });
      P.logBody.appendChild(P.pre);
      P.server = DS().kv([]);
      make('div', 'ds-card ds-card--list', section(b, 'server', 'This server')).appendChild(P.server);
      P.reclaim = section(b, 'reclaim', 'Reclaim space', P.total = make('span', ''));
      P.inviteBtn = button('Invite someone', 'ds-btn--ghost ds-btn--sm', function () { invite(); });
      P.people = section(b, 'people', 'Collaborators', P.inviteBtn);
      P.fwAdd = button('Add', 'ds-btn--ghost ds-btn--sm', addForward);
      P.forwards = section(b, 'forwards', 'Forwards', P.fwAdd);
      [P.reclaim, P.people, P.forwards].forEach(function (n) { n.appendChild(DS().loading('Loading')); });
      // The log on its own page.
      P.full = make('div', 'inf-full', v);
      P.full.hidden = true;
      var fb = make('div', 'ds-bar', P.full), back = make('button', 'ds-ib ds-bar__back', fb);
      back.type = 'button';
      back.title = 'Back';
      back.setAttribute('aria-label', 'Back to Info');
      back.innerHTML = DS().ic('arrow-left');
      back.addEventListener('click', closeLog);
      P.back = back;
      var cr = make('nav', 'ds-crumbs', fb);
      cr.setAttribute('aria-label', 'Where you are');
      make('span', 'ds-crumbs__cur', cr, 'Server log').setAttribute('aria-current', 'page');
      P.fullBody = make('div', 'inf-full__b', P.full);
      P.full.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.stopPropagation(); closeLog(); } });
    }

    // ─── Now ───
    function tile(name, k, kind) {
      var t = P.tiles[name];
      if (t) return t;
      hide(P.wait, true);
      t = P.tiles[name] = { el: make('div', 'ds-stat ds-stat--lg inf-tile inf-tile--' + name) };
      make('span', 'ds-stat__k', t.el, k);
      var v = make('span', 'ds-stat__v', t.el);
      t.v = make('span', '', v);
      t.of = make('span', 'ds-stat__of', v);
      if (name === 'cpu') t.cores = make('span', 'inf-cores', t.el);
      if (kind === 'meter') {
        t.meter = make('span', 'ds-mline inf-tile__m', t.el);
        t.meter.setAttribute('aria-hidden', 'true');
        t.fill = make('span', 'ds-mline__fill', t.meter);
      } else {
        t.svg = document.createElementNS(SVG, 'svg');
        t.svg.setAttribute('class', 'inf-line');
        t.svg.setAttribute('viewBox', '0 0 100 24');
        t.svg.setAttribute('preserveAspectRatio', 'none');
        t.svg.setAttribute('aria-hidden', 'true');
        t.el.appendChild(t.svg);
        t.path = [];
      }
      P.now.appendChild(t.el);
      return t;
    }
    function say(t, v, of) { put(t.v, v); put(t.of, of || ''); }
    function meter(t, pct) {
      pct = Math.max(0, Math.min(100, pct || 0));
      var w = pct.toFixed(1) + '%', c = 'ds-mline inf-tile__m' + (tone(pct) ? ' ds-mline--' + tone(pct) : '');
      if (t.w !== w) { t.w = w; t.fill.style.width = w; }
      if (t.meter.className !== c) t.meter.className = c;
    }
    function line(t, i, vals, max, cls) {
      var p = t.path[i];
      if (!p) { p = t.path[i] = document.createElementNS(SVG, 'path'); t.svg.appendChild(p); }
      attr(p, 'class', cls);
      var n = (vals || []).length, d = '';
      // One sample is not a line: nothing is drawn until there are two.
      if (n > 1 && max > 0) for (var j = 0; j < n; j++) d += (j ? 'L' : 'M') + (j / (n - 1) * 100).toFixed(1) + ' ' + (23 - Math.max(0, Math.min(1, vals[j] / max)) * 22).toFixed(1);
      attr(p, 'd', d);
    }
    function gone(name) { var t = P.tiles[name]; if (t) { t.el.remove(); delete P.tiles[name]; } }

    function stats(sys) {
      if (!sys) return;
      S.sys = sys;
      if (!P) return;
      var cpu = sys.cpu || {}, mem = sys.mem || {}, disk = sys.disk || {}, h = sys.history || {}, cores = cpu.cores || [], t;
      put(P.up, 'Up ' + lasts(sys.uptimeSec));
      t = tile('cpu', 'CPU');
      say(t, cpu.overall === null || cpu.overall === undefined ? '…' : Math.round(cpu.overall) + '%', cores.length ? 'of ' + count(cores.length, 'core') : '');
      while (t.cores.childNodes.length > cores.length) t.cores.removeChild(t.cores.lastChild);
      cores.forEach(function (c, i) {
        var b = t.cores.childNodes[i], p = Math.round(c || 0);
        if (!b) { b = make('span', 'inf-core', t.cores); b.__f = make('span', 'inf-core__f', b); }
        if (b.__p === p) return;
        b.__p = p;
        b.title = 'Core ' + (i + 1) + ', ' + p + '%';
        b.__f.style.height = p + '%';
      });
      line(t, 0, h.cpu, 100, toneClass(cpu.overall || 0));
      var pct = mem.total ? mem.used / mem.total * 100 : 0;
      t = tile('mem', 'Memory');
      say(t, bytes(mem.used), 'of ' + bytes(mem.total));
      line(t, 0, h.mem, 100, toneClass(pct));
      t = tile('disk', 'Disk', 'meter');
      say(t, bytes(disk.used), 'of ' + bytes(disk.total));
      meter(t, disk.total ? disk.used / disk.total * 100 : 0);
      if (mem.swapTotal > 0) {
        t = tile('swap', 'Swap', 'meter');
        say(t, bytes(mem.swapUsed), 'of ' + bytes(mem.swapTotal));
        meter(t, mem.swapUsed / mem.swapTotal * 100);
      } else gone('swap');
      // Windows has no load average and no traffic counters: no tile, not a 0 that looks measured.
      if (sys.load) {
        t = tile('load', 'Load', 'meter');
        say(t, sys.load.one.toFixed(2), sys.load.five.toFixed(2) + ' and ' + sys.load.fifteen.toFixed(2));
        attr(t.el, 'title', 'Over 1, 5 and 15 minutes');
        meter(t, sys.load.one / (cores.length || (sys.host || {}).cores || 1) * 100);
      } else gone('load');
      if (sys.net && sys.net.rxPerSec !== null && sys.net.rxPerSec !== undefined) {
        if (S.netAt !== sys.at) { S.netAt = sys.at; S.net.push([sys.net.rxPerSec, sys.net.txPerSec || 0]); if (S.net.length > KEEP) S.net.shift(); }
        t = tile('net', 'Traffic');
        say(t, bytes(sys.net.rxPerSec) + '/s', 'in, ' + bytes(sys.net.txPerSec) + '/s out');
        var top = S.net.reduce(function (m, x) { return Math.max(m, x[0], x[1]); }, 1024);
        line(t, 0, S.net.map(function (x) { return x[0]; }), top, 'is-in');
        line(t, 1, S.net.map(function (x) { return x[1]; }), top, 'is-out');
      }
      server();
    }

    // ─── This server ───
    function server() {
      if (!P) return;
      var p = ctx.project(), n = p ? ctx.counts() : null, t = S.tunnel, sys = S.sys || {}, h = sys.host || {};
      var rows = [];
      if (p) {
        rows.push({ k: 'Project', v: p.name || p.alias, words: true }, { k: 'Alias', v: p.alias }, { k: 'Path', v: p.path || '', copy: !!p.path },
          { k: 'Claude', v: n.chats ? count(n.chats, 'chat') : 'Not started', words: true },
          { k: 'Services', v: n.services ? n.running + ' of ' + n.services + ' running' : 'None', words: true });
      }
      if (t) {
        var keys = Object.keys(t.tunnels || {}), up = keys.some(function (k) { return t.tunnels[k].status === 'active'; });
        rows.push({ k: 'Tunnel', v: up ? 'Connected' : keys.length ? 'Connecting' : 'Not set up', words: true });
        if (t.tunnelUrl) rows.push({ k: 'Address', v: t.tunnelUrl, href: t.tunnelUrl, copy: true });
        // Set in Cloudflare, not here, and it has to be this port: what a "Bad gateway" is checked against.
        if (t.named && t.target) rows.push({ k: 'Cloudflare service', v: 'HTTP → ' + t.target, copy: t.target, title: 'In Cloudflare: Zero Trust, Networks, Tunnels, this tunnel, Public Hostname. Use 127.0.0.1, not localhost.' });
      }
      (sys.interfaces || []).forEach(function (i) {
        var a = i.addresses.map(function (x) { return x.address; });
        rows.push({ k: 'Network ' + i.name, v: a.join('  '), copy: a[0] });
      });
      if (h.hostname) {
        rows.push({ k: 'Host', v: h.hostname, copy: true }, { k: 'System', v: system(h), words: true },
          { k: 'Processor', v: [h.cores ? count(h.cores, 'core') : '', h.cpuModel].filter(Boolean).join(', '), words: true },
          { k: 'Crundi', v: 'Up ' + lasts(sys.processUptimeSec) + ', ' + bytes(sys.processRssBytes), words: true });
      }
      P.server.set(rows);
    }
    async function loadTunnel() { try { S.tunnel = await call('/api/tunnel'); } catch (e) { S.tunnel = null; } server(); }

    // ─── Reclaim space ───
    async function loadTasks() {
      try { S.tasks = (await call('/api/maintenance')).tasks || []; } catch (e) { fail(P.reclaim, S.tasks, e, loadTasks, 'the clean-ups', 'reclaiming space'); return; }
      var sig = JSON.stringify(S.tasks);
      if (P.taskSig === sig) return;
      P.taskSig = sig;
      P.reclaim.textContent = '';
      var total = S.tasks.reduce(function (n, t) { return n + (t.available ? t.bytes || 0 : 0); }, 0);
      put(P.total, total ? bytes(total) + ' can go' : '');
      if (!S.tasks.length) { P.reclaim.appendChild(DS().empty({ icon: 'trash', title: 'Nothing to reclaim here' })); return; }
      var card = make('div', 'ds-card ds-card--list', P.reclaim);
      S.tasks.forEach(function (t) {
        // Removing containers can free almost nothing and still be worth doing, so names count as much as bytes.
        var names = t.details || [], has = t.available && (t.bytes > 0 || names.length > 0), c = make('span', 'inf-act');
        make('span', 'inf-size', c, t.available ? bytes(t.bytes || 0) : '');
        var b = button(t.danger ? 'Remove' : 'Clear', 'ds-btn--sm' + (t.danger ? ' ds-btn--danger' : ''), function () { reclaim(t, names); });
        b.disabled = !has;
        b.setAttribute('aria-label', b.textContent + ' ' + t.label);
        c.appendChild(b);
        var r = DS().set({ label: t.label, desc: t.description, control: c, off: !has }), w = r.querySelector('.ds-set__w');
        if (t.elevated) make('span', 'ds-tag inf-tag', r.querySelector('.ds-set__l'), 'root');
        if (names.length) make('span', 'inf-names', w, 'Will remove: ' + names.join(', '));
        else if (!has) make('span', 'inf-names', w, t.available ? 'Nothing to remove' : (t.reason || 'It cannot run here'));
        card.appendChild(r);
      });
    }
    function reclaim(t, names) {
      DS().ask({
        title: (t.danger ? 'Remove ' : 'Clear ') + t.label.charAt(0).toLowerCase() + t.label.slice(1) + '?',
        body: t.description + (t.elevated ? ' It runs as root.' : ''), files: names, confirm: t.danger ? 'Remove' : 'Clear', danger: !!t.danger,
      }, {
        icon: 'trash',
        onOk: async function () {
          var d = await call('/api/maintenance', 'POST', { id: t.id });
          ctx.toast(d.freed === null || d.freed === undefined ? 'Done' : 'Freed ' + bytes(d.freed), 'success');
          loadTasks();
          ctx.polled();      // the disk's figure moves with it
        },
      });
    }

    // ─── Collaborators ───
    async function loadPeople() {
      var d;
      try { d = await call('/api/collaborators'); } catch (e) { fail(P.people, S.people, e, loadPeople, 'the collaborators', 'collaborators'); return; }
      S.people = d;
      // The time left is part of what is drawn; it is looked at again when the tab is opened or something is done.
      var now = Date.now(), sig = JSON.stringify([d.collaborators, d.sandbox, (d.collaborators || []).map(function (c) { return left(c.expiresAt, now); })]);
      if (P.peopleSig === sig) return;
      P.peopleSig = sig;
      var box = P.people, sb = d.sandbox || { ok: false, problems: ['The sandbox could not be checked'] }, by = {}, order = [];
      box.textContent = '';
      P.inviteBtn.disabled = !sb.ok;
      P.inviteBtn.title = sb.ok ? '' : 'Set up the sandbox first';
      if (!sb.ok) {
        // Without it a collaborator's shell reaches the whole machine, so nothing is handed out.
        var how = sb.canAutoFix ? '' : sb.supported === false ? ' Collaborators need Crundi on Linux.' : ' On the server run: sudo apt-get install -y bubblewrap socat';
        box.appendChild(DS().notice({
          tone: 'warn', text: 'The sandbox is not set up, so nobody can be invited and collaborators’ chats do not start. ' + (sb.problems || []).join('. ') + (sb.problems && sb.problems.length ? '.' : '') + how,
          action: sb.canAutoFix ? { label: 'Set up', onClick: setUp } : null,
        }));
      }
      (d.collaborators || []).forEach(function (c) {
        var k = c.telegram ? 'tg:' + c.telegram : 'pc:' + String(c.name).toLowerCase();
        if (!by[k]) { by[k] = { name: c.name, telegram: c.telegram, rows: [] }; order.push(by[k]); }
        by[k].rows.push(c);
      });
      if (!order.length) {
        if (sb.ok) box.appendChild(DS().empty({ icon: 'user-plus', title: 'Nobody else has access', body: 'Someone you invite sees only the projects you choose, in a working copy of their own.' }));
        return;
      }
      order.forEach(function (p) { box.appendChild(person(p, now)); });
    }
    function person(p, now) {
      var used = 0, lim = 0, sites = [], first = p.rows[0];
      p.rows.forEach(function (r) {
        used += r.tokensUsed || 0;
        lim = Math.max(lim, r.tokenLimit || 0);
        (r.allowedDomains || []).forEach(function (x) { if (sites.indexOf(x) < 0) sites.push(x); });
      });
      var full = lim > 0 && used >= lim, card = make('div', 'ds-card ds-card--list inf-person'), head = make('div', 'inf-person__h', card), w = make('div', 'inf-person__w', head);
      make('span', 'inf-person__n', w, p.name);
      make('span', 'inf-person__s', w, (p.telegram ? '@' + p.telegram : 'Passcode only') + ' · ' + tokens(used) + (lim ? ' of ' + tokens(lim) : '') + ' tokens' + (full ? ', limit reached' : ''));
      head.appendChild(more(p.name, function () {
        return [
          { label: 'New passcode', icon: 'key', run: function () { reissue(first); } },
          { label: lim ? 'Change the limit' : 'Set a limit', icon: 'bar-chart', run: function () { limit(first, lim); } },
          used ? { label: 'Reset the count', icon: 'rotate-ccw', run: function () { resetCount(first); } } : null,
        ].filter(Boolean);
      }));
      if (lim) {
        var m = make('span', 'ds-mline inf-person__m' + (full ? ' ds-mline--bad' : ''), card);
        m.setAttribute('aria-hidden', 'true');
        make('span', 'ds-mline__fill', m).style.width = Math.min(100, used / lim * 100).toFixed(1) + '%';
      }
      p.rows.forEach(function (r) {
        var row = make('div', 'ds-card__row inf-row', card), b = make('span', 'ds-card__rb', row);
        make('span', 'ds-card__rt', b, projectName(r.project));
        var s = make('span', 'ds-card__rs', b), br = make('span', 'ds-mono', s, r.branch || '');
        br.title = 'Their branch';
        make('span', 'inf-left' + (r.revoked || r.expired ? ' is-off' : ''), row, r.revoked ? 'Revoked' : left(r.expiresAt, now));
        row.appendChild(more(p.name + ' in ' + projectName(r.project), function () {
          return [
            { label: 'Extend', icon: 'clock', run: function () { extend(r); } },
            { label: 'Merge', icon: 'git-merge', run: function () { merge(r); } },
            r.revoked ? { label: 'Restore', icon: 'rotate-ccw', run: function () { act({ action: 'update', id: r.id, revoked: false }, r.name + ' has access to ' + projectName(r.project) + ' again'); } }
              : { label: 'Revoke', icon: 'slash', run: function () { revoke(r); } },
            '-',
            { label: 'Remove', icon: 'trash', danger: true, run: function () { remove(r); } },
          ];
        }));
      });
      if (sites.length) {
        var line2 = make('div', 'inf-sites', card);
        make('span', 'inf-sites__k', line2, 'Allowed sites');
        sites.sort().forEach(function (x) {
          var c = make('span', 'inf-site', line2), rm = null;
          make('span', 'ds-mono', c, x);
          rm = make('button', 'ds-ib ds-ib--row', c);
          rm.type = 'button';
          rm.title = 'Remove, from their next chat on';
          rm.setAttribute('aria-label', 'Remove ' + x + ' from their allowed sites');
          rm.innerHTML = DS().ic('x');
          rm.addEventListener('click', function () { rm.disabled = true; act({ action: 'removeDomain', id: first.id, host: x }, x + ' removed. Their next chat asks for it again').then(function (ok) { if (!ok) rm.disabled = false; }); });
        });
      }
      return card;
    }
    function projectName(alias) { var p = (ctx.projects() || []).filter(function (x) { return x.alias === alias; })[0]; return (p && p.name) || alias; }
    async function act(body, said) {
      try { await people(body); } catch (e) { ctx.toast(why(e), 'error'); return false; }
      if (said) ctx.toast(said, 'success');
      await loadPeople();
      return true;
    }
    function setUp() {
      return DS().ask({ title: 'Set up the sandbox?', body: 'It installs bubblewrap and socat on this server with sudo, and adds an AppArmor profile that lets bubblewrap make sandboxes. Collaborators’ shells then stay in their own working copy.', confirm: 'Set up' }, {
        onOk: async function () { await people({ action: 'sandboxSetup' }); ctx.toast('The sandbox is ready', 'success'); loadPeople(); },
      });
    }

    // Projects to choose from, in the form: a list of its own that scrolls, so forty projects do not push the buttons away.
    function projectList(chosen) {
      var el = make('div', 'ds-dlg__f'), l = make('div', 'ds-label', el, 'Projects'), box = make('div', 'inf-pick', el);
      l.id = 'inf-pick-l';
      box.setAttribute('role', 'group');
      box.setAttribute('aria-labelledby', l.id);
      (ctx.projects() || []).forEach(function (p) {
        var c = make('label', 'ds-check', box), i = make('input', 'ds-check__input', c), m = make('span', 'ds-check__box', c);
        i.type = 'checkbox';
        i.value = p.alias;
        i.checked = chosen.indexOf(p.alias) >= 0;
        m.innerHTML = DS().ic('check');
        make('span', 'ds-check__t', c, p.name || p.alias);
      });
      el.said = make('div', 'ds-dlg__d', el, 'Each has a working copy and a branch of its own.');
      el.chosen = function () { return [].map.call(box.querySelectorAll('input:checked'), function (i) { return i.value; }); };
      return el;
    }
    function invite(given, error) {
      var v0 = given || { name: '', telegram: '', amount: 7, unit: 'days', limit: '', projects: [] }, picks = projectList(v0.projects), git = null, got = null;
      var until = make('div', 'ds-dlg__d'), f = lastsFields(function (v) { put(until, untilText(v)); });
      f[0].value = v0.amount;
      f[1].value = v0.unit;
      // The day it ends, not only how many days: it follows what is typed.
      var extra = make('div', 'inf-extra');
      extra.appendChild(picks);
      DS().form({
        title: 'Invite someone', okLabel: 'Create access', required: 'name',
        intro: error || undefined,
        fields: [
          { name: 'name', label: 'Their name', value: v0.name, desc: 'They type this to sign in.' },
          { name: 'telegram', label: 'Telegram username (optional)', value: v0.telegram, desc: 'With it they can sign in with Telegram instead of a passcode.' },
          f[0], f[1],
          { name: 'limit', label: 'Token limit (optional)', value: v0.limit, placeholder: '2M or 500k', check: tokenError, desc: 'Over all their projects. Their chat stops when it is reached; you can change it later.' },
        ],
        extra: extra,
        onOk: async function (v) {
          var chosen = picks.chosen();
          v.projects = chosen;
          if (!chosen.length) return { ok: false, error: 'Choose at least one project' };
          try { got = { v: v, r: await people({ action: 'create', name: v.name.trim(), telegram: v.telegram.trim(), hours: hoursOf(v), projects: chosen, tokenLimit: v.limit.trim() ? parseTokens(v.limit) : 0 }) }; } catch (e) {
            // One project that is no repository yet: it is offered, not only refused.
            if (e.data.needsGit && e.data.needsGit.length === 1) { git = { v: v, alias: e.data.needsGit[0] }; return true; }
            return { ok: false, error: why(e) };
          }
          return true;
        },
      }).then(function () {
        // Once the form has closed: a dialog opened from inside onOk would sit over it and leave it open, and a
        // second press there made a second access.
        if (got) made(got.v, got.r);
        else if (git) setUpGit(git.v, git.alias);
      });
      lastsRow(until);
    }
    /** In the open form: "Access lasts" and its days or hours on one row, the day it ends right under them. */
    function lastsRow(under) {
      var dlg = document.querySelectorAll('.ds-dlg.is-open'), f = dlg[dlg.length - 1];
      var a = f && f.querySelector('[name="amount"]'), u = f && f.querySelector('[name="unit"]');
      var pa = a && a.closest('.ds-dlg__f'), pu = u && u.closest('.ds-dlg__f');
      if (!pa || !pu) return;
      var row = document.createElement('div');
      row.className = 'inf-lasts';
      pa.parentNode.insertBefore(row, pa);
      row.appendChild(pa);
      row.appendChild(pu);
      if (under) row.parentNode.insertBefore(under, row.nextSibling);
    }
    function untilText(v) {
      var h = hoursOf(v);
      return h >= 1 && h <= YEAR ? 'Ends ' + ends(Date.now() + h * 3600000) + '. You can extend or revoke it at any time.' : '';
    }
    function made(v, r) {
      var rows = r.collaborators || [];
      loadPeople();
      if (r.failed && r.failed.length) ctx.toast(r.failed.join('; '), 'error');
      if (r.passcode) passcode({ title: 'Access for ' + v.name.trim(), name: v.name.trim(), code: r.passcode, projects: rows.map(function (c) { return projectName(c.project); }), until: rows[0] ? ends(rows[0].expiresAt) : '' });
      else if (r.sharesExisting) ctx.toast('Added to the access they have. Their passcode is unchanged', 'success');
    }
    async function setUpGit(v, alias) {
      var p;
      try { p = await people({ action: 'gitPreview', project: alias }); } catch (e) { invite(v, why(e)); return; }
      if (p.alreadyGit) { again(); return; }
      var done = false, risky = p.risky || [], out = (p.excluded || []).map(function (x) { return x.path + ' (' + x.why + ')'; });
      await DS().ask({
        title: 'Set up Git in ' + projectName(alias) + '?',
        body: 'A collaborator works on a branch of their own, so the project needs Git. The first commit has what is in the folder now: ' + (p.truncated ? 'over 20,000 files' : count(p.files, 'file')) + ', ' + bytes(p.bytes) + '.'
          + (risky.length ? ' These look private and would be committed. Move or delete them first if you do not want that:' : ''),
        files: risky.map(function (x) { return { file: x.path, size: x.why }; }),
        note: [out.length ? 'Kept out of Git: ' + out.join(', ') + '.' : '', p.ignoring && p.ignoring.length ? 'Folders left out: ' + p.ignoring.join(', ') + '.' : '',
          p.wouldWriteIgnore ? 'A .gitignore is written first, so dependencies, build output and secrets stay out.' : 'It has a .gitignore, so Git decides what goes in.'].filter(Boolean).join(' '),
        confirm: 'Set up Git and share',
      }, { icon: 'git-branch', onOk: async function () { await people({ action: 'initGit', project: alias }); done = true; } });
      if (done) again(); else invite(v);
      async function again() {
        try { made(v, await people({ action: 'create', name: v.name.trim(), telegram: v.telegram.trim(), hours: hoursOf(v), projects: v.projects, tokenLimit: v.limit.trim() ? parseTokens(v.limit) : 0 })); } catch (e) { invite(v, why(e)); }
      }
    }
    /** The one time it is seen: it is stored hashed. */
    function passcode(o) {
      var url = location.origin, w = make('div', 'inf-pass');
      w.appendChild(DS().kv([{ k: 'Sign in at', v: url, copy: true }, { k: 'Name', v: o.name, copy: true }, { k: 'Passcode', v: o.code, copy: true },
        o.projects && o.projects.length ? { k: 'Projects', v: o.projects.join(', '), words: true } : null, o.until ? { k: 'Ends', v: o.until, words: true } : null]));
      make('p', 'ds-dlg__p', w, 'The passcode is shown only now. It cannot be looked up later, only replaced with a new one.');
      var words = ['Crundi access for ' + o.name, '', 'Sign in: ' + url, 'Name: ' + o.name, 'Passcode: ' + o.code,
        o.projects && o.projects.length ? 'Projects: ' + o.projects.join(', ') : null, o.until ? 'Access ends: ' + o.until : null,
        '', 'Open the link, choose "I was invited to a project", and use the name and passcode above.'].filter(function (x) { return x !== null; }).join('\n');
      var all = button('Copy everything', '', function () { DS().copy(words); });
      all.insertAdjacentHTML('afterbegin', DS().ic('copy'));
      w.appendChild(all);
      DS().form({ title: o.title, fields: [], cancel: 'Done', noOk: true, extra: w });
    }
    function reissue(c) {
      var r = null;
      DS().ask({ title: 'Make a new passcode for ' + c.name + '?', body: 'The one they have stops working.', confirm: 'New passcode' }, {
        icon: 'key', onOk: async function () { r = await people({ action: 'reissue', id: c.id }); loadPeople(); },
      }).then(function () {
        if (!r) return;
        // Their projects and when their access ends, as a new invite says them: in the card and in Copy everything.
        var mine = ((S.people && S.people.collaborators) || []).filter(function (x) { return x.name === c.name && !x.revoked; });
        passcode({ title: 'New passcode for ' + c.name, name: r.name || c.name, code: r.passcode, projects: mine.map(function (x) { return projectName(x.project); }), until: c.expiresAt ? ends(c.expiresAt) : '' });
      });
    }
    function limit(c, now) {
      DS().form({
        title: 'Token limit for ' + c.name, okLabel: 'Save',
        fields: [{ name: 'limit', label: 'Tokens', value: now ? tokens(now) : '', placeholder: '2M or 500k', check: tokenError, desc: 'Over all their projects. Empty: no limit.' }],
        onOk: async function (v) { await people({ action: 'setLimit', id: c.id, tokenLimit: v.limit.trim() ? parseTokens(v.limit) : 0 }); loadPeople(); return true; },
      });
    }
    function resetCount(c) {
      DS().ask({ title: 'Reset the count for ' + c.name + '?', body: 'Their tokens are counted from 0 again.', confirm: 'Reset' }, { onOk: async function () { await people({ action: 'resetUsage', id: c.id }); loadPeople(); } });
    }
    function extend(r) {
      var until = make('div', 'ds-dlg__d');
      DS().form({
        title: 'Extend ' + r.name + ' in ' + projectName(r.project), okLabel: 'Extend', fields: lastsFields(function (v) { put(until, untilText(v)); }),
        onOk: async function (v) {
          await people({ action: 'update', id: r.id, hours: hoursOf(v) });
          loadPeople();
          return true;
        },
      });
      lastsRow(until);
    }
    async function merge(r) {
      var p, branch = r.branch || 'their branch';
      try { p = await people({ action: 'mergePreview', id: r.id }); } catch (e) { ctx.toast(why(e), 'error'); return; }
      if (p.clean && !p.commits) { ctx.toast(r.name + ' has no new commits to merge'); return; }
      DS().ask({
        title: 'Merge ' + r.name + ' into ' + p.target + '?', body: count(p.commits, 'commit') + ' from ' + (p.branch || branch) + ' in ' + projectName(r.project) + '.',
        conflicts: p.clean ? null : p.conflicts, confirm: 'Merge',
      }, {
        icon: 'git-merge',
        // Said once the question is up: it takes no error before that.
        bind: function (h) { if (!p.clean) Promise.resolve().then(function () { h.error('It cannot be merged yet. Ask them to rebase onto ' + p.target + ' and settle these first'); }); },
        onOk: async function () { var d = await people({ action: 'merge', id: r.id }); ctx.toast('Merged ' + d.merged + ' into ' + d.into, 'success'); loadPeople(); },
      });
    }
    function revoke(r) {
      DS().ask({ title: 'Revoke ' + r.name + ' in ' + projectName(r.project) + '?', body: 'They lose access now and their chats there close. Their working copy and branch stay, and you can restore the access.', confirm: 'Revoke', danger: true }, {
        icon: 'slash', onOk: async function () { await people({ action: 'revoke', id: r.id }); loadPeople(); },
      });
    }
    function remove(r) {
      DS().ask({ title: 'Remove ' + r.name + ' from ' + projectName(r.project) + '?', body: 'Their access ends and their working copy is deleted: what they did not commit is lost. Commits not merged yet stay on their branch.', confirm: 'Remove', danger: true }, {
        icon: 'trash', onOk: async function () { await people({ action: 'remove', id: r.id }); loadPeople(); },
      });
    }

    // ─── Forwards ───
    // Grouped by what is behind each, as Android's Info and Docker's Forwards view: from GET /api/docker/forwards,
    // when Docker answers; without it one plain list. The groups and their words are crundi-forward-form.js's.
    async function loadForwards() {
      try {
        var d = await call('/api/forwards');
        S.forwards = d.forwards || [];
        if (!S.options) S.options = await call('/api/forwards/options').catch(function () { return null; });
        var b = await call('/api/docker/forwards').catch(function () { return null; });
        S.behind = {};
        ((b && b.forwards) || []).forEach(function (x) { if (x && x.host) S.behind[x.host] = x; });
      } catch (e) { fail(P.forwards, S.forwards, e, loadForwards, 'the forwards', 'forwards'); return; }
      var sig = JSON.stringify([S.forwards, S.behind]);
      if (P.fwSig === sig) return;
      P.fwSig = sig;
      P.forwards.textContent = '';
      if (!S.forwards.length) { P.forwards.appendChild(DS().empty({ icon: 'share', title: 'No forwards', body: 'A forward reaches a port on this machine by name, through Crundi: for a container, or for anything else listening here.', actions: [{ label: 'Add a forward', icon: 'plus', onClick: addForward }] })); return; }
      var groups = (window.CrundiForwardForm && window.CrundiForwardForm.GROUPS) || [];
      var by = {}, plain = [];
      S.forwards.forEach(function (f) {
        var st = S.behind[f.host] && S.behind[f.host].state, g = groups.filter(function (x) { return x.state === st; })[0];
        if (g) (by[g.state] = by[g.state] || []).push(f); else plain.push(f);
      });
      var lists = groups.filter(function (g) { return by[g.state]; }).map(function (g) { return { g: g, rows: by[g.state] }; });
      if (plain.length) lists.push({ g: { state: '', title: 'Forwards', help: '', dot: 'idle' }, rows: plain });
      lists.forEach(function (l) {
        // Without Docker's word there is one plain list, with no heads.
        if (l.g.state || lists.length > 1) {
          var h = make('div', 'ds-sect inf-fgroup', P.forwards), tg = make('span', 'ds-sect__tg', h);
          make('span', 'ds-sect__t', tg, l.g.title);
          make('span', 'ds-sect__n', tg, String(l.rows.length));
          if (l.g.help) make('p', 'inf-fhelp', P.forwards, l.g.help);
        }
        var card = make('div', 'ds-card ds-card--list', P.forwards);
        l.rows.forEach(function (f) { forwardRow(card, f, S.behind[f.host], l.g); });
      });
    }
    function forwardRow(card, f, d, g) {
      var url = f.url || '', ctr = d && d.container;
      var row = make('div', 'ds-card__row inf-fwd', card);
      make('span', 'ds-card__ric', row).appendChild(make('span', 'ds-dot ds-dot--' + (ctr && ctr.health === 'unhealthy' ? 'warn' : g.dot || 'idle')));
      var b = make('span', 'ds-card__rb', row), t = make('span', 'ds-card__rt', b);
      make('span', '', t, f.host);
      if (f.public) { var tag = make('span', 'ds-tag inf-tag', t, 'public'); tag.title = 'Open to anyone with the address, without signing in to Crundi'; }
      make('span', 'ds-card__rs', b, ['port ' + f.port, f.mode === 'path' ? 'path' : 'subdomain', f.project ? projectName(f.project) : '', f.description || ''].filter(Boolean).join(' · '));
      // The address and the container, as tags.
      var tags = make('span', 'inf-ftags', b);
      if (url) {
        var a = make('a', 'ds-tag inf-ftag inf-ftag--link', tags, url.replace(/^https?:\/\//, ''));
        a.href = url; a.target = '_blank'; a.rel = 'noopener'; a.title = 'Open ' + url;
      }
      if (ctr) make('span', 'ds-tag inf-ftag' + (ctr.running && ctr.health !== 'unhealthy' ? '' : ' inf-ftag--bad'), tags, ctr.name + (ctr.health === 'unhealthy' ? ' · unhealthy' : ctr.running ? '' : ' · stopped'));
      if (!tags.firstChild) tags.remove();
      make('span', 'inf-left', row, f.watch ? 'watched' : '');
      row.appendChild(more(f.host, function () {
        return [
          { label: 'Open', icon: 'external-link', off: !url, desc: url ? '' : 'It has no address yet', run: function () { window.open(url, '_blank', 'noopener'); } },
          { label: 'Copy the address', icon: 'copy', off: !url, run: function () { DS().copy(new URL(url, location.href).href); } },
          { label: f.watch ? 'Stop warning' : 'Warn me if it goes down', icon: 'bell', run: function () { watchForward(f); } },
          { label: 'Project', icon: 'folder', value: f.project ? projectName(f.project) : 'None', run: function () { forwardProject(f); } },
          '-',
          { label: 'Remove', icon: 'trash', danger: true, run: function () { removeForward(f); } },
        ];
      }));
    }
    async function watchForward(f) {
      try { await call('/api/forwards/' + encodeURIComponent(f.host), 'PATCH', { watch: !f.watch }); }
      catch (e) { ctx.toast(e.message, 'error'); }
      await loadForwards();
    }
    // `now`: the one it has, kept in the list when it is no longer among them (or Save would take it away without a word).
    function projectOptions(now) {
      var l = [['', 'None']].concat((ctx.projects() || []).map(function (p) { return [p.alias, p.name || p.alias]; }));
      return now && !l.some(function (x) { return x[0] === now; }) ? l.concat([[now, now]]) : l;
    }
    function forwardProject(f) {
      DS().form({
        title: 'Project of ' + f.host, okLabel: 'Save',
        fields: [{ name: 'project', label: 'Project', kind: 'select', value: f.project || '', options: projectOptions(f.project) }],
        onOk: async function (v) { await call('/api/forwards/' + encodeURIComponent(f.host), 'PATCH', { project: v.project }); await loadForwards(); return true; },
      });
    }
    function removeForward(f) {
      DS().ask({ title: 'Remove ' + f.host + '?', body: 'Its address stops working. What runs on port ' + f.port + ' is not touched.', confirm: 'Remove', danger: true }, {
        icon: 'trash', onOk: async function () { await call('/api/forwards/' + encodeURIComponent(f.host), 'DELETE'); await loadForwards(); },
      });
    }
    function addForward() {
      if (!window.CrundiForwardForm) return;
      var p = ctx.project();
      // The shared add-forward form (crundi-forward-form.js), as Services and Docker add one.
      window.CrundiForwardForm.open({
        apiFetch: ctx.apiFetch, options: S.options, projects: projectOptions().slice(1), project: (p && p.alias) || '',
        done: function () { loadForwards(); },
      });
    }

    // ─── The log ───
    function kindOf(l) { return l.level === 'error' ? 'err' : l.level === 'warn' ? 'warn' : ''; }
    // On a 24-hour clock, as every time in Crundi.
    function clock(ms) { var d = new Date(ms), two = function (n) { return String(n).padStart(2, '0'); }; return two(d.getHours()) + ':' + two(d.getMinutes()) + ':' + two(d.getSeconds()); }
    function lineOf(l) { return clock(l.time) + '  ' + l.text + '\n'; }
    async function loadLog() {
      var seq = ++S.seq;
      S.wait = [];           // what comes in while it is read goes after it
      try {
        var d = await call('/api/server-logs');
        if (seq !== S.seq) return;
        var run = '', kind = '', all = d.logs || [], last = all.length ? all[all.length - 1].time : 0;
        // The same lines as are shown: left as they are, with their scroll and any selection in them.
        if (P.pre.all() !== all.map(lineOf).join('')) {
          P.pre.clear();
          all.forEach(function (l) { var k = kindOf(l); if (k !== kind && run) { P.pre.append(run, kind); run = ''; } kind = k; run += lineOf(l); });
          P.pre.append(run, kind);
          P.pre.toEnd();
        }
        var late = S.wait;
        S.wait = null;
        late.forEach(function (l) { if (l.time > last) log(l); });
      } catch (e) {
        if (seq !== S.seq) return;
        S.wait = null;
        if (!P.pre.all()) P.pre.append('The log could not be read: ' + why(e) + '\n', 'err');
      }
    }
    function log(l) { if (!P) return; if (S.wait) S.wait.push(l); else P.pre.append(lineOf(l), kindOf(l)); }
    function openLog() {
      P.pre.classList.add('ds-pre--fill');
      P.fullBody.appendChild(P.pre);
      P.main.hidden = true;
      P.full.hidden = false;
      P.pre.toEnd();
      P.back.focus();
    }
    function closeLog() {
      P.pre.classList.remove('ds-pre--fill');
      P.logBody.appendChild(P.pre);
      P.full.hidden = true;
      P.main.hidden = false;
      P.pre.toEnd();
      P.logBody.parentNode.querySelector('.ds-btn').focus({ preventScroll: true });
    }

    /** What did not load says so in its place ("Could not load the forwards: …", Retry); what is shown already stays,
     *  with a message. A part this server does not have says that, once, in its place. */
    function fail(box, had, e, again, things, thing) {
      if (e.missing) {
        if (box.__missing) return;
        box.__missing = true;
        box.textContent = '';
        box.appendChild(DS().empty({ icon: 'server', title: 'This server does not support ' + thing, body: 'Update the server to use it.' }));
        return;
      }
      box.__missing = false;
      if (had) { ctx.toast('Could not load ' + things + ': ' + why(e), 'error'); return; }
      box.textContent = '';
      box.appendChild(DS().failed('Could not load ' + things + ': ' + why(e), again));
    }

    function live() { if (!P) return; ctx.subscribe(); loadLog(); }
    function load() {
      if (!P) build();
      if (S.sys) stats(S.sys); else server();
      loadTunnel();
      loadTasks();
      loadPeople();
      loadForwards();
      live();
    }
    // Opened: the log at its newest line. A refresh (load) keeps where it was scrolled to.
    function show() { load(); P.pre.toEnd(); }
    return { load: load, show: show, stats: stats, log: log, live: live, project: server };
  }

  window.CrundiInfo = { mount: mount, bytes: bytes, tokens: tokens, parseTokens: parseTokens, left: left };
})();
