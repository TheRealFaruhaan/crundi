/* What's new: a full-window stepper shown once after an install or an update.
 *
 * The steps come from the server (GET /api/whatsnew, see src/whatsnew.js): the
 * text, and for each a small animation written as markup and styles for a
 * 640 x 400 stage. This file is only the frame around them: one step at a
 * time, Back and Next, dots, Skip, and a recap at the end.
 *
 * Wide window: words on the left, the animation on the right.
 * Narrow window or a phone: the animation on top, the words under it, and the
 * buttons at the bottom within reach of a thumb. Swiping moves between steps.
 * Its look is src/design-system/whatsnew.css; the steps keep the colours they were made in (data.palette).
 */
(function () {
  'use strict';
  var STAGE_W = 640, STAGE_H = 400;

  function ic(name) { return window.CrundiDS ? window.CrundiDS.ic(name) : ''; }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function txt(tag, cls, t) { var e = document.createElement(tag); if (cls) e.className = cls; e.textContent = t == null ? '' : String(t); return e; }

  var current = null;

  /**
   * @param {{version:string, steps:object[]}} data  as /api/whatsnew returns it
   * @param {{onClose?:function(string)}} opts       onClose('done' | 'skip')
   */
  function open(data, opts) {
    opts = opts || {};
    var steps = (data && data.steps) || [];
    if (!steps.length) return null;
    if (current) current.close('replaced');
    var N = steps.length + 1;          // the steps, then the recap
    var at = 0;

    var root = el('div', 'ds wn-root'); root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', "What's new");
    var top = el('div', 'wn-top');
    // The mark is the page's own top bar's and the drawn name its sign-in page's, so
    // there is one drawing of each, not a second copy to keep in step. The mark is still here.
    // Ids are renamed: two gradients with one id on a page fight each other.
    var brand = el('div', 'wn-brand');
    var mk = document.querySelector('.topbar .cb-headmark'), nm = document.querySelector('.cb-word');
    if (mk && nm) {
      brand.appendChild(el('span', 'wn-logo', mk.outerHTML.split('"tb').join('"wn').split('#tb').join('#wn')));
      brand.appendChild(el('span', 'wn-name', nm.outerHTML));
    } else brand.appendChild(document.createTextNode('Crundi'));
    var skip = el('button', 'ds-btn ds-btn--ghost ds-btn--sm wn-skip'); skip.type = 'button'; skip.appendChild(document.createTextNode('Skip'));
    top.appendChild(brand); top.appendChild(txt('span', 'ds-tag', data.version || '')); top.appendChild(el('span', 'wn-sp')); top.appendChild(skip);
    var copy = el('div', 'wn-copy'), art = el('div', 'wn-art');
    var frame = el('div', 'wn-frame'); art.appendChild(frame);
    var foot = el('div', 'wn-foot');
    var back = el('button', 'ds-btn'); back.type = 'button'; back.innerHTML = ic('chevron-left'); back.appendChild(document.createTextNode('Back'));
    var dots = el('div', 'wn-dots'), count = el('span', 'wn-count');
    var next = el('button', 'ds-btn ds-btn--primary'); next.type = 'button';
    // A long tour on a phone shows the count ("6 / 42") in place of its dots: 42 of them wrap and are too small to tap.
    if (N > 12) foot.classList.add('wn-many');
    foot.appendChild(dots); foot.appendChild(count); foot.appendChild(el('span', 'wn-sp'));
    foot.appendChild(txt('span', 'wn-hint', 'Arrow keys, or swipe')); foot.appendChild(back); foot.appendChild(next);
    root.appendChild(top); root.appendChild(copy); root.appendChild(art); root.appendChild(foot);

    function fit() {
      var box = frame.querySelector('.wn-stagebox'), stage = frame.querySelector('.wn-stage');
      if (!box || !stage) return;
      var s = Math.min(box.clientWidth / STAGE_W, box.clientHeight / STAGE_H) || 1;
      stage.style.transform = 'translate(' + Math.max(0, (box.clientWidth - STAGE_W * s) / 2) + 'px,' + Math.max(0, (box.clientHeight - STAGE_H * s) / 2) + 'px) scale(' + s + ')';
    }

    function draw() {
      var last = at === N - 1, s = steps[at];
      dots.innerHTML = '';
      for (var i = 0; i < N; i++) (function (i) { var d = el('button', 'wn-dot' + (i === at ? ' on' : i < at ? ' done' : '')); d.type = 'button'; d.tabIndex = -1; d.setAttribute('aria-label', (i + 1) + ' of ' + N); d.addEventListener('click', function () { go(i); }); dots.appendChild(d); })(i);
      count.textContent = (at + 1) + ' / ' + N;
      back.hidden = at === 0;
      next.innerHTML = '';
      if (last) { next.innerHTML = ic('check'); next.appendChild(document.createTextNode('Done')); }
      else { next.appendChild(document.createTextNode('Next')); next.insertAdjacentHTML('beforeend', ic('chevron-right')); }
      skip.style.visibility = last ? 'hidden' : '';

      var inner = el('div');
      frame.innerHTML = '';
      var bar = el('div', 'wn-fbar');
      if (last) {
        var eb = el('div', 'wn-eyebrow'); eb.appendChild(document.createTextNode('That is everything'));
        inner.appendChild(eb);
        inner.appendChild(txt('h2', 'wn-title', 'You are up to date'));
        // Where its row is, as the host lays it out: Settings, or on a phone More, then Settings (F54).
        inner.appendChild(txt('p', 'wn-body', "This shows once after each update. You can open it again any time from " + (opts.where || 'Settings') + ", under What's new."));
        bar.appendChild(document.createTextNode('In this update')); frame.appendChild(bar);
        var list = el('div', 'wn-recap');
        steps.forEach(function (st, i) {
          var b = el('button', 'wn-li', ic('check')); b.type = 'button';
          var d = el('span', 'wn-li__w'); d.appendChild(txt('b', '', st.title)); d.appendChild(txt('span', '', st.tag || '')); b.appendChild(d);
          b.addEventListener('click', function () { go(i); });
          list.appendChild(b);
        });
        frame.appendChild(list);
      } else {
        var e2 = el('div', 'wn-eyebrow'); e2.appendChild(document.createTextNode(s.tag || 'New'));
        if (s.version) e2.appendChild(txt('i', '', 'new in ' + s.version));
        inner.appendChild(e2);
        inner.appendChild(txt('h2', 'wn-title', s.title));
        inner.appendChild(txt('p', 'wn-body', s.body));
        if (s.keys && s.keys.length) {
          var ks = el('div', 'wn-keys');
          s.keys.forEach(function (k) {
            var row = el('div', 'wn-krow'), kk = el('span', 'wn-k');
            (k.keys || []).forEach(function (x) { kk.appendChild(txt('kbd', 'ds-kbd', x)); });
            row.appendChild(kk); row.appendChild(txt('span', '', k.text)); ks.appendChild(row);
          });
          inner.appendChild(ks);
        }
        bar.appendChild(document.createTextNode(s.artTitle || s.tag || 'New')); frame.appendChild(bar);
        var box = el('div', 'wn-stagebox'), stage = el('div', 'wn-stage'), pal = data.palette || {};
        Object.keys(pal).forEach(function (k) { stage.style.setProperty('--' + k, pal[k]); });
        // The animation is our own file, shipped with this version: markup and
        // styles only (the tests refuse a script in one).
        stage.innerHTML = s.art || '';
        box.appendChild(stage); frame.appendChild(box);
      }
      copy.innerHTML = ''; copy.appendChild(inner); copy.scrollTop = 0;
      fit(); requestAnimationFrame(fit);
    }
    function go(i) { at = Math.max(0, Math.min(N - 1, i)); draw(); }
    function close(how) {
      if (!root.isConnected) return;
      document.removeEventListener('keydown', onKey, true);
      // The page under it is the page again: only what this made inert, so what was inert before stays so.
      walled.forEach(function (n) { n.inert = false; }); walled = [];
      document.documentElement.style.overscrollBehaviorX = overscrollWas;
      window.removeEventListener('resize', fit);
      if (current && current.root === root) current = null;
      root.classList.remove('in');
      setTimeout(function () { root.remove(); }, 240);
      if (opts.onClose && how !== 'replaced') { try { opts.onClose(how || 'skip'); } catch (e) { /* the caller's business */ } }
    }
    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close('skip'); }
      else if (e.key === 'ArrowRight' || e.key === 'Enter' || e.key === 'PageDown') { e.preventDefault(); e.stopPropagation(); if (at === N - 1) close('done'); else go(at + 1); }
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); e.stopPropagation(); go(at - 1); }
      else if (e.key === 'Tab') return;
      else e.stopPropagation();          // the app underneath gets no keys while this is up
    }
    back.addEventListener('click', function () { go(at - 1); });
    next.addEventListener('click', function () { if (at === N - 1) close('done'); else go(at + 1); });
    skip.addEventListener('click', function () { close('skip'); });
    // Swipe left for the next step, right for the one before.
    var sx = 0, sy = 0, st0 = 0;
    root.addEventListener('touchstart', function (e) { if (e.touches.length !== 1) { st0 = 0; return; } sx = e.touches[0].clientX; sy = e.touches[0].clientY; st0 = Date.now(); }, { passive: true });
    root.addEventListener('touchend', function (e) {
      if (!st0) return;
      var t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy;
      if (Date.now() - st0 < 700 && Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.6) { if (dx < 0) { if (at < N - 1) go(at + 1); } else go(at - 1); }
      st0 = 0;
    }, { passive: true });
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', fit);

    document.body.appendChild(root);
    // A modal in fact, not only in name: Tab and a screen reader stay in the tour while it is up.
    var walled = [];
    Array.prototype.forEach.call(document.body.children, function (n) { if (n !== root && !n.inert && n.tagName !== 'SCRIPT') { n.inert = true; walled.push(n); } });
    // A sideways swipe steps through the tour: without this the browser takes it as Back too, and leaves Crundi.
    // (On the page, not the root: the root is not what scrolls. Set here, as the tabs' stylesheets style only their own.)
    var overscrollWas = document.documentElement.style.overscrollBehaviorX;
    document.documentElement.style.overscrollBehaviorX = 'none';
    draw();
    // Focus goes to Next where there is a keyboard; on a touch screen a ring left on it for the whole tour is noise.
    var keyboard = !(window.matchMedia && window.matchMedia('(hover: none)').matches);
    requestAnimationFrame(function () { root.classList.add('in'); fit(); if (keyboard) next.focus({ preventScroll: true }); });
    current = { root: root, close: close, go: go };
    return current;
  }

  window.CrundiWhatsNew = {
    open: open,
    isOpen: function () { return !!(current && current.root.isConnected); },
    close: function () { if (current) current.close('skip'); }
  };
})();
