/**
 * crundi-toast.js — the one short message that comes and goes (docs/design-system.md, "Toast"). window.CrundiToast.
 *
 * The same on the main page and the compact chat page. Its look is ds-toast in src/design-system/ds.css.
 *
 *   CrundiToast.show(text, kind)   kind: 'error', 'success' or nothing. A newer one takes its place.
 *
 * It stands where it covers no control: as low as it can, in the middle, then at the right, then at the left. The
 * place is looked for when it is shown, and again once what it tells of is drawn, the person has pressed something,
 * or the screen under it changed (another screen came, the window was resized; F212): it moves only when it then
 * covers a control. It takes no click, and once it has gone nothing is left running (its watch of the page included).
 */
(function () {
  'use strict';
  if (window.CrundiToast) return;

  var el = null, timer = 0, again = 0, watch = null, EDGE = 16, STEP = 12, AIR = 6;
  var HARD = 'button, a[href], input, select, textarea, summary, [role=button], [role=tab], [role=menuitem], [role=switch], [role=radio], [role=checkbox]';
  var SOFT = '[role=option], [role=treeitem], [contenteditable=true], iframe, video, canvas';

  /** What must not be covered: [left, top, right, bottom, weight], of what is in sight and on top. */
  function controls(w, h) {
    var out = [];
    document.querySelectorAll(HARD + ', ' + SOFT).forEach(function (n) {
      if (el.contains(n)) return;
      var r = n.getBoundingClientRect(), l = Math.max(0, r.left), t = Math.max(0, r.top), g = Math.min(w, r.right), b = Math.min(h, r.bottom);
      if (g - l < 2 || b - t < 2) return;
      var top = document.elementFromPoint((l + g) / 2, (t + b) / 2);
      if (!top || !(n.contains(top) || top.contains(n) && top !== document.body && top !== document.documentElement)) return;   // under a dialog, a sheet, a window
      // A row or a field of text as large as a pane is better covered than a button.
      out.push([l - AIR, t - AIR, g + AIR, b + AIR, n.matches(HARD) && b - t < 200 ? 20 : 1]);
    });
    return out;
  }
  /** Where a box of bw by bh covers the least, from the bottom up. Pure: the test asks it too. */
  function place(w, h, bw, bh, list) {
    var xs = [Math.round((w - bw) / 2), w - bw - EDGE, EDGE], best = null;
    for (var y = h - bh - EDGE; y >= EDGE; y -= STEP) {
      for (var i = 0; i < xs.length; i++) {
        var x = Math.max(8, xs[i]), sum = 0;
        for (var k = 0; k < list.length; k++) { var c = list[k]; if (c[0] < x + bw && c[2] > x && c[1] < y + bh && c[3] > y) sum += c[4]; }
        if (!sum) return { x: x, y: y };
        if (!best || sum < best.sum) best = { x: x, y: y, sum: sum };
      }
    }
    return best || { x: Math.max(8, xs[0]), y: EDGE };
  }
  function settle(stay) {
    var w = window.innerWidth, h = window.innerHeight, bw = el.offsetWidth, bh = el.offsetHeight, list = controls(w, h);
    if (stay) {
      var x = parseFloat(el.style.left), y = parseFloat(el.style.top);
      if (x + bw <= w && y + bh <= h && !list.some(function (c) { return c[0] < x + bw && c[2] > x && c[1] < y + bh && c[3] > y; })) return;
    }
    var p = place(w, h, bw, bh, list);
    el.style.left = p.x + 'px';
    el.style.top = p.y + 'px';
  }
  function look() { window.clearTimeout(again); again = window.setTimeout(function () { again = 0; settle(true); }, 350); }
  // The page changed under it: looked at once the change is in (a look already waiting takes it), never in a loop.
  // Twice: a sheet or a dialog that opened then is still on its way in at the first look.
  function soon() {
    if (again) return;
    again = window.setTimeout(function () { settle(true); again = window.setTimeout(function () { again = 0; settle(true); }, 300); }, 120);
  }
  function changed(list) {
    for (var i = 0; i < list.length; i++) if (!el.contains(list[i].target)) { soon(); return; }
  }
  function gone() {
    timer = 0;
    window.clearTimeout(again); again = 0;
    document.removeEventListener('click', look, true);
    window.removeEventListener('hashchange', look);
    window.removeEventListener('resize', soon);
    if (watch) { watch.disconnect(); watch = null; }
    el.classList.remove('is-open');
  }
  function show(text, kind) {
    if (!el) {
      el = document.createElement('div');
      el.id = 'toast';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    var bad = kind === 'error', good = kind === 'success', D = window.CrundiDS;
    el.className = 'ds ds-toast' + (bad ? ' ds-toast--bad' : good ? ' ds-toast--ok' : '');
    el.textContent = '';
    if ((bad || good) && D && D.ic) { var t = document.createElement('span'); t.innerHTML = D.ic(bad ? 'alert-circle' : 'check'); if (t.firstChild) el.appendChild(t.firstChild); }
    var s = document.createElement('span');
    s.className = 'ds-toast__t';
    s.textContent = String(text === undefined || text === null ? '' : text);
    el.appendChild(s);
    el.style.left = el.style.top = '0px';           // its own width, not what is left of the screen beside its last place
    settle(false);
    el.classList.add('is-open');
    window.clearTimeout(timer);
    timer = window.setTimeout(gone, 3500);
    document.addEventListener('click', look, true);
    window.addEventListener('hashchange', look);
    window.addEventListener('resize', soon);
    if (!watch && typeof MutationObserver === 'function') { watch = new MutationObserver(changed); watch.observe(document.body, { childList: true, subtree: true }); }
    look();
  }

  window.CrundiToast = { show: show, place: place };
})();
