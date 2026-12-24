/**
 * crundi-mindmap.js — the Mindmap tab (docs/build/redesign-7c.md, 3.2), on the design system (src/design-system/mindmap.css).
 * Every key and gesture is listed in docs/design-system.md, Patterns, Mindmap; the help sheet here says the same.
 *
 *   CrundiMindmap.mount(host, opts) -> { root, load(), nodes(), flash(id, open), help(), mediaChanged(), back(), destroy() }
 *   opts: apiFetch(url, init), projects() -> [{ alias, name }], project() -> the open project's alias,
 *         toast(words, kind), onNodes(nodes) (each time the map's ideas change, for the page's own use),
 *         draggable(el, { onStart, onMove(x, y), onEnd(commit) }) (the page's drag: 6 px, or a 320 ms hold on touch),
 *         dropTarget(x, y) -> a chat or terminal under the point, dropRef(target, id) (puts the idea's reference there),
 *         openCard(project, taskId, todoId) (the linked card on its board), openMapMedia() (the map's own media),
 *         attachMedia(id) (attach to one idea), openViewer(items, index) (the shared media viewer), flashEl(el).
 *
 * The map: ideas in columns by depth, each parent in the middle of its own ideas, lines from a parent to each of them,
 * and a dashed "add idea" box under every open idea. Drawn again node by node: an idea that is still there stays the
 * same element, so a box being typed in keeps its caret, and only what changed is written. Pan is the canvas's own
 * scroll; zoom is one transform on the layer the ideas sit on. Nothing runs while it is still: no timer, no frame loop.
 */
(function () {
  'use strict';

  var PAD = 24;
  function D() { return window.CrundiDS; }
  function el(tag, cls, parent, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    if (parent) parent.appendChild(n);
    return n;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  // Writes only what differs: the same answer twice changes nothing in the page (not even an attribute set again).
  function setHidden(n, v) { if (n.hidden !== !!v) n.hidden = !!v; }
  function setAttr(n, a, v) { v = String(v); if (n.getAttribute(a) !== v) n.setAttribute(a, v); }
  function setCls(n, c, on) { if (n.classList.contains(c) !== !!on) n.classList.toggle(c, !!on); }
  function setStyle(n, k, v) { if (n.style[k] !== v) n.style[k] = v; }
  // A CrundiDS.field's control: the box itself for an area.
  function ctl(f) { return f.input || (f.tagName === 'TEXTAREA' ? f : f.querySelector('textarea, input')); }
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
    el('span', 'mm-lbl', b, label);
    if (onClick) b.addEventListener('click', onClick);
    return b;
  }
  function esc(s) { return String(s === undefined || s === null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function trunc(s, m) { s = String(s || ''); return s.length > m ? s.slice(0, m - 1) + '…' : s; }
  function plural(n, one) { return n + ' ' + one + (n === 1 ? '' : 's'); }
  function touchy() { return !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches); }
  function phone() { return !!(window.matchMedia && window.matchMedia('(max-width: 640px)').matches); }
  function ago(iso) {
    var t = Date.parse(iso || '');
    if (!isFinite(t)) return '';
    var s = Math.max(0, (Date.now() - t) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + ' min ago';
    if (s < 86400) return Math.floor(s / 3600) + ' h ago';
    if (s < 86400 * 30) return plural(Math.floor(s / 86400), 'day') + ' ago';
    return D().dateText(t, { clock: false, today: true });
  }
  var STATUS = { backlog: 'Backlog', todo: 'To do', in_progress: 'In progress', done: 'Done' };

  // ─── The help's small pictures: boxes in columns (depth) and rows, the lines between them, one marked ───
  function diagram(boxes, links, note) {
    var CW = 92, RH = 30, BW = 74, BH = 20, P = 6;
    var cols = Math.max.apply(null, boxes.map(function (b) { return b[0]; })) + 1;
    var rows = Math.max.apply(null, boxes.map(function (b) { return b[1]; })) + 1;
    var W = P * 2 + (cols - 1) * CW + BW, H = P * 2 + (rows - 1) * RH + BH;
    var bx = function (b) { return P + b[0] * CW; }, by = function (b) { return P + b[1] * RH; };
    var g = '';
    links.forEach(function (l) {
      var a = boxes[l[0]], b = boxes[l[1]];
      var x1 = bx(a) + BW, y1 = by(a) + BH / 2, x2 = bx(b), y2 = by(b) + BH / 2, m = (x1 + x2) / 2;
      g += '<path class="mm-dia__l' + (l[2] ? ' mm-dia__l--dash' : '') + '" d="M' + x1 + ',' + y1 + ' C' + m + ',' + y1 + ' ' + m + ',' + y2 + ' ' + x2 + ',' + y2 + '"/>';
    });
    boxes.forEach(function (b) {
      var kind = b[3] || '';
      g += '<rect class="mm-dia__b' + (kind ? ' mm-dia__b--' + kind : '') + '" x="' + bx(b) + '" y="' + by(b) + '" width="' + BW + '" height="' + BH + '" rx="6"/>'
        + '<text class="mm-dia__w' + (kind ? ' mm-dia__w--on' : '') + '" x="' + (bx(b) + BW / 2) + '" y="' + (by(b) + BH / 2 + 3.5) + '" text-anchor="middle">' + esc(b[2]) + '</text>';
    });
    return '<div class="mm-dia"><svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="' + esc(note) + '">' + g + '</svg><div class="mm-dia__note">' + esc(note) + '</div></div>';
  }

  // The help's rows: [keys, what it does, picture]. Keys: 'Ctrl+Enter' (one combination), or a word in quotes.
  function helpRows() {
    var T = [[0, 1, 'Trip'], [1, 0, 'Flights'], [1, 1, 'Hotel']];
    return [
      ['Touch', [
        ['"Tap"', 'Select an idea: its actions show in the bar at the foot (Edit, Add under it, Details, Fold, Move, Delete).', ''],
        ['"Tap again"', 'Edit the selected idea where it is. Tap elsewhere to save.', ''],
        ['"Hold, then drag"', 'Move an idea: onto another to put it under it, onto an edge to put it before or after, onto empty map for the top level, onto a chat or terminal for its reference.', ''],
        ['"Pinch"', 'Zoom around your fingers. The buttons at the corner zoom in, out, and fit the whole map.', ''],
        ['"add idea"', 'The dashed box under an idea starts a new idea under it. While typing, the two buttons in the box save and start the next one at its level, or one under it.', ''],
      ]],
      ['Adding ideas', [
        ['"Add idea"', 'Start a new top-level idea, typed in place. A dashed "add idea" box starts one under that idea.', ''],
        ['Enter', 'Save it and stop adding. The idea stays selected.', ''],
        ['Ctrl+Enter', 'Save it and start the next idea at the same level.',
          diagram(T.concat([[1, 2, 'next idea', 'new']]), [[0, 1], [0, 2], [0, 3, 1]], 'You typed "Hotel" and pressed Ctrl+Enter: the next box opens below it, under the same parent.')],
        ['Tab', 'Save it and start an idea nested under it.',
          diagram(T.concat([[2, 1, 'nested idea', 'new']]), [[0, 1], [0, 2], [2, 3, 1]], 'You typed "Hotel" and pressed Tab: the next box opens one level in, under "Hotel".')],
        ['Shift+Tab', 'Save it and start an idea one level out, beside its parent. From the top level, a new top-level idea.',
          diagram([[0, 0, 'Trip'], [1, 0, 'Hotel'], [2, 0, 'Near beach'], [1, 1, 'next idea', 'new']], [[0, 1], [1, 2], [0, 3, 1]], 'You typed "Near beach" and pressed Shift+Tab: the next box steps back out, beside "Hotel".')],
        ['Shift+Enter', 'A new line inside the idea.', ''],
        ['Esc', 'Close the box without saving what is in it. Clicking elsewhere does the same.', ''],
      ]],
      ['Editing', [
        ['"Click"', 'Edit the idea where it is. It opens to about seven lines, then scrolls.', ''],
        ['Enter', 'Save the edit and stop. Clicking elsewhere saves it too.', ''],
        ['Ctrl+Enter', 'Save the edit and start the next idea at the same level, as when adding.', ''],
        ['Esc', 'Throw the edit away; the idea reads as it did.', ''],
        ['Tab|Shift+Tab', 'Save the edit and carry on adding: nested under it, or one level out.', ''],
        ['"Double-click"', 'Open the details beside the map: notes, the link to a task, media, move, delete.', ''],
      ]],
      ['Moving about', [
        ['Ctrl+Shift+Up|Ctrl+Shift+Down', 'The idea above or below on the same level, carrying on into the next parent when one runs out.',
          diagram([[0, 0, 'Trip'], [1, 0, 'Hotel', 'held'], [0, 1, 'Work'], [1, 1, 'Budget', 'new']], [[0, 1], [2, 3]], 'From "Hotel", Ctrl+Shift+Down goes to "Budget": the next idea on that level, though it belongs to "Work".')],
        ['Ctrl+Shift+Left', 'Its parent.', ''],
        ['Ctrl+Shift+Right', 'The middle idea under it (the earlier of the two middles when there is an even number); a folded idea unfolds.',
          diagram([[0, 1, 'Trip', 'held'], [1, 0, 'Flights'], [1, 1, 'Hotel', 'new'], [1, 2, 'Visa']], [[0, 1], [0, 2], [0, 3]], 'From "Trip", Ctrl+Shift+Right lands on "Hotel", the middle of its three.')],
        ['Enter', 'With an idea selected: edit it. Enter again saves. While editing, Ctrl+Shift and an arrow saves and takes the editing with you.', ''],
        ['Ctrl+Enter|Tab|Shift+Tab', 'With an idea selected and nothing being typed, these start a new idea as they do while typing: at its level, nested under it, or one level out.', ''],
        ['Esc', 'Let go of the selection. A click anywhere that is not an idea does the same.', ''],
        ['Delete', 'With an idea selected: its edge turns red and says what would go. Press Delete again within 3 seconds to delete the idea and everything under it. Any other key or a click cancels.',
          diagram([[0, 0, 'Trip'], [1, 0, 'Hotel', 'held'], [2, 0, 'Near beach'], [1, 1, 'Visa']], [[0, 1], [1, 2], [0, 3]], 'With "Hotel" selected, Delete twice removes "Hotel" and "Near beach". "Visa" stays.')],
      ]],
      ['Moving ideas', [
        ['"Drag onto an idea"', 'It becomes a child of that idea.',
          diagram([[0, 0, 'Trip'], [1, 0, 'Hotel'], [0, 1, 'Visa', 'held'], [1, 1, 'Visa', 'new']], [[0, 1], [0, 3, 1]], 'Drop "Visa" on the middle of "Trip": it moves under "Trip".')],
        ['"Drag to the edge of an idea"', 'Dropped on the top or bottom edge of an idea, it goes just before or after it. A gap opens where it will land.',
          diagram([[0, 1, 'Trip'], [1, 0, 'Visa', 'new'], [1, 1, 'Flights'], [1, 2, 'Hotel']], [[0, 1, 1], [0, 2], [0, 3]], 'Drop "Visa" on the top edge of "Flights": it becomes the one before it.')],
        ['"Drag onto empty map"', 'It becomes a top-level idea.', ''],
        ['"Drag onto a chat or terminal"', 'Puts a reference to the idea in the message.', ''],
        ['"Move"', 'In the details: move it up or down, make it a top-level idea, or put it under another idea.', ''],
      ]],
      ['Looking around', [
        ['Ctrl+Scroll|"pinch"', 'Zoom, around the pointer.', ''],
        ['Ctrl++|Ctrl+−', 'Zoom in or out, about the middle of the map (also while typing).', ''],
        ['"Fit"', 'Zoom so the whole map is in view.', ''],
        ['+|−', 'With an idea selected: + unfolds what is under it, − folds it away.', ''],
        ['"Fold button"', 'The small button on an idea folds or unfolds what is under it; folded, it says how many are under it.',
          diagram([[0, 0, 'Trip  2', 'held'], [1, 0, 'Flights'], [1, 1, 'Hotel']], [[0, 1, 1], [0, 2, 1]], 'Folded, "Trip" keeps its ideas but hides them until you unfold it.')],
        ['"Hover"', 'Shows the whole of a long idea.', ''],
        ['"Filter ideas"', 'Lights up the ideas that match (their text, notes or linked task) and dims the rest; the count says how many.', ''],
        ['"Projects"', 'Hide the ideas of a project (and everything under them); "N hidden" says how many are out of view, Show all brings them back.', ''],
        ['"Show finished"', 'Off: ideas linked to a card in Done, or to a ticked subtask, are hidden with what is under them.', ''],
      ]],
    ];
  }
  function keysHtml(k) {
    return k.split('|').map(function (one) {
      if (one.charAt(0) === '"') return '<span class="mm-hk__w">' + esc(one.replace(/"/g, '')) + '</span>';
      var parts = one === 'Ctrl++' ? ['Ctrl', '+'] : one.split('+');
      return '<span class="mm-hk__c">' + parts.map(function (x) { return '<kbd class="ds-kbd">' + esc(x) + '</kbd>'; }).join('<span class="mm-hk__p">+</span>') + '</span>';
    }).join('<span class="mm-hk__or">or</span>');
  }

  function mount(host, opts) {
    opts = opts || {};
    var api = function (url, init) { return opts.apiFetch ? opts.apiFetch(url, init) : fetch(url, init); };
    var toast = function (t, k) { if (opts.toast) opts.toast(t, k); };
    var projects = function () { return (opts.projects && opts.projects()) || []; };
    var projName = function (k) { if (!k) return 'General'; var p = projects().find(function (x) { return x.alias === k; }); return (p && p.name) || k; };

    // ─── State ───
    var nodes = [], loaded = false, failedOnce = null;
    var collapsed = {}, savedCollapsed = null;
    var hidden = {};                // project keys switched off ('' is General)
    var showDone = true;
    var query = '';
    var zoom = 1, zoomInit = false, baseW = 0, baseH = 0;
    var sel = '', anchor = '', active = false;
    var draft = null, dropAt = null;
    var saving = 0, tmpSeq = 0, saveChain = Promise.resolve();
    var kept = {};                  // words the server would not take, by idea: { text, err }. They stay on the map until it does
    var turns = {};                 // edits on their way, by idea: { n, text, last }
    var realId = {};
    var edit = null;
    var delArmed = '', delT = 0;
    var lastDrag = 0, lifted = '', click = { id: '', at: 0, timer: 0 };   // lifted: the idea being dragged, kept lifted through a redraw
    var detailId = '', detailEditing = false, strip = null, sheet = null;
    var loadLater = false;          // a load that came while an idea was being dragged: read once it is let go
    var sayFail = null;             // the line over a map that could not be read again
    var goT = 0;                    // the filter going to a match, once the typing rests

    // ─── The frame ───
    var root = el('div', 'ds ds-view mm');
    host.appendChild(root);
    var bar = el('div', 'ds-bar mm-bar', root);
    var search = D().search({ placeholder: 'Filter ideas…', onInput: function (v) { setQuery(v); } });
    var count = el('span', 'mm-count ds-mono', null);
    count.hidden = true;
    count.setAttribute('aria-live', 'polite');
    var filterBtn = btn('All projects', 'filter', 'mm-filter', function () { openFilter(); });
    filterBtn.setAttribute('aria-haspopup', 'menu');
    // The same as an icon button, where the bar is narrow (mindmap.css).
    var filterIb = ib('filter', 'All projects', 'mm-filter mm-filter--ic', function () { openFilter(); });
    filterIb.setAttribute('aria-haspopup', 'menu');
    var fin = el('label', 'mm-fin');
    var finSw = el('button', 'ds-switch', fin);
    finSw.type = 'button';
    finSw.setAttribute('role', 'switch');
    finSw.setAttribute('aria-checked', 'true');
    el('span', 'ds-switch__knob', finSw);
    el('span', 'mm-fin__t', fin, 'Show finished');
    finSw.addEventListener('click', function () { setShowDone(!showDone); });
    var mediaB = btn('Media', 'images', 'mm-wide', function () { if (opts.openMapMedia) opts.openMapMedia(); });
    var zoomOut = ib('zoom-out', 'Zoom out', 'mm-wide', function () { zoomBy(1 / 1.2); });
    var zoomIn = ib('zoom-in', 'Zoom in', 'mm-wide', function () { zoomBy(1.2); });
    var fitB = ib('fit', 'Fit the map', 'mm-wide', function () { fit(); });
    var helpB = ib('help-circle', 'Mindmap shortcuts', 'mm-wide', function () { openHelp(); });
    var moreB = ib('more', 'More', 'mm-narrow', function () { openMore(); });
    moreB.setAttribute('aria-haspopup', 'menu');
    var addB = btn('Add idea', 'plus', 'ds-btn--primary mm-add', function () { startDraft(null, null); });
    // The tab's name, shown on the phone only (ds-bar__t), as every tab.
    var title = el('span', 'ds-bar__t', null, 'Mindmap');
    // How many ideas are out of view: in the bar's meta where it fits (wide), else the line under the bar.
    var hid = el('span', 'mm-hid');
    hid.hidden = true;
    var hidT = el('span', 'ds-bar__meta mm-hid__t', hid);
    hid.appendChild(btn('Show all', '', 'ds-btn--ghost', function () { hidden = {}; setShowDone(true); }));
    [title, search, count, filterBtn, fin, hid, el('span', 'ds-bar__sp'), mediaB, zoomOut, zoomIn, fitB, helpB, moreB, addB].forEach(function (n) { bar.appendChild(n); });

    var note = el('div', 'mm-note', root);
    note.hidden = true;
    bar.insertBefore(filterIb, fin);
    var noteT = el('span', 'mm-note__t', note);
    var noteAll = btn('Show all', '', 'ds-btn--ghost', function () { hidden = {}; setShowDone(true); });
    note.appendChild(noteAll);

    var body = el('div', 'mm-body', root);
    var canvas = el('div', 'mm-canvas', body);
    canvas.tabIndex = -1;
    canvas.setAttribute('aria-label', 'Mind map');
    var inner = el('div', 'mm-inner', canvas);
    var scale = el('div', 'mm-scale', inner);
    var edges = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    edges.setAttribute('class', 'mm-edges');
    scale.appendChild(edges);
    var emptyBox = el('div', 'mm-empty', body);
    emptyBox.hidden = true;
    // The phone's zoom buttons, at the canvas's corner (the bar has no room for them there).
    var zbox = el('div', 'mm-zoom', body);
    [ib('zoom-in', 'Zoom in', '', function () { zoomBy(1.2); }), ib('zoom-out', 'Zoom out', '', function () { zoomBy(1 / 1.2); }), ib('fit', 'Fit the map', '', function () { fit(); })].forEach(function (b) { zbox.appendChild(b); });
    var side = el('aside', 'mm-side', body);
    side.hidden = true;
    body.appendChild(zbox);                  // after the column, so the stylesheet keeps it at the map's corner beside it
    side.setAttribute('aria-label', 'Idea');
    // The selected idea's actions on a touch screen: a 44 bar at the foot.
    var act = el('div', 'mm-act', root);
    act.hidden = true;
    act.setAttribute('role', 'toolbar');
    act.setAttribute('aria-label', 'The selected idea');

    // ─── Helpers over the ideas ───
    function byIdMap() { var m = {}; nodes.forEach(function (n) { m[n.id] = n; }); return m; }
    function find(id) { for (var i = 0; i < nodes.length; i++) if (nodes[i].id === id) return nodes[i]; return null; }
    function kidsOf(id) { return nodes.filter(function (x) { return x.parentId === id; }); }
    function under(id) {
      var gone = {}, n = 0, grew = true;
      gone[id] = true;
      while (grew) { grew = false; nodes.forEach(function (x) { if (x.parentId && gone[x.parentId] && !gone[x.id]) { gone[x.id] = true; n++; grew = true; } }); }
      return { set: gone, n: n };
    }
    function finished(n) {
      var i = n.linkedTaskInfo;
      if (!n.linkedTask || !i || i.missing) return false;
      return i.kind === 'todo' ? !!i.done : i.status === 'done';
    }
    // A link in words, also of a card or subtask in the trash.
    function linkWords(li) {
      if (li.kind === 'todo') return 'Subtask ' + (li.done ? 'done' : 'open') + ': ' + (li.text || '') + ' · in ' + (li.taskTitle || '') + (li.deleted ? ', deleted' : '');
      return 'Kanban: ' + (li.project ? projName(li.project) : '') + ' · ' + (li.title || '') + ' [' + (STATUS[li.status] || li.status || '') + (li.deleted ? ', deleted' : '') + ']';
    }
    // Out of view: its project (or an idea's above it) is switched off, or it is finished and those are hidden.
    function passes(n, m) {
      var cur = n, seen = {};
      while (cur && !seen[cur.id]) {
        seen[cur.id] = true;
        if (hidden[cur.effectiveProject || '']) return false;
        if (!showDone && finished(cur)) return false;
        cur = cur.parentId ? m[cur.parentId] : null;
      }
      return true;
    }
    function matches(n, q) {
      if ((n.text || '').toLowerCase().indexOf(q) >= 0) return true;
      if ((n.notes || []).join(' ').toLowerCase().indexOf(q) >= 0) return true;
      var i = n.linkedTaskInfo;
      return !!(i && ((i.title || '') + ' ' + (i.text || '') + ' ' + (i.taskTitle || '') + ' ' + (i.project ? i.project + ' ' + projName(i.project) : '')).toLowerCase().indexOf(q) >= 0);
    }
    function nodeEl(id) { return id ? scale.querySelector(':scope > .mm-node[data-node="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]') : null; }
    function emit() { if (opts.onNodes) opts.onNodes(nodes); }

    // ─── Loading and saving ───
    function post(payload) {
      return api('/api/mindmap', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
        .then(function (r) { return D().answer(r, 'the mind map'); })
        .then(function (d) { return d.ok ? d : { ok: false, error: d.error || 'The server did not say why' }; })
        .catch(function (e) { return { ok: false, error: (e && e.message) || 'The server did not answer' }; });
    }
    /** post, saying what went wrong: "Could not move the idea: <reason>". */
    function send(payload, what) {
      return post(payload).then(function (d) { if (!d.ok) toast('Could not ' + what + ': ' + d.error, 'error'); return d; });
    }
    // One idea's edits go one after the other, so an older one never arrives last; until they have, a list that comes
    // does not bring the older words back.
    function inTurn(id, text, payload) {
      var t = turns[id] || (turns[id] = { n: 0, last: Promise.resolve() });
      t.n++; t.text = text;
      t.last = t.last.then(function () { return post(payload); }).then(function (d) { if (!--t.n) delete turns[id]; return d; });
      return t.last;
    }
    // An idea's words, saved. Refused, they stay on the map, marked "Not saved", and are asked for again by a press on that
    // mark or by editing the idea again; a reload lays them over what the server has.
    function saveText(id, text) {
      return inTurn(id, text, { action: 'updateNode', id: id, text: text }).then(function (d) {
        // Newer words of it are on their way: theirs is the answer that counts.
        if (turns[id]) return;
        if (d.ok) delete kept[id];
        else {
          kept[id] = { text: text, err: d.error };
          // Marked now: with the server out of reach, no list comes that would bring the mark.
          var n = find(id);
          if (n) { n.text = text; n.unsaved = d.error; draw(); }
          toast('Could not save the idea: ' + d.error, 'error');
        }
        return load();
      });
    }
    function withKept(list) {
      var have = {};
      list.forEach(function (n) { have[n.id] = n; });
      for (var id in kept) {
        if (have[id]) { have[id].text = kept[id].text; have[id].unsaved = kept[id].err; } else delete kept[id];
      }
      for (var t in turns) if (have[t]) have[t].text = turns[t].text;
      // New ideas the server has not taken yet: still on the map, where they hang. The idea above one deleted meanwhile:
      // it hangs from the nearest that is still there, or stands at the top, and is still not saved.
      var old = byIdMap(), fresh = nodes.filter(function (n) { return n.pending && !have[n.id]; });
      fresh.forEach(function (n) { have[n.id] = n; });
      fresh.forEach(function (n) {
        var up = n.parentId;
        while (up && !have[up]) up = old[up] ? old[up].parentId : null;
        n.parentId = up || null;
        list.push(n);
      });
      return list;
    }
    function retry(id) {
      var n = find(id); if (!n || !n.unsaved) return;
      if (n.pending) { resend(); return; }
      saveText(id, n.text);
    }
    function load() {
      // Ideas typed a moment ago and still on their way are not in what the server would send back: reloading now
      // would make them vanish and come back. Wait for them (see commitDraft).
      // The last of them loads. An idea in the hand is not redrawn under it either (see layout, F43).
      if (saving > 0) return Promise.resolve();
      if (lifted) { loadLater = true; return Promise.resolve(); }
      return api('/api/mindmap').then(function (r) { return D().answer(r, 'the mind map'); }).then(function (d) {
        if (!d.ok || !d.mindmap || !Array.isArray(d.mindmap.nodes)) throw new Error(d.error || 'The server did not say why');
        if (saving > 0) return;
        if (lifted) { loadLater = true; return; }
        nodes = withKept(d.mindmap.nodes);
        loaded = true; failedOnce = null;
        sayAgain(null);
        emit();
        draw();
      }).catch(function (e) {
        // A map that is there stays: a line over it says it is not the newest.
        if (loaded) { sayAgain(e); return; }
        failedOnce = e || new Error('');
        draw();
      });
    }
    function sayAgain(e) {
      if (sayFail) { root.removeChild(sayFail); sayFail = null; }
      if (!e) return;
      sayFail = D().notLoaded('the mind map', e.missing ? e.message : e, load, { again: true });
      sayFail.classList.add('mm-fail');
      root.insertBefore(sayFail, body);
    }

    // ─── Drawing ───
    function draw() {
      drawBar();
      var none = !nodes.length && !draft;
      setHidden(emptyBox, !none && !failedOnce);
      setHidden(canvas, none || !!failedOnce);
      setHidden(zbox, none || !!failedOnce);
      if (failedOnce || none) {
        var esig = failedOnce ? 'f' + failedOnce.message : loaded ? 'e' : 'l';
        if (emptyBox._sig === esig) { drawAct(); drawSide(); return; }
        emptyBox._sig = esig;
        clear(emptyBox);
        if (failedOnce) emptyBox.appendChild(D().notLoaded('the mind map', failedOnce, load, { icon: 'mindmap' }));
        else if (loaded) emptyBox.appendChild(D().empty({ icon: 'mindmap', title: 'No ideas yet', body: 'Add one, or use “Brainstorm in the Mind map” on a Kanban card to extend a task here.', actions: [{ label: 'Add idea', icon: 'plus', primary: true, run: function () { startDraft(null, null); } }] }));
        else emptyBox.appendChild(D().loading('Loading the mind map'));
        drawAct();
        drawSide();
        return;
      }
      emptyBox._sig = '';
      layout();
      drawAct();
      drawSide();
    }

    function drawBar() {
      var keys = {}, real = 0;
      nodes.forEach(function (n) { keys[n.effectiveProject || ''] = true; });
      Object.keys(keys).forEach(function (k) { if (k) real++; });
      setHidden(filterBtn, !real);
      setHidden(filterIb, !real);
      var all = Object.keys(keys), off = all.filter(function (k) { return hidden[k]; }).length;
      var words = off ? (all.length - off) + ' of ' + all.length + ' projects' : 'All projects';
      var lbl = filterBtn.querySelector('.mm-lbl');
      if (lbl.textContent !== words) lbl.textContent = words;
      [filterBtn, filterIb].forEach(function (b) { setCls(b, 'is-on', !!off); setAttr(b, 'title', 'Projects: ' + words); });
      setAttr(filterIb, 'aria-label', 'Projects: ' + words);
      setAttr(finSw, 'aria-checked', showDone ? 'true' : 'false');
      // How many ideas are out of view, and the way back.
      var m = byIdMap(), out = nodes.filter(function (n) { return !passes(n, m); }).length;
      setHidden(note, !out);
      setHidden(hid, !out);
      var t = plural(out, 'idea').replace(/ideas?$/, out === 1 ? 'idea hidden' : 'ideas hidden');
      if (noteT.textContent !== t) noteT.textContent = t;
      if (hidT.textContent !== t) hidT.textContent = t;
    }

    function layout() {
      var narrow = phone();
      var COL_W = narrow ? 200 : 235, NODE_W = narrow ? 168 : 180, GAP = narrow ? 16 : 14, MIN_H = 40;
      var all = byIdMap();
      var shown = nodes.filter(function (n) { return passes(n, all); });
      var m = {}; shown.forEach(function (n) { m[n.id] = n; });
      var children = {}, roots = [];
      shown.forEach(function (n) {
        if (n.parentId && m[n.parentId]) (children[n.parentId] = children[n.parentId] || []).push(n);
        else roots.push(n);
      });
      var visible = function (n) { var p = n.parentId && m[n.parentId]; while (p) { if (collapsed[p.id]) return false; p = p.parentId && m[p.parentId]; } return true; };
      var depthOf = function (n) { var d = 0, p = n; while (p.parentId && m[p.parentId]) { d++; p = m[p.parentId]; } return d; };

      // The idea being typed: a node like any other as far as the layout goes, where it will be once saved.
      var DRAFT = '__draft__', draftNode = null;
      if (draft) {
        var dp = draft.parentId && m[draft.parentId] ? draft.parentId : null;
        if (draft.parentId && !dp) draft = null;
        else {
          draftNode = { id: DRAFT, parentId: dp, draft: true, text: '' };
          m[DRAFT] = draftNode;
          var dl = dp ? (children[dp] = children[dp] || []) : roots;
          var at = draft.afterId ? dl.findIndex(function (n) { return n.id === draft.afterId; }) : -1;
          dl.splice(at >= 0 ? at + 1 : dl.length, 0, draftNode);
          if (dp) collapsed[dp] = false;
        }
      }
      // Where a dragged idea would land: a gap that takes its place in the layout, so the ideas around it move aside.
      var DROP = '__drop__', dropNode = null;
      if (dropAt) {
        var pp = dropAt.parentId && m[dropAt.parentId] ? dropAt.parentId : null;
        if (!dropAt.parentId || pp) {
          var pl = pp ? (children[pp] = children[pp] || []) : roots;
          var ref = pl.filter(function (n) { return n.id !== dropAt.dragId && !n.draft; })[dropAt.index];
          dropNode = { id: DROP, parentId: pp, drop: true, text: '' };
          m[DROP] = dropNode;
          pl.splice(ref ? pl.indexOf(ref) : pl.length, 0, dropNode);
          if (pp) collapsed[pp] = false;
        }
      }
      var px = function (x) { return PAD + x * COL_W; };
      var pos = {}, maxDepth = 0;
      var vis = shown.filter(visible);
      if (draftNode) vis.push(draftNode);
      if (dropNode) vis.push(dropNode);
      vis.forEach(function (n) { pos[n.id] = { x: depthOf(n), y: 0 }; if (pos[n.id].x > maxDepth) maxDepth = pos[n.id].x; });
      // The dashed "add idea" box under every open idea, after its own ideas; beside a leaf.
      var ghostFor = {}, ghosts = [];
      vis.forEach(function (n) {
        if (collapsed[n.id] || n.draft || n.drop || n.pending) return;
        var g = { id: '__add__' + n.id, parentId: n.id, ghost: true };
        ghostFor[n.id] = g; ghosts.push(g);
        pos[g.id] = { x: pos[n.id].x + 1, y: 0 };
        if (pos[g.id].x > maxDepth) maxDepth = pos[g.id].x;
      });
      var hasKids = function (id) { return !collapsed[id] && children[id] && children[id].length; };
      var packKids = function (n) { var r = hasKids(n.id) ? children[n.id] : []; return (ghostFor[n.id] && r.length) ? r.concat(ghostFor[n.id]) : r; };

      var q = query.trim().toLowerCase();
      var htmlOf = function (n) {
        var left = 'left:' + px(pos[n.id].x) + 'px';
        if (n.ghost) return '<div class="mm-node mm-ghost' + (q ? ' is-dim' : '') + '" style="' + left + '" data-node="' + esc(n.id) + '" data-addparent="' + esc(n.parentId) + '" title="Add an idea under it" role="button">' + D().ic('plus') + '<span>add idea</span></div>';
        if (n.draft) return '<div class="mm-node mm-draft" style="' + left + '" data-node="' + DRAFT + '"></div>';
        if (n.drop) return '<div class="mm-node mm-drop" style="' + left + ';height:' + Math.max(30, Math.round(dropAt.h || 40)) + 'px" data-node="' + DROP + '">Drop here</div>';
        var info = n.linkedTaskInfo, linked = !!n.linkedTask, kids = (children[n.id] || []).length, fold = !!collapsed[n.id];
        var tags = '';
        var tag = function (icon, text, cls, title) { return '<span class="ds-tag mm-tag' + (cls ? ' ' + cls : '') + '"' + (title ? ' title="' + esc(title) + '"' : '') + '>' + D().ic(icon) + '<span>' + esc(text) + '</span></span>'; };
        if (linked) {
          if (info && info.deleted) tags += tag('unlink', 'removed', 'mm-tag--bad', linkWords(info));
          else if (info && !info.missing) {
            if (info.kind === 'todo') tags += tag(info.done ? 'check-square' : 'square', trunc(info.text || info.taskTitle || 'subtask', 20), 'mm-tag--link', 'Subtask: ' + (info.text || '') + ' · in ' + (info.taskTitle || ''));
            else tags += tag('kanban', trunc(info.title || (info.project && projName(info.project)) || 'task', 20), 'mm-tag--link', 'Kanban: ' + (info.project ? projName(info.project) : '') + ' · ' + (info.title || '') + ' [' + (STATUS[info.status] || info.status || '') + ']');
          } else tags += tag('unlink', 'removed', 'mm-tag--bad', 'Linked item no longer exists');
        } else if (n.project) tags += tag('folder', trunc(projName(n.project), 18), 'mm-tag--scope', 'Scoped to project “' + projName(n.project) + '” (no task linked)');
        else if (n.effectiveProject) tags += tag('indent', trunc(projName(n.effectiveProject), 16), 'mm-tag--in', 'In project “' + projName(n.effectiveProject) + '” (from the idea above)');
        var nn = (n.notes && n.notes.length) || 0;
        if (nn) tags += tag('file-text', String(nn), '', plural(nn, 'note'));
        if (n.unsaved) tags = '<button type="button" class="ds-tag mm-tag mm-tag--bad mm-unsaved" data-mact="retry" title="' + esc('Not saved: ' + n.unsaved + '. Press to try again.') + '">' + D().ic('refresh') + '<span>Not saved</span></button>' + tags;
        var cls = 'mm-node mm-idea' + (n.parentId && m[n.parentId] ? '' : ' is-root') + (n.pending && !n.unsaved ? ' is-pending' : '') + (finished(n) ? ' is-done' : '')
          + (q ? (matches(n, q) ? ' is-hit' : ' is-dim') : '') + (n.id === sel ? ' is-sel' : '') + (n.id === detailId ? ' is-open' : '');
        return '<div class="' + cls + '" style="' + left + '" data-node="' + esc(n.id) + '" role="treeitem" aria-label="' + esc(n.text) + '"' + (kids ? ' aria-expanded="' + (fold ? 'false' : 'true') + '"' : '') + '>'
          + '<div class="mm-idea__t">' + esc(n.text) + '</div>'
          + (tags ? '<div class="mm-idea__m">' + tags + '</div>' : '')
          + (kids ? '<button type="button" class="mm-fold" data-mact="toggle" title="' + (fold ? 'Show the ' + plural(kids, 'idea') + ' under it' : 'Fold the ideas under it') + '" aria-label="' + (fold ? 'Show the ideas under it' : 'Fold the ideas under it') + '">' + (fold ? '<span class="ds-mono">' + kids + '</span>' : D().ic('minus')) + '</button>' : '')
          + '</div>';
      };

      // Bring what is on screen in line with what is wanted, node by node.
      var have = {};
      Array.prototype.forEach.call(scale.querySelectorAll(':scope > .mm-node'), function (e) { have[e.dataset.node] = e; });
      var firstDraw = !Object.keys(have).length;
      if (firstDraw) scale.classList.add('is-still');
      var tpl = document.createElement('template');
      var wanted = vis.concat(ghosts);
      wanted.forEach(function (n) {
        var html = htmlOf(n), e = have[n.id];
        delete have[n.id];
        if (e && edit && edit.el === e) { tpl.innerHTML = html; e.style.left = tpl.content.firstElementChild.style.left; return; }
        if (e && e._mmHtml === html) return;
        // The idea in the hand keeps the very elements the finger is on: a touch sends its moves and its end to the element
        // it began on, and replaced, that one is no longer on the page. It is drawn afresh once it is let go.
        if (e && n.id === lifted) { tpl.innerHTML = html; e.style.left = tpl.content.firstElementChild.style.left; return; }
        tpl.innerHTML = html;
        var fresh = tpl.content.firstElementChild;
        if (!e) { fresh._mmHtml = html; scale.appendChild(fresh); if (n.draft) wireDraft(fresh); return; }
        e.style.left = fresh.style.left;
        e._mmHtml = html;
        if (n.draft) return;                     // never rebuilt while it is typed in
        e.className = fresh.className;
        e.innerHTML = fresh.innerHTML;
        ['title', 'aria-label', 'aria-expanded'].forEach(function (a) { if (fresh.hasAttribute(a)) e.setAttribute(a, fresh.getAttribute(a)); else e.removeAttribute(a); });
        if (fresh.dataset.addparent) e.dataset.addparent = fresh.dataset.addparent;
      });
      for (var gone in have) have[gone].parentNode.removeChild(have[gone]);

      // Heights as drawn, then each parent in the middle of its own ideas (post-order).
      var els = {};
      Array.prototype.forEach.call(scale.querySelectorAll(':scope > .mm-node'), function (e) { els[e.dataset.node] = e; });
      var hs = {};
      wanted.forEach(function (n) { var e = els[n.id]; hs[n.id] = (e && (e._mmH || e.offsetHeight)) || MIN_H; });
      var cursor = PAD;
      var placeY = function (n) {
        var ks = packKids(n);
        if (ks.length) {
          var cs = ks.map(placeY);
          var realCs = cs.filter(function (_, i) { return !ks[i].ghost; });
          var span = realCs.length ? realCs : cs;
          pos[n.id].y = (span[0] + span[span.length - 1]) / 2;
        } else {
          pos[n.id].y = cursor + hs[n.id] / 2;
          cursor += hs[n.id] + GAP;
        }
        return pos[n.id].y;
      };
      roots.forEach(placeY);
      vis.forEach(function (n) { var g = ghostFor[n.id]; if (g && !hasKids(n.id)) pos[g.id].y = pos[n.id].y; });
      var H = Math.max(cursor + PAD, 120), W = PAD + maxDepth * COL_W + NODE_W + PAD;
      wanted.forEach(function (n) { var e = els[n.id]; if (e) { var t = Math.round(pos[n.id].y) + 'px'; if (e.style.top !== t) e.style.top = t; } });

      // The lines: 1 --line-2 to each idea, dashed to the "add idea" boxes.
      var path = function (a, b) {
        var x1 = px(pos[a.id].x) + NODE_W, y1 = pos[a.id].y, x2 = px(pos[b.id].x), y2 = pos[b.id].y, mid = (x1 + x2) / 2;
        return 'M' + x1 + ',' + Math.round(y1) + ' C' + mid + ',' + Math.round(y1) + ' ' + mid + ',' + Math.round(y2) + ' ' + x2 + ',' + Math.round(y2);
      };
      var solid = '', dash = '';
      vis.forEach(function (n) { if (hasKids(n.id)) children[n.id].forEach(function (k) { if (pos[k.id]) solid += path(n, k) + ' '; }); });
      ghosts.forEach(function (g) { var n = m[g.parentId]; if (n && pos[n.id]) dash += path(n, g) + ' '; });
      var svg = '<path class="mm-edge" d="' + solid + '"/><path class="mm-edge mm-edge--add" d="' + dash + '"/>';
      if (edges._mmSvg !== svg) { edges.innerHTML = svg; edges._mmSvg = svg; }
      setAttr(edges, 'width', W);
      setAttr(edges, 'height', H);
      baseW = W; baseH = H;
      var opening = !zoomInit && canvas.clientHeight > 0;
      if (opening) {
        var avail = canvas.clientHeight - 16;
        // The whole height when it fits at a size that still reads; a big map starts readable (Fit shows it all).
        zoom = H > avail ? Math.max(0.7, avail / H) : 1;
        zoomInit = true;
      }
      applyZoom();
      // It opens on its first idea, in the middle of what shows: the ideas under it reach as far above it as below.
      if (opening && roots.length) canvas.scrollTop = Math.max(0, pos[roots[0].id].y * zoom - canvas.clientHeight / 2);
      wireDrags();
      drawCount(q, shown);
      if (firstDraw) { void scale.offsetHeight; scale.classList.remove('is-still'); }
    }

    function drawCount(q, shown) {
      setHidden(count, !q);
      if (!q) return;
      var n = shown.filter(function (x) { return matches(x, q); }).length;
      var t = n ? plural(n, 'idea') : 'None found';
      if (count.textContent !== t) count.textContent = t;
    }

    // ─── Zoom ───
    function applyZoom() {
      setStyle(scale, 'transform', 'scale(' + zoom + ')');
      setStyle(inner, 'width', Math.ceil(baseW * zoom) + 'px');
      setStyle(inner, 'height', Math.ceil(baseH * zoom) + 'px');
    }
    function setZoom(z, cx, cy) {
      var prev = zoom;
      zoom = Math.min(3, Math.max(0.15, z));
      if (zoom === prev) return;
      if (cx === undefined) { var r0 = canvas.getBoundingClientRect(); cx = r0.left + r0.width / 2; cy = r0.top + r0.height / 2; }
      // The point under the pointer stays where it is.
      var r = canvas.getBoundingClientRect();
      var ox = cx - r.left + canvas.scrollLeft, oy = cy - r.top + canvas.scrollTop, k = zoom / prev;
      applyZoom();
      canvas.scrollLeft = ox * k - (cx - r.left);
      canvas.scrollTop = oy * k - (cy - r.top);
    }
    function zoomBy(f) { setZoom(zoom * f); }
    function fit() {
      if (!baseW || !baseH) return;
      var w = canvas.clientWidth - 16, h = canvas.clientHeight - 16;
      zoom = Math.min(1, Math.max(0.15, Math.min(w / baseW, h / baseH)));
      applyZoom();
      canvas.scrollLeft = 0; canvas.scrollTop = 0;
    }
    canvas.addEventListener('wheel', function (e) {
      if (!e.ctrlKey) return;
      e.preventDefault();
      // A trackpad's pinch comes as many small steps, a mouse wheel as a few big ones: scale by the distance, capped.
      var dy = e.deltaY;
      if (e.deltaMode === 1) dy *= 16; else if (e.deltaMode === 2) dy *= 120;
      var step = Math.max(-0.2, Math.min(0.2, -dy * (Math.abs(dy) < 40 ? 0.006 : 0.0012)));
      setZoom(zoom * Math.exp(step), e.clientX, e.clientY);
    }, { passive: false });
    var pinch0 = 0, pinchZ = 1;
    var dist = function (t) { return Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY); };
    canvas.addEventListener('touchstart', function (e) { if (e.touches.length === 2) { pinch0 = dist(e.touches); pinchZ = zoom; } }, { passive: true });
    canvas.addEventListener('touchmove', function (e) {
      if (e.touches.length !== 2 || !pinch0) return;
      e.preventDefault();
      setZoom(pinchZ * (dist(e.touches) / pinch0), (e.touches[0].clientX + e.touches[1].clientX) / 2, (e.touches[0].clientY + e.touches[1].clientY) / 2);
    }, { passive: false });
    canvas.addEventListener('touchend', function (e) { if (e.touches.length < 2) pinch0 = 0; });

    // ─── Search, projects, finished ───
    function setQuery(v) {
      var had = !!query.trim();
      query = v || '';
      var has = !!query.trim();
      // Searching opens everything, so a match under a folded idea shows; clearing folds them back.
      if (has && !had) { savedCollapsed = collapsed; collapsed = {}; }
      else if (!has && had && savedCollapsed) { collapsed = savedCollapsed; savedCollapsed = null; }
      draw();
      clearTimeout(goT);
      if (has) goT = setTimeout(goToMatch, 250);
    }
    // The first match, brought into view when none of them is.
    function goToMatch() {
      if (!query.trim() || !root.isConnected) return;
      var hits = Array.prototype.slice.call(scale.querySelectorAll(':scope > .mm-idea.is-hit')), c = canvas.getBoundingClientRect();
      if (!hits.length || hits.some(function (e) { var b = e.getBoundingClientRect(); return b.top >= c.top && b.bottom <= c.bottom && b.left >= c.left && b.right <= c.right; })) return;
      hits.sort(function (a, b) { return (parseFloat(a.style.top) - parseFloat(b.style.top)) || (parseFloat(a.style.left) - parseFloat(b.style.left)); });
      bring(hits[0]);
    }
    function setShowDone(on) { showDone = !!on; draw(); }
    function openFilter() {
      var keys = {};
      nodes.forEach(function (n) { keys[n.effectiveProject || ''] = true; });
      var list = Object.keys(keys).sort(function (a, b) { return a === '' ? 1 : b === '' ? -1 : projName(a).localeCompare(projName(b)); });
      var items = list.map(function (k) {
        return { label: projName(k), icon: k ? 'folder' : 'mindmap', checked: !hidden[k], run: function () { if (hidden[k]) delete hidden[k]; else hidden[k] = true; draw(); } };
      });
      items.push('-');
      items.push({ label: 'Show all', icon: 'eye', off: !Object.keys(hidden).length, run: function () { hidden = {}; draw(); } });
      items.title = 'Projects';
      var by = filterIb.offsetWidth ? filterIb : filterBtn, r = by.getBoundingClientRect();
      D().menuAt(r.left, r.bottom, items, { trigger: by, title: 'Projects' });
    }
    function openMore() {
      var items = [
        { label: 'Show finished', checked: showDone, run: function () { setShowDone(!showDone); } },
        '-',
        { label: 'Media', icon: 'images', run: function () { if (opts.openMapMedia) opts.openMapMedia(); } },
        { label: 'Mindmap shortcuts', icon: 'help-circle', run: openHelp },
      ];
      var r = moreB.getBoundingClientRect();
      D().menuAt(r.left, r.bottom, items, { trigger: moreB, title: 'Mindmap', align: 'end' });
    }

    // ─── Selecting ───
    function setSel(id, follow) {
      if (delArmed && delArmed !== id) disarm();
      var was = sel;
      sel = id || '';
      if (sel) anchor = sel;
      if (was !== sel) {
        var a = nodeEl(was); if (a) a.classList.remove('is-sel');
        var b = nodeEl(sel); if (b) b.classList.add('is-sel');
        fixHtml(a); fixHtml(b);
        drawAct();
      }
      var e = nodeEl(sel);
      if (follow && e) bring(e);
    }
    function bring(e) {
      // Into view, comfortably, and only as far as needed.
      var mg = 70, x0 = (parseFloat(e.style.left) || 0) * zoom, x1 = x0 + e.offsetWidth * zoom;
      var yc = (parseFloat(e.style.top) || 0) * zoom, hh = e.offsetHeight * zoom / 2;
      var sl = canvas.scrollLeft, st = canvas.scrollTop;
      if (x0 - mg < sl) sl = x0 - mg; else if (x1 + mg > sl + canvas.clientWidth) sl = x1 + mg - canvas.clientWidth;
      if (yc - hh - mg < st) st = yc - hh - mg; else if (yc + hh + mg > st + canvas.clientHeight) st = yc + hh + mg - canvas.clientHeight;
      if (sl !== canvas.scrollLeft || st !== canvas.scrollTop) canvas.scrollTo({ left: Math.max(0, sl), top: Math.max(0, st), behavior: reduced() ? 'auto' : 'smooth' });
    }
    // A class changed by hand is part of what the node is now: the next draw compares against it.
    function fixHtml(e) { if (e) e._mmHtml = ''; }
    function reduced() { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }
    function clearSel() { if (!sel) return; anchor = sel; setSel(''); }
    function disarm() {
      clearTimeout(delT);
      var e = nodeEl(delArmed);
      delArmed = '';
      if (e) { e.classList.remove('is-del'); e.removeAttribute('data-msg'); fixHtml(e); }
    }
    function deleteKey() {
      var id = sel, n = find(id), e = nodeEl(id);
      if (!n || !e || (n.pending && !n.unsaved)) return;
      var u = under(id);
      if (delArmed !== id) {
        disarm();
        delArmed = id;
        e.dataset.msg = 'Press Delete again to delete ' + (u.n ? 'it and the ' + plural(u.n, 'idea') + ' under it' : 'it');
        e.classList.add('is-del');
        fixHtml(e);
        delT = setTimeout(disarm, 3000);
        return;
      }
      disarm();
      var next = stepTarget(id, 'down') || stepTarget(id, 'up') || (n.parentId || '');
      var gone = nodes.filter(function (x) { return u.set[x.id]; });
      nodes = nodes.filter(function (x) { return !u.set[x.id]; });
      sel = u.set[next] ? '' : next;
      if (u.set[detailId]) closeDetail();
      emit();
      draw();
      setSel(sel, true);
      if (!n.pending) send({ action: 'deleteNode', id: id }, 'delete the idea').then(function (d) {
        // Refused, all of it is back, the ideas under it that the server does not have yet too.
        if (!d.ok) { gone.forEach(function (x) { if (!find(x.id)) nodes.push(x); }); emit(); draw(); }
        return load();
      });
    }
    /** The idea to step to from the given one, or '' when there is nowhere to go that way. */
    function stepTarget(id, dir) {
      var shown = Array.prototype.slice.call(scale.querySelectorAll(':scope > .mm-idea'));
      var from = nodeEl(id);
      if (!from) {
        var first = shown.slice().sort(function (a, b) { return (parseFloat(a.style.left) - parseFloat(b.style.left)) || (parseFloat(a.style.top) - parseFloat(b.style.top)); })[0];
        return first ? first.dataset.node : '';
      }
      var n = find(id);
      if (dir === 'up' || dir === 'down') {
        var level = shown.filter(function (e) { return e.style.left === from.style.left; }).sort(function (a, b) { return parseFloat(a.style.top) - parseFloat(b.style.top); });
        var to = level[level.indexOf(from) + (dir === 'down' ? 1 : -1)];
        return to ? to.dataset.node : '';
      }
      if (dir === 'left') return (n && n.parentId && nodeEl(n.parentId)) ? n.parentId : '';
      var m = byIdMap();
      var ks = kidsOf(id).filter(function (x) { return passes(x, m); });
      if (!ks.length) return '';
      if (collapsed[id]) { collapsed[id] = false; draw(); }
      return ks[Math.floor((ks.length - 1) / 2)].id;
    }
    function step(dir) {
      var from = sel || (nodeEl(anchor) ? anchor : ''), was = false;
      if (edit) { from = edit.id; was = true; finishEdit(true); }
      else if (draft) {
        var ta = draftInput(), origin = draft.afterId || draft.parentId || '';
        if (ta && ta.value.trim()) { commitDraft('next'); from = (draft && draft.afterId) || origin; } else from = origin;
        endDraft();
        was = true;
      }
      var to = stepTarget(from, dir);
      if (!to) { setSel(from, true); if (was && nodeEl(from)) startEdit(nodeEl(from)); return; }
      setSel(to, true);
      if (was && nodeEl(to)) startEdit(nodeEl(to));
    }

    // ─── Adding in place ───
    function draftInput() { var d = scale.querySelector(':scope > .mm-draft'); return d && d.querySelector('textarea'); }
    function startDraft(parentId, afterId) {
      if (edit) finishEdit(true);
      if (sel) anchor = sel;
      if (sel) setSel('');
      if (afterId || parentId) anchor = afterId || parentId;
      var had = !!draft;
      draft = { parentId: parentId || null, afterId: afterId || null };
      if (had) { var ta = draftInput(); if (ta) { ta.value = ''; ta.style.height = ''; } }
      draw();
      var t = draftInput(); if (t) t.focus({ preventScroll: true });
    }
    function endDraft() { if (!draft) return; draft = null; draw(); }
    function wireDraft(d) {
      var ta = el('textarea', 'mm-draft__in', d);
      ta.rows = 1; ta.maxLength = 2000; ta.placeholder = 'New idea'; ta.spellcheck = true;
      ta.setAttribute('aria-label', 'New idea');
      var foot = el('div', 'mm-draft__f', d);
      if (touchy()) {
        // No Ctrl or Tab on a phone's keyboard: the two ways on, as buttons that keep the box's focus.
        var next = btn('Next', 'corner-down-left', 'ds-btn--ghost', function () { commitDraft('next'); });
        var nest = btn('Under it', 'indent', 'ds-btn--ghost', function () { commitDraft('nested'); });
        [next, nest].forEach(function (b) { b.addEventListener('pointerdown', function (e) { e.preventDefault(); }); b.addEventListener('mousedown', function (e) { e.preventDefault(); }); foot.appendChild(b); });
      } else foot.innerHTML = '<kbd class="ds-kbd">Enter</kbd> save · <kbd class="ds-kbd">Ctrl+Enter</kbd> next · <kbd class="ds-kbd">Tab</kbd> nested';
      var grow = function () { var h0 = d.offsetHeight; ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 120) + 'px'; if (d.offsetHeight !== h0) draw(); keepOnCanvas(d); };
      ta.addEventListener('input', grow);
      ta.addEventListener('keydown', function (e) {
        if (e.isComposing) return;
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); commitDraft('next'); }
        else if (e.key === 'Enter' && !e.shiftKey) {
          // Save this one and stop adding, the idea left selected.
          e.preventDefault(); e.stopPropagation();
          var had = !!ta.value.trim();
          if (had) commitDraft('next');
          var saved = had && draft ? draft.afterId : '';
          endDraft();
          if (saved) setSel(saved, false);
        } else if (e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); commitDraft(e.shiftKey ? 'up' : 'nested'); }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endDraft(); }
      });
      // Clicked elsewhere, or the window lost focus: close it. (A save keeps this same box and its focus.)
      ta.addEventListener('blur', function () { setTimeout(function () { if (draft && document.activeElement !== ta && d.isConnected) endDraft(); }, 0); });
      ['mousedown', 'touchstart', 'click', 'dblclick'].forEach(function (k) { d.addEventListener(k, function (e) { e.stopPropagation(); }); });
      ta.focus({ preventScroll: true });
      requestAnimationFrame(function () { if (d.isConnected) d.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
    }
    function commitDraft(mode) {
      var ta = draftInput();
      if (!draft || !ta) return;
      var text = ta.value.trim(), parentId = draft.parentId, afterId = draft.afterId;
      var parent = parentId ? find(parentId) : null;
      if (!text) {
        // Nothing typed: Shift+Tab still steps out a level; anything else closes.
        if (mode === 'up' && parent) { draft = { parentId: parent.parentId || null, afterId: parent.id }; draw(); ta.focus({ preventScroll: true }); }
        else endDraft();
        return;
      }
      var tmp = 'tmp' + Date.now().toString(36) + (tmpSeq++);
      var local = { id: tmp, text: text, parentId: parentId || null, notes: [], pending: true, effectiveProject: parent ? (parent.effectiveProject || '') : '' };
      var afterAt = afterId ? nodes.findIndex(function (n) { return n.id === afterId; }) : -1;
      if (afterAt >= 0) nodes.splice(afterAt + 1, 0, local); else nodes.push(local);
      ta.value = ''; ta.style.height = '';
      anchor = tmp;
      draft = mode === 'nested' ? { parentId: tmp, afterId: null }
        : (mode === 'up' && parent) ? { parentId: parent.parentId || null, afterId: parent.id }
          : { parentId: parentId || null, afterId: tmp };
      draw();
      ta.focus({ preventScroll: true });
      sendNew(local);
    }
    // A new idea on its way, after those before it. Not taken, it stays on the map marked "Not saved", with whatever was
    // hung under it meanwhile; a press on the mark sends them all again, in order.
    function sendNew(local) {
      var tmp = local.id, parentId = local.parentId;
      delete local.unsaved;
      saving++;
      saveChain = saveChain.then(function () {
        var up = (parentId && realId[parentId]) || parentId || null, above = up && find(up);
        if (!find(tmp)) { local.unsaved = 'It was not sent'; return; }   // deleted while it waited (marked, should it come back)
        if (above && above.pending) { local.unsaved = 'the idea above it is not saved'; return; }
        return post({ action: 'addNode', text: local.text, parentId: up || undefined }).then(function (d) {
          var newId = d.ok && d.node && d.node.id;
          if (!newId) {
            local.unsaved = d.error || 'The server did not say why';
            toast('Could not save the idea: ' + local.unsaved, 'error');
            return;
          }
          // A new idea goes to the end of its level; if it belongs earlier, move it there.
          var sibs = nodes.filter(function (n) { return (n.parentId || null) === (local.parentId || null) && (n === local || !n.unsaved || !n.pending); });
          var at = sibs.indexOf(local);
          var moved = (at >= 0 && at < sibs.length - 1) ? send({ action: 'moveNode', id: newId, parentId: up, index: at }, 'put the idea in its place') : Promise.resolve();
          return moved.then(function () {
            realId[tmp] = newId;
            local.id = newId; delete local.pending;
            nodes.forEach(function (n) { if (n.parentId === tmp) n.parentId = newId; });
            var ne = nodeEl(tmp); if (ne) { ne.dataset.node = newId; fixHtml(ne); }
            var ge = nodeEl('__add__' + tmp); if (ge) { ge.dataset.node = '__add__' + newId; ge.dataset.addparent = newId; fixHtml(ge); }
            if (draft) { if (draft.parentId === tmp) draft.parentId = newId; if (draft.afterId === tmp) draft.afterId = newId; }
            if (sel === tmp) sel = newId;
            if (anchor === tmp) anchor = newId;
          });
        });
      }).then(function () {
        saving--;
        draw();
        // All sent: take the server's own copy (projects, links, order), quietly.
        if (!saving) load();
      });
    }
    function resend() { nodes.filter(function (n) { return n.pending && n.unsaved; }).forEach(sendNew); draw(); }

    // ─── Editing in place ───
    function startEdit(e) {
      if (edit) finishEdit(true);
      var id = e && e.dataset.node, n = find(id), t = e && e.querySelector('.mm-idea__t');
      if (!n || (n.pending && !n.unsaved) || !t) return;
      if (draft) { draft = null; draw(); e = nodeEl(id); t = e && e.querySelector('.mm-idea__t'); if (!t) return; }
      setSel(id, false);
      e._mmH = e.offsetHeight;
      var ta = document.createElement('textarea');
      ta.className = 'mm-edit'; ta.rows = 1; ta.maxLength = 2000; ta.value = n.text; ta.spellcheck = true;
      ta.setAttribute('aria-label', 'Edit idea');
      t.hidden = true;
      t.insertAdjacentElement('afterend', ta);
      e.classList.add('is-editing');
      var fitTa = function () { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; keepOnCanvas(e); };
      fitTa();
      ta.addEventListener('input', fitTa);
      ta.addEventListener('keydown', function (k) {
        if (k.isComposing) return;
        if (k.key === 'Enter' && (k.ctrlKey || k.metaKey)) { k.preventDefault(); k.stopPropagation(); finishEdit(true); startDraft(n.parentId || null, n.id); }
        else if (k.key === 'Enter' && !k.shiftKey) { k.preventDefault(); k.stopPropagation(); finishEdit(true); setSel(id, false); }
        else if (k.key === 'Escape') { k.preventDefault(); k.stopPropagation(); finishEdit(false); }
        else if (k.key === 'Tab') {
          k.preventDefault(); k.stopPropagation();
          var par = n.parentId ? find(n.parentId) : null;
          finishEdit(true);
          if (!k.shiftKey) startDraft(n.id, null);
          else if (par) startDraft(par.parentId || null, par.id);
          else startDraft(null, n.id);
        }
      });
      ta.addEventListener('blur', function () { setTimeout(function () { if (edit && edit.ta === ta && document.activeElement !== ta) finishEdit(true); }, 0); });
      ['mousedown', 'touchstart', 'click', 'dblclick', 'wheel'].forEach(function (k) { ta.addEventListener(k, function (ev) { ev.stopPropagation(); }, { passive: true }); });
      edit = { id: id, el: e, ta: ta };
      ta.focus({ preventScroll: true });
      try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch (x) { /* not a text field */ }
    }
    function finishEdit(save) {
      var x = edit; if (!x) return;
      edit = null;
      var text = x.ta.value.trim();
      if (x.ta.parentNode) x.ta.parentNode.removeChild(x.ta);
      var t = x.el.querySelector('.mm-idea__t'); if (t) t.hidden = false;
      x.el.classList.remove('is-editing');
      x.el.style.removeProperty('--mm-shift');
      delete x.el._mmH;
      fixHtml(x.el);
      var n = find(x.id);
      if (!save || !n || !text || (text === n.text && !n.unsaved)) {
        // Thrown away, words that were not saved go with it: the idea reads as the server has it.
        if (!save && n && kept[n.id]) { delete kept[n.id]; load(); }
        draw();
        return;
      }
      n.text = text;
      emit();
      if (n.pending) { resend(); return; }
      draw();
      saveText(n.id, text);
    }
    // A node is centred on its place, so opened up (hovered, edited) it grows up as much as down; near the top the upper
    // half would leave the canvas, where it cannot be scrolled to. Push it down by what would be cut off.
    function keepOnCanvas(e) {
      if (!e || !e.isConnected) return;
      var over = 4 - ((parseFloat(e.style.top) || 0) - e.offsetHeight / 2);
      if (over > 0) e.style.setProperty('--mm-shift', Math.round(over) + 'px'); else e.style.removeProperty('--mm-shift');
    }

    // ─── Dragging ───
    function clearTargets() { Array.prototype.forEach.call(scale.querySelectorAll('.is-target'), function (n) { n.classList.remove('is-target'); fixHtml(n); }); }
    function dragFor(e) {
      var target = null, id = '', want = '', wantT = 0;
      var show = function (at) {
        var key = at ? (at.parentId || '') + '#' + at.index : '';
        if (key === want) return;
        want = key;
        clearTimeout(wantT);
        // A new place has to be held a moment before the map makes room for it, so the gap does not flicker.
        wantT = setTimeout(function () {
          var now = dropAt ? (dropAt.parentId || '') + '#' + dropAt.index : '';
          if (now === key) return;
          dropAt = at ? { parentId: at.parentId || null, index: at.index, dragId: id, h: e.offsetHeight } : null;
          draw();
        }, 70);
      };
      return {
        onStart: function () { id = e.dataset.node; want = ''; lifted = id; e.classList.add('is-lifted'); fixHtml(e); clearSel(); },
        onMove: function (x, y) {
          if (!id) id = e.dataset.node;
          clearTargets();
          var ext = opts.dropTarget && opts.dropTarget(x, y);
          if (ext) { target = { ext: ext }; show(null); return; }
          var at = document.elementFromPoint(x, y);
          if (at && !root.contains(at)) { target = null; show(null); return; }
          var over = at && at.closest ? at.closest('.mm-node') : null;
          if (over && over.classList.contains('mm-drop')) return;          // on the gap it opened: stay as we are
          if (over && over.dataset.node === id) { target = null; show(null); return; }
          if (!over) { target = at && canvas.contains(at) ? { parentId: null } : null; show(null); return; }
          if (over.classList.contains('mm-ghost')) {
            var pid = over.dataset.addparent, pe = pid && pid !== id ? nodeEl(pid) : null;
            if (pe) { pe.classList.add('is-target'); target = { parentId: pid }; } else target = null;
            show(null);
            return;
          }
          if (over.classList.contains('mm-draft')) { target = null; show(null); return; }
          var oid = over.dataset.node, r = over.getBoundingClientRect(), rel = (y - r.top) / r.height;
          if (rel < 0.3 || rel > 0.7) {
            var on = find(oid), parentId = (on && on.parentId) || null;
            var sibs = nodes.filter(function (n) { return (n.parentId || null) === parentId && n.id !== id; });
            var p = sibs.findIndex(function (n) { return n.id === oid; });
            target = { parentId: parentId, index: rel < 0.3 ? p : p + 1 };
            show(target);
          } else {
            over.classList.add('is-target');
            target = { parentId: oid };
            show(null);
          }
        },
        onEnd: function (commit) {
          clearTargets();
          clearTimeout(wantT); want = '';
          lifted = ''; e.classList.remove('is-lifted'); fixHtml(e);
          lastDrag = Date.now();
          var t = target; target = null;
          dropAt = null;
          if (loadLater) { loadLater = false; setTimeout(load, 0); }
          if (commit && t && t.ext) { draw(); if (opts.dropRef) opts.dropRef(t.ext, id); return; }
          if (!(commit && t)) { draw(); return; }
          moveTo(id, t.parentId, t.index);
        },
      };
    }
    function wireDrags() {
      if (!opts.draggable) return;
      Array.prototype.forEach.call(scale.querySelectorAll(':scope > .mm-idea'), function (n) {
        if (n._mmDrag) return;
        n._mmDrag = true;
        opts.draggable(n, dragFor(n));
      });
    }
    /** Put an idea under parentId (null: the top level) at index among its ideas (undefined: last), at once, then ask. */
    function moveTo(id, parentId, index) {
      var node = find(id);
      var inside = function (pid) { var p = pid && find(pid); while (p) { if (p.id === id) return true; p = p.parentId && find(p.parentId); } return false; };
      if (!node || inside(parentId) || (node.pending && !node.unsaved)) { draw(); return Promise.resolve(); }
      if (parentId && (find(parentId) || {}).pending) { toast('That idea is not saved yet', 'error'); draw(); return Promise.resolve(); }
      var rest = nodes.filter(function (n) { return n.id !== id; });
      var sibs = rest.filter(function (n) { return (n.parentId || null) === (parentId || null); });
      var ref = index !== undefined && index !== null ? sibs[index] : null;
      node.parentId = parentId || null;
      if (ref) rest.splice(rest.indexOf(ref), 0, node); else rest.push(node);
      nodes = rest;
      if (parentId) collapsed[parentId] = false;
      emit();
      draw();
      if (node.pending) { resend(); return Promise.resolve(); }
      var payload = { action: 'moveNode', id: id, parentId: parentId || null };
      if (index !== undefined && index !== null) payload.index = index;
      return send(payload, 'move the idea').then(load);
    }

    // ─── Pointer and keys ───
    function onDocDown(e) {
      var t = e.target;
      active = !!(t && t.closest && root.contains(t));
      if (delArmed) disarm();
      // A press that is not on an idea lets go of the selection; the idea's own bar, the details and what they open do not.
      if (sel && t && t.closest && !t.closest('.mm-idea') && !t.closest('.mm-act, .mm-side, .mm-sheet, .ds-menu, .ds-sheet, .ds-scrim')) clearSel();
    }
    document.addEventListener('pointerdown', onDocDown, true);

    root.addEventListener('click', function (e) {
      var t = e.target;
      if (t.closest('.mm-draft')) return;
      var ghost = t.closest('.mm-ghost');
      if (ghost) { startDraft(ghost.dataset.addparent, null); return; }
      var fold = t.closest('[data-mact="toggle"]');
      if (fold) { var fid = fold.closest('.mm-idea').dataset.node; collapsed[fid] = !collapsed[fid]; draw(); return; }
      var again = t.closest('[data-mact="retry"]');
      if (again) { retry(again.closest('.mm-idea').dataset.node); return; }
      var ne = t.closest('.mm-idea');
      if (!ne || Date.now() - lastDrag <= 300 || ne.classList.contains('is-editing')) return;
      var id = ne.dataset.node, now = Date.now();
      if (touchy()) {
        // Tap selects; a tap on the selected idea edits it.
        clearTimeout(click.timer);
        if (sel === id && click.id === id) { startEdit(ne); return; }
        click.id = id;
        setSel(id, false);
        return;
      }
      // One click edits in place, two open the details: the edit waits a moment for the second click.
      clearTimeout(click.timer);
      if (click.id === id && now - click.at < 350) { click.id = ''; if (edit) finishEdit(true); openDetail(id); return; }
      click.id = id; click.at = now;
      click.timer = setTimeout(function () { click.id = ''; if (ne.isConnected) startEdit(ne); }, 240);
    });
    // Hovering opens a long idea up (see the stylesheet); keep it on the canvas.
    scale.addEventListener('mouseover', function (e) {
      var n = e.target.closest && e.target.closest('.mm-idea');
      if (!n || (e.relatedTarget && n.contains(e.relatedTarget))) return;
      requestAnimationFrame(function () { keepOnCanvas(n); });
    });
    scale.addEventListener('mouseout', function (e) {
      var n = e.target.closest && e.target.closest('.mm-idea');
      if (!n || (e.relatedTarget && n.contains(e.relatedTarget)) || n.classList.contains('is-editing')) return;
      n.style.removeProperty('--mm-shift');
    });

    function onKey(e) {
      if (!root.isConnected || root.offsetParent === null || canvas.hidden) return;
      var a = document.activeElement;
      var inMap = !!(a && root.contains(a));
      var elsewhere = !!(a && a !== document.body && !inMap && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable || (a.closest && a.closest('.xterm'))));
      if (elsewhere || (!inMap && !active) || document.querySelector('.ds-dlg.is-open, .shl-usage.visible')) return;
      var inSearch = !!(a && search.contains(a));
      if (e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey && /^Arrow(Up|Down|Left|Right)$/.test(e.key)) {
        // In any other box of the map (the search, the details' fields) they select by word, as everywhere.
        if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && !a.closest('.mm-edit, .mm-draft')) return;
        e.preventDefault(); e.stopPropagation();
        step(e.key.slice(5).toLowerCase());
        return;
      }
      if (e.key === 'Delete' && !e.altKey && !e.ctrlKey && !e.metaKey && !edit && !draft && (!a || a === document.body || a === canvas) && sel) { e.preventDefault(); deleteKey(); return; }
      if (delArmed && e.key !== 'Shift' && e.key !== 'Control' && e.key !== 'Alt') disarm();
      if (e.key === 'Escape' && !edit && !draft && sel && !inSearch) { e.preventDefault(); clearSel(); return; }
      var plus = e.key === '+' || e.key === '=' || e.code === 'NumpadAdd', minus = e.key === '-' || e.key === '_' || e.code === 'NumpadSubtract';
      // Ctrl and + or - zoom the map about its middle (not the page), also while typing.
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (plus || minus)) { e.preventDefault(); e.stopPropagation(); zoomBy(plus ? 1.2 : 1 / 1.2); return; }
      if (edit || draft || (a && a !== document.body && a !== canvas) || !sel || e.altKey || e.metaKey) return;
      var n = find(sel), ne = nodeEl(sel);
      if (!n || !ne || (n.pending && !n.unsaved)) return;
      if (n.pending && e.key !== 'Enter') return;            // not saved yet: only its words can be changed (or it deleted)
      if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); startDraft(n.parentId || null, n.id); return; }
      if (e.ctrlKey) return;
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); startEdit(ne); return; }
      if (e.key === 'Tab') {
        e.preventDefault();
        var par = n.parentId ? find(n.parentId) : null;
        if (!e.shiftKey) startDraft(n.id, null); else if (par) startDraft(par.parentId || null, par.id); else startDraft(null, n.id);
        return;
      }
      // + unfolds, - folds: each only its own half, so pressing one twice changes nothing the second time.
      if (plus || minus) {
        if (!kidsOf(n.id).length || !!collapsed[n.id] === minus) return;
        e.preventDefault();
        collapsed[n.id] = minus;
        draw();
      }
    }
    document.addEventListener('keydown', onKey, true);

    // ─── The touch bar: the selected idea's actions ───
    function drawAct() {
      var n = sel ? find(sel) : null;
      var on = !!(n && (!n.pending || n.unsaved) && touchy() && !canvas.hidden);
      var sig = on ? [n.id, kidsOf(n.id).length, !!collapsed[n.id], !!n.pending].join('|') : '';
      if (act._sig === sig) return;
      act._sig = sig;
      act.hidden = !on;
      clear(act);
      if (!on) return;
      var kids = kidsOf(n.id).length, id = n.id;
      act.appendChild(ib('pencil', 'Edit', '', function () { var e = nodeEl(id); if (e) startEdit(e); }));
      if (n.pending) {
        act.appendChild(ib('refresh', 'Save it again', '', function () { retry(id); }));
        act.appendChild(ib('trash', 'Delete', 'mm-act__del', function () { askDelete(id); }));
        return;
      }
      act.appendChild(ib('plus', 'Add an idea under it', '', function () { startDraft(id, null); }));
      act.appendChild(ib('info', 'Details', '', function () { openDetail(id); }));
      if (kids) act.appendChild(ib(collapsed[id] ? 'eye' : 'eye-off', collapsed[id] ? 'Show the ideas under it' : 'Fold the ideas under it', '', function () { collapsed[id] = !collapsed[id]; draw(); }));
      act.appendChild(ib('move', 'Move', '', function () { openMove(id); }));
      act.appendChild(ib('trash', 'Delete', 'mm-act__del', function () { askDelete(id); }));
    }

    // ─── Details: a 320 column beside the map; on the phone (or a narrow pane) a sheet ───
    function asSheet() { var w = root.clientWidth; return phone() || (w > 0 && w < 600); }
    // Words typed in the details and not saved: closing them, or opening another idea's, asks first.
    var edited = null;              // () => whether the editor's words are not the idea's
    function asksDetail(then) {
      if (!detailEditing || !edited || !edited()) return false;
      D().leave().then(function (ok) { if (ok) { detailEditing = false; if (typeof then === 'function') then(); else closeDetail(); } });
      return true;
    }
    function openDetail(id) {
      var n = find(id);
      if (!n || (id === detailId && detailEditing) || asksDetail(function () { openDetail(id); })) return;
      if (n.pending) { var pe = nodeEl(id); if (n.unsaved && pe) startEdit(pe); return; }      // not on the server yet: only its words
      var was = detailId;
      detailId = id; detailEditing = false;
      if (was && was !== id) { var o = nodeEl(was); if (o) { o.classList.remove('is-open'); fixHtml(o); } }
      var e = nodeEl(id); if (e) { e.classList.add('is-open'); fixHtml(e); }
      if (asSheet()) {
        side.hidden = true;
        if (!sheet) {
          sheet = D().frame('Idea', { cls: 'mm-sheet', cancel: 'Close' });
          sheet.gone = function () { sheet = null; if (strip && strip.destroy) strip.destroy(); strip = null; closeDetail(); };
          drawDetail(sheet.body, true);
          sheet.show();
          sheet.asks(asksDetail);
        } else drawDetail(sheet.body, true);
      } else drawSide(true);
    }
    function closeDetail() {
      var id = detailId;
      detailId = ''; detailEditing = false; edited = null;
      var e = nodeEl(id); if (e) { e.classList.remove('is-open'); fixHtml(e); }
      if (strip && strip.destroy) strip.destroy();
      strip = null;
      side.hidden = true;
      clear(side);
      side._sig = '';
      if (sheet) { var s = sheet; sheet = null; s.gone = null; s.close(); }
    }
    function detailSig(n) { return JSON.stringify([n.id, n.text, n.notes, n.project, n.effectiveProject, n.linkedTask, n.linkedTaskInfo, n.updatedAt, kidsOf(n.id).length, !!collapsed[n.id], detailEditing]); }
    function drawSide(force) {
      if (!detailId) return;
      var n = find(detailId);
      if (!n) { closeDetail(); return; }
      if (detailEditing && !force) return;       // what is being typed stays
      if (sheet) { var sg = detailSig(n); if (force || sheet.body._sig !== sg) drawDetail(sheet.body, true); return; }
      if (asSheet()) return;
      setHidden(side, false);
      var sig = detailSig(n);
      if (!force && side._sig === sig) return;
      drawDetail(side, false);
    }
    function drawDetail(box, inSheet) {
      var n = find(detailId);
      if (!n) return;
      box._sig = detailSig(n);
      var keepStrip = strip && strip.host && box.contains(strip.host) && strip.nodeId === n.id && !detailEditing;
      var stripHost = keepStrip ? strip.host : null;
      if (stripHost && stripHost.parentNode) stripHost.parentNode.removeChild(stripHost);
      clear(box);
      if (sheet && inSheet) {
        sheet.title.textContent = detailEditing ? 'Edit idea' : 'Idea';
        // One foot: Close, or while editing Cancel and Save in its place.
        Array.prototype.slice.call(sheet.foot.children).forEach(function (b) { if (b !== sheet.no) sheet.foot.removeChild(b); });
        sheet.no.hidden = detailEditing;
      }
      if (!inSheet) {
        var hd = el('div', 'mm-side__h', box);
        el('span', 'mm-side__ht', hd, detailEditing ? 'Edit idea' : 'Idea');
        hd.appendChild(ib('x', 'Close', '', function () { if (!asksDetail()) closeDetail(); }));
      }
      var col = el('div', 'mm-side__b', box);
      if (detailEditing) { drawEditor(col, n, inSheet); return; }
      el('div', 'mm-side__text', col, n.text);
      // The link, or the project it is scoped to (its own, or from the idea above).
      var li = n.linkedTaskInfo, line = '', icon = 'folder', tone = '';
      if (n.linkedTask && (!li || li.missing)) { line = 'Linked item no longer exists'; icon = 'unlink'; tone = 'bad'; }
      else if (li) { line = linkWords(li); icon = li.deleted ? 'unlink' : 'link'; tone = li.deleted ? 'bad' : 'ok'; }
      else if (n.project) line = 'Scoped to project “' + projName(n.project) + '” (no task linked)';
      else if (n.effectiveProject) { line = 'In project “' + projName(n.effectiveProject) + '” (from the idea above)'; icon = 'indent'; }
      if (line) {
        var lr = el('div', 'mm-link' + (tone ? ' mm-link--' + tone : ''), col);
        var lic = el('span', 'mm-link__ic', lr); lic.innerHTML = D().ic(icon);
        el('span', 'mm-link__t', lr, line);
        if (li && !li.missing && !li.deleted && opts.openCard) lr.appendChild(btn('Open', 'external-link', 'ds-btn--ghost', function () { var t = n.linkedTask || {}; opts.openCard(t.project || li.project, t.taskId, t.todoId); }));
      }
      var notesS = el('div', 'mm-side__s', col);
      el('div', 'ds-label', notesS, 'Notes');
      if (n.notes && n.notes.length) {
        var ul = el('ul', 'mm-notes', notesS);
        n.notes.forEach(function (t) { el('li', '', ul, t); });
      } else el('div', 'mm-side__none', notesS, 'No notes yet');
      var kids = kidsOf(n.id).length, when = ago(n.updatedAt || n.createdAt);
      var meta = [kids ? plural(kids, 'idea') + ' under it' : '', when ? 'edited ' + when : ''].filter(Boolean).join(' · ');
      if (meta) el('div', 'mm-side__meta', col, meta);
      // The idea's media: its strip (the shared viewer opens a picture), and attach.
      var ms = el('div', 'mm-side__s', col);
      el('div', 'ds-label', ms, 'Media');
      if (stripHost) ms.appendChild(stripHost);
      else if (window.CrundiMedia && window.CrundiMedia.strip) {
        var sh = el('div', 'mm-strip', ms);
        if (strip && strip.destroy) strip.destroy();
        strip = window.CrundiMedia.strip(sh, {
          project: opts.project ? opts.project() : '', link: { type: 'node', nodeId: n.id }, apiFetch: api,
          onOpen: function (items, i) { if (opts.openViewer) opts.openViewer(items, i); },
          onAttach: function () { if (opts.attachMedia) opts.attachMedia(n.id); },
        }) || {};
        strip.host = sh; strip.nodeId = n.id;
      } else ms.appendChild(btn('Attach or view media', 'paperclip', '', function () { if (opts.attachMedia) opts.attachMedia(n.id); }));
      // What can be done with it.
      var acts = el('div', 'mm-acts', col);
      var row = function (label, icon, run, danger) {
        var b = el('button', 'ds-mi mm-acts__r' + (danger ? ' ds-mi--danger' : ''), acts);
        b.type = 'button';
        b.innerHTML = D().ic(icon);
        el('span', 'ds-mi__body', b).appendChild(el('span', 'ds-mi__title', null, label));
        b.addEventListener('click', run);
      };
      row('Edit', 'pencil', function () { detailEditing = true; drawDetail(box, inSheet); });
      row('Add child', 'plus', function () { var id = n.id; if (sheet) closeDetail(); startDraft(id, null); });
      // A collaborator's idea always has their project (the server puts it back): only a card is unlinked (F90).
      if (n.linkedTask || n.project && !(opts.collab && opts.collab())) row('Unlink', 'unlink', function () { send({ action: 'unlinkNode', id: n.id }, 'unlink the idea').then(load); });
      else row('Link / scope', 'link', function () { openLink(n.id); });
      row('Move', 'move', function () { openMove(n.id); });
      if (kids) row(collapsed[n.id] ? 'Show the ideas under it' : 'Fold the ideas under it', collapsed[n.id] ? 'eye' : 'eye-off', function () { collapsed[n.id] = !collapsed[n.id]; draw(); });
      row('Delete', 'trash', function () { askDelete(n.id); }, true);
    }
    function drawEditor(col, n, inSheet) {
      var tf = D().field({ kind: 'area', label: 'Idea', value: n.text, rows: 2 });
      col.appendChild(tf);
      var ns = el('div', 'mm-side__s', col);
      el('div', 'ds-label', ns, 'Notes');
      var list = el('div', 'mm-ned', ns);
      var addRow = function (v) {
        var r = el('div', 'mm-ned__r', list);
        var f = D().field({ kind: 'area', value: v || '', placeholder: 'Note…', label: 'Note', rows: 1 });
        f.classList.add('mm-ned__f');
        r.appendChild(f);
        r.appendChild(ib('x', 'Remove note', '', function () { r.parentNode.removeChild(r); }));
        return f;
      };
      (n.notes || []).forEach(function (t) { addRow(t); });
      ns.appendChild(btn('Add note', 'plus', 'ds-btn--ghost', function () { var f = addRow(''); var i = ctl(f); if (i) i.focus(); }));
      var err = el('div', 'ds-dlg__err', col); err.hidden = true;
      var foot = inSheet ? sheet.foot : el('div', 'mm-side__f', col);
      var ti = ctl(tf), was = '';
      var read = function () {
        return { text: (ti.value || '').trim(), notes: Array.prototype.map.call(list.querySelectorAll('textarea'), function (t) { return t.value.trim(); }).filter(Boolean) };
      };
      was = JSON.stringify(read());
      edited = function () { return JSON.stringify(read()) !== was; };
      foot.appendChild(btn('Cancel', '', '', function () { detailEditing = false; drawSide(true); }));
      var saveB = btn('Save', 'check', 'ds-btn--primary', function () {
        if (saveB.getAttribute('aria-busy')) return;
        var v = read();
        if (!v.text) { err.textContent = 'Idea text is required'; err.hidden = false; ti.focus(); return; }
        // It closes once the server has it; refused, everything typed is still here, and why.
        err.hidden = true;
        saveB.setAttribute('aria-busy', 'true');
        inTurn(n.id, v.text, { action: 'updateNode', id: n.id, text: v.text, notes: v.notes }).then(function (d) {
          saveB.removeAttribute('aria-busy');
          if (!d.ok) {
            err.textContent = 'Could not save the idea: ' + d.error; err.hidden = false;
            if (!err.isConnected) toast(err.textContent, 'error');
            return;
          }
          delete kept[n.id];
          var now = find(n.id);
          if (now) { if (!turns[n.id]) now.text = v.text; now.notes = v.notes; delete now.unsaved; }
          // Closed since, or another idea's words are being typed in its place: those stay.
          var here = err.isConnected;
          if (here) detailEditing = false;
          emit();
          draw(); drawSide(here);
          load();
        });
      });
      saveB.insertBefore(el('span', 'ds-spin'), saveB.firstChild);
      foot.appendChild(saveB);
      var ti0 = ctl(tf);
      if (ti0) setTimeout(function () { ti0.focus(); }, 0);
    }

    // ─── Delete, Move, Link ───
    function askDelete(id) {
      var n = find(id); if (!n) return;
      var u = under(id).n, shut = false;
      D().ask({ title: 'Delete idea', body: u ? 'Delete this idea and the ' + plural(u, 'idea') + ' under it?' : 'Delete this idea?', confirm: 'Delete', danger: true }, {
        onOk: function () {
          return (n.pending ? Promise.resolve({ ok: true }) : post({ action: 'deleteNode', id: id })).then(function (d) {
            if (!d.ok) return { ok: false, error: d.error || 'It was not deleted' };
            var s = under(id).set;
            nodes = nodes.filter(function (x) { return !s[x.id]; });
            if (s[sel]) sel = '';
            shut = !!s[detailId];
            emit(); draw(); load();
            return true;
          });
        },
      }).then(function () {
        // The details go once the question has (closed first, it would be the question that closed).
        if (shut) closeDetail();
      });
    }
    function openMove(id) {
      var n = find(id); if (!n) return;
      var p = D().frame('Move “' + trunc(n.text, 40) + '”', { cls: 'mm-pk' });
      var sibs = nodes.filter(function (x) { return (x.parentId || null) === (n.parentId || null); });
      var i = sibs.indexOf(n);
      var done = function (pid, idx) { p.close(); moveTo(id, pid, idx); };
      var top = el('div', 'mm-pk__rows', p.body);
      var mrow = function (label, icon, run) { var b = el('button', 'ds-mi', top); b.type = 'button'; b.innerHTML = D().ic(icon); el('span', 'ds-mi__body', b).appendChild(el('span', 'ds-mi__title', null, label)); b.addEventListener('click', run); };
      if (i > 0) mrow('Move up', 'chevron-up', function () { done(n.parentId || null, i - 1); });
      if (i >= 0 && i < sibs.length - 1) mrow('Move down', 'chevron-down', function () { done(n.parentId || null, i + 1); });
      if (n.parentId) mrow('Make it a top-level idea', 'arrow-up', function () { done(null); });
      el('div', 'ds-label mm-pk__l', p.body, 'Put it under');
      var banned = under(id).set; if (n.parentId) banned[n.parentId] = true;
      var m = byIdMap();
      var depth = function (x) { var d = 0; while (x.parentId && m[x.parentId] && d < 32) { d++; x = m[x.parentId]; } return d; };
      // In the map's own order: each idea, then what is under it.
      var ordered = [], walk = function (pid) { nodes.forEach(function (x) { if ((x.parentId && m[x.parentId] ? x.parentId : null) === pid) { ordered.push(x); walk(x.id); } }); };
      walk(null);
      var rows = ordered.filter(function (x) { return !banned[x.id]; }).map(function (x) { return { id: x.id, level: Math.min(4, depth(x)), icon: 'mindmap', name: x.text }; });
      var fq = D().search({ placeholder: 'Search ideas…', onInput: function (v) { drawT(v); } });
      fq.classList.add('mm-pk__q');
      p.body.appendChild(fq);
      var tree = el('div', 'ds-tree mm-pk__tree', p.body);
      tree.setAttribute('role', 'tree');
      var drawT = function (v) {
        var q = String(v || '').trim().toLowerCase();
        var r = q ? rows.filter(function (x) { return x.name.toLowerCase().indexOf(q) >= 0; }).map(function (x) { return { id: x.id, level: 0, icon: x.icon, name: x.name }; }) : rows;
        D().tree(r, { el: tree, label: 'Put it under', onPick: function (row) { done(row.id); } });
      };
      drawT('');
      if (!rows.length) el('div', 'mm-side__none', p.body, 'No other idea to put it under');
      // Ready to type where there is a mouse; on touch the keyboard would cover the list.
      p.show(touchy() ? null : fq.querySelector('input'));
    }
    function openLink(id) {
      var n = find(id); if (!n) return;
      var parent = n.parentId ? find(n.parentId) : null;
      var locked = parent ? (parent.effectiveProject || '') : '';
      var p = D().frame('Scope to a project, or link a task', { cls: 'mm-pk' });
      var ps = projects();
      var proj = locked || (opts.project && opts.project()) || (ps[0] && ps[0].alias) || '';
      var b = p.body;
      if (locked) el('div', 'mm-pk__lock', b, 'Scoped to “' + projName(locked) + '” (inherited from the idea above): only tasks in this project can be linked');
      else {
        var options = ps.map(function (x) { return [x.alias, x.name || x.alias]; });
        var labelEl = el('div', 'ds-label', b, 'Project');
        var s = D().select({ options: options, value: proj, labelEl: labelEl, size: 32, cls: 'mm-pk__sel' });
        b.appendChild(s);
        s.addEventListener('change', function () { proj = s.value; scopeLbl(); loadBoard(); });
      }
      var scopeB = btn('', 'folder', 'mm-pk__scope', function () {
        if (!proj) return;
        send({ action: 'scopeProject', id: id, project: proj }, 'scope the idea').then(function (d) { if (d && d.ok) { p.close(); load(); } });
      });
      b.appendChild(scopeB);
      var scopeLbl = function () { scopeB.querySelector('.mm-lbl').textContent = 'Scope to “' + projName(proj) + '” (no task)'; };
      scopeLbl();
      el('div', 'mm-pk__or', b, 'or link a specific task');
      var q = D().search({ placeholder: 'Search tasks & subtasks…', onInput: function () { drawList(); } });
      q.classList.add('mm-pk__q');
      b.appendChild(q);
      var tree = el('div', 'ds-tree mm-pk__tree', b);
      tree.setAttribute('role', 'tree');
      var msg = el('div', 'mm-side__none', b, 'Loading…');
      var board = null, seq = 0;
      var drawList = function () {
        var qq = String(q.value || '').trim().toLowerCase(), rows = [];
        ((board && board.tasks) || []).filter(function (t) { return !t.deleted; }).forEach(function (t) {
          var tm = !qq || (t.title || '').toLowerCase().indexOf(qq) >= 0;
          var todos = (t.todos || []).filter(function (d) { return !d.deleted; });
          var mt = todos.filter(function (d) { return !qq || (d.text || '').toLowerCase().indexOf(qq) >= 0; });
          if (!tm && !mt.length) return;
          rows.push({ id: 't:' + t.id, level: 0, icon: 'kanban', name: t.title || '', state: { tag: STATUS[t.status] || t.status || '' }, task: t.id });
          (qq ? mt : todos).forEach(function (d) { rows.push({ id: 'd:' + t.id + ':' + d.id, level: 1, icon: d.done ? 'check-square' : 'square', name: d.text || '', task: t.id, todo: d.id }); });
        });
        D().tree(rows, {
          el: tree, label: 'Tasks and subtasks', onPick: function (r) {
            send({ action: 'linkNode', id: id, project: proj, taskId: r.task, todoId: r.todo || undefined }, 'link the task').then(function (d) { if (d && d.ok) { p.close(); load(); } });
          },
        });
        msg.hidden = !!rows.length || !board;
        if (board && !rows.length) msg.textContent = 'No matching tasks or subtasks';
      };
      var loadBoard = function () {
        var my = ++seq;
        board = null; drawList(); clear(msg); msg.textContent = 'Loading…'; msg.hidden = false;
        api('/api/kanban?project=' + encodeURIComponent(proj)).then(function (r) { return D().answer(r, 'the board'); }).then(function (d) {
          if (my !== seq) return;
          if (!d.ok || !d.board) throw new Error(d.error || '');
          board = d.board;
          drawList();
        }).catch(function (e) {
          if (my !== seq) return;
          clear(msg); msg.hidden = false;
          msg.appendChild(D().notLoaded('the board', e, loadBoard, { name: 'the board' }));
        });
      };
      loadBoard();
      p.show(q.input);
    }

    // ─── Help ───
    function openHelp() {
      var p = D().frame('Mindmap shortcuts', { cls: 'mm-help', wide: true, cancel: 'Close' });
      var allB = btn('Show all pictures', '', 'ds-btn--ghost mm-help__all', null);
      p.head.appendChild(allB);
      var groups = helpRows();
      // On a touch screen the gestures come first; the keys stay for a keyboard plugged in.
      if (!touchy()) groups.push(groups.shift());
      var h = '';
      groups.forEach(function (g) {
        h += '<div class="mm-help__g"><div class="ds-label">' + esc(g[0]) + '</div>';
        g[1].forEach(function (r) {
          var sum = '<span class="mm-hk">' + keysHtml(r[0]) + '</span><span class="mm-help__d">' + esc(r[1]) + '</span>';
          h += r[2] ? '<details class="mm-help__r"><summary>' + sum + '<span class="mm-help__more">' + D().ic('chevron-right') + '</span></summary>' + r[2] + '</details>'
            : '<div class="mm-help__r">' + sum + '</div>';
        });
        h += '</div>';
      });
      p.body.innerHTML = h;
      allB.addEventListener('click', function () {
        var rows = Array.prototype.slice.call(p.body.querySelectorAll('details')), open = rows.some(function (r) { return !r.open; });
        rows.forEach(function (r) { r.open = open; });
        allB.querySelector('.mm-lbl').textContent = open ? 'Hide all pictures' : 'Show all pictures';
      });
      p.show();
    }

    // ─── From outside ───
    /** Show an idea: unfold what is above it, select it, bring it into view and flash it; open its details if asked. */
    function flash(id, open) {
      var n = find(id);
      if (!n) return null;
      var unfolded = false, p = n;
      while (p && p.parentId) { if (collapsed[p.parentId]) { collapsed[p.parentId] = false; unfolded = true; } p = find(p.parentId); }
      if (!passes(n, byIdMap())) { hidden = {}; showDone = true; unfolded = true; }
      if (unfolded) draw();
      var e = nodeEl(id);
      if (e) { setSel(id, true); if (opts.flashEl) opts.flashEl(e); }
      if (open) openDetail(id);
      return e || null;
    }

    root.addEventListener('ds:back', function () { if (!asksDetail()) closeDetail(); });

    var self = {
      root: root,
      load: load,
      nodes: function () { return nodes; },
      flash: flash,
      help: openHelp,
      mediaChanged: function () { if (strip && strip.reload) strip.reload(); },
      // Back: the details first, then the selection; true when something was closed.
      back: function () {
        if (edit) { finishEdit(true); return true; }
        if (draft) { endDraft(); return true; }
        if (detailId) { if (!asksDetail()) closeDetail(); return true; }
        if (sel) { clearSel(); return true; }
        return false;
      },
      destroy: function () {
        document.removeEventListener('pointerdown', onDocDown, true);
        document.removeEventListener('keydown', onKey, true);
        clearTimeout(delT); clearTimeout(click.timer); clearTimeout(goT);
        closeDetail();
        if (root.parentNode) root.parentNode.removeChild(root);
      },
    };
    draw();
    self.ready = load();
    return self;
  }

  window.CrundiMindmap = { mount: mount, helpRows: helpRows };
})();
