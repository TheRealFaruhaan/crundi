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
//   - What is blamed for a seen cancel is decided from that one tick: the
//     part that was under the pointer, the element whose listener cancelled,
//     and what else is at the points a tick could go to (the table above
//     S.judge). A map whose listener is on the map is blamed whole, so the
//     note names the map and the wheel stays off all of it; a wrapper that
//     may cancel over one thing only is not: there it is the map in it, or
//     the part. Never the scroller, nor anything round it. For the rest of
//     that scroll the wheel stays off what was blamed, off what looks the
//     same (same tag and classes: the other maps of a grid), off what looks
//     like the part the pointer was on (the tiles of the maps beside it),
//     and off any point the scroll would bring them under: a point the look
//     found free first, else one with a listener that has cancelled nothing
//     (the rows beside a map still hear the wheel). With no such point the
//     scroll is finished by script, and the answer names what took the
//     wheel either way. No tick is ever sent to find out more.
//   - A second cancel in one scroll by the same listener, over another
//     thing, is a second sample: what holds both is the thing (the wheel
//     goes on beside it; a third cancel ends the ticks). When the page MOVED
//     for that second one, it is how this page scrolls: nothing is blamed.
//     And when the scroller moves by itself after a cancel was seen, with
//     nothing of ours on its way (a smooth-scroll script that starts late),
//     the blame is taken back and no note is given.
//   - Between scrolls only those very elements are remembered
//     (window.__crundiWheelTakers), and only as a hint, ranked below a mere
//     listener: a point on one, on something that looks the same, or on
//     something that looks like the part of one the pointer was on, is the
//     last choice, also on a host that cannot look. One is forgotten as
//     soon as a tick over it goes through.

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
 *   mode 'aside'  asked by the script way from inside the page (through
 *                 S.aim): { x, y, el }, a point and the element there for
 *                 its wheel event, off what took the wheel in this scroll
 *                 and off what an earlier scroll remembered; null when
 *                 there is none (the event then goes to the scroller).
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
  // The name given to what took the wheel. One with an id or a class is
  // named by those; one with neither (a bare div says nothing) by what a
  // person can find it with: its role, what it reads, and the nearest thing
  // round it that has a name, or its size and place in the window.
  function named(el) { return !!el.id || (typeof el.className === 'string' && !!el.className.trim()); }
  function nameOf(el) {
    var s = label(el);
    if (el === root || named(el)) return s;
    var role = el.getAttribute('role');
    if (role) s += '[role=' + role + ']';
    var said = String(el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('alt') || el.getAttribute('name') || el.textContent || '').replace(/\s+/g, ' ').trim();
    if (said.length > 40) said = said.slice(0, 40).trim() + '...';
    if (said) s += ' "' + said + '"';
    for (var n = el.parentElement, k = 0; n && k < 6 && n !== D.body && n !== D.documentElement; n = n.parentElement, k++) {
      if (named(n)) return s + ' in ' + label(n);
    }
    // (Something the page has since removed has no size or place to give.)
    if (!el.isConnected) return s;
    var r = el.getBoundingClientRect();
    return s + ' (' + Math.round(r.width) + ' x ' + Math.round(r.height) + ' px, ' + Math.round(r.left) + ' px from the left and ' + Math.round(r.top) + ' px from the top of the window)';
  }
  // Looks the same: the same tag and the same classes (the maps of a grid,
  // the tiles of one map). Something with no class looks like nothing else.
  function classesOf(el) { var c = typeof el.className === 'string' ? el.className.trim() : ''; return c ? c.split(/\s+/).sort().join(' ') : ''; }
  // What an element with classes looks like ('' for one with none: it looks like nothing else).
  function lookOf(el) { var c = classesOf(el); return c ? el.tagName + '|' + c : ''; }
  // Looks the same: the same tag and the same classes (the maps of a grid, the
  // tiles of one map). Something with no class looks like nothing else.
  // `loose` (asked of the PART that was under the pointer): of one kind with
  // it too, which is also what stands beside it in the same parent with the
  // same tag and the same size, whatever its classes (tiles with no class,
  // tiles whose classes differ while they load).
  function alike(a, b, loose) {
    if (a === b) return true;
    if (a.tagName !== b.tagName) return false;
    var ca = classesOf(a);
    if (ca && ca === classesOf(b)) return true;
    if (!loose || !a.parentElement || realParent(a) !== realParent(b)) return false;
    var ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
    return ra.width > 0 && Math.abs(ra.width - rb.width) <= 1 && Math.abs(ra.height - rb.height) <= 1;
  }
  // The parent an element is laid out in: its own, or, through parents with
  // display: contents (which have no box), the first one that has.
  function realParent(el) {
    var p = el.parentElement;
    for (var k = 0; p && k < 8 && p !== D.body && p !== D.documentElement && isContents(p); k++) p = p.parentElement;
    return p;
  }
  // The box of an element, or null for one of no size. An element with
  // display: contents has no box of its own and is no less a thing for it:
  // its box is that of what it holds (`kidsOf`: its children, through any
  // that are display: contents themselves). A pane of no size whose content
  // is placed absolutely (a map's layers) has none.
  function isContents(el) { try { return getComputedStyle(el).display === 'contents'; } catch (e) { return false; } }
  function kidsOf(el, out, depth) {
    out = out || [];
    var c = el.children || [];
    for (var i = 0; i < c.length && out.length < 200; i++) {
      if (/^(SCRIPT|STYLE|TEMPLATE|LINK|META)$/.test(c[i].tagName)) continue;
      var r = c[i].getBoundingClientRect();
      if (r.width > 0 && r.height > 0) out.push(c[i]);
      else if ((depth || 0) < 6 && isContents(c[i])) kidsOf(c[i], out, (depth || 0) + 1);
    }
    return out;
  }
  function boxOf(el) {
    var r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return r;
    if (!isContents(el)) return null;
    var kids = kidsOf(el), u = null;
    for (var i = 0; i < kids.length; i++) {
      var k = kids[i].getBoundingClientRect();
      u = u ? { left: Math.min(u.left, k.left), top: Math.min(u.top, k.top), right: Math.max(u.right, k.right), bottom: Math.max(u.bottom, k.bottom) } : { left: k.left, top: k.top, right: k.right, bottom: k.bottom };
    }
    if (u) { u.width = u.right - u.left; u.height = u.bottom - u.top; }
    return u;
  }
  // The elements of one look ('TAG|classes'), in the page or in `scope`.
  function ofLook(look, scope, cap) {
    var cut = look.indexOf('|'), out = [];
    if (cut < 1 || !W.CSS || !W.CSS.escape) return out;
    var list = [];
    try { list = (scope || D).querySelectorAll(look.slice(0, cut).toLowerCase() + look.slice(cut + 1).split(' ').map(function (c) { return '.' + W.CSS.escape(c); }).join('')); } catch (e) { list = []; }
    for (var i = 0; i < list.length && i < 3000 && out.length < (cap || 600); i++) if (lookOf(list[i]) === look) out.push(list[i]);
    return out;
  }
  // What took the place of an element the page has removed: the element
  // that now has its id (and its tag), or the only one of its tag and
  // classes. null when nothing can be told to have.
  function heir(el) {
    if (!el) return null;
    if (el.isConnected) return el;
    if (el.id) {
      var n = null;
      try { n = D.getElementById(el.id); } catch (e) { n = null; }
      if (n && n.tagName === el.tagName) return n;
    }
    var look = lookOf(el);
    if (look) { var same = ofLook(look, null, 2); if (same.length === 1) return same[0]; }
    return null;
  }
  function pos(el) { return el === root ? { x: W.scrollX, y: W.scrollY } : { x: el.scrollLeft, y: el.scrollTop }; }
  function max(el) { return { x: Math.max(0, el.scrollWidth - el.clientWidth), y: Math.max(0, el.scrollHeight - el.clientHeight) }; }
  // The two ends of what it can scroll, along each axis: 0 to max, but
  // where its content starts at the far edge, there it starts at 0 and goes
  // DOWN to -max: sideways in text that runs right to left and in
  // writing-mode vertical-rl, downwards in a vertical writing mode that
  // runs right to left, and either way in a flex box laid out in reverse
  // (a chat's list with column-reverse). Read from its style as the browser
  // lays it out (the page takes writing mode and direction from body), and
  // from where it is: a position below 0 says it for sure.
  function ends(el) {
    var m = max(el), p = pos(el), rx = false, ry = false;
    if (m.x > 0 || m.y > 0) {
      var st = null;
      try { st = getComputedStyle(el === root ? (D.body || D.documentElement) : el); } catch (e) { st = null; }
      if (st) {
        var wm = String(st.writingMode || 'horizontal-tb'), flat = !/^(vertical|sideways)/.test(wm), rtl = st.direction === 'rtl';
        var flex = el !== root && /flex/.test(String(st.display)), fd = flex ? String(st.flexDirection) : '';
        if (flex) {
          rx = flat ? (rtl !== (fd === 'row-reverse')) : (/-lr$/.test(wm) === (fd === 'column-reverse'));
          ry = flat ? fd === 'column-reverse' : (rtl !== (fd === 'row-reverse'));
        } else {
          rx = flat ? rtl : /-rl$/.test(wm);
          ry = !flat && rtl;
        }
      }
      if (p.x < -0.5) rx = true; else if (p.x > 0.5) rx = false;
      if (p.y < -0.5) ry = true; else if (p.y > 0.5) ry = false;
    }
    return { min: { x: rx ? -m.x : 0, y: ry ? -m.y : 0 }, max: { x: rx ? 0 : m.x, y: ry ? 0 : m.y } };
  }
  // body is a scroller of its own, not the page's, when html does not let
  // its overflow through to the window (html { overflow: hidden }, body { overflow: auto }).
  var bodyOwnMemo = null;
  function bodyOwn() {
    if (bodyOwnMemo !== null) return bodyOwnMemo;
    var b = D.body, yes = false;
    try {
      if (b && b !== root) {
        var h = getComputedStyle(D.documentElement), c = getComputedStyle(b);
        yes = !(h.overflowX === 'visible' && h.overflowY === 'visible') && /(auto|scroll|overlay)/.test(c.overflowX + ' ' + c.overflowY);
      }
    } catch (e) { yes = false; }
    return (bodyOwnMemo = yes);
  }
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
    var p = pos(el)[ax], e = ends(el), l = least || 0.5;
    return d > 0 ? p < e.max[ax] - l : (d < 0 ? p > e.min[ax] + l : false);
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
    return walk('taker', from, function (n) { return n === D.documentElement || (n === D.body && !bodyOwn()); },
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
      T = found === D.documentElement || (found === D.body && !bodyOwn()) ? root : found;
    } else if (!roomFor(root, 'y', dy, 2) && !roomFor(root, 'x', dx, 2)) {
      // The page itself cannot move that way (a pixel of slack is not room):
      // what is under its middle may (an app whose content scrolls in a box).
      var mid = D.elementFromPoint(vw / 2, vh / 2);
      if (mid && d) T = taker(mid, ax, d);
    }
    var old = W.__crundiScroll;
    if (old) { try { if (old.unwatch) old.unwatch(); else if (old.watch) W.removeEventListener('wheel', old.watch, true); } catch (e) { /* gone */ } }
    // The elements a cancel was blamed on stay on the page between scrolls
    // (window.__crundiWheelTakers), as a hint for where not to aim first.
    var kept = [];
    try { kept = (Array.isArray(W.__crundiWheelTakers) ? W.__crundiWheelTakers : []).filter(function (n) { return n && n.nodeType === 1; }).slice(-12); } catch (e) { kept = []; }
    // With one of them, the look of the PART of it the pointer was on (a
    // tile of a map): kept beside the list, `looks`: [{ of, look }].
    var keptLooks = [];
    try { keptLooks = (Array.isArray(W.__crundiWheelTakers && W.__crundiWheelTakers.looks) ? W.__crundiWheelTakers.looks : []).filter(function (x) { return x && typeof x.look === 'string' && kept.indexOf(x.of) >= 0; }).slice(-12); } catch (e) { keptLooks = []; }
    // Nothing that is no longer on the page is kept. A page may make a thing
    // anew (a component that mounts again, a map that is replaced when it
    // zooms): what took its place (`heir`) is kept in its stead.
    var tidy = function () {
      for (var i = kept.length - 1; i >= 0; i--) {
        var was = kept[i];
        if (was.isConnected) continue;
        var h = heir(was);
        if (h && (h === T || h.contains(T) || kept.indexOf(h) >= 0)) h = null;
        for (var k = keptLooks.length - 1; k >= 0; k--) { if (keptLooks[k].of !== was) continue; if (h) keptLooks[k].of = h; else keptLooks.splice(k, 1); }
        if (h) kept[i] = h; else kept.splice(i, 1);
      }
      var b = S && S.blame;
      if (b && b.under && !b.under.isConnected) { var hu = heir(b.under); if (hu) b.under = hu; }
      if (b && b.by && !b.by.isConnected) { var hb = heir(b.by); if (hb) b.by = hb; }
    };
    tidy();
    kept.looks = keptLooks;
    try { Object.defineProperty(W, '__crundiWheelTakers', { value: kept, configurable: true, writable: true, enumerable: false }); } catch (e) { W.__crundiWheelTakers = kept; }
    // cancels: cancels seen in THIS scroll; took: what was under the pointer
    // for the first of them.
    // blame: who is blamed for the seen cancel of this scroll, { under (the
    // element blamed), by (the element whose listener cancelled), part (what
    // was under the pointer) }; again: a second cancel has changed it once;
    // held: what scrolls holds the wheel itself (nobody is blamed); wide: an
    // element seen to cancel wherever the pointer is while the page moves
    // all the same (how this page scrolls); lone: a cancel after which
    // nothing of ours is on its way, { under, by, pos, dx, dy }: if the
    // scroller moves from `pos` now, the page did that itself.
    // elsewhere: where the scroll began (set by the first aim): 2 with a point
    // off everything remembered and off what looks like it, 1 with a point off
    // the remembered things themselves only, 0 with neither. What there was a
    // point off then is not sent a wheel in this scroll.
    S = { el: T, remembered: kept, cancels: 0, cancelled: 0, rootCancelled: false, took: '', last: null, doubt: null, call: null, given: 0, from: null, blame: null, wide: null, lone: null, held: false, again: false, elsewhere: null };
    // The script way asks this same function for a point beside what took
    // the wheel (mode 'aside'): it is kept with the scroll's state.
    S.aim = typeof pageScrollAim === 'function' ? pageScrollAim : null;
    S.tidy = tidy;
    S.ends = function () { return ends(T); };
    // seen: elements the host has looked at; sig: those with a wheel
    // listener that could cancel (a hint, no more).
    S.seen = typeof WeakSet === 'function' ? new WeakSet() : null;
    // passed: elements whose listeners let a tick of this scroll through;
    // vain: elements whose listener called preventDefault on a tick it could
    // have cancelled, to no effect (a passive listener): its calls say nothing.
    S.passed = typeof WeakSet === 'function' ? new WeakSet() : null;
    S.vain = typeof WeakSet === 'function' ? new WeakSet() : null;
    // did: elements whose listener DID cancel a tick of this scroll (so it is
    // not passive, whether the host has looked at it or not).
    S.did = typeof WeakSet === 'function' ? new WeakSet() : null;
    S.sig = typeof WeakSet === 'function' ? new WeakSet() : null;
    S.pos = function () { return pos(T); };
    // Who cancels a wheel? Seen from inside the event. The call that
    // cancels it (preventDefault, or returnValue = false) is made while one
    // listener runs, and the event says whose: `currentTarget`. So those two
    // are wrapped for the length of the scroll (see `calledOn`), and the
    // node at which the first call that took effect was made is `first`. That holds whatever the listener does next (it may
    // stop the event at once) and whichever way the event was going (down,
    // in the capture phase, or up).
    //
    // A real tick that the browser sent as NOT cancelable (the page is
    // already scrolling for the wheel, so it does not wait for listeners)
    // cannot be cancelled, and a listener that takes the wheel (a map zooms)
    // hears it and calls preventDefault all the same. That call is the only
    // sign of it, so it is noted too (`tried`, `firstTry`).
    //
    // What cannot be seen that way is a cancel made with no call: a handler
    // attribute that returns false. For that every node of the path is marked
    // as well (`down`, `up`: the place in the path of the last node at which a
    // mark saw the event still untouched), see `whoStopped`.
    //
    // HOW IT LISTENS. A page's old-style 'mousewheel' listeners are called on
    // a node only when that node has no 'wheel' listener, so a 'wheel'
    // listener of ours on the window, or a mark on every node, would silence
    // them all for the length of the scroll. So the watch and the marks are
    // 'mousewheel' listeners themselves: they are called for real ticks beside
    // the page's own, and silence nothing. The watch sits on the window, the
    // document, html and body, and the first of them to be called does the
    // work (a node on which the page has a 'wheel' listener does not call
    // ours), and before a tick is sent it is put on what is at the tick's
    // point and on what that sits in as well (S.earAt). So a real tick is
    // heard unless the page has a 'wheel' listener of its own on EVERY node of
    // its way, from what is under the pointer up to the window. Then the
    // first tick passes unseen; half a second later the watch takes a 'wheel'
    // listener on the window after all (S.fallback: on such a page the
    // window has one already, so that silences nothing), and the ticks after
    // it are seen. An event made by script calls only the listeners of its
    // own type, so none of the watch's: the script way hands each event to
    // the watch itself, before it sends it (`sent`: the path it will take),
    // and its marks are listeners of that event's type that are taken off
    // again the moment it has been sent.
    // Nothing of this is left on the page when the scroll is over (S.unwatch).
    var rootish = function (n) { return n === W || n === D || n === D.documentElement || n === D.body; };
    // Out of a shadow tree: the host that is in the page (a listener on a
    // shadow root, or on something inside it, is the component's). An open
    // shadow and a closed one are the same here: the listener's node is given
    // by the event while it runs, and its root leads to the host either way.
    // (What a closed one hides is its listeners from the host's look BEFORE a
    // tick: they are not a hint for where to aim, so such a map has its one
    // tick, as on a host that cannot look.)
    var lightOf = function (n) {
      for (var k = 0; n && k < 16; k++) {
        if (n.nodeType === 11) { n = n.host || null; continue; }
        var r = n.getRootNode ? n.getRootNode() : null;
        if (r && r.nodeType === 11 && r.host) n = r.host; else break;
      }
      return n;
    };
    // The element a listener's node stands for when something is blamed: the
    // page as a whole (window, document, html, body) is html, which is round
    // whatever scrolls; a shadow root is its host.
    var standsFor = function (node) {
      if (!node) return null;
      if (rootish(node)) return D.documentElement;
      var n = lightOf(node);
      return n && n.nodeType === 1 ? (rootish(n) ? D.documentElement : n) : null;
    };
    var unmark = function (L) {
      var m = L && L.marks;
      if (!m) return;
      L.marks = null;
      for (var i = 0; i < m.length; i++) { try { m[i][0].removeEventListener(m[i][1], m[i][2], m[i][3]); } catch (e) { /* gone */ } }
    };
    // The path a wheel event sent to `target` will take: the target, what it
    // sits in (out of shadow trees through their hosts), the document, the window.
    S.pathOf = function (target) {
      var out = [];
      for (var n = target, k = 0; n && k < 512; k++) { out.push(n); n = n.parentNode || (n.nodeType === 11 ? n.host : null); }
      out.push(W);
      return out;
    };
    //
    // `also`: the script way sends each step as TWO events, a 'wheel' one
    // and, when nobody cancelled that, a 'mousewheel' one for the listeners
    // of the old kind (a real tick calls those on every node that has no
    // 'wheel' listener; an event made by script calls only the listeners of
    // its own type). The two are one tick: one verdict, cancelled when
    // either was.
    //
    // The calls are seen through the PROTOTYPE, for the length of the scroll
    // (wrapCalls puts the two wrappers on Event.prototype, S.unwatch takes
    // them off again), not on each event as the watch comes to it: a
    // listener of the window that runs on the event's way down was added
    // before the watch, so it runs before it, and its call would be over by
    // the time the event could be wrapped. The wrappers call the browser's
    // own function first and change nothing of what it does.
    var EP = W.Event && W.Event.prototype ? W.Event.prototype : null;
    var plainPrevent = EP ? EP.preventDefault : null, plainReturn = null, wrapPrevent = null, wrapReturn = null;
    try { plainReturn = EP ? Object.getOwnPropertyDescriptor(EP, 'returnValue') : null; } catch (e) { plainReturn = null; }
    var calledOn = function (ev, took) {
      if (W.__crundiScroll !== S || !ev || (ev.type !== 'wheel' && ev.type !== 'mousewheel')) return;
      // (A listener of the old kind, 'mousewheel', is running when the event's type reads so.)
      var at = ev.currentTarget || null, legacy = ev.type === 'mousewheel';
      var L = S.last && (S.last.e === ev || S.last.also === ev) ? S.last : null;
      if (!L) {
        if (!S.early || S.early.e !== ev) S.early = { e: ev, at: at, took: false, tookAt: null, legacy: legacy };
        if (took && !S.early.took) { S.early.took = true; S.early.tookAt = at; }
        return;
      }
      L.tried = true;
      if (!L.firstTry) { L.firstTry = at; L.legacyTry = legacy; }
      if (took && !L.first) { L.first = at; L.legacy = legacy; }
    };
    var wrapCalls = function () {
      if (!EP || wrapPrevent || typeof plainPrevent !== 'function') return;
      try {
        wrapPrevent = function preventDefault() { var was = this.defaultPrevented, r = plainPrevent.apply(this, arguments); try { calledOn(this, this.defaultPrevented && !was); } catch (e) { /* not seen */ } return r; };
        EP.preventDefault = wrapPrevent;
      } catch (e) { wrapPrevent = null; }
      try {
        if (plainReturn && plainReturn.get && plainReturn.set && plainReturn.configurable) {
          wrapReturn = { configurable: true, enumerable: !!plainReturn.enumerable, get: plainReturn.get,
            set: function (v) { var was = this.defaultPrevented; plainReturn.set.call(this, v); if (v === false) { try { calledOn(this, this.defaultPrevented && !was); } catch (e) { /* not seen */ } } } };
          Object.defineProperty(EP, 'returnValue', wrapReturn);
        }
      } catch (e) { wrapReturn = null; }
    };
    // (Taken off only while they are still what is there: a page that has put its own in their place keeps its own.)
    var unwrapCalls = function () {
      try { if (wrapPrevent && EP.preventDefault === wrapPrevent) EP.preventDefault = plainPrevent; } catch (e) { /* as it is */ }
      try { if (wrapReturn) { var now = Object.getOwnPropertyDescriptor(EP, 'returnValue'); if (now && now.set === wrapReturn.set) Object.defineProperty(EP, 'returnValue', plainReturn); } } catch (e) { /* as it is */ }
      wrapPrevent = null; wrapReturn = null;
    };
    S.watch = function (e, sent, also) {
      // (Heard already, at another of the nodes the watch sits on.)
      if (S.event === e) return;
      S.event = e;
      var L = also ? S.last : null;
      if (L) {
        L.also = e;
        L.down = -1; L.up = -1;
        if (!L.marks) L.marks = [];
      } else {
        // (An event that was cancelled and whose verdict nobody has read yet is not lost under this one.)
        if (S.last) { if (S.verdict && (S.last.e.defaultPrevented || (S.last.also && S.last.also.defaultPrevented) || S.last.tried)) S.verdict(); else unmark(S.last); }
        // (The path is read now and kept: once the event is over it is empty.)
        L = { e: e, also: null, first: null, path: sent || (e.composedPath ? e.composedPath() : []), tried: false, firstTry: null, down: -1, up: -1, marks: [], legacy: false, legacyTry: false };
        // (What stands beside each node of the path now, before any listener has run: by it a thing that was taken off
        // the page is told from one that was drawn anew, see `alive`.)
        // (false: it was off the page already when the watch began: a listener that ran before the watch took it off.)
        L.near = L.path.map(function (n) { return n && n.nodeType === 1 ? (n.parentNode ? [n.previousElementSibling, n.nextElementSibling] : false) : null; });
        // (A call made before the watch came to this event: by a listener of the window on its way down, which was
        // there before the watch and runs before it. See `calledOn`.)
        if (S.early && S.early.e === e) {
          L.tried = true; L.firstTry = S.early.at; L.legacyTry = S.early.legacy;
          if (S.early.took) { L.first = S.early.tookAt || S.early.at; L.legacy = S.early.legacy; }
        }
        S.early = null;
        // (Cancelled before it came here, and by no call that was seen: by a listener of the page as a whole, on the way down.)
        if (e.defaultPrevented && !L.first) L.first = W;
        S.last = L;
        S.pending = false;
        S.heard = true;
        // (A page whose first tick was only slow to arrive is not deaf: the next ones are waited for again.)
        S.deaf = false;
      }
      var path = L.path;
      // (The marks of a real tick are of the old kind, see above; those of an event made by script are of its own type.)
      var type = e.isTrusted ? 'mousewheel' : e.type;
      for (var i = 0; i < path.length; i++) {
        if (!path[i] || !path[i].addEventListener) continue;
        (function (node, k) {
          var mark = function (ev, down) {
            if (ev !== e || e.defaultPrevented || L.tried) return;
            if (down) L.down = k; else L.up = k;
          };
          var onDown = function (ev) { mark(ev, true); }, onUp = function (ev) { mark(ev, false); };
          // (Not on the window on the way down: a real event is there now, and a listener added now would wait for the next one.)
          if (node !== W || sent) { node.addEventListener(type, onDown, { once: true, passive: true, capture: true }); L.marks.push([node, type, onDown, true]); }
          node.addEventListener(type, onUp, { once: true, passive: true });
          L.marks.push([node, type, onUp, false]);
        })(path[i], i);
      }
    };
    // (For the script way: the marks of the event it has just sent come off at once.)
    S.sentOne = function () { if (S.last) unmark(S.last); };
    S.hear = function (e) { S.watch(e); };
    var ears = [W, D, D.documentElement, D.body].filter(function (n) { return !!n && !!n.addEventListener; });
    // Where no real tick is ever heard (the page has 'wheel' listeners of its
    // own on all four, or the ticks do not come): a 'wheel' listener on the
    // window after all, as it always was.
    S.fallback = function () {
      if (S.fellBack) return;
      S.fellBack = true;
      try { W.addEventListener('wheel', S.hear, { capture: true, passive: true }); } catch (e) { /* no watching */ }
    };
    // ...and before a tick is sent, on what is at its point and what that
    // sits in: so a real tick is heard unless the page has a 'wheel' listener
    // of its own on every node of its way.
    var eared = typeof WeakSet === 'function' ? new WeakSet() : null;
    S.earAt = function (x, y) {
      if (!eared || ears.length > 400) return;
      for (var n = D.elementFromPoint(x, y), k = 0; n && k < 24; n = n.parentNode || (n.nodeType === 11 ? n.host : null), k++) {
        if (n.nodeType !== 1 || eared.has(n) || !n.addEventListener) continue;
        eared.add(n);
        try { n.addEventListener('mousewheel', S.hear, { capture: true, passive: true }); ears.push(n); } catch (e) { /* not there */ }
      }
    };
    S.unwatch = function () {
      for (var i = 0; i < ears.length; i++) { try { ears[i].removeEventListener('mousewheel', S.hear, true); } catch (e) { /* gone */ } }
      try { W.removeEventListener('wheel', S.hear, true); } catch (e) { /* gone */ }
      if (S.last) unmark(S.last);
      unwrapCalls();
      if (S.idle) { try { W.clearInterval(S.idle); } catch (e) { /* gone */ } S.idle = null; }
    };
    // However a scroll ends, the page gets its own back. The ordinary end
    // (the last settle) and the start of the next scroll call S.unwatch; the
    // server calls it too when a scroll ends in an error. And when NOBODY
    // comes back (the host was lost, a call ran into its time limit, the
    // server went away in the middle), the page does it itself: every call
    // into the page for this scroll says so (`touched`), and after 20 seconds
    // with none of them all of it is taken off and the scroll's state is
    // dropped. (A page that navigates, or a tab that closes, takes it all
    // with it: the next document has the browser's own of everything.)
    S.touched = Date.now();
    S.idle = W.setInterval(function () {
      if (W.__crundiScroll !== S) { try { W.clearInterval(S.idle); } catch (e) { /* gone */ } S.idle = null; return; }
      if (Date.now() - S.touched < 20000) return;
      try { S.unwatch(); } catch (e) { /* as far as it got */ }
      try { delete W.__crundiScroll; } catch (e) { W.__crundiScroll = undefined; }
    }, 2000);
    // The node whose listener cancelled the event when no call told (a
    // handler attribute that returned false): the one after the last node at
    // which a mark saw the event untouched. Going up: the next one up. Still
    // on the way down: the next one down (the target itself, when the marks
    // had come down to it). A real tick's marks are not called on a node that
    // has a 'wheel' listener of the page, so this is the nearest such node,
    // which is the one that cancelled unless another that only listens lies
    // between.
    var whoStopped = function (L) {
      var p = L.path || [], k = L.up >= 0 ? L.up + 1 : (L.down > 0 ? L.down - 1 : (L.down === 0 ? 0 : p.length - 2));
      return k >= 0 && k < p.length ? p[k] : null;
    };
    var forget = function (under) {
      for (var i = kept.length - 1; i >= 0; i--) {
        if (kept[i] !== under && !kept[i].contains(under)) continue;
        for (var k = keptLooks.length - 1; k >= 0; k--) if (keptLooks[k].of === kept[i]) keptLooks.splice(k, 1);
        kept.splice(i, 1);
      }
    };
    // Read after the event is over (the next aim, the next step, the
    // settle). A cancel by an element raises a doubt, which `judge` settles.
    S.verdict = function () {
      var L = S.last;
      S.last = null;
      if (!L) return;
      unmark(L);
      // What was under the pointer: never the scroller, nor what it sits in.
      // (From the path as it was: an event sent into a shadow tree has no target left once it is over. A thing inside
      // a web component is the component: its host in the page.)
      var t = L.path && L.path[0] && L.path[0].nodeType ? lightOf(L.path[0]) : L.e.target;
      if (t && t.nodeType === 3) t = t.parentElement;
      var under = t && t.nodeType === 1 && t !== D.documentElement && t !== D.body && t !== T && !t.contains(T) ? t : null;
      var prevented = L.e.defaultPrevented || (!!L.also && L.also.defaultPrevented);
      if (!prevented) {
        // The page scrolls for a wheel in the ordinary way (so a cancel
        // later in this scroll is a cancel, however the page is moving).
        S.plain = true;
        if (L.tried) {
          var tryNode = L.firstTry;
          // A listener called preventDefault. On a tick it could have
          // cancelled, to no effect: it is passive, and its calls say nothing,
          // now or later.
          if (L.e.cancelable) { if (tryNode && S.vain) { try { S.vain.add(tryNode); } catch (err) { /* not kept */ } } return; }
          // On a tick that could not be cancelled: it takes the wheel, and
          // has had this tick (the page moved for it all the same). Judged
          // like a cancel, but nothing stalled and no tick is lost (`soft`).
          // Only when that listener's node is KNOWN to have a wheel listener
          // that could cancel: a passive listener may call preventDefault as
          // well, on every tick, and takes nothing. It is known when its
          // listener has cancelled a tick of this scroll (S.did), or when the
          // host's look found one that is not passive (S.sig). A node the
          // host has not looked at yet waits for the look (`maybe`: the next
          // aim asks for it, whatever it is: also what scrolls, the document,
          // the window, a shadow root, which the look otherwise leaves out);
          // a host that cannot look learns nothing from such a tick until
          // that listener cancels one.
          var tryBy = standsFor(tryNode);
          if (tryBy && under && !(S.vain && S.vain.has(tryNode)) && !(S.wide && tryBy === S.wide)) {
            var soft = { soft: true, under: under, by: tryBy, node: tryNode, root: rootish(tryNode), path: L.path, near: L.near, legacy: L.legacyTry, pos: S.gavePos || pos(T), t: Date.now(), sure: true, dx: L.e.deltaX, dy: L.e.deltaY };
            if ((S.did && S.did.has(tryNode)) || (S.sig && S.sig.has(tryNode))) S.doubt = soft;
            else if (S.seen && !S.seen.has(tryNode) && !S.maybe) S.maybe = soft;
          }
          return;
        }
        // ...and every element it passed let it through: a listener on one
        // of them does not cancel everywhere.
        if (S.passed) { var went = L.path || []; for (var w = 0; w < went.length && w < 64; w++) if (went[w] && went[w].nodeType === 1) S.passed.add(went[w]); }
        // A tick over something remembered went through: it is forgotten.
        if (under && L.e.isTrusted && L.e.cancelable && kept.length) forget(under);
        return;
      }
      S.cancelled++;
      var byNode = L.first || whoStopped(L);
      if (S.did && byNode) { try { S.did.add(byNode); } catch (err) { /* not kept */ } }
      // (The page as a whole: a listener of the window, the document, html or body.)
      var whole = rootish(byNode), by = standsFor(byNode);
      // An event sent to the scroller ITSELF (the script way, past everything
      // in it) that its own listener cancelled, or one on something round
      // it: what scrolls may hold the wheel, whatever the pointer is over
      // (judged like any cancel: it may also be how it scrolls).
      if (!under && t && by && !whole && T !== root && (t === T || t.contains(T)) && (by === T || by.contains(T))) {
        if (!(S.wide && by === S.wide)) S.doubt = { self: true, under: null, by: by, path: L.path, pos: S.gavePos || pos(T), t: Date.now(), sure: !!S.plain, dx: L.e.deltaX, dy: L.e.deltaY };
        return;
      }
      // Nothing under the pointer can be blamed (or nobody can be told to
      // have cancelled it): the page as a whole took it, and ticks go on, as
      // they always did on such a page.
      if (!under || !by) { S.rootCancelled = true; return; }
      // What was seen to cancel wherever the pointer is, while the page
      // moved (a wrapper, or the page as a whole): its cancels are how this
      // page scrolls.
      if (S.wide && by === S.wide) { if (whole) S.rootCancelled = true; return; }
      // (A listener of the page as a whole may cancel over one thing only, a
      // delegated one: it is judged like one on something round what scrolls,
      // `root`. See S.judge for when it does take every wheel.)
      S.doubt = { under: under, by: by, root: whole, path: L.path, near: L.near, legacy: L.legacy, pos: S.gavePos || pos(T), t: Date.now(), sure: !!S.plain, dx: L.e.deltaX, dy: L.e.deltaY };
    };
    // What cancels is how this page scrolls (it cancelled, and the page
    // moved all the same): nothing is blamed any more, and ticks go on.
    var widen = function (by) {
      if (S.blame) forget(S.blame.under);
      S.blame = null; S.took = ''; S.cancels = 0; S.lone = null; S.held = false; S.again = false;
      S.wide = by;
    };
    // The scroller moved the way it was asked to with nothing of ours on
    // its way: the page did that itself, late, for the tick it cancelled.
    S.late = function () {
      var q = S.lone;
      if (!q) return;
      var p = pos(T);
      if (p.x === q.pos.x && p.y === q.pos.y) return;
      S.lone = null;
      if ((p.y - q.pos.y) * q.dy > 0 || (p.x - q.pos.x) * q.dx > 0) { forget(q.under); widen(q.by); }
    };
    // True once there is no doubt left. On a page that has scrolled for
    // ticks in the ordinary way, a cancelled one is a cancel. On one where
    // every tick so far was cancelled: the scroller moved after it, so that
    // is how this page scrolls (a smooth-scroll script) and nothing was
    // taken; it stayed still for 300 ms, so a cancel was seen.
    //
    // WHO IS BLAMED for a seen cancel. A tick shows two things: the PART that
    // was under the pointer, and the element whose LISTENER cancelled (the
    // part itself, or something round it). From the part upwards the page
    // shows what that part is a part OF: a thing is ONE THING OF PARTS while
    // everything beside the part in it is of the part's kind (same classes,
    // or the same tag and size beside it: tiles) or lies on top of it (an
    // overlay, a marker). The largest such thing is `grown`. Sizes only
    // break a tie (`fits`: no longer than what shows of the scroller).
    //
    //   the listener is on          the part grows to                  blamed
    //   ------------------------    --------------------------------   ---------------------------------
    //   the part itself             -                                  the part
    //   something round the part    that very element (nothing in it   that element, at once: a map of
    //    (not the scroller, nor      is of another kind)                tiles, of any size; a wrapper
    //     anything round it)                                            that holds the wheel
    //   the same                    something inside it, and the       that element (one thing seen
    //                                listener's element fits            whole, of different parts)
    //   the same                    something inside it, and the       the largest thing round what it
    //                                listener's element does not fit    grew to, inside it, that fits;
    //                                                                   else what it grew to (a wrapper
    //                                                                   that may cancel over one thing
    //                                                                   only: the map in it)
    //   the scroller, or            something inside it                as the row above (the scroller is
    //    something round it                                             never blamed, named, remembered)
    //   the same                    all there is in it                 what it grew to, when that is
    //                                                                   more than the part; else NOBODY:
    //                                                                   what scrolls holds the wheel, as
    //                                                                   a page does (no more ticks, the
    //                                                                   note names no one, nothing kept)
    //
    // A SECOND cancel in the same scroll by the same listener, over another
    // thing, is a second sample: what holds both parts is the thing. Inside
    // the listener's element: it is blamed in place of the first, and the
    // wheel goes on beside it. The listener's element itself: it is blamed
    // (round the scroller: nobody, as above). Twice at most; any other
    // second cancel ends the ticks. When the page moved for that second one,
    // it is how the page scrolls. A listener that has let a tick through in
    // this scroll does not cancel everywhere: no such conclusion for it.
    //
    // What was blamed in an earlier scroll is believed: a remembered element
    // round the part (inside the listener's element, or that element itself)
    // is blamed at once. And it is not sent a wheel again, by either way,
    // in a scroll that began with somewhere else to aim (see wheelPoint).
    //
    // A real tick that could NOT be cancelled (the page was already moving
    // for the wheel) and that a listener tried to cancel all the same is a
    // sample too (S.watch): what it was on is blamed by this same table. It
    // had its one tick, the wheel stays off it from there on, and since
    // nothing stalled the ticks go on (it does not count as a second cancel).
    // Only on a host that can look at the listeners, and only for an element
    // whose listener is not passive (a passive one may call it on every tick).
    //
    // Something of no size is never blamed: the nearest box round it is.
    //
    // A listener of the PAGE AS A WHOLE (the window, the document, html,
    // body) may cancel over one thing only, a delegated listener. It is
    // judged as one on something round what scrolls (the rows above for "the
    // scroller, or something round it"), with two differences that keep what
    // such pages always got: when the page moves for a tick it cancelled,
    // that is how this page scrolls, at once; and when it has cancelled over
    // a second thing and let no tick through, this page takes every wheel:
    // nobody is blamed, and the ticks go on as they always did there.
    //
    // What is no longer on the page when the cancel is judged is not blamed
    // (see `alive`): the nearest thing on the event's way up that still is,
    // the listener's element at most, or what took that element's place.
    //
    // What one cancelled tick cannot tell apart, and what was chosen (the
    // table in scripts/test-browser-scroll.mjs holds these, `excused`):
    //   - a wrapper (or what scrolls) that cancels EVERY wheel and holds
    //     things of different kinds (a map and rows), and one that cancels
    //     over one of them only: taken for the latter, so that rows beside a
    //     map keep the wheel; the tick that then goes to something else in it
    //     is the second sample, and tells. Two ticks.
    //   - ...and when it is what scrolls that cancels every wheel: found out
    //     again in each scroll, since nothing of it may be remembered.
    //   - a wrapper that fits and cancels over one of its parts only, and a
    //     map with different parts: taken for the map (one tick); the
    //     wrapper's other parts hear no wheel for that scroll, and it is named.
    //   - a grid of things of one size of which only some cancel, under one
    //     listener, and a map of tiles: taken for the map (the grid is named,
    //     and the wheel stays off all of it).
    //   - a wrapper whose every part is of the kind under the pointer and
    //     that merely dropped one tick (a smooth scroll that stalled), and
    //     one that holds the wheel: taken for the latter (one tick, the note
    //     names it); the next scroll finds out.
    //   - a tick that could NOT be cancelled, on something that comes under
    //     the pointer in the middle of a scroll and was not known before: a
    //     listener that takes the wheel but asks `cancelable` before it calls
    //     preventDefault, and one that only listens, both let it pass in
    //     silence; and on a host that cannot look at the listeners a call to
    //     preventDefault may be a passive listener's, which takes nothing. In
    //     both cases nothing is learned from such a tick, and what is under
    //     the pointer hears the wheel as it would under a person's, until a
    //     tick comes that it can cancel.
    //   - two things that cancel, each with its own listener, that do not
    //     look alike by anything the page shows (no class in common, not
    //     class-less neighbours of one size), and one thing: each has a tick.
    //   - a listener (on a wrapper, on what scrolls, or of the page as a
    //     whole) that cancels over two unlike things, when its second cancel
    //     comes before any tick it let through, and one that takes every
    //     wheel: taken for the latter.
    //   - the inside of a web component whose shadow root is CLOSED is out
    //     of the script way's reach (no script can look into it, and an event
    //     sent to the host does not go in): a listener in there hears the
    //     wheel way's ticks only.
    //   - a cancel made with no call at all (a handler attribute that returns
    //     false) under something else that only listens: the nearest node
    //     with a wheel listener is taken for the one that cancelled.
    //   - a real tick whose whole way, from what is under the pointer up to
    //     the window, has 'wheel' listeners of the page: it is not heard (see
    //     S.watch), so the first such tick is known nothing of.
    //
    // By the time a cancel is judged, what was under the pointer may be gone
    // (a map that draws its tiles anew when it zooms, an editor that redraws
    // its lines, a page that redraws on a timer). Then the part is the
    // nearest thing on the event's way up that is still on the page, the
    // listener's element at most. When the listener's element itself is gone,
    // what took its place is the thing (`heir`: the same id, or the only
    // element of its tag and classes); with nothing in its place it is named
    // for this scroll and not remembered. (`alive`, below.)
    //
    // Was `g` taken off the page for good (and not drawn anew in its place)?
    // Its neighbours as they were before the listeners ran still stand in
    // `p`, what held it, and nothing stands between them now.
    var removedFrom = function (g, p, near) {
      // (Off the page before the watch began, so what stood beside it is not known: taken off for good when nothing
      // has its id any more, or, with no id, when nothing in what held it is of its kind.)
      if (near === false) {
        if (g.id) { var again = null; try { again = D.getElementById(g.id); } catch (e) { again = null; } return !again; }
        var kids = p.children || [];
        for (var i = 0; i < kids.length && i < 400; i++) if (kids[i].tagName === g.tagName && classesOf(kids[i]) === classesOf(g)) return false;
        return true;
      }
      if (!near) return false;
      var prev = near[0], next = near[1];
      if ((prev && prev.parentNode !== p) || (next && next.parentNode !== p)) return false;
      return (prev ? prev.nextElementSibling : p.firstElementChild) === (next || null);
    };
    var alive = function (q) {
      if (q.self) return true;
      var went = q.path || [];
      if (!q.by.isConnected) {
        var h = heir(q.by);
        if (h && !roundT(h)) { q.by = h; q.under = h; return true; }
        // (Gone, and nothing in its place: itself, as it was.)
        q.under = q.by;
        q.gone = true;
        return true;
      }
      // (Moved out of the listener's element since, and still on the page: as if gone from where it was.)
      var out = !!q.under && q.under.isConnected && q.under !== q.by && !q.by.contains(q.under) && went.indexOf(q.by) > went.indexOf(q.under) && went.indexOf(q.under) >= 0;
      if (q.under && (out || !q.under.isConnected)) {
        // The nearest thing on its way up that is still there, the listener's
        // element at most; or what took the place of one that is gone (a map
        // that was made anew under a wrapper's listener). And when what is
        // gone was TAKEN OFF the page, not drawn anew (what stood beside it
        // closed the gap), it is the thing itself that took the tick and left:
        // it is named as it was, for this scroll, and not what held it.
        var still = null, gone = null;
        for (var gi = Math.max(0, went.indexOf(q.under)), stop = went.indexOf(q.by); gi < went.length && (stop < 0 || gi <= stop) && !still; gi++) {
          var gn = went[gi];
          if (!gn || gn.nodeType !== 1 || (out && gn === q.under)) continue;
          if (gn.isConnected) {
            if (gn !== q.by && !q.by.contains(gn)) continue;
            if (gone && removedFrom(gone, gn, q.near && q.near[went.indexOf(gone)])) { q.under = gone; q.gone = true; return true; }
            still = gn;
          } else {
            var here = heir(gn);
            if (here && here.isConnected && here !== q.by && q.by.contains(here)) still = here;
            else gone = gn;
          }
        }
        if (!still) still = q.by;
        // (All that is left is what scrolls, or the page: nothing in it can be named any more.)
        if (!still || still === D.documentElement || still === D.body || still === T || still.contains(T)) return false;
        q.under = still;
      }
      return true;
    };
    S.judge = function () {
      var q = S.doubt;
      if (!q) return true;
      if (!alive(q)) {
        S.doubt = null;
        // (Of the page as a whole: it took the wheel, as a page does. Of what scrolls: it holds the wheel.)
        if (q.root) S.rootCancelled = true;
        else if (!q.soft && roundT(q.by)) { S.blame = null; S.took = ''; S.held = true; S.rootCancelled = true; S.cancels = 2; }
        return true;
      }
      var p = pos(T);
      // The same listener, on something round both, cancelled over another
      // thing, and has let no tick through in this scroll: a second sample.
      var b = S.blame;
      var same = !!b && !q.self && (S.again || 0) < 2 && q.by === b.by && b.by !== b.under && q.under !== b.under && !b.under.contains(q.under) && !q.under.contains(b.under) && (!!q.gone || b.by.contains(q.under))
        && !(S.passed && S.passed.has(q.by));
      if (!q.sure && (p.x !== q.pos.x || p.y !== q.pos.y)) {
        if (q.under) forget(q.under);
        S.doubt = null;
        // ...and the page moved for this one: that is how this page scrolls.
        // (The page as a whole: at once, as it always was taken. Its ticks go on.)
        if (q.root) { widen(q.by); S.rootCancelled = true; } else if (same && !q.sure) widen(q.by);
        return true;
      }
      if (!q.sure && Date.now() - q.t < 300) return false;
      S.doubt = null;
      // The cancelled tick moves nothing: it is not on its way any more.
      if (!q.soft && S.given > 0) S.given--;
      var lone = { by: q.by, pos: p, dx: q.dx, dy: q.dy };
      var remember = function (who, part) {
        // (Never what is no longer on the page.)
        if (!who.isConnected) return;
        if (kept.indexOf(who) < 0) kept.push(who);
        // (What looks like the part is stepped round in later scrolls too.)
        var look = part !== who ? lookOf(part) : '';
        if (look && !keptLooks.some(function (x) { return x.of === who && x.look === look; })) keptLooks.push({ of: who, look: look });
      };
      var blamed = function (who, part) {
        S.blame = { under: who, by: q.by, part: part, legacy: !!q.legacy };
        S.took = nameOf(who);
        remember(who, part);
      };
      // What scrolls (or something round it) holds the wheel: nobody in it is blamed.
      var held = function () {
        S.blame = null; S.took = ''; S.held = true; S.rootCancelled = true; S.cancels = 2;
        if (!q.sure) S.lone = { under: q.under, by: lone.by, pos: lone.pos, dx: lone.dx, dy: lone.dy };
        return true;
      };
      // A tick that could not be cancelled, which a listener tried to cancel: what it is on takes the wheel and has had
      // one tick. It is blamed (the first of this scroll: the wheel stays off it from here on, and the note names it)
      // or, after another, remembered beside it. Nothing stalled, so the ticks go on. (When it is the second sample
      // of one listener, it is judged as one, below: what holds both is the thing.)
      if (q.soft && !same) {
        var took = blameFor(q.under, q.by);
        if (took) {
          if (!S.blame) { if (!S.cancels) S.cancels = 1; blamed(took, q.under); } else remember(took, q.under);
        }
        return true;
      }
      // The scroller cancelled an event that was sent to it, not to anything in it: it holds the wheel.
      if (q.self) { if (b) forget(b.under); return held(); }
      // A listener of the page as a whole that has now cancelled over a second thing, and let no tick through: this
      // page takes every wheel. Nobody is blamed, and the ticks go on, as they always did on such a page.
      if (same && q.root) { widen(q.by); S.rootCancelled = true; return true; }
      if (same) {
        // Two cancelled ticks of one listener, over two things: what holds both.
        // (One of the two may be gone by now, a thing that took itself off the page: then what holds both is the
        // listener's element, which cancelled over each of them.)
        var both = b.under.isConnected && !q.gone ? b.under : b.by;
        while (both && !q.gone && !both.contains(q.under)) both = both.parentElement;
        forget(b.under); forget(q.under);
        if (both) both = boxed(both, b.by);
        if (!both || roundT(both)) return held();
        // (It holds parts of two kinds: what the first of them looks like says nothing about it.)
        blamed(both, both);
        S.again = (S.again || 0) + 1;
        if (!q.sure) S.lone = { under: both, by: lone.by, pos: lone.pos, dx: lone.dx, dy: lone.dy };
        return true;
      }
      var who = blameFor(q.under, q.by);
      if (!who) return held();
      S.cancels++;
      if (!S.blame) blamed(who, q.under);
      else remember(who, q.under);
      // (Only when no tick of this scroll had gone through: after one, the
      // page may still be moving for it.)
      if (!q.sure) S.lone = { under: who, by: lone.by, pos: lone.pos, dx: lone.dx, dy: lone.dy };
      return true;
    };
    // The scroller itself, or something round it: never blamed.
    var roundT = function (el) { return el === T || el.contains(T) || el === D.body || el === D.documentElement; };
    // No longer than what shows of the scroller, along the way of this scroll: it can be seen whole.
    // (With what overflows it: a wrapper whose own box is the window's width may hold a strip ten times as wide.)
    var fits = function (el) {
      var r = boxOf(el);
      var shows = ax === 'y' ? (T === root ? W.innerHeight : T.clientHeight) : (T === root ? W.innerWidth : T.clientWidth);
      return !r || Math.max(ax === 'y' ? r.height : r.width, (ax === 'y' ? el.scrollHeight : el.scrollWidth) || 0) <= shows + 1;
    };
    // Is everything beside `el`, in its parent, part of the same thing: of
    // its kind, or drawn over it or under it (one box within the other: an
    // overlay or a marker on a pane of tiles), or of no size at all?
    var oneThingWith = function (el) {
      var sibs = el.parentElement ? el.parentElement.children : [];
      var box0 = null;
      for (var i = 0; i < sibs.length && i < 400; i++) {
        var x = sibs[i];
        if (x === el || /^(SCRIPT|STYLE|TEMPLATE|LINK|META)$/.test(x.tagName) || alike(x, el, true)) continue;
        var r = boxOf(x);
        if (!r) continue;
        box0 = box0 || boxOf(el);
        if (!box0) return false;
        // (It lies on `el`, or `el` lies on it: one drawn over the other, both moving with the page.)
        var onEl = r.left >= box0.left - 1 && r.top >= box0.top - 1 && r.right <= box0.right + 1 && r.bottom <= box0.bottom + 1;
        var elOn = box0.left >= r.left - 1 && box0.top >= r.top - 1 && box0.right <= r.right + 1 && box0.bottom <= r.bottom + 1;
        if ((onEl || elOn) && getComputedStyle(x).position !== 'fixed' && getComputedStyle(el).position !== 'fixed') continue;
        return false;
      }
      return true;
    };
    // Something of no size (a pane whose content is placed absolutely, as a
    // map's layers are) is never blamed, named or remembered: the nearest
    // thing round it that has a box is, `top` at most, and never the scroller
    // or what is round it. And display: contents round ONE thing is that
    // thing, which has the box and the name.
    var hasBox = function (el) { return !!boxOf(el); };
    var boxed = function (el, top) {
      var n = el;
      for (var g = 0; g < 8 && isContents(n); g++) { var only = kidsOf(n); if (only.length !== 1) break; n = only[0]; }
      while (!hasBox(n) && n !== top && n.parentElement && !roundT(n.parentElement)) n = n.parentElement;
      return n;
    };
    // The table above. null: nobody.
    var blameFor = function (part, by) {
      if (by === part || !by.contains(part)) return part;
      var round = roundT(by);
      // Blamed in an earlier scroll: the listener's element, or something in it round the part.
      for (var m = part.parentElement; m && m !== by.parentElement; m = m.parentElement) if (!roundT(m) && kept.indexOf(m) >= 0) return m;
      // What the part is a part of.
      var grown = part, all = false;
      for (;;) {
        var up = grown.parentElement;
        if (!up || !oneThingWith(grown)) break;
        if (up === by) { all = true; break; }
        if (roundT(up)) break;
        grown = up;
      }
      if (all) {
        var g = boxed(grown, by);
        // (A listener's element of no size: what is in it is the thing.)
        if (!round) return hasBox(by) || !hasBox(g) ? boxed(by, by) : g;
        return g !== part && !roundT(g) ? g : null;
      }
      // (Only something with a box can be "seen whole".)
      if (!round && hasBox(by) && fits(by)) return boxed(by, by);
      // (Something of no size "fits" whatever is in it: what counts is the box round it, see `boxed`.)
      var a = grown;
      for (var n = grown.parentElement; n && n !== by && !roundT(n); n = n.parentElement) if (fits(n)) a = n;
      return boxed(a, by);
    };
    for (var ear = 0; ear < ears.length; ear++) { try { ears[ear].addEventListener('mousewheel', S.hear, { capture: true, passive: true }); } catch (e) { /* no watching there */ } }
    wrapCalls();
    try { Object.defineProperty(W, '__crundiScroll', { value: S, configurable: true, writable: true, enumerable: false }); } catch (e) { W.__crundiScroll = S; }
  } else {
    S = W.__crundiScroll || null;
    // The scroll's state is not on this page: it navigated. Nothing more is
    // sent to whatever page this now is.
    if (!S) return JSON.stringify(mode === 'point' ? { gone: true } : null);
    S.touched = Date.now();
    T = S.el && (S.el === root || S.el.isConnected) ? S.el : root;
    // (What the page has removed since is not remembered or blamed any more: what took its place is.)
    if (S.tidy) { try { S.tidy(); } catch (e) { /* as it is */ } }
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
  // passes under the pointer and how far away each is, and `blind`: the
  // part of the reach, [from, to], that lies beyond the edge of what shows,
  // where no point can be asked what is there (see `comes`).
  function look(x, y, reach) {
    if (!inBox(x, y)) return null;
    var el = D.elementFromPoint(x, y);
    if (!el || !free(el)) return null;
    var path = [], dist = [], blind = null;
    if (reach > 0 && rides(el)) {
      var sgn = d > 0 ? 1 : -1, prev = el;
      for (var s = 40; s <= reach; s += 40) {
        var nx = ax === 'x' ? x + sgn * s : x, ny = ax === 'y' ? y + sgn * s : y;
        if (!inBox(nx, ny)) { blind = [s - 40, reach]; break; }
        var next = D.elementFromPoint(nx, ny);
        if (!next || next === prev) continue;
        prev = next;
        if (!rides(next)) continue;       // a bar that stays put does not come under the pointer
        if (!free(next)) return null;
        path.push(next);
        dist.push(s);
      }
    }
    var c = { x: x, y: y, el: el, path: path, dist: dist, blind: blind };
    // (A frame scrolls its own document: one that would come under the point from beyond the edge, where no point
    // can be asked, rules the point out as one in sight does.)
    if (blind && comes(c, frameBoxes())) return null;
    return c;
  }
  var frameBoxList = null;
  function frameBoxes() {
    if (frameBoxList) return frameBoxList;
    var list = [];
    try { list = [].slice.call((T === root ? D : T).querySelectorAll('iframe,frame,embed,object'), 0, 200); } catch (e) { list = []; }
    return (frameBoxList = boxesOf(list, [], []));
  }
  // What is to be kept off may lie beyond the edge of what shows (a second
  // map below the fold) and be under the pointer once the ticks on their way
  // have moved the page: nothing can be asked what is at a point out there,
  // so the boxes of those things are, as far as the look could not see.
  //   els: the things themselves; looks: what others like them look like
  //   ('TAG|classes'); sibs: a thing whose neighbours of its size count too.
  function boxesOf(els, looks, sibs) {
    var out = [], had = [];
    var add = function (n) {
      if (out.length >= 600 || had.indexOf(n) >= 0 || !n.isConnected || n === T || n.contains(T) || (T !== root && !T.contains(n)) || !rides(n)) return;
      var r = boxOf(n);
      if (!r) return;
      had.push(n);
      out.push(ax === 'y' ? { a0: r.top, a1: r.bottom, b0: r.left, b1: r.right } : { a0: r.left, a1: r.right, b0: r.top, b1: r.bottom });
    };
    els.forEach(add);
    var inOne = function (n) { return els.some(function (e) { return e !== n && e.contains(n); }); };
    (looks || []).forEach(function (look) {
      var list = ofLook(look, T === root ? D : T, 3000);
      for (var i = 0; i < list.length && out.length < 600; i++) if (!inOne(list[i])) add(list[i]);
    });
    (sibs || []).forEach(function (r0) {
      // (Its neighbours: the children of the parent it is laid out in, through any with display: contents.)
      var p = realParent(r0), list = p ? kidsOf(p) : [];
      for (var i = 0; i < list.length; i++) if (list[i] !== r0 && alike(list[i], r0, true) && !inOne(list[i])) add(list[i]);
    });
    return out;
  }
  // Does the scroll bring one of those boxes under the candidate's point, in the part of its reach the look could not see?
  function comes(c, boxes) {
    if (!c.blind || !boxes.length) return false;
    var at = ax === 'y' ? c.y : c.x, across = ax === 'y' ? c.x : c.y, down = d > 0;
    for (var i = 0; i < boxes.length; i++) {
      var k = boxes[i];
      if (across < k.b0 || across >= k.b1) continue;
      // (It is under the point after the page has moved by between lo and hi.)
      var lo = down ? k.a0 - at : at - k.a1, hi = down ? k.a1 - at : at - k.a0;
      if (lo <= c.blind[1] && hi > c.blind[0]) return true;
    }
    return false;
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
  // On something remembered, or anywhere inside it (what is remembered may
  // be a whole map); or on something that looks like one, or like the part
  // of one that was under the pointer (the other maps of a grid, their
  // tiles): one cancel is not paid for again by each of them in turn.
  //
  // `mem`: what is remembered and says something about THIS scroller: not
  // the scroller itself nor anything round it (remembered by a scroll of
  // something else: it is on every point alike).
  // (Read when first asked for: by then the cancel before this aim has been judged.)
  var memList = null;
  function memOf() { return memList || (memList = S ? S.remembered.filter(function (r) { return r !== T && !r.contains(T); }) : []); }
  // On something remembered itself (not merely on what looks like one).
  function onMem(el) { return memOf().some(function (r) { return r === el || r.contains(el); }); }
  var knownLooks = null, knownMemo = typeof Map === 'function' ? new Map() : null;
  function known(el) {
    if (!memOf().length) return false;
    if (knownMemo && knownMemo.has(el)) return knownMemo.get(el);
    if (!knownLooks) {
      knownLooks = [];
      memOf().forEach(function (r) { var l = lookOf(r); if (l && knownLooks.indexOf(l) < 0) knownLooks.push(l); });
      (S.remembered.looks || []).forEach(function (x) { if (memOf().indexOf(x.of) >= 0 && knownLooks.indexOf(x.look) < 0) knownLooks.push(x.look); });
    }
    var bare = memOf().filter(function (r) { return !lookOf(r); });
    var yes = onMem(el)
      || (knownLooks.length > 0 && chainOf(el, function (n) { var l = lookOf(n); return !!l && knownLooks.indexOf(l) >= 0; }))
      // (a remembered tile with no class: the tiles beside it, of its size)
      || (bare.length > 0 && chainOf(el, function (n) { return !lookOf(n) && bare.some(function (r) { return alike(n, r, true); }); }));
    if (knownMemo) knownMemo.set(el, yes);
    return yes;
  }
  // The boxes of all that (see `comes`), worked out once, when a point's reach leaves what shows.
  var knownBoxList = null, memBoxList = null;
  function knownBoxes() {
    if (knownBoxList) return knownBoxList;
    if (!memOf().length) return (knownBoxList = []);
    known(root);   // (fills knownLooks)
    return (knownBoxList = boxesOf(memOf(), knownLooks, memOf().filter(function (r) { return !lookOf(r); })));
  }
  function memBoxes() { return memBoxList || (memBoxList = boxesOf(memOf(), [], [])); }
  // (A listener that could cancel on what scrolls, on something round it, or on the page as a whole (the window, the
  // document, html, body) is on every point alike: then no point is "without one", and the look gives no reason to
  // send the wheel anywhere else. Without this the look would take the very things such a listener cancels over,
  // which have none of their own, for quiet places, and send the wheel to them.)
  var wholeSig = null;
  function wholeHinted() {
    if (wholeSig !== null) return wholeSig;
    wholeSig = false;
    if (S && S.sig) {
      if (S.sig.has(W) || S.sig.has(D)) wholeSig = true;
      for (var n = T, k = 0; n && n.nodeType === 1 && k < 64 && !wholeSig; n = n.parentElement, k++) if (S.sig.has(n)) wholeSig = true;
      if (!wholeSig && (S.sig.has(D.documentElement) || (!!D.body && S.sig.has(D.body)))) wholeSig = true;
    }
    return wholeSig;
  }
  function hinted(el) { return (!!(S && S.sig) && (wholeHinted() || chainOf(el, function (n) { return S.sig.has(n) || (!!n.shadowRoot && S.sig.has(n.shadowRoot)); }))) || known(el); }
  // Is it, or anything the scroll brings under the pointer after it, such?
  function onAny(c, fn) { return fn(c.el) || c.path.some(fn); }
  // The candidate last given out (for mode 'aside', which wants the element).
  var pick = null;
  var fr = [0.5, 0.25, 0.75, 0.08, 0.92, 0.97, 0.03];
  function wheelPoint() {
    if (!d || bw < 4 || bh < 4 || !userScrolls(T, ax) || !roomFor(T, ax, d)) return null;
    // A second cancel was seen in this scroll: no more ticks.
    if (S && S.cancels >= 2) return null;
    // How far the page still has to move for the ticks already sent.
    var step = Math.abs(tick || 0) || Math.min(100, Math.abs(d));
    var owed = 0;
    if (S && S.from && S.given && mode !== 'aside') owed = Math.max(0, S.given * step - Math.abs(pos(T)[ax] - S.from[ax]));
    if (S) { S.owed = owed; S.none = false; }
    // (The script way's event goes to what is at the point NOW, before its step moves anything: no look ahead for it.)
    var reach = mode === 'aside' ? 0 : Math.min(900, owed + step + 60);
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
      pick = c;
      return o;
    };
    // A cancel was seen in this scroll: for the rest of it the wheel stays
    // off what was blamed, off what looks the same, off what looks like the
    // part of it the pointer was on, and off every point the scroll would
    // bring one of them under. `pool` is what is left. With no point at all,
    // no tick: the script way goes on. (Never a tick to find out: who is
    // blamed was decided from the one that was cancelled, see S.judge.)
    var strict = !!S && S.cancels > 0;
    var pool = null;
    if (strict) {
      var b = S.blame;
      if (!b) return null;
      var part = b.part || b.under;
      // (Of one kind with the part, loosely, only when the listener is on something round it: then what stands
      // beside the part is under that same listener. A listener on the part itself says nothing of its neighbours:
      // the cards beside a card that is a map keep the wheel.)
      var kin = b.by !== part;
      var onBlamed = function (el) { return el === b.under || b.under.contains(el); };
      // (Like what was blamed: of its classes; or, when it has none, with none beside it in the same parent and of its
      // size: the second of two maps. The same as what is remembered of it for later scrolls, see `known`.)
      var bareTwin = !lookOf(b.under) ? function (n) { return !lookOf(n) && alike(n, b.under, true); } : function () { return false; };
      var likeBlamed = function (el) { return onBlamed(el) || chainOf(el, function (n) { return alike(n, b.under) || bareTwin(n) || alike(n, part, kin); }); };
      // (Nor at a point within the blamed thing's box, whatever lies on top of it there, an overlay, a marker: when
      // what is there sits in the listener's element, so that the listener would hear a tick on it. Rows that are
      // merely drawn over a map that stays put behind them, and are no part of what its listener sits on, keep the wheel.)
      var br = boxOf(b.under) || { left: 0, top: 0, right: 0, bottom: 0 };
      var within = function (c) { return c.x >= br.left && c.x < br.right && c.y >= br.top && c.y < br.bottom && (b.by === c.el || b.by.contains(c.el)); };
      // (...also where the look cannot see: beyond the edge of what shows.)
      var blamedBoxList = null;
      var blamedBoxes = function () {
        if (!blamedBoxList) blamedBoxList = boxesOf([b.under], [lookOf(b.under), lookOf(part)].filter(function (l) { return !!l; }), (kin ? [part] : []).concat(lookOf(b.under) ? [] : [b.under]));
        return blamedBoxList;
      };
      pool = (here ? [here] : []).concat(scan()).filter(function (c) { return !within(c) && !onAny(c, likeBlamed) && !comes(c, blamedBoxes()); });
      // With no point at all: the script way goes on, and its events find out the rest (what holds the wheel is told
      // by the second one that is cancelled).
      if (!pool.length) { S.none = true; return null; }
      // The listener sits on something ROUND what was blamed and has neither cancelled a second time nor let a tick
      // through: it is ASKED ONCE MORE where that costs nothing. The next tick goes to something else inside its own
      // element when there is such a point (and not, say, back to rows outside it that a look found quiet). Cancelled:
      // it takes every wheel, and what holds both is the thing. Let through: it cancels over that one thing only.
      if (b.by !== b.under && !(S.again > 0) && !(S.passed && S.passed.has(b.by))) {
        var inIts = pool.filter(function (c) { return b.by === c.el || b.by.contains(c.el); });
        if (inIts.length && inIts.length < pool.length) pool = inIts;
      }
      S.rest = 0;
    }
    // Where the tick goes when nothing better is known is where it always
    // went: the pointer stays, else the first point that takes the wheel,
    // the middle first. Only what is made to take a wheel itself (a canvas,
    // a video, a text box, something editable) is avoided, as `scan` does,
    // and what a cancel was blamed on in an earlier scroll (that needs no
    // look: the page remembers it), with what looks like it and every point
    // the scroll would bring one of them under.
    //
    // What is remembered is believed for the whole scroll when the scroll
    // BEGAN with a point off it (`elsewhere`, set by the first aim): with no
    // such point at some moment on the way (a tall map fills the window) there
    // is no tick, and the script way goes on past it. Only a scroll that
    // begins with nowhere else to aim sends its tick where it always did, on
    // what is remembered: that is how a memory that is no longer true is
    // found out (a tick that goes through forgets it).
    //
    // The same holds, one step weaker, for what merely LOOKS like something
    // remembered: a scroll that began with a point off all of it keeps off
    // all of it; one that began with every point on something of that look
    // (but some off the remembered things themselves, `apart`) does not
    // believe the look, and keeps off those things only.
    var fresh = function (c) { return !onAny(c, known) && !comes(c, knownBoxes()); };
    var apart = function (c) { return !onAny(c, onMem) && !comes(c, memBoxes()); };
    var firstOf = function (list, fn) { for (var i = 0; i < list.length; i++) if (fn(list[i])) return list[i]; return null; };
    var choose = function (fn) { return pool ? firstOf(pool, fn) : ((here && fn(here) ? here : firstOf(scan(), fn)) || null); };
    var off = choose(fresh);
    if (S && S.elsewhere === null) S.elsewhere = off ? 2 : (choose(apart) ? 1 : 0);
    var began = S ? S.elsewhere : 0;
    if (!off && began < 2) off = choose(apart);
    // (The script way asks for a point off all that, or none: what it does with none is its own, see mode 'aside'.)
    var usual = off || (began > 0 || mode === 'aside' ? null : (pool ? pool[0] : (here || scan()[0] || null)));
    if (!usual) { if (S) S.none = true; return null; }

    // No look (the probe's first guess, the script way's place for its
    // wheel event, a host that takes no look scripts): that point.
    if (!vet) return out(usual);

    // With the look. The usual point is in every answer, so a host that
    // cannot look (or whose look failed) sends its tick there and loses
    // nothing.
    if (!S || !S.seen) return out(usual);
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
    // 2: the same as far as can be seen, but the tick's reach leaves what
    //    shows: what comes from beyond the edge cannot be looked at, so a
    //    point whose whole reach can be seen (1) is taken before it;
    // 3: there is one;
    // 4: a cancel was blamed on it in an earlier scroll, or it looks like
    //    that, or the scroll would bring that under it, also from beyond the
    //    edge (the same `fresh` as without the look): below a listener;
    // 0: not looked at yet.
    var rank = function (c) {
      if (unseen(c.el)) return 0;
      for (var i = 0; i < c.path.length; i++) if (unseen(c.path[i])) return 0;
      if (!fresh(c)) return 4;
      if (hinted(c.el)) return 3;
      for (var j = 0; j < c.path.length; j++) if (hinted(c.path[j])) return 3;
      return c.blind ? 2 : 1;
    };
    // Every point had a listener that could cancel the last time they were
    // weighed (a wrapper round everything, cells that all listen): for the
    // next few ticks nothing is looked at or weighed, and the tick goes
    // where it always did. Then once more, each time after a longer while.
    // (At most three looks for one tick: what is still not looked at after
    // that counts as "could cancel", and the tick goes where it always did.)
    if (!looked) S.asks = 0;
    var ask = function (pts) { S.asks++; return out(usual, pts); };
    // A tick somebody tried to cancel, on an element the host has not looked at (see S.verdict): it is asked to now.
    // (pageScrollStack hands that element over with what is at the point.)
    if (S.maybe && !S.seen.has(S.maybe.node) && S.asks < 3) return ask([[usual.x, usual.y]]);
    if (!strict && S.rest > 0) { S.rest--; return out(usual, null, 0); }
    // The pointer stays where it is while nothing there could cancel (and,
    // after a seen cancel, while it is not on what was blamed).
    var stay = pool ? (pool.indexOf(here) >= 0 ? here : null) : here;
    var second = null;   // (the first point of rank 2: where it stays, if it is one)
    if (stay) {
      var rk = rank(stay);
      // (The first look only: on a page that draws what is there anew all the time it is never "looked at", and the
      // other points must have their look too.)
      if (rk === 0 && !S.asks) { var col = toLook(stay, []); if (col.length) return ask(col); }
      if (rk === 1) { S.hadClean = true; S.rested = 0; return out(stay, null, 1); }
      if (rk === 2) second = stay;
    }
    // It cannot stay: every point is weighed. Their own elements first (a
    // point on something that listens is out whatever is on its way)...
    var list = pool || scan(), pts = [], best = null;
    for (var a = 0; a < list.length; a++) if (unseen(list[a].el)) pts.push([list[a].x, list[a].y]);
    if (pts.length && S.asks < 3) return ask(pts);
    // ...then, for those on nothing that listens, what is on their way.
    pts = [];
    for (var c2 = 0; c2 < list.length && !best; c2++) {
      if (unseen(list[c2].el) || hinted(list[c2].el)) continue;
      var rr = rank(list[c2]);
      if (rr === 1) best = list[c2];
      else if (rr === 2) second = second || list[c2];
      else if (rr === 0 && pts.length < 120) toLook(list[c2], pts);
    }
    if (best) { S.hadClean = true; S.rested = 0; return out(best, null, 1); }
    if (pts.length && S.asks < 3) return ask(pts);
    if (second) { S.hadClean = true; S.rested = 0; return out(second, null, 1); }
    // Every point has a listener that could cancel (a wrapper round
    // everything, rows that all listen): the tick goes where it always did
    // (after a seen cancel: to the first point off what was blamed, whose
    // listener has cancelled nothing).
    if (strict) return out(usual, null, 3);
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
    // So both are waited for: patiently while wheel events do arrive, for
    // half a second and then no more on a page where none shows (deaf). One
    // that shows after all ends that: the page was slow, not deaf.
    var ready = function () {
      if (S.pending && !S.deaf && !(looked && S.offered)) {
        // (Once it has waited the full time in vain, for a tick the browser
        // merged into another, it waits only briefly for the rest of the scroll.)
        // (raced: a tick is sent though the one before it was not heard yet. What that one landed on, and whether it was
        // cancelled, is then known a tick late: the one thing the aim cannot do anything about. Counted, for the tests.)
        if (Date.now() - t0 > (S.heard ? (S.slow ? 150 : 900) : 500)) { if (S.heard) S.slow = true; else S.deaf = true; S.pending = false; S.raced = (S.raced || 0) + 1; if (S.deaf && S.fallback) S.fallback(); } else return false;
      }
      S.verdict();
      // A tick somebody tried to cancel, on an element the host had not looked at then (see S.verdict): now it has.
      if (S.maybe && ((S.seen && S.seen.has(S.maybe.node)) || (S.did && S.did.has(S.maybe.node)))) {
        var waited = S.maybe;
        S.maybe = null;
        if (!S.doubt && ((S.did && S.did.has(waited.node)) || (S.sig && S.sig.has(waited.node))) && !(S.vain && S.vain.has(waited.node))) S.doubt = waited;
      }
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
      S.late();
      var p = wheelPoint();
      // Nowhere to aim while the page has still to move for ticks already
      // sent (the reach is that much longer, and takes in what is to be kept
      // off): the page is given a moment to catch up, and it is asked again.
      if (!p && S.none && S.owed > 0 && tw < 400) {
        if (!tw) tw = 1;
        var since = Date.now();
        return setTimeout(function () { tw += Date.now() - since; give(resolve); }, 12);
      }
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
      if (p && p.x != null) { S.pending = true; S.given++; S.gavePos = pos(T); p.at = pos(T); S.lone = null; if (S.earAt) { try { S.earAt(p.x, p.y); } catch (e) { /* as it is */ } } }   // a tick is on its way to that point
      resolve(JSON.stringify(p));
    };
    return new Promise(give);
  }
  // For the script way: where its wheel event goes (an object, not JSON: it
  // is asked from inside the page), or null for "to the scroller itself, past
  // everything". After a seen cancel: a point off what was blamed. Before
  // one: the point it was given, unless what is there was remembered by an
  // earlier scroll (or looks like it) and this scroll began with somewhere
  // else to aim; then a point off all that, as on the wheel way.
  if (mode === 'aside') {
    pick = null;
    if (!S.cancels) {
      var there = lx != null && ly != null ? D.elementFromPoint(lx, ly) : null;
      if (!there) return null;
      if (!known(there)) return { x: lx, y: ly, el: there };
      // (A scroll that began with nowhere else to aim sends its event where it always did.)
      return wheelPoint() && pick ? { x: pick.x, y: pick.y, el: pick.el } : (S.elsewhere > 0 ? null : { x: lx, y: ly, el: there });
    }
    return wheelPoint() && pick ? { x: pick.x, y: pick.y, el: pick.el } : null;
  }
  if (S.verdict) { S.verdict(); S.judge(); }
  if (mode === 'start') return JSON.stringify(fingerStart());
  var touch = false;
  try { touch = navigator.maxTouchPoints > 0 && W.matchMedia('(pointer: coarse)').matches; } catch (e) { touch = false; }
  return JSON.stringify({ ok: true, touch: touch, snap: snaps(T, ax), target: label(T), pos: pos(T), max: ends(T).max, min: ends(T).min, point: wheelPoint(), start: fingerStart(), vw: vw, vh: vh });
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
  S.touched = Date.now();
  var T = S.el && (S.el === root || S.el.isConnected) ? S.el : root;
  function pos() { return T === root ? { x: W.scrollX, y: W.scrollY } : { x: T.scrollLeft, y: T.scrollTop }; }
  function state() {
    if (S.verdict) { S.verdict(); S.judge(); }
    if (S.late) S.late();
    // (Both ends of its range: where content starts at the far edge it runs from 0 down to -max, see `ends` in the aim.)
    var e2 = null;
    try { e2 = S.ends ? S.ends() : null; } catch (e) { e2 = null; }
    if (!e2) e2 = { min: { x: 0, y: 0 }, max: { x: Math.max(0, T.scrollWidth - T.clientWidth), y: Math.max(0, T.scrollHeight - T.clientHeight) } };
    var out = { pos: pos(), max: e2.max, min: e2.min,
      cancelled: S.cancelled || 0, took: S.took || '', rootCancelled: !!S.rootCancelled, held: !!S.held };
    if (done) {
      if (S.tidy) { try { S.tidy(); } catch (e) { /* as it is */ } }
      try { if (S.unwatch) S.unwatch(); else if (S.watch) W.removeEventListener('wheel', S.watch, true); } catch (e) { /* gone */ }
      try { delete W.__crundiScroll; } catch (e) { W.__crundiScroll = undefined; }
    }
    return JSON.stringify(out);
  }
  return new Promise(function (resolve) {
    var t0 = Date.now(), last = pos(), since = t0;
    (function look() {
      var p = pos(), now = Date.now();
      S.touched = now;
      if (p.x !== last.x || p.y !== last.y) { last = p; since = now; }
      // A doubt about who cancelled the last tick is settled before the answer.
      if (S.verdict) S.verdict();
      var sure = !S.judge || S.judge();
      if (S.late) S.late();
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
 * still: a map under the pointer), the events go to a point beside what
 * took the wheel (the rows round a map still hear them), and to the
 * scroller itself, past everything, when there is no such point or a
 * second cancel was seen. Each step's event goes to what is at the point
 * as a real tick would: into a web component as far as its shadow roots
 * are open, and, when nobody cancelled it, once more as an event of the old
 * 'mousewheel' type, which is the only one a listener of that kind hears. What an earlier scroll remembered is kept off in
 * the same way from the first step, also when it comes under the point only
 * in the middle of the scroll. When it was the scroller itself that
 * cancelled (S.held), the steps carry no wheel event at all.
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
    S.touched = Date.now();
    if (i >= steps.length) return 'ok';
    var st = steps[i++];
    // (Did the page move by itself since the step before? See S.late.)
    if (S.late) S.late();
    var at = null, px = x, py = y;
    if (!past && !S.cancels) {
      try { at = D.elementFromPoint(x, y); } catch (e) { at = null; }
      // What an earlier scroll remembered is not sent the event again (it
      // may have come under the point only now): a point beside it, or, with
      // none, the scroller itself (S.aim tells).
      if (at && S.aim && S.remembered && S.remembered.length) {   // (asked only then: it costs a look at the page)
        var off, asked = true;
        try { off = S.aim('aside', '', st.dx, st.dy, x, y); } catch (e) { asked = false; }
        if (asked) { at = off ? off.el : null; if (off) { px = off.x; py = off.y; } }
      }
    } else if (!past && S.cancels === 1 && S.aim) {
      // Once a cancel was seen in this scroll, the event goes to a point
      // beside what took it...
      var beside = null;
      try { beside = S.aim('aside', '', st.dx, st.dy, x, y); } catch (e) { beside = null; }
      if (beside) { at = beside.el; px = beside.x; py = beside.y; }
    }
    // ...and with none, to the scroller itself, past whatever is there.
    if (at && /^(IFRAME|FRAME|EMBED|OBJECT)$/.test(at.tagName)) at = null;
    S.gavePos = S.pos();
    var go = true;
    // What scrolls was seen to cancel the wheel itself, and not to move (its
    // own listener, or one on something round it): an event sent to it, or to
    // anything in it, would only be cancelled again. It is moved without one.
    if (!S.held) {
      try {
        var to = at || own;
        // (What is at the point may be a web component: a real tick goes to what is inside it, and so does this one,
        // as far as its shadow roots are open. Into a closed one no script can look: its host gets the event.)
        for (var hops = 0; at && hops < 8 && to.shadowRoot && to.shadowRoot.elementFromPoint; hops++) {
          var inner = null;
          try { inner = to.shadowRoot.elementFromPoint(px, py); } catch (e) { inner = null; }
          if (!inner || inner === to || !to.shadowRoot.contains(inner)) break;
          to = inner;
        }
        var init = { bubbles: true, cancelable: true, composed: true, view: W, clientX: px, clientY: py, deltaX: st.dx, deltaY: st.dy, deltaMode: 0 };
        var ev = new WheelEvent('wheel', init), way = S.watch && S.pathOf ? S.pathOf(to) : null;
        // (A wheel event made by script calls none of the watch's own listeners: it is handed over, see S.watch.)
        if (way) { try { S.watch(ev, way); } catch (e) { /* not watched */ } }
        go = to.dispatchEvent(ev);
        // A listener of the old kind ('mousewheel') is not called for that event: a real tick calls it on a node
        // that has no 'wheel' listener, an event made by script only calls listeners of its own type. So, when nobody
        // cancelled the first, the step is sent once more as an event of the old type (see S.watch, `also`): a page
        // that takes or follows the wheel through 'mousewheel' hears the script way's steps too.
        if (go) {
          var old = null;
          try { init.wheelDeltaX = Math.round(-st.dx * 1.2); init.wheelDeltaY = Math.round(-st.dy * 1.2); old = new WheelEvent('mousewheel', init); } catch (e) { old = null; }
          if (old) {
            if (way) { try { S.watch(old, way, true); } catch (e) { /* not watched */ } }
            go = to.dispatchEvent(old);
          }
        }
      } catch (e) { go = true; }
      if (S.sentOne) { try { S.sentOne(); } catch (e) { /* as it is */ } }
    }
    if (go) {
      var by = T === root ? W : T;
      try { by.scrollBy({ left: st.dx, top: st.dy, behavior: 'instant' }); } catch (e) { by.scrollBy(st.dx, st.dy); }
      // (What this step moved is ours, not the page's own doing.)
      if (S.lone) S.lone.pos = S.pos();
    }
    return frame(st.wait).then(sure).then(next);
  })();
}

/**
 * For the host's look: the elements at these points ([[x, y], ...]), each
 * with the dozen things it sits in (and the shadow root of one that has an
 * open one), each once, that it has not looked at in this scroll. With
 * them, once: what scrolls, what that sits in, the document and the window
 * (a listener there is on every point alike: it only says that no point is
 * without one), and the node whose listener tried to cancel a tick that
 * could not be cancelled, when the host has not looked at it yet.
 * The host lists each one's listeners (only the debugger can) and hands
 * what it found to pageScrollMark.
 */
function pageScrollStack(points) {
  var S = window.__crundiScroll, out = [];
  if (!S || !S.seen) return out;
  S.touched = Date.now();
  var root = document.scrollingElement || document.documentElement;
  var T = S.el && (S.el === root || S.el.isConnected) ? S.el : root;
  var had = new Set();
  // (The element whose listener tried to cancel a tick that could not be cancelled, whatever it is: also what scrolls, or
  // something round it. Whether that listener is passive decides what the try meant, see S.verdict.)
  if (S.maybe && S.maybe.node && typeof S.maybe.node === 'object' && !S.seen.has(S.maybe.node)) { had.add(S.maybe.node); out.push(S.maybe.node); }
  // (What scrolls, what it sits in and the page as a whole, once: a listener there is on every point.)
  var round = [window, document];
  for (var up = T, depth = 0; up && up.nodeType === 1 && depth < 64; up = up.parentElement, depth++) round.push(up);
  round.push(document.documentElement, document.body);
  round.forEach(function (n) { if (n && !S.seen.has(n) && !had.has(n)) { had.add(n); out.push(n); } });
  for (var i = 0; i < points.length && out.length < 400; i++) {
    for (var n = document.elementFromPoint(points[i][0], points[i][1]), k = 0; n && k < 12 && n.nodeType === 1 && n !== T && n !== document.body && n !== document.documentElement; n = n.parentElement, k++) {
      if (S.seen.has(n) || had.has(n)) continue;
      had.add(n);
      out.push(n);
      // (A component's own listeners may be on its shadow root: looked at with it.)
      if (n.shadowRoot && !S.seen.has(n.shadowRoot) && !had.has(n.shadowRoot)) { had.add(n.shadowRoot); out.push(n.shadowRoot); }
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

/** Takes off a page all that a scroll put on it and drops the scroll's state (nothing, on a page that has none). */
export const clearScript = () => `(function(){var S=window.__crundiScroll;if(!S)return 'none';try{if(S.unwatch)S.unwatch()}catch(e){}try{delete window.__crundiScroll}catch(e){window.__crundiScroll=undefined}return 'cleared'})()`;

/** The page the scroll was on is not there any more (it navigated). */
class Gone extends Error {}

function parse(v) {
  if (v && typeof v === 'object') return v;
  try { return JSON.parse(v); } catch { return null; }
}

/** The answer: the old `{ ok: true }`, and what happened. A pixel short of an end is that end. */
function answer({ asked, before, now, target, note }) {
  const moved = { x: Math.round(now.pos.x - before.x), y: Math.round(now.pos.y - before.y) };
  // (The low end is 0, but for sideways on something that runs right to left: there it is -max, and the high end 0.)
  const low = now.min || { x: 0, y: 0 };
  const out = {
    ok: true,
    moved,
    position: { x: Math.round(now.pos.x), y: Math.round(now.pos.y) },
    atTop: now.pos.y <= low.y + 1,
    atBottom: now.pos.y >= now.max.y - 1,
  };
  if (asked.x || now.max.x - low.x > 0) { out.atLeft = now.pos.x <= low.x + 1; out.atRight = now.pos.x >= now.max.x - 1; }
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
  let seen = { cancelled: 0, took: '', rootCancelled: false, held: false };
  // The last place the scroller was known to be: all that can be said of a
  // page that then navigated away.
  let lastSeen = { pos: before, max: probe.max, min: probe.min };
  // cleared: what the scroll put on the page (its watch, see pageScrollAim) is off it again.
  let cleared = false;
  const settle = async (done = false, quiet = SETTLE_QUIET_MS, cap = SETTLE_MAX_MS) => {
    const r = (await evalPage(settleScript(done, quiet, cap), cap)) || { pos: lastSeen.pos, max: lastSeen.max, min: lastSeen.min };
    // (The last settle took off the page all that the scroll had put on it; a page that is gone has nothing of it.)
    if (done || r.gone) cleared = true;
    if (r.gone) throw new Gone();
    rested = quiet >= SETTLE_QUIET_MS;
    if (r.cancelled != null) seen = { cancelled: r.cancelled, took: r.took || '', rootCancelled: !!r.rootCancelled, held: !!r.held };
    lastSeen = r;
    return r;
  };
  // `note` may be a function: what took the wheel is read after the last
  // look at the page, since a page that moves late takes the blame back.
  const finish = async (input, note) => {
    let now;
    try { now = await settle(true, rested ? 0 : SETTLE_QUIET_MS); } catch (e) { if (e instanceof Gone) throw e; now = { pos: lastSeen.pos, max: lastSeen.max, min: lastSeen.min }; }
    return { ...answer({ asked, before, now, target: probe.target, note: typeof note === 'function' ? note() : note }), input };
  };
  // A browserWheel's answer: how far the page said it was at the last aim,
  // and whether it had gone by then.
  const wheelDone = (r) => {
    if (r && r.at && typeof r.at === 'object' && Number.isFinite(r.at.x) && Number.isFinite(r.at.y)) lastSeen = { pos: { x: r.at.x, y: r.at.y }, max: lastSeen.max, min: lastSeen.min };
    if (r && r.gone) throw new Gone();
    if (!r || !r.ok) throw new Error((r && r.error) || 'wheel failed');
  };
  // What is still to go from where the scroller is now, and no further than
  // it can go: input past its end would scroll whatever is behind it.
  const along = (now, ax) => {
    const left = asked[ax] - (now.pos[ax] - before[ax]);
    const room = left > 0 ? now.max[ax] - now.pos[ax] : (now.min ? now.min[ax] : 0) - now.pos[ax];
    const go = left > 0 ? Math.min(left, room) : Math.max(left, room);
    return Math.abs(go) >= 1 ? Math.round(go) : 0;
  };
  const toGo = (now) => ({ x: along(now, 'x'), y: along(now, 'y') });
  const still = (a, b) => a.pos.x === b.pos.x && a.pos.y === b.pos.y;
  let now = { pos: before, max: probe.max, min: probe.min };
  let input = 'script';
  let scripted = false;   // some of it went in steps by script
  let stuck = false;      // the last steps by script were cancelled and moved nothing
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
      try { now = await settle(); } catch (e2) { if (e2 instanceof Gone) throw e2; now = { pos: lastSeen.pos, max: lastSeen.max, min: lastSeen.min }; }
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
      try { now = await settle(); } catch (e2) { if (e2 instanceof Gone) throw e2; now = { pos: lastSeen.pos, max: lastSeen.max, min: lastSeen.min }; }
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
        if (!still(now, was)) {
          // Part of it moved, and some steps were cancelled by a page that
          // moves for the wheel itself (nobody is blamed): what it took in
          // may still be on its way (a smooth scroll that starts late). It
          // is waited for, or the next round would send that part again.
          if (seen.cancelled > cancelledBefore && !seen.took && !seen.held) now = await lateMove(now);
          stuck = false;
          continue;
        }
        stuck = seen.cancelled > cancelledBefore;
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
  } else if (stuck && (go.x || go.y)) {
    // Part of the way, and then every step was cancelled and nothing moved any more (the page began to take the
    // wheel on the way): the rest is moved as the start would have been, and the answer says so. Never short in silence.
    const r = await jump(go.x, go.y).catch(() => ({ ok: false }));
    if (r.ok) {
      rested = false;
      note = `${(!seen.rootCancelled && seen.took) || 'The page'} takes the wheel here and does not scroll for it, so the rest of the way (${Math.abs(go.y) || Math.abs(go.x)} px) was moved by script, in one jump.`;
    }
  }
  // A cancel was seen in this scroll: the caller is told what took the
  // wheel, since a dialog may be open over what it has just scrolled, and a
  // map has had a tick. How the scroll went on is said with it: by script
  // past it, or by wheel beside it.
  return finish(input, () => {
    const what = probe.target === 'page' ? 'the page' : probe.target;
    // What scrolls cancelled the wheel itself (its own listener, or one on something round it): no element in it is
    // to blame, and it is not named as one. Said when the scroll then went by script.
    if (!note && !seen.took && seen.held && scripted) return `What scrolls here cancelled the wheel itself (a listener on it, or on what it sits in), so ${what} was scrolled by script, in steps.`;
    if (note || !seen.took) return note;
    // (After a finger's swipes only the last few pixels go by script, with a
    // wheel event of their own: that is what was cancelled then.)
    if (scripted) {
      return input === 'touch'
        ? `${seen.took} cancelled the wheel event sent with the last few pixels, so ${what} was moved those by script, past it.`
        : `${seen.took} takes the wheel here (a map, an editor, or a dialog open over the page), so ${what} was scrolled past it by script, in steps.`;
    }
    return real === 'wheel' ? `${seen.took} takes the wheel here (a map, an editor, or a dialog open over the page), so the rest of the scroll went by wheel beside it.` : '';
  });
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
  } finally {
    // The scroll ended some other way than by its last settle (an error, a call that ran into its time limit):
    // the page is asked once more to take the scroll's watch off. (When it cannot be asked either, it does so by
    // itself, see S.idle in pageScrollAim.)
    if (!cleared) { try { await send('browserEval', { key, code: clearScript() }, 5000); } catch { /* the page's own clock does it */ } }
  }
}
