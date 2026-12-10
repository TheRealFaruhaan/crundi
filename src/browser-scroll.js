/**
 * browser-scroll.js — browser_scroll as the input a person makes.
 *
 * A scroll used to be one `scrollBy` run in the page: the position jumped,
 * with no wheel or touch events and a single scroll event of the whole
 * distance. Pages that react to someone scrolling (a sticky header that
 * collapses, a bar that hides, lazy lists) saw nothing they recognise: on
 * Dhivo's home page the search header stayed expanded over the content, and
 * the next click landed on it.
 *
 * Now a scroll is delivered the way a person makes one, in steps:
 *
 *   wheel   trusted mouse-wheel ticks at a point over what is to scroll (the
 *           host's `browserWheel`: CDP Input.dispatchMouseEvent mouseWheel),
 *           a notch or so each, a moment apart;
 *   touch   finger swipes instead, while the tab emulates a touch device
 *           (the host's `browserTouch`, the steps browser_touch replays);
 *   script  for a host that has neither (a desktop app from before
 *           `browser-wheel`, the PC client), or when no point on the page
 *           would reach the right scroller: the page scrolls in steps over
 *           animation frames, with a wheel event before each step, so
 *           scroll-driven code still sees a gradual scroll. Every host can
 *           run it, because it is only browser_eval.
 *
 * Then it waits for the scrolling to settle (smooth scrolling, a snap), and
 * says what happened: how far it really moved, where it is now, and whether
 * that is the top or the bottom, so nobody keeps scrolling a page that is at
 * its end.
 *
 * Everything is planned HERE and the hosts only replay ticks and steps, as
 * with touch (browser-touch.js): a change to the pace needs no app update.
 * The one entry point is scrollWith(); browser.js gives it the IPC of
 * whichever host has the tab, and Cru's browser_do scroll calls the same
 * chat tool, so there is one path.
 */

/** A host that can replay wheel ticks announces this (register-native-host). */
export const WHEEL_CAPABILITY = 'browser-wheel';

// One notch of a mouse wheel scrolls about this far in Chrome.
const TICK_PX = 100;
// A long way takes bigger ticks, not more of them, so it stays about a second.
const MAX_TICKS = 20;
const TICK_GAP_MS = 30;
// Settled: no movement for this long (or the cap, for a page that never rests).
const SETTLE_QUIET_MS = 150;
const SETTLE_MAX_MS = 1500;
// A finger: how often it reports, how long it rests before lifting (so the
// page does not fling on), how many swipes one scroll may take (about two
// seconds' worth; a longer way is finished in steps by script).
const TOUCH_FRAME_MS = 16;
const TOUCH_MOVE_MS = 8;
const TOUCH_HOLD_MS = 110;
const MAX_SWIPES = 3;
// A finger has to travel this far before the page starts to follow it
// (Chrome's touch slop); the content moves by the rest.
const TOUCH_SLOP_PX = 15;
// Between two swipes the page only has to stop for a moment; the full wait
// comes once, at the end.
const BETWEEN_QUIET_MS = 60;
const BETWEEN_MAX_MS = 500;
// How many times the same input is tried again for what is left over.
const CORRECTIONS = 2;
// How long one step of a scroll's swipe may go unanswered: a page that
// navigates under the finger never answers it (browser_touch's own gestures
// have no such limit).
const SWIPE_STEP_TIMEOUT_MS = 2500;
// A page that cancelled the wheel and has not moved may only be late (a
// smooth-scroll script that waits before it starts): this long is waited
// before more is sent, so it does not get a second dose.
const LATE_MOVE_MS = 500;

/** The key of a tick's delta along the main axis of a move: 'dy' or 'dx'. */
const mainAxisOf = (go) => (Math.abs(go.y) >= Math.abs(go.x) ? 'dy' : 'dx');
const fin = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : 0));

/** `total` split into `n` whole parts that add up to it exactly. */
function parts(total, n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(Math.round((total * (i + 1)) / n) - Math.round((total * i) / n));
  return out;
}

/**
 * The wheel ticks for a scroll of (dx, dy) pixels: about a notch each, at
 * least three for anything but a nudge, never more than MAX_TICKS (a long
 * way is scrolled with a faster wheel, as a person does).
 * Returns { ticks: [{ dx, dy, wait }], ms }.
 */
export function planWheel(dx, dy, { maxTicks = MAX_TICKS } = {}) {
  dx = Math.round(fin(dx)); dy = Math.round(fin(dy));
  const far = Math.max(Math.abs(dx), Math.abs(dy));
  if (!far) return { ticks: [], ms: 0 };
  const n = Math.max(1, Math.min(maxTicks, Math.max(Math.ceil(far / TICK_PX), Math.min(3, Math.ceil(far / 10)))));
  const xs = parts(dx, n), ys = parts(dy, n);
  const ticks = [];
  for (let i = 0; i < n; i++) if (xs[i] || ys[i]) ticks.push({ dx: xs[i], dy: ys[i], wait: TICK_GAP_MS });
  return { ticks, ms: ticks.length * TICK_GAP_MS };
}

/**
 * The finger for a scroll of `distance` pixels along `axis` ('x' | 'y'):
 * swipes that start at `from` and drag the content, each at most `travel`
 * long (the touch slop included: the finger goes that much further than the
 * content moves), moved in steps, rested, then lifted. A positive distance
 * scrolls down (or right), so the finger goes up (or left).
 * Returns { steps (for browserTouch), ms, covered } — covered is how much of
 * the distance the swipes drag; the rest is left for the caller.
 */
export function planSwipes(axis, distance, from, travel, { maxSwipes = MAX_SWIPES } = {}) {
  distance = Math.round(fin(distance));
  travel = Math.max(0, Math.floor(fin(travel)));
  const steps = [];
  let ms = 0, covered = 0;
  if (!distance || travel < 8 || !from) return { steps, ms, covered };
  const sign = distance > 0 ? 1 : -1;
  const pt = (along) => ({ x: Math.round(axis === 'x' ? from.x - sign * along : from.x), y: Math.round(axis === 'y' ? from.y - sign * along : from.y), id: 0 });
  const push = (type, points, wait) => { steps.push({ type, points, wait }); ms += wait; };
  let left = Math.abs(distance);
  for (let s = 0; s < maxSwipes && left > 0; s++) {
    // The finger goes the slop further than the content is to move.
    const drag = Math.min(left, Math.max(1, travel - TOUCH_SLOP_PX));
    const len = Math.min(travel, drag + TOUCH_SLOP_PX);
    const n = Math.max(4, Math.min(12, Math.round(len / 32)));
    push('touchStart', [pt(0)], TOUCH_FRAME_MS);
    for (let i = 1; i <= n; i++) push('touchMove', [pt((len * i) / n)], i === n ? TOUCH_HOLD_MS : TOUCH_MOVE_MS);
    push('touchEnd', [], 30);
    left -= drag; covered += drag;
  }
  return { steps, ms, covered: sign * covered };
}

// ─── In the page ───
//
// Real functions shipped with .toString(), as in browser-touch.js: they must
// stay self-contained (no closure over anything in this module).
//
// Who gets a wheel tick, in short:
//   - A wheel LISTENER that could cancel is only a hint (the host can list
//     listeners, see vetScripts). Among the points a tick could go to, one
//     without such a listener is preferred when there is one; when every
//     point has one (a wrapper round everything, rows that all listen) the
//     tick goes where it would have gone anyway.
//   - A cancel is SEEN when an element cancelled a tick and the scroller
//     then stayed still (a map zooms, an editor scrolls its own text, a
//     dialog holds the scroll). A page that cancels the wheel and moves
//     itself (a smooth-scroll script) shows no such thing, and neither does
//     a cancel by the page as a whole (window, document, html, body): that
//     is how those pages scroll, and ticks go on as they always did.
//   - What is blamed for a seen cancel is the element that was under the
//     pointer for that tick, never the one that owns the listener, never the
//     scroller. For the rest of that scroll, ticks go only to points the
//     look found free; with none, the scroll is finished by script and the
//     answer names what was under the pointer.
//   - Between scrolls only those very elements are remembered
//     (window.__crundiWheelTakers), and only as a hint like a listener: a
//     point on one is less preferred. One is forgotten as soon as a tick
//     over it goes through.

/**
 * Finds what is to scroll and where the input goes.
 *
 *   mode 'probe'  resolves the scroller (the tool's selector `sel`, or the
 *                 page), keeps it on window.__crundiScroll for the scripts
 *                 that follow, starts watching who cancels a wheel there, and
 *                 returns JSON: { ok, missing?, touch, snap, target, pos, max,
 *                 point, start, vw, vh }.
 *   mode 'point'  for the scroller kept, JSON { x, y, at } (or a promise of
 *                 it, while the tick before is still on its way through the
 *                 page): a point where a wheel going (dx, dy) reaches IT:
 *                 nothing nested over it that would scroll instead, no frame,
 *                 no wheel-taker, and none of those on the way under the
 *                 pointer either. The last point (lx, ly) first, so the
 *                 pointer stays still when it can. `at` is where the scroller
 *                 is now. null when there is no point (it is covered, off the
 *                 screen, at its end, or everything on it takes the wheel);
 *                 { gone: true } when the scroll's state is not on the page
 *                 any more (the page navigated). The host asks before every
 *                 tick: what is under the pointer changes as the page moves.
 *                 With `vet` (the server sent the look scripts) the answer
 *                 may also carry `vet: [[x, y], ...]`: "look at what is at
 *                 these points and ask again" (with `looked` true). A host
 *                 that cannot look just sends the tick to the point given.
 *   mode 'start'  the same for a finger: JSON { x, y, travel } where a swipe
 *                 that scrolls along the main axis of (dx, dy) starts.
 */
function pageScrollAim(mode, sel, dx, dy, lx, ly, tick, call, vet, looked) {
  var W = window, D = document;
  var root = D.scrollingElement || D.documentElement;
  function label(el) {
    if (el === root) return 'page';
    var s = el.tagName.toLowerCase();
    if (el.id) s += '#' + el.id;
    var c = typeof el.className === 'string' ? el.className.trim() : '';
    if (c) s += '.' + c.split(/\s+/).slice(0, 2).join('.');
    return s;
  }
  function pos(el) { return el === root ? { x: W.scrollX, y: W.scrollY } : { x: el.scrollLeft, y: el.scrollTop }; }
  function max(el) { return { x: Math.max(0, el.scrollWidth - el.clientWidth), y: Math.max(0, el.scrollHeight - el.clientHeight) }; }
  // Can a person's wheel or finger scroll it along that axis (not only a script)?
  function userScrolls(el, ax) {
    if (el === root) {
      var o = getComputedStyle(D.documentElement)[ax === 'y' ? 'overflowY' : 'overflowX'];
      return o !== 'hidden' && o !== 'clip';
    }
    return /(auto|scroll|overlay)/.test(getComputedStyle(el)[ax === 'y' ? 'overflowY' : 'overflowX']);
  }
  // Room to move that way: more than `least` pixels of it.
  function roomFor(el, ax, d, least) {
    var p = pos(el)[ax], m = max(el)[ax], l = least || 0.5;
    return d > 0 ? p < m - l : (d < 0 ? p > l : false);
  }
  // Does it snap along that axis (scroll-snap-type)? Then a small move does
  // not end where it was sent: the scroller decides.
  function snaps(el, ax) {
    var list = el === root ? [D.documentElement, D.body] : [el];
    for (var i = 0; i < list.length; i++) {
      if (!list[i]) continue;
      var v = String(getComputedStyle(list[i]).scrollSnapType || '');
      if (!v || v === 'none') continue;
      if (/both/.test(v) || !/\b(x|y|block|inline)\b/.test(v)) return true;
      if (ax === 'y' ? /\b(y|block)\b/.test(v) : /\b(x|inline)\b/.test(v)) return true;
    }
    return false;
  }
  // Answers kept for this one call: on a deeply nested page every element
  // shares most of what it sits in, and walking that again for each point
  // is what made a scroll there slow.
  var memo = typeof Map === 'function' ? { taker: new Map(), rides: new Map(), suspect: new Map() } : null;
  function walk(kind, from, stop, test, miss) {
    var m = memo && memo[kind], seenHere = [], res = miss;
    for (var n = from; n && n.nodeType === 1 && !stop(n); n = n.parentElement) {
      if (m && m.has(n)) { res = m.get(n); break; }
      seenHere.push(n);
      var t = test(n);
      if (t !== undefined) { res = t; break; }
    }
    if (m) for (var i = 0; i < seenHere.length; i++) m.set(seenHere[i], res);
    return res;
  }
  // What a wheel or a finger at `from` would scroll along that axis: the
  // nearest scroller that can still move that way, else the page.
  function taker(from, ax, d) {
    return walk('taker', from, function (n) { return n === D.body || n === D.documentElement; },
      function (el) { return el !== root && userScrolls(el, ax) && roomFor(el, ax, d) ? el : undefined; }, root);
  }
  var ax = Math.abs(dy) >= Math.abs(dx) ? 'y' : 'x';
  var d = ax === 'y' ? dy : dx;
  var vw = W.innerWidth, vh = W.innerHeight;
  var T = root, S = null;
  if (mode === 'probe') {
    if (sel) {
      var found = null;
      try { found = D.querySelector(sel); } catch (e) { found = null; }
      if (!found) return JSON.stringify({ ok: false, missing: true });
      T = found === D.body || found === D.documentElement ? root : found;
    } else if (!roomFor(root, 'y', dy, 2) && !roomFor(root, 'x', dx, 2)) {
      // The page itself cannot move that way (a pixel of slack is not room):
      // what is under its middle may (an app whose content scrolls in a box).
      var mid = D.elementFromPoint(vw / 2, vh / 2);
      if (mid && d) T = taker(mid, ax, d);
    }
    var old = W.__crundiScroll;
    if (old && old.watch) { try { W.removeEventListener('wheel', old.watch, true); } catch (e) { /* gone */ } }
    // The elements a cancel was blamed on stay on the page between scrolls
    // (window.__crundiWheelTakers), as a hint for where not to aim first.
    var kept = [];
    try { kept = (Array.isArray(W.__crundiWheelTakers) ? W.__crundiWheelTakers : []).filter(function (n) { return n && n.isConnected; }).slice(-12); } catch (e) { kept = []; }
    try { Object.defineProperty(W, '__crundiWheelTakers', { value: kept, configurable: true, writable: true, enumerable: false }); } catch (e) { W.__crundiWheelTakers = kept; }
    // cancels: cancels seen in THIS scroll; took: what was under the pointer
    // for the first of them.
    S = { el: T, remembered: kept, cancels: 0, cancelled: 0, rootCancelled: false, took: '', last: null, doubt: null, call: null, given: 0, from: null };
    // seen: elements the host has looked at; sig: those with a wheel
    // listener that could cancel (a hint, no more).
    S.seen = typeof WeakSet === 'function' ? new WeakSet() : null;
    S.sig = typeof WeakSet === 'function' ? new WeakSet() : null;
    S.pos = function () { return pos(T); };
    // Who cancels a wheel? Seen from inside the event: a mark on every node
    // of its path, added as it starts (so after the page's own listeners on
    // that node), notes the first node, going up, at which it was cancelled.
    // Only one thing is asked of it: an element, or the page as a whole?
    S.watch = function (e) {
      var L = { e: e, first: null };
      S.last = L;
      S.pending = false;
      S.heard = true;
      var path = e.composedPath ? e.composedPath() : [];
      for (var i = 0; i < path.length; i++) {
        if (!path[i] || !path[i].addEventListener) continue;
        (function (node) {
          node.addEventListener('wheel', function (ev) { if (ev === e && !L.first && e.defaultPrevented) L.first = node; }, { once: true, passive: true });
        })(path[i]);
      }
    };
    var forget = function (under) {
      for (var i = kept.length - 1; i >= 0; i--) if (kept[i] === under || kept[i].contains(under)) kept.splice(i, 1);
    };
    // Read after the event is over (the next aim, the next step, the
    // settle). A cancel by an element raises a doubt, which `judge` settles.
    S.verdict = function () {
      var L = S.last;
      S.last = null;
      if (!L) return;
      // What was under the pointer: never the scroller, nor what it sits in.
      var t = L.e.target;
      if (t && t.nodeType === 3) t = t.parentElement;
      var under = t && t.nodeType === 1 && t !== D.documentElement && t !== D.body && t !== T && !t.contains(T) ? t : null;
      if (!L.e.defaultPrevented) {
        // The page scrolls for a wheel in the ordinary way (so a cancel
        // later in this scroll is a cancel, however the page is moving).
        S.plain = true;
        // A tick over something remembered went through: it is forgotten.
        if (under && L.e.isTrusted && L.e.cancelable && kept.length) forget(under);
        return;
      }
      S.cancelled++;
      var by = L.first;
      // The page as a whole cancelled it (or nothing under the pointer can
      // be blamed): ticks go on, as they always did on such a page.
      if (!under || !by || by.nodeType !== 1 || by === D.documentElement || by === D.body) { S.rootCancelled = true; return; }
      S.doubt = { under: under, pos: S.gavePos || pos(T), t: Date.now(), sure: !!S.plain };
    };
    // True once there is no doubt left. On a page that has scrolled for
    // ticks in the ordinary way, a cancelled one is a cancel. On one where
    // every tick so far was cancelled: the scroller moved after it, so that
    // is how this page scrolls (a smooth-scroll script) and nothing was
    // taken; it stayed still for 300 ms, so a cancel was seen.
    S.judge = function () {
      var q = S.doubt;
      if (!q) return true;
      var p = pos(T);
      if (!q.sure && (p.x !== q.pos.x || p.y !== q.pos.y)) { forget(q.under); S.doubt = null; return true; }
      if (!q.sure && Date.now() - q.t < 300) return false;
      S.doubt = null;
      S.cancels++;
      if (!S.took) S.took = label(q.under);
      if (kept.indexOf(q.under) < 0) kept.push(q.under);
      return true;
    };
    try { W.addEventListener('wheel', S.watch, { capture: true, passive: true }); } catch (e) { /* no watching */ }
    try { Object.defineProperty(W, '__crundiScroll', { value: S, configurable: true, writable: true, enumerable: false }); } catch (e) { W.__crundiScroll = S; }
  } else {
    S = W.__crundiScroll || null;
    // The scroll's state is not on this page: it navigated. Nothing more is
    // sent to whatever page this now is.
    if (!S) return JSON.stringify(mode === 'point' ? { gone: true } : null);
    T = S.el && (S.el === root || S.el.isConnected) ? S.el : root;
  }

  // The part of it a pointer can be over.
  var box = { left: 0, top: 0, right: vw, bottom: vh };
  if (T !== root) {
    var r = T.getBoundingClientRect();
    box = { left: Math.max(0, r.left), top: Math.max(0, r.top), right: Math.min(vw, r.right), bottom: Math.min(vh, r.bottom) };
  }
  var bw = box.right - box.left, bh = box.bottom - box.top;
  function inBox(x, y) { return x >= box.left && x < box.right && y >= box.top && y < box.bottom; }
  // Input at this element reaches the scroller: it is no frame (a frame
  // scrolls its own document), and nothing nested in between would scroll
  // instead.
  function free(el) {
    if (/^(IFRAME|FRAME|EMBED|OBJECT)$/.test(el.tagName)) return false;
    return taker(el, ax, d) === T;
  }
  // Does it move when the scroller scrolls (not fixed or stuck over it)?
  function rides(el) {
    return walk('rides', el, function (n) { return n === T || n === D.documentElement; },
      function (n) { var p = getComputedStyle(n).position; return p === 'fixed' || p === 'sticky' ? false : undefined; }, true);
  }
  // Made to take a wheel itself (a canvas zooms or pans, an editor scrolls
  // its own text): never the first choice for where the wheel goes.
  function suspect(el) {
    return walk('suspect', el, function (n) { return n === T || n === D.body || n === D.documentElement; },
      function (n) { return /^(CANVAS|VIDEO|TEXTAREA|SELECT)$/.test(n.tagName) || n.isContentEditable || n.getAttribute('role') === 'application' || typeof n.onwheel === 'function' ? true : undefined; }, false);
  }
  // A point for a finger: the element there takes the input.
  function takes(x, y) {
    if (!inBox(x, y)) return false;
    var el = D.elementFromPoint(x, y);
    return !!el && free(el);
  }
  // A point for a wheel, or null: the element there takes it, and so does
  // everything the scroll brings under the pointer for as far as `reach`
  // (what the ticks already sent have still to move the page, and the next
  // one: a map just below the pointer is under it before the first tick has
  // finished moving the page). Returns { x, y, el, path, dist } with what
  // passes under the pointer and how far away each is.
  function look(x, y, reach) {
    if (!inBox(x, y)) return null;
    var el = D.elementFromPoint(x, y);
    if (!el || !free(el)) return null;
    var path = [], dist = [];
    if (reach > 0 && rides(el)) {
      var sgn = d > 0 ? 1 : -1, prev = el;
      for (var s = 40; s <= reach; s += 40) {
        var nx = ax === 'x' ? x + sgn * s : x, ny = ax === 'y' ? y + sgn * s : y;
        if (!inBox(nx, ny)) break;
        var next = D.elementFromPoint(nx, ny);
        if (!next || next === prev) continue;
        prev = next;
        if (!rides(next)) continue;       // a bar that stays put does not come under the pointer
        if (!free(next)) return null;
        path.push(next);
        dist.push(s);
      }
    }
    return { x: x, y: y, el: el, path: path, dist: dist };
  }
  // The elements the host looks at for one element: itself and the dozen
  // things it sits in, never the scroller or what the scroller sits in (a
  // listener there is on every point alike, and says nothing about one).
  function chainOf(el, fn) {
    for (var n = el, k = 0; n && k < 12 && n.nodeType === 1 && n !== T && n !== D.body && n !== D.documentElement; n = n.parentElement, k++) if (fn(n)) return true;
    return false;
  }
  function unseen(el) { return !!(S && S.seen) && chainOf(el, function (n) { return !S.seen.has(n); }); }
  // A listener on it, or on what it sits in, could cancel a wheel, or a
  // cancel was blamed on it in an earlier scroll: a hint, either way.
  function hinted(el) { return !!(S && S.sig) && chainOf(el, function (n) { return S.sig.has(n) || S.remembered.indexOf(n) >= 0; }); }
  var fr = [0.5, 0.25, 0.75, 0.08, 0.92, 0.97, 0.03];
  function wheelPoint() {
    if (!d || bw < 4 || bh < 4 || !userScrolls(T, ax) || !roomFor(T, ax, d)) return null;
    // A cancel was seen in this scroll: from now on only a point the look
    // found free (below). A second one, at such a point: no more ticks.
    if (S && S.cancels >= 2) return null;
    // How far the page still has to move for the ticks already sent.
    var step = Math.abs(tick || 0) || Math.min(100, Math.abs(d));
    var owed = 0;
    if (S && S.from && S.given) owed = Math.max(0, S.given * step - Math.abs(pos(T)[ax] - S.from[ax]));
    if (S) S.owed = owed;
    var reach = Math.min(900, owed + step + 60);
    var here = lx != null && ly != null ? look(lx, ly, reach) : null;
    if (here && suspect(here.el)) here = null;
    var all = null;
    var scan = function () {
      if (all) return all;
      all = [];
      for (var i = 0; i < fr.length; i++) for (var j = 0; j < fr.length; j++) {
        var c = look(Math.round(box.left + bw * fr[j]), Math.round(box.top + bh * fr[i]), reach);
        if (c) all.push(c);
      }
      var clean = all.filter(function (c) { return !suspect(c.el) && !c.path.some(suspect); });
      if (clean.length) all = clean;
      return all;
    };
    var out = function (c, vetPoints, rk) {
      var o = { x: c.x, y: c.y };
      if (vetPoints && vetPoints.length) o.vet = vetPoints;
      if (S) S.rank = rk || 0;
      return o;
    };

    if (!vet) {
      // No look (the probe's first guess, and the script way's place for
      // its wheel event): the pointer stays where it is while that works,
      // else the first point that takes the wheel, the middle first. Only
      // what is made to take a wheel itself (a canvas, a video, a text box,
      // something editable) is avoided, as `scan` does.
      if (S && S.cancels && mode === 'point') return null;   // after a seen cancel, and no look to find a free point
      if (here) return out(here);
      return scan().length ? out(all[0]) : null;
    }

    // With the look. Where the tick goes when nothing better is known is
    // where it always went: the pointer stays, else the first point that
    // takes it. That point is in every answer, so a host that cannot look
    // (or whose look failed) sends its tick there and loses nothing.
    var usual = here || scan()[0] || null;
    if (!usual) return null;
    if (!S || !S.seen) return S && S.cancels ? null : out(usual);
    // After a seen cancel only a free point will do: no "usual" one goes out
    // with a request to look, and none when every point has a listener.
    var strict = S.cancels > 0;
    if (strict) S.rest = 0;
    // The points of a candidate (and, with `column`, of everything on its
    // way to the edge) whose elements the host has not looked at yet.
    var toLook = function (c, pts) {
      if (unseen(c.el)) pts.push([c.x, c.y]);
      var sgn = d > 0 ? 1 : -1, prev = c.el;
      for (var s = 40; s <= 900 && pts.length < 60; s += 40) {
        var nx = ax === 'x' ? c.x + sgn * s : c.x, ny = ax === 'y' ? c.y + sgn * s : c.y;
        if (!inBox(nx, ny)) break;
        var e = D.elementFromPoint(nx, ny);
        if (!e || e === prev) continue;
        prev = e;
        if (unseen(e)) pts.push([nx, ny]);
      }
      return pts;
    };
    // 1: no listener that could cancel at the point, nor on anything this
    //    tick brings under it (the browser moves the page first and only
    //    then finds what the wheel event lands on, so the tick's own step
    //    counts: that is what `reach` covers);
    // 3: there is one; 0: not looked at yet.
    var rank = function (c) {
      if (unseen(c.el)) return 0;
      for (var i = 0; i < c.path.length; i++) if (unseen(c.path[i])) return 0;
      if (hinted(c.el)) return 3;
      for (var j = 0; j < c.path.length; j++) if (hinted(c.path[j])) return 3;
      return 1;
    };
    // Every point had a listener that could cancel the last time they were
    // weighed (a wrapper round everything, cells that all listen): for the
    // next few ticks nothing is looked at or weighed, and the tick goes
    // where it always did. Then once more, each time after a longer while.
    if (S.rest > 0) { S.rest--; return out(usual, null, 0); }
    // (At most three looks for one tick: what is still not looked at after
    // that counts as "could cancel", and the tick goes where it always did.)
    if (!looked) S.asks = 0;
    var ask = function (pts) { S.asks++; if (strict) { S.rank = 0; return { vet: pts }; } return out(usual, pts); };
    // The pointer stays where it is while nothing there could cancel.
    if (here) {
      var rk = rank(here);
      if (rk === 0 && S.asks < 3) { var col = toLook(here, []); if (col.length) return ask(col); }
      if (rk === 1) { S.hadClean = true; S.rested = 0; return out(here, null, 1); }
    }
    // It cannot stay: every point is weighed. Their own elements first (a
    // point on something that listens is out whatever is on its way)...
    var list = scan(), pts = [], best = null;
    for (var a = 0; a < list.length; a++) if (unseen(list[a].el)) pts.push([list[a].x, list[a].y]);
    if (pts.length && S.asks < 3) return ask(pts);
    // ...then, for those on nothing that listens, what is on their way.
    pts = [];
    for (var c2 = 0; c2 < list.length && !best; c2++) {
      if (unseen(list[c2].el) || hinted(list[c2].el)) continue;
      var rr = rank(list[c2]);
      if (rr === 1) best = list[c2];
      else if (rr === 0 && pts.length < 120) toLook(list[c2], pts);
    }
    if (best) { S.hadClean = true; S.rested = 0; return out(best, null, 1); }
    if (pts.length && S.asks < 3) return ask(pts);
    // Every point has a listener that could cancel (a wrapper round
    // everything, rows that all listen): the tick goes where it always did.
    if (strict) return null;
    S.rested = Math.min(32, (S.rested || 4) * 2);
    S.rest = S.rested;
    return out(usual, null, 3);
  }
  // A finger starts at the far edge (it drags against the scroll) and can
  // travel the box, less a margin at each end.
  function fingerStart() {
    if (!d || bw < 20 || bh < 20 || !userScrolls(T, ax) || !roomFor(T, ax, d)) return null;
    var size = ax === 'y' ? bh : bw, edge = Math.max(6, Math.min(40, size * 0.12));
    for (var k = 0; k < fr.length; k++) {
      var sx, sy;
      if (ax === 'y') { sx = Math.round(box.left + bw * fr[k]); sy = Math.round(d > 0 ? box.bottom - edge : box.top + edge); }
      else { sy = Math.round(box.top + bh * fr[k]); sx = Math.round(d > 0 ? box.right - edge : box.left + edge); }
      if (takes(sx, sy)) return { x: sx, y: sy, travel: Math.max(0, Math.floor(size - 2 * edge)) };
    }
    return null;
  }
  if (mode === 'point') {
    var t0 = Date.now(), tw = 0;
    // The tick before this one may still be on its way through the page
    // (the browser can hold a wheel event back for some 400 ms after the
    // host's call has returned), and who cancelled it, and whether the page
    // moved for it all the same, is only known a moment after it has been.
    // So both are waited for: patiently while wheel events do arrive,
    // briefly and never again on a page where none ever shows (deaf).
    var ready = function () {
      if (S.pending && !S.deaf && !(looked && S.offered)) {
        // (Once it has waited the full time in vain, for a tick the browser
        // merged into another, it waits only briefly for the rest of the scroll.)
        if (Date.now() - t0 > (S.heard ? (S.slow ? 150 : 900) : 200)) { if (S.heard) S.slow = true; else S.deaf = true; S.pending = false; } else return false;
      }
      S.verdict();
      return S.judge();
    };
    var give = function (resolve) {
      if (!ready()) return setTimeout(function () { give(resolve); }, 8);
      // A new browserWheel: nothing of it is on its way yet.
      if (S.call !== call) { S.call = call; S.given = 0; S.from = pos(T); S.offered = false; }
      // The host asks again after a look: the point it was given before
      // that look was not used.
      if (looked && S.offered) { S.given = Math.max(0, S.given - 1); S.offered = false; }
      S.pending = false;
      var p = wheelPoint();
      // Only points with a listener that could cancel, while the page has
      // still to move for ticks already sent: by the time this tick lands,
      // something else is under the pointer. So the page is given a moment
      // to catch up, and the points are weighed again where it then is.
      if (p && !p.vet && S.rank === 3 && S.hadClean && S.owed > 0 && tw < 250) {
        S.rest = 0;   // (this weighing does not count: it is done again)
        if (!tw) tw = 1;
        var began = Date.now();
        return setTimeout(function () { tw += Date.now() - began; give(resolve); }, 12);
      }
      S.offered = !!(p && p.vet && p.x != null);
      if (p && p.x != null) { S.pending = true; S.given++; S.gavePos = pos(T); p.at = pos(T); }   // a tick is on its way to that point
      resolve(JSON.stringify(p));
    };
    return new Promise(give);
  }
  if (S.verdict) { S.verdict(); S.judge(); }
  if (mode === 'start') return JSON.stringify(fingerStart());
  var touch = false;
  try { touch = navigator.maxTouchPoints > 0 && W.matchMedia('(pointer: coarse)').matches; } catch (e) { touch = false; }
  return JSON.stringify({ ok: true, touch: touch, snap: snaps(T, ax), target: label(T), pos: pos(T), max: max(T), point: wheelPoint(), start: fingerStart(), vw: vw, vh: vh });
}

/**
 * Waits until the scroller has not moved for `quiet` ms (at most `cap`), then
 * says where it is, and whether something was seen to take the wheel on the
 * way (`took`: what; `rootCancelled`: the page as a whole cancelled one).
 * { gone: true } when the scroll's state is not on the page any more (it
 * navigated). `done` clears what the scroll left on the page.
 */
function pageScrollSettle(quiet, cap, done) {
  var W = window, D = document;
  var root = D.scrollingElement || D.documentElement;
  var S = W.__crundiScroll;
  if (!S) return JSON.stringify({ gone: true });
  var T = S.el && (S.el === root || S.el.isConnected) ? S.el : root;
  function pos() { return T === root ? { x: W.scrollX, y: W.scrollY } : { x: T.scrollLeft, y: T.scrollTop }; }
  function state() {
    if (S.verdict) { S.verdict(); S.judge(); }
    var out = { pos: pos(), max: { x: Math.max(0, T.scrollWidth - T.clientWidth), y: Math.max(0, T.scrollHeight - T.clientHeight) },
      cancelled: S.cancelled || 0, took: S.took || '', rootCancelled: !!S.rootCancelled };
    if (done) {
      if (S.watch) { try { W.removeEventListener('wheel', S.watch, true); } catch (e) { /* gone */ } }
      try { delete W.__crundiScroll; } catch (e) { W.__crundiScroll = undefined; }
    }
    return JSON.stringify(out);
  }
  return new Promise(function (resolve) {
    var t0 = Date.now(), last = pos(), since = t0;
    (function look() {
      var p = pos(), now = Date.now();
      if (p.x !== last.x || p.y !== last.y) { last = p; since = now; }
      // A doubt about who cancelled the last tick is settled before the answer.
      if (S.verdict) S.verdict();
      var sure = !S.judge || S.judge();
      if ((sure && now - since >= quiet) || now - t0 >= cap) return resolve(state());
      setTimeout(look, 25);
    })();
  });
}

/**
 * The script way: the scroller moves in steps, a frame apart, with a wheel
 * event before each (not trusted, but what wheel listeners are called with),
 * so the page sees a gradual scroll and many scroll events, not one jump.
 * A listener that cancels the wheel is obeyed: that step does not scroll
 * (a smooth-scroll script then moves the page itself). But once a cancel
 * was SEEN in this scroll (an element cancelled a step and the page stayed
 * still: a map under the pointer), the events go to the scroller itself,
 * past what is under the pointer.
 * `past`: a second try after a round the page cancelled whole: its events
 * go to the scroller itself too, not again to what is under the pointer.
 * Answers 'gone' when the scroll's state is not on the page (it navigated).
 */
function pageScrollSteps(steps, x, y, past) {
  var W = window, D = document;
  var root = D.scrollingElement || D.documentElement;
  var S = W.__crundiScroll;
  if (!S) return 'gone';
  var T = S.el && (S.el === root || S.el.isConnected) ? S.el : root;
  var own = T === root ? D.documentElement : T;
  var frame = function (ms) {
    return new Promise(function (r) {
      var done = false, go = function () { if (!done) { done = true; r(); } };
      setTimeout(function () { try { W.requestAnimationFrame(go); } catch (e) { go(); } setTimeout(go, 60); }, Math.max(0, ms));
    });
  };
  // Who cancelled the step before, and did the page move for it all the same?
  var sure = function () {
    return new Promise(function (r) {
      (function wait() { if (W.__crundiScroll !== S) return r(); S.verdict(); if (S.judge()) return r(); setTimeout(wait, 10); })();
    });
  };
  var i = 0;
  return (function next() {
    if (W.__crundiScroll !== S) return 'gone';
    if (i >= steps.length) return 'ok';
    var st = steps[i++];
    var at = null;
    try { at = D.elementFromPoint(x, y); } catch (e) { at = null; }
    // Once a cancel was seen in this scroll, the event goes to the scroller
    // itself, past whatever is under the pointer.
    if (at && (past || S.cancels || /^(IFRAME|FRAME|EMBED|OBJECT)$/.test(at.tagName))) at = null;
    S.gavePos = S.pos();
    var go = true;
    try {
      go = (at || own).dispatchEvent(new WheelEvent('wheel', {
        bubbles: true, cancelable: true, composed: true, view: W, clientX: x, clientY: y, deltaX: st.dx, deltaY: st.dy, deltaMode: 0,
      }));
    } catch (e) { go = true; }
    if (go) {
      var by = T === root ? W : T;
      try { by.scrollBy({ left: st.dx, top: st.dy, behavior: 'instant' }); } catch (e) { by.scrollBy(st.dx, st.dy); }
    }
    return frame(st.wait).then(sure).then(next);
  })();
}

/**
 * For the host's look: the elements at these points ([[x, y], ...]), each
 * with the dozen things it sits in (never the scroller, nor what the
 * scroller sits in), each once, that it has not looked at in this scroll.
 * The host lists each one's listeners (only the debugger can) and hands
 * what it found to pageScrollMark.
 */
function pageScrollStack(points) {
  var S = window.__crundiScroll, out = [];
  if (!S || !S.seen) return out;
  var root = document.scrollingElement || document.documentElement;
  var T = S.el && (S.el === root || S.el.isConnected) ? S.el : root;
  var had = new Set();
  for (var i = 0; i < points.length && out.length < 400; i++) {
    for (var n = document.elementFromPoint(points[i][0], points[i][1]), k = 0; n && k < 12 && n.nodeType === 1 && n !== T && n !== document.body && n !== document.documentElement; n = n.parentElement, k++) {
      if (S.seen.has(n) || had.has(n)) continue;
      had.add(n);
      out.push(n);
    }
  }
  return out;
}

/**
 * Called on the array pageScrollStack returned (`this`), with one entry per
 * element: '' when it has no wheel listener that could cancel a wheel, else
 * any text. Every element is now seen; a listener is kept as a HINT for
 * where to aim, never as a reason to keep the wheel off something.
 */
function pageScrollMark(sigs) {
  var S = window.__crundiScroll;
  if (!S || !S.seen) return 0;
  for (var i = 0; i < this.length; i++) {
    S.seen.add(this[i]);
    if (sigs && sigs[i] && S.sig) S.sig.add(this[i]);
  }
  return this.length;
}

export const probeScript = (selector, dx, dy) => `(${pageScrollAim.toString()})('probe',${JSON.stringify(selector || '')},${Number(dx) || 0},${Number(dy) || 0})`;
/**
 * For the host's browserWheel: a function of the pointer's last (x, y) that
 * answers where the next tick goes (JSON { x, y }) or null to stop. The host
 * runs `(${'${aim}'})(x, y)` in the page before every tick. `tick` is the size
 * of one tick and `call` a number of this browserWheel: with them the page
 * knows how far the ticks already sent have still to move it, and looks that
 * far ahead for what would come under the pointer. `vet`: the server sent
 * the look scripts too (see vetScripts), so the answer may ask for a look.
 * The host runs it as `(aim)(x, y)`, and `(aim)(x, y, true)` after a look.
 */
export const aimScript = (dx, dy, tick = 0, call = 0, vet = true) => `(function(lx,ly,looked){return (${pageScrollAim.toString()})('point','',${Number(dx) || 0},${Number(dy) || 0},lx,ly,${Math.abs(Number(tick)) || 0},${Number(call) || 0},${vet ? 'true' : 'false'},looked)})`;
/**
 * For the host's browserWheel, with `aim`: the two page functions it needs
 * when the aim's answer carries `vet: points`. The host evaluates
 * `(${'${stack}'})(points)` keeping the array it returns, asks the debugger for
 * the listeners of each element in it (DOMDebugger.getEventListeners), calls
 * `mark` on the array with one text per element ('' for none; else where its
 * wheel, mousewheel or DOMMouseScroll listeners that are not passive are),
 * and asks the aim again as `(aim)(x, y, true)`. A host that cannot do this
 * sends its tick to the point the answer gave: nothing is lost.
 */
export const vetScripts = () => ({ stack: `(${pageScrollStack.toString()})`, mark: pageScrollMark.toString() });
export const startScript = (dx, dy) => `(${pageScrollAim.toString()})('start','',${Number(dx) || 0},${Number(dy) || 0})`;
export const settleScript = (done = false, quiet = SETTLE_QUIET_MS, cap = SETTLE_MAX_MS) => `(${pageScrollSettle.toString()})(${quiet},${cap},${done ? 'true' : 'false'})`;
export const stepsScript = (steps, x, y, past = false) => `(${pageScrollSteps.toString()})(${JSON.stringify(steps)},${Number(x) || 0},${Number(y) || 0},${past ? 'true' : 'false'})`;

/** The page the scroll was on is not there any more (it navigated). */
class Gone extends Error {}

function parse(v) {
  if (v && typeof v === 'object') return v;
  try { return JSON.parse(v); } catch { return null; }
}

/** The answer: the old `{ ok: true }`, and what happened. A pixel short of an end is that end. */
function answer({ asked, before, now, target, note }) {
  const moved = { x: Math.round(now.pos.x - before.x), y: Math.round(now.pos.y - before.y) };
  const out = {
    ok: true,
    moved,
    position: { x: Math.round(now.pos.x), y: Math.round(now.pos.y) },
    atTop: now.pos.y <= 1,
    atBottom: now.pos.y >= now.max.y - 1,
  };
  if (asked.x || now.max.x > 0) { out.atLeft = now.pos.x <= 1; out.atRight = now.pos.x >= now.max.x - 1; }
  if (target && target !== 'page') out.scrolled = target;
  const what = target && target !== 'page' ? target : 'the page';
  const stuck = [];
  if (asked.y > 0 && out.atBottom && moved.y < asked.y) stuck.push('bottom');
  if (asked.y < 0 && out.atTop && moved.y > asked.y) stuck.push('top');
  if (asked.x > 0 && out.atRight && moved.x < asked.x) stuck.push('right edge');
  if (asked.x < 0 && out.atLeft && moved.x > asked.x) stuck.push('left edge');
  if (stuck.length) out.note = `${what} is at its ${stuck.join(' and ')}: it cannot scroll further that way.`;
  else if (note) out.note = note;
  else if ((asked.x || asked.y) && !moved.x && !moved.y) out.note = `${what} did not move, though it has room to scroll.`;
  return out;
}

/**
 * Scroll a tab by (x, y) pixels (y down), the page or `selector`.
 *
 *   send(type, payload, timeoutMs) → Promise<result>   the tab's host (IPC)
 *   can: { wheel, touch }                              what that host replays
 *
 * Never an error where the old one-jump scroll worked, and never nothing
 * where it moved: with no way to do better (the page cannot be asked, or it
 * cancels every wheel) it does what was done before.
 * The result also carries `input` ('wheel' | 'touch' | 'script' | 'jump' |
 * 'none'): how it was delivered, for the tests; browser.js leaves it out of
 * the tool's answer.
 */
export async function scrollWith({ send, can = {}, ipcTimeoutMs = 30000 }, key, { x, y, selector } = {}) {
  const asked = { x: Math.round(fin(x)), y: Math.round(fin(y)) };
  const evalPage = async (code, extraMs = 0) => {
    const r = await send('browserEval', { key, code }, ipcTimeoutMs + extraMs);
    if (!r || !r.ok) throw new Error((r && r.error) || 'The page did not answer');
    return parse(r.result);
  };
  // What was done before: one jump, by the host's own scroll.
  const jump = async (dx, dy) => {
    const r = await send('browserScroll', { key, x: dx, y: dy, selector }, ipcTimeoutMs);
    if (!r || !r.ok) return { ok: false, error: (r && r.error) || 'Scroll failed' };
    return { ok: true, input: 'jump' };
  };

  let probe = null;
  try { probe = await evalPage(probeScript(selector, asked.x, asked.y)); } catch { probe = null; }
  if (!probe) return jump(asked.x, asked.y);
  if (!probe.ok) {
    // As before, a selector that matches nothing is not an error; now it says so.
    return { ok: true, moved: { x: 0, y: 0 }, input: 'none', note: `Nothing on the page matches ${JSON.stringify(String(selector))}: nothing was scrolled.` };
  }
  const before = probe.pos;
  // rested: the page was seen at rest and nothing was sent since, so the
  // last look only has to read where it is.
  let rested = true;
  let seen = { cancelled: 0, took: '', rootCancelled: false };
  // The last place the scroller was known to be: all that can be said of a
  // page that then navigated away.
  let lastSeen = { pos: before, max: probe.max };
  const settle = async (done = false, quiet = SETTLE_QUIET_MS, cap = SETTLE_MAX_MS) => {
    const r = (await evalPage(settleScript(done, quiet, cap), cap)) || { pos: lastSeen.pos, max: lastSeen.max };
    if (r.gone) throw new Gone();
    rested = quiet >= SETTLE_QUIET_MS;
    if (r.cancelled != null) seen = { cancelled: r.cancelled, took: r.took || '', rootCancelled: !!r.rootCancelled };
    lastSeen = r;
    return r;
  };
  const finish = async (input, note) => {
    let now;
    try { now = await settle(true, rested ? 0 : SETTLE_QUIET_MS); } catch (e) { if (e instanceof Gone) throw e; now = { pos: lastSeen.pos, max: lastSeen.max }; }
    return { ...answer({ asked, before, now, target: probe.target, note }), input };
  };
  // A browserWheel's answer: how far the page said it was at the last aim,
  // and whether it had gone by then.
  const wheelDone = (r) => {
    if (r && r.at && typeof r.at === 'object' && Number.isFinite(r.at.x) && Number.isFinite(r.at.y)) lastSeen = { pos: { x: r.at.x, y: r.at.y }, max: lastSeen.max };
    if (r && r.gone) throw new Gone();
    if (!r || !r.ok) throw new Error((r && r.error) || 'wheel failed');
  };
  // What is still to go from where the scroller is now, and no further than
  // it can go: input past its end would scroll whatever is behind it.
  const along = (now, ax) => {
    const left = asked[ax] - (now.pos[ax] - before[ax]);
    const room = left > 0 ? now.max[ax] - now.pos[ax] : -now.pos[ax];
    const go = left > 0 ? Math.min(left, room) : Math.max(left, room);
    return Math.abs(go) >= 1 ? Math.round(go) : 0;
  };
  const toGo = (now) => ({ x: along(now, 'x'), y: along(now, 'y') });
  const still = (a, b) => a.pos.x === b.pos.x && a.pos.y === b.pos.y;
  let now = { pos: before, max: probe.max };
  let input = 'script';
  let scripted = false;   // some of it went in steps by script
  let real = '';          // the real input that was sent, if any ('touch' | 'wheel'), whatever became of it
  const run = async () => {
  if (!toGo(now).x && !toGo(now).y) return finish('none');

  const pointer = probe.point || { x: Math.round(probe.vw / 2), y: Math.round(probe.vh / 2) };
  const mainAxis = Math.abs(asked.y) >= Math.abs(asked.x) ? 'y' : 'x';
  let wheelCall = 0;
  // The aim for one browserWheel: how big its ticks are, and which call it is.
  const aimFor = (go, ticks) => aimScript(go.x, go.y, ticks.length ? ticks[0][mainAxisOf(go)] : 0, ++wheelCall);
  // The page cancelled what was just sent and has not moved: it may only be
  // late. Waited for a moment; the answer is where it then came to rest.
  const lateMove = async (was) => {
    let at = was;
    for (let waited = 0; waited < LATE_MOVE_MS && still(at, was); waited += 100) {
      await new Promise((r) => setTimeout(r, 100));
      at = await settle(false, 0);
    }
    return still(at, was) ? at : settle();
  };
  const steps = async (go, opts, past = false) => {
    const plan = planWheel(go.x, go.y, opts);
    rested = false;
    scripted = true;
    const r = await send('browserEval', { key, code: stepsScript(plan.ticks.map((t) => ({ ...t, wait: TOUCH_FRAME_MS })), pointer.x, pointer.y, past) }, ipcTimeoutMs + plan.ms + 2000);
    if (r && r.ok && r.result === 'gone') throw new Gone();
    if (!r || !r.ok) throw new Error((r && r.error) || 'The page did not answer');
    return settle();
  };

  if (probe.snap) {
    // A scroller that snaps is settled where the snap puts it. A small move
    // on it does not go a small way: it goes a whole interval, forward or
    // back, so there are no corrections and no top-ups here. One input for
    // the whole distance, as one flick of a wheel or one drag of a finger,
    // and the scroller decides where that ends.
    try {
      const go = toGo(now);
      if (probe.touch && can.touch && probe.start) {
        input = 'touch';
        const plan = planSwipes(mainAxis, go[mainAxis], probe.start, probe.start.travel, { maxSwipes: 1 });
        if (plan.steps.length) {
          rested = false; real = 'touch';
          const r = await send('browserTouch', { key, steps: plan.steps, stepTimeout: SWIPE_STEP_TIMEOUT_MS }, plan.ms + ipcTimeoutMs);
          if (!r || !r.ok) throw new Error((r && r.error) || 'touch failed');
          now = await settle();
        }
      } else if (can.wheel && probe.point) {
        input = 'wheel';
        // Twice at most: the second only when something under the pointer
        // cancelled the first (the aim then goes round it).
        for (let tries = 0; tries < 2; tries++) {
          const cancelledBefore = seen.cancelled;
          rested = false; real = 'wheel';
          const one = planWheel(go.x, go.y, { maxTicks: 1 }).ticks;
          wheelDone(await send('browserWheel', { key, x: pointer.x, y: pointer.y, ticks: one, aim: aimFor(go, one), vet: vetScripts() }, ipcTimeoutMs));
          const was = now;
          now = await settle();
          if (!still(now, was) || seen.cancelled === cancelledBefore) break;
        }
      }
    } catch (e) {
      if (e instanceof Gone) throw e;
      input = 'script';
      try { now = await settle(); } catch (e2) { if (e2 instanceof Gone) throw e2; now = { pos: lastSeen.pos, max: lastSeen.max }; }
    }
    try {
      const moved = now.pos[mainAxis] - before[mainAxis];
      const go = toGo(now);
      if (!moved) {
        // Nothing yet (it snapped back, or no real input here): the whole
        // way in one move by script, which snaps as the old scroll did.
        if (input !== 'script') input = 'script';
        now = await steps(go, { maxTicks: 1 });
      } else if (go[mainAxis] && Math.sign(go[mainAxis]) === Math.sign(asked[mainAxis]) && Math.abs(go[mainAxis]) >= Math.abs(moved) / 2) {
        // A finger reaches less far than was asked: the rest in one move.
        // Never for a small remainder, and never backwards.
        now = await steps(mainAxis === 'y' ? { x: 0, y: go.y } : { x: go.x, y: 0 }, { maxTicks: 1 });
      }
    } catch (e) { if (e instanceof Gone) throw e; /* where it is now is the answer */ }
  } else {
    try {
      if (probe.touch && can.touch && probe.start) {
        // A finger, one swipe at a time: where it may start is asked again
        // before each, since what is under it has moved.
        input = 'touch';
        let start = probe.start;
        for (let swipes = 0; swipes < MAX_SWIPES; swipes++) {
          const go = toGo(now);
          const axis = Math.abs(go.y) >= Math.abs(go.x) ? 'y' : 'x';
          if (Math.abs(go[axis]) < 16) break;   // under a finger's slop: the steps below finish it
          if (swipes) start = await evalPage(startScript(axis === 'x' ? go.x : 0, axis === 'y' ? go.y : 0));
          if (!start) break;
          const plan = planSwipes(axis, go[axis], start, start.travel, { maxSwipes: 1 });
          if (!plan.steps.length) break;
          rested = false; real = 'touch';
          const r = await send('browserTouch', { key, steps: plan.steps, stepTimeout: SWIPE_STEP_TIMEOUT_MS }, plan.ms + ipcTimeoutMs);
          if (!r || !r.ok) throw new Error((r && r.error) || 'touch failed');
          const was = now;
          now = await settle(false, BETWEEN_QUIET_MS, BETWEEN_MAX_MS);
          if (still(now, was)) break;   // the page did not take it
        }
      } else if (can.wheel && probe.point) {
        input = 'wheel';
        for (let round = 0; round <= CORRECTIONS; round++) {
          const go = toGo(now);
          if (Math.abs(go.x) < 2 && Math.abs(go.y) < 2) break;
          const plan = planWheel(go.x, go.y, round ? { maxTicks: 3 } : {});
          rested = false; real = 'wheel';
          wheelDone(await send('browserWheel', { key, x: pointer.x, y: pointer.y, ticks: plan.ticks, aim: aimFor(go, plan.ticks), vet: vetScripts() }, plan.ms + ipcTimeoutMs));
          const was = now;
          const cancelledBefore = seen.cancelled;
          now = await settle();
          if (still(now, was) && seen.cancelled > cancelledBefore && !seen.took) now = await lateMove(was);
          // Real input that moved nothing (a window that draws no frames, a
          // page that swallows the wheel, nowhere to aim): the steps below.
          if (still(now, was)) { if (round === 0) input = 'script'; break; }
        }
      }
    } catch (e) {
      if (e instanceof Gone) throw e;
      // A host that refused the new way: the script way does the rest.
      input = 'script';
      try { now = await settle(); } catch (e2) { if (e2 instanceof Gone) throw e2; now = { pos: lastSeen.pos, max: lastSeen.max }; }
    }

    // What real input left over (a finger's slop, more than the swipes
    // cover, a scroller it could not reach), and everything on a host
    // without it, goes in steps by script. A page may take less than a step
    // gives it (one that holds the content still while its header folds
    // away), so what is left is tried again, as with the wheel, for as long
    // as it keeps moving.
    let retry = false;
    for (let round = 0; round <= CORRECTIONS; round++) {
      const go = toGo(now);
      if (Math.abs(go.x) < 2 && Math.abs(go.y) < 2) break;
      try {
        const was = now;
        const cancelledBefore = seen.cancelled;
        now = await steps(go, round ? { maxTicks: 6 } : {}, retry);
        if (!still(now, was)) continue;
        // Nothing moved. If the first round's steps were cancelled, the page
        // may only be late in moving (then nothing more is sent), or hold
        // the wheel for a moment (a header that folds first): one more
        // round, with its events sent past what is under the pointer.
        if (!(round === 0 && seen.cancelled > cancelledBefore)) break;
        now = await lateMove(was);
        retry = true;
      } catch (e) { if (e instanceof Gone) throw e; break; }
    }
  }

  // Still where it started, with room to go: the page does not scroll for
  // wheel input (it cancels every wheel: a dialog that holds the scroll, a
  // page-wide canvas), or cannot run the steps. The old scroll moved it all
  // the same, so that is done for what is left, and the answer says why.
  let note = '';
  const go = toGo(now);
  if (still(now, { pos: before }) && (go.x || go.y)) {
    // (Not on a page that has navigated meanwhile: the look below says so.)
    try { await settle(false, 0); } catch (e) { if (e instanceof Gone) throw e; }
    const r = await jump(go.x, go.y).catch(() => ({ ok: false }));
    if (r.ok) {
      rested = false;
      input = 'jump';
      if (seen.cancelled) note = `${(!seen.rootCancelled && seen.took) || 'The page'} takes the wheel here and does not scroll for it, so ${probe.target === 'page' ? 'the page' : probe.target} was moved by script, in one jump, as before.`;
    } else if (input === 'script' && !seen.cancelled) return r.error ? { ok: false, error: r.error } : finish(input);
  }
  // A cancel was seen in this scroll and the scroll went on by script: the
  // caller is told what was under the pointer, since a dialog may be open
  // over what it has just scrolled.
  if (!note && scripted && seen.took) {
    const what = probe.target === 'page' ? 'the page' : probe.target;
    // (After a finger's swipes only the last few pixels go by script, with a
    // wheel event of their own: that is what was cancelled then.)
    note = input === 'touch'
      ? `${seen.took} cancelled the wheel event sent with the last few pixels, so ${what} was moved those by script, past it.`
      : `${seen.took} takes the wheel here (a map, an editor, or a dialog open over the page), so ${what} was scrolled past it by script, in steps.`;
  }
  return finish(input, note);
  };
  try {
    return await run();
  } catch (e) {
    if (!(e instanceof Gone)) throw e;
    // The page navigated in the middle of the scroll. Nothing more is sent,
    // and the page that is there now is left alone (a tick the browser
    // still held in its queue may have landed on it: that cannot be told,
    // so it is not undone). The answer is what the first page moved, as far
    // as that was seen, and says so.
    const out = answer({ asked, before, now: lastSeen, target: probe.target });
    delete out.atTop; delete out.atBottom; delete out.atLeft; delete out.atRight;
    // A swipe or a tick that was sent counts as sent, also when its step then
    // ran into its time limit because the page was leaving under it.
    const sent = input === 'script' && !scripted ? (real || 'none') : input;
    out.note = `The page navigated during the scroll: it had moved ${out.moved.y || out.moved.x} px when last seen. The page that is there now was left alone${sent === 'wheel' ? ', but one wheel tick that was already on its way may have reached it' : ''}.`;
    return { ...out, navigated: true, input: sent };
  }
}
