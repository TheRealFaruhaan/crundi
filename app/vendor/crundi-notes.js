/**
 * crundi-notes.js — Crundi's block notes (the Notes tab and Notes panes).
 *
 * Lives outside webapp-html.js for the same reason claude-chat.js does: that
 * file is one template literal, where an unescaped newline or backtick in
 * browser JS breaks the whole page. This is a plain script served from
 * /vendor/.
 *
 *   window.CrundiNotes.mountEditor(el, opts)  -> editor     one page
 *   window.CrundiNotes.mountPicker(el, opts)  -> picker     new page / open one
 *   window.CrundiNotes.mountManager(el, opts) -> manager    the Notes tab
 *
 * Shared opts: project, apiFetch(path, init), toast(msg, kind), clientId.
 * The host owns the auth token and the text zoom (the --nt-fs CSS variable on
 * any ancestor); every size in here is multiplied by it.
 *
 * A page is a title and a list of blocks (see src/notes-store.js). Text blocks
 * hold a little inline HTML; the server keeps only an allow-list of tags, and
 * this side sanitises again before drawing, so neither trusts the other.
 */
(function () {
  'use strict';

  // Styles: src/design-system/notes.css (nt-), carried by the main page.
  function ic(name, cls) { return window.CrundiDS && window.CrundiDS.ic ? window.CrundiDS.ic(name, cls) : ''; }
  /** A 24 icon button with its name for the pointer and a screen reader. */
  function ib(icon, label, cls) {
    var b = el('button', 'ds-ib' + (cls ? ' ' + cls : ''), ic(icon)); b.type = 'button';
    b.title = label; b.setAttribute('aria-label', label);
    return b;
  }
  /** Onto the clipboard, saying so (the design system's toast). */
  function copyOut(text, said) {
    if (!text) return Promise.resolve(false);
    if (window.CrundiDS && window.CrundiDS.copy) return window.CrundiDS.copy(text, said);
    return (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(function () { return true; }, function () { return false; });
  }
  function sbtn(label, icon, cls) {
    var b = el('button', 'ds-btn ds-btn--sm' + (cls ? ' ' + cls : ''), (icon ? ic(icon) : '') + '<span>' + esc(label) + '</span>'); b.type = 'button';
    return b;
  }

  // ─── Helpers ───
  function el(tag, cls, html) { var n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function genId() { var s = ''; for (var i = 0; i < 16; i++) s += Math.floor(Math.random() * 16).toString(16); return s; }

  /**
   * The same allow-list as the server (src/notes-store.js sanitizeInline),
   * done with the DOM: unknown elements are unwrapped, every attribute but a
   * safe <a href> is removed.
   */
  var KEEP = { STRONG: 'strong', B: 'strong', EM: 'em', I: 'em', U: 'u', S: 's', STRIKE: 's', DEL: 's', CODE: 'code', A: 'a', BR: 'br' };
  function sanitize(html) {
    var box = document.createElement('div');
    box.innerHTML = String(html == null ? '' : html);
    (function walk(node) {
      var kids = Array.prototype.slice.call(node.childNodes);
      for (var i = 0; i < kids.length; i++) {
        var k = kids[i];
        if (k.nodeType === 3) continue;
        if (k.nodeType !== 1) { node.removeChild(k); continue; }
        var tag = k.tagName;
        if (/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|TEMPLATE)$/.test(tag)) { node.removeChild(k); continue; }
        walk(k);
        var want = KEEP[tag];
        if (tag === 'DIV' || tag === 'P') {
          // A block element inside a line is a line break, not a block.
          var frag = document.createDocumentFragment();
          if (k.previousSibling) frag.appendChild(document.createElement('br'));
          while (k.firstChild) frag.appendChild(k.firstChild);
          node.replaceChild(frag, k);
          continue;
        }
        if (!want) { var f2 = document.createDocumentFragment(); while (k.firstChild) f2.appendChild(k.firstChild); node.replaceChild(f2, k); continue; }
        var href = want === 'a' ? (k.getAttribute('href') || '').trim() : '';
        var repl = document.createElement(want);
        while (k.firstChild) repl.appendChild(k.firstChild);
        if (want === 'a') {
          if (/^(https?:\/\/|mailto:)/i.test(href) && !/["<>]/.test(href)) {
            repl.setAttribute('href', href); repl.setAttribute('target', '_blank'); repl.setAttribute('rel', 'noopener noreferrer');
            repl.setAttribute('title', href + ' (Ctrl+click to open)');
          }
        }
        node.replaceChild(repl, k);
      }
    })(box);
    var out = box.innerHTML;
    return out === '<br>' ? '' : out;
  }

  /** Escape plain text and turn its URLs into links. */
  function linkifyText(text) {
    return esc(text).replace(/\bhttps?:\/\/[^\s<]+/g, function (u) {
      var m = u.match(/(?:[.,;:!?)\]'"]|&#39;|&quot;|&gt;)+$/); var tail = '';
      if (m) { tail = m[0]; u = u.slice(0, -tail.length); }
      return '<a href="' + u + '" target="_blank" rel="noopener noreferrer">' + u + '</a>' + tail;
    }).replace(/\n/g, '<br>');
  }
  function isUrl(s) { return /^https?:\/\/\S+$/.test(String(s || '').trim()); }

  // Caret helpers for contenteditable elements.
  function caretOffset(elm) {
    var sel = window.getSelection();
    if (!sel.rangeCount) return 0;
    var r = sel.getRangeAt(0);
    if (!elm.contains(r.startContainer)) return 0;
    var pre = r.cloneRange(); pre.selectNodeContents(elm); pre.setEnd(r.startContainer, r.startOffset);
    return pre.toString().length;
  }
  function atStart(elm) { var sel = window.getSelection(); return sel.isCollapsed && caretOffset(elm) === 0; }
  function atEnd(elm) { var sel = window.getSelection(); return sel.isCollapsed && caretOffset(elm) >= (elm.textContent || '').length; }
  function placeCaret(elm, where) {
    elm.focus();
    var r = document.createRange();
    if (where === 'start') { r.selectNodeContents(elm); r.collapse(true); }
    else if (typeof where === 'number') {
      var left = where, found = false;
      var w = document.createTreeWalker(elm, NodeFilter.SHOW_TEXT, null);
      var n;
      while ((n = w.nextNode())) {
        if (left <= n.length) { r.setStart(n, left); r.collapse(true); found = true; break; }
        left -= n.length;
      }
      if (!found) { r.selectNodeContents(elm); r.collapse(false); }
    } else { r.selectNodeContents(elm); r.collapse(false); }
    var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
  }
  /** Split an element's HTML at the caret: [before, after]. */
  function splitAtCaret(elm) {
    var sel = window.getSelection();
    if (!sel.rangeCount) return [elm.innerHTML, ''];
    var r = sel.getRangeAt(0);
    if (!sel.isCollapsed) r.deleteContents();
    var a = document.createRange(); a.selectNodeContents(elm); a.setEnd(r.startContainer, r.startOffset);
    var b = document.createRange(); b.selectNodeContents(elm); b.setStart(r.startContainer, r.startOffset);
    var da = el('div'); da.appendChild(a.cloneContents());
    var db = el('div'); db.appendChild(b.cloneContents());
    return [sanitize(da.innerHTML), sanitize(db.innerHTML)];
  }
  function caretRectTop(elm) {
    var sel = window.getSelection();
    if (!sel.rangeCount) return null;
    var r = sel.getRangeAt(0).cloneRange();
    var rects = r.getClientRects();
    if (rects.length) return rects[0];
    var span = document.createElement('span'); span.textContent = '​';
    r.insertNode(span); var rr = span.getBoundingClientRect(); span.parentNode.removeChild(span);
    return rr;
  }
  function onFirstLine(elm) {
    var c = caretRectTop(elm); if (!c) return true;
    var e = elm.getBoundingClientRect();
    var lh = parseFloat(getComputedStyle(elm).lineHeight) || 20;
    return c.top - e.top < lh * 0.9;
  }
  function onLastLine(elm) {
    var c = caretRectTop(elm); if (!c) return true;
    var e = elm.getBoundingClientRect();
    var lh = parseFloat(getComputedStyle(elm).lineHeight) || 20;
    return e.bottom - c.bottom < lh * 0.9;
  }

  var MOD = /Mac|iPhone|iPad/.test(navigator.platform || '') ? 'Cmd' : 'Ctrl';
  /** A language id from whatever was written ('sh', 'ts', 'Python'…); '' stays plain. */
  function normLang(name) {
    var n = String(name || '').trim();
    if (!n) return 'plain';
    var l = window.CM && window.CM.findLang ? window.CM.findLang(n) : null;
    return l ? l.id : n.toLowerCase().replace(/[^a-z0-9+#._-]/g, '').slice(0, 24) || 'plain';
  }
  function langName(id) {
    var l = window.CM && window.CM.findLang ? window.CM.findLang(id) : null;
    return l ? l.name : (id && id !== 'plain' ? id : 'Plain text');
  }

  var TYPES = [
    // i: its icon from the one set; the headings, which have none, are named by their letters (k).
    { t: 'p', i: 'type', name: 'Text', d: '' },
    { t: 'h1', k: 'H1', name: 'Heading 1', d: '#' },
    { t: 'h2', k: 'H2', name: 'Heading 2', d: '##' },
    { t: 'h3', k: 'H3', name: 'Heading 3', d: '###' },
    { t: 'todo', i: 'check-square', name: 'To-do', d: '[]' },
    { t: 'bullet', i: 'list', name: 'Bulleted list', d: '-' },
    { t: 'number', i: 'list-ordered', name: 'Numbered list', d: '1.' },
    { t: 'quote', i: 'quote', name: 'Quote', d: '>' },
    { t: 'code', i: 'code', name: 'Code', d: '```' },
    { t: 'table', i: 'table', name: 'Table', d: '' },
    { t: 'divider', i: 'minus', name: 'Divider', d: '---' }
  ];
  function typeMark(x) { return '<span class="nt-menu__k" aria-hidden="true">' + (x.i ? ic(x.i) : esc(x.k)) + '</span>'; }
  var PH = { p: "Type '/' for blocks", h1: 'Heading 1', h2: 'Heading 2', h3: 'Heading 3', todo: 'To-do', bullet: 'List', number: 'List', quote: 'Quote' };
  var TEXTY = { p: 1, h1: 1, h2: 1, h3: 1, todo: 1, bullet: 1, number: 1, quote: 1 };
  var LISTY = { todo: 1, bullet: 1, number: 1 };
  // What nests (Tab / Shift+Tab; the owner's 20 Nov decision): paragraphs and
  // list items. A nested block's children are the blocks right after it that
  // sit deeper; they move, copy, delete and fold with it.
  var NESTY = { p: 1, todo: 1, bullet: 1, number: 1 };
  // How deep a list item can nest ("level" in a page's blocks, 0 when absent).
  var LEVEL_MAX = 5;
  function clampLevel(v) { return Math.min(LEVEL_MAX, Math.max(0, Math.floor(Number(v)) || 0)); }
  /**
   * The list's numbers ("1.", "2." …) for numbered items, '' for the rest,
   * from [{ type, level }]. Each nesting level counts on its own: a deeper
   * item starts at 1, and a shallower one ends the deeper counts under it.
   */
  function listNumbers(items) {
    var n = [0, 0, 0, 0, 0, 0];
    return items.map(function (b) {
      var l = depth(b);
      // Anything else ends the counts at its depth and deeper (a nested
      // paragraph under "1." lets the list go on at "2.").
      if (!LISTY[b.type]) { for (var e = l; e < n.length; e++) n[e] = 0; return ''; }
      for (var d = l + 1; d < n.length; d++) n[d] = 0;
      if (b.type === 'number') { n[l]++; return n[l] + '.'; }
      n[l] = 0; return '';
    });
  }

  /** A block's depth (0 for what does not nest). */
  function depth(b) { return NESTY[b.type] ? clampLevel(b.level) : 0; }
  /** The end (exclusive) of block i's children: the blocks after it that sit deeper. */
  function subEnd(items, i) { var l = depth(items[i]), j = i + 1; while (j < items.length && depth(items[j]) > l) j++; return j; }
  function hasKids(items, i) { return i < items.length && subEnd(items, i) > i + 1; }
  /** Which blocks are hidden, being under a folded block. */
  function hiddenOf(items) {
    var out = items.map(function () { return false; });
    items.forEach(function (b, i) { if (b.folded && NESTY[b.type]) for (var j = i + 1, e = subEnd(items, i); j < e; j++) out[j] = true; });
    return out;
  }
  /** Blocks lo..hi with every child of theirs: the last index. */
  function withKids(items, lo, hi) { var m = hi; for (var i = lo; i <= hi && i < items.length; i++) m = Math.max(m, subEnd(items, i) - 1); return m; }
  function shownBefore(items, i) { var h = hiddenOf(items); for (var j = Math.min(i, items.length) - 1; j >= 0; j--) if (!h[j]) return j; return -1; }
  /** Tab / Shift+Tab on block i: it and its children one level in (at most one below the block shown above it, when that nests; a folded one opens to take it) or one level out. */
  function nestAt(items, i, out) {
    if (i < 0 || i >= items.length || !NESTY[items[i].type]) return false;
    var end = subEnd(items, i), l = depth(items[i]), k;
    if (out) {
      if (!l) return false;
      for (k = i; k < end; k++) if (NESTY[items[k].type]) items[k].level = Math.max(0, clampLevel(items[k].level) - 1);
      return true;
    }
    var p = shownBefore(items, i);
    var most = p >= 0 && NESTY[items[p].type] ? Math.min(LEVEL_MAX, depth(items[p]) + 1) : 0;
    if (l >= most) return false;
    for (k = i; k < end; k++) if (NESTY[items[k].type]) items[k].level = Math.min(LEVEL_MAX, clampLevel(items[k].level) + 1);
    if (p >= 0) items[p].folded = false;
    return true;
  }
  /** The run at s (len blocks) just put there: its first block no deeper than the block shown above allows (one below it; level with a folded one, so it lands after the fold), the rest with it. */
  function settle(items, s, len) {
    if (s >= items.length || !len) return;
    var j = shownBefore(items, s), limit = 0;
    if (j >= 0 && NESTY[items[j].type]) { if (j + 1 < s) limit = depth(items[j]); else { items[j].folded = false; limit = Math.min(LEVEL_MAX, depth(items[j]) + 1); } }
    var d = depth(items[s]) - limit;
    if (d <= 0) return;
    for (var k = s; k < s + len && k < items.length; k++) if (NESTY[items[k].type]) items[k].level = Math.max(0, clampLevel(items[k].level) - d);
  }
  /** Where blocks lo..hi with their children go one place up or down: up, past the block before with its children when it is level with them (otherwise just past it); down, past the next block with its children when it is level with them or folded (otherwise in under it, first). { from, len, to }, or null. */
  function moveSpot(items, lo, hi, up) {
    if (hi >= items.length || lo > hi) return null;
    var end = withKids(items, lo, hi) + 1, l = depth(items[lo]), len = end - lo, to;
    if (up) {
      if (!lo) return null;
      var j = lo - 1; while (j >= 0 && depth(items[j]) > l) j--;
      to = j >= 0 && depth(items[j]) === l ? j : lo - 1;
    } else {
      if (end >= items.length) return null;
      var k = end;
      to = (depth(items[k]) === l || (items[k].folded && hasKids(items, k)) ? subEnd(items, k) : k + 1) - len;
    }
    return { from: lo, len: len, to: to };
  }
  /** Where a new block below block i goes (Enter, the "+"): { at, level }. Under a block with its children shown, the first child; under a folded one, after its children; otherwise right after it, level with it. */
  function belowSpot(items, i) {
    var l = depth(items[i]);
    if (hasKids(items, i)) return items[i].folded ? { at: subEnd(items, i), level: l } : { at: i + 1, level: Math.min(LEVEL_MAX, l + 1) };
    return { at: i + 1, level: l };
  }

  // ─── Markdown (what Claude reads when a block is dropped on a chat) ───
  function inlineMd(html) {
    var box = document.createElement('div');
    box.innerHTML = sanitize(html);
    function walk(n) {
      var out = '';
      Array.prototype.forEach.call(n.childNodes, function (k) {
        if (k.nodeType === 3) { out += k.nodeValue.replace(/\u00a0/g, ' '); return; }
        if (k.nodeType !== 1) return;
        var inner = walk(k);
        switch (k.tagName) {
          case 'STRONG': out += inner.trim() ? '**' + inner + '**' : inner; break;
          case 'EM': out += inner.trim() ? '*' + inner + '*' : inner; break;
          case 'S': out += inner.trim() ? '~~' + inner + '~~' : inner; break;
          case 'CODE': out += '`' + k.textContent + '`'; break;
          case 'A': var h = k.getAttribute('href'); out += h ? '[' + inner + '](' + h + ')' : inner; break;
          case 'BR': out += '\n'; break;
          default: out += inner;
        }
      });
      return out;
    }
    return walk(box);
  }
  /** Blocks as Markdown, numbering consecutive numbered items (each nesting level on its own). */
  function toMarkdown(blocks) {
    var out = [], nums = listNumbers(blocks || []);
    (blocks || []).forEach(function (b, bi) {
      var t = b.type === 'code' || b.type === 'table' || b.type === 'divider' ? '' : inlineMd(b.text || '');
      var indentRest = function (s, pad) { return s.replace(/\n/g, '\n' + pad); };
      // A nested item indents two spaces a level.
      var ind = LISTY[b.type] ? new Array(clampLevel(b.level) + 1).join('  ') : '';
      switch (b.type) {
        case 'h1': out.push('# ' + t); break;
        case 'h2': out.push('## ' + t); break;
        case 'h3': out.push('### ' + t); break;
        case 'todo': out.push(ind + '- [' + (b.checked ? 'x' : ' ') + '] ' + indentRest(t, ind + '  ')); break;
        case 'bullet': out.push(ind + '- ' + indentRest(t, ind + '  ')); break;
        case 'number': out.push(ind + nums[bi] + ' ' + indentRest(t, ind + new Array(nums[bi].length + 2).join(' '))); break;
        case 'quote': out.push('> ' + t.replace(/\n/g, '\n> ')); break;
        case 'divider': out.push('---'); break;
        // A nested paragraph indents two spaces a level, as a list item.
        case 'p': var pi = new Array(depth(b) + 1).join('  '); out.push(pi + indentRest(t, pi)); break;
        case 'code': out.push('```' + (b.lang || '') + '\n' + (b.text || '') + '\n```'); break;
        case 'table':
          var rows = (b.rows || []).map(function (r) { return r.map(function (c) { return inlineMd(c).replace(/\n/g, ' ').replace(/\|/g, '\\|'); }); });
          if (!rows.length) break;
          var line = function (r) { return '| ' + r.join(' | ') + ' |'; };
          var head = rows[0], body = rows.slice(1);
          out.push([line(head), line(head.map(function () { return '---'; }))].concat(body.map(line)).join('\n'));
          break;
        default: out.push(t);
      }
    });
    // Lists and to-dos stay tight; everything else gets a blank line between.
    var res = '';
    for (var i = 0; i < out.length; i++) {
      var tight = i > 0 && /^(todo|bullet|number)$/.test((blocks[i] || {}).type) && /^(todo|bullet|number)$/.test((blocks[i - 1] || {}).type);
      res += (i === 0 ? '' : tight ? '\n' : '\n\n') + out[i];
    }
    return res;
  }

  // One floating thing at a time (format bar, slash menu, block menu).
  var floating = null;
  function closeFloating() { if (floating) { try { floating.close(); } catch (e) {} floating = null; } }
  document.addEventListener('mousedown', function (e) {
    if (floating && floating.node && !floating.node.contains(e.target)) closeFloating();
  }, true);

  // ═══════════════════════════════ Saving ═══════════════════════════════
  //
  // One line of saves for each page, one save at a time, outliving the editor that typed them: leaving a page waits for
  // nothing and loses nothing. words: what is still to be saved (the newest only). A refused save keeps them and says why
  // (Retry, or the next letter typed, tries again; opening the page again shows them); offline they are tried every 4 s.
  // ed: the editor on this page now ({ snap, typed, take, state(st, text), show(page) }), or null: a closed editor's answers
  // reach nobody but this line.
  var LINES = {};
  var GONE = 'Page not found';      // the server's answer for a page deleted for good
  function saves(project, id, api) {
    var key = project + '/' + id, L = LINES[key];
    if (L) { L.api = api; return L; }
    L = LINES[key] = { api: api, version: 0, words: null, run: null, err: '', timer: null, ed: null, name: '' };
    function tell(st, text) { if (L.ed) L.ed.state(st, text); }
    function post(body) {
      return L.api.apiFetch('/api/notes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ project: project, clientId: L.api.clientId }, body)) })
        .then(function (r) { return r.json(); });
    }
    function keep(words, why, gone) {
      if (!L.words) L.words = words;
      L.err = why;
      if (L.ed) { tell('err', 'Not saved'); return false; }
      L.api.toast('Could not save “' + (L.words.title || 'Untitled') + '”: ' + why + '. What you wrote is kept: ' + (gone ? 'it is tried again when the notes are read next' : 'open the page to try again'), 'error');
      return false;
    }
    L.join = function (ed) { L.ed = ed; L.resting = false; };
    L.leave = function (ed) { if (L.ed === ed) L.ed = null; };
    // Its page is in the trash: what a refused save kept stays for when it is restored, and is not sent again now.
    L.rest = function () { clearTimeout(L.timer); L.resting = true; };
    L.settled = function () { return L.run || (L.words ? L.send() : Promise.resolve(true)); };
    L.send = function () {
      clearTimeout(L.timer);
      if (L.run) return L.run.then(function (ok) { return ok && L.words && !L.run ? L.send() : ok; });
      if (!L.words) return Promise.resolve(true);
      if (L.resting) return Promise.resolve(false);
      var words = L.words;
      L.words = null;
      tell('busy', 'Saving…');
      L.run = post({ action: 'save', id: id, title: words.title, blocks: words.blocks, baseVersion: L.version }).then(function (d) {
        L.run = null;
        if (d.ok) {
          L.version = d.version; L.err = '';
          if (L.words) return L.send();
          tell('ok', 'Saved');
          return true;
        }
        if (d.conflict || d.error === GONE) return (L.run = copy(words, d.page).then(function (ok) { L.run = null; return ok; }));
        return keep(words, d.error || 'the server did not say why');
      }, function () {
        L.run = null;
        if (!L.words) L.words = words;
        L.err = '';
        tell('err', 'Offline, kept here');
        L.timer = setTimeout(L.send, 4000);
        return false;
      });
      return L.run;
    };
    // (Or deleted it for good: then what was typed is a page again, under its own title, and it opens where this one was.)
    // Someone else saved this page since it was loaded. Nothing is thrown away: what was typed here (up to now, not only
    // what that save had) becomes a page of its own, and only once it is one does this page show theirs.
    function copy(words, theirs) {
      var made = null;
      function mine() {
        if (L.ed && L.ed.typed()) { var w = L.ed.snap(); L.ed.take(); L.words = null; return w; }
        if (L.words) { var x = L.words; L.words = null; return x; }
        return null;
      }
      function write(w) {
        words = w;
        return post(made ? { action: 'save', id: made.id, title: named(w), blocks: w.blocks, baseVersion: made.version } : { action: 'create', title: named(w), blocks: w.blocks }).then(function (d) {
          if (!d.ok) throw new Error(d.error || 'the server did not say why');
          made = made ? { id: made.id, title: made.title, version: d.version } : d.page;
          var more = mine();                        // typed while that was sent
          return more ? write(more) : true;
        });
      }
      function named(w) { return theirs ? (w.title || 'Untitled') + ' (your copy)' : w.title; }
      return write(mine() || words).then(function () {
        L.err = '';
        if (!theirs) {
          L.api.toast('This page was deleted elsewhere. What you wrote is a page again: “' + (words.title || 'Untitled') + '”.', 'error');
          if (L.ed) L.ed.moved(made.id);
          return true;
        }
        L.version = theirs.version || L.version;
        L.api.toast('This page was changed elsewhere. Your version was saved as “' + (made.title || 'a copy') + '”.', 'error');
        if (L.ed) L.ed.show(theirs);
        return true;
      }, function (e) { return keep(words, !theirs ? 'it was deleted elsewhere, and what you wrote could not be made a page again: ' + e.message : 'it was changed elsewhere, and a copy of yours could not be saved: ' + e.message, !theirs); });
    }
    return L;
  }

  /** Words still waiting for a page that is not in the project any more (`pages`, its trash too): nobody can open it, so they go now. */
  function rescue(project, pages) {
    var there = {};
    pages.forEach(function (p) { there[p.id] = 1; });
    Object.keys(LINES).forEach(function (k) {
      var L = LINES[k], id = k.slice(project.length + 1);
      if (k.indexOf(project + '/') !== 0 || there[id] || !L.words || L.run) return;
      L.resting = false;
      L.send();
    });
  }

  // ═══════════════════════════════ Editor ═══════════════════════════════

  function mountEditor(host, opts) {
    opts = opts || {};
    var project = opts.project, pageId = opts.pageId;
    var apiFetch = opts.apiFetch, toast = opts.toast || function () {};
    var clientId = opts.clientId || genId();
    var root = el('div', 'nt-root');
    // The saved state in words. In the tab it stands in the page's bar (opts.onState); in a pane, over the page.
    var bar = el('div', 'nt-bar');
    var saveLbl = el('span', 'nt-save', '<span>Loading\u2026</span>');
    saveLbl.setAttribute('role', 'status');
    bar.appendChild(saveLbl);
    if (opts.onState) bar.hidden = true;
    var page = el('div', 'nt-page');
    var title = el('div', 'nt-title');
    title.contentEditable = 'true'; title.spellcheck = true;
    var list = el('div', 'nt-blocks');
    var tail = el('div', 'nt-add-end');
    page.appendChild(title); page.appendChild(list); page.appendChild(tail);
    // The selection bar: what is selected, copy, select all, delete, and a
    // handle to drag it (as Markdown) onto a chat or terminal.
    var selbar = el('div', 'nt-selbar');
    var selGripWrap = el('span', '');
    var selGrip = el('span', 'ds-ib nt-grip', ic('grip')); selGrip.title = 'Drag the selection onto a chat or terminal'; selGrip.setAttribute('aria-label', selGrip.title);
    selGripWrap.appendChild(selGrip);
    var selCnt = el('span', 'nt-selbar__n', '');
    var bCopy = sbtn('Copy', 'copy', 'ds-btn--ghost'); bCopy.title = 'Copy as Markdown (Ctrl+C)';
    // To a chat's message box, where the host has chats to send to (opts.sendBlock).
    var bSend = opts.sendBlock ? ib('send', 'Send to a chat') : null;
    var bAll = sbtn('Select all', 'check-square', 'ds-btn--ghost nt-selbar__all'); bAll.title = 'Select every block (' + MOD + '+Shift+A)';
    var bDel = sbtn('Delete', 'trash', 'ds-btn--ghost ds-btn--danger'); bDel.title = 'Delete the selected blocks';
    var bClr = ib('x', 'Clear the selection (Esc)');
    [selGripWrap, selCnt, el('span', 'nt-selbar__sp'), bCopy, bSend, bAll, bDel, bClr].forEach(function (x) { if (x) selbar.appendChild(x); });
    [[bCopy, 'Copy as Markdown'], [bAll, 'Select all'], [bDel, 'Delete the selected blocks']].forEach(function (x) { x[0].setAttribute('aria-label', x[1]); });   // their words go on a narrow page
    [bCopy, bSend, bAll, bDel, bClr].forEach(function (b) { if (b) b.addEventListener('mousedown', function (e) { e.preventDefault(); }); });
    root.tabIndex = -1;
    var scroller = el('div', 'nt-scroll');
    scroller.appendChild(page);
    root.appendChild(selbar); root.appendChild(bar); root.appendChild(scroller);
    host.appendChild(root);
    scroller.addEventListener('scroll', function () { if (floating && floating.kind !== 'item') closeFloating(); });

    // dirty: typed here and not yet handed to the page's line of saves (below, saves()).
    var dirty = false, saveTimer = null, destroyed = false, loaded = false;

    var said = '';
    function setSave(state, text) {
      var key = state + '|' + text;
      if (key === said) return;
      said = key;
      saveLbl.className = 'nt-save' + (state === 'err' ? ' nt-save--bad' : '');
      saveLbl.lastChild.textContent = text;
      if (opts.onState) opts.onState(state, text);
    }

    // ─── building blocks ───
    function blockEl(b) {
      var w = el('div', 'nt-block t-' + b.type + (b.type === 'todo' && b.checked ? ' done' : ''));
      w.dataset.id = b.id || genId();
      w.dataset.type = b.type;
      if (NESTY[b.type]) { setLevel(w, b.level); if (b.folded) w.classList.add('folded'); }
      if (NESTY[b.type]) {
        var fold = ib('chevron-down', b.folded ? 'Unfold' : 'Fold', 'nt-fold');
        fold.addEventListener('mousedown', function (e) { e.preventDefault(); });
        fold.addEventListener('click', function () { toggleFold(w); });
        w.appendChild(fold);
      }
      var g = el('div', 'nt-gutter');
      var add = ib('plus', 'Add a block below');
      // A span, not a button: the host's drag starts on it (it ignores buttons),
      // and a plain click still opens the block menu.
      var grip = el('span', 'ds-ib nt-grip', ic('grip')); grip.setAttribute('role', 'button'); grip.tabIndex = -1;
      grip.title = 'Click: turn into, move, indent, duplicate, delete. Drag: onto a chat or terminal to send it as Markdown';
      grip.setAttribute('aria-label', 'Block menu');
      g.appendChild(add); g.appendChild(grip);
      w.appendChild(g);
      // The block goes with its children.
      if (opts.dragBlock) opts.dragBlock(w, grip, function () {
        return w.classList.contains('bsel') && selectedBlocks().length > 1 ? toMarkdown(selectedBlocks().map(readBlock)) : toMarkdown(unitOf(w).map(readBlock));
      }, reorderer(function () { return w.classList.contains('bsel') ? selectedBlocks() : unitOf(w); }));
      add.addEventListener('mousedown', function (e) { e.preventDefault(); });
      add.addEventListener('click', function () { var nb = insertBelow(w, { type: 'p', text: '' }); openSlash(nb, true); });
      grip.addEventListener('mousedown', function (e) { e.preventDefault(); });
      grip.addEventListener('click', function () { openBlockMenu(w, grip); });

      if (b.type === 'divider') {
        var hr = el('hr', 'nt-hr'); hr.tabIndex = 0;
        hr.addEventListener('keydown', function (e) {
          if (blockKey(e, w)) return;
          if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); var p = prevBlock(w) || nextBlock(w); removeBlock(w); if (p) focusBlock(p, 'end'); changed(); }
          else if (e.key === 'Enter') { e.preventDefault(); focusBlock(insertAfter(w, { type: 'p', text: '' }), 'start'); }
          else if (e.key === 'ArrowUp') { var p2 = prevBlock(w); if (p2) { e.preventDefault(); focusBlock(p2, 'end'); } }
          else if (e.key === 'ArrowDown') { var n2 = nextBlock(w); if (n2) { e.preventDefault(); focusBlock(n2, 'start'); } }
        });
        hr.addEventListener('focus', function () { w.classList.add('sel'); });
        hr.addEventListener('blur', function () { w.classList.remove('sel'); });
        w.appendChild(hr);
        return w;
      }
      if (b.type === 'code') {
        var cw = el('div', 'nt-code-wrap');
        var lang = normLang(b.lang);
        w.dataset.lang = lang;
        if (b.wrap) w.classList.add('wrap');
        var head = el('div', 'nt-code-head');
        var langBtn = el('button', 'ds-ib nt-langbtn', ic('code') + '<span>' + esc(langName(lang)) + '</span>'); langBtn.type = 'button'; langBtn.title = 'Code language'; langBtn.setAttribute('aria-label', 'Code language');
        var copyBtn = ib('copy', 'Copy code');
        // Code scrolls sideways by default; this wraps long lines for this block.
        var wrapBtn = ib('corner-down-left', 'Wrap long lines', 'nt-wrapbtn');
        function wrapTitle() { var on = w.classList.contains('wrap'); wrapBtn.title = on ? 'Wrapping long lines (click to scroll instead)' : 'Wrap long lines'; wrapBtn.setAttribute('aria-pressed', on ? 'true' : 'false'); }
        wrapTitle();
        wrapBtn.addEventListener('mousedown', function (e) { e.preventDefault(); });
        wrapBtn.addEventListener('click', function () { setWrap(w, !w.classList.contains('wrap')); wrapTitle(); });
        head.appendChild(langBtn); head.appendChild(wrapBtn); head.appendChild(copyBtn);
        cw.appendChild(head);
        langBtn.addEventListener('mousedown', function (e) { e.preventDefault(); });
        langBtn.addEventListener('click', function () { openLangMenu(w, langBtn); });
        copyBtn.addEventListener('mousedown', function (e) { e.preventDefault(); });
        copyBtn.addEventListener('click', function () {
          var txt = readBlock(w).text || '';
          copyOut(txt, 'Code copied');
        });
        if (window.CM && window.CM.notesSetup) {
          var hostEl = el('div', 'nt-cm');
          cw.appendChild(hostEl);
          w.appendChild(cw);
          mountCode(w, hostEl, b.text || '', lang);
          return w;
        }
        // Without the editor bundle: plain, unhighlighted, still editable.
        var pre = el('pre', 'nt-code'); pre.contentEditable = 'true'; pre.spellcheck = false;
        pre.textContent = b.text || '';
        cw.appendChild(pre);
        w.appendChild(cw);
        pre.addEventListener('keydown', function (e) { codeKey(e, w, pre); });
        pre.addEventListener('paste', function (e) { e.preventDefault(); var t = (e.clipboardData || window.clipboardData).getData('text/plain'); document.execCommand('insertText', false, t); });
        pre.addEventListener('input', changed);
        return w;
      }
      if (b.type === 'table') {
        var tw = el('div', 'nt-table-wrap');
        var tbl = el('table', 'nt-table' + (b.header ? ' head' : ''));
        (b.rows && b.rows.length ? b.rows : [['', ''], ['', '']]).forEach(function (r) {
          var tr = el('tr');
          r.forEach(function (c) { tr.appendChild(cellEl(c)); });
          tbl.appendChild(tr);
        });
        tw.appendChild(tbl);
        var tb = el('div', 'nt-tbar');
        [['Row', 'plus', function () { addRow(tbl); }], ['Column', 'plus', function () { addCol(tbl); }], ['Row', 'minus', function () { delRow(tbl); }], ['Column', 'minus', function () { delCol(tbl); }], ['Header row', '', function () { tbl.classList.toggle('head'); changed(); }]]
          .forEach(function (x) {
            var bt = sbtn(x[0], x[1], 'ds-btn--ghost'); bt.title = (x[1] === 'plus' ? 'Add a ' : x[1] === 'minus' ? 'Remove a ' : 'Turn on or off the ') + x[0].toLowerCase();
            bt.addEventListener('mousedown', function (e) { e.preventDefault(); }); bt.addEventListener('click', x[2]); tb.appendChild(bt);
          });
        tw.appendChild(tb);
        w.appendChild(tw);
        return w;
      }
      if (b.type === 'todo') {
        var box = el('label', 'ds-check');
        var cb = el('input', 'ds-check__input nt-check'); cb.type = 'checkbox'; cb.checked = !!b.checked; cb.setAttribute('aria-label', 'Done');
        box.appendChild(cb); box.appendChild(el('span', 'ds-check__box', ic('check')));
        cb.addEventListener('change', function () { w.classList.toggle('done', cb.checked); changed(); });
        w.appendChild(box);
      } else if (b.type === 'bullet' || b.type === 'number') {
        w.appendChild(el('span', 'nt-mark'));
      }
      var t = el('div', 'nt-text');
      t.contentEditable = 'true';
      t.dataset.ph = PH[b.type] || '';
      t.innerHTML = sanitize(b.text || '');
      w.appendChild(t);
      wireText(t, w);
      return w;
    }

    // ─── code blocks (CodeMirror from /vendor/codemirror.js) ───
    var cmTheme = null;
    function mountCode(w, hostEl, text, lang) {
      var CM = window.CM;
      if (!cmTheme) cmTheme = CM.EditorView.theme({ '&': { color: 'var(--t1)' }, '.cm-cursor': { borderLeftColor: 'var(--t1)' }, '&.cm-focused > .cm-scroller > .cm-cursorLayer': { animation: 'none' } }, { dark: true });   // the caret stands still, as in Files
      var comp = new CM.Compartment(), wrapComp = new CM.Compartment();
      // Leaving the block by keyboard, as from any other block.
      var leave = CM.keymap.of([
        { key: 'Shift-Enter', run: function () { focusBlock(insertAfter(w, { type: 'p', text: '' }), 'start'); return true; } },
        { key: 'Mod-Enter', run: function () { focusBlock(insertAfter(w, { type: 'p', text: '' }), 'start'); return true; } },
        { key: 'ArrowUp', run: function (v) { var sel = v.state.selection.main; if (!sel.empty || v.state.doc.lineAt(sel.head).number !== 1) return false; var p = prevBlock(w); if (!p) return false; focusBlock(p, 'end'); return true; } },
        { key: 'ArrowDown', run: function (v) { var sel = v.state.selection.main; if (!sel.empty || v.state.doc.lineAt(sel.head).number !== v.state.doc.lines) return false; var n = nextBlock(w); focusBlock(n || insertAfter(w, { type: 'p', text: '' }), 'start'); return true; } },
        { key: 'Backspace', run: function (v) { if (v.state.doc.length) return false; focusBlock(convert(w, 'p'), 'start'); return true; } },
        // The keys every block takes (before CodeMirror's own line moves).
        { key: 'Alt-ArrowUp', run: function () { blockAct(w, 'up'); return true; } },
        { key: 'Alt-ArrowDown', run: function () { blockAct(w, 'down'); return true; } },
        { key: 'Mod-d', run: function () { blockAct(w, 'dup'); return true; } },
        { key: 'Shift-Mod-k', run: function () { blockAct(w, 'del'); return true; } },
      ]);
      var view = new CM.EditorView({
        parent: hostEl,
        doc: text,
        extensions: [CM.Prec.highest(leave)].concat(CM.notesSetup, [comp.of(CM.langExtension(lang)), wrapComp.of(w.classList.contains('wrap') && CM.lineWrapping ? CM.lineWrapping : []), cmTheme, window.CrundiDS && CM.HighlightStyle ? CM.Prec.highest(window.CrundiDS.codeLook(CM)) : [], CM.placeholder('Code'),
          CM.EditorView.updateListener.of(function (u) { if (u.docChanged) changed(); })]),
      });
      w._cm = { view: view, comp: comp, wrapComp: wrapComp };
    }
    function destroyCode(w) { if (w && w._cm) { try { w._cm.view.destroy(); } catch (e) {} w._cm = null; } }
    function destroyCodeIn(scope) { Array.prototype.forEach.call(scope.querySelectorAll('.nt-block.t-code'), destroyCode); }
    function setLang(w, id) {
      w.dataset.lang = id;
      var lbl = w.querySelector('.nt-langbtn span'); if (lbl) lbl.textContent = langName(id);
      if (w._cm) w._cm.view.dispatch({ effects: w._cm.comp.reconfigure(window.CM.langExtension(id)) });
      changed();
    }
    function setWrap(w, on) {
      w.classList.toggle('wrap', on);
      var btn = w.querySelector('.nt-wrapbtn'); if (btn) btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (w._cm && window.CM.lineWrapping) w._cm.view.dispatch({ effects: w._cm.wrapComp.reconfigure(on ? window.CM.lineWrapping : []) });
      changed();
    }
    function openLangMenu(w, anchor) {
      closeFloating();
      var langs = (window.CM && window.CM.langs) || [{ id: 'plain', name: 'Plain text' }];
      var menu = el('div', 'ds ds-menu nt-menu'); menu.setAttribute('role', 'listbox'); menu.setAttribute('aria-label', 'Code language');
      var qBox = el('label', 'ds-field ds-field--28', ic('search'));
      var q = el('input', 'ds-field__input'); q.placeholder = 'Search languages'; q.setAttribute('aria-label', 'Search languages');
      qBox.appendChild(q); menu.appendChild(qBox);
      var listBox = el('div', '');
      menu.appendChild(listBox);
      var act = Math.max(0, langs.map(function (l) { return l.id; }).indexOf(w.dataset.lang || 'plain')), shown = [];
      function draw() {
        var t = q.value.trim().toLowerCase();
        shown = langs.filter(function (l) { return !t || l.name.toLowerCase().indexOf(t) >= 0 || l.id.indexOf(t) === 0; });
        if (act >= shown.length) act = Math.max(0, shown.length - 1);
        listBox.innerHTML = '';
        if (!shown.length) { listBox.appendChild(el('div', 'nt-menu__none', 'Nothing matches \u201c' + esc(q.value.trim()) + '\u201d')); return; }
        shown.forEach(function (l, i) {
          var b = el('button', 'ds-mi' + (i === act ? ' is-hover' : ''), ic('check', 'ds-mi__tick') + '<span class="ds-mi__body"><span class="ds-mi__title">' + esc(l.name) + '</span></span>'); b.type = 'button';
          b.setAttribute('role', 'option'); b.setAttribute('aria-checked', l.id === w.dataset.lang ? 'true' : 'false');
          b.addEventListener('mousedown', function (e) { e.preventDefault(); });
          b.addEventListener('click', function () { closeFloating(); setLang(w, l.id); focusBlock(w, 'end'); });
          listBox.appendChild(b);
        });
        var a = listBox.querySelector('.is-hover'); if (a && a.scrollIntoView) a.scrollIntoView({ block: 'nearest' });
      }
      q.addEventListener('input', function () { act = 0; draw(); });
      q.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowDown') { e.preventDefault(); act = Math.min(shown.length - 1, act + 1); draw(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); act = Math.max(0, act - 1); draw(); }
        else if (e.key === 'Enter') { e.preventDefault(); if (shown[act]) { var id = shown[act].id; closeFloating(); setLang(w, id); focusBlock(w, 'end'); } }
        else if (e.key === 'Escape') { e.preventDefault(); closeFloating(); focusBlock(w, 'end'); }
      });
      draw();
      document.body.appendChild(menu);
      var r = anchor.getBoundingClientRect();
      var top = r.bottom + 4; if (top + 330 > window.innerHeight) top = Math.max(8, r.top - 330);
      menu.style.top = top + 'px'; menu.style.left = Math.max(8, Math.min(r.right - 220, window.innerWidth - 240)) + 'px';
      anchor.classList.add('is-open');
      floating = { kind: 'lang', node: menu, close: function () { menu.remove(); anchor.classList.remove('is-open'); } };
      q.focus();
    }

    function cellEl(html) {
      var td = el('td'); td.contentEditable = 'true'; td.innerHTML = sanitize(html || '');
      td.addEventListener('input', changed);
      td.addEventListener('paste', function (e) { pasteInto(e, td, null); });
      td.addEventListener('keydown', function (e) { cellKey(e, td); });
      td.addEventListener('mouseup', function () { setTimeout(function () { maybeFormatBar(td); }, 0); });
      td.addEventListener('keyup', function (e) { if (e.shiftKey) maybeFormatBar(td); });
      return td;
    }
    function addRow(tbl, after) {
      var cols = tbl.rows[0] ? tbl.rows[0].cells.length : 2;
      var tr = el('tr'); for (var i = 0; i < cols; i++) tr.appendChild(cellEl(''));
      if (after && after.nextSibling) tbl.insertBefore(tr, after.nextSibling); else tbl.appendChild(tr);
      changed(); placeCaret(tr.cells[0], 'start'); return tr;
    }
    function addCol(tbl) {
      if (tbl.rows[0] && tbl.rows[0].cells.length >= 20) { toast('A table can have up to 20 columns here', 'error'); return; }
      Array.prototype.forEach.call(tbl.rows, function (tr) { tr.appendChild(cellEl('')); });
      changed();
    }
    function delRow(tbl) {
      if (tbl.rows.length <= 1) return;
      var cur = document.activeElement && document.activeElement.closest('tr');
      (cur && tbl.contains(cur) ? cur : tbl.rows[tbl.rows.length - 1]).remove(); changed();
    }
    function delCol(tbl) {
      if (!tbl.rows[0] || tbl.rows[0].cells.length <= 1) return;
      var cur = document.activeElement && document.activeElement.closest('td');
      var idx = cur && tbl.contains(cur) ? cur.cellIndex : tbl.rows[0].cells.length - 1;
      Array.prototype.forEach.call(tbl.rows, function (tr) { if (tr.cells[idx]) tr.cells[idx].remove(); }); changed();
    }
    function cellKey(e, td) {
      var tbl = td.closest('table');
      if (blockKey(e, td.closest('.nt-block'))) return;
      if (e.key === 'Tab') {
        e.preventDefault();
        var cells = Array.prototype.slice.call(tbl.querySelectorAll('td'));
        var i = cells.indexOf(td) + (e.shiftKey ? -1 : 1);
        if (i >= cells.length) { addRow(tbl); return; }
        if (i >= 0) placeCaret(cells[i], 'end');
      } else if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        var tr = td.parentNode, below = tr.nextSibling;
        if (below && below.cells[td.cellIndex]) placeCaret(below.cells[td.cellIndex], 'end');
        else { var w = td.closest('.nt-block'); focusBlock(insertAfter(w, { type: 'p', text: '' }), 'start'); }
      } else if ((e.ctrlKey || e.metaKey) && fmtKey(e)) { /* handled */ }
    }

    function renumber() {
      var arr = blocksArr();
      var nums = listNumbers(arr.map(function (w) { return { type: w.dataset.type, level: levelOf(w) }; }));
      arr.forEach(function (w, i) {
        if (w.dataset.type === 'number') { var m = w.querySelector('.nt-mark'); if (m) m.textContent = nums[i]; }
      });
      refold(arr);
    }
    // ─── nesting (paragraphs and list items; kept as "level" when above 0, "folded" when set) ───
    function levelOf(w) { return NESTY[w.dataset.type] ? clampLevel(w.dataset.level) : 0; }
    function setLevel(w, l) { l = clampLevel(l); if (l > 0) w.dataset.level = String(l); else delete w.dataset.level; }
    function shapes(arr) { return arr.map(function (w) { return { type: w.dataset.type, level: levelOf(w), folded: w.classList.contains('folded') }; }); }
    /** Put the rules' levels and folds back on the blocks. */
    function applyShapes(arr, sh) { arr.forEach(function (w, i) { if (NESTY[w.dataset.type]) setLevel(w, sh[i].level); setFolded(w, sh[i].folded); }); }
    function setFolded(w, on) {
      w.classList.toggle('folded', !!on);
      var f = w.querySelector(':scope > .nt-fold'); if (f) { f.title = on ? 'Unfold' : 'Fold'; f.setAttribute('aria-label', f.title); f.setAttribute('aria-expanded', on ? 'false' : 'true'); }
    }
    /** Which blocks have children (their fold shows), which are folded away. */
    function refold(arr) {
      arr = arr || blocksArr();
      var sh = shapes(arr), hid = hiddenOf(sh);
      arr.forEach(function (w, i) { w.classList.toggle('kids', hasKids(sh, i)); w.classList.toggle('nt-hid', hid[i]); });
    }
    /** The block and its children. */
    function unitOf(w) { var arr = blocksArr(), i = arr.indexOf(w); return i < 0 ? [w] : arr.slice(i, subEnd(shapes(arr), i)); }
    /** Tab / Shift+Tab: it and its children one level deeper (at most one below the block shown above it) or one level out. */
    function nest(w, out) {
      var arr = blocksArr(), sh = shapes(arr);
      if (nestAt(sh, arr.indexOf(w), out)) { applyShapes(arr, sh); renumber(); changed(); }
    }
    /** Fold or open a block's children (the fold beside it). */
    function toggleFold(w) {
      var on = !w.classList.contains('folded');
      setFolded(w, on);
      renumber();
      // A caret or a selection in what folds away goes.
      if (on && selectedBlocks().some(function (b) { return b.classList.contains('nt-hid'); })) clearBlockSel();
      var a = document.activeElement; if (on && a && list.contains(a) && a.closest('.nt-hid')) focusBlock(w, 'end');
      changed();
    }
    /** A new block below this one: the first child of a parent, after a folded block's children, else right after it, level with it. */
    function insertBelow(w, b) {
      var arr = blocksArr(), sh = shapes(arr), i = arr.indexOf(w);
      if (i < 0) return insertAfter(w, b);
      var sp = belowSpot(sh, i);
      b.level = NESTY[b.type] ? sp.level : 0;
      return insertAfter(sp.at > 0 ? arr[sp.at - 1] : null, b);
    }

    // ─── keys every block takes, whatever its kind ───
    // Alt+Up / Alt+Down moves it, Ctrl+D duplicates it (the caret into the
    // copy, at the same place), Ctrl+Shift+K deletes it.
    function blockKeyName(e) {
      var mod = e.ctrlKey || e.metaKey, k = (e.key || '').toLowerCase();
      if (e.altKey && !mod && !e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) return e.key === 'ArrowUp' ? 'up' : 'down';
      if (mod && !e.altKey && !e.shiftKey && k === 'd') return 'dup';
      if (mod && !e.altKey && e.shiftKey && k === 'k') return 'del';
      return '';
    }
    function blockKey(e, w) {
      var name = blockKeyName(e);
      if (!name) return false;
      e.preventDefault(); e.stopPropagation();
      blockAct(w, name);
      return true;
    }
    /** Where the caret is in a block, to put it back after a move or into a copy. */
    function caretSpot(w) {
      if (w._cm) return { cm: w._cm.view.state.selection.main.head };
      var a = document.activeElement;
      if (!a || !w.contains(a)) return null;
      return { cell: Array.prototype.indexOf.call(w.querySelectorAll('td'), a), off: a.tagName === 'HR' ? -1 : caretOffset(a) };
    }
    function restoreCaret(w, spot) {
      if (!spot) { focusBlock(w, 'end'); return; }
      if (w._cm) { var v = w._cm.view; v.focus(); v.dispatch({ selection: { anchor: Math.min(spot.cm || 0, v.state.doc.length) } }); return; }
      var t = spot.cell >= 0 ? w.querySelectorAll('td')[spot.cell] : editable(w);
      if (!t) return;
      if (t.tagName === 'HR') t.focus(); else placeCaret(t, spot.off);
    }
    function blockAct(w, name) {
      closeFloating();
      // A block's children go with it.
      if (name === 'del') { var un = unitOf(w), p = prevBlock(w) || un[un.length - 1].nextElementSibling; un.forEach(function (b) { destroyCode(b); b.remove(); }); removeBlock(null); changed(); if (p) focusBlock(p, 'end'); return; }
      var spot = caretSpot(w);
      if (name === 'dup') { var c = dupBlocks(unitOf(w)); if (c.length) restoreCaret(c[0], spot); return; }
      if (moveBlocks([w], name === 'up') && (!document.activeElement || !w.contains(document.activeElement))) restoreCaret(w, spot);
    }
    /** A run of blocks one place up or down, their children with them (moveSpot). */
    function moveBlocks(run, up) {
      var arr = blocksArr(), sh = shapes(arr);
      var sp = moveSpot(sh, arr.indexOf(run[0]), arr.indexOf(run[run.length - 1]), up);
      if (!sp) return false;
      var moving = arr.slice(sp.from, sp.from + sp.len), rest = arr.slice(0, sp.from).concat(arr.slice(sp.from + sp.len));
      var anchor = rest[sp.to] || null;
      moving.forEach(function (b) { list.insertBefore(b, anchor); });
      settleRun(moving);
      renumber(); changed();
      return true;
    }
    /** Blocks just put somewhere: no deeper than the block shown above them allows (settle). */
    function settleRun(moving) {
      var arr = blocksArr(), sh = shapes(arr), at = arr.indexOf(moving[0]);
      if (at < 0) return;
      settle(sh, at, moving.length);
      applyShapes(arr, sh);
    }
    /** Copies of a run of blocks, after it; the copies. */
    function dupBlocks(run) {
      var at = run[run.length - 1], out = [];
      run.forEach(function (b) { var d = readBlock(b); d.id = genId(); at = insertAfter(at, d); out.push(at); });
      return out;
    }

    function render(blocks) {
      destroyCodeIn(list);
      list.innerHTML = '';
      (blocks && blocks.length ? blocks : [{ id: genId(), type: 'p', text: '' }]).forEach(function (b) { list.appendChild(blockEl(b)); });
      renumber();
    }

    // ─── block navigation and edits ───
    // The blocks shown around it (a folded block's children are skipped).
    function prevBlock(w) { var p = w.previousElementSibling; while (p && p.classList.contains('nt-hid')) p = p.previousElementSibling; return p; }
    function nextBlock(w) { var n = w.nextElementSibling; while (n && n.classList.contains('nt-hid')) n = n.nextElementSibling; return n; }
    function editable(w) { return w && (w.querySelector('.nt-text') || w.querySelector('.nt-code') || w.querySelector('td') || w.querySelector('.nt-hr')); }
    function focusBlock(w, where) {
      if (!w) return;
      if (w._cm) {
        var v = w._cm.view;
        v.focus();
        v.dispatch({ selection: { anchor: where === 'start' ? 0 : v.state.doc.length } });
        return;
      }
      var e = editable(w); if (!e) return;
      if (e.tagName === 'HR') { e.focus(); return; }
      if (e.tagName === 'TD' && where === 'end') { var cells = w.querySelectorAll('td'); e = cells[cells.length - 1]; }
      placeCaret(e, where);
    }
    function insertAfter(w, b) {
      b.id = b.id || genId();
      var nb = blockEl(b);
      if (w && w.nextSibling) list.insertBefore(nb, w.nextSibling); else list.appendChild(nb);
      renumber(); changed();
      return nb;
    }
    function removeBlock(w) { if (w) { destroyCode(w); w.remove(); } if (!list.children.length) list.appendChild(blockEl({ id: genId(), type: 'p', text: '' })); renumber(); }
    /** Change a block's type, keeping its text where both kinds have text. */
    function convert(w, type, extra) {
      var b = readBlock(w);
      var nb = { id: b.id, type: type };
      if (type === 'code') { nb.text = b.type === 'code' ? b.text : plainOf(b.text || ''); nb.lang = b.lang || ''; if (b.wrap) nb.wrap = true; }
      else if (type === 'table') nb.rows = [['', '', ''], ['', '', ''], ['', '', '']];
      else if (type !== 'divider') nb.text = b.type === 'code' ? esc(b.text || '').replace(/\n/g, '<br>') : (b.text || '');
      // A paragraph or list item turned into another stays at its depth.
      if (NESTY[type] && b.level) nb.level = b.level;
      if (NESTY[type] && b.folded) nb.folded = true;
      if (extra) for (var k in extra) nb[k] = extra[k];
      var fresh = blockEl(nb);
      destroyCode(w);
      list.replaceChild(fresh, w);
      renumber(); changed();
      return fresh;
    }
    function plainOf(html) { var d = el('div'); d.innerHTML = String(html || '').replace(/<br\s*\/?>/gi, '\n'); return d.textContent || ''; }

    function readBlock(w) {
      var type = w.dataset.type, b = { id: w.dataset.id, type: type };
      if (type === 'divider') return b;
      if (type === 'code') {
        b.text = w._cm ? w._cm.view.state.doc.toString() : ((w.querySelector('.nt-code') || {}).textContent || '');
        b.lang = w.dataset.lang && w.dataset.lang !== 'plain' ? w.dataset.lang : '';
        if (w.classList.contains('wrap')) b.wrap = true;
        return b;
      }
      if (type === 'table') {
        var tbl = w.querySelector('table');
        b.rows = Array.prototype.map.call(tbl.rows, function (tr) { return Array.prototype.map.call(tr.cells, function (td) { return sanitize(td.innerHTML); }); });
        b.header = tbl.classList.contains('head');
        return b;
      }
      b.text = sanitize((w.querySelector('.nt-text') || {}).innerHTML || '');
      if (type === 'todo') b.checked = !!(w.querySelector('.nt-check') || {}).checked;
      if (levelOf(w) > 0) b.level = levelOf(w);
      if (NESTY[type] && w.classList.contains('folded')) b.folded = true;
      return b;
    }
    function serialize() { return Array.prototype.map.call(list.children, readBlock); }

    // ─── text block keys ───
    function wireText(t, w) {
      t.addEventListener('input', function () { if (floating && floating.kind === 'fmt') closeFloating(); shortcuts(t, w); slashFollow(t, w); changed(); });
      // The format bar belongs to a selection: leaving the block ends it.
      t.addEventListener('blur', function () { setTimeout(function () { if (floating && floating.kind === 'fmt' && !(floating.node.contains(document.activeElement))) closeFloating(); }, 0); });
      t.addEventListener('keydown', function (e) { textKey(e, t, w); });
      t.addEventListener('paste', function (e) { pasteInto(e, t, w); });
      t.addEventListener('mouseup', function () { setTimeout(function () { maybeFormatBar(t); }, 0); });
      t.addEventListener('keyup', function (e) { if (e.shiftKey || e.key === 'Shift') maybeFormatBar(t); });
      t.addEventListener('click', function (e) {
        var a = e.target.closest && e.target.closest('a[href]');
        if (a && (e.ctrlKey || e.metaKey)) { e.preventDefault(); window.open(a.getAttribute('href'), '_blank', 'noopener'); }
      });
    }

    function textKey(e, t, w) {
      if (floating && floating.kind === 'slash' && floating.key(e)) return;
      var type = w.dataset.type;
      // Ctrl+A stays within the block (the browser's own); say how to take the page.
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'a') { hintSelectAll(); return; }
      if (e.shiftKey && e.key === 'ArrowUp' && onFirstLine(t) && prevBlock(w) && window.getSelection().isCollapsed) { e.preventDefault(); setBlockSel(w, prevBlock(w)); return; }
      if (e.shiftKey && e.key === 'ArrowDown' && onLastLine(t) && nextBlock(w) && window.getSelection().isCollapsed) { e.preventDefault(); setBlockSel(w, nextBlock(w)); return; }
      if (blockKey(e, w)) return;
      if ((e.ctrlKey || e.metaKey) && fmtKey(e)) return;
      if (e.key === 'Tab' && NESTY[type] && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); closeFloating(); nest(w, e.shiftKey); return; }
      if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); document.execCommand('insertLineBreak'); return; }
      if (e.key === 'Enter') {
        e.preventDefault();
        // An empty nested block steps out one level (its children with it).
        if (NESTY[type] && levelOf(w) > 0 && !t.textContent.trim()) { nest(w, true); return; }
        // An empty list item ends the list.
        if (LISTY[type] && !t.textContent.trim()) { convert(w, 'p'); focusBlock(list.querySelector('[data-id="' + w.dataset.id + '"]'), 'start'); return; }
        var parts = splitAtCaret(t);
        t.innerHTML = parts[0];
        var nextType = LISTY[type] ? type : 'p';
        // A list goes on at the same level; under a parent, first among its
        // children; after a folded block, past its children.
        var nb = insertBelow(w, { type: nextType, text: parts[1], checked: false });
        focusBlock(nb, 'start');
        return;
      }
      if (e.key === 'Backspace' && atStart(t)) {
        // At the start of a nested paragraph: one level out first.
        if (type === 'p' && levelOf(w) > 0) { e.preventDefault(); nest(w, true); return; }
        if (type !== 'p') { e.preventDefault(); var c = convert(w, 'p'); focusBlock(c, 'start'); return; }
        var p = prevBlock(w);
        if (!p) return;
        e.preventDefault();
        if (p.dataset.type === 'divider') { removeBlock(p); changed(); return; }
        var pt = p.querySelector('.nt-text');
        if (pt) {
          var len = (pt.textContent || '').length;
          pt.innerHTML = sanitize(pt.innerHTML + t.innerHTML);
          removeBlock(w); placeCaret(pt, len); changed();
        } else if (!t.textContent) { removeBlock(w); focusBlock(p, 'end'); changed(); }
        else focusBlock(p, 'end');
        return;
      }
      if (e.key === 'Delete' && atEnd(t)) {
        var n = nextBlock(w), nt = n && n.querySelector('.nt-text');
        if (nt) { e.preventDefault(); var l2 = (t.textContent || '').length; t.innerHTML = sanitize(t.innerHTML + nt.innerHTML); removeBlock(n); placeCaret(t, l2); changed(); }
        return;
      }
      if (e.key === 'ArrowUp' && onFirstLine(t)) { var pb = prevBlock(w); if (pb) { e.preventDefault(); focusBlock(pb, 'end'); } return; }
      if (e.key === 'ArrowDown' && onLastLine(t)) { var nb2 = nextBlock(w); if (nb2) { e.preventDefault(); focusBlock(nb2, 'start'); } return; }
      if (e.key === 'Escape') { closeFloating(); }
    }

    function codeKey(e, w, pre) {
      if (blockKey(e, w)) return;
      if (e.key === 'Tab') { e.preventDefault(); document.execCommand('insertText', false, '  '); return; }
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); document.execCommand('insertText', false, '\n'); return; }
      // Leaving a code block: Shift+Enter at the end, or arrows past its edges.
      if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); focusBlock(insertAfter(w, { type: 'p', text: '' }), 'start'); return; }
      if (e.key === 'Backspace' && !pre.textContent) { e.preventDefault(); var c = convert(w, 'p'); focusBlock(c, 'start'); return; }
      if (e.key === 'ArrowUp' && onFirstLine(pre)) { var p = prevBlock(w); if (p) { e.preventDefault(); focusBlock(p, 'end'); } }
      if (e.key === 'ArrowDown' && onLastLine(pre)) { var n = nextBlock(w); if (n) { e.preventDefault(); focusBlock(n, 'start'); } else if (atEnd(pre)) { e.preventDefault(); focusBlock(insertAfter(w, { type: 'p', text: '' }), 'start'); } }
    }

    /** Markdown-style shortcuts typed at the start of a block. */
    function shortcuts(t, w) {
      var txt = (t.textContent || '').replace(/ /g, ' ');
      var rules = [[/^# $/, 'h1'], [/^## $/, 'h2'], [/^### $/, 'h3'], [/^[-*] $/, 'bullet'], [/^1[.)] $/, 'number'], [/^\[ ?\] $/, 'todo'], [/^\[x\] $/i, 'todo-x'], [/^> $/, 'quote']];
      for (var i = 0; i < rules.length; i++) {
        if (rules[i][0].test(txt) && t.innerHTML.replace(/&nbsp;/g, ' ').replace(/<br>$/, '') === txt.replace(/&/g, '&amp;')) {
          var type = rules[i][1] === 'todo-x' ? 'todo' : rules[i][1];
          t.innerHTML = '';
          var c = convert(w, type, rules[i][1] === 'todo-x' ? { checked: true } : null);
          focusBlock(c, 'start');
          return;
        }
      }
      if (txt === '---' && w.dataset.type === 'p') {
        var d = convert(w, 'divider');
        focusBlock(insertAfter(d, { type: 'p', text: '' }), 'start');
        return;
      }
      if (/^```([a-zA-Z0-9+#._-]*) $/.test(txt) && w.dataset.type === 'p') {
        var lang = normLang(txt.slice(3).trim());
        var cb = convert(w, 'code', { text: '', lang: lang });
        focusBlock(cb, 'start');
      }
    }

    /** Inline formatting shortcuts; true when handled. */
    function fmtKey(e) {
      var k = e.key.toLowerCase();
      if (k === 'b') { e.preventDefault(); document.execCommand('bold'); changed(); return true; }
      if (k === 'i') { e.preventDefault(); document.execCommand('italic'); changed(); return true; }
      if (k === 'u') { e.preventDefault(); document.execCommand('underline'); changed(); return true; }
      if (k === 'e') { e.preventDefault(); toggleCode(); return true; }
      if (k === 'k') { e.preventDefault(); var t = document.activeElement; showFormatBar(t, true); return true; }
      if (k === 's' && e.shiftKey) { e.preventDefault(); document.execCommand('strikeThrough'); changed(); return true; }
      return false;
    }
    function toggleCode() {
      var sel = window.getSelection(); if (!sel.rangeCount || sel.isCollapsed) return;
      var r = sel.getRangeAt(0);
      var inCode = r.commonAncestorContainer.nodeType === 1 ? r.commonAncestorContainer.closest('code') : r.commonAncestorContainer.parentNode.closest('code');
      if (inCode) { var f = document.createDocumentFragment(); while (inCode.firstChild) f.appendChild(inCode.firstChild); inCode.parentNode.replaceChild(f, inCode); }
      else { var c = document.createElement('code'); c.textContent = r.toString(); r.deleteContents(); r.insertNode(c); sel.removeAllRanges(); var nr = document.createRange(); nr.selectNodeContents(c); sel.addRange(nr); }
      changed();
    }

    /** Paste as plain text, URLs as links; several lines become several blocks. */
    function pasteInto(e, t, w) {
      if (floating && floating.kind === 'fmt') closeFloating();
      var text = (e.clipboardData || window.clipboardData).getData('text/plain');
      if (text == null) return;
      e.preventDefault();
      var sel = window.getSelection();
      // A URL pasted over selected text links that text.
      if (isUrl(text) && sel.rangeCount && !sel.isCollapsed) {
        document.execCommand('createLink', false, text.trim());
        tidyLinks(t); changed(); return;
      }
      var lines = text.replace(/\r\n?/g, '\n').split('\n');
      if (!w || lines.length === 1) {
        document.execCommand('insertHTML', false, linkifyText(text));
        tidyLinks(t); changed(); return;
      }
      // First line joins the current block; the rest become paragraphs after it.
      document.execCommand('insertHTML', false, linkifyText(lines[0]));
      var parts = splitAtCaret(t);
      t.innerHTML = parts[0];
      var last = w;
      for (var i = 1; i < lines.length; i++) {
        last = insertAfter(last, { type: 'p', text: linkifyText(lines[i]) + (i === lines.length - 1 ? parts[1] : '') });
      }
      focusBlock(last, 'end'); changed();
    }
    /** Links made by execCommand carry no target; give them the safe set. */
    function tidyLinks(scope) {
      Array.prototype.forEach.call(scope.querySelectorAll('a[href]'), function (a) {
        var h = a.getAttribute('href') || '';
        if (!/^(https?:\/\/|mailto:)/i.test(h)) { a.removeAttribute('href'); return; }
        a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener noreferrer');
        a.setAttribute('title', h + ' (Ctrl+click to open)');
      });
    }

    // ─── floating format bar ───
    var FMT = [['bold', 'Bold', MOD + '+B', 'bold'], ['italic', 'Italic', MOD + '+I', 'italic'], ['underline', 'Underline', MOD + '+U', 'underline'],
      ['strikethrough', 'Strikethrough', MOD + '+Shift+S', 'strikeThrough'], ['code', 'Code', MOD + '+E', 'code']];
    function fmtRun(cmd) { if (cmd === 'code') toggleCode(); else { document.execCommand(cmd); changed(); } }
    function maybeFormatBar(t) {
      var sel = window.getSelection();
      if (!sel.rangeCount || sel.isCollapsed || !t.contains(sel.anchorNode)) { if (floating && floating.kind === 'fmt') closeFloating(); return; }
      showFormatBar(t, false);
    }
    function showFormatBar(t, linkMode) {
      var sel = window.getSelection();
      if (!sel.rangeCount) return;
      var range = sel.getRangeAt(0).cloneRange();
      var rect = range.getBoundingClientRect();
      if (!rect.width && !linkMode) return;
      closeFloating();
      var bar = el('div', 'nt-fmt');
      // Left: a handle that drags the selected text (as Markdown) onto a
      // chat, a terminal or another place in a note. Taken from this range,
      // so it still works if the bar closes mid-drag.
      var gWrap = el('span', '');
      var g = el('span', 'ds-ib nt-grip', ic('grip')); g.title = 'Drag the selected text onto a chat or terminal'; g.setAttribute('aria-label', g.title);
      gWrap.appendChild(g); bar.appendChild(gWrap);
      g.addEventListener('mousedown', function (e) { e.preventDefault(); });
      if (opts.dragBlock) opts.dragBlock(gWrap, g, function () { return rangeMarkdown(range); }, null);
      FMT.forEach(function (x) {
        var b = ib(x[0], x[1] + ' (' + x[2] + ')');
        b.addEventListener('mousedown', function (e) { e.preventDefault(); });
        b.addEventListener('click', function () { fmtRun(x[3]); position(); });
        bar.appendChild(b);
      });
      var lb = ib('link', 'Link (' + MOD + '+K)');
      lb.addEventListener('mousedown', function (e) { e.preventDefault(); });
      lb.addEventListener('click', function () { linkInput(); });
      bar.appendChild(lb);
      bar.appendChild(el('span', 'nt-fmt__sep'));
      var cb = sbtn('Copy', '', 'ds-btn--ghost'); cb.title = 'Copy as Markdown';
      var ab = sbtn('Select all', '', 'ds-btn--ghost'); ab.title = 'Select every block (' + MOD + '+Shift+A)';
      [cb, ab].forEach(function (b) { b.addEventListener('mousedown', function (e) { e.preventDefault(); }); bar.appendChild(b); });
      cb.addEventListener('click', function () { copyText(rangeMarkdown(range)); });
      ab.addEventListener('click', function () { selectAllBlocks(); });
      document.body.appendChild(bar);
      function position() {
        var r = range.getBoundingClientRect();
        var top = r.top - bar.offsetHeight - 8; if (top < 8) top = r.bottom + 8;
        bar.style.top = top + 'px';
        bar.style.left = Math.max(8, Math.min(r.left + r.width / 2 - bar.offsetWidth / 2, window.innerWidth - bar.offsetWidth - 8)) + 'px';
      }
      function linkInput() {
        var existing = (function () { var n = range.commonAncestorContainer; n = n.nodeType === 1 ? n : n.parentNode; var a = n.closest && n.closest('a[href]'); return a ? a.getAttribute('href') : ''; })();
        bar.innerHTML = '';
        var box = el('label', 'ds-field ds-field--28', ic('link'));
        var inp = el('input', 'ds-field__input'); inp.placeholder = 'Paste or type a link, Enter to apply'; inp.value = existing; inp.setAttribute('aria-label', 'Link address');
        box.appendChild(inp);
        var rm = sbtn('Remove', '', 'ds-btn--ghost'); rm.title = 'Remove the link';
        bar.appendChild(box); if (existing) bar.appendChild(rm);
        position(); inp.focus();
        var apply = function (url) {
          var s = window.getSelection(); s.removeAllRanges(); s.addRange(range);
          if (url) {
            if (!/^(https?:\/\/|mailto:)/i.test(url)) url = 'https://' + url.replace(/^\/+/, '');
            document.execCommand('createLink', false, url);
          } else document.execCommand('unlink');
          tidyLinks(t.closest('.nt-block') || t); changed(); closeFloating();
        };
        inp.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') { e.preventDefault(); apply(inp.value.trim()); }
          else if (e.key === 'Escape') { e.preventDefault(); closeFloating(); var s = window.getSelection(); s.removeAllRanges(); s.addRange(range); }
        });
        rm.addEventListener('click', function () { apply(''); });
      }
      floating = { kind: 'fmt', node: bar, close: function () { bar.remove(); } };
      if (linkMode) linkInput(); else position();
    }

    // ─── slash menu ───
    function openSlash(w, fromButton) {
      var t = editable(w);
      if (!t) return;
      if (fromButton) placeCaret(t, 'end');
      closeFloating();
      var menu = el('div', 'ds ds-menu nt-menu'); menu.setAttribute('role', 'listbox'); menu.setAttribute('aria-label', 'Blocks');
      var items = [], act = 0, query = '';
      var startLen = fromButton ? -1 : Math.max(0, caretOffset(t) - 1);   // where the "/" is
      function draw() {
        menu.innerHTML = '<div class="ds-menu__title">' + (query ? 'Blocks matching \u201c' + esc(query) + '\u201d' : 'Turn this into, or add') + '</div>';
        items = TYPES.filter(function (x) { return !query || x.name.toLowerCase().indexOf(query.toLowerCase()) >= 0 || x.t.indexOf(query.toLowerCase()) === 0; });
        if (!items.length) { menu.appendChild(el('div', 'nt-menu__none', 'Nothing matches \u201c' + esc(query) + '\u201d')); return; }
        if (act >= items.length) act = items.length - 1;
        items.forEach(function (x, i) {
          var b = el('button', 'ds-mi' + (i === act ? ' is-hover' : ''), typeMark(x) + '<span class="ds-mi__body"><span class="ds-mi__title">' + esc(x.name) + '</span></span>' + (x.d ? '<span class="nt-menu__d">' + esc(x.d) + '</span>' : ''));
          b.type = 'button'; b.setAttribute('role', 'option');
          b.addEventListener('mousedown', function (e) { e.preventDefault(); });
          b.addEventListener('click', function () { choose(x.t); });
          menu.appendChild(b);
        });
      }
      function place() {
        var r = caretRectTop(t) || t.getBoundingClientRect();
        var top = r.bottom + 6; if (top + 330 > window.innerHeight) top = Math.max(8, r.top - 330);
        menu.style.top = top + 'px'; menu.style.left = Math.max(8, Math.min(r.left, window.innerWidth - 240)) + 'px';
      }
      function choose(type) {
        // Drop the "/query" that was typed, then convert (or add below if this block has text).
        if (startLen >= 0) {
          var full = t.textContent || '';
          var cut = '/' + query;
          if (full.slice(startLen, startLen + cut.length) === cut) {
            placeCaret(t, startLen);
            var s = window.getSelection(); var r = s.getRangeAt(0);
            for (var i = 0; i < cut.length; i++) s.modify('extend', 'forward', 'character');
            document.execCommand('delete');
          }
        }
        closeFloating();
        var hasText = !!(t.textContent || '').trim();
        var target = hasText && TEXTY[w.dataset.type] ? insertAfter(w, { type: 'p', text: '' }) : w;
        var nb = convert(target, type);
        if (type === 'divider') focusBlock(insertAfter(nb, { type: 'p', text: '' }), 'start');
        else focusBlock(nb, type === 'table' ? 'start' : 'end');
      }
      floating = {
        kind: 'slash', node: menu,
        close: function () { menu.remove(); },
        key: function (e) {
          if (e.key === 'ArrowDown') { e.preventDefault(); act = Math.min(items.length - 1, act + 1); draw(); return true; }
          if (e.key === 'ArrowUp') { e.preventDefault(); act = Math.max(0, act - 1); draw(); return true; }
          if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); if (items[act]) choose(items[act].t); return true; }
          if (e.key === 'Escape') { e.preventDefault(); closeFloating(); return true; }
          return false;
        },
        follow: function () {
          if (startLen < 0) return;
          var full = t.textContent || '';
          if (full.charAt(startLen) !== '/' || caretOffset(t) <= startLen) { closeFloating(); return; }
          query = full.slice(startLen + 1, caretOffset(t));
          if (/\s/.test(query) || query.length > 20) { closeFloating(); return; }
          draw(); place();
        },
      };
      draw();
      document.body.appendChild(menu);
      place();
    }
    function slashFollow(t, w) {
      if (floating && floating.kind === 'slash') { floating.follow(); return; }
      // "/" typed at the start of a block, or after a space, opens the menu.
      var off = caretOffset(t), txt = t.textContent || '';
      if (txt.charAt(off - 1) === '/' && (off === 1 || /\s/.test(txt.charAt(off - 2)))) openSlash(w, false);
    }

    // ─── block menu (the grip): the design system's menu, a sheet on the phone ───
    function openBlockMenu(w, anchor) {
      closeFloating();
      if (!window.CrundiDS || !window.CrundiDS.menuAt) return;
      var items = [];
      TYPES.forEach(function (x) {
        if (x.t === w.dataset.type) return;
        items.push({ icon: x.i || 'type', label: 'Turn into ' + x.name.charAt(0).toLowerCase() + x.name.slice(1), run: function () { var nb = convert(w, x.t); focusBlock(nb, 'end'); } });
      });
      items.push('-');
      items.push({ icon: 'arrow-up', label: 'Move up', kbd: 'Alt+\u2191', run: function () { blockAct(w, 'up'); } });
      items.push({ icon: 'arrow-down', label: 'Move down', kbd: 'Alt+\u2193', run: function () { blockAct(w, 'down'); } });
      if (NESTY[w.dataset.type]) {
        var arr = blocksArr(), canIn = nestAt(shapes(arr), arr.indexOf(w), false), canOut = levelOf(w) > 0;   // tried on a copy
        items.push({ icon: 'indent', label: 'Indent', kbd: 'Tab', off: !canIn, desc: canIn ? '' : 'Nothing above it to go under', run: function () { nest(w, false); focusBlock(w, 'end'); } });
        items.push({ icon: 'outdent', label: 'Outdent', kbd: 'Shift+Tab', off: !canOut, desc: canOut ? '' : 'It is not nested', run: function () { nest(w, true); focusBlock(w, 'end'); } });
      }
      items.push({ icon: 'copy', label: 'Duplicate', kbd: MOD + '+D', run: function () { blockAct(w, 'dup'); } });
      items.push({ icon: 'clipboard', label: 'Copy as Markdown', run: function () { copyOut(toMarkdown(unitOf(w).map(readBlock)), 'Copied as Markdown'); } });
      if (opts.sendBlock) {
        var cannot = opts.sendWhy ? opts.sendWhy() : '';
        items.push({ icon: 'send', label: 'Send to a chat', off: !!cannot, desc: cannot, run: function () { opts.sendBlock(toMarkdown(unitOf(w).map(readBlock)), anchor); } });
      }
      items.push('-');
      items.push({ icon: 'trash', label: 'Delete', danger: true, kbd: MOD + '+Shift+K', run: function () { blockAct(w, 'del'); } });
      w.classList.add('menu-open');
      var r = anchor.getBoundingClientRect();
      var m = window.CrundiDS.menuAt(r.left, r.bottom + 4, items, { trigger: anchor, title: 'Block' });
      if (!m) { w.classList.remove('menu-open'); return; }
      // Its own class goes when the menu does (however it closes).
      var gone = new MutationObserver(function () { if (!m.isConnected || m.hidden) { w.classList.remove('menu-open'); gone.disconnect(); } });
      gone.observe(document.body, { childList: true });
      gone.observe(m, { attributes: true, attributeFilter: ['hidden'] });
    }

    // ─── rearranging by drag (within this page) ───
    var dropLine = el('div', 'nt-dropline');
    page.appendChild(dropLine);
    /**
     * For the host's drag: while the pointer is over this page's blocks, show
     * where the dragged blocks would land; dropping moves them there. Over
     * anything else the host takes over (chat, terminal, another page).
     */
    function reorderer(getMoving) {
      var spot = null;
      function clear() { spot = null; dropLine.style.display = 'none'; }
      return {
        preview: function (x, y) {
          var hit = document.elementFromPoint(x, y);
          if (!hit || !page.contains(hit)) { clear(); return false; }
          var moving = getMoving();
          var arr = blocksArr().filter(function (b) { return moving.indexOf(b) < 0 && !b.classList.contains('nt-hid'); });
          if (!arr.length) { clear(); return false; }
          var ref = null, before = true;
          for (var i = 0; i < arr.length; i++) {
            var r = arr[i].getBoundingClientRect();
            if (y < r.top + r.height / 2) { ref = arr[i]; before = true; break; }
            ref = arr[i]; before = false;
          }
          spot = { ref: ref, before: before };
          var rr = ref.getBoundingClientRect(), pr = page.getBoundingClientRect();
          dropLine.style.top = ((before ? rr.top : rr.bottom) - pr.top) + 'px';
          dropLine.style.display = 'block';
          return true;
        },
        drop: function () {
          if (!spot) return;
          var moving = getMoving(), anchor = spot.before ? spot.ref : spot.ref.nextSibling;
          // After a folded block: past its children too.
          if (!spot.before && spot.ref.classList.contains('folded')) { var u = unitOf(spot.ref); anchor = u[u.length - 1].nextSibling; }
          while (anchor && moving.indexOf(anchor) >= 0) anchor = anchor.nextSibling;
          moving.forEach(function (b) {
            // CodeMirror survives being moved; nothing to rebuild.
            if (anchor && anchor !== dropLine) list.insertBefore(b, anchor); else list.appendChild(b);
          });
          settleRun(moving);
          clear(); renumber(); changed();
        },
        clear: clear,
      };
    }

    // ─── selection across blocks ───
    var selAnchor = null, selFocus = null;       // blocks at the two ends of a block selection
    function blocksArr() { return Array.prototype.slice.call(list.children); }
    function selectedBlocks() { return blocksArr().filter(function (b) { return b.classList.contains('bsel'); }); }
    function setBlockSel(a, f) {
      selAnchor = a; selFocus = f;
      var arr = blocksArr(), i = arr.indexOf(a), j = arr.indexOf(f);
      if (i < 0 || j < 0) { clearBlockSel(); return; }
      // A selected block's children are selected with it.
      var lo = Math.min(i, j), hi = withKids(shapes(arr), lo, Math.max(i, j));
      arr.forEach(function (b, k) { b.classList.toggle('bsel', k >= lo && k <= hi); });
      var s = window.getSelection(); if (s.rangeCount) s.removeAllRanges();
      if (document.activeElement && root.contains(document.activeElement) && document.activeElement !== root) document.activeElement.blur();
      root.classList.add('nt-blockmode');
      root.focus({ preventScroll: true });
      closeFloating();
      showSelbar();
    }
    function clearBlockSel() {
      selAnchor = selFocus = null;
      blocksArr().forEach(function (b) { b.classList.remove('bsel'); });
      root.classList.remove('nt-blockmode');
      showSelbar();
    }
    function textSelection() {
      var s = window.getSelection();
      if (!s.rangeCount || s.isCollapsed) return null;
      var r = s.getRangeAt(0);
      return page.contains(r.commonAncestorContainer) ? r : null;
    }
    function showSelbar() {
      // Whole blocks only; selected text gets the same actions on its format bar.
      var n = selectedBlocks().length;
      if (!n) { selbar.classList.remove('on'); return; }
      selCnt.textContent = n === 1 ? '1 block selected' : n + ' blocks selected';
      selbar.classList.add('on');
    }
    /** Markdown of whatever is selected: whole blocks, or the selected text. */
    function selectionMarkdown() {
      var bs = selectedBlocks();
      if (bs.length) return toMarkdown(bs.map(readBlock));
      var r = textSelection();
      return r ? rangeMarkdown(r) : '';
    }
    function rangeMarkdown(r) {
      var box = el('div'); box.appendChild(r.cloneContents());
      return inlineMd(box.innerHTML).trim();
    }
    function copySelection() { copyText(selectionMarkdown()); }
    function copyText(md) { copyOut(md, 'Copied as Markdown'); }
    function selectAllBlocks() { var arr = blocksArr(); if (arr.length) setBlockSel(arr[0], arr[arr.length - 1]); }
    function deleteSelected() {
      var bs = selectedBlocks(); if (!bs.length) return;
      var before = bs[0].previousElementSibling, after = bs[bs.length - 1].nextElementSibling;
      bs.forEach(function (b) { destroyCode(b); b.remove(); });
      clearBlockSel();
      if (!list.children.length) list.appendChild(blockEl({ id: genId(), type: 'p', text: '' }));
      renumber(); changed();
      focusBlock(before || after || list.firstElementChild, before ? 'end' : 'start');
    }
    // Ctrl+Shift+A anywhere in the panel (text, title, code, or with blocks
    // selected) takes the whole page. Captured before CodeMirror sees it.
    root.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'a') { e.preventDefault(); e.stopPropagation(); selectAllBlocks(); }
    }, true);
    var hintAt = 0;
    function hintSelectAll() {
      if (Date.now() - hintAt < 8000) return;
      hintAt = Date.now();
      toast(MOD + '+A selects this block\u2019s text. ' + MOD + '+Shift+A selects the whole page.');
    }
    title.addEventListener('keydown', function (e) { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'a') hintSelectAll(); });
    bCopy.addEventListener('click', copySelection);
    if (bSend) bSend.addEventListener('click', function () { opts.sendBlock(selectionMarkdown(), bSend); });
    bAll.addEventListener('click', selectAllBlocks);
    bDel.addEventListener('click', deleteSelected);
    bClr.addEventListener('click', function () { clearBlockSel(); var s = window.getSelection(); if (s.rangeCount) s.removeAllRanges(); showSelbar(); });
    if (opts.dragBlock) opts.dragBlock(selGripWrap, selGrip, selectionMarkdown, {
      // Only whole blocks can be moved; selected text just goes out as Markdown.
      preview: function (x, y) { return selectedBlocks().length ? selReorder.preview(x, y) : false; },
      drop: function () { selReorder.drop(); }, clear: function () { selReorder.clear(); },
    });
    var selReorder = reorderer(selectedBlocks);

    // Dragging from one block into another selects blocks, not text.
    var press = null;
    list.addEventListener('mousedown', function (e) {
      if (e.button !== 0 || (e.target.closest && e.target.closest('.nt-gutter'))) return;
      var b = e.target.closest && e.target.closest('.nt-block');
      if (!b) return;
      if (e.shiftKey) {
        var from = selAnchor || (document.activeElement && document.activeElement.closest && document.activeElement.closest('.nt-block'));
        if (from && from !== b && list.contains(from)) { e.preventDefault(); setBlockSel(from, b); return; }
      }
      if (selectedBlocks().length) clearBlockSel();
      press = { block: b, moved: false };
    });
    function onMove(e) {
      if (!press || !(e.buttons & 1)) return;
      var under = document.elementFromPoint(e.clientX, e.clientY);
      var b = under && under.closest && under.closest('.nt-block');
      if (!b || !list.contains(b)) return;
      if (b !== press.block || press.moved) {
        press.moved = true;
        root.classList.add('nt-dragsel');
        setBlockSel(press.block, b);
      }
    }
    function onUp() { press = null; root.classList.remove('nt-dragsel'); }
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    function onSelChange() { if (!selectedBlocks().length) showSelbar(); }
    document.addEventListener('selectionchange', onSelChange);
    // Back to typing in a block (by any means) ends a block selection.
    list.addEventListener('focusin', function () { if (selectedBlocks().length && !press) clearBlockSel(); });

    // Keys while blocks are selected (focus sits on the root then).
    root.addEventListener('keydown', function (e) {
      if (e.target !== root || !selectedBlocks().length) return;
      var arr = blocksArr();
      var bk = blockKeyName(e);
      if (bk) {
        e.preventDefault();
        var run = selectedBlocks();
        if (bk === 'del') deleteSelected();
        // The selection moves as one, and stays selected.
        else if (bk === 'up' || bk === 'down') moveBlocks(run, bk === 'up');
        // The copies, after the selection, are selected.
        else { var cp = dupBlocks(run); if (cp.length) { setBlockSel(cp[0], cp[cp.length - 1]); } }
        return;
      }
      if (e.key === 'Escape') { e.preventDefault(); var f = selFocus; clearBlockSel(); focusBlock(f, 'end'); }
      else if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); deleteSelected(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') { e.preventDefault(); copySelection(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); selectAllBlocks(); }   // nothing narrower to select here
      else if (e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        var k = arr.indexOf(selFocus) + (e.key === 'ArrowUp' ? -1 : 1);
        if (k >= 0 && k < arr.length) setBlockSel(selAnchor, arr[k]);
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        var tgt = e.key === 'ArrowUp' ? selectedBlocks()[0] : selectedBlocks().slice(-1)[0];
        clearBlockSel(); focusBlock(tgt, e.key === 'ArrowUp' ? 'start' : 'end');
      } else if (e.key === 'Enter') { e.preventDefault(); var t2 = selFocus; clearBlockSel(); focusBlock(t2, 'end'); }
    });
    document.addEventListener('mousedown', onDocDown, true);
    function onDocDown(e) { if (selectedBlocks().length && !root.contains(e.target) && !(floating && floating.node && floating.node.contains(e.target))) clearBlockSel(); }

    // ─── the format keys over the keyboard (a touch screen: no selection bar to aim at, no keys to press) ───
    var keys = null, keysAt = null, keysVV = window.visualViewport || null;
    function touchy() { return !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches); }
    function keysPlace() {
      if (!keys || keys.hidden) return;
      // Over the keyboard: the visual viewport's foot, which the keyboard pushes up. Written only when it moved.
      var lift = keysVV ? Math.max(0, Math.round(window.innerHeight - keysVV.height - keysVV.offsetTop)) : 0;
      var v = lift + 'px';
      if (keys.style.bottom !== v) keys.style.bottom = v;
    }
    function keysShow(t, w) {
      keysAt = { t: t, w: w };
      if (!keys) {
        keys = el('div', 'ds nt-keys'); keys.setAttribute('role', 'toolbar'); keys.setAttribute('aria-label', 'Format');
        FMT.forEach(function (x) { var b = ib(x[0], x[1]); b.addEventListener('click', function () { if (keysAt) fmtRun(x[3]); }); keys.appendChild(b); });
        var lk = ib('link', 'Link'); lk.addEventListener('click', function () { if (keysAt) showFormatBar(keysAt.t, true); }); keys.appendChild(lk);
        var inB = ib('indent', 'Indent'); inB.addEventListener('click', function () { if (keysAt && NESTY[keysAt.w.dataset.type]) nest(keysAt.w, false); }); keys.appendChild(inB);
        var outB = ib('outdent', 'Outdent'); outB.addEventListener('click', function () { if (keysAt && NESTY[keysAt.w.dataset.type]) nest(keysAt.w, true); }); keys.appendChild(outB);
        var turn = ib('slash', 'Turn into'); turn.addEventListener('click', function () { if (keysAt) openSlash(keysAt.w, true); }); keys.appendChild(turn);
        // The block's own menu (move, duplicate, copy, delete): on a touch phone the grip in the margin is not there.
        var blk = ib('more', 'Block: move, duplicate, delete'); blk.addEventListener('click', function () { if (keysAt) openBlockMenu(keysAt.w, blk); }); keys.appendChild(blk);
        keys.appendChild(el('span', 'nt-keys__sp'));
        var done = ib('check', 'Done typing'); done.addEventListener('click', function () { var a = document.activeElement; if (a && a.blur) a.blur(); keysHide(); }); keys.appendChild(done);
        // A press on a key keeps the caret where it is.
        keys.addEventListener('mousedown', function (e) { e.preventDefault(); });
        keys.addEventListener('pointerdown', function (e) { e.preventDefault(); });
        document.body.appendChild(keys);
      }
      if (keys.hidden !== false) {
        keys.hidden = false;
        if (keysVV) { keysVV.addEventListener('resize', keysPlace); keysVV.addEventListener('scroll', keysPlace); }
      }
      keysPlace();
    }
    function keysHide() {
      keysAt = null;
      if (!keys || keys.hidden) return;
      keys.hidden = true;
      if (keysVV) { keysVV.removeEventListener('resize', keysPlace); keysVV.removeEventListener('scroll', keysPlace); }
    }
    list.addEventListener('focusin', function (e) {
      if (!touchy()) return;
      var t = e.target && e.target.closest && e.target.closest('.nt-text, td');
      var w = t && t.closest('.nt-block');
      if (t && w) keysShow(t, w); else keysHide();
    });
    root.addEventListener('focusout', function () {
      setTimeout(function () { if (!root.contains(document.activeElement) && !(floating && floating.node && floating.node.contains(document.activeElement))) keysHide(); }, 0);
    });

    // ─── title ───
    title.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); focusBlock(list.firstElementChild, 'start'); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); focusBlock(list.firstElementChild, 'start'); }
    });
    title.addEventListener('paste', function (e) { e.preventDefault(); document.execCommand('insertText', false, ((e.clipboardData || window.clipboardData).getData('text/plain') || '').replace(/\s+/g, ' ')); });
    title.addEventListener('input', function () { if (opts.onTitle) opts.onTitle(title.textContent.trim()); changed(); });
    tail.addEventListener('mousedown', function (e) {
      e.preventDefault();
      var last = list.lastElementChild;
      var lt = last && last.querySelector('.nt-text');
      if (lt && !lt.textContent && last.dataset.type === 'p') focusBlock(last, 'end');
      else focusBlock(insertAfter(last, { type: 'p', text: '' }), 'start');
    });

    // ─── saving: through the page's one line of saves (saves(), over mountEditor) ───
    var line = saves(project, pageId, { apiFetch: apiFetch, toast: toast, clientId: clientId });
    var ed = {
      snap: function () { return { title: title.textContent.trim(), blocks: serialize() }; },
      typed: function () { return dirty; },
      take: function () { dirty = false; },
      state: function (st, text) {
        if (dirty && st === 'ok') return;           // more was typed since: it is still Saving\u2026
        setSave(st, text);
        // Trying again takes nothing away: the line goes once it is saved.
        if (st !== 'busy') warn(st === 'err' && line.err ? 'Could not save this page: ' + line.err : '');
      },
      show: function (p) { showPage(p); },
      moved: function (id) { if (opts.onMoved) opts.onMoved(id); else if (opts.onMissing) opts.onMissing(); },
    };
    // A save the server refused: why, over the page, with Retry. What was typed stays where it is.
    var warnEl = null, warned = '';
    function warn(text) {
      if (text === warned) return;
      warned = text;
      if (warnEl) { warnEl.remove(); warnEl = null; }
      if (!text || !window.CrundiDS) return;
      warnEl = el('div', 'nt-warn');
      warnEl.appendChild(window.CrundiDS.failed(text, function () { return flush(); }));
      root.insertBefore(warnEl, scroller);
    }
    function changed() {
      if (!loaded) return;
      dirty = true;
      setSave('busy', 'Saving\u2026');
      clearTimeout(saveTimer);
      saveTimer = setTimeout(flush, 700);
    }
    /** What is typed here goes to the server now, after a save already on its way. -> true once everything is saved. */
    function flush() {
      clearTimeout(saveTimer);
      if (dirty && loaded) { line.words = ed.snap(); dirty = false; }
      return line.send();
    }

    function showPage(p) {
      if (!page.contains(list)) { page.innerHTML = ''; page.appendChild(title); page.appendChild(list); page.appendChild(tail); page.appendChild(dropLine); }
      line.version = p.version || 1;
      title.textContent = p.title || '';
      render(p.blocks);
      loaded = true; dirty = false;
      if (!line.words) { setSave('ok', 'Saved'); warn(''); }
      if (opts.onTitle) opts.onTitle(p.title || '');
    }

    function load() {
      if (!loaded) setSave('busy', 'Loading…');
      // What an earlier editor of this page left on its way goes first: the page read then has it.
      return line.settled().then(function () { return apiFetch('/api/notes/page?project=' + encodeURIComponent(project) + '&id=' + encodeURIComponent(pageId)); })
        .then(function (r) { return window.CrundiDS ? window.CrundiDS.answer(r, 'notes') : r.json(); })
        .then(function (d) {
          if (destroyed) return;
          // Typed while a newer version was being read: it is saved against the version shown, and a clash makes a copy.
          if (loaded && (dirty || line.run || line.words)) return;
          if (!loaded && line.words) { kept(); return; }
          if (!d.ok) { setSave('err', d.error || 'Not found'); showMsg({ icon: 'alert-triangle', title: d.error || 'This page could not be opened.' }); if (opts.onMissing) opts.onMissing(); return; }
          if (d.page.deleted) { setSave('err', 'In the trash'); showMsg({ icon: 'trash', title: 'This page is in the trash', body: 'Restore it from the Notes tab to edit it.' }); return; }
          showPage(d.page);
          if (opts.focus) { if (!title.textContent) placeCaret(title, 'end'); else focusBlock(list.firstElementChild, 'end'); }
        })
        .catch(function (err) {
          if (destroyed) return;
          if (!loaded && line.words) { kept(); return; }
          if (loaded) { toast('Could not read the page again: ' + err.message, 'error'); return; }
          setSave('err', 'Could not load');
          showMsg({ err: err });
        });
    }
    /** Words an earlier visit could not save: they are the page, still to be saved. */
    function kept() {
      showPage({ title: line.words.title, blocks: line.words.blocks, version: line.version });
      ed.state('err', line.err ? 'Not saved' : 'Offline, kept here');
    }
    function showMsg(m) {
      page.innerHTML = '';
      var box = el('div', 'nt-msg'), D = window.CrundiDS;
      function again() { page.innerHTML = ''; page.appendChild(title); page.appendChild(list); page.appendChild(tail); page.appendChild(dropLine); return load(); }
      box.appendChild(!D ? el('div', '', esc(m.title || (m.err && m.err.message))) : m.err ? D.notLoaded('the page', m.err, again, { icon: 'file-text', name: 'notes' }) : D.empty({ icon: m.icon, title: m.title, body: m.body }));
      page.appendChild(box);
    }
    line.join(ed);
    load();

    // On the way out (closing the pane, switching pages, reloading) what is typed is sent.
    window.addEventListener('beforeunload', flush);

    return {
      get pageId() { return pageId; },
      /** A save from elsewhere: reload when nothing here is unsaved. */
      remoteChange: function (info) {
        if (!info || info.id !== pageId || info.by === clientId) return;
        if (info.action === 'delete' || info.action === 'purge') { load(); return; }
        if (info.version && info.version <= line.version) return;
        if (!dirty && !line.run && !line.words) load();
      },
      focus: function () { focusBlock(list.firstElementChild, 'end'); },
      get title() { return title.textContent.trim(); },
      /** The whole page as Markdown, its title as the first heading. */
      markdown: function () { var t = title.textContent.trim(), body = toMarkdown(serialize()); return (t ? '# ' + t + '\n\n' : '') + body; },
      flush: flush,
      /** trashed: its page has just gone to the trash. */
      destroy: function (trashed) {
        if (trashed) line.rest();
        // The rest is sent after a save already on its way, and tried again, by the line: it outlives this editor.
        line.leave(ed);
        flush();
        destroyed = true;
        keysHide(); if (keys) keys.remove();
        closeFloating();
        destroyCodeIn(list);
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
        document.removeEventListener('selectionchange', onSelChange);
        document.removeEventListener('mousedown', onDocDown, true);
        window.removeEventListener('beforeunload', flush);
        clearTimeout(saveTimer);
        root.remove();
      },
    };
  }

  // ═══════════════════════════════ Picker ═══════════════════════════════
  // What a new Notes pane shows: start a page, or open one of the project's.

  function fetchPages(opts, includeDeleted) {
    return opts.apiFetch('/api/notes?project=' + encodeURIComponent(opts.project) + (includeDeleted ? '&includeDeleted=1' : ''))
      .then(function (r) { return window.CrundiDS.answer(r, 'notes'); })
      .then(function (d) { if (!d.ok) throw new Error(d.error || 'the server did not say why'); return d.pages || []; });
  }
  function createPage(opts) {
    return opts.apiFetch('/api/notes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'create', project: opts.project, title: '', clientId: opts.clientId }) })
      .then(function (r) { return r.json(); })
      .then(function (d) { if (!d.ok) throw new Error(d.error || 'Could not create a page'); return d.page; });
  }
  /** When a page was edited, by the clock, so it stays true while the screen stands: "14:05" today, else the day, "20 Dec". */
  function when(iso) {
    var D = window.CrundiDS, clock = D.dateText(iso);
    return clock.length > 5 ? D.dateText(iso, { clock: false }) : clock;
  }
  function matches(p, q) { return !q || (p.title || '').toLowerCase().indexOf(q) >= 0 || (p.preview || '').toLowerCase().indexOf(q) >= 0; }
  /** A page's row: its title, its first words, when it was edited; off while a pane has it. */
  function pageRow(p, o) {
    var D = window.CrundiDS;
    var r = D.lrow({ icon: 'file-text', name: p.title || 'Untitled', sub: o.busy ? 'Open in a workbench pane' : (p.preview || 'Empty'), quiet: !p.preview && !o.busy, rt: [when(p.updatedAt)],
      sel: !!o.cur, off: !!o.busy, title: o.busy ? 'Already open in a workbench pane: one page, one pane' : '', onClick: o.onClick });
    return r;
  }

  function mountPicker(host, opts) {
    var D = window.CrundiDS, root = el('div', 'ds nt-pick'), col = el('div', 'nt-pick__col');
    var head = el('div', 'nt-pick__head');
    var q = '';
    var search = D.search({ placeholder: 'Search pages', onInput: function (v) { q = v.toLowerCase(); draw(); } });
    var nw = sbtn('New page', 'plus', 'ds-btn--primary');
    head.appendChild(search); head.appendChild(nw);
    var listEl = el('div', 'nt-pick__list');
    col.appendChild(head); col.appendChild(listEl);
    root.appendChild(col); host.appendChild(root);
    var pages = null, err = null, seen = '';
    function draw() {
      var busy = opts.busyIds ? opts.busyIds() : {};
      var shown = (pages || []).filter(function (p) { return matches(p, q); });
      var sig = JSON.stringify([err && err.message, pages === null, q, shown.map(function (p) { return [p.id, p.title, p.preview, p.updatedAt, !!busy[p.id]]; })]);
      if (sig === seen) return;
      seen = sig;
      listEl.innerHTML = '';
      if (err) listEl.appendChild(D.notLoaded('the notes', err, reload, { icon: 'file-text', name: 'notes', again: !!pages }));
      if (err && !pages) return;
      if (pages === null) { listEl.appendChild(D.loading('Loading pages')); return; }
      if (!shown.length) {
        listEl.appendChild(pages.length ? D.empty({ icon: 'search', title: 'Nothing matches “' + q + '”' }) : D.empty({ icon: 'file-text', title: 'No pages yet', body: 'Start this project’s first page.' }));
        return;
      }
      shown.forEach(function (p) {
        var isBusy = !!busy[p.id];
        listEl.appendChild(pageRow(p, { busy: isBusy, onClick: function () { if (!isBusy) opts.onPick(p.id, p.title); } }));
      });
    }
    function reload() {
      return fetchPages(opts).then(function (ps) { pages = ps; err = null; draw(); }).catch(function (e) { err = e; draw(); });
    }
    nw.addEventListener('click', function () {
      nw.disabled = true;
      createPage(opts).then(function (p) { opts.onPick(p.id, '', true); }).catch(function (e) { nw.disabled = false; (opts.toast || function () {})(e.message, 'error'); });
    });
    draw();
    reload();
    return { reload: reload, redraw: draw, destroy: function () { root.remove(); } };
  }

  // ═══════════════════════════════ Manager ═══════════════════════════════
  // The Notes tab (docs/build/redesign-7c.md 3.1): the pages at the left (300) with search, New page and Trash at the foot,
  // the page at the right in its 720 column under its bar (its title, the saved state, the text size, "…"). Narrower than
  // 760, and on the phone, one at a time: the list, then the page over it with Back.

  function mountManager(host, opts) {
    var D = window.CrundiDS, toast = opts.toast || function () {};
    var root = el('div', 'ds ds-view nt-view');
    var cols = el('div', 'ds-cols nt-cols');
    var side = el('div', 'ds-cols__list nt-side');
    var lbar = el('div', 'ds-bar');
    var lBack = ib('arrow-left', 'Back to the pages', 'ds-bar__back');
    var lTitle = el('span', 'nt-side__t', 'Notes');
    var q = '';
    var search = D.search({ placeholder: 'Search pages', onInput: function (v) { q = v.toLowerCase(); draw(); } });
    var nw = sbtn('New page', 'plus', 'ds-btn--primary'); nw.title = 'Start a new page';
    [lBack, lTitle, el('span', 'ds-bar__sp'), search, nw].forEach(function (n) { lbar.appendChild(n); });
    var pagesEl = el('div', 'nt-pages');
    var foot = el('div', 'nt-foot');
    side.appendChild(lbar); side.appendChild(pagesEl); side.appendChild(foot);

    var main = el('div', 'ds-cols__main nt-main');
    var pbar = el('div', 'ds-bar');
    var pBack = ib('arrow-left', 'Back to the pages', 'ds-bar__back');
    var crumbSlot = D.crumbs([{ text: 'Notes' }]);
    var state = el('span', 'nt-state'); state.setAttribute('role', 'status');
    var size = el('span', 'nt-size');
    var smaller = ib('zoom-out', 'Smaller text (all notes)'), larger = ib('zoom-in', 'Larger text (all notes)');
    size.appendChild(smaller); size.appendChild(larger);
    var more = ib('more', 'More for this page'); more.setAttribute('aria-haspopup', 'menu');
    [pBack, crumbSlot, el('span', 'ds-bar__sp'), state, size, more].forEach(function (n) { pbar.appendChild(n); });
    var hostEl = el('div', 'nt-host');
    main.appendChild(pbar); main.appendChild(hostEl);
    cols.appendChild(side); cols.appendChild(main);
    root.appendChild(cols);
    host.appendChild(root);

    var pages = null, err = null, view = 'pages', currentId = opts.initialPageId || null, editor = null, listTimer = null, seen = '', crumbText = null;

    function busyIds() { return opts.busyIds ? opts.busyIds() : {}; }
    function page(id) { return (pages || []).filter(function (x) { return x.id === id; })[0] || null; }
    function setOpen(on) { cols.classList.toggle('is-open', !!on); }
    function setCrumb(text) {
      text = text || 'Untitled';
      if (text === crumbText) return;
      crumbText = text;
      var c = D.crumbs([{ text: text }]);
      crumbSlot.replaceWith(c);
      crumbSlot = c;
    }
    function setState(st, text) {
      var t = st === 'ok' ? 'Saved' : text;
      if (state.textContent !== t) state.textContent = t;
      state.classList.toggle('nt-state--bad', st === 'err');
    }
    function bare(on) { [state, size, more].forEach(function (n) { n.hidden = !!on; }); }
    function showEmpty(o) {
      if (editor) { editor.destroy(); editor = null; }
      hostEl.innerHTML = '';
      hostEl.appendChild(D.empty(o));
      setCrumb(o.crumb || 'Notes');
      bare(true);
    }
    function open(id, focus) {
      if (busyIds()[id]) { toast('That page is open in a workbench pane. One page, one pane.', 'error'); return; }
      setOpen(true);
      if (editor && currentId === id) return;
      if (editor) { editor.destroy(); editor = null; }
      currentId = id;
      if (opts.onCurrent) opts.onCurrent(id);
      hostEl.innerHTML = '';
      var p = page(id);
      setCrumb(p ? p.title : '');
      bare(false);
      setState('busy', 'Loading…');
      editor = mountEditor(hostEl, { project: opts.project, pageId: id, apiFetch: opts.apiFetch, toast: toast, clientId: opts.clientId, focus: !!focus, dragBlock: opts.dragBlock, sendBlock: opts.sendBlock, sendWhy: opts.sendWhy,
        onState: setState,
        onMoved: function (nid) { open(nid); reload(); },
        onTitle: function (t) { setCrumb(t); var x = page(id); if (x && x.title !== t) { x.title = t; draw(); } } });
      draw();
    }
    function back() {
      var wide = cols.getBoundingClientRect().width >= 760, isOpen = cols.classList.contains('is-open');
      if (view === 'trash' && (wide || !isOpen)) { setView('pages'); return true; }
      if (!isOpen || wide) return false;
      setOpen(false);
      return true;
    }
    function setView(v) {
      view = v;
      side.classList.toggle('nt-side--trash', v === 'trash');
      lTitle.textContent = v === 'trash' ? 'Trash' : 'Notes';
      lBack.hidden = v !== 'trash';
      nw.hidden = v === 'trash';
      foot.hidden = v === 'trash';
      search.clear();
      seen = '';
      draw();
    }
    function draw() {
      var busy = busyIds(), all = pages || [];
      var live = all.filter(function (p) { return !p.deleted; }), gone = all.filter(function (p) { return p.deleted; });
      // The trash by when each page went there, the newest first (as Android).
      gone.sort(function (a, b) { return String(b.deletedAt || b.updatedAt || '').localeCompare(String(a.deletedAt || a.updatedAt || '')); });
      var shown = (view === 'trash' ? gone : live).filter(function (p) { return matches(p, q); });
      var sig = JSON.stringify([view, err && err.message, pages === null, q, currentId, gone.length, shown.map(function (p) { return [p.id, p.title, p.preview, p.updatedAt, p.deletedAt, !!busy[p.id] && p.id !== currentId]; })]);
      if (sig === seen) return;
      seen = sig;
      pagesEl.innerHTML = '';
      if (err) pagesEl.appendChild(D.notLoaded('the notes', err, reload, { icon: 'file-text', name: 'notes', again: !!pages }));
      if (pages === null) { if (!err) pagesEl.appendChild(D.loading('Loading pages')); }
      else if (!shown.length) {
        if (q) pagesEl.appendChild(D.empty({ icon: 'search', title: 'Nothing matches “' + q + '”' }));
        else if (view === 'trash') pagesEl.appendChild(D.empty({ icon: 'trash', title: 'The trash is empty', body: 'Pages moved to the trash wait here until they are deleted for good.' }));
        else {
          // Beside the page's place, that place says it (showEmpty): once is enough.
          var none = D.empty({ icon: 'file-text', title: 'No pages yet', body: 'Start this project’s first page.', actions: [{ label: 'New page', icon: 'plus', primary: true, onClick: newPage }] });
          none.classList.add('nt-none');
          pagesEl.appendChild(none);
        }
      } else if (view === 'trash') shown.forEach(function (p) { pagesEl.appendChild(trashRow(p)); });
      else shown.forEach(function (p) { pagesEl.appendChild(liveRow(p, busy)); });
      foot.innerHTML = '';
      foot.appendChild(D.lrow({ icon: 'trash', name: 'Trash', rt: [gone.length ? String(gone.length) : ''], quiet: true, label: 'Trash, ' + gone.length + (gone.length === 1 ? ' page' : ' pages'), onClick: function () { setView('trash'); } }));
    }
    function liveRow(p, busy) {
      var isBusy = !!busy[p.id] && p.id !== currentId;
      var box = el('div', 'nt-item');
      var r = pageRow(p, { busy: isBusy, cur: p.id === currentId, onClick: function () { if (isBusy) toast('That page is open in a workbench pane. One page, one pane.', 'error'); else open(p.id); } });
      box.appendChild(r);
      var m = ib('more', 'More for ' + (p.title || 'Untitled'), 'ds-ib--row nt-item__more'); m.setAttribute('aria-haspopup', 'menu');
      m.addEventListener('click', function () { rowMenu(p, 0, 0, m); });
      box.appendChild(m);
      box.addEventListener('contextmenu', function (e) { e.preventDefault(); rowMenu(p, e.clientX, e.clientY, null); });
      return box;
    }
    function rowMenu(p, x, y, at) {
      var isBusy = !!busyIds()[p.id] && p.id !== currentId;
      D.menuAt(x, y, [
        { icon: 'file-text', label: 'Open', off: isBusy, desc: isBusy ? 'It is open in a workbench pane' : '', run: function () { open(p.id); } },
        '-',
        { icon: 'trash', label: 'Move to trash', danger: true, run: function () { trash(p.id); } },
      ], { title: p.title || 'Untitled', trigger: at, align: at ? 'end' : 'start' });
    }
    function trashRow(p) {
      var r = el('div', 'nt-trow');
      // Its title, and when it went to the trash at the right (as Android's trash row).
      var h = el('div', 'nt-trow__h');
      h.appendChild(el('span', 'nt-trow__t', esc(p.title || 'Untitled')));
      var at = when(p.deletedAt);
      if (at) { var a = el('span', 'nt-trow__at', esc(at)); a.title = 'Moved to the trash ' + D.dateText(p.deletedAt, { today: true }); h.appendChild(a); }
      r.appendChild(h);
      r.appendChild(el('span', 'nt-trow__s', esc(p.preview || 'Empty')));
      var acts = el('div', 'nt-trow__a');
      var rs = sbtn('Restore', 'undo'), del = sbtn('Delete for good', 'trash', 'ds-btn--danger');
      rs.addEventListener('click', function () { rs.disabled = true; act('restore', p.id).then(reload, function () { rs.disabled = false; }); });
      del.addEventListener('click', function () {
        D.ask({ title: 'Delete “' + (p.title || 'Untitled') + '” for good?', body: 'It cannot be brought back.', confirm: 'Delete for good', danger: true },
          { onOk: function () {
            // Deleted here on purpose: words a refused save kept go with it.
            var L = LINES[opts.project + '/' + p.id], had = L && L.words;
            if (L) L.words = null;
            return act('purge', p.id).then(function (d) { if (d.ok) reload(); else if (L && !L.words) L.words = had; return d; });
          } });
      });
      acts.appendChild(rs); acts.appendChild(del);
      r.appendChild(acts);
      return r;
    }
    function act(action, id) {
      return opts.apiFetch('/api/notes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: action, project: opts.project, id: id, clientId: opts.clientId }) })
        .then(function (r) { return r.json(); })
        .then(function (d) { if (!d.ok && action !== 'purge') toast(d.error || 'That did not work', 'error'); return d; });
    }
    function trash(id) {
      // What was typed is saved before the page goes, or the save would come after it.
      Promise.resolve(id === currentId && editor ? editor.flush() : true).then(function () { return act('delete', id); }).then(function (d) {
        if (!d.ok) return;
        toast('Moved to the trash');
        if (id === currentId) { currentId = null; if (editor) { editor.destroy(true); editor = null; } setOpen(false); }
        reload();
      });
    }
    function pickFirst() {
      var first = (pages || []).filter(function (p) { return !p.deleted && !busyIds()[p.id]; })[0];
      // Wide, the first page opens beside the list; one at a time, the list stays.
      if (first) { open(first.id); if (cols.getBoundingClientRect().width < 760) setOpen(false); }
      else showEmpty((pages || []).some(function (p) { return !p.deleted; })
        ? { icon: 'file-text', title: 'Every page is open in a workbench pane', body: 'Start a new one, or close a pane to open its page here.' }
        : { icon: 'file-text', title: 'No pages yet', body: 'Start this project’s first page.', actions: [{ label: 'New page', icon: 'plus', primary: true, onClick: newPage }] });
    }
    var reads = 0;
    function reload() {
      var n = ++reads;
      return fetchPages(opts, true).then(function (ps) {
        if (n !== reads) return;                 // asked again since: that answer is the newer
        pages = ps; err = null;
        rescue(opts.project, ps);
        if (currentId && !page(currentId)) { currentId = null; if (editor) { editor.destroy(); editor = null; } }
        if (currentId) { var cp = page(currentId); if (cp && cp.deleted) { currentId = null; if (editor) { editor.destroy(); editor = null; } } }
        draw();
        if (!currentId) pickFirst();
      }).catch(function (e) {
        err = e; draw();
        // Nothing was read yet: the page's side does not turn for ever beside the reason.
        if (!pages && !editor) { hostEl.innerHTML = ''; setCrumb('Notes'); bare(true); }
      });
    }
    function newPage() {
      nw.disabled = true;
      return createPage(opts).then(function (p) {
        nw.disabled = false;
        if (view !== 'pages') setView('pages');
        (pages = pages || []).unshift({ id: p.id, title: '', preview: '', updatedAt: p.updatedAt });
        open(p.id, true);
      }).catch(function (e) { nw.disabled = false; toast(e.message, 'error'); });
    }
    nw.addEventListener('click', newPage);
    lBack.addEventListener('click', function () { setView('pages'); });
    pBack.addEventListener('click', function () { setOpen(false); });
    smaller.addEventListener('click', function () { if (opts.onFont) opts.onFont(-1); });
    larger.addEventListener('click', function () { if (opts.onFont) opts.onFont(1); });
    more.addEventListener('click', function () {
      if (!editor) return;
      var id = currentId, narrow = getComputedStyle(size).display === 'none';
      var items = [
        { icon: 'clipboard', label: 'Copy as Markdown', run: function () { if (editor) copyOut(editor.markdown(), 'Copied as Markdown'); } },
      ];
      if (narrow) items.push('-', { icon: 'zoom-out', label: 'Smaller text', run: function () { if (opts.onFont) opts.onFont(-1); } }, { icon: 'zoom-in', label: 'Larger text', run: function () { if (opts.onFont) opts.onFont(1); } });
      items.push({ icon: 'rotate-ccw', label: 'Reset text size', run: function () { if (opts.onFont) opts.onFont(0); } });
      items.push('-', { icon: 'trash', label: 'Move to trash', danger: true, run: function () { trash(id); } });
      D.menuAt(0, 0, items, { title: crumbText || 'Untitled', trigger: more, align: 'end' });
    });
    lBack.hidden = true;
    if (currentId) open(currentId); else { setCrumb('Notes'); bare(true); hostEl.appendChild(D.loading('Loading')); }
    if (!currentId) setOpen(false);
    draw();
    reload();

    return {
      get currentId() { return currentId; },
      remoteChange: function (info) {
        if (editor) editor.remoteChange(info);
        // Our own typing saves often: refresh the list (titles, previews)
        // once it settles rather than on every save.
        if (info && info.by === opts.clientId && info.action === 'save') { clearTimeout(listTimer); listTimer = setTimeout(reload, 1500); return; }
        reload();
      },
      redraw: draw,
      back: back,
      flush: function () { if (editor) editor.flush(); },
      destroy: function () { clearTimeout(listTimer); if (editor) editor.destroy(); closeFloating(); root.remove(); },
    };
  }

  // ─── Dropping text from elsewhere (a file path, a subtask, a block) ───
  // While something is dragged over a page, the caret follows the pointer, so
  // you can see where it will land; dropping types it in there.
  function dropSpot(x, y) {
    var hit = document.elementFromPoint(x, y);
    if (!hit || !hit.closest || !hit.closest('.nt-root')) return null;
    var cm = hit.closest('.cm-editor');
    if (cm) {
      var w = cm.closest('.nt-block');
      var view = w && w._cm && w._cm.view;
      if (!view) return null;
      var pos = view.posAtCoords({ x: x, y: y });
      return { cm: view, pos: pos == null ? view.state.doc.length : pos };
    }
    var ce = hit.closest('[contenteditable="true"]');
    if (!ce) return null;
    var r = null;
    if (document.caretRangeFromPoint) r = document.caretRangeFromPoint(x, y);
    else if (document.caretPositionFromPoint) { var cp = document.caretPositionFromPoint(x, y); if (cp) { r = document.createRange(); r.setStart(cp.offsetNode, cp.offset); r.collapse(true); } }
    if (!r || !ce.contains(r.startContainer)) { r = document.createRange(); r.selectNodeContents(ce); r.collapse(false); }
    return { ce: ce, range: r };
  }
  function dropPreview(x, y) {
    var spot = dropSpot(x, y);
    if (!spot) return false;
    if (spot.cm) { spot.cm.focus(); spot.cm.dispatch({ selection: { anchor: spot.pos } }); return true; }
    spot.ce.focus({ preventScroll: true });
    var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(spot.range);
    return true;
  }
  function dropText(x, y, text) {
    var spot = dropSpot(x, y);
    if (!spot || !text) return false;
    if (spot.cm) {
      spot.cm.focus();
      spot.cm.dispatch({ changes: { from: spot.pos, insert: text }, selection: { anchor: spot.pos + text.length } });
      return true;
    }
    spot.ce.focus({ preventScroll: true });
    var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(spot.range);
    // Typed like keyboard input: the page's own input handling saves it.
    var before = spot.range.startContainer.nodeType === 3 ? spot.range.startContainer.nodeValue.charAt(spot.range.startOffset - 1) : '';
    var pad = before && !/\s/.test(before) ? ' ' : '';
    document.execCommand('insertText', false, pad + text + ' ');
    return true;
  }

  window.CrundiNotes = { mountEditor: mountEditor, mountPicker: mountPicker, mountManager: mountManager, sanitize: sanitize, toMarkdown: toMarkdown, dropPreview: dropPreview, dropText: dropText };
})();
