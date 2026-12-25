/**
 * crundi-schedule.js — the Schedule tab (docs/build/redesign-7c.md, 3.5), on the design system (src/design-system/schedule.css).
 *
 *   CrundiSchedule.mount(host, opts) -> { root, load(), back(), editing(), destroy() }
 *   opts: apiFetch(url, init), project() -> the open project's alias or '', projects() -> [{ alias, name, path }],
 *         statusLabel(status) -> a board column's name, toast(words, kind), origin (the page's, for a webhook's address).
 *
 * The list: a bar with the project filter and Add; a row a schedule (a dot, its name and when, what it does and the
 * prompt's first line, the project when all are shown, its switch and "…"). Edit opens a page over the list (Back is
 * Cancel). Its fields write into the draft as one types, so a part drawn again (a segment, a condition) loses nothing.
 * load() again (the server's "schedule" event) writes only the rows that changed; nothing here runs while it is still.
 */
(function () {
  'use strict';

  var MODELS = ['opus', 'sonnet', 'haiku', 'fable', 'mythos'];
  var EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
  var DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var DAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var WEEK = [1, 2, 3, 4, 5, 6, 0];          // the row of days, Monday first
  var OPS = [['below', 'is below'], ['above', 'is above'], ['equal', 'is']];

  function D() { return window.CrundiDS; }
  function el(tag, cls, parent, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    if (parent) parent.appendChild(n);
    return n;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function ib(name, label, cls, onClick) {
    var b = el('button', 'ds-ib' + (cls ? ' ' + cls : ''));
    b.type = 'button';
    b.title = label;
    b.setAttribute('aria-label', label);
    b.innerHTML = D().ic(name);
    if (onClick) b.addEventListener('click', onClick);
    return b;
  }
  function btn(label, name, cls, onClick) {
    var b = el('button', 'ds-btn ds-btn--sm' + (cls ? ' ' + cls : ''));
    b.type = 'button';
    if (name) b.innerHTML = D().ic(name);
    el('span', '', b, label);
    if (onClick) b.addEventListener('click', onClick);
    return b;
  }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function firstLine(s) { var l = String(s || '').split(/\r?\n/).map(function (x) { return x.trim(); }).filter(Boolean); return l[0] || ''; }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }

  // ─── Words ───
  function dateOf(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
  }
  function dateWords(s) {
    var d = dateOf(s);
    if (!d) return '';
    return DAY_SHORT[d.getDay()] + ' ' + D().dateText(d, { clock: false, today: true });
  }
  /** A one-time run whose time has gone by: it does not run. */
  function past(w) {
    if (!w || w.mode !== 'once' || !w.date || !w.time) return false;
    var d = dateOf(w.date), t = String(w.time).split(':');
    if (!d) return false;
    d.setHours(Number(t[0]) || 0, Number(t[1]) || 0, 0, 0);
    return d.getTime() < Date.now() - 60000;
  }
  /** "Every weekday at 09:00", "Mon, Wed, Fri at 09:00", "Once, Thu 24 Dec at 23:00", "When called". */
  function whenWords(w) {
    if (w && w.mode === 'webhook') return 'When called';
    if (!w || !w.time) return 'No time set';
    if (w.mode === 'once') return dateWords(w.date) ? 'Once, ' + dateWords(w.date) + ' at ' + w.time + (past(w) ? ', past' : '') : 'Once, no date set';
    var days = (Array.isArray(w.days) ? w.days : []).map(Number).filter(function (d, i, a) { return d >= 0 && d < 7 && d % 1 === 0 && a.indexOf(d) === i; }).sort();
    var at = ' at ' + w.time, key = days.join('');
    if (!days.length) return 'No days chosen';
    if (days.length === 7) return 'Every day' + at;
    if (key === '12345') return 'Every weekday' + at;
    if (key === '06') return 'Weekends' + at;
    if (days.length === 1) return 'Every ' + DAY_LONG[days[0]] + at;
    return WEEK.filter(function (d) { return days.indexOf(d) >= 0; }).map(function (d) { return DAY_SHORT[d]; }).join(', ') + at;
  }
  function doesWords(a, services) {
    a = a || {};
    var bits;
    if (a.kind === 'agent') {
      bits = ['Agent', a.model, a.effort ? a.effort + ' effort' : '', a.mode === 'skip' ? 'skips permissions' : '',
        a.session === 'continue' ? 'continues the last session' : a.session === 'resume' ? 'resumes ' + (String(a.sessionId || '').slice(0, 8) || 'a session') : ''];
      return bits.filter(Boolean).join(' · ');
    }
    if (a.kind === 'chat') {
      bits = ['Background chat', a.model, a.effort ? a.effort + ' effort' : '', a.mode === 'skip' ? 'skips permissions' : '', a.session === 'resume' ? 'one ongoing chat' : ''];
      return bits.filter(Boolean).join(' · ');
    }
    if (a.kind === 'command') return 'Runs ' + (a.command || 'a command');
    if (a.kind === 'service') {
      var s = (services || []).filter(function (x) { return x.key === a.serviceKey; })[0];
      var name = (s && s.name) || String(a.serviceKey || '').split(':').pop() || 'a service';
      return a.op === 'stop' ? 'Stops ' + name + ' if it is running' : a.op === 'toggle' ? 'Starts or stops ' + name : 'Starts ' + name + ' if it is stopped';
    }
    return '';
  }
  function condWords(c, statusLabel) {
    var op = { below: 'below', above: 'above', equal: 'at' }[c.op] || 'below';
    if (c.type === 'usage') return (c.metric === 'week' ? 'weekly' : '5h') + ' usage ' + op + ' ' + (c.value || 0) + '%';
    if (c.type === 'terminals') return 'open terminals ' + op + ' ' + (c.value || 0);
    if (c.type === 'kanban') return c.todoId ? 'a subtask is ' + (c.status || 'done') : c.status ? 'a card is ' + String((statusLabel && statusLabel(c.status)) || c.status).toLowerCase() : 'a card, no status chosen';
    return '';
  }
  // A schedule's time, from the condition of the older form when it has no `when` of its own.
  function whenOf(s) {
    if (s.when && (s.when.time || s.when.mode === 'webhook')) return s.when;
    var t = (s.conditions || []).filter(function (c) { return c.type === 'time'; })[0];
    if (t && t.at) return { mode: 'recurring', days: [0, 1, 2, 3, 4, 5, 6], time: t.at };
    return s.when || null;
  }
  function defaults(project) {
    return {
      id: null, name: '', project: project || '', enabled: true,
      action: { kind: 'agent', agent: 'claude', mode: 'normal', model: '', effort: '', session: 'new', sessionId: '', prompt: '', command: '', cwd: '', serviceKey: '', op: 'start' },
      when: { mode: 'recurring', time: '09:00', date: '', days: [0, 1, 2, 3, 4, 5, 6] },
      conditions: [],
      webhook: { auth: 'key', signatureHeader: 'x-crundi-signature', timestampHeader: '', idempotency: '' },
    };
  }
  function draftOf(s) {
    var d = clone(s), base = defaults(s.project);
    d.action = Object.assign(base.action, d.action || {});
    if (d.action.mode !== 'skip') d.action.mode = 'normal';
    d.when = Object.assign(base.when, whenOf(d) || {});
    d.conditions = (d.conditions || []).filter(function (c) { return c.type !== 'time'; });
    d.webhook = Object.assign(base.webhook, d.webhook || {});
    return d;
  }

  // ─── Small parts ───
  function seg(list, value, onPick, label, cls) {
    var g = el('div', 'ds-seg' + (cls ? ' ' + cls : ''));
    g.setAttribute('role', 'radiogroup');
    g.setAttribute('data-ds-roving', '');
    if (label) g.setAttribute('aria-label', label);
    list.forEach(function (x) {
      var b = el('button', 'ds-seg__item', g, x[1]);
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('data-k', (label || '') + ':' + x[0]);
      var on = x[0] === value;
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
      b.addEventListener('click', function () { if (x[0] !== value) onPick(x[0]); });
    });
    return g;
  }
  function switchEl(on, label, onChange) {
    var b = el('button', 'ds-switch');
    b.type = 'button';
    b.setAttribute('role', 'switch');
    b.setAttribute('aria-label', label);
    b.title = label;
    el('span', 'ds-switch__knob', b);
    b.set = function (v) { b.setAttribute('aria-checked', v ? 'true' : 'false'); };
    b.get = function () { return b.getAttribute('aria-checked') === 'true'; };
    b.set(on);
    b.addEventListener('click', function (e) {
      e.stopPropagation();
      if (b.__busy) return;
      var want = !b.get();
      b.set(want);
      b.__busy = true;
      Promise.resolve(onChange(want)).then(function (r) { b.__busy = false; if (r === false) b.set(!want); }, function () { b.__busy = false; b.set(!want); });
    });
    return b;
  }
  // What was chosen is no longer there (a deleted service, card, project): it stays in the list under its own words, so what
  // Save would keep is what is shown, and check() asks for another. gone(list, value) tells the two apart.
  function gone(options, value) { return !!value && !options.some(function (o) { return o[0] === value; }); }
  function withGone(options, value) { return gone(options, value) ? [[value, 'No longer there']].concat(options) : options; }
  // Focus stays on the same control (by its data-k) when a part is drawn again under it.
  function keepFocus(box, fn) {
    var a = document.activeElement, k = a && box.contains(a) ? a.getAttribute('data-k') : null;
    fn();
    if (k) { var n = box.querySelector('[data-k="' + k.replace(/"/g, '') + '"]'); if (n) n.focus(); }
  }

  function mount(host, opts) {
    opts = opts || {};
    var api = opts.apiFetch || function (u, i) { return fetch(u, i); };
    var say = function (t, kind) { if (opts.toast) opts.toast(t, kind); else if (window.CrundiToast) window.CrundiToast.show(t, kind); };
    var origin = opts.origin || location.origin;
    var statusLabel = function (s) { return (opts.statusLabel && opts.statusLabel(s)) || s; };
    var curProject = function () { return (opts.project && opts.project()) || ''; };
    var projects = function () { return (opts.projects && opts.projects()) || []; };
    var projOf = function (alias) { var a = String(alias || '').toLowerCase(); return projects().filter(function (p) { return String(p.alias).toLowerCase() === a; })[0] || null; };
    var projName = function (alias) { var p = projOf(alias); return p ? p.name || p.alias : alias || ''; };

    var root = el('div', 'ds ds-view sch-view');
    host.appendChild(root);
    var dead = false;               // taken off the page

    // ═══ The list ═══
    var listV = el('div', 'sch-v', root);
    var bar = el('div', 'ds-bar sch-bar', listV);
    el('span', 'ds-bar__t sch-bar__t', bar, 'Schedule');
    var all = false, filterFor = null;
    var filter = D().select({ size: 28, label: 'Show', options: [['all', 'All projects']], value: 'all', cls: 'sch-filter' });
    filter.addEventListener('change', function () { all = filter.value === 'all'; load(); });
    bar.appendChild(filter);
    el('span', 'ds-bar__sp', bar);
    bar.appendChild(btn('Add', 'plus', 'ds-btn--primary', function () { edit(null); }));
    var page = el('div', 'ds-page ds-page--list sch-page', listV);
    var col = el('div', 'ds-page__col sch-col', page);
    var noteEl = el('div', 'sch-notice', col);
    var listEl = el('div', 'sch-list', col);
    listEl.setAttribute('role', 'list');

    var rows = null, services = [], err = null, shownFor = null, seen = '', loadT = null, gen = 0, shownAll = false;
    var made = {};    // id -> { sig, node }

    function syncFilter(p) {
      if (filterFor === p) return;
      filterFor = p;
      if (!p) { all = true; filter.hidden = true; return; }
      filter.hidden = false;
      filter.setOptions([['here', projName(p)], ['all', 'All projects']], all ? 'all' : 'here');
    }
    function find(id) { return (rows || []).filter(function (s) { return s.id === id; })[0] || null; }
    function load() {
      if (dead) return Promise.resolve();
      var p = curProject();
      syncFilter(p);
      var q = !all && p ? '?project=' + encodeURIComponent(p) : '', my = ++gen;
      // Another project, or all of them: the rows on screen are not this one's.
      if (shownFor !== null && shownFor !== q) { rows = null; err = null; seen = ''; made = {}; clear(noteEl); clear(listEl); }
      shownFor = q;
      if (rows === null && !err && !loadT) loadT = setTimeout(function () { loadT = null; if (rows === null && !err && !dead) { clear(listEl); listEl.appendChild(D().loading('Loading schedules')); } }, 200);
      return Promise.resolve().then(function () { return api('/api/schedules' + q); }).then(function (r) { return D().answer(r, 'schedules'); }).then(function (d) {
        if (my !== gen || dead) return;
        if (!d || !d.ok) throw new Error((d && d.error) || 'The server said no');
        rows = d.schedules || [];
        services = d.services || [];
        shownAll = !q;
        err = null;
        draw();
        if (draft) stillThere();
      }).catch(function (e) {
        if (my !== gen || dead) return;
        err = e && e.message ? e : new Error('The server did not answer');
        draw();
      });
    }

    function rowSig(s, showProj) {
      return JSON.stringify([s.id, s.name, s.enabled, s.project, s.action, whenOf(s), past(whenOf(s)), s.conditions, s.lastRun, showProj, doesWords(s.action, services), projName(s.project)]);
    }
    function ranWords(at) {
      var t = new Date(at);
      if (isNaN(t.getTime())) return '';
      var now = new Date();
      if (t.toDateString() === now.toDateString()) return ['Ran ', { mono: pad(t.getHours()) + ':' + pad(t.getMinutes()) }];
      return 'Ran ' + (new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).toDateString() === t.toDateString() ? 'yesterday' : D().dateText(t, { clock: false }));
    }
    function rowEl(s, showProj) {
      var on = !!s.enabled, a = s.action || {};
      var conds = (s.conditions || []).filter(function (c) { return c.type !== 'time'; }).map(function (c) { return condWords(c, statusLabel); }).filter(Boolean);
      var when = whenWords(whenOf(s)) + (conds.length ? ', if ' + conds.join(' and ') : '');
      var prompt = a.kind === 'agent' || a.kind === 'chat' ? firstLine(a.prompt) : '';
      var does = doesWords(a, services) + (prompt ? ' · ' + prompt : '');
      var item = el('div', 'sch-item');
      item.setAttribute('role', 'listitem');
      item.setAttribute('data-id', s.id);
      var r = D().lrow({ dot: on && !past(whenOf(s)) ? 'ok' : 'idle', name: s.name || 'Untitled', note: when, sub: does, rt: s.lastRun ? [ranWords(s.lastRun)] : null, off: !on,
        title: (s.name || 'Untitled') + '\n' + when + '\n' + does, label: (s.name || 'Untitled') + ', ' + (on ? 'on' : 'off') + ', ' + when, onClick: function () { edit(s.id); } });
      r.addEventListener('contextmenu', function (e) { e.preventDefault(); rowMenu(s, null, e.clientX, e.clientY); });
      item.appendChild(r);
      if (!on) item.className += ' is-off';
      var end = el('span', 'sch-item__end', item);
      if (showProj) {
        el('span', 'ds-tag sch-tag', end, projName(s.project)).title = 'Project: ' + projName(s.project);
        // On the phone there is no room for the tag beside the switch: the project starts the last line.
        var sb = r.querySelector('.ds-lrow__sub');
        if (sb) sb.insertBefore(el('span', 'sch-proj', null, projName(s.project) + ' · '), sb.firstChild);
      }
      end.appendChild(switchEl(on, (s.name || 'Untitled') + (on ? ': on, switch off' : ': off, switch on'), function (v) {
        return post({ action: 'enable', id: s.id, enabled: v }).then(function (d) { if (!d.ok) { say(d.error || 'Could not switch it', 'error'); return false; } load(); return true; });
      }));
      var more = ib('more', 'More for ' + (s.name || 'this schedule'), 'sch-more', function () { rowMenu(s, more); });
      more.setAttribute('aria-haspopup', 'menu');
      end.appendChild(more);
      return item;
    }
    function draw() {
      if (dead) return;
      var p = curProject(), showProj = shownAll || !p;
      var sig = JSON.stringify([err && err.message, rows === null, showProj, p, (rows || []).map(function (s) { return rowSig(s, showProj); })]);
      if (sig === seen) return;
      seen = sig;
      if (loadT) { clearTimeout(loadT); loadT = null; }
      clear(noteEl);
      if (err && rows) noteEl.appendChild(D().notLoaded('the schedules', err.missing ? err.message : err, load, { again: true }));
      if (err && !rows) { made = {}; clear(listEl); listEl.appendChild(D().notLoaded('the schedules', err, load, { icon: 'clock', name: 'schedules' })); return; }
      if (rows === null) return;
      if (!rows.length) {
        made = {};
        clear(listEl);
        listEl.appendChild(D().empty({ icon: 'clock', title: p && !showProj ? 'No scheduled tasks for this project' : 'No scheduled tasks',
          body: 'Run an agent, a background chat, a command or a service at a time you set, or when an address is called.', actions: [{ label: 'Add schedule', icon: 'plus', primary: true, onClick: function () { edit(null); } }] }));
        return;
      }
      // Patch: a row whose words are the same keeps its node (and its focus); the others are made again.
      var next = {}, nodes = rows.map(function (s) {
        var k = rowSig(s, showProj), had = made[s.id];
        var n = had && had.sig === k ? had.node : rowEl(s, showProj);
        next[s.id] = { sig: k, node: n };
        return n;
      });
      made = next;
      var kids = Array.prototype.slice.call(listEl.childNodes);
      if (kids.length === nodes.length && kids.every(function (n, i) { return n === nodes[i]; })) return;
      // The row a switch was pressed in is made again: the focus stays on that switch (or whatever had it in the row).
      var had = document.activeElement, from = had && listEl.contains(had) ? had.closest('.sch-item') : null;
      var part = from && ['.ds-switch', '.sch-more', '.ds-lrow'].filter(function (q) { return had.matches(q); })[0];
      kids.forEach(function (n) { if (nodes.indexOf(n) < 0) listEl.removeChild(n); });
      nodes.forEach(function (n, i) { if (listEl.childNodes[i] !== n) listEl.insertBefore(n, listEl.childNodes[i] || null); });
      if (part && !listEl.contains(document.activeElement) && next[from.getAttribute('data-id')]) next[from.getAttribute('data-id')].node.querySelector(part).focus({ preventScroll: true });
    }

    function post(body) {
      return Promise.resolve().then(function () {
        return api('/api/schedules', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      }).then(function (r) { return r.json(); }).catch(function (e) { return { ok: false, error: (e && e.message) || 'The server did not answer' }; });
    }
    function hookUrl(s) {
      var w = s.webhook || {};
      return origin + '/api/schedule-hook/' + s.id + (w.auth === 'signature' ? '' : '?key=' + w.key);
    }
    function menuItems(s) {
      var hook = (whenOf(s) || {}).mode === 'webhook' && s.webhook && s.webhook.key;
      var items = [];
      if (!draft || draft.id !== s.id) items.push({ label: 'Edit', icon: 'pencil', run: function () { edit(s.id); } });
      if (hook) items.push({ label: 'Copy the address', icon: 'copy', run: function () { D().copy(hookUrl(s), 'Address copied'); } });
      items.push('-');
      items.push({ label: 'Delete', icon: 'trash', danger: true, run: function () { remove(s); } });
      return items;
    }
    function rowMenu(s, trigger, x, y) {
      var o = { title: s.name || 'Untitled' };
      if (trigger) { o.trigger = trigger; o.align = 'end'; }
      D().menuAt(x || 0, y || 0, menuItems(s), o);
    }
    function remove(s) {
      return D().ask({ title: 'Delete “' + (s.name || 'Untitled') + '”?', body: 'It stops running, and its settings go. This cannot be undone.', confirm: 'Delete', danger: true }, {
        onOk: function () { return post({ action: 'delete', id: s.id }).then(function (d) { return d.ok ? true : { ok: false, error: d.error || 'Could not delete it' }; }); },
      }).then(function (yes) {
        if (!yes) return;
        if (draft && draft.id === s.id) close();
        load();
      });
    }

    // ═══ The editor: a page over the list ═══
    var edV = el('div', 'sch-v sch-edit', root);
    edV.hidden = true;
    var draft = null, base = '', board = null, boardErr = '', fresh = false, errs = {}, slots = {}, saving = false, saidNote = null, ed = null;

    function edit(id) {
      var s = id ? find(id) : null;
      if (id && !s) return;
      draft = s ? draftOf(s) : defaults(curProject() || ((projects()[0] || {}).alias || ''));
      fresh = false; errs = {}; saidNote = null; saving = false;
      firstService();
      base = JSON.stringify(draft);
      board = null;
      drawEditor();
      listV.hidden = true;
      edV.hidden = false;
      ed.page.scrollTop = 0;
      loadBoard();
      if (!id) { var n = ed.name && ed.name.input; if (n && !window.matchMedia('(pointer: coarse)').matches) n.focus(); }
    }
    function firstService() {
      var mine = projServices();
      if (!draft.action.serviceKey && mine[0]) draft.action.serviceKey = mine[0].key;
    }
    function projServices() {
      var p = String(draft.project || '').toLowerCase();
      return services.filter(function (s) { return String(s.alias || '').toLowerCase() === p; });
    }
    function loadBoard() {
      var d0 = draft, p = draft.project;
      if (!p) return;
      boardErr = '';
      var done = function (b, e) {
        if (draft !== d0 || draft.project !== p || dead) return;
        board = b;
        boardErr = e;
        if (draft.conditions.some(function (c) { return c.type === 'kanban'; })) drawConds();
      };
      Promise.resolve().then(function () { return api('/api/kanban?project=' + encodeURIComponent(p)); }).then(function (r) { return D().answer(r, 'the board'); }).then(function (d) {
        if (!d.ok || !d.board) throw new Error(d.error || 'The server did not say why');
        done(d.board, '');
      }).catch(function (e) { done(null, (e && e.message) || 'The server did not answer'); });
    }
    function dirty() { return !!draft && JSON.stringify(draft) !== base; }
    function close() {
      draft = null;
      edV.hidden = true;
      listV.hidden = false;
      clear(edV);
      ed = null;
    }
    function leave() {
      if (!draft || saving) return Promise.resolve(false);
      if (!dirty()) { close(); return Promise.resolve(true); }
      return D().leave().then(function (yes) { if (yes) close(); return !!yes; });
    }
    function stillThere() {
      if (!draft || !draft.id || !ed) return;
      var covered = shownAll || String(curProject()).toLowerCase() === String(JSON.parse(base).project || '').toLowerCase();
      var lost = covered && !find(draft.id);
      if (lost === !!ed.lost) return;
      ed.lost = lost;
      drawNotice();
    }

    function drawEditor() {
      clear(edV);
      ed = { lost: false };
      var d = draft;
      var head = el('div', 'ds-bar sch-bar', edV);
      head.appendChild(ib('arrow-left', 'Back', 'ds-bar__back', function () { leave(); }));
      ed.crumbs = D().crumbs([{ text: 'Schedule', onClick: function () { leave(); } }, { text: d.name || (d.id ? 'Untitled' : 'New schedule') }]);
      head.appendChild(ed.crumbs);
      el('span', 'ds-bar__sp', head);
      if (d.id) {
        var more = ib('more', 'More for this schedule', 'sch-more', function () { D().menuAt(0, 0, menuItems(d), { title: d.name || 'Untitled', trigger: more, align: 'end' }); });
        more.setAttribute('aria-haspopup', 'menu');
        head.appendChild(more);
      }
      var pg = ed.page = el('div', 'ds-page ds-page--form sch-epage', edV);
      var c = el('div', 'ds-page__col', pg);
      ed.notice = el('div', 'sch-notice', c);
      slots = {};

      var top = el('section', 'sch-part', c);
      ed.name = D().field({ value: d.name, placeholder: 'My scheduled task' });
      ed.name.input.setAttribute('data-k', 'name');
      ed.name.input.addEventListener('input', function () {
        d.name = ed.name.input.value;
        fix('name');
        var cur = ed.crumbs.querySelector('.ds-crumbs__cur');
        if (cur) cur.textContent = d.name || (d.id ? 'Untitled' : 'New schedule');
      });
      field(top, 'Name', ed.name, { key: 'name' });
      var pl = el('span', 'ds-label', null, 'Project');
      var ps = projects(), pick = D().select({ labelEl: pl, options: ps.length ? withGone(ps.map(function (p) { return [p.alias, p.name || p.alias]; }), d.project) : [['', 'No projects']], value: d.project });
      if (!ps.length) pick.disabled = true;
      pick.addEventListener('change', function () {
        d.project = pick.value;
        fix('project');
        d.action.serviceKey = '';
        firstService();
        board = null;
        drawDoes(); drawConds(); loadBoard();
      });
      field(top, pl, pick, { key: 'project' });

      ed.whenBox = part(c, 'When');
      ed.condBox = part(c, 'Conditions');
      ed.doesBox = part(c, 'Does');
      var onCard = el('div', 'ds-card ds-card--list', el('section', 'sch-part', c));
      var sw = switchEl(d.enabled, 'On', function (v) { d.enabled = v; return true; });
      onCard.appendChild(D().set({ label: 'On', desc: 'Off, it keeps its settings and does not run.', control: sw }));

      ed.refusal = el('div', 'sch-refusal', edV);
      ed.refusal.hidden = true;
      var foot = el('div', 'ds-page__foot', edV);
      ed.save = btn('Save', '', 'ds-btn--primary', save);
      foot.appendChild(ed.save);
      drawNotice(); drawWhen(); drawConds(); drawDoes();
    }
    function part(parent, title) {
      var s = el('section', 'sch-part sch-part--h', parent);
      s.appendChild(D().sect({ title: title }));
      return el('div', 'sch-part__b', s);
    }
    // A field with its label over it, a line under it when it needs one, and the reason it cannot be saved.
    function field(parent, label, control, o) {
      o = o || {};
      var w = el('div', 'sch-field' + (o.cls ? ' ' + o.cls : ''), parent);
      var l = typeof label === 'string' ? el('label', 'ds-label', null, label) : label;
      w.appendChild(l);
      var inp = control && control.input && control.input !== control ? control.input : control;
      if (inp && /^(INPUT|TEXTAREA)$/.test(inp.tagName)) { if (!inp.id) inp.id = 'sch-' + Math.random().toString(36).slice(2, 9); l.setAttribute('for', inp.id); }
      w.appendChild(control);
      if (o.hint) el('div', 'sch-hint', w, o.hint);
      if (o.key) {
        var e = el('div', 'ds-dlg__err', w);
        e.setAttribute('role', 'alert');
        e.hidden = !errs[o.key];
        e.textContent = errs[o.key] || '';
        slots[o.key] = { e: e, at: inp || control };
      }
      return w;
    }
    function fix(key) {
      if (!errs[key]) return;
      delete errs[key];
      var s = slots[key];
      if (s) { s.e.hidden = true; s.e.textContent = ''; }
    }
    function text(o) {
      var f = D().field({ value: o.value, placeholder: o.placeholder, mono: o.mono, kind: o.kind, rows: o.rows, min: o.min, max: o.max, unit: o.unit, label: o.label });
      var inp = f.input || f;
      if (o.k) inp.setAttribute('data-k', o.k);
      inp.addEventListener('input', function () { o.set(o.kind === 'number' ? f.value : inp.value); if (o.key) fix(o.key); });
      return f;
    }
    function drawNotice() {
      if (!ed) return;
      clear(ed.notice);
      if (ed.lost) ed.notice.appendChild(D().notice({ tone: 'warn', text: 'This schedule is gone. It may have been deleted elsewhere.' }));
      else if (saidNote) ed.notice.appendChild(D().notice({ tone: 'done', text: saidNote }));
    }

    function drawWhen() {
      var box = ed.whenBox, d = draft, w = d.when;
      keepFocus(box, function () {
        clear(box);
        box.appendChild(seg([['once', 'Once'], ['recurring', 'Repeats'], ['webhook', 'When called']], w.mode, function (v) {
          var was = w.mode;
          w.mode = v;
          if (v === 'webhook' && (d.action.kind === 'agent' || d.action.kind === 'command')) d.action.kind = 'chat';
          ['date', 'time', 'days'].forEach(fix);
          drawWhen();
          if (v === 'webhook' || was === 'webhook') { drawDoes(); drawConds(); }
        }, 'When', 'sch-seg'));
        if (w.mode === 'webhook') { drawHook(box); return; }
        if (w.mode === 'recurring') {
          var dl = el('span', 'ds-label', null, 'Days'), days = el('div', 'ds-seg ds-seg--full sch-days');
          days.setAttribute('role', 'group');
          days.setAttribute('aria-label', 'Days');
          WEEK.forEach(function (n) {
            var b = el('button', 'ds-seg__item', days, DAY_SHORT[n]);
            b.type = 'button';
            b.setAttribute('role', 'checkbox');
            b.setAttribute('aria-label', DAY_LONG[n]);
            b.setAttribute('data-k', 'day' + n);
            var put = function () { b.setAttribute('aria-checked', (w.days || []).indexOf(n) >= 0 ? 'true' : 'false'); };
            put();
            b.addEventListener('click', function () {
              var at = (w.days || []).indexOf(n);
              w.days = (w.days || []).slice();
              if (at >= 0) w.days.splice(at, 1); else w.days.push(n);
              w.days.sort();
              put();
              fix('days');
            });
          });
          field(box, dl, days, { key: 'days' });
        }
        var two = el('div', 'sch-two', box);
        if (w.mode === 'once') {
          var dlab = el('span', 'ds-label', null, 'Date');
          var dp = D().when({ kind: 'date', value: w.date, min: ymd(new Date()), labelEl: dlab, onChange: function (v) { w.date = v; fix('date'); } });
          dp.setAttribute('data-k', 'date');
          field(two, dlab, dp, { key: 'date' });
        }
        var tlab = el('span', 'ds-label', null, 'Time');
        var tp = D().when({ kind: 'time', value: w.time, labelEl: tlab, onChange: function (v) { w.time = v; fix('time'); } });
        tp.setAttribute('data-k', 'time');
        field(two, tlab, tp, { key: 'time' });
      });
    }
    function drawHook(box) {
      var d = draft, wh = d.webhook, signed = wh.auth === 'signature';
      el('p', 'sch-hint sch-hint--lead', box, 'Runs a background chat or a service action when its address is called (POST, a JSON body). Calls that come while it is still working go into the same chat, marked Mid-run, so it can tell whether it is the same issue. With One ongoing chat, every run comes back to the same conversation.');
      var sl = el('span', 'ds-label', null, 'Security');
      field(box, sl, seg([['key', 'Key in the address'], ['signature', 'Signed with a secret']], wh.auth || 'key', function (v) { wh.auth = v; drawWhen(); }, 'Security', 'sch-seg'));
      if (signed) {
        var two = el('div', 'sch-two', box);
        field(two, 'Signature header', text({ value: wh.signatureHeader || 'x-crundi-signature', mono: true, k: 'sigh', set: function (v) { wh.signatureHeader = v; } }));
        field(two, 'Timestamp header', text({ value: wh.timestampHeader || '', mono: true, placeholder: 'X-Grafana-Alerting-Signature-Timestamp', k: 'tsh', set: function (v) { wh.timestampHeader = v; } }), { hint: 'Optional' });
      }
      field(box, 'Idempotency key', text({ value: wh.idempotency || '', mono: true, placeholder: '{{payload.messageId}}', k: 'idem', set: function (v) { wh.idempotency = v; } }), { hint: 'A call with a key already seen is not run again.' });
      if (!d.id || !wh.key) { el('p', 'sch-hint', box, 'Its address is made when you save.'); return; }
      var url = hookUrl(d);
      field(box, 'Address', hidden(url, 'Address copied', 'addr'), { hint: 'POST, with a JSON body.' });
      if (signed) {
        if (wh.secret) field(box, 'Secret', hidden(wh.secret, 'Secret copied', 'secret'), { hint: 'HMAC-SHA256 of the raw body' + (wh.timestampHeader ? ', or of time:body with the timestamp header, as Grafana does' : '') + '; hex or sha256=hex.' });
        else el('p', 'sch-hint', box, 'Its secret is made when you save.');
      }
      var which = signed ? 'secret' : 'key';
      var rot = btn(signed ? 'New secret' : 'New key', 'rotate-ccw', '', function () {
        D().ask({ title: signed ? 'Make a new secret?' : 'Make a new key?', body: signed ? 'Calls signed with the old secret stop working.' : 'The old address stops working.', confirm: signed ? 'Make a new secret' : 'Make a new key', danger: true }, {
          onOk: function () {
            return post({ action: 'rotateHook', id: d.id, which: which }).then(function (r) {
              if (!r.ok) return { ok: false, error: r.error || 'Could not make a new one' };
              if (draft !== d) return true;
              wh.key = r.schedule.webhook.key;
              wh.secret = r.schedule.webhook.secret;
              var b = JSON.parse(base);
              b.webhook.key = wh.key; b.webhook.secret = wh.secret;
              base = JSON.stringify(b);
              drawWhen();
              return true;
            });
          },
        });
      });
      rot.setAttribute('data-k', 'rotate');
      el('div', 'sch-row', box).appendChild(rot);
    }
    // An address or a secret: hidden, with its eye, and Copy beside it.
    function hidden(value, said, k) {
      var row = el('div', 'sch-copy');
      var f = D().field({ kind: 'secret', value: value, mono: true, label: k === 'addr' ? 'Address' : 'Secret' });
      f.input.readOnly = true;
      f.input.setAttribute('data-k', k);
      row.appendChild(f);
      row.appendChild(ib('copy', 'Copy', 'sch-copy__b', function () { D().copy(value, said); }));
      row.input = f.input;
      return row;
    }

    function drawConds() {
      if (!ed) return;
      var box = ed.condBox, d = draft;
      keepFocus(box, function () {
        clear(box);
        Object.keys(slots).forEach(function (k) { if (/^c\d+$/.test(k)) delete slots[k]; });
        if (!d.conditions.length) el('p', 'sch-hint', box, d.when.mode === 'webhook' ? 'None: it runs whenever it is called.' : 'None: it runs whenever it is due.');
        else {
          el('p', 'sch-hint', box, 'All of these must be true, or it waits for the next time.');
          var card = el('div', 'ds-card ds-card--list sch-conds', box);
          d.conditions.forEach(function (c, i) { card.appendChild(condRow(c, i)); });
        }
        var add = btn('Add a condition', 'plus', '', function () {
          D().menuAt(0, 0, [
            { label: '5h usage', icon: 'zap', run: function () { addCond({ type: 'usage', metric: '5h', op: 'below', value: 50 }); } },
            { label: 'Weekly usage', icon: 'zap', run: function () { addCond({ type: 'usage', metric: 'week', op: 'below', value: 50 }); } },
            { label: 'Open terminals', icon: 'terminal', run: function () { addCond({ type: 'terminals', op: 'below', value: 1 }); } },
            { label: 'A card’s status', icon: 'kanban', run: function () { addCond({ type: 'kanban', taskId: '', todoId: '', status: (board && board.statuses && board.statuses[0]) || 'todo' }); } },
          ], { title: 'Add a condition', trigger: add, align: 'start' });
        });
        add.setAttribute('data-k', 'addcond');
        add.setAttribute('aria-haspopup', 'menu');
        el('div', 'sch-row', box).appendChild(add);
      });
    }
    function addCond(c) { draft.conditions.push(c); drawConds(); if (c.type === 'kanban' && !board) loadBoard(); }
    function condRow(c, i) {
      var r = el('div', 'sch-cond');
      var name = c.type === 'usage' ? (c.metric === 'week' ? 'Weekly usage' : '5h usage') : c.type === 'terminals' ? 'Open terminals' : 'Card';
      el('span', 'sch-cond__t', r, name);
      var ctl = el('span', 'sch-cond__c', r), at = null;
      var sel = function (options, value, label, k, onPick) {
        var s = D().select({ size: 28, label: label, options: options, value: value });
        s.setAttribute('data-k', 'c' + i + k);
        s.addEventListener('change', function () { onPick(s.value); });
        ctl.appendChild(s);
        return s;
      };
      if (c.type === 'usage' || c.type === 'terminals') {
        sel(OPS, c.op || 'below', name, 'op', function (v) { c.op = v; });
        var n = text({ kind: 'number', value: c.value !== undefined && c.value !== null ? c.value : (c.type === 'usage' ? 50 : 1), min: 0, max: c.type === 'usage' ? 100 : undefined, unit: c.type === 'usage' ? '%' : '', label: name + ', the number', k: 'c' + i + 'v', key: 'c' + i, set: function (v) { c.value = v === null ? '' : v; } });
        n.classList.add('sch-num');
        ctl.appendChild(n);
        at = n.input || n;
      } else if (c.type === 'kanban') {
        var tasks = (board && board.tasks) || [], task = tasks.filter(function (t) { return t.id === c.taskId; })[0], todos = task ? task.todos || [] : [];
        var statuses = (board && board.statuses) || ['backlog', 'todo', 'in_progress', 'done'];
        var cards = sel(!board ? [[c.taskId || '', boardErr ? 'The board did not load' : 'Loading the board…', true]]
          : [['', 'Pick a card', true]].concat(withGone(tasks.map(function (t) { return [t.id, t.title || 'Untitled']; }), c.taskId)), c.taskId || '', 'Card', 'task', function (v) { c.taskId = v; c.todoId = ''; c.status = statuses[0]; fix('c' + i); drawConds(); });
        cards.classList.add('sch-wide');
        at = cards;
        if (boardErr) { cards.title = boardErr; ctl.appendChild(btn('Retry', 'refresh', '', function () { loadBoard(); drawConds(); })); }
        if (task && (todos.length || c.todoId)) sel([['', 'The whole card']].concat(withGone(todos.map(function (t) { return [t.id, t.text || 'Untitled']; }), c.todoId)), c.todoId || '', 'Subtask', 'todo', function (v) { c.todoId = v; c.status = v ? 'done' : statuses[0]; fix('c' + i); drawConds(); });
        el('span', 'sch-cond__w', ctl, 'is');
        sel(c.todoId ? [['done', 'done'], ['pending', 'not done']] : statuses.map(function (st) { return [st, statusLabel(st)]; }), c.status || (c.todoId ? 'done' : statuses[0]), 'Status', 'st', function (v) { c.status = v; });
      }
      r.appendChild(ib('x', 'Remove this condition', 'sch-cond__x', function () { draft.conditions.splice(i, 1); Object.keys(errs).forEach(function (k) { if (/^c\d+$/.test(k)) delete errs[k]; }); drawConds(); var a = ed.condBox.querySelector('[data-k="addcond"]'); if (a) a.focus(); }));
      var e = el('div', 'ds-dlg__err sch-cond__e', r, errs['c' + i] || '');
      e.setAttribute('role', 'alert');
      e.hidden = !errs['c' + i];
      slots['c' + i] = { e: e, at: at };
      return r;
    }

    function drawDoes() {
      if (!ed) return;
      var box = ed.doesBox, d = draft, a = d.action, hook = d.when.mode === 'webhook';
      keepFocus(box, function () {
        clear(box);
        slots.prompt = slots.command = slots.service = undefined;
        var kinds = hook ? [['chat', 'Chat'], ['service', 'Service']] : [['agent', 'Agent'], ['chat', 'Chat'], ['command', 'Command'], ['service', 'Service']];
        box.appendChild(seg(kinds, a.kind, function (v) { a.kind = v; ['prompt', 'command', 'service'].forEach(fix); drawDoes(); }, 'Does', 'ds-seg--full sch-seg'));
        if (hook) el('p', 'sch-hint', box, 'Called from outside, it runs a background chat or a service action.');
        var mode = function () { field(box, 'Mode', seg([['normal', 'Normal'], ['skip', 'Skip permissions']], a.mode, function (v) { a.mode = v; drawDoes(); }, 'Mode', 'sch-seg')); };
        var modelEffort = function () {
          var two = el('div', 'sch-two', box);
          var ml = el('span', 'ds-label', null, 'Model'), m = D().select({ labelEl: ml, options: [['', 'Default']].concat(gone(MODELS.map(function (x) { return [x]; }), a.model) ? [[a.model, a.model]] : [], MODELS.map(function (x) { return [x, x]; })), value: a.model || '' });
          m.setAttribute('data-k', 'model');
          m.addEventListener('change', function () { a.model = m.value; });
          field(two, ml, m);
          var el2 = el('span', 'ds-label', null, 'Effort'), e = D().select({ labelEl: el2, options: [['', 'Default']].concat(EFFORTS.map(function (x) { return [x, x]; })), value: a.effort || '' });
          e.setAttribute('data-k', 'effort');
          e.addEventListener('change', function () { a.effort = e.value; });
          field(two, el2, e);
        };
        var prompt = function (ph, hint) {
          field(box, 'Prompt', text({ kind: 'area', rows: 4, value: a.prompt || '', placeholder: ph, k: 'prompt', key: 'prompt', set: function (v) { a.prompt = v; } }), { key: 'prompt', hint: hint });
        };
        if (a.kind === 'agent') {
          el('p', 'sch-hint', box, 'Opens a terminal with the agent and gives it the prompt; the terminal stays open.');
          field(box, 'Agent', seg([['claude', 'Claude']], a.agent || 'claude', function (v) { a.agent = v; }, 'Agent', 'sch-seg'));
          modelEffort();
          mode();
          field(box, 'Session', seg([['new', 'New'], ['continue', 'Continue last'], ['resume', 'Resume an id']], a.session || 'new', function (v) { a.session = v; drawDoes(); }, 'Session', 'sch-seg'));
          if (a.session === 'resume') field(box, 'Session id', text({ value: a.sessionId || '', mono: true, placeholder: '8441d374-fd1a-…', k: 'sid', set: function (v) { a.sessionId = v; } }));
          prompt('What should the agent do?', 'Slash commands such as /frontend-design or /loop run as they do when typed in the terminal.');
        } else if (a.kind === 'chat') {
          el('p', 'sch-hint', box, 'Opens a background chat, runs the prompt, and closes it when the work is done. It stays open if it needs you or hits an error, and does not close while it waits on a background command.');
          modelEffort();
          mode();
          var pp = (projOf(d.project) || {}).path || '';
          field(box, 'Folder', text({ value: a.cwd || '', mono: true, placeholder: pp || '/absolute/path', k: 'cwd', set: function (v) { a.cwd = v; } }), { hint: 'Blank: the project’s folder' + (pp ? ', ' + pp : '') + '.' });
          var conv = a.session === 'resume' ? 'resume' : 'new';
          field(box, 'Conversation', seg([['new', 'Fresh each run'], ['resume', 'One ongoing chat']], conv, function (v) { a.session = v; fresh = false; drawDoes(); }, 'Conversation', 'sch-seg'));
          if (conv === 'resume') {
            var line = el('div', 'sch-row sch-conv', box);
            if (a.sessionId && !fresh) {
              var t = el('span', 'sch-hint', line, 'Comes back to ');
              el('span', 'ds-mono', t, String(a.sessionId).slice(0, 8) + '…');
              var nw = btn('Start a new one', '', '', function () { fresh = true; drawDoes(); });
              nw.setAttribute('data-k', 'fresh');
              line.appendChild(nw);
            } else if (a.sessionId) {
              el('span', 'sch-hint', line, 'A new conversation starts when you save.');
              var keep = btn('Keep this one', '', '', function () { fresh = false; drawDoes(); });
              keep.setAttribute('data-k', 'fresh');
              line.appendChild(keep);
            } else el('span', 'sch-hint', line, 'Its conversation starts when you save, and every run comes back to it.');
          }
          prompt(hook ? 'Look into this alert: {{payload.message}}' : 'What should it do each time?',
            (hook ? 'Read the call with {{payload.some.field}} (arrays by index: {{payload.alerts.0.labels.alertname}}), {{headers.name}} and {{date}}. What a call does not have comes out empty and never stops it, and the chat always gets the whole request too. ' : '')
            + 'The job can rewrite this prompt for its next run with the schedule_update tool, so it can leave notes for itself.');
        } else if (a.kind === 'command') {
          field(box, 'Command', text({ value: a.command || '', mono: true, placeholder: 'npm run build', k: 'command', key: 'command', set: function (v) { a.command = v; } }), { key: 'command', hint: 'Runs in the project’s folder.' });
        } else if (a.kind === 'service') {
          var mine = projServices(), sl = el('span', 'ds-label', null, 'Service');
          var s = D().select({ labelEl: sl, options: mine.length || a.serviceKey ? withGone(mine.map(function (x) { return [x.key, x.name]; }), a.serviceKey) : [['', 'No services for this project']], value: a.serviceKey || '' });
          if (!mine.length && !a.serviceKey) s.disabled = true;
          s.setAttribute('data-k', 'service');
          s.addEventListener('change', function () { a.serviceKey = s.value; fix('service'); });
          field(box, sl, s, { key: 'service' });
          field(box, 'Operation', seg([['start', 'Start if stopped'], ['stop', 'Stop if running'], ['toggle', 'Toggle']], a.op || 'start', function (v) { a.op = v; drawDoes(); }, 'Operation', 'sch-seg'));
        }
      });
    }

    // ═══ Saving ═══
    function check() {
      var d = draft, a = d.action, w = d.when, e = {};
      if (!String(d.name || '').trim()) e.name = 'Give the schedule a name';
      if (!d.project) e.project = 'Pick a project';
      else if (projects().length && !projOf(d.project)) e.project = 'This project is no longer there: pick another';
      if (w.mode !== 'webhook' && !w.time) e.time = 'Set a time';
      if (w.mode === 'once' && !w.date) e.date = 'Pick a date for the one-time run';
      // Off, it can be kept as it is: it is not waiting for that time.
      else if (w.mode === 'once' && d.enabled && past(w)) e.time = 'That is past: pick a later time';
      if (w.mode === 'recurring' && !(w.days || []).length) e.days = 'Pick at least one day';
      if (a.kind === 'agent' && !String(a.prompt || '').trim()) e.prompt = 'The agent needs a prompt';
      if (a.kind === 'chat' && !String(a.prompt || '').trim()) e.prompt = 'The chat needs a prompt';
      if (a.kind === 'command' && !String(a.command || '').trim()) e.command = 'Enter a command';
      if (a.kind === 'service' && !a.serviceKey) e.service = 'Pick a service';
      else if (a.kind === 'service' && !projServices().some(function (x) { return x.key === a.serviceKey; })) e.service = 'This service is no longer there: pick another';
      d.conditions.forEach(function (c, i) {
        if (c.type !== 'kanban') { if (c.value === '') e['c' + i] = 'Give a number'; return; }
        if (!c.taskId) { e['c' + i] = 'Pick a card'; return; }
        if (!board) return;                  // it cannot be told
        var t = (board.tasks || []).filter(function (x) { return x.id === c.taskId; })[0];
        if (!t) e['c' + i] = 'This card is no longer there: pick another';
        else if (c.todoId && !(t.todos || []).some(function (x) { return x.id === c.todoId; })) e['c' + i] = 'This subtask is no longer there: pick another';
      });
      errs = e;
      var first = null;
      Object.keys(slots).forEach(function (k) {
        var s = slots[k];
        if (!s) return;
        s.e.hidden = !e[k];
        s.e.textContent = e[k] || '';
        if (e[k] && !first) first = s;
      });
      if (first) {
        if (first.at && first.at.focus) first.at.focus();
        if (first.e.scrollIntoView) first.e.scrollIntoView({ block: 'nearest' });
      }
      return !Object.keys(e).length;
    }
    function refuse(text) {
      if (!ed) return;
      var was = ed.refusal.offsetHeight;
      clear(ed.refusal);
      ed.refusal.hidden = !text;
      if (text) ed.refusal.appendChild(D().notice({ tone: 'bad', text: text }));
      // What stood just over it still does.
      if (ed.refusal.offsetHeight > was) ed.page.scrollTop += ed.refusal.offsetHeight - was;
    }
    function busy(on, words) {
      saving = on;
      if (!ed) return;
      ed.save.disabled = on;
      ed.save.lastChild.textContent = on ? words || 'Saving…' : 'Save';
    }
    function save() {
      if (saving || !draft) return;
      refuse('');
      if (!check()) return;
      var d = draft, tz = '';
      try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { /* an older browser */ }
      // The zone the time was written in: the server may be in another country, and 09:00 means nine o'clock here.
      var payload = { name: d.name.trim(), project: d.project, enabled: d.enabled, tz: tz, action: d.action, when: d.when, conditions: d.conditions, webhook: d.webhook };
      var wasNew = !d.id, needChat = d.action.kind === 'chat' && d.action.session === 'resume' && (fresh || !d.action.sessionId);
      busy(true);
      post(d.id ? { action: 'update', id: d.id, schedule: payload } : { action: 'add', schedule: payload }).then(function (res) {
        if (!res.ok) throw new Error(res.error || 'The server did not save it');
        if (res.schedule && res.schedule.id) d.id = res.schedule.id;
        if (res.schedule && res.schedule.webhook) d.webhook = Object.assign(defaults().webhook, res.schedule.webhook);
        base = JSON.stringify(d);
        if (!needChat) return res;
        busy(true, 'Starting its conversation…');
        return post({ action: 'provisionChat', id: d.id }).then(function (p) {
          if (!p.ok) throw new Error('Saved, but its conversation did not start: ' + (p.error || 'no answer'));
          d.action.sessionId = p.sessionId;
          d.action.session = 'resume';
          fresh = false;
          base = JSON.stringify(d);
          say('Conversation started', 'success');
          return res;
        });
      }).then(function () {
        busy(false);
        load();
        if (draft !== d) return;
        // A new webhook stays open: its address exists only now.
        if (wasNew && d.when.mode === 'webhook') {
          saidNote = 'Saved. Its address is below.';
          drawEditor();
          // Saved from down at the prompt: the notice and the address are at the top.
          ed.page.scrollTop = 0;
          return;
        }
        close();
      }, function (e) {
        busy(false);
        if (draft !== d) return;
        if (ed && wasNew && d.id) { var y = ed.page.scrollTop; drawEditor(); ed.page.scrollTop = y; }
        refuse((e && e.message) || 'The server did not save it');
      });
    }

    load();
    return {
      root: root,
      load: load,
      /** Back: from the editor to the list (asking first when something changed); false when there is nowhere to go. */
      back: function () { if (!draft) return false; leave(); return true; },
      editing: function () { return !!draft; },
      destroy: function () { dead = true; if (loadT) clearTimeout(loadT); if (root.parentNode) root.parentNode.removeChild(root); },
    };
  }

  window.CrundiSchedule = { mount: mount, whenWords: whenWords, doesWords: doesWords, condWords: condWords };
})();
