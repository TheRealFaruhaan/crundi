// The design system's shared components: the little behaviour they need
// (docs/design-system.md; the styles are src/design-system/ds.css).
//
// Menus, bottom sheets and the arrow keys of segmented controls and tabs.
// It keeps no state of the app's: a screen owns what is selected, this only
// opens, closes, places and moves focus. No dependencies, no network, and no
// outside text is ever written as HTML.
//
//   CrundiDS.openMenu(trigger, menu, { align: 'start' | 'end' })   CrundiDS.closeMenu()
//   CrundiDS.openSheet(sheet)                                      CrundiDS.closeSheet()
//   CrundiDS.roving(group)        Left, Right, Home, End among a ds-seg's or ds-tabs' items
//
// Declarative, for simple screens and the style page:
//   data-ds-menu="<id>"   on a trigger: a click opens or closes that menu
//   data-ds-sheet="<id>"  on a trigger: a click opens that sheet
//   data-ds-roving        on a ds-seg or ds-tabs: the arrow keys move focus
//   data-ds-demo          on a ds-seg, ds-tabs or ds-menu, on a ds-switch, or on a sheet row or menu item that
//                         is a switch: a click also flips what is selected or switched (the style page's
//                         examples; real screens do that themselves)
//
// Who cleans up: a menu or sheet opened here is moved to <body> and stays there, hidden, after it
// closes. The screen that owns it removes it (el.remove()) when it rebuilds its markup; nothing
// here does. One removed while still open is let go by the script: the page scrolls again, the
// scrim the script made goes with its sheet, and the keys are free. The element itself is left
// closed (hidden, without is-open), so put back into the page it shows nothing until it is opened
// again, as any closed menu or sheet.
//
// A sheet drags to close, as Android's does: from its handle or title, or from its rows when they
// are at their top. Let go 80 px down, or thrown down, it carries on down and off in 120 ms and
// closes; thrown back up, or let go sooner, it returns in 120 ms. Under reduced motion both are
// at once. The one listener that can hold up a touch scroll (touchmove, not passive) is on the
// page only while a sheet is open.
(function () {
  'use strict';
  if (window.CrundiDS) return;

  var MARGIN = 8;          // a floating layer stays this far inside the viewport
  var GAP = 4;             // between a trigger and its menu
  var CLOSE_AT = 80;       // a sheet let go this far down closes (Android: SheetDismissDrag)
  var FLING = 0.5;         // px per ms: thrown down faster than this it closes, thrown up it stays (Android: SheetFling)
  var RETURN_MS = 120;     // a sheet let go sooner returns in this (--t-fast)
  var layers = [];         // open layers, the top one last: { kind, el, trigger, scrim, made, back, held, leaving, timer }
  var watch = null;        // sees a layer leave <body> while it is open

  function top() { prune(); return layers.length ? layers[layers.length - 1] : null; }
  function find(kind) { prune(); for (var i = layers.length - 1; i >= 0; i--) if (layers[i].kind === kind) return layers[i]; return null; }
  function drop(layer) { var i = layers.indexOf(layer); if (i >= 0) layers.splice(i, 1); watching(); }
  function inPage(el) { return !!el && document.documentElement.contains(el); }

  // A sheet has one timer at most: the one that tidies up after a short drag's return, or the one that
  // hides it after its slide off. Whatever ends the sheet's stay, or starts the other motion, stops it first,
  // so a timer from an earlier motion never undoes a later one.
  function stopTimer(layer) {
    if (layer.timer) { window.clearTimeout(layer.timer); layer.timer = 0; }
  }

  // What a sheet took from the page while it was open goes back: the root's scroll and padding, and its scrim.
  // What a drag or a slide left on the sheet itself goes too, so the same element opens in its place next time,
  // also when it was taken out of the page in the middle of either.
  function release(layer) {
    if (layer.kind !== 'sheet') return;
    stopTimer(layer);
    layer.el.style.transform = '';
    layer.el.style.transition = '';
    var rootEl = document.documentElement;
    rootEl.style.overflowX = layer.held.ox || '';
    rootEl.style.overflowY = layer.held.oy || '';
    rootEl.style.paddingRight = layer.held.pad || '';
    layer.scrim.classList.remove('is-open');
    layer.scrim.hidden = true;
    layer.scrim.style.transition = '';
    layer.scrim.style.opacity = '';
    if (drag && drag.layer === layer) drag = null;
    // No sheet left open: the page's touch scrolling waits for nothing of ours again.
    if (!layers.some(function (l) { return l.kind === 'sheet'; })) listenMoves(false);
  }

  // A screen may rebuild its markup while a layer is open. A layer whose element has left the page is
  // let go before the list is used: a sheet gives the page back, and the scrim made for it leaves too.
  // The element is left as a close leaves it, hidden and without is-open: put back into the page it is
  // then a closed menu or sheet, not one that is drawn open with nothing behind it that can close it.
  function prune() {
    for (var i = layers.length - 1; i >= 0; i--) {
      var layer = layers[i];
      if (inPage(layer.el)) continue;
      layers.splice(i, 1);
      layer.el.classList.remove('is-open');
      layer.el.hidden = true;
      release(layer);
      if (layer.made && layer.scrim.parentNode) layer.scrim.parentNode.removeChild(layer.scrim);
      if (layer.trigger && inPage(layer.trigger)) layer.trigger.setAttribute('aria-expanded', 'false');
    }
    watching();
  }

  // Open layers are children of <body>, so one leaving shows as a change to body's own children.
  // Watched only while something is open.
  function watching() {
    if (!window.MutationObserver) return;
    if (layers.length && !watch) {
      watch = new MutationObserver(prune);
      watch.observe(document.body, { childList: true });
    } else if (!layers.length && watch) {
      watch.disconnect();
      watch = null;
    }
  }
  function list(root, sel) { return Array.prototype.slice.call(root.querySelectorAll(sel)); }
  function unavailable(el) { return el.getAttribute('aria-disabled') === 'true' || el.classList.contains('is-unavailable'); }

  // A floating layer lives on <body>, outside the surface that opened it, so it carries the scope itself.
  function toBody(el) {
    if (el.parentNode !== document.body) document.body.appendChild(el);
    el.classList.add('ds');
  }

  // Give focus back to where it was, unless the person has already put it somewhere else.
  function giveBack(layer) {
    var a = document.activeElement;
    var loose = !a || a === document.body || layer.el.contains(a);
    if (loose && layer.back && document.contains(layer.back) && layer.back.focus) layer.back.focus();
  }

  // ─── Menus ───

  function menuItems(menu) { return list(menu, '.ds-mi'); }

  function place(trigger, menu, align) {
    menu.style.left = '0px';
    menu.style.top = '0px';
    var r = trigger.getBoundingClientRect();
    var w = menu.offsetWidth, h = menu.offsetHeight;
    var vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
    var left = align === 'end' ? r.right - w : r.left;
    left = Math.max(MARGIN, Math.min(left, vw - w - MARGIN));
    var below = r.bottom + GAP, above = r.top - GAP - h;
    // Under the trigger; above it when there is no room under and there is room above.
    var topPx = below + h + MARGIN <= vh || above < MARGIN ? below : above;
    topPx = Math.max(MARGIN, Math.min(topPx, Math.max(MARGIN, vh - h - MARGIN)));
    menu.style.left = Math.round(left) + 'px';
    menu.style.top = Math.round(topPx) + 'px';
  }

  function openMenu(trigger, menu, opts) {
    if (!trigger || !menu) return;
    closeMenu(false);                       // one menu at a time
    toBody(menu);
    menu.hidden = false;
    place(trigger, menu, opts && opts.align);
    menu.classList.add('is-open');
    trigger.setAttribute('aria-expanded', 'true');
    layers.push({ kind: 'menu', el: menu, trigger: trigger, back: trigger });
    watching();
    var items = menuItems(menu);
    var first = items.filter(function (it) { return !unavailable(it); })[0] || items[0];
    if (first) first.focus();
  }

  function closeMenu(back) {
    var layer = find('menu');
    if (!layer) return;
    drop(layer);
    layer.el.classList.remove('is-open');
    layer.el.hidden = true;
    if (layer.trigger) layer.trigger.setAttribute('aria-expanded', 'false');
    if (back !== false) giveBack(layer);
  }

  // ─── Bottom sheets ───

  function sheetScrim(sheet) {
    var s = sheet.previousElementSibling;
    if (s && s.classList.contains('ds-scrim')) return s;
    s = document.createElement('div');
    s.className = 'ds ds-scrim';
    s.setAttribute('data-ds-made', '');       // made here, so it leaves with a sheet that is removed while open
    s.hidden = true;
    return s;
  }

  function focusable(root) {
    return list(root, 'button, [href], input, select, textarea, [tabindex]').filter(function (el) {
      return !el.disabled && el.getAttribute('tabindex') !== '-1' && el.offsetParent !== null;
    });
  }

  function openSheet(sheet) {
    if (!sheet) return;
    // Where focus goes when the sheet closes: where it is now. Opened from a menu's item, or from
    // another sheet's row, that place is hidden by then, so it is the menu's trigger, or where the
    // earlier sheet would have gone back to.
    var back = document.activeElement;
    var menu = find('menu');
    if (menu && back && menu.el.contains(back)) { back = menu.trigger; closeMenu(false); }
    var before = find('sheet');
    if (before && back && before.el.contains(back)) back = before.back;
    closeSheet(false);
    // Nothing of an earlier drag or slide is on it when it opens.
    sheet.style.transform = '';
    sheet.style.transition = '';
    var scrim = sheetScrim(sheet);
    toBody(sheet);
    // Directly before its sheet, always: that is where it is looked for the next time.
    document.body.insertBefore(scrim, sheet);
    scrim.classList.add('ds');
    scrim.hidden = false;
    sheet.hidden = false;
    scrim.classList.add('is-open');
    sheet.classList.add('is-open');
    // The page behind does not scroll while a sheet is open; what it had is put back when it closes.
    // Where the page's scrollbar takes room (a desktop), that room is kept as padding, so nothing behind
    // the sheet moves sideways, while the scrim and the sheet still reach the window's edge.
    var rootEl = document.documentElement;
    // Both longhands are held, not the shorthand: a page that set only one of them inline gets exactly that back.
    var held = { ox: rootEl.style.overflowX, oy: rootEl.style.overflowY, pad: rootEl.style.paddingRight };
    var bar = window.innerWidth - rootEl.clientWidth;
    if (bar > 0) rootEl.style.paddingRight = ((parseFloat(window.getComputedStyle(rootEl).paddingRight) || 0) + bar) + 'px';
    rootEl.style.overflow = 'hidden';
    layers.push({ kind: 'sheet', el: sheet, scrim: scrim, made: scrim.hasAttribute('data-ds-made'), back: back, held: held });
    watching();
    listenMoves(true);
    var first = focusable(sheet)[0];
    if (first) first.focus();
  }

  function closeSheet(back) {
    var layer = find('sheet');
    if (!layer) return;
    // A menu opened from the sheet goes with it.
    if (find('menu') && layers.indexOf(find('menu')) > layers.indexOf(layer)) closeMenu(false);
    drop(layer);
    layer.el.classList.remove('is-open');
    layer.el.hidden = true;
    release(layer);                       // also stops its timer and clears what a drag or a slide left on it
    if (back !== false) giveBack(layer);
  }

  // ─── A sheet drags to close ───
  //
  // One drag at a time: { layer, id, zone, x, y, on, dy, pts }. `zone` is 'grab' for
  // the handle and the title, which always move the sheet, or 'rows' for the rest, which move it only
  // from the top of their scroll and only downwards (anything else is the rows' own scrolling).
  var drag = null;

  function still(el) {
    return !!(el.closest('.ds-still') || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches));
  }

  function dragStart(target, x, y, id) {
    var layer = top();
    if (!layer || layer.kind !== 'sheet' || layer.leaving || !target || !target.closest || !layer.el.contains(target)) return null;
    var grab = target.closest('.ds-sheet__grab, .ds-sheet__title');
    drag = { layer: layer, id: id, zone: grab ? 'grab' : 'rows', x: x, y: y, on: false, dy: 0, pts: [{ y: y, t: Date.now() }] };
    return drag;
  }

  // True when the move belongs to the sheet (the caller then keeps the browser from scrolling with it).
  function dragMove(x, y) {
    if (!drag) return false;
    var dy = y - drag.y;
    if (!drag.on) {
      if (Math.abs(dy) < 6) return drag.zone === 'grab';
      if (drag.zone === 'rows' && (dy < 0 || drag.layer.el.scrollTop > 0 || Math.abs(x - drag.x) > Math.abs(dy))) { drag = null; return false; }
      drag.on = true;
      drag.layer.el.style.transition = 'none';
    }
    // Where the finger was over the last 100 ms: its speed when it lifts is taken across those.
    var now = Date.now();
    drag.pts.push({ y: y, t: now });
    while (drag.pts.length > 2 && now - drag.pts[0].t > 100) drag.pts.shift();
    drag.dy = Math.max(0, dy);
    drag.layer.el.style.transform = 'translateY(' + Math.round(drag.dy) + 'px)';
    return true;
  }

  function dragEnd(cancelled) {
    var d = drag;
    drag = null;
    if (!d || !d.on) return;
    var el = d.layer.el;
    // Speed in px per ms, down positive. A finger that stopped before it lifted has none left.
    var first = d.pts[0], last = d.pts[d.pts.length - 1];
    var speed = Date.now() - last.t > 100 || last.t <= first.t ? 0 : (last.y - first.y) / (last.t - first.t);
    if (!cancelled && speed >= -FLING && (d.dy > CLOSE_AT || speed > FLING)) { slideOff(d.layer); return; }
    if (still(el) || !d.dy) { el.style.transition = ''; el.style.transform = ''; return; }
    el.style.transition = 'transform ' + RETURN_MS + 'ms var(--ease, cubic-bezier(.2, .7, .2, 1))';
    el.style.transform = 'translateY(0px)';
    stopTimer(d.layer);
    d.layer.timer = window.setTimeout(function () {
      d.layer.timer = 0;
      // Unless the sheet has closed or is sliding off since (a second, quick drag), or another drag has taken it.
      // A finger that is down on the sheet and has not moved has taken nothing: the tidying is still this timer's.
      if (d.layer.leaving || layers.indexOf(d.layer) < 0) return;
      if (drag && drag.on && drag.layer.el === el) return;
      el.style.transition = '';
      el.style.transform = '';
    }, RETURN_MS + 40);
  }

  // A sheet dragged shut carries on down and off before it is hidden, its scrim fading with it, so it does
  // not vanish from under the finger. Under reduced motion it closes at once. Esc, the scrim or a choice
  // close a sheet at once as before.
  function slideOff(layer) {
    var el = layer.el;
    if (still(el)) { closeSheet(); return; }
    stopTimer(layer);                     // a short drag's return, still pending, must not undo this
    layer.leaving = true;                 // no new drag takes it on its way out
    var ease = RETURN_MS + 'ms var(--ease, cubic-bezier(.2, .7, .2, 1))';
    el.style.transition = 'transform ' + ease;
    el.style.transform = 'translateY(100%)';
    layer.scrim.style.transition = 'opacity ' + ease;
    layer.scrim.style.opacity = '0';
    layer.timer = window.setTimeout(function () {
      layer.timer = 0;
      // Unless something else (Esc, the screen) has closed it meanwhile.
      if (layers.indexOf(layer) >= 0) closeSheet();
    }, RETURN_MS + 20);
  }

  // A finger. The move listener is not passive: a drag the sheet takes must not also scroll the page.
  // A listener like that makes every touch scroll on the page wait for the main thread, so it is added
  // when a sheet opens and removed when the last one closes (release), never left on a page with no sheet.
  var moving = false;
  function sheetMove(e) {
    if (!drag || drag.id === 'mouse') return;
    var t = e.touches[0];
    if (dragMove(t.clientX, t.clientY) && e.cancelable) e.preventDefault();
  }
  function listenMoves(on) {
    if (on === moving) return;
    moving = on;
    document[on ? 'addEventListener' : 'removeEventListener']('touchmove', sheetMove, { passive: false });
  }
  document.addEventListener('touchstart', function (e) {
    if (e.touches.length !== 1) { dragEnd(true); return; }
    var t = e.touches[0];
    dragStart(e.target, t.clientX, t.clientY, t.identifier);
  }, { passive: true });
  document.addEventListener('touchend', function () { if (drag && drag.id !== 'mouse') dragEnd(false); });
  document.addEventListener('touchcancel', function () { if (drag && drag.id !== 'mouse') dragEnd(true); });

  // A mouse or a pen moves the sheet from its handle or title only; over the rows it selects and scrolls as usual.
  document.addEventListener('pointerdown', function (e) {
    if (e.pointerType === 'touch' || e.button !== 0) return;
    var t = e.target && e.target.closest ? e.target.closest('.ds-sheet__grab, .ds-sheet__title') : null;
    if (!t || !dragStart(t, e.clientX, e.clientY, 'mouse')) return;
    e.preventDefault();
  });
  document.addEventListener('pointermove', function (e) {
    if (!drag || drag.id !== 'mouse' || e.pointerType === 'touch') return;
    // The button is no longer down: its release was lost (outside the window, say). The drag ends here, as a release would.
    if (!(e.buttons & 1)) { dragEnd(false); return; }
    dragMove(e.clientX, e.clientY);
  });
  document.addEventListener('pointerup', function (e) { if (drag && drag.id === 'mouse' && e.pointerType !== 'touch') dragEnd(false); });
  document.addEventListener('pointercancel', function (e) { if (drag && drag.id === 'mouse' && e.pointerType !== 'touch') dragEnd(true); });

  function closeTop() {
    var layer = top();
    if (!layer) return false;
    if (layer.kind === 'menu') closeMenu(); else closeSheet();
    return true;
  }

  // ─── Segmented controls and tabs: the arrow keys move focus, never the selection ───

  var GROUPS = '.ds-seg, .ds-tabs';
  var ITEMS = '.ds-seg__item, .ds-tab';

  function groupItems(group) {
    return list(group, ITEMS).filter(function (el) { return !el.disabled && !el.classList.contains('is-disabled'); });
  }
  function selected(el) { return el.getAttribute('aria-checked') === 'true' || el.getAttribute('aria-selected') === 'true'; }
  function setTabStop(group, stop) {
    list(group, ITEMS).forEach(function (el) { el.setAttribute('tabindex', el === stop ? '0' : '-1'); });
  }

  function roving(group) {
    if (group) group.setAttribute('data-ds-roving', '');
  }

  function rove(group, from, key) {
    var items = groupItems(group);
    var i = items.indexOf(from);
    if (i < 0 || !items.length) return false;
    var to = key === 'ArrowRight' ? items[(i + 1) % items.length]
      : key === 'ArrowLeft' ? items[(i - 1 + items.length) % items.length]
      : key === 'Home' ? items[0]
      : key === 'End' ? items[items.length - 1] : null;
    if (!to) return false;
    setTabStop(group, to);
    to.focus();
    return true;
  }

  // ─── One set of listeners ───

  document.addEventListener('keydown', function (e) {
    var layer = top();
    if (e.key === 'Escape') {
      if (closeTop()) { e.preventDefault(); e.stopPropagation(); }
      return;
    }
    if (layer && layer.kind === 'menu') {
      var items = menuItems(layer.el);
      var at = items.indexOf(document.activeElement);
      var to = null;
      // With focus outside the items (a click on the menu's title), Down goes to the first and Up to the last.
      if (e.key === 'ArrowDown') to = items[at < 0 ? 0 : (at + 1) % items.length];
      else if (e.key === 'ArrowUp') to = items[at < 0 ? items.length - 1 : (at - 1 + items.length) % items.length];
      else if (e.key === 'Home') to = items[0];
      else if (e.key === 'End') to = items[items.length - 1];
      else if (e.key === 'Tab') { closeMenu(); return; }      // Tab leaves the menu: it closes, focus is back on the trigger
      if (to) { e.preventDefault(); to.focus(); }
      return;
    }
    if (layer && layer.kind === 'sheet' && e.key === 'Tab') {
      // Tab stays inside the sheet.
      var f = focusable(layer.el);
      if (!f.length) { e.preventDefault(); return; }
      var first = f[0], last = f[f.length - 1], a = document.activeElement;
      if (e.shiftKey && (a === first || !layer.el.contains(a))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (a === last || !layer.el.contains(a))) { e.preventDefault(); first.focus(); }
      return;
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End') {
      var item = e.target && e.target.closest ? e.target.closest(ITEMS) : null;
      var group = item ? item.closest(GROUPS) : null;
      if (group && (group.hasAttribute('data-ds-roving') || group.hasAttribute('data-ds-demo')) && rove(group, item, e.key)) e.preventDefault();
    }
  }, true);

  // Leaving a group puts its tab stop back on the selected item.
  document.addEventListener('focusout', function (e) {
    var group = e.target && e.target.closest ? e.target.closest(GROUPS) : null;
    if (!group || !(group.hasAttribute('data-ds-roving') || group.hasAttribute('data-ds-demo'))) return;
    if (e.relatedTarget && group.contains(e.relatedTarget)) return;
    var sel = list(group, ITEMS).filter(selected)[0];
    if (sel) setTabStop(group, sel);
  });

  // An unavailable menu item takes focus and does nothing. Nor does a busy button: the stylesheet
  // stops the pointer, and this stops the click that Enter or Space makes.
  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target : null;
    if (!t) return;
    var mi = t.closest('.ds-mi');
    var busy = t.closest('.ds-btn[aria-busy="true"], .ds-btn.is-busy');
    if ((mi && unavailable(mi)) || busy) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);

  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target : null;
    if (!t) return;

    var menuTrigger = t.closest('[data-ds-menu]');
    if (menuTrigger) {
      var menu = document.getElementById(menuTrigger.getAttribute('data-ds-menu'));
      var open = find('menu');
      if (open && open.el === menu) closeMenu();
      else if (menu) openMenu(menuTrigger, menu, { align: menuTrigger.getAttribute('data-ds-align') || 'start' });
      return;
    }
    var sheetTrigger = t.closest('[data-ds-sheet]');
    if (sheetTrigger) {
      var sheet = document.getElementById(sheetTrigger.getAttribute('data-ds-sheet'));
      if (sheet) openSheet(sheet);
      return;
    }

    // The style page's examples: a click flips what is selected.
    var demo = t.closest('[data-ds-demo]');
    if (demo) {
      // A switch, a sheet row that is one (role switch) or a menu item that is one (role menuitemcheckbox).
      var toggle = t.closest('[role="switch"], [role="menuitemcheckbox"]');
      var sw = toggle && demo.contains(toggle) ? toggle : null;
      var item = t.closest(ITEMS);
      var mi = t.closest('.ds-mi');
      if (sw) sw.setAttribute('aria-checked', sw.getAttribute('aria-checked') === 'true' ? 'false' : 'true');
      else if (item && demo.contains(item)) {
        var attr = item.hasAttribute('aria-selected') ? 'aria-selected' : 'aria-checked';
        list(demo, ITEMS).forEach(function (el) { el.setAttribute(attr, el === item ? 'true' : 'false'); });
        setTabStop(demo, item);
      } else if (mi && demo.contains(mi) && mi.getAttribute('role') === 'menuitemradio') {
        list(demo, '.ds-mi[role="menuitemradio"]').forEach(function (el) { el.setAttribute('aria-checked', el === mi ? 'true' : 'false'); });
      }
    }

    // A menu closes when one of its items is chosen.
    var layer = find('menu');
    // (An item that is a switch stays: it is flipped, not chosen.)
    var chosen = layer && layer.el.contains(t) ? t.closest('.ds-mi') : null;
    if (chosen && chosen.getAttribute('role') !== 'menuitemcheckbox') { closeMenu(); return; }
    // A tap on the scrim closes its sheet.
    var sheetLayer = find('sheet');
    if (sheetLayer && t === sheetLayer.scrim) closeSheet();
  });

  // A press outside an open menu closes it.
  document.addEventListener('pointerdown', function (e) {
    var layer = find('menu');
    if (!layer) return;
    if (layer.el.contains(e.target) || (layer.trigger && layer.trigger.contains(e.target))) return;
    closeMenu();
  }, true);

  // The page moved under the menu, or the window changed: the menu is no longer where its trigger is.
  // Only a scroll that moves the trigger counts (the document's, or that of something the trigger is
  // inside): a transcript scrolling by itself elsewhere on the screen leaves the menu open.
  window.addEventListener('scroll', function (e) {
    var layer = find('menu');
    if (!layer) return;
    var t = e.target;
    var moved = t === document || t === window || (t && t.nodeType === 1 && layer.trigger && t.contains(layer.trigger));
    if (moved) closeMenu();
  }, true);
  window.addEventListener('resize', function () { closeMenu(); });

  window.CrundiDS = {
    openMenu: openMenu,
    closeMenu: function () { closeMenu(); },
    openSheet: openSheet,
    closeSheet: function () { closeSheet(); },
    roving: roving,
  };
})();
