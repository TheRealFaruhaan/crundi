/**
 * crundi-settings-store.js — Settings' pages for things kept as files: Skills, and Backup and restore
 * (docs/design-system.md, Patterns, Settings; docs/build/redesign-7c.md 2.1). Adds them to crundi-settings.js.
 *
 *   CrundiSettings.backupNotice(ctx) -> { put(state) }   "a backup is due" over any tab, in ctx.host (the page's .shl-notices).
 *   CrundiSettings.backupPhase(running)                  what a run is doing, in words
 */
(function () {
  'use strict';
  var S = window.CrundiSettings;
  if (!S) return;
  var K = S.kit, h = K.h, row = K.row, card = K.card, part = K.part, words = K.words, btn = K.btn, tool = K.tool, toggle = K.toggle, put = K.put, swap = K.swap, why = K.why;
  function DS() { return window.CrundiDS; }
  function bytes(n) { n = Number(n) || 0; var u = ['B', 'KB', 'MB', 'GB', 'TB'], i = 0; while (n >= 1000 && i < u.length - 1) { n /= 1024; i++; } return (i && n < 10 ? n.toFixed(1) : Math.round(n)) + ' ' + u[i]; }
  function query(o) { var q = new URLSearchParams(); Object.keys(o).forEach(function (k) { if (o[k] !== undefined && o[k] !== null && o[k] !== '') q.set(k, o[k]); }); return q.toString(); }

  // ═══ Claude › Skills ═══
  //
  // A skill is a folder with a SKILL.md, read by Claude Code from the home directory (every project) and from each project.
  // The page is a view of those folders: the list, then a skill, then one of its files, each a step further in.

  var target = 'global';      // where the last one was added
  S.add({
    id: 'skills', group: 'Claude', title: 'Skills', icon: 'book',
    render: function (p) {
      var A = p.api, data = null, link = false, synced = false, dirty = null, turn = 0;     // turn: the step asked for last; an answer to an earlier one is let go
      p.dirty(function () { return dirty ? dirty() : false; });
      function scopes() { return (data.scopes || []).map(function (x) { return [x.id, x.label]; }); }
      function scopeName(id) { var x = (data.scopes || []).filter(function (y) { return y.id === id; })[0]; return id === 'synced' ? 'your Claude account' : x ? x.label : id; }
      function full(sk) { return { scope: sk.scope, name: sk.name }; }
      async function upload(path, file) { return (await A.raw(path, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file })).json(); }
      async function save(url, name) {
        try {
          var r = await A.raw(url);
          if (!r.ok) { var m = null; try { m = (await r.json()).error; } catch (e) { m = ''; } throw new Error(m || 'Could not download it'); }
          var a = h('a'); a.href = URL.createObjectURL(await r.blob()); a.download = name;
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
        } catch (err) { p.ctx.toast(why(err), 'error'); }
      }
      function choose(accept) {
        return new Promise(function (done) { var i = h('input'); i.type = 'file'; if (accept) i.accept = accept; i.addEventListener('change', function () { done(i.files && i.files[0]); }); i.click(); });
      }
      async function read() { data = A.ok(await A.get('/api/skills', 'skills')); if (!(data.scopes || []).some(function (x) { return x.id === target; })) target = 'global'; }
      /** Read again, then the list, a skill, or a file of it. */
      async function go(sk, file) { var me = ++turn; try { await read(); } catch (err) { if (!p.gone) p.ctx.toast(why(err), 'error'); return; } if (p.gone || me !== turn) return; if (sk) skill(sk, file); else list(); }
      function installed(d) {
        var n = d.installed.map(function (x) { return x.name; });
        p.ctx.toast('Installed ' + (n.length === 1 ? n[0] : n.length + ' skills') + '. New chats have ' + (n.length === 1 ? 'it' : 'them') + '.', 'success');
        if (d.dropped && d.dropped.length) p.ctx.toast('Left out: ' + d.dropped.join(', '), 'error');
        return go(n.length === 1 ? { scope: d.installed[0].scope, name: n[0] } : null);
      }
      function replace(names, scope) {
        var many = names.length > 1;
        return DS().ask({ title: many ? 'Replace ' + names.length + ' skills?' : 'Replace ' + names[0] + '?', body: (many ? names.join(', ') + ' are' : 'It is') + ' already in ' + scopeName(scope) + '. Every file in ' + (many ? 'them' : 'it') + ' is removed first.', confirm: 'Replace', danger: true });
      }

      // Adding one: from this device, from a link, or an empty one.
      async function fromFile() {
        var v = await DS().form({ title: 'Upload a skill', okLabel: 'Choose a file', intro: 'A .zip or .skill archive with one or more skills, or a single SKILL.md. Up to ' + bytes((data.limits || {}).upload || 52428800) + '.', fields: [{ name: 'to', kind: 'select', label: 'Add to', options: scopes(), value: target }] });
        if (!v) return;
        target = v.to;
        var f = await choose('.zip,.skill,.md,application/zip');
        if (!f) return;
        if (data.limits && f.size > data.limits.upload) { p.ctx.toast('That file is too large: the limit is ' + bytes(data.limits.upload), 'error'); return; }
        send({ file: f, scope: target });
      }
      async function send(q) {
        var d;
        try { d = await upload('/api/skills/upload?' + query({ scope: q.scope, filename: q.file.name, name: q.name, overwrite: q.over ? '1' : '' }), q.file); } catch (err) { d = { ok: false, error: why(err) }; }
        if (d.ok) return installed(d);
        if (d.conflict) { if (await replace(d.existing, q.scope)) return send(Object.assign({}, q, { over: true })); return; }
        if (d.needsName) {
          var v = await DS().form({ title: 'Name the skill', okLabel: 'Install', required: 'name', intro: 'The upload does not say what it is called.', fields: [NAME('')] });
          if (v) return send(Object.assign({}, q, { name: v.name }));
          return;
        }
        p.ctx.toast(d.error || 'Could not install it', 'error');
      }
      function NAME(value, label) { return { name: 'name', label: label || 'Name', value: value, placeholder: 'skill-name', mono: true, desc: 'Lowercase letters, digits and hyphens.', check: function (v) { return v.length > 64 ? 'At most 64 letters' : ''; } }; }
      function fresh() {
        var made = null;
        return DS().form({ title: 'New skill', okLabel: 'Create', required: 'name', fields: [NAME(''), { name: 'description', kind: 'area', rows: 3, label: 'What it does and when to use it', desc: 'Claude decides by this when to use it.' }, { name: 'to', kind: 'select', label: 'Add to', options: scopes(), value: target }],
          onOk: async function (v) { target = v.to; made = A.ok(await A.post('/api/skills/create', { scope: v.to, name: v.name.trim(), description: v.description.trim() })).skill; } }).then(function (v) { if (v) go({ scope: made.scope, name: made.name }, 'SKILL.md'); });
      }
      async function fromLink() {
        var v = await DS().form({ title: 'Install from a link', okLabel: 'Install', required: 'url', intro: 'A GitHub link, or an npx skills add line. Only the skill’s files are copied: nothing from the repository is run.', fields: [{ name: 'url', label: 'Link', mono: true, placeholder: 'https://github.com/owner/repo --skill name' }, { name: 'to', kind: 'select', label: 'Add to', options: scopes(), value: target }] });
        if (!v) return;
        target = v.to;
        take({ url: v.url.trim(), scope: v.to });
      }
      async function take(q) {
        var d;
        p.ctx.toast('Fetching it');
        try { d = await A.post('/api/skills/install-from-link', { url: q.url, scope: q.scope, skill: q.skill || '', all: !!q.all, overwrite: !!q.over }, 'installing from a link'); } catch (err) { d = { ok: false, error: why(err) }; }
        if (d.ok) return installed(d);
        if (d.conflict) { if (await replace(d.existing, q.scope)) return take(Object.assign({}, q, { over: true })); return; }
        if (d.choose) {
          var all = d.skills || [], v = await DS().form({ title: 'Which skill?', okLabel: 'Install', intro: d.error, fields: [{ name: 'skill', kind: 'radio', label: '', value: '', options: [['', 'All ' + all.length + ' of them']].concat(all.map(function (x) { return [x.name, x.name, x.description || '']; })) }] });
          if (v) return take(Object.assign({}, q, { skill: v.skill, all: !v.skill }));
          return;
        }
        p.ctx.toast(d.error || 'Could not install it', 'error');
      }

      function list() {
        turn++;
        dirty = null;
        p.clear();
        p.title('', null);
        p.tools([btn('Add', function (e, b) {
          DS().menuAt(0, 0, [{ label: 'Upload', icon: 'upload', run: fromFile }, { label: 'New', icon: 'plus', run: fresh }, { label: 'Install from a link', icon: 'git-branch', off: !link, desc: link ? '' : 'This server does not support it yet', run: fromLink }], { title: 'Add a skill', trigger: b, align: 'end' });
        }, { primary: true, icon: 'plus' })]);
        function rowOf(sk) {
          var tag = [sk.origin === 'bundled' ? 'included with Crundi' : sk.origin === 'linked' ? 'a link' : '', sk.source ? 'from GitHub' : ''].filter(Boolean).join(', ');
          return row({ label: sk.name, desc: (sk.problem ? sk.problem + '. ' : '') + (sk.description || (sk.problem ? '' : 'No description')), note: tag || (sk.more ? 'over ' + sk.files + ' files' : sk.files + (sk.files === 1 ? ' file' : ' files')), clip: true, onClick: function () { skill(full(sk)); } });
        }
        function here(id) { return data.skills.filter(function (x) { return x.scope === id; }); }
        function box(l) { var c = card(); l.forEach(function (x) { c.appendChild(rowOf(x)); }); return c; }
        (data.scopes || []).forEach(function (sc, i) {
          var l = here(sc.id);
          if (i && !l.length) return;
          p.col.appendChild(part(i ? sc.label : 'All projects', l.length ? box(l) : DS().empty({ icon: 'book', title: 'No skills yet' })));
          var t = p.col.lastChild.querySelector('.ds-sect__t'); if (t && sc.path) t.title = sc.path;
        });
        var acc = here('synced');
        if (acc.length) {
          var c = box(acc), s = h('section', 'st-part');
          s.appendChild(DS().sect({ title: 'From your Claude account', n: acc.length, open: synced, body: c, onToggle: function (o) { synced = o; } }));
          s.appendChild(c);
          p.col.appendChild(s);
        }
        p.col.appendChild(words('A skill tells Claude how to do one kind of task. A chat loads its skills when it starts: one already running keeps those it has.'));
      }

      async function skill(id, file) {
        var d, me = ++turn;
        try { d = A.ok(await A.get('/api/skills/detail?' + query(id))); } catch (err) { if (!p.gone && me === turn) p.ctx.toast(why(err), 'error'); return; }
        if (p.gone || me !== turn) return;
        var sk = data.skills.filter(function (x) { return x.scope === id.scope && x.name === id.name; })[0];
        if (!sk) { list(); return; }
        if (file) { open(sk, d, file); return; }
        dirty = null;
        p.clear();
        p.top();
        p.title(sk.name, list);
        var ro = sk.readOnly, src = sk.source, more = [
          { label: 'Copy to…', icon: 'copy', run: function () { move(sk, false); } },
          ro ? null : { label: 'Move to…', icon: 'swap', run: function () { move(sk, true); } },
          ro ? null : { label: 'Rename…', icon: 'pencil', run: function () { rename(sk); } },
          { label: 'Download', icon: 'download', run: function () { save('/api/skills/download?' + query(full(sk)), sk.name + '.zip'); } },
          sk.origin === 'user' || sk.origin === 'linked' ? '-' : null,
          sk.origin === 'user' || sk.origin === 'linked' ? { label: 'Delete', icon: 'trash', danger: true, run: function () {
            DS().ask({ title: 'Delete ' + sk.name + '?', body: 'The skill and all its files are deleted. This cannot be undone.', confirm: 'Delete', danger: true }, { icon: 'trash', onOk: async function () { A.ok(await A.post('/api/skills/delete', full(sk))); } }).then(function (yes) { if (yes) go(); });
          } } : null];
        p.tools([!ro && src && link ? btn('Update', function () { return update(sk); }, { icon: 'refresh' }) : null, tool('more', 'More for ' + sk.name, function (e, b) { DS().menuAt(0, 0, more, { title: sk.name, trigger: b, align: 'end' }); })]);
        if (sk.problem) p.col.appendChild(DS().notice({ tone: 'warn', text: sk.problem }));
        if (d.readOnlyReason) p.col.appendChild(DS().notice({ tone: 'info', icon: 'lock', text: d.readOnlyReason }));
        if (sk.description) p.col.appendChild(words(sk.description));
        if (src) {
          var kv = [{ k: 'From', v: src.repo + (src.path ? '/' + src.path : ''), copy: src.url || 'https://github.com/' + src.repo }, src.ref ? { k: 'Branch or tag', v: src.ref } : null, src.commit ? { k: 'Commit', v: src.commit.slice(0, 7), copy: src.commit } : null, src.installedAt ? { k: 'Installed', v: K.day(src.installedAt), words: true } : null];
          p.col.appendChild(part('', card(DS().kv(kv))));
        }
        var c = card();
        d.files.forEach(function (f) { c.appendChild(row({ label: f.path, value: bytes(f.size), onClick: function () { open(sk, d, f.path); } })); });
        p.col.appendChild(part('Files', c, (d.more ? 'Only the first ' + d.files.length + ' are listed. ' : '') + (d.skippedLinks ? d.skippedLinks + (d.skippedLinks === 1 ? ' link in this folder is' : ' links in this folder are') + ' not shown.' : ''), ro ? null : K.group([btn('New', function () { return newFile(sk, d); }, { sm: true, icon: 'plus' }), btn('Upload', function () { addFile(sk, d); }, { sm: true, icon: 'upload' })])));
      }
      function rename(sk) {
        var to = null;
        DS().form({ title: 'Rename ' + sk.name, okLabel: 'Rename', required: 'name', fields: [NAME(sk.name, 'New name')], onOk: async function (v) { to = A.ok(await A.post('/api/skills/rename', { scope: sk.scope, name: sk.name, to: v.name.trim() })).skill; } }).then(function (v) { if (v) go(full(to)); });
      }
      function move(sk, away) {
        var other = (data.scopes || []).filter(function (x) { return x.id !== sk.scope; })[0], to = sk.scope === 'global' || sk.scope === 'synced' ? (other ? other.id : 'global') : 'global';
        DS().form({ title: (away ? 'Move ' : 'Copy ') + sk.name, okLabel: away ? 'Move' : 'Copy', required: 'name', fields: [{ name: 'to', kind: 'select', label: 'To', options: scopes(), value: to }, NAME(sk.name, 'Under the name')] })
          .then(function (v) { if (v) transfer(sk, { to: v.to, as: v.name.trim(), move: away }); });
      }
      async function transfer(sk, q) {
        var d;
        try { d = await A.post('/api/skills/transfer', { scope: sk.scope, name: sk.name, to: q.to, as: q.as, move: q.move, overwrite: !!q.over }); } catch (err) { d = { ok: false, error: why(err) }; }
        if (d.ok) { p.ctx.toast((q.move ? 'Moved to ' : 'Copied to ') + scopeName(d.skill.scope), 'success'); return go(full(d.skill)); }
        if (d.conflict) { if (await replace(d.existing, q.to)) return transfer(sk, Object.assign({}, q, { over: true })); return; }
        p.ctx.toast(d.error || 'Could not do that', 'error');
      }
      function update(sk) {
        var d = null;
        return DS().ask({ title: 'Update ' + sk.name + '?', body: 'It is installed again from where it came from. Its files are replaced, with any change made here.', confirm: 'Update' }, { icon: 'refresh', onOk: async function () { d = A.ok(await A.post('/api/skills/update-from-source', full(sk), 'updating from a link')); } }).then(function (yes) {
          if (!yes) return;
          if (d.upToDate) { p.ctx.toast(sk.name + ' is up to date'); return; }
          p.ctx.toast('Updated ' + sk.name + (d.source && d.source.commit ? ' to ' + d.source.commit.slice(0, 7) : '') + '. New chats have it.', 'success');
          return go(full(sk));
        });
      }
      function newFile(sk, d) {
        var made = '';
        return DS().form({ title: 'New file', okLabel: 'Create', required: 'path', fields: [{ name: 'path', label: 'Path in the skill', mono: true, placeholder: 'reference/notes.md', check: function (v) { return d.files.some(function (f) { return f.path === v.trim(); }) ? 'There is one with this name' : ''; } }], onOk: async function (v) { made = A.ok(await A.post('/api/skills/file', { scope: sk.scope, name: sk.name, path: v.path.trim(), content: '' })).path; } }).then(function (v) { if (v) go(full(sk), made); });
      }
      async function addFile(sk, d) {
        var f = await choose('');
        if (!f) return;
        if (d.files.some(function (x) { return x.path === f.name; }) && !(await DS().ask({ title: 'Replace ' + f.name + '?', body: 'The skill has a file with this name.', confirm: 'Replace', danger: true }))) return;
        try { A.ok(await upload('/api/skills/file-upload?' + query({ scope: sk.scope, name: sk.name, path: f.name }), f)); p.ctx.toast('Added ' + f.name, 'success'); } catch (err) { p.ctx.toast(why(err), 'error'); return; }
        go(full(sk));
      }

      async function open(sk, d, path) {
        var f, me = ++turn;
        try { f = A.ok(await A.get('/api/skills/file?' + query({ scope: sk.scope, name: sk.name, path: path }))); } catch (err) { if (!p.gone && me === turn) p.ctx.toast(why(err), 'error'); return; }
        if (p.gone || me !== turn) return;
        p.clear();
        p.top();
        var edit = !f.binary && !f.readOnly, was = f.text || '', area = f.binary ? null : DS().field({ kind: 'area', mono: true, rows: 18, value: was, label: f.path });
        async function up() {
          if (dirty && dirty() && !(await DS().leave())) return;
          dirty = null;
          go(full(sk));
        }
        p.title(sk.name + '/' + f.path, up);
        p.tools([tool('download', 'Download', function () { save('/api/skills/file-download?' + query({ scope: sk.scope, name: sk.name, path: f.path }), f.path.split('/').pop()); }),
          sk.readOnly || f.path === 'SKILL.md' ? null : tool('trash', 'Delete this file', function () { DS().ask({ title: 'Delete ' + f.path + '?', body: 'It is removed from the skill.', confirm: 'Delete', danger: true }, { icon: 'trash', onOk: async function () { A.ok(await A.post('/api/skills/file-delete', { scope: sk.scope, name: sk.name, path: f.path })); } }).then(function (yes) { if (yes) { dirty = null; go(full(sk)); } }); })]);
        if (!area) { p.col.appendChild(DS().empty({ icon: 'file', title: f.tooLarge ? 'Too large to open here' : 'Not a text file', body: 'Download it to look at it.' })); return; }
        area.classList.add('st-code');
        if (!edit) area.readOnly = true;
        p.col.appendChild(area);
        dirty = function () { return edit && area.value !== was; };
        if (edit) p.foot([btn('Save', async function () { var text = area.value; try { A.ok(await A.post('/api/skills/file', { scope: sk.scope, name: sk.name, path: f.path, content: text })); was = text; p.ctx.toast('Saved', 'success'); } catch (err) { p.ctx.toast('Not saved: ' + why(err), 'error'); } }, { primary: true })]);
      }

      p.load(function () { return Promise.all([read(), Promise.resolve(p.ctx.caps ? p.ctx.caps() : null)]); }, function (got) { link = !got[1] || got[1].indexOf('skills-install-link') >= 0; list(); }, 'the skills');
    },
  });

  // ═══ Server › Backup and restore ═══

  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  function phase(r) {
    var pct = r.total ? ', ' + Math.round(100 * r.done / r.total) + '%' : '';
    return { collecting: 'gathering files', packing: 'packing and encrypting' + pct, uploading: 'uploading' + pct, tidying: 'removing old backups', downloading: 'downloading' + pct, unpacking: 'decrypting and unpacking' }[r.phase] || 'working';
  }
  function known(r) { return r && r.total && ['unpacking', 'collecting', 'tidying'].indexOf(r.phase) < 0; }
  /** A run's bar, or the spinner where it cannot be known how much is left. Both go with the run. */
  function progress() {
    var el = h('div', 'st-run'), spin = h('span', 'ds-spin'), t = h('span', 'st-run__t'), m = h('span', 'ds-mline'), f = h('span', 'ds-mline__fill');
    spin.setAttribute('aria-hidden', 'true');
    m.appendChild(f); el.appendChild(spin); el.appendChild(t); el.appendChild(m);
    el.put = function (r) { put(t, (r.reason === 'restore' ? 'Restoring: ' : 'Backing up: ') + phase(r)); var k = !!known(r); m.hidden = !k; spin.hidden = k; if (k) { var w = Math.min(100, Math.round(100 * r.done / r.total)) + '%'; if (f.style.width !== w) f.style.width = w; } };
    return el;
  }
  S.add({
    id: 'backup', group: 'Server', title: 'Backup and restore', icon: 'archive',
    render: function (p) {
      var A = p.api;
      p.load(function () { return A.get('/api/backup', 'backups').then(A.ok); }, function (d) {
        var news = h('div', 'st-stack'), bar = progress(), items = null;
        news.hidden = true;
        p.col.appendChild(news);
        function post(path, body) { return A.post('/api/backup/' + path, body).then(A.ok); }
        function act(path, said) { return function () { return post(path).then(function () { if (said) p.ctx.toast(said, 'success'); return again(); }).catch(function (err) { p.ctx.toast(why(err), 'error'); }); }; }
        async function again() { try { take(A.ok(await A.get('/api/backup'))); } catch (e) { /* the next event says it */ } }

        var kv = DS().kv([]), now = btn('Back up now', act('run'), { icon: 'upload' });
        p.col.appendChild(part('Backups', card(kv), '', now));
        function status() {
          var l = d.last, r = d.restored, a = d.restoreAttempt;
          kv.set([
            { k: 'Last', words: true, v: !l ? 'None yet' : l.ok ? K.at(l.at) + ', ' + bytes(l.size) + ', ' + l.files + ' files, ' + (l.reason === 'scheduled' ? 'by schedule' : 'by hand') : 'Failed ' + K.at(l.at) + ': ' + (l.error || '') },
            { k: 'Next', words: true, v: d.nextAt ? K.at(d.nextAt) + (d.timezone ? ', ' + d.timezone + ' time' : '') : d.configured ? 'Off' : 'Set up the storage and a passphrase below' },
            r && Date.now() - r.at < 7 * 86400000 ? { k: 'Restored', words: true, v: K.at(r.at) + ' from the backup of ' + K.at(Date.parse(r.backupCreatedAt)) + (r.fromHost ? ' on ' + r.fromHost : '') + '. What it replaced is in ' + r.safetyCopy + '.' } : null]);
          now.disabled = !d.configured || !!d.running || !!d.waiting;
          if (d.running) bar.put(d.running);
          swap(news, d.running ? 'run' : [d.waiting ? 'wait' + d.waiting.slot : '', d.staged ? 'staged' : '', a && !a.ok ? a.error : ''].join('|') === '||' ? '' : [d.waiting && d.waiting.slot, !!d.staged, a && !a.ok && a.error].join('|'), function () {
            if (d.running) return bar;
            var out = [];
            if (d.waiting) out.push(DS().notice({ tone: 'info', icon: 'clock', text: 'A backup is due. It starts once you have left Crundi.' }), acts(btn('Run now', act('run')), btn('Skip', act('skip', 'Skipped. The next one runs on schedule.'))));
            if (d.staged) out.push(DS().notice({ tone: 'warn', text: 'A restore is ready. It finishes when Crundi restarts' + (d.restartMode ? '.' : ': restart it the way you started it.') }), acts(d.restartMode ? btn('Restart now', act('restart', 'Restarting to finish the restore')) : null, btn('Cancel the restore', act('cancel-restore'))));
            if (a && !a.ok) out.push(DS().notice({ tone: 'bad', text: 'The restore failed: ' + a.error }));
            return out.length ? out : null;
          });
        }
        function acts() { var x = h('div', 'st-acts'); Array.prototype.forEach.call(arguments, function (b) { if (b) x.appendChild(b); }); return x; }
        function take(next) { var was = d.running; d = Object.assign(d, next); status(); if (was && !d.running && items) load(); }
        p.on('backup', function (x) { if (x) take(x); });

        // Storage
        var st = d.storage || {}, sch = Object.assign({ frequency: 'daily', time: '03:00', weekday: 0, everyHours: 6 }, d.schedule || {});
        var KEPT = 'Set. Leave empty to keep it';
        function text(value, ph, kind) { return DS().field({ kind: kind || 'text', mono: true, value: value || '', placeholder: ph || '', autocomplete: kind ? 'new-password' : 'off' }); }
        var f = { endpoint: text(st.endpoint, 'https://ACCOUNT.r2.cloudflarestorage.com'), bucket: text(st.bucket), region: text(st.region, 'auto'), prefix: text(st.prefix, 'crundi/'), id: text(st.accessKeyId), secret: text('', st.hasSecret ? KEPT : '', 'secret') };
        var style = K.seg([['path', 'Path'], ['vhost', 'Virtual-hosted']], st.pathStyle === false ? 'vhost' : 'path', function () { /* kept until Save */ }, 'Addresses');
        function storage() { return { endpoint: f.endpoint.value.trim(), bucket: f.bucket.value.trim(), region: f.region.value.trim() || 'auto', prefix: f.prefix.value.trim(), accessKeyId: f.id.value.trim(), secretAccessKey: f.secret.value.trim(), pathStyle: style.__v !== 'vhost' }; }
        var test = row({ label: 'Test the connection', control: btn('Test', async function () { test.setError(''); test.setDesc(''); try { await post('test', { storage: storage() }); test.setDesc('Connected: the bucket can be listed'); } catch (err) { test.setError(why(err)); } }) });
        p.col.appendChild(part('Storage', card(
          row({ label: 'Endpoint', desc: 'Any S3-compatible storage: Cloudflare R2, AWS S3, Backblaze B2, MinIO, Wasabi.', control: f.endpoint, stack: true }),
          row({ label: 'Bucket', control: f.bucket }), row({ label: 'Region', desc: 'R2 uses auto. AWS needs the bucket’s.', control: f.region }), row({ label: 'Folder', control: f.prefix }), row({ label: 'Addresses', control: style }),
          row({ label: 'Access key ID', control: f.id, stack: true }), row({ label: 'Secret access key', control: f.secret, stack: true }), test)));

        // Passphrase
        var p1 = text('', d.hasPassphrase ? KEPT : 'At least 8 characters', 'secret'), p2 = text('', '', 'secret'), r2 = row({ label: 'Again', control: p2, stack: true }), rp = row({ label: d.hasPassphrase ? 'New passphrase' : 'Passphrase', control: p1, stack: true });
        p.col.appendChild(part('Passphrase', card(rp, r2), 'A backup holds your sign-in and settings, so it is encrypted with this. Without it a backup cannot be opened: keep it somewhere other than this server.'));

        // Schedule
        var on = toggle(!!sch.enabled, function () { sync(); }), freq = K.seg([['daily', 'Daily'], ['weekly', 'Weekly'], ['hours', 'By hours']], sch.frequency || 'daily', function () { sync(); }, 'How often');
        var wd = DS().select({ options: DAYS.map(function (n, i) { return [String(i), n]; }), value: String(sch.weekday || 0) }), hrs = DS().field({ kind: 'number', value: sch.everyHours, min: 1, max: 168, unit: 'hours' }), time = DS().when({ kind: 'time', value: sch.time || '03:00' }), keep = DS().field({ kind: 'number', value: d.keep, min: 0, max: 1000, unit: 'backups' });
        var rf = row({ label: 'How often', control: freq }), rw = row({ label: 'On', control: wd }), rh = row({ label: 'Every', control: hrs }), rt = row({ label: 'At', desc: d.timezone ? d.timezone + ' time' : '', control: time }), rk = row({ label: 'Keep the last', desc: 'Older scheduled ones are deleted after each new one. 0 keeps them all. Those made by hand stay until you delete them.', control: keep });
        p.col.appendChild(part('Schedule', card(row({ label: 'Back up by itself', desc: 'If you are using Crundi when one is due, it waits until you have left.', control: on }), rf, rw, rh, rt, rk)));
        function sync() { rf.hidden = rt.hidden = !on.get(); rw.hidden = !on.get() || freq.__v !== 'weekly'; rh.hidden = !on.get() || freq.__v !== 'hours'; put(rt.querySelector('.ds-set__l'), freq.__v === 'hours' ? 'Counted from' : 'At'); }
        sync();
        function all() { return JSON.stringify([storage(), p1.value, p2.value, on.get(), freq.__v, wd.value, hrs.value, time.value, keep.value]); }
        var was = all();
        p.dirty(function () { return all() !== was; });
        p.foot([btn('Save', async function () {
          r2.setError(p1.value !== p2.value ? 'The two are not the same' : '');
          if (p1.value !== p2.value) { p2.input.focus(); return; }
          rh.setError(hrs.wrong()); rk.setError(keep.wrong());
          if ((freq.__v === 'hours' && hrs.wrong()) || keep.wrong()) return;
          try { var r = await post('settings', { storage: storage(), passphrase: p1.value, schedule: { enabled: on.get(), frequency: freq.__v, time: time.value || '03:00', weekday: Number(wd.value), everyHours: hrs.value || 6 }, keep: keep.value || 0 }); } catch (err) { p.ctx.toast('Not saved: ' + why(err), 'error'); return; }
          // What is saved now is said as saved: the next one typed here replaces it.
          if (p1.value) { put(rp.querySelector('.ds-set__l'), 'New passphrase'); p1.hint(KEPT); }
          if (f.secret.value) f.secret.hint(KEPT);
          p1.value = p2.value = f.secret.value = '';
          was = all();
          p.ctx.toast('Saved', 'success');
          take(r.config || {});
          again();
        }, { primary: true })]);

        // What is in the storage, asked for: listing a bucket costs a request to it.
        var stored = h('div', 'st-stack'), show = btn('Show', function () { return load(); }, { sm: true });
        stored.hidden = true;
        p.col.appendChild(part('In storage', stored, '', show));
        async function load() {
          try { items = A.ok(await A.get('/api/backup/list')).items || []; } catch (err) { swap(stored, 'x' + why(err), function () { return DS().notLoaded('the backups', err, load); }); return; }
          if (p.gone) return;
          show.say('Refresh');
          swap(stored, JSON.stringify(items), function () {
            if (!items.length) return DS().empty({ icon: 'archive', title: 'No backups in this folder yet' });
            var c = card();
            items.forEach(function (it) { c.appendChild(row({ label: K.at(it.at), desc: [bytes(it.size), it.reason === 'scheduled' ? 'by schedule' : 'by hand', it.host].filter(Boolean).join(', '), control: K.group([btn('Restore', function () { return restore(it); }, { sm: true }), tool('trash', 'Delete this backup', function () {
              DS().ask({ title: 'Delete the backup of ' + K.at(it.at) + '?', body: 'It is deleted from the storage. This cannot be undone.', confirm: 'Delete', danger: true }, { icon: 'trash', onOk: function () { return post('delete', { key: it.key }); } }).then(function (yes) { if (yes) load(); });
            })]) })); });
            return c;
          });
        }
        function restore(it) {
          return DS().form({ title: 'Restore the backup of ' + K.at(it.at) + '?', okLabel: 'Restore and restart', danger: true, okIcon: 'rotate-ccw',
            intro: 'Settings, sign-in, projects, layouts, Kanban, notes, mindmap, media, schedules and services here are replaced with the backup’s. Its Claude transcripts and global skills are added where they are missing. What is replaced is kept in a pre-restore folder. Crundi restarts to finish.',
            fields: [{ name: 'passphrase', kind: 'secret', label: 'Passphrase', placeholder: d.hasPassphrase ? 'Empty: the saved one' : '' }],
            onOk: async function (v) { await post('restore', { key: it.key, passphrase: v.passphrase }); } }).then(function (v) { if (v) { p.ctx.toast('Restoring. Crundi restarts when it is unpacked.'); again(); } });
        }
        status();
      }, 'the backup settings');
    },
  });

  // "A backup is due": over any tab, until it is run, skipped, or closed for this once.
  S.backupPhase = phase;
  S.backupNotice = function (ctx) {
    var el = null, closed = 0, slot = 0;
    async function act(path, said) {
      var d = null;
      try { d = await (await ctx.apiFetch('/api/backup/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json(); } catch (err) { d = { ok: false, error: why(err) }; }
      if (!d.ok) ctx.toast(d.error || 'That did not work', 'error'); else if (said) ctx.toast(said);
    }
    return { put: function (st) {
      var w = st && st.waiting;
      if (!w || closed === w.slot) { if (el) { el.remove(); el = null; } return; }
      if (el && slot === w.slot) return;
      slot = w.slot;
      if (el) el.remove();
      el = h('div', 'ds st-due');
      el.setAttribute('role', 'status');
      var top = h('div', 'st-due__h'), a = h('div', 'st-acts');
      top.appendChild(h('span', 'st-due__t', 'A backup is due'));
      var x = tool('x', 'Close', function () { closed = slot; el.remove(); el = null; }, 'ds-ib--row');
      a.appendChild(btn('Run now', function () { return act('run'); }, { sm: true }));
      a.appendChild(btn('Skip', function () { return act('skip', 'Skipped. The next one runs on schedule.'); }, { sm: true }));
      el.appendChild(top); el.appendChild(h('div', 'st-words', 'It starts once you have left Crundi, so it does not slow your work.')); el.appendChild(a); el.appendChild(x);
      (ctx.host || document.body).appendChild(el);
    } };
  };
})();
