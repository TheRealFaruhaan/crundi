/**
 * crundi-git.js — the Git tab, web (docs/build/redesign-7b.md, 1.1, 3, 5 and 7.1). window.CrundiGit.
 *
 * A plain script served from /vendor/, outside src/webapp-html.js (one template literal). Its styles are the gt- rules
 * of src/design-system/git.css; the diff view is app/vendor/crundi-diff.js. The screens are drawn as
 * mockups/git-redesign.html draws them (the visual spec, 0.3).
 *
 *   CrundiGit.mount(el, ctx) -> { show(), hide(), setProject(alias), event(name, data), openFile(path, view), back(),
 *                                 compare(from, to), merge(ref), destroy(), store }
 *     ctx: factoryCtx's shape: apiFetch, ic, toast, project(), projects(), role(), caps(), canDrag, openMenu,
 *     openChatWith, download; and, where the page has them: ask(preview, { onOk }) and form(o) (default CrundiDS.ask
 *     and CrundiDS.form, else the page's own dialog here), openFile(path), showInFiles(path), openWindow(title) ->
 *     { el, close }, wireDrag(el), openTerminal(), collabPush(), collabMerge().
 *   CrundiGit.store(ctx, env) -> the data layer alone (below); env: { setTimeout, clearTimeout, document, storage } for tests
 *   CrundiGit.graphRow(row, { set, cols, head, dash }) -> one row's lanes as SVG markup
 *   CrundiGit.GEOMETRY                 the graph's sizes (scripts/fixtures/git/geometry.json, held equal by the test)
 *   CrundiGit.refsFromLog(strings)     the older server's "HEAD -> dev, tag: v1" as ref marks
 *   CrundiGit.ago(date, now)           "12 min", "3 h", "Yesterday", "20 Dec": worked out when drawn, never ticking
 *   CrundiGit.MENUS                    the menus' items, one table (6.3)
 *
 * The data layer, one per mount:
 *   refresh({ fresh })          GET /api/git/repos?since=<rev>: same -> nothing at all; else only the repositories
 *                               whose own rev moved are asked for info (those on view), the rest marked to ask later
 *   start() / stop()            the quiet question every 8 s, only while shown and the page is visible; at once on
 *                               showing, on a git event and after an own write; one request at a time
 *   want(repo, on)              a repository on view (unfolded or open): its info is kept current
 *   info(repo)  diff(repo, file, o)  graph(repo) / graphMore(repo) / graphReset(repo, { refs, q })  refs(repo)
 *   stashes(repo)  show(repo, hash)  log(repo, o)  conflicts(repo)  conflict(repo, file)
 *   stage(repo, files)  unstage(repo, files)  commit(repo, message)  act(repo, act, args)  preview(repo, act, args)
 *   cancel(id)  ops()           running operations, from the answers, the git-op event and GET /api/git/op
 *   commitText(repo) / setCommitText(repo, text)   kept per repository, per device, until committed
 *   folds() / setFold(repo, open)                  { repo: 1 open | 0 folded } as the person left them, per project, per device
 *   on(fn) -> off               fn(type, detail): 'list', 'moved', 'info', 'op', 'graph', 'error'
 *
 * The older server (3.1): without git-repos, the root repository only, today's routes, and repo is never sent; without
 * git-graph, the views it lacks answer code "unsupported-server" with "This server does not support it yet. Update the
 * server to use it", history comes from /api/git/log as a flat list, and a diff is built here from git's own patch.
 *
 * Nothing runs on a clock while hidden: the one timer is cleared by stop() and by the page going out of sight, and an
 * answer that is the same writes nothing (no event, no DOM). The screens write only the parts whose markup changed
 * (rows are keyed); a scroll draws the graph's rows in view in one frame; a spinner exists only while git works.
 */
(function () {
  'use strict';

  var POLL_MS = 8000;
  var OP_MS = 1500;
  var MSG_KEY = 'crundi_git_msg:';     // + project + ':' + repo
  var FOLD_KEY = 'crundi_git_folds:';  // + project
  var OLDER = 'This server does not support it yet. Update the server to use it';
  var OLDER_ONE = 'Not supported by this server';   // a menu item's reason (4.3)
  var WIDE_AT = 900;                   // the tab's own width from which the list and what is chosen sit side by side

  /** The graph's sizes, one place: scripts/fixtures/git/geometry.json (the test holds them equal). */
  var GEOMETRY = Object.freeze({
    wide: Object.freeze({ row: 28, lane: 16, first: 10, max: 12, corner: 10 }),
    panel: Object.freeze({ row: 44, lane: 12, first: 10, max: 6, corner: 9 }),
    phone: Object.freeze({ row: 56, lane: 12, first: 10, max: 6, corner: 9 }),
    stroke: 1.5,
    dot: 4,
    merge: 3.5,
    head: 6,
    headDot: 3,
  });

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function qs(o) {
    var out = [];
    Object.keys(o).forEach(function (k) {
      var v = o[k];
      if (v === undefined || v === null || v === false) return;
      out.push(encodeURIComponent(k) + '=' + encodeURIComponent(v === true ? '1' : String(v)));
    });
    return out.join('&');
  }
  function baseName(p) { var s = String(p || ''); var i = s.lastIndexOf('/'); return i >= 0 ? s.slice(i + 1) : s; }
  function dirOf(p) { var s = String(p || ''); var i = s.lastIndexOf('/'); return i >= 0 ? s.slice(0, i) : ''; }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }
  function sameJson(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  /** A time as the screens say it, worked out when drawn ("12 min", "3 h", "Yesterday", "20 Dec", "20 Dec 2025"). */
  function ago(date, now) {
    var t = typeof date === 'number' ? date : Date.parse(date);
    if (!isFinite(t)) return '';
    now = now || Date.now();
    var s = Math.max(0, (now - t) / 1000);
    if (s < 60) return 'now';
    if (s < 3600) return Math.floor(s / 60) + ' min';
    var d = new Date(t), n = new Date(now);
    var day = function (x) { return new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(); };
    var days = Math.round((day(n) - day(d)) / 86400000);
    if (days === 0) return Math.floor(s / 3600) + ' h';
    if (days === 1) return 'Yesterday';
    return d.getDate() + ' ' + MONTHS[d.getMonth()] + (d.getFullYear() === n.getFullYear() ? '' : ' ' + d.getFullYear());
  }
  function longTime(date) {
    var t = Date.parse(date);
    if (!isFinite(t)) return '';
    return window.CrundiDS ? window.CrundiDS.dateText(t, { today: true }) : new Date(t).toISOString();
  }

  // ─── The graph's rows ───────────────────────────────────────────────────

  function geo(set) { return GEOMETRY[set] || GEOMETRY.wide; }
  /** The lanes' column for cols lanes: as wide as the widest row on view, so the text beside lines up. */
  function lanesWidth(cols, set) {
    var g = geo(set);
    cols = Math.max(1, Math.min(g.max, cols || 1));
    return g.first + 2 + cols * g.lane + (set === 'wide' || !set ? 4 : 0);
  }
  function n1(x) { return Math.round(x * 10) / 10; }

  /**
   * One row's lanes (2.5, 0.3): every seg from its top edge, or the dot, to its bottom edge, or the dot. A line that
   * changes lane leaves or meets the dot's level, runs sideways and turns once with a rounded corner (geometry
   * `corner`). The dot at the middle of the row in its lane: filled; a merge a ring; HEAD a ring with a dot; the
   * uncommitted changes a dashed ring. Lanes past the most drawn share the last column at 40%.
   */
  function graphRow(row, o) {
    o = o || {};
    var set = o.set || 'wide', g = geo(set), G = GEOMETRY;
    var H = o.height || g.row, mid = H / 2;
    var cols = Math.max(1, Math.min(g.max, o.cols || row.width || 1));
    var W = o.width || lanesWidth(cols, set);
    var X = function (i) { return g.first + Math.min(i, g.max - 1) * g.lane; };
    var xd = X(row.lane || 0);
    var segs = (row.segs || []).slice().sort(function (a, b) { return (b.dash ? 1 : 0) - (a.dash ? 1 : 0) || Math.abs(b.to - b.from) - Math.abs(a.to - a.from); });
    var parts = [];
    segs.forEach(function (s) {
      var x1 = X(s.from), x2 = X(s.to), d;
      var turn = function (a, b) { return Math.min(g.corner, Math.abs(b - a) / (s.part === 'through' ? 2 : 1), mid); };
      if (s.part === 'through') {
        if (x1 === x2) d = 'M' + n1(x1) + ' 0V' + H;
        else {
          var q = turn(x1, x2), sg = x2 > x1 ? 1 : -1;
          d = 'M' + n1(x1) + ' 0V' + n1(mid - q) + 'Q' + n1(x1) + ' ' + n1(mid) + ' ' + n1(x1 + sg * q) + ' ' + n1(mid) + 'H' + n1(x2 - sg * q) + 'Q' + n1(x2) + ' ' + n1(mid) + ' ' + n1(x2) + ' ' + n1(mid + q) + 'V' + H;
        }
      } else if (s.part === 'in') {
        if (x1 === xd) d = 'M' + n1(x1) + ' 0V' + n1(mid);
        else { var qi = turn(x1, xd), si = xd > x1 ? 1 : -1; d = 'M' + n1(x1) + ' 0V' + n1(mid - qi) + 'Q' + n1(x1) + ' ' + n1(mid) + ' ' + n1(x1 + si * qi) + ' ' + n1(mid) + 'H' + n1(xd); }
      } else {
        if (x2 === xd) d = 'M' + n1(xd) + ' ' + n1(mid) + 'V' + H;
        else { var qo = turn(xd, x2), so = x2 > xd ? 1 : -1; d = 'M' + n1(xd) + ' ' + n1(mid) + 'H' + n1(x2 - so * qo) + 'Q' + n1(x2) + ' ' + n1(mid) + ' ' + n1(x2) + ' ' + n1(mid + qo) + 'V' + H; }
      }
      var more = s.from >= g.max || s.to >= g.max;
      parts.push('<path class="' + (s.dash ? 'gt-dash' : 'gt-c' + ((s.color | 0) % 8)) + (more ? ' gt-more' : '') + '" d="' + d + '"/>');
    });
    var head = !!o.head, merge = (row.parents || []).length > 1, past = (row.lane || 0) >= g.max ? ' gt-more' : '';
    var c = 'gt-c' + ((row.color | 0) % 8);
    parts.push('<circle class="gt-knock" cx="' + n1(xd) + '" cy="' + n1(mid) + '" r="7"/>');
    if (o.dash) parts.push('<circle class="gt-dot--dash" cx="' + n1(xd) + '" cy="' + n1(mid) + '" r="' + G.dot + '"/>');
    else if (head) parts.push('<circle class="gt-dot--head' + past + '" cx="' + n1(xd) + '" cy="' + n1(mid) + '" r="' + G.head + '"/><circle class="gt-dot--hd' + past + '" cx="' + n1(xd) + '" cy="' + n1(mid) + '" r="' + G.headDot + '"/>');
    else if (merge) parts.push('<circle class="' + c + ' gt-dot--merge' + past + '" cx="' + n1(xd) + '" cy="' + n1(mid) + '" r="' + G.merge + '"/>');
    else parts.push('<circle class="' + c + ' gt-dot' + past + '" cx="' + n1(xd) + '" cy="' + n1(mid) + '" r="' + G.dot + '"/>');
    return '<svg class="gt-lanes" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true" focusable="false">' + parts.join('') + '</svg>';
  }

  /** The older server's log refs ("HEAD -> dev", "origin/dev", "tag: v1", "HEAD") as the graph's ref marks. */
  function refsFromLog(list) {
    var out = [];
    (list || []).forEach(function (s) {
      s = String(s).trim();
      var m;
      if (!s || s === 'origin/HEAD' || /\/HEAD$/.test(s)) return;
      if ((m = /^HEAD -> (.+)$/.exec(s))) out.push({ name: m[1], kind: 'branch', current: true });
      else if ((m = /^tag: (.+)$/.exec(s))) out.push({ name: m[1], kind: 'tag' });
      else if (s === 'HEAD') out.push({ name: 'HEAD', kind: 'head' });
      else if (s.indexOf('/') > 0 && /^[^/]+\//.test(s) && !/^(feature|fix|bug|release|hotfix|feat|try|chore)\//.test(s)) out.push({ name: s, kind: 'remote' });
      else out.push({ name: s, kind: 'branch' });
    });
    return out;
  }

  // ─── The data layer ─────────────────────────────────────────────────────

  function store(ctx, env) {
    env = env || {};
    var setT = env.setTimeout || window.setTimeout.bind(window);
    var clearT = env.clearTimeout || window.clearTimeout.bind(window);
    var doc = env.document || (typeof document !== 'undefined' ? document : null);
    var storage = env.storage || (function () { try { return window.localStorage; } catch (e) { return null; } })();

    var S = {
      project: '',
      shown: false,
      list: null,          // { rev, truncated, repos: [...] } (older: synthesised from info)
      infos: {},           // repo -> info answer
      infoRev: {},         // repo -> the repo rev its info was read at
      infoText: {},        // older server: repo -> info as text
      infoErr: {},         // repo -> the failed info answer: not asked again at that rev until Try again or Refresh
      infoErrRev: {},      // repo -> the list's rev when its info read failed: a moved rev reads it again (F187)
      want: {},            // repo -> true while on view
      error: null,         // { error, code, detail } when nothing could be read
      graphs: {},          // repo -> { key, rows, cursor, done, loading, flat, error, rev }
      ops: {},             // id -> op
      opSeen: {},          // id -> when it was first seen running (a list asked before then cannot say it is gone)
      opAsking: {},        // id -> its own state is being asked
      reading: {},         // repo -> its info is being read
      offline: false,      // the last request could not reach the server
      inflight: null,
      again: false,
      timer: 0,
      opTimer: 0,
      gen: 0,              // bumped by setProject: a late answer for another project is dropped
    };
    var subs = [];

    function emit(type, detail) { subs.slice().forEach(function (fn) { try { fn(type, detail); } catch (e) { /* a listener's fault stays its own */ } }); }

    function caps() {
      var c = typeof ctx.caps === 'function' ? ctx.caps() : ctx.caps;
      var has = function (n) {
        if (!c) return false;
        if (Array.isArray(c)) return c.indexOf(n) >= 0;
        if (typeof c.has === 'function') return c.has(n);
        return !!c[n];
      };
      // stashParts: stash-save takes what and files (card 60a28b402c67eb2b); an older server would stash everything.
      return { repos: has('git-repos'), graph: has('git-graph'), commitAct: has('git-commit-act'), stashParts: has('git-stash-parts') };
    }
    function role() { return typeof ctx.role === 'function' ? ctx.role() : (ctx.role || 'owner'); }
    function collab() { return role() === 'collaborator'; }
    function visible() { return !doc || doc.visibilityState === undefined || doc.visibilityState === 'visible'; }

    async function call(path, init) {
      var res;
      try { res = await ctx.apiFetch(path, init); } catch (e) {
        S.offline = true;
        return { ok: false, code: 'offline', error: 'The server cannot be reached', detail: String(e && e.message || e) };
      }
      if (!res) { S.offline = true; return { ok: false, code: 'offline', error: 'The server cannot be reached' }; }
      // Reached again after it could not be: what said "cannot be reached" can go.
      if (S.offline) { S.offline = false; emit('online', {}); }
      if (res.status === 404) {
        // An older server answers a route it does not have with { error: 'Not found' } and no ok; a missing project has ok: false.
        var j404 = null;
        try { j404 = await res.json(); } catch (e) { /* none */ }
        if (!j404 || (j404.ok === undefined && /^not found$/i.test(String(j404.error || '')))) return { ok: false, code: 'unsupported-server', error: OLDER, status: 404 };
        return Object.assign({ code: 'no-project' }, j404, { ok: false });
      }
      var j;
      try { j = await res.json(); } catch (e) { return { ok: false, code: 'git', error: 'Git could not do it', detail: 'The answer could not be read (' + res.status + ')' }; }
      if (j && typeof j === 'object' && res.status === 403 && j.ok !== true) { j.ok = false; j.code = j.code || 'forbidden'; }
      return j;
    }
    function get(path, params) { return call(path + '?' + qs(params)); }
    function post(path, body) { return call(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }

    /** The address of a repository for this server: repo only where the server knows it (an older one acts on the root). */
    function addr(repo, extra) {
      var o = { project: S.project };
      if (caps().repos && repo) o.repo = repo;
      return Object.assign(o, extra || {});
    }

    // ── the poll ──
    function schedule() {
      clearT(S.timer); S.timer = 0;
      if (!S.shown || !visible() || !S.project) return;
      S.timer = setT(function () { S.timer = 0; refresh(); }, POLL_MS);
    }
    function onVisibility() {
      if (!S.shown) return;
      if (visible()) { refresh(); askOps(); }
      else { clearT(S.timer); S.timer = 0; clearT(S.opTimer); S.opTimer = 0; }
    }
    if (doc && doc.addEventListener) doc.addEventListener('visibilitychange', onVisibility);

    function refresh(o) {
      o = o || {};
      if (!S.project) return Promise.resolve();
      if (S.inflight) { S.again = true; if (o.fresh) S.againFresh = true; return S.inflight; }
      clearT(S.timer); S.timer = 0;
      var gen = S.gen;
      S.inflight = (caps().repos ? refreshRepos(o, gen) : refreshOlder(gen)).catch(function (e) {
        if (gen !== S.gen) return;
        if (!S.list) { S.error = { ok: false, code: 'git', error: 'Could not read git', detail: String(e && e.message || e) }; emit('error', S.error); }
      }).then(function () {
        // An old project's request ends after the new one started: it leaves the new one's request alone (F48c).
        if (gen !== S.gen) return;
        S.inflight = null;
        if (S.again) { var f = S.againFresh; S.again = false; S.againFresh = false; return refresh({ fresh: f }); }
        schedule();
      });
      return S.inflight;
    }

    async function refreshRepos(o, gen) {
      var params = { project: S.project };
      if (S.list && S.list.rev && !o.fresh) params.since = S.list.rev;
      if (o.fresh) params.fresh = 1;
      var asked = Date.now();
      var a = await get('/api/git/repos', params);
      if (gen !== S.gen) return;
      if (a && a.code === 'unsupported-server') return refreshOlder(gen);
      if (!a || !a.ok) {
        // A list we have stays, and why it may be old is said over it (F91).
        if (!S.list || (a && (a.code === 'not-a-repo' || a.code === 'no-project'))) {
          var err = a || { ok: false, code: 'git', error: 'Could not read git' };
          S.stale = null;
          if (!sameJson(S.error, err)) { S.error = err; S.list = null; emit('error', err); }
        } else {
          var old = a || { ok: false, code: 'git', error: 'Could not read git' };
          if (!sameJson(S.stale, old)) { S.stale = old; emit('stale', old); }
        }
        return;
      }
      if (S.stale) { S.stale = null; emit('stale', null); }
      // Refresh asks again for every repository whose info read failed (F187).
      if (o.fresh) Object.keys(S.infoErr).forEach(function (k) { S.infoErrRev[k] = null; delete S.infoRev[k]; });
      if (a.same) { await readBehind(gen); return; }     // nothing moved: nothing is written; only an info still owed is read
      var before = S.list ? keyed(S.list.repos) : {};
      // No repository here ({ ok: true, repos: [] }): "This folder is not a git repository" (G17), drawn once.
      var listChanged = !S.list || !sameJson(stripRevs(S.list), stripRevs(a)) || !!S.error;
      S.list = { rev: a.rev, truncated: !!a.truncated, repos: a.repos || [] };
      if (S.error) { S.error = null; }
      var moved = [];
      S.list.repos.forEach(function (r) {
        var was = before[r.repo];
        if (!was || was.rev !== r.rev) moved.push(r.repo);
        if (r.op) trackOp(Object.assign({ repo: r.repo }, r.op));
        else dropGone(r.repo, asked);
      });
      // What is not on view is read again when it is shown: its graph is marked old. Also one whose first read is out:
      // that read may have left before the move.
      moved.forEach(function (k) { var g = S.graphs[k]; if (g && (g.rows.length || g.error || g.loading)) g.stale = true; });
      // Gone repositories leave their cache.
      Object.keys(S.infos).forEach(function (k) { if (!S.list.repos.some(function (r) { return r.repo === k; })) { delete S.infos[k]; delete S.infoRev[k]; } });
      if (S.list.repos.length === 1) S.want[S.list.repos[0].repo] = true;
      // Only what is drawn moving is news: a rev alone that moved is read below, as info, and said only if it differs.
      if (listChanged) emit('list', { list: S.list, moved: moved });
      if (moved.length && Object.keys(before).length) emit('moved', { repos: moved });
      await readBehind(gen);
    }
    // Each repository on view whose info was read at another rev, or never, is read; one whose read failed at this very
    // rev waits for Try again, Refresh or a move (F33, F187).
    function errHeld(repo, rev) { return !!S.infoErr[repo] && S.infoErrRev[repo] === rev; }
    function readBehind(gen) {
      if (!S.list) return Promise.resolve();
      var asks = [];
      S.list.repos.forEach(function (r) {
        if (r.error || errHeld(r.repo, r.rev) || S.reading[r.repo]) return;
        if (S.infoRev[r.repo] === r.rev && S.infos[r.repo]) return;
        if (!S.want[r.repo]) { delete S.infoRev[r.repo]; return; }
        asks.push(readInfo(r.repo, r.rev, gen));
      });
      return Promise.all(asks);
    }
    // A running operation the list no longer shows: it ended (maybe while the page was hidden) or the server restarted.
    // Its own answer is asked: it ends with its result and its callbacks; only one the server does not know goes (F195).
    function dropGone(repo, since) {
      Object.keys(S.ops).forEach(function (k) {
        var op = S.ops[k];
        if (op.state !== 'running' || (op.repo || '') !== repo || !(S.opSeen[k] < since) || S.opAsking[k]) return;
        askOp(op, S.gen).then(function (gone) { if (gone) refresh({ fresh: true }); });
      });
    }
    /** One operation's state, asked; true when the server does not know it (it is dropped). */
    async function askOp(op, gen) {
      S.opAsking[op.id] = true;
      var a;
      try { a = await get('/api/git/op', { project: S.project, id: op.id }); } finally { delete S.opAsking[op.id]; }
      if (gen !== S.gen) return false;
      if (a && a.ok && a.op) { trackOp(Object.assign({ repo: op.repo }, a.op)); return false; }
      if (a && a.ok === false && (a.code === 'not-found' || a.code === 'unsupported-server') && S.ops[op.id] && S.ops[op.id].state === 'running') {
        // The server does not know it (it restarted): it is dropped, and the list says how things are now.
        delete S.ops[op.id];
        emit('op', { op: Object.assign({}, op, { state: 'gone' }), was: op });
        return true;
      }
      return false;
    }

    async function readInfo(repo, rev, gen) {
      var params = addr(repo);
      var had = S.infos[repo];
      if (had && S.infoRev[repo]) params.since = S.infoRev[repo];
      S.reading[repo] = true;
      var a = await get('/api/git/info', params);
      if (gen !== S.gen) return;
      delete S.reading[repo];
      var wasErr = !!S.infoErr[repo];
      if (a && a.ok && a.same) {
        S.infoRev[repo] = rev;
        if (wasErr) { delete S.infoErr[repo]; delete S.infoErrRev[repo]; emit('info', { repo: repo, info: had || null }); }
        return;
      }
      if (!a || !a.ok) {
        // Said once, with Try again; not asked again by itself at this rev (an error stops asking). Older info held stays
        // under the error line (F187).
        S.infoErr[repo] = a || { ok: false, code: 'git', error: 'Git could not do it' };
        S.infoErrRev[repo] = rev;
        emit('info', { repo: repo, info: had || null, error: S.infoErr[repo] });
        return;
      }
      delete S.infoErr[repo]; delete S.infoErrRev[repo];
      S.infoRev[repo] = rev || a.rev;
      if (had && sameJson(had, a) && !wasErr) return;
      S.infos[repo] = a;
      emit('info', { repo: repo, info: a });
    }

    async function refreshOlder(gen) {
      var a = await get('/api/git/info', { project: S.project });
      if (gen !== S.gen) return;
      var text = JSON.stringify(a);
      if (S.infoText[''] === text) return;     // equal is the same as same: nothing written
      var first = S.infoText[''] === undefined;
      S.infoText[''] = text;
      if (!a || !a.ok) {
        var err = a && a.code === 'offline' ? a : { ok: false, code: 'not-a-repo', error: 'Not a git repository', detail: a && a.error };
        S.error = err; S.list = null; S.infos = {};
        emit('error', err);
        return;
      }
      S.error = null;
      var files = a.files || [];
      var counts = { files: 0, staged: 0, unstaged: 0, untracked: 0, conflicted: 0 };
      var seen = {};
      files.forEach(function (f) {
        if (!seen[f.file]) { seen[f.file] = 1; counts.files++; }
        if (f.status === 'untracked') counts.untracked++;
        else if (f.staged) counts.staged++;
        else counts.unstaged++;
        if (f.xy && /U|AA|DD/.test(f.xy)) counts.conflicted++;
      });
      var detached = a.branch === 'HEAD';
      S.list = { rev: null, older: true, truncated: false, repos: [{
        repo: '', name: S.project, dir: '', kind: 'root', above: false, linkedTo: null, rev: null,
        head: { branch: detached ? '' : a.branch, detached: detached, hash: '', short: '', unborn: false },
        upstream: null, ahead: a.ahead || 0, behind: a.behind || 0, counts: counts, stashes: null, doing: null, worktrees: [], op: null,
      }] };
      S.infos[''] = a;
      S.want[''] = true;
      emit('list', { list: S.list, moved: [''] });
      if (!first) emit('moved', { repos: [''] });
      emit('info', { repo: '', info: a });
    }

    function keyed(list) { var o = {}; (list || []).forEach(function (r) { o[r.repo] = r; }); return o; }
    function stripRevs(l) { return { truncated: !!l.truncated, repos: (l.repos || []).map(function (r) { var c = Object.assign({}, r); delete c.rev; return c; }) }; }

    // ── running operations ──
    function trackOp(op) {
      if (!op || !op.id) return;
      var was = S.ops[op.id];
      if (was && was.repo != null && op.repo == null) op = Object.assign({ repo: was.repo }, op);
      if (was && sameJson(was, op)) return;
      // An ended operation never runs again: a late "running" (an older answer, the list's copy) is dropped.
      if (was && was.state !== 'running' && op.state === 'running') return;
      if (op.state === 'running' && !S.opSeen[op.id]) S.opSeen[op.id] = Date.now();
      S.ops[op.id] = op;
      emit('op', { op: op, was: was || null });
      if (op.state !== 'running' && was && was.state === 'running') refresh();
      watchOps();
    }
    function running() { return Object.keys(S.ops).map(function (k) { return S.ops[k]; }).filter(function (o) { return o.state === 'running'; }); }
    function watchOps() {
      clearT(S.opTimer); S.opTimer = 0;
      if (!running().length || !S.shown || !visible()) return;
      S.opTimer = setT(function () { S.opTimer = 0; askOps(); }, OP_MS);
    }
    async function askOps() {
      var list = running();
      if (!list.length || !caps().graph) return;
      var gone = false, gen = S.gen;
      await Promise.all(list.map(async function (op) { if (S.opAsking[op.id]) return; if (await askOp(op, gen)) gone = true; }));
      if (gen !== S.gen) return;
      if (gone) refresh({ fresh: true });
      watchOps();
    }
    // Finished ones go after 10 minutes, as the server's (looked at when one is added, never on a clock).
    function pruneOps() {
      var now = Date.now();
      Object.keys(S.ops).forEach(function (k) { var o = S.ops[k]; if (o.state !== 'running' && o.endedAt && now - o.endedAt > 600000) delete S.ops[k]; });
    }

    // ── asking before something is lost ──
    function askFn() {
      if (typeof ctx.ask === 'function') return ctx.ask;
      if (window.CrundiDS && typeof window.CrundiDS.ask === 'function') return window.CrundiDS.ask;
      return null;
    }
    // The verb's icon on a button that loses something, as the mockup's questions have it.
    function askIcon(p) {
      if (!p.danger) return '';
      return /delete$|^stash-drop$/.test(p.act || '') ? 'trash' : p.act === 'reset' || p.act === 'discard' ? 'rotate-ccw' : p.act === 'push' ? 'arrow-up' : '';
    }
    async function ask(preview, onOk) {
      var fn = askFn();
      if (fn) return !!(await fn(preview, { onOk: onOk, icon: askIcon(preview) }));
      var words = [preview.title, preview.body, preview.note].filter(Boolean).join('\n\n');
      if (!window.confirm(words)) return false;
      await onOk();
      return true;
    }

    /**
     * One path for every act (2.8, 4): do; when told to, ask; then do again with the preview's token. A `stale` answer
     * to the second do changes the open question in place (onOk gives back { stale, preview }) and it asks again there.
     */
    async function act(repo, name, args, o) {
      o = o || {};
      if (!caps().graph) return olderAct(repo, name, args || {});
      if (o.choice) return actChosen(repo, name, args || {}, o.choice);
      var body = Object.assign(addr(repo, { act: name }), args || {});
      if (o.worktree) body.worktree = o.worktree;
      var a = await post('/api/git/do', body);
      if (a && (a.code === 'confirm' || a.code === 'stale') && a.preview) {
        var current = a.code === 'stale' ? Object.assign({}, a.preview, { stale: true }) : a.preview;
        var q = asked(current);
        var yes = await ask(current, function () { return q.go(body); });
        if (!yes) return { ok: false, code: 'cancelled', error: 'Cancelled', quiet: true };
        a = q.final;
      }
      return settle(a, repo);
    }
    /** The question's yes: do it with the preview's token. A stale answer puts the new question in its place. */
    function asked(current) {
      var q = { current: current, final: null };
      q.go = async function (body) {
        var ans = await post('/api/git/do', Object.assign({}, body, { token: q.current.token }));
        if (ans && ans.code === 'stale' && ans.preview) {
          q.current = Object.assign({}, ans.preview, { stale: true });
          return { stale: true, preview: q.current };
        }
        q.final = ans;
        // A conflict, or a refusal the tab helps with (pull first, set an upstream), closes the question: the tab shows it.
        if (ans && ans.ok === false && /^(conflict|non-fast-forward|no-upstream|diverged|in-progress|dirty)$/.test(ans.code || '')) return true;
        return ans;
      };
      return q;
    }
    /**
     * An act whose question carries a choice (Reset's three modes; "On origin too"): `choice(change)` gives the element
     * and calls change({ …args }) when it is made; what would be lost is read again and said in the same dialog.
     */
    async function actChosen(repo, name, args, choice) {
      var body = Object.assign(addr(repo, { act: name }), args), gen = 0, hand = null;
      var first = await preview(repo, name, args);
      if (!first || !first.ok || !first.preview) return settle(first, repo);
      var q = asked(first.preview);
      var fn = askFn();
      var top = choice(async function (more) {
        var mine = ++gen;
        Object.assign(body, more);
        if (hand) hand.busy(true);
        var next = await post('/api/git/preview', body);
        if (mine !== gen || !hand) return;
        if (!next || !next.ok || !next.preview) { hand.error((next && next.error) || 'Git could not do it'); return; }
        q.current = next.preview;
        hand.draw(q.current);
      });
      var yes = fn ? await fn(q.current, { top: top, icon: askIcon, bind: function (h) { hand = h; }, onOk: function () { return q.go(body); } }) : false;
      if (!yes) return { ok: false, code: 'cancelled', error: 'Cancelled', quiet: true };
      return settle(q.final, repo);
    }
    function settle(a, repo) {
      if (!a) return { ok: false, code: 'git', error: 'Git could not do it' };
      if (a.op) { pruneOps(); trackOp(Object.assign({ repo: repo || '' }, a.op)); }
      if (a.ok || a.code === 'conflict') refresh();
      return a;
    }
    function preview(repo, name, args) {
      if (!caps().graph) return Promise.resolve({ ok: false, code: 'unsupported-server', error: OLDER });
      return post('/api/git/preview', Object.assign(addr(repo, { act: name }), args || {}));
    }
    async function cancel(id) {
      if (!caps().graph) return { ok: false, code: 'unsupported-server', error: OLDER };
      var a = await post('/api/git/cancel', { project: S.project, id: id });
      askOps();
      return a;
    }

    // The older server: today's routes for what it has; the rest says it needs an update.
    async function olderAct(repo, name, args) {
      if (repo) return { ok: false, code: 'unsupported-server', error: OLDER };
      var a;
      if (name === 'push' && !args.force && !args.tags && !args.setUpstream) {
        a = await post('/api/git/push', { project: S.project });
        return olderDone(a, 'Pushed');
      }
      if (name === 'pull' && !args.how) {
        a = await post('/api/git/pull', { project: S.project });
        return olderDone(a, 'Pulled');
      }
      if (name === 'discard' && args.files && args.files.length) {
        var info = S.infos[''] || { files: [] };
        var fs = args.files, isNew = fs.filter(function (f) { return info.files.some(function (x) { return x.file === f && x.status === 'untracked'; }); });
        var staged = fs.filter(function (f) { return info.files.some(function (x) { return x.file === f && x.staged; }); });
        var title = fs.length === 1 ? 'Discard your changes to ' + baseName(fs[0]) + '?' : 'Discard your changes to ' + fs.length + ' files?';
        var body = fs.length === 1
          ? (isNew.length ? 'The file is new, so it is deleted' : 'This cannot be undone')
          : (isNew.length ? isNew.length + ' of them are new and are deleted. This cannot be undone.' : 'This cannot be undone');
        // Today's route returns a file to its last commit: what is staged goes too, and the question says so (O2).
        var note = staged.length ? 'This server also throws away what is staged.' : '';
        var res = null;
        var yes = await ask({ act: 'discard', title: title, body: body, note: note, confirm: 'Discard', danger: true, files: fs.map(function (f) { var x = info.files.filter(function (y) { return y.file === f; })[0] || {}; return { file: f, status: x.status, add: x.add, del: x.del }; }) }, async function () {
          for (var i = 0; i < fs.length; i++) {
            res = await post('/api/git/discard', { project: S.project, file: fs[i] });
            if (!res || !res.ok) break;
          }
          return res;
        });
        if (!yes) return { ok: false, code: 'cancelled', error: 'Cancelled', quiet: true };
        return olderDone(res, fs.length === 1 ? 'Discarded your changes to ' + baseName(fs[0]) : 'Discarded your changes to ' + fs.length + ' files');
      }
      if (name === 'lines' && args.to === 'stage' && args.of === 'work' && args.diffFile && window.CrundiDiff) {
        var patch = window.CrundiDiff.patchFor(args.diffFile, args.hunks || []);
        if (!patch) return { ok: false, code: 'git', error: 'Git could not do it', detail: 'Nothing chosen' };
        a = await post('/api/git/stageHunk', { project: S.project, patch: patch });
        return olderDone(a, 'Staged');
      }
      return { ok: false, code: 'unsupported-server', error: OLDER };
    }
    function olderDone(a, said) {
      if (a && a.ok) {
        refresh();
        return { ok: true, op: { id: '', act: '', state: 'done', said: said, result: a } };
      }
      return { ok: false, code: (a && a.code === 'offline') ? 'offline' : 'git', error: (a && a.code === 'offline') ? a.error : 'Git could not do it', detail: a && (a.detail || a.error) };
    }

    // ── reads ──
    function info(repo) { return S.infos[repo || ''] || null; }
    function want(repo, on) {
      repo = repo || '';
      if (on) {
        if (S.want[repo]) return;
        S.want[repo] = true;
        var r = S.list && S.list.repos.filter(function (x) { return x.repo === repo; })[0];
        if (r && !r.error && !errHeld(repo, r.rev) && !S.reading[repo] && (S.infoRev[repo] !== r.rev || !S.infos[repo]) && caps().repos) readInfo(repo, r.rev, S.gen);
      } else delete S.want[repo];
    }

    /** One file's diff in the 3.4 shape. o: { of: 'work' | 'index' | 'commit:<h>[:<p>]' | 'range:a..b' | 'stash:<h>', whole, from, full, status }. */
    async function diff(repo, file, o) {
      o = o || {};
      var of = o.of || 'work';
      if (caps().graph) {
        var a = await get('/api/git/diff', addr(repo, { file: file, parts: 1, of: of, context: o.whole ? 'all' : 3, from: o.from || null, full: o.full ? 1 : null }));
        return a;
      }
      if (repo && !caps().repos) return { ok: false, code: 'unsupported-server', error: OLDER };
      if (of !== 'work' && of !== 'index') return { ok: false, code: 'unsupported-server', error: OLDER };
      var b = await get('/api/git/diff', addr(repo, { file: file, cached: of === 'index' ? 1 : 0 }));
      if (!b || !b.ok) return b && b.code ? b : { ok: false, code: 'git', error: 'Git could not do it', detail: b && b.error };
      var D = window.CrundiDiff;
      var out;
      if (o.whole) out = D.fromTexts(b.old || '', b.new || '', { file: file, status: o.status, context: 'all' });
      else {
        out = D.parsePatch(b.diff || '', { file: file, status: o.status });
        if (!out.hunks.length && !out.binary && (b.old || '') !== (b.new || '')) out = D.fromTexts(b.old || '', b.new || '', { file: file, status: o.status || (b.old ? 'modified' : 'untracked') });
      }
      out.older = true;
      out.ok = true;
      return out;
    }

    function graphState(repo) {
      repo = repo || '';
      if (!S.graphs[repo]) S.graphs[repo] = { key: '', refs: null, q: '', rows: [], cursor: null, done: false, loading: false, flat: false, error: null, rev: null, older: false, gen: 0, stale: false, dropped: false };
      return S.graphs[repo];
    }
    // The graph's news goes out once its page is in: not loading any more, so the view draws no "Older commits" for it.
    function said(g, ev) { g.loading = false; g.quiet = false; emit('graph', ev); }
    function graphAsk(repo, g, o) {
      return get('/api/git/graph', addr(repo, { limit: o.limit || 100, cursor: o.cursor || null, refs: g.refs && g.refs.length ? g.refs.join(',') : null, q: g.q || null }));
    }
    /**
     * A page of the graph: the first (more false) or the next. Each graph has a generation: a search, a filter or a reset
     * bumps it, and an answer for an older one is dropped. No next page is asked while there is an error (Try again).
     */
    async function graphLoad(repo, more) {
      var g = graphState(repo);
      if (more && (g.loading || g.done || g.error || !g.rows.length)) return g;
      if (!more && g.loading && g.loadGen === g.gen) return g;
      var mine = g.gen, gen = S.gen, a, restarted = false;
      g.loading = true; g.loadGen = mine; g.quiet = false; g.wantMore = false;
      // Old no more once the first page is ASKED (F31, F138): a move while it is out marks it old again, for one read
      // after it, and a view built again meanwhile asks nothing.
      if (!more) g.stale = false;
      var mineNow = function () { return gen === S.gen && mine === g.gen; };
      try {
        if (caps().graph && !collab()) {
          a = await graphAsk(repo, g, { cursor: more ? g.cursor : null });
          if (!mineNow()) return g;
          if (a && a.code === 'stale' && more) {
            // The refs moved under the next page: the first pages again, as many rows as there were; the view keeps
            // its place by the first visible commit.
            a = await graphAsk(repo, g, { limit: Math.min(300, Math.max(100, g.rows.length)) });
            if (!mineNow()) return g;
            more = false; restarted = true;
          }
          if (a && a.code === 'not-found' && g.refs && g.refs.length && !g.dropped && !more) {
            // A branch of the filter is gone (deleted elsewhere): the filter drops it and the graph is asked again, once.
            var gone = a.refs || [];
            var left = g.refs.filter(function (x) { return gone.indexOf(x) < 0; });
            g.refs = gone.length && left.length ? left : null;
            g.dropped = true;
            a = await graphAsk(repo, g, {});
            if (!mineNow()) return g;
          }
          if (!a || !a.ok) { g.error = a || { ok: false, code: 'git', error: 'Git could not do it' }; said(g, { repo: repo, graph: g }); return g; }
          g.error = null; g.dropped = false;
          g.rev = a.rev; g.flat = !!a.flat;
          g.rows = more ? g.rows.concat(a.rows || []) : (a.rows || []);
          g.cursor = a.cursor || null;
          g.done = !a.cursor;
        } else {
          if (repo && !caps().repos) { g.error = { ok: false, code: 'unsupported-server', error: OLDER }; said(g, { repo: repo, graph: g }); return g; }
          a = await get('/api/git/log', addr(repo, { limit: 50, skip: more ? g.rows.length : 0 }));
          if (!mineNow()) return g;
          if (!a || !a.ok) { g.error = a && a.code === 'unsupported-server' ? a : { ok: false, code: a && a.code === 'offline' ? 'offline' : 'git', error: a && a.code === 'offline' ? a.error : 'Git could not do it', detail: a && a.error }; said(g, { repo: repo, graph: g }); return g; }
          g.error = null; g.flat = true; g.older = true;
          var rows = (a.commits || []).map(function (c) { return Object.assign({}, c, { refs: refsFromLog(c.refs) }); });
          g.rows = more ? g.rows.concat(rows) : rows;
          g.done = !a.more;
        }
        said(g, { repo: repo, graph: g, restarted: restarted });
        return g;
      } finally { if (mine === g.gen) { g.loading = false; g.quiet = false; } }
    }
    function graphReset(repo, o) {
      var g = graphState(repo);
      o = o || {};
      g.gen++;
      if (o.refs !== undefined) { g.refs = o.refs; g.dropped = false; }
      if (o.q !== undefined) g.q = o.q;
      if (!o.keep) { g.rows = []; g.cursor = null; g.done = false; }
      g.error = null;
      if (o.keep) { g.cursor = null; g.done = false; }
      return graphLoad(repo, false);
    }
    /**
     * The graph read again after the repository moved (quietly, what is drawn stays): the first page, and when it is
     * what is drawn already (a file edited, nothing else), nothing changes; else as many rows as were loaded, so a
     * place deep in the list is kept (HEAD or the refs moved).
     *
     * One read for one move (F31, F138): the graph is old no more once the read is asked, not when it answers, so a view
     * built again while it is out (the info read re-lays the tab) asks nothing, and a move while it is out marks it old
     * again: read once more after it (on view at once, by the move; else when shown).
     */
    async function graphRefresh(repo) {
      var g = graphState(repo);
      if (!g.rows.length || g.older || !caps().graph || collab()) return graphReset(repo, { keep: true });
      g.stale = false;
      g.gen++;
      var mine = g.gen, gen = S.gen, want = g.rows.length, a;
      // Quiet: what is drawn stays as it is, with no "Older commits" row for it (F188).
      g.loading = true; g.loadGen = mine; g.quiet = true;
      try {
        a = await graphAsk(repo, g, { limit: Math.min(300, Math.max(100, want)) });
        if (gen !== S.gen || mine !== g.gen) return g;
        if (!a || !a.ok) {
          if (a && a.code === 'not-found' && g.refs && g.refs.length) { g.loading = false; return graphReset(repo, { keep: true }); }
          g.error = a || { ok: false, code: 'git', error: 'Git could not do it' }; said(g, { repo: repo, graph: g }); return g;
        }
        var rows = a.rows || [], cursor = a.cursor || null;
        var same = g.rows.length >= rows.length && sameJson(rows, g.rows.slice(0, rows.length)) && !!a.flat === !!g.flat;
        g.rev = a.rev;
        if (same) {
          // Nothing drawn moved: nothing is written. An error said before goes, and a next page the view wanted while
          // this was read is asked for now (the view is told) (F188).
          var tell = !!g.error || !!g.wantMore;
          g.loading = false; g.quiet = false; g.error = null; g.wantMore = false;
          if (tell) said(g, { repo: repo, graph: g });
          return g;
        }
        // Up to as many rows as before (300 a page), a few pages at most.
        for (var n = 0; cursor && rows.length < want && n < 8; n++) {
          var b = await graphAsk(repo, g, { cursor: cursor, limit: Math.min(300, want - rows.length) });
          if (gen !== S.gen || mine !== g.gen) return g;
          if (!b || !b.ok) break;
          rows = rows.concat(b.rows || []); cursor = b.cursor || null;
        }
        g.error = null; g.flat = !!a.flat; g.rows = rows; g.cursor = cursor; g.done = !cursor;
        said(g, { repo: repo, graph: g, restarted: true });
        return g;
      } finally { if (mine === g.gen) { g.loading = false; g.quiet = false; } }
    }

    function needGraph(path, repo, extra) {
      if (!caps().graph) return Promise.resolve({ ok: false, code: 'unsupported-server', error: OLDER });
      return get(path, addr(repo, extra));
    }

    // ── writes of today's routes ──
    async function stage(repo, files) {
      if (!caps().repos && repo) return { ok: false, code: 'unsupported-server', error: OLDER };
      var a = await post('/api/git/stage', addr(repo, { files: files }));
      if (a && a.ok) refresh();
      return a;
    }
    async function unstage(repo, files) {
      if (!caps().repos && repo) return { ok: false, code: 'unsupported-server', error: OLDER };
      var a = await post('/api/git/unstage', addr(repo, { files: files }));
      if (a && a.ok) refresh();
      return a;
    }
    async function commit(repo, message) {
      if (!caps().repos && repo) return { ok: false, code: 'unsupported-server', error: OLDER };
      var pj = S.project;
      var a = await post('/api/git/commit', addr(repo, { message: message }));
      // The draft cleared is the one of the project it was sent from.
      // Still running (a hook): the draft stays until it is done (F35); the operation is followed like any other.
      if (a && a.ok && a.op && a.op.id) trackOp(Object.assign({ repo: repo || '' }, a.op));
      if (a && a.ok) { if (!(a.op && a.op.state === 'running')) setItem(MSG_KEY + pj + ':' + (repo || ''), ''); if (pj === S.project) refresh(); }
      return a;
    }

    // ── kept per device ──
    function getItem(k) { try { return storage ? storage.getItem(k) : null; } catch (e) { return null; } }
    function setItem(k, v) { try { if (!storage) return; if (v === null || v === '') storage.removeItem(k); else storage.setItem(k, v); } catch (e) { /* full or private */ } }
    function commitText(repo) { return getItem(MSG_KEY + S.project + ':' + (repo || '')) || ''; }
    function setCommitText(repo, text) { setItem(MSG_KEY + S.project + ':' + (repo || ''), text || ''); }
    function folds() { try { return JSON.parse(getItem(FOLD_KEY + S.project) || '{}') || {}; } catch (e) { return {}; } }
    function setFold(repo, open) {
      var f = folds();
      f[repo || ''] = open ? 1 : 0;
      setItem(FOLD_KEY + S.project, JSON.stringify(f));
    }

    // ── the events of the stream (3.7) ──
    function event(name, d) {
      if (!d || String(d.project || '').toLowerCase() !== String(S.project || '').toLowerCase()) return;
      if (name === 'git') {
        if (!S.shown || !visible()) return;
        var r = S.list && S.list.repos.filter(function (x) { return x.repo === (d.repo || ''); })[0];
        if (r && d.rev && r.rev === d.rev) return;   // nothing new for us
        refresh();
      } else if (name === 'git-op' && d.op) {
        trackOp(Object.assign({ repo: d.repo || '' }, d.op));
      }
    }

    var api = {
      get state() { return S; },
      caps: caps,
      role: role,
      collab: collab,
      on: function (fn) { subs.push(fn); return function () { var i = subs.indexOf(fn); if (i >= 0) subs.splice(i, 1); }; },
      setProject: function (alias) {
        alias = alias || '';
        if (alias === S.project) return;
        S.gen++;
        S.project = alias;
        S.list = null; S.infos = {}; S.infoRev = {}; S.infoText = {}; S.infoErr = {}; S.infoErrRev = {}; S.reading = {}; S.want = {}; S.error = null; S.stale = null; S.graphs = {}; S.ops = {}; S.opSeen = {}; S.opAsking = {};
        S.inflight = null; S.again = false;
        clearT(S.timer); S.timer = 0; clearT(S.opTimer); S.opTimer = 0;
        emit('list', { list: null, moved: [], project: alias });
        if (S.shown && alias) refresh();
      },
      start: function () {
        if (S.shown) return;
        S.shown = true;
        refresh();
        askOps();
      },
      stop: function () {
        S.shown = false;
        clearT(S.timer); S.timer = 0;
        clearT(S.opTimer); S.opTimer = 0;
      },
      refresh: refresh,
      event: event,
      want: want,
      info: info,
      list: function () { return S.list; },
      repo: function (repo) { return S.list ? S.list.repos.filter(function (r) { return r.repo === (repo || ''); })[0] || null : null; },
      error: function () { return S.error; },
      /** Why the list on show could not be asked for again; null when it could. */
      stale: function () { return S.list ? S.stale || null : null; },
      diff: diff,
      graph: function (repo) { var g = graphState(repo); if (!g.rows.length && !g.loading && !g.error && !g.done) graphLoad(repo, false); return g; },
      graphState: graphState,
      graphMore: function (repo) { return graphLoad(repo, true); },
      graphReset: graphReset,
      graphRefresh: graphRefresh,
      /** Try again after a failed page: the next page when there are rows, else the first. */
      graphRetry: function (repo) { var g = graphState(repo); if (!g.error) return Promise.resolve(g); g.error = null; return g.rows.length && g.cursor ? graphLoad(repo, true) : graphReset(repo, { keep: true }); },
      /** Info asked again after it failed (Try again). */
      retryInfo: function (repo) { repo = repo || ''; delete S.infoErr[repo]; delete S.infoErrRev[repo]; var r = S.list && S.list.repos.filter(function (x) { return x.repo === repo; })[0]; emit('info', { repo: repo, info: S.infos[repo] || null }); return readInfo(repo, r ? r.rev : null, S.gen); },
      infoError: function (repo) { return S.infoErr[repo || ''] || null; },
      /** Its info was read at another rev than the list's: what is drawn may be old, and a read is on its way. */
      infoBehind: function (repo) { repo = repo || ''; var r = S.list && S.list.repos.filter(function (x) { return x.repo === repo; })[0]; return !!r && S.infoRev[repo] !== r.rev; },
      refs: function (repo) { return needGraph('/api/git/refs', repo); },
      stashes: function (repo) { return needGraph('/api/git/stash', repo); },
      show: function (repo, hash, against) {
        if (caps().graph) return get('/api/git/show', addr(repo, { hash: hash, parts: 1, against: against || undefined }));
        if (repo && !caps().repos) return Promise.resolve({ ok: false, code: 'unsupported-server', error: OLDER });
        return get('/api/git/show', addr(repo, { hash: hash }));
      },
      log: function (repo, o) {
        o = o || {};
        if (repo && !caps().repos) return Promise.resolve({ ok: false, code: 'unsupported-server', error: OLDER });
        return get('/api/git/log', addr(repo, { limit: o.limit || 50, skip: o.skip || 0 }));
      },
      compare: function (repo, from, to) { return needGraph('/api/git/compare', repo, { from: from, to: to }); },
      conflicts: function (repo) { return needGraph('/api/git/conflicts', repo); },
      conflict: function (repo, file) { return needGraph('/api/git/conflict', repo, { file: file }); },
      fileHistory: function (repo, file, cursor) { return needGraph('/api/git/file-history', repo, { file: file, cursor: cursor || null }); },
      blame: function (repo, file, o) { o = o || {}; return needGraph('/api/git/blame', repo, { file: file, rev: o.rev || null, start: o.start || null, count: o.count || null }); },
      stage: stage,
      unstage: unstage,
      commit: commit,
      act: act,
      preview: preview,
      cancel: cancel,
      ops: function () { return Object.keys(S.ops).map(function (k) { return S.ops[k]; }); },
      running: running,
      commitText: commitText,
      setCommitText: setCommitText,
      folds: folds,
      setFold: setFold,
      destroy: function () {
        api.stop();
        S.gen++;
        subs = [];
        if (doc && doc.removeEventListener) doc.removeEventListener('visibilitychange', onVisibility);
      },
    };
    return api;
  }

  // ─── Markup: the design system's controls, as the mockup writes them ───

  var IC = function () { return ''; };
  function ic(n, cls) {
    var s = IC(n) || '';
    if (cls && s) s = s.replace('class="ic', 'class="ic ' + cls);
    return s;
  }
  function mono(t, cls) { return '<span class="ds-mono' + (cls ? ' ' + cls : '') + '">' + esc(t) + '</span>'; }
  function attrs(o) {
    var h = '';
    if (o.gt) h += ' data-gt="' + o.gt + '"';
    if (o.data) Object.keys(o.data).forEach(function (k) { if (o.data[k] != null) h += ' data-' + k + '="' + esc(o.data[k]) + '"'; });
    if (o.off) h += ' disabled';
    if (o.title) h += ' title="' + esc(o.title) + '"';
    if (o.busy) h += ' aria-busy="true"';
    if (o.open) h += ' aria-expanded="true"';
    if (o.popup) h += ' aria-haspopup="' + o.popup + '"';
    return h;
  }
  /** A shared button. o: icon, kind ('primary', 'ghost', 'danger', 'ghost danger'), n, end, gt, data, off, busy, big, cls, title */
  function btn(label, o) {
    o = o || {};
    return '<button type="button" class="ds-btn' + (o.big ? '' : ' ds-btn--sm') + String(o.kind || '').split(' ').filter(Boolean).map(function (k) { return ' ds-btn--' + k; }).join('') + (o.cls ? ' ' + o.cls : '') + '"' + attrs(o) + '>'
      + (o.busy ? '<span class="ds-spin"></span>' : '') + (o.icon ? ic(o.icon) : '') + '<span class="gt-btn__l">' + esc(label) + '</span>'
      + (o.n ? '<span class="gt-btn__n ds-mono">' + esc(o.n) + '</span>' : '') + (o.end ? ic(o.end, 'gt-btn__end') : '') + '</button>';
  }
  function ib(icon, label, o) {
    o = o || {};
    return '<button type="button" class="ds-ib' + (o.row ? ' ds-ib--row' : '') + (o.n ? ' ds-ib--count' : '') + (o.on ? ' is-on' : '') + (o.cls ? ' ' + o.cls : '') + '" aria-label="' + esc(label) + '"'
      + attrs(Object.assign({}, o, { title: o.title || label })) + '>' + ic(icon) + (o.n ? '<span class="ds-ib__n ds-mono">' + esc(o.n) + '</span>' : '') + '</button>';
  }
  /** items: [label, count, on, value]; o: gt (the data-gt of every item), label, full */
  function seg(items, o) {
    o = o || {};
    return '<div class="ds-seg' + (o.full ? ' ds-seg--full' : '') + (o.cls ? ' ' + o.cls : '') + '" role="radiogroup" data-ds-roving' + (o.label ? ' aria-label="' + esc(o.label) + '"' : '') + '>'
      + items.map(function (x) {
        return '<button type="button" class="ds-seg__item" role="radio" aria-checked="' + (x[2] ? 'true' : 'false') + '" data-gt="' + o.gt + '" data-v="' + esc(x[3]) + '">' + esc(x[0]) + (x[1] ? '<span class="ds-seg__n">' + esc(x[1]) + '</span>' : '') + '</button>';
      }).join('') + '</div>';
  }
  function sect(t, n, o) {
    o = o || {};
    // o.fold: { key, open }: the heading is a button with its caret, and folds what is under it.
    var tg = o.fold ? '<button type="button" class="ds-sect__tg" data-gt="fold" data-k="' + esc(o.fold.key) + '" aria-expanded="' + (o.fold.open ? 'true' : 'false') + '">' + ic('chevron-down', 'ds-sect__chev') : '<span class="ds-sect__tg">';
    return '<div class="ds-sect gt-sect">' + tg + '<span class="ds-sect__t">' + esc(t) + '</span>' + (n !== '' && n != null ? '<span class="ds-sect__n">' + esc(n) + '</span>' : '') + (o.fold ? '</button>' : '</span>')
      + (o.r ? '<span class="ds-sect__r">' + o.r + '</span>' : '') + '</div>';
  }
  function empty(icon, t, s, act) {
    return '<div class="gt-empty"><span class="gt-empty__ic">' + ic(icon) + '</span><div class="gt-empty__t">' + esc(t) + '</div>' + (s ? '<div class="gt-empty__s">' + s + '</div>' : '') + (act || '') + '</div>';
  }
  // A first load that failed: the one red line with Retry (gt), or that the server has no such route. what: 'the graph'.
  function notLoaded(what, e, gt, data) {
    e = e || {};
    if (e.code === 'unsupported-server') return empty('git-branch', 'This server does not support ' + (what === 'the repository' ? 'Git' : what), 'Update the server to use it.');
    var why = [e.error === 'Git could not do it' && e.detail ? '' : e.error || 'Git could not do it', e.detail || ''].filter(Boolean).join('. ');
    return '<div class="ds-alert ds-alert--bad gt-failed" role="alert">' + ic('alert-triangle', 'ds-alert__ic') + '<span class="ds-alert__t">' + esc('Could not load ' + what + ': ' + why) + '</span>'
      + btn('Retry', { gt: gt, data: data, icon: 'refresh', cls: 'ds-alert__act' }) + '</div>';
  }
  function plus(a, d) {
    return '<span class="gt-pm ds-mono">' + (a ? '<span class="gt-add">+' + a + '</span>' : '') + (d ? '<span class="gt-del">−' + d + '</span>' : '') + '</span>';
  }
  function check(label, on, o) {
    o = o || {};
    return '<label class="ds-check' + (o.cls ? ' ' + o.cls : '') + '"><input class="ds-check__input" type="checkbox"' + (on ? ' checked' : '') + (o.name ? ' name="' + o.name + '"' : '') + (o.gt ? ' data-gt="' + o.gt + '"' : '') + (o.off ? ' disabled' : '') + '><span class="ds-check__box">' + ic('check') + '</span>' + (label ? '<span class="ds-check__t">' + esc(label) + '</span>' : '') + '</label>';
  }
  function field(ph, o) {
    o = o || {};
    return '<label class="ds-field ' + (o.h || 'ds-field--32') + (o.cls ? ' ' + o.cls : '') + '">' + (o.icon ? ic(o.icon) : '') + '<input class="ds-field__input" type="text" autocomplete="off" spellcheck="false" placeholder="' + esc(ph) + '" aria-label="' + esc(ph) + '"' + (o.gt ? ' data-gt="' + o.gt + '"' : '') + (o.name ? ' name="' + o.name + '"' : '') + ' value="' + esc(o.v || '') + '">'
      + (o.note != null ? '<span class="ds-field__note ds-mono">' + esc(o.note) + '</span>' : '') + (o.x ? ib('x', 'Clear', { row: 1, gt: o.x }) : '') + '</label>';
  }
  function markText(text, q) {
    if (!q) return esc(text);
    var t = String(text), i = t.toLowerCase().indexOf(String(q).toLowerCase());
    if (i < 0) return esc(t);
    return esc(t.slice(0, i)) + '<mark>' + esc(t.slice(i, i + q.length)) + '</mark>' + esc(t.slice(i + q.length));
  }

  // The letter of a changed file, its colour and its words (G3).
  var LETTER = {
    modified: ['M', 't2', 'Changed'], added: ['A', 'ok', 'New'], untracked: ['U', 'ok', 'New, not tracked'], deleted: ['D', 'bad', 'Deleted'],
    renamed: ['R', 't2', 'Renamed'], copied: ['C', 't2', 'Copied'], conflicted: ['!', 'warn', 'Conflicts'], typechange: ['T', 't2', 'Type changed'],
  };
  function letterOf(f) {
    if (f.submodule) return ['S', 't2', 'Submodule moved to another commit'];
    var st = f.status || '';
    if (!LETTER[st]) {
      var x = f.xy ? (f.staged ? f.xy[0] : f.xy[1]) : '';
      st = { M: 'modified', A: 'added', D: 'deleted', R: 'renamed', C: 'copied', U: 'conflicted', '?': 'untracked', T: 'typechange' }[x] || 'modified';
    }
    return LETTER[st];
  }
  var CONFLICT_WORDS = {
    'both-modified': 'both changed it', 'both-added': 'both added it', 'deleted-by-us': 'deleted on one side', 'deleted-by-them': 'deleted on one side',
    'added-by-us': 'added on one side', 'added-by-them': 'added on one side', 'both-deleted': 'both deleted it',
  };

  // ─── Layers: menus and sheets, popovers, the dialog (CrundiDS keeps focus, Esc and the scrim) ───

  function DS() { return window.CrundiDS || null; }
  function onPhone() { try { return window.matchMedia('(max-width: 640px)').matches; } catch (e) { return false; } }
  function made(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function later(el) { setTimeout(function () { if (el.hidden) el.remove(); }, 400); }
  function whenHidden(el, fn) {
    var mo = new MutationObserver(function () { if (el.hidden) { mo.disconnect(); fn(); } });
    mo.observe(el, { attributes: true, attributeFilter: ['hidden'] });
  }

  var menuEl = null, anchorEl = null;
  /**
   * A menu under its trigger (or at a point, for a right-click) on the desktop, a sheet on the phone; the same items.
   * items: { i, t, d, v, k, danger, off, why, run } | '-' | { g } ; o: { title, w, at: { x, y } }
   */
  function openRows(trigger, items, o) {
    o = o || {};
    var D = DS();
    if (!D) return;
    var sheet = onPhone();
    if (menuEl) { var old = menuEl; menuEl = null; if (!old.hidden) { if (old.classList.contains('ds-sheet')) D.closeSheet(); else D.closeMenu(); } later(old); }
    var m = made('div', sheet ? 'ds ds-sheet shl-sheet gt-menu' : 'ds ds-menu shl-menu gt-menu');
    m.hidden = true;
    m.setAttribute('role', sheet ? 'dialog' : 'menu');
    if (sheet) m.setAttribute('aria-modal', 'true');
    if (o.w && !sheet) m.style.width = o.w + 'px';
    var h = sheet ? '<div class="ds-sheet__grab"></div>' : '';
    if (o.title) h += '<div class="' + (sheet ? 'ds-sheet__title' : 'ds-menu__title shl-title--cut') + '">' + o.title + '</div>';
    var runs = [];
    var shown = items.filter(function (x) { return x === '-' || x.g || x.html || x.run || x.off; });
    // No separator first, last or twice.
    shown = shown.filter(function (x, i) { return x !== '-' || (i > 0 && i < shown.length - 1 && shown[i - 1] !== '-'); });
    shown.forEach(function (x) {
      if (x === '-') { h += '<div class="ds-' + (sheet ? 'sheet' : 'menu') + '__sep" role="separator"></div>'; return; }
      if (x.html) { h += x.html; return; }
      if (x.g) { h += '<div class="' + (sheet ? 'ds-sheet__grp' : 'shl-menu__grp') + '">' + esc(x.g) + '</div>'; return; }
      var n = runs.length; runs.push(x);
      var a = ' data-i="' + n + '" role="' + ('on' in x ? 'menuitemradio' : 'menuitem') + '"' + (x.off ? ' aria-disabled="true"' : '') + ('on' in x ? ' aria-checked="' + (x.on ? 'true' : 'false') + '"' : '');
      var icon = x.i ? ic(x.i) : 'on' in x ? ic('check', sheet ? 'ds-sheet__tick' : 'ds-mi__tick') : '';
      var desc = x.off && x.why ? x.why : x.d;
      var val = x.v ? '<span class="ds-' + (sheet ? 'sheet' : 'mi') + '__value ds-mono">' + esc(x.v) + '</span>' : '';
      h += sheet
        ? '<button type="button" class="ds-sheet__row' + (x.danger ? ' ds-sheet__row--danger' : '') + (desc ? ' ds-sheet__row--2' : '') + '"' + a + '>' + icon + '<span class="ds-sheet__t"><span class="shl-row__title">' + esc(x.t) + '</span>' + (desc ? '<span class="ds-sheet__sub">' + esc(desc) + '</span>' : '') + '</span>' + val + '</button>'
        : '<button type="button" class="ds-mi' + (x.danger ? ' ds-mi--danger' : '') + '"' + a + '>' + icon + '<span class="ds-mi__body"><span class="ds-mi__title">' + esc(x.t) + '</span>' + (desc ? '<span class="ds-mi__desc">' + esc(desc) + '</span>' : '') + '</span>' + (x.k ? '<kbd class="ds-kbd">' + esc(x.k) + '</kbd>' : '') + val + '</button>';
    });
    m.innerHTML = h;
    m.addEventListener('click', function (e) {
      var b = e.target.closest('[data-i]');
      if (!b || b.getAttribute('aria-disabled') === 'true') return;
      var x = runs[+b.getAttribute('data-i')];
      if (sheet) D.closeSheet(); else D.closeMenu();
      if (x && x.run) setTimeout(function () { try { x.run(); } catch (err) { /* the item's own */ } }, 0);
    });
    document.body.appendChild(m);
    menuEl = m;
    whenHidden(m, function () { later(m); if (anchorEl) { anchorEl.remove(); anchorEl = null; } });
    if (sheet) { D.openSheet(m, o.back ? { back: o.back } : undefined); return m; }
    var t = trigger;
    if (o.at) {
      if (anchorEl) anchorEl.remove();
      anchorEl = made('span', 'gt-anchor');
      anchorEl.style.cssText = 'position:fixed;left:' + Math.round(o.at.x) + 'px;top:' + Math.round(o.at.y) + 'px;width:1px;height:1px;pointer-events:none';
      document.body.appendChild(anchorEl);
      t = anchorEl;
    }
    D.openMenu(t, m, { align: o.align || 'start', keyboard: o.keyboard, back: o.back });
    return m;
  }

  var popEl = null;
  /** A popover with controls (the branch list, the stashes) under its trigger; a sheet on the phone. */
  function openPopover(trigger, cls, w) {
    var D = DS();
    if (popEl) { var old = popEl; popEl = null; old.remove(); }
    var p = made('div', 'ds ds-pop gt-pop' + (cls ? ' ' + cls : ''));
    p.hidden = true;
    p.setAttribute('role', 'dialog');
    if (!onPhone() && w) p.style.width = w + 'px';
    document.body.appendChild(p);
    popEl = p;
    whenHidden(p, function () { later(p); });
    return {
      el: p,
      show: function () { if (D) D.openPop(trigger, p, { align: 'start' }); else p.hidden = false; },
      close: function () { if (D && !p.hidden) { if (p.classList.contains('ds-pop--sheet')) D.closeSheet(); else D.closePop(); } },
    };
  }

  // ─── The menus, one table (7.1). An item with no run and no reason is left out; one that cannot be done now keeps its place and says why (4.3). ───

  /**
   * Each list's items as functions of what they are for (x) and the screen (V). V's helpers: V.go(name, …) runs one of
   * the screen's own actions; V.repoEntry(), V.branch(), V.can(what) and V.why(what) say what is possible and why not;
   * V.picks() the commits chosen for a cherry-pick; V.refInfo(name) a branch as the refs last read it; V.remote() the
   * remote a push goes to ('' when there is none, null when not known yet).
   */
  var MENUS = {
    file: function (x, V) {
      var col = V.collab(), doing = V.doing(), g = V.can('graph'), gw = V.why('graph');
      var fresh = x.status === 'untracked';
      // A submodule's own changes are its own: only its pointer, staged, is stashed here.
      var sp = !!(V.stashParts && V.stashParts()) && !(x.submodule && !x.staged);
      if (x.status === 'conflicted') {
        return [
          col ? { i: 'git-compare', t: 'Open the diff', run: function () { V.go('openDiff', x); } } : { i: 'git-merge', t: 'Choose what to keep', run: function () { V.go('openConflict', x); } },
          { i: 'file', t: 'Open the file', run: V.has('openFile') ? function () { V.go('openFileOf', x); } : null },
          { i: 'folder', t: 'Show in Files', run: V.has('showInFiles') ? function () { V.go('showInFiles', x); } : null },
          '-',
          { i: 'copy', t: 'Copy the path', run: function () { V.go('copy', V.absPath(x.file), 'Copied the path'); } },
        ];
      }
      return [
        { i: 'git-compare', t: 'Open the diff', run: function () { V.go('openDiff', x); } },
        { i: 'file', t: 'Open the file', run: V.has('openFile') && x.status !== 'deleted' ? function () { V.go('openFileOf', x); } : null },
        { i: 'folder', t: 'Show in Files', run: V.has('showInFiles') ? function () { V.go('showInFiles', x); } : null },
        '-',
        x.staged ? { i: 'minus', t: 'Unstage', run: function () { V.go('unstage', [x.file]); } }
          : { i: 'plus', t: 'Stage', run: function () { V.go('stage', [x.file]); } },
        '-',
        col ? null : { i: 'history', t: 'File history', off: !g || fresh, why: gw || 'Git has no history for a new file yet', run: function () { V.go('history', x.file); } },
        col ? null : { i: 'user', t: 'Blame', off: !g || fresh || x.status === 'deleted', why: gw || (fresh ? 'Git has no history for a new file yet' : 'The file is deleted'), run: function () { V.go('blame', x.file); } },
        '-',
        { i: 'copy', t: 'Copy the path', run: function () { V.go('copy', V.absPath(x.file), 'Copied the path'); } },
        sp || !(col || x.staged) ? '-' : null,
        // Its own part only: a staged row stashes what is staged of it, a row in Changes what is not (G9).
        sp ? { i: 'archive', t: 'Stash this file', off: !V.can('checkout'), why: V.why('checkout'), run: function () { V.go('stashPart', x.staged ? 'staged' : 'unstaged', [x.file]); } } : null,
        col || x.staged ? null : { i: 'rotate-ccw', t: 'Discard…', danger: true, off: !!doing && x.status === 'conflicted', why: 'Finish the merge first', run: function () { V.go('discard', [x.file]); } },
      ].filter(Boolean);
    },
    commit: function (c, V) {
      var b = V.branch() || 'HEAD', w = V.can('write'), ww = V.why('write'), g = V.can('graph'), gw = V.why('graph');
      var picks = V.picks(), chosen = picks.indexOf(c.hash) >= 0, several = chosen && picks.length > 1;
      var merge = (c.parents || []).length > 1, onBranch = !!V.branch();
      // The commit you are on: what would do nothing keeps its place, greyed, and says why (4.3).
      var head = V.repoEntry().head || {}, here = !!c.hash && c.hash === head.hash, hw = 'This is the commit you are on';
      return [
        several ? { i: 'git-cherry-pick', t: 'Cherry-pick ' + picks.length + ' commits onto ' + b, off: !w, why: ww, run: function () { V.go('cherryPick', picks.slice()); } }
          : { i: 'git-cherry-pick', t: 'Cherry-pick onto ' + b, off: !w || here, why: ww || hw, run: function () { V.go('cherryPick', [c.hash]); } },
        V.has('pick') ? { i: chosen ? 'x' : 'check-square', t: chosen ? 'Take it out of the choice' : 'Choose several…', d: chosen ? '' : V.mode() === 'wide' ? 'Then Ctrl-click the others: one cherry-pick takes them all' : 'Then tap the others: one cherry-pick takes them all', run: function () { V.go('pick', c.hash); } } : null,
        { i: 'git-branch', t: 'New branch here…', off: !V.can('graph'), why: V.why('graph'), run: function () { V.go('newBranch', c.hash, c.short); } },
        { i: 'undo', t: 'Revert', d: merge && w ? 'A merge commit: you choose the side it keeps' : '', off: !w, why: ww, run: function () { V.go('revert', c); } },
        '-',
        { i: 'git-merge', t: 'Merge into ' + b + '…', off: !w || here, why: ww || hw, run: function () { V.go('merge', c.hash, c.short); } },
        { i: 'git-rebase', t: 'Rebase ' + b + ' onto this…', off: !w || !onBranch || here, why: ww || (!onBranch ? 'No branch is checked out' : hw), run: function () { V.go('rebase', c.hash, c.short); } },
        { i: 'rotate-ccw', t: 'Reset ' + b + ' to here…', off: !w || here, why: ww || hw, run: function () { V.go('reset', c); } },
        '-',
        { i: 'tag', t: 'New tag here…', off: !g, why: gw, run: function () { V.go('newTag', c.hash, c.short); } },
        { i: 'git-compare', t: 'Compare with ' + b, off: !g || here, why: gw || hw, run: function () { V.go('compare', b, c.hash); } },
        { i: 'git-commit', t: 'Check out this commit', d: 'New commits there belong to no branch', off: !V.can('checkout') || (here && !!head.detached), why: V.why('checkout') || hw, run: function () { V.go('checkoutHash', c.hash); } },
        '-',
        { i: 'copy', t: 'Copy the hash', v: onPhone() ? '' : c.short, run: function () { V.go('copy', c.hash, 'Copied the hash'); } },
        { i: 'copy', t: 'Copy the message', run: function () { V.go('copy', c.subject + (c.body ? '\n\n' + c.body : ''), 'Copied the message'); } },
      ].filter(Boolean);
    },
    branch: function (r, V) {
      var b = V.branch() || 'HEAD', here = r.name === V.branch(), info = V.refInfo(r.name) || r;
      var wt = (info.worktree || r.worktree) && !(info.worktree || r.worktree).current && !here ? info.worktree || r.worktree : null;
      var wtWhy = wt ? 'Checked out in ' + (wt.dir || wt.name) : '';
      var w = V.can('write'), ww = V.why('write'), g = V.can('graph'), gw = V.why('graph');
      var rem = V.remote(), up = info.upstream || '';
      return [
        { i: 'check', t: 'Check out', k: onPhone() ? '' : 'Enter', off: here || !!wt || !V.can('checkout'), why: here ? 'This is the branch you are on' : wtWhy || V.why('checkout'), run: function () { V.go('checkout', r.name); } },
        here ? { i: 'git-merge', t: 'Merge into another branch…', off: !w || !V.mergeInto(r.name), why: ww || 'There is no other branch to merge it into', run: function () { V.go('merge', r.name, r.name, V.mergeInto(r.name)); } }
          : { i: 'git-merge', t: 'Merge into ' + b + '…', off: !w, why: ww, run: function () { V.go('merge', r.name); } },
        // Both ways (owner, 23 Dec): this branch on top of yours, and yours on top of it.
        here ? null : { i: 'git-rebase', t: 'Rebase it onto ' + b + '…', off: !w || !V.branch() || !!wt, why: ww || wtWhy || 'No branch is checked out', run: function () { V.go('rebase', b, '', r.name); } },
        { i: 'git-rebase', t: 'Rebase ' + b + ' onto it…', off: here || !w || !V.branch(), why: here ? 'This is the branch you are on' : ww || 'No branch is checked out', run: function () { V.go('rebase', r.name); } },
        '-',
        here ? { i: 'arrow-up', t: 'Push', v: V.repoEntry().ahead ? String(V.repoEntry().ahead) : '', off: !V.can('sync'), why: V.why('sync'), run: function () { V.go('push'); } }
          : { i: 'arrow-up', t: 'Push', d: !up && rem ? 'It has no upstream yet: this makes ' + rem + '/' + r.name : '', off: !g || rem === '', why: gw || 'This repository has no remote', run: function () { V.go('push', { branch: r.name, setUpstream: !up }); } },
        here ? { i: 'arrow-down', t: 'Pull', v: V.repoEntry().behind ? String(V.repoEntry().behind) : '', off: !V.can('sync'), why: V.why('sync'), run: function () { V.go('pull'); } } : null,
        { i: 'git-compare', t: 'Compare with ' + b, off: here || !g, why: here ? 'This is the branch you are on' : gw, run: function () { V.go('compare', b, r.name); } },
        { i: 'git-branch', t: 'New branch from it…', run: function () { V.go('newBranch', r.name, r.name); } },
        '-',
        { i: 'pencil', t: 'Rename…', off: !g || !!wt, why: gw || wtWhy, run: function () { V.go('rename', r.name); } },
        { i: 'cloud', t: 'Upstream…', v: onPhone() ? '' : up, d: onPhone() && up ? up : '', off: !g || rem === '' || !!wt, why: gw || (rem === '' ? 'This repository has no remote' : wtWhy), run: function () { V.go('upstream', r.name, up); } },
        { i: 'copy', t: 'Copy the name', run: function () { V.go('copy', r.name, 'Copied the name'); } },
        '-',
        { i: 'trash', t: 'Delete…', danger: true, off: here || !!wt || !g, why: here ? 'This is the branch you are on' : wtWhy || gw, run: function () { V.go('deleteBranch', r.name, up ? up.split('/')[0] : '', up ? up.split('/').slice(1).join('/') : ''); } },
      ].filter(Boolean);
    },
    remote: function (r, V) {
      var b = V.branch() || 'HEAD', w = V.can('write'), ww = V.why('write'), g = V.can('graph'), gw = V.why('graph');
      return [
        { i: 'check', t: 'Check out', off: !V.can('checkout'), why: V.why('checkout'), run: function () { V.go('checkout', r.name); } },
        { i: 'git-merge', t: 'Merge into ' + b + '…', off: !w, why: ww, run: function () { V.go('merge', r.name); } },
        { i: 'git-rebase', t: 'Rebase ' + b + ' onto it…', off: !w || !V.branch(), why: ww || 'No branch is checked out', run: function () { V.go('rebase', r.name); } },
        { i: 'git-compare', t: 'Compare with ' + b, off: !g, why: gw, run: function () { V.go('compare', b, r.name); } },
        '-',
        { i: 'git-branch', t: 'New branch from it…', run: function () { V.go('newBranch', r.name, r.name); } },
        { i: 'copy', t: 'Copy the name', run: function () { V.go('copy', r.name, 'Copied the name'); } },
        '-',
        { i: 'trash', t: 'Delete on the remote…', danger: true, off: !g, why: gw, run: function () { V.go('deleteRemote', r.name); } },
      ];
    },
    tag: function (r, V) {
      var b = V.branch() || 'HEAD', g = V.can('graph'), gw = V.why('graph'), rem = V.remote();
      return [
        { i: 'git-commit', t: 'Check out this tag', d: 'New commits there belong to no branch', off: !V.can('checkout'), why: V.why('checkout'), run: function () { V.go('checkoutHash', r.hash || r.name, r.name); } },
        { i: 'git-branch', t: 'New branch here…', off: !V.can('graph'), why: V.why('graph'), run: function () { V.go('newBranch', r.name, r.name); } },
        '-',
        { i: 'arrow-up', t: 'Push the tag', d: rem ? 'To ' + rem : '', off: !g || rem === '', why: gw || 'This repository has no remote', run: function () { V.go('tagPush', r.name); } },
        { i: 'git-compare', t: 'Compare with ' + b, off: !g, why: gw, run: function () { V.go('compare', b, r.name); } },
        { i: 'copy', t: 'Copy the name', run: function () { V.go('copy', r.name, 'Copied the name'); } },
        '-',
        { i: 'trash', t: 'Delete…', danger: true, off: !g, why: gw, run: function () { V.go('tagDelete', r.name, V.tagOnRemote(r.name)); } },
      ].filter(Boolean);
    },
    more: function (x, V) {
      var e = V.repoEntry() || {}, narrow = V.mode() !== 'wide', up = e.upstream && e.upstream.name;
      var sync = V.can('sync'), why = V.why('sync'), g = V.can('graph'), gw = V.why('graph'), fe = V.can('fetch'), fw = V.why('fetch');
      var b = e.head && !e.head.detached ? e.head.branch : '', rem = V.remote(), older = !g;
      var fetched = V.fetchedAgo(), nRem = V.counts('remotes'), nTags = V.counts('tags');
      // No upstream: Pull with… and Force push… say why; Push and track names where it goes.
      var noUp = !up ? (rem === '' ? 'This repository has no remote' : b ? b + ' does not follow a remote branch yet' : why || 'No branch is checked out') : '';
      return [
        narrow ? { i: 'refresh', t: 'Fetch', d: fetched ? 'Last fetched ' + fetched : '', off: !fe, why: fw, run: function () { V.go('fetch'); } } : null,
        narrow ? { i: 'archive', t: 'Stashes…', v: e.stashes ? String(e.stashes) : '', run: function () { V.go('stashes'); } } : null,
        { i: 'git-compare', t: 'Compare…', off: !g, why: gw, run: function () { V.go('compare', V.branch() || 'HEAD', ''); } },
        narrow ? '-' : null,
        { i: 'refresh', t: nRem > 1 ? 'Fetch all and prune' : 'Fetch and prune', d: !narrow && fetched ? 'Last fetched ' + fetched : 'Also forgets branches deleted on the remote', off: !fe, why: fw, run: function () { V.go('fetch', { prune: true }); } },
        { i: 'arrow-down', t: 'Pull with a rebase', d: e.ahead ? 'Your ' + plural(e.ahead, 'commit') + ' go on top of theirs' : '', off: !sync || !up || older, why: older ? gw : why || noUp, run: function () { V.go('pull', { how: 'rebase' }); } },
        { i: 'arrow-down', t: 'Pull with a merge', off: !sync || !up || older, why: older ? gw : why || noUp, run: function () { V.go('pull', { how: 'merge' }); } },
        '-',
        { i: 'arrow-up', t: 'Push with the tags', off: !sync || older, why: older ? gw : why, run: function () { V.go('push', { tags: true }); } },
        !up && b && rem ? { i: 'cloud', t: 'Push and track', d: rem + '/' + b, off: !sync || older, why: older ? gw : why, run: function () { V.go('push', { setUpstream: true }); } } : null,
        { i: 'cloud', t: 'Push to…', off: !g || rem === '', why: gw || 'This repository has no remote', run: function () { V.go('pushTo'); } },
        { i: 'alert-triangle', t: 'Force push…', danger: true, off: !sync || !up || older, why: older ? gw : why || noUp, run: function () { V.go('push', { force: true }); } },
        '-',
        { i: 'refresh', t: 'Refresh', run: function () { V.go('refresh'); } },
        { i: 'server', t: 'Remotes…', v: nRem ? String(nRem) : '', off: !g, why: gw, run: function () { V.go('remotes'); } },
        { i: 'tag', t: 'Tags…', v: nTags ? String(nTags) : '', off: !g, why: gw, run: function (o) { V.go('tags', o); } },
      ].filter(Boolean);
    },
  };

  // ─── The mount: the tab's screens ───────────────────────────────────────

  /** A keyed list: rows whose markup is unchanged are left alone; others are replaced; order is kept. */
  function keyedList(box, items) {
    var have = {};
    Array.prototype.slice.call(box.children).forEach(function (c) { if (c.__k != null) have[c.__k] = c; else c.remove(); });
    var prev = null;
    items.forEach(function (it) {
      var el = have[it.key];
      if (el) {
        delete have[it.key];
        if (el.__h !== it.html) { var n = frag(it.html); n.__k = it.key; n.__h = it.html; box.replaceChild(n, el); el = n; if (it.wire) it.wire(n); }
      } else { el = frag(it.html); el.__k = it.key; el.__h = it.html; if (it.wire) it.wire(el); }
      var want = prev ? prev.nextSibling : box.firstChild;
      if (want !== el) box.insertBefore(el, want);
      prev = el;
    });
    Object.keys(have).forEach(function (k) { have[k].remove(); });
  }
  function frag(html) { var t = document.createElement('template'); t.innerHTML = html; return t.content.firstElementChild || document.createElement('div'); }
  /** Writes html into el when it differs; a button that had the focus in it has it again after (the same data-gt). */
  function put(el, html) {
    if (!el || el.__h === html) return false;
    var a = document.activeElement, k = a && a !== el && el.contains(a) && a.getAttribute ? a.getAttribute('data-gt') : null;
    var kv = k ? a.getAttribute('data-v') : null, q = function (x) { return window.CSS && CSS.escape ? CSS.escape(x) : String(x).replace(/"/g, '\\"'); };
    el.__h = html; el.innerHTML = html;
    if (k) { var n = el.querySelector('[data-gt="' + q(k) + '"]' + (kv != null ? '[data-v="' + q(kv) + '"]' : '')); if (n) { try { n.focus({ preventScroll: true }); } catch (e) { n.focus(); } } }
    return true;
  }

  function mount(el, ctx) {
    if (typeof ctx.ic === 'function') IC = ctx.ic;
    else if (window.CrundiDS && window.CrundiDS.ic) IC = window.CrundiDS.ic;
    var st = store(ctx);
    var root = document.createElement('div');
    root.className = 'ds gt-root';
    el.innerHTML = '';
    el.appendChild(root);

    // What is on screen: the repository, the view, what is chosen, the screen over the list (narrow).
    var U = {
      repo: '', view: 'changes', mode: 'wide', width: 0,
      sel: null,           // { kind: 'file', file, staged, status, from } | { kind: 'conflict', file } on Changes
      gsel: null,          // { kind: 'commit', hash } | { kind: 'stash', hash, stash } on the graph
      dfile: null,         // the file open in a commit's detail: { file, from, status }
      screen: null,        // narrow: 'diff' | 'commit' | 'cdiff' | 'conflict' | 'stash'
      full: false,         // wide: the diff fills the tab
      fails: [],           // [{ id, repo, project, act, error, code, detail, help: [[label, fn, kind]], words }]: failures under the bands
      mine: {},            // op id -> { repo, redo }: operations this client started, still running when answered
      onEnd: {},           // op id -> fn(ok): what waits for an operation to end (a commit box cleared once it is done)
      kept: {},            // 'repo|file' -> { token, choices, base, mode, text }: a conflict's choices, kept across screens
      amendAt: {},         // repo -> the HEAD hash its amend message was filled in at
      mfilled: {},         // repo -> the merge message git gave that the commit box was filled with (F193)
      seenOpen: {},        // repo -> its block was shown open (wide, several repositories)
      csides: {},          // repo -> the two sides of what is under way, as a conflicted file last named them
      lastBranch: {},      // repo -> the branch last seen checked out ("Check out main" while detached)
      busy: {},            // a button's key -> true while its write is under way
      amend: {},           // repo -> true while Amend is on
      conflicts: {},       // repo -> GET /api/git/conflicts answer
      said: {},            // op id -> toasted
      more: {},            // '<act>:<repo>' -> words said after the next such act's own (a part stashed: how it comes back)
      layout: '',
      picks: [],           // the commits chosen together for a cherry-pick (Ctrl-click, or "Choose several…" then taps)
      refs: {},            // repo -> the refs last read, for the menus' reasons and the forms
      refsAsked: {},       // repo -> its refs were asked once on showing it
      tool: null,          // { kind: 'compare', from, to, side, file } | { kind: 'history' | 'blame', file, rev, sel }: G12 to G14
      toolBack: false,     // narrow: a commit opened from a tool goes back to it
    };
    var parts = {};        // the persistent regions of the current layout
    var diffPane = null, detail = null, graph = null, conflictPane = null, tool = null, blocks = {};

    function project() { return typeof ctx.project === 'function' ? ctx.project() : (ctx.project || ''); }
    function toast(msg, kind) { if (msg && typeof ctx.toast === 'function') ctx.toast(msg, kind || 'success'); }
    function list() { return st.list(); }
    function many() { var l = list(); return !!l && l.repos.length > 1; }
    function entry(repo) { return st.repo(repo == null ? U.repo : repo) || { repo: U.repo, head: {}, counts: {} }; }
    function infoOf(repo) { return st.info(repo == null ? U.repo : repo); }
    function branchOf(e) { e = e || entry(); return e.head && !e.head.detached ? (e.head.branch || '') : ''; }
    function runningIn(repo) { return st.running().filter(function (o) { return (o.repo || '') === (repo == null ? U.repo : repo); })[0] || null; }
    function phone() { return U.mode === 'phone'; }
    function wide() { return U.mode === 'wide'; }

    // ── What may be done now, and why not (4.3) ──
    // Whether the repository has a remote: true, false, or null while its refs are not read yet (then nothing is greyed for it).
    function hasRemote(e) {
      if (e.upstream && e.upstream.name) return true;
      var r = U.refs[e.repo || ''];
      return r && r.ok ? (r.remotes || []).length > 0 : null;
    }
    function can(what, repo) {
      var e = entry(repo), older = !st.caps().graph;
      if (st.collab() && what !== 'commit' && what !== 'stage') return false;
      if (runningIn(e.repo)) return false;
      // Fetch needs no branch and is safe during a merge: off only without a remote, on an older server or while an act runs.
      if (what === 'fetch') return !older && hasRemote(e) !== false;
      if (what === 'sync') return !e.doing && !(e.head && (e.head.detached || e.head.unborn)) && hasRemote(e) !== false;
      if (what === 'checkout') return !older && !e.doing;
      if (what === 'commit') return true;
      // What only this server's routes do (step B): off on an older one, and a write that moves the branch waits for one under way.
      if (what === 'graph') return !older;
      if (what === 'write') return !older && !e.doing && !(e.head && e.head.unborn);
      return true;
    }
    // Stash one part (card 60a28b402c67eb2b): only with a server that parts it (an older one would stash everything),
    // never for a collaborator (no stash), and not before the first commit. Off as the plain stash is: can('checkout').
    function stashParts(repo) { var e = entry(repo); return !!st.caps().stashParts && !st.collab() && !(e.head && e.head.unborn); }
    /** Stash the staged part or the unstaged one (what), all of it or files; the toast says how it comes back. */
    function stashPart(what, files, repo) {
      repo = repo != null ? repo : U.repo;
      var args = { what: what };
      if (files && files.length) args.files = files;
      return doAct('stash-save', args, { repo: repo, more: 'Stashes… brings them back' });
    }
    function why(what, repo) {
      var e = entry(repo), older = !st.caps().graph;
      if ((what === 'graph' || what === 'write' || what === 'fetch' || what === 'checkout') && older) return OLDER_ONE;
      if (what === 'graph') return '';
      if (runningIn(e.repo)) return 'Another git operation is running here';
      if ((what === 'fetch' || what === 'sync') && hasRemote(e) === false) return 'This repository has no remote';
      if (what === 'fetch') return '';
      if (what === 'write' && e.head && e.head.unborn) return 'No commits yet';
      if (e.doing) return 'Finish the ' + (e.doing.kind === 'cherry-pick' ? 'cherry-pick' : e.doing.kind) + ' first';
      if (what === 'sync' && e.head && e.head.detached) return 'No branch is checked out';
      if (what === 'sync' && e.head && e.head.unborn) return 'No commits yet';
      return '';
    }

    // ── The mode, from the tab's own width (1920 and a panel of 420 alike), and the phone's ──
    function modeNow() {
      if (onPhone()) return 'phone';
      var w = U.width || root.getBoundingClientRect().width || 0;
      return w >= WIDE_AT ? 'wide' : 'panel';
    }
    var ro = typeof ResizeObserver === 'function' ? new ResizeObserver(function (ents) {
      var r = ents[0] && ents[0].contentRect;
      if (!r || !r.width) return;
      U.width = Math.round(r.width);
      var m = modeNow();
      if (m !== U.mode) { U.mode = m; draw(); }
    }) : null;
    if (ro) ro.observe(root);

    // ── The screens: one layout key, the regions kept while it stays ──
    function layoutKey() {
      var err = st.error();
      if (!st.state.project) return 'none';
      if (err && err.code === 'not-a-repo') return 'nar';
      if (err) return 'err';
      if (!list()) return 'loading';
      if (!list().repos.length) return 'nar';
      var narrowScreen = !wide() && U.screen ? U.screen : '';
      // Everything but the wide list of several belongs to the chosen repository: another one is another screen.
      var ofOne = wide() && U.view === 'changes' && many() && !U.tool ? '' : 'r:' + U.repo;
      return [U.mode, many() ? 'm' : '1', ofOne, U.view, narrowScreen, wide() && U.tool ? 'tool' : wide() && U.view === 'graph' && U.gsel ? 'detail' : '', wide() && U.full && !U.tool ? 'full' : ''].join('|');
    }

    function draw() {
      U.mode = modeNow();
      root.className = 'ds gt-root gt-root--' + U.mode;
      if (st.state.project && !st.error() && list() && list().repos.length) pickRepo();
      var key = layoutKey();
      if (key !== U.layout) build(key);
      update();
    }

    function teardown() {
      if (diffPane) { diffPane.destroy(); diffPane = null; }
      if (detail) { detail.destroy(); detail = null; }
      if (graph) { graph.destroy(); graph = null; }
      if (conflictPane) { conflictPane.destroy(); conflictPane = null; }
      if (tool) { tool.destroy(); tool = null; }
      Object.keys(blocks).forEach(function (k) { blocks[k].destroy(); });
      blocks = {};
      parts = {};
    }

    function build(key) {
      teardown();
      U.layout = key;
      root.innerHTML = '';
      var err = st.error();
      if (key === 'none') { root.innerHTML = '<div class="gt-left gt-left--fill">' + empty('git-branch', 'No project', 'Choose a project to see its repositories.') + '</div>'; return; }
      if (key === 'nar') {
        root.innerHTML = '<div class="gt-left gt-left--fill">' + empty('git-branch', 'This folder is not a git repository', 'Run ' + mono('git init') + ' in a terminal to start one here. Repositories in its sub-folders show up by themselves.',
          '<span class="gt-empty__a">' + (typeof ctx.openTerminal === 'function' ? btn('Open a terminal', { icon: 'terminal', gt: 'terminal' }) : '') + btn('Look again', { kind: 'ghost', icon: 'refresh', gt: 'retry' }) + '</span>') + '</div>';
        return;
      }
      if (key === 'err') { root.innerHTML = '<div class="gt-left gt-left--fill">' + notLoaded('the repository', err, 'retry') + '</div>'; return; }
      if (key === 'loading') { root.innerHTML = '<div class="gt-loading">' + '<span class="ds-spin"></span>Reading git</div>'; return; }
      pickRepo();
      if (!wide() && U.screen) { buildScreen(); return; }
      parts.bar = made('div', 'ds-bar gt-bar' + (wide() ? '' : ' gt-bar--n'));
      root.appendChild(parts.bar);
      if (!wide()) { parts.views = made('div', 'gt-views'); root.appendChild(parts.views); }
      parts.note = made('div', 'gt-notes');
      root.appendChild(parts.note);
      parts.band = made('div', 'gt-bands');
      root.appendChild(parts.band);
      if (wide() && U.tool) buildTool();
      else if (U.view === 'graph') buildGraph();
      else buildChanges();
    }
    function buildTool() {
      var wrap = made('div', 'gt-tool');
      root.appendChild(wrap);
      tool = ToolView(wrap, { narrow: false });
      loadRefs();
    }

    function pickRepo() {
      var l = list();
      if (!l || !l.repos.length) return;
      if (!l.repos.some(function (r) { return r.repo === U.repo; })) U.repo = (l.repos.filter(function (r) { return !r.error; })[0] || l.repos[0]).repo;
      st.want(U.repo, true);
      // Its remotes, once, for what Fetch, Pull and Push can do (a repository with none greys them, F91).
      if (!U.refsAsked[U.repo] && st.caps().graph && !st.collab() && !entry().error) { U.refsAsked[U.repo] = 1; loadRefs(U.repo).then(function (r) { if (r && r.ok) update(); }); }
    }

    // ── The head (G2) ──
    function barHtml() {
      var e = entry(), col = st.collab(), det = e.head && e.head.detached;
      var c = e.counts || {}, n = c.files || 0;
      var run = runningIn(), sync = can('sync'), sw = why('sync'), fetchOn = can('fetch'), fw = why('fetch');
      // Detached: "No branch, at 340f18a" (G1); the words give way, never the hash.
      var name = det ? '<span class="gt-branch__w">No branch, at</span> ' + mono(e.head.short || '', 'gt-branch__h') : e.head && e.head.unborn ? esc(e.head.branch || 'main') : esc(branchOf(e) || '…');
      var branch = col
        ? '<span class="gt-branch gt-branch--still" title="' + esc(det ? 'No branch, at ' + (e.head.short || '') : branchOf(e) || 'HEAD') + '">' + ic(det ? 'git-commit' : 'git-branch') + '<span class="gt-branch__n">' + (det ? name : esc(branchOf(e) || 'HEAD')) + '</span></span>'
        : '<button type="button" class="ds-btn ds-btn--sm gt-branch' + (det ? ' gt-branch--det' : '') + '" data-gt="branches" title="Switch branch" aria-haspopup="dialog">' + ic(det ? 'git-commit' : 'git-branch')
          + '<span class="gt-branch__n">' + name + '</span>' + ic('chevron-down', 'gt-btn__end') + '</button>';
      var repoBtn = many() ? '<button type="button" class="ds-btn ds-btn--sm ds-btn--ghost gt-repo" data-gt="repo-pick" title="Choose a repository" aria-haspopup="menu"><span class="gt-branch__n">' + esc(e.name || U.repo || project()) + '</span>' + ic('chevron-down', 'gt-btn__end') + '</button><span class="gt-slash">/</span>'
        : '';
      var up = e.upstream && e.upstream.name;
      var pullTitle = e.behind ? plural(e.behind, 'commit') + ' on ' + up + ' that you do not have' : up ? 'Pull from ' + up : 'Pull';
      var pushTitle = e.ahead ? plural(e.ahead, 'commit') + ' that ' + (up || 'the remote') + ' does not have' : 'Push';
      var fetching = run && run.act === 'fetch', pulling = run && run.act === 'pull', pushing = run && run.act === 'push';
      var views = [['Changes', n || '', U.view === 'changes', 'changes'], [col ? 'History' : 'Graph', '', U.view === 'graph', 'graph']];
      var stash = !col && e.stashes != null && !(e.head && e.head.unborn);
      if (wide()) {
        return repoBtn + branch
          + (col ? '' : '<span class="gt-sync">' + btn('Fetch', { icon: 'refresh', kind: 'ghost', gt: 'fetch', busy: fetching, off: !fetchOn && !fetching, title: fw || ('Fetch from ' + (up ? up.split('/')[0] : 'the remotes')) })
            + btn('Pull', { icon: 'arrow-down', kind: 'ghost', gt: 'pull', n: e.behind || '', busy: pulling, off: !sync && !pulling, title: sw || pullTitle })
            + btn('Push', { icon: 'arrow-up', kind: 'ghost', gt: 'push', n: e.ahead || '', busy: pushing, off: !sync && !pushing, title: sw || pushTitle }) + '</span>')
          + '<span class="ds-bar__sp"></span>'
          // A collaborator's Push and Ask to merge are in the page's top bar on the wide web (spec 3.6): not here twice.
          + (stash ? btn('Stashes', { icon: 'archive', kind: 'ghost', n: e.stashes || '', gt: 'stashes', cls: 'gt-stashb', popup: 'dialog' }) : '')
          + seg(views, { gt: 'view', label: 'View' })
          + (col ? '' : ib('more', 'More', { cls: 'gt-more', gt: 'more', popup: 'menu' }));
      }
      return repoBtn + branch + '<span class="ds-bar__sp"></span>'
        + (col && typeof ctx.collabPush === 'function' ? btn('Push', { icon: 'arrow-up', kind: 'ghost', gt: 'collab-push', title: 'Push your branch' }) + btn('Ask to merge', { icon: 'git-merge', gt: 'collab-merge', title: 'Ask the owner to merge' }) : '')
        + (col || (e.head && e.head.unborn) ? '' : ib('arrow-down', 'Pull', { n: e.behind || '', gt: 'pull', off: !sync, title: sw || pullTitle }) + ib('arrow-up', 'Push', { n: e.ahead || '', gt: 'push', off: !sync, title: sw || pushTitle }))
        + (col ? '' : ib('more', 'More', { cls: 'gt-more', gt: 'more', popup: 'menu' }));
    }
    function viewsHtml() {
      var e = entry(), n = (e.counts || {}).files || 0;
      return seg([['Changes', n || '', U.view === 'changes', 'changes'], [st.collab() ? 'History' : 'Graph', '', U.view === 'graph', 'graph']], { gt: 'view', label: 'View', full: true });
    }
    function noteHtml() {
      var e = entry(), h = '';
      // No branch checked out: said in Changes too, where the commit is made (G1, as Android).
      if (U.view === 'changes' && e.head && e.head.detached && !st.collab()) h += detachedNote(e);
      if (e.linkedTo) h += '<div class="gt-note gt-note--q">' + ic('layers') + '<span>This is a worktree of ' + mono(e.linkedTo.dir || '') + '</span></div>';
      if (e.above) h += '<div class="gt-note gt-note--q">' + ic('layers') + '<span>Part of a larger repository: ' + mono(e.dir || '') + '</span></div>';
      var l = list();
      if (l && l.truncated && many()) h += '<div class="gt-note gt-note--q">' + ic('info') + '<span>Only the first 50 are shown</span></div>';
      if (st.caps().repos === false && st.caps().graph === false && l && l.older && U.view === 'graph') h += '<div class="gt-note gt-note--q">' + ic('info') + '<span>' + esc(OLDER) + '</span></div>';
      return h;
    }

    function detachedNote(e) {
      var last = U.lastBranch[e.repo || ''];
      return '<div class="gt-note">' + ic('alert-triangle') + '<span>No branch is checked out. A commit made here is on no branch until you give it one.</span>'
        + btn('New branch here…', { gt: 'g-newbranch', off: !can('graph'), title: why('graph') }) + (last ? btn('Check out ' + last, { kind: 'ghost', gt: 'checkout-last', data: { v: last } }) : btn('Switch branch', { kind: 'ghost', gt: 'branches' })) + '</div>';
    }

    // ── The bands (G10, G15): the one under way always shows; failures stand under it, each with its repository ──
    function band(o) {
      return '<div class="gt-band' + (o.tone ? ' gt-band--' + o.tone : '') + '" role="status"><span class="gt-band__ic">' + o.lead + '</span><span class="gt-band__t"><b>' + esc(o.t) + '</b>' + (o.s ? '<span>' + o.s + '</span>' : '') + '</span>'
        + (o.meter != null ? '<span class="ds-mline gt-band__m"><span class="ds-mline__fill" style="width:' + Math.max(0, Math.min(100, o.meter)) + '%"></span></span>' : '') + '<span class="gt-band__a">' + (o.a || '') + '</span></div>';
    }
    function repoName(repo) { var e = entry(repo); return e.name || e.repo || project(); }
    function doingBandHtml(e) {
      var d = e.doing, col = st.collab(), cf = U.conflicts[e.repo], left = cf && cf.ok ? (cf.files || []).length : (e.counts || {}).conflicted || 0;
      // Files in conflict with nothing under way (a stash applied, say): nothing to continue or abort; resolve, then commit.
      if (d.kind === 'conflicts') {
        return band({ tone: 'warn', lead: ic('alert-triangle'), t: left ? (left === 1 ? '1 file is in conflict' : left + ' files are in conflict') : 'Every conflict is resolved',
          s: esc(left ? 'Choose what to keep in each, then commit' : 'Commit when ready'), a: '' });
      }
      var icn = d.kind === 'merge' ? 'git-merge' : d.kind === 'rebase' ? 'git-rebase' : d.kind === 'cherry-pick' ? 'git-cherry-pick' : 'undo';
      var sub = left ? mono(String(left)) + ' ' + (left === 1 ? 'file still conflicts' : 'files still conflict') : 'Every conflict is resolved';
      // The step in the title: "Rebasing feature/x onto dev, 2 of 5" (spec G15, as Android).
      var title = (d.label || 'A ' + d.kind + ' is under way') + (d.of ? ', ' + (d.step || 1) + ' of ' + d.of : '');
      var acts = col ? '<span class="gt-band__w">Ask the owner to finish it</span>'
        : btn('Abort…', { kind: 'ghost danger', gt: 'abort' }) + (d.canSkip ? btn('Skip this commit…', { kind: 'ghost', gt: 'skip' }) : '')
          + btn('Continue', { kind: 'primary', gt: 'continue', off: left > 0 || (cf && cf.ok && cf.canContinue === false), title: left ? 'Every conflicted file needs a choice first' : '' });
      return band({ tone: 'warn', lead: ic(icn), t: title, s: sub, a: acts });
    }
    var ACT_WORDS = { push: 'Push', pull: 'Pull', fetch: 'Fetch', merge: 'Merge', rebase: 'Rebase', 'cherry-pick': 'Cherry-pick', revert: 'Revert', reset: 'Reset', checkout: 'Check out', commit: 'Commit', amend: 'Amend', stage: 'Stage', unstage: 'Unstage', discard: 'Discard',
      lines: 'The chosen lines', resolve: 'Mark resolved', unresolve: 'Put the conflict back', 'continue': 'Continue', abort: 'Abort', skip: 'Skip', 'stash-save': 'Stash', 'stash-apply': 'Apply the stash', 'stash-pop': 'Pop the stash', 'stash-drop': 'Drop the stash',
      'stash-branch': 'New branch from the stash', 'branch-create': 'New branch', 'branch-delete': 'Delete the branch', 'branch-rename': 'Rename', upstream: 'Upstream', 'tag-create': 'New tag', 'tag-push': 'Push the tag', 'tag-delete': 'Delete the tag', 'remote-branch-delete': 'Delete on the remote', read: 'Reading' };
    function failHtml(f) {
      // Its repository (when there are several) and the act that failed; its way on; git's own words in place.
      var sub = (ACT_WORDS[f.act] || '') + (many() ? (f.act && ACT_WORDS[f.act] ? ', in ' : 'In ') + repoName(f.repo) : '');
      return '<div class="gt-bandw">' + band({ tone: 'bad', lead: ic('alert-circle'), t: f.error, s: sub ? esc(sub) : '',
        a: (f.help || []).map(function (x, i) { return btn(x[0], { gt: 'help', data: { f: f.id, i: i }, kind: x[2] || '' }); }).join('') + (f.detail ? btn(f.words ? 'Hide details' : 'Details', { kind: 'ghost', gt: 'words', data: { f: f.id } }) : '') + ib('x', 'Dismiss', { row: 1, gt: 'dismiss', data: { f: f.id } }) })
        + (f.detail && f.words ? '<pre class="gt-words ds-mono">' + esc(f.detail) + '</pre>' : '') + '</div>';
    }
    /**
     * The bands, kept: the running one is made once per operation and its words and meter are set in place (progress
     * comes up to four times a second; Cancel keeps its focus); a failure's band is drawn again only when it changes.
     */
    function drawBands(el) {
      if (!el) return;
      var e = entry(), run = runningIn(), items = [], old = st.stale();
      if (old) items.push({ key: 'stale', html: '<div class="gt-bandw"><div class="ds-alert ds-alert--bad gt-stale" role="alert">' + ic('alert-circle', 'ds-alert__ic') + '<span class="ds-alert__t">' + esc('Could not refresh the repository: ' + (old.error || 'Git could not do it')) + '</span>' + btn('Retry', { icon: 'refresh', gt: 'retry', cls: 'ds-alert__act' }) + '</div></div>' });
      if (run) items.push({ key: 'run:' + run.id + ':' + (run.canCancel ? 1 : 0), html: '<div class="gt-bandw">' + band({ lead: '<span class="ds-spin"></span>', t: '', s: ' ', meter: 0, a: run.canCancel ? btn('Cancel', { kind: 'ghost', gt: 'cancel', data: { id: run.id } }) : '' }) + '</div>' });
      else if (e.doing) items.push({ key: 'doing', html: '<div class="gt-bandw">' + doingBandHtml(e) + '</div>' });
      var pj = st.state.project;
      U.fails.forEach(function (f) { if (f.project === pj) items.push({ key: 'f:' + f.id, html: failHtml(f) }); });
      keyedList(el, items);
      if (run) {
        var w = el.children[old ? 1 : 0], pct = typeof run.pct === 'number' ? run.pct : null;
        var tEl = w.querySelector('.gt-band__t > b'), sEl = w.querySelector('.gt-band__t > span'), mEl = w.querySelector('.gt-band__m'), fEl = w.querySelector('.ds-mline__fill');
        var t = run.title || 'Working', sub = (pct != null ? pct + '%' + (run.line ? ', ' : '') : '') + (run.line || '');
        if (tEl.textContent !== t) tEl.textContent = t;
        if (sEl.textContent !== sub) sEl.textContent = sub;
        if (mEl.hidden !== (pct == null)) mEl.hidden = pct == null;
        var wd = Math.max(0, Math.min(100, pct || 0)) + '%';
        if (fEl.style.width !== wd) fEl.style.width = wd;
      }
      el.hidden = !items.length;
    }

    // ── Changes (G3) and the commit box (G4) ──
    function buildChanges() {
      var main = made('div', wide() ? 'gt-two' + (U.full ? ' gt-two--full' : '') : 'gt-one');
      root.appendChild(main);
      var left = made('div', 'gt-left' + (many() && wide() ? ' gt-left--repos' : ''));
      main.appendChild(left);
      parts.left = left;
      if (many() && wide()) {
        parts.repos = made('div', 'gt-list gt-list--repos');
        left.appendChild(parts.repos);
      } else {
        blocks[U.repo] = RepoBlock(U.repo, false);
        left.appendChild(blocks[U.repo].el);
      }
      if (wide()) {
        parts.right = made('div', 'gt-right');
        main.appendChild(parts.right);
      }
    }

    /** One repository's changes and commit box; with a head row in the wide list of several. */
    function RepoBlock(repo, withHead) {
      var B = { repo: repo };
      B.el = made('section', withHead ? 'gt-r' : 'gt-rb');
      if (withHead) { B.head = made('div', 'gt-rh'); B.el.appendChild(B.head); B.body = made('div', 'gt-r__b'); B.el.appendChild(B.body); }
      else B.body = B.el;
      B.list = made('div', withHead ? 'gt-rl' : 'gt-list');
      B.body.appendChild(B.list);
      B.box = CommitBox(repo);
      B.body.appendChild(B.box.el);
      B.update = function () {
        var e = entry(repo), open = true;
        if (withHead) {
          open = isOpen(e);
          put(B.head, repoHeadHtml(e, open));
          B.head.classList.toggle('is-sel', repo === U.repo);
          B.el.classList.toggle('is-open', open);
          B.body.hidden = !open;
          if (!open) return;
          st.want(repo, true);
        }
        var inf = infoOf(repo);
        keyedList(B.list, fileItems(repo, e, inf, withHead));
        B.box.update(e, inf);
      };
      B.destroy = function () { B.box.destroy(); };
      return B;
    }
    // A repository's block in the wide list: as the person left it; until then open when it has changes or is chosen.
    function isOpen(e) {
      var f = st.folds()[e.repo || ''];
      if (f != null) return !!f;
      // Open once shown open: a click in another repository never folds this one under the pointer.
      if (U.seenOpen[e.repo || '']) return true;
      var open = !e.error && (((e.counts || {}).files || 0) > 0 || (e.repo || '') === U.repo);
      if (open) U.seenOpen[e.repo || ''] = 1;
      return open;
    }
    function repoHeadHtml(e, open) {
      var sub = e.kind === 'submodule';
      if (e.error) {
        return '<button type="button" class="gt-rh__go" data-gt="repo-go" data-repo="' + esc(e.repo) + '" aria-expanded="false">' + ic('alert-circle', 'gt-badic') + '<span class="gt-rh__n">' + esc(e.name || e.repo) + '</span><span class="gt-rh__p">' + esc(e.error) + '</span></button>';
      }
      var c = (e.counts || {}).files || 0;
      return '<button type="button" class="gt-rh__go" data-gt="repo-go" data-repo="' + esc(e.repo) + '" aria-expanded="' + (open ? 'true' : 'false') + '">' + ic('chevron-down', 'ds-sect__chev')
        + '<span class="gt-rh__n">' + esc(e.name || e.repo || project()) + '</span>' + (sub ? '<span class="ds-tag" title="A submodule">submodule</span>' : '')
        + (e.doing ? '<span class="gt-rh__w" title="' + esc(e.doing.label || 'Under way') + '">' + ic('alert-triangle') + '</span>' : '')
        + '<span class="gt-rh__p ds-mono">' + esc(e.repo && e.repo !== e.name ? e.repo : '') + '</span></button>'
        + (c ? '<span class="gt-rh__c ds-mono" title="' + esc(plural(c, 'changed file')) + '">' + c + '</span>' : '')
        + (e.behind && !st.collab() ? ib('arrow-down', 'Pull', { row: 1, n: e.behind, gt: 'pull', data: { repo: e.repo } }) : '')
        + (e.ahead && !st.collab() ? ib('arrow-up', 'Push', { row: 1, n: e.ahead, gt: 'push', data: { repo: e.repo } }) : '')
        + (st.collab() ? '<span class="gt-branch gt-branch--still gt-rh__b">' : '<button type="button" class="ds-btn ds-btn--ghost ds-btn--sm gt-rh__b" data-gt="branches" data-repo="' + esc(e.repo) + '" title="Switch branch">') + ic(e.head && e.head.detached ? 'git-commit' : 'git-branch')
        + (e.head && e.head.detached ? mono(e.head.short || '') : '<span class="gt-branch__n">' + esc(branchOf(e)) + '</span>') + (st.collab() ? '</span>' : '</button>');
    }

    function absPath(file, repo) {
      var e = entry(repo);
      if (e.dir) return e.dir + (/\\/.test(e.dir) && !/\//.test(e.dir) ? '\\' + String(file).replace(/\//g, '\\') : '/' + file);
      return (e.repo ? e.repo + '/' : '') + file;
    }
    /**
     * A file's path for the page (Files), which takes it from the project's folder. A project inside a larger repository
     * has its files named from the repository's top: the project's own part is taken off when the page says where the
     * project is (ctx.root); else the whole path is sent.
     */
    function projectPath(file, repo) {
      var e = entry(repo);
      if (!e.above) return (e.repo ? e.repo + '/' : '') + file;
      var top = String(e.dir || '').replace(/[\\/]+$/, ''), mine = typeof ctx.root === 'function' ? String(ctx.root(project()) || '').replace(/[\\/]+$/, '') : '';
      if (top && mine && mine.indexOf(top + '/') === 0) {
        var sub = mine.slice(top.length + 1) + '/';
        return String(file).indexOf(sub) === 0 ? String(file).slice(sub.length) : absPath(file, repo);
      }
      return absPath(file, repo);
    }

    // A row's markup is kept with its file's answer (the same object while the info is the same): an update with up to
    // 5,000 rows builds again only the rows whose file or state changed (F191, F48h).
    var rowMemo = typeof WeakMap === 'function' ? new WeakMap() : null;
    function fileRowHtml(repo, f, o) {
      if (!rowMemo || !f || typeof f !== 'object') return fileRowBuild(repo, f, o);
      var sig = [repo, !!o.sel, !!o.done, !!o.ro, !!o.conflict, o.kind || '', st.collab(), U.mode, ctx.canDrag !== false, st.state.project].join('|');
      var m = rowMemo.get(f);
      if (m && m.sig === sig) return m.html;
      var html = fileRowBuild(repo, f, o);
      rowMemo.set(f, { sig: sig, html: html });
      return html;
    }
    function fileRowBuild(repo, f, o) {
      var L = o.done ? ['', 'ok', 'Resolved'] : letterOf(f);
      var col = st.collab();
      var actions = '';
      if (!o.ro) {
        if (f.staged) actions = ib('minus', 'Unstage', { row: 1, gt: 'f-unstage' });
        else actions = (col ? '' : ib('rotate-ccw', 'Discard…', { row: 1, gt: 'f-discard' })) + ib('plus', 'Stage', { row: 1, gt: 'f-stage' });
      }
      // Every row with a menu has its '…' at every width: a hold opens nothing on an iPhone (spec 7.1).
      if (!o.ro || (o.conflict && !o.done && !col)) actions += ib('more', 'More', { row: 1, gt: 'f-menu', popup: 'menu' });
      var where = f.from ? 'was ' + baseName(f.from) + (dirOf(f.file) ? ', ' + dirOf(f.file) : '') : dirOf(f.file);
      // A conflict's kind stands beside its folder, so two files of one name are told apart.
      var dir = o.kind ? (where ? where + ', ' + o.kind : o.kind) : where;
      var drag = U.mode !== 'phone' && ctx.canDrag !== false;
      return '<div class="gt-f' + (o.sel ? ' is-sel' : '') + (o.done ? ' is-done' : '') + '" role="button" tabindex="0" data-gt="f-open" data-repo="' + esc(repo) + '" data-file="' + esc(f.file) + '" data-staged="' + (f.staged ? 1 : 0) + '"'
        + (o.conflict ? ' data-conflict="1"' : '') + (drag ? ' data-drag-ref="' + esc(absPath(f.file, repo)) + '" data-drag-kind="file"' : '')
        + ' title="' + esc(f.file) + (drag && !o.ro ? '. Drag it onto a terminal to insert its path' : '') + '">'
        + '<span class="gt-f__c ds-mono gt-c--' + L[1] + '" title="' + esc(L[2]) + '">' + (o.done ? ic('check') : L[0]) + '</span><span class="gt-f__n">' + esc(baseName(f.file)) + '</span><span class="gt-f__d">' + esc(dir) + '</span>'
        + (f.add || f.del ? plus(f.add, f.del) : '') + (actions ? '<span class="gt-f__a">' + actions + '</span>' : '') + '</div>';
    }

    /** A worktree's folder as the mockup writes it: beside this one '../name', in the home '~/…', else the whole path. */
    function shortDir(w, e) {
      if (w.short) return w.short;
      var d = String(w.dir || ''), mine = String(e.dir || ''), cut = mine.lastIndexOf('/');
      if (cut > 0 && d.indexOf(mine.slice(0, cut + 1)) === 0 && d.slice(cut + 1).indexOf('/') < 0) return '../' + d.slice(cut + 1);
      var home = /^(\/home\/[^/]+|\/Users\/[^/]+)(\/|$)/.exec(d);
      return home ? '~' + d.slice(home[1].length) : d;
    }
    function fileItems(repo, e, inf, inBlock) {
      var items = [];
      var cf = U.conflicts[repo], resolved = cf && cf.ok ? (cf.resolved || []) : [];
      if (!inf) {
        var ie = st.infoError(repo);
        if (e.error) items.push({ key: 'err', html: '<div class="gt-empty">' + esc(e.error) + '</div>' });
        else if (ie) items.push({ key: 'ierr', html: notLoaded('the changes', ie, 'info-retry', { repo: repo }) });
        else items.push({ key: 'loading', html: '<div class="gt-loading"><span class="ds-spin"></span>Reading the changes</div>' });
        return items;
      }
      var files = inf.files || [], col = st.collab();
      // Older info held and the last read failed: said above the rows, with Try again; the rows may be old (F187).
      var ierr = st.infoError(repo);
      if (ierr) items.push({ key: 'ierr-line', html: '<div class="gt-note gt-note--bad" role="alert">' + ic('alert-circle') + '<span>' + esc('Could not refresh the changes: ' + (ierr.error || 'Git could not do it')) + '</span>' + btn('Retry', { kind: 'ghost', icon: 'refresh', gt: 'info-retry', data: { repo: repo } }) + '</div>' });
      // The conflicts as the conflicts answer has them when it is read (it is the newer): a file resolved goes from
      // Conflicts to resolved in one step, never in both.
      var conflicted = [], seenC = {};
      if (cf && cf.ok) (cf.files || []).forEach(function (x) {
        if (seenC[x.file]) return;
        seenC[x.file] = 1;
        var f = files.filter(function (y) { return y.file === x.file; })[0] || {};
        conflicted.push(Object.assign({}, f, { file: x.file, status: 'conflicted', staged: false, conflict: x.kind || f.conflict }));
      });
      else files.forEach(function (f) { if (f.status === 'conflicted' && !seenC[f.file]) { seenC[f.file] = 1; conflicted.push(f); } });
      resolved = resolved.filter(function (file) { return !seenC[file]; });
      var inC = function (f) { return !!seenC[f.file]; };
      var staged = files.filter(function (f) { return f.staged && !inC(f); });
      var changes = files.filter(function (f) { return !f.staged && !inC(f); });
      var selOf = function (f, staged) { return wide() && U.repo === repo && U.sel && U.sel.file === f.file && !!U.sel.staged === !!staged; };
      var wire = typeof ctx.wireDrag === 'function' && U.mode !== 'phone' ? function (n) { try { ctx.wireDrag(n); } catch (err) { /* the page's */ } } : null;
      var fs = st.folds(), openC = fs['@c:' + repo] !== 0, openS = fs['@s:' + repo] !== 0, openU = fs['@u:' + repo] !== 0;
      if (conflicted.length || resolved.length) {
        items.push({ key: 'h:c', html: sect('Conflicts', conflicted.length || '', { fold: { key: '@c:' + repo, open: openC } }) });
        if (openC) {
          conflicted.forEach(function (f) {
            var sel = wide() && U.repo === repo && U.sel && U.sel.kind === 'conflict' && U.sel.file === f.file;
            items.push({ key: 'c:' + f.file, html: fileRowHtml(repo, f, { ro: true, conflict: true, sel: sel, kind: CONFLICT_WORDS[f.conflict] ? conflictWords(f.conflict, repo) : 'both changed it' }), wire: wire });
          });
          resolved.forEach(function (file) {
            var sel = wide() && U.repo === repo && U.sel && U.sel.kind === 'conflict' && U.sel.file === file;
            items.push({ key: 'r:' + file, html: fileRowHtml(repo, { file: file, status: 'modified' }, { ro: true, done: true, conflict: true, sel: sel, kind: 'resolved' }), wire: wire });
          });
        }
      }
      // Stash a part at once, with no question (nothing is lost): beside the heading's other buttons (G9).
      var sp = stashParts(repo), spOff = !can('checkout', repo), spWhy = spOff ? why('checkout', repo) : '';
      var stashIb = function (label, gt) { return sp ? ib('archive', label, { row: 1, gt: gt, data: { repo: repo }, off: spOff, title: spWhy || label }) : ''; };
      if (staged.length) {
        items.push({ key: 'h:s', html: sect('Staged', staged.length, { fold: { key: '@s:' + repo, open: openS }, r: stashIb('Stash the staged files', 's-stash-staged') + ib('minus', 'Unstage all', { row: 1, gt: 's-unstage-all', data: { repo: repo } }) }) });
        if (openS) staged.forEach(function (f) { items.push({ key: 's:' + f.file, html: fileRowHtml(repo, f, { sel: selOf(f, true) }), wire: wire }); });
      }
      if (changes.length) {
        items.push({ key: 'h:u', html: sect('Changes', changes.length, { fold: { key: '@u:' + repo, open: openU }, r: stashIb('Stash these changes', 's-stash-changes') + (col ? '' : ib('rotate-ccw', 'Discard all…', { row: 1, gt: 's-discard-all', data: { repo: repo } })) + ib('plus', 'Stage all', { row: 1, gt: 's-stage-all', data: { repo: repo } }) }) });
        if (openU) changes.forEach(function (f) { items.push({ key: 'u:' + f.file, html: fileRowHtml(repo, f, { sel: selOf(f, false) }), wire: wire }); });
      }
      if (inf.more) items.push({ key: 'more', html: '<div class="gt-more-n">' + esc('and ' + inf.more + ' more files, not shown') + '</div>' });
      // While a newer state is being read (a merge just stopped, say), never "No changes": the reading line.
      var behind = !ierr && st.infoBehind(repo) && (((e.counts || {}).files || 0) > 0 || !!e.doing);
      if (!files.length && !resolved.length && !conflicted.length && behind) items.push({ key: 'loading', html: '<div class="gt-loading"><span class="ds-spin"></span>Reading the changes</div>' });
      else if (!files.length && !resolved.length && !conflicted.length && !inBlock) {
        var h = e.head || {};
        items.push({ key: 'clean', html: h.unborn ? empty('git-commit', 'No commits yet', 'Make a file, stage it and commit it.')
          : empty('check', 'No changes', 'Every file here is as it was in ' + mono(h.short || 'the last commit') + '.', btn(st.collab() ? 'Open the history' : 'Open the graph', { gt: 'view', data: { v: 'graph' } })) });
      } else if (!files.length && !resolved.length && !conflicted.length) items.push({ key: 'clean', html: '<div class="gt-none">No changes</div>' });
      // Linked worktrees of this repository: where their branches are open (G1), under the files.
      (e.worktrees || []).filter(function (w) { return !w.current; }).forEach(function (w) {
        var sd = shortDir(w, e);
        items.push({ key: 'wt:' + w.dir, html: '<div class="gt-wt" title="' + esc('A linked worktree of ' + (e.name || project()) + ', at ' + w.dir) + '">' + ic('layers') + '<span class="gt-wt__b">' + esc(w.branch || (w.head ? String(w.head).slice(0, 7) : w.name || '')) + '</span><span class="gt-wt__w">is open in</span><span class="gt-wt__p ds-mono" dir="rtl"><bdi>' + esc(sd) + '</bdi></span></div>' });
      });
      return items;
    }
    // "deleted in main", not "deleted on one side": the side's own name (G11).
    function conflictWords(kind, repo) {
      var sides = U.csides[repo == null ? U.repo : repo] || {};
      var a = (sides.a || {}).label, b = (sides.b || {}).label;
      if (kind === 'deleted-by-us' && a) return 'deleted in ' + a;
      if (kind === 'deleted-by-them' && b) return 'deleted in ' + b;
      if (kind === 'added-by-us' && a) return 'added in ' + a;
      if (kind === 'added-by-them' && b) return 'added in ' + b;
      return CONFLICT_WORDS[kind] || 'both changed it';
    }

    /** The commit box: the text is never written over while it is on screen, and kept per repository. */
    function CommitBox(repo) {
      var C = { repo: repo };
      C.el = made('div', 'ds-composer gt-commit');
      C.el.innerHTML = '<textarea class="ds-composer__text" rows="1" placeholder="Commit message" aria-label="Commit message"></textarea><div class="ds-composer__bar"></div>';
      var ta = C.el.querySelector('textarea'), bar = C.el.querySelector('.ds-composer__bar');
      ta.value = st.commitText(repo);
      grow();
      function grow() { ta.rows = Math.max(1, Math.min(8, (ta.value.match(/\n/g) || []).length + 1 + (ta.value.length > 60 ? 1 : 0))); }
      ta.addEventListener('input', function () { st.setCommitText(repo, ta.value); grow(); C.update(); });
      ta.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); var b = bar.querySelector('[data-gt="commit"]'); if (b && !b.disabled) b.click(); }
      });
      C.update = function (e, inf) {
        e = e || entry(repo); inf = inf || infoOf(repo);
        var files = inf ? inf.files || [] : [];
        var staged = files.filter(function (f) { return f.staged && f.status !== 'conflicted'; });
        var seen = {}; var n = staged.filter(function (f) { if (seen[f.file]) return false; seen[f.file] = 1; return true; }).length;
        var amend = !!U.amend[repo], doing = e.doing, h = '', col = st.collab();
        var busy = !!U.busy['commit:' + repo] || !!U.busy['continue:' + repo];
        // During a merge the box holds the message git will use: its own, filled in while the box is empty (G4).
        var filled = U.mfilled[repo];
        if (doing && doing.message && !ta.value.trim() && filled !== doing.message && doing.kind === 'merge') { U.mfilled[repo] = doing.message; ta.value = doing.message; grow(); }
        // The merge ended (aborted, or done elsewhere): git's message goes with it, unless it was changed (F193).
        else if (!doing && filled != null) { delete U.mfilled[repo]; if (ta.value === filled) { ta.value = ''; st.setCommitText(repo, ''); grow(); } }
        if (doing && doing.kind !== 'conflicts') {
          // A collaborator has no Continue: nothing said of it (F167).
          var said = col ? '' : doing.kind === 'merge' ? 'Continue commits this' : 'Continue goes on with the ' + (doing.kind === 'cherry-pick' ? 'cherry-pick' : doing.kind);
          h = said ? '<span class="gt-commit__s">' + esc(said) + '</span>' : '';
        } else {
          var unborn = e.head && e.head.unborn, runs = !!runningIn(repo);
          var off = (!n && !amend) || busy || runs || !ta.value.trim() && !amend;
          var reason = busy ? '' : runs ? 'Another git operation is running here' : !n && !amend ? 'Nothing is staged' : !ta.value.trim() && !amend ? 'Write a message first' : '';
          var title = reason || (amend ? 'Amend the last commit' : 'Commit ' + plural(n, 'staged file'));
          var label = busy ? (amend ? 'Amending…' : 'Committing…') : amend ? 'Amend' : 'Commit';
          // A greyed Commit says why beside it, not only as a tooltip (as Android).
          h = (unborn || col || !st.caps().graph ? '' : check('Amend the last commit', amend, { gt: 'amend', cls: 'gt-amend' })) + '<span class="ds-bar__sp"></span>'
            + (reason && off ? '<span class="gt-commit__why">' + esc(reason) + '</span>' : '')
            + btn(label, { kind: 'primary', n: busy ? '' : n || '', off: off, busy: busy, title: title, gt: 'commit', data: { repo: repo } });
        }
        put(bar, h);
      };
      C.setText = function (t) { ta.value = t; st.setCommitText(repo, t); grow(); C.update(); };
      C.text = function () { return ta.value; };
      C.destroy = function () {};
      return C;
    }

    // ── The right side of Changes on the wide tab: a diff, a conflicted file, or nothing chosen ──
    function updateRight() {
      if (!parts.right) return;
      var e = entry();
      if (U.sel && U.sel.kind === 'conflict') {
        if (diffPane) { diffPane.destroy(); diffPane = null; }
        if (!conflictPane || conflictPane.file !== U.sel.file || conflictPane.repo !== U.repo) {
          if (conflictPane) conflictPane.destroy();
          parts.right.innerHTML = '';
          conflictPane = ConflictPane(parts.right, U.repo, U.sel.file);
        } else conflictPane.update();
        return;
      }
      if (conflictPane) { conflictPane.destroy(); conflictPane = null; }
      if (U.sel && U.sel.kind === 'file') {
        if (!diffPane) { parts.right.innerHTML = ''; diffPane = DiffPane(parts.right, { back: null }); }
        diffPane.open(U.repo, U.sel);
        return;
      }
      if (diffPane) { diffPane.destroy(); diffPane = null; }
      var cf = U.conflicts[U.repo];
      if (e.doing && cf && cf.ok && !(cf.files || []).length) put(parts.right, empty('check', 'Every conflict is resolved', 'Continue ' + (e.doing.kind === 'merge' ? 'commits the merge' : 'goes on') + '. Until then Abort puts everything back as it was.'));
      else put(parts.right, empty('git-compare', 'Choose a file to see its changes', ''));
    }

    /** The first file to show when nothing is chosen yet on the wide tab: the first staged, else the first change. */
    function autoSelect() {
      if (!wide() || U.view !== 'changes' || U.sel) return;
      var inf = infoOf();
      if (!inf || !inf.files || !inf.files.length) return;
      var c = inf.files.filter(function (f) { return f.status === 'conflicted'; })[0];
      if (c) { U.sel = { kind: 'conflict', file: c.file }; return; }
      var f = inf.files.filter(function (x) { return x.staged; })[0] || inf.files[0];
      U.sel = { kind: 'file', file: f.file, staged: !!f.staged, status: f.status, from: f.from, submodule: f.submodule, binary: f.binary };
    }
    /** What is chosen goes when its file is no longer listed so. */
    function checkSel() {
      if (!U.sel) return;
      var inf = infoOf();
      if (!inf) return;
      if (U.sel.kind === 'conflict') {
        // A conflicted file stays chosen while it is in conflict, or resolved in what is under way; after that it goes.
        var cfs = U.conflicts[U.repo];
        var still = (inf.files || []).some(function (x) { return x.file === U.sel.file && x.status === 'conflicted'; }) || !!(cfs && cfs.ok && (cfs.files || []).some(function (x) { return x.file === U.sel.file; }));
        var kept = entry().doing && cfs && cfs.ok && (cfs.resolved || []).indexOf(U.sel.file) >= 0;
        if (!still && !kept) { U.sel = null; if (U.screen === 'conflict') U.screen = null; }
        return;
      }
      if (U.sel.kind !== 'file') return;
      // A file in conflict again (its conflict put back) is its conflict, never a plain diff whose Stage takes the markers.
      var cfx = U.conflicts[U.repo];
      if (!st.collab() && ((cfx && cfx.ok && (cfx.files || []).some(function (x) { return x.file === U.sel.file; })) || (inf.files || []).some(function (x) { return x.file === U.sel.file && x.status === 'conflicted'; }))) {
        U.sel = { kind: 'conflict', file: U.sel.file };
        if (U.screen === 'diff') U.screen = 'conflict';
        return;
      }
      var f = (inf.files || []).filter(function (x) { return x.file === U.sel.file && !!x.staged === !!U.sel.staged; })[0];
      if (!f) {
        var other = (inf.files || []).filter(function (x) { return x.file === U.sel.file; })[0];
        if (other) U.sel = Object.assign({}, U.sel, { staged: !!other.staged, status: other.status });
        else { U.sel = null; if (U.screen === 'diff') U.screen = null; }
      }
    }

    /**
     * A diff with its head (G5): the file, +/−, "Change 2 of 5", Unified or Side by side (wide), Changed parts or Whole
     * file, Open the file, a window, full screen; Stage, Unstage or Discard the file, a change or chosen lines.
     */
    function DiffPane(host, o) {
      var P = { key: '', repo: '', sel: null, view: null, data: null, gen: 0 };
      var head = made('div', o.narrow ? 'gt-top' : 'gt-dh');
      var body = made('div', 'gt-dbody gt-dbody--diff');
      var foot = o.narrow && phone() ? made('div', 'gt-foot') : null;
      host.appendChild(head); host.appendChild(body); if (foot) host.appendChild(foot);
      function of(sel) { return sel.of || (sel.staged ? 'index' : 'work'); }
      function ro(sel) { return !!sel.of && sel.of !== 'work' && sel.of !== 'index'; }
      // Its own part can be stashed, as from its row's menu: not a commit's or a stash's diff, not a conflict, not a submodule's own changes.
      function stashable(sel) { return !ro(sel) && !U.tool && sel.status !== 'conflicted' && !(sel.submodule && !sel.staged) && stashParts(P.repo); }
      function at() { return P.view ? P.view.at() : { n: 0, of: 0 }; }
      function drawHead() {
        var s = P.sel, d = P.data || {}, a = at(), col = st.collab();
        if (!s) return;
        // "1/2" from the start, as the mockup and Android: the first change is the one shown until another is.
        var nav = a.of ? '<span class="gt-nav">' + ib('chevron-up', 'Previous change', { row: !o.narrow, gt: 'd-prev' }) + mono((a.n > 0 ? a.n : 1) + '/' + a.of) + ib('chevron-down', 'Next change', { row: !o.narrow, gt: 'd-next' }) + '</span>' : '';
        var text = !d.binary && !d.submodule;
        var whole = CrundiDiffPrefs().whole;
        // '+ Stage file' (or '− Unstage file'), then Discard… (the danger last).
        var tools = ro(s) ? '' : s.staged ? btn('Unstage file', { icon: 'minus', gt: 'd-unstage', cls: 'gt-dh__s', title: 'Unstage file' }) : btn('Stage file', { icon: 'plus', gt: 'd-stage', cls: 'gt-dh__s', title: 'Stage file' }) + (col ? '' : btn('Discard…', { kind: 'ghost danger', icon: 'rotate-ccw', gt: 'd-discard', cls: 'gt-dh__x', title: 'Discard…' }));
        var hist = !col && !U.tool && !ro(s) && !o.win && st.caps().graph;
        if (o.narrow) {
          put(head, ib('arrow-left', 'Back', { gt: 'back', cls: 'gt-back' }) + '<span class="gt-top__t"><b>' + esc(baseName(s.file)) + '</b><span>' + esc(s.from ? 'was ' + s.from : dirOf(s.file)) + '</span></span>' + nav + ib('more', 'More', { gt: 'd-more', popup: 'menu' }));
          if (foot) {
            var n = P.view ? P.view.count() : 0;
            put(foot, ro(s) ? '' : n ? '' : s.staged ? btn('Unstage file', { big: 1, icon: 'minus', gt: 'd-unstage' }) : (col ? '' : btn('Discard…', { kind: 'ghost danger', icon: 'rotate-ccw', big: 1, gt: 'd-discard' })) + '<span class="ds-bar__sp"></span>' + btn('Stage file', { big: 1, icon: 'plus', gt: 'd-stage' }));
            foot.hidden = !foot.innerHTML;
          }
          return;
        }
        var mode = P.view ? P.view.mode() : 'unified';
        var canSplit = P.view && body.getBoundingClientRect().width >= window.CrundiDiff.WIDE;
        // In a window its title already names the file: the head has its folder and its counts only.
        put(head, (o.win ? '' : '<span class="gt-dh__n">' + esc(baseName(s.file)) + '</span>') + '<span class="gt-dh__d">' + esc(s.from ? 'was ' + s.from : dirOf(s.file)) + '</span>' + plus(d.add, d.del) + '<span class="ds-bar__sp"></span>' + nav
          + (text && canSplit ? seg([['Side by side', '', mode === 'split', 'split'], ['Unified', '', mode !== 'split', 'unified']], { gt: 'd-mode', label: 'Layout' }) : '')
          + (text ? ib('file-text', whole ? 'Show the changed parts' : 'Show the whole file', { gt: 'd-whole', on: whole, cls: 'gt-dh__w' }) : '')
          + (hist ? ib('history', 'File history', { gt: 'd-history', cls: 'gt-dh__w', off: s.status === 'untracked', title: s.status === 'untracked' ? 'Git has no history for a new file yet' : 'File history' })
            + ib('user', 'Blame', { gt: 'd-blame', cls: 'gt-dh__w', off: s.status === 'untracked' || s.status === 'deleted', title: s.status === 'untracked' ? 'Git has no history for a new file yet' : s.status === 'deleted' ? 'The file is deleted' : 'Blame' }) : '')
          + (typeof ctx.openFile === 'function' && !ro(s) && s.status !== 'deleted' ? ib('file', 'Open the file', { gt: 'd-open', cls: 'gt-dh__w' }) : '')
          // Wide, the More menu's "Stash this file" stands here as its button, as history, blame and the file do.
          + (stashable(s) ? ib('archive', 'Stash this file', { gt: 'd-stash', cls: 'gt-dh__w', off: !can('checkout', P.repo), title: can('checkout', P.repo) ? 'Stash this file' : why('checkout', P.repo) }) : '')
          + (typeof ctx.openWindow === 'function' && !o.win ? ib('window', 'Open in a window', { gt: 'd-window' }) : '')
          + (o.full !== false ? ib('maximize', U.full ? 'Back beside the list' : 'Full screen', { gt: 'd-full', on: U.full }) : '')
          + ib('more', 'More', { gt: 'd-more', cls: 'gt-dh__m', popup: 'menu' }) + tools);
        // Full screen in or out by its button or Esc: the focus is on the button again once the new pane's head is drawn.
        if (U.fullFocus && !o.win) { var fb = head.querySelector('[data-gt="d-full"]'); if (fb) { U.fullFocus = false; try { fb.focus({ preventScroll: true }); } catch (e) { fb.focus(); } } }
      }
      function actions(sel) {
        if (ro(sel) || st.collab() || !st.caps().graph && sel.staged) return {};
        if (!st.caps().graph) return { stage: true };
        return sel.staged ? { unstage: true } : { stage: true, discard: true };
      }
      async function load(quiet) {
        var s = P.sel, gen = ++P.gen;
        if (!quiet) { body.innerHTML = '<div class="gt-loading"><span class="ds-spin"></span>Reading the diff</div>'; if (P.view) { P.view.destroy(); P.view = null; } }
        var prefs = CrundiDiffPrefs();
        var d = await st.diff(P.repo, s.file, { of: of(s), whole: prefs.whole, from: s.from, status: s.status, full: P.fullText });
        if (gen !== P.gen || P.dead) return;
        if (!d || d.ok === false) {
          if (P.view) { P.view.destroy(); P.view = null; }
          put(body, notLoaded('the diff', d, 'd-reload'));
          P.data = null; drawHead(); return;
        }
        if (quiet && P.view && P.data) {
          var a = Object.assign({}, P.data), b = Object.assign({}, d); delete a.token; delete b.token;
          if (sameJson(a, b)) { P.data = d; return; }      // the same lines: only the token is newer; nothing is drawn
          // Lines are chosen: what is drawn, and its token, stay until Reload; the new answer waits. A stage or a
          // discard then sends the old token with the old lines, and the server says it changed (never the wrong lines).
          if (P.view.count()) { P.view.changed(); return; }
          P.data = d;
          P.view.update(d, { keepScroll: true });
          drawHead();
          return;
        }
        P.data = d;
        body.__h = null;
        body.innerHTML = '';
        P.view = window.CrundiDiff.render(body, d, { head: false, ic: IC, actions: actions(s), whole: prefs.whole, compact: compact(), onAct: onAct, onAt: function () { drawHead(); } });
        drawHead();
      }
      // The phone's and a panel's form: one number column, the function's name as the head, long lines wrapped (as Android).
      function compact() { return !o.win && (!!o.narrow || U.mode !== 'wide'); }
      async function onAct(what, det) {
        var s = P.sel;
        if (what === 'whole') { load(); return; }
        if (what === 'mode') { drawHead(); return; }
        if (what === 'full') { P.fullText = true; load(); return; }
        if (what === 'reload') { load(); return; }
        if (what === 'open') { go('openFileOf', s); return; }
        if (what === 'select') { drawHead(); return; }
        if (what !== 'stage' && what !== 'unstage' && what !== 'discard') return;
        P.view.busy(true);
        clearFails(P.repo);
        var a = await st.act(P.repo, 'lines', { file: s.file, of: of(s), to: what, diff: P.data && P.data.token, hunks: det.hunks, diffFile: P.data });
        if (P.dead) return;
        if (P.view) P.view.busy(false);
        if (a && a.ok) { if (P.view) P.view.clearSelection(); said(a); }
        else failed(a, function () { onAct(what, det); }, P.repo, { act: 'lines' });
      }
      P.open = function (repo, sel, force) {
        var key = repo + '|' + sel.file + '|' + of(sel);
        P.sel = sel; P.repo = repo;
        if (key === P.key && !force) { drawHead(); return; }
        P.key = key; P.fullText = false;
        load();
      };
      P.reload = function () { if (P.sel) load(true); };
      P.cmd = function (g) {
        var s = P.sel;
        if (!s) return;
        if (g === 'd-prev' && P.view) P.view.prev();
        else if (g === 'd-next' && P.view) P.view.next();
        else if (g === 'd-whole') { window.CrundiDiff.setPref('whole', !CrundiDiffPrefs().whole); load(); }
        else if (g === 'd-reload') load();
        else if (g === 'd-open') go('openFileOf', s, P.repo);
        else if (g === 'd-history') go('history', s.file);
        else if (g === 'd-blame') go('blame', s.file);
        else if (g === 'd-window') go('diffWindow', P.repo, s);
        else if (g === 'd-full') { U.full = !U.full; draw(); focusFull(); }
        else if (g === 'd-stage') go('stage', [s.file], P.repo);
        else if (g === 'd-unstage') go('unstage', [s.file], P.repo);
        else if (g === 'd-discard') go('discard', [s.file], P.repo);
        else if (g === 'd-stash') go('stashPart', s.staged ? 'staged' : 'unstaged', [s.file], P.repo);
        else if (g === 'd-more') {
          var whole = CrundiDiffPrefs().whole;
          var dsp = stashable(s);
          // The file menu's order and words (7.1): the file, staging, its history, the path; Discard… last after a rule.
          var trig = head.querySelector('[data-gt="d-more"]');
          openRows(trig, [
            { i: 'file-text', t: whole ? 'Show the changed parts' : 'Show the whole file', run: function () { P.cmd('d-whole'); } },
            { i: 'file', t: 'Open the file', run: typeof ctx.openFile === 'function' && !ro(s) && s.status !== 'deleted' ? function () { go('openFileOf', s, P.repo); } : null },
            { i: 'folder', t: 'Show in Files', run: typeof ctx.showInFiles === 'function' && !ro(s) ? function () { go('showInFiles', s, P.repo); } : null },
            '-',
            ro(s) ? null : s.staged ? { i: 'minus', t: 'Unstage file', run: function () { P.cmd('d-unstage'); } } : { i: 'plus', t: 'Stage file', run: function () { P.cmd('d-stage'); } },
            '-',
            st.collab() || U.tool ? null : { i: 'history', t: 'File history', off: !can('graph') || s.status === 'untracked', why: why('graph') || 'Git has no history for a new file yet', run: function () { go('history', s.file); } },
            st.collab() || U.tool ? null : { i: 'user', t: 'Blame', off: !can('graph') || s.status === 'untracked' || s.status === 'deleted', why: why('graph') || (s.status === 'deleted' ? 'The file is deleted' : 'Git has no history for a new file yet'), run: function () { go('blame', s.file); } },
            '-',
            { i: 'copy', t: 'Copy the path', run: function () { go('copy', absPath(s.file, P.repo), 'Copied the path'); } },
            dsp || !(ro(s) || s.staged || st.collab()) ? '-' : null,
            dsp ? { i: 'archive', t: 'Stash this file', off: !can('checkout', P.repo), why: why('checkout', P.repo), run: function () { P.cmd('d-stash'); } } : null,
            ro(s) || s.staged || st.collab() ? null : { i: 'rotate-ccw', t: 'Discard…', danger: true, run: function () { P.cmd('d-discard'); } },
          ].filter(Boolean), { title: esc(baseName(s.file)), back: function () { return head.querySelector('[data-gt="d-more"]') || trig; } });
        }
      };
      P.setMode = function (m) { if (P.view) { P.view.setMode(m); drawHead(); } };
      P.el = host;
      P.destroy = function () { P.dead = true; if (P.view) P.view.destroy(); P.view = null; host.innerHTML = ''; host.__h = null; };
      return P;
    }
    // The Full screen button keeps the focus across the change of layout.
    function focusFull() { var b = root.querySelector('.gt-right [data-gt="d-full"]'); if (b) { U.fullFocus = false; try { b.focus({ preventScroll: true }); } catch (e) { b.focus(); } } else U.fullFocus = true; }
    function CrundiDiffPrefs() { return window.CrundiDiff ? window.CrundiDiff.prefs() : { mode: '', whole: false }; }

    // ── The graph (G6) ──
    function buildGraph() {
      var main = made('div', wide() && U.gsel ? 'gt-two gt-two--graph' : 'gt-one');
      root.appendChild(main);
      var wrap = made('div', 'gt-gwrap');
      main.appendChild(wrap);
      graph = GraphView(wrap);
      loadRefs();
      if (wide() && U.gsel) {
        parts.detail = made('div', 'gt-right gt-detail');
        main.appendChild(parts.detail);
        detail = Detail(parts.detail, { narrow: false });
      }
    }

    function refMark(r, row) {
      if (r.kind === 'tag') return '<span class="ds-tag gt-ref gt-ref--tag" data-gt="ref" data-kind="tag" data-name="' + esc(r.name) + '" title="Tag ' + esc(r.name) + '">' + ic('tag') + '<span class="gt-ref__n">' + esc(r.name) + '</span></span>';
      if (r.kind === 'remote') return '<span class="ds-tag gt-ref gt-ref--remote" data-gt="ref" data-kind="remote" data-name="' + esc(r.name) + '" title="' + esc(r.name) + '">' + ic('cloud') + '<span class="gt-ref__n">' + esc(r.name) + '</span></span>';
      if (r.kind === 'head') return '<span class="ds-tag gt-ref gt-ref--cur" title="No branch is checked out">HEAD</span>';
      var cur = !!r.current;
      return '<span class="ds-tag gt-ref' + (cur ? ' gt-ref--cur' : '') + '" data-gt="ref" data-kind="branch" data-name="' + esc(r.name) + '"' + ' title="' + (cur ? 'The branch you are on: ' : '') + esc(r.name) + '">' + (cur ? ic('check') : ic('git-branch')) + '<span class="gt-ref__n">' + esc(r.name) + '</span>'
        + (r.remote ? '<i class="gt-ref__2" title="Level with ' + esc(r.remote) + '">' + ic('cloud') + '</i>' : '')
        + (r.worktree ? '<i class="gt-ref__2" title="Checked out in ' + esc(r.worktree.dir || r.worktree.name) + '">' + ic('layers') + esc(r.worktree.name || '') + '</i>' : '') + '</span>';
    }

    function GraphView(wrap) {
      var Gv = { repo: U.repo, sel: -1 };
      var e = entry();
      var gbar = made('div', 'gt-gbar');
      var note = made('div', 'gt-gnote');
      var box = made('div', 'gt-graph');
      box.setAttribute('role', 'listbox');
      box.setAttribute('aria-label', 'Commits');
      box.tabIndex = 0;
      var spacer = made('div', 'gt-gsp');
      box.appendChild(spacer);
      wrap.appendChild(gbar); wrap.appendChild(note); wrap.appendChild(box);
      var drawn = {}, frame = 0, rowsCache = [], lw = 0;
      var set = U.mode === 'wide' ? 'wide' : U.mode === 'phone' ? 'phone' : 'panel';
      var g = geo(set), H = g.row;
      box.style.setProperty('--gt-h', H + 'px');
      var gs = st.graph(U.repo);
      var qTimer = 0;

      // The bar: search and the branch filter. Its input is made once and never rewritten, so typing keeps its place
      // and its focus; only the count, the clear button and the filter's label change.
      var qIn = null, qNote = null, qX = null, fBtn = null, fX = null;
      function barG() {
        var col = st.collab();
        if (col || !st.caps().graph) { if (gbar.innerHTML) gbar.innerHTML = ''; gbar.hidden = true; return; }
        if (!qIn) {
          gbar.innerHTML = '<label class="ds-field ' + (wide() || U.mode === 'panel' ? 'ds-field--28' : 'ds-field--32') + ' gt-search">' + ic('search')
            + '<input class="ds-field__input" type="search" data-gt="g-q" placeholder="Message, author or hash" aria-label="Message, author or hash" autocomplete="off" spellcheck="false">'
            + '<span class="gt-qn"></span><span class="gt-qx"></span></label><span class="gt-fb"></span><span class="gt-fx"></span><span class="ds-bar__sp"></span>'
            + (wide() ? btn('Compare', { kind: 'ghost', icon: 'git-compare', gt: 'g-compare', title: 'Compare two branches, tags or commits' }) : '');
          qIn = gbar.querySelector('input'); qNote = gbar.querySelector('.gt-qn'); qX = gbar.querySelector('.gt-qx'); fBtn = gbar.querySelector('.gt-fb'); fX = gbar.querySelector('.gt-fx');
          qIn.value = gs.q || '';
        }
        gbar.hidden = false;
        var q = gs.q || '', refs = gs.refs;
        if (document.activeElement !== qIn && qIn.value !== q) qIn.value = q;
        var label = refs && refs.length ? (refs.length === 1 ? refs[0] : plural(refs.length, 'branch', 'branches')) : wide() ? 'All branches' : 'All';
        put(qNote, q && gs.rows ? '<span class="ds-field__note ds-mono">' + (gs.done ? gs.rows.length : gs.rows.length + '+') + '</span>' : '');
        put(qX, q ? ib('x', 'Clear', { row: 1, gt: 'g-clear' }) : '');
        put(fBtn, btn(label, { icon: 'filter', end: 'chevron-down', cls: 'gt-filter', gt: 'g-filter', popup: 'menu' }));
        put(fX, refs && refs.length && !q ? ib('x', 'Show every branch', { row: 1, gt: 'g-clear' }) : '');
      }
      function noteHtmlG() {
        var e2 = entry();
        if (U.picks.length) {
          var n = U.picks.length;
          return '<div class="gt-note gt-note--q">' + ic('git-cherry-pick') + '<span>' + esc(plural(n, 'commit') + ' chosen') + (onPhone() ? '. Tap others to add them' : '. Ctrl-click adds or takes out one more') + '</span>'
            + btn(n > 1 ? 'Cherry-pick ' + n + ' commits' : 'Cherry-pick', { kind: 'primary', gt: 'g-pick-go', off: !can('write'), title: why('write') }) + ib('x', 'Clear', { row: 1, gt: 'g-pick-clear' }) + '</div>';
        }
        if (e2.head && e2.head.detached && !st.collab()) return detachedNote(e2);
        return '';
      }
      function rows() {
        var list = gs.rows || [];
        var e2 = entry(), dirty = !gs.q && !(gs.refs && gs.refs.length) && (e2.counts || {}).files > 0 && !gs.flat;
        if (!dirty) return list;
        var headHash = e2.head && e2.head.hash, first = list[0];
        var hi = -1;
        for (var k = 0; k < list.length; k++) if (list[k].hash === headHash) { hi = k; break; }
        var lane = hi >= 0 ? list[hi].lane || 0 : 0, width = first ? Math.max(first.width || 1, lane + 1) : 1;
        // The dotted line runs from this row down to HEAD, however many rows (origin/dev after a fetch, say) are above it;
        // under the rows' own lines, so a solid line on the same lane is drawn over it.
        var segs = hi >= 0 ? [{ from: lane, to: lane, part: 'out', dash: true }] : [];
        (first ? first.segs || [] : []).forEach(function (sg) { if (sg.part === 'through' || sg.part === 'in') segs.push({ from: sg.from, to: sg.from, color: sg.color, part: 'through' }); });
        var n = (e2.counts || {}).files;
        return [{ dash: true, hash: '', lane: lane, color: 0, width: width, parents: [], segs: segs, subject: plural(n, 'file') + ' changed, not committed' }].concat(list.map(function (r, i) {
          if (hi < 0 || i > hi) return r;
          var dot = { from: lane, to: lane, part: i === hi ? 'in' : 'through', dash: true };
          return Object.assign({}, r, { width: Math.max(r.width || 1, lane + 1), segs: [dot].concat(r.segs || []) });
        }));
      }
      function rowHtml(r, i) {
        var two = U.mode !== 'wide', flat = gs.flat || !!gs.q;
        var isHead = !r.dash && entry().head && r.hash === entry().head.hash;
        var refs = (r.refs || []).map(function (x) { return refMark(x, r); }).join('');
        var sub = '<span class="gt-g__s">' + (gs.q ? markText(r.subject, gs.q) : esc(r.subject)) + '</span>';
        var sel = (Gv.selHash && r.hash === Gv.selHash) || (!!r.hash && U.picks.indexOf(r.hash) >= 0);
        var svg = flat ? '<span></span>' : graphRow(r, { set: set, width: lw, head: isHead, dash: r.dash });
        var who = r.dash ? '' : esc(String(r.author || '').split(/\s+/)[0]), when = r.dash ? '' : esc(ago(r.date));
        var cls = 'gt-g' + (sel ? ' is-sel' : '') + (r.dash ? ' gt-g--dash' : '') + ((r.parents || []).length > 1 ? ' gt-g--merge' : '');
        var a = ' role="option" id="gt-g-' + i + '" aria-selected="' + (sel ? 'true' : 'false') + '" data-gt="g-row" data-i="' + i + '"' + (r.hash ? ' data-h="' + esc(r.hash) + '"' : '') + ' style="top:' + (i * H) + 'px"'
          + (r.date ? ' title="' + esc((r.short || '') + ', ' + longTime(r.date) + (r.email ? ', ' + r.author + ' <' + r.email + '>' : '')) + '"' : '');
        if (two) return '<div class="' + cls + '"' + a + '>' + svg + '<span class="gt-g__b"><span class="gt-g__m">' + sub + '</span><span class="gt-g__2">' + refs + (who ? '<span class="gt-g__a">' + who + '</span><span class="gt-g__t">' + when + '</span>' : '') + '</span></span></div>';
        return '<div class="' + cls + '"' + a + '>' + svg + '<span class="gt-g__m">' + refs + sub + '</span><span class="gt-g__a">' + who + '</span><span class="gt-g__t">' + when + '</span><span class="gt-g__h ds-mono">' + esc(r.short || '') + '</span></div>';
      }
      function paint(all) {
        if (Gv.dead) return;
        rowsCache = rows();
        var flat = gs.flat || !!gs.q;
        var cols = 1;
        rowsCache.forEach(function (r) { var w = Math.max(r.width || 1, (r.lane || 0) + 1); (r.segs || []).forEach(function (s) { w = Math.max(w, s.from + 1, s.to + 1); }); if (w > cols) cols = w; });
        var nlw = flat ? 0 : lanesWidth(cols, set);
        if (nlw !== lw) { lw = nlw; box.style.setProperty('--gt-lw', lw + 'px'); all = true; }
        box.classList.toggle('gt-graph--two', U.mode !== 'wide');
        box.classList.toggle('gt-graph--flat', flat);
        var total = rowsCache.length + (!gs.done || (gs.loading && !gs.quiet) || gs.error ? 1 : 0);
        var hpx = (total * H) + 'px';
        if (spacer.style.height !== hpx) spacer.style.height = hpx;
        if (all) { Object.keys(drawn).forEach(function (k) { drawn[k].remove(); }); drawn = {}; }
        drawWindow();
        barG();
        put(note, noteHtmlG());
        note.hidden = !note.innerHTML;
        var real = (gs.rows || []).length;
        if (gs.error && !real) {
          // Nothing read: the error in the list's place (under the changes not committed, when they are drawn).
          var m0 = spacer.__msg || (spacer.__msg = spacer.appendChild(made('div', 'gt-gmsg')));
          m0.style.top = (rowsCache.length * H) + 'px';
          put(m0, notLoaded('the graph', gs.error, 'g-retry'));
        } else if ((!gs.loading || gs.quiet) && !rowsCache.length && gs.done) {
          var unborn = entry().head && entry().head.unborn;
          put(spacer.__msg || (spacer.__msg = spacer.appendChild(made('div', 'gt-gmsg'))), unborn ? empty('git-commit', 'No commits yet', 'The first commit starts the graph.', btn('See the changes', { gt: 'view', data: { v: 'changes' } }))
            : gs.q ? empty('search', 'No commit matches', 'Search looks at the message, the author and the hash.', btn('Clear the search', { gt: 'g-clear-q' })) : empty('git-commit', 'No commits', ''));
        } else if (spacer.__msg) { spacer.__msg.remove(); spacer.__msg = null; }
      }
      function drawWindow() {
        var top = box.scrollTop, vh = box.clientHeight || 600;
        var first = Math.max(0, Math.floor(top / H) - 8), last = Math.min(rowsCache.length - 1, Math.ceil((top + vh) / H) + 8);
        Object.keys(drawn).forEach(function (k) { var i = +k; if (i < first || i > last) { drawn[k].remove(); delete drawn[k]; } });
        for (var i = first; i <= last; i++) {
          var html = rowHtml(rowsCache[i], i);
          var cur = drawn[i];
          if (cur && cur.__h === html) continue;
          var n = frag(html); n.__h = html;
          if (cur) spacer.replaceChild(n, cur); else spacer.appendChild(n);
          drawn[i] = n;
        }
        var lo = spacer.querySelector('.gt-gload'), real = (gs.rows || []).length;
        // An error stops the asking: said at the end with Try again; the next page is asked only by that.
        var errEnd = gs.error && real ? '<span class="gt-gload__e">' + ic('alert-circle') + esc(gs.error.error || 'Git could not do it') + '</span>' + btn('Try again', { kind: 'ghost', gt: 'g-retry', icon: 'refresh' }) : '';
        // A quiet read again (the repository moved) draws no row of its own: the one there stays as it was (F188).
        if (errEnd || (!gs.error && (!gs.done || (gs.loading && !gs.quiet)))) {
          var want = errEnd || '<span class="ds-spin"></span>' + (rowsCache.length ? 'Older commits' : 'Reading the history');
          if (!lo) { lo = made('div', 'gt-loading gt-gload'); spacer.appendChild(lo); }
          put(lo, want);
          var t = (rowsCache.length * H) + 'px';
          if (lo.style.top !== t) lo.style.top = t;
          // Its end in sight: the next page; while a quiet read again runs, it is asked for once that is in (F188).
          if (!errEnd && !gs.done && real && last >= rowsCache.length - 12) { if (!gs.loading) st.graphMore(Gv.repo); else if (gs.quiet) gs.wantMore = true; }
        } else if (lo) lo.remove();
      }
      box.addEventListener('scroll', function () {
        if (frame) return;
        frame = requestAnimationFrame(function () { frame = 0; drawWindow(); });
      }, { passive: true });
      box.addEventListener('keydown', function (ev) {
        var n = rowsCache.length;
        if (!n) return;
        var i = Gv.sel < 0 ? -1 : Gv.sel;
        if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp' || ev.key === 'Home' || ev.key === 'End' || ev.key === 'PageDown' || ev.key === 'PageUp') {
          ev.preventDefault();
          var page = Math.max(1, Math.floor(box.clientHeight / H) - 1);
          i = ev.key === 'Home' ? 0 : ev.key === 'End' ? n - 1 : ev.key === 'ArrowDown' ? i + 1 : ev.key === 'ArrowUp' ? i - 1 : ev.key === 'PageDown' ? i + page : i - page;
          Gv.focus(Math.max(0, Math.min(n - 1, i)));
        } else if (ev.key === 'Enter' && i >= 0) { ev.preventDefault(); U.gfocus = { i: i, hash: rowsCache[i] && rowsCache[i].hash }; Gv.open(i); }
        else if ((ev.key === 'ContextMenu' || (ev.key === 'F10' && ev.shiftKey)) && i >= 0) { ev.preventDefault(); var row = drawn[i]; Gv.menu(i, row, null, true); }
      });
      Gv.focus = function (i) {
        Gv.sel = i;
        var y = i * H;
        if (y < box.scrollTop) box.scrollTop = y;
        else if (y + H > box.scrollTop + box.clientHeight) box.scrollTop = y + H - box.clientHeight;
        drawWindow();
        Array.prototype.forEach.call(spacer.querySelectorAll('.gt-g.is-key'), function (x) { x.classList.remove('is-key'); });
        if (drawn[i]) drawn[i].classList.add('is-key');
        box.setAttribute('aria-activedescendant', 'gt-g-' + i);
      };
      Gv.row = function (i) { return rowsCache[i]; };
      Gv.indexOf = function (hash) { for (var k = 0; k < rowsCache.length; k++) if (rowsCache[k].hash === hash) return k; return -1; };
      Gv.open = function (i) {
        var r = rowsCache[i];
        if (!r) return;
        Gv.sel = i;
        if (r.dash) { setView('changes'); return; }
        openCommit(r.hash, r);
      };
      Gv.menu = function (i, rowEl, at, keyboard) {
        var r = rowsCache[i];
        if (!r || r.dash || st.collab()) return;
        openRows(rowEl ? rowEl.querySelector('.gt-g__s') || rowEl : box, MENUS.commit(r, V), { title: '<span class="shl-title__cut">' + esc(r.subject) + '</span>' + (onPhone() ? '<span class="gt-mt ds-mono">' + esc(r.short) + '</span>' : ''), at: at, keyboard: keyboard, back: listBack });
      };
      Gv.refMenu = function (kind, name, trig, at) {
        if (st.collab()) return;
        var r = null;
        rowsCache.some(function (x) { return (x.refs || []).some(function (y) { if (y.name === name && y.kind === kind) { r = Object.assign({ hash: x.hash }, y); return true; } return false; }); });
        if (!r) r = { name: name, kind: kind };
        var items = kind === 'tag' ? MENUS.tag(r, V) : kind === 'remote' ? MENUS.remote(r, V) : MENUS.branch(r, V);
        openRows(trig, items, { title: '<span class="shl-title__cut">' + esc(name) + '</span>', w: 300, at: at, back: listBack });
      };
      // Where focus goes back after a row's menu or its question: the list, on its row (the arrows go on from there).
      function listBack() { return Gv.dead ? null : box; }
      Gv.update = function (type) {
        gs = st.graph(Gv.repo);
        Gv.selHash = U.gsel ? U.gsel.hash : null;
        paint(type === 'mode');
      };
      Gv.reload = function () {
        // The repository moved: read it again quietly; when HEAD or the refs moved, the rows change and the place is
        // kept by the first visible commit (as many rows are read as were loaded).
        var firstVis = rowsCache[Math.floor(box.scrollTop / H)];
        var anchorHash = firstVis && firstVis.hash, offset = box.scrollTop % H, selHash = Gv.sel >= 0 && rowsCache[Gv.sel] ? rowsCache[Gv.sel].hash : null;
        st.graphRefresh(Gv.repo).then(function () {
          if (Gv.dead) return;
          var all = rows(), at = -1, si = -1;
          all.forEach(function (r, i) { if (anchorHash && r.hash === anchorHash && at < 0) at = i; if (selHash && r.hash === selHash && si < 0) si = i; });
          if (at >= 0 && box.scrollTop) box.scrollTop = at * H + offset;
          if (selHash) Gv.sel = si;
        });
      };
      Gv.search = function (q) {
        clearTimeout(qTimer);
        qTimer = setTimeout(function () { qTimer = 0; st.graphReset(Gv.repo, { q: q }); box.scrollTop = 0; }, 250);
      };
      Gv.filterMenu = async function (trig) {
        var refs = await st.refs(Gv.repo);
        if (Gv.dead) return;
        var cur = gs.refs || [];
        var picked = function (n) { return cur.indexOf(n) >= 0; };
        var toggle = function (n) { var nx = picked(n) ? cur.filter(function (x) { return x !== n; }) : cur.concat([n]); st.graphReset(Gv.repo, { refs: nx.length ? nx : null }); };
        var items = [{ t: 'All branches', on: !cur.length, run: function () { st.graphReset(Gv.repo, { refs: null }); } }];
        var b = branchOf();
        if (b) items.push({ t: 'Current branch', on: cur.length === 1 && cur[0] === b, run: function () { st.graphReset(Gv.repo, { refs: [b] }); } });
        if (refs && refs.ok) {
          items.push('-');
          (refs.branches || []).forEach(function (x) { items.push({ t: x.name, on: picked(x.name), run: function () { toggle(x.name); } }); });
          var rem = [];
          (refs.remotes || []).forEach(function (r) { (r.branches || []).forEach(function (x) { if (!x.local) rem.push(x.name); }); });
          if (rem.length) { items.push('-'); rem.forEach(function (n) { items.push({ t: n, on: picked(n), run: function () { toggle(n); } }); }); }
        }
        openRows(trig, items, { w: 260, title: onPhone() ? 'Show' : '' });
      };
      Gv.destroy = function () { Gv.dead = true; clearTimeout(qTimer); if (frame) cancelAnimationFrame(frame); wrap.innerHTML = ''; };
      Gv.box = box;
      Gv.selHash = U.gsel ? U.gsel.hash : null;
      paint(true);
      // Read again when shown after the repository moved while it was not (a commit, a checkout elsewhere).
      if (gs.stale) Gv.reload();
      // Back from a commit opened with Enter: the list has the focus again, on that row.
      if (U.gfocus && (wide() || !U.screen)) {
        var gi = U.gfocus.hash ? Gv.indexOf(U.gfocus.hash) : U.gfocus.i;
        U.gfocus = null;
        if (gi >= 0) { Gv.focus(gi); try { box.focus({ preventScroll: true }); } catch (err) { box.focus(); } }
      }
      return Gv;
    }

    // ── A commit or a stash, with its files and diffs (G7, G9) ──
    function Detail(host, o) {
      var Dt = { key: '', data: null, gen: 0, parent: 0 };
      var top = made('div', 'gt-cdwrap');
      var dh = null, dbody = null, dview = null;
      host.appendChild(top);
      function cur() { return U.gsel; }
      async function load() {
        var s = cur(), gen = ++Dt.gen;
        if (!s) return;
        put(top, '<div class="gt-loading"><span class="ds-spin"></span>Reading the commit</div>');
        var a = await st.show(U.repo, s.hash);
        if (gen !== Dt.gen || Dt.dead) return;
        if (!a || !a.ok) { put(top, notLoaded('the commit', a, 'c-reload')); return; }
        Dt.data = a.commit || a;
        Dt.parent = 0;
        Dt.files = null;
        paint();
        if (!o.narrow && Dt.data.files && Dt.data.files.length && !U.dfile) U.dfile = { file: Dt.data.files[0].file, from: Dt.data.files[0].from, status: Dt.data.files[0].status };
        if (!o.narrow) showFile();
      }
      function paint() {
        var c = Dt.data, s = cur(), stash = s.kind === 'stash', narrow = o.narrow, col = st.collab();
        if (!c) return;
        var refs = (c.refs || []).map(function (r) { return typeof r === 'string' ? refsFromLog([r])[0] : r; }).filter(Boolean).map(function (r) { return refMark(r); }).join('');
        var parents = (c.parents || []).map(function (p, i) { return '<button type="button" class="gt-hash ds-mono" data-gt="c-parent" data-h="' + esc(p) + '" title="' + (c.parents.length > 1 ? (i === 0 ? 'Its first parent' : 'Parent ' + (i + 1)) : 'Its parent') + '">' + ic('arrow-down') + esc(String(p).slice(0, 7)) + '</button>'; }).join('');
        var st2 = s.stash || {};
        var h = '<div class="gt-cd"><div class="gt-cd__h"><h2>' + esc(stash ? (st2.message || c.subject) : c.subject) + '</h2>' + (!narrow ? (stash || col ? '' : ib('more', 'What to do with it', { gt: 'c-more', popup: 'menu' })) + ib('x', 'Close', { gt: 'c-close' }) : '') + '</div>'
          + (c.body && !stash ? '<p>' + esc(c.body).replace(/\n/g, '<br>') + '</p>' : '')
          + '<div class="gt-cd__m">' + (stash ? '<span>Stashed on ' + esc(st2.branch || '') + '</span><span title="' + esc(longTime(c.date || st2.date)) + '">' + esc(ago(c.date || st2.date)) + '</span>'
            : refs + '<span title="' + esc(c.email || '') + '"><b>' + esc(c.author || '') + '</b></span>' + (c.committer && c.committer !== c.author ? '<span title="Committed by">committed by ' + esc(c.committer) + '</span>' : '')
              + '<span title="' + esc(longTime(c.date)) + '">' + esc(ago(c.date)) + '</span>'
              + (narrow ? '' : '<button type="button" class="gt-hash ds-mono" data-gt="c-copy" title="Copy the whole hash">' + esc(c.short || String(c.hash || '').slice(0, 7)) + ic('copy') + '</button>') + parents) + '</div>'
          + (stash ? '<div class="gt-cd__a">' + btn('Apply', { gt: 'st-apply', data: { h: s.hash }, off: !can('checkout') }) + btn('Pop', { gt: 'st-pop', data: { h: s.hash }, off: !can('checkout'), title: 'Apply it, then remove it from the list' }) + btn('New branch from this stash…', { kind: 'ghost', gt: 'st-branch', data: { h: s.hash } }) + btn('Drop…', { kind: 'ghost danger', gt: 'st-drop', data: { h: s.hash } }) + '</div>' : '')
          + '</div>';
        var files = c.files || [];
        var add = 0, del = 0;
        files.forEach(function (f) { add += f.add || 0; del += f.del || 0; });
        var merge = (c.parents || []).length > 1 && !stash;
        h += merge ? '<div class="gt-cdp">' + seg(c.parents.map(function (p, i) { return ['Against ' + String(p).slice(0, 7), '', Dt.parent === i, String(i)]; }), { gt: 'c-against', label: 'Changes against which parent' }) + '</div>' : '';
        h += sect('Files', files.length + (c.more ? '+' : ''), { r: plus(add, del) }) + '<div class="gt-fs">' + files.map(function (f, i) {
          var x = Object.assign({}, f, { staged: false });
          var sel = !narrow && U.dfile && U.dfile.file === f.file;
          return fileRowHtml(U.repo, x, { ro: true, sel: sel }).replace('data-gt="f-open"', 'data-gt="c-file" data-i="' + i + '"');
        }).join('') + '</div>' + (c.more ? '<div class="gt-more-n">' + esc('and ' + c.more + ' more files, not shown') + '</div>' : '') + (c.truncated ? '<div class="gt-more-n">Cut short: the commit is too large to show whole</div>' : '');
        if (narrow) { put(top, h); return; }
        put(top, h);
      }
      // A merge against its other parent: its files are that parent's own (they were the first's whichever was chosen).
      async function against(i) {
        var c = Dt.data, p = (c.parents || [])[i], gen = ++Dt.gen;
        Dt.parent = i;
        if (!Dt.files) Dt.files = { 0: { files: c.files, more: c.more } };
        paint();
        if (!Dt.files[i]) {
          var a = await st.show(U.repo, c.hash, p), got = a && a.ok && a.commit;
          // A server that does not know `against` answers with the first parent's: the compare of the two has them.
          if (got && got.against !== p) { a = await st.compare(U.repo, p, c.hash); got = a && a.ok ? { files: a.files || [], more: Math.max(0, (a.filesCount || 0) - (a.files || []).length) } : null; }
          if (gen !== Dt.gen || Dt.dead) return;
          if (!got) { Dt.parent = 0; paint(); toast((a && a.error) || 'Could not read the files', 'error'); return; }
          Dt.files[i] = { files: got.files || [], more: got.more || 0 };
        }
        c.files = Dt.files[i].files;
        c.more = Dt.files[i].more;
        // The open file stays open when that side changed it too; else the first of its list, as when the commit opened.
        var f = U.dfile && c.files.filter(function (x) { return x.file === U.dfile.file; })[0] || c.files[0];
        if (!o.narrow) U.dfile = f ? { file: f.file, from: f.from, status: f.status } : null;
        paint();
        if (!o.narrow) showFile();
      }
      function ofFor() {
        var s = cur(), c = Dt.data;
        if (s.kind === 'stash') return 'stash:' + s.hash;
        var p = c && c.parents && c.parents.length > 1 ? ':' + c.parents[Dt.parent] : '';
        return 'commit:' + s.hash + p;
      }
      async function showFile() {
        if (!U.dfile) { if (dview) { dview.destroy(); dview = null; } if (dh) { dh.remove(); dh = null; } return; }
        if (!dh) {
          dh = made('div', 'gt-dhost');
          host.appendChild(dh);
          dview = DiffPane(dh, { full: false });
        }
        var sel = { file: U.dfile.file, from: U.dfile.from, status: U.dfile.status, of: ofFor() };
        if (!st.caps().graph) { olderCommitDiff(dh, sel); return; }
        dview.open(U.repo, sel);
      }
      function olderCommitDiff(box, sel) {
        // The older server's show has the whole patch: this file's part of it.
        var c = Dt.data, text = String(c.diff || ''), parts = text.split(/^(?=diff --git )/m);
        var mine = parts.filter(function (p) { var m = /^diff --git a\/(.*?) b\/(.*)$/m.exec(p); return m && (m[2] === sel.file || m[1] === sel.file); })[0] || '';
        var d = window.CrundiDiff.parsePatch(mine, { file: sel.file, status: sel.status });
        d.ok = true;
        if (dview) { dview.destroy(); }
        box.innerHTML = '';
        var view = window.CrundiDiff.render(box, d, { head: true, ic: IC, actions: {}, open: false });
        dview = { open: function () {}, destroy: function () { view.destroy(); }, cmd: function () {}, el: box };
      }
      Dt.show = function () {
        var s = cur();
        var key = s ? s.kind + ':' + s.hash : '';
        if (key === Dt.key) { if (Dt.data) paint(); if (!o.narrow) showFile(); return; }
        Dt.key = key;
        if (dview) { dview.destroy(); dview = null; }
        if (dh) { dh.remove(); dh = null; }
        Dt.data = null;
        load();
      };
      Dt.cmd = function (g, t) {
        var c = Dt.data;
        if (!c) return;
        if (g === 'c-copy') go('copy', c.hash, 'Copied the hash');
        else if (g === 'c-parent') openCommit(t.getAttribute('data-h'));
        else if (g === 'c-reload') { Dt.key = ''; Dt.show(); }
        else if (g === 'c-against') against(+t.getAttribute('data-v') || 0);
        else if (g === 'c-file') {
          var f = (c.files || [])[+t.getAttribute('data-i')];
          if (!f) return;
          U.dfile = { file: f.file, from: f.from, status: f.status };
          if (o.narrow) { U.screen = 'cdiff'; U.cdiffOf = ofFor(); draw(); }
          else { paint(); showFile(); }
        } else if (g === 'c-more') openRows(t, MENUS.commit(c, V), { title: '<span class="shl-title__cut">' + esc(c.subject) + '</span>' });
      };
      Dt.diff = function () { return dview; };
      Dt.data_ = function () { return Dt.data; };
      Dt.ofFor = ofFor;
      Dt.destroy = function () { Dt.dead = true; if (dview) dview.destroy(); host.innerHTML = ''; host.__h = null; };
      Dt.show();
      return Dt;
    }

    function openCommit(hash, row) {
      if (!hash) return;
      if (U.gsel && U.gsel.hash === hash && U.gsel.kind === 'commit' && (wide() || U.screen === 'commit')) return;
      U.gsel = { kind: 'commit', hash: hash };
      U.dfile = null;
      if (!wide()) { U.screen = 'commit'; U.view = 'graph'; }
      else if (U.view !== 'graph') U.view = 'graph';
      draw();
    }
    function openStash(s) {
      U.gsel = { kind: 'stash', hash: s.hash, stash: s };
      U.dfile = null;
      U.view = 'graph';
      if (!wide()) U.screen = 'stash';
      draw();
    }

    // ── Compare (G12), a file's history (G13) and its blame (G14): over the list, with a way back ──
    function openTool(t) {
      U.tool = Object.assign({ side: 'ahead', file: null, sel: null, rev: null }, t);
      if (U.tool.kind === 'compare' && !U.tool.to) {
        var up = entry().upstream && entry().upstream.name;
        if (up && up !== U.tool.from) U.tool.to = up;
      }
      U.picks = [];
      U.toolBack = false;
      if (!wide()) U.screen = 'tool';
      draw();
    }
    function closeTool() { U.tool = null; U.toolBack = false; if (U.screen === 'tool' || U.screen === 'tdiff') U.screen = null; draw(); }
    function fromTool(hash) {
      if (!hash) return;
      if (wide()) { U.tool = null; openCommit(hash); return; }
      U.toolBack = true;
      openCommit(hash);
    }
    function refLabel(v) { return /^[0-9a-f]{40}$/i.test(String(v || '')) ? String(v).slice(0, 7) : String(v || ''); }
    function refIcon(v) {
      var r = U.refs[U.repo];
      if (/^[0-9a-f]{7,40}$/i.test(String(v || ''))) return 'git-commit';
      if (r && (r.tags || []).some(function (x) { return x.name === v; })) return 'tag';
      if (r && (r.remotes || []).some(function (x) { return (x.branches || []).some(function (b) { return b.name === v; }); })) return 'cloud';
      return 'git-branch';
    }
    // The two ends of a compare: a menu of the branches, the remote branches and the tags, or any name or hash.
    async function refPick(trig, which) {
      var r = await loadRefs();
      if (!U.tool) return;
      var x = U.tool, cur = x[which];
      var set = function (v) { if (!U.tool) return; U.tool[which] = v; U.tool.file = null; draw(); };
      var items = [];
      if (r && r.ok) {
        items.push({ g: 'Branches' });
        (r.branches || []).forEach(function (b) { items.push({ t: b.name, on: b.name === cur, run: function () { set(b.name); } }); });
        var rem = [];
        (r.remotes || []).forEach(function (m) { (m.branches || []).forEach(function (b) { rem.push(b.name); }); });
        if (rem.length) { items.push({ g: 'On the remotes' }); rem.forEach(function (n) { items.push({ t: n, on: n === cur, run: function () { set(n); } }); }); }
        if ((r.tags || []).length) { items.push({ g: 'Tags' }); r.tags.forEach(function (t) { items.push({ t: t.name, on: t.name === cur, run: function () { set(t.name); } }); }); }
        items.push('-');
      }
      items.push({ i: 'git-commit', t: 'A hash or another name…', run: function () {
        form({ title: which === 'from' ? 'Compare from' : 'Compare with', okLabel: 'Compare', required: 'ref', fields: [{ name: 'ref', label: 'A branch, a tag or a hash', kind: 'text', mono: true, value: refLabel(cur) }] })
          .then(function (v) { if (v) set(v.ref.trim()); });
      } });
      openRows(trig, items, { w: 280, title: onPhone() ? (which === 'from' ? 'Compare from' : 'Compare with') : '' });
    }

    function ToolView(host, o) {
      var T = { kind: '', key: '', gen: 0, data: null, err: null, dead: false, busy: false };
      var dview = null, subEl = null, pickEl = null, viewsEl = null, listEl = null, rightEl = null, bodyEl = null, footEl = null;
      function x() { return U.tool || {}; }
      function shape() {
        // The frame for this kind, made again only when History and Blame swap.
        var k = x().kind;
        if (k === T.kind) return;
        T.kind = k;
        if (dview) { dview.destroy(); dview = null; }
        host.innerHTML = '';
        pickEl = viewsEl = listEl = rightEl = bodyEl = footEl = null;
        subEl = made('div', o.narrow ? 'gt-top' : 'gt-sub');
        host.appendChild(subEl);
        if (o.narrow && k === 'compare') { pickEl = made('div', 'gt-cmpbar'); host.appendChild(pickEl); }
        if (o.narrow && k !== 'compare') { viewsEl = made('div', 'gt-views'); host.appendChild(viewsEl); }
        if (k === 'blame') { bodyEl = made('div', 'gt-dbody gt-dbody--blame'); host.appendChild(bodyEl); return; }
        var left = made('div', 'gt-left');
        listEl = made('div', 'gt-list');
        left.appendChild(listEl);
        if (o.narrow) host.appendChild(left);
        else {
          var two = made('div', 'gt-two');
          two.appendChild(left);
          rightEl = made('div', 'gt-right');
          two.appendChild(rightEl);
          host.appendChild(two);
        }
        if (o.narrow && k === 'compare') { footEl = made('div', 'gt-foot'); host.appendChild(footEl); }
      }
      // A compare's file is only which row is chosen; a history's and a blame's is what they are of.
      function keyOf() { var t = x(); return [U.repo, t.kind, t.from, t.to, t.kind === 'compare' ? '' : t.file, t.rev].join('|'); }
      async function load(soft) {
        var t = x(), gen = ++T.gen;
        // Asked again after the refs moved: what is on screen stays until the new answer.
        if (!soft) {
          // Back from a file's or a commit's own screen: the list as it was left, at its place, while it is read again.
          var kept = t.kept && t.kept.key === T.key ? t.kept : null;
          T.data = kept ? kept.data : null; T.err = null; paint();
          if (kept && listEl) listEl.scrollTop = kept.top;
        }
        if (t.kind === 'compare' && (!t.to || !t.from)) return;
        var a = t.kind === 'compare' ? await st.compare(U.repo, t.from, t.to)
          : t.kind === 'history' ? await st.fileHistory(U.repo, t.file, null)
            : await st.blame(U.repo, t.file, { rev: t.rev, start: 1, count: 2000 });
        if (gen !== T.gen || T.dead) return;
        if (!a || !a.ok) T.err = a || { error: 'Git could not do it' };
        else { T.err = null; T.data = a; }
        if (T.data && !o.narrow && U.tool) {
          if (t.kind === 'history' && U.tool.sel == null && (a.commits || []).length) U.tool.sel = 0;
          if (t.kind === 'compare' && U.tool.file == null && (a.files || []).length) U.tool.file = 0;
        }
        paint();
      }
      function other() {
        // Which end a merge brings in: the one that is not the branch you are on.
        var t = x(), b = branchOf();
        if (!b || !t.to || !t.from || st.collab()) return '';
        return t.from === b && t.to !== b ? t.to : t.to === b && t.from !== b ? t.from : '';
      }
      /** Why the merge of the other end cannot be offered now: the tab's own reason, or nothing in it that the branch lacks. */
      function mergeWhy() {
        var m = other(), d = T.data;
        if (!can('write')) return why('write');
        if (m && d && d.ok !== false && (m === x().to ? d.aheadCount : d.behindCount) === 0) return branchOf() + ' already has everything in ' + refLabel(m);
        return '';
      }
      function pickHtml() {
        var t = x();
        var one = function (gt, v) {
          return '<button type="button" class="ds-field ds-field--32 ds-field--select" data-gt="' + gt + '" aria-haspopup="menu" title="' + esc(v ? refLabel(v) : 'Choose') + '">' + ic(v ? refIcon(v) : 'git-branch') + '<span class="ds-field__v">' + esc(v ? refLabel(v) : 'Choose…') + '</span>' + ic('chevron-down', 'ds-field__chev') + '</button>';
        };
        return '<span class="gt-cmp">' + one('t-from', t.from) + ib('swap', 'Swap them', { gt: 't-swap', off: !t.to }) + one('t-to', t.to) + '</span>';
      }
      function subHtml() {
        var t = x(), m = other();
        var back = o.narrow ? ib('arrow-left', 'Back', { gt: 'back', cls: 'gt-back' }) : ib('arrow-left', t.kind === 'compare' ? 'Back to the graph' : 'Back', { gt: 't-close' });
        if (t.kind === 'compare') {
          if (o.narrow) return back + '<span class="gt-top__t"><b>Compare</b></span>' + ib('more', 'More', { gt: 't-more', popup: 'menu' });
          // A greyed Merge says why under it, not only as a tooltip (as Android).
          return back + '<b>Compare</b>' + pickHtml() + '<span class="ds-bar__sp"></span>' + (m ? '<span class="gt-why">' + btn('Merge ' + refLabel(m) + ' into ' + branchOf() + '…', { icon: 'git-merge', gt: 't-merge', off: !!mergeWhy(), title: mergeWhy() }) + (mergeWhy() ? '<span class="gt-why__t">' + esc(mergeWhy()) + '</span>' : '') + '</span>' : '');
        }
        var views = seg([['History', '', t.kind === 'history', 'history'], ['Blame', '', t.kind === 'blame', 'blame']], { gt: 't-view', label: 'View', full: o.narrow });
        var at = t.kind === 'blame' && t.rev ? '<span class="gt-rev">At ' + mono(refLabel(t.rev)) + '</span>' + btn('Newest', { kind: 'ghost', gt: 't-now', title: 'Blame the file as it is now' }) : '';
        if (o.narrow) return back + '<span class="gt-top__t"><b>' + esc(baseName(t.file || '')) + '</b><span>' + esc(at ? 'at ' + refLabel(t.rev) : dirOf(t.file || '')) + '</span></span>' + (at ? ib('x', 'Newest', { gt: 't-now' }) : '') + ib('more', 'More', { gt: 't-more', popup: 'menu' });
        return back + '<b>' + esc(baseName(t.file || '')) + '</b><span class="gt-dh__d">' + esc(dirOf(t.file || '')) + '</span>' + views + at + '<span class="ds-bar__sp"></span>' + ib('more', 'More', { gt: 't-more', popup: 'menu' });
      }
      function clRow(c, extra, i, sel, gt) {
        return '<button type="button" class="gt-cl__r' + (sel ? ' is-sel' : '') + '" data-gt="' + gt + '" data-i="' + i + '" data-h="' + esc(c.hash) + '" title="' + esc((c.short || '') + ', ' + longTime(c.date) + (c.author ? ', ' + c.author : '')) + '">'
          + '<span class="gt-cl__s">' + esc(c.subject || '') + '</span><span class="gt-cl__m">' + esc((c.author || '') + ', ' + ago(c.date)) + (extra || '') + '</span>' + (gt === 't-hrow' ? plus(c.add, c.del) : mono(c.short || String(c.hash).slice(0, 7))) + '</button>';
      }
      function failedHtml() { return notLoaded(T.kind === 'compare' ? 'the comparison' : T.kind === 'blame' ? 'who changed each line' : 'the history', T.err, 't-reload'); }
      function compareHtml() {
        var t = x(), d = T.data;
        if (!t.to || !t.from) return empty('git-compare', 'Choose what to compare', 'Two branches, tags or commits: what each has that the other does not, and what changed.');
        if (T.err) return failedHtml();
        if (!d) return '<div class="gt-loading"><span class="ds-spin"></span>Comparing</div>';
        var ahead = t.side !== 'behind', rows = ahead ? d.ahead || [] : d.behind || [], n = ahead ? d.aheadCount : d.behindCount;
        var h = '<div class="gt-cmpseg">' + seg([['Only in ' + refLabel(t.to), String(d.aheadCount || 0), ahead, 'ahead'], ['Only in ' + refLabel(t.from), String(d.behindCount || 0), !ahead, 'behind']], { gt: 't-side', full: true, label: 'Which commits' }) + '</div>';
        h += rows.length ? '<div class="gt-cl">' + rows.map(function (c, i) { return clRow(c, '', i, false, 't-commit'); }).join('') + '</div>' : '<div class="gt-more-n">' + esc('No commit is only in ' + refLabel(ahead ? t.to : t.from)) + '</div>';
        if (n > rows.length) h += '<div class="gt-more-n">' + esc('and ' + (n - rows.length) + ' more, not shown') + '</div>';
        var files = d.files || [], add = 0, del = 0;
        files.forEach(function (f) { add += f.add || 0; del += f.del || 0; });
        h += sect('Files', d.filesCount != null ? d.filesCount : files.length, { r: plus(add, del) });
        h += files.length ? '<div class="gt-fs">' + files.map(function (f, i) {
          return fileRowHtml(U.repo, Object.assign({}, f, { staged: false }), { ro: true, sel: !o.narrow && t.file === i }).replace('data-gt="f-open"', 'data-gt="t-file" data-i="' + i + '"');
        }).join('') + '</div>' : '<div class="gt-more-n">' + esc(refLabel(t.to) + ' changes no file since the two parted') + '</div>';
        if ((d.filesCount || 0) > files.length) h += '<div class="gt-more-n">' + esc('and ' + (d.filesCount - files.length) + ' more files, not shown') + '</div>';
        return h;
      }
      function historyHtml() {
        var t = x(), d = T.data;
        if (T.err) return failedHtml();
        if (!d) return '<div class="gt-loading"><span class="ds-spin"></span>Reading the history</div>';
        var cs = d.commits || [];
        if (!cs.length) return empty('history', 'No commit has this file yet', 'Its history starts with the first commit that has it.');
        return '<div class="gt-cl">' + cs.map(function (c, i) {
          var named = c.file && c.file !== t.file ? ', then named ' + mono(c.file) : '';
          var moved = c.status === 'renamed' && c.from ? ', renamed from ' + mono(c.from) : '';
          return clRow(c, moved || named, i, !o.narrow && t.sel === i, 't-hrow');
        }).join('') + '</div>' + (d.cursor ? '<div class="gt-more-n">' + btn('Older commits', { kind: 'ghost', gt: 't-older', busy: T.busy }) + '</div>' : '');
      }
      function blameHtml() {
        var d = T.data;
        if (T.err) return failedHtml();
        if (!d) return '<div class="gt-loading"><span class="ds-spin"></span>Reading who changed each line</div>';
        var at = {}, start = d.start || 1;
        (d.blocks || []).forEach(function (b, bi) { for (var n = b.start; n < b.start + b.count; n++) at[n] = bi; });
        var h = '<div class="gt-diff gt-blame ds-mono">' + (d.text || []).map(function (line, i) {
          var n = start + i, bi = at[n], b = (d.blocks || [])[bi], first = b && (i === 0 || at[n - 1] !== bi);
          var head = '<span class="gt-bl"></span>';
          if (first) {
            var who = b.uncommitted ? 'You' : b.author || '', subj = b.uncommitted ? 'Not committed yet' : b.subject || '', when = b.uncommitted ? '' : ago(b.date);
            head = '<button type="button" class="gt-bl" data-gt="t-bl" data-bi="' + bi + '" title="' + esc(b.uncommitted ? 'Not committed yet' : b.short + ', ' + who + ', ' + longTime(b.date) + ': ' + subj) + '"><span class="gt-bl__w">' + esc(who) + '</span><span class="gt-bl__s">' + esc(subj) + '</span><span class="gt-bl__t">' + esc(when) + '</span></button>';
          }
          return '<div class="gt-l gt-l--bl' + (first ? ' is-first' : '') + '">' + head + '<span class="gt-ln">' + n + '</span><span class="gt-code">' + esc(line) + '</span></div>';
        }).join('') + '</div>';
        var last = start + (d.text || []).length - 1;
        if (!(d.text || []).length) h = empty('file', 'The file is empty', '');
        if (d.lines > last) h += '<div class="gt-more-n">' + btn('Lines ' + (last + 1) + ' to ' + Math.min(d.lines, last + 2000) + ' of ' + d.lines, { kind: 'ghost', gt: 't-blmore', busy: T.busy }) + '</div>';
        return h;
      }
      function diffSel() {
        var t = x(), d = T.data;
        if (!d) return null;
        if (t.kind === 'compare') {
          var f = (d.files || [])[t.file];
          return f ? { file: f.file, from: f.from, status: f.status, binary: f.binary, of: 'range:' + (d.base || t.from) + '..' + t.to } : null;
        }
        var c = (d.commits || [])[t.sel];
        return c ? { file: c.file || t.file, from: c.from, status: c.status, of: 'commit:' + c.hash } : null;
      }
      function paint() {
        if (T.dead || !U.tool) return;
        var t = x();
        put(subEl, subHtml());
        if (pickEl) put(pickEl, pickHtml());
        if (viewsEl) put(viewsEl, seg([['History', '', t.kind === 'history', 'history'], ['Blame', '', t.kind === 'blame', 'blame']], { gt: 't-view', label: 'View', full: true }));
        if (t.kind === 'blame') { put(bodyEl, blameHtml()); return; }
        put(listEl, t.kind === 'compare' ? compareHtml() : historyHtml());
        if (footEl) { var m = other(); put(footEl, m ? (mergeWhy() ? '<span class="gt-foot__why">' + esc(mergeWhy()) + '</span>' : '') + btn('Merge into ' + branchOf() + '…', { big: 1, icon: 'git-merge', gt: 't-merge', off: !!mergeWhy(), title: mergeWhy() }) : ''); footEl.hidden = !footEl.innerHTML; }
        if (rightEl) {
          var s = diffSel();
          if (!s) { if (dview) { dview.destroy(); dview = null; } put(rightEl, T.data ? empty('git-compare', t.kind === 'compare' ? 'Choose a file' : 'Choose a commit', '') : ''); return; }
          if (!dview) { put(rightEl, ''); rightEl.__h = null; dview = DiffPane(rightEl, { full: false }); }
          dview.open(U.repo, s);
        }
      }
      async function more() {
        var t = x(), d = T.data;
        if (!d || T.busy) return;
        T.busy = true; paint();
        var gen = T.gen, a;
        if (t.kind === 'history') a = await st.fileHistory(U.repo, t.file, d.cursor);
        else a = await st.blame(U.repo, t.file, { rev: t.rev, start: d.start + d.text.length, count: 2000 });
        T.busy = false;
        if (gen !== T.gen || T.dead) return;
        if (!a || !a.ok) { failed(a, more); paint(); return; }
        if (t.kind === 'history') T.data = Object.assign({}, d, { commits: d.commits.concat(a.commits || []), cursor: a.cursor });
        else T.data = Object.assign({}, d, { text: d.text.concat(a.text || []), blocks: d.blocks.concat(a.blocks || []), lines: a.lines });
        paint();
      }
      function commitAt(el) {
        var d = T.data, h = el.getAttribute('data-h'), i = +el.getAttribute('data-i');
        if (!d) return null;
        var list = x().kind === 'history' ? d.commits : x().side === 'behind' ? d.behind : d.ahead;
        var c = (list || [])[i];
        return c && c.hash === h ? c : null;
      }
      function toNarrowDiff(s) { if (!s || !U.tool) return; U.tool.dsel = s; U.screen = 'tdiff'; draw(); }
      T.cmd = function (g, el) {
        var t = U.tool;
        if (!t) return;
        if (g === 't-close') closeTool();
        else if (g === 't-reload') { T.key = ''; T.update(); }
        else if (g === 't-swap') { var f = t.from; t.from = t.to; t.to = f; t.file = null; T.update(); }
        else if (g === 't-from' || g === 't-to') refPick(el, g === 't-from' ? 'from' : 'to');
        else if (g === 't-side') { t.side = el.getAttribute('data-v'); paint(); }
        else if (g === 't-file') {
          var i = +el.getAttribute('data-i');
          if (o.narrow) { t.file = i; toNarrowDiff(diffSel()); } else { t.file = i; paint(); }
        } else if (g === 't-hrow') {
          var k = +el.getAttribute('data-i');
          t.sel = k;
          if (o.narrow) toNarrowDiff(diffSel()); else paint();
        } else if (g === 't-commit') fromTool(el.getAttribute('data-h'));
        else if (g === 't-view') { var v = el.getAttribute('data-v'); if (v !== t.kind) { t.kind = v; if (v === 'history') t.rev = null; draw(); } }
        else if (g === 't-now') { t.rev = null; T.update(); }
        else if (g === 't-older' || g === 't-blmore') more();
        else if (g === 't-merge') { var m = other(); if (m) mergeFlow(m, refLabel(m)); }
        else if (g === 't-bl') {
          var b = T.data && T.data.blocks[+el.getAttribute('data-bi')];
          if (!b) return;
          if (b.uncommitted) { U.tool = null; U.screen = null; U.view = 'changes'; var inf = infoOf(), f0 = inf && (inf.files || []).filter(function (q) { return q.file === t.file; })[0]; go('openDiff', f0 || { file: t.file, staged: false, status: 'modified' }); return; }
          fromTool(b.hash);
        } else if (g === 't-more') {
          var file = t.file;
          openRows(el, t.kind === 'compare' ? [
            { i: 'swap', t: 'Swap them', off: !t.to, run: function () { T.cmd('t-swap'); } },
            other() ? { i: 'git-merge', t: 'Merge ' + refLabel(other()) + ' into ' + branchOf() + '…', off: !!mergeWhy(), why: mergeWhy(), run: function () { T.cmd('t-merge'); } } : null,
          ].filter(Boolean) : [
            { i: 'file', t: 'Open the file', run: typeof ctx.openFile === 'function' ? function () { go('openFileOf', { file: file }); } : null },
            { i: 'folder', t: 'Show in Files', run: typeof ctx.showInFiles === 'function' ? function () { go('showInFiles', { file: file }); } : null },
            '-',
            { i: 'copy', t: 'Copy the path', run: function () { go('copy', absPath(file), 'Copied the path'); } },
          ], { w: 260, align: 'end' });
        }
      };
      // The commit menu (7.1: graph, compare, history), and a blame block's own.
      T.menu = function (el, at) {
        var t = U.tool;
        if (!t || st.collab()) return;
        if (el.classList.contains('gt-bl')) {
          var b = T.data && T.data.blocks[+el.getAttribute('data-bi')];
          if (!b || b.uncommitted) return;
          openRows(el, [
            { i: 'git-commit', t: 'Open the commit', run: function () { fromTool(b.hash); } },
            { i: 'history', t: 'Before this', d: b.previous ? 'Blame the file as it was before ' + b.short : '', off: !b.previous, why: 'These lines began here', run: function () { if (!U.tool) return; U.tool.rev = b.previous.hash; U.tool.file = b.previous.file || U.tool.file; T.update(); } },
            '-',
            { i: 'copy', t: 'Copy the hash', v: onPhone() ? '' : b.short, run: function () { go('copy', b.hash, 'Copied the hash'); } },
          ], { title: '<span class="shl-title__cut">' + esc(b.subject || b.short) + '</span>', at: at, w: 280 });
          return;
        }
        var c = commitAt(el);
        if (!c) return;
        var first = [{ i: 'git-commit', t: 'Open the commit', run: function () { fromTool(c.hash); } }];
        if (t.kind === 'history') first.unshift({ i: 'user', t: 'Blame at this commit', off: c.status === 'deleted', why: 'The file is deleted there', run: function () { if (!U.tool) return; U.tool.kind = 'blame'; U.tool.rev = c.hash; U.tool.file = c.file || U.tool.file; draw(); } });
        openRows(el, first.concat(['-'], MENUS.commit(c, V)), { title: '<span class="shl-title__cut">' + esc(c.subject) + '</span>', at: at });
      };
      T.update = function () {
        if (T.dead || !U.tool) return;
        shape();
        var k = keyOf();
        if (k !== T.key) { T.key = k; load(); return; }
        paint();
      };
      T.reload = function () { if (T.dead || !U.tool) return; T.key = keyOf(); load(true); };
      T.diff = function () { return dview; };
      T.destroy = function () {
        if (U.tool && T.data && T.key === keyOf()) U.tool.kept = { key: T.key, data: T.data, top: listEl ? listEl.scrollTop : 0 };
        T.dead = true; if (dview) dview.destroy(); host.innerHTML = ''; host.__h = null; };
      T.update();
      return T;
    }

    // ── A conflicted file (G11) ──
    /** A part's text as lines: one last line ending is no line of its own (a part "a\n" is the one line "a"). */
    function partLines(x) {
      if (x == null) return [];
      if (Array.isArray(x)) return x;
      var t = String(x);
      if (t === '') return [];
      return t.replace(/\r?\n$/, '').split(/\r?\n/);
    }
    function ConflictPane(host, repo, file, o) {
      o = o || {};
      var K = { repo: repo, file: file, data: null, choices: {}, base: {}, mode: 'choose', gen: 0, text: null };
      var head = made('div', o.narrow ? 'gt-top' : 'gt-dh');
      var body = made('div', 'gt-dbody');
      var foot = o.narrow ? made('div', 'gt-foot') : null;
      host.appendChild(head); host.appendChild(body); if (foot) host.appendChild(foot);
      var keyK = repo + '|' + file;
      // Resolved or not is read each time it is drawn: "Put the conflict back" brings the conflict view again.
      function resolvedNow() { var cf = U.conflicts[repo]; return !!(cf && cf.ok && (cf.resolved || []).indexOf(file) >= 0 && !(cf.files || []).some(function (x) { return x.file === file; })); }
      var isResolved = resolvedNow();
      var lines = partLines;
      function conflictsOf() { return (K.data && K.data.parts || []).filter(function (p) { return p.n != null || p.a != null; }); }
      function useLabel(side) {
        var s = K.data.sides && K.data.sides[side] || {};
        var lab = String(s.label || (side === 'a' ? 'this side' : 'the other side'));
        if (!/\s/.test(lab) && lab.length <= 32) return lab;
        var m = /\b[0-9a-f]{7,40}\b/.exec(String(s.sub || '') + ' ' + lab);
        if (m) return m[0].slice(0, 7);
        return s.yours ? 'your commit' : 'the other side';
      }
      function sideHead(side) { var s = K.data.sides && K.data.sides[side] || {}; return '<i class="gt-side gt-side--' + side + '"></i><b>' + esc(s.label || '') + '</b>' + (s.sub ? '<span>' + esc(s.sub) + '</span>' : ''); }
      function ready() { var cs = conflictsOf(); return cs.length > 0 && cs.every(function (p, i) { return !!K.choices[i]; }); }
      // What is chosen stays for this file while its conflict is the same (its token): across a view, Back, another file, a resize.
      function keep() { if (K.data && K.data.token) U.kept[keyK] = { token: K.data.token, choices: Object.assign({}, K.choices), base: Object.assign({}, K.base), mode: K.mode, text: K.text }; }
      function oneSided() { return K.data && /^added-by-/.test(K.data.kind || ''); }
      function plain() { var d = K.data; return d && !/deleted/.test(d.kind || '') && !d.binary && !oneSided() && !d.tooBig; }
      function drawHead() {
        var d = K.data, cs = d ? conflictsOf() : [], left = cs.filter(function (p, i) { return !K.choices[i]; }).length;
        var tools = plain() && !isResolved ? seg([['Choose', '', K.mode === 'choose', 'choose'], ['Edit', '', K.mode === 'edit', 'edit']], { gt: 'k-mode', label: 'How' }) : '';
        var mark = plain() && !isResolved ? btn('Mark resolved', { kind: 'primary', icon: 'check', gt: 'k-done', off: K.mode === 'choose' && !ready(), title: K.mode === 'choose' && !ready() ? 'Every conflict in it needs a choice first' : '' }) : '';
        if (isResolved) mark = btn('Put the conflict back', { icon: 'undo', gt: 'k-undo' });
        // "1 of 2 conflicts left"; once each has one, "Every conflict has a choice".
        var count = d && plain() && cs.length && !isResolved ? (!left ? 'Every conflict has a choice' : left + ' of ' + cs.length + (cs.length === 1 ? ' conflict left' : ' conflicts left')) : '';
        if (o.narrow) {
          put(head, ib('arrow-left', 'Back', { gt: 'back', cls: 'gt-back' }) + '<span class="gt-top__t"><b>' + esc(baseName(file)) + '</b><span>' + esc(count && K.mode === 'choose' ? count : dirOf(file)) + '</span></span>' + tools);
          put(foot, mark ? mark.replace('ds-btn--sm', '') : '');
          foot.hidden = !mark;
          return;
        }
        put(head, '<span class="gt-dh__n">' + esc(baseName(file)) + '</span><span class="gt-dh__d">' + esc(dirOf(file)) + '</span>' + (count ? '<span class="gt-dh__c">' + esc(count) + '</span>' : '') + '<span class="ds-bar__sp"></span>'
          + (cs.length > 1 && K.mode === 'choose' ? '<span class="gt-nav">' + ib('chevron-up', 'Previous conflict', { row: 1, gt: 'k-prev' }) + mono((left ? cs.length - left : cs.length) + '/' + cs.length) + ib('chevron-down', 'Next conflict', { row: 1, gt: 'k-next' }) + '</span>' : '') + tools + mark);
      }
      function L(t, n, cls) { return '<div class="gt-l gt-l--one' + (cls || '') + '"><span class="gt-ln">' + (n || '') + '</span><span class="gt-code">' + (esc(t) || ' ') + '</span></div>'; }
      function chosenLabel(ch, A, Bn) { return ch === 'a' ? A : ch === 'b' ? Bn : ch === 'ab' ? 'Both, ' + A + ' first' : 'Both, ' + Bn + ' first'; }
      function sideSquares(ch) { return ch.split('').map(function (x) { return '<i class="gt-side gt-side--' + x + '"></i>'; }).join(''); }
      function drawBody() {
        var d = K.data;
        if (!d) return;
        if (isResolved) { put(body, empty('check', 'Resolved', 'This file is marked resolved and staged. Put the conflict back to choose again.')); return; }
        var A = useLabel('a'), Bn = useLabel('b');
        if (d.tooBig) { put(body, '<div class="gt-dbody--pad">' + empty('file', 'This file is too large to show here', 'Keep one side whole, or edit it by hand in Files.', '<span class="gt-empty__a">' + btn('Use ' + A, { gt: 'k-whole', data: { v: 'a' } }) + btn('Use ' + Bn, { gt: 'k-whole', data: { v: 'b' } }) + '</span>') + '</div>'); return; }
        if (/deleted/.test(d.kind || '') || oneSided()) {
          // Deleted in one side, or added in one side only: keep the file, or not; the side by its own name.
          var sides = K.data.sides || {}, added = oneSided();
          var gone = /-by-us$/.test(d.kind || '') ? 'a' : /-by-them$/.test(d.kind || '') ? 'b' : '';
          var who = gone ? (sides[gone] || {}).label : 'Both sides';
          var other = gone === 'a' ? (sides.b || {}).label : (sides.a || {}).label;
          var words = added ? String(who || 'One side') + ' added this file. ' + String(other || 'The other side') + ' does not have it.'
            : gone ? String(who || '').replace(/^the /, 'The ') + ' deleted this file. ' + other + ' changed it.' : 'Both sides deleted this file.';
          put(body, '<div class="gt-dbody--pad"><div class="gt-ask"><div class="gt-ask__t">' + esc(words) + '</div><div class="gt-ask__o">'
            + (added ? '<button type="button" class="ds-opt" data-gt="k-keep" data-v="keep"><span class="ds-opt__t">Keep the file</span><span class="ds-opt__d">' + esc('As added in ' + who + '.') + '</span></button>'
              + '<button type="button" class="ds-opt" data-gt="k-keep" data-v="delete"><span class="ds-opt__t">Leave it out</span><span class="ds-opt__d">' + esc('As in ' + other + '.') + '</span></button>'
              : '<button type="button" class="ds-opt" data-gt="k-keep" data-v="delete"><span class="ds-opt__t">Keep it deleted</span><span class="ds-opt__d">' + esc(gone ? 'As in ' + who + '.' : 'As both sides have it.') + '</span></button>'
                + (gone ? '<button type="button" class="ds-opt" data-gt="k-keep" data-v="keep"><span class="ds-opt__t">Keep the file</span><span class="ds-opt__d">' + esc('As in ' + other + '.') + '</span></button>' : '')) + '</div></div></div>');
          return;
        }
        if (d.binary) {
          put(body, '<div class="gt-dbody--pad"><div class="gt-ask"><div class="gt-ask__t">Both sides changed this file. It is not text, so choose one whole.</div><div class="gt-ask__o">'
            + '<button type="button" class="ds-opt" data-gt="k-whole" data-v="a"><span class="ds-opt__t">' + esc('Use ' + A) + '</span><span class="ds-opt__d">' + esc((K.data.sides.a || {}).sub || '') + '</span></button>'
            + '<button type="button" class="ds-opt" data-gt="k-whole" data-v="b"><span class="ds-opt__t">' + esc('Use ' + Bn) + '</span><span class="ds-opt__d">' + esc((K.data.sides.b || {}).sub || '') + '</span></button></div></div></div>');
          return;
        }
        if (K.mode === 'edit') { drawEdit(); return; }
        var n = 1, ci = 0, h = '<div class="gt-diff gt-diff--k ds-mono">';
        (d.parts || []).forEach(function (p) {
          if (p.n == null && p.a == null) { lines(p.t != null ? p.t : p.text).forEach(function (t) { h += L(t, n++); }); return; }
          var i = ci++, ch = K.choices[i];
          if (ch) {
            var picked = ch === 'a' ? lines(p.a) : ch === 'b' ? lines(p.b) : ch === 'ab' ? lines(p.a).concat(lines(p.b)) : lines(p.b).concat(lines(p.a));
            var origin = ch === 'a' ? lines(p.a).map(function () { return 'a'; }) : ch === 'b' ? lines(p.b).map(function () { return 'b'; })
              : ch === 'ab' ? lines(p.a).map(function () { return 'a'; }).concat(lines(p.b).map(function () { return 'b'; })) : lines(p.b).map(function () { return 'b'; }).concat(lines(p.a).map(function () { return 'a'; }));
            h += '<div class="gt-cf gt-cf--done" data-k="' + i + '"><div class="gt-cf__h"><span class="gt-cf__ok">' + ic('check') + '</span>' + sideSquares(ch) + '<b>' + esc(chosenLabel(ch, A, Bn)) + '</b><span>kept</span><span class="ds-bar__sp"></span>' + btn('Choose again', { kind: 'ghost', icon: 'undo', gt: 'k-again', data: { i: i } }) + '</div>'
              + picked.map(function (t, j) { return L(t, n++, ' gt-l--' + origin[j]); }).join('') + '</div>';
            return;
          }
          var part = function (side, ls, use) { return '<div class="gt-cf__p"><div class="gt-cf__h">' + sideHead(side) + '<span class="ds-bar__sp"></span>' + btn(use, { gt: 'k-pick', data: { i: i, v: side } }) + '</div>' + ls.map(function (t, j) { return L(t, n + j, ' gt-l--' + side); }).join('') + '</div>'; };
          var baseL = p.base != null ? lines(p.base) : null;
          h += '<div class="gt-cf" data-k="' + i + '"><div class="gt-cf__two">' + part('a', lines(p.a), 'Use ' + A) + part('b', lines(p.b), 'Use ' + Bn) + '</div>'
            + (K.base[i] && baseL ? '<div class="gt-cf__base"><div class="gt-cf__h"><b>As it was before</b></div>' + (baseL.length ? baseL.map(function (t) { return L(t, ''); }).join('') : '<div class="gt-more-n">Nothing: both sides added these lines</div>') + '</div>' : '')
            + '<div class="gt-cf__f">' + btn('Both, ' + A + ' first', { kind: 'ghost', gt: 'k-pick', data: { i: i, v: 'ab' } }) + btn('Both, ' + Bn + ' first', { kind: 'ghost', gt: 'k-pick', data: { i: i, v: 'ba' } }) + '<span class="ds-bar__sp"></span>'
            + (baseL ? btn(K.base[i] ? 'Hide how it was' : 'As it was before', { kind: 'ghost', icon: 'eye', gt: 'k-base', data: { i: i }, title: 'Show the lines as they were before either changed them' }) : '') + '</div></div>';
          n += Math.max(lines(p.a).length, lines(p.b).length);
        });
        h += '</div><div class="gt-whole"><span>Whole file</span>' + btn('Use ' + A, { kind: 'ghost', gt: 'k-whole', data: { v: 'a' } }) + btn('Use ' + Bn, { kind: 'ghost', gt: 'k-whole', data: { v: 'b' } }) + '</div>';
        put(body, h);
      }
      // The file as text: what is chosen in place; what is not, with git's markers (to edit, and to save as text).
      function textOf() {
        var d = K.data, nl = d.eol === 'crlf' ? '\r\n' : '\n', out = '', ci = 0;
        var raw = function (x) { return x == null ? '' : Array.isArray(x) ? (x.length ? x.join(nl) + nl : '') : String(x); };
        (d.parts || []).forEach(function (p) {
          if (p.n == null && p.a == null) { out += raw(p.t != null ? p.t : p.text); return; }
          var ch = K.choices[ci++];
          if (ch === 'a') out += raw(p.a); else if (ch === 'b') out += raw(p.b); else if (ch === 'ab') out += raw(p.a) + raw(p.b); else if (ch === 'ba') out += raw(p.b) + raw(p.a);
          else out += '<<<<<<< ' + ((d.sides.a || {}).label || '') + nl + raw(p.a) + '=======' + nl + raw(p.b) + '>>>>>>> ' + ((d.sides.b || {}).label || '') + nl;
        });
        return out;
      }
      // Edit (G11): the text with its line numbers, and the sides' tints under what is still between markers.
      function drawEdit() {
        var ta = body.querySelector('textarea.gt-edit');
        if (!ta) {
          body.__h = null;
          // The text wraps at every width, as Android's: never a sideways scroll, which a mouse wheel could not reach (F214).
          // The layer under it holds the same text, unseen, so each number and tint is as tall as its wrapped line, and the
          // box grows with it: nothing is measured.
          body.innerHTML = '<div class="gt-editw"><div class="gt-ed ds-mono"><div class="gt-ed__g" aria-hidden="true"></div><div class="gt-ed__t" aria-hidden="true"></div>'
            + '<textarea class="gt-edit ds-mono" spellcheck="false" wrap="soft" aria-label="The file, to edit"></textarea></div></div>';
          ta = body.querySelector('textarea');
          ta.value = K.text != null ? K.text : textOf();
          ta.addEventListener('input', function () { K.text = ta.value; keep(); paintEdit(); });
        }
        paintEdit();
      }
      function paintEdit() {
        var ta = body.querySelector('textarea.gt-edit'), t = body.querySelector('.gt-ed__t');
        if (!ta) return;
        var ls = ta.value.split('\n'), side = '', tint = [], marks = 0;
        ls.forEach(function (x) {
          if (/^<{7}( |$)/.test(x)) { side = 'a'; tint.push('m'); marks++; }
          else if (/^\|{7}( |$)/.test(x) && side) { side = 'o'; tint.push('m'); }
          else if (/^={7}$/.test(x.replace(/\r$/, '')) && side) { side = 'b'; tint.push('m'); }
          else if (/^>{7}( |$)/.test(x) && side) { side = ''; tint.push('m'); }
          else tint.push(side);
        });
        // Only the lines that changed are written again (a typed letter is one line).
        var was = t.__ls || [], now = ls.map(function (x, i) { return tint[i] + '|' + x; }), a = 0, z = 0, room = Math.min(was.length, now.length);
        while (a < room && was[a] === now[a]) a++;
        while (z < room - a && was[was.length - 1 - z] === now[now.length - 1 - z]) z++;
        for (var d = was.length - z - a; d > 0; d--) t.children[a].remove();
        var f = document.createDocumentFragment();
        for (var j = a; j < now.length - z; j++) { var el = document.createElement('i'); el.className = 'gt-ed__l' + (tint[j] ? ' gt-ed__l--' + tint[j] : ''); el.textContent = ls[j]; f.appendChild(el); }
        t.insertBefore(f, t.children[a] || null);
        t.__ls = now;
        // The numbers' column as wide as the last number (a file of 10,000 lines too).
        var dg = String(String(ls.length).length);
        if (t.parentNode.style.getPropertyValue('--gt-ed-n') !== dg) t.parentNode.style.setProperty('--gt-ed-n', dg);
        K.marks = marks;
      }
      async function load() {
        var gen = ++K.gen;
        isResolved = resolvedNow();
        if (isResolved) { K.data = { parts: [], sides: {} }; drawHead(); drawBody(); return; }
        // A collaborator does not resolve: nothing is asked (the route is the owner's), the page says who finishes it (F222).
        if (st.collab()) {
          var dk = (entry(repo).doing || {}).kind, what = { merge: 'this merge', rebase: 'this rebase', 'cherry-pick': 'this cherry-pick', revert: 'this revert' }[dk] || 'these conflicts';
          drawHead();
          put(body, empty('git-merge', 'The owner will finish ' + what, 'A file in conflict is resolved by the project\u2019s owner.'));
          return;
        }
        put(body, '<div class="gt-loading"><span class="ds-spin"></span>Reading the file</div>');
        var a = await st.conflict(repo, file);
        if (gen !== K.gen || K.dead) return;
        if (!a || !a.ok) { put(body, notLoaded('the conflict', a, 'k-reload')); return; }
        K.data = a; K.choices = {}; K.base = {}; K.text = null; K.mode = 'choose';
        if (a.sides) U.csides[repo] = a.sides;
        var was = U.kept[keyK];
        if (was && was.token && was.token === a.token) { K.choices = Object.assign({}, was.choices); K.base = Object.assign({}, was.base); K.mode = was.mode || 'choose'; K.text = was.text; }
        else delete U.kept[keyK];
        body.__h = null; body.innerHTML = '';
        drawHead(); drawBody();
      }
      async function resolve(how, extra) {
        if (!K.data) return;
        var args = Object.assign({ file: file, conflict: K.data.token, how: how }, extra || {});
        clearFails(repo);
        var a = await st.act(repo, 'resolve', args);
        if (K.dead) return;
        if (a && a.code === 'markers') {
          var yes = await askOnce({ title: 'The text still has conflict markers', body: 'Lines starting <<<<<<<, ======= or >>>>>>> are still in it. Mark it resolved anyway?', confirm: 'Mark resolved', danger: false });
          if (yes) return resolve(how, Object.assign({}, extra, { anyway: true }));
          return;
        }
        if (a && a.ok) { delete U.kept[keyK]; said(a); nextConflict(file, repo); return; }
        failed(a, function () { resolve(how, extra); }, repo, { act: 'resolve' });
      }
      K.cmd = function (g, t) {
        var i = t && t.getAttribute('data-i') != null ? +t.getAttribute('data-i') : -1, v = t ? t.getAttribute('data-v') : '';
        if (g === 'k-mode') {
          // Edit starts from the choices made so far; only what the person typed is kept over them (F196).
          K.mode = v; body.__h = null; body.innerHTML = ''; keep(); drawHead(); drawBody();
        }
        else if (g === 'k-pick') { K.choices[i] = v; keep(); drawHead(); drawBody(); var nx = body.querySelector('.gt-cf:not(.gt-cf--done)'); if (nx && nx.scrollIntoView) nx.scrollIntoView({ block: 'nearest' }); }
        else if (g === 'k-again') { delete K.choices[i]; keep(); drawHead(); drawBody(); }
        else if (g === 'k-base') { K.base[i] = !K.base[i]; keep(); drawBody(); }
        else if (g === 'k-whole') resolve(v);
        else if (g === 'k-keep') resolve(v);
        else if (g === 'k-reload') load();
        else if (g === 'k-undo') {
          clearFails(repo);
          st.act(repo, 'unresolve', { file: file }).then(function (a) {
            if (K.dead) return;
            if (a && a.ok) { said(a); readConflicts(repo).then(function () { if (!K.dead) { U.sel = { kind: 'conflict', file: file }; load(); update(); } }); }
            else failed(a, null, repo, { act: 'unresolve' });
          });
        }
        else if (g === 'k-done') {
          if (K.mode === 'edit') { var ta = body.querySelector('textarea'); resolve('text', { text: ta ? ta.value : K.text }); return; }
          var cs = conflictsOf();
          resolve('parts', { choices: cs.map(function (p, j) { return K.choices[j]; }) });
        } else if (g === 'k-prev' || g === 'k-next') {
          var all = Array.prototype.slice.call(body.querySelectorAll('.gt-cf'));
          if (!all.length) return;
          var y = body.scrollTop, idx = -1;
          all.forEach(function (x, j) { if (x.offsetTop <= y + 8) idx = j; });
          var to = g === 'k-next' ? Math.min(all.length - 1, idx + 1) : Math.max(0, idx - 1);
          body.scrollTop = Math.max(0, all[to].offsetTop - 8);
        }
      };
      // Drawn again when it was resolved, or put back, elsewhere.
      K.update = function () { if (!K.dead && resolvedNow() !== isResolved) load(); };
      K.destroy = function () { keep(); K.dead = true; host.innerHTML = ''; host.__h = null; };
      load();
      return K;
    }
    function nextConflict(done, repo) {
      repo = repo == null ? U.repo : repo;
      readConflicts(repo).then(function () {
        if (repo !== U.repo) return;
        var cf = U.conflicts[repo], left = cf && cf.ok ? (cf.files || []).map(function (f) { return f.file; }).filter(function (f) { return f !== done; }) : [];
        if (left.length) { U.sel = { kind: 'conflict', file: left[0] }; if (!wide()) U.screen = 'conflict'; }
        else { U.sel = null; if (!wide()) U.screen = null; }
        draw();
      });
    }
    async function readConflicts(repo, force) {
      var e = entry(repo), pj = st.state.project;
      if (st.collab()) return;
      if (!force && !e.doing && !((e.counts || {}).conflicted)) { if (U.conflicts[repo]) { delete U.conflicts[repo]; } return; }
      var a = await st.conflicts(repo);
      if (pj !== st.state.project) return;
      if (a && a.ok) {
        if (sameJson(U.conflicts[repo], a)) return;
        U.conflicts[repo] = a;
        if (a.sides) U.csides[repo] = a.sides;
        update();
      }
    }

    // ── A screen over the list on the phone and in a narrow panel, with Back ──
    function buildScreen() {
      var s = U.screen;
      var wrap = made('div', 'gt-screen');
      root.appendChild(wrap);
      parts.screen = wrap;
      // The bands over the page too (G10): a failure, an act running with its Cancel, what is under way.
      parts.band = made('div', 'gt-bands');
      var withBands = function () { wrap.insertBefore(parts.band, wrap.children[1] || null); };
      if (s === 'diff') { diffPane = DiffPane(wrap, { narrow: true }); withBands(); return; }
      if (s === 'conflict') { conflictPane = ConflictPane(wrap, U.repo, U.sel && U.sel.file, { narrow: true }); withBands(); return; }
      if (s === 'cdiff' || s === 'tdiff') { diffPane = DiffPane(wrap, { narrow: true }); withBands(); return; }
      if (s === 'tool') { tool = ToolView(wrap, { narrow: true }); withBands(); loadRefs(); return; }
      if (s === 'commit' || s === 'stash') {
        var hd = made('div', 'gt-top');
        wrap.appendChild(hd);
        parts.shead = hd;
        var lst = made('div', 'gt-left');
        var inner = made('div', 'gt-list');
        lst.appendChild(inner);
        wrap.appendChild(lst);
        withBands();
        detail = Detail(inner, { narrow: true });
      }
    }
    function updateScreen() {
      var s = U.screen;
      drawBands(parts.band);
      // Mark resolved went on to the next file: the screen is that file's (the layout is the same, the pane is not).
      if (s === 'conflict' && U.sel && U.sel.kind === 'conflict' && (!conflictPane || conflictPane.file !== U.sel.file || conflictPane.repo !== U.repo)) { build(U.layout); updateScreen(); return; }
      if (s === 'conflict' && conflictPane) conflictPane.update();
      if (s === 'diff' && diffPane && U.sel) diffPane.open(U.repo, U.sel);
      else if (s === 'tool' && tool) tool.update();
      else if (s === 'tdiff' && diffPane && U.tool && U.tool.dsel) diffPane.open(U.repo, U.tool.dsel);
      else if (s === 'cdiff' && diffPane && U.dfile && U.gsel) diffPane.open(U.repo, { file: U.dfile.file, from: U.dfile.from, status: U.dfile.status, of: U.cdiffOf || (U.gsel.kind === 'stash' ? 'stash:' + U.gsel.hash : 'commit:' + U.gsel.hash) });
      else if ((s === 'commit' || s === 'stash') && detail) {
        var g = U.gsel || {};
        put(parts.shead, ib('arrow-left', 'Back', { gt: 'back', cls: 'gt-back' }) + '<span class="gt-top__t"><b>' + (s === 'stash' ? 'Stash' : mono(String(g.hash || '').slice(0, 7))) + '</b></span>'
          + (s === 'stash' ? '' : ib('copy', 'Copy the hash', { gt: 'c-copy' }) + (st.collab() ? '' : ib('more', 'What to do with it', { gt: 'c-more', popup: 'menu' }))));
        detail.show();
      }
    }
    function back() {
      if (!wide() && U.screen) {
        if (U.screen === 'tdiff') U.screen = 'tool';
        else if (U.screen === 'tool') { U.tool = null; U.toolBack = false; U.screen = null; }
        else if (U.screen === 'commit' && U.toolBack && U.tool) { U.gsel = null; U.toolBack = false; U.screen = 'tool'; }
        else if (U.screen === 'cdiff') U.screen = U.gsel && U.gsel.kind === 'stash' ? 'stash' : 'commit';
        else { if (U.screen === 'commit' || U.screen === 'stash') U.gsel = null; if (U.screen === 'diff' || U.screen === 'conflict') U.sel = null; U.screen = null; }
        draw();
        return true;
      }
      if (wide() && U.tool) { closeTool(); return true; }
      if (wide() && U.full) { U.full = false; draw(); return true; }
      return false;
    }

    // ── Drawing what changed ──
    function update() {
      var key = U.layout;
      if (key === 'none' || key === 'nar' || key === 'err' || key === 'loading' || !list() || !list().repos.length) return;
      var was = U.repo;
      pickRepo();
      if (U.repo !== was) { draw(); return; }      // the chosen one is gone from the list
      if (!wide() && U.screen) { updateScreen(); return; }
      put(parts.bar, barHtml());
      if (parts.views) put(parts.views, viewsHtml());
      put(parts.note, noteHtml());
      drawBands(parts.band);
      if (wide() && U.tool) { if (tool) tool.update(); return; }
      if (U.view === 'graph') {
        if (graph) graph.update();
        if (detail) detail.show();
        return;
      }
      checkSel();
      autoSelect();
      if (parts.repos) {
        var l = list();
        var keep = {};
        l.repos.forEach(function (r) {
          keep[r.repo] = 1;
          if (!blocks[r.repo]) blocks[r.repo] = RepoBlock(r.repo, true);
        });
        Object.keys(blocks).forEach(function (k) { if (!keep[k]) { blocks[k].destroy(); blocks[k].el.remove(); delete blocks[k]; } });
        // In the order of the list.
        var prev = null;
        l.repos.forEach(function (r) {
          var b = blocks[r.repo];
          var want = prev ? prev.nextSibling : parts.repos.firstChild;
          if (want !== b.el) parts.repos.insertBefore(b.el, want);
          prev = b.el;
          b.update();
        });
      } else if (blocks[U.repo]) blocks[U.repo].update();
      updateRight();
      refocus();
    }
    // After a file's menu, its question or a stage from it, focus is on that file's row again (it may have moved lists).
    function refocus() {
      var a = document.activeElement;
      if (!U.refocus || (a && a !== document.body && document.contains(a))) return;
      var r = rowFor(U.refocus);
      if (r) { try { r.focus({ preventScroll: true }); } catch (e) { r.focus(); } }
    }

    // ── Doing things ──
    function said(a, more) {
      if (!a) return;
      if (a.op && a.op.id) return;          // the op event says it (once)
      var w = a.op && a.op.said || a.said;
      if (w) toast(more ? w + '. ' + more : w);
    }
    /** Each failure's way on, by its code: acting on the failure's own repository (x.repo), never the one chosen now. */
    var HELP = {
      'non-fast-forward': function (x) { return [['Pull', function () { go('pull', {}, x.repo); }], ['Force push…', function () { go('push', { force: true }, x.repo); }, 'ghost danger']]; },
      'no-upstream': function (x) {
        var b = branchOf(entry(x.repo)), rem = remoteOf(x.repo);
        return b && rem ? [['Push and track ' + rem + '/' + b, function () { go('push', { setUpstream: true }, x.repo); }]] : [];
      },
      // The branch follows a remote branch of another name: push to it by name, and track it.
      'other-name': function (x) {
        var a = x.a || {}, rem = a.remote || remoteOf(x.repo) || 'origin', br = a.branch || branchOf(entry(x.repo));
        return br ? [['Push to ' + rem + '/' + br + ' and track it', function () { go('push', { remote: rem, branch: br, setUpstream: true }, x.repo); }]] : [];
      },
      diverged: function (x) { return [['Merge or rebase…', function () { pullAsk(x.repo); }]]; },
      network: function (x) { return x.redo ? [['Try again', x.redo]] : []; },
      auth: function (x) { return x.redo ? [['Try again', x.redo]] : []; },
      timeout: function (x) { return x.redo ? [['Try again', x.redo]] : []; },
      offline: function (x) { return x.redo ? [['Try again', x.redo]] : []; },
      locked: function (x) { return x.redo ? [['Try again', x.redo]] : []; },
      busy: function (x) { return x.redo ? [['Try again', x.redo]] : []; },
      git: function (x) { return x.redo ? [['Try again', x.redo]] : []; },
      'in-progress': function () { return []; },
      // Continue after a resolution that changes nothing: this step can only be skipped, or everything aborted.
      empty: function (x) { var d = entry(x.repo).doing; return d ? (d.canSkip ? [['Skip this commit…', function () { doAct('skip', {}, { repo: x.repo }); }]] : []).concat([['Abort…', function () { doAct('abort', {}, { repo: x.repo }); }, 'ghost danger']]) : []; },
      // Uncommitted changes in the way of a merge, a rebase, a pull: put them away, then the same act again.
      dirty: function (x) {
        return x.redo ? [['Stash them, then try again', function () {
          doAct('stash-save', { message: 'Before trying again', untracked: true }, { repo: x.repo }).then(function (a) {
            if (!a || !a.ok) return;
            Promise.resolve(x.redo()).then(function (r) { if (r && (r.ok || r.code === 'conflict')) toast('Your changes wait in the stash: Stashes… brings them back'); });
          });
        }]] : [];
      },
    };
    var failSeq = 0;
    // Failures that say how things stand: they go when a list shows the state moved on (a merge resolved, aborted, done).
    var STATE_CODES = { markers: 1, unresolved: 1, empty: 1, 'in-progress': 1, 'nothing-in-progress': 1, 'no-upstream': 1, 'no-remote': 1 };
    /** A failure, said under the bands. o: { act }; repo: its repository (the chosen one when not given); redo: Try again. */
    function failed(a, redo, repo, o) {
      if (!a || a.quiet || a.code === 'cancelled') return;
      repo = repo == null ? U.repo : repo;
      if (a.code === 'conflict') { openConflicts(repo); return; }
      var x = { id: ++failSeq, repo: repo, project: st.state.project, act: (o && o.act) || a.act || '', error: a.error || 'Git could not do it', code: a.code, detail: a.detail || '', redo: redo || null, a: a, words: false };
      // A pull or a push with nowhere to go: there is no remote (F155), and nothing to offer.
      if (x.code === 'no-upstream' && remoteOf(repo) === '') { x.error = 'This repository has no remote'; x.code = 'no-remote'; }
      x.help = HELP[x.code] ? HELP[x.code](x) : [];
      // One band for one thing: the same words for the same repository are said once, the newest; three at most.
      U.fails = U.fails.filter(function (f) { return !(f.repo === repo && f.error === x.error); }).concat([x]).slice(-3);
      update();
    }
    /** A later act of the repository starts, or one works: its failures go. */
    function clearFails(repo, only) {
      var n = U.fails.length;
      U.fails = U.fails.filter(function (f) { return f.repo !== repo || (only && !only[f.code]); });
      return n !== U.fails.length;
    }
    /**
     * An act's answer, for this client: an operation still running is this client's (its failure is said here, with
     * Try again); onEnd(ok) runs once it ends. An answer that came after its operation's own event is ended here.
     */
    function own(a, repo, redo, onEnd) {
      var op = a && a.op;
      if (!op || !op.id) { if (onEnd) onEnd(!!(a && a.ok)); return; }
      var now = st.ops().filter(function (x) { return x.id === op.id; })[0] || op;
      if (now.state === 'running') { U.mine[op.id] = { repo: repo, redo: redo }; if (onEnd) U.onEnd[op.id] = onEnd; return; }
      if (onEnd) onEnd(now.state === 'done');
      var words = opWords(now, repo);
      // It ended before this answer came (its event first): its failure is still this client's to say, with its way on.
      if (now.state === 'failed' && now.error) { U.said[op.id] = 1; if (now.error.code === 'conflict') openConflicts(repo); else failed(now.error, redo, repo, { act: now.act }); return; }
      if (!U.said[op.id]) { U.said[op.id] = 1; if (now.state === 'done' && now.said) toast(words); }
    }
    /** An operation's words, with what this client asked to say after them (o.more of doAct), once. */
    function opWords(op, repo) {
      var k = (op.act || '') + ':' + (op.repo != null ? op.repo : repo), m = U.more[k];
      if (m) delete U.more[k];
      return m && op.said ? op.said + '. ' + m : op.said;
    }
    function openConflicts(repo) {
      repo = repo == null ? U.repo : repo;
      if (repo !== U.repo) selectRepo(repo);
      U.view = 'changes'; U.tool = null;
      // Read now, even before the list says a conflict is there (it is asked again just after).
      readConflicts(repo, true).then(function () {
        if (repo !== U.repo) return;
        var inf = infoOf();
        var c = inf && (inf.files || []).filter(function (f) { return f.status === 'conflicted'; })[0];
        var cf = U.conflicts[U.repo];
        var file = cf && cf.ok && cf.files && cf.files[0] ? cf.files[0].file : c ? c.file : null;
        if (file) { U.sel = { kind: 'conflict', file: file }; if (!wide()) U.screen = 'conflict'; }
        draw();
      });
      draw();
    }
    async function doAct(name, args, o) {
      // The repository is bound once, in the options Try again keeps: a retry acts where the failure was (F186).
      o = Object.assign({}, o || {});
      if (o.repo == null) o.repo = U.repo;
      var repo = o.repo, pj = st.state.project;
      var key = o.busy || name + ':' + repo;
      if (U.busy[key]) return null;
      U.busy[key] = true;
      clearFails(repo);
      update();
      var a;
      // Its op's event may come before its answer: the words to add wait for whichever says it first (opWords).
      if (o.more) U.more[name + ':' + repo] = o.more;
      try { a = await st.act(repo, name, args || {}, { choice: o.choice }); } finally { delete U.busy[key]; }
      if (o.more && !(a && a.ok && a.op && a.op.id)) delete U.more[name + ':' + repo];
      // An answer for a project left meanwhile is not said in this one.
      if (pj !== st.state.project) return a;
      var redo = function () { return doAct(name, args, o); };
      if (a && a.ok) { said(a, o.more); own(a, repo, redo, o.onEnd); }
      else if (!o.quiet) failed(a, redo, repo, { act: name });
      update();
      return a;
    }
    // The design system's question and form (CrundiDS.ask, CrundiDS.form; 4.2), or the page's own when it gives them.
    function askNow(p, o) {
      var fn = typeof ctx.ask === 'function' ? ctx.ask : DS() && DS().ask;
      if (fn) return fn(p, o || {});
      return Promise.resolve(window.confirm([p.title, p.body].filter(Boolean).join('\n\n')));
    }
    async function askOnce(p) { return (await askNow(p, {})) === true; }
    function form(o) {
      var fn = typeof ctx.form === 'function' ? ctx.form : DS() && DS().form;
      return fn ? fn(o) : Promise.resolve(null);
    }
    var NAME_CHECK = function (v) { return /\s|~|\^|:|\?|\*|\[|\\|^-|\.\.|\.lock$|\/$/.test(String(v).trim()) ? 'That name will not work: spaces and ~ ^ : ? * [ \\ are not allowed' : ''; };

    async function checkout(ref, o) {
      o = o || {};
      var args = o.hash ? { hash: ref } : { ref: ref };
      if (o.changes) args.changes = o.changes;
      var repo = o.repo != null ? o.repo : U.repo;
      var a = await doAct('checkout', args, { quiet: true, repo: repo, busy: 'checkout:' + repo });
      if (!a) return;
      if (a.ok) { if (popEl) { var p = popEl; if (!p.hidden && DS()) { if (p.classList.contains('ds-pop--sheet')) DS().closeSheet(); else DS().closePop(); } } return; }
      clearFails(repo, { dirty: 1 });
      if (a.code === 'dirty') {
        var files = (a.files || []).map(function (f) { return typeof f === 'string' ? { file: f, status: 'modified' } : f; });
        var ans = await askNow({ title: 'Check out ' + (o.label || ref) + '?', body: a.error || 'Your changes are in the way', files: files, confirm: 'Stash and check out', danger: false },
          { alt: { label: 'Discard them…', danger: true, run: function () { return true; } }, onOk: function () { return true; } });
        if (ans === true) checkout(ref, Object.assign({}, o, { repo: repo, changes: 'stash' }));
        else if (ans === 'alt') checkout(ref, Object.assign({}, o, { repo: repo, changes: 'discard' }));
        return;
      }
      failed(a, function () { checkout(ref, Object.assign({}, o, { repo: repo })); }, repo, { act: 'checkout' });
    }

    async function pullAsk(repo) {
      repo = repo == null ? U.repo : repo;
      var e = entry(repo);
      var v = await form({ title: 'Pull ' + (e.upstream && e.upstream.name || ''), okLabel: 'Pull',
        fields: [{ name: 'how', kind: 'radio', value: 'merge', label: (branchOf(e) || 'This branch') + ' and ' + (e.upstream && e.upstream.name || 'its remote') + ' both have new commits.', options: [['merge', 'Merge', 'Joins their ' + plural(e.behind || 1, 'new commit') + ' to yours with a merge commit'], ['rebase', 'Rebase', 'Writes your ' + plural(e.ahead || 1, 'commit') + ' again on top of theirs']] }] });
      if (v && v.how) doAct('pull', { how: v.how }, { repo: repo, busy: 'pull:' + repo });
    }

    async function newBranch(at, label) {
      var repo = U.repo;
      var v = await form({ title: 'New branch at ' + (label || String(at || '').slice(0, 7)), okLabel: 'Create', required: 'name',
        fields: [{ name: 'name', label: 'Name', kind: 'text', placeholder: 'feature/…', check: NAME_CHECK }, { name: 'checkout', label: 'Check it out', kind: 'check', value: true }] });
      if (!v) return;
      var a = await doAct('branch-create', { name: v.name.trim(), at: at || undefined, checkout: !!v.checkout }, { repo: repo });
      if (a && a.ok && !(a.op && a.op.id) && !(a.op && a.op.said)) toast('Made ' + v.name.trim());
    }

    async function stashBranch(hash) {
      var repo = U.repo;
      var v = await form({ title: 'New branch from this stash', okLabel: 'Create', required: 'name', fields: [{ name: 'name', label: 'Name', kind: 'text', placeholder: 'feature/…', check: NAME_CHECK }] });
      if (v) { var a = await doAct('stash-branch', { hash: hash, name: v.name.trim() }, { repo: repo }); if (a && a.ok && repo === U.repo) { U.gsel = null; U.screen = null; setView('changes'); } }
    }

    // ── Step B's acts (6.3): each through /api/git/do; what rewrites or discards is asked by the server in its own words ──
    function remoteOf(repo) {
      repo = repo == null ? U.repo : repo;
      var e = entry(repo) || {}, up = e.upstream && e.upstream.name;
      if (up) return up.split('/')[0];
      var r = U.refs[repo];
      if (!r) return null;
      var names = (r.remotes || []).map(function (x) { return x.name; });
      return names.indexOf('origin') >= 0 ? 'origin' : names[0] || '';
    }
    function loadRefs(repo) {
      repo = repo == null ? U.repo : repo;
      // A collaborator has no branch list (403 always): never asked.
      if (!st.caps().graph || st.collab()) return Promise.resolve(null);
      var pj = st.state.project;
      return st.refs(repo).then(function (a) { if (pj !== st.state.project) return null; if (a && a.ok) U.refs[repo] = a; return a; });
    }
    /** A list in a question's or a form's words, in the design system's rows (ds-lose): commits or files. */
    function loseList(rows, more, kind) {
      if (!rows || !rows.length) return '';
      var L = { modified: 'M', added: 'A', deleted: 'D', untracked: 'U', renamed: 'R' };
      var h = rows.slice(0, 8).map(function (r) {
        if (kind === 'commit') return '<div class="ds-lose__r" role="listitem"><span class="ds-lose__c ds-mono">' + esc(r.short || String(r.hash || '').slice(0, 7)) + '</span><span class="ds-lose__n" title="' + esc(r.subject || '') + '">' + esc(r.subject || '') + '</span>' + (r.date ? '<span class="ds-lose__k">' + esc(ago(r.date)) + '</span>' : '') + '</div>';
        var f = typeof r === 'string' ? { file: r } : r, s = L[f.status] || '';
        // A file still in conflict has its '!' in --warn, so its name lines up with the others' (F117).
        if (f.status === 'conflicted' || f.conflict) return '<div class="ds-lose__r" role="listitem"><span class="ds-lose__s ds-lose__s--x ds-mono">!</span><span class="ds-lose__n ds-mono" title="' + esc(f.file) + '">' + esc(f.file) + '</span></div>';
        return '<div class="ds-lose__r" role="listitem">' + (s ? '<span class="ds-lose__s ds-lose__s--' + s.toLowerCase() + ' ds-mono">' + s + '</span>' : '') + '<span class="ds-lose__n ds-mono" title="' + esc(f.file) + '">' + esc(f.file) + '</span>' + (f.add ? '<span class="ds-lose__add ds-mono">+' + f.add + '</span>' : '') + (f.del ? '<span class="ds-lose__del ds-mono">−' + f.del + '</span>' : '') + '</div>';
      }).join('');
      var left = rows.length - Math.min(8, rows.length) + (Number(more) || 0);
      return '<div class="ds-lose" role="list">' + h + (left > 0 ? '<div class="ds-lose__m">and ' + left + ' more</div>' : '') + '</div>';
    }
    function box(html) { var d = document.createElement('div'); d.innerHTML = html; return d; }

    // Merge (6.3): what comes in and what will conflict, from the server; a message; always a merge commit; squash.
    // `into`: another branch than the one you are on (it is checked out first); the form can change it.
    async function mergeFlow(ref, label, at, into) {
      // The repository is taken once: one changed while the preview loads does not get this merge (F41), and its Try
      // again asks the same one (F186).
      var repo = at != null ? at : U.repo, pj = st.state.project, name = label || ref, here = branchOf(entry(repo)) || 'HEAD', b = into || here;
      // Which branch it goes into is always said: another one checked out meanwhile does not take the merge.
      var argsFor = function (t) { return t && t !== 'HEAD' ? { ref: ref, into: t } : { ref: ref }; };
      if (!U.refs[repo]) await loadRefs(repo);
      var p = await st.preview(repo, 'merge', argsFor(b));
      if (pj !== st.state.project) return;
      if (!p || !p.ok) { failed(p, function () { mergeFlow(ref, label, repo, into); }, repo, { act: 'merge' }); return; }
      var targets = mergeTargets(repo, ref);
      var nothing = function (q) { return !((q.preview || {}).commits || []).length; };
      if (nothing(p) && targets.length < 2) { var pv0 = p.preview || {}; toast(pv0.body || pv0.title || b + ' already has everything in ' + name); return; }
      var introOf = function (pv) {
        var cf = pv.conflicts || [];
        return (pv.body ? '<p class="ds-dlg__p">' + esc(pv.body) + '</p>' : '') + loseList(pv.commits, pv.moreCommits, 'commit')
          // The server's note heads the files it names ("2 files will conflict"); without files it stands alone.
          + (cf.length ? '<p class="ds-dlg__p">' + esc(pv.note || (cf.length === 1 ? 'This file will conflict' : 'These files will conflict')) + '</p>' + loseList(cf, 0, 'file') : pv.note ? '<p class="ds-dlg__p">' + esc(pv.note) + '</p>' : '');
      };
      var intro = box(introOf(p.preview || {}));
      intro.className = 'gt-mintro';
      // git's own message, as git would write it: sent only when changed, so git writes its own (and knows the source).
      var remoteRef = U.refs[repo] && (U.refs[repo].remotes || []).some(function (m) { return (m.branches || []).some(function (x) { return x.name === ref; }); });
      var plain = /^[0-9a-f]{7,40}$/i.test(String(ref)) ? "Merge commit '" + ref + "'" : 'Merge ' + (remoteRef ? 'remote-tracking ' : '') + "branch '" + ref + "'";
      var gitsOwn = function (t) { return plain + (t === 'main' || t === 'master' || t === 'HEAD' ? '' : ' into ' + t); };
      var turn = 0;
      var v = await form({ title: (p.preview || {}).title || 'Merge ' + name + ' into ' + b, intro: intro, okLabel: (p.preview || {}).confirm || 'Merge', okIcon: 'git-merge', wide: true, held: nothing(p),
        fields: [
          targets.length > 1 ? { name: 'into', label: 'Into', kind: 'select', value: b, options: targets.map(function (t) { return [t, t]; }) } : null,
          { name: 'message', label: 'Message', kind: 'area', rows: 3, value: gitsOwn(b), desc: 'Used when a merge commit is made' },
          { name: 'noFf', label: 'Always make a merge commit', kind: 'check', value: false, desc: 'Even when the branch could simply move up to ' + name },
          { name: 'squash', label: 'Squash into one change', kind: 'check', value: false, desc: 'The changes wait staged for one commit of your own' },
        ].filter(Boolean),
        // Another branch chosen: what comes in and what conflicts are read again for it.
        onChange: async function (field, t, f) {
          if (field !== 'into') return;
          var mine = ++turn, was = b;
          b = t;
          if ((f.values().message || '').trim() === gitsOwn(was)) f.set('message', gitsOwn(t));
          f.title('Merge ' + name + ' into ' + t);
          f.hold(true);
          intro.innerHTML = '<p class="ds-dlg__p">Reading…</p>';
          var q = await st.preview(repo, 'merge', argsFor(t));
          if (mine !== turn) return;
          var fine = q && q.ok;
          intro.innerHTML = fine ? introOf(q.preview || {}) : '<p class="ds-dlg__p">' + esc((q && q.error) || 'That could not be read') + '</p>';
          f.hold(!fine || nothing(q));
        } });
      if (!v) return;
      var to = v.into || b, msg = (v.message || '').trim();
      if (pj !== st.state.project) return;
      doAct('merge', Object.assign(argsFor(to), { message: msg === gitsOwn(to) ? '' : msg, noFf: !!v.noFf && !v.squash, squash: !!v.squash }), { repo: repo, busy: 'merge:' + repo });
    }
    /** The branches `ref` can be merged into: the one you are on first, then the others no other folder has checked out. */
    function mergeTargets(repo, ref) {
      var here = branchOf(entry(repo)) || 'HEAD', r = U.refs[repo], out = here === ref ? [] : [here];
      ((r && r.branches) || []).forEach(function (x) {
        if (x.name !== here && x.name !== ref && !(x.worktree && !x.worktree.current)) out.push(x.name);
      });
      return out;
    }

    /** A merge commit's side, asked: which parent's line is kept (git's mainline, 1 or 2). */
    function sideOf(c, verb) {
      var ps = c.parents || [];
      return form({ title: verb + ' ' + (c.short || String(c.hash).slice(0, 7)) + '?', okLabel: verb, okIcon: verb === 'Revert' ? 'undo' : 'git-cherry-pick',
        fields: [{ name: 'parent', kind: 'radio', value: '1', label: 'A merge commit has two sides. ' + (verb === 'Revert' ? 'Keep:' : 'Copy its changes against:'),
          options: ps.slice(0, 2).map(function (p, i) {
            var h = String(p).slice(0, 7), first = i === 0;
            return [String(i + 1), first ? 'The branch it was merged into' : 'The branch that was merged',
              (first ? 'First parent ' : 'Second parent ') + h + ': ' + (verb === 'Revert' ? (first ? 'what the merge brought in is taken out' : 'what the other side lacked is taken out') : (first ? 'copies what the merge brought in' : 'copies what the other side lacked'))];
          }) }] }).then(function (v) { return v ? +v.parent : null; });
    }
    function rowOf(hash) {
      var r = null;
      if (graph) for (var i = 0; graph.row(i); i++) if (graph.row(i).hash === hash) { r = graph.row(i); break; }
      return r;
    }
    // `on`: the branch they were asked on. Another one checked out meanwhile: the server asks again, saying so.
    async function cherryPickFlow(hashes) {
      hashes = (hashes || []).slice();
      // Oldest first, as they were made: the graph lists them newest first.
      if (graph && hashes.length > 1) hashes.sort(function (a, b) { return graph.indexOf(b) - graph.indexOf(a); });
      var repo = U.repo, args = { hashes: hashes, on: branchOf(entry(repo)) || '' };
      var one = hashes.length === 1 ? rowOf(hashes[0]) : null;
      if (one && (one.parents || []).length > 1) { var side = await sideOf(one, 'Cherry-pick'); if (!side) return; args.parent = side; }
      var a = await doAct('cherry-pick', args, { repo: repo, busy: 'cherry-pick:' + repo });
      if (a && (a.ok || a.code === 'conflict')) { U.picks = []; if (graph) graph.update(); }
    }
    async function revertFlow(c) {
      var repo = U.repo, args = { hash: c.hash, on: branchOf(entry(repo)) || '' };
      if ((c.parents || []).length > 1) { var side = await sideOf(c, 'Revert'); if (!side) return; args.parent = side; }
      doAct('revert', args, { repo: repo, busy: 'revert:' + repo });
    }
    // Reset (6.3): the three modes as option tiles over what the chosen one loses, in one question.
    function resetFlow(c) {
      var b = branchOf() || 'HEAD', at = c.short || String(c.hash).slice(0, 7);
      return doAct('reset', { hash: c.hash, mode: 'mixed' }, { busy: 'reset:' + U.repo, choice: function (change) {
        return DS().options({ label: 'What happens to the changes', value: 'mixed',
          options: [['soft', 'Keep the changes staged', 'Soft: only ' + b + ' moves'], ['mixed', 'Keep the changes, not staged', 'Mixed: ' + b + ' moves and nothing is staged'], ['hard', 'Throw the changes away', 'Hard: every file is as it was in ' + at]],
          onPick: function (v) { change({ mode: v }); } });
      } });
    }
    /** Delete a branch or a tag; `rem` is the remote that has it too: the question then offers "On origin too", or, where it has another name there (`other`), "dev on origin too". */
    function deleteFlow(act, name, rem, other) {
      return doAct(act, { name: name }, rem ? { choice: function (change) {
        var l = document.createElement('label');
        l.className = 'ds-check';
        l.innerHTML = '<input class="ds-check__input" type="checkbox" name="remote"><span class="ds-check__box">' + ic('check') + '</span><span class="ds-check__t">' + esc((other && other !== name ? other + ' on ' : 'On ') + rem + ' too') + '</span>';
        l.querySelector('input').addEventListener('change', function (e) { change({ remote: e.target.checked || undefined }); });
        return l;
      } } : {});
    }
    async function newTag(at, label) {
      var repo = U.repo, pj = st.state.project;
      if (!U.refs[repo]) await loadRefs(repo);
      if (pj !== st.state.project) return;
      var rem = remoteOf(repo);
      var v = await form({ title: 'New tag at ' + (label || String(at || 'HEAD').slice(0, 7)), okLabel: 'Create', okIcon: 'tag', required: 'name',
        fields: [{ name: 'name', label: 'Name', kind: 'text', placeholder: 'v1.0.0', mono: true, check: NAME_CHECK },
          { name: 'message', label: 'Message, if it should have one', kind: 'area', rows: 3, desc: 'With a message it is an annotated tag' },
          rem ? { name: 'push', label: 'Push it to ' + rem, kind: 'check', value: false } : null].filter(Boolean) });
      if (!v) return;
      if (pj !== st.state.project) return;
      doAct('tag-create', { name: v.name.trim(), at: at || undefined, message: (v.message || '').trim(), push: !!v.push }, { repo: repo, busy: 'tag-create:' + repo });
    }
    async function renameBranch(name) {
      var repo = U.repo;
      var v = await form({ title: 'Rename ' + name, okLabel: 'Rename', okIcon: 'pencil', required: 'to',
        fields: [{ name: 'to', label: 'New name', kind: 'text', value: name, mono: true, check: function (x) { return String(x).trim() === name ? 'That is its name now' : NAME_CHECK(x); } }] });
      if (v) doAct('branch-rename', { name: name, to: v.to.trim() }, { repo: repo });
    }
    async function upstreamFlow(name, cur) {
      var repo = U.repo, pj = st.state.project;
      var r = await loadRefs(repo);
      if (pj !== st.state.project) return;
      if (!r || !r.ok) { failed(r, null, repo); return; }
      var opts = [];
      (r.remotes || []).forEach(function (x) { (x.branches || []).forEach(function (b) { opts.push([b.name, b.name]); }); });
      if (!opts.length) { failed({ error: 'This repository has no remote', code: 'no-remote' }, null, repo); return; }
      opts.push(['', 'None', 'It follows no remote branch']);
      // Not on the remote yet: None, never the list's first (another branch's). One it follows that is gone there stays, and says so.
      var has = function (n) { return opts.some(function (x) { return x[0] === n; }); }, guess = r.remotes[0] ? r.remotes[0].name + '/' + name : '';
      if (cur && !has(cur)) opts.unshift([cur, cur + ', no longer there']);
      var v = await form({ title: 'Upstream of ' + name, okLabel: 'Save', okIcon: 'cloud',
        fields: [{ name: 'upstream', label: 'It follows', kind: 'select', value: cur || (has(guess) ? guess : ''), options: opts, desc: 'Pull takes from it and Push sends to it; ahead and behind count against it' }] });
      if (v && pj === st.state.project && (v.upstream || '') !== (cur || '')) doAct('upstream', { name: name, upstream: v.upstream || null }, { repo: repo });
    }
    // Push to… (the push choices): the remote when there are several, which branch, tracking it there, the tags, force.
    async function pushTo() {
      var repo = U.repo, pj = st.state.project;
      var r = await loadRefs(repo);
      if (pj !== st.state.project) return;
      if (!r || !r.ok) { failed(r, null, repo); return; }
      var cur = branchOf(entry(repo)), rem = remoteOf(repo) || 'origin';
      var opts = (r.branches || []).map(function (b) { return [b.name, b.name, b.upstream ? 'Follows ' + b.upstream : 'Not pushed yet']; });
      if (!opts.length) { failed({ error: 'No branch to push' }, null, repo); return; }
      var curB = (r.branches || []).filter(function (b) { return b.name === cur; })[0];
      var rems = (r.remotes || []).map(function (m) { return m.name; }), many = rems.length > 1;
      var v = await form({ title: many ? 'Push to…' : 'Push to ' + rem, okLabel: 'Push', okIcon: 'arrow-up',
        fields: (many ? [{ name: 'remote', label: 'Remote', kind: 'select', value: rem, options: rems.map(function (n) { return [n, n]; }) }] : []).concat([{ name: 'branch', label: 'Branch', kind: 'select', value: cur || opts[0][0], options: opts },
          { name: 'setUpstream', label: 'Track it there', kind: 'check', value: !!curB && !curB.upstream, desc: 'Pull and Push then go there by themselves' },
          { name: 'tags', label: 'With the tags', kind: 'check', value: false },
          { name: 'force', label: 'Force', kind: 'check', value: false, desc: 'Their commits that you do not have are lost: you are asked first' }]) });
      if (!v) return;
      if (pj !== st.state.project) return;
      doAct('push', { remote: v.remote || undefined, branch: v.branch, setUpstream: !!v.setUpstream, tags: !!v.tags, force: !!v.force }, { repo: repo, busy: 'push:' + repo });
    }
    // Tags…: every tag, each with the tag menu; and a new one at HEAD.
    async function tagsMenu() {
      var r = await loadRefs();
      if (!r || !r.ok) { failed(r); return; }
      var trig = root.querySelector('.gt-more') || root;
      var head = entry().head || {};
      var items = (r.tags || []).map(function (t) {
        return { i: 'tag', t: t.name, v: onPhone() ? '' : t.short, d: t.message || '', run: function () { openRows(trig, MENUS.tag(t, V), { title: '<span class="shl-title__cut">' + esc(t.name) + '</span>', w: 300, align: 'end' }); } };
      });
      if (!items.length) items.push({ html: '<div class="gt-pop__c">No tags yet</div>' });
      items.push('-', { i: 'plus', t: 'New tag at ' + (head.short || 'HEAD') + '…', off: !can('graph') || head.unborn, why: head.unborn ? 'No commits yet' : why('graph'), run: function () { newTag(head.hash, head.short); } });
      openRows(trig, items, { w: 320, align: 'end', title: onPhone() ? 'Tags' : '' });
    }
    function togglePick(hash) {
      if (!hash) return;
      var i = U.picks.indexOf(hash);
      if (i >= 0) U.picks.splice(i, 1); else U.picks.push(hash);
      if (graph) graph.update();
    }

    async function remotesDialog() {
      var repo = U.repo;
      var r = await st.refs(repo);
      if (!r || !r.ok) { failed(r, null, repo); return; }
      var box = document.createElement('div');
      var rows = (r.remotes || []).map(function (x) {
        var when = x.fetchedAt ? ago(x.fetchedAt) : '';
        return '<div class="ds-card__row"><span class="ds-card__ric">' + ic('server') + '</span><span class="ds-card__rb"><span class="ds-card__rt">' + esc(x.name) + '</span><span class="ds-card__rs ds-mono gt-rem__u" dir="rtl" title="' + esc(x.url || '') + '"><bdi>' + esc(x.url || '') + '</bdi></span><span class="ds-card__rs">'
          + esc(plural((x.branches || []).length, 'branch', 'branches') + (when ? ', fetched ' + when + (/^\d/.test(when) && !/\d{4}$/.test(when) && !/^\d+ [A-Z]/.test(when) ? ' ago' : '') : '')) + '</span></span><span class="ds-card__ra">'
          + ib('copy', 'Copy the address', { row: 1, gt: 'copy', data: { v: x.url || '' } }) + btn('Fetch', { gt: 'fetch', data: { r: x.name } }) + '</span></div>';
      }).join('');
      box.innerHTML = rows ? '<div class="ds-card ds-card--list gt-rem">' + rows + '</div>' : '<p class="ds-dlg__p">This repository has no remote</p>';
      box.addEventListener('click', function (ev) {
        var b = ev.target.closest('[data-gt]');
        if (!b) return;
        var g = b.getAttribute('data-gt');
        if (g === 'copy') go('copy', b.getAttribute('data-v'), 'Copied the address');
        else if (g === 'fetch') doAct('fetch', { remote: b.getAttribute('data-r') }, { repo: repo, busy: 'fetch:' + repo });
      });
      // Done is the plain close; Fetch and prune a default button, not the primary one (F120). Two remotes: "Fetch both".
      var nr = (r.remotes || []).length;
      var v = await form({ title: 'Remotes', wide: true, fields: [], extra: box, cancel: 'Done', okLabel: rows ? (nr === 2 ? 'Fetch both and prune' : nr > 2 ? 'Fetch all and prune' : 'Fetch and prune') : '', okIcon: rows ? 'refresh' : '', plainOk: true, noOk: !rows });
      if (v && rows) doAct('fetch', { prune: true }, { repo: repo, busy: 'fetch:' + repo });
    }

    // The branch switcher (G8): find, check out, or make one.
    async function branchesPop(trigger) {
      if (st.collab()) return;
      var repo = U.repo, e = entry(repo);
      var pop = openPopover(trigger, 'gt-branches', 420);
      var refs = null, q = '';
      pop.el.innerHTML = '<div class="gt-pop__f">' + field('Find a branch, or name a new one', { icon: 'search', h: onPhone() ? 'ds-field--40' : 'ds-field--32', gt: 'b-q' }) + '</div><div class="gt-pop__l" role="listbox" aria-label="Branches"><div class="gt-loading"><span class="ds-spin"></span>Reading the branches</div></div><div class="ds-pop__note" hidden></div>';
      var listEl = pop.el.querySelector('.gt-pop__l'), noteEl = pop.el.querySelector('.ds-pop__note'), input = pop.el.querySelector('input');
      var rows = [];
      function bi(x, o) {
        o = o || {};
        // A branch's row has its '…' beside it (a button may not hold a button): its menu with no hold or right-click (F191).
        if (o.menu) return '<div class="gt-bw">' + bi(x, Object.assign({}, o, { menu: false })) + ib('more', 'More for ' + (o.t || x.name), { row: 1, cls: 'gt-bw__m', data: { m: rows.length }, popup: 'menu' }) + '</div>';
        return '<button type="button" class="gt-bi' + (o.on ? ' is-on' : '') + (o.key ? ' is-key' : '') + '" role="option"' + (o.off ? ' aria-disabled="true"' : '') + ' data-i="' + rows.length + '"' + (o.title ? ' title="' + esc(o.title) + '"' : '') + '><span class="gt-bi__k">' + (o.on ? ic('check') : ic(o.i || 'git-branch')) + '</span><span class="gt-bi__n">' + esc(o.t || x.name) + '</span><span class="gt-bi__s">' + esc(o.s || '') + '</span><span class="gt-bi__v ds-mono">'
          + (o.dn ? ic('arrow-down') + '<span>' + o.dn + '</span>' : '') + (o.up ? ic('arrow-up') + '<span>' + o.up + '</span>' : '') + (o.when ? '<span>' + esc(o.when) + '</span>' : '') + (o.k ? '<kbd class="ds-kbd">' + o.k + '</kbd>' : '') + '</span></button>';
      }
      function paint() {
        rows = [];
        var h = '', ql = q.toLowerCase();
        if (!refs) return;
        if (!refs.ok) { put(listEl, '<div class="gt-pop__c">' + esc(refs.error || 'Git could not do it') + '</div>'); return; }
        var cur = branchOf(e);
        var loc = (refs.branches || []).filter(function (b) { return !ql || b.name.toLowerCase().indexOf(ql) >= 0; });
        loc.forEach(function (b) {
          var wt = b.worktree && b.worktree.dir && !b.current ? b.worktree : null;
          h += bi(b, { menu: true, on: b.current, off: !!wt, i: wt ? 'layers' : 'git-branch', s: wt ? 'in ' + shortDir(wt, e) : !b.upstream ? 'not pushed' : b.gone ? 'gone on the remote' : '', dn: b.behind || '', up: b.ahead || '', when: b.current ? '' : ago(b.date), title: b.subject });
          rows.push({ kind: 'branch', x: b });
        });
        (refs.remotes || []).forEach(function (r) {
          var only = (r.branches || []).filter(function (b) { return !b.local && (!ql || b.name.toLowerCase().indexOf(ql) >= 0); });
          if (!only.length) return;
          h += '<div class="shl-menu__grp">On ' + esc(r.name) + ' only</div>';
          only.forEach(function (b) { h += bi(b, { menu: true, i: 'cloud', t: b.name.replace(r.name + '/', ''), when: ago(b.date), title: b.subject }); rows.push({ kind: 'remote', x: b }); });
        });
        var exact = (refs.branches || []).some(function (b) { return b.name === q.trim(); });
        if (q.trim() && !exact) {
          var mk = bi({ name: '' }, { key: !loc.length, i: 'plus', t: 'Create ' + q.trim(), s: 'from ' + (cur || (e.head && e.head.short) || 'here'), k: onPhone() ? '' : 'Enter' });
          rows.push({ kind: 'create', name: q.trim() });
          var other = bi({ name: '' }, { i: 'git-commit', t: 'Create it from another place…' });
          rows.push({ kind: 'create-at', name: q.trim() });
          h = mk + other + (h ? '<div class="ds-menu__sep"></div>' + h : '');
        }
        if (!h) h = '<div class="gt-pop__c">No branch here yet</div>';
        put(listEl, h);
        var dirty = (e.counts || {}).files || 0;
        noteEl.removeAttribute('role');
        noteEl.hidden = !(q.trim() && !exact && dirty);
        if (!noteEl.hidden) noteEl.textContent = 'Your ' + plural(dirty, 'changed file') + ' come with you.';
      }
      function pick(i) {
        var r = rows[i];
        if (!r) return;
        if (r.kind === 'branch') { if (r.x.current || (r.x.worktree && r.x.worktree.dir && !r.x.current)) return; pop.close(); checkout(r.x.name, { repo: repo }); }
        else if (r.kind === 'remote') { pop.close(); checkout(r.x.name, { repo: repo }); }
        else if (r.kind === 'create') {
          // A name git will not take: the list stays open with the words typed and the reason (F175).
          var bad = NAME_CHECK(r.name);
          if (bad) { noteEl.hidden = false; noteEl.textContent = bad; noteEl.setAttribute('role', 'alert'); input.focus(); return; }
          pop.close(); doAct('branch-create', { name: r.name, checkout: true }, { repo: repo }).then(function (a) { if (a && a.ok && !(a.op && (a.op.id || a.op.said))) toast('Made ' + r.name); }); }
        else if (r.kind === 'create-at') {
          pop.close();
          form({ title: 'New branch ' + r.name, okLabel: 'Create', required: 'at', fields: [{ name: 'at', label: 'Start it at: a branch, a tag or a hash', kind: 'text', value: branchOf(e) }, { name: 'checkout', label: 'Check it out', kind: 'check', value: true }] })
            .then(function (v) { if (v) doAct('branch-create', { name: r.name, at: v.at.trim(), checkout: !!v.checkout }, { repo: repo }); });
        }
      }
      listEl.addEventListener('click', function (ev) {
        var m = ev.target.closest('[data-m]');
        // The menu opens once this click is over: on the phone it is a sheet in the list's place, and the click, still
        // going on, would close it as a click outside.
        if (m) { var row = m.parentNode.querySelector('[data-i]'), viaKey = ev.detail === 0; if (row) setTimeout(function () { rowMenu(row, { clientX: 0, clientY: 0, viaKey: viaKey, at: m }); }, 0); return; }
        var b = ev.target.closest('[data-i]'); if (b && b.getAttribute('aria-disabled') !== 'true') pick(+b.getAttribute('data-i'));
      });
      listEl.addEventListener('contextmenu', function (ev) {
        var b = ev.target.closest('[data-i]'); if (!b) return;
        var r = rows[+b.getAttribute('data-i')]; if (!r || (r.kind !== 'branch' && r.kind !== 'remote')) return;
        ev.preventDefault();
        rowMenu(b, ev);
      });
      function rowMenu(b, ev) {
        var r = rows[+b.getAttribute('data-i')]; if (!r || (r.kind !== 'branch' && r.kind !== 'remote')) return;
        // An act from the row's menu closes the list (it would cover what the act opens, and its rows would be old) (F141).
        var items = (r.kind === 'branch' ? MENUS.branch(r.x, V) : MENUS.remote(r.x, V)).map(function (x) {
          if (!x || typeof x !== 'object' || typeof x.run !== 'function') return x;
          var run = x.run;
          return Object.assign({}, x, { run: function () { pop.close(); return run.apply(this, arguments); } });
        });
        var from = ev.at || b;
        openRows(from, items, { title: '<span class="shl-title__cut">' + esc(r.x.name) + '</span>', at: ev.clientX || ev.clientY ? { x: ev.clientX, y: ev.clientY } : null, keyboard: ev.at ? !!ev.viaKey : !ev.clientX && !ev.clientY, back: function () { return from.isConnected ? from : b.isConnected ? b : trigger; } });
      }
      input.addEventListener('input', function () { q = input.value; paint(); });
      input.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') { ev.preventDefault(); var k = listEl.querySelector('.is-key') || (q.trim() ? listEl.querySelector('[data-i]') : null); if (k) pick(+k.getAttribute('data-i')); }
        else if (ev.key === 'ArrowDown') { ev.preventDefault(); var f = listEl.querySelector('[data-i]'); if (f) f.focus(); }
      });
      listEl.addEventListener('keydown', function (ev) {
        if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
        ev.preventDefault();
        var all = Array.prototype.slice.call(listEl.querySelectorAll('[data-i]')), i = all.indexOf(document.activeElement);
        var n = ev.key === 'ArrowDown' ? i + 1 : i - 1;
        if (n < 0) input.focus(); else if (all[n]) all[n].focus();
      });
      pop.show();
      refs = await st.refs(repo);
      if (refs && refs.ok) U.refs[repo] = refs;
      paint();
    }

    // The stashes (G9): put away what is not committed; apply, pop, drop, a branch from one.
    async function stashesPop(trigger) {
      var e = entry();
      var pop = openPopover(trigger, 'gt-stashes', 420);
      var cn = e.counts || {}, untracked = cn.untracked || 0, notStaged = (cn.unstaged || 0) + untracked;
      // Both parts there, on a server that parts them: which to stash, Everything first; the untracked tick is Everything's.
      var parts = stashParts() && (cn.staged || 0) > 0 && notStaged > 0;
      pop.el.innerHTML = '<div class="gt-pop__h">Put away what is not committed</div>'
        + (parts ? '<div class="gt-pop__c gt-pop__what">' + seg([['Everything', cn.files || '', true, 'all'], ['Staged', cn.staged, false, 'staged'], ['Not staged', notStaged, false, 'unstaged']], { gt: 's-what', label: 'What to stash', full: true }) + '</div>' : '')
        + '<div class="gt-pop__f gt-pop__f--b">' + field('A name for it', { h: onPhone() ? 'ds-field--40' : 'ds-field--32', gt: 's-msg' }) + btn('Stash', { big: 1, gt: 's-save', off: !(e.counts || {}).files || !can('checkout') }) + '</div>'
        + (untracked ? '<div class="gt-pop__c gt-pop__un">' + check('With the ' + plural(untracked, 'file') + ' git does not track yet', true, { gt: 's-untracked' }) + '</div>' : '') + '<div class="ds-menu__sep"></div><div class="gt-stl"><div class="gt-loading"><span class="ds-spin"></span>Reading the stashes</div></div>';
      var listEl = pop.el.querySelector('.gt-stl');
      var items = [];
      async function load() {
        var a = await st.stashes(U.repo);
        if (!a || !a.ok) { put(listEl, '<div class="gt-pop__c">' + esc(a && a.error || 'Git could not do it') + '</div>'); return; }
        items = a.stashes || [];
        put(listEl, items.length ? items.map(function (s, i) {
          return '<div class="gt-st"><button type="button" class="gt-st__go" data-gt="s-open" data-i="' + i + '"><b>' + esc(s.message || 'A stash') + '</b><span>' + esc('On ' + (s.branch || '?') + ', ' + ago(s.date) + ', ' + plural(s.files || 0, 'file')) + '</span></button>'
            + btn('Apply', { kind: 'ghost', gt: 's-apply', data: { i: i } }) + btn('Pop', { kind: 'ghost', gt: 's-pop', data: { i: i }, title: 'Apply it, then remove it from the list' }) + ib('trash', 'Drop…', { row: 1, gt: 's-drop', data: { i: i } }) + '</div>';
        }).join('') : '<div class="gt-pop__c">No stashes</div>');
      }
      pop.el.addEventListener('click', function (ev) {
        var b = ev.target.closest('[data-gt]');
        if (!b || b.disabled) return;
        var g = b.getAttribute('data-gt'), s = items[+b.getAttribute('data-i')];
        if (g === 's-what') {
          var wv = b.getAttribute('data-v');
          Array.prototype.forEach.call(pop.el.querySelectorAll('[data-gt="s-what"]'), function (x) { x.setAttribute('aria-checked', x === b ? 'true' : 'false'); });
          var unRow = pop.el.querySelector('.gt-pop__un');
          if (unRow) unRow.hidden = wv !== 'all';
        } else if (g === 's-save') {
          var msg = pop.el.querySelector('[data-gt="s-msg"]').value.trim(), un = pop.el.querySelector('[data-gt="s-untracked"]');
          var on = pop.el.querySelector('[data-gt="s-what"][aria-checked="true"]'), what = on ? on.getAttribute('data-v') : 'all';
          pop.close();
          if (what === 'staged' || what === 'unstaged') doAct('stash-save', { what: what, message: msg || undefined }, { more: 'Stashes… brings them back' });
          else doAct('stash-save', { message: msg || undefined, untracked: un ? !!un.checked : false });
        } else if (g === 's-open' && s) { pop.close(); openStash(s); }
        else if (g === 's-apply' && s) { pop.close(); doAct('stash-apply', { hash: s.hash }); }
        else if (g === 's-pop' && s) { pop.close(); doAct('stash-pop', { hash: s.hash }).then(function (a) { if (a && a.code === 'conflict') toast('The stash is kept until its conflicts are resolved'); }); }
        else if (g === 's-drop' && s) { pop.close(); doAct('stash-drop', { hash: s.hash }); }
      });
      pop.el.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' && ev.target.matches('[data-gt="s-msg"]')) { ev.preventDefault(); var b = pop.el.querySelector('[data-gt="s-save"]'); if (b && !b.disabled) b.click(); } });
      pop.show();
      load();
    }

    function repoPick(trigger) {
      var l = list();
      if (!l) return;
      var h = l.repos.map(function (r, i) {
        var on = r.repo === U.repo;
        return '<button type="button" class="gt-pr' + (on ? ' is-on' : '') + '" role="menuitemradio" aria-checked="' + on + '" data-i="' + i + '"><span class="gt-bi__k">' + (on ? ic('check') : '') + '</span><span class="gt-pr__b"><span class="gt-pr__n"><b>' + esc(r.name || r.repo) + '</b>' + (r.kind === 'submodule' ? '<span class="ds-tag">submodule</span>' : '') + (r.doing ? ic('alert-triangle', 'gt-warnic') : '') + '</span>'
          + '<span class="gt-pr__s">' + (r.error ? esc(r.error) : (r.repo && r.repo !== r.name ? mono(r.repo) : '') + '<span>' + ic(r.head && r.head.detached ? 'git-commit' : 'git-branch') + esc(r.head ? (r.head.detached ? r.head.short : r.head.branch) : '') + '</span>') + '</span></span>'
          + '<span class="gt-pr__v ds-mono">' + (r.behind ? ic('arrow-down') + '<b>' + r.behind + '</b>' : '') + (r.ahead ? ic('arrow-up') + '<b>' + r.ahead + '</b>' : '') + ((r.counts || {}).files ? '<b>' + r.counts.files + '</b>' : '') + '</span></button>';
      }).join('') + (l.truncated ? '<div class="gt-pop__c">Only the first 50 are shown</div>' : '');
      var m = openRows(trigger, [{ html: h }], { w: 392, title: onPhone() ? 'Repositories in ' + esc(project()) : '' });
      if (!m) return;
      m.addEventListener('click', function (ev) {
        var b = ev.target.closest('.gt-pr');
        if (!b) return;
        var r = l.repos[+b.getAttribute('data-i')];
        if (DS()) { if (m.classList.contains('ds-sheet')) DS().closeSheet(); else DS().closeMenu(); }
        if (r && r.repo !== U.repo) selectRepo(r.repo);
      });
    }

    function selectRepo(repo) {
      if (repo === U.repo) return;
      U.repo = repo; U.sel = null; U.gsel = null; U.dfile = null; U.screen = null; U.tool = null; U.toolBack = false; U.picks = [];
      st.want(repo, true);
      readConflicts(repo);
      draw();
    }
    function setView(v) {
      if (v === U.view && !U.screen && !U.tool) return;
      U.view = v; U.screen = null; U.full = false; U.tool = null; U.toolBack = false;
      if (v === 'graph') U.sel = wide() ? U.sel : null;
      draw();
    }

    // The screen's own actions, by name: the menus' table calls these.
    function go(name) {
      var a = Array.prototype.slice.call(arguments, 1);
      switch (name) {
        case 'openDiff': { var f = a[0]; U.sel = { kind: f.status === 'conflicted' ? 'conflict' : 'file', file: f.file, staged: !!f.staged, status: f.status, from: f.from, submodule: f.submodule, binary: f.binary }; if (!wide()) U.screen = U.sel.kind === 'conflict' ? 'conflict' : 'diff'; draw(); return; }
        case 'openFileOf': if (typeof ctx.openFile === 'function') ctx.openFile(projectPath(a[0].file, a[1])); return;
        case 'showInFiles': if (typeof ctx.showInFiles === 'function') ctx.showInFiles(projectPath(a[0].file, a[1])); return;
        case 'stage': return writeFiles('stage', a[0], a[1]);
        case 'unstage': return writeFiles('unstage', a[0], a[1]);
        case 'discard': return doAct('discard', { files: a[0] }, { repo: a[1] != null ? a[1] : U.repo, busy: 'discard:' + (a[1] != null ? a[1] : U.repo) });
        case 'stashPart': return stashPart(a[0], a[1], a[2]);
        case 'copy': copy(a[0], a[1]); return;
        case 'newBranch': newBranch(a[0], a[1]); return;
        case 'checkout': checkout(a[0]); return;
        case 'checkoutHash': checkout(a[0], { hash: true, label: a[1] || String(a[0]).slice(0, 7) }); return;
        case 'fetch': doAct('fetch', a[0] || {}, { repo: a[1], busy: 'fetch:' + (a[1] != null ? a[1] : U.repo) }); return;
        case 'pull': doAct('pull', a[0] || {}, { repo: a[1], busy: 'pull:' + (a[1] != null ? a[1] : U.repo) }); return;
        case 'push': doAct('push', a[0] || {}, { repo: a[1], busy: 'push:' + (a[1] != null ? a[1] : U.repo) }); return;
        case 'pullAsk': pullAsk(a[0]); return;
        case 'stashes': stashesPop(root.querySelector('.gt-more') || root.querySelector('.gt-stashb') || root); return;
        case 'remotes': remotesDialog(); return;
        case 'refresh': {
          st.refresh({ fresh: true }); if (graph) graph.reload();
          // Refresh reads the refs too (a remote added in a terminal, a branch made there) (F194).
          var rr = U.repo;
          if (U.refs[rr]) loadRefs(rr).then(function (r) { if (r && r.ok && rr === U.repo) update(); });
          return;
        }
        case 'diffWindow': return diffWindow(a[0], a[1]);
        case 'history': openTool({ kind: 'history', file: a[0] }); return;
        case 'blame': openTool({ kind: 'blame', file: a[0], rev: a[1] || null }); return;
        case 'compare': openTool({ kind: 'compare', from: a[0] || 'HEAD', to: a[1] || '' }); return;
        case 'merge': mergeFlow(a[0], a[1], undefined, a[2]); return;
        case 'rebase': doAct('rebase', a[2] ? { onto: a[0], branch: a[2] } : { onto: a[0] }, { busy: 'rebase:' + U.repo }); return;
        case 'cherryPick': cherryPickFlow(a[0]); return;
        case 'revert': revertFlow(a[0]); return;
        case 'reset': resetFlow(a[0]); return;
        case 'newTag': newTag(a[0], a[1]); return;
        case 'tagPush': doAct('tag-push', { name: a[0] }, { busy: 'tag-push:' + U.repo }); return;
        case 'tagDelete': deleteFlow('tag-delete', a[0], a.length > 1 ? a[1] : remoteOf()); return;
        case 'openConflict': { var cfile = a[0].file; U.sel = { kind: 'conflict', file: cfile }; U.view = 'changes'; if (!wide()) U.screen = 'conflict'; readConflicts(U.repo); draw(); return; }
        case 'rename': renameBranch(a[0]); return;
        case 'upstream': upstreamFlow(a[0], a[1]); return;
        case 'deleteBranch': deleteFlow('branch-delete', a[0], a[1], a[2]); return;
        case 'deleteRemote': doAct('remote-branch-delete', { name: a[0] }); return;
        case 'pushTo': pushTo(); return;
        case 'tags': tagsMenu(); return;
        case 'pick': togglePick(a[0]); return;
      }
    }
    /** Stage or unstage files; its answer (null when it did not go: already under way, or not asked for). */
    async function writeFiles(what, files, repo) {
      repo = repo != null ? repo : U.repo;
      var key = what + ':' + repo + ':' + files.join('\n');
      if (U.busy[key]) return null;
      // A file in conflict staged as it is takes git's markers with it: never without asking.
      if (what === 'stage') {
        var cfw = U.conflicts[repo], infw = infoOf(repo);
        var marked = files.filter(function (f) { return (cfw && cfw.ok && (cfw.files || []).some(function (x) { return x.file === f; })) || (infw && (infw.files || []).some(function (x) { return x.file === f && x.status === 'conflicted'; })); });
        if (marked.length && !(await askOnce({ title: 'Stage ' + (marked.length === 1 ? baseName(marked[0]) : plural(marked.length, 'file')) + ' with its conflict markers?', body: 'It is still in conflict. Staged as it is, the lines <<<<<<<, ======= and >>>>>>> go into the commit. Choose what to keep first to leave them out.', confirm: 'Stage it anyway', danger: false }))) return null;
      }
      U.busy[key] = true;
      clearFails(repo);
      var pj = st.state.project;
      var a = await (what === 'stage' ? st.stage(repo, files) : st.unstage(repo, files));
      delete U.busy[key];
      if (pj !== st.state.project) return null;
      if (!a || !a.ok) failed(a ? Object.assign({ code: 'git' }, a, { error: a.code === 'unsupported-server' ? a.error : (a.error && a.error !== 'Git could not do it' ? a.error : 'Git could not ' + what + ' it') }) : null, function () { writeFiles(what, files, repo); }, repo, { act: what });
      else if (U.sel && U.sel.kind === 'file' && files.length === 1 && files[0] === U.sel.file) {
        // The diff follows its file to the other list.
        U.sel = Object.assign({}, U.sel, { staged: what === 'stage' });
      }
      return a;
    }
    function failOf(t) { var id = +t.getAttribute('data-f'); return U.fails.filter(function (f) { return f.id === id; })[0] || null; }
    function copy(text, words) {
      var done = function () { toast(words || 'Copied'); };
      try { navigator.clipboard.writeText(String(text)).then(done, function () { toast('Could not copy', 'error'); }); } catch (e) { toast('Could not copy', 'error'); }
    }
    // A diff in the page's floating window (several at once): its own listener (it is outside the tab), read again when
    // its repository moves, gone with the window or the project.
    var wins = [];
    function diffWindow(repo, sel) {
      var w = ctx.openWindow(baseName(sel.file));
      if (!w || !w.el) return;
      var host = w.el;
      if (!host.classList.contains('gt-win')) host.classList.add('ds', 'gt-win');
      var pane = DiffPane(host, { full: false, win: true });
      var x = { repo: repo, pane: pane, el: host };
      var onClick = function (e) {
        var t = e.target.closest('[data-gt]');
        if (!t || !host.contains(t) || t.disabled || t.getAttribute('aria-disabled') === 'true') return;
        var g = t.getAttribute('data-gt');
        if (g === 'd-mode') pane.setMode(t.getAttribute('data-v'));
        else if (g.indexOf('d-') === 0) pane.cmd(g);
      };
      host.addEventListener('click', onClick);
      x.close = function () { host.removeEventListener('click', onClick); pane.destroy(); wins = wins.filter(function (y) { return y !== x; }); };
      wins.push(x);
      pane.open(repo, Object.assign({}, sel));
      if (w.onClose) w.onClose(function () { x.close(); });
    }
    function closeWins() { wins.slice().forEach(function (x) { x.close(); }); }

    // The interface V that the menus' table sees.
    var V = {
      go: go,
      collab: function () { return st.collab(); },
      doing: function () { return entry().doing; },
      branch: function () { return branchOf(); },
      repoEntry: function () { return entry(); },
      mode: function () { return U.mode; },
      caps: function () { return st.caps(); },
      can: function (w) { return can(w); },
      why: function (w) { return why(w); },
      stashParts: function () { return stashParts(); },
      has: function (n) { return n === 'pick' ? U.view === 'graph' && !!graph : typeof ctx[n] === 'function'; },
      absPath: function (f) { return absPath(f); },
      picks: function () { return U.picks; },
      refInfo: function (name) { var r = U.refs[U.repo]; return r && (r.branches || []).filter(function (b) { return b.name === name; })[0] || null; },
      /** The first branch `name` can be merged into besides the one you are on: the main one when it is there. '' for none. */
      mergeInto: function (name) { var t = mergeTargets(U.repo, name); return t.filter(function (x) { return x === 'main' || x === 'master'; })[0] || t[0] || ''; },
      remote: function () { return remoteOf(); },
      /** When the remotes were last fetched, in words ('' when not known). */
      fetchedAgo: function () { var r = U.refs[U.repo], t = 0; (r && r.remotes || []).forEach(function (m) { var x = Date.parse(m.fetchedAt || '') || 0; if (x > t) t = x; }); if (!t) return ''; var w = ago(new Date(t).toISOString()); return /^\d/.test(w) && !/\d{4}$/.test(w) && !/^\d+ [A-Z]/.test(w) ? w + ' ago' : w; },
      counts: function (what) { var r = U.refs[U.repo]; return r && r.ok ? (r[what] || []).length : 0; },
      /** The remote a tag's delete may offer too: git does not know whether a tag is there, so it is offered whenever there is a remote. */
      tagOnRemote: function () { return remoteOf(); },
    };

    // ── Input ──
    function fileFrom(t) {
      var row = t.closest('.gt-f');
      if (!row) return null;
      var repo = row.getAttribute('data-repo') || '', file = row.getAttribute('data-file'), staged = row.getAttribute('data-staged') === '1';
      var inf = infoOf(repo);
      var f = inf && (inf.files || []).filter(function (x) { return x.file === file && !!x.staged === staged; })[0];
      return { repo: repo, row: row, f: f || { file: file, staged: staged, status: row.getAttribute('data-conflict') ? 'conflicted' : 'modified' } };
    }
    /** A file's row as drawn now (rows are drawn again as they move between lists). */
    function rowFor(x) {
      var all = root.querySelectorAll('.gt-f[data-file]');
      for (var i = 0; i < all.length; i++) if (all[i].getAttribute('data-file') === x.file && (all[i].getAttribute('data-repo') || '') === (x.repo || '') && !all[i].closest('.gt-cdwrap, .gt-tool, .gt-fs')) return all[i];
      return null;
    }
    function fileMenu(t, at, keyboard) {
      var x = fileFrom(t);
      if (!x) return;
      if (x.repo !== U.repo) selectRepo(x.repo);
      var key = { repo: x.repo, file: x.f.file };
      U.refocus = key;
      openRows(x.row.querySelector('[data-gt="f-menu"]') || x.row, MENUS.file(x.f, V), { title: onPhone() ? esc(baseName(x.f.file)) : '', at: at, keyboard: keyboard, w: 240, back: function () { return rowFor(key); } });
    }
    root.addEventListener('click', function (e) {
      var t = e.target.closest('[data-gt]');
      if (!t || !root.contains(t) || t.disabled || t.getAttribute('aria-disabled') === 'true') return;
      var g = t.getAttribute('data-gt'), repo = t.getAttribute('data-repo');
      if (g.indexOf('d-') === 0) { var dp = diffPane && diffPane.el.contains(t) ? diffPane : detail && detail.diff() && detail.diff().el && detail.diff().el.contains(t) ? detail.diff() : tool && tool.diff() && tool.diff().el.contains(t) ? tool.diff() : diffPane; if (g === 'd-mode') { if (dp) dp.setMode(t.getAttribute('data-v')); return; } if (dp) dp.cmd(g); return; }
      if (g.indexOf('k-') === 0) { if (conflictPane) conflictPane.cmd(g, t); return; }
      if (g.indexOf('c-') === 0) { if (detail) detail.cmd(g, t); return; }
      if (g.indexOf('t-') === 0) { if (tool) tool.cmd(g, t); return; }
      switch (g) {
        case 'retry': st.refresh({ fresh: true }); return;
        case 'terminal': ctx.openTerminal(); return;
        case 'view': setView(t.getAttribute('data-v')); return;
        case 'repo-pick': repoPick(t); return;
        case 'fold': { var fk = t.getAttribute('data-k'); st.setFold(fk, st.folds()[fk] === 0); update(); return; }
        case 'repo-go': {
          var r = t.getAttribute('data-repo') || '';
          var open = isOpen(entry(r));
          if (r !== U.repo) { st.setFold(r, true); selectRepo(r); return; }
          st.setFold(r, !open);
          update();
          return;
        }
        case 'branches': {
          // From a repository's row: that repository, and its row's button (drawn again once chosen); from the bar: the bar's.
          if (!t.hasAttribute('data-repo')) { branchesPop(t); return; }
          if (repo !== U.repo) selectRepo(repo);
          branchesPop(Array.prototype.filter.call(root.querySelectorAll('[data-gt="branches"][data-repo]'), function (x) { return x.getAttribute('data-repo') === (repo || ''); })[0] || t);
          return;
        }
        case 'fetch': go('fetch', {}, repo != null ? repo : undefined); return;
        case 'pull': go('pull', {}, repo != null ? repo : undefined); return;
        case 'push': go('push', {}, repo != null ? repo : undefined); return;
        case 'stashes': stashesPop(t); return;
        case 'more': openRows(t, MENUS.more(null, V), { w: 300, align: 'end' }); return;
        case 'collab-push': ctx.collabPush(); return;
        case 'collab-merge': ctx.collabMerge(); return;
        case 'cancel': st.cancel(t.getAttribute('data-id')).then(function (a) { if (a && !a.ok) toast(a.error || 'It cannot be stopped now', 'error'); }); return;
        case 'help': { var hf = failOf(t), h = hf && hf.help && hf.help[+t.getAttribute('data-i')]; if (!hf) return; U.fails = U.fails.filter(function (x) { return x !== hf; }); update(); if (h && hf.project === st.state.project) h[1](); return; }
        case 'words': { var wf = failOf(t); if (wf) { wf.words = !wf.words; update(); } return; }
        case 'dismiss': { var df = failOf(t); U.fails = U.fails.filter(function (x) { return x !== df; }); update(); return; }
        case 'info-retry': st.retryInfo(repo || ''); return;
        case 'abort': doAct('abort', {}); return;
        case 'skip': doAct('skip', {}); return;
        case 'continue': {
          // The message is a merge's only; the box is cleared once the operation is done, never while it may still fail.
          var cRepo = U.repo, isMerge = (entry().doing || {}).kind === 'merge', box = blocks[cRepo] && blocks[cRepo].box;
          var msg = isMerge && box ? box.text().trim() : '';
          doAct('continue', msg ? { message: msg } : {}, { onEnd: function (ok) { var b2 = blocks[cRepo] && blocks[cRepo].box; if (!ok || !isMerge) return; if (b2) b2.setText(''); else st.setCommitText(cRepo, ''); } });
          return;
        }
        case 'back': back(); return;
        case 'f-stage': { var x = fileFrom(t); if (x) writeFiles('stage', [x.f.file], x.repo); return; }
        case 'f-unstage': { var y = fileFrom(t); if (y) writeFiles('unstage', [y.f.file], y.repo); return; }
        case 'f-discard': { var z = fileFrom(t); if (z) go('discard', [z.f.file], z.repo); return; }
        case 'f-menu': fileMenu(t, null, e.detail === 0); return;
        case 'f-open': {
          var w = fileFrom(t);
          if (!w) return;
          if (w.repo !== U.repo) { U.repo = w.repo; st.want(w.repo, true); }
          // A collaborator cannot resolve: the conflicted file opens as its diff, read only (F167).
          if (t.getAttribute('data-conflict') && !st.collab()) { U.sel = { kind: 'conflict', file: w.f.file }; if (!wide()) U.screen = 'conflict'; readConflicts(w.repo); draw(); return; }
          go('openDiff', w.f);
          return;
        }
        case 's-stage-all': {
          var inf = infoOf(repo || ''); var fs = inf ? (inf.files || []).filter(function (f) { return !f.staged && f.status !== 'conflicted'; }).map(function (f) { return f.file; }) : [];
          if (fs.length) writeFiles('stage', fs, repo || '').then(function (a) { if (a && a.ok && inf.more) toast('Staged the ' + plural(fs.length, 'file') + ' listed; ' + inf.more + ' more are not shown, so not staged'); });
          return;
        }
        case 's-stash-staged': stashPart('staged', null, repo || ''); return;
        case 's-stash-changes': stashPart('unstaged', null, repo || ''); return;
        case 's-unstage-all': { var inf2 = infoOf(repo || ''); var fs2 = inf2 ? (inf2.files || []).filter(function (f) { return f.staged; }).map(function (f) { return f.file; }) : []; if (fs2.length) writeFiles('unstage', fs2, repo || ''); return; }
        case 's-discard-all': {
          var inf3 = infoOf(repo || '');
          var fs3 = inf3 ? (inf3.files || []).filter(function (f) { return !f.staged && f.status !== 'conflicted'; }).map(function (f) { return f.file; }) : [];
          if (fs3.length) { if (inf3.more) toast('Only the ' + plural(fs3.length, 'file') + ' listed are asked about; ' + inf3.more + ' more are not shown', 'info'); go('discard', fs3, repo || ''); }
          return;
        }
        case 'commit': commitNow(repo || ''); return;
        case 'g-row': {
          if (!graph) return;
          var gr = graph.row(+t.getAttribute('data-i'));
          // Ctrl or Cmd chooses several for a cherry-pick; once some are chosen, a tap adds or takes out one.
          if (gr && gr.hash && !st.collab() && (e.ctrlKey || e.metaKey || (U.picks.length && !wide()))) { togglePick(gr.hash); return; }
          if (U.picks.length) { U.picks = []; graph.update(); }
          // Wide, the list keeps the focus after a click as after Enter, also when the detail beside it rebuilds the tab (F216).
          if (wide() && gr) U.gfocus = { i: +t.getAttribute('data-i'), hash: gr.hash };
          graph.open(+t.getAttribute('data-i'));
          // No rebuild came (the detail was open already): the click's own focus stands, and the mark is not kept for later.
          if (U.gfocus) { var gf = U.gfocus; U.gfocus = null; if (graph && graph.box && document.activeElement !== graph.box) { var gfi = graph.indexOf(gf.hash); if (gfi >= 0) graph.focus(gfi); try { graph.box.focus({ preventScroll: true }); } catch (err) { graph.box.focus(); } } }
          return;
        }
        case 'g-pick-go': cherryPickFlow(U.picks.slice()); return;
        case 'g-pick-clear': U.picks = []; if (graph) graph.update(); return;
        case 'ref': { e.stopPropagation(); if (graph) graph.refMenu(t.getAttribute('data-kind'), t.getAttribute('data-name'), t, null); return; }
        case 'g-filter': if (graph) graph.filterMenu(t); return;
        case 'g-clear-q': { var gq = root.querySelector('[data-gt="g-q"]'); if (gq) gq.value = ''; if (graph) graph.search(''); return; }
        case 'g-clear': { var gs = st.graphState(U.repo); st.graphReset(U.repo, gs.q ? { q: '' } : { refs: null }); return; }
        case 'g-retry': st.graphRetry(U.repo); return;
        case 'g-compare': go('compare', branchOf() || 'HEAD', ''); return;
        case 'checkout-last': checkout(t.getAttribute('data-v')); return;
        case 'g-newbranch': newBranch(entry().head && entry().head.hash, entry().head && entry().head.short); return;
        case 'st-apply': doAct('stash-apply', { hash: t.getAttribute('data-h') }); return;
        case 'st-pop': doAct('stash-pop', { hash: t.getAttribute('data-h') }).then(function (a) { if (a && a.ok) { U.gsel = null; U.screen = null; setView('changes'); } else if (a && a.code === 'conflict') toast('The stash is kept until its conflicts are resolved'); }); return;
        case 'st-drop': doAct('stash-drop', { hash: t.getAttribute('data-h') }).then(function (a) { if (a && a.ok) { U.gsel = null; U.screen = null; draw(); } }); return;
        case 'st-branch': stashBranch(t.getAttribute('data-h')); return;
      }
    });
    root.addEventListener('change', function (e) {
      var t = e.target;
      if (t.matches('[data-gt="amend"]')) {
        var b = t.closest('.gt-commit');
        var repo = null;
        Object.keys(blocks).forEach(function (k) { if (blocks[k].box.el === b) repo = k; });
        if (repo == null) return;
        U.amend[repo] = !!t.checked;
        var box = blocks[repo].box;
        var h = entry(repo).head;
        if (t.checked) {
          U.amendAt[repo] = h && h.hash || null;
          if (!box.text().trim() && h && h.hash) st.show(repo, h.hash).then(function (a) {
            var c = a && (a.commit || a);
            if (c && c.subject && !box.text().trim() && U.amend[repo]) { box.amendText = c.subject + (c.body ? '\n\n' + c.body : ''); box.setText(box.amendText); }
          });
        } else {
          // Unticked: the last commit's message it filled in goes; what was typed stays.
          if (box.amendText && box.text() === box.amendText) box.setText('');
          box.amendText = null; delete U.amendAt[repo];
        }
        box.update();
      }
    });
    root.addEventListener('input', function (e) {
      if (e.target.matches('[data-gt="g-q"]') && graph) graph.search(e.target.value.trim());
    });
    // A pointer press anywhere: focus is the person's again (no row takes it back after a menu).
    root.addEventListener('pointerdown', function () { U.refocus = null; U.fullFocus = false; }, true);
    root.addEventListener('keydown', function (e) {
      var t = e.target;
      // Esc leaves full screen (what is chosen in the diff goes first: it stops the key there).
      if (e.key === 'Escape' && !e.defaultPrevented && wide() && U.full && !U.tool) { e.preventDefault(); U.full = false; draw(); focusFull(); return; }
      if (t.matches && t.matches('[data-gt="g-q"]') && e.key === 'Escape' && t.value) { e.preventDefault(); e.stopPropagation(); t.value = ''; graph.search(''); return; }
      if (t.classList && t.classList.contains('gt-f')) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); U.refocus = { repo: t.getAttribute('data-repo') || '', file: t.getAttribute('data-file') }; t.click(); }
        else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) { e.preventDefault(); if (!t.classList.contains('is-done')) fileMenu(t, null, true); }
        else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          var all = Array.prototype.slice.call(root.querySelectorAll('.gt-f')), i = all.indexOf(t);
          var n = all[e.key === 'ArrowDown' ? i + 1 : i - 1];
          if (n) n.focus();
        }
      }
    });
    root.addEventListener('contextmenu', function (e) {
      var tl = e.target.closest('.gt-cl__r[data-h], .gt-bl[data-bi]');
      if (tl && tool) { e.preventDefault(); tool.menu(tl, { x: e.clientX, y: e.clientY }); return; }
      var ref = e.target.closest('.gt-ref[data-gt="ref"]');
      if (ref && graph) { e.preventDefault(); graph.refMenu(ref.getAttribute('data-kind'), ref.getAttribute('data-name'), ref, { x: e.clientX, y: e.clientY }); return; }
      var row = e.target.closest('.gt-g[data-h]');
      if (row && graph) { e.preventDefault(); graph.menu(+row.getAttribute('data-i'), row, { x: e.clientX, y: e.clientY }); return; }
      var f = e.target.closest('.gt-f');
      if (f && f.getAttribute('data-gt') === 'f-open' && !f.classList.contains('is-done')) { e.preventDefault(); fileMenu(f, { x: e.clientX, y: e.clientY }); }
    });

    async function commitNow(repo) {
      var b = blocks[repo];
      if (!b) return;
      var msg = b.box.text().trim(), amend = !!U.amend[repo], pj = st.state.project;
      if (!msg && !amend) return;
      U.busy['commit:' + repo] = true;
      clearFails(repo);
      b.box.update();
      // Amend says which HEAD its message was filled in at: another HEAD meanwhile is answered 409 stale.
      var args = msg ? { message: msg } : {};
      if (amend && U.amendAt[repo]) args.expect = U.amendAt[repo];
      // As an act when the server has it, so a slow hook can be cancelled (F201); a collaborator's commit is its own route.
      var a = amend ? await st.act(repo, 'amend', args) : st.caps().commitAct && !st.collab() ? await st.act(repo, 'commit', args) : await st.commit(repo, msg);
      delete U.busy['commit:' + repo];
      if (pj !== st.state.project) return;
      var clear = function () {
        var bx = blocks[repo] && blocks[repo].box;
        if (bx && bx.text().trim() === msg) bx.setText('');
        else st.setCommitText(repo, '');
        U.amend[repo] = false; delete U.amendAt[repo];
        update();
      };
      if (a && a.ok) {
        // Still running (a hook, say): the text stays until it is done; a failure then leaves it as it was.
        if (a.op && a.op.state === 'running') own(a, repo, function () { return commitNow(repo); }, function (ok) { if (ok) clear(); });
        else { clear(); if (!amend) toast(a.said || (a.op && a.op.said) || 'Committed'); else said(a); }
      } else failed(a ? Object.assign({}, a, { error: a.error || 'Git could not commit' }) : null, function () { commitNow(repo); }, repo, { act: amend ? 'amend' : 'commit' });
      if (blocks[repo]) blocks[repo].box.update();
      update();
    }

    // ── The store's news ──
    var lastDoing = {};
    st.on(function (type, d) {
      if (type === 'list' || type === 'error') {
        if (type === 'list' && d && d.list) {
          d.list.repos.forEach(function (r) {
            // A repository under way: its conflicts are read; one no longer under way forgets them.
            if (r.doing || (r.counts || {}).conflicted) readConflicts(r.repo); else if (U.conflicts[r.repo]) delete U.conflicts[r.repo];
            // What is under way moved on (resolved, aborted, done): failures that said how it stood go.
            var dk = JSON.stringify([r.doing, (r.counts || {}).conflicted || 0, r.upstream]);
            if (lastDoing[r.repo] != null && lastDoing[r.repo] !== dk) clearFails(r.repo, STATE_CODES);
            lastDoing[r.repo] = dk;
            if (r.head && r.head.branch && !r.head.detached) U.lastBranch[r.repo] = r.head.branch;
          });
        }
        draw();
        return;
      }
      if (type === 'online') { var n0 = U.fails.length; U.fails = U.fails.filter(function (f) { return f.code !== 'offline'; }); if (n0 !== U.fails.length) update(); return; }
      if (type === 'moved') {
        // Diffs in windows follow their repository too.
        wins.forEach(function (x) { if (d.repos.indexOf(x.repo) >= 0) x.pane.reload(); });
        var mine = d.repos.indexOf(U.repo) >= 0;
        if (!mine) return;
        if (graph && U.view === 'graph') graph.reload();
        // With no remote known, each move reads the refs again: one added in a terminal turns Fetch, Pull and Push on (F194).
        var noRem = hasRemote(entry()) === false;
        if (U.refs[U.repo] && (U.view === 'graph' || U.tool || headMoved() || noRem)) loadRefs().then(function (r) { if (noRem && r && r.ok && hasRemote(entry()) !== false) update(); });
        if (tool) tool.reload();
        if (diffPane && U.view === 'changes') diffPane.reload();
        if (entry().doing) readConflicts(U.repo);
        return;
      }
      if (type === 'info' || type === 'stale') { if (U.layout && U.layout.indexOf('|') > 0) update(); return; }
      if (type === 'graph') { if (graph && d.repo === graph.repo) graph.update(); return; }
      if (type === 'op') {
        var op = d.op, id = op.id, opRepo = op.repo || '', mineOp = U.mine[id], end = U.onEnd[id];
        if (op.state === 'gone') { delete U.mine[id]; delete U.onEnd[id]; update(); return; }
        if (op.state === 'running') {
          // An act of the repository started (here or elsewhere): its failures go.
          if (!d.was) clearFails(opRepo);
          update();
          return;
        }
        delete U.mine[id]; delete U.onEnd[id];
        if (U.said[id]) { update(); return; }
        U.said[id] = 1;
        if (end) end(op.state === 'done');
        var words = opWords(op, opRepo);
        if (op.state === 'done') {
          clearFails(opRepo);
          if (mineOp || d.was || !op.endedAt || Date.now() - op.endedAt < 60000) toast(words);
        } else if (op.state === 'failed') {
          // Only the client that started it says its failure, with that act's own way on (Try again, Stash them…);
          // another client's operation only redraws what it changed (the list is read again).
          if (mineOp && op.error && op.error.code === 'conflict') openConflicts(opRepo);
          else if (mineOp && op.error) failed(op.error, mineOp.redo, opRepo, { act: op.act });
        } else if (op.state === 'cancelled' && mineOp) toast(op.said || 'Cancelled');
        update();
      }
    });
    var heads = {};
    function headMoved() {
      var e = entry(), k = JSON.stringify([e.head, e.upstream, e.ahead, e.behind]);
      var moved = heads[U.repo] !== k;
      heads[U.repo] = k;
      return moved;
    }

    st.setProject(project());
    U.mode = modeNow();
    draw();
    return {
      store: st,
      el: root,
      show: function () { st.setProject(project()); st.start(); draw(); },
      hide: function () { st.stop(); },
      setProject: function (alias) {
        if (alias !== st.state.project) {
          U.repo = ''; U.sel = null; U.gsel = null; U.dfile = null; U.screen = null; U.fails = []; U.mine = {}; U.onEnd = {}; U.mfilled = {}; U.kept = {}; U.conflicts = {}; U.full = false; U.tool = null; U.toolBack = false; U.picks = []; U.refs = {}; U.refsAsked = {};
          U.amend = {}; U.amendAt = {}; U.busy = {};
          closeWins();
        }
        st.setProject(alias); draw();
      },
      event: function (name, data) { st.event(name, data); },
      openFile: function (path, how, at) {
        // From Files: "Open in Git" (its diff), "File history" (G13) and "Blame" (G14); from Cru: a changed file's diff.
        var l = list();
        var repo = '', file = path;
        if (at && at.repo != null && at.file) { repo = at.repo; file = at.file; }
        else {
          if (l) l.repos.forEach(function (r) { if (r.repo && (path === r.repo || path.indexOf(r.repo + '/') === 0) && r.repo.length > repo.length) repo = r.repo; });
          file = repo ? path.slice(repo.length + 1) : path;
        }
        if (repo !== U.repo) selectRepo(repo);
        if (how === 'history' || how === 'blame') { openTool({ kind: how, file: file }); return; }
        U.tool = null;
        U.view = 'changes';
        var inf = infoOf(repo), f = inf && (inf.files || []).filter(function (x) { return x.file === file; })[0];
        go('openDiff', f || { file: file, staged: false, status: 'modified' });
      },
      // A worktree's Merge back… (docs/build/next-4.md C, E): the project's own compare of its branch with the
      // worktree's, in the project's repository; the compare's own Merge button then merges it, with its preview.
      compare: function (from, to) {
        if (U.repo !== '') selectRepo('');
        openTool({ kind: 'compare', from: from || 'HEAD', to: to || '' });
      },
      merge: function (ref) { if (U.repo !== '') selectRepo(''); go('merge', ref); },
      back: back,
      destroy: function () { teardown(); if (ro) ro.disconnect(); st.destroy(); root.remove(); },
      _ui: U,
    };
  }

  window.CrundiGit = {
    mount: mount,
    store: store,
    graphRow: graphRow,
    lanesWidth: lanesWidth,
    refsFromLog: refsFromLog,
    ago: ago,
    GEOMETRY: GEOMETRY,
    MENUS: MENUS,
    OLDER: OLDER,
  };
})();
