/**
 * crundi-diff.js — the Git tab's diff view (docs/build/redesign-7b.md, 3.4 and G5). window.CrundiDiff.
 *
 * A plain script served from /vendor/, outside src/webapp-html.js for the reason the other vendor scripts are:
 * that file is one template literal. Its styles are the gd- rules of src/design-system/git.css.
 *
 *   CrundiDiff.render(el, file, opts) -> view
 *     file: the JSON of 3.4 ({ file, from, status, binary, submodule, eol, add, del, note, truncated, token, hunks }).
 *     opts: mode 'unified' | 'split' (default: the device's choice), whole (the data is the whole file: context=all),
 *           actions { stage, unstage, discard } (per change and for chosen lines), lineActions (the same, for lines;
 *           default actions), head (false: no head row, a screen draws its own from the view's methods), ic(name),
 *           onAct(act, detail): 'stage' | 'unstage' | 'discard' with { hunks: [{ id, lines? }], count, scope },
 *           'whole' (bool), 'mode' (mode), 'full' (show all of it), 'open' (the file), 'reload'.
 *           onAt({ n, of }): the change shown as current moved (a screen that draws its own head, head: false).
 *     view: update(file, { whole, keepScroll }), setMode(m), mode(), setWhole(b), next(), prev(), at() -> { n, of },
 *           selection() -> [{ id, lines }], count(), clearSelection(), changed() (the file changed underneath: a line
 *           with Reload), busy(b), destroy().
 *   CrundiDiff.prefs() -> { mode, whole }   CrundiDiff.setPref(name, value)     remembered per device
 *   Pure, for the older server's fallbacks (3.1) and the tests:
 *   CrundiDiff.parsePatch(text, { file, status })   git's own unified diff of one file -> the 3.4 shape (with _raw lines)
 *   CrundiDiff.fromTexts(oldText, newText, { file, status, context })   two texts -> the 3.4 shape (CRLF against LF
 *                                                    is not a change of every line)
 *   CrundiDiff.patchFor(file, picks)              a patch of the chosen hunks and lines, for /api/git/stageHunk
 *   CrundiDiff.words(a, b)                        the changed parts of a pair of lines: [[start, end]] each side
 *   CrundiDiff.rows(file, { mode, whole })        the rows the view draws, and its changes ("Change 2 of 5")
 *
 * Long diffs are drawn only where in view: rows of one height in blocks of 64, a block added when it scrolls near
 * and dropped when it is far. Nothing runs on a clock: it draws on data, on a scroll (one frame per scroll burst)
 * and on a size change. No animation.
 */
(function () {
  'use strict';

  var BLOCK = 64;           // rows in one drawn block
  var NEAR = 1;             // blocks drawn beyond the visible ones, each way
  var WIDE = 641;           // the Unified | Side by side switch from this width of the view's own box (O4's line)
  var WIDE_CH = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6\ud800-\udbff]/;   // two columns wide (and every emoji)
  var SPLIT_AT = 900;       // until the person chooses: side by side from this width, unified below (the Director, 22 Dec)
  var PREF_KEY = 'crundi_git_diff';
  var MAX_WORD_TOKENS = 400; // a longer line pair is marked whole, not word by word

  // ─── Small helpers ──────────────────────────────────────────────────────

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function icon(opts, name) {
    if (opts && typeof opts.ic === 'function') return opts.ic(name);
    if (window.CrundiDS && typeof window.CrundiDS.ic === 'function') return window.CrundiDS.ic(name);
    return '';
  }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }
  function fmtN(n) { return Number(n || 0).toLocaleString('en-US'); }

  // ─── Preferences, per device ────────────────────────────────────────────

  function prefs() {
    var p = { mode: '', whole: false };   // mode '' until the person chooses one
    try {
      var s = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
      if (s.mode === 'split' || s.mode === 'unified') p.mode = s.mode;
      if (typeof s.whole === 'boolean') p.whole = s.whole;
    } catch (e) { /* none kept */ }
    return p;
  }
  function setPref(name, value) {
    var p = prefs();
    p[name] = value;
    try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch (e) { /* private mode */ }
  }

  // ─── Changed words ──────────────────────────────────────────────────────

  // Words, runs of spaces and single punctuation marks: a changed "1" in "a = 1;" is the one mark.
  function tokens(s) { return String(s).match(/[A-Za-z0-9_À-￿]+|\s+|[^A-Za-z0-9_\sÀ-￿]/g) || []; }

  /** The changed parts of a removed line a and the added line b paired with it: { a: [[s, e]], b: [[s, e]] }, UTF-16 offsets, end exclusive. */
  function words(a, b) {
    a = String(a); b = String(b);
    if (a === b) return { a: [], b: [] };
    var ta = tokens(a), tb = tokens(b);
    // The common start and end first: most pairs differ in one place.
    var s = 0;
    while (s < ta.length && s < tb.length && ta[s] === tb[s]) s++;
    var ea = ta.length, eb = tb.length;
    while (ea > s && eb > s && ta[ea - 1] === tb[eb - 1]) { ea--; eb--; }
    var offA = 0, offB = 0, i;
    for (i = 0; i < s; i++) { offA += ta[i].length; offB += tb[i].length; }
    var midA = ta.slice(s, ea), midB = tb.slice(s, eb);
    var outA = [], outB = [];
    function push(out, st, en) {
      if (en <= st) return;
      var last = out[out.length - 1];
      if (last && last[1] === st) last[1] = en; else out.push([st, en]);
    }
    if (midA.length > MAX_WORD_TOKENS || midB.length > MAX_WORD_TOKENS || !midA.length || !midB.length) {
      push(outA, offA, offA + midA.join('').length);
      push(outB, offB, offB + midB.join('').length);
      return { a: outA, b: outB };
    }
    // LCS over the middle tokens.
    var N = midA.length, M = midB.length, j;
    var dp = [];
    for (i = 0; i <= N; i++) dp.push(new Uint16Array(M + 1));
    for (i = N - 1; i >= 0; i--) {
      for (j = M - 1; j >= 0; j--) dp[i][j] = midA[i] === midB[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
    var pa = offA, pb = offB;
    i = 0; j = 0;
    while (i < N || j < M) {
      if (i < N && j < M && midA[i] === midB[j]) { pa += midA[i].length; pb += midB[j].length; i++; j++; }
      else if (j < M && (i >= N || dp[i][j + 1] >= dp[i + 1][j])) { push(outB, pb, pb + midB[j].length); pb += midB[j].length; j++; }
      else { push(outA, pa, pa + midA[i].length); pa += midA[i].length; i++; }
    }
    return { a: outA, b: outB };
  }

  /** Marks the changed words of every run in a hunk: the nth removed line with the nth added one. */
  function markRuns(lines) {
    var i = 0;
    while (i < lines.length) {
      if (lines[i].k !== '-' && lines[i].k !== '+') { i++; continue; }
      var dels = [], adds = [];
      while (i < lines.length && (lines[i].k === '-' || lines[i].k === '+' || lines[i].k === '\\')) {
        if (lines[i].k === '-') dels.push(lines[i]); else if (lines[i].k === '+') adds.push(lines[i]);
        i++;
      }
      var n = Math.min(dels.length, adds.length);
      for (var p = 0; p < n; p++) {
        if (dels[p].w || adds[p].w) continue;
        var w = words(dels[p].t, adds[p].t);
        if (w.a.length) dels[p].w = w.a;
        if (w.b.length) adds[p].w = w.b;
      }
    }
  }

  // ─── git's unified diff -> 3.4 (the older server) ───────────────────────

  function parsePatch(text, o) {
    o = o || {};
    var out = { ok: true, file: o.file || '', from: null, status: o.status || 'modified', binary: false, submodule: false, eol: 'lf',
      add: 0, del: 0, note: '', truncated: false, token: '', hunks: [] };
    var src = String(text || '');
    if (!src) return out;
    var raw = src.split('\n');
    var h = null, o2 = 0, n2 = 0, crlf = 0, lf = 0;
    for (var x = 0; x < raw.length; x++) {
      var r = raw[x];
      if (!h) {
        var m;
        if (/^Binary files .* differ$/.test(r) || /^GIT binary patch$/.test(r)) { out.binary = true; continue; }
        if ((m = /^rename from (.*)$/.exec(r))) { out.from = m[1]; out.status = 'renamed'; continue; }
        if (/^new file mode/.test(r)) { out.status = 'added'; continue; }
        if (/^deleted file mode/.test(r)) { out.status = 'deleted'; continue; }
        if (/^(diff --git|index |--- |\+\+\+ |old mode|new mode|similarity|rename to|copy )/.test(r)) continue;
      }
      var hm = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/.exec(r);
      if (hm) {
        h = { id: out.hunks.length, oldStart: +hm[1], oldLines: hm[2] == null ? 1 : +hm[2], newStart: +hm[3], newLines: hm[4] == null ? 1 : +hm[4], head: hm[5] || '', lines: [] };
        out.hunks.push(h);
        o2 = h.oldStart; n2 = h.newStart;
        continue;
      }
      if (!h) continue;
      var k = r.charAt(0);
      var body = r.slice(1);
      if (k !== ' ' && k !== '-' && k !== '+' && k !== '\\') { if (r === '' && x === raw.length - 1) continue; k = ' '; body = r; }
      var t = body;
      if (k !== '\\') {
        if (t.charAt(t.length - 1) === '\r') { t = t.slice(0, -1); crlf++; } else lf++;
      }
      var line = { k: k, t: k === '\\' ? body.replace(/^ /, '') : t, _raw: r };
      if (k === ' ') { line.o = o2++; line.n = n2++; }
      else if (k === '-') { line.o = o2++; out.del++; }
      else if (k === '+') { line.n = n2++; out.add++; }
      h.lines.push(line);
    }
    if (crlf && lf) out.eol = 'mixed'; else if (crlf) out.eol = 'crlf';
    // A submodule's moved commit: "Subproject commit <hash>" on each side.
    if (out.hunks.length === 1) {
      var ls = out.hunks[0].lines, sub = ls.filter(function (l) { return /^Subproject commit [0-9a-f]{7,}/.test(l.t); });
      if (sub.length && sub.length === ls.filter(function (l) { return l.k !== '\\'; }).length) out.submodule = true;
    }
    out.hunks.forEach(function (hh) { markRuns(hh.lines); });
    return out;
  }

  // ─── Two texts -> 3.4 (the older server's whole file, an untracked file) ─

  // Myers' O(ND), the common start and end trimmed first (as the old diff window had it).
  function myers(a, b) {
    var N = a.length, M = b.length, ops = [];
    if (!N && !M) return ops;
    if (!N) { b.forEach(function (l) { ops.push(['+', l]); }); return ops; }
    if (!M) { a.forEach(function (l) { ops.push(['-', l]); }); return ops; }
    var max = N + M, v = { 1: 0 }, trace = [], reached = -1, d, k, x, y;
    for (d = 0; d <= max; d++) {
      trace.push(Object.assign({}, v));
      for (k = -d; k <= d; k += 2) {
        if (k === -d || (k !== d && (v[k - 1] == null ? -1 : v[k - 1]) < (v[k + 1] == null ? -1 : v[k + 1]))) x = v[k + 1] || 0;
        else x = (v[k - 1] || 0) + 1;
        y = x - k;
        while (x < N && y < M && a[x] === b[y]) { x++; y++; }
        v[k] = x;
        if (x >= N && y >= M) { reached = d; break; }
      }
      if (reached !== -1) break;
    }
    x = N; y = M;
    for (d = reached; d > 0; d--) {
      var vp = trace[d], kk = x - y, pk;
      if (kk === -d || (kk !== d && (vp[kk - 1] == null ? -1 : vp[kk - 1]) < (vp[kk + 1] == null ? -1 : vp[kk + 1]))) pk = kk + 1; else pk = kk - 1;
      var px = vp[pk] || 0, py = px - pk;
      while (x > px && y > py) { ops.push([' ', a[x - 1], b[y - 1]]); x--; y--; }
      if (x === px) { ops.push(['+', b[y - 1]]); y--; } else { ops.push(['-', a[x - 1]]); x--; }
    }
    while (x > 0 && y > 0) { ops.push([' ', a[x - 1], b[y - 1]]); x--; y--; }
    while (y > 0) { ops.push(['+', b[y - 1]]); y--; }
    while (x > 0) { ops.push(['-', a[x - 1]]); x--; }
    return ops.reverse();
  }

  function splitLines(s) {
    if (s === '' || s == null) return [];
    var ls = String(s).split(/\r\n|\r|\n/);
    if (ls[ls.length - 1] === '') ls.pop();
    return ls;
  }

  function fromTexts(oldText, newText, o) {
    o = o || {};
    var a = splitLines(oldText), b = splitLines(newText);
    var s = 0;
    while (s < a.length && s < b.length && a[s] === b[s]) s++;
    var ea = a.length, eb = b.length;
    while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
    var ops = [], i;
    for (i = 0; i < s; i++) ops.push([' ', a[i]]);
    ops = ops.concat(myers(a.slice(s, ea), b.slice(s, eb)));
    for (i = ea; i < a.length; i++) ops.push([' ', a[i]]);
    var out = { ok: true, file: o.file || '', from: null, status: o.status || (oldText ? 'modified' : 'added'), binary: false, submodule: false,
      eol: /\r\n/.test(newText || '') ? (/(^|[^\r])\n/.test(newText) ? 'mixed' : 'crlf') : 'lf',
      add: 0, del: 0, note: '', truncated: false, token: '', hunks: [] };
    var ctx = o.context === 'all' ? Infinity : (o.context == null ? 3 : +o.context);
    // Lines with their numbers, then cut into hunks around the changes.
    var all = [], on = 1, nn = 1;
    ops.forEach(function (op) {
      if (op[0] === ' ') all.push({ k: ' ', o: on++, n: nn++, t: op[1] });
      else if (op[0] === '-') { all.push({ k: '-', o: on++, t: op[1] }); out.del++; }
      else { all.push({ k: '+', n: nn++, t: op[1] }); out.add++; }
    });
    if (!out.add && !out.del) return out;
    var keep = new Uint8Array(all.length);
    for (i = 0; i < all.length; i++) {
      if (all[i].k === ' ') continue;
      var lo = ctx === Infinity ? 0 : Math.max(0, i - ctx), hi = ctx === Infinity ? all.length - 1 : Math.min(all.length - 1, i + ctx);
      for (var q = lo; q <= hi; q++) keep[q] = 1;
    }
    var h = null;
    for (i = 0; i < all.length; i++) {
      if (!keep[i]) { h = null; continue; }
      var l = all[i];
      if (!h) {
        var prevO = 0, prevN = 0;
        for (var z = i; z >= 0; z--) { if (all[z].o != null && !prevO) prevO = all[z].o; if (all[z].n != null && !prevN) prevN = all[z].n; if (prevO && prevN) break; }
        h = { id: out.hunks.length, oldStart: l.o != null ? l.o : Math.max(0, prevO), oldLines: 0, newStart: l.n != null ? l.n : Math.max(0, prevN), newLines: 0, head: '', lines: [] };
        out.hunks.push(h);
      }
      if (l.k !== '+') h.oldLines++;
      if (l.k !== '-') h.newLines++;
      h.lines.push(l);
    }
    out.hunks.forEach(function (hh) { markRuns(hh.lines); });
    return out;
  }

  // ─── A patch of chosen lines (the older server's stageHunk) ─────────────

  /**
   * picks: [{ id, lines? }] — lines are indexes into that hunk's lines; none: the whole hunk. A removed line left out
   * stays as context, an added line left out goes. git apply --recount works out the counts.
   */
  function patchFor(file, picks) {
    var name = file.file, from = file.from || file.file;
    var body = 'diff --git a/' + from + ' b/' + name + '\n--- ' + (file.status === 'added' || file.status === 'untracked' ? '/dev/null' : 'a/' + from) + '\n+++ b/' + name + '\n';
    var any = false;
    (picks || []).forEach(function (p) {
      var h = file.hunks.filter(function (x) { return x.id === p.id; })[0];
      if (!h) return;
      var want = p.lines ? new Set(p.lines) : null;
      var out = [], oc = 0, nc = 0, last = null;
      h.lines.forEach(function (l, i) {
        var raw = l._raw != null ? l._raw.slice(1) : l.t;
        if (l.k === '\\') { if (last) out.push('\\ ' + l.t); return; }
        if (l.k === ' ') { out.push(' ' + raw); oc++; nc++; last = l; return; }
        var on = !want || want.has(i);
        if (l.k === '-') { out.push((on ? '-' : ' ') + raw); oc++; if (!on) nc++; last = l; if (on) any = true; return; }
        if (on) { out.push('+' + raw); nc++; last = l; any = true; } else last = null;
      });
      body += '@@ -' + h.oldStart + ',' + oc + ' +' + h.newStart + ',' + nc + ' @@\n' + out.join('\n') + '\n';
    });
    return any ? body : '';
  }

  // ─── Rows ───────────────────────────────────────────────────────────────

  /**
   * The rows of the view and its changes. A change is a run of removed and added lines: "Change 2 of 5" steps over
   * them, in both the changed parts and the whole file. Unified rows: { t: 'hunk', h } (the @@ head and its actions,
   * changed parts only), { t: 'chg', h, c } (a change's actions, whole file only), { t: 'line', h, i } and
   * { t: 'eof', h, i } ("No newline at end of file"). Side by side: { t: 'pair', h, l, r } with l and r line indexes
   * (or -1), the heads as above.
   */
  function rows(file, o) {
    o = o || {};
    var split = o.mode === 'split', whole = !!o.whole;
    var out = [], changes = [], maxLen = 0, maxNo = 0;
    var hunks = (file && file.hunks) || [];
    hunks.forEach(function (h, hi) {
      if (!whole) out.push({ t: 'hunk', h: hi });
      else if (hi > 0) out.push({ t: 'gap', h: hi });
      var ls = h.lines, i = 0;
      while (i < ls.length) {
        var l = ls[i];
        if (l.t && l.t.length > maxLen) maxLen = tabLen(l.t);
        if (l.o > maxNo) maxNo = l.o;
        if (l.n > maxNo) maxNo = l.n;
        if (l.k === ' ') { out.push(split ? { t: 'pair', h: hi, l: i, r: i } : { t: 'line', h: hi, i: i }); i++; continue; }
        if (l.k === '\\') { out.push({ t: 'eof', h: hi, i: i, side: 'b' }); i++; continue; }
        // A run of changed lines.
        var start = i, dels = [], adds = [], eofs = [];
        while (i < ls.length && ls[i].k !== ' ') {
          var x = ls[i];
          if (x.t && tabLen(x.t) > maxLen) maxLen = tabLen(x.t);
          if (x.o > maxNo) maxNo = x.o;
          if (x.n > maxNo) maxNo = x.n;
          if (x.k === '-') dels.push(i); else if (x.k === '+') adds.push(i); else eofs.push(i);
          i++;
        }
        var chgLines = dels.concat(adds).sort(function (p, q) { return p - q; });
        var c = { n: changes.length, h: hi, lines: chgLines, row: out.length };
        var allInHunk = ls.every(function (y, yi) { return y.k === ' ' || y.k === '\\' || chgLines.indexOf(yi) >= 0; });
        c.whole = allInHunk;
        changes.push(c);
        if (whole) out.push({ t: 'chg', h: hi, c: c.n });
        c.first = out.length;
        if (!split) {
          for (var q = start; q < i; q++) out.push(ls[q].k === '\\' ? { t: 'eof', h: hi, i: q, side: ls[q - 1] && ls[q - 1].k === '-' ? 'a' : 'b' } : { t: 'line', h: hi, i: q });
        } else {
          var m = Math.max(dels.length, adds.length);
          for (var p = 0; p < m; p++) out.push({ t: 'pair', h: hi, l: p < dels.length ? dels[p] : -1, r: p < adds.length ? adds[p] : -1 });
          eofs.forEach(function (e) { out.push({ t: 'eof', h: hi, i: e, side: ls[e - 1] && ls[e - 1].k === '-' ? 'a' : 'b' }); });
        }
      }
    });
    return { rows: out, changes: changes, maxLen: maxLen, digits: String(Math.max(maxNo, 9)).length };
  }
  function tabLen(s) { var n = 0; for (var i = 0; i < s.length; i++) n += s.charCodeAt(i) === 9 ? 4 - (n % 4) : 1; return n; }

  // ─── The view ───────────────────────────────────────────────────────────

  function codeHtml(line) {
    var t = line.t || '';
    if (!line.w || !line.w.length) return esc(t);
    var h = '', at = 0;
    line.w.forEach(function (r) {
      var s = Math.max(at, r[0]), e = Math.min(t.length, r[1]);
      if (s > at) h += esc(t.slice(at, s));
      if (e > s) h += '<span class="gd-w">' + esc(t.slice(s, e)) + '</span>';
      at = Math.max(at, e);
    });
    return h + esc(t.slice(at));
  }

  /** Every removed line comes back as an added one with the same text: only the line endings changed (t has none). */
  function eolOnly(file) {
    var a = [], b = [];
    (file.hunks || []).forEach(function (h) { h.lines.forEach(function (l) { if (l.k === '-') a.push(l.t); else if (l.k === '+') b.push(l.t); }); });
    if (!a.length || a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }
  function submoduleWords(file) {
    var a = '', b = '';
    (file.hunks || []).forEach(function (h) {
      h.lines.forEach(function (l) {
        var m = /^Subproject commit ([0-9a-f]{7,})/.exec(l.t || '');
        if (!m) return;
        if (l.k === '-') a = m[1].slice(0, 7); else if (l.k === '+') b = m[1].slice(0, 7);
      });
    });
    if (a && b) return a + ' to ' + b;
    if (b) return 'Added at ' + b;
    if (a) return 'Removed, was at ' + a;
    return file.note || 'The submodule moved';
  }

  function render(el, file, opts) {
    opts = opts || {};
    var p = prefs();
    var st = {
      file: file || { hunks: [] },
      mode: opts.mode || p.mode,      // '' : not chosen yet, by the width
      width: 0,
      whole: opts.whole != null ? !!opts.whole : p.whole,
      wide: true,
      built: null,       // rows()
      tops: null,        // row tops, px
      sel: new Set(),    // "h:i"
      anchor: null,      // "h:i" of the last plain click
      at: -1,            // the change shown as current
      stale: false,
      busy: false,
      destroyed: false,
      drawn: {},         // pane -> { block: element }
      rowH: 20, headH: 28,
      frame: 0,
    };
    // Asked for the compact form at any width (the phone's screens, a panel); under WIDE it is always that.
    var compact = !!opts.compact;
    var actions = opts.actions || {};
    var lineActions = opts.lineActions || actions;
    var act = typeof opts.onAct === 'function' ? opts.onAct : function () {};

    el.innerHTML = '';
    var root = document.createElement('div');
    root.className = 'gd';
    root.tabIndex = -1;
    el.appendChild(root);

    var head = null;
    if (opts.head !== false) {
      head = document.createElement('div');
      head.className = 'gd-head';
      root.appendChild(head);
    }
    var note = document.createElement('div');
    note.className = 'gd-notes';
    root.appendChild(note);
    var body = document.createElement('div');
    body.className = 'gd-body';
    root.appendChild(body);
    var bar = document.createElement('div');
    bar.className = 'gd-selbar';
    bar.hidden = true;
    root.appendChild(bar);

    var panes = [];        // [{ el, spacer, side }] one in unified, two side by side
    var syncing = false;

    function readSizes() {
      var cs = getComputedStyle(root);
      var r = parseFloat(cs.getPropertyValue('--gd-row')), hh = parseFloat(cs.getPropertyValue('--gd-head'));
      if (r > 0) st.rowH = r;
      if (hh > 0) st.headH = hh;
    }
    function mode() {
      if (!st.wide) return 'unified';
      if (st.mode === 'split' || st.mode === 'unified') return st.mode;
      return st.width >= SPLIT_AT ? 'split' : 'unified';
    }

    // ── head ──
    function drawHead() {
      if (!head) return;
      var f = st.file, name = f.file || '', slash = name.lastIndexOf('/');
      var base = slash >= 0 ? name.slice(slash + 1) : name, dir = slash >= 0 ? name.slice(0, slash + 1) : '';
      var n = st.built ? st.built.changes.length : 0;
      var h = '<span class="gd-head__file" title="' + esc(name) + '">'
        + (f.from ? '<span class="gd-head__from">' + esc(f.from) + '</span><span class="gd-head__arrow">' + icon(opts, 'arrow-right') + '</span>' : '')
        + (dir ? '<span class="gd-head__dir">' + esc(dir) + '</span>' : '') + '<span class="gd-head__name">' + esc(base) + '</span></span>'
        + '<span class="gd-head__n ds-mono">' + (f.add ? '<span class="gd-add">+' + fmtN(f.add) + '</span>' : '') + (f.del ? '<span class="gd-del">−' + fmtN(f.del) + '</span>' : '') + '</span>'
        + '<span class="gd-head__sp"></span>';
      var plain = !f.binary && !f.submodule && !(f.note && eolOnly(f));
      if (n && plain) {
        h += '<span class="gd-head__at ds-mono" data-gd="at">' + atText() + '</span>'
          + '<button type="button" class="ds-ib" data-gd="prev" aria-label="Previous change" title="Previous change">' + icon(opts, 'chevron-up') + '</button>'
          + '<button type="button" class="ds-ib" data-gd="next" aria-label="Next change" title="Next change">' + icon(opts, 'chevron-down') + '</button>';
      }
      if (plain) {
        h += '<span class="ds-seg gd-head__mode" role="radiogroup" aria-label="Layout" data-ds-roving' + (st.wide ? '' : ' hidden') + '>'
          + segItem('mode', 'unified', 'Unified', mode() === 'unified') + segItem('mode', 'split', 'Side by side', mode() === 'split') + '</span>'
          + '<span class="ds-seg" role="radiogroup" aria-label="How much of the file" data-ds-roving>'
          + segItem('whole', '0', 'Changed parts', !st.whole) + segItem('whole', '1', 'Whole file', st.whole) + '</span>';
      }
      if (opts.open !== false) h += '<button type="button" class="ds-ib" data-gd="open" aria-label="Open the file" title="Open the file">' + icon(opts, 'external-link') + '</button>';
      head.innerHTML = h;
    }
    function segItem(what, val, label, on) {
      return '<button type="button" class="ds-seg__item" role="radio" aria-checked="' + (on ? 'true' : 'false') + '" data-gd="' + what + '" data-v="' + val + '">' + label + '</button>';
    }
    function atText() {
      var n = st.built ? st.built.changes.length : 0;
      if (!n) return '';
      return st.at < 0 ? plural(n, 'change') : 'Change ' + (st.at + 1) + ' of ' + n;
    }
    function setAtText() {
      if (typeof opts.onAt === 'function') { var k = st.at + ':' + (st.built ? st.built.changes.length : 0); if (k !== st.atSaid) { st.atSaid = k; opts.onAt({ n: st.at + 1, of: st.built ? st.built.changes.length : 0 }); } }
      if (!head) return;
      var a = head.querySelector('[data-gd="at"]');
      var t = atText();
      if (a && a.textContent !== t) a.textContent = t;
    }

    // ── notes: states over the lines ──
    function drawNotes() {
      var f = st.file, h = '';
      if (st.stale) h += noteRow('The file changed', '<button type="button" class="ds-btn ds-btn--sm" data-gd="reload">Reload</button>', 'gd-note--warn');
      // A long diff has one note, the one with "Show all of it"; a binary file says so once, in its body.
      if (f.truncated) h += noteRow('This diff is long, so only part of it is shown', '<button type="button" class="ds-btn ds-btn--sm" data-gd="full">Show all of it</button>');
      else if (f.note && !f.submodule && !f.binary) h += noteRow(f.note, '');
      if (h !== note.__h) { note.__h = h; note.innerHTML = h; }
    }
    function noteRow(words, btn, cls) {
      return '<div class="gd-note' + (cls ? ' ' + cls : '') + '"><span class="gd-note__t">' + esc(words) + '</span>' + btn + '</div>';
    }

    // ── body ──
    // Compact (under WIDE): one column of numbers and long lines wrapped, as the app's DiffLineCompact; never a side scroll.
    // A row's height comes from its characters (the code wraps at any of them); fit() puts right what was guessed wrong.
    function colsNow() {
      var t = document.createElement('div');
      t.className = 'gd-l';
      t.style.cssText = 'position:absolute;visibility:hidden;width:100%';
      t.innerHTML = '<span class="gd-no">1</span><span class="gd-sign">+</span><span class="gd-code"><span style="white-space:pre">' + new Array(101).join('0') + '</span></span>';
      root.style.setProperty('--gd-digits', String(st.built.digits));
      root.classList.add('gd--compact');
      body.appendChild(t);
      var code = t.lastChild, cs = getComputedStyle(code), ch = code.firstChild.getBoundingClientRect().width / 100;
      var room = body.clientWidth - t.children[0].offsetWidth - t.children[1].offsetWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      t.remove();
      return ch > 0 && room > 0 ? Math.max(8, Math.floor(room / ch + 0.01)) : 80;
    }
    function linesOf(t) {
      t = t || '';
      if (t.length <= st.cols && t.indexOf('\t') < 0 && !WIDE_CH.test(t)) return 1;
      var n = 1, x = 0;
      for (var i = 0; i < t.length; i++) {
        var c = t.charCodeAt(i), w = c === 9 ? 4 - x % 4 : c >= 0xdc00 && c <= 0xdfff ? 0 : c >= 0x1100 && WIDE_CH.test(t.charAt(i)) ? 2 : 1;
        if (x + w > st.cols) { n++; x = 0; }
        x += w;
      }
      return n;
    }
    function fit(b) {
      // A drawn block whose rows came out another height (a script the width of a letter does not tell): its real heights.
      var blk = st.drawn.u && st.drawn.u[b], from = b * BLOCK, end = Math.min(st.built.rows.length, from + BLOCK);
      if (!blk) return 0;
      var off = blk.offsetHeight - (st.tops[end] - st.tops[from]);
      if (Math.abs(off) < 1) return 0;
      var y = st.tops[from];
      for (var i = from; i < end; i++) { st.tops[i] = y; y += blk.children[i - from].offsetHeight; }
      var d = y - st.tops[end];
      for (i = end; i < st.tops.length; i++) st.tops[i] += d;
      return d;
    }

    function build() {
      st.built = rows(st.file, { mode: mode(), whole: st.whole });
      var rs = st.built.rows, tops = new Float64Array(rs.length + 1), y = 0;
      st.cols = st.wide ? 0 : colsNow();
      for (var i = 0; i < rs.length; i++) { tops[i] = y; y += (rs[i].t === 'hunk' || rs[i].t === 'chg') ? st.headH : st.cols && rs[i].t === 'line' ? linesOf(st.file.hunks[rs[i].h].lines[rs[i].i].t) * st.rowH : st.rowH; }
      tops[rs.length] = y;
      st.tops = tops;
      if (st.at >= st.built.changes.length) st.at = st.built.changes.length - 1;
    }

    function drawBody(keepScroll) {
      var top = keepScroll && panes[0] ? panes[0].el.scrollTop : 0;
      var left = keepScroll && panes[0] ? panes[0].el.scrollLeft : 0;
      body.innerHTML = '';
      panes = [];
      st.drawn = {};
      root.classList.toggle('gd--compact', !st.wide);
      var f = st.file;
      body.className = 'gd-body';
      if (f.binary) { body.innerHTML = stateHtml('Binary file', 'It is not shown as text.'); return; }
      if (f.submodule) { body.innerHTML = stateHtml('Submodule', submoduleWords(f)); return; }
      if (!st.built.rows.length || (f.note && eolOnly(f))) {
        // A note over the lines already says what changed (a rename, the line endings, the mode): it stands alone. Only the
        // line endings changed: every line comes back the same, so the lines are not drawn as changed (3.4).
        body.innerHTML = f.note ? '' : stateHtml('No differences', '');
        return;
      }
      var split = mode() === 'split';
      body.classList.add(split ? 'gd-body--split' : 'gd-body--unified');
      var sides = split ? ['a', 'b'] : ['u'];
      sides.forEach(function (side) {
        var pane = document.createElement('div');
        pane.className = 'gd-pane gd-pane--' + side;
        pane.setAttribute('data-side', side);
        var spacer = document.createElement('div');
        spacer.className = 'gd-spacer';
        spacer.style.height = st.tops[st.built.rows.length] + 'px';
        // The width of the longest line, so the side scroll does not jump as blocks come and go.
        spacer.style.setProperty('--gd-ch', String(st.built.maxLen));
        spacer.style.setProperty('--gd-digits', String(st.built.digits));
        pane.appendChild(spacer);
        body.appendChild(pane);
        panes.push({ el: pane, spacer: spacer, side: side });
        st.drawn[side] = {};
        pane.addEventListener('scroll', onScroll, { passive: true });
      });
      body.style.setProperty('--gd-digits', String(st.built.digits));
      if (top || left) panes.forEach(function (pn) { pn.el.scrollTop = top; pn.el.scrollLeft = left; });
      drawVisible();
    }

    function stateHtml(title, words) {
      return '<div class="gd-state"><div class="gd-state__t">' + esc(title) + '</div>' + (words ? '<div class="gd-state__d">' + esc(words) + '</div>' : '') + '</div>';
    }

    function onScroll(e) {
      var src = e.currentTarget;
      if (panes.length === 2 && !syncing) {
        var other = panes[0].el === src ? panes[1].el : panes[0].el;
        if (other.scrollTop !== src.scrollTop) { syncing = true; other.scrollTop = src.scrollTop; }
      } else syncing = false;
      if (st.frame) return;
      st.frame = requestAnimationFrame(function () { st.frame = 0; syncing = false; drawVisible(); trackAt(); });
    }

    function blockOf(y) { return Math.floor(rowAt(y) / BLOCK); }
    function rowAt(y) {
      // The row at y (binary search over the tops).
      var lo = 0, hi = st.built.rows.length - 1;
      while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (st.tops[mid] <= y) lo = mid; else hi = mid - 1; }
      return lo;
    }

    function drawVisible() {
      if (!panes.length || st.destroyed) return;
      var pane = panes[0].el, fresh = null, above = 0;
      var vh = pane.clientHeight || 600;
      var n = st.built.rows.length, blocks = Math.ceil(n / BLOCK);
      var first = Math.max(0, blockOf(pane.scrollTop) - NEAR), last = Math.min(blocks - 1, blockOf(pane.scrollTop + vh) + NEAR);
      panes.forEach(function (pn) {
        var drawn = st.drawn[pn.side];
        Object.keys(drawn).forEach(function (b) {
          b = +b;
          if (b < first || b > last) { drawn[b].remove(); delete drawn[b]; }
        });
        for (var b = first; b <= last; b++) {
          if (drawn[b]) continue;
          var blk = document.createElement('div');
          blk.className = 'gd-block';
          blk.style.top = st.tops[b * BLOCK] + 'px';
          blk.setAttribute('data-b', b);
          blk.innerHTML = blockHtml(b, pn.side);
          pn.spacer.appendChild(blk);
          drawn[b] = blk;
          (fresh = fresh || []).push(b);
        }
      });
      if (st.wide || !fresh) return;
      var pn = panes[0], moved = false, atEnd = pn.el.scrollTop > 0 && pn.el.scrollTop + pn.el.clientHeight >= st.tops[n] - 1;
      fresh.sort(function (x, y) { return x - y; }).forEach(function (b) {
        var d = fit(b);
        if (!d) return;
        moved = true;
        if (st.tops[(b + 1) * BLOCK < st.tops.length ? (b + 1) * BLOCK : st.tops.length - 1] - d <= pn.el.scrollTop) above += d;      // over what is seen: what is seen stays
      });
      if (!moved) return;
      Object.keys(st.drawn.u).forEach(function (b) { st.drawn.u[b].style.top = st.tops[b * BLOCK] + 'px'; });
      pn.spacer.style.height = st.tops[n] + 'px';
      if (atEnd) pn.el.scrollTop = st.tops[n];
      else if (above) pn.el.scrollTop += above;
    }

    function blockHtml(b, side) {
      var rs = st.built.rows, h = '';
      var end = Math.min(rs.length, (b + 1) * BLOCK);
      for (var i = b * BLOCK; i < end; i++) h += rowHtml(rs[i], side, i);
      return h;
    }

    function lineCls(l, key) {
      var c = l.k === '-' ? ' gd-l--del' : l.k === '+' ? ' gd-l--add' : '';
      if (st.sel.has(key)) c += ' is-sel';
      return c;
    }

    function rowHtml(r, side, idx) {
      var f = st.file, h = f.hunks[r.h];
      if (r.t === 'hunk') {
        var words = !st.wide && h.head ? h.head : '@@ -' + h.oldStart + ',' + h.oldLines + ' +' + h.newStart + ',' + h.newLines + ' @@' + (st.wide && h.head ? ' ' + h.head : '');
        return '<div class="gd-hunk" data-r="' + idx + '"><span class="gd-hunk__t">' + esc(words) + '</span>'
          + (side === 'a' ? '' : actsHtml('hunk', r.h, -1)) + '</div>';
      }
      if (r.t === 'chg') {
        var c = st.built.changes[r.c];
        var n = c.lines.length;
        return '<div class="gd-hunk gd-hunk--chg" data-r="' + idx + '"><span class="gd-hunk__t">Change ' + (r.c + 1) + ', ' + plural(n, 'line') + '</span>'
          + (side === 'a' ? '' : actsHtml('change', r.h, r.c)) + '</div>';
      }
      if (r.t === 'gap') return '<div class="gd-gap" data-r="' + idx + '"></div>';
      if (r.t === 'eof') {
        var e = h.lines[r.i];
        var show = side === 'u' || side === r.side;
        return '<div class="gd-l gd-l--eof" data-r="' + idx + '"><span class="gd-no"></span>' + (side === 'u' ? (st.wide ? '<span class="gd-no"></span>' : '') + '<span class="gd-sign"></span>' : '')
          + '<span class="gd-code">' + (show ? esc(e.t || 'No newline at end of file') : '') + '</span></div>';
      }
      if (r.t === 'line') {
        var l = h.lines[r.i], key = r.h + ':' + r.i, pick = l.k !== ' ';
        return '<div class="gd-l' + lineCls(l, key) + '" data-r="' + idx + '" data-k="' + key + '">'
          + (st.wide ? '<span class="gd-no' + (pick ? ' gd-no--pick' : '') + '">' + (l.o != null ? l.o : '') + '</span>' : '')
          + '<span class="gd-no' + (pick ? ' gd-no--pick' : '') + '">' + (l.n != null ? l.n : '') + '</span>'
          + '<span class="gd-sign">' + (l.k === ' ' ? '' : l.k === '-' ? '−' : '+') + '</span>'
          + '<span class="gd-code">' + codeHtml(l) + '</span></div>';
      }
      // pair
      var li = side === 'a' ? r.l : r.r;
      if (li < 0) return '<div class="gd-l gd-l--none" data-r="' + idx + '"><span class="gd-no"></span><span class="gd-code"></span></div>';
      var L = h.lines[li], k2 = r.h + ':' + li, pk = L.k !== ' ';
      var no = side === 'a' ? L.o : L.n;
      return '<div class="gd-l' + lineCls(L, k2) + '" data-r="' + idx + '" data-k="' + k2 + '">'
        + '<span class="gd-no' + (pk ? ' gd-no--pick' : '') + '">' + (no != null ? no : '') + '</span>'
        + '<span class="gd-code">' + codeHtml(L) + '</span></div>';
    }

    function actsHtml(scope, hunk, change) {
      var a = '';
      var data = ' data-scope="' + scope + '" data-h="' + hunk + '" data-c="' + change + '"';
      // '+ Stage' (or '− Unstage'), then the discard icon, as the mockup and Android (F103); it asks first, so its name has '…'.
      if (actions.stage) a += '<button type="button" class="ds-btn ds-btn--sm ds-btn--ghost" data-gd="act" data-act="stage"' + data + '>' + icon(opts, 'plus') + 'Stage</button>';
      if (actions.unstage) a += '<button type="button" class="ds-btn ds-btn--sm ds-btn--ghost" data-gd="act" data-act="unstage"' + data + '>' + icon(opts, 'minus') + 'Unstage</button>';
      if (actions.discard) a += '<button type="button" class="ds-ib ds-ib--row" data-gd="act" data-act="discard"' + data + ' aria-label="Discard…" title="Discard…">' + icon(opts, 'rotate-ccw') + '</button>';
      return a ? '<span class="gd-acts">' + a + '</span>' : '';
    }

    // ── the current change, as the person scrolls ──
    function trackAt() {
      if (!st.built || !st.built.changes.length || !panes.length) return;
      var y = panes[0].el.scrollTop + st.rowH * 2, cs = st.built.changes, at = -1;
      for (var i = 0; i < cs.length; i++) { if (st.tops[cs[i].row] <= y) at = i; else break; }
      if (panes[0].el.scrollTop <= 0 && at <= 0) at = st.at < 0 ? -1 : at;
      if (at !== st.at) { st.at = at; setAtText(); }
    }
    function goTo(i) {
      var cs = st.built ? st.built.changes : [];
      if (!cs.length) return;
      i = Math.max(0, Math.min(cs.length - 1, i));
      st.at = i;
      var y = Math.max(0, st.tops[cs[i].row] - st.rowH);
      panes.forEach(function (pn) { pn.el.scrollTop = y; });
      drawVisible();
      setAtText();
    }

    // ── choosing lines ──
    function keysBetween(a, b) {
      // Every removed or added line from a to b in the order drawn (either way round).
      var rs = st.built.rows, list = [], seen = new Set();
      rs.forEach(function (r) {
        var ks = [];
        if (r.t === 'line') ks.push(r.h + ':' + r.i);
        else if (r.t === 'pair') { if (r.l >= 0) ks.push(r.h + ':' + r.l); if (r.r >= 0 && r.r !== r.l) ks.push(r.h + ':' + r.r); }
        ks.forEach(function (k) { if (!seen.has(k)) { seen.add(k); list.push(k); } });
      });
      var ia = list.indexOf(a), ib = list.indexOf(b);
      if (ia < 0 || ib < 0) return [b];
      var lo = Math.min(ia, ib), hi = Math.max(ia, ib);
      return list.slice(lo, hi + 1).filter(pickable);
    }
    function pickable(key) {
      var p = key.split(':'), h = st.file.hunks[+p[0]], l = h && h.lines[+p[1]];
      return !!l && (l.k === '-' || l.k === '+');
    }
    function setSel(next) {
      var before = st.sel;
      st.sel = next;
      // Only the rows whose state changed are touched.
      var touched = new Set();
      before.forEach(function (k) { if (!next.has(k)) touched.add(k); });
      next.forEach(function (k) { if (!before.has(k)) touched.add(k); });
      touched.forEach(function (k) {
        root.querySelectorAll('.gd-l[data-k="' + k + '"]').forEach(function (row) { row.classList.toggle('is-sel', next.has(k)); });
      });
      drawBar();
    }
    function pick(key, how) {
      if (!pickable(key)) return;
      var next;
      if (how === 'range' && st.anchor) { next = new Set(st.sel); keysBetween(st.anchor, key).forEach(function (k) { next.add(k); }); }
      else if (how === 'toggle') { next = new Set(st.sel); if (next.has(key)) next.delete(key); else next.add(key); st.anchor = key; }
      else {
        next = (st.sel.size === 1 && st.sel.has(key)) ? new Set() : new Set([key]);
        st.anchor = key;
      }
      setSel(next);
    }
    function selection() {
      var by = {};
      st.sel.forEach(function (k) { var p = k.split(':'); (by[p[0]] = by[p[0]] || []).push(+p[1]); });
      return Object.keys(by).map(function (h) { return { id: st.file.hunks[+h].id, lines: by[h].sort(function (a, b) { return a - b; }) }; });
    }
    function drawBar() {
      var n = st.sel.size;
      if (!n) { if (!bar.hidden) { bar.hidden = true; bar.innerHTML = ''; bar.__h = ''; } return; }
      var h = '<span class="gd-selbar__n">' + plural(n, 'line') + ' chosen</span><span class="gd-selbar__sp"></span>'
        + '<button type="button" class="ds-btn ds-btn--sm ds-btn--ghost" data-gd="clear">Choose none</button>';
      if (lineActions.discard) h += '<button type="button" class="ds-btn ds-btn--sm ds-btn--ghost ds-btn--danger" data-gd="lines" data-act="discard">Discard…</button>';
      if (lineActions.unstage) h += '<button type="button" class="ds-btn ds-btn--sm" data-gd="lines" data-act="unstage">' + icon(opts, 'minus') + 'Unstage ' + plural(n, 'line') + '</button>';
      if (lineActions.stage) h += '<button type="button" class="ds-btn ds-btn--sm" data-gd="lines" data-act="stage">' + icon(opts, 'plus') + 'Stage ' + plural(n, 'line') + '</button>';
      if (bar.__h !== h) { bar.__h = h; bar.innerHTML = h; }
      bar.hidden = false;
    }

    // ── events ──
    function onClick(e) {
      var t = e.target.closest('[data-gd]');
      if (t && root.contains(t)) {
        var w = t.getAttribute('data-gd');
        if (w === 'prev') return goTo(st.at < 0 ? 0 : st.at - 1);
        if (w === 'next') return goTo(st.at + 1);
        if (w === 'mode') { var m = t.getAttribute('data-v'); if (m !== st.mode) { view.setMode(m); act('mode', m); } return; }
        if (w === 'whole') { var wv = t.getAttribute('data-v') === '1'; if (wv !== st.whole) { setPref('whole', wv); st.whole = wv; drawHead(); act('whole', wv); } return; }
        if (w === 'open') return act('open', { file: st.file.file });
        if (w === 'full') return act('full', { file: st.file.file });
        if (w === 'reload') return act('reload', { file: st.file.file });
        if (w === 'clear') return setSel(new Set());
        if (w === 'lines') {
          if (st.busy) return;
          var picks = selection();
          return act(t.getAttribute('data-act'), { hunks: picks, count: st.sel.size, scope: 'lines' });
        }
        if (w === 'act') {
          if (st.busy) return;
          var hi = +t.getAttribute('data-h'), ci = +t.getAttribute('data-c'), hk = st.file.hunks[hi];
          var scope = t.getAttribute('data-scope');
          if (scope === 'hunk') return act(t.getAttribute('data-act'), { hunks: [{ id: hk.id }], count: hk.lines.filter(function (l) { return l.k === '-' || l.k === '+'; }).length, scope: 'hunk' });
          var c = st.built.changes[ci];
          return act(t.getAttribute('data-act'), { hunks: [c.whole ? { id: hk.id } : { id: hk.id, lines: c.lines.slice() }], count: c.lines.length, scope: 'change' });
        }
        return;
      }
      if (touch.used) return;
      var no = e.target.closest('.gd-no--pick');
      if (!no) return;
      var row = no.closest('.gd-l[data-k]');
      if (!row) return;
      pick(row.getAttribute('data-k'), e.shiftKey ? 'range' : (e.ctrlKey || e.metaKey) ? 'toggle' : 'one');
    }

    // Touch: a tap on a number toggles the line; a hold, then a drag, chooses every line it passes.
    var touch = { timer: 0, x: 0, y: 0, key: null, dragging: false, used: false };
    function rowKeyAt(x, y) {
      var hit = document.elementFromPoint(x, y);
      var row = hit && hit.closest && hit.closest('.gd-l[data-k]');
      return row && root.contains(row) ? row.getAttribute('data-k') : null;
    }
    function onTouchStart(e) {
      if (e.touches.length !== 1) return;
      var no = e.target.closest && e.target.closest('.gd-no--pick');
      touch.used = true;
      if (!no) return;
      var row = no.closest('.gd-l[data-k]');
      if (!row) return;
      var t0 = e.touches[0];
      touch.x = t0.clientX; touch.y = t0.clientY; touch.key = row.getAttribute('data-k'); touch.dragging = false;
      clearTimeout(touch.timer);
      touch.timer = setTimeout(function () {
        touch.timer = 0;
        touch.dragging = true;
        st.anchor = touch.key;
        var next = new Set(st.sel); next.add(touch.key);
        touch.base = new Set(st.sel);
        setSel(next);
      }, 400);
    }
    function onTouchMove(e) {
      var t0 = e.touches[0];
      if (!t0) return;
      if (touch.timer && (Math.abs(t0.clientX - touch.x) > 8 || Math.abs(t0.clientY - touch.y) > 8)) { clearTimeout(touch.timer); touch.timer = 0; touch.key = null; return; }
      if (!touch.dragging) return;
      e.preventDefault();
      var k = rowKeyAt(t0.clientX, t0.clientY);
      if (!k) return;
      var next = new Set(touch.base);
      keysBetween(st.anchor, k).forEach(function (x) { next.add(x); });
      setSel(next);
    }
    function onTouchEnd(e) {
      if (touch.timer) {
        clearTimeout(touch.timer); touch.timer = 0;
        if (touch.key) { pick(touch.key, 'toggle'); e.preventDefault(); }
      } else if (touch.dragging) e.preventDefault();
      touch.dragging = false; touch.key = null;
    }
    function onKey(e) {
      if (e.key === 'Escape' && st.sel.size) { e.stopPropagation(); setSel(new Set()); return; }
      if (e.altKey && e.key === 'ArrowDown') { e.preventDefault(); goTo(st.at + 1); }
      else if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); goTo(st.at < 0 ? 0 : st.at - 1); }
    }
    function onPointer(e) { if (e.pointerType === 'mouse') touch.used = false; }

    root.addEventListener('click', onClick);
    root.addEventListener('keydown', onKey);
    root.addEventListener('pointerdown', onPointer, true);
    body.addEventListener('touchstart', onTouchStart, { passive: true });
    body.addEventListener('touchmove', onTouchMove, { passive: false });
    body.addEventListener('touchend', onTouchEnd);
    body.addEventListener('touchcancel', onTouchEnd);

    // Width: side by side only where there is room. A size change also draws the rows now in view.
    var ro = null, lastW = -1, lastH = -1;
    if (typeof ResizeObserver === 'function') {
      ro = new ResizeObserver(function (ents) {
        var r = ents[0] && ents[0].contentRect;
        if (!r || st.destroyed) return;
        var w = Math.round(r.width), hgt = Math.round(r.height);
        if (w === lastW && hgt === lastH) return;
        var wasMode = mode(), wasWide = st.wide, reflow = w !== lastW;
        lastW = w; lastH = hgt;
        if (w > 0) { st.wide = !compact && w >= WIDE; st.width = w; }
        if (mode() !== wasMode) { build(); drawHead(); drawBody(true); }
        else if (w > 0 && (st.wide !== wasWide || (!st.wide && reflow))) {
          // Wrapped anew: the first line seen stays the first.
          var row = -1, into = 0;
          if (panes[0]) { row = rowAt(panes[0].el.scrollTop); into = Math.min(panes[0].el.scrollTop - st.tops[row], st.rowH); }
          build(); drawBody(false);
          if (row > 0 && panes[0]) { panes[0].el.scrollTop = st.tops[row] + into; drawVisible(); }
        }
        else drawVisible();
        if (head) { var mh = head.querySelector('.gd-head__mode'); if (mh && mh.hidden === st.wide) mh.hidden = !st.wide; }
      });
      ro.observe(root);
    }
    var w0 = root.getBoundingClientRect().width;
    if (compact) st.wide = false;
    if (w0 > 0) { st.wide = !compact && w0 >= WIDE; st.width = Math.round(w0); lastW = Math.round(w0); }

    function full(keepScroll) {
      readSizes();
      build();
      drawHead();
      drawNotes();
      drawBody(keepScroll);
      // Lines chosen that are no longer there go.
      var keep = new Set();
      st.sel.forEach(function (k) { if (pickable(k)) keep.add(k); });
      st.sel = keep;
      drawBar();
    }
    full(false);
    // The rows wrapped with the fallback font's width are wrapped anew when Geist Mono is there.
    if (typeof document !== 'undefined' && document.fonts && document.fonts.status === 'loading') document.fonts.ready.then(function () { if (!st.destroyed && !st.wide && panes.length && colsNow() !== st.cols) { build(); drawBody(true); } });

    var view = {
      el: root,
      update: function (f, o) {
        o = o || {};
        st.file = f || { hunks: [] };
        if (o.whole != null) st.whole = !!o.whole;
        st.stale = false;
        if (!o.keepSelection) { st.sel = new Set(); st.anchor = null; }
        full(o.keepScroll !== false);
        trackAt();
      },
      setMode: function (m) {
        if (m !== 'split' && m !== 'unified') return;
        setPref('mode', m);
        if (st.mode === m) return;
        st.mode = m;
        build(); drawHead(); drawBody(true);
      },
      mode: mode,
      setWhole: function (b) { st.whole = !!b; setPref('whole', st.whole); drawHead(); },
      whole: function () { return st.whole; },
      next: function () { goTo(st.at + 1); },
      prev: function () { goTo(st.at < 0 ? 0 : st.at - 1); },
      at: function () { return { n: st.at + 1, of: st.built ? st.built.changes.length : 0 }; },
      selection: selection,
      count: function () { return st.sel.size; },
      hasSelection: function () { return st.sel.size > 0; },
      clearSelection: function () { setSel(new Set()); },
      changed: function () { if (!st.stale) { st.stale = true; drawNotes(); } },
      busy: function (b) {
        st.busy = !!b;
        root.querySelectorAll('[data-gd="act"], [data-gd="lines"]').forEach(function (x) { x.disabled = st.busy; });
      },
      destroy: function () {
        st.destroyed = true;
        if (st.frame) cancelAnimationFrame(st.frame);
        clearTimeout(touch.timer);
        if (ro) ro.disconnect();
        root.remove();
      },
    };
    return view;
  }

  window.CrundiDiff = {
    render: render,
    prefs: prefs,
    setPref: setPref,
    parsePatch: parsePatch,
    fromTexts: fromTexts,
    patchFor: patchFor,
    words: words,
    rows: rows,
    BLOCK: BLOCK,
    WIDE: WIDE,
    SPLIT_AT: SPLIT_AT,
  };
})();
