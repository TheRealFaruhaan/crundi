/**
 * crundi-inbox.js — Crundi's own inbox, web (docs/design-system.md, Patterns, Inbox). window.CrundiInbox.
 *
 * A plain script served from /vendor/, outside src/webapp-html.js (one template literal). Its styles are the ibx- rules
 * of src/design-system/inbox.css; every control is the design system's. The server's side is src/inbox-store.js.
 *
 *   CrundiInbox.mount(el, ctx) -> { load(), show(), open(itemId), event(d), back(), unread, supported }
 *     ctx: apiFetch, toast(text, kind), copy(text), visible() (the tab is in front), allowed() (the owner's page),
 *     count(unread, supported) (the badges), mediaUrl(media, download), download({ url, name, size }), pic(thread)
 *     (the project's picture, markup), openChat(id, project), openLink(path).
 *   CrundiInbox.plain(markdown)   the words of a message as plain text, pure: what Copy puts on the clipboard. The Android
 *     app has the same rule; both are held to scripts/fixtures/plain-text.json.
 *   CrundiInbox.whole(item)       a whole message (its first line is kept apart, as its title) as plain text
 *   CrundiInbox.when(at, now, full)   a time as words that stay true while the screen stands: never "5 min ago"
 *
 * Rules it keeps: a message or a row that did not change is not written again, so a selection in one lives through an
 * update; no timer runs but the 150 ms that gathers a burst of events; the last conversation asked for wins.
 */
(function () {
  'use strict';
  if (window.CrundiInbox) return;

  var NL = '\n', BS = '\\', PAGE = 100;
  function DS() { return window.CrundiDS; }

  // ─── Markdown to plain text ───
  //
  // Line for line, in reading order. Gone: heading marks, emphasis, quote marks, code marks and fences, rules, a table's
  // line of dashes. Kept: the words, each line where it was, a list's indent and numbers ("-" for every bullet), code as
  // it stands, a table's row as "a | b". A link is its text, then its address in brackets (once when they are the same).

  function isWord(c) { return !!c && /[\p{L}\p{N}]/u.test(c); }
  function isSpace(c) { return !c || /\s/.test(c); }

  /** The end of the code span that starts at i (its closing marks included), or -1. */
  function codeEnd(s, i) {
    var n = 0;
    while (s[i + n] === '`') n++;
    for (var j = i + n; j < s.length; j++) {
      if (s[j] !== '`') continue;
      var k = 0;
      while (s[j + k] === '`') k++;
      if (k === n) return j + k;
      j += k - 1;
    }
    return -1;
  }
  /** Where the emphasis opened before `from` closes, or -1. Marks inside a code span do not count. */
  function closeAt(s, tok, from) {
    for (var j = from; j < s.length; j++) {
      if (s[j] === BS) { j++; continue; }
      if (s[j] === '`') { var e = codeEnd(s, j); if (e > 0) { j = e - 1; continue; } }
      if (s.substr(j, tok.length) !== tok) continue;
      if (tok.length === 1 && s[j + 1] === tok) { j++; continue; }      // a pair: a bold inside
      if (j === from || isSpace(s[j - 1])) continue;
      if (tok.length === 1) {
        if (isWord(s[j + 1])) continue;
      } else if (tok === '**' && s[j + 2] === '*' && s[from] === '*') j++;   // ***both***
      return j;
    }
    return -1;
  }
  /** [text](address "title") at i -> { text, url, end }, or null. */
  function linkAt(s, i) {
    var depth = 0, j = i;
    for (; j < s.length; j++) {
      if (s[j] === BS) { j++; continue; }
      if (s[j] === '`') { var e = codeEnd(s, j); if (e > 0) { j = e - 1; continue; } }
      if (s[j] === '[') depth++;
      else if (s[j] === ']' && --depth === 0) break;
    }
    if (j >= s.length || s[j + 1] !== '(') return null;
    var text = s.slice(i + 1, j), k = j + 2, url = '';
    while (s[k] === ' ') k++;
    if (s[k] === '<') { var g = s.indexOf('>', k); if (g < 0) return null; url = s.slice(k + 1, g); k = g + 1; }
    else {
      var open = 0;
      for (; k < s.length && !isSpace(s[k]); k++) {
        if (s[k] === '(') open++;
        else if (s[k] === ')' && open-- === 0) break;
        url += s[k];
      }
    }
    var m = /^\s*(?:"[^"]*"|'[^']*')?\s*\)/.exec(s.slice(k));
    return m && url ? { text: text, url: url, end: k + m[0].length } : null;
  }

  /** The marks inside a line (or a paragraph's lines) taken away. */
  function inline(s) {
    var out = '', i = 0, m, e;
    while (i < s.length) {
      var c = s[i], prev = s[i - 1];
      if (c === BS && s[i + 1] && '*_`[]#~|'.indexOf(s[i + 1]) >= 0) { out += s[i + 1]; i += 2; continue; }
      if (c === '`' && (e = codeEnd(s, i)) > 0) {
        var n = 0; while (s[i + n] === '`') n++;
        var code = s.slice(i + n, e - n);
        out += /^ .*[^ ].* $/.test(code) ? code.slice(1, -1) : code;
        i = e; continue;
      }
      var at = c === '!' && s[i + 1] === '[' ? i + 1 : c === '[' ? i : -1;
      if (at >= 0 && (m = linkAt(s, at))) {
        var t = inline(m.text).trim();
        out += !t || t === m.url || 'mailto:' + t === m.url ? t || m.url : t + ' (' + m.url + ')';
        i = m.end; continue;
      }
      if (c === '<' && (m = /^<((?:https?:\/\/|mailto:)[^\s<>]+|[^\s<>@]+@[^\s<>@]+)>/.exec(s.slice(i)))) { out += m[1].replace(/^mailto:/, ''); i += m[0].length; continue; }
      // An address in the text is not looked into: its _ and * are its own. Marks at its very end are the text's.
      if (c === 'h' && !isWord(prev) && (m = /^https?:\/\/[^\s<`]+/.exec(s.slice(i)))) { var u = m[0].replace(/[*_~]+$/, ''); out += u; i += u.length; continue; }
      var tok = s.substr(i, 2);
      if (tok === '**' || tok === '__' || tok === '~~') {
        e = isSpace(s[i + 2]) || (tok === '__' && isWord(prev)) ? -1 : closeAt(s, tok, i + 2);
        // __init__ is a name, not a bold word.
        if (e > 0 && !(tok === '__' && (isWord(s[e + 2]) || /^\w+$/.test(s.slice(i + 2, e))))) { out += inline(s.slice(i + 2, e)); i = e + 2; continue; }
        out += tok; i += 2; continue;
      }
      if ((c === '*' || c === '_') && !isWord(prev) && !isSpace(s[i + 1]) && (e = closeAt(s, c, i + 1)) > 0) { out += inline(s.slice(i + 1, e)); i = e + 1; continue; }
      out += c; i++;
    }
    return out;
  }

  /** A table's row: its cells, "a | b". */
  function cells(line) {
    var s = line.trim().replace(/^\|/, ''), out = [], cur = '';
    for (var i = 0; i < s.length; i++) {
      if (s[i] === BS && s[i + 1] === '|') { cur += '\\|'; i++; }
      else if (s[i] === '|') { out.push(cur); cur = ''; }
      else cur += s[i];
    }
    if (cur.trim()) out.push(cur);
    return out.map(function (x) { return inline(x.trim()).replace(/\\\|/g, '|'); }).join(' | ');
  }
  function dashes(line) { return line !== undefined && line.indexOf('|') >= 0 && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(line); }

  function plain(src) {
    var lines = String(src === undefined || src === null ? '' : src).replace(/\r\n?/g, NL).split(NL);
    var out = [], para = [], fence = null, m;
    function flush() { if (para.length) { inline(para.join(NL)).split(NL).forEach(function (l) { out.push(l); }); para = []; } }
    function gap() { flush(); if (out.length && out[out.length - 1] !== '') out.push(''); }
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i], quoted = false;
      while ((!fence || fence.quoted) && (m = /^ {0,3}> ?(.*)$/.exec(line))) { line = m[1]; quoted = true; }
      if (fence) {
        m = /^\s*(`{3,}|~{3,})\s*$/.exec(line);
        if (m && m[1][0] === fence.mark[0] && m[1].length >= fence.mark.length) { fence = null; continue; }
        out.push(line); continue;
      }
      if ((m = /^\s*(`{3,}|~{3,})([^`]*)$/.exec(line))) { flush(); fence = { mark: m[1], quoted: quoted }; continue; }
      line = line.replace(/\s+$/, '');
      if (!line) { gap(); continue; }
      if (para.length && /^ {0,3}(=+|-+)$/.test(line)) { flush(); continue; }        // the line under a heading
      if (/^ {0,3}([-*_])( *\1){2,}$/.test(line)) { gap(); continue; }
      if ((m = /^ {0,3}#{1,6}\s+(.*)$/.exec(line))) { flush(); out.push(inline(m[1].replace(/\s+#+$/, ''))); continue; }
      if (line.indexOf('|') >= 0 && dashes(lines[i + 1] && lines[i + 1].replace(quoted ? /^ {0,3}> ?/ : /^/, ''))) {
        flush(); out.push(cells(line)); i++;
        while (i + 1 < lines.length && lines[i + 1].indexOf('|') >= 0) { i++; out.push(cells(quoted ? lines[i].replace(/^ {0,3}> ?/, '') : lines[i])); }
        continue;
      }
      if ((m = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/.exec(line))) { flush(); out.push(m[1] + (/\d/.test(m[2]) ? m[2] : '\u2022') + ' ' + inline(m[3])); continue; }
      para.push(line.replace(/\\$/, ''));
    }
    flush();
    while (out.length && !out[0].trim()) out.shift();
    while (out.length && !out[out.length - 1].trim()) out.pop();
    return out.join(NL);
  }

  /** The server keeps a message's first line apart, as its title. One too long for a title is cut there, ending in "…", and the text has it whole. */
  function whole(it) {
    var title = String((it && it.title) || ''), text = String((it && it.text) || '');
    return plain(titleIsCut(title, text) ? text : title + NL + text);
  }
  function titleIsCut(title, text) {
    if (title.slice(-1) !== '\u2026') return false;
    var at = text.replace(/\s+/g, ' ').indexOf(title.slice(0, -1).trim());
    return at >= 0 && at < 12;       // a leading symbol is not in the title
  }

  // ─── Times ───
  // As every date (ruling 29; Android: stamp): "14:02" today, else "Yesterday, 20:35" and "20 Dec, 14:02", the year only
  // when it is another one. Without full (the list), the day alone. They stay true while the screen stands.
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function when(at, now, full) {
    var d = new Date(Number(at) || 0), n = new Date(now === undefined ? Date.now() : now);
    var two = function (x) { return ('0' + x).slice(-2); }, time = two(d.getHours()) + ':' + two(d.getMinutes());
    if (d.toDateString() === n.toDateString()) return time;
    var y = new Date(n.getFullYear(), n.getMonth(), n.getDate() - 1);
    var day = d.toDateString() === y.toDateString() ? 'Yesterday' : d.getDate() + ' ' + MONTHS[d.getMonth()] + (d.getFullYear() === n.getFullYear() ? '' : ' ' + d.getFullYear());
    return full ? day + ', ' + time : day;
  }
  function size(n) {
    n = Number(n) || 0;
    return n < 1024 ? n + ' B' : n < 1048576 ? Math.round(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
  }

  // ─── Drawing ───

  var KIND = {
    message: ['message-square', 'Message'], photo: ['image', 'Picture'], file: ['file', 'File'],
    alert: ['bell', 'Alert'], question: ['help-circle', 'Question'], permission: ['shield-alert', 'Permission'],
    report: ['mic', 'Report'], schedule: ['clock', 'Scheduled job'], system: ['info', 'Crundi'],
  };
  var THREAD_IC = { chat: 'message-square', project: 'folder', cru: 'mic', system: 'info' };
  var INLINE = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];

  function make(tag, cls, parent, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    if (parent) parent.appendChild(n);
    return n;
  }
  function icon(name, parent) { var t = make('span'); t.innerHTML = DS() ? DS().ic(name) : ''; if (t.firstChild) parent.appendChild(t.firstChild); }
  function btn(label, ic, cls, parent, run) {
    var b = make('button', 'ds-btn ds-btn--sm' + (cls ? ' ' + cls : ''), parent);
    b.type = 'button';
    icon(ic, b);
    make('span', 'ibx-lab', b, label);
    b.title = label; b.setAttribute('aria-label', label);
    b.addEventListener('click', run);
    return b;
  }
  function ib(ic, label, cls, parent, run) {
    var b = make('button', 'ds-ib' + (cls ? ' ' + cls : ''), parent);
    b.type = 'button';
    b.title = label; b.setAttribute('aria-label', label);
    icon(ic, b);
    b.addEventListener('click', run);
    return b;
  }
  function empty(parent, title, words) { parent.appendChild(DS().empty({ icon: 'mail', title: title, body: words })); }
  function focusIn(el) { var b = el.tagName === 'BUTTON' ? el : el.querySelector('button'); if (b) b.focus({ preventScroll: true }); }
  /** Children of host made to be `list` ([{ key, sig, make() }]), touching only what is new, gone, changed or moved. */
  function keyed(host, list) {
    var had = {}, n, i;
    for (n = host.firstElementChild; n; n = n.nextElementSibling) had[n.__key] = n;
    for (i = 0; i < list.length; i++) {
      var it = list[i], old = had[it.key], el = old;
      if (!old || old.__sig !== it.sig) {
        el = it.make();
        el.__key = it.key; el.__sig = it.sig;
        if (old) { var f = old.contains(document.activeElement); host.replaceChild(el, old); if (f) focusIn(el); }
      }
      delete had[it.key];
      if (host.children[i] !== el) host.insertBefore(el, host.children[i] || null);
    }
    for (var k in had) had[k].remove();
  }

  function mount(root, ctx) {
    var S = {
      threads: [], loaded: false, listErr: '', unread: 0, supported: true,
      key: '', msgs: [], got: false, err: '', more: false, older: false, fresh: {}, focus: '', mark: '', pin: true, seq: 0, timer: 0,
      told: {}, came: {}, any: false,       // what the events of the last moment were about
    };
    var P = null;            // the parts, once drawn

    async function get(path) {
      var r = await ctx.apiFetch(path);
      // 404: a server from before the inbox. 403: a collaborator's page. (One item that is gone is a 404 too: item() asks.)
      if ((r.status === 404 || r.status === 403) && path.indexOf('/api/inbox/threads') === 0) { S.supported = false; counted(); return null; }
      return r.json();
    }
    async function post(path, body) {
      var r = await ctx.apiFetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      var d = await r.json();
      if (d && typeof d.unread === 'number') { S.unread = d.unread; counted(); }
      if (!d || !d.ok) throw new Error((d && d.error) || 'the server answered ' + r.status);
      return d;
    }
    function counted() { ctx.count(S.unread, S.supported); if (P) drawBar(); }
    function thread() { return S.threads.find(function (t) { return t.key === S.key; }) || null; }
    function why(e) { return (e && e.message) || String(e); }

    async function load() {
      var bad = '';
      if (!ctx.allowed()) { counted(); return bad; }
      try {
        var d = await get('/api/inbox/threads');
        if (d && d.ok) { S.threads = d.threads || []; S.unread = d.unread || 0; S.loaded = true; S.listErr = ''; }
        else if (d) throw new Error(d.error || 'no answer');
      } catch (e) { bad = why(e); if (!S.loaded) S.listErr = bad; }      // shown as it was; the next push catches up
      counted();
      if (ctx.visible()) draw();
      return bad;
    }
    // Asked for by hand: what is shown stays, and a failure is said.
    async function refresh() {
      P.again.disabled = true;
      if (S.key && S.got) await loadThread(false);
      var bad = await load();
      P.again.disabled = false;
      if (bad && S.loaded) ctx.toast('Could not refresh the inbox: ' + bad, 'error');
    }

    // The open thread's items, newest first as the server gives them. older: the page before what is shown.
    async function loadThread(older) {
      var key = S.key, seq = older ? S.seq : ++S.seq;
      if (!key || (older && S.older)) return;
      if (older) S.older = true;
      try {
        var last = older && S.msgs.length ? '&before=' + encodeURIComponent(S.msgs[S.msgs.length - 1].id) : '';
        var d = await get('/api/inbox?limit=' + PAGE + '&thread=' + encodeURIComponent(key) + last);
        if (key !== S.key || (!older && seq !== S.seq)) return;
        if (!d || !d.ok) throw new Error((d && d.error) || 'no answer');
        var got = d.items || [], full = got.length >= PAGE;
        if (older) { S.msgs = S.msgs.concat(got); S.more = full; }
        else {
          // Older pages already on screen stay.
          var end = got.length ? got[got.length - 1] : null, at = full ? S.msgs.findIndex(function (x) { return x.id === end.id; }) : -1;
          var rest = at >= 0 ? S.msgs.slice(at + 1) : [];
          if (!rest.length) S.more = full;
          S.msgs = got.concat(rest);
        }
        got.forEach(function (it) { if (!it.read) S.fresh[it.id] = true; });
        S.got = true; S.err = '';
      } catch (e) { if (key === S.key && !S.got) S.err = why(e); else if (older && key === S.key) ctx.toast('Could not load older messages: ' + why(e), 'error'); }
      finally { if (older) S.older = false; }
    }

    async function openThread(key, focusId) {
      S.key = key || ''; S.focus = S.mark = focusId || ''; S.msgs = []; S.fresh = {}; S.more = false; S.got = false; S.err = ''; S.pin = true;
      draw();
      if (!S.key) return;
      await loadThread(false);
      // The one a link named may be older than the first page.
      for (var i = 0; i < 5 && key === S.key && S.focus && S.more && !S.msgs.some(function (x) { return x.id === S.focus; }); i++) await loadThread(true);
      if (key !== S.key) return;
      var t = thread(), unread = t && t.unread;
      if (t && S.got) t.unread = 0;
      draw();
      if (unread && S.got) post('/api/inbox/read', { thread: key }).then(load).catch(function () { /* still unread on the server: the next load says so */ });
    }

    // ─── The screen ───

    function shell() {
      P = {};
      P.root = make('div', 'ds ds-view', root);
      P.bar = make('div', 'ds-bar ibx-bar', P.root);
      make('span', 'ds-bar__t', P.bar, 'Inbox');
      P.sub = make('span', 'ds-t-meta', P.bar);
      make('span', 'ds-bar__sp', P.bar);
      P.all = btn('Mark all read', 'check', 'ds-btn--ghost', P.bar, readAll);
      P.again = ib('refresh', 'Refresh', '', P.bar, refresh);
      P.cols = make('div', 'ds-cols ibx-cols', P.root);
      P.list = make('div', 'ds-cols__list', P.cols);
      P.right = make('div', 'ds-cols__main', P.cols);
      P.head = make('div', 'ds-bar ibx-top', P.right);
      P.conv = make('div', 'ibx-conv', P.right);
      P.conv.tabIndex = -1;
      // Kept at the newest message (or at the one a link named) until the person scrolls away.
      function mine() { S.focus = ''; }
      P.conv.addEventListener('wheel', mine, { passive: true });
      P.conv.addEventListener('touchmove', mine, { passive: true });
      P.conv.addEventListener('keydown', mine);
      P.conv.addEventListener('scroll', function () { if (!S.focus) S.pin = P.conv.scrollHeight - P.conv.scrollTop - P.conv.clientHeight < 40; }, { passive: true });
    }

    function drawBar() {
      var s = S.unread ? S.unread + ' unread' : '';
      if (P.sub.textContent !== s) P.sub.textContent = s;
      if (P.all.hidden !== !S.unread) P.all.hidden = !S.unread;
    }

    function row(t) {
      var n = t.unread > 99 ? '99+' : String(t.unread || '');
      var last = t.last ? plain(t.last.title).split(NL)[0] : '';
      var r = DS().lrow({
        name: t.title, note: t.kind === 'chat' ? t.subtitle : '', sub: last || ' ', quiet: !t.unread, sel: t.key === S.key,
        icon: THREAD_IC[t.kind] || 'mail', rt: [when(t.last && t.last.at)],
        label: t.title + (t.kind === 'chat' && t.subtitle ? ', ' + t.subtitle : '') + (t.unread ? ', ' + t.unread + ' unread' : '') + (last ? ': ' + last : ''),
        onClick: function () { openThread(t.key, ''); P.conv.focus({ preventScroll: true }); },
      });
      r.classList.add('ibx-row');
      if (!t.unread) r.classList.add('ibx-row--read');
      picture(r.querySelector('.ds-lrow__lead'), t);
      var rt = make('span', 'ibx-row__n', r.querySelector('.ds-lrow__rt'));     // there for a read one too: the time keeps its place
      if (t.unread) make('span', 'ds-count', rt, n);
      var box = make('div', 'ibx-item');
      box.appendChild(r);
      var more = ib('more', 'More', 'ds-ib--row ibx-item__more', box, function () { rowMenu(t, 0, 0, more); });
      more.setAttribute('aria-haspopup', 'menu');
      more.setAttribute('aria-label', 'More for ' + t.title);
      box.addEventListener('contextmenu', function (e) { e.preventDefault(); rowMenu(t, e.clientX, e.clientY, null); });
      return box;
    }
    function rowMenu(t, x, y, at) {
      var it = [];
      if (t.kind === 'chat' && t.chatId) it.push({ label: 'Open chat', icon: 'message-square', run: function () { ctx.openChat(t.chatId, t.project); } });
      if (t.unread) it.push({ label: 'Mark read', icon: 'check', run: function () { readThread(t.key); } });
      it.push({ label: 'Delete', icon: 'trash', danger: true, run: function () { deleteThread(t); } });
      DS().menuAt(x, y, it, { title: t.title, trigger: at, align: at ? 'end' : 'start' });
    }
    // A chat's and a project's conversation carry the project's own picture; the project's name beside a chat's says which is which.
    function picture(lead, t) {
      var h = t.project && (t.kind === 'chat' || t.kind === 'project') ? ctx.pic(t) : '';
      if (h) lead.innerHTML = h;
    }

    function drawList() {
      var none = S.threads.length ? '' : !S.supported ? 'old' : S.listErr ? 'err' : S.loaded ? 'none' : 'wait';
      if (none) {
        if (P.list.__none === none + S.listErr) return;
        P.list.textContent = '';
        P.list.__none = none + S.listErr;
        if (none === 'wait') P.list.appendChild(DS().loading());
        else if (none === 'old') empty(P.list, 'This server does not support the inbox', 'Update the server to use it.');
        else if (none === 'err') P.list.appendChild(DS().failed('Could not load the inbox: ' + S.listErr, load));
        else if (none === 'none') empty(P.list, 'Nothing here yet', 'Messages, pictures and files from your chats land here, with questions, alerts and reports.');
        return;
      }
      if (P.list.__none) { P.list.textContent = ''; P.list.__none = ''; }
      var today = new Date().toDateString();
      keyed(P.list, S.threads.map(function (t) {
        return { key: t.key, sig: JSON.stringify([t.title, t.subtitle, t.unread, t.last, t.key === S.key, today, t.project ? ctx.pic(t) : '']), make: function () { return row(t); } };
      }));
    }

    function drawHead(t) {
      var sig = t ? JSON.stringify([t.key, t.title, t.subtitle, t.chatId, !!t.unread, t.project ? ctx.pic(t) : '']) : '';
      if (P.head.__sig === sig) return;
      P.head.__sig = sig;
      P.head.textContent = '';
      P.head.hidden = !t;
      if (!t) return;
      ib('arrow-left', 'Back', 'ds-bar__back', P.head, back);
      var lead = make('span', 'ibx-top__ic', P.head);
      icon(THREAD_IC[t.kind] || 'mail', lead);
      picture(lead, t);
      var tt = make('span', 'ibx-top__t', P.head);
      make('b', '', tt, t.title);
      if (t.kind === 'chat' && t.subtitle) make('span', '', tt, t.subtitle);
      make('span', 'ds-bar__sp', P.head);
      if (t.kind === 'chat' && t.chatId) btn('Open chat', 'message-square', 'ds-btn--ghost', P.head, function () { ctx.openChat(t.chatId, t.project); });
      if (t.unread) btn('Mark read', 'check', 'ds-btn--ghost', P.head, function () { readThread(t.key); });
      btn('Delete', 'trash', 'ds-btn--ghost ds-btn--danger', P.head, function () { deleteThread(t); });
    }

    function message(it, t) {
      var k = KIND[it.kind] || KIND.message;
      var m = make('article', 'ibx-msg' + (it.id === S.mark ? ' is-focus' : ''));
      var h = make('div', 'ibx-mh', m);
      var ic = make('span', 'ibx-mh__ic' + (/^(alert|question|permission)$/.test(it.kind) ? ' is-warn' : ''), h);
      ic.title = k[1]; ic.setAttribute('role', 'img'); ic.setAttribute('aria-label', k[1]);
      icon(k[0], ic);
      make('span', 'ibx-mh__t', h, plain(it.title));
      if (S.fresh[it.id]) { var dot = make('span', 'ds-dot ds-dot--unread', h); dot.title = 'New'; }
      var at = make('time', 'ibx-mh__at', h, when(it.at, undefined, true));
      ib('copy', 'Copy', 'ds-ib--row', h, function (e) { ctx.copy(whole(it)); e.currentTarget.focus({ preventScroll: true }); });
      ib('trash', 'Delete', 'ds-ib--row', h, function () { deleteMessage(it); });
      if (it.text) words(make('div', 'ibx-text ds-md', m), it.text);
      media(it, m);
      var chat = /^\/chat\/([\w-]+)\/?$/.exec(it.link || '');
      if (it.link && !(chat && t && t.kind === 'chat')) {      // a chat's conversation has it once, over them all
        btn(chat ? 'Open chat' : 'Open', chat ? 'message-square' : 'external-link', 'ibx-open', m, function () { if (chat) ctx.openChat(chat[1], it.project); else ctx.openLink(it.link); });
      }
      return m;
    }
    // Claude's words as the chat draws them (its own safe renderer); a file path is only words here, so choosing it opens nothing.
    function words(el, text) {
      var md = window.CrundiChat && window.CrundiChat.md;
      if (!md) { el.classList.remove('ds-md'); el.classList.add('ibx-text--raw'); el.textContent = text; return; }
      el.innerHTML = md(text);
      el.querySelectorAll('.cc-path').forEach(function (n) { var s = make(n.tagName === 'A' ? 'span' : 'code', '', null, n.textContent); n.replaceWith(s); });
      el.querySelectorAll('.cc-precopy').forEach(function (n) { n.remove(); });
    }
    function media(it, m) {
      if (!it.media || !it.media.length) return;
      var box = make('div', 'ibx-media', m);
      it.media.forEach(function (f) {
        var a;
        if (f.url && INLINE.indexOf(f.mime) >= 0) {
          a = make('a', 'ibx-img', box); a.href = ctx.mediaUrl(f); a.target = '_blank'; a.rel = 'noopener';
          a.addEventListener('click', function (e) {
            if (!ctx.picture || e.ctrlKey || e.metaKey || e.shiftKey) return;
            e.preventDefault();
            ctx.picture(f);
          });
          var im = make('img', '', a); im.alt = f.name; im.src = ctx.mediaUrl(f);
          if (!im.complete) im.addEventListener('load', function () { if (S.pin || S.focus) place(); }, { once: true });
          return;
        }
        a = make(f.url ? 'a' : 'div', 'ibx-file' + (f.url ? '' : ' is-gone'), box);
        icon('file', a);
        make('span', 'ibx-file__n', a, f.name).title = f.name;
        make('span', 'ibx-file__s', a, f.url ? size(f.size) : 'Not kept');
        if (!f.url) return;
        icon('download', a);
        a.href = ctx.mediaUrl(f, true); a.setAttribute('download', f.name);
        a.addEventListener('click', function (e) {
          if (!ctx.download || e.ctrlKey || e.metaKey || e.shiftKey) return;
          e.preventDefault();
          ctx.download({ url: f.url + (f.url.indexOf('?') < 0 ? '?' : '&') + 'download=1', name: f.name, size: f.size });
        });
      });
    }
    function place() {
      var f = S.focus && P.conv.querySelector('.is-focus');
      if (f) f.scrollIntoView({ block: 'center' });
      else if (S.pin) P.conv.scrollTop = P.conv.scrollHeight;
    }

    function drawConv(t) {
      var c = P.conv, state = !t ? (S.threads.length ? 'choose' : 'blank') : S.err ? 'err' + S.err : !S.got ? 'wait' : '';
      if (state || c.__key !== S.key) {
        if (state && c.__state === state && c.__key === S.key) return;
        c.textContent = ''; c.__state = state; c.__key = S.key;
        if (state === 'wait') c.appendChild(DS().loading());
        else if (state === 'choose') empty(c, 'Choose a conversation to read it', '');
        else if (S.err && t) c.appendChild(DS().failed('Could not load this conversation: ' + S.err, function () { return openThread(S.key, S.focus); }));
        if (state) return;
      }
      if (c.__state) { c.textContent = ''; c.__state = ''; }
      var fromEnd = c.scrollHeight - c.scrollTop;
      var today = new Date().toDateString();
      var list = S.msgs.slice().reverse().map(function (it) {
        return { key: it.id, sig: JSON.stringify([it.title, it.text, it.at, it.kind, it.link, it.media, !!S.fresh[it.id], it.id === S.mark, today]), make: function () { return message(it, t); } };
      });
      if (S.more) list.unshift({ key: 'older', sig: '', make: function () { var b = btn('Show older', 'chevron-up', 'ds-btn--ghost ibx-more', null, showOlder); return b; } });
      keyed(c, list);
      if (S.pin || S.focus) place(); else if (S.grew) c.scrollTop = c.scrollHeight - fromEnd;    // older ones came in above: what is read stays put
      S.grew = false;
    }

    function draw() {
      if (!P) shell();
      var t = thread();
      if (S.key && !t && S.loaded) S.key = '';
      P.cols.classList.toggle('is-open', !!t);
      drawBar(); drawList(); drawHead(t); drawConv(t);
    }

    // ─── What it does ───

    function showOlder() { S.focus = ''; S.pin = false; loadThread(true).then(function () { S.grew = true; draw(); }); }
    function readAll() {
      S.threads.forEach(function (t) { t.unread = 0; });
      S.unread = 0; counted(); draw();
      post('/api/inbox/read', { all: true }).catch(function (e) { ctx.toast('Could not mark them read: ' + why(e), 'error'); }).then(load);
    }
    function readThread(key) { post('/api/inbox/read', { thread: key }).catch(function (e) { ctx.toast('Could not mark it read: ' + why(e), 'error'); }).then(load); }
    function deleteThread(t) {
      DS().ask({ title: 'Delete this conversation?', body: t.count === 1 ? 'Its one message leaves the inbox, with any pictures and files.' : 'All ' + t.count + ' messages in it leave the inbox, with their pictures and files.', confirm: 'Delete', danger: true }, {
        icon: 'trash',
        onOk: async function () { await post('/api/inbox/delete', { thread: t.key }); if (S.key === t.key) { S.key = ''; S.msgs = []; } await load(); },
      });
    }
    function deleteMessage(it) {
      DS().ask({ title: 'Delete this message?', body: it.media && it.media.length ? 'It leaves the inbox, with what is attached.' : 'It leaves the inbox.', confirm: 'Delete', danger: true }, {
        icon: 'trash',
        onOk: async function () { await post('/api/inbox/delete', { ids: [it.id] }); S.msgs = S.msgs.filter(function (x) { return x.id !== it.id; }); await load(); },
      });
    }
    /** One screen at a time: from a conversation to the list. True when there was one to leave. */
    function back() {
      var b = P && P.head.querySelector('.ds-bar__back');
      if (!S.key || !b || !b.offsetParent) return false;
      var key = S.key;
      S.key = ''; S.focus = ''; S.seq++;
      draw();
      for (var n = P.list.firstElementChild; n; n = n.nextElementSibling) if (n.__key === key) { focusIn(n); break; }
      return true;
    }

    /** The inbox came in front; with an id, at that message's conversation, scrolled to it. */
    async function open(id) {
      draw();
      await load();
      if (!id) return;
      try {
        var d = await get('/api/inbox/' + encodeURIComponent(id));
        if (d && d.ok && d.item) await openThread(d.item.thread, d.item.id);
        else ctx.toast('That message is no longer in the inbox');
      } catch (e) { /* stays on the list */ }
    }

    function event(d) {
      if (typeof d.unread === 'number') { S.unread = d.unread; counted(); }
      // Gathered: one answer can change several items at once, in several conversations. An event that names none is about any.
      if (d.thread) S.told[d.thread] = true; else S.any = true;
      if (d.item && d.item.thread) S.came[d.item.thread] = true;
      clearTimeout(S.timer);
      S.timer = setTimeout(async function () {
        var told = S.told, came = S.came, any = S.any;
        S.told = {}; S.came = {}; S.any = false;
        if (ctx.visible() && S.key && S.got && (any || told[S.key])) {
          await loadThread(false);
          // Arriving in the conversation being read: read.
          if (came[S.key] && document.visibilityState === 'visible') await post('/api/inbox/read', { thread: S.key }).catch(function () { /* the next load says so */ });
        }
        await load();
      }, 150);
    }

    return {
      load: load, open: open, event: event, back: back,
      get unread() { return S.unread; },
      get supported() { return S.supported; },
    };
  }

  window.CrundiInbox = { mount: mount, plain: plain, whole: whole, when: when };
})();
