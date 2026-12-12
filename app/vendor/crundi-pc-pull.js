/**
 * crundi-pc-pull.js — "bring changes back" from a chat on a PC, in the browser.
 *
 * Shared by the workbench (src/webapp-html.js) and the compact chat page
 * (/chat/<id>, crundi-chat-page.js), so both offer the same thing:
 *
 *   1. a look first (open(chat)): what would come from the PC, file by file,
 *      each with its size, marked when it is large or a cache folder, with a
 *      tick box. Caches start unticked; what is unticked stays on the PC and
 *      the server remembers it for the chat;
 *   2. the transfer, in the background on the server: a bar with how much of
 *      how much has arrived, and Cancel (which leaves the server untouched);
 *   3. how it ended: where the files went, a button that opens the place,
 *      and what was left on the PC.
 *
 * The server does the work and says how it goes over the live connection
 * the page already has ({type:"pc-pull", id, pull}: handleEvent()). A request
 * that drops is no failure: the page asks the server how it went
 * (action 'chat-pull-status'), and a pull the server no longer knows (it
 * restarted) is ended in words, never left as a bar that does not move.
 * POST /api/workers, capability 'pc-pull'; the actions and fields are in
 * specs/workers-protocol.md. The page is the server's own, so it does not
 * ask for the capability.
 *
 * No prompt/confirm/alert: a web view inside the phone app shows none.
 */
(function () {
  'use strict';

  var CAP = 'pc-pull';
  // The same drawings as ICON_PATHS in src/webapp-html.js (the chat page has no ic()).
  var PATHS = {
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
    archive: '<polyline points="21 8 21 21 3 21 3 8"/><rect x="1" y="3" width="22" height="5"/><line x1="10" y1="12" x2="14" y2="12"/>',
    'git-branch': '<line x1="6" y1="3" x2="6" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/>',
    'hard-drive': '<line x1="22" y1="12" x2="2" y2="12"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/><line x1="6" y1="16" x2="6.01" y2="16"/><line x1="10" y1="16" x2="10.01" y2="16"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    info: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="11" x2="12" y2="16"/><line x1="12" y1="8" x2="12.01" y2="8"/>',
  };
  function icon(name) {
    return '<svg class="pcp-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (PATHS[name] || '') + '</svg>';
  }

  var host = { apiFetch: null, toast: function () {}, openPlace: null };
  var dlg = null;            // the open dialog: { chat, pc, root, body, foot, state, pull, preview, ... }
  var mine = {};             // chat -> id of a pull started from this page (its end is said even with the dialog shut)
  var cssDone = false;

  function configure(o) {
    o = o || {};
    if (o.apiFetch) host.apiFetch = o.apiFetch;
    if (o.toast) host.toast = o.toast;
    if (o.openPlace) host.openPlace = o.openPlace;
    injectCss();
  }

  function post(body) {
    if (!host.apiFetch) return Promise.resolve({ ok: false, dropped: true, error: 'Not ready' });
    return host.apiFetch('/api/workers', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return { ok: false, error: 'The server answered with HTTP ' + r.status + '.' }; }); })
      // No answer at all (the request dropped): not a failure of the pull.
      .catch(function (e) { return { ok: false, dropped: true, error: e && e.message ? e.message : 'No answer' }; });
  }

  // ─── Words ───
  function size(n) {
    n = Number(n) || 0;
    if (n < 1024) return Math.round(n) + ' B';
    var u = ['KB', 'MB', 'GB', 'TB'], v = n / 1024, i = 0;
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    return (v >= 100 ? Math.round(v) : v.toFixed(1)) + ' ' + u[i];
  }
  function files(n) { return Number(n).toLocaleString('en-US') + ' file' + (n === 1 ? '' : 's'); }
  function commitsText(c) { return c.count + ' commit' + (c.count === 1 ? '' : 's'); }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function btn(text, cls, fn) {
    var b = el('button', 'pcp-btn' + (cls ? ' ' + cls : ''), text);
    b.type = 'button';
    b.onclick = fn;
    return b;
  }

  // ─── The dialog ───
  function close() {
    if (!dlg) return;
    var back = dlg.cameFrom;
    clearInterval(dlg.watch);
    document.removeEventListener('keydown', dlg.onKey, true);
    if (dlg.root.parentNode) dlg.root.parentNode.removeChild(dlg.root);
    dlg = null;
    // Back to where the keyboard was (the button that opened it).
    try { if (back && back.focus && document.contains(back)) back.focus(); } catch (e) { /* gone */ }
  }
  /** What Tab can reach in the dialog, in order. */
  function reachable() {
    if (!dlg) return [];
    return Array.prototype.filter.call(dlg.root.querySelectorAll('button, input'), function (e) { return !e.disabled; });
  }
  /** Put the keyboard on the screen's main button (or the one named), so Enter and Tab start there. */
  function focusMain(text) {
    if (!dlg) return;
    var all = reachable(), pick = null;
    if (text) pick = all.filter(function (e) { return e.textContent === text; })[0];
    if (!pick) pick = dlg.foot.querySelector('.pcp-go:not(:disabled)') || dlg.foot.querySelector('.pcp-btn:not(:disabled)') || all[0];
    try { if (pick) pick.focus({ preventScroll: true }); } catch (e) { /* not focusable yet */ }
  }

  function frame(chat, pc) {
    // What had the keyboard before any dialog of ours: it gets it back.
    var cameFrom = dlg ? dlg.cameFrom : document.activeElement;
    if (dlg) dlg.cameFrom = null;
    close();
    injectCss();
    var root = el('div', 'pcp-scrim');
    root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'Bring changes back');
    var card = el('div', 'pcp-card');
    var head = el('div', 'pcp-head');
    var ic = el('span', 'pcp-head-ic'); ic.innerHTML = icon('hard-drive'); head.appendChild(ic);
    var title = el('div', 'pcp-title', 'Bring changes back' + (pc ? ' from ' + pc : ''));
    head.appendChild(title);
    var x = el('button', 'pcp-x', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.onclick = close; head.appendChild(x);
    card.appendChild(head);
    var body = el('div', 'pcp-body'); card.appendChild(body);
    var foot = el('div', 'pcp-foot'); card.appendChild(foot);
    root.appendChild(card);
    root.addEventListener('click', function (e) { if (e.target === root) close(); });
    document.body.appendChild(root);
    // before: the id of the run the server already had (when the dialog
    // opened, or one that ended in it): never taken for the next one.
    // startDropped: Bring back was pressed and its request got no answer.
    dlg = { chat: chat, pc: pc || '', root: root, title: title, body: body, foot: foot, state: '', pull: null, preview: null, watch: 0, heardAt: 0, cameFrom: cameFrom, before: '', startDropped: false };
    dlg.onKey = function (e) {
      if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
      if (e.key !== 'Tab' || !dlg) return;
      // Tab stays in the dialog: round from the last to the first, and back.
      var all = reachable();
      if (!all.length) { e.preventDefault(); return; }
      var at = all.indexOf(document.activeElement);
      if (at < 0) { e.preventDefault(); all[e.shiftKey ? all.length - 1 : 0].focus(); return; }
      if (e.shiftKey && at === 0) { e.preventDefault(); all[all.length - 1].focus(); }
      else if (!e.shiftKey && at === all.length - 1) { e.preventDefault(); all[0].focus(); }
    };
    document.addEventListener('keydown', dlg.onKey, true);
    return dlg;
  }
  function setPc(name) {
    if (!dlg || !name || dlg.pc === name) return;
    dlg.pc = name;
    dlg.title.textContent = 'Bring changes back from ' + name;
  }
  function clear(state) {
    dlg.state = state;
    dlg.body.textContent = ''; dlg.foot.textContent = '';
    dlg.body.className = 'pcp-body pcp-' + state;
    clearInterval(dlg.watch); dlg.watch = 0;
  }
  function message(text, sub) {
    var box = el('div', 'pcp-msg');
    box.appendChild(el('div', 'pcp-msg-main', text));
    if (sub) box.appendChild(el('div', 'pcp-msg-sub', sub));
    dlg.body.appendChild(box);
    return box;
  }

  /** Open the dialog for a chat: a pull that is running is shown as it goes; else the look first. */
  function open(chat, opts) {
    opts = opts || {};
    var d = frame(String(chat || ''), opts.pcName || '');
    clear('wait');
    message('Asking' + (d.pc ? ' ' + d.pc : ' the PC') + ' what would come back…');
    d.foot.appendChild(btn('Close', '', close));
    focusMain();
    post({ action: 'chat-pull-status', chat: d.chat }).then(function (st) {
      if (dlg !== d) return;
      if (st.ok && st.pull) {
        setPc(st.pull.pc);
        if (st.pull.state === 'running' || st.pull.state === 'applying') { showPull(st.pull); return; }
        // An earlier run that has ended: remembered, so that it is not taken for the one about to be started.
        d.before = st.pull.id || '';
      }
      loadPreview();
    });
  }

  function loadPreview() {
    var d = dlg;
    if (!d) return;
    clear('wait');
    message('Asking' + (d.pc ? ' ' + d.pc : ' the PC') + ' what would come back…');
    d.foot.appendChild(btn('Close', '', close));
    focusMain();
    post({ action: 'chat-pull-preview', chat: d.chat }).then(function (r) {
      if (dlg !== d || d.state !== 'wait') return;
      if (!r.ok) { showError(r.error || 'Could not ask the PC.', true); return; }
      setPc(r.preview && r.preview.pc);
      showPreview(r.preview || {});
    });
  }

  function showError(text, again) {
    clear('error');
    message(text);
    if (again) dlg.foot.appendChild(btn('Try again', '', loadPreview));
    dlg.foot.appendChild(btn('Close', 'pcp-go', close));
    focusMain();
  }

  function whereText(dest) {
    if (!dest) return '';
    return dest.kind === 'branch' ? 'To branch ' + dest.branch + ' on this server.' : 'To ' + (dest.rel || dest.path) + ' beside the project (it has no git).';
  }

  function showPreview(pv) {
    var d = dlg;
    d.preview = pv;
    if (pv.supported === false) {
      // An older worker: it cannot say what would come, nor leave anything.
      clear('old');
      message(pv.reason || 'The PC app needs an update to show what would come back.', whereText(pv.destination));
      d.foot.appendChild(btn('Cancel', '', close));
      d.foot.appendChild(btn('Bring everything back', 'pcp-go', function () { start({ all: true }); }));
      focusMain();
      return;
    }
    if (pv.nothing) {
      clear('nothing');
      message('Nothing to bring back.', (d.pc || 'The PC') + ' has no changes for this chat that are not here already.');
      d.foot.appendChild(btn('Close', 'pcp-go', close));
      focusMain();
      return;
    }
    clear('preview');
    d.body.appendChild(el('div', 'pcp-hint', whereText(pv.destination) + ' What you untick stays on ' + (d.pc || 'the PC') + '.'));
    var list = el('div', 'pcp-list');
    if (pv.commits) {
      var cr = el('div', 'pcp-row pcp-fixed');
      var ci = el('span', 'pcp-row-ic'); ci.innerHTML = icon('git-branch'); cr.appendChild(ci);
      var cn = el('span', 'pcp-path'); cn.appendChild(el('span', '', commitsText(pv.commits))); cn.appendChild(el('span', 'pcp-sub', 'Commits come whole.'));
      cr.appendChild(cn);
      cr.appendChild(el('span', 'pcp-size', typeof pv.commits.bytes === 'number' ? size(pv.commits.bytes) : ''));
      list.appendChild(cr);
    }
    var rows = pv.rows || [];
    rows.forEach(function (r, i) {
      var row = el('label', 'pcp-row' + (r.status === 'removed' ? ' pcp-gone' : ''));
      var box = document.createElement('input');
      box.type = 'checkbox'; box.className = 'pcp-box'; box.checked = !!r.ticked; box.dataset.i = String(i);
      box.onchange = function () { r.ticked = box.checked; total(); };
      row.appendChild(box);
      var ri = el('span', 'pcp-row-ic'); ri.innerHTML = icon(r.cache ? 'archive' : r.dir ? 'folder' : 'file'); row.appendChild(ri);
      var name = el('span', 'pcp-path');
      name.appendChild(el('span', '', r.path));
      var tags = [];
      if (r.dir) tags.push(files(r.files));
      if (r.status === 'added' && !r.dir) tags.push('new');
      if (r.status === 'removed') tags.push('removed on ' + (d.pc || 'the PC'));
      if (tags.length) name.appendChild(el('span', 'pcp-sub', tags.join(' · ')));
      row.appendChild(name);
      if (r.cache) row.appendChild(el('span', 'pcp-tag pcp-cache', 'cache'));
      if (r.large) row.appendChild(el('span', 'pcp-tag pcp-large', 'large'));
      row.appendChild(el('span', 'pcp-size', r.status === 'removed' ? '' : size(r.size)));
      list.appendChild(row);
    });
    if (pv.more && pv.more.files > 0) {
      var mr = el('div', 'pcp-row pcp-fixed');
      var mi = el('span', 'pcp-row-ic'); mi.innerHTML = icon('file'); mr.appendChild(mi);
      var mn = el('span', 'pcp-path'); mn.appendChild(el('span', '', 'and ' + files(pv.more.files) + ' more')); mn.appendChild(el('span', 'pcp-sub', 'Too many to list; they come too.'));
      mr.appendChild(mn);
      mr.appendChild(el('span', 'pcp-size', size(pv.more.bytes)));
      list.appendChild(mr);
    }
    d.body.appendChild(list);
    var sum = el('div', 'pcp-sum'); d.body.appendChild(sum);
    var go = btn('Bring back', 'pcp-go', function () {
      var leave = [], take = [];
      rows.forEach(function (r) {
        if (r.cache) { if (r.ticked) take.push(r.path); }
        else if (!r.ticked) leave.push(r.path);
      });
      start({ leave: leave, take: take });
    });
    function total() {
      var bring = { n: 0, b: 0 }, stay = { n: 0, b: 0 };
      rows.forEach(function (r) {
        var t = r.ticked ? bring : stay;
        // A file removed on the PC is a change that comes, not bytes.
        t.n += r.dir ? (r.files || 0) : 1; t.b += r.status === 'removed' ? 0 : (r.size || 0);
      });
      if (pv.more) { bring.n += pv.more.files || 0; bring.b += pv.more.bytes || 0; }
      var cb = pv.commits && typeof pv.commits.bytes === 'number' ? pv.commits.bytes : 0;
      sum.textContent = '';
      var a = el('div', 'pcp-sum-bring');
      a.appendChild(el('span', '', 'Bring back'));
      a.appendChild(el('b', '', [pv.commits ? commitsText(pv.commits) : '', bring.n ? files(bring.n) : '', size(bring.b + cb)].filter(Boolean).join(', ')));
      sum.appendChild(a);
      if (stay.n) {
        var s = el('div', 'pcp-sum-stay');
        s.appendChild(el('span', '', 'Stays on ' + (d.pc || 'the PC')));
        s.appendChild(el('span', '', files(stay.n) + (stay.b > 0 ? ', ' + size(stay.b) : '')));
        sum.appendChild(s);
      }
      go.disabled = !bring.n && !pv.commits;
    }
    total();
    d.foot.appendChild(btn('Cancel', '', close));
    d.foot.appendChild(go);
    focusMain();
  }

  /** Start it. The answer comes at once; a request that drops is asked about, never called a failure. */
  function start(body) {
    var d = dlg;
    if (!d) return;
    clear('progress');
    // A new attempt: what an earlier one in this dialog showed no longer holds the screen.
    d.pull = null;
    d.startDropped = false;
    drawProgress({ state: 'running', receivedBytes: 0, totalBytes: 0, files: -1, canCancel: false, starting: true });
    var req = { action: 'chat-pull-start', chat: d.chat };
    if (body.all) req.all = true; else { req.leave = body.leave || []; req.take = body.take || []; }
    post(req).then(function (r) {
      if (r.ok && r.pull) { mine[d.chat] = r.pull.id; if (dlg === d) showPull(r.pull); return; }
      if (r.dropped) {
        // The request did not come back. The server may well have started: ask
        // (and keep asking, should that get no answer either).
        if (dlg === d && d.state === 'progress' && !d.pull) { d.startDropped = true; askStatus(true); }
        return;
      }
      if (dlg === d) showError(r.error || 'Could not start bringing the changes back.', true);
    });
  }

  function askStatus(afterDrop) {
    var d = dlg;
    if (!d) return;
    post({ action: 'chat-pull-status', chat: d.chat }).then(function (st) {
      if (dlg !== d || (d.state !== 'progress' && d.state !== 'wait')) return;
      // After a Start that got no answer: asked now, or by the watch later.
      var unsent = afterDrop || d.startDropped;
      // The only run the server knows is the one it already had, and it has
      // ended: the request never arrived. Its result is not this attempt's.
      var earlier = unsent && st.ok && st.pull && !going(st.pull) && st.pull.state !== 'idle' && !!d.before && st.pull.id === d.before;
      if (st.ok && st.pull && st.pull.state !== 'idle' && !earlier) { mine[d.chat] = mine[d.chat] || st.pull.id; showPull(st.pull); return; }
      if (st.ok && unsent) { d.startDropped = false; showError('The server did not get the request. Nothing was brought back.', true); return; }
      // The server answers, and knows of no pull for this chat while the bar
      // here shows one going: it restarted meanwhile (a pull does not outlive
      // the server). Said in words; the bar is not left standing.
      if (st.ok && going(d.pull)) { lost(d.pull.state === 'applying'); return; }
      // The chat itself is gone from the server (closed, or no longer on a PC).
      if (!st.ok && !st.dropped && going(d.pull)) { delete mine[d.chat]; d.pull = null; showError(st.error || 'This chat is no longer running on a PC.', false); return; }
      // Still no answer: the connection is away. Keep asking (the watch does).
      if (!d.watch) watch();
    });
  }
  /** The pull on the screen is one the server no longer has. */
  function lost(applying) {
    var d = dlg, pc = d.pc || 'the PC';
    delete mine[d.chat];
    d.pull = null;
    showError(applying
      ? 'The server restarted while the work was being put in place. It is still on ' + pc + ': bring it back again to be sure all of it is here.'
      : 'The server restarted before this finished. Nothing was put in place; the work is still on ' + pc + '.', true);
  }
  // While a pull shows as going: if the live connection says nothing for a
  // while (it may have dropped), ask the server how it is going.
  function watch() {
    var d = dlg;
    clearInterval(d.watch);
    d.heardAt = Date.now();
    d.watch = setInterval(function () {
      if (dlg !== d) return;
      if (Date.now() - d.heardAt >= 4000) { d.heardAt = Date.now(); askStatus(false); }
    }, 1000);
  }

  function going(p) { return !!p && (p.state === 'running' || p.state === 'applying'); }
  function showPull(p) {
    var d = dlg;
    if (!d) return;
    // An answer that was on its way while the pull ended (a status asked a
    // moment before, the answer to Cancel) does not bring the bar back.
    if (d.pull && d.pull.id && d.pull.id === p.id && !going(d.pull) && going(p)) return;
    d.pull = p;
    d.startDropped = false;
    // A run that ended in this dialog is "the run the server already had" for the next attempt.
    if (!going(p) && p.id) d.before = p.id;
    setPc(p.pc);
    if (p.state === 'running' || p.state === 'applying') {
      if (d.state !== 'progress') clear('progress');
      drawProgress(p);
      if (!d.watch) watch();
      d.heardAt = Date.now();
      return;
    }
    showResult(p);
  }

  function drawProgress(p) {
    var d = dlg;
    // The bar is drawn again at every word from the server: the keyboard stays on the button it was on.
    var on = document.activeElement && d.foot.contains(document.activeElement) ? document.activeElement.textContent : 'Hide';
    d.body.textContent = ''; d.foot.textContent = '';
    var known = p.totalBytes > 0;
    var applying = p.state === 'applying';
    var line = applying ? 'It has all arrived. Putting it in place…'
      : p.starting ? 'Starting…'
        : known ? size(p.receivedBytes) + ' of ' + size(p.totalBytes) : size(p.receivedBytes) + ' received';
    var box = el('div', 'pcp-prog');
    box.appendChild(el('div', 'pcp-prog-line', line));
    var bar = el('div', 'pcp-bar' + (known || applying ? '' : ' pcp-unknown'));
    bar.setAttribute('role', 'progressbar');
    var fill = el('i');
    var pct = applying ? 100 : known ? Math.max(0, Math.min(100, Math.round(100 * p.receivedBytes / p.totalBytes))) : 0;
    if (known || applying) { fill.style.width = pct + '%'; bar.setAttribute('aria-valuenow', String(pct)); bar.setAttribute('aria-valuemin', '0'); bar.setAttribute('aria-valuemax', '100'); }
    bar.appendChild(fill);
    box.appendChild(bar);
    var sub = [];
    if (p.files >= 0) sub.push(files(p.files));
    if (!known && !applying && !p.starting) sub.push('The PC app on ' + (d.pc || 'the PC') + ' does not say how much is coming.');
    sub.push('It carries on if you close this.');
    box.appendChild(el('div', 'pcp-prog-sub', sub.join(' · ')));
    d.body.appendChild(box);
    d.foot.appendChild(btn('Hide', '', close));
    var c = btn('Cancel', 'pcp-danger', function () {
      c.disabled = true; c.textContent = 'Cancelling…';
      post({ action: 'chat-pull-cancel', chat: d.chat }).then(function (r) {
        if (dlg !== d) return;
        if (r.pull) { showPull(r.pull); return; }
        // Nothing to cancel there: the status says what became of it.
        askStatus(false);
      });
    });
    // Once it has all arrived it is put in place, and that is seen through.
    c.disabled = !p.canCancel;
    if (!applying) d.foot.appendChild(c);
    focusMain(on);
  }

  function showResult(p) {
    var d = dlg;
    var r = p.result || {};
    delete mine[d.chat];
    if (p.state === 'done') {
      clear('done');
      var box = message(r.text || 'The changes are back.', r.leftText || '');
      var mark = el('span', 'pcp-ok'); mark.innerHTML = icon('check'); box.insertBefore(mark, box.firstChild);
      d.foot.appendChild(btn('Close', '', close));
      var dest = r.destination;
      if (dest && dest.path && host.openPlace && !(r.nothing && dest.kind === 'folder')) {
        var o = btn('Open the folder', 'pcp-go', function () { dlg.cameFrom = null; close(); host.openPlace(dest); });
        o.title = dest.path;
        d.foot.appendChild(o);
      }
      focusMain();
      return;
    }
    if (p.state === 'cancelled') {
      clear('cancelled');
      message('Cancelled.', r.text ? r.text.replace(/^Cancelled\.\s*/, '') : 'Nothing was changed on the server.');
      d.foot.appendChild(btn('Close', 'pcp-go', close));
      focusMain();
      return;
    }
    showError(r.error || r.text || 'Could not bring the changes back.', true);
  }

  /** {type:"pc-pull", id, pull} from the page's websocket, or { chat, pull } from its event stream. */
  function handleEvent(msg) {
    if (!msg || !msg.pull) return;
    var chat = String(msg.id || msg.chat || msg.pull.chat || '');
    var p = msg.pull;
    if (dlg && dlg.chat === chat && (dlg.state === 'progress' || (dlg.state === 'wait' && (p.state === 'running' || p.state === 'applying')))) {
      // Not an older pull's late word.
      if (dlg.pull && dlg.pull.id && p.id !== dlg.pull.id && !(p.state === 'running' || p.state === 'applying')) return;
      showPull(p);
      return;
    }
    // Started here and the dialog is shut: say how it ended.
    if (mine[chat] && mine[chat] === p.id && p.state !== 'running' && p.state !== 'applying') {
      delete mine[chat];
      var r = p.result || {};
      if (p.state === 'done') host.toast((r.text || 'Changes brought back') + (r.leftText ? ' ' + r.leftText : ''), 'success');
      else if (p.state === 'failed') host.toast(r.error || 'Could not bring the changes back', 'error');
    }
  }

  function injectCss() {
    if (cssDone || !document.head) return;
    cssDone = true;
    var s = document.createElement('style');
    s.textContent = [
      '.pcp-scrim{position:fixed;inset:0;z-index:600;background:rgba(0,0,0,0.55);display:flex;align-items:center;justify-content:center;padding:16px}',
      '.pcp-card{width:100%;max-width:520px;max-height:calc(100vh - 32px);max-height:calc(100dvh - 32px);background:var(--bg-secondary);border:1px solid var(--border);border-radius:var(--radius,10px);box-shadow:var(--shadow-lg,0 10px 30px rgba(0,0,0,.4));padding:16px 18px;display:flex;flex-direction:column;gap:10px;color:var(--text-primary);font-size:13px}',
      '.pcp-head{display:flex;align-items:flex-start;gap:8px;flex:none}',
      '.pcp-head-ic{margin-top:2px}',
      '.pcp-head-ic{display:inline-flex;color:var(--green)}',
      '.pcp-ic{width:16px;height:16px;display:block;pointer-events:none}',
      '.pcp-title{flex:1;min-width:0;font-weight:650;font-size:15px;line-height:1.3;overflow-wrap:anywhere}',
      '.pcp-x{border:0;background:transparent;color:var(--text-secondary);font-size:20px;line-height:1;cursor:pointer;padding:2px 6px}',
      // The list scrolls inside; the head and the buttons stay where they are.
      '.pcp-body{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;gap:10px}',
      '.pcp-hint{flex:none;font-size:12.5px;color:var(--text-secondary);line-height:1.45;overflow-wrap:anywhere}',
      '.pcp-list{flex:1 1 auto;min-height:72px;overflow:auto;border:1px solid var(--border);border-radius:var(--radius-sm,6px);background:var(--bg-primary)}',
      '.pcp-row{display:flex;align-items:center;gap:8px;padding:7px 10px;border-bottom:1px solid var(--border-subtle,var(--border));cursor:pointer;min-height:36px}',
      '.pcp-row:last-child{border-bottom:0}',
      '.pcp-row.pcp-fixed{cursor:default;padding-left:34px}',
      '.pcp-box{flex:none;width:16px;height:16px;margin:0;accent-color:var(--accent)}',
      '.pcp-row-ic{flex:none;display:inline-flex;color:var(--text-muted)}',
      '.pcp-row-ic .pcp-ic{width:14px;height:14px}',
      '.pcp-path{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px;font-family:var(--mono,monospace);font-size:12.5px;overflow-wrap:anywhere}',
      '.pcp-sub{font-family:inherit;font-size:11.5px;color:var(--text-muted)}',
      '.pcp-path .pcp-sub{font-family:system-ui,-apple-system,"Segoe UI",sans-serif}',
      '.pcp-gone .pcp-path>span:first-child{text-decoration:line-through;color:var(--text-secondary)}',
      '.pcp-tag{flex:none;font-size:10.5px;font-weight:700;padding:1px 7px;border-radius:99px;border:1px solid var(--border);color:var(--text-secondary);white-space:nowrap}',
      '.pcp-tag.pcp-large{color:var(--yellow);border-color:var(--yellow)}',
      '.pcp-tag.pcp-cache{color:var(--sky,var(--text-secondary));border-color:var(--sky,var(--border))}',
      '.pcp-size{flex:none;min-width:58px;text-align:right;font-variant-numeric:tabular-nums;font-size:12px;color:var(--text-secondary);white-space:nowrap}',
      '.pcp-sum{flex:none;display:flex;flex-direction:column;gap:3px;font-size:12.5px}',
      '.pcp-sum>div{display:flex;justify-content:space-between;gap:12px}',
      '.pcp-sum b{font-weight:650;text-align:right}',
      '.pcp-sum-stay{color:var(--text-secondary)}',
      '.pcp-sum-stay span:last-child{text-align:right}',
      '.pcp-msg{padding:10px 2px;display:flex;flex-direction:column;gap:6px}',
      '.pcp-msg-main{font-size:14px;line-height:1.45;overflow-wrap:anywhere}',
      '.pcp-msg-sub{font-size:12.5px;color:var(--text-secondary);line-height:1.45;overflow-wrap:anywhere}',
      '.pcp-msg-sub:empty{display:none}',
      '.pcp-error .pcp-msg-main{color:var(--red)}',
      '.pcp-ok{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:50%;background:var(--green-dim,rgba(16,185,129,.15));color:var(--green)}',
      '.pcp-prog{padding:8px 2px;display:flex;flex-direction:column;gap:8px}',
      '.pcp-prog-line{font-size:14px;font-variant-numeric:tabular-nums}',
      '.pcp-prog-sub{font-size:12px;color:var(--text-secondary);line-height:1.45}',
      '.pcp-bar{position:relative;height:8px;border-radius:99px;background:var(--bg-tertiary);overflow:hidden;border:1px solid var(--border)}',
      '.pcp-bar i{position:absolute;left:0;top:0;bottom:0;width:0;background:var(--accent);border-radius:99px;transition:width .25s ease}',
      '.pcp-bar.pcp-unknown i{width:35%;animation:pcp-slide 1.4s ease-in-out infinite}',
      '@keyframes pcp-slide{from{left:-35%}to{left:100%}}',
      '@media (prefers-reduced-motion:reduce){.pcp-bar.pcp-unknown i{animation:none;left:0;width:100%;opacity:.45}.pcp-bar i{transition:none}}',
      '.pcp-foot{flex:none;display:flex;justify-content:flex-end;flex-wrap:wrap;gap:8px;margin-top:2px}',
      '.pcp-btn{padding:8px 14px;border-radius:var(--radius-sm,6px);border:1px solid var(--border);background:var(--bg-tertiary);color:var(--text-primary);font:inherit;font-size:13px;cursor:pointer}',
      '.pcp-btn:disabled{opacity:.55;cursor:default}',
      '.pcp-go{background:var(--accent);border-color:var(--accent);color:#fff}',
      '.pcp-danger{color:var(--red)}',
      '@media (max-width:480px){.pcp-scrim{padding:10px}.pcp-card{padding:14px 12px;max-height:calc(100vh - 20px);max-height:calc(100dvh - 20px)}.pcp-size{min-width:50px}.pcp-btn{padding:10px 14px}}',
    ].join('');
    document.head.appendChild(s);
  }

  window.CrundiPcPull = {
    CAPABILITY: CAP,
    configure: configure,
    open: open, close: close, handleEvent: handleEvent,
    isOpen: function () { return !!dlg; },
  };
})();
