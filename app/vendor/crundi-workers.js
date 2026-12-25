/**
 * crundi-workers.js — the Workers tab: the owner's PCs (and Linux servers) joined to this server as workers
 * (src/workers.js, specs/workers-protocol.md), on the design system (docs/design-system.md, Patterns, Workers).
 *
 *   Wide (the tab's own box 900 or more): the list of PCs at the left, the chosen PC at the right.
 *   Narrow: one screen at a time, the PC over the list with Back (the bar's, and the phone's own).
 *
 *   The list   each PC as a two-line row: its dot, its name, what it is; at the right its free disk and what Crundi
 *              keeps there. Add a PC: a one-time join code and how to use it, and the codes still waiting.
 *   A PC       its figures, labels, permissions (allow chats, allow commands), pause, not on battery, only when away,
 *              storage (what Crundi keeps there, and cleaning it up), jobs, a terminal on it, the tools it found,
 *              its log, history, rename, revoke / let it join again / remove.
 *
 * Storage is capability `worker-storage` (POST /api/workers worker-storage, -status, -clean; the websocket message
 * {type:"worker-storage", id, storage}). A server without it, or a PC app without cap "storage", says so in that
 * section only; nothing else changes.
 *
 * Nothing is drawn while idle: no interval, and every part of the screen is written only when its markup changed, so
 * a same answer touches nothing. The words that say "how long ago" are worked out against the time the data last
 * changed, not the clock, for the same reason. The one timer is a single timeout at a join code's end.
 *
 * Plain script outside webapp-html.js (that file is one template literal). Styles: src/design-system/workers.css (wk-).
 *
 *   window.CrundiWorkers.mount(el, opts) -> view { show(), hide(), refresh(), back() -> bool, onMessage(msg) }
 *   window.CrundiWorkers.handleMessage(msg)   workers, worker-term-*, worker-storage
 *   window.CrundiWorkers._                    the pure parts (scripts/test-workers-ui.mjs, the fixtures)
 *
 * opts: apiFetch(path, init), toast(msg, kind), icon(name) -> svg, send(msg) -> bool (the page's websocket),
 *       Terminal, FitAddon, termTheme, termFont, serverUrl() -> string, caps() -> Promise<string[] | null>
 */
(function () {
  'use strict';

  var active = null;
  var DAY = 86400000;

  // ═══ The pure parts (the same on Android: scripts/fixtures/workers-storage-ui.json) ═══

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  /** Bytes as the screens show them: 412 B, 3.1 KB, 820 MB, 14.2 GB, 476 GB. */
  function size(b) {
    b = Number(b) || 0;
    if (b < 1024) return Math.max(0, Math.round(b)) + ' B';
    var u = ['KB', 'MB', 'GB', 'TB'], v = b / 1024, i = 0;
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    var t = v < 100 ? (Math.round(v * 10) / 10).toFixed(1).replace(/\.0$/, '') : String(Math.round(v));
    return t + ' ' + u[i];
  }
  function mb(m) { return m == null ? null : Number(m) * 1048576; }
  function toMs(t) { if (t == null || t === '') return 0; if (typeof t === 'number') return t; var x = Date.parse(t); return isNaN(x) ? 0 : x; }
  /** "just now", "4 min ago", "3 h ago", "2 d ago"; '' for never. */
  function ago(t, now) {
    var at = toMs(t); if (!at) return '';
    var s = Math.max(0, (now - at) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + ' min ago';
    if (s < 86400) return Math.floor(s / 3600) + ' h ago';
    return Math.floor(s / 86400) + ' d ago';
  }
  /** 11:56:00 here: a line of the PC's log. */
  function clockSec(t) { var d = new Date(t); return [d.getHours(), d.getMinutes(), d.getSeconds()].map(function (n) { return ('0' + n).slice(-2); }).join(':'); }
  /** "2026-12-23 11:56:00" here: a line of the history (Android's historyTime). */
  function dayClock(t) { var d = new Date(t); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2) + ' ' + clockSec(t); }
  /** "24 Oct 2026", as dates are written everywhere in Crundi. */
  function day(t) { var d = new Date(toMs(t)); return d.getDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()] + ' ' + d.getFullYear(); }
  function clock(t) { var d = new Date(toMs(t)); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  function cap(t) { t = String(t || ''); return t.charAt(0).toUpperCase() + t.slice(1); }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }
  var KIND = { tray: 'Tray app', headless: 'Headless', electron: 'Crundi PC client', native: 'Crundi PC client' };
  var OS = { windows: 'Windows', macos: 'macOS', linux: 'Linux' };

  function updWord(w) { return w.updates === 'self' ? 'updates itself' : w.updates === 'app' ? 'updates with the PC app' : ''; }
  function dotOf(w) { return w.revoked ? 'bad' : !w.online ? 'idle' : w.paused ? 'warn' : 'ok'; }
  /** What a PC is, in one line: "Windows x86_64 · 16 threads · 14 GB RAM · NVIDIA GeForce RTX 2060". */
  function what(w) {
    var i = w.info || {}, bits = [];
    if (i.os) bits.push((OS[i.os] || i.os) + (i.arch ? ' ' + i.arch : ''));
    if (i.cpu && i.cpu.threads) bits.push(i.cpu.threads + ' threads');
    if (i.ramMb) bits.push(size(mb(i.ramMb)) + ' RAM');
    (i.gpus || []).forEach(function (g) { if (g.name) bits.push(g.name); });
    return bits.join(' · ');
  }
  /** Its state in words: the dot never stands alone. */
  function stateWord(w, now) {
    if (w.revoked) return 'Revoked';
    if (!w.online) return w.lastSeenAt ? 'Offline, last seen ' + ago(w.lastSeenAt, now) : 'Never connected';
    if (w.paused) return w.pausedBy === 'pc' ? 'Paused on the PC' : 'Paused';
    if (w.busy) return 'Running a job';
    return 'Online';
  }
  /** A PC's row in the list: { id, dot, name, sub, rt: [free disk, what Crundi keeps] }. storage: its status, or null. */
  function rowModel(w, storage, now) {
    var i = w.info || {}, rep = storage && storage.report, rt = [];
    var free = rep && rep.disk && rep.disk.total ? rep.disk.free : (i.disk && i.disk.freeMb != null ? mb(i.disk.freeMb) : null);
    rt.push(free == null ? '' : size(free) + ' free');
    rt.push(rep && rep.total != null ? 'Crundi ' + size(rep.total) : '');
    return { id: w.id, dot: dotOf(w), name: w.name, sub: [stateWord(w, now), what(w)].filter(Boolean).join(' · '), rt: rt };
  }

  // ── Storage ──
  function copyName(c) {
    if (c.kind === 'clone') return 'Shared clone';
    if (c.kind === 'jobs') return 'Jobs’ copy';
    return c.title || ('Chat ' + String(c.chat || '').slice(0, 8));
  }
  function copyKind(c) {
    if (c.kind === 'clone') return 'Git clone, jobs run in it';
    if (c.kind === 'jobs') return 'Copy for jobs';
    return c.source === 'copy' ? 'Chat copy' : 'Chat worktree';
  }
  function workWord(c) { return c.work === 'yes' ? 'Work not brought back' : c.work === 'unknown' ? 'May hold work' : 'No work left here'; }
  /** Why it is in use, in words, or ''. */
  function useWord(c) {
    if (c.factory && c.factory.alive) return 'Held by factory run ' + (c.factory.name || c.factory.run || '');
    if (!c.inUse) return '';
    if (c.kind === 'chat' && c.state === 'running') return 'Its chat is running';
    if (c.kind !== 'chat') return 'A job is using it';
    return 'In use';
  }
  /** The second line of a copy's row. */
  function copySub(c, now) {
    var bits = [copyKind(c)];
    if (c.kind === 'chat' && c.known === false) bits.push('not on the server’s record');
    else if (c.kind === 'chat' && c.state === 'over') bits.push('chat over');
    else if (c.kind === 'chat' && c.state === 'parked') bits.push('chat parked');
    if (c.usedAt) bits.push('used ' + ago(c.usedAt, now));
    var u = useWord(c); if (u) bits.push(u);
    if (c.kind === 'clone' && c.chats) bits.push(plural(c.chats, 'chat folder') + ' made from it');
    if (c.partial) bits.push('not fully measured');
    return bits.join(' · ');
  }
  /** Copies by project, the biggest project first; in each the clone, the jobs' copy, then chats, newest first. */
  function groups(report) {
    var by = {}, order = [];
    ((report && report.copies) || []).forEach(function (c) {
      var p = c.project || '';
      if (!by[p]) { by[p] = { project: p, copies: [], bytes: 0 }; order.push(by[p]); }
      by[p].copies.push(c); by[p].bytes += Number(c.bytes) || 0;
    });
    var rank = { clone: 0, jobs: 1, chat: 2 };
    order.forEach(function (g) { g.copies.sort(function (a, b) { return (rank[a.kind] - rank[b.kind]) || ((b.usedAt || 0) - (a.usedAt || 0)) || String(a.id).localeCompare(String(b.id)); }); });
    return order.sort(function (a, b) { return (b.bytes - a.bytes) || a.project.localeCompare(b.project); });
  }
  function totals(report) {
    var t = { copies: 0, caches: 0, own: 0, n: 0 };
    ((report && report.copies) || []).forEach(function (c) { t.copies += Number(c.bytes) || 0; t.caches += Number(c.cacheBytes) || 0; t.n++; });
    ((report && report.temp) || []).forEach(function (x) { t.own += Number(x.bytes) || 0; });
    return t;
  }
  /**
   * Free space: the chats' copies that are over, not in use and hold no work, not used for `days` days (0: any age).
   * -> { bytes, n, kept (over, but holding work or in use: they stay) }. The server decides; this is what it would free.
   */
  function freeEstimate(report, days, now) {
    var out = { bytes: 0, n: 0, kept: 0, ids: [] };
    ((report && report.copies) || []).forEach(function (c) {
      if (c.kind !== 'chat' || c.known === false || c.state !== 'over') return;
      if (days > 0 && c.usedAt && now - c.usedAt < days * DAY) return;
      if (c.inUse || (c.factory && c.factory.alive) || c.work !== 'no') { out.kept++; return; }
      out.bytes += Number(c.bytes) || 0; out.n++; out.ids.push(c.id);
    });
    return out;
  }
  /** Clearing caches: of the copies named (all of them when ids is null), those in use passed by. */
  function cacheEstimate(report, ids) {
    var out = { bytes: 0, n: 0, skipped: 0, ids: [] };
    ((report && report.copies) || []).forEach(function (c) {
      if (ids && ids.indexOf(c.id) < 0) return;
      if (!(Number(c.cacheBytes) > 0)) return;
      if (c.inUse) { out.skipped++; return; }
      out.bytes += Number(c.cacheBytes) || 0; out.n++; out.ids.push(c.id);
    });
    return out;
  }
  /**
   * Whether one copy can be removed, before asking: 'safe', 'confirm' (by its folder's name: work that was not brought
   * back, or may not have been, or a running chat that is ended first) or 'blocked' with why. ids: what else goes in
   * the same cleanup (a clone whose chat folders all go with it is not held by them).
   */
  function removeCheck(c, report, ids) {
    if (c.factory && c.factory.alive) return { how: 'blocked', why: 'A factory run holds this chat: its folder stays until the run is over.' };
    if (c.inUse && !(c.kind === 'chat' && c.state === 'running')) return { how: 'blocked', why: c.kind === 'chat' ? 'Something is using it now: a pull, a terminal or a job. Wait until it ends, then try again.' : 'A job of this project is running in it. Wait until it ends, then try again.' };
    if (c.kind === 'clone') {
      var left = ((report && report.copies) || []).filter(function (x) { return x.kind === 'chat' && x.project === c.project && x.source !== 'copy' && (ids || []).indexOf(x.id) < 0; }).length;
      if (left || (c.chats && !ids)) return { how: 'blocked', why: 'Chat folders made from this clone are still on the PC. Remove those first.' };
    }
    var ends = c.kind === 'chat' && c.state === 'running' ? ' Its chat is ended first.' : '';
    if (c.work === 'yes') return { how: 'confirm', why: (c.why || 'It holds work that was not brought back to the server.') + ends };
    if (c.work === 'unknown') return { how: 'confirm', why: (c.known === false ? 'The server has no record of this chat (it keeps the newest 200), so nobody can tell whether its work was brought back.' : c.why || 'The PC cannot tell whether its work was brought back.') + ends };
    if (c.kind === 'chat' && c.state === 'running') return { how: 'confirm', why: 'Its chat is running: it is ended first.' };
    return { how: 'safe', why: '' };
  }
  /** A refusal in plain words, with what to do. */
  var REFUSED = {
    'in-use': 'It is in use: a chat, a pull, a terminal or a job has it open. End that first, then try again.',
    'work': 'It holds work that was not brought back to the server. Bring the chat’s changes back first, or remove it confirming its folder’s name.',
    'work-unknown': 'It may hold work nobody can vouch for. Remove it confirming its folder’s name if you do not need it.',
    'has-chats': 'Chat folders made from this clone are still on the PC. Remove those first.',
    'not-found': 'It is no longer on the PC. Measure again to see what is there now.',
    'busy': 'The PC is busy with another scan or cleanup. Try again in a moment.',
  };
  function refusal(reason, error) { return REFUSED[reason] || error || 'The PC refused it.'; }
  /** One result of a cleanup, in words: { ok, tone: ''|'warn'|'bad', text, freed }. */
  function resultWords(r) {
    if (r.refused) return { ok: false, tone: 'warn', text: refusal(r.refused, r.error), freed: 0 };
    var verb = r.action === 'caches' ? 'Caches cleared' : r.action === 'temp' ? 'Removed' : 'Removed';
    if (r.failed) return { ok: false, tone: 'bad', text: (r.action === 'caches' ? 'Caches partly cleared: ' : 'Partly removed: ') + plural(r.failed, 'file') + ' could not be removed (held open?). Close what uses them and try again.', freed: r.freed || 0, errors: r.errors || [] };
    if (!r.ok) return { ok: false, tone: 'bad', text: r.error || 'It could not be removed.', freed: 0 };
    return { ok: true, tone: '', text: verb, freed: r.freed || 0 };
  }
  /** What the storage section is showing: 'no-server' | 'revoked' | 'loading' | 'error' | 'needs-update' | 'offline' | 'report' | 'empty'. */
  function storageState(w, s, caps) {
    if (caps && caps.indexOf('worker-storage') < 0) return 'no-server';
    if (w.revoked) return 'revoked';
    if (!s) return 'loading';
    if (s.error && !s.report) return s.offline || !w.online ? 'offline' : s.needsUpdate || (w.online && s.supported === false) ? 'needs-update' : 'error';
    if (!w.online) return 'offline';
    if (s.supported === false || s.needsUpdate) return 'needs-update';
    return s.report ? 'report' : 'empty';
  }

  var _ = { size: size, ago: ago, rowModel: rowModel, stateWord: stateWord, what: what, copyName: copyName, copyKind: copyKind, copySub: copySub, workWord: workWord, useWord: useWord, groups: groups, totals: totals, freeEstimate: freeEstimate, cacheEstimate: cacheEstimate, removeCheck: removeCheck, refusal: refusal, resultWords: resultWords, storageState: storageState, REFUSED: REFUSED };

  // ═══ The tab ═══

  function mount(el, opts) {
    var icon = opts.icon || function () { return ''; };
    var DS = window.CrundiDS || null;
    var st = {
      visible: false, data: null, err: '', sel: null, wide: true, adding: null, caps: null, storage: {}, chosen: {}, seen: {},
      jobs: {}, openJob: null, jobView: null, history: {}, rejoin: {}, term: null, refSeq: 0, now: Date.now(), sig: '', codeT: 0, pend: {}, names: {}, jobFor: null,
    };
    el.innerHTML = '';
    var root = document.createElement('div');
    root.className = 'ds ds-view wk-tab';
    root.innerHTML = '<div class="ds-bar wk-bar" data-r="bar"></div><div class="ds-cols wk-cols" data-r="cols"><div class="ds-cols__list wk-left" data-r="left"></div>'
      + '<div class="ds-cols__main"><div class="ds-bar wk-dbar" data-r="dbar"></div><div class="ds-page wk-page" data-r="right"><div class="ds-page__col wk-col"><div data-r="d-head"></div><div data-r="d-figs"></div><div data-r="d-perm"></div><div data-r="d-store"></div>'
      + '<div data-r="d-jobs"></div><section class="wk-sec" data-r="d-term"><div data-r="t-head"></div><div class="wk-term-host" data-r="t-host"></div></section>'
      + '<div data-r="d-tools"></div><div data-r="d-log"></div><div data-r="d-hist"></div><div data-r="d-key"></div></div></div></div></div>';
    el.appendChild(root);
    var R = {}; Array.prototype.forEach.call(root.querySelectorAll('[data-r]'), function (n) { R[n.getAttribute('data-r')] = n; });

    /** Writes a part of the screen only when its markup changed; the focus stays on the control it was on. */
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

    // ── Talking to the server ──
    async function api(payload) {
      var r = await opts.apiFetch('/api/workers', payload ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) } : {});
      if (r.status === 404 && !payload) throw new Error('This server does not support workers yet. Update the server to use them.');
      var d = await r.json().catch(function () { return {}; });
      if (!r.ok || d.ok === false) { var e = new Error(d.error || ('Failed (' + r.status + ')')); e.data = d; e.status = r.status; throw e; }
      return d;
    }
    function worker(id) { return st.data && (st.data.workers || []).filter(function (w) { return w.id === id; })[0]; }
    function storageOk() { return !(st.caps && st.caps.indexOf('worker-storage') < 0); }

    async function load() {
      var d, t0 = Date.now();
      try { d = await api(null); } catch (e) { st.err = e.message; draw(); return; }
      st.err = '';
      var sig = JSON.stringify(d);
      if (sig !== st.sig) { st.sig = sig; st.now = Date.now(); }
      // The code shown in Add a PC works once: when it is no longer waiting before its time, a PC joined with it.
      if (st.adding && st.adding.at < t0 && toMs(st.adding.expiresAt) > Date.now() && !(d.codes || []).some(function (c) { return c.code === st.adding.code; })) {
        var had = ((st.data && st.data.workers) || []).map(function (w) { return w.id; });
        var joined = (d.workers || []).filter(function (w) { return had.indexOf(w.id) < 0; })[0];
        st.adding = null;
        if (joined) opts.toast((joined.name || 'A PC') + ' joined', 'success');
      }
      st.data = d;
      // What Crundi keeps on each PC: asked once a PC is first seen; after that the server tells (worker-storage).
      if (storageOk()) (d.workers || []).forEach(function (w) { if (!w.revoked && !st.storage[w.id] && !st.pend['s' + w.id]) storageStatus(w.id); });
      if (st.sel && !worker(st.sel)) { closeTerm(); st.sel = null; }
      if (!st.sel && st.wide) st.sel = firstId();
      if (st.sel) await loadJobs();
      draw();
    }
    async function loadJobs() {
      var id = st.sel;
      try { st.jobs[id] = (await api({ action: 'jobs', id: id })).jobs || []; } catch (e) { st.jobs[id] = st.jobs[id] || []; }
      var job = st.openJob;
      if (job) {
        var v; try { v = (await api({ action: 'job-log', job: job, tailBytes: 65536 })).job; } catch (e) { /* gone */ }
        // Only for the job still open on the same PC: another may have been opened meanwhile.
        if (v && st.openJob === job && st.sel === id) { st.jobView = v; st.jobFor = job; }
      }
    }
    async function storageStatus(id, scan) {
      st.pend['s' + id] = true;
      try { setStorage(id, await api({ action: scan ? 'worker-storage' : 'worker-storage-status', id: id })); }
      catch (e) { setStorage(id, Object.assign({}, st.storage[id] || {}, e.data || {}, { error: e.message, report: (st.storage[id] && st.storage[id].report) || (e.data && e.data.report) || null })); if (scan) opts.toast(e.message, 'error'); }
      st.pend['s' + id] = false;
      draw();
    }
    function setStorage(id, s) {
      var was = st.storage[id];
      [was, s].forEach(function (x) {
        var r = x && x.report; if (!r) return;
        (r.copies || []).forEach(function (c) { st.names[c.id] = copyName(c) + ' (' + (c.folder || c.id) + ')'; });
        (r.temp || []).forEach(function (t) { st.names[t.id] = cap(t.what || t.id); });
      });
      if (was && JSON.stringify(was) === JSON.stringify(s)) return;
      st.storage[id] = s; st.now = Date.now();
    }
    function firstId() { var ws = (st.data && st.data.workers) || []; return ws.length ? ws[0].id : null; }

    // A running job's output pushes "workers" often: at most one load a second.
    var lastLoad = 0, soonT = 0;
    function soon() {
      if (soonT) return;
      soonT = setTimeout(function () { soonT = 0; lastLoad = Date.now(); load(); }, Math.max(0, 1000 - (Date.now() - lastLoad)));
    }

    // ── Drawing ──
    function draw() {
      if (!st.visible) return;
      cls(root, 'is-wide', st.wide);
      var showDetail = !!(st.sel && worker(st.sel));
      cls(R.cols, 'is-open', showDetail);
      hide(R.dbar, !showDetail);
      hide(R.right, !showDetail);
      drawBar();
      drawDetailBar(showDetail ? worker(st.sel) : null);
      drawList();
      if (showDetail) drawDetail(worker(st.sel));
      armCodeTimer();
    }
    function btn(a, label, ic, extra, attrs) {
      return '<button type="button" class="ds-btn ds-btn--sm' + (extra ? ' ' + extra : '') + '" data-a="' + a + '" data-k="' + a + '"' + (attrs || '') + '>' + (ic ? icon(ic) : '') + '<span class="ds-spin" aria-hidden="true"></span><span>' + label + '</span></button>';
    }
    function amount(b) { return b > 0 ? ' <span class="wk-amt ds-mono">' + esc(size(b)) + '</span>' : ''; }
    // The shared parts, as markup (the same as CrundiDS.empty, notice, failed, loading and pre build): the tab draws by markup.
    function icon2(n, c) { return String(icon(n) || '').replace('class="ic"', 'class="ic ' + c + '"'); }
    function emptyHtml(ic, title, body, acts) {
      return '<div class="ds-empty"><span class="ds-empty__ic">' + icon(ic) + '</span><div class="ds-empty__t">' + esc(title) + '</div>' + (body ? '<div class="ds-empty__s">' + esc(body) + '</div>' : '') + (acts ? '<div class="ds-empty__a">' + acts + '</div>' : '') + '</div>';
    }
    var TONE_IC = { bad: 'alert-triangle', warn: 'alert-triangle', info: 'info', done: 'check' };
    function alertHtml(tone, html, act, ic) {
      return '<div class="ds-alert ds-alert--' + tone + '" role="' + (tone === 'bad' ? 'alert' : 'status') + '">' + icon2(ic || TONE_IC[tone], 'ds-alert__ic') + '<span class="ds-alert__t">' + html + '</span>' + (act || '') + '</div>';
    }
    function failedHtml(text, a) { return alertHtml('bad', esc(text), btn(a, 'Retry', 'refresh', 'ds-alert__act')); }
    function loadHtml() { return '<div class="ds-load" role="status" aria-label="Loading"><span class="ds-spin" aria-hidden="true"></span></div>'; }
    // Output in the shared box: mono on --bg0, at most 320 high, with Copy; lines is markup.
    function preHtml(lines, label, text, key) {
      return '<div class="ds-pre ds-pre--copy"><pre class="ds-pre__t" tabindex="0" role="region" aria-label="' + esc(label) + '" data-r="' + esc(key) + '">' + lines + '</pre>'
        + '<button type="button" class="ds-ib ds-ib--row ds-pre__copy" data-a="copy" data-text="' + esc(text) + '" title="Copy" aria-label="Copy">' + icon('copy') + '</button></div>';
    }
    // Writes a part holding output: it follows the end, unless the person scrolled up in it (then it stays where it was).
    function putOut(node, html, key) {
      var t = node.querySelector('[data-r="' + key + '"]'), y = t ? t.scrollTop : 0, end = !t || t.scrollHeight - t.scrollTop - t.clientHeight <= 24;
      if (!put(node, html)) return;
      t = node.querySelector('[data-r="' + key + '"]');
      if (t) t.scrollTop = end ? t.scrollHeight : y;
    }
    // The server's times are UTC: here they are this place's, a line of the log with its seconds.
    function logText(l) { var a = toMs(l.at); return (a ? clockSec(a) : '') + '  ' + l.text; }

    // The tab's bar: its name on the phone only (the tab strip shows it elsewhere), how many PCs and how many online, Add a PC.
    function drawBar() {
      var ws = (st.data && st.data.workers) || [], on = ws.filter(function (w) { return w.online; }).length;
      var h = '<span class="ds-bar__t">Workers</span>';
      if (ws.length) h += '<span class="ds-bar__meta wk-bar__meta"><span><span class="ds-mono">' + ws.length + '</span> PC' + (ws.length === 1 ? '' : 's') + '</span><span class="ds-bar__sep"></span><span><span class="ds-mono">' + on + '</span> online</span></span>';
      h += '<span class="ds-bar__sp"></span>' + btn('add', 'Add a PC', 'plus', 'ds-btn--primary', st.pend.add ? ' aria-busy="true"' : '');
      put(R.bar, h);
    }
    // A PC's own bar: Back (narrow only: beside the list it is not needed), its name, Rename.
    function drawDetailBar(w) {
      if (!w) return put(R.dbar, '');
      put(R.dbar, '<button type="button" class="ds-ib ds-bar__back" data-a="back" data-k="back" title="Back to the PCs" aria-label="Back to the PCs">' + icon('arrow-left') + '</button>'
        + '<nav class="ds-crumbs" aria-label="Where you are"><span class="ds-crumbs__cur" aria-current="page">' + esc(w.name) + '</span></nav><span class="ds-bar__sp"></span>'
        + btn('rename', 'Rename', 'pencil', 'ds-btn--ghost'));
    }

    function drawList() {
      var ws = (st.data && st.data.workers) || [];
      var h = '';
      if (st.err && !st.data) h += /does not support/.test(st.err) ? emptyHtml('workers', 'This server does not support workers', 'Update the server to use it.') : failedHtml('Could not load the workers: ' + st.err, 'retry');
      else if (!st.data) h += loadHtml();
      else if (st.err) h += failedHtml('Could not refresh the workers: ' + st.err, 'retry');
      if (st.adding || (st.data && (st.data.codes || []).length)) h += addCard();
      if (st.data && !ws.length) {
        h += emptyHtml('workers', 'No PCs yet', 'A worker is a PC or a Linux server this server can use for heavy work: builds, renders and whole chats. The Crundi PC client has a switch for it; other machines run the small crundi-worker program.', btn('add', 'Add a PC', 'plus', 'ds-btn--primary'));
      }
      if (ws.length) {
        h += '<div class="wk-list" role="list">';
        ws.forEach(function (w) {
          var m = rowModel(w, st.storage[w.id], st.now), sel = st.wide && st.sel === w.id;
          h += '<button type="button" role="listitem" class="ds-lrow wk-pc' + (sel ? ' ds-lrow--sel' : '') + (w.revoked ? ' ds-lrow--off' : '') + '" data-a="open" data-id="' + esc(w.id) + '" data-k="pc-' + esc(w.id) + '"' + (sel ? ' aria-current="true"' : '') + '>'
            + '<span class="ds-lrow__lead"><span class="ds-dot ds-dot--' + m.dot + '" aria-hidden="true"></span></span>'
            + '<span class="ds-lrow__name">' + esc(m.name) + '</span>'
            + '<span class="ds-lrow__sub" title="' + esc(m.sub) + '">' + esc(m.sub) + '</span>'
            + '<span class="ds-lrow__rt"><span>' + rtLine(m.rt[0]) + '</span><span>' + rtLine(m.rt[1]) + '</span></span></button>';
        });
        h += '</div>';
      }
      put(R.left, h);
    }
    // "120 GB free" with its figure mono.
    function rtLine(t) { var m = /^(Crundi )?([\d.]+ [A-Z]+)(.*)$/.exec(t || ''); return m ? esc(m[1] || '') + '<span class="ds-mono">' + esc(m[2]) + '</span>' + esc(m[3]) : esc(t || ''); }

    function addCard() {
      var url = (opts.serverUrl && opts.serverUrl()) || location.origin;
      var a = st.adding, h = '<section class="ds-card wk-add" aria-label="Add a PC"><div class="wk-add__head"><span class="wk-add__t">Add a PC</span>'
        + (a ? '<button type="button" class="ds-ib ds-ib--row" data-a="add-close" title="Close" aria-label="Close">' + icon('x') + '</button>' : '') + '</div>';
      h += '<p class="wk-p">On a PC with the Crundi PC client: Settings, Use this PC as a worker. No code needed.</p>';
      if (a) {
        var live = toMs(a.expiresAt) > Date.now(), cmd = 'crundi-worker join ' + url + ' ' + a.code;
        h += '<p class="wk-p">On any other PC or a Linux server, run the crundi-worker program with this code (the tray app asks for it on its first run):</p>'
          + '<div class="wk-code ds-mono' + (live ? '' : ' is-off') + '">' + esc(a.code) + '</div>'
          + '<div class="wk-cmd"><span class="ds-mono">' + esc(cmd) + '</span><button type="button" class="ds-ib ds-ib--row" data-a="copy" data-text="' + esc(cmd) + '" title="Copy the command" aria-label="Copy the command">' + icon('copy') + '</button></div>'
          + '<p class="wk-meta">' + (live ? 'Works once, until <span class="ds-mono">' + esc(clock(a.expiresAt)) + '</span>.' : 'This code has expired.') + ' On a Linux server, add <span class="ds-mono">crundi-worker install-service</span> to keep it running.</p>'
          + (live ? '' : '<div class="wk-acts">' + btn('add', 'New code', 'refresh') + '</div>');
      }
      var waiting = ((st.data && st.data.codes) || []).filter(function (c) { return !a || c.code !== a.code; });
      if (waiting.length) {
        h += '<div class="wk-sub">Join codes waiting</div>';
        waiting.forEach(function (c) {
          h += '<div class="wk-kv"><span class="ds-mono wk-kv__v">' + esc(c.code) + '</span><span class="wk-meta">until <span class="ds-mono">' + esc(clock(c.expiresAt)) + '</span></span>'
            + '<button type="button" class="ds-ib ds-ib--row" data-a="copy" data-text="' + esc(c.code) + '" title="Copy the code" aria-label="Copy the code ' + esc(c.code) + '">' + icon('copy') + '</button></div>';
        });
      }
      return h + '</section>';
    }
    // The one timer: at the end of the shown join codes, so "expired" is said once. Not a loop.
    function armCodeTimer() {
      var ends = ((st.data && st.data.codes) || []).map(function (c) { return toMs(c.expiresAt); });
      if (st.adding) ends.push(toMs(st.adding.expiresAt));
      var next = ends.filter(function (t) { return t > Date.now(); }).sort()[0] || 0;
      if (next === st.codeAt) return;
      clearTimeout(st.codeT); st.codeT = 0; st.codeAt = next;
      if (next && st.visible) st.codeT = setTimeout(function () { st.codeT = 0; st.codeAt = 0; if (st.visible) load(); }, next - Date.now() + 500);
    }

    // ── One PC ──
    function sect(title, right, n) {
      return '<div class="ds-sect wk-sect"><span class="ds-sect__tg"><span class="ds-sect__t">' + esc(title) + '</span>' + (n != null && n !== '' ? '<span class="ds-sect__n">' + esc(n) + '</span>' : '') + '</span>' + (right ? '<span class="ds-sect__r">' + right + '</span>' : '') + '</div>';
    }
    function drawDetail(w) {
      var i = w.info || {}, now = st.now;
      // Head: the name, its state, rename.
      put(R['d-head'], '<header class="wk-head"><span class="ds-dot ds-dot--' + dotOf(w) + '" aria-hidden="true"></span>'
        + '<span class="wk-head__s">' + esc(stateWord(w, now) + (w.online && w.connectedSince ? ', connected ' + ago(w.connectedSince, now) : '')) + (w.version ? ' · <span class="ds-mono">' + esc(w.version) + '</span>' + (updWord(w) ? ', ' + esc(updWord(w)) : '') : '') + '</span></header>'
        + (w.revoked ? alertHtml('warn', 'Its key was revoked: it cannot connect until it joins again with a new code.', '', 'lock') : ''));
      // Figures.
      var gpus = (i.gpus || []).map(function (g) { return (g.name || g.vendor || '') + (g.vramMb ? ' (' + size(mb(g.vramMb)) + ')' : ''); }).join(', ');
      var figs = [
        ['Runs as', (KIND[w.kind] || w.kind || '') + (w.version ? ' ' + w.version : '')],
        ['System', i.os ? [(OS[i.os] || i.os), i.osVersion, i.arch].filter(Boolean).join(' ') : ''],
        ['CPU', i.cpu ? [i.cpu.model, i.cpu.threads ? i.cpu.threads + ' threads' : ''].filter(Boolean).join(', ') : ''],
        ['Memory', i.ramMb ? size(mb(i.ramMb)) + (i.ramFreeMb != null ? ', ' + size(mb(i.ramFreeMb)) + ' free' : '') : ''],
        ['GPU', gpus || (w.info ? 'None found' : '')],
        ['Free disk', i.disk && i.disk.freeMb != null ? size(mb(i.disk.freeMb)) + (i.disk.totalMb ? ' of ' + size(mb(i.disk.totalMb)) : '') : ''],
        ['Work folder', i.workDir || ''],
        ['Load', i.load ? i.load.map(function (x) { return x == null ? '-' : Number(x).toFixed(2); }).join(' ') : ''],
        ['Power', i.onBattery === true ? 'On battery' : i.onBattery === false ? 'Plugged in' : ''],
        ['Claude', i.claudeLoggedIn === true ? 'Signed in' : i.claudeLoggedIn === false ? 'Not signed in' : ''],
        ['Host name', i.hostname || ''],
        ['Joined', w.createdAt ? day(w.createdAt) : ''],
      ].filter(function (x) { return x[1]; });
      var labels = (w.labels || []).map(function (l) { return '<span class="ds-tag' + ((w.customLabels || []).indexOf(l) >= 0 ? ' wk-tag--own' : '') + '">' + esc(l) + '</span>'; }).join('');
      var COPY = { 'Work folder': 1, 'Host name': 1 }, WORDS = { 'Runs as': 1, 'Power': 1, 'Claude': 1, 'Joined': 1 };
      put(R['d-figs'], '<section class="wk-sec">' + (figs.length ? '<div class="ds-card ds-card--list wk-figs"><div class="ds-kv">' + figs.map(function (x) {
        return '<div class="ds-kv__r"><span class="ds-kv__k">' + esc(x[0]) + '</span><span class="ds-kv__v' + (WORDS[x[0]] ? ' ds-kv__v--words' : '') + '">' + esc(x[1]) + '</span>'
          + (COPY[x[0]] ? '<button type="button" class="ds-ib ds-ib--row" data-a="copy" data-text="' + esc(x[1]) + '" title="Copy ' + esc(x[0].toLowerCase()) + '" aria-label="Copy ' + esc(x[0].toLowerCase()) + '">' + icon('copy') + '</button>' : '') + '</div>';
      }).join('') + '</div></div>' : '<p class="wk-meta">No details yet: they come when the PC first connects.</p>')
        + sect('Labels', btn('labels', 'Edit', 'tag', 'ds-btn--ghost'), (w.labels || []).length)
        + '<p class="wk-meta">Jobs ask for labels. The ones in grey come from the PC itself; yours are in white.</p>'
        + (labels ? '<div class="wk-tags">' + labels + '</div>' : '') + '</section>');
      drawPerms(w);
      drawStorage(w);
      drawJobs(w);
      drawTerm(w);
      var tools = Object.keys(i.tools || {}).sort();
      put(R['d-tools'], tools.length ? '<section class="wk-sec">' + sect('Tools found', '', tools.length) + '<div class="wk-tools">' + tools.map(function (k) { return '<span class="wk-tool"><span class="wk-tool__k">' + esc(k) + '</span> <span class="ds-mono">' + esc(i.tools[k]) + '</span></span>'; }).join('') + '</div></section>' : '');
      var logs = (w.logs || []).slice(-50);
      putOut(R['d-log'], '<section class="wk-sec">' + sect('From the PC', '', logs.length || '') + (logs.length ? preHtml(logs.map(function (l) {
        var t = esc(logText(l)) + '\n';
        return l.level === 'error' ? '<span class="ds-pre__e">' + t + '</span>' : l.level === 'warn' ? '<span class="wk-pre__w">' + t + '</span>' : t;
      }).join(''), 'From the PC', logs.map(logText).join('\n'), 'log') : '<p class="wk-meta">Nothing logged yet.</p>') + '</section>', 'log');
      var hist = st.history[w.id];
      put(R['d-hist'], '<section class="wk-sec">' + sect('History', btn('history', hist ? 'Refresh' : 'Show', 'history', 'ds-btn--ghost', st.pend.history ? ' aria-busy="true"' : ''))
        + (hist ? (hist.length ? (function () { var lines = hist.map(function (e) { return (toMs(e.at) ? dayClock(toMs(e.at)) : '') + '  ' + e.type + (e.by ? ' (' + e.by + ')' : '') + (e.to ? ': ' + e.to : ''); }); return preHtml(esc(lines.join('\n')), 'History', lines.join('\n'), 'hist'); })() : '<p class="wk-meta">Nothing yet.</p>') : '') + '</section>');
      var url = (opts.serverUrl && opts.serverUrl()) || location.origin;
      put(R['d-key'], '<section class="wk-sec">' + sect('Its key', '')
        + '<p class="wk-meta">Revoke cuts it off at once and keeps its record; Remove forgets it, with its history.</p><div class="wk-acts">'
        + (w.revoked ? btn('reissue', 'Let it join again', 'refresh') : btn('revoke', 'Revoke its key', 'lock', 'ds-btn--danger'))
        + btn('remove', 'Remove', 'trash', 'ds-btn--danger') + '</div>'
        + (st.rejoin[w.id] ? '<div class="wk-cmd"><span class="ds-mono">crundi-worker join ' + esc(url) + ' ' + esc(st.rejoin[w.id]) + '</span><button type="button" class="ds-ib ds-ib--row" data-a="copy" data-text="' + esc('crundi-worker join ' + url + ' ' + st.rejoin[w.id]) + '" title="Copy the command" aria-label="Copy the command">' + icon('copy') + '</button></div><p class="wk-meta">On the PC. Works once, for 10 minutes.</p>' : '')
        + '</section>');
    }

    function sw(key, on, title, desc, off) {
      var id = 'wk-sw-' + key;
      return '<div class="wk-set' + (off ? ' is-off' : '') + '" data-a="set" data-key="' + key + '"><span class="wk-set__b"><span class="wk-set__t" id="' + id + '">' + esc(title) + '</span><span class="wk-set__d">' + esc(desc) + '</span></span>'
        + '<button type="button" class="ds-switch" role="switch" aria-checked="' + (on ? 'true' : 'false') + '" aria-labelledby="' + id + '" data-k="sw-' + key + '"' + (off ? ' disabled' : '') + '><span class="ds-switch__knob"></span></button></div>';
    }
    var AWAY = [[0, 'Any time'], [5, 'After 5 min idle'], [10, 'After 10 min idle'], [15, 'After 15 min idle'], [30, 'After 30 min idle'], [60, 'After 1 h idle'], [120, 'After 2 h idle'], [240, 'After 4 h idle']];
    function awayOptions(v) {
      var list = AWAY.slice();
      if (v && !list.some(function (x) { return x[0] === v; })) list.push([v, 'After ' + v + ' min idle']);
      return list.sort(function (a, b) { return a[0] - b[0]; }).map(function (x) { return [String(x[0]), x[1]]; });
    }
    function drawPerms(w) {
      var v = w.onlyWhenAwayMin || 0, cur = awayOptions(v).filter(function (x) { return x[0] === String(v); })[0];
      var noIdle = w.info && w.info.idleSec == null;
      var p = st.pend;
      var html = '<section class="wk-sec">' + sect('What it may do', '')
        + sw('allowChats', p.allowChats != null ? p.allowChats : w.allowChats, 'Allow chats', 'Whole chats may run on this PC.')
        + sw('allowCommands', p.allowCommands != null ? p.allowCommands : w.allowCommands, 'Allow commands', 'Builds, renders and other commands from chats and factories.')
        + sw('paused', p.paused != null ? p.paused : w.paused, 'Paused', w.paused && w.pausedBy === 'pc' ? 'Paused from the PC itself. Nothing new starts here; the terminal still works.' : 'Nothing new starts here. The terminal still works.')
        + sw('notOnBattery', p.notOnBattery != null ? p.notOnBattery : w.notOnBattery, 'Not on battery', 'Jobs wait while this PC runs on battery.')
        + '<div class="wk-set wk-set--sel"><span class="wk-set__b"><span class="wk-set__t" id="wk-away-l">Only when I am away</span><span class="wk-set__d">Jobs start only after this PC has been idle that long.' + (noIdle ? ' This PC cannot tell when it is idle, so this has no effect on it.' : '') + '</span></span>'
        + '<button type="button" class="ds-field ds-field--32 ds-field--select wk-away" data-k="away" data-r="away"><span class="ds-field__v">' + esc(cur ? cur[1] : '') + '</span>' + icon('chevron-down') + '</button></div>'
        + '</section>';
      if (put(R['d-perm'], html) && DS && DS.select) {
        var b = R['d-perm'].querySelector('[data-r="away"]');
        DS.select({ el: b, valueEl: b.querySelector('.ds-field__v'), labelEl: R['d-perm'].querySelector('#wk-away-l'), options: awayOptions(v), value: String(v) });
        b.addEventListener('change', function () {
          var id = st.sel;
          api({ action: 'set', id: id, onlyWhenAwayMin: Number(b.value) || 0 }).then(function () { opts.toast('Saved', 'success'); }, function (e) {
            opts.toast(e.message, 'error');
            // Its markup did not change, so the part would not be written again: write it, to show the value kept.
            R['d-perm'].__h = '';
          }).then(load);
        });
      }
    }

    // ── Storage ──
    function drawStorage(w) {
      var s = st.storage[w.id], state = storageState(w, s, st.caps), rep = s && s.report, now = st.now, h = '<section class="wk-sec wk-store" aria-label="Storage">';
      var scanning = !!(s && s.scan && s.scan.state === 'running'), cleaning = !!(s && s.clean && s.clean.state === 'running');
      var can = state === 'report' || state === 'empty';
      h += sect('Storage', state === 'report' ? btn('measure', scanning ? 'Measuring…' : 'Measure again', 'refresh', 'ds-btn--ghost', scanning || cleaning ? ' aria-busy="true"' : '') : '');
      if (state === 'no-server') return put(R['d-store'], h + '<p class="wk-meta">Not supported by this version of the server. Update Crundi on the server to see and clean up what Crundi keeps on this PC.</p></section>');
      if (state === 'loading') return put(R['d-store'], h + loadHtml() + '</section>');
      if (state === 'revoked') return put(R['d-store'], h + '<p class="wk-meta">Its key was revoked, so nothing can be measured or removed on it. What it holds stays on the PC.</p></section>');
      if (state === 'needs-update') h += '<p class="wk-meta">Not supported by this version of the PC app on ' + esc(w.name) + '. Update it there to see and clean up what Crundi keeps on it.</p>';
      if (state === 'offline') h += '<p class="wk-meta">' + esc(w.name) + ' is offline: nothing can be measured or removed until it is back.' + (rep ? ' This is what it held when it was last measured, ' + esc(ago(s.reportAt, now)) + '.' : ' It was never measured.') + '</p>';
      if (state === 'error') h += failedHtml(s.error, 'st-retry');
      if (s && s.scan && s.scan.state === 'failed' && s.scan.error && can) h += alertHtml('bad', 'The last measure did not finish: ' + esc(s.scan.error));
      if (state === 'empty') h += '<p class="wk-meta">' + (scanning ? 'Measuring what Crundi keeps on ' + esc(w.name) + '…' : 'Not measured yet.') + '</p>' + (scanning ? '' : '<div class="wk-acts">' + btn('measure', 'Measure', 'refresh') + '</div>');
      if (s && s.clean && !st.seen[s.clean.req]) h += cleanCard(s, rep);
      if (rep) h += reportHtml(w, s, rep, can && !cleaning, now);
      h += '</section>';
      put(R['d-store'], h);
    }
    function reportHtml(w, s, rep, act, now) {
      var disk = (s.clean && s.clean.disk && s.clean.state === 'done' && toMs(s.clean.endedAt) > toMs(s.reportAt)) ? s.clean.disk : rep.disk || {};
      var t = totals(rep), h = '';
      if (disk.total) {
        var used = Math.max(0, disk.total - disk.free), us = Math.min(1, used / disk.total), cr = Math.min(us, (rep.total || 0) / disk.total);
        h += '<div class="wk-disk"><div class="wk-disk__l"><span><span class="ds-mono">' + esc(size(disk.free)) + '</span> free of <span class="ds-mono">' + esc(size(disk.total)) + '</span></span>'
          + '<span class="wk-meta">Crundi keeps <span class="ds-mono wk-t1">' + esc(size(rep.total || 0)) + '</span> (' + Math.round(cr * 100) + '%)</span></div>'
          + '<span class="ds-mline wk-mline" role="img" aria-label="' + esc(size(disk.free) + ' free of ' + size(disk.total) + ', Crundi keeps ' + size(rep.total || 0)) + '"><span class="ds-mline__fill" style="width:' + (us * 100).toFixed(2) + '%"></span><span class="wk-mline__crundi" style="width:' + (cr * 100).toFixed(2) + '%"></span></span>'
          + '<div class="wk-legend"><span><span class="wk-sw wk-sw--crundi"></span>Crundi</span><span><span class="wk-sw wk-sw--used"></span>Everything else</span><span><span class="wk-sw"></span>Free</span></div></div>';
      }
      h += '<p class="wk-meta">Measured ' + esc(ago(s.reportAt || rep.at, now) || 'at an unknown time') + (rep.tookMs != null ? ', in <span class="ds-mono">' + (Math.round(rep.tookMs / 100) / 10) + ' s</span>' : '') + '. Copies <span class="ds-mono">' + esc(size(t.copies)) + '</span>, of which caches <span class="ds-mono">' + esc(size(t.caches)) + '</span>; the worker’s own files <span class="ds-mono">' + esc(size(t.own)) + '</span>.</p>';
      if (rep.partial) h += alertHtml('warn', 'The scan stopped at its limit (400,000 files or 20 seconds), so some sizes are short and the copies it could not finish may hold work. Measure again to try once more.');
      var chosen = chosenIds(w.id, rep);
      if (act) {
        var fe = freeEstimate(rep, 0, now), ce = cacheEstimate(rep, null);
        h += '<div class="wk-acts">'
          + btn('free', 'Free space' + amount(fe.bytes), 'trash', '', fe.n ? '' : ' disabled title="No finished chat’s copy can go now"')
          + btn('caches-all', 'Clear caches' + amount(ce.bytes), 'layers', '', ce.n ? '' : ' disabled title="No cache that is not in use"')
          + btn('own', 'Remove its own files' + amount(t.own), 'archive', '', t.own ? '' : ' disabled title="None"') + '</div>';
        if (chosen.length) {
          var cb = cacheEstimate(rep, chosen), sb = rep.copies.filter(function (c) { return chosen.indexOf(c.id) >= 0; }).reduce(function (a, c) { return a + (Number(c.bytes) || 0); }, 0);
          h += '<div class="wk-chosen" role="region" aria-label="Chosen copies"><span class="wk-chosen__t"><span class="ds-mono">' + chosen.length + '</span> chosen<span class="wk-chosen__sz"> · <span class="ds-mono">' + esc(size(sb)) + '</span></span></span><span class="ds-bar__sp"></span>'
            + btn('caches-chosen', 'Clear caches' + amount(cb.bytes), 'layers', 'ds-btn--ghost', cb.n ? '' : ' disabled') + btn('remove-chosen', 'Remove', 'trash', 'ds-btn--ghost ds-btn--danger')
            + '<button type="button" class="ds-ib ds-ib--row" data-a="unchoose" data-k="unchoose" title="Choose none" aria-label="Choose none">' + icon('x') + '</button></div>';
        }
      }
      groups(rep).forEach(function (g) {
        h += '<div class="wk-grp">' + sect(g.project || 'No project', '<span class="ds-mono">' + esc(size(g.bytes)) + '</span>', g.copies.length) + '<div class="wk-copies" role="list">';
        g.copies.forEach(function (c) { h += copyRow(w, c, chosen.indexOf(c.id) >= 0, act, now); });
        h += '</div></div>';
      });
      if ((rep.temp || []).length) {
        h += '<div class="wk-grp">' + sect('The worker’s own files', '<span class="ds-mono">' + esc(size(t.own)) + '</span>', rep.temp.length) + '<div class="wk-copies" role="list">';
        rep.temp.forEach(function (x) {
          h += '<div class="wk-cp wk-cp--own" role="listitem"><span class="wk-cp__ic">' + icon('archive') + '</span><span class="wk-cp__b"><span class="wk-cp__n">' + esc(cap(x.what || x.id)) + '</span><span class="wk-cp__s">' + esc(plural(Number(x.files) || 0, 'file')) + '</span></span>'
            + '<span class="wk-cp__rt"><span class="ds-mono wk-t1">' + esc(size(x.bytes)) + '</span></span></div>';
        });
        h += '</div></div>';
      }
      if (!(rep.copies || []).length && !(rep.temp || []).length) h += '<p class="wk-meta">Crundi keeps nothing on this PC.</p>';
      return h;
    }
    function chosenIds(id, rep) {
      var set = st.chosen[id] || [], have = ((rep && rep.copies) || []).map(function (c) { return c.id; });
      return set.filter(function (x) { return have.indexOf(x) >= 0; });
    }
    function copyRow(w, c, on, act, now) {
      var work = c.work === 'yes' || c.work === 'unknown';
      var sub = copySub(c, now), key = 'cp-' + c.id;
      return '<div class="wk-cp' + (on ? ' is-on' : '') + '" role="listitem" data-a="copy-menu" data-id="' + esc(c.id) + '">'
        + (act ? '<label class="ds-check wk-cp__ck" title="Choose"><input class="ds-check__input" type="checkbox" data-a="choose" data-id="' + esc(c.id) + '" data-k="ck-' + esc(c.id) + '"' + (on ? ' checked' : '') + ' aria-label="Choose ' + esc(copyName(c)) + '"><span class="ds-check__box">' + icon('check') + '</span></label>' : '<span class="wk-cp__ic">' + icon(c.kind === 'chat' ? 'message-square' : 'folder') + '</span>')
        + '<span class="wk-cp__b"><span class="wk-cp__n"><span class="wk-cp__nm">' + esc(copyName(c)) + '</span><span class="wk-cp__f ds-mono">' + esc(c.folder || c.id) + '</span></span>'
        + '<span class="wk-cp__s" title="' + esc(sub + (c.why ? '. ' + c.why : '')) + '"><span class="' + (work ? 'wk-warn' : '') + '">' + esc(workWord(c)) + '</span> · ' + esc(sub) + '</span></span>'
        + '<span class="wk-cp__rt"><span class="ds-mono wk-t1">' + esc(size(c.bytes)) + '</span><span>' + (c.cacheBytes > 0 ? 'cache <span class="ds-mono">' + esc(size(c.cacheBytes)) + '</span>' : '') + '</span></span>'
        + (act ? '<button type="button" class="ds-ib ds-ib--row wk-cp__more" data-a="copy-menu" data-id="' + esc(c.id) + '" data-k="' + esc(key) + '" title="What to do with it" aria-label="What to do with ' + esc(copyName(c)) + '" aria-haspopup="menu">' + icon('more') + '</button>' : '')
        + '</div>';
    }
    // The cleanup under way, or how it ended: each asked copy with how it went, then what came besides.
    function cleanCard(s, rep) {
      var c = s.clean, run = c.state === 'running', res = c.results || [], byId = {};
      res.forEach(function (r) { byId[r.id + ':' + r.action] = r; byId[r.id] = byId[r.id] || r; });
      var name = function (id) {
        var x = rep && (rep.copies || []).filter(function (q) { return q.id === id; })[0];
        if (x) return copyName(x) + ' (' + (x.folder || id) + ')';
        if (st.names[id]) return st.names[id];
        // Never the raw id: what kind of thing it was.
        return id.indexOf('temp:') === 0 ? cap(id.slice(5).replace(/[-_]/g, ' ')) || 'The worker’s own files' : id.indexOf('chat:') === 0 ? 'A chat’s folder' : id.indexOf('clone:') === 0 ? 'A project’s clone' : 'A folder';
      };
      var rows = [], shown = {};
      (c.asked && c.asked.copies || []).forEach(function (id) { shown[id] = 1; rows.push({ id: id, r: byId[id + ':delete'] || byId[id] }); });
      (c.asked && c.asked.caches && c.asked.caches.copies || []).forEach(function (id) { if (!shown[id]) { shown[id] = 1; rows.push({ id: id, r: byId[id + ':caches'] || byId[id] }); } });
      res.forEach(function (r) { if (!shown[r.id]) { shown[r.id] = 1; rows.push({ id: r.id, r: r }); } });
      var bad = rows.filter(function (x) { return x.r && !resultWords(x.r).ok; }).length;
      var head = run ? '<span class="ds-spin" aria-hidden="true"></span><span>Cleaning up</span><span class="ds-card__n">' + res.length + ' of ' + Math.max(rows.length, res.length) + '</span>'
        : c.state === 'failed' ? '<span>The cleanup stopped: ' + esc(c.error || 'it did not finish') + '</span>'
          : '<span>Cleanup done: freed <span class="ds-mono">' + esc(size(c.freed || 0)) + '</span>' + (bad ? ', ' + plural(bad, 'item') + ' not removed' : '') + '</span>';
      var h = '<div class="ds-card ds-card--list wk-run' + (bad ? ' ds-card--warn' : '') + '" role="status" aria-live="polite"><div class="ds-card__head">' + head + '<span class="ds-bar__sp"></span>'
        + (run ? '' : '<button type="button" class="ds-ib ds-ib--row" data-a="clean-seen" data-req="' + esc(c.req) + '" title="Put it away" aria-label="Put it away">' + icon('x') + '</button>') + '</div>';
      rows.forEach(function (x) {
        var r = x.r, wd = r ? resultWords(r) : null;
        h += '<div class="ds-card__row"><span class="ds-card__ric' + (wd && !wd.ok ? ' wk-' + (wd.tone || 'warn') : wd ? ' wk-done' : '') + '">' + icon(!r ? 'clock' : wd.ok ? 'check' : 'alert-circle') + '</span><span class="ds-card__rb"><span class="ds-card__rt">' + esc(r && r.title ? r.title : name(x.id)) + '</span>'
          + '<span class="ds-card__rs wk-wrap">' + esc(!r ? (run ? 'Waiting' : 'No answer for it: measure again to see whether it went') : wd.text) + '</span>'
          + (wd && wd.errors && wd.errors.length ? '<span class="wk-errs ds-mono">' + wd.errors.slice(0, 5).map(esc).join('<br>') + '</span>' : '') + '</span>'
          + '<span class="ds-card__ra ds-mono">' + (wd && wd.freed ? esc(size(wd.freed)) : '') + '</span></div>';
      });
      return h + '</div>';
    }

    // ── Jobs ──
    function dur(ms) { if (ms == null) return ''; var s2 = Math.round(ms / 1000); return s2 < 60 ? s2 + ' s' : s2 < 3600 ? Math.floor(s2 / 60) + ' min ' + (s2 % 60) + ' s' : Math.floor(s2 / 3600) + ' h ' + Math.floor((s2 % 3600) / 60) + ' min'; }
    function jobState(j) {
      var tone = j.state === 'done' ? 'ok' : (j.state === 'failed' || j.state === 'lost' || j.state === 'error' || j.state === 'refused') ? 'bad' : j.running ? 'warn' : 'idle';
      var word = j.running ? (j.offline ? 'PC away' : (j.phase || j.state)) : j.state === 'failed' ? 'failed (exit ' + j.exitCode + ')' : j.state;
      return { tone: tone, word: word || '' };
    }
    function drawJobs(w) {
      var list = st.jobs[w.id], now = st.now;
      var h = '<section class="wk-sec">' + sect('Jobs', '', list && list.length ? list.length : '');
      h += '<p class="wk-meta">' + (w.canRunJobs ? 'Commands chats ran here (worker_run).' : w.online ? 'This worker is too old to run commands. Update it on the PC.' : 'Commands chats ran here (worker_run).') + '</p>';
      if (!list) h += loadHtml();
      else if (!list.length) h += '<p class="wk-meta">None yet. A chat runs one with worker_run, a release build for example.</p>';
      else {
        h += '<div class="wk-jobs">';
        list.slice(0, 15).forEach(function (j) {
          var s2 = jobState(j), open = st.openJob === j.job;
          h += '<div class="wk-job"><button type="button" class="ds-lrow wk-job__r" data-a="job" data-job="' + esc(j.job) + '" data-k="job-' + esc(j.job) + '" aria-expanded="' + (open ? 'true' : 'false') + '">'
            + '<span class="ds-lrow__lead"><span class="ds-dot ds-dot--' + s2.tone + (j.running && !j.offline ? ' is-live' : '') + '" aria-hidden="true"></span></span>'
            + '<span class="ds-lrow__name ds-mono wk-job__cmd">' + esc(j.command) + '</span>'
            + '<span class="ds-lrow__sub">' + esc([s2.word, j.project || '', j.branch ? j.branch + (j.commit ? ' ' + String(j.commit).slice(0, 7) : '') : j.source || '', j.artifacts ? plural(j.artifacts.count, 'file') + ' back (' + size(j.artifacts.bytes) + ')' : ''].filter(Boolean).join(' · ')) + '</span>'
            + '<span class="ds-lrow__rt"><span class="ds-mono">' + esc(dur(j.durationMs)) + '</span><span>' + esc(ago(j.createdAt, now)) + '</span></span></button>';
          if (open) {
            var v = st.jobView && st.jobFor === j.job ? st.jobView : null;
            h += '<div class="wk-job__body">' + (j.running ? '<div class="wk-acts">' + btn('job-cancel', 'Cancel', 'stop', 'ds-btn--danger', ' data-job="' + esc(j.job) + '"') + '</div>' : '')
              + (v && v.error ? '<p class="wk-meta wk-bad">' + esc(v.error) + '</p>' : '')
              + (v && v.notes && v.notes.length ? '<p class="wk-meta">' + v.notes.map(esc).join('<br>') + '</p>' : '')
              + (v ? preHtml(esc(v.tail || '(no output yet)'), 'Its output', v.tail || '', 'job') : loadHtml()) + '</div>';
          }
          h += '</div>';
        });
        h += '</div>';
      }
      putOut(R['d-jobs'], h + '</section>', 'job');
    }

    // ── Terminal ──
    function drawTerm(w) {
      var on = !!(st.term && st.term.id === w.id);
      put(R['t-head'], sect('Terminal', w.online ? btn('term', on ? 'New terminal' : 'Open a terminal', 'terminal', 'ds-btn--ghost') + (on ? btn('term-close', 'Close', 'x', 'ds-btn--ghost') : '') : '<span class="wk-sect__note">When the PC is online</span>')
        + (on ? '' : '<p class="wk-meta">A shell on the PC, in its work folder: sign in to GitHub there (gh auth login), install a tool, look around.</p>'));
      hide(R['t-host'], !on);
    }
    function openTerm(id) {
      closeTerm();
      if (!opts.Terminal) { opts.toast('The terminal component did not load on this page.', 'error'); return; }
      var host = document.createElement('div');
      host.className = 'wk-term-wrap';
      host.innerHTML = '<div class="wk-termbar"><span data-r="tstat">Connecting…</span></div><div class="wk-term"></div>';
      R['t-host'].textContent = '';
      R['t-host'].appendChild(host);
      var term = new opts.Terminal({ cursorBlink: false, fontSize: 13, fontFamily: opts.termFont, theme: opts.termTheme, scrollback: 5000, allowProposedApi: true });
      var fit = opts.FitAddon ? new opts.FitAddon.FitAddon() : null;
      if (fit) term.loadAddon(fit);
      var ref = 'w' + (++st.refSeq);
      st.term = { ref: ref, id: id, term: term, fit: fit, host: host, ro: null };
      draw();
      term.open(host.querySelector('.wk-term'));
      try { if (fit) fit.fit(); } catch (e) { /* not laid out */ }
      term.onData(function (data) { opts.send({ type: 'worker-term-input', ref: ref, data: data }); });
      term.onResize(function (sz) { opts.send({ type: 'worker-term-resize', ref: ref, cols: sz.cols, rows: sz.rows }); });
      if (!opts.send({ type: 'worker-term-open', ref: ref, worker: id, cols: term.cols, rows: term.rows })) { termStatus('No connection to the server right now.'); return; }
      termStatus('A shell on the PC');
      if (window.ResizeObserver) { st.term.ro = new ResizeObserver(function () { try { if (fit) fit.fit(); } catch (e) { /* hidden */ } }); st.term.ro.observe(host); }
      setTimeout(function () { try { if (fit) fit.fit(); } catch (e) { /* hidden */ } term.focus({ preventScroll: true }); var sec = R['d-term']; if (sec && sec.scrollIntoView) sec.scrollIntoView({ block: 'nearest' }); }, 40);
    }
    function termStatus(text) { var t = st.term && st.term.host.querySelector('[data-r="tstat"]'); if (t && t.textContent !== text) t.textContent = text; }
    function closeTerm() {
      if (!st.term) return;
      opts.send({ type: 'worker-term-close', ref: st.term.ref });
      try { if (st.term.ro) st.term.ro.disconnect(); } catch (e) { /* gone */ }
      try { st.term.term.dispose(); } catch (e) { /* gone */ }
      R['t-host'].textContent = '';
      st.term = null;
    }

    function onMessage(msg) {
      if (msg.type === 'workers') { if (st.visible) soon(); return; }
      if (msg.type === 'worker-storage') {
        if (!msg.id || !msg.storage) return;
        setStorage(msg.id, msg.storage);
        if (st.visible) draw();
        return;
      }
      if (!st.term || msg.ref !== st.term.ref) return;
      if (msg.type === 'worker-term-data') st.term.term.write(msg.data);
      else if (msg.type === 'worker-term-exit') termStatus(msg.error || ('The shell ended' + (msg.code != null ? ' (exit ' + msg.code + ')' : '') + '.'));
      else if (msg.type === 'worker-term-error') termStatus(msg.error || 'Could not open a terminal.');
    }

    // ── Actions ──
    async function run(fn, okText) {
      try { await fn(); if (okText) opts.toast(okText, 'success'); } catch (e) { opts.toast(e.message, 'error'); }
      await load();
    }
    function ask(preview, o) {
      if (DS && DS.ask) return DS.ask(preview, o);
      opts.toast('The question did not load. Reload the page.', 'error');
      return Promise.resolve(false);
    }
    function select(id) {
      if (st.sel !== id) { closeTerm(); st.openJob = null; st.jobView = null; }
      st.sel = id; st.adding = null; st.now = Date.now();
      draw(); load();
      R.right.scrollTop = 0;
    }
    function back() {
      if (!st.wide && st.sel) { closeTerm(); st.sel = null; st.openJob = null; draw(); var b = R.left.querySelector('[data-k^="pc-"]'); if (b) b.focus({ preventScroll: true }); return true; }
      return false;
    }

    function rename(w) {
      if (!DS || !DS.form) return;
      DS.form({ title: 'Rename ' + w.name, fields: [{ name: 'name', label: 'Name', value: w.name, check: function (v) { return String(v).length > 60 ? 'At most 60 characters' : ''; } }], okLabel: 'Rename', required: 'name',
        onOk: async function (v) { await api({ action: 'rename', id: w.id, name: String(v.name).trim() }); return true; } })
        .then(function (v) { if (v) { opts.toast('Renamed', 'success'); load(); } });
    }
    function editLabels(w) {
      if (!DS || !DS.form) return;
      DS.form({ title: 'Labels of ' + w.name, intro: 'Jobs ask for labels to pick a PC by what it can do. These are yours, beside the ones made from what the PC has.', fields: [{ name: 'labels', label: 'Your labels, separated by commas', value: (w.customLabels || []).join(', '), placeholder: 'fast, studio', mono: true }], okLabel: 'Save',
        onOk: async function (v) { await api({ action: 'set', id: w.id, labels: v.labels }); return true; } })
        .then(function (v) { if (v) { opts.toast('Labels saved', 'success'); load(); } });
    }
    function revoke(w) {
      ask({ title: 'Revoke the key of ' + w.name + '?', body: 'Its key stops working at once and it disconnects. It stays listed as revoked, with its history; it can join again with a new code.', confirm: 'Revoke', danger: true },
        { icon: 'lock', onOk: async function () { if (st.term && st.term.id === w.id) closeTerm(); await api({ action: 'revoke', id: w.id }); return true; } })
        .then(function (yes) { if (yes) { opts.toast('Revoked', 'success'); load(); } });
    }
    function remove(w) {
      ask({ title: 'Remove ' + w.name + '?', body: 'Its key stops working and it is forgotten here, with its history. To use the PC again, it joins with a new code. Nothing on the PC is deleted.', confirm: 'Remove', danger: true },
        { icon: 'trash', onOk: async function () { if (st.term && st.term.id === w.id) closeTerm(); await api({ action: 'remove', id: w.id }); return true; } })
        .then(function (yes) { if (yes) { opts.toast('Removed', 'success'); closeTerm(); st.sel = null; st.openJob = null; st.jobView = null; delete st.storage[w.id]; R.right.scrollTop = 0; load().then(function () { R.right.scrollTop = 0; }); } });
    }

    // Storage actions. Each says what it would free before it asks.
    function report(id) { var s = st.storage[id]; return s && s.report; }
    async function clean(id, body, okText) {
      try {
        var d = await api(Object.assign({ action: 'worker-storage-clean', id: id }, body));
        if (d.clean) setStorage(id, Object.assign({}, st.storage[id], { clean: d.clean }));
        st.chosen[id] = [];
        if (okText) opts.toast(okText, 'success');
        draw();
        return true;
      } catch (e) {
        var why = e.data && e.data.busy ? REFUSED.busy : e.message;
        return { ok: false, error: why };
      }
    }
    function freeSpace(w) {
      var rep = report(w.id), now = Date.now();
      if (!rep || !DS || !DS.form) return;
      var days = [['0', 'Any age'], ['7', 'Not used for 7 days'], ['14', 'Not used for 14 days'], ['30', 'Not used for 30 days'], ['90', 'Not used for 90 days']];
      var line = document.createElement('p');
      line.className = 'ds-dlg__p wk-dlg-est';
      function est(d) {
        var e = freeEstimate(rep, Number(d) || 0, now);
        line.innerHTML = e.n ? 'Frees <span class="ds-mono wk-t1">' + esc(size(e.bytes)) + '</span> from ' + esc(plural(e.n, 'copy', 'copies')) + '.' + (e.kept ? ' ' + esc(plural(e.kept, 'other finished chat')) + ' hold' + (e.kept === 1 ? 's' : '') + ' work or ' + (e.kept === 1 ? 'is' : 'are') + ' in use, and stay' + (e.kept === 1 ? 's' : '') + '.' : '') : 'Nothing to free with this choice.';
      }
      est('0');
      DS.form({
        title: 'Free space on ' + w.name, intro: 'Removes the folders of chats that are over and whose work the server has. Nothing in use and nothing that holds work is touched; a chat started again later makes its folder anew.',
        fields: [{ name: 'days', label: 'Which', kind: 'select', options: days, value: '0' }], okLabel: 'Free space', okIcon: 'trash', extra: line,
        onChange: function (n, v) { est(v); },
        onOk: function (v) { var d = Number(v.days) || 0; if (!freeEstimate(rep, d, now).n) return { ok: false, error: 'Nothing to free with this choice.' }; return clean(w.id, { stale: Object.assign({ finished: true }, d ? { days: d } : {}) }, 'Freeing space'); },
      });
    }
    function clearCaches(w, ids) {
      var rep = report(w.id); if (!rep) return;
      var e = cacheEstimate(rep, ids), all = !ids;
      var copies = rep.copies.filter(function (c) { return e.ids.indexOf(c.id) >= 0; });
      ask({ title: all ? 'Clear every cache on ' + w.name + '?' : 'Clear the caches of ' + plural(copies.length, 'copy', 'copies') + '?', body: 'Build output and installed packages (node_modules, target, .venv and the like) are deleted; the next build makes them again. Frees ' + size(e.bytes) + '.' + (e.skipped ? ' ' + plural(e.skipped, 'copy', 'copies') + ' in use ' + (e.skipped === 1 ? 'is' : 'are') + ' passed by.' : ''),
        files: copies.map(function (c) { return { file: c.folder || c.id, size: size(c.cacheBytes), icon: 'layers' }; }), confirm: 'Clear caches' },
      { icon: 'layers', onOk: function () { return clean(w.id, { caches: all ? { all: true } : { copies: e.ids } }, 'Clearing caches'); } });
    }
    function clearOwn(w) {
      var rep = report(w.id); if (!rep) return;
      var t = totals(rep);
      ask({ title: 'Remove the worker’s own files on ' + w.name + '?', body: 'Pieces of pulls and uploads, output of chats that have ended, records of chats whose folder is gone and logs of jobs that ended. What was written in the last 10 minutes stays. Frees up to ' + size(t.own) + '.',
        files: (rep.temp || []).map(function (x) { return { file: cap(x.what || x.id), size: size(x.bytes), icon: 'archive' }; }), confirm: 'Remove' },
      { icon: 'trash', onOk: function () { return clean(w.id, { caches: { copies: [], own: true } }, 'Removing its own files'); } });
    }
    function removeCopies(w, ids) {
      var rep = report(w.id); if (!rep || !DS || !DS.form) return;
      var copies = rep.copies.filter(function (c) { return ids.indexOf(c.id) >= 0; });
      var safe = [], risky = [], blocked = [];
      copies.forEach(function (c) { var k = removeCheck(c, rep, ids); (k.how === 'safe' ? safe : k.how === 'confirm' ? risky : blocked).push({ c: c, why: k.why }); });
      var n = safe.length + risky.length;
      if (!n) {
        ask({ title: blocked.length === 1 ? copyName(blocked[0].c) + ' cannot be removed now' : 'These cannot be removed now', body: blocked.map(function (x) { return (blocked.length > 1 ? (x.c.folder || x.c.id) + ': ' : '') + x.why; }).join(' '), confirm: 'OK' }, { onOk: function () { return true; } });
        return;
      }
      var bytes = safe.concat(risky).reduce(function (a, x) { return a + (Number(x.c.bytes) || 0); }, 0);
      var intro = 'Their folders are deleted on the PC, up to ' + size(bytes) + '.' + (safe.length ? ' ' + plural(safe.length, 'copy', 'copies') + ' hold' + (safe.length === 1 ? 's' : '') + ' nothing the server does not have.' : '')
        + (blocked.length ? ' ' + plural(blocked.length, 'copy', 'copies') + ' stay' + (blocked.length === 1 ? 's' : '') + ': ' + blocked.map(function (x) { return (x.c.folder || x.c.id) + ', ' + x.why.charAt(0).toLowerCase() + x.why.slice(1); }).join(' ') : '');
      if (risky.length === 1 && copies.length === 1) intro = 'Its folder is deleted on the PC, ' + size(bytes) + '.';
      var fields = [];
      if (risky.length === 1) {
        var r = risky[0], f = r.c.folder || r.c.id;
        fields.push({ name: 'name', label: r.why + ' To remove it with that, type its folder’s name: ' + f, placeholder: f, mono: true, check: function (v) { return v.trim() === f ? '' : 'Type the folder’s name as it is shown'; } });
      } else {
        risky.forEach(function (x, i) { fields.push({ name: 'c' + i, kind: 'check', label: 'Remove ' + (x.c.folder || x.c.id) + ' with what it holds', desc: x.why }); });
      }
      DS.form({
        title: copies.length === 1 ? 'Remove ' + copyName(copies[0]) + '?' : 'Remove ' + plural(n, 'copy', 'copies') + ' from ' + w.name + '?',
        intro: intro, fields: fields, okLabel: 'Remove', okIcon: 'trash', danger: true, required: risky.length === 1 && !safe.length ? 'name' : undefined,
        onOk: function (v) {
          var confirm = [];
          if (risky.length === 1) { if (String(v.name || '').trim() === (risky[0].c.folder || risky[0].c.id)) confirm.push(risky[0].c.id); }
          else risky.forEach(function (x, i) { if (v['c' + i]) confirm.push(x.c.id); });
          var send = safe.map(function (x) { return x.c.id; }).concat(confirm);
          if (!send.length) return { ok: false, error: risky.length === 1 ? 'Type the folder’s name to remove it.' : 'Tick the folders to remove with what they hold.' };
          return clean(w.id, { copies: send, confirm: confirm }, 'Removing');
        },
      });
    }
    function copyMenu(w, id, trigger, x, y) {
      var rep = report(w.id), c = rep && (rep.copies || []).filter(function (q) { return q.id === id; })[0];
      var s = st.storage[w.id];
      if (!c || !DS || !DS.menuAt) return;
      var can = storageState(w, s, st.caps) === 'report' && !(s.clean && s.clean.state === 'running');
      var k = removeCheck(c, rep, [c.id]), on = (st.chosen[w.id] || []).indexOf(c.id) >= 0;
      var items = [
        { label: workWord(c), desc: c.why || (c.work === 'no' ? 'The server has what it holds' : ''), icon: c.work === 'no' ? 'check' : 'alert-triangle', off: true },
        '-',
        { label: 'Clear its caches', icon: 'layers', value: c.cacheBytes > 0 ? size(c.cacheBytes) : '', off: !can || !(c.cacheBytes > 0) || !!c.inUse, desc: !can ? 'Not now' : !(c.cacheBytes > 0) ? 'It has none' : c.inUse ? useWord(c) : (c.caches || []).slice(0, 3).join(', '), run: function () { clearCaches(w, [c.id]); } },
        { label: 'Remove…', icon: 'trash', value: size(c.bytes), danger: true, off: !can || k.how === 'blocked', desc: !can ? 'Not now' : k.how === 'blocked' ? k.why : k.how === 'confirm' ? 'Asks for its folder’s name' : '', run: function () { removeCopies(w, [c.id]); } },
        { label: on ? 'Leave it out of the chosen' : 'Choose it', icon: 'check-square', off: !can, run: function () { choose(w.id, c.id, !on); } },
      ];
      var m = trigger ? DS.menuAt(0, 0, items, { trigger: trigger, title: copyName(c), align: 'end' }) : DS.menuAt(x, y, items, { title: copyName(c) });
      return m;
    }
    function choose(id, cid, on) {
      var set = (st.chosen[id] || []).filter(function (x) { return x !== cid; });
      if (on) set.push(cid);
      st.chosen[id] = set;
      draw();
    }

    root.addEventListener('click', function (ev) {
      var t = ev.target.closest('[data-a]');
      if (!t || !root.contains(t)) return;
      var a = t.getAttribute('data-a'), w = st.sel && worker(st.sel);
      if (t.disabled || t.getAttribute('aria-busy') === 'true') return;
      switch (a) {
        case 'choose': return;   // the change handler
        case 'retry': load(); break;
        case 'add':
          st.pend.add = true; drawBar();
          api({ action: 'code' }).then(function (d) { st.adding = Object.assign({}, d, { at: Date.now() }); }, function (e) { opts.toast(e.message, 'error'); }).then(function () { st.pend.add = false; if (!st.wide) { closeTerm(); st.sel = null; } load(); R.left.scrollTop = 0; });
          break;
        case 'add-close': st.adding = null; draw(); break;
        case 'copy':
          if (DS && DS.copy) DS.copy(t.getAttribute('data-text'));
          else opts.toast('Could not copy: reload the page', 'error');
          break;
        case 'open': select(t.getAttribute('data-id')); break;
        case 'back': back(); break;
        case 'job': st.openJob = st.openJob === t.getAttribute('data-job') ? null : t.getAttribute('data-job'); st.jobView = null; draw(); load(); break;
        case 'job-cancel': ev.stopPropagation(); run(function () { return api({ action: 'job-cancel', job: t.getAttribute('data-job') }); }, 'Cancelling'); break;
        case 'term': if (w) openTerm(w.id); break;
        case 'term-close': closeTerm(); draw(); break;
        case 'rename': if (w) rename(w); break;
        case 'labels': if (w) editLabels(w); break;
        case 'history': if (w) { st.pend.history = true; draw(); api({ action: 'history', id: w.id }).then(function (d) { st.history[w.id] = d.history || []; }, function (e) { opts.toast(e.message, 'error'); }).then(function () { st.pend.history = false; draw(); }); } break;
        case 'revoke': if (w) revoke(w); break;
        case 'reissue': if (w) run(async function () { st.rejoin[w.id] = (await api({ action: 'reissue', id: w.id })).code; }); break;
        case 'remove': if (w) remove(w); break;
        case 'set': {
          if (!w) break;
          var key = t.getAttribute('data-key'), swb = t.querySelector('.ds-switch');
          if (!swb || swb.disabled) break;
          var val = swb.getAttribute('aria-checked') !== 'true', p = { action: 'set', id: w.id };
          p[key] = val; st.pend[key] = val; draw();
          run(function () { return api(p); }).then(function () { delete st.pend[key]; draw(); });
          break;
        }
        case 'measure': if (w) { setStorage(w.id, Object.assign({}, st.storage[w.id], { scan: { state: 'running' } })); draw(); storageStatus(w.id, true); } break;
        case 'st-retry': if (w) { delete st.storage[w.id]; draw(); storageStatus(w.id); } break;
        case 'free': if (w) freeSpace(w); break;
        case 'caches-all': if (w) clearCaches(w, null); break;
        case 'own': if (w) clearOwn(w); break;
        case 'caches-chosen': if (w) clearCaches(w, chosenIds(w.id, report(w.id))); break;
        case 'remove-chosen': if (w) removeCopies(w, chosenIds(w.id, report(w.id))); break;
        case 'unchoose': if (w) { st.chosen[w.id] = []; draw(); } break;
        case 'clean-seen': st.seen[t.getAttribute('data-req')] = 1; draw(); break;
        case 'copy-menu':
          if (!w || ev.target.closest('.ds-check')) break;
          ev.stopPropagation();
          if (t.tagName === 'BUTTON') copyMenu(w, t.getAttribute('data-id'), t);
          else copyMenu(w, t.getAttribute('data-id'), null, ev.clientX, ev.clientY);
          break;
      }
    });
    root.addEventListener('change', function (ev) {
      var t = ev.target;
      if (t.getAttribute('data-a') === 'choose' && st.sel) choose(st.sel, t.getAttribute('data-id'), t.checked);
    });

    // Wide or narrow by the columns' own box, as ds-cols decides: the list beside the PC from 760.
    function measure() {
      var wd = R.cols.getBoundingClientRect().width;
      if (!wd) return;
      var wide = wd >= 760;
      if (wide === st.wide) return;
      st.wide = wide;
      if (wide && !st.sel) { st.sel = firstId(); if (st.sel) load(); }
      draw();
    }
    if (window.ResizeObserver) new ResizeObserver(measure).observe(R.cols);

    var view = {
      show: function () {
        st.visible = true;
        measure();
        if (opts.caps && !st.caps) Promise.resolve(opts.caps()).then(function (c) { if (c && !st.caps) { st.caps = c; draw(); } }, function () { /* unknown: asked as if supported */ });
        draw();
        load();
      },
      hide: function () { st.visible = false; clearTimeout(st.codeT); st.codeT = 0; st.codeAt = 0; },
      refresh: load,
      back: function () { return st.visible && back(); },
      onMessage: onMessage,
    };
    active = view;
    return view;
  }

  window.CrundiWorkers = {
    mount: mount,
    handleMessage: function (msg) { if (active) active.onMessage(msg); },
    _: _,
  };
})();
