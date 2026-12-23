/**
 * crundi-files.js — the Files tab and the file windows, web (docs/build/redesign-7b.md, 1.1 and 7.2). window.CrundiFiles.
 *
 * A plain script served from /vendor/, outside src/webapp-html.js (one template literal). Its styles are the fl- (tab)
 * and fw- (windows) rules of src/design-system/files.css; every control is the design system's.
 *
 *   CrundiFiles.mount(el, ctx) -> { show(), hide(), setProject(alias), openFolder(path), changed() }
 *     ctx: apiFetch, toast, project(), role(), caps(), download({ url, name, size }), and, each optional:
 *     root(alias) (the project's folder), upload(path, body, onProgress, handle) (handle.abort is set), wireDrag(el)
 *     (rows with data-drag-ref become draggable), copy(text, said), openInGit(path, view, { repo, file }), showTab().
 *   CrundiFiles.configure(ctx)   the same ctx for a page without the tab (the compact chat page), before open()
 *   CrundiFiles.open(project, file, { asSource, line, onSaved }) -> Promise<bool>   a file window (a whole screen on a phone)
 *   CrundiFiles.openWindow({ key, title, sub, icon, body, tools: [{ icon, label, run }], onClose })   any content in one
 *   CrundiFiles.windows() -> [{ project, file, dirty }]   closeTop()  saveTop()  dirty()  back()
 *   CrundiFiles.rowMenu(row, x, y)  dropMenu(row, target, x, y)  dropTarget(el, dragged)  dragRefs(row)  ghost(row)   for the page's drag
 *   CrundiFiles.icon(name, isDir)   a file's icon, the set's shape in grey (markup)
 *
 * Rules it keeps: a same answer from the server writes nothing; no timer while nothing happens (typing in the search
 * waits 220 ms, a drag of a window keeps its bar 3.5 s); the last folder asked for wins; text that is not saved is
 * asked about before it is lost; nothing is written outside the project.
 */
(function () {
  'use strict';
  if (window.CrundiFiles) return;

  var C = null;             // the page's ctx
  var S = null;             // the mounted tab
  var NL = '\n', BS = '\\';
  function DS() { return window.CrundiDS; }

  // ─── Small things ───

  function make(tag, cls, parent, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    if (parent) parent.appendChild(n);
    return n;
  }
  function svg(name) { return DS() ? DS().ic(name) : ''; }
  function icon(name, parent) { var t = document.createElement('span'); t.innerHTML = svg(name); var n = t.firstChild; if (n && parent) parent.appendChild(n); return n; }
  function btn(label, cls, ic, parent, run, title) {
    var b = make('button', 'ds-btn' + (cls ? ' ' + cls : ''), parent);
    b.type = 'button';
    if (ic) icon(ic, b);
    make('span', 'ds-spin', b).setAttribute('aria-hidden', 'true');
    make('span', 'fl-btn__t', b, label);
    if (title) b.title = title;
    if (run) b.addEventListener('click', run);
    return b;
  }
  function ib(ic, label, parent, run, cls) {
    var b = make('button', 'ds-ib' + (cls ? ' ' + cls : ''), parent);
    b.type = 'button';
    b.title = label; b.setAttribute('aria-label', label);
    icon(ic, b);
    if (run) b.addEventListener('click', run);
    return b;
  }
  // A property written only when it differs from what stands there.
  function text(n, v) { if (n.textContent !== v) n.textContent = v; }
  function hide(n, v) { if (n.hidden !== !!v) n.hidden = !!v; }
  function cls(n, c, on) { if (n.classList.contains(c) !== !!on) n.classList.toggle(c, !!on); }
  function attr(n, k, v) { if (n.getAttribute(k) !== v) n.setAttribute(k, v); }
  function name(b, v) { attr(b, 'title', v); attr(b, 'aria-label', v); }
  function only(host, el) { if (host.firstChild !== el || host.childNodes.length !== 1) { host.textContent = ''; host.appendChild(el); } }

  function phone() { return !!(window.matchMedia && window.matchMedia('(max-width: 640px)').matches); }
  function touch(e) { return e.pointerType ? e.pointerType !== 'mouse' : !!(window.matchMedia && window.matchMedia('(hover: none)').matches); }
  function cap(n) { return (C.caps() || []).indexOf(n) >= 0; }
  function mac() { return /Mac|iPhone|iPad/.test(navigator.platform || ''); }
  function key(k) { return mac() ? '\u2318' + k : 'Ctrl ' + k; }
  function q(o) { return Object.keys(o).map(function (k) { return k + '=' + encodeURIComponent(o[k]); }).join('&'); }
  async function answer(res) {
    var a;
    try { a = await res.json(); } catch (e) { a = { ok: false, error: 'The server answered ' + (res.status || 'nothing') }; }
    if (a && typeof a === 'object') a.status = res.status;
    return a || { ok: false, error: 'The server gave no answer' };
  }
  async function get(path, o) { return answer(await C.apiFetch(path + '?' + q(o))); }
  async function post(path, body) { return answer(await C.apiFetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })); }
  function said(err) { return (err && err.message) || String(err || 'Something went wrong'); }
  // Node's own words for the two refusals a disk gives, as a person would say them.
  function plain(s, path) { s = String(s || ''); return /^(EACCES|EPERM)/.test(s) ? 'Permission denied: ' + norm(path) : /^ENOENT/.test(s) ? 'It is not there: ' + norm(path) : s; }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many || one + 's'); }

  // ─── Paths (the server's own, absolute; either slash) ───

  function cut(p) { p = String(p || ''); return Math.max(p.lastIndexOf('/'), p.lastIndexOf(BS)); }
  function base(p) { p = String(p || ''); while (p.length > 1 && cut(p) === p.length - 1) p = p.slice(0, -1); return p.slice(cut(p) + 1); }
  function parent(p) { var i = cut(p); return i > 0 ? (p.charAt(i - 1) === ':' ? p.slice(0, i + 1) : p.slice(0, i)) : i === 0 ? p.slice(0, 1) : ''; }
  function sepOf(p) { return String(p).indexOf(BS) >= 0 && String(p).indexOf('/') < 0 ? BS : '/'; }
  function norm(p) { return String(p || '').split(BS).join('/').replace(/\/+$/, ''); }
  function under(dir, p) { var a = norm(dir), b = norm(p); return b === a || b.indexOf(a + '/') === 0; }
  function abs(p) { return /^([a-zA-Z]:[\\/]|[\\/])/.test(p); }
  function join(dir, p) { var s = sepOf(dir); return String(dir).replace(/[\\/]+$/, '') + s + String(p).split('/').join(s); }
  function rootOf(project) { return (C.root && C.root(project)) || (S && S.project === project && S.dir ? S.dir.root : '') || ''; }
  // A path as it is said: from the project's folder when it is inside it.
  function rel(project, p) {
    var r = rootOf(project);
    if (r && abs(p) && under(r, p)) return norm(p).slice(norm(r).length + 1);
    return norm(p);
  }
  // A folder's name as it is said: the project's own folder by its name.
  function said1(project, dir) { return rel(project, dir) || base(dir) || dir; }
  function same(a, b) { return norm(a) === norm(b); }

  function ext(n) { n = base(n).toLowerCase(); var i = n.lastIndexOf('.'); return i > 0 ? n.slice(i + 1) : ''; }
  function size(n) {
    n = Number(n);
    if (!isFinite(n) || n < 0) return '';
    if (n < 1024) return n + ' B';
    var u = ['KB', 'MB', 'GB', 'TB'], i = -1;
    do { n /= 1024; i++; } while (n >= 1023.5 && i < u.length - 1);
    return (n < 10 ? n.toFixed(1) : String(Math.round(n))) + ' ' + u[i];
  }

  var PICS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'svg', 'avif'];
  var SOURCE_PICS = ['svg'];         // a picture whose file is text worth editing
  // Never text, whatever their first bytes: said at once, without fetching them.
  var BINARY = ('zip gz tgz bz2 xz 7z rar tar jar war apk aab ipa dmg iso exe msi dll so dylib a o obj lib bin class pyc wasm db sqlite sqlite3 mdb '
    + 'mp3 m4a aac ogg oga opus flac wav wma mp4 m4v mov avi mkv webm mpg mpeg woff woff2 ttf otf eot psd ai sketch fig heic tif tiff raw '
    + 'doc docx xls xlsx ppt pptx odt ods odp keystore jks p12 pfx').split(' ');
  var KIND = {};
  function kinds(ic, s) { s.split(' ').forEach(function (e) { KIND[e] = ic; }); }
  kinds('code', 'js mjs cjs ts mts cts tsx jsx json jsonl html htm css scss sass less py pyw go rs java kt kts c h cc cpp cxx hpp cs swift rb php lua sql vue svelte xml scala dart r pl ex exs clj wat graphql proto');
  kinds('terminal', 'sh bash zsh fish ps1 psm1 bat cmd');
  kinds('settings', 'yml yaml toml ini conf cfg env properties editorconfig example plist');
  kinds('file-text', 'md mdx markdown txt rst tex doc docx odt rtf');
  kinds('list', 'log csv tsv xls xlsx ods');
  kinds('image', PICS.join(' ') + ' heic tif tiff psd');
  kinds('book', 'pdf epub');
  kinds('archive', 'zip gz tgz bz2 xz 7z rar tar jar apk aab dmg iso');
  kinds('database', 'db sqlite sqlite3 mdb');
  kinds('music', 'mp3 m4a aac ogg oga opus flac wav wma');
  kinds('film', 'mp4 m4v mov avi mkv webm mpg mpeg');
  kinds('lock', 'lock pem key crt cer p12 pfx keystore jks');
  kinds('type', 'woff woff2 ttf otf eot');
  function iconOf(n, isDir) {
    if (isDir) return 'folder';
    var b = base(n).toLowerCase();
    if (b === 'dockerfile' || b.indexOf('dockerfile.') === 0) return 'docker';
    if (b === '.env' || b.indexOf('.env.') === 0) return 'settings';
    if (b.indexOf('.git') === 0) return 'git-branch';
    if (b === 'package-lock.json') return 'lock';
    return KIND[ext(n)] || 'file';
  }

  // One name, not a path; the server refuses the same.
  function badName(n) {
    if (n.indexOf('/') >= 0 || n.indexOf(BS) >= 0) return 'A name cannot contain / or ' + BS;
    if (n === '.' || n === '..') return 'That name is not allowed';
    return '';
  }

  // ═══ An open file (a tab of the Files tab, or a window) ═══

  var docs = [];            // every open file, in either place
  var docN = 0;

  function findDoc(project, path) { return docs.filter(function (d) { return d.project === project && same(d.path, path); })[0] || null; }
  function tabsOf(project) { return docs.filter(function (d) { return d.project === project && d.host === 'tab'; }); }

  function newDoc(project, path, o) {
    o = o || {};
    var d = {
      id: ++docN, project: project, path: path, asSource: !!o.asSource, line: o.line || 0, onSaved: o.onSaved ? [o.onSaved] : [],
      host: '', win: null, kind: '', state: 'load', why: '', orig: null, eol: NL, view: null, area: null, dirty: false, saving: null, edit: false,
      ro: !!o.outside, size: typeof o.size === 'number' ? o.size : null, gone: false, moved: false, changed: false, git: null,
      el: make('div', 'fl-doc'), seq: 0,
    };
    d.band = make('div', 'fl-bands', d.el);
    d.body = make('div', 'fl-doc__b', d.el);
    docs.push(d);
    return d;
  }
  function nameOf(d) { return base(d.path); }
  function folderOf(d) { return said1(d.project, parent(d.path)); }
  function editable(d) { return d.kind === 'text' && d.state === 'ok' && !d.ro && !d.notUtf8; }

  // What stands in the middle of an empty place: an icon, a title, a line, buttons.
  function empty(ic, title, line, acts) {
    var n = make('div', 'fl-empty');
    if (ic) icon(ic, make('span', 'fl-empty__ic', n));
    make('div', 'fl-empty__t', n, title);
    if (line) make('div', 'fl-empty__s', n, line);
    if (acts && acts.length) { var a = make('div', 'fl-empty__a', n); acts.forEach(function (x) { btn(x.label, '', x.icon, a, x.run); }); }
    return n;
  }
  // F11: why it is not shown, and Download.
  function blocked(d, why) {
    d.state = 'none'; d.why = why;
    only(d.body, empty(iconOf(d.path), 'This file cannot be shown here', why, [{ label: 'Download', icon: 'download', run: function () { download(d.project, d.path, d.size); } }]));
    drawDoc(d);
  }
  function broken(d, title, why) {
    d.state = 'err'; d.why = why;
    only(d.body, empty('alert-circle', title, why, [{ label: 'Try again', icon: 'refresh', run: function () { load(d); } }]));
    drawDoc(d);
  }
  function binaryWords(d) { return 'It looks like a binary file' + (d.size !== null ? ', ' + size(d.size) : '') + '.'; }

  async function load(d) {
    var seq = ++d.seq, e = ext(d.path);
    d.state = 'load'; d.gone = false; d.changed = false;
    dropView(d);
    d.kind = !d.asSource && PICS.indexOf(e) >= 0 ? 'image' : !d.asSource && e === 'pdf' ? 'pdf' : 'text';
    d.body.textContent = '';
    make('div', 'fl-load', d.body, 'Loading\u2026');
    drawDoc(d);
    try {
      if (d.kind === 'text') {
        if (BINARY.indexOf(e) >= 0) { await sizeOf(d); if (seq === d.seq) blocked(d, binaryWords(d)); return; }
        var a = await get('/api/files/read', { project: d.project, file: d.path });
        if (seq !== d.seq) return;
        if (!a.ok) {
          if (/too large/i.test(a.error || '')) { await sizeOf(d); if (seq === d.seq) blocked(d, 'It is larger than 1 MB' + (d.size !== null ? ': ' + size(d.size) : '') + '.'); return; }
          broken(d, a.status === 404 ? 'This file is not there' : 'This file could not be read', a.status === 404 ? norm(d.path) : a.error || '');
          return;
        }
        if (typeof a.size === 'number') d.size = a.size;
        if (String(a.content).slice(0, 8000).indexOf('\u0000') >= 0) { blocked(d, binaryWords(d)); return; }
        d.state = 'ok'; d.rev = a.rev || '';
        setText(d, String(a.content));
        drawDoc(d);
        askGit(d);
        return;
      }
      var l = await post('/api/files/download-link', { project: d.project, file: d.path });
      if (seq !== d.seq) return;
      if (!l.ok) { broken(d, /not found/i.test(l.error || '') ? 'This file is not there' : 'This file could not be read', l.error || ''); return; }
      var url = location.origin + l.url + '?inline=1';
      d.state = 'ok';
      d.body.textContent = '';
      if (d.kind === 'pdf') { var f = make('iframe', 'fl-pdf', d.body); f.title = nameOf(d); f.src = url; }
      else picture(d, url);
      drawDoc(d);
      askGit(d);
    } catch (err) { if (seq === d.seq) broken(d, 'This file could not be read', said(err)); }
  }
  // The size of a file opened by its path alone (a chat's link), for what F11 says; nothing where it is not answered.
  async function sizeOf(d) {
    if (d.size !== null) return;
    try { var a = await get('/api/files/resolve', { project: d.project, path: d.path }); if (a.ok && typeof a.size === 'number') d.size = a.size; } catch (e) { /* the words do without */ }
  }

  // ── The text: CodeMirror with the design system's colours ──

  var cmLook = null;
  function look() {
    if (cmLook) return cmLook;
    var CM = window.CM, t = CM.tags;
    var theme = CM.EditorView.theme({
      '&': { color: 'var(--t1)', backgroundColor: 'transparent', height: '100%', fontSize: '12px' },
      '&.cm-focused': { outline: 'none' },
      '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '20px', overflow: 'auto' },
      '.cm-content': { caretColor: 'var(--t1)', padding: '8px 0 24px' },
      '.cm-line': { padding: '0 12px 0 0' },
      '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--t1)' },
      // The caret stands still: a blink would draw a still screen for as long as a file has the focus.
      '&.cm-focused > .cm-scroller > .cm-cursorLayer': { animation: 'none' },
      '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': { backgroundColor: 'color-mix(in srgb, var(--accent) 30%, transparent)' },
      '.cm-gutters': { backgroundColor: 'transparent', color: 'var(--t3)', border: '0' },
      '.cm-lineNumbers .cm-gutterElement': { minWidth: '40px', padding: '0 4px 0 8px' },
      '.cm-foldGutter .cm-gutterElement': { width: '14px', color: 'var(--t3)' },
      '.cm-activeLine': { backgroundColor: 'transparent' },
      '&.cm-focused .cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--bg2) 60%, transparent)' },
      '.cm-activeLineGutter': { backgroundColor: 'transparent' },
      '&.cm-focused .cm-activeLineGutter': { color: 'var(--t1)' },
      '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': { backgroundColor: 'var(--bg3)', outline: '1px solid var(--line-2)' },
      '.cm-selectionMatch': { backgroundColor: 'var(--bg3)' },
      '.cm-searchMatch': { backgroundColor: 'color-mix(in srgb, var(--accent) 24%, transparent)', borderRadius: '2px' },
      '.cm-searchMatch-selected': { backgroundColor: 'color-mix(in srgb, var(--accent) 50%, transparent)' },
      '.cm-foldPlaceholder': { backgroundColor: 'var(--bg3)', border: '0', color: 'var(--t2)', padding: '0 4px' },
      '.cm-panels': { backgroundColor: 'var(--bg1)', color: 'var(--t1)', fontFamily: 'var(--sans)' },
      '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--line)' },
      // The editor's "Go to line" (Ctrl Alt G) is the one panel left that it draws itself.
      '.cm-panels.cm-panels-bottom': { borderTop: '1px solid var(--line)' },
      '.cm-dialog': { padding: '8px 12px', fontSize: '12px' },
      '.cm-textfield': { height: '28px', boxSizing: 'border-box', padding: '0 8px', margin: '0 8px', border: '1px solid var(--line-2)', borderRadius: 'var(--r-ctl)', backgroundColor: 'var(--bg2)', color: 'var(--t1)', fontSize: '12.5px', fontFamily: 'var(--sans)' },
      '.cm-button': { height: '28px', boxSizing: 'border-box', padding: '0 10px', margin: '0', border: '1px solid var(--line-2)', borderRadius: 'var(--r-ctl)', background: 'var(--bg2)', backgroundImage: 'none', color: 'var(--t1)', font: '500 12px/1 var(--sans)', textTransform: 'capitalize', cursor: 'pointer' },
      '.cm-tooltip': { backgroundColor: 'var(--bg2)', border: '1px solid var(--line-2)', borderRadius: 'var(--r-ctl)', color: 'var(--t1)' },
      '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: 'var(--bg3)', color: 'var(--t1)' },
    }, { dark: true });
    // Code colours are the categorical palette's (0.3): the one place besides charts and the graph's lanes.
    var hl = CM.HighlightStyle.define([
      { tag: [t.keyword, t.modifier, t.self, t.operatorKeyword, t.null, t.bool, t.definitionKeyword, t.moduleKeyword, t.controlKeyword], color: 'var(--series-5)' },
      { tag: [t.string, t.special(t.string), t.regexp, t.inserted, t.attributeValue], color: 'var(--series-7)' },
      { tag: [t.number, t.atom, t.constant(t.name), t.standard(t.name), t.color, t.escape, t.changed], color: 'var(--series-2)' },
      { tag: [t.function(t.variableName), t.function(t.propertyName), t.labelName, t.macroName], color: 'var(--series-1)' },
      { tag: [t.typeName, t.namespace, t.annotation], color: 'var(--series-3)' },
      { tag: [t.tagName, t.deleted, t.heading], color: 'var(--series-8)' },
      { tag: [t.attributeName], color: 'var(--series-6)' },
      { tag: [t.propertyName, t.definition(t.propertyName), t.variableName, t.className, t.name], color: 'var(--t1)' },
      { tag: [t.comment, t.meta, t.processingInstruction, t.quote], color: 'var(--t3)' },
      { tag: [t.link, t.url], color: 'var(--series-1)', textDecoration: 'underline' },
      { tag: t.heading, fontWeight: '500' },
      { tag: t.strong, fontWeight: '500' },
      { tag: t.emphasis, fontStyle: 'italic' },
      { tag: t.strikethrough, textDecoration: 'line-through' },
      { tag: t.invalid, color: 'var(--bad)' },
    ]);
    cmLook = [theme, CM.syntaxHighlighting(hl)];
    return cmLook;
  }

  // ── Find in a file (F8): the editor's own search behind the design system's parts, row for row as on Android ──

  var FIND_MOST = 2000, findQuiet = false;
  function findBar(view) {
    var CM = window.CM, n = make('div', 'ds fl-fb'), small = phone() ? 'ds-field--32' : 'ds-field--28', hits = [], at = -1, q0 = CM.getSearchQuery(view.state);
    n.setAttribute('role', 'search'); n.setAttribute('aria-label', 'Find in the file');
    function field(host, says, ic) {
      var f = make('label', 'ds-field ' + small, host);
      if (ic) icon(ic, f);
      var i = make('input', 'ds-field__input', f);
      i.type = 'text'; i.placeholder = says; i.autocomplete = 'off'; i.spellcheck = false;
      i.setAttribute('aria-label', says); i.setAttribute('autocapitalize', 'off'); i.setAttribute('autocorrect', 'off');
      i.addEventListener('input', typed);
      return i;
    }
    function check(host, says) {
      var l = make('label', 'ds-check', host), i = make('input', 'ds-check__input', l);
      i.type = 'checkbox'; icon('check', make('span', 'ds-check__box', l)).parentNode.setAttribute('aria-hidden', 'true'); make('span', 'ds-check__t', l, says);
      i.addEventListener('change', typed);
      return i;
    }
    var r1 = make('div', 'fl-fb__r', n), find = field(r1, 'Find', 'search'), count = make('span', 'ds-field__note ds-mono fl-fb__n', find.parentNode);
    find.setAttribute('main-field', 'true'); find.setAttribute('enterkeyhint', 'search'); count.setAttribute('role', 'status');
    var up = ib('chevron-up', 'The one before', r1, function () { step(-1); }), down = ib('chevron-down', 'The next one', r1, function () { step(1); });
    ib('x', 'Close Find', r1, function () { CM.closeSearchPanel(view); });
    var r2 = make('div', 'fl-fb__r', n), put = field(r2, 'Replace with');
    var one = btn('Replace', 'ds-btn--ghost ds-btn--sm', '', r2, function () { replace(false); }), all = btn('All', 'ds-btn--ghost ds-btn--sm', '', r2, function () { replace(true); }, 'Replace all');
    var r3 = make('div', 'fl-fb__r fl-fb__c', n), sameCase = check(r3, 'Match case'), word = check(r3, 'Whole word'), re = check(r3, 'Regular expression');

    function exact() { var s = view.state.selection.main; for (var i = 0; i < hits.length; i++) if (hits[i].from === s.from && hits[i].to === s.to) return i; return -1; }
    function near(from) { for (var i = 0; i < hits.length; i++) if (hits[i].from >= from) return i; return hits.length ? 0 : -1; }
    function show(i) { view.dispatch({ selection: { anchor: hits[i].from, head: hits[i].to }, effects: CM.EditorView.scrollIntoView(hits[i].from, { y: 'nearest', yMargin: 48 }), userEvent: 'select.search' }); }
    function typed() {
      var from = view.state.selection.main.from;
      view.dispatch({ effects: CM.setSearchQuery.of(new CM.SearchQuery({ search: find.value, replace: put.value, caseSensitive: sameCase.checked, wholeWord: word.checked, regexp: re.checked, literal: true })) });
      if (this !== put && hits.length) show(near(from));
    }
    // With the caret moved away from a match, the number is the next one's: down goes to it, up to the one before.
    function step(by) { if (hits.length) show(by > 0 && exact() < 0 ? at : (at + by + hits.length) % hits.length); }
    function replace(every) {
      if (!hits.length || view.state.readOnly) return;
      if (every) { CM.replaceAll(view); return; }
      if (exact() < 0) show(at);
      CM.replaceNext(view);
    }
    function look1() {
      hits = [];
      if (q0.valid) { var c = q0.getCursor(view.state); while (hits.length < FIND_MOST && !c.next().done) hits.push({ from: c.value.from, to: c.value.to }); }
    }
    function draw1() {
      var i = exact(), bad = !!q0.search && !q0.valid;
      at = i >= 0 ? i : near(view.state.selection.main.from);
      text(count, !q0.search ? '' : bad ? 'Not valid' : hits.length ? (at + 1) + ' of ' + hits.length + (hits.length >= FIND_MOST ? '+' : '') : 'None');
      if (bad) attr(find, 'aria-invalid', 'true'); else find.removeAttribute('aria-invalid');
      [up, down, one, all].forEach(function (b) { if (b.disabled !== !hits.length) b.disabled = !hits.length; });
      hide(r2, view.state.readOnly);
    }
    function fill1() {
      if (find.value !== q0.search) find.value = q0.search;
      if (put.value !== q0.replace) put.value = q0.replace;
      sameCase.checked = q0.caseSensitive; word.checked = q0.wholeWord; re.checked = q0.regexp;
    }
    n.addEventListener('keydown', function (e) {
      if (e.isComposing) return;
      if (CM.runScopeHandlers(view, e, 'search-panel')) { e.preventDefault(); e.stopPropagation(); return; }
      if (e.key !== 'Enter' || (e.target !== find && e.target !== put)) return;
      e.preventDefault();
      if (e.target === find) step(e.shiftKey ? -1 : 1); else replace(false);
    });
    fill1(); look1(); draw1();
    return {
      dom: n, top: true,
      mount: function () { if (!findQuiet) { find.focus(); find.select(); } },
      update: function (u) {
        var q1 = CM.getSearchQuery(u.state), other = !q1.eq(q0);
        if (other) { q0 = q1; fill1(); }
        if (other || u.docChanged) look1();
        if (other || u.docChanged || u.selectionSet || u.startState.readOnly !== u.state.readOnly) draw1();
      },
    };
  }

  function dropView(d) { if (d.view) { try { d.view.destroy(); } catch (e) { /* gone already */ } } d.view = null; d.area = null; d.ed = null; }

  /** The line endings of a text: the one it has most, and, only where they differ, each line's own. */
  function endings(s) {
    var all = s.match(/\r\n?|\n/g) || [], n = {}, most = NL;
    all.forEach(function (x) { n[x] = (n[x] || 0) + 1; });
    Object.keys(n).forEach(function (x) { if (n[x] > (n[most] || 0)) most = x; });
    return { most: most, each: Object.keys(n).length > 1 ? all : null };
  }
  /** The text as it goes to disk. */
  function written(d, t) {
    if (!d.eols) return d.eol === NL ? t : t.split(NL).join(d.eol);
    return t.split(NL).map(function (l, i, a) { return i < a.length - 1 ? l + (d.eols[i] || d.eol) : l; }).join('');
  }
  /** Each line's own ending after a change: what was not touched keeps it, a new line has the file's usual one. */
  function eolsOver(d, u) {
    var was = u.startState.doc, out = [], at = 0;
    u.changes.iterChanges(function (fa, ta, fb, tb, put) {
      out = out.concat(d.eols.slice(at, was.lineAt(fa).number - 1));
      for (var i = 1; i < put.lines; i++) out.push(d.eol);
      at = was.lineAt(ta).number - 1;
    });
    return out.concat(d.eols.slice(at));
  }

  function setText(d, content) {
    // The editor's lines end in \n; the file's own endings are put back on saving, line by line where they are mixed.
    var e = endings(content);
    d.eol = e.most; d.eols = d.origEols = e.each;
    d.notUtf8 = content.indexOf('\ufffd') >= 0;
    d.disk = content;
    var t = content.replace(/\r\n?/g, NL);
    d.body.textContent = '';
    // By a finger a file opens to be read; Edit makes it a field. With a mouse it can be typed in at once.
    d.edit = editable(d) && (d.edit || !narrowDoc(d));
    var CM = window.CM;
    if (CM && CM.HighlightStyle) {
      var ed = d.ed = new CM.Compartment();
      d.view = new CM.EditorView({
        doc: t, parent: d.body,
        extensions: [
          CM.Prec.highest(CM.keymap.of([{ key: 'Mod-s', run: function () { save(d); return true; } }])),
          look(), CM.basicSetup, CM.getLangExtension(norm(d.path)), ed.of(editing(d)),
          CM.EditorView.contentAttributes.of({ 'aria-label': nameOf(d) }),
          CM.search ? CM.search({ top: true, literal: true, createPanel: findBar }) : [],
          CM.EditorView.updateListener.of(function (u) { if (u.docChanged) { var on = !u.state.doc.eq(d.orig); if (d.eols) d.eols = on ? eolsOver(d, u) : d.origEols; setDirty(d, on); } }),
        ],
      });
      d.orig = d.view.state.doc;
      if (d.line) toLine(d, d.line);
    } else {
      d.area = make('textarea', 'fl-area ds-mono', d.body);
      d.area.spellcheck = false; d.area.value = t; d.area.readOnly = !d.edit;
      d.orig = t;
      d.area.addEventListener('input', function () { setDirty(d, d.area.value !== d.orig); });
      d.area.addEventListener('keydown', function (e) { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); save(d); } });
    }
    setDirty(d, false);
  }
  function editing(d) { var CM = window.CM; return [CM.EditorState.readOnly.of(!d.edit), CM.EditorView.editable.of(!!d.edit)]; }
  function setEdit(d, on) {
    if (d.edit === on || !editable(d)) return;
    d.edit = on;
    if (d.view) d.view.dispatch({ effects: d.ed.reconfigure(editing(d)) });
    if (d.area) d.area.readOnly = !on;
    drawDoc(d);
    if (on) focusText(d);
  }
  function focusText(d) { if (d.view) { d.view.requestMeasure(); if (d.edit) d.view.focus(); } else if (d.area && d.edit) d.area.focus(); }
  function toLine(d, n) {
    if (!d.view) return;
    var doc = d.view.state.doc, at = doc.line(Math.max(1, Math.min(n, doc.lines))).from;
    d.view.dispatch({ selection: { anchor: at }, effects: window.CM.EditorView.scrollIntoView(at, { y: 'center' }) });
  }
  function textOf(d) { return d.view ? d.view.state.doc.toString() : d.area ? d.area.value : ''; }
  function setDirty(d, on) { if (d.dirty === on) return; d.dirty = on; guard(); drawDoc(d); }

  // Leaving the page asks too, and only while something is not saved. In the desktop app a page that asks is a window
  // that does not close and cannot say why, so there the text is kept on this computer and is back when the project is.
  var guarded = false, KEPT = 'crundi_files_unsaved';
  function leaving(e) { e.preventDefault(); e.returnValue = ''; }
  function guard() {
    var on = docs.some(function (d) { return d.dirty; });
    if (on === guarded) return;
    guarded = on;
    window[on ? 'addEventListener' : 'removeEventListener']('beforeunload', window.api ? keep : leaving);
  }
  function kept() { try { return JSON.parse(localStorage.getItem(KEPT) || '[]') || []; } catch (e) { return []; } }
  function keepOnly(l) { try { if (l.length) localStorage.setItem(KEPT, JSON.stringify(l)); else localStorage.removeItem(KEPT); return true; } catch (e) { return false; } }
  function keep() {
    var l = kept();                 // another project's, not come back to yet
    docs.forEach(function (d) { if (d.dirty && editable(d)) { l = l.filter(function (k) { return k.project !== d.project || !same(k.path, d.path); }); l.push({ project: d.project, path: d.path, asSource: d.asSource, disk: d.disk, rev: d.rev || '', text: textOf(d) }); } });
    // No room for all of them: the newest that fit.
    while (l.length && !keepOnly(l)) l.shift();
  }
  function unkeep(project) {
    if (!window.api || !project) return;
    var l = kept(), mine = l.filter(function (k) { return k.project === project; });
    if (!mine.length) return;
    keepOnly(l.filter(function (k) { return k.project !== project; }));
    Promise.all(mine.map(async function (k) {
      if (findDoc(project, k.path)) return;
      var d = newDoc(project, k.path, { asSource: k.asSource, outside: outside(project, k.path) });
      d.host = 'tab';
      if (!S.at[project]) S.at[project] = d;
      await load(d);
      if (docs.indexOf(d) < 0) return;
      var there = d.state === 'ok';
      if (!there || d.disk !== k.disk) { dropView(d); d.kind = 'text'; d.state = 'ok'; setText(d, k.disk); d.rev = k.rev; d.changed = there; d.gone = !there; }
      setEdit(d, true);
      retype(d, k.text);
      drawDoc(d);
    })).then(function () { draw(); C.toast((mine.length === 1 ? base(mine[0].path) + ' is' : mine.length + ' files are') + ' open again in Files, with what you had not saved'); });
  }
  // Other text in its place, changed only where it differs.
  function retype(d, t) {
    if (!d.view) { if (d.area) { d.area.value = t; setDirty(d, t !== d.orig); } return; }
    var was = textOf(d), a = 0, b = 0, n = Math.min(was.length, t.length);
    while (a < n && was.charCodeAt(a) === t.charCodeAt(a)) a++;
    while (b < n - a && was.charCodeAt(was.length - 1 - b) === t.charCodeAt(t.length - 1 - b)) b++;
    d.view.dispatch({ changes: { from: a, to: was.length - b, insert: t.slice(a, t.length - b) } });
  }

  // ── Saving ──

  /** -> { ok, error? }. The text stays whatever comes of it. */
  function save(d) {
    if (d.saving) return d.saving;
    if (!editable(d) || (!d.dirty && !d.gone)) return Promise.resolve({ ok: true });
    d.saving = doSave(d).then(function (a) { d.saving = null; drawDoc(d); return a; });
    drawDoc(d);
    return d.saving;
  }
  // Claude, or another window, may have written the file since it was read: then saving would undo that, so it is asked
  // about. A server with files-guard compares and writes in one go; before one without it, the file is read first.
  async function doSave(d) {
    var t = textOf(d), doc = d.view ? d.view.state.doc : t, content = written(d, t), eols = d.eols;
    var guard1 = cap('files-guard') && (d.gone || !!d.rev), from = d.gone ? 'none' : d.rev, a;
    d.failed = '';
    try {
      if (!guard1) { if (!await mayWrite(d, content, d.gone ? 'none' : '')) return refused(d); }
      for (;;) {
        a = await post('/api/files/write', Object.assign({ project: d.project, file: d.path, content: content }, guard1 ? { base: from } : null));
        if (!guard1 || a.status !== 409 || (a.code !== 'stale' && a.code !== 'gone')) break;
        var now = await mayWrite(d, content, '', a.rev);
        if (!now) return refused(d);
        from = now.rev;                 // what the person was asked about, and nothing newer
      }
      if (!a.ok) throw new Error(a.error === 'Invalid path' ? 'It is outside this project' : a.error || 'The server refused it');
      d.orig = doc; d.origEols = eols; d.disk = content; d.rev = a.rev || ''; d.gone = false; d.changed = false; d.failed = '';
      d.size = window.TextEncoder ? new TextEncoder().encode(content).length : d.size;
      setDirty(d, d.view ? !d.view.state.doc.eq(doc) : textOf(d) !== doc);
      C.toast('Saved ' + nameOf(d), 'success');
      d.onSaved.forEach(function (f) { try { f(d.path); } catch (e) { /* the caller's */ } });
      if (S && S.shown && S.project === d.project) touched(parent(d.path));
      askGit(d);
      return { ok: true };
    } catch (err) {
      d.failed = said(err);
      return { ok: false, error: d.failed };
    }
  }

  function refused(d) { return { ok: false, error: d.gone ? 'Not saved: the file is no longer on disk' : 'Not saved: the file on disk is newer' }; }
  /** What is on disk now, looked at before text is put over it. was: 'none' when it is known to be gone.
      -> { rev } to write over, or null when the person said no. A look that fails stops the save. */
  async function mayWrite(d, content, was, rev409) {
    var now = await get('/api/files/read', { project: d.project, file: d.path });
    // Too large to read (over 1 MB, on any server): it changed on disk, so it is asked about as such, with the rev the
    // refusal gave when there was one (F208).
    if (!now.ok && (now.code === 'too-large' || /too large/i.test(now.error || ''))) {
      if (await DS().ask({ title: 'Save over a newer ' + nameOf(d) + '?', body: 'It changed on disk since you opened it, and it is too large to look at here. Saving puts your text in its place.', confirm: 'Save over it', danger: true })) return { rev: now.rev || rev409 || '' };
      d.gone = false; d.changed = true;
      return null;
    }
    if (!now.ok && now.status !== 404) throw new Error('the file on disk could not be checked. ' + (now.error || 'The server gave no answer'));
    if (!now.ok) {
      if (was === 'none' || await DS().ask({ title: 'Put ' + nameOf(d) + ' back?', body: 'It was deleted on disk since you opened it. Saving makes it again.', confirm: 'Save' })) return { rev: 'none' };
      d.gone = true;
      return null;
    }
    if (now.content === content || now.content === d.disk) return { rev: now.rev || '' };
    if (await DS().ask({ title: 'Save over a newer ' + nameOf(d) + '?', body: 'It changed on disk since you opened it. Saving puts your text in its place.', confirm: 'Save over it', danger: true })) return { rev: now.rev || '' };
    d.gone = false; d.changed = true;   // said over the text, with the way to read it again
    return null;
  }

  /** Before text is lost: Save and close, Discard, or stay. -> true when it may close. */
  async function mayClose(d) {
    if (!d.dirty) return true;
    var p = { title: 'Discard your changes?', body: nameOf(d) + ' has changes that are not saved.' };
    if (!editable(d)) return DS().ask(Object.assign(p, { confirm: 'Discard', danger: true }));
    var a = await DS().ask(Object.assign(p, { confirm: 'Save and close' }), { onOk: function () { return save(d); }, alt: { label: 'Discard', danger: true } });
    return !!a;
  }
  async function closeDoc(d) {
    if (d.closing) return false;
    d.closing = true;
    var yes = await mayClose(d);
    d.closing = false;
    if (!yes) return false;
    dropDoc(d);
    return true;
  }
  /** Back from a file to its list. A phone shows no open files beside the list, so there the file closes (asking first when it is not saved). */
  function toList() {
    var d = S.at[S.project];
    if (phone() && d) { closeDoc(d).then(function (yes) { if (yes) { S.side = 'list'; draw(); } }); return; }
    S.side = 'list'; draw();
  }
  function dropDoc(d) {
    var tabs = tabsOf(d.project), i = tabs.indexOf(d);
    var at = docs.indexOf(d);
    if (at >= 0) docs.splice(at, 1);
    d.dirty = false; d.seq++;
    guard();
    dropView(d);
    if (d.el.parentNode) d.el.parentNode.removeChild(d.el);
    if (d.win) { var w = d.win; d.win = null; dropWin(w); }
    if (S && S.at[d.project] === d) {
      var left = tabs.filter(function (x) { return x !== d; });
      S.at[d.project] = left[Math.min(i, left.length - 1)] || null;
      if (S.project === d.project && !S.at[d.project]) S.side = 'list';
    }
    draw();
  }

  /** What is on disk now, looked at when the file is come back to: a same answer changes nothing. */
  async function recheck(d) {
    if (!d || d.kind !== 'text' || d.state !== 'ok' || d.saving) return;
    var seq = d.seq, a;
    try { a = await get('/api/files/read', { project: d.project, file: d.path }); } catch (e) { return; }
    if (seq !== d.seq || d.saving || docs.indexOf(d) < 0) return;
    if (!a.ok) { if (a.status === 404 && !d.gone) { d.gone = true; drawDoc(d); } return; }
    if (d.gone) { d.gone = false; drawDoc(d); }
    if (a.content === d.disk) { d.rev = a.rev || ''; if (d.changed) { d.changed = false; drawDoc(d); } return; }
    if (d.dirty) { if (!d.changed) { d.changed = true; drawDoc(d); } return; }
    fresh(d, a.content, a.rev);
  }
  function fresh(d, content, rev) {
    var CM = window.CM, top = d.view ? d.view.scrollDOM.scrollTop : 0, find = d.view && CM.search && d.view.dom.querySelector('.fl-fb') ? CM.getSearchQuery(d.view.state) : null;
    dropView(d);
    d.line = 0; d.changed = false; d.rev = rev || '';
    setText(d, content);
    if (find && d.view) { findQuiet = true; try { CM.openSearchPanel(d.view); d.view.dispatch({ effects: CM.setSearchQuery.of(find) }); } finally { findQuiet = false; } }
    if (d.view && top) { var v = d.view; v.requestMeasure({ read: function () {}, write: function () { v.scrollDOM.scrollTop = top; } }); }
    drawDoc(d);
  }

  // Whether git has it as changed, for "Open in Git": asked only where the Git tab can show it.
  async function askGit(d) {
    if (!C.openInGit || !cap('git-graph') || !under(rootOf(d.project) || BS, d.path)) return;
    var r = repoOf(d.project, d.path);
    if (r === null) return;
    try {
      var a = await get('/api/git/info', { project: d.project, repo: r.repo });
      if (!a.ok) return;
      var f = norm(d.path).slice(norm(r.dir).length + 1), was = !!d.git;
      d.git = (a.files || []).some(function (x) { return x.file === f; }) ? f : null;
      if (was !== !!d.git) drawDoc(d);
    } catch (e) { /* no mark */ }
  }
  var repos = {};           // project -> [{ repo, dir }]
  async function loadRepos(project) {
    if (!C.openInGit || !cap('git-graph')) return;
    try { var a = await get('/api/git/repos', { project: project }); if (a.ok && a.repos) repos[project] = a.repos.map(function (r) { return { repo: r.repo, dir: r.dir }; }); } catch (e) { /* the rows go without */ }
  }
  function repoOf(project, p) {
    var best = null;
    (repos[project] || []).forEach(function (r) { if (under(r.dir, p) && !same(r.dir, p) && (!best || r.dir.length > best.dir.length)) best = r; });
    return best;
  }
  // The path whole, and with it the repository and the path in it: a file may be in one inside the project.
  function toGit(p, view) {
    var r = repoOf(C.project(), p);
    C.openInGit(p, view, r ? { repo: r.repo, file: norm(p).slice(norm(r.dir).length + 1) } : null);
  }
  // Someone who works in their own copy has no history and no blame, here as in the Git tab.
  function gitCan(project, p) { return !!C.openInGit && !shut() && cap('git-graph') && project === C.project() && !!repoOf(project, p); }

  // ── A picture: fitted, zoomed and moved ──

  function picture(d, url) {
    var box = make('div', 'fl-pic', d.body), img = make('img', 'fl-pic__i', box);
    var bar = make('div', 'fl-zoom', d.body), z = { k: 1, x: 0, y: 0 }, pts = {}, start = null;
    img.alt = nameOf(d); img.draggable = false;
    box.tabIndex = 0;
    box.setAttribute('aria-label', nameOf(d) + '. Plus and minus zoom, 0 fits it');
    ib('minus', 'Zoom out', bar, function () { by(1 / 1.5); });
    var pct = btn('', 'ds-btn--ghost ds-btn--sm fl-zoom__n', '', bar, function () { if (z.k === 1) { var r = full(); if (Math.abs(r - 1) > 0.01) set(r); else set(2); } else fit(); }, 'Fit it, or its own size');
    ib('plus', 'Zoom in', bar, function () { by(1.5); });
    img.onerror = function () { if (d.state === 'ok') blocked(d, 'It is not a picture this browser can draw' + (d.size !== null ? ', ' + size(d.size) : '') + '.'); };
    img.onload = write;
    img.src = url;

    // Fitted is k 1: the picture never larger than its own size, and never larger than the box. Its own size is full().
    function full() { return img.naturalWidth && img.offsetWidth ? img.naturalWidth / img.offsetWidth : 1; }
    function hold() {
      var ex = Math.max(0, (img.offsetWidth * z.k - box.clientWidth) / 2), ey = Math.max(0, (img.offsetHeight * z.k - box.clientHeight) / 2);
      z.x = Math.max(-ex, Math.min(ex, z.x)); z.y = Math.max(-ey, Math.min(ey, z.y));
    }
    function write() {
      hold();
      img.style.transform = z.k === 1 ? '' : 'translate(' + z.x.toFixed(1) + 'px,' + z.y.toFixed(1) + 'px) scale(' + z.k.toFixed(4) + ')';
      cls(box, 'is-zoomed', z.k > 1);
      text(pct.querySelector('.fl-btn__t'), Math.round(z.k / full() * 100) + '%');
    }
    function set(k, px, py) {
      var max = Math.max(8, full() * 8);
      k = Math.max(1, Math.min(max, k));
      // The point under the pointer stays where it is.
      var r = box.getBoundingClientRect(), cx = (px === undefined ? r.left + r.width / 2 : px) - r.left - r.width / 2, cy = (py === undefined ? r.top + r.height / 2 : py) - r.top - r.height / 2;
      z.x = cx - (cx - z.x) * (k / z.k); z.y = cy - (cy - z.y) * (k / z.k); z.k = k;
      write();
    }
    function by(f, px, py) { set(z.k * f, px, py); }
    function fit() { z.k = 1; z.x = z.y = 0; write(); }

    box.addEventListener('wheel', function (e) { e.preventDefault(); by(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)), e.clientX, e.clientY); }, { passive: false });
    box.addEventListener('dblclick', function (e) { if (z.k > 1) fit(); else set(Math.max(2, full()), e.clientX, e.clientY); });
    box.addEventListener('keydown', function (e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === '+' || e.key === '=') by(1.5); else if (e.key === '-') by(1 / 1.5); else if (e.key === '0') fit();
      else if (z.k > 1 && /^Arrow/.test(e.key)) { z.x += e.key === 'ArrowLeft' ? 40 : e.key === 'ArrowRight' ? -40 : 0; z.y += e.key === 'ArrowUp' ? 40 : e.key === 'ArrowDown' ? -40 : 0; write(); }
      else return;
      e.preventDefault();
    });
    function two() { var k = Object.keys(pts); return k.length < 2 ? null : [pts[k[0]], pts[k[1]]]; }
    function begin() {
      var t = two(), k = Object.keys(pts);
      start = t ? { d: Math.hypot(t[0].x - t[1].x, t[0].y - t[1].y) || 1, k: z.k } : k.length ? { x: pts[k[0]].x - z.x, y: pts[k[0]].y - z.y } : null;
    }
    box.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      pts[e.pointerId] = { x: e.clientX, y: e.clientY };
      try { box.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
      begin();
    });
    box.addEventListener('pointermove', function (e) {
      if (!pts[e.pointerId] || !start) return;
      pts[e.pointerId] = { x: e.clientX, y: e.clientY };
      var t = two();
      if (t && start.d) set(start.k * Math.hypot(t[0].x - t[1].x, t[0].y - t[1].y) / start.d, (t[0].x + t[1].x) / 2, (t[0].y + t[1].y) / 2);
      else if (z.k > 1 && start.x !== undefined) { z.x = e.clientX - start.x; z.y = e.clientY - start.y; write(); }
    });
    function lift(e) { if (pts[e.pointerId]) { delete pts[e.pointerId]; begin(); } }
    box.addEventListener('pointerup', lift);
    box.addEventListener('pointercancel', lift);
  }

  // ── What is said over a file, and its tools ──

  function band(kind, words, acts) {
    var b = make('div', 'fl-band' + (kind ? ' fl-band--' + kind : ''));
    icon('alert-circle', b);
    make('span', 'fl-band__t', b, words);
    acts.forEach(function (a) { btn(a.label, 'ds-btn--sm' + (a.main ? '' : ' ds-btn--ghost'), '', b, a.run); });
    return b;
  }
  function drawBands(d) {
    var k = [d.gone, d.changed, d.failed, d.notUtf8 && d.state === 'ok', d.ro && d.kind === 'text' && d.state === 'ok'].join('|');
    if (d.bandKey === k) return;
    d.bandKey = k;
    d.band.textContent = '';
    if (d.gone) {
      d.band.appendChild(band('warn', nameOf(d) + ' is no longer on disk', (editable(d) ? [{ label: 'Save to put it back', main: true, run: function () { setEdit(d, true); save(d); } }] : []).concat([{ label: 'Close', run: function () { dropIfClean(d); } }])));
    } else if (d.changed) {
      d.band.appendChild(band('warn', 'It changed on disk since you opened it', [{ label: 'Read it again', main: true, run: async function () { if (await DS().ask({ title: 'Discard your changes?', body: 'The text on disk takes the place of yours in ' + nameOf(d) + '.', confirm: 'Discard', danger: true })) load(d); } }, { label: 'Keep mine', run: function () { d.changed = false; drawDoc(d); } }]));
    }
    if (d.failed) d.band.appendChild(band('bad', 'Not saved: ' + d.failed, [{ label: 'Try again', main: true, run: function () { save(d); } }]));
    if (d.notUtf8 && d.state === 'ok') d.band.appendChild(band('', 'It is not in UTF-8, so it can be read here but not changed', []));
    else if (d.ro && d.kind === 'text' && d.state === 'ok') d.band.appendChild(band('', 'Outside this project: read and download only', []));
  }
  function dropIfClean(d) { if (d.gone) { d.dirty = false; dropDoc(d); } else closeDoc(d); }

  // The tools of a file, the same set in a tab, a narrow panel, the phone and a window; o: { save: 'dirty' | 'always', wide, win }.
  function docTools(d, o) {
    var t = [], can = editable(d), git = d.state !== 'load' && gitCan(d.project, d.path);
    if (o.wide) {
      if (d.asSource === false && isSource(d)) t.push({ icon: 'pencil', label: 'Edit the source', run: function () { asSource(d); } });
      if (git) { t.push({ icon: 'history', label: 'File history', run: function () { toGit(d.path, 'history'); } }); t.push({ icon: 'user', label: 'Blame', run: function () { toGit(d.path, 'blame'); } }); }
      t.push({ icon: 'download', label: 'Download', run: function () { download(d.project, d.path, d.size); } });
      if (!phone()) t.push(d.host === 'win' ? { icon: 'dock', label: 'Put it back in the Files tab', hide: !S || d.project !== C.project(), run: function () { dock(d); } } : { icon: 'window', label: 'Open in a window', run: function () { undock(d); } });
    } else if (can && !d.edit) t.push({ icon: 'pencil', label: 'Edit', run: function () { setEdit(d, true); } });
    else if (isSource(d) && !d.asSource) t.push({ icon: 'pencil', label: 'Edit the source', run: function () { asSource(d); } });
    // What cannot be read as text is there to look at or to take: Download has its own place.
    if (!o.wide && d.kind && d.kind !== 'text') t.push({ icon: 'download', label: 'Download', run: function () { download(d.project, d.path, d.size); } });
    var more = { icon: 'more', label: 'More', menu: true, run: function (e) { docMenu(d, e.currentTarget, o); } };
    // Save is last on a wide row; where the row is narrow it takes the pencil's place, before "...".
    if (o.wide) t.push(more);
    if (can && (d.dirty || d.saving || d.gone || (o.save === 'always' && d.edit))) t.push({ save: true, label: d.saving ? 'Saving\u2026' : 'Save', off: !d.dirty && !d.gone, busy: !!d.saving });
    if (!o.wide) t.push(more);
    return t.filter(function (x) { return !x.hide; });
  }
  function isSource(d) { return SOURCE_PICS.indexOf(ext(d.path)) >= 0; }
  function asSource(d) { d.asSource = true; d.edit = true; d.state = 'load'; load(d); }
  function drawTools(host, d, o) {
    var t = docTools(d, o), k = d.id + JSON.stringify(t.map(function (x) { return [x.icon, x.label, x.off, x.busy]; }));
    if (host.__k === k) return;
    // Focus stays on the same tool when the row is drawn again.
    var had = host.contains(document.activeElement) ? document.activeElement.getAttribute('data-t') : null;
    host.__k = k;
    host.textContent = '';
    t.forEach(function (x) {
      var b;
      if (x.save) { b = btn(x.label, 'ds-btn--primary ds-btn--sm fl-save', '', host, function () { save(d); }, key('S')); b.disabled = !!x.off; if (x.busy) b.setAttribute('aria-busy', 'true'); }
      else { b = ib(x.icon, x.label, host, x.run); if (x.menu) b.setAttribute('aria-haspopup', 'menu'); }
      b.setAttribute('data-t', x.save ? 'save' : x.icon);
      if (had && b.getAttribute('data-t') === had) b.focus();
    });
  }
  function docMenu(d, at, o) {
    var git = gitCan(d.project, d.path), r = at.getBoundingClientRect(), it = [];
    if (d.view) it.push({ label: 'Find', icon: 'search', kbd: key('F'), run: function () { window.CM.openSearchPanel(d.view); } });
    if (isSource(d)) it.push(d.asSource ? { label: 'Show the picture', icon: 'image', run: async function () { if (await mayClose(d)) { d.asSource = false; setDirty(d, false); load(d); } } } : { label: 'Edit the source', icon: 'pencil', run: function () { asSource(d); } });
    it.push('-');
    if (git && d.git) it.push({ label: 'Open in Git', icon: 'git-compare', run: function () { toGit(d.path, 'diff'); } });
    if (git) it.push({ label: 'File history', icon: 'history', run: function () { toGit(d.path, 'history'); } }, { label: 'Blame', icon: 'user', run: function () { toGit(d.path, 'blame'); } });
    it.push('-', { label: 'Copy the path', icon: 'copy', run: function () { copyPath(d.project, [d.path]); } }, { label: 'Download', icon: 'download', run: function () { download(d.project, d.path, d.size); } });
    if (!phone() && d.host === 'tab') it.push({ label: 'Open in a window', icon: 'window', run: function () { undock(d); } });
    if (S && !phone() && d.host === 'win' && d.project === C.project()) it.push({ label: 'Put it back in the Files tab', icon: 'dock', run: function () { dock(d); } });
    it.push({ label: 'Read it again', icon: 'refresh', run: async function () { if (await mayClose(d)) { setDirty(d, false); load(d); } } });
    it.title = nameOf(d);
    DS().menuAt(r.right, r.bottom, it, { trigger: at, align: 'end' });
  }

  // Drawn where it is: its tab and tools, or its window.
  function drawDoc(d) {
    drawBands(d);
    if (d.win) drawWin(d.win);
    if (S && d.host === 'tab' && S.project === d.project) drawRight();
  }
  function narrowDoc(d) { return phone() || (d.host === 'tab' && S && !S.wide); }

  // The narrow head: back, the name with its folder, the tools. In the panel, on the phone, and over a phone's window.
  function headNarrow(back) {
    var h = { el: make('div', 'ds-bar fl-head') };
    h.back = ib('arrow-left', 'Back to the list', h.el, back);
    var n = make('div', 'fl-head__n', h.el), t = make('div', 'fl-head__t', n);
    h.dot = make('span', 'fl-dirty', t); h.dot.title = 'Not saved';
    h.name = make('span', 'fl-head__name', t);
    h.sub = make('div', 'fl-head__s', n);
    h.tools = make('div', 'fl-tools', h.el);
    return h;
  }
  function drawHead(h, d) {
    text(h.name, nameOf(d)); attr(h.name, 'title', norm(d.path)); text(h.sub, folderOf(d)); hide(h.dot, !d.dirty);
    drawTools(h.tools, d, { wide: false });
  }

  // ═══ Windows (F9): floating from 641, a whole screen under it ═══

  var TOP = 48;             // kept clear of the top bar: in the desktop app a drag into the title bar moves the whole app
  var layer = null, bar = null, hint = null, wins = [], winZ = 1, cascade = 0, barT = 0;

  function ensureLayer() {
    if (layer) return;
    layer = make('div', 'ds fw-layer', document.body);
    hint = make('div', 'fw-hint', layer); hint.hidden = true;
    bar = make('div', 'fw-bar', layer); bar.hidden = true;
    bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', 'Arrange the windows');
    [['tile', 'split-right', 'Side by side'], ['grid', 'grid', 'Grid'], ['cascade', 'layers', 'Cascade']].forEach(function (x) { btn(x[2], 'ds-btn--ghost', x[1], bar, function () { arrange(x[0]); }); });
    bar.addEventListener('mouseenter', function () { showBar(0); });
    bar.addEventListener('mouseleave', function () { showBar(1200); });
    var mq = window.matchMedia && window.matchMedia('(max-width: 640px)');
    if (mq && mq.addEventListener) mq.addEventListener('change', function () { wins.forEach(function (w) { frame(w); drawWin(w); }); showBar(-1); });
  }
  // The arrange bar: while a window is moved and a little after, so it can be reached. ms 0 keeps it, -1 takes it away.
  function showBar(ms) {
    window.clearTimeout(barT); barT = 0;
    hide(bar, ms < 0 || !wins.length || phone());
    if (ms > 0) barT = window.setTimeout(function () { hide(bar, true); }, ms);
  }
  function front(w) { if (Number(w.el.style.zIndex) !== winZ || !winZ) w.el.style.zIndex = String(++winZ); wins.forEach(function (x) { cls(x.el, 'is-focus', x === w); }); }
  function topWin() { return wins.slice().sort(function (a, b) { return Number(b.el.style.zIndex) - Number(a.el.style.zIndex); })[0] || null; }

  function openWin(o) {
    ensureLayer();
    var w = { o: o, el: make('section', 'ds-pn fw', layer), body: make('div', 'fw__b') };
    w.el.setAttribute('role', 'dialog');
    if (o.body) w.body.appendChild(o.body);
    wins.push(w);
    var n = cascade++ % 6, vw = window.innerWidth, vh = window.innerHeight;
    var W = Math.min(900, Math.round(vw * 0.8)), H = Math.min(820, Math.round(vh * 0.72));
    rect(w, { left: Math.min(Math.round(Math.max(40, vw * 0.18)) + n * 28, Math.max(4, vw - W - 8)), top: Math.min(54 + n * 28, Math.max(TOP, vh - H - 8)), width: W, height: H });
    frame(w);
    w.el.addEventListener('pointerdown', function () { front(w); }, true);
    w.el.addEventListener('focusin', function () { front(w); });
    front(w);
    drawWin(w);
    if (wins.length > 1) showBar(3500);
    return w;
  }
  // Head and handles, for a window or for a whole screen.
  function frame(w) {
    var full = phone();
    if (w.full === full) return;
    w.full = full;
    w.el.textContent = '';
    cls(w.el, 'fw--full', full);
    var d = w.o.doc;
    if (full) {
      w.head = headNarrow(function () { closeWin(w); });
      name(w.head.back, 'Close');
      w.el.appendChild(w.head.el);
    } else {
      var h = make('header', 'ds-ph fw__h', w.el);
      w.head = null;
      w.ic = make('span', 'ds-ph__ic', h);
      w.dot = make('span', 'fl-dirty', h); w.dot.title = 'Not saved'; w.dot.hidden = true;
      w.t = make('span', 'ds-ph__title', h);
      w.k = make('span', 'ds-ph__kind fw__k', h);
      make('span', 'ds-ph__sp', h);
      w.tools = make('span', 'ds-ph__tools', h);
      var ends = make('span', 'ds-ph__tools', h);
      w.max = ib('maximize', 'Fill the window', ends, function () { fill(w); });
      ib('x', 'Close', ends, function () { closeWin(w); });
      moving(w, h);
      h.addEventListener('dblclick', function (e) { if (!e.target.closest('button')) fill(w); });
    }
    w.el.appendChild(w.body);
    if (!full) ['e', 's', 'se', 'w'].forEach(function (k) { sizing(w, make('div', 'fw__r fw__r--' + k, w.el), k); });
    if (d) d.bandKey = null;
  }
  function drawWin(w) {
    var d = w.o.doc, o = w.o;
    attr(w.el, 'aria-label', d ? nameOf(d) : o.title || '');
    if (w.full) {
      if (d) drawHead(w.head, d);
      else { text(w.head.name, o.title || ''); text(w.head.sub, o.sub || ''); hide(w.head.dot, true); extraTools(w.head.tools, o.tools); }
      return;
    }
    var ic = d ? iconOf(d.path) : o.icon || 'window';
    if (w.icName !== ic || !w.ic.firstChild) { w.icName = ic; w.ic.textContent = ''; icon(ic, w.ic); }
    text(w.t, d ? nameOf(d) : o.title || ''); attr(w.t, 'title', d ? norm(d.path) : o.title || '');
    text(w.k, d ? folderOf(d) : o.sub || '');
    hide(w.dot, !(d && d.dirty));
    if (d) drawTools(w.tools, d, { wide: true, save: 'always', win: true }); else extraTools(w.tools, o.tools);
  }
  function extraTools(host, list) {
    if (host.__x === list) return;
    host.__x = list; host.textContent = '';
    (list || []).forEach(function (t) { ib(t.icon, t.label, host, t.run); });
  }
  function dropWin(w) {
    var i = wins.indexOf(w);
    if (i < 0) return;
    wins.splice(i, 1);
    if (w.el.parentNode) w.el.parentNode.removeChild(w.el);
    if (w.o.onClose) { try { w.o.onClose(); } catch (e) { /* the caller's */ } }
    var t = topWin();
    if (t) front(t); else showBar(-1);
  }
  async function closeWin(w) { if (!w) return; if (w.o.doc) await closeDoc(w.o.doc); else dropWin(w); }
  function fill(w) { var on = !w.el.classList.contains('is-max'); cls(w.el, 'is-max', on); name(w.max, on ? 'Back to its size' : 'Fill the window'); front(w); measured(w); }
  function unfill(w) { if (w.el.classList.contains('is-max')) { cls(w.el, 'is-max', false); name(w.max, 'Fill the window'); } }
  function measured(w) { if (w.o.doc && w.o.doc.view) w.o.doc.view.requestMeasure(); }
  function rect(w, r) { unfill(w); w.el.style.left = r.left + 'px'; w.el.style.top = r.top + 'px'; w.el.style.width = r.width + 'px'; w.el.style.height = r.height + 'px'; measured(w); }

  // Where a window dropped at the screen's edge goes: a half, a quarter, or all of it.
  function zone(x, y) {
    var vw = window.innerWidth, vh = window.innerHeight, E = 36, l = x < E, r = x > vw - E, t = y < E, b = y > vh - E;
    return t && l ? 'tl' : t && r ? 'tr' : b && l ? 'bl' : b && r ? 'br' : l ? 'left' : r ? 'right' : t ? 'max' : '';
  }
  function zoneRect(z) {
    var vw = window.innerWidth, h = window.innerHeight - TOP - 4, half = vw / 2, q2 = h / 2 - 2, low = TOP + h / 2 + 2;
    var L = { left: 4, width: half - 6 }, R = { left: half + 2, width: half - 6 };
    function box(side, top, height) { return { left: side.left, width: side.width, top: top, height: height }; }
    return { left: box(L, TOP, h), right: box(R, TOP, h), max: { left: 4, top: TOP, width: vw - 8, height: h }, tl: box(L, TOP, q2), tr: box(R, TOP, q2), bl: box(L, low, q2), br: box(R, low, q2) }[z];
  }
  // Pointer events with capture: in the desktop app plain mouse listeners leak a drag past the top edge to the title
  // bar, and the whole app starts to move.
  function dragging(handle, begin, move, end) {
    handle.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 || phone() || e.target.closest('button')) return;
      e.preventDefault();
      begin(e);
      var id = e.pointerId;
      try { handle.setPointerCapture(id); } catch (err) { /* fine */ }
      function up(ev) {
        try { handle.releasePointerCapture(id); } catch (err) { /* fine */ }
        handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); handle.removeEventListener('pointercancel', up);
        end(ev);
      }
      handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', up); handle.addEventListener('pointercancel', up);
    });
  }
  function moving(w, head) {
    var s = null, z = '';
    dragging(head, function (e) { var r = w.el.getBoundingClientRect(); s = { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height, max: w.el.classList.contains('is-max'), at: [e.clientX, e.clientY] }; z = ''; }, function (e) {
      if (!s) return;
      if (s.at && Math.abs(e.clientX - s.at[0]) + Math.abs(e.clientY - s.at[1]) < 4) return;
      if (s.at) { s.at = null; showBar(0); if (s.max) { unfill(w); s.w = w.el.offsetWidth; s.x = Math.min(s.x, s.w - 40); } }
      w.el.style.left = Math.max(80 - s.w, Math.min(window.innerWidth - 80, e.clientX - s.x)) + 'px';
      w.el.style.top = Math.max(TOP, Math.min(window.innerHeight - 40, e.clientY - s.y)) + 'px';
      var n = zone(e.clientX, e.clientY);
      if (n === z) return;
      z = n;
      hide(hint, !z);
      if (z) { var r = zoneRect(z); hint.style.left = r.left + 'px'; hint.style.top = r.top + 'px'; hint.style.width = r.width + 'px'; hint.style.height = r.height + 'px'; }
    }, function (e) {
      var did = s && !s.at;
      s = null; hide(hint, true);
      if (z && e.type === 'pointerup') rect(w, zoneRect(z));
      z = '';
      if (did) showBar(3500);
    });
  }
  function sizing(w, handle, dir) {
    var s = null;
    dragging(handle, function (e) { var r = w.el.getBoundingClientRect(); unfill(w); rect(w, r); s = { x: e.clientX, y: e.clientY, r: r }; }, function (e) {
      if (!s) return;
      var dx = e.clientX - s.x, dy = e.clientY - s.y;
      if (dir === 'w') { var nw = Math.max(360, s.r.width - dx); w.el.style.width = nw + 'px'; w.el.style.left = (s.r.right - nw) + 'px'; }
      if (dir === 'e' || dir === 'se') w.el.style.width = Math.max(360, s.r.width + dx) + 'px';
      if (dir === 's' || dir === 'se') w.el.style.height = Math.max(200, s.r.height + dy) + 'px';
    }, function () { s = null; measured(w); });
  }
  function arrange(how) {
    if (!wins.length || phone()) return;
    var n = wins.length, vw = window.innerWidth, h = window.innerHeight - TOP - 4, g = 6;
    if (how === 'cascade') wins.forEach(function (w, i) { var off = 28 * (i % 8); rect(w, { left: 40 + off, top: TOP + off, width: Math.min(900, vw * 0.7), height: Math.min(760, window.innerHeight * 0.7) }); w.el.style.zIndex = String(++winZ); });
    else {
      var cols = how === 'tile' ? n : Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols), cw = (vw - g) / cols, ch = (h - g * (rows - 1)) / rows;
      wins.forEach(function (w, i) { rect(w, { left: g / 2 + (i % cols) * cw, top: TOP + Math.floor(i / cols) * (ch + g), width: cw - g, height: ch }); });
    }
    var t = topWin(); if (t) front(t);
    showBar(3500);
  }

  // ── Opening ──

  /** A file window; the same file comes to the front. -> true when it is there to be read. */
  async function open(project, file, o) {
    o = o || {};
    var root = rootOf(project), path = abs(file) || !root ? file : join(root, file);
    var d = findDoc(project, path);
    if (d && d.host === 'tab') {
      // Open in the Files tab already: it is there, with what was typed. In sight, it is chosen; else it comes out in a window.
      if (!o.apart && S && S.shown && S.project === project && visible(S.el)) { choose(d); later(d, o); return true; }
      take(d);
    }
    if (d && !d.win) d.win = openWin({ doc: d, body: d.el });
    if (d) { front(d.win); d.host = 'win'; later(d, o); drawDoc(d); if (o.asSource && !d.asSource && isSource(d)) { d.asSource = true; await load(d); } else recheck(d); focusText(d); return d.state !== 'err'; }
    d = newDoc(project, path, { asSource: o.asSource, line: o.line, onSaved: o.onSaved, outside: outside(project, path) });
    d.host = 'win';
    d.win = openWin({ doc: d, body: d.el });
    if (!repos[project]) loadRepos(project);
    await load(d);
    if (d.state === 'err') return false;
    if (d.win && topWin() === d.win) focusText(d);
    return docs.indexOf(d) >= 0;
  }
  function later(d, o) { if (o.onSaved && d.onSaved.indexOf(o.onSaved) < 0) d.onSaved.push(o.onSaved); if (o.line) toLine(d, o.line); }
  function visible(el) { return !!(el && el.offsetParent !== null && el.getClientRects().length); }
  // The owner may look above the project; nothing is written there (F12).
  function outside(project, path) { var r = rootOf(project); return !!r && abs(path) && !under(r, path) && !(S && S.project === project && S.dir && S.dir.inside && under(S.dir.path, path)); }

  function take(d) {        // out of the tabs, kept whole
    if (S && S.at[d.project] === d) { var left = tabsOf(d.project).filter(function (x) { return x !== d; }); S.at[d.project] = left[left.length - 1] || null; if (!S.at[d.project]) S.side = 'list'; }
    if (d.el.parentNode) d.el.parentNode.removeChild(d.el);
    d.host = 'win';
  }
  function undock(d) { take(d); d.win = openWin({ doc: d, body: d.el }); d.bandKey = null; if (editable(d)) setEdit(d, true); drawDoc(d); draw(); focusText(d); }
  function dock(d) {
    var w = d.win;
    d.win = null; d.host = 'tab';
    if (w) dropWin(w);
    S.at[d.project] = d; S.side = 'file';
    if (C.showTab) C.showTab();
    draw(); focusText(d);
  }

  // ═══ The tab ═══

  /** The page's ctx without the tab, for a page that only opens files (the compact chat page). */
  function configure(ctx) { if (!C) C = ctx; }

  function mount(el, ctx) {
    C = ctx;
    if (S) return S.api;
    var view = 'tree';
    try { if (localStorage.getItem('crundi_files_view') === 'list') view = 'list'; } catch (e) { /* blocked */ }
    S = {
      el: el, project: ctx.project() || '', shown: false, wide: false, view: view, side: 'list', at: {},
      dir: null, want: null, asking: null, err: '', kids: {}, open: {}, seq: 0, q: '', found: null, qT: 0,
      lost: '', sel: [], anchor: '', cur: '', pick: false, clip: null, ups: [], rows: [], many: false, part: '',
    };
    skeleton();
    if (window.ResizeObserver) new ResizeObserver(measure).observe(S.root);
    S.api = {
      show: show, hide: function () { S.shown = false; window.clearTimeout(S.qT); }, setProject: setProject, openFolder: openFolder,
      changed: function () { if (S.shown) refresh(); },
    };
    return S.api;
  }

  function skeleton() {
    var r = S.root = make('div', 'ds fl');
    S.el.textContent = ''; S.el.appendChild(r);
    var b = S.bar = make('div', 'ds-bar fl-bar', r);
    S.crumbs = make('nav', 'ds-crumbs fl-crumbs', b); S.crumbs.setAttribute('aria-label', 'Folder');
    S.crumbs.addEventListener('click', function (e) { var c = e.target.closest('[data-dir]'); if (c) go(c.getAttribute('data-dir')); });
    S.up = ib('arrow-up', 'The folder above', b, function () { if (S.dir && S.dir.parent) go(S.dir.parent); }, 'fl-up');
    make('span', 'ds-bar__sp', b);
    S.barFind = make('div', 'fl-bar__find', b);
    S.seg = make('div', 'ds-seg', b); S.seg.setAttribute('role', 'radiogroup'); S.seg.setAttribute('aria-label', 'Show as'); S.seg.setAttribute('data-ds-roving', '');
    [['tree', 'Tree'], ['list', 'List']].forEach(function (x) {
      var i = make('button', 'ds-seg__item ds-seg__item--icon', S.seg);
      i.type = 'button'; i.title = x[1]; i.setAttribute('aria-label', x[1]); i.setAttribute('role', 'radio'); i.setAttribute('data-v', x[0]);
      var g = icon(x[0], i); if (g) g.classList.add('ds-seg__ic');
      i.addEventListener('click', function () { setView(x[0]); });
    });
    S.bNew = ib('plus', 'New file', b, function () { newMenu(); });
    S.bUp = ib('upload', 'Upload', b, function () { pickFiles(target()); });
    S.bRef = ib('refresh', 'Refresh', b, function () { refresh(true); });
    S.bRef.classList.add('fl-ref');
    S.pickBar = make('div', 'ds-bar fl-head', r); S.pickBar.hidden = true;
    ib('arrow-left', 'Back to the list', S.pickBar, function () { choice([], false); });
    S.pickN = make('div', 'fl-head__n fl-pick__n', S.pickBar);
    S.bAll = ib('check-square', 'Select all', S.pickBar, function () { choice(allOn() ? [] : S.rows.filter(isEntry).map(pathOf), true); });
    S.underFind = make('div', 'fl-under', r);
    var f = S.find = make('label', 'ds-field ds-field--28 fl-find', S.underFind);
    icon('search', f);
    S.input = make('input', 'ds-field__input', f);
    S.input.type = 'text'; S.input.placeholder = 'Search files and folders'; S.input.setAttribute('aria-label', 'Search files and folders'); S.input.autocomplete = 'off'; S.input.spellcheck = false;
    S.clear = ib('x', 'Clear', f, function (e) { e.preventDefault(); search(''); S.input.focus(); }, 'ds-ib--row'); S.clear.hidden = true;
    S.input.addEventListener('input', function () { S.q = S.input.value; hide(S.clear, !S.q); window.clearTimeout(S.qT); S.qT = window.setTimeout(runSearch, 220); });
    S.input.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && S.q) { e.preventDefault(); e.stopPropagation(); search(''); }
      else if (e.key === 'ArrowDown' && S.rows.length) { e.preventDefault(); focusRow(S.rows.filter(isRow)[0]); }
    });
    S.head = headNarrow(toList);
    r.appendChild(S.head.el);
    var two = make('div', 'fl-two', r);
    S.left = make('div', 'fl-left', two);
    S.note = make('div', 'fl-note', S.left);
    S.list = make('div', 'fl-list', S.left);
    S.list.addEventListener('click', onClick);
    S.list.addEventListener('dblclick', onDouble);
    S.list.addEventListener('contextmenu', onContext);
    S.list.addEventListener('keydown', onKey);
    S.list.addEventListener('scroll', function () { if (S.many && inSight(S.rows.length, phone() ? 48 : 28).join() !== S.part) drawList(!!S.dir && !S.dir.inside); }, { passive: true });
    S.foot = make('div', 'fl-foots', S.left);
    S.right = make('div', 'fl-right', two);
    S.tabs = make('div', 'fl-tabs', S.right);
    S.strip = make('div', 'fl-strip', S.tabs); S.strip.setAttribute('role', 'tablist');
    S.strip.addEventListener('keydown', function (e) {
      var t = tabsOf(S.project), i = t.indexOf(S.at[S.project]), n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : -1;
      if (t[n]) { e.preventDefault(); choose(t[n]); var b2 = S.strip.children[n]; if (b2) b2.querySelector('.fl-tab__b').focus(); }
    });
    S.tools = make('div', 'fl-tools', S.tabs);
    S.doc = make('div', 'fl-hold', S.right);
    fromComputer();
  }

  var WIDE_AT = 900;                 // of the tab's own width, as the Git tab
  function measure() {
    var w = S.root.clientWidth;
    if (!w) return;                  // not on the screen: what it was stays
    var wide = w >= WIDE_AT && !phone();
    if (wide === S.wide && S.measured) {
      crumbsEnd();
      // Made taller or shorter, still narrow or wide: a long list draws the rows now in sight (F209).
      if (S.many && inSight(S.rows.length, phone() ? 48 : 28).join() !== S.part) drawList(!!S.dir && !S.dir.inside);
      return;
    }
    S.wide = wide; S.measured = true;
    draw();
    // A tree beside the file is loaded where it was not needed before.
    if (S.shown && asTree()) loadKids();
  }
  function crumbsEnd() {
    var n = S.crumbs, over = n.scrollWidth > n.clientWidth + 1;
    if (over && S.crumbAt !== S.crumbKey + n.clientWidth) { S.crumbAt = S.crumbKey + n.clientWidth; n.scrollLeft = n.scrollWidth; }
    cls(n, 'is-cut', over);
  }
  // Who works in their own copy never leaves it.
  function shut() { return !!C.role && C.role() === 'collaborator'; }
  function asTree() { return S.wide && S.view === 'tree' && !S.found; }
  function setView(v) {
    if (S.view === v) return;
    S.view = v;
    try { localStorage.setItem('crundi_files_view', v); } catch (e) { /* blocked */ }
    draw();
    if (v === 'tree') loadKids();
  }

  function show() {
    S.shown = true;
    if (S.project !== (C.project() || '')) { setProject(C.project() || ''); return; }
    if (!S.project) { draw(); return; }
    unkeep(S.project);
    measure();
    if (!repos[S.project]) loadRepos(S.project);
    var p = S.want !== null ? S.want : S.dir ? S.dir.path : '';
    if (S.asking !== p) load1(p);          // asked for already, and not answered yet: once is enough
    if (S.q.trim()) runSearch();
    recheck(S.at[S.project]);
  }
  function setProject(alias) {
    alias = alias || '';
    if (alias === S.project && S.dir && alias) { if (S.shown) refresh(); return; }
    S.project = alias; S.dir = null; S.want = null; S.err = S.lost = ''; S.kids = {}; S.open = {}; S.seq++; S.asking = null;
    S.q = ''; S.input.value = ''; S.found = null; window.clearTimeout(S.qT); hide(S.clear, true);
    S.sel = []; S.pick = false; S.cur = ''; S.side = 'list';
    draw();
    unkeep(alias);
    // Asked for when the tab is next shown (the project's own switch does that), or now if it is in sight.
    if (S.shown && alias && visible(S.el)) show();
  }
  function openFolder(path) {
    S.want = path; S.side = 'list';
    if (S.shown && visible(S.el) && S.project) load1(path);
  }
  function go(path) { search('', true); S.sel = []; S.pick = false; S.side = 'list'; load1(path, true); }
  function refresh(byHand) {
    if (!S.project) return;
    if (S.found) runSearch();
    load1(S.dir ? S.dir.path : '', byHand);
    recheck(S.at[S.project]);
    if (byHand) { delete repos[S.project]; loadRepos(S.project); }
  }
  // A folder whose content changed by something done here.
  function touched(dir) { if (S.dir && (same(dir, S.dir.path) || S.kids[norm(dir)])) refresh(); else if (S.found) runSearch(); }

  // The folder asked for last is shown, whichever answers last.
  async function load1(path, byHand) {
    var seq = ++S.seq, project = S.project, a;
    S.want = S.asking = path;
    if (byHand) { attr(S.list, 'aria-busy', 'true'); }
    try { a = await get('/api/files/list', { project: project, dir: path || '' }); } catch (err) { a = { ok: false, error: said(err) }; }
    if (seq !== S.seq || project !== S.project) return;
    S.list.removeAttribute('aria-busy');
    S.want = S.asking = null;
    if (!a.ok) { S.err = plain(a.error, path) || 'It could not be read'; S.errAt = path; S.lost = path || ''; draw(); return; }
    var moved = !S.dir || !same(S.dir.path, a.path);
    S.err = S.lost = '';
    S.dir = { path: a.path, root: a.root, parent: shut() && same(a.path, a.root) ? null : a.parent, inside: a.inside !== false, entries: a.entries || [], crumbs: a.crumbs || [], shell: a.localShell || null };
    if (a.fellBack) C.toast('That folder no longer exists. Showing ' + (base(a.path) || a.path) + ' instead');
    if (moved) { S.sel = S.sel.filter(function (p) { return under(a.path, p); }); S.list.scrollTop = 0; }
    draw();
    if (asTree()) loadKids();
  }
  // The folders unfolded in the tree, each asked again; one that is gone folds.
  function loadKids() {
    if (!S.dir) return;
    Object.keys(S.open).forEach(function (p) { if (S.open[p] && under(S.dir.path, S.open[p])) kid(S.open[p]); });
  }
  async function kid(path) {
    var seq = S.seq, k = norm(path), a;
    try { a = await get('/api/files/list', { project: S.project, dir: path }); } catch (err) { a = { ok: false, error: said(err) }; }
    if (seq !== S.seq || !S.open[k]) return;
    if (a.ok && a.fellBack) { delete S.open[k]; delete S.kids[k]; } else S.kids[k] = a.ok ? { entries: a.entries || [] } : { entries: [], err: plain(a.error, path) || 'It could not be read' };
    draw();
  }
  function fold(path, on) {
    var k = norm(path);
    if (on === undefined) on = !S.open[k];
    if (on) { S.open[k] = path; if (!S.kids[k]) { kid(path); return; } } else delete S.open[k];
    draw();
    if (on) kid(path);
  }

  // ── Search (F2) ──

  function search(v, quiet) { S.q = v; if (S.input.value !== v) S.input.value = v; hide(S.clear, !v); window.clearTimeout(S.qT); if (!v) { if (S.found) { S.found = null; S.sel = []; S.pick = false; if (!quiet) { draw(); if (asTree()) loadKids(); } } } else runSearch(); }
  async function runSearch() {
    var v = S.q.trim(), project = S.project, a;
    if (!v) { search(''); return; }
    try { a = await get('/api/files/search', { project: project, q: v }); } catch (err) { a = { ok: false, error: said(err) }; }
    if (S.q.trim() !== v || project !== S.project) return;     // typed on, or cleared, meanwhile
    var was = S.found;
    S.found = a.ok ? { q: v, entries: a.entries || [], more: !!a.truncated, ignored: !!a.gitignoreApplied } : { q: v, entries: [], err: a.error || 'It could not be searched' };
    if (!was || was.q !== v) { S.sel = []; S.pick = false; S.list.scrollTop = 0; }
    draw();
  }

  // ── Drawing. Each part is written only where it differs. ──

  function draw() {
    if (!S) return;
    var pick = S.pick && phone(), file = !S.wide && S.side === 'file' && !!S.at[S.project], no = !S.project;
    cls(S.root, 'is-wide', S.wide); cls(S.root, 'is-phone', phone()); cls(S.root, 'is-file', file);
    hide(S.bar, file || pick || no); hide(S.pickBar, !pick || file); hide(S.head.el, !file);
    hide(S.left, file); hide(S.right, !S.wide && !file); hide(S.tabs, !S.wide || !S.at[S.project]);
    var out = !!S.dir && !S.dir.inside, host = S.wide ? S.barFind : S.underFind;
    hide(S.barFind, !S.wide || out); hide(S.underFind, S.wide || out || file || no || pick);
    if (S.find.parentNode !== host) host.appendChild(S.find);
    cls(S.find, 'ds-field--28', !phone()); cls(S.find, 'ds-field--32', phone());
    drawBar(out);
    drawList(out);
    name(S.bAll, allOn() ? 'Select none' : 'Select all');
    drawFoot();
    drawRight();
  }
  function drawBar(out) {
    var d = S.dir, c = d ? d.crumbs : [], k;
    if (S.lost) c = (d && under(d.path, S.lost) && !same(d.path, S.lost) ? c : []).concat([{ name: base(S.lost), path: S.lost }]);
    // The folders above the project: behind one "…" where there is no room for them, and not there at all for someone who
    // may not leave it.
    var above = d && d.root ? c.filter(function (x) { return under(x.path, d.root) && !same(x.path, d.root); }) : [];
    if (above.length === c.length) above = [];
    if (above.length) c = c.slice(above.length);
    if (above.length && S.wide && !shut()) { c = above.concat(c); above = []; }
    if (shut()) above = [];
    k = JSON.stringify([c, d && d.path, above.length]);
    if (S.crumbKey !== k) {
      S.crumbKey = k; S.crumbs.textContent = '';
      if (above.length) {
        var m0 = make('button', 'ds-crumbs__c', S.crumbs, '…'); m0.type = 'button'; name(m0, 'The folders above'); m0.setAttribute('aria-haspopup', 'menu');
        m0.addEventListener('click', function () {
          DS().menuAt(0, 0, above.slice().reverse().map(function (x) { return { label: x.name, icon: 'folder', run: function () { go(x.path); } }; }), { trigger: m0, align: 'start' });
        });
        make('span', 'ds-crumbs__sep', S.crumbs, '/').setAttribute('aria-hidden', 'true');
      }
      if (!c.length && d) make('span', 'ds-crumbs__cur', S.crumbs, d.path || '/');
      c.forEach(function (x, i) {
        if (i) { var s = make('span', 'ds-crumbs__sep', S.crumbs, '/'); s.setAttribute('aria-hidden', 'true'); }
        var last = i === c.length - 1, b = make('button', last ? 'ds-crumbs__c ds-crumbs__cur' : 'ds-crumbs__c', S.crumbs, x.name);
        b.type = 'button'; b.setAttribute('data-dir', x.path);
        if (last) b.setAttribute('aria-current', 'page');
      });
    }
    crumbsEnd();
    // In a list the ".." row goes up; a tree has none.
    hide(S.up, !d || !d.parent || !asTree() || !!S.lost);
    if (d && d.parent) attr(S.up, 'data-dir', d.parent);
    hide(S.seg, !S.wide);
    Array.prototype.forEach.call(S.seg.children, function (b) { var on = b.getAttribute('data-v') === S.view; attr(b, 'aria-checked', on ? 'true' : 'false'); attr(b, 'tabindex', on ? '0' : '-1'); });
    hide(S.bNew, out || !d || !!S.lost); hide(S.bUp, out || !d || !!S.lost);
    var m = cap('files-rename');
    name(S.bNew, m ? 'New file or folder' : 'New file');
    if (m) attr(S.bNew, 'aria-haspopup', 'menu'); else S.bNew.removeAttribute('aria-haspopup');
    name(S.bUp, 'Upload to ' + (d ? said1(S.project, target()) : 'this folder'));
    text(S.pickN, S.sel.length + ' selected');
  }

  // The rows in order: { e: entry, lv, open } | { up } | { say: element, id }.
  function isEntry(r) { return !!r.e; }
  function isRow(r) { return !!(r.e || r.up); }
  function pathOf(r) { return r.up ? r.path : r.e.path; }
  function rowsNow() {
    var out = [], d = S.dir;
    if (S.lost) { var above = parent(S.lost); if (above) out.push({ up: true, path: above }); return out; }
    if (!d) return out;
    if (S.found) { S.found.entries.forEach(function (e) { out.push({ e: e, dir: e.rel && e.rel.indexOf('/') >= 0 ? e.rel.slice(0, e.rel.lastIndexOf('/')) : '', found: true }); }); return out; }
    if (asTree()) {
      var walk = function (list, lv) {
        list.forEach(function (e) {
          var k = norm(e.path), on = e.type === 'dir' && !!S.open[k];
          out.push({ e: e, lv: lv, tree: true, open: on });
          if (on && S.kids[k]) { if (S.kids[k].err) out.push({ note: S.kids[k].err, lv: lv + 1, id: 'err:' + k }); else if (!S.kids[k].entries.length) out.push({ note: 'Empty', lv: lv + 1, id: 'none:' + k }); else walk(S.kids[k].entries, lv + 1); }
        });
      };
      walk(d.entries, 0);
      return out;
    }
    if (d.parent) out.push({ up: true, path: d.parent });
    d.entries.forEach(function (e) { out.push({ e: e, lv: 0 }); });
    return out;
  }

  function drawList(out) {
    var rows = S.rows = rowsNow(), d = S.dir, f = S.found, say = null, note = '';
    if (!S.project) say = ['no', function () { return empty('folder', 'No project is open', 'Open one to see its files.'); }];
    else if (S.lost || (S.err && !d)) say = ['err' + S.err, function () { var at = S.errAt; return empty('alert-circle', 'This folder could not be read', S.err, [{ label: 'Try again', icon: 'refresh', run: function () { load1(at, true); } }]); }];
    else if (!d) say = ['load', function () { return make('div', 'fl-load', null, 'Loading\u2026'); }];
    else if (f && f.err) say = ['ferr' + f.err, function () { return empty('alert-circle', 'The search did not work', f.err, [{ label: 'Try again', icon: 'refresh', run: runSearch }]); }];
    else if (f && !f.entries.length) say = ['none' + f.q + f.ignored, function () { return empty('search', 'Nothing here is called \u201c' + f.q + '\u201d', f.ignored ? 'Ignored files are not searched.' : ''); }];
    else if (!f && !d.entries.length) say = ['empty' + d.inside, function () { return empty('folder', 'This folder is empty', '', d.inside ? [{ label: 'New file', icon: 'plus', run: function () { create('file', d.path); } }, { label: 'Upload', icon: 'upload', run: function () { pickFiles(d.path); } }] : []); }];
    
    if (f && f.entries.length) note = f.entries.length + (f.more ? '+' : '') + (f.entries.length === 1 && !f.more ? ' match' : ' matches') + (f.ignored ? '. Ignored files are not searched.' : '');
    else if (out && !f) note = 'Outside this project. Search, New file and Upload work inside it.';
    text(S.note, note); hide(S.note, !note);
    var tree = asTree();
    attr(S.list, 'role', tree ? 'tree' : 'listbox'); attr(S.list, 'aria-label', 'Files'); attr(S.list, 'aria-multiselectable', 'true');
    cls(S.list, 'fl-list--tree', tree); cls(S.list, 'is-pick', S.pick);

    // One tab stop: the row last at, else the first.
    var keys = rows.filter(isRow).map(pathOf), on = {};
    S.sel.forEach(function (p) { on[p] = true; });
    if (keys.indexOf(S.cur) < 0) S.cur = S.sel[0] && keys.indexOf(S.sel[0]) >= 0 ? S.sel[0] : keys[0] || '';
    var have = {}, n = S.list.firstChild;
    while (n) { if (n.__id) have[n.__id] = n; n = n.nextSibling; }
    var at = S.list.firstChild, fresh1 = false, focused = S.list.contains(document.activeElement) ? document.activeElement.__id : null;
    function put(id, sig, build) {
      var el = have[id];
      if (el && el.__sig === sig) { delete have[id]; }
      else {
        var made = build();
        made.__id = id; made.__sig = sig; fresh1 = true;
        if (el) { if (at === el) at = made; S.list.replaceChild(made, el); delete have[id]; }
        el = made;
      }
      if (el !== at) S.list.insertBefore(el, at); else at = at.nextSibling;
    }
    var cut1 = S.clip && S.clip.op === 'cut' && S.clip.project === S.project ? S.clip.paths : [], ph = phone(), high = ph ? 48 : 28, w = inSight(rows.length, high), upTo = 0;
    S.part = w ? w.join() : '';
    function gap(to) { if (to > upTo) put('gap:' + upTo, String((to - upTo) * high), function () { var g = make('div', 'fl-gap'); g.style.height = (to - upTo) * high + 'px'; return g; }); }
    rows.forEach(function (r, i) {
      // The row the keys are at stays, wherever the list is scrolled to.
      if (w && (i < w[0] || i > w[1]) && !(isRow(r) && pathOf(r) === S.cur)) return;
      if (w) { gap(i); upTo = i + 1; }
      var p = r.note ? r.id : pathOf(r), id = (r.up ? 'up:' : r.note ? '' : 'p:') + p;
      var st = r.note ? {} : { sel: on[p] === true, cut: cut1.some(function (c) { return under(c, p); }), pick: S.pick && !r.up, stop: p === S.cur };
      var sig = r.note ? r.note + r.lv : [r.up, r.e && r.e.name, r.e && r.e.type, r.e && r.e.size, r.lv, r.open, r.dir, r.found && S.found.q, r.tree, st.sel, st.cut, st.pick, st.stop, ph, S.dir.inside].join('\u0001');
      put(id, sig, function () { return r.note ? noteEl(r) : rowEl(r, st, p); });
    });
    if (w) gap(rows.length);
    if (say) put('say', say[0], say[1]);
    Object.keys(have).forEach(function (k) { if (have[k].parentNode === S.list) S.list.removeChild(have[k]); });
    if (focused && !S.list.contains(document.activeElement)) { var again = byId(focused); if (again) again.focus({ preventScroll: true }); }
    if (fresh1 && C.wireDrag) C.wireDrag(S.list);
  }
  // Of a list too long to draw whole: the first and last row to draw, a screen of them over each end. Every row is as high.
  function inSight(n, high) {
    S.many = n > 400;
    if (!S.many) return null;
    var h = S.list.clientHeight || 900, top = Math.floor(S.list.scrollTop / high / 10) * 10, more = Math.ceil(h / high / 10) * 10;
    return [Math.max(0, top - more), Math.min(n - 1, top + 2 * more)];
  }
  function byId(id) { var n = S.list.firstChild; while (n) { if (n.__id === id) return n; n = n.nextSibling; } return null; }
  function noteEl(r) { var n = make('div', 'fl-f fl-f--note', null); n.style.setProperty('--lv', r.lv); make('span', 'fl-n', n, r.note); return n; }
  function rowEl(r, st, p) {
    var e = r.e || { name: '..', type: 'dir' }, dir = e.type === 'dir', n = document.createElement('div');
    n.className = 'fl-f' + (dir ? ' fl-f--dir' : '') + (st.sel ? (st.pick ? ' is-on' : ' is-sel') : '') + (st.cut ? ' is-cut' : '') + (r.dir ? ' fl-f--two' : '');
    n.setAttribute('role', r.tree ? 'treeitem' : 'option');
    n.setAttribute('aria-selected', st.sel ? 'true' : 'false');
    if (r.tree) { n.setAttribute('aria-level', String(r.lv + 1)); if (dir) n.setAttribute('aria-expanded', r.open ? 'true' : 'false'); n.style.setProperty('--lv', r.lv); }
    n.tabIndex = st.stop ? 0 : -1;
    n.setAttribute('data-fpath', p); n.setAttribute('data-ftype', dir ? 'dir' : 'file'); n.setAttribute('data-fname', e.name);
    if (r.up) { n.setAttribute('data-fup', '1'); n.title = 'The folder above'; n.setAttribute('aria-label', 'The folder above'); }
    else { n.setAttribute('data-drag-ref', p); n.setAttribute('data-drag-kind', dir ? 'folder' : 'file'); if (!phone()) n.title = 'Double-click to ' + (r.tree && dir ? 'unfold' : 'open') + '. Drag onto a chat or a terminal to insert its path'; }
    if (st.pick) { var c = make('span', 'ds-check fl-check' + (st.sel ? ' is-on' : ''), n); icon('check', make('span', 'ds-check__box', c)); }
    if (r.tree) { var t = make('span', 'fl-tg', n); if (dir) icon(r.open ? 'chevron-down' : 'chevron-right', t); }
    icon(r.up ? 'arrow-up' : iconOf(e.name, dir), make('span', 'fl-ic', n));
    var nm = make('span', 'fl-n', n);
    if (r.found) mark(make('span', 'fl-n__t', nm), e.name, S.found.q); else nm.textContent = e.name;
    if (r.dir) make('span', 'fl-d', nm, r.dir);
    if (!dir && typeof e.size === 'number') make('span', 'fl-z ds-mono', n, size(e.size));
    if (!r.up && !st.pick) { var m = ib('more', 'More', n, null, 'ds-ib--row fl-more'); m.setAttribute('aria-haspopup', 'menu'); m.tabIndex = -1; }
    return n;
  }
  function mark(host, s, qv) {
    var low = s.toLowerCase(), w = String(qv).toLowerCase(), i = low.indexOf(w);
    if (i < 0 || low.length !== s.length) { host.textContent = s; return; }
    host.appendChild(document.createTextNode(s.slice(0, i)));
    make('mark', 'fl-hit', host, s.slice(i, i + w.length));
    host.appendChild(document.createTextNode(s.slice(i + w.length)));
  }

  // The bands under the list: what is uploading, then what is chosen, or what waits to be put somewhere.
  function drawFoot() {
    var k = JSON.stringify([S.wide, phone(), S.pick || S.sel.length > 1, S.sel, S.dir && [S.dir.path, S.dir.inside], S.clip, S.side === 'file' && !S.wide, cap('files-rename'), S.ups.map(function (u) { return [u.id, u.state, u.why]; })]);
    if (S.footKey !== k) {
      S.footKey = k;
      S.foot.textContent = '';
      footUps();
      if (S.pick || S.sel.length > 1) footSel(); else if (clipHere()) footClip();
    }
    footProgress();
  }
  function foot(cls1) { return make('div', 'fl-foot' + (cls1 ? ' ' + cls1 : ''), S.foot); }
  function footSel() {
    var n = S.sel.length, f = foot(phone() ? 'fl-foot--acts' : ''), files = chosen().filter(function (e) { return e.type !== 'dir'; }), ins = S.dir && S.dir.inside;
    var acts = [
      { icon: 'scissors', label: 'Cut', off: !ins, run: function () { clip('cut', S.sel); } },
      { icon: 'copy', label: 'Copy', off: !ins, run: function () { clip('copy', S.sel); } },
      { icon: 'download', label: 'Download', off: !files.length, run: function () { downloads(files); } },
      { icon: 'pencil', label: 'Rename\u2026', hide: n !== 1 || !cap('files-rename') || !ins, run: function () { rename(chosen()[0]); } },
      { icon: 'trash', label: 'Delete\u2026', bad: true, off: !ins, run: function () { remove(chosen()); } },
    ].filter(function (a) { return !a.hide; });
    if (phone()) {
      acts.forEach(function (a) { var b = make('button', 'fl-act' + (a.bad ? ' fl-act--bad' : ''), f); b.type = 'button'; b.disabled = !!a.off || !n; icon(a.icon, b); make('span', '', b, a.label); b.addEventListener('click', a.run); });
      return;
    }
    make('span', 'fl-foot__t', f).appendChild(make('b', '', null, n + ' selected'));
    acts.forEach(function (a) {
      if (a.off) return;
      if (a.icon === 'scissors' || a.icon === 'copy') btn(a.label, 'ds-btn--ghost ds-btn--sm', a.icon, f, a.run); else ib(a.icon, a.label, f, a.run, a.bad ? 'fl-badic' : '');
    });
    ib('x', 'Select none', f, function () { choice([], false); });
  }
  function clipHere() { return !!S.clip && S.clip.project === S.project && S.clip.paths.length > 0; }
  function clipWhat() { return S.clip.paths.length === 1 ? base(S.clip.paths[0]) : S.clip.paths.length + ' items'; }
  function footClip() {
    var c = S.clip, f = foot(), t = make('span', 'fl-foot__t', f), from = parent(c.paths[0]), here = S.dir && c.op === 'cut' && c.paths.every(function (p) { return same(parent(p), target()); });
    make('b', '', t, clipWhat() + (c.op === 'cut' ? ' to move' : ' to copy')); make('span', '', t, here ? 'Open the folder ' + (c.paths.length === 1 ? 'it goes' : 'they go') + ' in' : 'from ' + said1(S.project, from));
    if (!here && S.dir && S.dir.inside) btn(c.op === 'cut' ? 'Move here' : 'Copy here', 'ds-btn--sm fl-paste', 'clipboard', f, function () { paste(target()); }, 'Paste ' + clipWhat() + ' into ' + said1(S.project, target()));
    ib('x', c.paths.length === 1 ? 'Forget it' : 'Forget them', f, function () { S.clip = null; draw(); });
  }

  function drawRight() {
    if (!S) return;
    var at = S.at[S.project] || null, tabs = tabsOf(S.project);
    // The tabs, one element each, kept while they are open.
    var n = S.strip.firstChild;
    tabs.forEach(function (d) {
      var t = d.tab || (d.tab = tabEl(d));
      if (t.el !== n) S.strip.insertBefore(t.el, n); else n = n.nextSibling;
      var on = d === at;
      text(t.name, nameOf(d)); attr(t.b, 'title', norm(d.path)); cls(t.el, 'is-on', on); attr(t.b, 'aria-selected', on ? 'true' : 'false'); attr(t.b, 'tabindex', on ? '0' : '-1'); hide(t.dot, !d.dirty); name(t.x, 'Close ' + nameOf(d));
      var ic = iconOf(d.path); if (t.icName !== ic) { t.icName = ic; t.ic.textContent = ''; icon(ic, t.ic); }
    });
    while (n) { var next = n.nextSibling; S.strip.removeChild(n); n = next; }
    if (at && S.lastAt !== at && at.tab) at.tab.el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    S.lastAt = at;
    if (at) {
      if (S.wide) drawTools(S.tools, at, { wide: true, save: 'dirty' }); else drawHead(S.head, at);
      if (S.doc.firstChild !== at.el) { only(S.doc, at.el); if (at.view) at.view.requestMeasure(); }
    } else {
      if (S.tools.__k) { S.tools.__k = ''; S.tools.textContent = ''; }
      if (!S.none) S.none = empty('file', 'No file open', 'Double-click one to read or edit it here.');
      only(S.doc, S.none);
    }
  }
  function tabEl(d) {
    var t = { el: make('div', 'fl-tab') };
    t.b = make('button', 'fl-tab__b', t.el); t.b.type = 'button'; t.b.setAttribute('role', 'tab');
    t.ic = make('span', 'fl-tab__ic', t.b); t.name = make('span', 'fl-tab__n', t.b); t.dot = make('span', 'fl-dirty', t.b); t.dot.title = 'Not saved';
    t.x = ib('x', 'Close', t.el, function () { closeDoc(d); }, 'ds-ib--row');
    t.b.addEventListener('click', function () { choose(d); });
    t.el.addEventListener('auxclick', function (e) { if (e.button === 1) { e.preventDefault(); closeDoc(d); } });
    return t;
  }
  function choose(d) { S.at[d.project] = d; S.side = 'file'; draw(); recheck(d); focusText(d); }

  // ── Opening from the list ──

  function openEntry(e, o) {
    if (e.type === 'dir') { if (asTree() && !(o && o.into)) fold(e.path); else go(e.path); return; }
    var d = findDoc(S.project, e.path);
    if (d && d.win) { front(d.win); if (o && o.asSource && !d.asSource) asSource(d); focusText(d); return; }
    if (d) { choose(d); if (o && o.asSource && !d.asSource) asSource(d); return; }
    d = newDoc(S.project, e.path, { asSource: o && o.asSource, size: e.size, outside: !S.dir.inside && outside(S.project, e.path) });
    if (o && o.asSource) d.edit = true;
    d.host = 'tab';
    S.at[S.project] = d; S.side = 'file';
    draw();
    // With a mouse or the keyboard the text is what comes next; a finger reads first.
    load(d).then(function () { if (d.edit && S.at[d.project] === d && !document.querySelector('.ds-sheet.is-open, .ds-menu.is-open')) focusText(d); });
  }

  // ── Choosing rows ──

  function chosen() { return S.rows.filter(function (r) { return r.e && S.sel.indexOf(r.e.path) >= 0; }).map(function (r) { return r.e; }); }
  function allOn() { var n = S.rows.filter(isEntry).length; return n > 0 && S.sel.length >= n; }
  function choice(paths, pick) { S.sel = paths; S.pick = !!pick; draw(); }
  function toggle(p) {
    var i = S.sel.indexOf(p), n = S.sel.slice();
    if (i >= 0) n.splice(i, 1); else n.push(p);
    S.anchor = p; S.cur = p;
    choice(n, n.length > 1 || (S.pick && (phone() || n.length > 0)));
  }
  function range(p) {
    var keys = S.rows.filter(isEntry).map(pathOf), a = keys.indexOf(S.anchor), b = keys.indexOf(p);
    if (a < 0) a = b;
    S.cur = p;
    var n = keys.slice(Math.min(a, b), Math.max(a, b) + 1);
    choice(n, n.length > 1);
  }
  function rowOf(t) { return t && t.closest ? t.closest('.fl-f[data-fpath]') : null; }
  function entryOf(n) { var p = n.getAttribute('data-fpath'); var r = S.rows.filter(function (x) { return x.e && x.e.path === p; })[0]; return r ? r.e : null; }

  function onClick(e) {
    var n = rowOf(e.target);
    if (!n) { if (S.sel.length && !S.pick && !e.target.closest('button')) choice([], false); return; }
    if (menuOpen()) return;                     // the end of a press and hold, which opened it
    var p = n.getAttribute('data-fpath'), up = n.hasAttribute('data-fup'), en = entryOf(n);
    if (e.target.closest('.fl-more')) { e.stopPropagation(); rowMenu(n, 0, 0, e.target.closest('.fl-more')); return; }
    if (up) { if (touch(e)) go(p); else { S.cur = p; if (!S.pick) choice([], false); } return; }
    if (!en) return;
    if (e.target.closest('.fl-tg') && en.type === 'dir') { S.cur = p; fold(p); return; }
    if (e.target.closest('.fl-check')) { toggle(p); return; }
    // A finger has no double click: one tap opens, or chooses while several are being chosen.
    if (touch(e)) { if (S.pick) toggle(p); else openEntry(en); return; }
    if (e.ctrlKey || e.metaKey) { toggle(p); return; }
    if (e.shiftKey) { range(p); return; }
    S.anchor = S.cur = p;
    choice([p], false);
  }
  function onDouble(e) {
    var n = rowOf(e.target);
    if (!n || e.target.closest('button, .fl-tg, .fl-check') || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    if (n.hasAttribute('data-fup')) { go(n.getAttribute('data-fpath')); return; }
    var en = entryOf(n);
    if (en) openEntry(en);
  }
  var menuEl = null;
  function menuOpen() { return !!(menuEl && menuEl.isConnected && !menuEl.hidden); }
  function onContext(e) {
    var n = rowOf(e.target);
    if (n && n.hasAttribute('data-fup')) return;
    if (!n && (!S.dir || !S.dir.inside || S.found)) return;
    e.preventDefault();
    if (menuOpen()) return;                     // a press and hold opened it already
    if (n) { if (e.clientX || e.clientY) rowMenu(n, e.clientX, e.clientY); else { var r = n.getBoundingClientRect(); rowMenu(n, r.left + 24, r.bottom); } }
    else menuEl = DS().menuAt(e.clientX, e.clientY, spaceItems(), { near: S.list });
  }
  function focusRow(r) {
    if (!r) return;
    S.cur = pathOf(r);
    draw();
    var n = byId((r.up ? 'up:' : 'p:') + S.cur);
    if (n) { n.focus({ preventScroll: true }); n.scrollIntoView({ block: 'nearest' }); }
  }
  function onKey(e) {
    var n = rowOf(e.target);
    if (!n || e.target.closest('button') || e.altKey) return;
    var rows = S.rows.filter(isRow), i = rows.map(pathOf).indexOf(n.getAttribute('data-fpath')), r = rows[i], en = r && r.e, mod = e.ctrlKey || e.metaKey, to = null, k = e.key;
    if (!r) return;
    if (mod && !e.shiftKey) {
      var l = k.toLowerCase();
      if (l === 'a') choice(rows.filter(isEntry).map(pathOf), true);
      else if (l === 'c' && en && S.dir.inside && !String(window.getSelection() || '')) clip('copy', acting(en));
      else if (l === 'x' && en && S.dir.inside) clip('cut', acting(en));
      else if (l === 'v' && clipHere() && S.dir.inside) paste(target());
      else return;
      e.preventDefault();
      return;
    }
    if (k === 'ArrowDown') to = rows[i + 1]; else if (k === 'ArrowUp') to = rows[i - 1]; else if (k === 'Home') to = rows[0]; else if (k === 'End') to = rows[rows.length - 1];
    else if (k === 'Enter') { if (r.up) go(pathOf(r)); else openEntry(en); }
    else if (k === 'Backspace' && S.dir.parent && !S.found) go(S.dir.parent);
    else if (k === ' ' && en) toggle(en.path);
    else if (k === 'Delete' && en && S.dir.inside) remove(actingRows(en));
    else if (k === 'F2' && en && S.dir.inside && cap('files-rename')) rename(en);
    else if (k === 'Escape' && (S.pick || S.sel.length || clipHere())) { if (S.pick || S.sel.length) choice([], false); else { S.clip = null; draw(); } }
    else if (r.tree && k === 'ArrowRight' && en.type === 'dir') { if (!r.open) fold(en.path, true); else to = rows[i + 1]; }
    else if (r.tree && k === 'ArrowLeft') { if (r.open) fold(en.path, false); else if (r.lv) { for (var j = i - 1; j >= 0; j--) if (rows[j].lv < r.lv) { to = rows[j]; break; } } }
    else return;
    e.preventDefault(); e.stopPropagation();
    if (to) {
      if (e.shiftKey && to.e) { if (!S.anchor) S.anchor = n.getAttribute('data-fpath'); range(to.e.path); } else { S.anchor = pathOf(to); S.sel = to.e ? [to.e.path] : []; S.pick = false; }
      focusRow(to);
    }
  }
  // What an action on a row is about: the chosen rows when it is one of them, else that row.
  function acting(en) { return S.sel.indexOf(en.path) >= 0 && S.sel.length > 1 ? S.sel.slice() : [en.path]; }
  function actingRows(en) { return S.sel.indexOf(en.path) >= 0 && S.sel.length > 1 ? chosen() : [en]; }

  // Where New file, Upload and Paste put things: the folder on view; in a tree, the chosen folder, or the chosen file's.
  function target() {
    if (!S.dir) return '';
    if (asTree() && S.sel.length === 1) { var e = chosen()[0]; if (e) return e.type === 'dir' ? e.path : parent(e.path); }
    return S.dir.path;
  }

  // ── The menus (F3, F4) ──

  function rowMenu(n, x, y, at) {
    if (!n || n.hasAttribute('data-fup') || menuOpen()) return;
    var en = entryOf(n);
    if (!en) return;
    var many = S.sel.indexOf(en.path) >= 0 && S.sel.length > 1;
    if (!many && !S.pick && !phone()) { S.anchor = S.cur = en.path; choice([en.path], false); n = byId('p:' + en.path) || n; if (at) at = n.querySelector('.fl-more') || at; }
    var items = many ? manyItems() : rowItems(en);
    items.title = many ? S.sel.length + ' selected' : en.name;
    menuEl = DS().menuAt(x, y, items, { trigger: at || null, align: at ? 'end' : 'start', near: n });
  }
  function rowItems(en) {
    var dir = en.type === 'dir', p = en.path, ins = S.dir.inside, sh = S.dir.shell, it = [], ren = cap('files-rename'), git = !dir && gitCan(S.project, p);
    it.push({ label: 'Open', icon: dir ? 'folder' : 'file', run: function () { openEntry(en, { into: true }); } });
    if (!dir && !phone()) it.push({ label: 'Open in a window', icon: 'window', run: function () { open(S.project, p, { apart: true }); } });
    if (!dir && SOURCE_PICS.indexOf(ext(p)) >= 0) it.push({ label: 'Edit the source', icon: 'pencil', run: function () { openEntry(en, { asSource: true }); } });
    it.push({ label: 'Select', icon: 'check-square', run: function () { S.anchor = p; choice(S.pick && S.sel.indexOf(p) < 0 ? S.sel.concat([p]) : S.pick ? S.sel : [p], true); } });
    it.push('-');
    if (ins) {
      it.push({ label: 'Cut', icon: 'scissors', kbd: key('X'), run: function () { clip('cut', [p]); } }, { label: 'Copy', icon: 'copy', kbd: key('C'), run: function () { clip('copy', [p]); } });
      if (clipHere()) {
        var w = S.clip.paths.length === 1 ? '' : ' ' + S.clip.paths.length + ' items';
        if (dir) it.push({ label: 'Paste' + w + ' inside \u201c' + en.name + '\u201d', icon: 'clipboard', run: function () { paste(p); } });
        it.push({ label: 'Paste' + w + ' here', icon: 'clipboard', run: function () { paste(S.found ? S.dir.path : parent(p)); } });
      }
    }
    it.push({ label: 'Copy the path', icon: 'copy', run: function () { copyPath(S.project, [p]); } });
    if (ins && ren) it.push({ label: 'Rename\u2026', icon: 'pencil', kbd: 'F2', run: function () { rename(en); } });
    it.push('-');
    if (git) it.push({ label: 'File history', icon: 'history', run: function () { toGit(p, 'history'); } }, { label: 'Blame', icon: 'user', run: function () { toGit(p, 'blame'); } }, '-');
    // In a folder; on a file, beside it.
    if (ins) { it.push({ label: 'New file', icon: 'plus', run: function () { create('file', dir ? p : parent(p)); } }); if (ren) it.push({ label: 'New folder', icon: 'folder', run: function () { create('folder', dir ? p : parent(p)); } }); }
    if (!dir) it.push({ label: 'Download', icon: 'download', run: function () { download(S.project, p, en.size); } });
    if (sh) {
      it.push('-');
      if (!dir) it.push({ label: 'Open externally', icon: 'external-link', run: function () { shell('open', p); } });
      it.push({ label: (dir ? 'Open in ' : 'Reveal in ') + sh.fileManager, icon: 'folder', run: function () { shell(dir ? 'open' : 'reveal', p); } });
    }
    if (ins) it.push('-', { label: 'Delete\u2026', icon: 'trash', danger: true, run: function () { remove([en]); } });
    return it;
  }
  function manyItems() {
    var ins = S.dir.inside, rows = chosen(), files = rows.filter(function (e) { return e.type !== 'dir'; }), it = [];
    if (ins) it.push({ label: 'Cut', icon: 'scissors', kbd: key('X'), run: function () { clip('cut', S.sel); } }, { label: 'Copy', icon: 'copy', kbd: key('C'), run: function () { clip('copy', S.sel); } });
    it.push({ label: 'Copy the paths', icon: 'copy', run: function () { copyPath(S.project, S.sel); } });
    if (files.length) it.push('-', { label: files.length === 1 ? 'Download' : 'Download ' + files.length + ' files', icon: 'download', run: function () { downloads(files); } });
    if (ins) it.push('-', { label: 'Delete\u2026', icon: 'trash', danger: true, run: function () { remove(rows); } });
    return it;
  }
  function spaceItems() {
    var it = [{ label: 'New file', icon: 'plus', run: function () { create('file', S.dir.path); } }];
    if (cap('files-rename')) it.push({ label: 'New folder', icon: 'folder', run: function () { create('folder', S.dir.path); } });
    if (clipHere()) it.push('-', { label: 'Paste' + (S.clip.paths.length === 1 ? '' : ' ' + S.clip.paths.length + ' items') + ' here', icon: 'clipboard', run: function () { paste(S.dir.path); } });
    it.title = said1(S.project, S.dir.path);
    return it;
  }
  function newMenu() {
    var dir = target();
    if (!cap('files-rename')) { create('file', dir); return; }
    var it = [{ label: 'New file', icon: 'file', run: function () { create('file', dir); } }, { label: 'New folder', icon: 'folder', run: function () { create('folder', dir); } }];
    it.title = 'In ' + said1(S.project, dir);
    DS().menuAt(0, 0, it, { trigger: S.bNew, align: 'end' });
  }

  // ── Making, renaming, deleting ──

  function namesIn(dir) {
    var l = S.dir && same(S.dir.path, dir) ? S.dir.entries : S.kids[norm(dir)] ? S.kids[norm(dir)].entries : [];
    return l.map(function (e) { return e.name; });
  }
  function missing(a) { return a.status === 404 && (a.error === 'Not found' || !a.error); }
  async function create(kind, dir) {
    var project = S.project, taken = namesIn(dir), folder = kind === 'folder', made = '';
    await DS().form({
      title: (folder ? 'New folder in ' : 'New file in ') + said1(project, dir), okLabel: 'Create', required: 'name',
      fields: [{ name: 'name', label: 'Name', kind: 'text', placeholder: folder ? '' : 'name.js', check: function (v) { v = v.trim(); return badName(v) || (taken.indexOf(v) >= 0 ? v + ' is already here' : ''); } }],
      onOk: async function (v) {
        var a = await post(folder ? '/api/files/mkdir' : '/api/files/create', { project: project, dir: dir, name: v.name.trim() });
        if (!a.ok) return { ok: false, field: 'name', error: missing(a) ? (folder ? 'New folder' : 'New file') + ' is not supported by this server' : a.error };
        made = a.path || join(dir, v.name.trim());
        return true;
      },
    });
    if (!made || project !== S.project) return;
    C.toast('Created ' + base(made), 'success');
    if (asTree() && !same(dir, S.dir.path)) S.open[norm(dir)] = dir;
    S.sel = [made]; S.anchor = S.cur = made; S.pick = false;
    search('', true);
    refresh();
    if (!folder) { openEntry({ type: 'file', name: base(made), path: made, size: 0 }); var d = findDoc(project, made); if (d) d.edit = true; }     // an empty file is for typing in
  }
  async function rename(en) {
    if (!en) return;
    var project = S.project, dir = parent(en.path), taken = namesIn(dir), dot = en.type === 'dir' ? -1 : en.name.lastIndexOf('.'), to = '';
    await DS().form({
      title: 'Rename ' + en.name, okLabel: 'Rename', required: 'name',
      fields: [{ name: 'name', label: 'Name', kind: 'text', value: en.name, select: dot > 0 ? dot : en.name.length, check: function (v) { v = v.trim(); return badName(v) || (v !== en.name && v.toLowerCase() !== en.name.toLowerCase() && taken.indexOf(v) >= 0 ? v + ' is already here' : ''); } }],
      onOk: async function (v) {
        var n = v.name.trim();
        if (n === en.name) return true;
        var a = await post('/api/files/rename', { project: project, file: en.path, name: n });
        if (!a.ok) return { ok: false, field: 'name', error: missing(a) ? 'Rename is not supported by this server' : a.error };
        to = a.path || join(dir, n);
        return true;
      },
    });
    if (!to) return;
    follow(project, en.path, to);
    C.toast('Renamed to ' + base(to), 'success');
    if (project === S.project) refresh();
  }
  // What stood at a path stands at another now: open files, the chosen rows, a cut mark and the unfolded folders follow.
  function follow(project, from, to) {
    function mv(p) { return under(from, p) ? to + p.slice(from.length) : p; }
    docs.forEach(function (d) { if (d.project === project && under(from, d.path)) { d.path = mv(d.path); d.gone = false; d.bandKey = null; drawDoc(d); } });
    if (S.clip && S.clip.project === project) S.clip.paths = S.clip.paths.map(mv);
    if (project !== S.project) return;
    S.sel = S.sel.map(mv); S.cur = mv(S.cur); S.anchor = mv(S.anchor);
    var o = {};
    Object.keys(S.open).forEach(function (k) { var p = mv(S.open[k]); o[norm(p)] = p; });
    S.open = o;
    Object.keys(S.kids).forEach(function (k) { if (under(from, k)) { var v = S.kids[k]; delete S.kids[k]; if (!v.err) v = { entries: v.entries.map(function (e) { return Object.assign({}, e, { path: mv(e.path) }); }) }; S.kids[norm(mv(k))] = v; } });
    if (S.dir && under(from, S.dir.path)) S.dir.path = mv(S.dir.path);
  }
  async function remove(rows) {
    if (!rows.length) return;
    var project = S.project, one = rows.length === 1 ? rows[0] : null, dirs = rows.filter(function (e) { return e.type === 'dir'; }).length, files = rows.length - dirs;
    var unsaved = docs.filter(function (d) { return d.dirty && d.project === project && rows.some(function (e) { return under(e.path, d.path); }); }).map(nameOf);
    var p = {
      title: one ? 'Delete \u201c' + one.name + '\u201d?' : 'Delete ' + (files ? plural(files, 'file') : '') + (files && dirs ? ' and ' : '') + (dirs ? plural(dirs, 'folder') : '') + '?',
      body: 'This permanently removes ' + (one ? 'it' : 'them') + ' from disk and cannot be undone.' + (one && dirs ? ' It is a folder: everything in it goes too.' : dirs ? ' Everything in the ' + (dirs === 1 ? 'folder' : 'folders') + ' goes too.' : ''),
      note: unsaved.length ? unsaved.join(', ') + (unsaved.length === 1 ? ' is' : ' are') + ' open with changes that are not saved.' : '',
      confirm: 'Delete', danger: true,
      files: one ? [] : rows.map(function (e) { return { file: rel(project, e.path), icon: iconOf(e.name, e.type === 'dir'), size: e.type === 'dir' ? '' : size(e.size) }; }),
    };
    var gone = [], bad = [];
    var yes = await DS().ask(p, { icon: 'trash', onOk: async function () {
      for (var i = 0; i < rows.length; i++) {
        var a; try { a = await post('/api/files/delete', { project: project, file: rows[i].path }); } catch (err) { a = { ok: false, error: said(err) }; }
        if (a.ok || (a.status === 404 && a.error === 'Not found')) gone.push(rows[i]); else bad.push(rows[i].name + ': ' + (a.error || 'refused'));
      }
      return one && bad.length ? { ok: false, error: bad[0] } : true;
    } });
    if (!yes && !gone.length) return;
    docs.slice().forEach(function (d) { if (d.project === project && gone.some(function (e) { return under(e.path, d.path); })) { if (d.dirty) { d.gone = true; drawDoc(d); } else dropDoc(d); } });
    if (gone.length) C.toast('Deleted ' + (gone.length === 1 ? gone[0].name : gone.length + ' items'), 'success');
    if (bad.length) C.toast('Not deleted. ' + few(bad), 'error');
    if (project !== S.project) return;
    var left = function (x) { return !gone.some(function (e) { return under(e.path, x); }); };
    S.sel = S.sel.filter(left); if (!S.sel.length) S.pick = false;
    if (S.clip) { S.clip.paths = S.clip.paths.filter(left); if (!S.clip.paths.length) S.clip = null; }
    refresh();
  }
  function few(l) { return l.slice(0, 3).join('. ') + (l.length > 3 ? '. And ' + (l.length - 3) + ' more' : ''); }

  // ── Cut, copy, paste, drop (F5) ──

  function clip(op, paths) { S.clip = { op: op, project: S.project, paths: paths.slice() }; S.sel = []; S.pick = false; draw(); }
  function paste(dir) {
    if (!clipHere()) return;
    var c = S.clip;
    S.clip = null;                  // once, whatever comes of it
    transfer(c.op === 'cut' ? 'move' : 'copy', c.paths, dir);
  }
  async function transfer(op, paths, dir) {
    var project = S.project, done = [], bad = [];
    for (var i = 0; i < paths.length; i += 200) {
      var a; try { a = await post('/api/files/transfer', { project: project, op: op, items: paths.slice(i, i + 200), to: dir }); } catch (err) { a = { ok: false, error: said(err) }; }
      done = done.concat(a.done || []);
      if (a.failed && a.failed.length) a.failed.forEach(function (f) { bad.push(base(f.from) + ': ' + f.error); }); else if (!a.ok) bad.push(a.error || 'It could not be ' + (op === 'move' ? 'moved' : 'copied'));
    }
    if (op === 'move') done.forEach(function (x) { follow(project, x.from, x.to); });
    if (done.length) {
      var ren = done.filter(function (x) { return x.renamed; });
      C.toast((op === 'move' ? 'Moved ' : 'Copied ') + (done.length === 1 ? base(done[0].from) : done.length + ' items') + ' to ' + said1(project, dir) + (ren.length ? '. ' + (done.length === 1 ? 'Renamed to ' + ren[0].name + ': that name was taken' : ren.length + ' renamed: ' + (ren.length === 1 ? 'that name was' : 'those names were') + ' taken') : ''), 'success');
    }
    if (bad.length) C.toast(few(bad), 'error');
    if (project === S.project) refresh();
  }
  // Where a dragged row would land: a folder's row, "..", a crumb, or the tree's Up. Null anywhere else.
  function dropTarget(el, dragged) {
    if (!S || !S.dir || !S.dir.inside || !el || !el.closest || !dragged || !dragged.matches || !dragged.matches('.fl-f[data-fpath]')) return null;
    var n = el.closest('.fl-f--dir[data-fpath]'), c = n ? null : el.closest('.fl-crumbs [data-dir], .fl-up[data-dir]'), hit = n || c;
    if (!hit || !S.root.contains(hit)) return null;
    var p = n ? n.getAttribute('data-fpath') : c.getAttribute('data-dir'), what = dragPaths(dragged);
    if (what.some(function (x) { return under(x, p); })) return null;
    if (what.every(function (x) { return same(parent(x), p); })) return null;
    return { path: p, name: n && !n.hasAttribute('data-fup') ? n.getAttribute('data-fname') : base(p) || p, el: hit };
  }
  function dragPaths(n) { var p = n.getAttribute('data-fpath'); return S && S.sel.length > 1 && S.sel.indexOf(p) >= 0 ? S.sel.slice() : [p]; }
  function dragRefs(n) { var by = {}; S.rows.forEach(function (r) { if (r.e) by[r.e.path] = r.e.type; }); return dragPaths(n).map(function (p) { return { path: p, kind: by[p] === 'dir' ? 'folder' : 'file' }; }); }
  // What goes with the pointer while rows are dragged: the file's name, or how many.
  function ghost(n) {
    var p = dragPaths(n), g = make('div', 'ds fl-ghost');
    icon(p.length > 1 ? 'copy' : iconOf(p[0], n.getAttribute('data-ftype') === 'dir'), g);
    make('span', 'fl-ghost__t', g, p.length > 1 ? p.length + ' items' : base(p[0]));
    return g;
  }
  // A drop does not say which, so it is asked.
  function dropMenu(n, t, x, y) {
    var what = dragPaths(n), it = [
      { label: 'Move to \u201c' + t.name + '\u201d', icon: 'scissors', run: function () { S.sel = []; S.pick = false; transfer('move', what, t.path); } },
      { label: 'Copy to \u201c' + t.name + '\u201d', icon: 'copy', run: function () { transfer('copy', what, t.path); } }];
    if (!phone()) it.push('-', { label: 'Cancel', icon: 'x' });
    it.title = what.length === 1 ? base(what[0]) : what.length + ' items';
    menuEl = DS().menuAt(x, y, it, { near: t.el });
  }

  // ── Downloads, paths, the server's own desktop ──

  function download(project, p, bytes) {
    return C.download({ url: '/api/files/download?' + q({ project: project, file: p }), name: base(p) || 'download', size: bytes || 0 });
  }
  async function downloads(list) { var project = S.project; choice([], false); for (var i = 0; i < list.length; i++) await download(project, list[i].path, list[i].size); }
  function copyPath(project, paths) {
    var root = rootOf(project), t = paths.map(function (p) { return abs(p) || !root ? p : join(root, p); }).join(NL), what = paths.length === 1 ? 'Path copied' : paths.length + ' paths copied';
    if (C.copy) { C.copy(t, what); return; }
    navigator.clipboard.writeText(t).then(function () { C.toast(what); }, function () { C.toast('The path could not be copied', 'error'); });
  }
  async function shell(act, p) {
    try { var a = await post('/api/files/shell', { project: S.project, file: p, act: act }); if (!a.ok) C.toast(a.error || 'That did not work', 'error'); } catch (err) { C.toast(said(err), 'error'); }
  }

  // ── Uploads (F6): one after another; one that fails stays with Retry and does not hold up the rest ──

  var upN = 0;
  function pickFiles(dir) {
    var i = document.createElement('input');
    i.type = 'file'; i.multiple = true;
    i.onchange = function () { addFiles(Array.prototype.slice.call(i.files), dir); };
    i.click();
  }
  // An upload takes the place of a file of the same name: asked, once, for all of them. l: [{ name, size }]
  function askOver(project, dir, l, more) {
    return DS().ask({ title: l.length === 1 ? 'Replace \u201c' + l[0].name + '\u201d?' : 'Replace ' + l.length + ' files?', body: (l.length === 1 ? 'A file with that name is' : 'Files with those names are') + ' in ' + (dir ? said1(project, dir) : 'their folders') + ' already. What is there now is lost.', confirm: 'Replace', danger: true, files: l.length === 1 ? [] : l.map(function (f) { return { file: f.name, icon: iconOf(f.name), size: size(f.size) }; }) }, more ? { alt: { label: 'Leave out' } } : null);
  }
  async function addFiles(files, dir) {
    if (!files.length || !S.project) return;
    // The folder is listed first, whatever is on screen: it may never have been unfolded, or have changed since. A
    // server with files-guard says it again for a file made in between (runUps); before another, a folder that cannot
    // be listed gets nothing.
    var project = S.project, a, win = sepOf(dir) === BS;
    function key1(n) { return win ? n.toLowerCase() : n; }
    try { a = await get('/api/files/list', { project: project, dir: dir }); } catch (err) { a = { ok: false, error: said(err) }; }
    if (!a.ok && !cap('files-guard')) { C.toast('Nothing uploaded: ' + said1(project, dir) + ' could not be read. ' + (plain(a.error, dir) || ''), 'error'); return; }
    var taken = (a.ok && !a.fellBack && a.entries || []).filter(function (e) { return e.type !== 'dir'; }).map(function (e) { return key1(e.name); });
    var over = files.filter(function (f) { return taken.indexOf(key1(f.name)) >= 0; });
    if (over.length) {
      var yes = await askOver(project, dir, over, files.length > over.length);
      if (!yes) return;
      if (yes === 'alt') { files = files.filter(function (f) { return over.indexOf(f) < 0; }); over = []; }
    }
    files.forEach(function (f) { S.ups.push({ id: ++upN, project: project, dir: dir, file: f, name: f.name, size: f.size, over: over.indexOf(f) >= 0, state: 'wait', p: 0, why: '' }); });
    draw();
    runUps();
  }
  /** One file to its folder. Never over another without the word for it (over), where the server can say so. */
  async function sendUp(u) {
    var guard1 = cap('files-guard');
    // An empty file has no bytes to send: an older server makes it, or empties the one that is there.
    if (!u.size && !guard1) return u.over ? post('/api/files/write', { project: u.project, file: join(u.dir, u.name), content: '' }) : post('/api/files/create', { project: u.project, dir: u.dir, name: u.name });
    var data = u.size ? await b64(u.file) : '';
    if (u.state === 'off') return null;
    var body = { project: u.project, dir: u.dir, name: u.name, data: data };
    if (guard1 && !u.over) body.fresh = true;
    return C.upload ? C.upload('/api/files/upload', body, progress(u), u.handle) : post('/api/files/upload', body);
  }
  function b64(file) {
    return new Promise(function (ok, no) {
      var r = new FileReader();
      r.onload = function () { var s = String(r.result || ''), i = s.indexOf(','); if (i < 0) no(new Error('It is too large to send from here')); else ok(s.slice(i + 1)); };
      r.onerror = function () { no(new Error('It could not be read')); };
      r.readAsDataURL(file);
    });
  }
  async function runUps() {
    if (S.upping) return;
    S.upping = true;
    var did = [], u;
    for (;;) {
      u = S.ups.filter(function (x) { return x.state === 'wait'; })[0];
      if (!u) {
        // The rest is there. What stood in the way of these is asked about now, once for all of them.
        var met = S.ups.filter(function (x) { return x.state === 'met'; });
        if (!met.length) break;
        draw();
        var yes = await askOver(met[0].project, met.every(function (x) { return x.project === met[0].project && same(x.dir, met[0].dir); }) ? met[0].dir : '', met, false);
        met.forEach(function (x) { if (yes) { x.over = true; x.state = 'wait'; } else S.ups.splice(S.ups.indexOf(x), 1); });
        continue;
      }
      u.state = 'run'; u.p = 0; u.handle = {};
      draw();
      try {
        var a = await sendUp(u);
        if (u.state === 'off') continue;
        if (a && !a.ok && a.code === 'exists') { u.state = 'met'; continue; }
        if (!a || !a.ok) throw a || new Error('no answer');
        S.ups.splice(S.ups.indexOf(u), 1);
        did.push(u);
        if (u.project === S.project) touched(u.dir);
      } catch (err) {
        if (u.state === 'off') { /* called off by the person */ }
        else { u.state = 'fail'; u.why = why(u.name, err); }
      }
    }
    S.upping = false;
    if (did.length) C.toast('Uploaded ' + (did.length === 1 ? did[0].name : did.length + ' files') + (did.every(function (x) { return same(x.dir, did[0].dir); }) ? ' to ' + said1(did[0].project, did[0].dir) : ''), 'success');
    draw();
  }
  function why(n, err) { var s = DS().uploadError(n, err), i = s.indexOf(': '); s = i > 0 ? s.slice(i + 2) : s; return s.charAt(0).toUpperCase() + s.slice(1); }
  function progress(u) { var last = 0; return function (p) { u.p = p; var t = Date.now(); if (p >= 1 || t - last > 120) { last = t; footProgress(); } }; }
  function upsOff() {
    S.ups.slice().forEach(function (u) { if (u.state === 'wait' || u.state === 'run') { var h = u.handle; u.state = 'off'; S.ups.splice(S.ups.indexOf(u), 1); if (h && h.abort) h.abort(); } });
    draw();
  }
  function footUps() {
    S.upLine = null;
    S.ups.forEach(function (u) {
      if (u.state !== 'fail') return;
      var f = foot('fl-foot--up'), t = make('span', 'fl-foot__t', f);
      make('b', '', t, u.name); make('span', 'fl-foot__bad', t, u.why).title = u.why;
      btn('Retry', 'ds-btn--sm', '', f, function () { u.state = 'wait'; u.why = ''; draw(); runUps(); });
      ib('x', 'Forget ' + u.name, f, function () { S.ups.splice(S.ups.indexOf(u), 1); draw(); });
    });
    var run = S.ups.filter(function (u) { return u.state === 'run'; })[0], left = S.ups.filter(function (u) { return u.state === 'wait'; }).length;
    if (!run) return;
    var g = foot('fl-foot--up'), w = make('span', 'fl-foot__t', g);
    make('b', '', w, run.name);
    S.upLine = { u: run, left: left, says: make('span', '', w), fill: null };
    var m = make('span', 'ds-mline', g); m.setAttribute('role', 'progressbar'); m.setAttribute('aria-label', 'Uploading ' + run.name);
    S.upLine.bar = m; S.upLine.fill = make('span', 'ds-mline__fill', m);
    btn(left ? 'Cancel all' : 'Cancel', 'ds-btn--ghost ds-btn--sm', '', g, upsOff);
  }
  function footProgress() {
    var l = S.upLine;
    if (!l) return;
    var after = l.left ? ', ' + l.left + ' more after it' : '';
    text(l.says, (l.u.p >= 1 ? 'Saving' : size(Math.round(l.u.size * l.u.p)) + ' of ' + size(l.u.size)) + after);
    var w = Math.round(l.u.p * 100) + '%';
    if (l.fill.style.width !== w) { l.fill.style.width = w; attr(l.bar, 'aria-valuenow', String(Math.round(l.u.p * 100))); }
  }
  // Files dragged in from the computer: onto a folder's row, or anywhere in the list for the folder on view.
  function fromComputer() {
    var over = null;
    function has(e) { var t = e.dataTransfer && e.dataTransfer.types; return !!t && Array.prototype.indexOf.call(t, 'Files') >= 0; }
    function light(n) { if (over === n) return; if (over) over.classList.remove('is-drop'); over = n; if (n) n.classList.add('is-drop'); }
    function place(e) { var n = rowOf(e.target); return n && n.classList.contains('fl-f--dir') ? n : S.list; }
    S.left.addEventListener('dragover', function (e) {
      if (!has(e) || !S.dir) return;
      e.preventDefault();
      if (!S.dir.inside) { e.dataTransfer.dropEffect = 'none'; return; }
      e.dataTransfer.dropEffect = 'copy';
      light(place(e));
    });
    S.left.addEventListener('dragleave', function (e) { if (!e.relatedTarget || !S.left.contains(e.relatedTarget)) light(null); });
    S.left.addEventListener('drop', function (e) {
      if (!has(e) || !S.dir) return;
      e.preventDefault();
      var n = place(e), dir = n === S.list ? S.dir.path : n.getAttribute('data-fpath'), dirs = [], files = [];
      light(null);
      if (!S.dir.inside) return;
      var items = e.dataTransfer.items;
      Array.prototype.forEach.call(e.dataTransfer.files, function (f, i) { var en = items && items[i] && items[i].webkitGetAsEntry ? items[i].webkitGetAsEntry() : null; if (en && en.isDirectory) dirs.push(f.name); else files.push(f); });
      if (dirs.length) C.toast('A folder cannot be uploaded: ' + dirs.join(', '), 'error');
      addFiles(files, dir);
    });
  }

  // ═══ For the page ═══

  function closeTop() { var w = topWin(); if (!w) return false; closeWin(w); return true; }
  /** The phone's Back: the top window, then the rows being chosen, then the file over its list. -> whether one was there. */
  function back() {
    if (closeTop()) return true;
    if (!S || !visible(S.el)) return false;
    if (S.pick) { choice([], false); return true; }
    if (!S.wide && S.side === 'file' && S.at[S.project]) { toList(); return true; }
    return false;
  }
  function saveTop() {
    var w = topWin(), d = w && w.o.doc;
    if (!d && S && visible(S.el) && (S.wide || S.side === 'file')) d = S.at[S.project];
    if (!d || !editable(d)) return false;
    save(d);
    return true;
  }

  window.CrundiFiles = {
    mount: mount,
    configure: configure,
    open: open,
    openWindow: function (o) { var had = o.key ? wins.filter(function (w) { return w.o.key === o.key; })[0] : null; if (had) { front(had); return had; } var w = openWin(o); return { el: w.el, body: w.body, front: function () { front(w); }, close: function () { dropWin(w); }, draw: function (n) { Object.assign(w.o, n); drawWin(w); } }; },
    windows: function () { return wins.filter(function (w) { return w.o.doc; }).map(function (w) { var d = w.o.doc; return { project: d.project, file: d.path, dirty: d.dirty }; }); },
    dirty: function () { return docs.filter(function (d) { return d.dirty; }).map(function (d) { return { project: d.project, file: d.path }; }); },
    closeTop: closeTop,
    saveTop: saveTop,
    back: back,
    rowMenu: function (n, x, y) { rowMenu(n, x, y); },
    dropMenu: dropMenu,
    dropTarget: dropTarget,
    dragRefs: dragRefs,
    ghost: ghost,
    icon: function (n, isDir) { return svg(iconOf(n, isDir)); },
    // Pure, for the tests.
    _: { size: size, rel: rel, parent: parent, base: base, under: under, norm: norm, badName: badName, iconOf: iconOf, endings: endings, written: written, join: join, sizeOf: size },
  };
})();
