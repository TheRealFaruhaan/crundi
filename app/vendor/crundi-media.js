/**
 * crundi-media.js — the Media tab, the media viewer and an idea's strip (docs/build/redesign-7c.md, 3.3), on the design
 * system (src/design-system/media.css, md-). No server endpoint of its own: /api/media/list, upload, delete and raw.
 *
 *   CrundiMedia.mount(host, opts) -> { root, load(), back(), upload(files), destroy() }
 *     opts: apiFetch(url, init), project() -> the open project's alias or '', projects() -> [{ alias, name }],
 *           rawUrl(id, download) -> a file's address (the page adds its token), toast(words, kind),
 *           jump(item) -> go to the card or idea it is on, download(item), drawn(root) after tiles were made (the
 *           page's drag hooks), seen(items) (the page's cache), changed() after an upload or a delete (the board),
 *           title ('Media': the phone's bar title), bare (no title: a dialog has one),
 *           state: { scope: 'project' | 'all', type: 'all' | 'image' | 'video' | 'audio' | 'files',
 *                    link: 'all' | 'kanban' | 'mindmap' | 'unlinked' (kind: the same, as the page's old state named it),
 *                    linkFilter: { type: 'task' | 'todo' | 'node', taskId, todoId, nodeId } (one card's or idea's media
 *                    alone: no kinds, scope or "…"), uploadLink, uploadProject }.
 *     load() asks the server again (the tab opening, the "media" event) and writes only the tiles that changed.
 *
 *   CrundiMedia.dialog(title, opts) -> { load(), close() }   mount's media in a dialog (a sheet on the phone), with Close
 *
 *   CrundiMedia.view(list, index, opts) -> { close(), at() }   THE MEDIA VIEWER, over everything (#media-lightbox)
 *     list: [{ kind: 'image' | 'video' | 'audio' | 'pdf' | 'other', name | originalName, size (bytes), ext,
 *              url, or id (then opts.rawUrl), link, linkStatus, linkLabel (as the server's items have them), save() }]
 *     opts: rawUrl(id, download), download(item), jump(item), onClose(), from (where focus goes back to; else where it was).
 *     Its bar: the name, its size and where it is linked (a button that goes there), previous and next ("2 of 6"),
 *     Download, Close. A picture is fitted, zoomed and moved (CrundiDS.zoom, Files' own); a video, audio and a PDF play
 *     in it. Keys: Left and Right, Esc closes. The element carries "visible" while it is open, which the page's Esc,
 *     Back and Cru read.
 *   CrundiMedia.closeView()   CrundiMedia.viewing() -> true while it is open
 *
 *   CrundiMedia.strip(host, { project, link: { type: 'node', nodeId } (or task, todo), apiFetch, rawUrl(id),
 *                             onOpen(items, index), onAttach() }) -> { el, reload(), destroy() }
 *     An idea's (or a card's) media in a details column: 56 square thumbnails in a row that wraps, then a paperclip
 *     "Attach" button. Left out, onOpen opens the viewer. reload() writes only when what it shows changed.
 *
 *   CrundiMedia.setup({ rawUrl(id, download), download(item), jump(item) })   the page's own, used where a caller gives none
 *     (a strip's thumbnails need the page's token in their addresses)
 *   CrundiMedia.pick(onFiles)   the system's file chooser, several at once
 *   CrundiMedia.upload(files, { apiFetch, project, link, onStep(i, n, file) }) -> Promise<{ done, failed: [{ file, error }] }>
 *   CrundiMedia.remove(item, { apiFetch }) -> Promise<true when deleted>   asks first (CrundiDS.ask)
 *   CrundiMedia.words: { size(bytes), link(item) -> { text, what, gone, icon } | null, type(item) }
 *
 * Nothing here runs while it is still: no timer, no frame loop; the first load's spinner shows after 200 ms only.
 */
(function () {
  'use strict';

  var TYPES = [['all', 'All'], ['image', 'Pictures'], ['video', 'Videos'], ['audio', 'Audio'], ['files', 'Files']];
  var TYPE_WORD = { image: 'pictures', video: 'videos', audio: 'audio', files: 'files' };
  var LINKS = [['all', 'Everything'], ['kanban', 'On cards'], ['mindmap', 'On ideas'], ['unlinked', 'Not linked']];
  var KIND_ICON = { image: 'image', pdf: 'file-text', video: 'film', audio: 'music', other: 'file' };
  var HOLD_MS = 450;        // a touch held this long, and let go where it was, opens the tile's menu
  var PAGE = {};            // the page's own rawUrl, download and jump (CrundiMedia.setup), for a caller that gives none

  function D() { return window.CrundiDS; }
  function el(tag, cls, parent, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    if (parent) parent.appendChild(n);
    return n;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function icon(parent, name, cls) {
    var s = el('span', 'md-ic' + (cls ? ' ' + cls : ''), parent);
    s.innerHTML = D().ic(name);
    s.setAttribute('aria-hidden', 'true');
    return s;
  }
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
    el('span', 'md-btn__t', b, label);
    if (onClick) b.addEventListener('click', onClick);
    return b;
  }
  function text(n, v) { v = String(v); if (n.textContent !== v) n.textContent = v; }
  function hide(n, v) { if (n.hidden !== !!v) n.hidden = !!v; }
  function attr(n, k, v) { if (v === null) { if (n.hasAttribute(k)) n.removeAttribute(k); } else if (n.getAttribute(k) !== v) n.setAttribute(k, v); }
  function say(opts, t, kind) { if (opts && opts.toast) opts.toast(t, kind); else if (window.CrundiToast) window.CrundiToast.show(t, kind); }

  // ─── Words ───
  /** "812 B", "4.2 KB", "12 MB": one decimal under 10, as the Files tab writes them. */
  function size(n) {
    n = Number(n);
    if (!isFinite(n) || n < 0) return '';
    if (n < 1024) return n + ' B';
    var u = ['KB', 'MB', 'GB', 'TB'], i = -1;
    do { n /= 1024; i++; } while (n >= 1023.5 && i < u.length - 1);
    return (n < 10 ? n.toFixed(1) : String(Math.round(n))) + ' ' + u[i];
  }
  function nameOf(it) { return String((it && (it.originalName || it.name)) || 'Untitled'); }
  function typeOf(it) { var k = it && it.kind; return k === 'image' || k === 'video' || k === 'audio' ? k : 'files'; }
  function extOf(it) { return String((it && it.ext) || '').replace(/^\./, '').toLowerCase() || (it && it.kind === 'pdf' ? 'pdf' : ''); }
  /** Where an item is linked: "Card: Ship 1.23", "Idea: Offline mode", or "Its card was deleted". */
  function linkOf(it) {
    var l = it && it.link;
    if (!l || !l.type) return null;
    var what = l.type === 'node' ? 'idea' : l.type === 'todo' ? 'subtask' : 'card';
    var gone = it.linkStatus === 'deleted';
    var head = what === 'idea' ? 'Idea' : what === 'subtask' ? 'Subtask' : 'Card';
    return { what: what, gone: gone, icon: what === 'idea' ? 'mindmap' : 'kanban', go: what === 'idea' ? 'Go to the idea' : 'Go to the card',
      text: gone ? 'Its ' + what + ' was deleted' : head + ': ' + (it.linkLabel || 'untitled') };
  }
  function matches(it, q) {
    if (!q) return true;
    q = q.toLowerCase();
    return [nameOf(it), it.linkLabel, it.projectName, it.ext, it.kind].some(function (s) { return String(s || '').toLowerCase().indexOf(q) >= 0; });
  }
  function linkKind(it) { var l = it.link; return !l ? 'unlinked' : l.type === 'node' ? 'mindmap' : 'kanban'; }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many || one + 's'); }

  // ─── Files: choose, send, delete ───
  var chooser = null, chosen = null;
  function pick(onFiles) {
    if (!chooser) {
      chooser = el('input', 'md-chooser', document.body);
      chooser.type = 'file';
      chooser.multiple = true;
      chooser.hidden = true;
      chooser.setAttribute('aria-hidden', 'true');
      chooser.addEventListener('change', function () {
        var f = chooser.files ? Array.prototype.slice.call(chooser.files) : [];
        var cb = chosen;
        chosen = null;
        chooser.value = '';
        if (f.length && cb) cb(f);
      });
    }
    chosen = onFiles;
    chooser.value = '';
    chooser.click();
  }
  function base64(file) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(String(r.result).split(',')[1] || ''); };
      r.onerror = function () { reject(new Error('It could not be read')); };
      r.readAsDataURL(file);
    });
  }
  function upload(files, o) {
    o = o || {};
    var api = o.apiFetch || function (u, i) { return fetch(u, i); };
    var list = Array.prototype.slice.call(files || []), failed = [], done = 0, i = 0;
    function next() {
      if (i >= list.length) return Promise.resolve({ done: done, failed: failed });
      var f = list[i++];
      if (o.onStep) o.onStep(i, list.length, f);
      return base64(f).then(function (data) {
        var body = { name: f.name, data: data };
        if (o.link) body.link = o.link;
        if (o.project) body.project = o.project;
        return api('/api/media/upload', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(function (r) { return D().answer(r, 'uploads'); });
      }).then(function (d) {
        if (d && d.ok) done++; else failed.push({ file: f, error: (d && d.error) || 'The server said no' });
      }, function (e) { failed.push({ file: f, error: (e && e.message) || 'The server did not answer' }); }).then(next);
    }
    return next();
  }
  function remove(it, o) {
    o = o || {};
    var api = o.apiFetch || function (u, i) { return fetch(u, i); };
    var l = linkOf(it);
    return D().ask({ title: 'Delete “' + nameOf(it) + '”?', body: 'The file goes from Media' + (l && !l.gone ? ' and from its ' + l.what : '') + '. This cannot be undone.', confirm: 'Delete', danger: true }, {
      onOk: function () {
        return Promise.resolve().then(function () {
          return api('/api/media/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: it.id }) });
        }).then(function (r) { return r.json(); }).then(function (d) {
          return d && d.ok ? true : { ok: false, error: (d && d.error) || 'Could not delete it' };
        }, function (e) { return { ok: false, error: (e && e.message) || 'The server did not answer' }; });
      },
    });
  }
  function fetchList(api, url) {
    return Promise.resolve().then(function () { return api(url); }).then(function (r) { return D().answer(r, 'media'); }).then(function (d) {
      if (!d || !d.ok) throw new Error((d && d.error) || 'The server said no');
      return d.items || [];
    });
  }
  function listUrl(project, linkFilter) {
    var p = [];
    if (project) { p.push('project=' + encodeURIComponent(project)); p.push('includeGeneral=1'); }
    if (linkFilter) {
      p.push('linkType=' + encodeURIComponent(linkFilter.type));
      ['taskId', 'todoId', 'nodeId'].forEach(function (k) { if (linkFilter[k]) p.push(k + '=' + encodeURIComponent(linkFilter[k])); });
    }
    return '/api/media/list' + (p.length ? '?' + p.join('&') : '');
  }
  function saveUrl(url, name) {
    var a = el('a', '', document.body);
    a.href = url;
    a.download = name || '';
    a.click();
    a.parentNode.removeChild(a);
  }
  // A picture, or the kind's icon and the file's extension, in a square.
  function face(parent, it, rawUrl, imgCls) {
    var glyph = function () {
      var g = el('span', 'md-face', parent);
      icon(g, KIND_ICON[it.kind] || 'file');
      var x = extOf(it);
      if (x) el('span', 'md-face__x', g, x);
    };
    if (it.kind === 'image' && (it.url || it.id)) {
      var im = el('img', imgCls, parent);
      im.alt = '';
      im.loading = 'lazy';
      im.draggable = false;
      im.addEventListener('error', function () { if (im.parentNode) im.parentNode.removeChild(im); glyph(); });
      im.src = it.url || rawUrl(it.id);
    } else glyph();
  }

  // ═══ The viewer ═══
  var V = null;
  function viewBuild() {
    var v = { list: [], at: 0, opts: {}, open: false, back: null, zoom: null, swipe: null };
    var root = v.root = el('div', 'ds md-v');
    root.id = 'media-lightbox';
    root.hidden = true;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    var bar = el('div', 'ds-bar md-v__bar', root);
    var words = el('div', 'md-v__w', bar);
    v.name = el('div', 'md-v__n', words);
    v.name.id = 'md-v-name';
    root.setAttribute('aria-labelledby', v.name.id);
    var line = el('div', 'md-v__s', words);
    v.size = el('span', 'ds-mono md-v__z', line);
    v.sep = el('span', 'md-v__sep', line, '·');
    v.link = el('button', 'md-v__l', line);
    v.link.type = 'button';
    v.link.addEventListener('click', function () { var it = v.list[v.at]; if (it && it.jump && !v.link.disabled) { var go = it.jump; close(); go(); } });
    el('span', 'ds-bar__sp', bar);
    var nav = v.nav = el('div', 'md-v__nav', bar);
    v.prev = ib('chevron-left', 'Previous', 'md-v__go', function () { step(-1); });
    nav.appendChild(v.prev);
    v.count = el('span', 'ds-mono md-v__c', nav);
    v.next = ib('chevron-right', 'Next', 'md-v__go', function () { step(1); });
    nav.appendChild(v.next);
    v.dl = btn('Download', 'download', 'md-v__dl', function () { var it = v.list[v.at]; if (it && it.save) it.save(); });
    v.dl.setAttribute('aria-label', 'Download');
    bar.appendChild(v.dl);
    bar.appendChild(ib('x', 'Close', 'md-v__x', function () { close(); }));
    v.stage = el('div', 'md-v__stage', root);
    v.stage.tabIndex = -1;
    // Left and Right, when the picture did not take them (it moves itself with them while zoomed).
    root.addEventListener('keydown', function (e) {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      var t = e.target, tag = t && t.tagName;
      if (tag === 'VIDEO' || tag === 'AUDIO' || tag === 'INPUT' || (t.getAttribute && t.getAttribute('role') === 'slider')) return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { if (v.list.length > 1) { e.preventDefault(); step(e.key === 'ArrowLeft' ? -1 : 1); } }
    });
    // A finger thrown sideways goes to the one before or after, when the picture is not zoomed.
    v.stage.addEventListener('pointerdown', function (e) {
      if (e.pointerType !== 'touch') return;
      v.swipe = v.swipe ? { many: true } : { x: e.clientX, y: e.clientY, id: e.pointerId };
    });
    v.stage.addEventListener('pointerup', function (e) {
      var s = v.swipe;
      v.swipe = null;
      if (!s || s.many || s.id !== e.pointerId || (v.zoom && v.zoom.level() > 1) || v.list.length < 2) return;
      var dx = e.clientX - s.x, dy = e.clientY - s.y;
      if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) step(dx < 0 ? 1 : -1);
    });
    v.stage.addEventListener('pointercancel', function () { v.swipe = null; });
    document.body.appendChild(root);
    return v;
  }
  // Esc closes it, and Tab stays in it, before anything under it (a dialog's sheet) hears them.
  function viewKeys(e) {
    if (!V || !V.open) return;
    // Cru stands over a picture of the page's: the keys pressed in her are hers.
    if (e.target && e.target.closest && e.target.closest('.crv') && !V.root.classList.contains('is-over-cru')) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.key !== 'Tab') return;
    var f = Array.prototype.slice.call(V.root.querySelectorAll('button, [href], video, audio, iframe, [tabindex]')).filter(function (n) {
      return !n.disabled && n.getAttribute('tabindex') !== '-1' && n.getClientRects().length > 0;
    });
    if (!f.length) return;
    var a = document.activeElement, first = f[0], last = f[f.length - 1];
    if (e.shiftKey && (a === first || !V.root.contains(a))) { e.preventDefault(); e.stopPropagation(); last.focus(); }
    else if (!e.shiftKey && (a === last || !V.root.contains(a))) { e.preventDefault(); e.stopPropagation(); first.focus(); }
    else e.stopPropagation();
  }
  function normal(o) {
    return function (it) {
      var name = nameOf(it), url = it.url || (it.id && o.rawUrl ? o.rawUrl(it.id) : '');
      var save = it.save ? function () { it.save(); } : it.id && o.download ? function () { o.download(it); }
        : it.id && o.rawUrl ? function () { saveUrl(o.rawUrl(it.id, true), name); } : url ? function () { saveUrl(url, name); } : null;
      var l = linkOf(it);
      return { item: it, kind: KIND_ICON[it.kind] ? it.kind : 'other', name: name, size: it.size, ext: extOf(it), url: url, save: save,
        link: l, jump: l && !l.gone && o.jump ? function () { o.jump(it); } : null };
    };
  }
  function view(list, index, opts) {
    list = (list || []).filter(Boolean);
    if (!list.length) return null;
    opts = Object.assign({}, PAGE, opts || {});
    if (!V) V = viewBuild();
    V.opts = opts;
    V.list = list.map(normal(opts));
    if (!V.open) {
      V.back = opts.from || document.activeElement;
      // Opened from Cru it stands over her; opened from the page, floating Cru stands over it.
      if (window.CrundiDS && window.CrundiDS.overCru) window.CrundiDS.overCru(V.root, opts.from);
      V.open = true;
      V.root.hidden = false;
      V.root.classList.add('visible', 'is-open');
      window.addEventListener('keydown', viewKeys, true);
    }
    show(Math.max(0, Math.min(V.list.length - 1, index | 0)), true);
    return { close: close, at: function () { return V ? V.at : -1; } };
  }
  function step(d) { if (V && V.open && V.list.length > 1) show((V.at + d + V.list.length) % V.list.length, false); }
  function show(i, first) {
    var v = V, it = v.list[i], had = document.activeElement, inStage = had && v.stage.contains(had);
    v.at = i;
    text(v.name, it.name);
    v.name.title = it.name;
    var sz = size(it.size);
    text(v.size, sz);
    hide(v.size, !sz);
    hide(v.sep, !sz || !it.link);
    hide(v.link, !it.link);
    clear(v.link);
    if (it.link) {
      icon(v.link, it.link.icon);
      el('span', 'md-v__lt', v.link, it.link.text);
      v.link.disabled = !it.jump;
      v.link.title = it.jump ? it.link.go : it.link.text;
    }
    var many = v.list.length > 1;
    hide(v.nav, !many);
    text(v.count, (i + 1) + ' of ' + v.list.length);
    hide(v.dl, !it.save);
    // What was shown goes (a video or a song stops with it).
    clear(v.stage);
    v.zoom = null;
    var focusTo = null;
    if (it.kind === 'image' && it.url) {
      var box = el('div', 'md-v__pic', v.stage), img = el('img', 'md-v__img', box);
      img.alt = it.name;
      box.setAttribute('aria-label', it.name + '. Plus and minus zoom, 0 fits it');
      var zb = el('div', 'md-v__zoom', v.stage);
      v.zoom = D().zoom(box, img, { bar: zb, pctCls: 'md-v__pct' });
      img.addEventListener('error', function () { if (v.list[v.at] === it && v.stage.contains(box)) cannot(it, 'It is not a picture this browser can draw'); });
      img.src = it.url;
      focusTo = box;
      // Opened, it has the keys but no ring round the whole of it: that comes when Tab brings one here.
      box.classList.add('is-quiet');
      box.addEventListener('blur', function () { box.classList.remove('is-quiet'); });
    } else if (it.kind === 'video' && it.url) {
      var vid = el('video', 'md-v__vid', v.stage);
      vid.controls = true; vid.autoplay = true; vid.playsInline = true;
      vid.src = it.url;
    } else if (it.kind === 'audio' && it.url) {
      var au = el('div', 'md-v__aud', v.stage);
      // The same card as in a chat; where the page has none, the browser's own.
      var W = window.CrundiWidgets, raw = it.item.id ? '/api/media/raw/' + encodeURIComponent(it.item.id) : '';
      if (W && W.soundCard) au.appendChild(W.soundCard({ url: raw || it.url, direct: !raw, filename: it.name, size: it.size, duration: it.item.duration }, true));
      else {
        var a = el('audio', 'md-v__au', au);
        a.controls = true; a.autoplay = true;
        a.src = it.url;
      }
    } else if (it.kind === 'pdf' && it.url) {
      var f = el('iframe', 'md-v__pdf', v.stage);
      f.title = it.name;
      f.src = it.url;
    } else cannot(it, '');
    // The picture takes the keys (zoom); anything else, the stage, so Left and Right still go on (a player's own arrows seek).
    if (first || inStage || !v.root.contains(had)) (focusTo || v.stage).focus({ preventScroll: true });
  }
  function cannot(it, why) {
    clear(V.stage);
    V.zoom = null;
    var bits = [why, it.ext, size(it.size)].filter(Boolean);
    V.stage.appendChild(D().empty({ icon: KIND_ICON[it.kind] || 'file', title: 'This file cannot be shown here', body: bits.join(', '),
      actions: it.save ? [{ label: 'Download', icon: 'download', onClick: function () { it.save(); } }] : [] }));
  }
  function close() {
    if (!V || !V.open) return;
    V.open = false;
    window.removeEventListener('keydown', viewKeys, true);
    V.root.classList.remove('visible', 'is-open');
    V.root.hidden = true;
    clear(V.stage);
    V.zoom = null;
    var back = V.back, onClose = V.opts.onClose;
    V.back = null;
    if (back && back.isConnected && back.focus) back.focus({ preventScroll: true });
    if (onClose) onClose();
  }

  // ═══ The tab ═══
  function seg(list, value, onPick, label, cls) {
    var g = el('div', 'ds-seg' + (cls ? ' ' + cls : ''));
    g.setAttribute('role', 'radiogroup');
    g.setAttribute('data-ds-roving', '');
    if (label) g.setAttribute('aria-label', label);
    list.forEach(function (x) {
      var b = el('button', 'ds-seg__item', g, x[1]);
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('data-v', x[0]);
      b.addEventListener('click', function () { if (b.getAttribute('aria-checked') !== 'true') onPick(x[0]); });
    });
    g.put = function (v) {
      Array.prototype.forEach.call(g.children, function (b) { var on = b.getAttribute('data-v') === v; attr(b, 'aria-checked', on ? 'true' : 'false'); if (b.tabIndex !== (on ? 0 : -1)) b.tabIndex = on ? 0 : -1; });
    };
    g.put(value);
    return g;
  }

  function mount(host, opts) {
    opts = opts || {};
    var api = opts.apiFetch || function (u, i) { return fetch(u, i); };
    opts = Object.assign({}, PAGE, opts);
    var rawUrl = opts.rawUrl || function (id, dl) { return '/api/media/raw/' + encodeURIComponent(id) + (dl ? '?download=1' : ''); };
    var curProject = function () { return (opts.project && opts.project()) || ''; };
    var projName = function (alias) {
      var a = String(alias || '').toLowerCase(), p = ((opts.projects && opts.projects()) || []).filter(function (x) { return String(x.alias).toLowerCase() === a; })[0];
      return p ? p.name || p.alias : alias || '';
    };
    var given = opts.state || {};
    var st = {
      scope: given.scope === 'all' ? 'all' : 'project',
      type: TYPE_WORD[given.type] ? given.type : 'all',
      link: given.link || (given.kind && given.kind !== 'all' ? given.kind : 'all'),
    };
    var target = given.linkFilter || null;
    var q = '';

    var root = el('div', 'ds ds-view md-view' + (target ? ' md-view--one' : ''));
    host.appendChild(root);
    var gone = false;

    // ── The bar ──
    var bar = el('div', 'ds-bar md-bar', root);
    if (!opts.bare) el('span', 'ds-bar__t md-bar__t', bar, opts.title || 'Media');
    var kseg = null, ksel = null, scopeSeg = null, more = null;
    if (!target) {
      kseg = seg(TYPES, st.type, function (v) { setType(v); }, 'Kind', 'md-kseg');
      bar.appendChild(kseg);
      ksel = D().select({ size: 28, label: 'Kind', options: TYPES, value: st.type, cls: 'md-ksel' });
      ksel.addEventListener('change', function () { setType(ksel.value); });
      bar.appendChild(ksel);
    }
    el('span', 'ds-bar__sp', bar);
    var search = D().search({ placeholder: 'Search media', onInput: function (v) { q = v; draw(); } });
    bar.appendChild(search);
    if (!target) {
      scopeSeg = seg([['project', 'This project'], ['all', 'All']], st.scope, function (v) { setScope(v); }, 'Show', 'md-scope');
      bar.appendChild(scopeSeg);
      more = ib('more', 'More', 'md-more', function () { barMenu(); });
      more.setAttribute('aria-haspopup', 'menu');
      bar.appendChild(more);
    }
    var up = btn('Upload', 'upload', 'ds-btn--primary md-up', function () { pick(function (f) { send(f); }); });
    bar.appendChild(up);

    var page = el('div', 'ds-page ds-page--wide md-page', root);
    var col = el('div', 'ds-page__col md-col', page);
    var noteEl = el('div', 'md-notice', col);
    var stateEl = el('div', 'md-state', col);
    var grid = el('div', 'md-grid', col);
    grid.setAttribute('role', 'list');
    grid.setAttribute('aria-label', 'Media');
    var drop = el('div', 'md-drop', root);
    drop.hidden = true;
    icon(drop, 'upload');
    var dropT = el('div', 'md-drop__t', drop);

    function scopeNow() { return target ? 'project' : curProject() ? st.scope : 'all'; }
    function setType(v) { st.type = v; if (kseg) kseg.put(v); if (ksel && ksel.value !== v) ksel.value = v; draw(); }
    function setScope(v) { st.scope = v; if (scopeSeg) scopeSeg.put(v); load(); }
    function setLink(v) { st.link = v; draw(); }
    // Where an upload goes: the card or idea shown alone, else the open project (also while All is shown).
    function dest() {
      if (target) return { project: given.uploadProject || null, link: given.uploadLink || null, words: '' };
      var p = curProject();
      return { project: p || null, link: null, words: p ? projName(p) : '' };
    }
    function destWords() {
      if (target) return '';
      var d = dest();
      return scopeNow() === 'all' ? (d.project ? ' to ' + d.words + ', the open project' : ', in no project') : '';
    }
    function syncBar() {
      var p = curProject();
      if (scopeSeg) { hide(scopeSeg, !p); scopeSeg.put(scopeNow()); }
      var w = destWords();
      attr(up, 'title', target ? 'Upload files here' : 'Upload' + (w || ''));
      stepWords();
    }
    function barMenu() {
      var items = [];
      var folded = scopeSeg && !scopeSeg.hidden && !scopeSeg.getClientRects().length;
      if (folded) {
        items.push({ label: 'This project', checked: st.scope === 'project', run: function () { setScope('project'); } });
        items.push({ label: 'All projects', checked: st.scope === 'all', run: function () { setScope('all'); } });
        items.push('-');
      }
      LINKS.forEach(function (x) { items.push({ label: x[1], checked: st.link === x[0], run: function () { setLink(x[0]); } }); });
      D().menuAt(0, 0, items, { title: 'Show', trigger: more, align: 'end' });
    }

    // ── Loading ──
    var items = null, err = null, gen = 0, loadT = null, seenSig = '', shownFor = null;
    var made = {};    // id -> { sig, node }
    function load() {
      if (gone) return Promise.resolve();
      syncBar();
      var sc = scopeNow(), p = curProject(), url = listUrl(sc === 'project' ? p : '', target), my = ++gen;
      // Another project or scope: what was shown is not this one's, so it goes (and the spinner may come).
      if (shownFor !== null && shownFor !== url) { items = null; err = null; }
      if (items === null && !err && !loadT) loadT = setTimeout(function () { loadT = null; if (items === null && !err && !gone) { clear(stateEl); stateEl.appendChild(D().loading('Loading media')); seenSig = ''; } }, 200);
      return fetchList(api, url).then(function (list) {
        if (my !== gen || gone) return;
        items = list;
        shownFor = url;
        err = null;
        if (opts.seen) opts.seen(list);
        draw();
      }, function (e) {
        if (my !== gen || gone) return;
        err = e && e.message ? e : new Error('The server did not answer');
        draw();
      });
    }
    function shown() {
      return (items || []).filter(function (it) {
        return (st.type === 'all' || typeOf(it) === st.type) && (target || st.link === 'all' || linkKind(it) === st.link) && matches(it, q);
      });
    }
    function tileSig(it, showProj) {
      var l = linkOf(it);
      return JSON.stringify([it.id, nameOf(it), it.kind, it.size, it.ext, it.path || '', showProj ? it.projectName || it.project || '' : '', l ? l.text : '']);
    }
    function draw() {
      if (gone) return;
      if (items !== null || err) { if (loadT) { clearTimeout(loadT); loadT = null; } }
      var list = shown(), showProj = scopeNow() === 'all';
      var sig = JSON.stringify([err && err.message, failsHere().map(function (f) { return [f.to.project, f.files.length]; }), items === null, items ? items.length : 0, q, st.type, st.link, list.map(function (it) { return tileSig(it, showProj); })]);
      if (sig === seenSig) return;
      seenSig = sig;
      clear(noteEl);
      if (upState) noteEl.appendChild(upState.el);
      failsHere().forEach(function (f) { noteEl.appendChild(f.el); });
      if (err && items) noteEl.appendChild(D().notLoaded('the media', err.missing ? err.message : err, load, { again: true }));
      clear(stateEl);
      if (err && !items) { put([]); stateEl.appendChild(D().notLoaded('the media', err, load, { icon: 'images', name: 'media' })); return; }
      if (items === null) { put([]); return; }
      if (!items.length) {
        put([]);
        stateEl.appendChild(D().empty(target
          ? { icon: 'paperclip', title: 'Nothing attached here yet', body: 'Upload files, or drop them here, to attach them.', actions: [{ label: 'Upload', icon: 'upload', onClick: function () { up.click(); } }] }
          : { icon: 'images', title: scopeNow() === 'all' ? 'No media yet' : 'No media in this project yet', body: 'Upload files, or drop them here. Pictures put on a card or an idea show here too.', actions: [{ label: 'Upload', icon: 'upload', onClick: function () { up.click(); } }] }));
        return;
      }
      if (!list.length) {
        put([]);
        var what = st.type !== 'all' ? TYPE_WORD[st.type] : 'media';
        stateEl.appendChild(D().empty(q ? { icon: 'search', title: 'Nothing matches “' + q + '”' }
          : { icon: KIND_ICON[st.type] || 'images', title: 'No ' + what + (st.link === 'kanban' ? ' on cards' : st.link === 'mindmap' ? ' on ideas' : st.link === 'unlinked' ? ' that is not linked' : ' here') }));
        return;
      }
      put(list.map(function (it) {
        var k = tileSig(it, showProj), had = made[it.id];
        var n = had && had.sig === k ? had.node : tileEl(it, showProj);
        n._md = it;
        return { id: it.id, sig: k, node: n };
      }));
      if (opts.drawn) opts.drawn(root);
    }
    // Patch: a tile whose words are the same keeps its node (its picture and its focus); the others are made again.
    function put(rows) {
      var next = {};
      rows.forEach(function (r) { next[r.id] = { sig: r.sig, node: r.node }; });
      made = next;
      var nodes = rows.map(function (r) { return r.node; });
      var kids = Array.prototype.slice.call(grid.childNodes);
      if (kids.length === nodes.length && kids.every(function (n, i) { return n === nodes[i]; })) return;
      kids.forEach(function (n) { if (nodes.indexOf(n) < 0) grid.removeChild(n); });
      nodes.forEach(function (n, i) { if (grid.childNodes[i] !== n) grid.insertBefore(n, grid.childNodes[i] || null); });
    }

    // ── A tile ──
    function tileEl(it, showProj) {
      var name = nameOf(it);
      var t = el('div', 'md-tile');
      t.setAttribute('role', 'listitem');
      t.setAttribute('data-id', it.id);
      // Dragged onto a terminal or a chat it puts in the file's path, as a row of the Files tab does.
      if (it.path) { t.setAttribute('data-drag-ref', it.path); t.setAttribute('data-drag-kind', 'media'); }
      var pic = el('button', 'md-tile__pic', t);
      pic.type = 'button';
      pic.title = name;
      pic.setAttribute('aria-label', 'Open ' + name);
      face(pic, it, rawUrl, 'md-tile__img');
      var m = el('div', 'md-tile__m', t);
      var w = el('div', 'md-tile__w', m);
      el('div', 'md-tile__n', w, name).title = name;
      var s = el('div', 'md-tile__s', w);
      var sz = size(it.size);
      if (sz) el('span', 'ds-mono', s, sz);
      if (showProj) el('span', 'md-tile__p', s, (sz ? ' · ' : '') + (it.projectName || it.project || 'No project'));
      var mo = ib('more', 'More for ' + name, 'ds-ib--row md-tile__more');
      mo.setAttribute('aria-haspopup', 'menu');
      m.appendChild(mo);
      return t;
    }
    function itemOf(n) { var t = n && n.closest ? n.closest('.md-tile') : null; return t && grid.contains(t) ? t._md || null : null; }
    function open(it, from) {
      var list = shown(), i = list.indexOf(it);
      if (i < 0) { list = [it]; i = 0; }
      view(list, i, { rawUrl: rawUrl, download: opts.download, jump: opts.jump, from: from });
    }
    function menuItems(it) {
      var l = linkOf(it), list = [];
      list.push({ label: 'Download', icon: 'download', run: function () { if (opts.download) opts.download(it); else saveUrl(rawUrl(it.id, true), nameOf(it)); } });
      if (it.path) list.push({ label: 'Copy path', icon: 'copy', run: function () { D().copy(it.path, 'Path copied'); } });
      if (l) list.push({ label: l.go, icon: l.icon, off: l.gone || !opts.jump, desc: l.gone ? l.text : '', run: function () { if (opts.jump) opts.jump(it); } });
      list.push('-');
      list.push({ label: 'Delete', icon: 'trash', danger: true, run: function () { del(it); } });
      return list;
    }
    function menu(it, trigger, x, y) {
      var o = { title: nameOf(it) };
      if (trigger) { o.trigger = trigger; o.align = 'end'; }
      D().menuAt(x || 0, y || 0, menuItems(it), o);
    }
    function del(it) {
      return remove(it, { apiFetch: api }).then(function (yes) {
        if (!yes) return;
        say(opts, 'Deleted');
        if (opts.changed) opts.changed();
        load();
      });
    }
    // One set of listeners for every tile: a press opens it, "…" and right-click its menu, and a touch held and let go
    // where it was its menu too (a touch held and moved is the page's drag of its path).
    var press = null, heldOpen = false;
    grid.addEventListener('click', function (e) {
      var it = itemOf(e.target);
      if (!it) return;
      if (heldOpen) { heldOpen = false; e.preventDefault(); e.stopPropagation(); return; }
      var mo = e.target.closest('.md-tile__more');
      if (mo) { menu(it, mo); return; }
      var pic = e.target.closest('.md-tile__pic'); if (pic) open(it, pic);
    });
    grid.addEventListener('contextmenu', function (e) {
      var it = itemOf(e.target);
      if (!it) return;
      e.preventDefault();
      if (press && press.touch) return;     // the hold opens it, once it is let go
      menu(it, null, e.clientX, e.clientY);
    });
    grid.addEventListener('keydown', function (e) {
      var it = itemOf(e.target);
      if (!it || !(e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey))) return;
      e.preventDefault();
      var t = e.target.closest('.md-tile');
      menu(it, t.querySelector('.md-tile__more'));
    });
    grid.addEventListener('pointerdown', function (e) {
      heldOpen = false;
      press = e.pointerType === 'touch' && itemOf(e.target) ? { touch: true, x: e.clientX, y: e.clientY, at: Date.now(), it: itemOf(e.target) } : null;
    });
    grid.addEventListener('pointermove', function (e) { if (press && (Math.abs(e.clientX - press.x) > 10 || Math.abs(e.clientY - press.y) > 10)) press = null; });
    grid.addEventListener('pointerup', function (e) {
      var p = press;
      press = null;
      if (!p || Date.now() - p.at < HOLD_MS || e.target.closest('.md-tile__more')) return;
      heldOpen = true;
      menu(p.it, null, p.x, p.y);
    });
    grid.addEventListener('pointercancel', function () { press = null; });

    // ── Uploads: Upload, and files dropped on the tab ──
    // Each file keeps where it was meant to go when it was chosen: another project may be open by the time it is its turn,
    // or when a failed one is tried again.
    var upState = null, upFails = [], upQueue = [], upBusy = false;
    function send(files) {
      files = Array.prototype.slice.call(files || []);
      if (!files.length) return;
      var d = dest(), to = { project: d.project, link: d.link };
      add(files.map(function (f) { return { file: f, to: to }; }));
    }
    function add(list) {
      upQueue = upQueue.concat(list);
      if (upBusy) { stepWords(); return; }
      upState = { i: 0, n: 0, to: null, el: D().notice({ tone: 'info', icon: 'upload', text: '' }) };
      upState.el.classList.add('md-up__n');
      run();
    }
    // Where the files that go now go to: said while All is shown, and when another project was opened since.
    function whereWords(to) {
      if (target) return '';
      var here = (to.project || '') === (curProject() || '');
      if (here && scopeNow() !== 'all') return '';
      return to.project ? ' to ' + projName(to.project) + (here ? ', the open project' : '') : ', in no project';
    }
    function stepWords() {
      var t = upState && upState.to && upState.el.querySelector('.ds-alert__t');
      if (t) text(t, 'Uploading ' + upState.i + ' of ' + (upState.n + upQueue.length) + whereWords(upState.to));
    }
    // What did not go up is said where it was meant to go, until it is tried again or sent away.
    function failsHere() { return target || scopeNow() === 'all' ? upFails : upFails.filter(function (f) { return (f.to.project || '') === (curProject() || ''); }); }
    function failed(to, files) {
      // One notice for each place: what failed there before and was not tried again is in it.
      upFails = upFails.filter(function (f) { if (f.to.project !== to.project) return true; files = f.files.concat(files); return false; });
      var me = { to: to, files: files }, first = files[0], drop = function () { upFails = upFails.filter(function (f) { return f !== me; }); };
      me.el = D().notice({ tone: 'bad',
        text: files.length === 1 ? 'Could not upload ' + first.file.name + ': ' + first.error : 'Could not upload ' + plural(files.length, 'file') + ': ' + first.file.name + ', ' + first.error,
        action: { label: 'Retry', icon: 'refresh', onClick: function () { drop(); add(files.map(function (x) { return { file: x.file, to: to }; })); } },
        onClose: drop });
      upFails.push(me);
    }
    function run() {
      // Those for one place go together; the rest wait for their turn.
      var to = upQueue[0].to, mine = [];
      while (upQueue.length && upQueue[0].to === to) mine.push(upQueue.shift());
      var before = upState.n;
      upBusy = true;
      upState.n += mine.length;
      upState.i = before + 1;
      upState.to = to;
      stepWords();
      seenSig = '';
      draw();
      upload(mine.map(function (x) { return x.file; }), { apiFetch: api, project: to.project, link: to.link, onStep: function (i) { upState.i = before + i; stepWords(); } }).then(function (r) {
        if (r.done) say(opts, 'Uploaded ' + plural(r.done, 'file'));
        if (r.failed.length && gone) say(opts, 'Could not upload ' + plural(r.failed.length, 'file'), 'error');
        if (r.done && opts.changed) opts.changed();
        if (!gone && r.failed.length) failed(to, r.failed);
        if (upQueue.length) { run(); return; }
        upBusy = false;
        upState = null;
        if (gone) return;
        seenSig = '';
        draw();
        load();
      });
    }
    function hasFiles(e) { var t = e.dataTransfer && e.dataTransfer.types; return !!t && Array.prototype.indexOf.call(t, 'Files') >= 0; }
    root.addEventListener('dragenter', function (e) {
      if (!hasFiles(e)) return;
      e.preventDefault();
      text(dropT, target ? 'Drop to attach here' : 'Drop to upload' + destWords());
      hide(drop, false);
    });
    root.addEventListener('dragover', function (e) { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
    root.addEventListener('dragleave', function (e) { if (!e.relatedTarget || !root.contains(e.relatedTarget)) hide(drop, true); });
    root.addEventListener('drop', function (e) {
      hide(drop, true);
      if (!hasFiles(e)) return;
      e.preventDefault();
      send(e.dataTransfer.files);
    });

    load();
    return {
      root: root,
      load: load,
      upload: send,
      back: function () { if (V && V.open) { close(); return true; } return false; },
      destroy: function () { gone = true; if (loadT) clearTimeout(loadT); if (root.parentNode) root.parentNode.removeChild(root); },
    };
  }

  // ─── The same media in a dialog: one card's or idea's, or a board's ───
  function dialog(title, opts) {
    opts = opts || {};
    var d = el('div', 'ds ds-sheet ds-dlg ds-dlg--form ds-dlg--wide md-dlg', document.body);
    d.id = 'media-modal';
    d.hidden = true;
    d.setAttribute('role', 'dialog');
    d.setAttribute('aria-modal', 'true');
    el('div', 'ds-sheet__grab', d);
    var t = el('div', 'ds-sheet__title ds-dlg__t', d, title || 'Media');
    t.id = 'md-dlg-' + Math.random().toString(36).slice(2, 9);
    d.setAttribute('aria-labelledby', t.id);
    var body = el('div', 'md-dlg__b', d);
    var foot = el('div', 'ds-dlg__foot', d);
    var shut = el('button', 'ds-btn', foot, 'Close');
    shut.type = 'button';
    var tab = mount(body, Object.assign({}, opts, { bare: true }));
    var done = false;
    // Closed however it closes (Close, Esc, the scrim, a drag), it goes, with the scrim made for it.
    var mo = new MutationObserver(function () { if (!d.classList.contains('is-open')) finish(); });
    function finish() {
      if (done) return;
      done = true;
      mo.disconnect();
      tab.destroy();
      d.classList.remove('visible');
      var s = d.previousElementSibling;
      if (s && s.classList.contains('ds-scrim') && s.hasAttribute('data-ds-made') && !s.classList.contains('is-open')) s.parentNode.removeChild(s);
      if (d.parentNode) d.parentNode.removeChild(d);
      if (opts.onClose) opts.onClose();
    }
    function close() { if (done) return; if (d.classList.contains('is-open')) D().closeSheet(); finish(); }
    shut.addEventListener('click', close);
    D().openSheet(d, { first: shut });
    d.classList.add('visible');
    mo.observe(d, { attributes: true, attributeFilter: ['class'] });
    return { load: function () { if (!done) tab.load(); }, close: close, el: d, tab: tab };
  }

  // ═══ An idea's strip ═══
  function strip(host, o) {
    o = o || {};
    var api = o.apiFetch || function (u, i) { return fetch(u, i); };
    var rawUrl = o.rawUrl || PAGE.rawUrl || function (id) { return '/api/media/raw/' + encodeURIComponent(id); };
    var root = el('div', 'md-strip', host);
    root.setAttribute('role', 'list');
    root.setAttribute('aria-label', 'Media');
    var add = btn('Attach', 'paperclip', 'md-strip__add', function () { if (o.onAttach) o.onAttach(); });
    add.title = 'Attach files';
    root.appendChild(add);
    var items = [], seen = '', gen = 0, gone = false;
    function draw() {
      var sig = JSON.stringify(items.map(function (it) { return [it.id, nameOf(it), it.kind, it.ext]; }));
      if (sig === seen) return;
      seen = sig;
      Array.prototype.slice.call(root.querySelectorAll('.md-strip__t')).forEach(function (n) { root.removeChild(n); });
      items.forEach(function (it, i) {
        var b = el('button', 'md-strip__t');
        b.type = 'button';
        b.title = nameOf(it);
        b.setAttribute('role', 'listitem');
        b.setAttribute('aria-label', 'Open ' + nameOf(it));
        face(b, it, rawUrl, 'md-strip__i');
        b.addEventListener('click', function () { if (o.onOpen) o.onOpen(items.slice(), i); else view(items, i, {}); });
        root.insertBefore(b, add);
      });
    }
    function reload() {
      if (gone) return Promise.resolve();
      var my = ++gen;
      return fetchList(api, listUrl(o.project || '', o.link)).then(function (list) { if (my === gen && !gone) { items = list; draw(); } }, function () { /* it keeps what it showed */ });
    }
    reload();
    return { el: root, reload: reload, destroy: function () { gone = true; if (root.parentNode) root.parentNode.removeChild(root); } };
  }

  window.CrundiMedia = {
    mount: mount,
    dialog: dialog,
    view: view,
    closeView: close,
    viewing: function () { return !!(V && V.open); },
    strip: strip,
    pick: pick,
    upload: upload,
    remove: remove,
    words: { size: size, link: linkOf, type: typeOf },
    setup: function (o) { PAGE = o || {}; },
  };
})();
