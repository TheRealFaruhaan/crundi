/**
 * crundi-worktrees.js — a project's git worktrees on the web page and the compact chat page (docs/build/next-4.md E,
 * docs/worktrees.md). window.CrundiWorktrees.
 *
 *   The data   GET /api/worktrees?project=<alias>[&since=<rev>] per project, asked only when its rows come on screen
 *              (the arrow opened, the rail's menu, the phone's sheet, the switcher), when the `worktrees` event names a
 *              project whose rows are shown, and when the window comes back. Nothing on a timer: a still screen asks
 *              nothing. A server without the capability `worktrees` is never asked.
 *   The words  one line per row ("3 changed", "↑2 ↓1", "folder gone"), its tooltip in words with who made it and
 *              where, and the groups (Factory runs, Collaborators, PCs) as every client orders them (next-4.md B).
 *   Dialogs    New worktree…, Remove… (what is in the way, or what would be lost, then the branch as a tick) and
 *              Clean up (what only a gone detached one holds is said first). Merge back is the Git tab's own compare
 *              and merge: the page opens them.
 *
 * Plain script outside webapp-html.js (that file is one template literal). Styles: src/design-system/shell.css (shl-wt).
 *
 *   CrundiWorktrees.store(opts) -> { enabled(), get(project), error(project), load(project, fresh), event(data),
 *                                    awake(projects), row(alias), rows(project), parentOf(alias), forget(project) }
 *     opts: apiFetch(path, init), caps() -> string[] | null, changed(project), shown(project) -> bool
 *   CrundiWorktrees.words: line(row), tip(row) (the menu's line), tipFull(row) (with the name, a tooltip), lineParts(row), label(row), groups(rows), kindLabel(kind), folderName(b)
 *   CrundiWorktrees.newWorktree(ctx, project, body) / remove(ctx, row) / cleanUp(ctx, project, body)
 *     ctx: apiFetch, toast(msg, kind), store, opened(alias) (after create: open it), done(project)
 */
(function () {
  'use strict';

  var KINDS = {
    factory: { label: 'Factory runs', icon: 'factory', one: 'Factory run' },
    collaborator: { label: 'Collaborators', icon: 'users', one: 'Collaborator' },
    worker: { label: 'PCs', icon: 'monitor', one: 'PC' },
  };
  var GROUPED = ['factory', 'collaborator', 'worker'];

  function enc(s) { return encodeURIComponent(String(s == null ? '' : s)); }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }

  // ═══ The words (the same on every client: docs/build/next-4.md E) ═══

  /** The folder a branch gets (next-4.md C), for the New worktree form's "it will go in": the server's rule. */
  function folderName(branch) {
    var n = String(branch || '').replace(/[^A-Za-z0-9._-]/g, '-').replace(/-+/g, '-').replace(/^[.-]+|[.-]+$/g, '');
    n = n.slice(0, 60).replace(/[.-]+$/, '');
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(n)) n += '-1';
    return n || 'worktree';
  }

  /** What a row shows after its name, in mono: "3 changed", "↑2 ↓1", "folder gone", "locked". */
  function line(row) {
    return lineParts(row).map(function (x) { return x.text; }).join('');
  }
  /**
   * The same line in parts, for a row short of room (the shared look): it gives up ahead/behind first (part 'ab'),
   * then the word "changed" (part 'word'; the number stays), then the name is cut. -> [{ text, part }]
   */
  function lineParts(row) {
    if (!row) return [];
    if (row.state === 'gone') return [{ text: 'folder gone', part: '' }];
    var out = [];
    var sep = function (part) { if (out.length) out.push({ text: ' · ', part: part || '' }); };
    if (row.error) out.push({ text: 'unreadable', part: '' });
    if (row.changes) { sep(); out.push({ text: String(row.changes), part: '' }, { text: ' changed', part: 'word' }); }
    var ab = [];
    if (row.ahead) ab.push('↑' + row.ahead);
    if (row.behind) ab.push('↓' + row.behind);
    if (ab.length) { var had = out.length; sep('ab'); out.push({ text: ab.join(' '), part: had ? 'ab' : '' }); }
    if (row.doing) { sep(); out.push({ text: row.doing, part: '' }); }
    if (row.locked && !out.length) out.push({ text: 'locked', part: '' });
    return out;
  }

  /** Who made it, in words. */
  function maker(row) {
    var o = row.owner || {};
    if (row.kind === 'factory') return o.label ? 'Factory run ' + o.label : 'A factory run';
    if (row.kind === 'collaborator') return o.label ? o.label + '’s, a collaborator' : 'A collaborator’s';
    if (row.kind === 'worker') return o.label ? 'From ' + o.label : 'From a PC';
    if (row.kind === 'crundi') return 'Made in Crundi';
    return 'Made by hand';
  }

  /**
   * The menu's one line (the shared look: it does not repeat the title): its state in words, who made it and where.
   * "No changes · 2 commits ahead of dev · Made by hand · ~/src/harbour-upload". tipFull() puts the name first, for a
   * row's tooltip.
   */
  /** A gone detached row's commits only it holds: "it alone holds 2 commits", or, when git could not count them (loose null), that it may. */
  function looseWords(row, before, after) {
    if (!row || row.state !== 'gone') return '';
    if (row.loose > 0) return before + 'it alone holds ' + plural(row.loose, 'commit') + after;
    if (row.loose == null && row.detached) return before + 'it may alone hold commits: git could not count them' + after;
    return '';
  }

  function tip(row) {
    if (!row) return '';
    var parts = [];
    if (row.state === 'gone') parts.push('Its folder is gone; Clean up forgets it' + looseWords(row, ' (', ')'));
    else {
      // As the PC client says it (Director, step 3): "3 changed files".
      parts.push(row.changes ? plural(row.changes, 'changed file') : 'No changes');
      if (row.ahead) parts.push(plural(row.ahead, 'commit') + ' ahead of ' + (row.against || 'its upstream'));
      if (row.behind) parts.push(plural(row.behind, 'commit') + ' behind ' + (row.against || 'its upstream'));
      if (row.doing) parts.push('A ' + row.doing + ' under way');
      if (row.locked) parts.push('Locked' + (row.lockReason ? ': ' + row.lockReason : ''));
      if (row.error) parts.push('Git could not read it');
    }
    parts.push(maker(row));
    if (row.project) parts.push('The project ' + row.project + ' of its own');
    parts.push(row.short || row.dir || '');
    return parts.filter(Boolean).join(' · ');
  }
  function tipFull(row) {
    if (!row) return '';
    var name = row.branch || (row.detached ? 'Detached at ' + row.name : row.name);
    return name + ' · ' + tip(row);
  }

  /** The name a row shows: the branch, or in a group the run's name, the person, "PC · chat"; else the short commit. */
  function label(row) {
    if (!row) return '';
    if (row.state !== 'gone' && GROUPED.indexOf(row.kind) >= 0 && row.owner && row.owner.label) return row.owner.label;
    return row.branch || row.name || row.id;
  }

  function kindLabel(kind) { return (KINDS[kind] || {}).label || ''; }
  function kindIcon(kind) { return (KINDS[kind] || {}).icon || 'git-branch'; }

  /**
   * The rows as every client shows them (next-4.md B, E), in the PC's and Android's order (order_of in
   * native-v2/crates/core/src/worktrees.rs; Director, F99): Crundi's and by hand first by name, a group per kind
   * (Factory runs, Collaborators, PCs) with its count, its rows by the title shown and then by name, then the gone
   * ones by name. Names are compared lower-cased with < and >, not localeCompare, so "a-b", "a/b", Cyrillic and
   * Arabic land where they do on the PC. Worked out once per list read (the rows array the server sent), not per
   * draw. -> { own: [], groups: [{ kind, label, icon, rows }], gone: [] }
   */
  var grouped = typeof WeakMap === 'function' ? new WeakMap() : null;
  function lower(s) { return String(s == null ? '' : s).toLowerCase(); }
  function byKeys(keys) {
    return function (a, b) {
      for (var i = 0; i < keys.length; i++) { var x = keys[i](a), y = keys[i](b); if (x < y) return -1; if (x > y) return 1; }
      return 0;
    };
  }
  function groups(rows) {
    rows = rows || [];
    if (grouped && grouped.has(rows)) return grouped.get(rows);
    var own = [], gone = [], by = {};
    rows.forEach(function (r) {
      if (r.state === 'gone') gone.push(r);
      else if (GROUPED.indexOf(r.kind) >= 0) (by[r.kind] = by[r.kind] || []).push(r);
      else own.push(r);
    });
    var name = function (r) { return lower(r.name); };
    var byName = byKeys([name]), byTitle = byKeys([function (r) { return lower(label(r)); }, name]);
    own.sort(byName); gone.sort(byName);
    var out = [];
    GROUPED.forEach(function (k) { if (by[k]) out.push({ kind: k, label: KINDS[k].label, icon: KINDS[k].icon, rows: by[k].sort(byTitle) }); });
    var g = { own: own, groups: out, gone: gone };
    if (grouped && typeof rows === 'object') grouped.set(rows, g);
    return g;
  }

  // ═══ The data ═══

  function store(opts) {
    var cache = {};      // project -> { body, rev, dirty, inflight, error }
    var byAlias = {};    // worktree alias -> { project, row }
    function caps() { try { return opts.caps ? opts.caps() : null; } catch (e) { return null; } }
    function enabled() { var c = caps(); return !!(c && c.indexOf('worktrees') >= 0); }
    function index(project, body) {
      Object.keys(byAlias).forEach(function (a) { if (byAlias[a].project === project) delete byAlias[a]; });
      ((body && body.worktrees) || []).forEach(function (r) { byAlias[String(r.alias).toLowerCase()] = { project: project, row: r }; });
    }
    // What a read asks for: every row ('all'), or the worktrees whose own event came ({ alias: true }); a read
    // under way when another is asked for is followed by that one when it lands (review F48), never dropped.
    function want(c, only) {
      if (!only || c.want === 'all') { c.want = 'all'; return; }
      c.want = c.want || {};
      c.want[String(only).toLowerCase()] = true;
    }
    function load(project, fresh, only) {
      var p = String(project || '').toLowerCase();
      if (!p || !enabled()) return Promise.resolve(null);
      var c = cache[p] || (cache[p] = { body: null, rev: '', dirty: true, inflight: null, error: '', want: null, again: false });
      // `only` asks for that worktree; a fresh read without it, or a first one, for every row. An event's own ask
      // (want, from event()) is kept when it then calls load().
      var ask = function () { if (only) want(c, only); else if (fresh || !c.want) want(c, null); };
      if (c.inflight) {
        // Asked during a read: read again after it, for what was asked now.
        if (fresh || c.dirty) { c.again = true; ask(); }
        return c.inflight;
      }
      if (c.body && !c.dirty && !fresh) return Promise.resolve(c.body);
      ask();
      // One worktree (its event, its menu): the server reads that one again and keeps the others' (F50, F51).
      var w = c.want && c.want !== 'all' ? Object.keys(c.want) : null;
      var one = c.body && w && w.length === 1 ? w[0] : '';
      c.want = null;
      // This read covers what was asked until now; only what is asked during it (fresh, an event) reads again after.
      c.dirty = false;
      var q = '/api/worktrees?project=' + enc(p) + (c.body && c.rev ? '&since=' + enc(c.rev) : '') + (one ? '&worktree=' + enc(one) : '');
      var after = function (v) {
        if (!c.again) return v;
        c.again = false; c.dirty = true;
        return load(p, true, c.want && c.want !== 'all' && Object.keys(c.want).length === 1 ? Object.keys(c.want)[0] : '');
      };
      c.inflight = Promise.resolve().then(function () { return opts.apiFetch(q); }).then(function (r) { return r.json(); }).then(function (d) {
        c.inflight = null;
        c.dirty = false;
        if (!d || !d.ok) { var was = c.error; c.error = (d && d.error) || 'The worktrees could not be read'; if (was !== c.error) opts.changed(p); return after(c.body); }
        var had = c.error; c.error = '';
        c.rev = d.rev || '';
        if (d.same) { if (had) opts.changed(p); return after(c.body); }
        c.body = d;
        index(p, d);
        opts.changed(p);
        return after(d);
      }, function (e) {
        c.inflight = null;
        c.dirty = false;
        c.error = (e && e.message) || 'The worktrees could not be read';
        opts.changed(p);
        return after(c.body);
      });
      return c.inflight;
    }
    return {
      enabled: enabled,
      get: function (project) { var c = cache[String(project || '').toLowerCase()]; return (c && c.body) || null; },
      error: function (project) { var c = cache[String(project || '').toLowerCase()]; return (c && c.error) || ''; },
      loading: function (project) { var c = cache[String(project || '').toLowerCase()]; return !!(c && c.inflight && !c.body); },
      load: load,
      // The `worktrees` event { project, rev, worktree? }: a rev this page has is nothing new; else asked again if its
      // rows show (only the one it names, when it names one). One that comes during a read is read after it (F48).
      event: function (d) {
        var p = String((d && d.project) || '').toLowerCase();
        var c = cache[p];
        if (!c) return false;
        if (d.rev && c.rev === d.rev && !c.dirty && !c.inflight) return true;
        if (c.inflight) { c.again = true; want(c, d.worktree); return true; }
        c.dirty = true;
        want(c, d.worktree);
        if (opts.shown && opts.shown(p)) load(p);
        return true;
      },
      // The window came back: what is on screen is asked again (since= keeps it small).
      awake: function (projects) { (projects || []).forEach(function (p) { var c = cache[String(p).toLowerCase()]; if (c) { c.dirty = true; load(p); } }); },
      row: function (alias) { var x = byAlias[String(alias || '').toLowerCase()]; return x ? x.row : null; },
      rows: function (project) { var c = cache[String(project || '').toLowerCase()]; return (c && c.body && c.body.worktrees) || []; },
      parentOf: function (alias) { var x = byAlias[String(alias || '').toLowerCase()]; return x ? x.project : ''; },
      forget: function (project) { var p = String(project || '').toLowerCase(); delete cache[p]; index(p, null); },
    };
  }

  // ═══ The dialogs ═══

  var DS = function () { return window.CrundiDS; };

  async function post(ctx, body) {
    var r = await ctx.apiFetch('/api/worktrees/do', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    var d = null;
    try { d = await r.json(); } catch (e) { d = null; }
    return d || { ok: false, error: 'The server did not answer' };
  }

  /** New worktree…: the branch (typed, or one of the list), From (HEAD), and the folder it will get. */
  async function newWorktree(ctx, project, body) {
    var D = DS();
    if (!D) return;
    var list = body || ctx.store.get(project) || null;
    var root = (list && list.root) || '~/crundi-project-worktrees/' + project;
    var taken = ((list && list.worktrees) || []).map(function (r) { return String(r.dir || '').split(/[\\/]/).pop().toLowerCase(); });
    var where = function (b) {
      var n = folderName(b), k = n, i = 2;
      while (taken.indexOf(k.toLowerCase()) >= 0) k = n + '-' + (i++);
      return root.replace(/\/$/, '') + '/' + k;
    };
    // Branches to choose from: the project's own that no folder has checked out (the Git tab's list).
    var branches = [];
    try {
      var r = await ctx.apiFetch('/api/git/refs?project=' + enc(project));
      var g = await r.json();
      if (g && g.ok) branches = (g.branches || []).filter(function (b) { return !b.current && !b.worktree; }).map(function (b) { return b.name; }).slice(0, 12);
    } catch (e) { branches = []; }
    var made = null;
    var rootSaid = 'In ' + root.replace(/\/$/, '') + '/';
    await D.form({
      title: 'New worktree', okLabel: 'Create', okIcon: 'git-branch', required: 'branch',
      intro: 'A folder of its own on another branch, for work beside the project. It opens like a project.',
      // Under Branch, the real folder as it is typed (the shared look, docs/build/next-4.md E); From empty is HEAD.
      fields: [
        { name: 'branch', label: 'Branch', value: '', placeholder: 'login-page', mono: true, desc: rootSaid },
        { name: 'from', label: 'From', value: '', placeholder: 'HEAD', mono: true, desc: 'A branch, tag or commit; HEAD when empty' },
      ],
      extra: function () {
        var box = document.createElement('div');
        box.className = 'shl-wt-new';
        if (branches.length) {
          var chips = document.createElement('div');
          chips.className = 'shl-wt-new__chips';
          chips.setAttribute('aria-label', 'Branches no folder has');
          branches.forEach(function (b) {
            var c = document.createElement('button');
            c.type = 'button';
            c.className = 'ds-chip shl-wt-new__chip';
            c.textContent = b;
            c.title = 'Use ' + b;
            c.addEventListener('click', function () {
              var form = box.closest('form'), i = form && form.elements.branch;
              if (i) { i.value = b; i.dispatchEvent(new Event('input', { bubbles: true })); i.focus(); }
            });
            chips.appendChild(c);
          });
          box.appendChild(chips);
        }
        setTimeout(function () {
          var form = box.closest('form'), i = form && form.elements.branch;
          if (!i) return;
          var wrap = i.closest('.ds-dlg__f');
          var d = wrap ? wrap.querySelector(':scope > .ds-dlg__d') : null;
          if (d) d.classList.add('shl-wt-new__at');
          // The chips go right under Branch's line.
          if (branches.length && wrap) wrap.appendChild(box);
          var said = function () { var v = i.value.trim(); var t = v ? 'In ' + where(v) : rootSaid; if (d && d.textContent !== t) d.textContent = t; };
          i.addEventListener('input', said);
          said();
        }, 0);
        return box;
      },
      onOk: async function (v) {
        var fromV = String(v.from || '').trim();
        var d = await post(ctx, { act: 'create', project: project, branch: v.branch.trim(), from: fromV && fromV !== 'HEAD' ? fromV : undefined });
        if (!d.ok) return { ok: false, error: d.error || 'The worktree could not be made', field: d.code === 'bad-ref' || d.code === 'checked-out-elsewhere' ? 'branch' : undefined };
        made = d.worktree;
        return true;
      },
    });
    if (!made) return null;
    ctx.store.load(project, true);
    if (ctx.toast) ctx.toast('Made ' + (made.branch || made.name) + ' in ' + (made.short || made.dir));
    if (ctx.opened) ctx.opened(made.alias, made);
    return made;
  }

  function bytes(n) {
    n = Number(n) || 0;
    if (n < 1024) return n + ' B';
    var u = ['KB', 'MB', 'GB', 'TB'], i = -1;
    do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
    return (n >= 100 ? Math.round(n) : Math.round(n * 10) / 10) + ' ' + u[i];
  }

  /**
   * What Remove says is lost (review F52): changes in no commit, commits no branch holds, or both; nothing at all.
   * `files`: the rows of files that would go (changes and ignored ones); `commits`: the commits only it holds.
   */
  function loseWords(files, commits) {
    if (files && commits) return 'Its changes are lost, they are in no commit, and so ' + (commits === 1 ? 'is ' : 'are ') + plural(commits, 'commit') + ' no branch holds.';
    if (commits) return (commits === 1 ? 'A commit no branch holds is' : plural(commits, 'commit') + ' no branch holds are') + ' lost with it.';
    if (files) return 'Its changes are lost: they are in no commit.';
    return 'Nothing in it is lost. Its folder goes; the branch stays unless you tick it below.';
  }

  /**
   * A busy entry as the refusal lists it (review F53): "Terminal Shell", but never "Chat Chat (new)": the kind word
   * goes when the title already starts with it.
   */
  function busyName(b) {
    var kind = b.kind === 'service' ? 'Service' : b.kind === 'terminal' ? 'Terminal' : b.kind === 'process' ? 'Program' : 'Chat';
    var t = String(b.title || b.id || '');
    return t.toLowerCase().indexOf(kind.toLowerCase()) === 0 ? t : kind + ' ' + t;
  }

  /** The server's preview as the shared question shows it (CrundiDS.ask: files, commits, a note). */
  function askOf(p, row) {
    var name = (row && (row.branch || row.name)) || p.branch || 'this worktree';
    var files = (p.changes || []).map(function (c) {
      if (c.status === 'in-progress') return { file: 'A ' + (c.doing || 'merge') + ' under way', icon: 'git-merge' };
      return { file: c.file + (c.repo ? '  (a repository of its own)' : ''), status: c.status, size: c.files ? plural(c.files, 'file') : '' };
    });
    var folders = {};
    (p.ignoredFolders || []).forEach(function (x) { folders[x.file] = x; });
    (p.ignored || []).forEach(function (f) {
      var fo = folders[f];
      files.push({ file: f, icon: 'eye-off', size: fo ? plural(fo.files, 'file') + ', ' + bytes(fo.bytes) + (fo.capped ? '+' : '') : '' });
    });
    var lose = files.length || (p.loose || []).length;
    // Build folders (node_modules and the like) are listed with their size: they go, and are made again when needed.
    (p.skipped || []).forEach(function (x) { files.push({ file: x.file, icon: 'package', size: x.bytes != null ? bytes(x.bytes) + (x.capped ? '+' : '') + ', made again when needed' : 'made again when needed' }); });
    // The shared words (docs/build/next-4.md E, the PC client's first pictures).
    var notes = [];
    if (p.closed) notes.push(plural(p.closed, 'closed chat') + ' go' + (p.closed === 1 ? 'es' : '') + ' with it.');
    (p.services || []).forEach(function (n) { notes.push('Its service ' + n + ' is deleted.'); });
    return {
      title: 'Remove ' + name + '?',
      body: loseWords(files.length, (p.loose || []).length + (p.moreLoose || 0)),
      files: files, moreFiles: (p.moreChanges || 0) + (p.moreIgnored || 0),
      // A submodule's own commits (sub: its path) say which one holds them.
      commits: (p.loose || []).map(function (c) { return c.sub ? Object.assign({}, c, { subject: c.subject + ' (in ' + c.sub + ')' }) : c; }), moreCommits: p.moreLoose || 0,
      note: notes.join(' '),
      confirm: lose ? 'Remove and lose them' : 'Remove',
      danger: !!lose,
    };
  }

  /** What stands in the way, as the shared form shows it with no button but Close. */
  async function refused(p, row) {
    var D = DS();
    var intro = document.createElement('div');
    var t = document.createElement('p');
    t.className = 'ds-dlg__p';
    var why = String(p.reason || p.error || 'It cannot be removed now');
    t.textContent = why.charAt(0).toUpperCase() + why.slice(1) + (/[.!?]$/.test(why) ? '' : '.');
    intro.appendChild(t);
    if ((p.busy || []).length) {
      var ul = document.createElement('div');
      ul.className = 'ds-lose';
      p.busy.forEach(function (b) {
        var r = document.createElement('div');
        r.className = 'ds-lose__r';
        var n = document.createElement('span');
        n.className = 'ds-lose__n';
        n.textContent = busyName(b);
        r.appendChild(n);
        ul.appendChild(r);
      });
      intro.appendChild(ul);
    }
    await D.form({ title: 'Remove ' + ((row && (row.branch || row.name)) || 'worktree'), intro: intro, noOk: true, cancel: 'Close', fields: [] });
  }

  /** Remove…: what is in the way, or what would be lost, listed; then Remove; the branch as a tick. */
  async function remove(ctx, row) {
    var D = DS();
    if (!D || !row) return false;
    var p;
    try { p = await (await ctx.apiFetch('/api/worktrees/remove?alias=' + enc(row.alias))).json(); } catch (e) { p = null; }
    if (!p || !p.ok) { if (ctx.toast) ctx.toast((p && p.error) || 'Could not read what removing it would do', 'error'); return false; }
    if (!p.can) { await refused(p, row); return false; }
    var cur = p;
    var tick = null;
    var extra = null;
    var drawTick = function (q) {
      if (!q.branch || q.branch === q.into) return null;
      var c = document.createElement('label');
      c.className = 'ds-check shl-wt-rm__branch';
      var i = document.createElement('input');
      i.type = 'checkbox'; i.className = 'ds-check__input'; i.checked = !!q.merged;
      var b = document.createElement('span'); b.className = 'ds-check__box'; b.innerHTML = D.ic ? D.ic('check') : '';
      var t = document.createElement('span'); t.className = 'ds-check__t';
      var into = q.into || 'the project’s branch';
      t.textContent = 'Also delete the branch ' + q.branch + (q.merged ? '' : q.unmerged ? ': ' + plural(q.unmerged, 'commit') + ' not merged into ' + into : ': commits that may not be in ' + into);
      if (q.merged) { var d = document.createElement('span'); d.className = 'ds-dlg__d'; d.textContent = 'Everything on it is in ' + into; t.appendChild(d); }
      c.appendChild(i); c.appendChild(b); c.appendChild(t);
      tick = i;
      return c;
    };
    extra = document.createElement('div');
    var tk = drawTick(p);
    if (tk) extra.appendChild(tk);
    var lose = function (q) { return !!((q.changes || []).length || (q.ignored || []).length || (q.loose || []).length); };
    var gone = false, went = false;
    await D.ask(askOf(p, row), {
      extra: extra,
      icon: 'trash',
      onOk: async function () {
        var del = tick && tick.checked ? (cur.merged ? true : 'unmerged') : false;
        var d = await post(ctx, { act: 'remove', alias: row.alias, force: lose(cur), token: cur.token, deleteBranch: del });
        if (d.ok) { gone = d; return true; }
        // It went away while the dialog was open (removed elsewhere, its folder gone): said, Close only, and its
        // project opened if it was the open one (as when it goes while open).
        if (d.code === 'gone' || d.code === 'not-found' || (d.preview && d.preview.code === 'gone')) { went = true; return { final: 'That worktree is gone: there is nothing left to remove' }; }
        // Asked again (stale, confirm, unmerged: each with the server's new preview): the whole list, the title and the
        // tick are drawn again from it (the tick as a new one: off unless merged), so the next press sends only what
        // was shown, with the new token.
        var again = { stale: 'What would be lost changed since it was listed. Check it again', confirm: 'There is now something to lose. Check it again', unmerged: 'Its branch now has commits not merged. Check the tick again' };
        if (again[d.code] && d.preview) {
          if (d.preview.can === false) return { ok: false, error: d.preview.reason || d.error || 'It cannot be removed now' };
          cur = d.preview;
          extra.innerHTML = '';
          var t2 = drawTick(cur);
          if (t2) extra.appendChild(t2);
          return { stale: true, preview: Object.assign(askOf(cur, row), { staleWords: again[d.code] }) };
        }
        return { ok: false, error: d.error || 'It could not be removed' };
      },
    });
    if (went) { ctx.store.load(ctx.projectOf ? ctx.projectOf(row.alias) : '', true); if (ctx.done) ctx.done(row.alias); return false; }
    if (!gone) return false;
    ctx.store.load(ctx.projectOf ? ctx.projectOf(row.alias) : '', true);
    if (ctx.toast) ctx.toast('Removed ' + (row.branch || row.name) + (gone.branchDeleted ? ', and its branch' : ''));
    if (ctx.done) ctx.done(row.alias);
    return true;
  }

  /** Clean up: forgets the gone ones; one that alone holds commits is said first, and kept unless the person agrees. */
  async function cleanUp(ctx, project, body) {
    var D = DS();
    if (!D) return;
    var list = body || ctx.store.get(project) || {};
    var gone = (list.worktrees || []).filter(function (r) { return r.state === 'gone' && !r.locked; });
    // loose null on a detached one: git could not count its commits, so it may hold some and is asked about too.
    var unknown = function (r) { return r.loose == null && r.detached; };
    var holding = gone.filter(function (r) { return r.loose > 0 || unknown(r); });
    var force = false;
    if (holding.length) {
      var lose = holding.reduce(function (n, r) { return n + (r.loose > 0 ? r.loose : 0); }, 0);
      var notCounted = holding.filter(unknown).length;
      var what = lose && notCounted ? plural(lose, 'commit') + ' or more' : lose ? plural(lose, 'commit') : 'commits git could not count';
      var yes = await D.ask({
        title: 'Clean up ' + plural(gone.length, 'worktree') + '?',
        body: 'Their folders are gone. ' + (holding.length === 1 ? holding[0].name + ' was detached and ' + (lose ? 'alone holds ' : 'may alone hold ') : plural(holding.length, 'of them was', 'of them were') + ' detached and ' + (lose ? 'alone hold ' : 'may alone hold ')) + what + ', which would be lost.',
        // Each one named with what it holds, as both apps list them (review F96): nothing goes without its count said.
        items: holding.map(function (r) { return { name: r.name, note: r.loose > 0 ? plural(r.loose, 'commit') : 'commits git could not count' }; }),
        confirm: 'Clean up and lose them', danger: true,
      }, { alt: { label: 'Keep those', run: async function () { force = 'keep'; return true; } } });
      if (!yes) return;
      force = yes === 'alt' ? false : true;
    }
    // Forced, only the ones the person was shown and agreed to (review F58): one gone since the list was read and
    // holding commits is kept by the server, and said.
    var d = await post(ctx, { act: 'prune', project: project, force: force === true ? holding.map(function (r) { return r.alias; }) : false });
    if (!d.ok) { if (ctx.toast) ctx.toast(d.error || 'Could not clean up', 'error'); return; }
    ctx.store.load(project, true);
    if (ctx.toast) ctx.toast(cleanedWords(d));
  }

  /** Clean up's answer in words: what was forgotten, what went with it (closed chats, services), what was kept. */
  function cleanedWords(d) {
    var n = (d.cleared || []).length, k = (d.kept || []).length;
    // A kept one with loose null: git could not count its commits, so it may hold some.
    var maybe = (d.kept || []).some(function (x) { return x.loose == null; });
    var holds = function (one) { return maybe ? 'may alone hold' : one ? 'alone holds' : 'alone hold'; };
    var with_ = [];
    if (d.closed) with_.push(plural(d.closed, 'closed chat'));
    if ((d.services || []).length) with_.push(d.services.length === 1 ? 'its service ' + d.services[0] : plural(d.services.length, 'service'));
    var said = n ? 'Forgot ' + plural(n, 'gone worktree') + (with_.length ? ', with ' + with_.join(' and ') : '') : '';
    var kept = k ? (n ? 'kept ' : 'Kept ') + (k === 1 && d.kept[0].name ? d.kept[0].name : plural(k, 'worktree')) + ', which ' + holds(k === 1) + ' commits' + (n ? '' : ': Clean up asks about it next time') : '';
    return said && kept ? said + '; ' + kept : said || kept || 'Nothing to clean up';
  }

  window.CrundiWorktrees = {
    store: store,
    words: { line: line, lineParts: lineParts, tip: tip, looseWords: looseWords, cleanedWords: cleanedWords, loseWords: loseWords, busyName: busyName, tipFull: tipFull, label: label, maker: maker, groups: groups, kindLabel: kindLabel, kindIcon: kindIcon, folderName: folderName, bytes: bytes },
    newWorktree: newWorktree,
    remove: remove,
    cleanUp: cleanUp,
    _: { askOf: askOf },
  };
})();
