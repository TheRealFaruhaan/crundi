// The design system's shared components: the little behaviour they need
// (docs/design-system.md; the styles are src/design-system/ds.css).
//
// Menus, bottom sheets and the arrow keys of segmented controls and tabs.
// It keeps no state of the app's: a screen owns what is selected, this only
// opens, closes, places and moves focus. No dependencies, no network, and no
// outside text is ever written as HTML.
//
//   CrundiDS.openMenu(trigger, menu, { align: 'start' | 'end', beside, keyboard })   CrundiDS.closeMenu()
//   CrundiDS.placeMenu(trigger, menu, { align, beside, stay })   an open menu placed again by the same rule (its rows
//                                              changed); stay: it keeps its place (rows opened or closed in it)
//   CrundiDS.openSheet(sheet, { keyboard })                                           CrundiDS.closeSheet()
//     beside: the menu opens to the side of its trigger (its right, or its left where there is no room), top to top,
//     as a popover beside a rail item; otherwise under it (or over it where there is no room). beside may be an
//     element the trigger sits in (the rail): the menu then clears that element's side by 8, still top to top
//     with the trigger, so it never covers the trigger's neighbours.
//     keyboard: whether it was opened from the keyboard. Left out, the last input decides (a key, or a pointer).
//     sub: a submenu. Its trigger is an item (aria-haspopup="menu") of the open menu, which stays open: the submenu
//     sits beside that menu, top to top with the item. Esc or Left closes the submenu alone and focus is back on its
//     item; Right on such an item opens it; a choice, a press outside both, Tab, a scroll or a resize closes both.
//     Opened from the keyboard, focus goes to the first item and its ring shows; opened by a pointer or a tap, focus
//     goes to the menu or sheet itself, which draws no ring, and Down (or Tab in a sheet) reaches the first item.
//   CrundiDS.roving(group, items) Left, Right, Home, End among a ds-seg's or ds-tabs' items (items: another group's, a selector)
//   CrundiDS.tabStop(group)       the group's one Tab stop: the item with focus, else the chosen one, else the first
//   CrundiDS.unreached(err)       a fetch that never reached the server, with words that can be shown
//
// Phase 2, the shell's pieces (each explained where it is defined below):
//   CrundiDS.pace(…)  CrundiDS.paceSentence(…)  CrundiDS.resetText(ms)   the usage pacing model, pure
//   CrundiDS.plainReason(error)                                          a server's error as a plain clause (Android: Pacing.refreshReason)
//   CrundiDS.meter(el, …)  CrundiDS.meters(button, …)                    draw the pacing meters
//   CrundiDS.meterLabel({ label, model, empty })                         one meter in short, "5 hours unknown" when empty
//   CrundiDS.crop(stage, fileOrUrl, …)                                    a square crop, for a project's icon
//   CrundiDS.jump(dialog, …)                                              the keys of the jump list (Ctrl K)
//
// Phase 3, the chat panel's pieces (docs/build/redesign-3.md, 1.1):
//   CrundiDS.openPop(trigger, pop, { align, beside, keyboard, sheet })  CrundiDS.closePop()  CrundiDS.popOpen(pop)
//                                                                        a popover dialog; a bottom sheet on a phone
//   CrundiDS.ctx(el, { tokens, window, compactAt, long })               draw the context meter
//   CrundiDS.ic(name, cls)  CrundiDS.chatIcon({ name, color }, size)    an icon of the set, a chat's own icon (markup)
//   CrundiDS.pullHint()                                                  the pull hint's markup
//   CrundiDS.dayLabel(at, now)  CrundiDS.lineDiff(a, b, { max })  CrundiDS.uploadError(name, err)
//                                                                        pure, each held to a fixture Android shares
//   An alert line (ds-alert) goes with a sideways drag of a finger: its Dismiss is pressed.
//
// Phase 4, sessions (docs/build/redesign-4.md, 1.1 and 1.2):
//   CrundiDS.gaugeModel(o)  CrundiDS.gauge(el, { tokens, window, compactAt, modelName, mode })   the token gauge
//   CrundiDS.parkedModel(row, now)  CrundiDS.parkedCard(el, model, on)  CrundiDS.peekStrip(el, model, on)
//                                                                        the parked card, its words, the peek strip
// Phase 5, Cru (docs/build/redesign-5.md, 1.1 and 1.2):
//   CrundiDS.cruForm(o)  CrundiDS.cruRings(o)                            Cru's form and the field's usage rings, pure
// Phase 7a, the planning screens (docs/build/redesign-7a.md, 1.2):
//   CrundiDS.lrow(o)  CrundiDS.stat(o)  CrundiDS.sect(o)  CrundiDS.crumbs(list)  a list row, a stat tile, a section head, a breadcrumb
//   CrundiDS.select(o)                                                          a field that opens a list to choose from, in place of a native select
//   CrundiDS.tree(rows, o)  CrundiDS.since(root, now)  CrundiDS.elapsed(ms)     the tree and its keys; live timers, written when called
// Phase 7b, Git and Files (docs/build/redesign-7b.md, 1.1 and 4.2):
//   CrundiDS.menuAt(x, y, items, o)                                             a context menu at a point; a sheet on a phone
//   CrundiDS.ask(preview, { onOk })  CrundiDS.form({ title, fields, … })         a question before something is lost; a form
// Phase 7c, the page every remaining tab is built from (docs/build/redesign-7c.md, 1.1 and 1.2):
//   CrundiDS.empty(o)  CrundiDS.failed(text, onRetry)  CrundiDS.notice(o)  CrundiDS.loading(label)   what a page says in place of its content, or over it
//   CrundiDS.set(o)  CrundiDS.kv(rows)  CrundiDS.pre(o)                          a setting row, keys and values, output that follows its end
//   CrundiDS.when({ kind: 'date' | 'time' | 'datetime', … })                     the date and time picker, never the browser's own
//   CrundiDS.search(o)  CrundiDS.field(o)  CrundiDS.copy(text, said)             search in a bar, one field of a form, copy with its short message
//   CrundiDS.zoom(box, img, { bar })                                             a picture fitted, zoomed and moved (Files, the media viewer)
// None of them runs on a clock: no interval, no frame loop. They draw when they are called or handle an event.
//
// Declarative, for simple screens and the style page:
//   data-ds-menu="<id>"   on a trigger: a click opens or closes that menu
//   data-ds-sheet="<id>"  on a trigger: a click opens that sheet
//   data-ds-pop="<id>"    on a trigger: a click opens or closes that popover
//   data-ds-select="<JSON>"  on a ds-field--select button with its ds-field__v: a click makes it a select of those options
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
  function drop(layer) { var i = layers.indexOf(layer); if (i >= 0) layers.splice(i, 1); watching(); if (layer.gone) window.setTimeout(layer.gone, 0); }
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
  // After a pointer or a tap no ring shows on it (focusVisible false); after a key it does.
  // opts.back of a menu, a sheet or a popover: the element focus goes back to, or a function giving it when it closes
  // (a list whose rows are drawn again: the row as it is then); the trigger when there is none.
  function giveBack(layer, also) {
    var a = document.activeElement;
    var loose = !a || a === document.body || layer.el.contains(a) || (also && also.some(function (l) { return l.el.contains(a); }));
    var back = typeof layer.back === 'function' ? layer.back() : layer.back;
    if (back && !document.contains(back) && layer.trigger && document.contains(layer.trigger)) back = layer.trigger;
    if (loose && back && document.contains(back) && back.focus) focusQuiet(back, !byKeys);
  }
  // Focus without the ring when the last input was a pointer: focus() alone leaves that to the browser's guess.
  function focusQuiet(el, quiet, noScroll) {
    try { el.focus({ preventScroll: !!noScroll, focusVisible: !quiet }); } catch (e) { el.focus(); }
  }

  // ─── Menus ───

  function menuItems(menu) { return list(menu, '.ds-mi'); }

  function place(trigger, menu, align, beside) {
    menu.style.left = '0px';
    menu.style.top = '0px';
    var r = trigger.getBoundingClientRect();
    var w = menu.offsetWidth, h = menu.offsetHeight;
    var vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
    if (beside) {
      // Beside the trigger (or the element it sits in), top to top: to its right, or its left where there is no room.
      var b = beside.getBoundingClientRect ? beside.getBoundingClientRect() : r, g = b === r ? GAP : MARGIN;
      var side = b.right + g + w + MARGIN <= vw ? b.right + g : b.left - g - w;
      menu.style.left = Math.round(Math.max(MARGIN, Math.min(side, vw - w - MARGIN))) + 'px';
      menu.style.top = Math.round(Math.max(MARGIN, Math.min(r.top, vh - h - MARGIN))) + 'px';
      return;
    }
    var left = align === 'end' ? r.right - w : r.left;
    left = Math.max(MARGIN, Math.min(left, vw - w - MARGIN));
    var below = r.bottom + GAP, above = r.top - GAP - h;
    // Under the trigger; above it when there is no room under and there is room above.
    var topPx = below + h + MARGIN <= vh || above < MARGIN ? below : above;
    topPx = Math.max(MARGIN, Math.min(topPx, Math.max(MARGIN, vh - h - MARGIN)));
    menu.style.left = Math.round(left) + 'px';
    menu.style.top = Math.round(topPx) + 'px';
  }

  // An open menu whose rows the person opened or closed stays where it is: its corner does not move, and what no longer
  // fits under it scrolls inside. Only where that would leave less than STAY_MIN of it does it move up, by what is missing.
  var STAY_MIN = 240;
  function stayPut(menu) {
    var vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
    var at = menu.getBoundingClientRect(), was = menu.scrollTop;
    menu.style.maxHeight = '';
    var h = menu.offsetHeight, room = vh - MARGIN - at.top;
    if (h > room) { h = Math.min(h, Math.max(room, STAY_MIN)); menu.style.maxHeight = Math.floor(h) + 'px'; }
    menu.style.left = Math.round(Math.max(MARGIN, Math.min(at.left, vw - menu.offsetWidth - MARGIN))) + 'px';
    menu.style.top = Math.round(Math.max(MARGIN, Math.min(at.top, vh - h - MARGIN))) + 'px';
    menu.scrollTop = was;
  }

  // An open menu placed again after its rows changed. trigger: what it hangs on as it is drawn now (its list may have
  // been drawn again with it). stay: the person opened or closed rows in it, from then on it keeps its place. A trigger
  // that is gone from the page has no place to measure: the menu keeps its own, never the page's corner.
  function placeAgain(trigger, menu, opts) {
    var layer = layers.filter(function (l) { return l.kind === 'menu' && l.el === menu; })[0];
    var live = !!(trigger && trigger.isConnected && trigger.getClientRects().length);
    if (layer && live && layer.trigger !== trigger) {
      if (layer.back === layer.trigger) layer.back = trigger;
      layer.trigger = trigger;
      trigger.setAttribute('aria-expanded', 'true');
    }
    if (layer && opts && opts.stay) layer.stay = true;
    if (!live || (layer && layer.stay)) stayPut(menu);
    else { menu.style.maxHeight = ''; place(trigger, menu, opts && opts.align, opts && opts.beside); }
  }

  // How the last thing was opened: from the keyboard (a key went down since the last press of a pointer) or not.
  var byKeys = false;
  document.addEventListener('keydown', function () { byKeys = true; }, true);
  document.addEventListener('pointerdown', function () { byKeys = false; }, true);

  // Focus into a layer that just opened. From the keyboard the first item takes it, with its ring; by a pointer or a
  // tap the layer itself does (tabindex -1, no ring), so nothing looks chosen that the person did not choose.
  function focusInto(layerEl, first, opts) {
    var keyboard = opts && typeof opts.keyboard === 'boolean' ? opts.keyboard : byKeys;
    if (keyboard && first) { first.focus(); return; }
    if (!layerEl.hasAttribute('tabindex')) layerEl.setAttribute('tabindex', '-1');
    focusQuiet(layerEl, true, true);
  }

  /**
   * Floating Cru stands over the page's dialogs (shell.css, 1900); what is opened from her stands over her still. Hers:
   * its trigger is in her (or in something of hers), or it opens in a press there. What she moves the page to by voice
   * is the page's, and she stays over it. el gets the class is-over-cru, or loses it.
   */
  function overCru(el, trigger) {
    var mine = function (n) { return !!(n && n.closest && n.closest('.crv, .is-over-cru')); }, e = window.event;
    var on = mine(trigger) || mine(e && e.target);
    if (el) el.classList.toggle('is-over-cru', on);
    return on;
  }

  function openMenu(trigger, menu, opts) {
    if (!trigger || !menu) return;
    // One menu at a time, but for a submenu: its parent (the open menu its trigger is in) stays.
    var parent = opts && opts.sub ? find('menu') : null;
    if (parent && !parent.el.contains(trigger)) parent = null;
    if (parent) { while (find('menu') && find('menu') !== parent) closeMenu(false); }
    else closeMenus(false);
    toBody(menu);
    overCru(menu, trigger);
    menu.hidden = false;
    menu.style.maxHeight = '';
    place(trigger, menu, opts && opts.align, parent ? parent.el : opts && opts.beside);
    menu.classList.add('is-open');
    trigger.setAttribute('aria-expanded', 'true');
    layers.push({ kind: 'menu', el: menu, trigger: trigger, back: (opts && opts.back) || trigger, parent: parent });
    watching();
    var items = menuItems(menu);
    var first = items.filter(function (it) { return !unavailable(it); })[0] || items[0];
    if (opts && opts.first) { find('menu').from = opts.first; first = opts.first; }
    focusInto(menu, first, opts);
  }

  // The top menu (a submenu first): focus back on its trigger, the item of its parent for a submenu.
  function closeMenu(back) {
    var layer = find('menu');
    if (!layer) return;
    drop(layer);
    layer.el.classList.remove('is-open');
    layer.el.hidden = true;
    if (layer.trigger) layer.trigger.setAttribute('aria-expanded', 'false');
    if (back !== false) giveBack(layer);
  }

  // Every open menu, a submenu and its parent: focus back on the first one's trigger.
  function closeMenus(back) {
    var gone = [], layer;
    while ((layer = find('menu'))) { gone.push(layer); closeMenu(false); }
    if (gone.length && back !== false) giveBack(gone[gone.length - 1], gone);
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

  function openSheet(sheet, opts) {
    if (!sheet) return;
    // Where focus goes when the sheet closes: where it is now. Opened from a menu's item, or from
    // another sheet's row, that place is hidden by then, so it is the menu's trigger, or where the
    // earlier sheet would have gone back to.
    var back = document.activeElement;
    var menu = find('menu');
    if (menu && back && menu.el.contains(back)) { while (menu.parent) menu = menu.parent; back = menu.trigger; closeMenus(false); }
    // A menu opened with its own back (a list's row as it is drawn then) hands it on to the sheet.
    if (menu && menu.back && back === menu.trigger) back = menu.back;
    if (opts && opts.back) back = opts.back;
    // over: a sheet over the open one, which stays (a select in a form that is a sheet); else one sheet at a time.
    var over = !!(opts && opts.over) && !!find('sheet');
    if (!over) {
      var before = find('sheet');
      // A back given as a function (the row as drawn when the sheet closes) is asked then, not here.
      if (before && back && typeof back !== 'function' && before.el.contains(back)) back = before.back;
      closeSheet(false);
    }
    // Nothing of an earlier drag or slide is on it when it opens.
    sheet.style.transform = '';
    sheet.style.transition = '';
    var scrim = sheetScrim(sheet);
    toBody(sheet);
    // Directly before its sheet, always: that is where it is looked for the next time.
    document.body.insertBefore(scrim, sheet);
    scrim.classList.add('ds');
    scrim.classList.toggle('ds-scrim--over', over);
    sheet.classList.toggle('ds-sheet--over', over);
    // One over a sheet of hers is hers too, also when it opens later than the press (the next question of a form).
    var under = over ? find('sheet').el : null;
    scrim.classList.toggle('is-over-cru', overCru(sheet) || !!under && under.classList.contains('is-over-cru'));
    sheet.classList.toggle('is-over-cru', scrim.classList.contains('is-over-cru'));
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
    focusInto(sheet, (opts && opts.first) || focusable(sheet)[0], opts);
  }

  // which: that sheet, also while another stands over it (a form whose onOk opened the next dialog). The one over it then
  // gives back what the lower one would have: the page's scroll, and the focus.
  function closeSheet(back, which) {
    var layer = which && layers.indexOf(which) >= 0 ? which : find('sheet');
    if (!layer) return;
    var over = layers.slice(layers.indexOf(layer) + 1).filter(function (l) { return l.kind === 'sheet'; })[0];
    if (over) {
      var mine = layer.held, theirs = over.held;
      over.held = mine;
      layer.held = theirs;
      if (over.back && typeof over.back !== 'function' && (layer.el.contains(over.back) || over.back === document.body)) over.back = layer.back;
      over.scrim.classList.toggle('ds-scrim--over', layer.scrim.classList.contains('ds-scrim--over'));
      over.el.classList.toggle('ds-sheet--over', layer.el.classList.contains('ds-sheet--over'));
      back = false;
    } else {
      // A menu opened from the sheet goes with it.
      while (find('menu') && layers.indexOf(find('menu')) > layers.indexOf(layer)) closeMenu(false);
    }
    drop(layer);
    layer.el.classList.remove('is-open');
    layer.el.hidden = true;
    if (layer.trigger) layer.trigger.setAttribute('aria-expanded', 'false');   // a popover opened as a sheet
    release(layer);                       // also stops its timer and clears what a drag or a slide left on it
    if (back !== false) giveBack(layer);
  }

  // ─── A sheet drags to close ───
  //
  // One drag at a time: { layer, id, zone, x, y, on, dy, pts }. `zone` is 'grab' for
  // the handle and the title, which always move the sheet, or 'rows' for the rest, which move it only
  // from the top of their scroll (the sheet's, or that of a list in it that scrolls alone) and only downwards
  // (anything else is the rows' own scrolling).
  var drag = null;
  // Where a sheet is taken by its top: the handle, the title, and a popover-as-sheet's title.
  var GRAB = '.ds-sheet__grab, .ds-sheet__title, .ds-pop--sheet .ds-pop__title';

  function scrolled(from, sheet) {
    for (var n = from; n && n !== sheet; n = n.parentElement) if (n.scrollTop > 0) return true;
    return sheet.scrollTop > 0;
  }
  function still(el) {
    return !!(el.closest('.ds-still') || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches));
  }

  function dragStart(target, x, y, id) {
    var layer = top();
    if (!layer || layer.kind !== 'sheet' || layer.leaving || layer.locked || !target || !target.closest || !layer.el.contains(target)) return null;
    var grab = target.closest(GRAB);
    drag = { layer: layer, id: id, from: target, zone: grab ? 'grab' : 'rows', x: x, y: y, on: false, dy: 0, pts: [{ y: y, t: Date.now() }] };
    return drag;
  }

  // True when the move belongs to the sheet (the caller then keeps the browser from scrolling with it).
  function dragMove(x, y) {
    if (!drag) return false;
    var dy = y - drag.y;
    if (!drag.on) {
      if (Math.abs(dy) < 6) return drag.zone === 'grab';
      if (drag.zone === 'rows' && (dy < 0 || scrolled(drag.from, drag.layer.el) || Math.abs(x - drag.x) > Math.abs(dy))) { drag = null; return false; }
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
    if (!cancelled && speed >= -FLING && (d.dy > CLOSE_AT || speed > FLING) && !(d.layer.asks && d.layer.asks())) { slideOff(d.layer); return; }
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
    var t = e.target && e.target.closest ? e.target.closest(GRAB) : null;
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
    if (layer.locked) return true;          // a question whose answer is being carried out: it stays (CrundiDS.ask)
    if (layer.asks && layer.asks()) return true;
    if (layer.kind === 'menu') closeMenu(); else if (layer.kind === 'pop') closePop(); else closeSheet();
    return true;
  }

  // ─── Segmented controls and tabs: the arrow keys move focus, never the selection ───

  // A group of its own (a native widget's stars, pills, swatches) names its items: data-ds-roving="<selector>".
  var GROUPS = '.ds-seg, .ds-tabs, [data-ds-roving]';
  function itemsOf(group) { return (group && group.getAttribute('data-ds-roving')) || '.ds-seg__item, .ds-tab'; }

  function groupItems(group) {
    return list(group, itemsOf(group)).filter(function (el) { return !el.disabled && !el.classList.contains('is-disabled'); });
  }
  function selected(el) { return el.getAttribute('aria-checked') === 'true' || el.getAttribute('aria-selected') === 'true' || el.getAttribute('aria-pressed') === 'true'; }
  function setTabStop(group, stop) {
    list(group, itemsOf(group)).forEach(function (el) { el.setAttribute('tabindex', el === stop ? '0' : '-1'); });
  }

  function roving(group, items) {
    if (group) group.setAttribute('data-ds-roving', items || '');
  }
  function tabStop(group) {
    var items = groupItems(group);
    setTabStop(group, items.indexOf(document.activeElement) >= 0 ? document.activeElement : items.filter(selected)[0] || items[0]);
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
      // A select's list opened by a pointer: the arrows start from the chosen item, as a real select's do.
      if (at < 0 && layer.from) at = items.indexOf(layer.from);
      // With focus outside the items (a click on the menu's title), Down goes to the first and Up to the last.
      if (e.key === 'ArrowDown') to = items[at < 0 ? 0 : (at + 1) % items.length];
      else if (e.key === 'ArrowUp') to = items[at < 0 ? items.length - 1 : (at - 1 + items.length) % items.length];
      else if (e.key === 'Home') to = items[0];
      else if (e.key === 'End') to = items[items.length - 1];
      else if (e.key === 'Tab') { closeMenus(); return; }     // Tab leaves the menu: it closes, focus is back on the trigger
      // A submenu: Left closes it alone (focus back on its item); Right on an item that has one opens it.
      else if (e.key === 'ArrowLeft' && layer.parent) { e.preventDefault(); closeMenu(); return; }
      else if (e.key === 'ArrowRight' && at >= 0 && items[at].getAttribute('aria-haspopup') === 'menu') { e.preventDefault(); items[at].click(); return; }
      if (to) { e.preventDefault(); to.focus(); }
      return;
    }
    if (layer && (layer.kind === 'sheet' || layer.kind === 'pop') && e.key === 'Tab') {
      // Tab stays inside the sheet, or the popover.
      var f = focusable(layer.el);
      if (!f.length) { e.preventDefault(); return; }
      var first = f[0], last = f[f.length - 1], a = document.activeElement;
      if (e.shiftKey && (a === first || a === layer.el || !layer.el.contains(a))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (a === last || !layer.el.contains(a))) { e.preventDefault(); first.focus(); }
      return;
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End') {
      var group = e.target && e.target.closest ? e.target.closest(GROUPS) : null;
      var item = group ? e.target.closest(itemsOf(group)) : null;
      if (group && (group.hasAttribute('data-ds-roving') || group.hasAttribute('data-ds-demo')) && rove(group, item, e.key)) e.preventDefault();
    }
  }, true);

  // Leaving a group puts its tab stop back on the selected item.
  document.addEventListener('focusout', function (e) {
    var group = e.target && e.target.closest ? e.target.closest(GROUPS) : null;
    if (!group || !(group.hasAttribute('data-ds-roving') || group.hasAttribute('data-ds-demo'))) return;
    if (e.relatedTarget && group.contains(e.relatedTarget)) return;
    var sel = list(group, itemsOf(group)).filter(selected)[0];
    if (sel) setTabStop(group, sel);
  });

  // An unavailable menu item takes focus and does nothing. Nor does a busy button: the stylesheet
  // stops the pointer, and this stops the click that Enter or Space makes.
  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target : null;
    if (!t) return;
    var mi = t.closest('.ds-mi, .ds-sheet__row');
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
    var selectField = t.closest('[data-ds-select]');
    if (selectField && !selectField.__dsSelect) {
      select({ el: selectField, valueEl: selectField.querySelector('.ds-field__v'), label: selectField.getAttribute('aria-label') || '', options: JSON.parse(selectField.getAttribute('data-ds-select')) });
      selectField.click();
      return;
    }
    var sheetTrigger = t.closest('[data-ds-sheet]');
    if (sheetTrigger) {
      var sheet = document.getElementById(sheetTrigger.getAttribute('data-ds-sheet'));
      if (sheet) openSheet(sheet);
      return;
    }
    var popTrigger = t.closest('[data-ds-pop]');
    if (popTrigger) {
      var pop = document.getElementById(popTrigger.getAttribute('data-ds-pop'));
      if (pop && popOpen(pop)) closePop();
      else if (pop) openPop(popTrigger, pop, { align: popTrigger.getAttribute('data-ds-align') || 'end' });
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
      var dismiss = t.closest('.ds-alert__x');
      if (dismiss && demo.contains(dismiss)) { dismiss.closest('.ds-alert').hidden = true; return; }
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
    // (Nor does an item that opens a submenu: its submenu opens beside it.)
    // (Nor one marked data-stay: it opens or closes rows of this same menu, a group of worktrees.)
    var chosen = layer && layer.el.contains(t) ? t.closest('.ds-mi') : null;
    if (chosen && chosen.getAttribute('role') !== 'menuitemcheckbox' && chosen.getAttribute('aria-haspopup') !== 'menu' && !chosen.hasAttribute('data-stay')) { closeMenus(); return; }
    // An item of a submenu's parent: the submenu goes, the parent stays for that item.
    if (layer && layer.parent && !layer.el.contains(t)) {
      var pItem = layer.parent.el.contains(t) ? t.closest('.ds-mi') : null;
      if (pItem && pItem !== layer.trigger && pItem.getAttribute('aria-haspopup') !== 'menu' && pItem.getAttribute('role') !== 'menuitemcheckbox') { closeMenus(); return; }
    }
    // A tap on the scrim closes its sheet.
    var sheetLayer = find('sheet');
    if (sheetLayer && t === sheetLayer.scrim && !sheetLayer.locked && !(sheetLayer.asks && sheetLayer.asks())) closeSheet();
  });

  // A press outside an open menu closes it; outside a submenu and its parent, both.
  document.addEventListener('pointerdown', function (e) {
    var layer, gone = [];
    while ((layer = find('menu'))) {
      if (layer.el.contains(e.target) || (layer.trigger && layer.trigger.contains(e.target))) break;
      gone.push(layer); closeMenu(false);
    }
    if (gone.length && !find('menu')) giveBack(gone[gone.length - 1], gone);
  }, true);

  // A press outside an open popover closes it: outside the popover, its trigger, and anything opened over it (a menu).
  document.addEventListener('pointerdown', function (e) {
    var layer = find('pop');
    if (!layer) return;
    for (var i = layers.indexOf(layer); i < layers.length; i++) if (layers[i].el.contains(e.target)) return;
    if (layer.trigger && layer.trigger.contains(e.target)) return;
    closePop();
  }, true);

  // The page moved under the menu, or the window changed: the menu is no longer where its trigger is.
  // Only a scroll that moves the trigger counts (the document's, or that of something the trigger is
  // inside): a transcript scrolling by itself elsewhere on the screen leaves the menu open.
  window.addEventListener('scroll', function (e) {
    var layer = find('menu');
    if (!layer) return;
    var t = e.target;
    var own = layer.trigger || layer.near;   // a menu at a point (menuAt): what was under the point
    var moved = t === document || t === window || (t && t.nodeType === 1 && own && t.contains(own));
    if (moved) closeMenus();
    // A popover holds a form at times (Secrets): it follows its trigger instead of closing.
    var pop = find('pop');
    if (pop && pop.trigger && (t === document || t === window || (t && t.nodeType === 1 && t.contains(pop.trigger)))) place(pop.trigger, pop.el, pop.align, pop.beside);
  }, true);
  window.addEventListener('resize', function () {
    closeMenus();
    var pop = find('pop');
    if (pop && pop.trigger && inPage(pop.trigger)) place(pop.trigger, pop.el, pop.align, pop.beside);
  });


  // ─── Usage pacing (docs/build/redesign-2.md, 2.7; Android: ui/ds/Pacing.kt; both held to scripts/fixtures/usage-pace.json) ───
  //
  //   CrundiDS.pace({ used, resetsAt, windowMs, now, segments })
  //     -> { known, past, used, gone, gap, tick: { seg, at } | null, over, ahead, word, overColor, reset, segs: [{ fill, over }] }
  //   used is the server's utilization (held to 0..100); resetsAt ms or an ISO time; known only while the reset is
  //   still to come. gone = the share of the window already gone; gap = used - gone. over: there is a stretch past
  //   the tick to colour (gap > 0); ahead: the word says so (gap rounds to 1 or more). Pure: nothing is read but
  //   what it is given (now defaults to the clock only when left out).
  //
  //   CrundiDS.paceSentence(name, model, { updatedAt, stale, error, now, span }) -> the hover sentence.
  //   CrundiDS.meter(el, { label, short, model, showReset }, { compact }) draws one meter in el.
  //   CrundiDS.meters(button, { five, week }, { compact, stale, unavailable, reason, updatedAt, error, now }) the pair.
  //   Both write only what changed since they last drew. Nothing here runs on a clock: the screen calls them
  //   when a usage sample arrives.

  var OVER_FROM = [245, 158, 11];      // #f59e0b, just ahead
  var OVER_TO = [208, 115, 108];       // #d0736c (--bad), 25 points ahead and past
  var OVER_FULL = 25;
  var MS_MIN = 60000, MS_HOUR = 3600000, MS_DAY = 86400000;

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function toMs(t) {
    if (t === null || t === undefined || t === '') return null;
    var n = typeof t === 'number' ? t : Date.parse(t);
    return isFinite(n) ? n : null;
  }
  function overColor(gap) {
    var t = clamp(gap / OVER_FULL, 0, 1);
    return '#' + OVER_FROM.map(function (v, i) {
      var c = Math.round(v + (OVER_TO[i] - v) * t);
      return (c < 16 ? '0' : '') + c.toString(16);
    }).join('');
  }
  // What is left of a window: "3d 10h" over a day, "4h 12m" over an hour, "42m" under it, "<1m" in its last minute.
  function resetText(ms) {
    if (!(ms > 0)) return '';
    if (ms < MS_MIN) return '<1m';
    var d = Math.floor(ms / MS_DAY), h = Math.floor((ms % MS_DAY) / MS_HOUR), m = Math.floor((ms % MS_HOUR) / MS_MIN);
    if (d > 0) return d + 'd ' + h + 'h';
    if (h > 0) return h + 'h ' + m + 'm';
    return m + 'm';
  }

  function pace(o) {
    o = o || {};
    var n = o.segments > 0 ? Math.floor(o.segments) : 7;
    var now = typeof o.now === 'number' ? o.now : Date.now();
    var used = Number(o.used);
    var u = clamp(isFinite(used) ? used : 0, 0, 100);
    var resetsAt = toMs(o.resetsAt);
    var win = Number(o.windowMs);
    var known = resetsAt !== null && win > 0 && resetsAt > now;
    var m = { known: known, past: resetsAt !== null && resetsAt <= now, used: u, gone: null, gap: null, tick: null,
      over: false, ahead: false, word: '', overColor: null, reset: '', segs: [] };
    var neutral = u;
    if (known) {
      var gone = clamp((now - (resetsAt - win)) / win * 100, 0, 100);
      var gap = u - gone;
      var si = Math.min(n - 1, Math.floor(gone * n / 100));
      var r = Math.round(gap);
      m.gone = gone;
      m.gap = gap;
      m.tick = { seg: si, at: gone * n / 100 - si };
      m.over = gap > 0;
      m.ahead = r >= 1;
      m.word = r >= 1 ? r + ' ahead' : r <= -1 ? (-r) + ' under' : 'on pace';
      m.overColor = m.over ? overColor(gap) : null;
      m.reset = resetText(resetsAt - now);
      neutral = Math.min(u, gone);
    }
    for (var i = 0; i < n; i++) {
      var lo = i * 100 / n, hi = (i + 1) * 100 / n;
      var f = clamp((neutral - lo) / (hi - lo), 0, 1);
      var w = m.over ? clamp((u - lo) / (hi - lo), 0, 1) - f : 0;
      m.segs.push({ fill: f, over: w });
    }
    return m;
  }

  function plural(k, one) { return k + ' ' + one + (k === 1 ? '' : 's'); }
  function agoText(ms) {
    var s = Math.max(0, Math.floor(ms / 1000));
    if (s < 60) return 'Updated just now';
    var mins = Math.floor(s / 60);
    if (mins < 60) return 'Updated ' + plural(mins, 'minute') + ' ago';
    var h = Math.floor(mins / 60);
    if (h < 24) return 'Updated ' + plural(h, 'hour') + ' ago';
    return 'Updated ' + plural(Math.floor(h / 24), 'day') + ' ago';
  }

  // "Week: 70% used, 51% of the week gone, 19 points ahead of pace. Resets in 3d 10h", then, when given, when
  // the sample was taken (worked out now, never ticking) and why it is only the last known one.
  // Why the sample is only the last known one, as one plain clause with no full stop (F284, F293, F301):
  // 'Last known: the live refresh failed', then the reason, when there is one, as plainReason words it.
  function staleWords(opts) {
    var why = plainReason(opts.error);
    return 'Last known: the live refresh failed' + (why ? ', ' + why : '');
  }
  // A server's raw error as a lower-case plain clause, word for word as Android's Pacing.refreshReason: anything in
  // brackets goes (nested too), a dash between words becomes a comma, the end's stop goes, a bare status is
  // 'status 429', and the first letter is lowered unless the first word is a name ('Claude', 'OAuth').
  // 'Not signed in to Claude (no OAuth token found)' gives 'not signed in to Claude'.
  function plainReason(err) {
    var raw = String(err == null ? '' : err).trim();
    if (!raw) return '';
    if (/^not signed in to claude/i.test(raw)) return 'not signed in to Claude';
    var r = raw, next;
    for (;;) { next = r.replace(/\s*\([^()]*\)/g, ''); if (next === r) break; r = next; }
    r = r.replace(/\s+[—–-]\s+/g, ', ').trim().replace(/[.;:, ]+$/, '');
    if (!r) return '';
    if (/^\d+$/.test(r)) return 'status ' + r;
    var first = r.split(' ')[0];
    var keep = first === 'Claude' || (first.length > 1 && /[A-Z]/.test(first.slice(1)));
    return keep ? r : r.charAt(0).toLowerCase() + r.slice(1);
  }
  function paceSentence(name, model, opts) {
    opts = opts || {};
    var p = model || pace({});
    var span = opts.span || (name === 'Week' ? 'the week' : 'the window');
    var parts = [];
    if (p.known) {
      var r = Math.round(p.gap);
      var said = r >= 1 ? plural(r, 'point') + ' ahead of pace' : r <= -1 ? plural(-r, 'point') + ' under pace' : 'on pace';
      parts.push(name + ': ' + Math.round(p.used) + '% used, ' + Math.round(p.gone) + '% of ' + span + ' gone, ' + said);
      parts.push(p.reset === '<1m' ? 'Resets in under a minute' : 'Resets in ' + p.reset);
    } else {
      parts.push(name + ': ' + Math.round(p.used) + '% used');
      parts.push(p.past ? 'It has reset since this sample' : 'When it resets is not known');
    }
    var age = paceAge(opts);
    return parts.concat(age ? [age] : []).join('. ');
  }
  // How old the sample is, and why it is the last known one; '' when neither is said.
  function paceAge(opts) {
    var at = toMs(opts.updatedAt), parts = [];
    if (at !== null) parts.push(agoText((typeof opts.now === 'number' ? opts.now : Date.now()) - at));
    if (opts.stale) parts.push(staleWords(opts));
    return parts.join('. ');
  }

  // ─── Drawing a meter: built once, then only what changed is written ───

  function make(tag, cls, parent) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    if (parent) parent.appendChild(el);
    return el;
  }
  // One property of one node, written only when it differs from what this script last wrote there.
  function put(node, key, value, write) {
    var seen = node.__dsPut || (node.__dsPut = {});
    if (seen[key] === value) return;
    seen[key] = value;
    write(value);
  }
  function putText(node, text) { put(node, 'text', text, function (v) { node.textContent = v; }); }
  function putStyle(node, prop, value) { put(node, 's:' + prop, value, function (v) { node.style[prop] = v; }); }
  function putHidden(node, hide) { put(node, 'hidden', !!hide, function (v) { node.hidden = v; }); }
  function putClass(node, cls, on) { put(node, 'c:' + cls, !!on, function (v) { node.classList.toggle(cls, v); }); }

  function meterParts(el, n, compact) {
    var k = el.__dsMeter;
    if (k && k.n === n && k.compact === !!compact) return k;
    while (el.firstChild) el.removeChild(el.firstChild);
    el.className = 'ds-meter' + (compact ? ' ds-meter--compact' : '');
    k = { n: n, compact: !!compact, segs: [] };
    k.l = make('span', 'ds-meter__l', el);
    k.s = make('span', 'ds-meter__s', el);
    k.track = make('span', 'ds-meter__track' + (n === 5 ? ' ds-meter__track--5' : ''), el);
    k.track.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < n; i++) {
      var seg = make('span', 'ds-meter__seg', k.track);
      k.segs.push({ fill: make('span', 'ds-meter__fill', seg), over: make('span', 'ds-meter__over', seg) });
    }
    k.tick = make('span', 'ds-meter__tick', k.track);
    k.v = make('span', 'ds-meter__v', el);
    k.p = make('span', 'ds-meter__p', el);
    k.r = make('span', 'ds-meter__r', el);
    el.__dsMeter = k;
    return k;
  }
  function pct(f) { return (Math.round(f * 10000) / 100) + '%'; }

  function meter(el, m, opts) {
    if (!el) return;
    m = m || {};
    var model = m.model || pace({});
    var n = model.segs.length || 7;
    var compact = !!(opts && opts.compact);
    var k = meterParts(el, n, compact);
    putText(k.l, m.label || '');
    putText(k.s, m.short || '');
    for (var i = 0; i < n; i++) {
      var s = model.segs[i], d = k.segs[i];
      putStyle(d.fill, 'width', pct(s.fill));
      putStyle(d.over, 'left', pct(s.fill));
      putStyle(d.over, 'width', pct(s.over));
      putStyle(d.over, 'background', s.over > 0 && model.overColor ? model.overColor : '');
    }
    putHidden(k.tick, !model.tick);
    if (model.tick) {
      var at = Math.round((model.tick.seg + model.tick.at) * 10000) / 10000;
      putStyle(k.tick, 'left', 'calc((100% - ' + (n - 1) * 2 + 'px) / ' + n + ' * ' + at + ' + ' + model.tick.seg * 2 + 'px)');
    }
    // No sample at all (m.empty): the track is empty and there is no figure; unknown usage is not 0%.
    putText(k.v, m.empty ? '' : Math.round(model.used) + '%');
    putStyle(k.v, 'color', compact && model.ahead && !m.empty ? model.overColor : '');
    // Nor a pace: a collaborator with no token limit is not "under" anything.
    var word = m.empty ? '' : model.word;
    putText(k.p, word);
    putHidden(k.p, !word);
    putStyle(k.p, 'color', model.ahead ? model.overColor : '');
    putText(k.r, model.reset);
    putHidden(k.r, !(m.showReset && model.reset));
  }

  function lower(name) { return name ? name.charAt(0).toLowerCase() + name.slice(1) : ''; }
  // One meter in short, for a label: "week 70%, 19 ahead of pace", or "5 hours unknown" for a side the sample
  // does not have (m.empty), never "0%". Exported as meterLabel.
  function spoken(m) {
    if (m.empty) return lower(m.label) + ' unknown';
    var p = m.model;
    var r = p.known ? Math.round(p.gap) : 0;
    var word = !p.known ? '' : r >= 1 ? ', ' + r + ' ahead of pace' : r <= -1 ? ', ' + (-r) + ' under pace' : ', on pace';
    return lower(m.label) + ' ' + Math.round(p.used) + '%' + word;
  }

  function sideSentence(m, opts) {
    if (!m.empty) return paceSentence(m.label, m.model, opts);
    var parts = [m.label + ': not known yet'];
    var at = toMs(opts.updatedAt);
    if (at !== null) parts.push(agoText((typeof opts.now === 'number' ? opts.now : Date.now()) - at));
    if (opts.stale) parts.push(staleWords(opts));
    return parts.join('. ');
  }

  // The pair, one button: five hours, then the week. Its title is both sentences (when the sample was taken and
  // why it is stale said once, at the end); its label says the same in short.
  function meters(btn, pair, opts) {
    if (!btn) return;
    opts = opts || {};
    pair = pair || {};
    var compact = !!opts.compact;
    var k = btn.__dsMeters;
    if (!k) {
      while (btn.firstChild) btn.removeChild(btn.firstChild);
      k = btn.__dsMeters = {
        five: make('span', 'ds-meter', btn), week: make('span', 'ds-meter', btn),
        stale: make('span', 'ds-meter__stale', btn), none: make('span', 'ds-meters__none', btn),
      };
      k.stale.textContent = 'last known';
      k.none.textContent = 'Usage unavailable';
    }
    putClass(btn, 'ds-meters', true);
    putClass(btn, 'ds-meters--compact', compact);
    putClass(btn, 'is-stale', !!opts.stale && !opts.unavailable);
    // Never a sample: words on the desktop, two empty tracks on the phone.
    var empty = !!opts.unavailable;
    var five = empty || !pair.five ? { label: '5 hours', short: '5h', model: pace({ segments: 5 }), empty: true } : pair.five;
    var week = empty || !pair.week ? { label: 'Week', short: 'Wk', model: pace({ segments: 7 }), empty: true } : pair.week;
    putHidden(k.none, !(empty && !compact));
    putHidden(k.five, empty && !compact);
    putHidden(k.week, empty && !compact);
    meter(k.five, five, { compact: compact });
    meter(k.week, week, { compact: compact });
    var title, label;
    if (empty) {
      // Never a sample: the label is the words the desktop shows, with the reason (as Android's dsMetersLabel).
      title = opts.reason ? 'Usage unavailable: ' + opts.reason : 'Usage unavailable';
      label = title;
    } else {
      var last = { updatedAt: opts.updatedAt, stale: opts.stale, error: opts.error, now: opts.now };
      // A side the sample does not have says so: "5 hours: not known yet", never "0% used".
      title = sideSentence(five, { now: opts.now }) + '\n' + sideSentence(week, last);
      label = 'Usage: ' + spoken(five) + ', ' + spoken(week) + (opts.stale ? ', last known' : '');
    }
    put(btn, 'title', title, function (v) { btn.title = v; });
    put(btn, 'label', label, function (v) { btn.setAttribute('aria-label', v); });
  }

  // ─── Crop view: a square crop of a picture, for a project's own icon ───
  //
  //   var c = CrundiDS.crop(stage, fileOrUrl, { min: 32, out: 512, onChange })
  //   c.ready -> Promise (the picture loaded, or failed: rejected with the reason)
  //   c.blob() -> Promise<Blob>   c.untouched() -> boolean   c.zoom(z)   c.destroy()
  //
  // The stage is a .ds-crop__stage holding a .ds-crop__frame (made here if missing); the range is the
  // .ds-crop__zoom in the same .ds-crop. Drag moves, pinch, the wheel and the range zoom (1x to 8x), and the
  // picture always covers the frame. Moves are drawn in the handlers: no frame loop, nothing between moves.
  // The listeners live as long as the crop does; destroy() takes them away and lets go of the file.

  var ZOOM_MAX = 8;

  function crop(stage, src, opts) {
    opts = opts || {};
    var min = opts.min > 0 ? opts.min : 32, out = opts.out > 0 ? opts.out : 512;
    var root = stage.closest ? stage.closest('.ds-crop') : null;
    var range = root ? root.querySelector('.ds-crop__zoom') : null;
    var frame = stage.querySelector('.ds-crop__frame') || make('div', 'ds-crop__frame', stage);
    var img = stage.querySelector('.ds-crop__img');
    if (!img) { img = make('img', 'ds-crop__img'); stage.insertBefore(img, frame); }
    img.alt = '';
    img.draggable = false;
    if (!stage.hasAttribute('tabindex')) stage.tabIndex = 0;
    if (!stage.getAttribute('aria-label')) stage.setAttribute('aria-label', 'Picture to crop: arrow keys move it, plus and minus zoom');
    var file = typeof src === 'string' ? null : src;
    var url = file ? URL.createObjectURL(file) : src;
    var st = { nw: 0, nh: 0, cover: 1, z: 1, x: 0, y: 0, touched: false, gone: false };
    var pointers = {};

    // The frame's square, inside its border, in the stage's own coordinates (where the picture's translate is
    // counted from: the stage's padding box). Measured by layout (offset and client sizes), so a transform on an
    // opening dialog cannot skew it (F235). A frame that is not square (a stage squeezed narrower than it is high)
    // gives its largest centred square, so the crop is always the square the picture is held to cover, never a band
    // of nothing under it (F211). sx, sy: where the stage's padding box is on screen, for the pointer's sums.
    function box() {
      var s = stage.getBoundingClientRect();
      var w = frame.clientWidth, h = frame.clientHeight, side = Math.min(w, h);
      return {
        sx: s.left + (stage.clientLeft || 0), sy: s.top + (stage.clientTop || 0),
        fx: frame.offsetLeft + (frame.clientLeft || 0) + (w - side) / 2,
        fy: frame.offsetTop + (frame.clientTop || 0) + (h - side) / 2,
        fw: side,
      };
    }
    function scale() { return st.cover * st.z; }
    function hold() {
      var b = box(), S = scale();
      st.x = Math.min(b.fx, Math.max(b.fx + b.fw - st.nw * S, st.x));
      st.y = Math.min(b.fy, Math.max(b.fy + b.fw - st.nh * S, st.y));
    }
    function draw() {
      var S = scale();
      img.style.width = (st.nw * S) + 'px';
      img.style.height = (st.nh * S) + 'px';
      img.style.transform = 'translate(' + st.x + 'px, ' + st.y + 'px)';
      if (range && Number(range.value) !== st.z) range.value = String(Math.round(st.z * 100) / 100);
    }
    function changed() { st.touched = true; if (opts.onChange) opts.onChange(); }
    // A move counts only when the picture really moved: one held straight back (a square at 1x cannot move) leaves
    // it untouched, so its file still goes as it is (F193).
    function moved(x0, y0) { return Math.abs(st.x - x0) > 0.01 || Math.abs(st.y - y0) > 0.01; }
    // Zoom to z with the point (px, py) of the stage staying where it is.
    function zoomAt(z, px, py) {
      if (!seen) return;
      z = clamp(z, 1, ZOOM_MAX);
      if (z === st.z) return;
      var before = scale();
      st.z = z;
      var after = scale();
      st.x = px - (px - st.x) * after / before;
      st.y = py - (py - st.y) * after / before;
      hold();
      draw();
      changed();
    }
    function centre() { var b = box(); return [b.fx + b.fw / 2, b.fy + b.fw / 2]; }

    function down(e) {
      if (st.gone || !seen || (e.pointerType === 'mouse' && e.button !== 0)) return;
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      if (stage.setPointerCapture) { try { stage.setPointerCapture(e.pointerId); } catch (err) { /* the pointer is already gone */ } }
      stage.classList.add('is-active');
      e.preventDefault();
    }
    function move(e) {
      var p = pointers[e.pointerId];
      if (!p) return;
      var ids = Object.keys(pointers);
      if (ids.length === 1) {
        var x0 = st.x, y0 = st.y;
        st.x += e.clientX - p.x;
        st.y += e.clientY - p.y;
        p.x = e.clientX; p.y = e.clientY;
        hold();
        if (moved(x0, y0)) { draw(); changed(); }
        return;
      }
      // Two fingers: the zoom follows their distance, round the point between them.
      var other = pointers[ids[0] === String(e.pointerId) ? ids[1] : ids[0]];
      var d0 = Math.hypot(p.x - other.x, p.y - other.y);
      p.x = e.clientX; p.y = e.clientY;
      var d1 = Math.hypot(p.x - other.x, p.y - other.y);
      if (d0 > 0) {
        var b = box();
        zoomAt(st.z * d1 / d0, (p.x + other.x) / 2 - b.sx, (p.y + other.y) / 2 - b.sy);
      }
    }
    function up(e) {
      delete pointers[e.pointerId];
      if (!Object.keys(pointers).length) stage.classList.remove('is-active');
    }
    function wheel(e) {
      if (!seen) return;
      e.preventDefault();
      var b = box();
      zoomAt(st.z * Math.exp(-e.deltaY * 0.002), e.clientX - b.sx, e.clientY - b.sy);
    }
    function key(e) {
      if (!seen) return;
      var step = e.shiftKey ? 16 : 4, c = centre(), x0 = st.x, y0 = st.y;
      if (e.key === 'ArrowLeft') st.x -= step;
      else if (e.key === 'ArrowRight') st.x += step;
      else if (e.key === 'ArrowUp') st.y -= step;
      else if (e.key === 'ArrowDown') st.y += step;
      else if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomAt(st.z * 1.1, c[0], c[1]); return; }
      else if (e.key === '-') { e.preventDefault(); zoomAt(st.z / 1.1, c[0], c[1]); return; }
      else return;
      e.preventDefault();
      hold();
      if (moved(x0, y0)) { draw(); changed(); }
    }
    function slide() { var c = centre(); zoomAt(Number(range.value) || 1, c[0], c[1]); }
    // The stage can change size (a window crossing the phone width, a sheet that grows): the same part of the
    // picture stays in the frame, at the same zoom. Told by a ResizeObserver, never measured on a timer.
    var seen = null;
    function resized() {
      if (!st.nw) return;
      if (!seen) { layout(); return; }             // loaded while the stage had no size: lay it out now
      var b = box();
      if (!(b.fw > 0)) return;                      // hidden again: keep the place it had

      if (b.fw === seen.fw && b.fx === seen.fx && b.fy === seen.fy) return;
      var k = b.fw / seen.fw;
      st.cover = b.fw / Math.min(st.nw, st.nh);
      st.x = b.fx + (st.x - seen.fx) * k;
      st.y = b.fy + (st.y - seen.fy) * k;
      seen = b;
      hold();
      draw();
    }
    var watcher = window.ResizeObserver ? new window.ResizeObserver(resized) : null;
    if (watcher) watcher.observe(stage);

    stage.addEventListener('pointerdown', down);
    stage.addEventListener('pointermove', move);
    stage.addEventListener('pointerup', up);
    stage.addEventListener('pointercancel', up);
    stage.addEventListener('wheel', wheel, { passive: false });
    stage.addEventListener('keydown', key);
    if (range) {
      range.min = '1'; range.max = String(ZOOM_MAX); range.step = '0.01'; range.value = '1';
      range.addEventListener('input', slide);
    }

    // The first lay-out: the picture covers the frame, centred. A stage with no size yet (in a sheet that
    // is still hidden) waits for the ResizeObserver to say it has one; ready waits with it.
    var laidOut = null;
    function layout() {
      var b = box();
      if (!(b.fw > 0)) return;
      st.cover = b.fw / Math.min(st.nw, st.nh);
      st.z = 1;
      st.x = b.fx + (b.fw - st.nw * st.cover) / 2;
      st.y = b.fy + (b.fw - st.nh * st.cover) / 2;
      seen = b;
      draw();
      if (laidOut) { laidOut(); laidOut = null; }
    }
    var ready = new Promise(function (resolve, reject) {
      img.onload = function () {
        if (st.gone) return;
        // An SVG with no size of its own is drawn at the output size.
        st.nw = img.naturalWidth || out;
        st.nh = img.naturalHeight || out;
        laidOut = resolve;
        layout();
      };
      img.onerror = function () { reject(new Error('This picture could not be read')); };
    });
    img.src = url;

    function blob() {
      return ready.then(function () {
        // Square and left as it was: the file goes as it is, so an SVG or an ICO stays itself.
        if (file && !st.touched && st.nw === st.nh) return file;
        var b = box(), S = scale();
        if (!(b.fw > 0)) b = seen;                  // hidden since: the crop it had when last seen
        var side = b.fw / S;
        var size = Math.max(min, Math.min(out, Math.round(side)));
        var canvas = document.createElement('canvas');
        canvas.width = size; canvas.height = size;
        var g = canvas.getContext('2d');
        g.imageSmoothingQuality = 'high';
        g.drawImage(img, (b.fx - st.x) / S, (b.fy - st.y) / S, side, side, 0, 0, size, size);
        return new Promise(function (resolve, reject) {
          canvas.toBlob(function (bl) { if (bl) resolve(bl); else reject(new Error('The crop could not be made')); }, 'image/png');
        });
      });
    }

    function destroy() {
      if (st.gone) return;
      st.gone = true;
      stage.removeEventListener('pointerdown', down);
      stage.removeEventListener('pointermove', move);
      stage.removeEventListener('pointerup', up);
      stage.removeEventListener('pointercancel', up);
      stage.removeEventListener('wheel', wheel, { passive: false });
      stage.removeEventListener('keydown', key);
      if (range) range.removeEventListener('input', slide);
      if (watcher) watcher.disconnect();
      img.onload = img.onerror = null;
      if (file) URL.revokeObjectURL(url);
      pointers = {};
    }

    return {
      ready: ready,
      blob: blob,
      untouched: function () { return !st.touched; },
      zoom: function (z) { var c = centre(); zoomAt(z, c[0], c[1]); },
      destroy: destroy,
    };
  }

  // ─── Jump list: the keys of Ctrl K's list ───
  //
  //   var j = CrundiDS.jump(dialog, { items, empty, onGo, limit: 8 })
  //   j.open()  j.close()  j.refresh()  j.isOpen()  j.destroy()
  //   j.refresh({ keep: true })   draw again (new items arrived) and keep the item under the keyboard where it is
  //   j.select(id)                put the keyboard on the item whose id is id; false when it is not shown
  //
  // dialog: a .ds-jump holding a .ds-jump__bar and a .ds-jump__list. The bar holds the phone's Back
  //   (button.ds-ib.ds-jump__back data-ds-close, arrow-left, "Back": shown only under 640, where there is no Esc key
  //   and the sheet fills the screen) and the .ds-jump__field (its input is the query; its kbd.ds-kbd.ds-jump__esc
  //   data-ds-close "Esc" keycap is hidden under 640).
  // items: an array, or a function (query) -> array, of { group, title, meta, icon (a Node, cloned), pic, hay, id, ... };
  //   pic: { icon, letters } draws a project's picture (ds-pic--16) in place of the icon: its icon URL, or the letters;
  //   with an array the filter is here: every word of the query in the item's hay (or title), any case.
  // empty: what an empty query shows (an array, or a function returning one); items when left out.
  // onGo(item): Enter or a click. The list closes first, and focus goes back where it was.
  // Anything inside marked data-ds-close closes it: the phone's Back and the Esc keycap carry it.
  // Groups keep the order they first come in; each shows at most `limit`, then a "Show N more" item.
  // Up and Down move, Enter goes, Esc closes, a press outside closes. Listeners are on only while it is open.

  function jump(dialog, opts) {
    opts = opts || {};
    var field = dialog.querySelector('.ds-jump__field input, input.ds-field__input, input');
    var listEl = dialog.querySelector('.ds-jump__list');
    var limit = opts.limit > 0 ? opts.limit : 8;
    var open = false, back = null, shown = [], active = -1, wide = {}, seq = 0;
    var idBase = 'ds-jump-' + Math.random().toString(36).slice(2, 8);

    dialog.setAttribute('role', 'dialog');
    if (!dialog.getAttribute('aria-label')) dialog.setAttribute('aria-label', 'Jump to');
    // A press on a part of it that takes no focus of its own keeps focus in the dialog, not on the page behind.
    if (!dialog.hasAttribute('tabindex')) dialog.setAttribute('tabindex', '-1');
    listEl.setAttribute('role', 'listbox');
    listEl.id = listEl.id || idBase + '-list';
    field.setAttribute('role', 'combobox');
    field.setAttribute('aria-controls', listEl.id);
    field.setAttribute('aria-expanded', 'false');
    field.setAttribute('aria-autocomplete', 'list');
    field.autocomplete = 'off';
    field.spellcheck = false;

    function words(q) { return q.toLowerCase().split(/\s+/).filter(Boolean); }
    function source(q) {
      var src = !q && opts.empty ? opts.empty : opts.items;
      var list = typeof src === 'function' ? src(q) : src;
      list = Array.isArray(list) ? list : [];
      if (!q || typeof opts.items === 'function') return list;
      var w = words(q);
      return list.filter(function (it) {
        var hay = String(it.hay || it.title || '').toLowerCase();
        return w.every(function (x) { return hay.indexOf(x) >= 0; });
      });
    }

    function setActive(i) {
      var opts2 = listEl.querySelectorAll('.ds-jump__it');
      if (!opts2.length) { active = -1; field.removeAttribute('aria-activedescendant'); return; }
      active = (i + opts2.length) % opts2.length;
      for (var k = 0; k < opts2.length; k++) opts2[k].setAttribute('aria-selected', k === active ? 'true' : 'false');
      var el = opts2[active];
      field.setAttribute('aria-activedescendant', el.id);
      if (el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
    }

    function render() {
      var q = field.value.trim();
      var got = source(q);
      while (listEl.firstChild) listEl.removeChild(listEl.firstChild);
      shown = [];
      seq = 0;
      if (!got.length) {
        var none = make('div', 'ds-jump__empty', listEl);
        none.textContent = q ? 'Nothing matches “' + q + '”' : 'Nothing to jump to yet';
        setActive(-1);
        return;
      }
      var order = [], groups = {};
      got.forEach(function (it) {
        var g = it.group || '';
        if (!groups[g]) { groups[g] = []; order.push(g); }
        groups[g].push(it);
      });
      // Each group is a role=group inside the listbox, named by its heading, so a screen reader says which
      // group an option is in.
      order.forEach(function (g, gi) {
        var all = groups[g];
        var holder = listEl;
        if (g) {
          holder = make('div', '', listEl);
          holder.setAttribute('role', 'group');
          var head = make('div', 'ds-jump__group', holder);
          head.textContent = g;
          head.id = idBase + '-g' + gi;
          holder.setAttribute('aria-labelledby', head.id);
        }
        var cut = wide[g] ? all.length : Math.min(all.length, limit);
        for (var i = 0; i < cut; i++) item(all[i], holder);
        if (all.length > cut) item({ more: g, title: 'Show ' + (all.length - cut) + ' more' }, holder);
      });
      setActive(0);
    }

    function item(it, parent) {
      var el = make('div', 'ds-mi ds-jump__it', parent || listEl);
      el.id = idBase + '-o' + (seq++);
      el.setAttribute('role', 'option');
      el.setAttribute('aria-selected', 'false');
      if (it.pic) el.appendChild(picture(it.pic));
      else if (it.icon && it.icon.cloneNode) el.appendChild(it.icon.cloneNode(true));
      var t = make('span', 'ds-jump__t', el);
      t.textContent = it.title || '';
      if (it.meta) { var m = make('span', 'ds-jump__meta', el); m.textContent = it.meta; }
      el.__dsJump = it;
      shown.push(it);
    }

    // A project's own picture in place of the group's icon: ds-pic--16 with its icon (a URL), or its two letters,
    // which also stand in when the picture cannot be loaded.
    function picture(pic) {
      var p = make('span', 'ds-pic ds-pic--16');
      p.setAttribute('aria-hidden', 'true');
      var letters = String(pic.letters || '');
      if (pic.icon) {
        var im = make('img', 'ds-pic__img', p);
        im.setAttribute('alt', '');
        im.setAttribute('src', String(pic.icon));
        im.addEventListener('error', function () { if (im.parentNode) im.parentNode.removeChild(im); p.textContent = letters; });
      } else p.textContent = letters;
      return p;
    }

    function go(it) {
      if (!it) return;
      if (it.more !== undefined) {
        wide[it.more] = true;
        var keep = active;
        render();
        setActive(keep);
        field.focus();
        return;
      }
      close();
      if (opts.onGo) opts.onGo(it);
    }

    function onKey(e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setActive(active + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(active - 1); }
      else if (e.key === 'Enter') {
        e.preventDefault();
        var el = listEl.querySelectorAll('.ds-jump__it')[active];
        if (el) go(el.__dsJump);
      } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === 'Tab') e.preventDefault();      // the field is the one place keys go while it is open
    }
    // The keys are the dialog's, so Esc closes it wherever focus is inside (the field, Back, a heading clicked).
    function onInput() { wide = {}; render(); }
    // A click on an item goes there; one on anything marked data-ds-close (the phone's Back, the Esc keycap) closes.
    function onClick(e) {
      var t = e.target && e.target.closest ? e.target : null;
      if (!t) return;
      var el = t.closest('.ds-jump__it');
      if (el && listEl.contains(el)) { go(el.__dsJump); return; }
      var shut = t.closest('[data-ds-close]');
      if (shut && dialog.contains(shut)) { close(); return; }
      // A click on a heading or the list's empty part leaves the keys in the field, where typing goes on.
      if (open && !t.closest('button, a, input, textarea, select')) field.focus({ preventScroll: true });
    }
    // The pointer over an item makes it the one Enter takes, as the arrow keys do (no scrolling: it is in view).
    function onMove(e) {
      var el = e.target && e.target.closest ? e.target.closest('.ds-jump__it') : null;
      if (!el || !listEl.contains(el)) return;
      var all = Array.prototype.slice.call(listEl.querySelectorAll('.ds-jump__it'));
      var i = all.indexOf(el);
      if (i === active) return;
      active = i;
      all.forEach(function (o, k) { o.setAttribute('aria-selected', k === i ? 'true' : 'false'); });
      field.setAttribute('aria-activedescendant', el.id);
    }
    function onOutside(e) { if (!dialog.contains(e.target)) close(false); }

    function openIt() {
      if (open) { field.focus(); field.select(); return; }
      open = true;
      back = document.activeElement;
      if (dialog.parentNode !== document.body) document.body.appendChild(dialog);
      dialog.classList.add('ds');
      dialog.setAttribute('aria-modal', 'true');       // the keys stay in its field while it is open
      dialog.hidden = false;
      dialog.classList.add('is-open');
      field.setAttribute('aria-expanded', 'true');
      field.value = '';
      wide = {};
      render();
      dialog.addEventListener('keydown', onKey);
      field.addEventListener('input', onInput);
      dialog.addEventListener('click', onClick);
      listEl.addEventListener('pointermove', onMove);
      document.addEventListener('pointerdown', onOutside, true);
      field.focus();
    }
    function close(giveBackFocus) {
      if (!open) return;
      open = false;
      dialog.classList.remove('is-open');
      dialog.removeAttribute('aria-modal');
      dialog.hidden = true;
      field.setAttribute('aria-expanded', 'false');
      field.removeAttribute('aria-activedescendant');
      dialog.removeEventListener('keydown', onKey);
      field.removeEventListener('input', onInput);
      dialog.removeEventListener('click', onClick);
      listEl.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerdown', onOutside, true);
      if (giveBackFocus !== false && back && document.contains(back) && back.focus) back.focus();
      back = null;
    }

    // Which item is which across a redraw: its id when it has one, else its group and title.
    function keyOf(it) {
      if (!it) return null;
      if (it.id !== undefined && it.id !== null) return 'id:' + it.id;
      return (it.more !== undefined ? 'more:' + it.more : 'g:' + (it.group || '')) + '|' + (it.title || '');
    }
    function selectWhere(test) {
      var all = listEl.querySelectorAll('.ds-jump__it');
      for (var i = 0; i < all.length; i++) if (test(all[i].__dsJump)) { setActive(i); return true; }
      return false;
    }

    return {
      open: openIt,
      close: function () { close(); },
      refresh: function (o) {
        if (!open) return;
        var el = listEl.querySelectorAll('.ds-jump__it')[active];
        var k = o && o.keep && el ? keyOf(el.__dsJump) : null;
        render();
        if (k) selectWhere(function (it) { return keyOf(it) === k; });
      },
      select: function (id) { return open ? selectWhere(function (it) { return !!it && it.id === id; }) : false; },
      isOpen: function () { return open; },
      destroy: function () { close(false); },
    };
  }

  // ═══ Phase 3: the chat panel's shared pieces (docs/build/redesign-3.md, 1.1) ═══

  // ─── Icons from the one set ───
  //
  //   CrundiDS.ic(name, cls) -> the same markup as the page's own ic(): '' for a name the set does not have.
  //   The set is window.CRUNDI_ICONS, which /vendor/crundi-icons.js sets from the page's ICON_PATHS, so a vendor
  //   script draws the icons the page draws. A string to put in markup: nothing is written here.

  function ic(name, cls) {
    var set = window.CRUNDI_ICONS;
    var p = set && Object.prototype.hasOwnProperty.call(set, name) ? set[name] : '';
    if (!p || typeof p !== 'string') return '';
    var extra = cls ? String(cls).replace(/[^\w -]/g, '').trim() : '';
    return '<svg class="ic' + (extra ? ' ' + extra : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>';
  }

  // ─── A chat's own icon (I4) ───
  //
  //   CrundiDS.chatIcon({ name, color }, size) -> '<span class="ds-chic ds-chic--15">…</span>', or '' when the chat has
  //   no icon (or one the set does not draw). size 13, 15 (the default) or 20. The icon is in the text's own colour;
  //   a colour is drawn only when it is one of the six tints (O8), by its name or its value.

  var TINTS = { indigo: '#8b8ef5', sky: '#38bdf8', violet: '#c084fc', teal: '#2dd4bf', rose: '#f472b6', slate: '#a2a4ac' };
  function tintOf(color) {
    var c = String(color || '').toLowerCase();
    if (!c) return '';
    if (Object.prototype.hasOwnProperty.call(TINTS, c)) return c;
    for (var k in TINTS) if (TINTS[k] === c) return k;
    return '';
  }
  function chatIcon(icon, size) {
    if (!icon || !icon.name) return '';
    var svg = ic(icon.name);
    if (!svg) return '';
    var sz = size === 13 || size === 20 ? size : 15;
    var tint = tintOf(icon.color);
    return '<span class="ds-chic ds-chic--' + sz + (tint ? ' ds-chic--' + tint : '') + '">' + svg + '</span>';
  }

  // ─── Day markers (D17; Android: ChatDays.label; both held to scripts/fixtures/chat-days.json) ───
  //
  //   CrundiDS.dayLabel(atMs, nowMs) -> the marker before the first message of a local day: "Today", "Yesterday",
  //   the weekday within six days ("Monday"), else "Mon 14 Dec", or "14 Dec 2025" when not this year. Days are
  //   counted between the two local midnights, so a message at 23:59 yesterday is "Yesterday" at 00:01. A time
  //   after now on a later day reads as a date. '' for a time that is not one. Pure: now is the clock only when
  //   left out.

  var DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function dayLabel(atMs, nowMs) {
    var a = toMs(atMs), n = nowMs === undefined || nowMs === null ? Date.now() : toMs(nowMs);
    if (a === null || n === null) return '';
    var at = new Date(a), now = new Date(n);
    var a0 = new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime();
    var n0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    var days = Math.round((n0 - a0) / MS_DAY);           // round: a day across a clock change is 23 or 25 hours
    if (days === 0) return 'Today';
    if (days === 1) return 'Yesterday';
    if (days > 1 && days < 7) return DAY_NAMES[at.getDay()];
    if (at.getFullYear() !== now.getFullYear()) return at.getDate() + ' ' + MONTHS[at.getMonth()] + ' ' + at.getFullYear();
    return DAY_NAMES[at.getDay()].slice(0, 3) + ' ' + at.getDate() + ' ' + MONTHS[at.getMonth()];
  }

  // ─── Code's colours in a CodeMirror editor (a file's, a note's code block) ───
  // The categorical palette's (0.3): the one place besides charts and the graph's lanes. CM: window.CM. -> an extension.
  function codeLook(CM) {
    var t = CM.tags;
    return CM.syntaxHighlighting(CM.HighlightStyle.define([
      { tag: [t.keyword, t.modifier, t.self, t.operatorKeyword, t.null, t.bool, t.definitionKeyword, t.moduleKeyword, t.controlKeyword], color: 'var(--series-5)' },
      { tag: [t.string, t.special(t.string), t.regexp, t.inserted, t.attributeValue], color: 'var(--series-7)' },
      { tag: [t.number, t.atom, t.constant(t.name), t.standard(t.name), t.color, t.escape, t.changed], color: 'var(--series-2)' },
      { tag: [t.function(t.variableName), t.function(t.propertyName), t.labelName, t.macroName], color: 'var(--series-1)' },
      { tag: [t.typeName, t.namespace, t.annotation], color: 'var(--series-3)' },
      { tag: [t.tagName, t.deleted, t.heading], color: 'var(--series-8)' },
      { tag: [t.attributeName], color: 'var(--series-6)' },
      { tag: [t.propertyName, t.definition(t.propertyName), t.variableName, t.className, t.name], color: 'var(--t1)' },
      { tag: [t.operator, t.separator, t.punctuation], color: 'var(--t1)' },
      { tag: [t.comment, t.meta, t.processingInstruction, t.quote], color: 'var(--t3)' },
      { tag: [t.link, t.url], color: 'var(--series-1)', textDecoration: 'underline' },
      { tag: t.heading, fontWeight: '500' },
      { tag: t.strong, fontWeight: '500' },
      { tag: t.emphasis, fontStyle: 'italic' },
      { tag: t.strikethrough, textDecoration: 'line-through' },
      { tag: t.invalid, color: 'var(--bad)' },
    ]));
  }

  // ─── Dates (ruling 29; Android: DsDates) ───
  //   CrundiDS.dateText(at, { now, clock, today }) -> today "14:02", else "20 Dec, 14:02", with the year only when it is not this
  //   one ("20 Dec 2025, 14:02"). clock false: the day alone ("20 Dec"). today: the day also when it is today. at: ms or ISO.
  function dateText(at, o) {
    o = o || {};
    var a = toMs(at);
    if (a === null) return '';
    var d = new Date(a), n = new Date(o.now === undefined ? Date.now() : toMs(o.now));
    var clock = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
    if (o.clock !== false && !o.today && d.toDateString() === n.toDateString()) return clock;
    return d.getDate() + ' ' + MONTHS[d.getMonth()] + (o.year === false || d.getFullYear() === n.getFullYear() ? '' : ' ' + d.getFullYear()) + (o.clock === false ? '' : ', ' + clock);
  }

  // ─── A line diff (D22; Android: ChatDiff.lines; both held to scripts/fixtures/chat-diff.json) ───
  //
  //   CrundiDS.lineDiff(a, b, { max }) -> { lines: [{ k, t }], add, del, total, more }
  //   k is ' ' (the same), '-' (only in a) or '+' (only in b); t the line without its end. Line ends are \n, \r\n or
  //   \r; one at the very end makes no empty last line; '' is no lines (a Write's a). The common head and tail are
  //   the same lines; between them the longest common subsequence of whole lines, walked from the start: on a tie a
  //   removal comes before an addition. Where the part between is over a million cells (its two lengths multiplied)
  //   it is all removed, then all added. add and del count the whole diff; lines holds the first max of it (400 by
  //   default; Infinity for all), more how many are left out.

  var DIFF_CELLS = 1000000;
  function diffLines(s) {
    s = String(s === null || s === undefined ? '' : s).replace(/\r\n?/g, '\n');
    if (!s) return [];
    var l = s.split('\n');
    if (l[l.length - 1] === '') l.pop();
    return l;
  }
  function lineDiff(a, b, opts) {
    var max = opts && opts.max !== undefined && opts.max !== null ? Number(opts.max) : 400;
    if (!(max >= 0)) max = 400;
    var A = diffLines(a), B = diffLines(b), out = [], i, j;
    var head = 0;
    while (head < A.length && head < B.length && A[head] === B[head]) head++;
    var tail = 0;
    while (tail < A.length - head && tail < B.length - head && A[A.length - 1 - tail] === B[B.length - 1 - tail]) tail++;
    for (i = 0; i < head; i++) out.push({ k: ' ', t: A[i] });
    var x = A.slice(head, A.length - tail), y = B.slice(head, B.length - tail);
    var n = x.length, m = y.length;
    i = 0; j = 0;
    if (n && m && n * m <= DIFF_CELLS) {
      // L[i][j]: the longest common run of x[i..] and y[j..], one flat table (n + 1) × (m + 1).
      var w = m + 1, L = new Uint32Array((n + 1) * w);
      for (var r = n - 1; r >= 0; r--) {
        for (var c = m - 1; c >= 0; c--) {
          L[r * w + c] = x[r] === y[c] ? L[(r + 1) * w + c + 1] + 1 : Math.max(L[(r + 1) * w + c], L[r * w + c + 1]);
        }
      }
      while (i < n && j < m) {
        if (x[i] === y[j]) { out.push({ k: ' ', t: x[i] }); i++; j++; }
        else if (L[(i + 1) * w + j] >= L[i * w + j + 1]) { out.push({ k: '-', t: x[i] }); i++; }
        else { out.push({ k: '+', t: y[j] }); j++; }
      }
    }
    for (; i < n; i++) out.push({ k: '-', t: x[i] });
    for (; j < m; j++) out.push({ k: '+', t: y[j] });
    for (i = A.length - tail; i < A.length; i++) out.push({ k: ' ', t: A[i] });
    var add = 0, del = 0;
    for (i = 0; i < out.length; i++) { if (out[i].k === '+') add++; else if (out[i].k === '-') del++; }
    var shown = out.length > max ? out.slice(0, max) : out;
    return { lines: shown, add: add, del: del, total: out.length, more: out.length - shown.length };
  }

  // ─── An upload that failed, in one line (3.3.6, U3; Android: UploadWords.line; both held to scripts/fixtures/upload-error.json) ───
  //
  //   CrundiDS.uploadError(name, err) -> "Could not upload Screenshot.jpg: <why>", the reason said once.
  //   err: an HTTP status (a number), the server's message (a string), an Error (a TypeError is a fetch that never
  //   reached the server), or { status, message | error, offline, code: 'no-project' }. In this order: no project;
  //   no connection; 5xx; 413; 401 or 403; else the server's own message, its first sentence, without its full stop,
  //   any "Could not upload …:" or "Upload failed:" it starts with taken off so the reason is not said twice.

  // A fetch that never reached the server says so in the browser's own words ("Failed to fetch", "Load failed"): never shown.
  // Both pages' apiFetch throw this instead (still a TypeError, which is how the callers tell it), in Android's words (ErrorWords.OFFLINE).
  var OFFLINE = 'The server cannot be reached. Check the connection and try again.';
  function unreached(err) {
    if (err && err.name && err.name !== 'TypeError' && err.name !== 'NetworkError') return err;
    var e = new TypeError(OFFLINE);
    e.offline = true;
    return e;
  }

  var NO_CONNECTION = /server cannot be reached|failed to fetch|networkerror|network error|network request failed|load failed|err_internet_disconnected|err_network|offline|timed out|timeout/i;
  function firstSentence(s) {
    s = String(s || '').replace(/\s+/g, ' ').trim();
    var m = /^(.*?[.!?])(?:\s|$)/.exec(s);
    return (m ? m[1] : s).replace(/[.]+$/, '').trim();
  }
  function uploadError(name, err) {
    var who = name ? String(name) : 'the file';
    var head = 'Could not upload ' + who + ': ';
    var e = err;
    if (typeof e === 'number') e = { status: e };
    else if (typeof e === 'string') e = { message: e };
    else if (!e || typeof e !== 'object') e = {};
    var status = Number(e.status) || 0;
    var msg = String(e.message || e.error || '');
    if (e.code === 'no-project' || e.noProject) return head + 'this chat has no project';
    // The server answered (a status, or an answer's body: { ok: false }): never "cannot be reached" then (F47).
    var answered = status > 0 || e.ok === false || !!e.answered;
    if (e.offline || (!answered && (e.name === 'TypeError' || NO_CONNECTION.test(msg) || !msg))) return head + 'the server cannot be reached. Check the connection and try again';
    if (status >= 500) return head + 'the server had a problem (' + status + '). Try again';
    if (status === 413) return head + 'the file is too large for the server';
    if (status === 401 || status === 403) return head + 'you are signed out. Sign in again';
    var said = msg;
    for (var k = 0; k < 3; k++) said = said.replace(/^\s*(?:could not upload[^:]*:|upload failed:?|error:)\s*/i, '');
    said = firstSentence(said);
    if (!said) return head + 'the server refused it' + (status ? ' (' + status + ')' : '');
    if (/^[A-Z][a-z]/.test(said)) said = said.charAt(0).toLowerCase() + said.slice(1);
    return head + said;
  }

  // ─── The context meter (3.6; Android: DsContextMeter) ───
  //
  //   CrundiDS.ctx(el, { tokens, window, compactAt, long }) draws the meter in el (ds-ctx): a bar filled to
  //   tokens / window (--warn past 100k), a tick at compactAt, and the figure, "136.0k", or "136.0k of 1M" with long
  //   (a sheet row). Its title and label: "Context: 136.0k of 1M, auto-compact at 400k". No window known: the figure
  //   alone. tokens null or left out: the meter is hidden. Built once, then it writes only what changed.

  var HEAVY_TOKENS = 100000;
  // A count: "850", "136.0k", "1.2M" (Android's DsContext.used, the same cut-offs).
  function tokText(n) {
    n = Math.max(0, Math.round(Number(n) || 0));
    if (n < 1000) return String(n);
    if (n < 1000000) return (n / 1000).toFixed(1) + 'k';
    return (n / 1000000).toFixed(1) + 'M';
  }
  // A size or a point: "1M", "1.5M", "400k", "200k" (Android's DsContext.size: whole thousands, one decimal of millions).
  function tokRound(n) {
    n = Math.max(0, Math.round(Number(n) || 0));
    if (n >= 1000000) { var mm = Math.round(n / 100000) / 10; return (mm % 1 ? mm.toFixed(1) : String(mm)) + 'M'; }
    if (n >= 1000) return Math.round(n / 1000) + 'k';
    return String(n);
  }
  function ctx(el, o) {
    if (!el) return;
    o = o || {};
    var long = !!o.long;
    var k = el.__dsCtx;
    if (!k || k.long !== long) {
      while (el.firstChild) el.removeChild(el.firstChild);
      el.className = 'ds-ctx' + (long ? ' ds-ctx--long' : '');
      el.setAttribute('role', 'img');
      k = { long: long };
      k.bar = make('span', 'ds-ctx__bar', el);
      k.bar.setAttribute('aria-hidden', 'true');
      k.fill = make('span', 'ds-ctx__fill', k.bar);
      k.tick = make('span', 'ds-ctx__tick', k.bar);
      k.v = make('span', 'ds-ctx__v', el);
      k.v.setAttribute('aria-hidden', 'true');
      el.__dsPut = {};
      el.__dsCtx = k;
    }
    var none = o.tokens === null || o.tokens === undefined || !isFinite(Number(o.tokens));
    putHidden(el, none);
    if (none) return;
    var tokens = Math.max(0, Number(o.tokens)), win = Number(o.window) || 0, at = Number(o.compactAt) || 0;
    var known = win > 0;
    var marked = known && at > 0 && at <= win;
    putHidden(k.bar, !known);
    putStyle(k.fill, 'width', known ? pct(Math.min(1, tokens / win)) : '0%');
    putHidden(k.tick, !marked);
    putStyle(k.tick, 'left', marked ? pct(at / win) : '0%');
    putClass(el, 'is-heavy', tokens > HEAVY_TOKENS);
    putText(k.v, tokText(tokens) + (long && known ? ' of ' + tokRound(win) : ''));
    var title = 'Context: ' + tokText(tokens) + (known ? ' of ' + tokRound(win) : '') + (marked ? ', auto-compact at ' + tokRound(at) : '');
    put(el, 'title', title, function (t) { el.setAttribute('title', t); el.setAttribute('aria-label', t); });
  }

  // ─── Token gauge (redesign-4.md 1.1; Android: DsGauge; both held to scripts/fixtures/token-gauge.json) ───
  //
  //   CrundiDS.gaugeModel({ tokens, window, compactAt, modelName }) -> { free, cells, on, warn, tick100, tickAc, head, of, sentence }
  //   Pure. A known window: 40 cells across it; cell i spans [i·W/40, (i+1)·W/40), is on when tokens pass its start and
  //   warn when on and its end is past 100k (HEAVY_TOKENS). tick100 and tickAc are shares of the cells' width (four
  //   decimals), null when not drawn: 100k when it is inside the window, the auto-compact point when 0 < it <= W.
  //   No window (free): one cell per 10k, at least one, as wide as a cell of the 40, wrapping with no limit; warn past
  //   the tenth; the 100k tick after the tenth (0.25 of the row); no auto-compact tick.
  //   head "123.9k" (the meter's figure); of "of 1M, Opus 5.5", "of 1M" with no name, the name alone with no window;
  //   sentence "123.9k tokens of 1M, Opus 5.5. Long from 100k. Auto-compact at 367k" (parts left out when not drawn).
  //
  //   CrundiDS.gauge(el, { tokens, window, compactAt, modelName, mode }) draws it in el (ds-gauge): mode 'row' leaves
  //   the head out (the caller shows the figure). Built once per number of cells, then only what changed is written.
  //   Nothing in it moves.

  var GAUGE_CELLS = 40, FREE_CELL = 10000;
  function share(x) { return Math.round(x * 10000) / 10000; }
  function gaugeModel(o) {
    o = o || {};
    var tokens = Math.max(0, Math.round(Number(o.tokens) || 0));
    var W = Math.max(0, Math.round(Number(o.window) || 0)), at = Math.max(0, Math.round(Number(o.compactAt) || 0));
    var name = o.modelName ? String(o.modelName) : '';
    var m = { free: !(W > 0), cells: 0, on: 0, warn: 0, tick100: null, tickAc: null, head: tokText(tokens), of: '', sentence: '' };
    var i;
    if (!m.free) {
      m.cells = GAUGE_CELLS;
      for (i = 0; i < GAUGE_CELLS; i++) {
        if (tokens * GAUGE_CELLS > i * W) { m.on++; if ((i + 1) * W > GAUGE_CELLS * HEAVY_TOKENS) m.warn++; }
      }
      if (HEAVY_TOKENS <= W) m.tick100 = share(HEAVY_TOKENS / W);
      if (at > 0 && at <= W) m.tickAc = share(at / W);
      m.of = 'of ' + tokRound(W) + (name ? ', ' + name : '');
    } else {
      m.cells = Math.max(1, Math.ceil(tokens / FREE_CELL));
      m.on = tokens > 0 ? m.cells : 0;
      m.warn = Math.max(0, m.on - HEAVY_TOKENS / FREE_CELL);
      m.tick100 = share(HEAVY_TOKENS / FREE_CELL / GAUGE_CELLS);
      m.of = name;
    }
    var parts = [m.head + ' tokens' + (m.free ? (name ? ', ' + name : '') : ' ' + m.of)];
    if (m.tick100 !== null) parts.push('Long from ' + tokRound(HEAVY_TOKENS));
    if (m.tickAc !== null) parts.push('Auto-compact at ' + tokRound(at));
    m.sentence = parts.join('. ');
    return m;
  }
  function gauge(el, o) {
    if (!el) return;
    o = o || {};
    var m = gaugeModel(o);
    var row = o.mode === 'row';
    var k = el.__dsGauge;
    if (!k || k.row !== row || k.n !== m.cells) {
      while (el.firstChild) el.removeChild(el.firstChild);
      el.__dsPut = {};
      el.setAttribute('role', 'img');
      k = { row: row, n: m.cells, cells: [] };
      if (!row) {
        k.head = make('span', 'ds-gauge__head', el);
        k.head.setAttribute('aria-hidden', 'true');
        k.n1 = make('span', 'ds-gauge__n', k.head);
        k.u = make('span', 'ds-gauge__u', k.head);
        k.u.textContent = 'tokens';
        k.of = make('span', 'ds-gauge__of', k.head);
      }
      k.box = make('span', 'ds-gauge__cells', el);
      k.box.setAttribute('aria-hidden', 'true');
      for (var i = 0; i < m.cells; i++) k.cells.push(make('span', 'ds-gauge__cell', k.box));
      k.t100 = make('span', 'ds-gauge__tick', k.box);
      k.tac = make('span', 'ds-gauge__tick ds-gauge__tick--ac', k.box);
      el.__dsGauge = k;
    }
    putClass(el, 'ds-gauge', true);
    putClass(el, 'ds-gauge--free', m.free);
    putClass(el, 'ds-gauge--row', row);
    if (!row) { putText(k.n1, m.head); putText(k.of, m.of); putHidden(k.of, !m.of); }
    for (var c = 0; c < k.cells.length; c++) {
      putClass(k.cells[c], 'is-on', c < m.on);
      putClass(k.cells[c], 'is-warn', c < m.on && (m.free ? c >= HEAVY_TOKENS / FREE_CELL : c >= m.on - m.warn));
    }
    putHidden(k.t100, m.tick100 === null);
    putStyle(k.t100, 'left', m.tick100 === null ? '0%' : pct(m.tick100));
    putHidden(k.tac, m.tickAc === null);
    putStyle(k.tac, 'left', m.tickAc === null ? '0%' : pct(m.tickAc));
    put(el, 'title', m.sentence, function (t) { el.setAttribute('title', t); el.setAttribute('aria-label', t); });
  }

  // ─── Parked card (redesign-4.md 1.2; Android: ParkedCardModel, DsParkedCard; held to scripts/fixtures/parked-card.json) ───
  //
  //   CrundiDS.parkedModel(row, nowMs) -> { kind, why, when, what, gauge, long, lead, note, primary, actions, peek, strip }
  //   Pure, from a parked row of the state broadcast (or GET /api/panes/<id>). kind 'chat', 'terminal' or 'shell';
  //   why: "Closed while idle", "Closed", "Closed when Crundi restarted"; when: "just now", "5 minutes ago",
  //   "3 hours ago", "yesterday", "3 days ago", then "14 Dec" ("14 Dec 2025" another year), worked out when drawn;
  //   what: what Resume does, one line. gauge { tokens, window, compactAt, modelName } from the row's gauge (an older
  //   server: its tokens alone, so no window), null for a shell or with no conversation. long 'tokens' or '' (size
  //   only, O2: the row's long.tokens, else heavy, else past 100k); lead "A long conversation", note the rest of it.
  //   primary 'compact' for a long chat, else 'resume'; actions: a chat with a conversation resume, compact, new; a
  //   Claude terminal with one resume, new; else resume. peek: a chat with a conversation. strip: the peek strip's words.
  //
  //   CrundiDS.parkedCard(el, model, on) draws the card in el (ds-card ds-pk). model may also carry busy ('resume',
  //   'compact' or 'new': that button shows the spinner and its echo, the others are dead) and error (the server's
  //   words in the alert line under the buttons). on: { act(mode, button), peek(button), dismiss() }. Redrawn with
  //   the same model it writes nothing.
  //   CrundiDS.peekStrip(el, model, on) the strip above the composer while peeking: { hide(button) }.

  var PK_WHY = { idle: 'Closed while idle', manual: 'Closed' };
  var PK_LABEL = { resume: 'Resume', compact: 'Compact and resume', 'new': 'New session' };
  var PK_BUSY = { resume: 'Resuming…', compact: 'Compacting…', 'new': 'Starting…' };
  var PK_LEAD = 'A long conversation';
  var PK_NOTE_CHAT = '. Resuming reloads all of it on every turn. Compacting summarises it once, so later turns stay small.';
  var PK_NOTE_TERM = '. Resuming reloads all of it on every turn.';
  function agoWords(atMs, nowMs) {
    var a = toMs(atMs), n = nowMs === undefined || nowMs === null ? Date.now() : toMs(nowMs);
    if (!a || n === null) return '';
    var ms = n - a;
    if (ms < MS_MIN) return 'just now';
    if (ms < MS_HOUR) return plural(Math.floor(ms / MS_MIN), 'minute') + ' ago';
    if (ms < MS_DAY) return plural(Math.floor(ms / MS_HOUR), 'hour') + ' ago';
    var at = new Date(a), now = new Date(n);
    var days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime()) / MS_DAY);
    if (days <= 1) return 'yesterday';
    if (days < 7) return days + ' days ago';
    return at.getDate() + ' ' + MONTHS[at.getMonth()] + (at.getFullYear() !== now.getFullYear() ? ' ' + at.getFullYear() : '');
  }
  function parkedModel(row, nowMs) {
    row = row || {};
    var kind = row.paneKind === 'ui' ? 'chat' : row.shellOnly ? 'shell' : 'terminal';
    var conv = kind !== 'shell' && !!row.hasSession;
    var m = { kind: kind, why: PK_WHY[row.reason] || 'Closed when Crundi restarted', when: agoWords(row.parkedAt, nowMs), what: '', gauge: null, long: '', lead: '', note: '', primary: 'resume', actions: ['resume'], peek: false, strip: '' };
    m.what = kind === 'chat' ? (conv ? 'Resume picks up this conversation' : 'Resume starts a new conversation')
      : kind === 'shell' ? 'Resume opens a new shell in the same folder'
      : (conv ? 'Resume picks up this conversation in the terminal' : 'Resume starts a new Claude session');
    var g = row.gauge;
    if (conv && g && typeof g === 'object' && isFinite(Number(g.tokens))) {
      m.gauge = { tokens: Math.max(0, Math.round(Number(g.tokens))), window: Math.max(0, Math.round(Number(g.window) || 0)), compactAt: Math.max(0, Math.round(Number(g.compactAt) || 0)), modelName: g.modelName ? String(g.modelName) : '' };
    } else if (conv && Number(row.tokens) > 0) {
      m.gauge = { tokens: Math.round(Number(row.tokens)), window: 0, compactAt: 0, modelName: '' };
    }
    var long = conv && (row.long && typeof row.long === 'object' ? !!row.long.tokens : row.heavy !== undefined ? !!row.heavy : !!(m.gauge && m.gauge.tokens > HEAVY_TOKENS));
    if (long) {
      m.long = 'tokens';
      m.lead = PK_LEAD;
      m.note = kind === 'chat' ? PK_NOTE_CHAT : PK_NOTE_TERM;
    }
    if (conv && kind === 'chat') { m.actions = ['resume', 'compact', 'new']; m.peek = true; if (long) m.primary = 'compact'; }
    else if (conv) m.actions = ['resume', 'new'];
    m.strip = m.why + (m.when ? ' · ' + m.when : '');
    return m;
  }
  // An icon of the set as nodes (this script writes no HTML): the set's markup is flat, self-closing shapes.
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var SVG_ATTRS = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' };
  function icInto(parent, name, cls) {
    var set = window.CRUNDI_ICONS;
    var p = set && Object.prototype.hasOwnProperty.call(set, name) ? set[name] : '';
    if (!p || typeof p !== 'string' || !document.createElementNS) return;
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'ic' + (cls ? ' ' + cls : ''));
    for (var a in SVG_ATTRS) svg.setAttribute(a, SVG_ATTRS[a]);
    var shape = /<([a-zA-Z]+)((?:\s+[a-zA-Z][a-zA-Z0-9:-]*="[^"]*")*)\s*\/?>/g, attr = /([a-zA-Z][a-zA-Z0-9:-]*)="([^"]*)"/g, m, n;
    while ((m = shape.exec(p))) {
      var node = document.createElementNS(SVG_NS, m[1]);
      attr.lastIndex = 0;
      while ((n = attr.exec(m[2]))) node.setAttribute(n[1], n[2]);
      svg.appendChild(node);
    }
    parent.appendChild(svg);
  }
  function pkButton(parent, act, cls, label, icon, title) {
    var b = make('button', 'ds-btn ds-btn--sm' + (cls ? ' ' + cls : ''), parent);
    b.setAttribute('type', 'button');
    b.setAttribute('data-pk', act);
    if (title) b.setAttribute('title', title);
    if (icon) icInto(b, icon);
    var sp = make('span', 'ds-spin', b);
    sp.setAttribute('aria-hidden', 'true');
    var t = make('span', 'ds-pk__bt', b);
    t.textContent = label;
    return { b: b, t: t };
  }
  function pkClick(e) {
    var host = this, k = host.__dsPk;
    var t = e.target && e.target.closest ? e.target.closest('[data-pk]') : null;
    if (!k || !t || !host.contains(t) || t.disabled || t.getAttribute('aria-busy') === 'true') return;
    var act = t.getAttribute('data-pk'), on = k.on || {};
    if (act === 'peek') { if (on.peek) on.peek(t); return; }
    if (act === 'hide') { if (on.hide) on.hide(t); return; }
    if (act === 'dismiss') { putHidden(k.alert, true); if (on.dismiss) on.dismiss(); return; }
    if (on.act) on.act(act, t);
  }
  function listenOnce(el, key) {
    if (el[key]) return;
    el[key] = true;
    el.addEventListener('click', pkClick);
  }
  function parkedCard(el, model, on) {
    if (!el || !model) return;
    var m = model;
    var shape = [m.kind, m.peek, m.actions.join(','), m.primary, !!m.gauge, !!m.long].join('|');
    var k = el.__dsPk;
    if (!k || k.shape !== shape) {
      if (k && k.ro) k.ro.disconnect();
      for (var f = el.firstChild; f; f = el.firstChild) el.removeChild(f);
      el.__dsPut = {};
      // In the design system's scope wherever it is drawn (its figures in Geist Mono, not the page's older --mono).
      var cls = ['ds', 'ds-card', 'ds-pk'];
      for (var c = 0; c < cls.length; c++) if (!el.classList.contains(cls[c])) el.classList.toggle(cls[c], true);
      el.setAttribute('role', 'group');
      k = { shape: shape, btn: {} };
      var head = make('div', 'ds-pk__head', el);
      var dot = make('span', 'ds-dot ds-dot--parked', head);
      dot.setAttribute('aria-hidden', 'true');
      k.why = make('span', 'ds-pk__why', head);
      // The when shows whole or not at all (its box is one line high and its words wrap out of sight), never cut.
      var whenBox = make('span', 'ds-pk__when', head);
      k.whenBox = whenBox;
      k.when = make('span', 'ds-pk__when-t', whenBox);
      if (m.peek) k.peek = pkButton(head, 'peek', 'ds-btn--ghost ds-pk__peek', 'Peek', 'eye', 'Read the conversation without resuming it');
      k.what = make('div', 'ds-pk__what', el);
      if (m.gauge) k.gauge = make('div', 'ds-pk__gauge', el);
      if (m.long) {
        k.note = make('div', 'ds-pk__note', el);
        k.lead = make('span', 'ds-pk__lead', k.note);
        k.rest = make('span', 'ds-pk__rest', k.note);
      }
      var acts = make('div', 'ds-pk__acts', el);
      for (var i = 0; i < m.actions.length; i++) {
        var a = m.actions[i];
        if (a === 'new') continue;
        var primary = a === m.primary;
        k.btn[a] = pkButton(acts, a, primary ? 'ds-btn--primary' : '', PK_LABEL[a], a === 'resume' ? 'play' : '', '');
      }
      if (m.actions.indexOf('new') >= 0) {
        // Under 210 high it is the plus alone (D11, ds.css), so its title and name say it.
        k.btn['new'] = pkButton(acts, 'new', 'ds-btn--ghost ds-pk__new', PK_LABEL['new'], 'plus', PK_LABEL['new']);
        k.btn['new'].b.setAttribute('aria-label', PK_LABEL['new']);
      }
      k.alert = make('div', 'ds-alert ds-pk__alert', el);
      k.alert.setAttribute('role', 'alert');
      icInto(k.alert, 'alert-triangle', 'ds-alert__ic');
      k.alertT = make('span', 'ds-alert__t', k.alert);
      var x = make('button', 'ds-ib ds-ib--row ds-alert__x', k.alert);
      x.setAttribute('type', 'button');
      x.setAttribute('data-pk', 'dismiss');
      x.setAttribute('title', 'Dismiss');
      x.setAttribute('aria-label', 'Dismiss');
      icInto(x, 'x');
      // New session (a ghost) that starts a row, wrapped under Resume, lines its plus up with the card's content
      // edge (owner, 18 Dec): is-lead, set from the layout when the buttons' box changes size (a ResizeObserver,
      // never a timer), shifts it by its padding with the same margin given back on the right, so the row it fits
      // on never changes.
      if (k.btn['new'] && window.ResizeObserver) {
        k.ro = new window.ResizeObserver(function () { pkLead(k); });
        k.ro.observe(acts);
      }
      el.__dsPk = k;
      listenOnce(el, '__dsPkOn');
    }
    k.on = on || {};
    put(el, 'label', m.why, function (t) { el.setAttribute('aria-label', 'Parked: ' + t); });
    putText(k.why, m.why);
    // The why's tooltip carries the when too, always: where the when gives way (a narrow card) it stays reachable.
    put(k.why, 'title', m.why + (m.when ? ', ' + m.when : ''), function (t) { k.why.setAttribute('title', t); });
    putText(k.when, m.when);
    putHidden(k.whenBox, !m.when);
    putText(k.what, m.what);
    if (k.gauge) gauge(k.gauge, m.gauge);
    if (k.note) { putText(k.lead, m.lead); putText(k.rest, m.note); }
    var busy = m.busy && k.btn[m.busy] ? m.busy : '';
    for (var a2 in k.btn) {
      if (!Object.prototype.hasOwnProperty.call(k.btn, a2)) continue;
      var bb = k.btn[a2], pressed = busy === a2;
      putText(bb.t, pressed ? PK_BUSY[a2] : PK_LABEL[a2]);
      put(bb.b, 'busy', pressed, function (v) { if (v) this.setAttribute('aria-busy', 'true'); else this.removeAttribute('aria-busy'); }.bind(bb.b));
      put(bb.b, 'dis', !!busy && !pressed, function (v) { if (v) this.setAttribute('disabled', ''); else this.removeAttribute('disabled'); }.bind(bb.b));
    }
    if (k.peek) put(k.peek.b, 'dis', !!busy, function (v) { if (v) this.setAttribute('disabled', ''); else this.removeAttribute('disabled'); }.bind(k.peek.b));
    var err = !busy && m.error ? String(m.error) : '';
    putText(k.alertT, err);
    putHidden(k.alert, !err);
  }
  function pkLead(k) {
    var n = k.btn['new'] ? k.btn['new'].b : null, p = n ? n.previousElementSibling : null;
    if (!n || !n.isConnected) return;
    putClass(n, 'is-lead', !!p && n.offsetTop > p.offsetTop + 2);
  }
  function peekStrip(el, model, on) {
    if (!el || !model) return;
    var k = el.__dsPkStrip;
    if (!k) {
      while (el.firstChild) el.removeChild(el.firstChild);
      el.__dsPut = {};
      el.className = 'ds ds-pk-strip';
      el.setAttribute('role', 'status');
      k = {};
      var dot = make('span', 'ds-dot ds-dot--parked', el);
      dot.setAttribute('aria-hidden', 'true');
      k.t = make('span', 'ds-pk-strip__t', el);
      // The hint gives way first and whole: its box is one line high and the words wrap out of sight when short of room.
      k.hint = make('span', 'ds-pk-strip__hint', el);
      make('span', 'ds-pk-strip__hint-t', k.hint).textContent = 'Sending resumes it';
      k.hide = pkButton(el, 'hide', 'ds-btn--ghost ds-pk-strip__hide', 'Hide', 'eye-off', 'Back to the parked card');
      el.__dsPkStrip = k;
      el.__dsPk = { on: {} };
      listenOnce(el, '__dsPkOn');
    }
    el.__dsPk.on = on || {};
    putText(k.t, model.strip || model.why || '');
  }

  // ─── The pull hint's markup (3.10) ───
  //
  //   CrundiDS.pullHint() -> the ds-pull markup. The screen sets --ds-pull (0 to 1) on it from the finger's position.

  function pullHint() {
    return '<div class="ds-pull" aria-hidden="true"><span class="ds-pull__ring">'
      + '<svg class="ds-pull__arcs" viewBox="0 0 20 20" aria-hidden="true"><circle class="ds-pull__trk" cx="10" cy="10" r="9"/><circle class="ds-pull__arc" cx="10" cy="10" r="9" pathLength="1"/></svg>'
      + ic('aside') + '</span><span class="ds-pull__t">Pull up for side chat</span></div>';
  }

  // ─── Popover dialogs ───
  //
  //   CrundiDS.openPop(trigger, pop, { align: 'start' | 'end', beside, keyboard, sheet })   CrundiDS.closePop()
  //   CrundiDS.popOpen(pop) -> whether that popover is open (a trigger that toggles asks first).
  //   Placed as a menu is, under its trigger (align end: their right edges meet). On a phone (under 641 wide), or
  //   with sheet: true, it opens as a bottom sheet with the same parts (ds-pop--sheet): its scrim, its drag to close
  //   and its focus are the sheet's. Focus: from the keyboard to its first control, by a pointer to the popover
  //   itself (no ring). Tab stays inside, the arrow keys are left alone; Esc or a press outside closes it and focus
  //   goes back to the trigger. Opening one closes another, and an open menu.

  function onPhone() { return !!(window.matchMedia && window.matchMedia('(max-width: 640px)').matches); }

  function openPop(trigger, pop, opts) {
    if (!pop) return;
    opts = opts || {};
    var open = find('pop');
    if (open && open.el === pop) { place(trigger || open.trigger, pop, open.align, open.beside); return; }
    closeMenus(false);
    closePop(false);
    if (!pop.getAttribute('role')) pop.setAttribute('role', 'dialog');
    var asSheet = typeof opts.sheet === 'boolean' ? opts.sheet : onPhone();
    pop.classList.toggle('ds-pop--sheet', asSheet);
    if (asSheet) {
      pop.style.left = '';
      pop.style.top = '';
      openSheet(pop, opts);
      var sheet = find('sheet');
      if (sheet && sheet.el === pop) {
        sheet.pop = true;
        sheet.trigger = trigger || null;
        if (trigger) { sheet.back = trigger; trigger.setAttribute('aria-expanded', 'true'); }
      }
      return;
    }
    toBody(pop);
    overCru(pop, trigger);
    pop.hidden = false;
    var align = opts.align || 'end';
    place(trigger, pop, align, opts.beside);
    pop.classList.add('is-open');
    if (trigger) trigger.setAttribute('aria-expanded', 'true');
    layers.push({ kind: 'pop', el: pop, trigger: trigger || null, back: opts.back || trigger || null, align: align, beside: opts.beside });
    watching();
    focusInto(pop, focusable(pop)[0], opts);
  }

  function closePop(back) {
    var layer = find('pop');
    if (layer) {
      while (find('menu') && layers.indexOf(find('menu')) > layers.indexOf(layer)) closeMenu(false);
      drop(layer);
      layer.el.classList.remove('is-open');
      layer.el.hidden = true;
      if (layer.trigger) layer.trigger.setAttribute('aria-expanded', 'false');
      if (back !== false) giveBack(layer);
      return;
    }
    var sheet = find('sheet');
    if (sheet && sheet.pop) closeSheet(back);
  }

  function popOpen(pop) {
    prune();
    for (var i = 0; i < layers.length; i++) if (layers[i].el === pop && (layers[i].kind === 'pop' || layers[i].pop)) return true;
    return false;
  }

  // ─── The alert line goes with a sideways drag of a finger (3.3.6) ───
  //
  // Over 80 px it is dismissed: its own Dismiss (ds-alert__x) is pressed, so the screen that owns it does what
  // Dismiss does. Let go sooner it returns in 120 ms (at once under reduced motion). A drag that starts on one of
  // its buttons, or goes up or down first, is left to the page. Listened to only while a finger is on one.

  var SWIPE_AT = 80;
  var swipe = null;
  function swipeReset(el, eased) {
    el.style.transition = eased ? 'transform ' + RETURN_MS + 'ms var(--ease, cubic-bezier(.2, .7, .2, 1)), opacity ' + RETURN_MS + 'ms var(--ease, cubic-bezier(.2, .7, .2, 1))' : '';
    el.style.transform = '';
    el.style.opacity = '';
    if (eased) window.setTimeout(function () { el.style.transition = ''; }, RETURN_MS + 40);
  }
  function swipeListen(on) {
    document[on ? 'addEventListener' : 'removeEventListener']('pointermove', swipeMove);
    document[on ? 'addEventListener' : 'removeEventListener']('pointerup', swipeUp);
    document[on ? 'addEventListener' : 'removeEventListener']('pointercancel', swipeCancel);
  }
  function swipeMove(e) {
    if (!swipe || e.pointerId !== swipe.id) return;
    var dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
    if (!swipe.on) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dy) >= Math.abs(dx)) { swipeCancel(e); return; }
      swipe.on = true;
      swipe.el.style.transition = 'none';
    }
    swipe.dx = dx;
    swipe.el.style.transform = 'translateX(' + Math.round(dx) + 'px)';
    swipe.el.style.opacity = String(Math.max(0.3, 1 - Math.abs(dx) / 240));
  }
  function swipeUp(e) {
    if (!swipe || e.pointerId !== swipe.id) return;
    var s = swipe;
    swipe = null;
    swipeListen(false);
    if (!s.on) return;
    if (Math.abs(s.dx) > SWIPE_AT) {
      swipeReset(s.el, false);
      var x = s.el.querySelector('.ds-alert__x');
      if (x) x.click(); else s.el.hidden = true;
      return;
    }
    swipeReset(s.el, !still(s.el));
  }
  function swipeCancel(e) {
    if (!swipe || (e && e.pointerId !== swipe.id)) return;
    var s = swipe;
    swipe = null;
    swipeListen(false);
    if (s.on) swipeReset(s.el, !still(s.el));
  }
  document.addEventListener('pointerdown', function (e) {
    if (e.pointerType !== 'touch' || swipe) return;
    var t = e.target && e.target.closest ? e.target : null;
    var el = t ? t.closest('.ds-alert') : null;
    if (!el || t.closest('button, a, input, textarea, select')) return;
    swipe = { el: el, id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, on: false };
    swipeListen(true);
  });


  // ─── Phase 5, Cru (docs/build/redesign-5.md, 1.1 and 1.2; Android: voice/CruForms.kt, voice/CruRings.kt) ───
  //
  //   CrundiDS.cruForm({ width, phone, dock, drawerOpen, rail, cru, browser }) -> { form: 'phone'|'float'|'dock', why: ''|'narrow'|'browser' }
  //   Which of its three forms Cru takes. phone: the page is at phone width (max-width 640). dock: docking was chosen on
  //   this device. drawerOpen: the browser drawer is open. rail: the width the shell keeps on the left (the rail);
  //   cru: the docked width (380 unless dragged); browser: the drawer's width (480 unless dragged). Under 1280 with the
  //   drawer open Cru is the one that floats; otherwise it floats when the workbench would keep less than 420 beside
  //   the columns. The reason is 'browser' whenever the drawer is open (D2), 'narrow' only with it closed (D3). Held to
  //   scripts/fixtures/cru-forms.json.
  //
  //   CrundiDS.cruRings({ five, week, now, updatedAt, stale, error }) -> { week: { arcs, tick }, five: { arcs, tick }, label }
  //   The field's two segmented usage rings on the pace model (pace() above): the week outer, 7 segments, the five
  //   hours inner, 5. five and week are { used, resetsAt } or null (no sample: tracks only). Each segment spans
  //   [i * 360 / n + 3, (i + 1) * 360 / n - 3] degrees clockwise from 12 o'clock; its arcs: the track (--bg3), the
  //   fill from its start (--t2), then the stretch over pace in pace's over colour. The tick is at the pace point (the
  //   --t1 line), null when the reset is not known. Degrees to 2 decimals. label: the two pace sentences, the week's
  //   first, then once, at the end, when the sample was taken (updatedAt) and why it is stale. Held to
  //   scripts/fixtures/cru-rings.json.

  var CRU_MIN_AREA = 420, CRU_W = 380, CRU_BROWSER_W = 480, CRU_SPLIT = 6, CRU_WIDE = 1280;
  function cruForm(o) {
    o = o || {};
    if (o.phone) return { form: 'phone', why: '' };
    if (!o.dock) return { form: 'float', why: '' };
    var w = Number(o.width) || 0;
    if (o.drawerOpen && w < CRU_WIDE) return { form: 'float', why: 'browser' };
    var cru = Number(o.cru) > 0 ? Number(o.cru) : CRU_W;
    var br = Number(o.browser) > 0 ? Number(o.browser) : CRU_BROWSER_W;
    var left = w - (Number(o.rail) || 0) - cru - (o.drawerOpen ? br + CRU_SPLIT : 0) - CRU_SPLIT;
    if (left < CRU_MIN_AREA) return { form: 'float', why: o.drawerOpen ? 'browser' : 'narrow' };
    return { form: 'dock', why: '' };
  }

  var CRU_WIN = { week: 7 * MS_DAY, five: 5 * MS_HOUR };
  function deg2(x) { return Math.round(x * 100) / 100; }
  function cruRing(side, n, now) {
    var has = !!(side && isFinite(Number(side.used)));
    var model = has ? pace({ used: side.used, resetsAt: side.resetsAt, windowMs: n === 7 ? CRU_WIN.week : CRU_WIN.five, now: now, segments: n }) : null;
    var arcs = [];
    for (var i = 0; i < n; i++) {
      var a0 = i * 360 / n + 3, a1 = (i + 1) * 360 / n - 3, span = a1 - a0;
      arcs.push({ a0: deg2(a0), a1: deg2(a1), kind: 'track', color: '--bg3' });
      if (!model) continue;
      var sg = model.segs[i];
      if (sg.fill > 0) arcs.push({ a0: deg2(a0), a1: deg2(a0 + sg.fill * span), kind: 'fill', color: '--t2' });
      if (sg.over > 0 && model.overColor) arcs.push({ a0: deg2(a0 + sg.fill * span), a1: deg2(a0 + (sg.fill + sg.over) * span), kind: 'over', color: model.overColor });
    }
    var tick = null;
    if (model && model.tick) tick = { a: deg2(model.tick.seg * 360 / n + 3 + model.tick.at * (360 / n - 6)) };
    return { arcs: arcs, tick: tick, model: model };
  }
  function cruRings(o) {
    o = o || {};
    var now = typeof o.now === 'number' ? o.now : Date.now();
    var wk = cruRing(o.week, 7, now), fv = cruRing(o.five, 5, now);
    // When the sample was taken and why it is stale come once, after the last meter's sentence (design system).
    var parts = [
      wk.model ? paceSentence('Week', wk.model, { now: now }) : 'Week: not known yet',
      fv.model ? paceSentence('5 hours', fv.model, { now: now }) : '5 hours: not known yet',
    ];
    var at = toMs(o.updatedAt);
    if (at !== null) parts.push(agoText(now - at));
    if (o.stale) parts.push(staleWords({ error: o.error }));
    var label = parts.join('. ');
    return { week: { arcs: wk.arcs, tick: wk.tick }, five: { arcs: fv.arcs, tick: fv.tick }, label: label };
  }

  // ─── Phase 7a, the planning screens' pieces (docs/build/redesign-7a.md, 1.2) ───
  //
  //   CrundiDS.lrow(o)          a two-line list row (ds-lrow): a factory, a run, an earlier run. A new element.
  //   CrundiDS.stat(o)          a stat tile (ds-stat): { k, v, of, lg, bare, stack }. A new element.
  //   CrundiDS.sect(o)          a section head (ds-sect), folding when o.open is a boolean. A new element.
  //   CrundiDS.crumbs(list, o)  a breadcrumb (ds-crumbs): the earlier steps are buttons. A new element.
  //   CrundiDS.tree(rows, o)    a tree (ds-tree) of the run's or the factory's rows (1.5.3), with its keys. Called
  //                             again with o.el, it redraws in place, touching only the rows that changed.
  //   CrundiDS.since(root, now) writes every live timer (data-ds-since) under root; returns how many there are, so
  //                             the screen's one shared tick (D10) stops when none is left. Nothing here keeps a clock.
  //   CrundiDS.elapsed(ms)      "0:38", "12:40", "1:52:10": the timers' words, mono figures.
  //   CrundiDS.tick(root)       the page's one shared 1 s tick (D10): keeps root's live timers current while one shows.
  //                             It stops by itself when none is on screen and starts again when a root comes back into
  //                             view (an IntersectionObserver, not a clock) or the tab is shown. tickDrop(root) forgets it.
  //
  // A line of words (a row's sub line, a right line, a crumb) is a string, or a list of parts: a string is plain,
  // { mono: '…' } is a figure in Geist Mono. No text is ever written as HTML.

  function textParts(parent, line, monoCls) {
    var parts = Array.isArray(line) ? line : [line];
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      if (p === null || p === undefined || p === '') continue;
      if (typeof p === 'object' && p.mono !== undefined) {
        var m = make('span', 'ds-mono' + (monoCls ? ' ' + monoCls : '') + (p.cls ? ' ' + p.cls : ''), parent);
        m.textContent = String(p.mono);
      } else parent.appendChild(document.createTextNode(String(p)));
    }
  }
  function lineText(line) {
    var parts = Array.isArray(line) ? line : [line];
    return parts.map(function (p) { return p && typeof p === 'object' ? String(p.mono) : (p === null || p === undefined ? '' : String(p)); }).join('');
  }
  function on(node, type, fn) { if (fn && node.addEventListener) node.addEventListener(type, fn); }

  function elapsed(ms) {
    var s = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    var two = function (n) { return (n < 10 ? '0' : '') + n; };
    return h > 0 ? h + ':' + two(m) + ':' + two(r) : m + ':' + two(r);
  }
  function since(root, now) {
    if (!root || !root.querySelectorAll) return 0;
    var t = typeof now === 'number' ? now : Date.now();
    var els = root.querySelectorAll('[data-ds-since]');
    for (var i = 0; i < els.length; i++) {
      var at = Number(els[i].getAttribute('data-ds-since'));
      if (isFinite(at)) putText(els[i], elapsed(t - at));
    }
    return els.length;
  }
  // ─── The one shared tick (D10) ───
  var tickRoots = [];
  var tickT = 0;
  var tickIo = typeof IntersectionObserver === 'function' ? new IntersectionObserver(function (es) {
    for (var i = 0; i < es.length; i++) if (es[i].isIntersecting) { tickArm(); return; }
  }) : null;
  function tickShown() {
    var n = 0;
    for (var i = 0; i < tickRoots.length; i++) {
      var r = tickRoots[i];
      if (r.isConnected && r.offsetParent !== null) n += r.querySelectorAll('[data-ds-since]').length;
    }
    return n;
  }
  function tickArm() {
    if (tickT || document.visibilityState === 'hidden' || !tickShown()) return;
    tickT = setTimeout(tickRun, 1000 - (Date.now() % 1000) + 5);
  }
  function tickRun() {
    tickT = 0;
    // A root thrown away is forgotten; one hidden (display none) stays, and its observer re-arms the tick on show.
    tickRoots = tickRoots.filter(function (r) { if (r.isConnected) return true; if (tickIo) tickIo.unobserve(r); return false; });
    if (document.visibilityState === 'hidden') return;
    var now = Date.now();
    for (var i = 0; i < tickRoots.length; i++) { var r = tickRoots[i]; if (r.offsetParent !== null) since(r, now); }
    tickArm();
  }
  function tick(root) {
    if (!root || !root.querySelectorAll) return;
    if (tickRoots.indexOf(root) < 0) { tickRoots.push(root); if (tickIo) tickIo.observe(root); }
    tickArm();
  }
  function tickDrop(root) {
    var i = tickRoots.indexOf(root);
    if (i >= 0) { tickRoots.splice(i, 1); if (tickIo) tickIo.unobserve(root); }
  }
  if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('visibilitychange', function () { if (document.visibilityState !== 'hidden') tickArm(); });

  function timerInto(parent, at, now, cls) {
    var t = make('span', 'ds-mono' + (cls ? ' ' + cls : ''), parent);
    t.setAttribute('data-ds-since', String(at));
    putText(t, elapsed((typeof now === 'number' ? now : Date.now()) - at));
    return t;
  }
  function dotInto(parent, kind, live, label) {
    var d = make('span', 'ds-dot' + (kind ? ' ds-dot--' + kind : '') + (live ? ' is-live' : ''), parent);
    if (label) { d.setAttribute('role', 'img'); d.setAttribute('aria-label', label); } else d.setAttribute('aria-hidden', 'true');
    return d;
  }

  //   o: { name, id (mono, after the name), note (--t2 words after them on the name line, e.g. a run's change request), sub (a line), subTone: '' | 'warn' | 'bad', rt: [line, line] (at the right),
  //        dot: 'ok' | 'warn' | 'bad' | 'idle' | 'parked' | 'unread', live, icon (in place of the dot), sel, quiet, off,
  //        title, label (aria-label), tag: 'button' (default) | 'div', onClick }
  function lrow(o) {
    o = o || {};
    var tag = o.tag === 'div' ? 'div' : 'button';
    var r = make(tag, 'ds-lrow' + (o.sel ? ' ds-lrow--sel' : '') + (o.quiet ? ' ds-lrow--quiet' : '') + (o.off ? ' ds-lrow--off' : ''));
    if (tag === 'button') r.setAttribute('type', 'button');
    if (o.sel) r.setAttribute('aria-current', 'true');
    if (o.title) r.setAttribute('title', o.title);
    if (o.label) r.setAttribute('aria-label', o.label);
    var lead = make('span', 'ds-lrow__lead', r);
    if (o.icon) icInto(lead, o.icon);
    else if (o.dot) dotInto(lead, o.dot, !!o.live && o.dot === 'ok');
    var nm = make('span', 'ds-lrow__name' + (o.id ? ' ds-lrow__name--id' : ''), r);
    (o.id || o.note ? make('span', 'ds-lrow__nm', nm) : nm).textContent = String(o.name || '');
    if (o.id) { var id = make('span', 'ds-lrow__id', nm); id.textContent = String(o.id); }
    if (o.note) { var nt = make('span', 'ds-lrow__note', nm); nt.textContent = String(o.note); }
    if (o.sub !== undefined && o.sub !== null && o.sub !== '') {
      var sub = make('span', 'ds-lrow__sub' + (o.subTone === 'warn' || o.subTone === 'bad' ? ' ds-lrow__sub--' + o.subTone : ''), r);
      textParts(sub, o.sub);
      sub.setAttribute('title', lineText(o.sub));
    }
    if (o.rt && o.rt.length) {
      var rt = make('span', 'ds-lrow__rt', r);
      for (var i = 0; i < o.rt.length && i < 2; i++) textParts(make('span', '', rt), o.rt[i]);
    }
    on(r, 'click', o.onClick);
    return r;
  }

  // ─── Select (owner's try, O-2): a field that opens a list to choose from ───
  //
  //   CrundiDS.select({ options: [[value, label, unavailable?, desc?]], value, label | labelEl, icon, iconCls, note, size: 32 | 28,
  //                     cls, id, name, disabled, el, valueEl }) -> the field, a <button>
  //
  // In place of a native select, whose list is the browser's own. The field (ds-field--select) opens a ds-menu as wide
  // as itself with a tick on the chosen item, or a sheet on a phone, over the sheet it sits in if there is one. To the
  // form's code the button is a select: `value` reads and sets (an unknown value chooses nothing), `disabled`, `name`
  // among the form's elements, and `input` and `change` when the person picks another. Also setOptions(list, value)
  // (nothing chosen: the first one that can be) and setNote(text). Keys: Down, Up, Enter or Space open it; in the list
  // the arrows, Home and End, typed letters, Enter or Space to choose, Esc to close; focus goes back to the field.
  // A letter typed on the closed field opens the list at the first match. Its name is the label with the value.
  // el and valueEl: a button the screen draws itself (an option tile) and where its value is written.

  var TYPE_MS = 700;       // letters typed sooner than this after the last one make one word

  function select(o) {
    o = o || {};
    var el = o.el || make('button', 'ds-field ds-field--' + (o.size === 28 ? 28 : 32) + ' ds-field--select' + (o.cls ? ' ' + o.cls : ''));
    if (el.__dsSelect) return el;
    var valueEl = o.valueEl, noteEl = null;
    if (!o.el) {
      if (o.icon) icInto(el, o.icon, o.iconCls);
      valueEl = make('span', 'ds-field__v', el);
      if (o.note !== undefined) { noteEl = make('span', 'ds-field__note', el); putText(noteEl, String(o.note)); }
      icInto(el, 'chevron-down', 'ds-field__chev');
    }
    var st = el.__dsSelect = { list: [], at: -1, open: null, typed: '', typedAt: 0 };
    el.type = 'button';
    if (o.id) el.id = o.id;
    if (o.name) el.name = o.name;
    if (o.disabled) el.disabled = true;
    el.setAttribute('aria-haspopup', 'menu');
    el.setAttribute('aria-expanded', 'false');
    var uid = 'ds-sel-' + Math.random().toString(36).slice(2, 9);
    if (o.labelEl) {
      if (!o.labelEl.id) o.labelEl.id = uid + '-l';
      if (!valueEl.id) valueEl.id = uid + '-v';
      el.setAttribute('aria-labelledby', o.labelEl.id + ' ' + valueEl.id);
      // A press on its label puts focus on the field, as a native select's does (a label's `for` would open it).
      if (!el.contains(o.labelEl)) o.labelEl.addEventListener('click', function () { if (!el.disabled) el.focus(); });
    }
    function title() { return o.labelEl ? (o.title || o.labelEl.textContent || '').trim() : o.label || ''; }

    function show() {
      var text = st.at >= 0 ? st.list[st.at][1] : '';
      putText(valueEl, text);
      if (!o.labelEl && o.label) put(el, 'name', o.label + (text ? ', ' + text : ''), function (v) { el.setAttribute('aria-label', v); });
    }
    function find1(v) { for (var i = 0; i < st.list.length; i++) if (st.list[i][0] === v) return i; return -1; }
    Object.defineProperty(el, 'value', {
      configurable: true,
      get: function () { return st.at >= 0 ? st.list[st.at][0] : ''; },
      set: function (v) { st.at = find1(String(v === null || v === undefined ? '' : v)); show(); },
    });
    el.setOptions = function (items, value) {
      var next = (items || []).map(function (x) { return [String(x[0]), String(x[1]), !!x[2], String(x[3] || '')]; });
      var same = JSON.stringify(next) === JSON.stringify(st.list);
      if (!same) { shut(false); st.list = next; }
      var i = value === undefined || value === null ? -1 : find1(String(value));
      for (var k = 0; i < 0 && k < next.length; k++) if (!next[k][2]) i = k;
      st.at = i;
      show();
    };
    el.setNote = function (text) { if (noteEl) putText(noteEl, String(text || '')); };

    function shut(back) {
      if (!st.open) return;
      if (st.open.sheet) { if (find('sheet') && find('sheet').el === st.open.el) closeSheet(back); } else closeMenus(back);
    }
    function pick(i) {
      var was = el.value;
      shut();
      if (st.list[i][0] === was && st.at >= 0) return;
      st.at = i;
      show();
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    // The item, from the one with focus on, whose words start with what was typed; one letter, again and again, goes on to the next.
    function type(key) {
      var now = Date.now(), rows = st.open.rows;
      st.typed = now - st.typedAt > TYPE_MS ? key : st.typed + key;
      st.typedAt = now;
      var word = st.typed.toLowerCase(), one = word.split('').every(function (c) { return c === word[0]; });
      if (one) word = word[0];
      var at = Math.max(0, rows.indexOf(document.activeElement));
      for (var k = one ? 1 : 0; k <= rows.length; k++) {
        var i = (at + k) % rows.length;
        if (!st.list[i][2] && st.list[i][1].toLowerCase().indexOf(word) === 0) { rows[i].focus(); return; }
      }
    }
    function letter(e) { return e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey; }

    function open(keyboard) {
      if (el.disabled || st.open || !st.list.length) return;
      var asSheet = onPhone(), name = title();
      var m = make('div', asSheet ? 'ds ds-sheet ds-sheet--select' : 'ds ds-menu ds-menu--select');
      m.hidden = true;
      m.setAttribute('role', asSheet ? 'dialog' : 'menu');
      if (asSheet) { m.setAttribute('aria-modal', 'true'); make('div', 'ds-sheet__grab', m); }
      if (name) { m.setAttribute('aria-label', name); if (asSheet) make('div', 'ds-sheet__title', m).textContent = name; }
      // A sheet's rows scroll in a list of their own: its handle and title stay at its top (F235).
      var list = asSheet ? make('div', 'ds-sheet__list', m) : m;
      var rows = st.list.map(function (x, i) {
        var on = i === st.at, b = make('button', asSheet ? 'ds-sheet__row' : 'ds-mi', list);
        b.type = 'button';
        b.setAttribute('role', 'menuitemradio');
        b.setAttribute('aria-checked', on ? 'true' : 'false');
        if (x[2]) b.setAttribute('aria-disabled', 'true');
        var words = null;
        if (asSheet) { words = make('span', 'ds-sheet__body', b); if (x[3]) make('span', '', words).textContent = x[1]; else words.textContent = x[1]; }
        icInto(b, 'check', asSheet ? 'ds-sheet__tick' : 'ds-mi__tick');
        if (!asSheet) { words = make('span', 'ds-mi__body', b); make('span', 'ds-mi__title', words).textContent = x[1]; }
        if (x[3]) make('span', asSheet ? 'ds-sheet__desc' : 'ds-mi__desc', words).textContent = x[3];
        b.addEventListener('click', function () { if (!x[2]) pick(i); });
        return b;
      });
      m.addEventListener('keydown', function (e) {
        if (letter(e) && (e.key !== ' ' || (st.typed && Date.now() - st.typedAt <= TYPE_MS))) { e.preventDefault(); e.stopPropagation(); type(e.key); return; }
        if (!asSheet) return;                       // a menu's arrows are CrundiDS's own
        var at = rows.indexOf(document.activeElement), n = rows.length;
        if (at < 0) at = st.at;
        var to = e.key === 'ArrowDown' ? (at + 1) % n : e.key === 'ArrowUp' ? (at <= 0 ? n - 1 : at - 1) : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
        if (to >= 0) { e.preventDefault(); rows[to].focus(); }
      });
      document.body.appendChild(m);
      st.open = { el: m, rows: rows, sheet: asSheet };
      st.typed = '';
      // Options with a line of their own under them (a permission mode) need more room than a narrow field has.
      var said = st.list.some(function (x) { return x[3]; }), wide = Math.round(el.getBoundingClientRect().width);
      var chosen = rows[st.at] || null, opts = { align: said && wide < 320 ? 'end' : 'start', first: chosen, over: true };
      if (typeof keyboard === 'boolean') opts.keyboard = keyboard;
      if (asSheet) openSheet(m, opts);
      else { m.style.width = (said ? Math.max(320, wide) : wide) + 'px'; openMenu(el, m, opts); }
      var layer = find(asSheet ? 'sheet' : 'menu');
      layer.trigger = layer.back = el;
      el.setAttribute('aria-expanded', 'true');
      // Closed, whichever way, it leaves the page with the scrim made for it: the next opening draws it again.
      layer.gone = function () {
        if (st.open && st.open.el === m) st.open = null;
        if (layer.made && layer.scrim.parentNode) layer.scrim.parentNode.removeChild(layer.scrim);
        if (m.parentNode) m.parentNode.removeChild(m);
      };
      // The chosen one in the middle of a list longer than its box.
      if (chosen && list.scrollHeight > list.clientHeight) list.scrollTop = Math.max(0, chosen.offsetTop - (list.clientHeight - chosen.offsetHeight) / 2);
    }

    el.addEventListener('click', function () { if (st.open && !st.open.el.hidden) shut(); else { st.open = null; open(); } });
    el.addEventListener('keydown', function (e) {
      if (st.open && !st.open.el.hidden) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); st.open = null; open(true); return; }
      if (letter(e) && e.key !== ' ') { e.preventDefault(); st.open = null; open(true); if (st.open) type(e.key); }
    });
    if (o.options) el.setOptions(o.options, o.value);
    return el;
  }

  function stat(o) {
    o = o || {};
    var s = make('div', 'ds-stat' + (o.lg ? ' ds-stat--lg' : '') + (o.bare ? ' ds-stat--bare' : '') + (o.stack ? ' ds-stat--stack' : ''));
    var k = make('span', 'ds-stat__k', s);
    k.textContent = String(o.k || '');
    var v = make('span', 'ds-stat__v', s);
    if (o.since !== undefined && o.since !== null && isFinite(Number(o.since))) {
      // The timer in a span of its own, so the tick's writes leave "of 8:00:00" beside it.
      var tv = make('span', '', v);
      tv.setAttribute('data-ds-since', String(Number(o.since)));
      putText(tv, elapsed((typeof o.now === 'number' ? o.now : Date.now()) - Number(o.since)));
    } else v.appendChild(document.createTextNode(String(o.v === undefined || o.v === null ? '' : o.v)));
    if (o.of !== undefined && o.of !== null && o.of !== '') { var of = make('span', 'ds-stat__of', v); of.textContent = String(o.of); }
    return s;
  }

  //   o: { title, n (the count), open (true or false: it folds; left out: it does not), right (a string, or an element),
  //        body (an element the head shows and hides), onToggle(open), id (the body's id, for aria-controls) }
  function sect(o) {
    o = o || {};
    var h = make('div', 'ds-sect');
    var folds = o.open === true || o.open === false;
    var tg = make(folds ? 'button' : 'span', 'ds-sect__tg', h);
    if (folds) {
      tg.setAttribute('type', 'button');
      tg.setAttribute('aria-expanded', o.open ? 'true' : 'false');
      if (o.body && o.body.id) tg.setAttribute('aria-controls', o.body.id);
      icInto(tg, 'chevron-down', 'ds-sect__chev');
    }
    var t = make('span', 'ds-sect__t', tg);
    t.textContent = String(o.title || '');
    if (o.n !== undefined && o.n !== null && o.n !== '') { var n = make('span', 'ds-sect__n', tg); n.textContent = String(o.n); }
    if (o.right !== undefined && o.right !== null && o.right !== '') {
      var r = make('span', 'ds-sect__r', h);
      if (typeof o.right === 'string') r.textContent = o.right; else r.appendChild(o.right);
    }
    if (o.body && folds) putHidden(o.body, !o.open);
    if (folds) on(tg, 'click', function () {
      var open = tg.getAttribute('aria-expanded') !== 'true';
      tg.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (o.body) putHidden(o.body, !open);
      if (o.onToggle) o.onToggle(open);
    });
    return h;
  }

  //   list: [{ text (a line), icon (the first step's: a 15 icon before it), onClick, title }], the last is where one is.
  function crumbs(list, o) {
    o = o || {};
    var nav = make('nav', 'ds-crumbs');
    nav.setAttribute('aria-label', o.label || 'Breadcrumb');
    list = list || [];
    for (var i = 0; i < list.length; i++) {
      var c = list[i] || {}, last = i === list.length - 1;
      if (i === 0 && c.icon) { var ic0 = make('span', 'ds-crumbs__ic', nav); icInto(ic0, c.icon); }
      if (i > 0) { var sep = make('span', 'ds-crumbs__sep', nav); sep.setAttribute('aria-hidden', 'true'); sep.textContent = '/'; }
      var node = make(last ? 'span' : 'button', last ? 'ds-crumbs__cur' : 'ds-crumbs__c', nav);
      if (last) node.setAttribute('aria-current', 'page'); else node.setAttribute('type', 'button');
      if (c.title) node.setAttribute('title', c.title);
      textParts(node, c.text);
      if (!last) on(node, 'click', c.onClick);
    }
    return nav;
  }

  // ─── The tree ───
  //
  //   rows: the run's view.tree or the factory's tree (1.5.3), in order: { id, parent, level, kind, icon, name, k, sub,
  //         subTone, state: { dot, since, text, tick, tag }, open, target }.
  //   o: { el (the tree, to redraw in place), label (aria-label), folds ({ id: open }: the person's own, which wins
  //        over a row's open; the screen keeps it per run), onFold(id, open), onPick(row) (a row with no children,
  //        or Enter on one), now (ms, for the timers) }
  //   A row with children opens and closes (a click, Enter, Space, Left and Right); one without calls onPick. Up and
  //   Down move among the shown rows, Home and End to the ends; the row that has the focus is the one Tab stop.
  //   Rows of a folded department are not drawn. A row is built again only when its own data changed.

  var TREE_ICON = { director: 'crown', manager: 'crown', department: 'crown', branch: 'branch', step: 'user', after: 'user', ask: 'ask' };
  function treeSig(r, open, hasKids, dframe) {
    return JSON.stringify([r.level, r.kind, r.icon, r.name, r.k, r.sub, r.subTone, r.state || null, hasKids ? !!open : null, !!dframe, !!r.idle, !!r.target]);
  }
  function treeRow(r, open, hasKids, dframe, now) {
    var lvl = Math.max(0, Math.min(4, Number(r.level) || 0));
    var st = r.state || {};
    var kind = r.kind || '';
    var cls = 'ds-tn' + (lvl ? ' ds-tn--l' + lvl : '')
      + (kind === 'director' ? ' ds-tn--dir' : '') + (kind === 'manager' ? ' ds-tn--mgr' : '') + (kind === 'department' ? ' ds-tn--dept' : '')
      + (dframe ? ' ds-tn--dframe' : '') + (r.idle || (st.dot === 'idle' && !st.since && !st.tick && !st.text) ? ' ds-tn--idle' : '')
      + (!hasKids && r.target ? ' ds-tn--click' : '');
    var n = make('div', cls);
    n.setAttribute('role', 'treeitem');
    n.setAttribute('aria-level', String(lvl + 1));
    n.setAttribute('tabindex', '-1');
    n.setAttribute('data-id', String(r.id));
    if (hasKids) n.setAttribute('aria-expanded', open ? 'true' : 'false');
    var tg = make('span', 'ds-tn__tg', n);
    tg.setAttribute('aria-hidden', 'true');
    if (hasKids) icInto(tg, 'chevron-down');
    var nm = make('span', 'ds-tn__nm', n);
    icInto(nm, r.icon || TREE_ICON[kind] || 'user');
    var lb = make('span', 'ds-tn__label', nm);
    lb.textContent = String(r.name || '');
    if (r.k) { var k = make('span', 'ds-tn__k', nm); textParts(k, r.k); }
    if (r.sub) {
      var sub = make('span', 'ds-tn__sub' + (r.subTone === 'warn' || r.subTone === 'bad' ? ' ds-tn__sub--' + r.subTone : ''), n);
      textParts(sub, r.sub);
      sub.setAttribute('title', lineText(r.sub));
    }
    var rt = make('span', 'ds-tn__rt', n);
    var warn = r.subTone === 'warn' || st.dot === 'warn';
    if (st.dot === 'unread') { dotInto(rt, 'unread'); var u = make('span', '', rt); u.textContent = st.text || 'Unread'; }
    else {
      if (st.dot === 'live') dotInto(rt, 'ok', true, 'Working');
      else if (st.dot === 'ok' || st.dot === 'warn' || st.dot === 'bad' || st.dot === 'parked') dotInto(rt, st.dot);
      else if (st.dot === 'idle' && !st.tick) dotInto(rt, 'parked');
      if (st.since !== undefined && st.since !== null && isFinite(Number(st.since))) timerInto(rt, Number(st.since), now, warn ? 'ds-tn__warn' : '');
      if (st.text) { var tx = make('span', '', rt); tx.textContent = String(st.text); }
    }
    if (st.tag) { var tag = make('span', 'ds-tag', rt); tag.textContent = String(st.tag); }
    if (st.tick) icInto(rt, 'check');
    return n;
  }
  function treeShown(rows, folds) {
    var kids = {}, byId = {}, out = [];
    rows.forEach(function (r) { byId[r.id] = r; if (r.parent !== undefined && r.parent !== null && r.parent !== '') kids[r.parent] = true; });
    var openOf = function (r) { return Object.prototype.hasOwnProperty.call(folds, r.id) ? !!folds[r.id] : r.open !== false; };
    rows.forEach(function (r) {
      var inDept = false;
      for (var p = byId[r.parent], guard = 0; p && guard < 64; p = byId[p.parent], guard++) { if (!openOf(p)) return; if (p.kind === 'department') inDept = true; }
      out.push({ row: r, kids: !!kids[r.id], open: openOf(r), dframe: inDept });
    });
    return out;
  }
  function tree(rows, o) {
    o = o || {};
    var host = o.el || make('div', 'ds-tree');
    if (!o.el) host.setAttribute('role', 'tree');
    if (o.label) host.setAttribute('aria-label', o.label);
    var k = host.__dsTree || (host.__dsTree = { els: {}, sig: {}, order: [], folds: {}, rows: [], focus: '' });
    k.o = o;
    k.rows = Array.isArray(rows) ? rows : [];
    if (o.folds) k.folds = o.folds;
    treeDraw(host, k);
    if (!k.listening) {
      k.listening = true;
      on(host, 'click', function (e) { var n = e.target && e.target.closest ? e.target.closest('.ds-tn') : null; if (n && host.contains(n)) treeAct(host, n.getAttribute('data-id'), 'click'); });
      on(host, 'keydown', function (e) { treeKey(host, e); });
      on(host, 'focusin', function (e) { var n = e.target && e.target.closest ? e.target.closest('.ds-tn') : null; if (n) treeStop(host, n.getAttribute('data-id')); });
    }
    return host;
  }
  function treeDraw(host, k) {
    var shown = treeShown(k.rows, k.folds), seen = {}, order = [];
    for (var i = 0; i < shown.length; i++) {
      var s = shown[i], id = String(s.row.id), sig = treeSig(s.row, s.open, s.kids, s.dframe);
      seen[id] = true;
      order.push(id);
      if (k.sig[id] !== sig || !k.els[id]) {
        var fresh = treeRow(s.row, s.open, s.kids, s.dframe, k.o.now);
        var old = k.els[id];
        if (old && old.parentNode === host) { if (host.replaceChild) host.replaceChild(fresh, old); else host.removeChild(old); }
        k.els[id] = fresh;
        k.sig[id] = sig;
      }
    }
    for (var gone in k.els) if (!seen[gone]) { if (k.els[gone].parentNode === host) host.removeChild(k.els[gone]); delete k.els[gone]; delete k.sig[gone]; }
    var same = order.length === k.order.length && order.every(function (id, j) { return k.order[j] === id && k.els[id].parentNode === host; });
    if (!same) {
      for (var a = 0; a < order.length; a++) if (k.els[order[a]].parentNode === host) host.removeChild(k.els[order[a]]);
      for (var b = 0; b < order.length; b++) host.appendChild(k.els[order[b]]);
    }
    k.order = order;
    k.shown = shown;
    if (!k.focus || !k.els[k.focus]) k.focus = order[0] || '';
    treeStop(host, k.focus);
  }
  function treeStop(host, id) {
    var k = host.__dsTree;
    if (!k || !k.els[id]) return;
    k.focus = id;
    for (var x in k.els) { var t = x === id ? '0' : '-1'; if (k.els[x].getAttribute('tabindex') !== t) k.els[x].setAttribute('tabindex', t); }
  }
  function treeFocus(host, id) {
    treeStop(host, id);
    var n = host.__dsTree.els[id];
    if (n && n.focus) { try { n.focus({ preventScroll: false }); } catch (e) { n.focus(); } }
  }
  function treeEntry(k, id) { for (var i = 0; i < (k.shown || []).length; i++) if (String(k.shown[i].row.id) === String(id)) return k.shown[i]; return null; }
  function treeSet(host, id, open) {
    var k = host.__dsTree;
    k.folds[id] = open;
    if (k.o.onFold) k.o.onFold(id, open);
    treeDraw(host, k);
    treeFocus(host, id);
  }
  function treeAct(host, id, how) {
    var k = host.__dsTree, s = treeEntry(k, id);
    if (!s) return;
    treeStop(host, id);
    if (s.kids) treeSet(host, id, !s.open);
    else if (k.o.onPick) k.o.onPick(s.row, how);
  }
  function treeKey(host, e) {
    var k = host.__dsTree;
    var n = e.target && e.target.closest ? e.target.closest('.ds-tn') : null;
    if (!k || !n || e.altKey || e.ctrlKey || e.metaKey) return;
    var id = n.getAttribute('data-id'), at = k.order.indexOf(id), s = treeEntry(k, id);
    if (at < 0 || !s) return;
    var to = null;
    if (e.key === 'ArrowDown') to = k.order[Math.min(k.order.length - 1, at + 1)];
    else if (e.key === 'ArrowUp') to = k.order[Math.max(0, at - 1)];
    else if (e.key === 'Home') to = k.order[0];
    else if (e.key === 'End') to = k.order[k.order.length - 1];
    else if (e.key === 'ArrowRight') {
      if (s.kids && !s.open) { e.preventDefault(); treeSet(host, id, true); return; }
      if (s.kids) to = k.order[at + 1];
    } else if (e.key === 'ArrowLeft') {
      if (s.kids && s.open) { e.preventDefault(); treeSet(host, id, false); return; }
      if (s.row.parent !== undefined && k.els[s.row.parent]) to = String(s.row.parent);
    } else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); treeAct(host, id, 'key'); return; }
    if (to !== null && to !== undefined) { e.preventDefault(); treeFocus(host, to); }
  }

  // ─── Phase 7b: the shared menu at a point, the question and the form (docs/build/redesign-7b.md, 1.1 and 4.2) ───
  //
  //   CrundiDS.menuAt(x, y, items, { title, desc, trigger, align, label, near }) -> the menu's element
  //     A context menu: a ds-menu with its corner at the point (under trigger instead, if one is given), kept inside the
  //     window; on a phone a bottom sheet with the same rows and the title. It is made when it opens and leaves the page
  //     when it closes. items: { label, icon, run, desc, value, kbd, danger, off, checked } or '-' for a divider; empty
  //     groups draw no divider. off: a reason in desc says why. `title` may also be set on the items array itself.
  //     desc: a line under the title saying what choosing does; with it the title shows on the desktop's menu too.
  //
  //   CrundiDS.options({ options: [[value, label, desc]], value, label, onPick }) -> option tiles, one chosen (a radio group).
  //
  //   CrundiDS.ask(preview, { onOk, icon, alt: { label, danger, run }, extra, top, bind }) -> Promise: true, false, or 'alt'
  //     preview: { title, body, note, confirm, danger, files: [{ file, status, add, del, size, icon }], moreFiles,
  //     commits: [{ hash, short, subject, date }], moreCommits, items: [{ name, note }], moreItems, conflicts, stale }
  //     (items: things named, each with a quiet word at the row's end, e.g. a worktree and "2 commits"). Cancel has the focus; the button
  //     repeats the verb. Eight of a list are shown, then "and 12 more". onOk() may be async: the dialog stays, busy and
  //     not to be closed, until it settles. What it gives back: nothing or anything true closes it (true);
  //     { stale: true, preview } draws the open question again in place, saying "This changed since you were asked";
  //     { ok: false, error }, or a throw, says why in it and leaves it open. alt: a third answer beside Cancel.
  //     top: an element over the words that stays while they change (a choice the question turns on); bind(hand) gives
  //     { draw(preview), busy(on), error(text) } for changing the open question when that choice is made.
  //
  //   CrundiDS.form({ title, fields, okLabel, required, intro, extra, onOk, okIcon, danger, wide, cancel }) -> Promise: values, or null
  //     fields: { name, label, kind: 'text' | 'area' | 'secret' | 'number' | 'date' | 'time' | 'datetime' | 'select' | 'check' |
  //     'radio' | 'note', value, options: [[value, label, desc]], placeholder, mono, desc, required (the button waits for it),
  //     select: how many letters from the start are selected at first, check(value, values) -> why not }.
  //     show(values): the field is there only while this is true; hidden, it asks for nothing and gives ''.
  //     date, time, datetime: the picker below (min, max; optional: it can be cleared).
  //     secret: hidden, with an eye; lines: several lines; numeric: digits only (a PIN), max: how many. number: its value is a
  //     number, or null when empty; min, max, step, unit (the words at its end). note: a line of words (text), no value.
  //     Enter in a text field presses the button. onOk(values): as ask's; { ok: false, error, field } says it under that
  //     field. extra: an element, or a function of { values(), refresh() } that gives one, drawn over the buttons.
  //
  //   Both are ds-dlg: 440 (ask) and 560 (form) wide from 641, a bottom sheet under it.

  var LIST_MAX = 8;

  function menuAt(x, y, items, o) {
    o = o || {};
    var given = items || [], title = o.title || given.title || '', near = o.near || (o.trigger ? null : document.elementFromPoint(x, y));
    var back = document.activeElement;
    var asSheet = onPhone();
    var m = make('div', asSheet ? 'ds ds-sheet ds-sheet--menu' : 'ds ds-menu ds-menu--ctx');
    m.hidden = true;
    m.setAttribute('role', 'menu');
    if (asSheet) make('div', 'ds-sheet__grab', m);
    if (title || o.label) m.setAttribute('aria-label', title || o.label);
    if (title && (asSheet || o.desc)) make('div', asSheet ? 'ds-sheet__title' : 'ds-menu__title', m).textContent = title;
    if (o.desc) make('div', asSheet ? 'ds-sheet__info' : 'ds-menu__desc', m).textContent = o.desc;
    var pend = false, any = false;
    given.forEach(function (it) {
      if (!it) return;
      if (it === '-') { pend = any; return; }
      if (pend) { var hr = make('div', asSheet ? 'ds-sheet__sep' : 'ds-menu__sep', m); hr.setAttribute('role', 'separator'); pend = false; }
      any = true;
      var b = make('button', asSheet ? 'ds-sheet__row' + (it.danger ? ' ds-sheet__row--danger' : '') : 'ds-mi' + (it.danger ? ' ds-mi--danger' : ''), m);
      b.type = 'button';
      var tick = typeof it.checked === 'boolean';
      b.setAttribute('role', tick ? 'menuitemcheckbox' : 'menuitem');
      if (tick) { b.setAttribute('aria-checked', it.checked ? 'true' : 'false'); icInto(b, 'check', asSheet ? 'ds-sheet__tick' : 'ds-mi__tick'); }
      if (it.icon) icInto(b, it.icon);
      if (it.off) b.setAttribute('aria-disabled', 'true');
      var body = make('span', asSheet ? 'ds-sheet__body' : 'ds-mi__body', b);
      make('span', asSheet ? '' : 'ds-mi__title', body).textContent = it.label || '';
      if (it.desc) make('span', asSheet ? 'ds-sheet__desc' : 'ds-mi__desc', body).textContent = it.desc;
      if (it.value) make('span', asSheet ? 'ds-sheet__value' : 'ds-mi__value', b).textContent = it.value;
      if (it.kbd && !asSheet) make('kbd', 'ds-kbd', b).textContent = it.kbd;
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        if (it.off) return;
        if (asSheet) closeSheet(); else closeMenus();
        if (it.run) it.run();
      });
    });
    if (!any) return null;
    document.body.appendChild(m);
    var layer;
    if (asSheet) { openSheet(m, { keyboard: false, over: true }); layer = find('sheet'); }
    else {
      var at = o.trigger || { getBoundingClientRect: function () { return { left: x, right: x, top: y - GAP, bottom: y - GAP }; }, setAttribute: function () {}, contains: function () { return false; } };
      openMenu(at, m, { align: o.align });
      layer = find('menu');
      if (!o.trigger) { layer.trigger = null; layer.near = near; layer.back = back; }
    }
    // A click in a frame (an embed in a chat) says nothing to this page but that it lost the focus.
    if (!asSheet) window.addEventListener('blur', closeMenus);
    layer.gone = function () {
      window.removeEventListener('blur', closeMenus);
      if (layer.made && layer.scrim.parentNode) layer.scrim.parentNode.removeChild(layer.scrim);
      if (m.parentNode) m.parentNode.removeChild(m);
    };
    return m;
  }

  // The frame both dialogs share. locked: while onOk runs nothing closes it (Esc, the scrim, a drag, Cancel).
  function dialogFrame(kind, o, onGone) {
    var d = make('div', 'ds ds-sheet ds-dlg ds-dlg--' + kind + (o.wide ? ' ds-dlg--wide' : ''));
    d.hidden = true;
    d.setAttribute('role', kind === 'ask' ? 'alertdialog' : 'dialog');
    d.setAttribute('aria-modal', 'true');
    make('div', 'ds-sheet__grab', d);
    var t = make('div', 'ds-sheet__title ds-dlg__t', d);
    t.id = 'ds-dlg-' + Math.random().toString(36).slice(2, 9);
    d.setAttribute('aria-labelledby', t.id);
    var form = make('form', 'ds-dlg__form', d);
    form.setAttribute('novalidate', '');
    form.addEventListener('submit', function (e) { e.preventDefault(); });
    var body = make('div', 'ds-dlg__body', form), foot = make('div', 'ds-dlg__foot', form);
    var no = make('button', 'ds-btn', foot);
    no.type = 'button';
    no.setAttribute('data-ds-dlg', 'cancel');
    no.textContent = o.cancel || 'Cancel';
    var layer = null;
    var self = {
      el: d, title: t, form: form, body: body, foot: foot, no: no, open: false,
      ok: null,
      button: function (label, cls, icon, type) {
        var b = make('button', 'ds-btn' + (cls ? ' ' + cls : ''), foot);
        b.type = type || 'button';
        if (icon) icInto(b, icon);
        make('span', 'ds-spin', b).setAttribute('aria-hidden', 'true');
        make('span', 'ds-dlg__v', b).textContent = label;
        return b;
      },
      show: function (first) {
        document.body.appendChild(d);
        openSheet(d, { keyboard: !!first, first: first, over: true });
        layer = find('sheet');
        self.open = true;
        layer.gone = function () {
          self.open = false;
          if (layer.made && layer.scrim.parentNode) layer.scrim.parentNode.removeChild(layer.scrim);
          if (d.parentNode) d.parentNode.removeChild(d);
          onGone();
        };
      },
      busy: function (btn, on) {
        if (layer) layer.locked = on;
        d.setAttribute('aria-busy', on ? 'true' : 'false');
        if (on) btn.setAttribute('aria-busy', 'true'); else btn.removeAttribute('aria-busy');
        list(foot, '.ds-btn').forEach(function (b) { if (b !== btn) b.disabled = on; });
      },
      close: function () { if (!layer) return; layer.locked = false; if (self.open) closeSheet(true, layer); },
      // asks(fn): Esc, a press outside, a drag and Cancel ask fn first; true when it takes the closing over (a question is asked).
      asks: function (fn) { if (layer) layer.asks = fn; },
      // One alert line over the body: what went wrong, or that the question changed. '' takes it away.
      alert: function (text) {
        if (self.line) { self.line.parentNode.removeChild(self.line); self.line = null; }
        if (!text) return;
        var a = make('div', 'ds-alert');
        icInto(a, 'alert-circle', 'ds-alert__ic');
        make('span', 'ds-alert__t', a).textContent = text;
        a.setAttribute('role', 'alert');
        body.insertBefore(a, body.firstChild);
        self.line = a;
      },
    };
    no.addEventListener('click', function () { if (!(layer && layer.asks && layer.asks())) self.close(); });
    return self;
  }

  // The same frame for a dialog with a body of its own (a picker, a help page): a title and Cancel. o: { cls, wide, cancel,
  // gone } (gone: it closed, however). The caller fills body and head, then show(first).
  function frame(title, o) {
    o = o || {};
    var f = dialogFrame('form', o, function () { if (f.gone) f.gone(); });
    if (o.cls) f.el.className += ' ' + o.cls;
    f.gone = o.gone || null;
    f.head = f.title;
    f.title = make('span', 'ds-dlg__tt', f.head);
    f.title.textContent = title;
    return f;
  }

  // What a question is about, listed: files with their + and −, commits with their hash and subject.
  function askList(parent, rows, more, draw) {
    if (!rows || !rows.length) return;
    var box = make('div', 'ds-lose', parent), shown = rows.slice(0, LIST_MAX);
    box.setAttribute('role', 'list');
    shown.forEach(function (r) { var row = make('div', 'ds-lose__r', box); row.setAttribute('role', 'listitem'); draw(row, r); });
    var left = rows.length - shown.length + (Number(more) || 0);
    if (left > 0) make('div', 'ds-lose__m', box).textContent = 'and ' + left + ' more';
  }
  function askFile(row, f) {
    if (typeof f === 'string') f = { file: f };
    var s = /^[A-Z]$/.test(String(f.status || '')) ? f.status : LOSE_LETTER[f.status] || '';
    if (f.icon) { var i = make('span', 'ds-lose__ic', row); icInto(i, f.icon); }
    else if (s) make('span', 'ds-lose__s ds-lose__s--' + (s === '!' ? 'x' : s.toLowerCase()) + ' ds-mono', row).textContent = s;
    var n = make('span', 'ds-lose__n ds-mono', row);
    n.textContent = f.file || f.name || '';
    n.title = n.textContent;
    if (f.size) make('span', 'ds-lose__k ds-mono', row).textContent = f.size;
    if (f.add) make('span', 'ds-lose__add ds-mono', row).textContent = '+' + f.add;
    if (f.del) make('span', 'ds-lose__del ds-mono', row).textContent = '\u2212' + f.del;
  }
  // A thing named, with a quiet word at the row's end (a worktree and what it alone holds: Android's and the PC's list).
  function askItem(row, it) {
    var n = make('span', 'ds-lose__n', row);
    n.textContent = it.name || '';
    n.title = n.textContent;
    if (it.note) make('span', 'ds-lose__k', row).textContent = it.note;
  }
  var LOSE_LETTER = { modified: 'M', added: 'A', deleted: 'D', untracked: 'U', renamed: 'R', conflict: '!', conflicted: '!' };
  function askCommit(row, c) {
    make('span', 'ds-lose__c ds-mono', row).textContent = c.short || String(c.hash || '').slice(0, 7);
    var n = make('span', 'ds-lose__n', row);
    n.textContent = c.subject || '';
    n.title = n.textContent;
    if (c.date) make('span', 'ds-lose__k', row).textContent = /\d{4}-\d\d-\d\dT/.test(c.date) ? dateText(c.date, { clock: false }) : c.date;
  }

  // What onOk gave back: { done } closes, { stale } draws the question again, { error, field } is said.
  async function settle(fn, arg) {
    var a;
    try { a = fn ? await fn(arg) : true; } catch (e) { return { error: (e && e.message) || 'That did not work' }; }
    if (a && a.stale && a.preview) return { stale: a.preview };
    if (a && typeof a === 'object' && typeof a.final === 'string') return { final: a.final };
    if (a && typeof a === 'object' && a.ok === false) return { error: a.error || 'That did not work', field: a.field };
    return { done: true };
  }

  function ask(preview, o) {
    o = o || {};
    return new Promise(function (resolve) {
      var answer = false, yes = null, other = null;
      var f = dialogFrame('ask', o, function () { resolve(answer); });
      function draw(p, stale) {
        var had = f.open && f.foot.contains(document.activeElement);
        f.alert('');
        f.title.textContent = p.title || '';
        // o.top (a choice the question turns on) keeps its place and its focus while the words under it change.
        while (f.body.lastChild && f.body.lastChild !== o.top) f.body.removeChild(f.body.lastChild);
        if (o.top && !f.body.firstChild) f.body.appendChild(o.top);
        if (p.body) make('p', 'ds-dlg__p', f.body).textContent = p.body;
        askList(f.body, p.items, p.moreItems, askItem);
        askList(f.body, p.commits, p.moreCommits, askCommit);
        askList(f.body, p.files, p.moreFiles, askFile);
        if (p.conflicts && p.conflicts.length) {
          make('p', 'ds-dlg__p', f.body).textContent = p.conflicts.length === 1 ? 'This file will conflict:' : 'These files will conflict:';
          askList(f.body, p.conflicts, 0, askFile);
        }
        if (p.note) make('p', 'ds-dlg__p', f.body).textContent = p.note;
        if (o.extra) f.body.appendChild(o.extra);
        if (yes) f.foot.removeChild(yes);
        if (other) f.foot.removeChild(other);
        other = o.alt ? f.button(o.alt.label, o.alt.danger ? 'ds-btn--danger' : '') : null;
        if (other) other.addEventListener('click', function () { run(other, o.alt.run, 'alt'); });
        yes = f.button(p.confirm || 'OK', p.danger ? 'ds-btn--danger' : 'ds-btn--primary', typeof o.icon === 'function' ? o.icon(p) : o.icon);
        yes.setAttribute('data-ds-dlg', 'ok');
        yes.addEventListener('click', function () { run(yes, o.onOk, true); });
        if (stale) { f.alert(typeof p.staleWords === 'string' && p.staleWords ? p.staleWords : 'This changed since you were asked. Check it again'); }
        if (had) f.no.focus();
      }
      async function run(btn, fn, value) {
        f.busy(btn, true);
        var a = await settle(fn);
        f.busy(btn, false);
        if (!f.open) { answer = a.done ? value : answer; return; }
        if (a.stale) { draw(a.stale, true); return; }
        // Nothing left to do (what it was about went away meanwhile): said, with Close only.
        if (a.final) { f.alert(a.final); if (yes) { f.foot.removeChild(yes); yes = null; } if (other) { f.foot.removeChild(other); other = null; } f.no.textContent = 'Close'; f.no.focus(); return; }
        if (a.error) { f.alert(a.error); return; }
        answer = value;
        f.close();
      }
      f.form.addEventListener('submit', function (e) { e.preventDefault(); });
      draw(preview || {}, !!(preview && preview.stale));
      // The caller's hand on the open question: other words for another choice, or the reason there are none.
      if (o.bind) o.bind({ draw: function (p) { if (f.open) draw(p, false); }, busy: function (on) { if (f.open) yes.disabled = !!on; }, error: function (t) { if (f.open) { f.alert(t); yes.disabled = true; } } });
      f.show(f.no);
    });
  }

  // Leaving something changed and not saved: one question everywhere (Android: LeaveAsk). -> true to leave.
  function leave(body) {
    return ask({ title: 'Leave this page?', body: typeof body === 'string' && body ? body : 'What you changed here is not saved.', confirm: 'Leave', danger: true }, { cancel: 'Stay' });
  }

  // Option tiles, one of them chosen (a radio group): options is [[value, words, description]]; onPick when the person
  // chooses another, onSet once with the one it starts on.
  function options(o) {
    var g = document.createElement('div');
    g.className = 'ds-opts ds-opts--col';
    g.setAttribute('role', 'radiogroup');
    if (o.labelledBy) g.setAttribute('aria-labelledby', o.labelledBy); else if (o.label) g.setAttribute('aria-label', o.label);
    (o.options || []).forEach(function (q) {
      var b = make('button', 'ds-opt', g);
      b.type = 'button';
      b.setAttribute('role', 'radio');
      make('span', 'ds-opt__t', b).textContent = q[1];
      if (q[2]) make('span', 'ds-opt__d', b).textContent = q[2];
      b.__v = q[0];
      b.addEventListener('click', function () { pick(b); });
    });
    var tiles = list(g, '.ds-opt'), at = null;
    function mark(b) { at = b; tiles.forEach(function (n) { n.setAttribute('aria-checked', n === b ? 'true' : 'false'); n.tabIndex = n === b ? 0 : -1; }); }
    function pick(b) { if (b === at) return; mark(b); if (o.onPick) o.onPick(b.__v); }
    var first = tiles.filter(function (n) { return n.__v === o.value; })[0] || tiles[0];
    if (first) { mark(first); if (o.onSet) o.onSet(first.__v); }
    g.addEventListener('keydown', function (e) {
      var i = tiles.indexOf(document.activeElement), d = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
      if (i < 0 || !d) return;
      e.preventDefault();
      var n = tiles[(i + d + tiles.length) % tiles.length];
      pick(n); n.focus();
    });
    return g;
  }

  function form(o) {
    o = o || {};
    return new Promise(function (resolve) {
      var out = null, fields = o.fields || [], parts = [];
      var f = dialogFrame('form', o, function () { resolve(out); });
      f.title.textContent = o.title || '';
      function control(name) { return f.form.elements[name]; }
      function shown(p) { return !p.el.hidden; }
      function valueOf(p) { return !shown(p) ? '' : p.f.kind === 'number' ? p.box.value : p.f.kind === 'check' ? !!p.input.checked : p.f.kind === 'radio' ? p.value : p.input ? p.input.value : ''; }
      function values() { var v = {}; parts.forEach(function (p) { v[p.f.name] = valueOf(p); }); return v; }
      function say(p, text) {
        if (p.said === text) return;
        p.said = text;
        if (p.box) (p.box.edge || p.box).classList.toggle('is-invalid', !!text);
        if (p.input && p.input.setAttribute) { if (text) p.input.setAttribute('aria-invalid', 'true'); else p.input.removeAttribute('aria-invalid'); }
        if (!p.err) { p.err = make('div', 'ds-dlg__err', p.el); p.err.id = p.id + '-e'; p.err.setAttribute('role', 'alert'); if (p.input) p.input.setAttribute('aria-describedby', p.err.id); }
        p.err.textContent = text || '';
        p.err.hidden = !text;
      }
      function refresh() {
        var bad = false, all = values();
        parts.forEach(function (p) { if (p.f.show) putHidden(p.el, !p.f.show(all)); });
        parts.forEach(function (p) {
          if (!shown(p)) { if (p.said) say(p, ''); return; }
          var v = valueOf(p);
          if (p.f.required && !String(v === null || v === undefined ? '' : v).trim() && !(p.box && p.box.wrong && p.box.wrong())) bad = true;
          if (!p.f.check && p.f.kind !== 'number') return;
          var why = p.box && p.box.wrong ? p.box.wrong() : '';
          if (!why && p.f.check) why = String(v === null || v === undefined ? '' : v).trim() ? p.f.check(v, values()) || '' : '';
          say(p, why);
          if (why) bad = true;
        });
        // The required field empty: the button is greyed until it has words (as the mockup and Android).
        if (o.required && !String(values()[o.required] || '').trim()) bad = true;
        ok.disabled = bad || held;
      }
      // For onChange (a select's): the form's words put right for the new choice, its button held while they are read.
      var held = !!o.held, hand = {
        title: function (t) { f.title.textContent = t; },
        set: function (name, v) { parts.forEach(function (p) { if (p.f.name === name && p.input) p.input.value = v; }); refresh(); },
        values: values,
        hold: function (on) { held = !!on; refresh(); },
      };
      // Words above the fields: the server's own sentence for what the form does (a merge: what comes in, what will conflict).
      if (o.intro) { if (typeof o.intro === 'string') make('p', 'ds-dlg__p', f.body).textContent = o.intro; else f.body.appendChild(o.intro); }
      fields.forEach(function (x, i) {
        // A line of words between the fields: it holds nothing, so it is not among the values.
        if (x.kind === 'note') { make(x.hint ? 'div' : 'p', x.hint ? 'ds-dlg__d' : 'ds-dlg__p', f.body).textContent = x.text || x.label || ''; return; }
        var id = 'ds-dlg-f' + i + '-' + Math.random().toString(36).slice(2, 7), el = make('div', 'ds-dlg__f', f.body), p = { f: x, el: el, id: id, input: null, box: null };
        parts.push(p);
        if (x.kind === 'check') {
          var c = make('label', 'ds-check', el);
          p.input = make('input', 'ds-check__input', c);
          p.input.type = 'checkbox'; p.input.name = x.name; p.input.id = id; p.input.checked = !!x.value;
          icInto(make('span', 'ds-check__box', c), 'check');
          var ct = make('span', 'ds-check__t', c);
          ct.textContent = x.label || '';
          if (x.desc) make('span', 'ds-dlg__d', ct).textContent = x.desc;
          p.input.addEventListener('change', refresh);
          return;
        }
        var l = x.label ? make(x.kind === 'select' || x.kind === 'radio' || WHEN[x.kind] ? 'div' : 'label', 'ds-label', el) : null;
        if (l) { l.textContent = x.label; l.id = id + '-l'; if (l.tagName === 'LABEL') l.htmlFor = id; }
        if (x.kind === 'radio') {
          p.value = x.value;
          el.appendChild(options({ labelledBy: l && l.id, options: x.options, value: x.value, onPick: function (v) { p.value = v; if (ok) refresh(); }, onSet: function (v) { p.value = v; } }));
          return;
        }
        if (x.kind === 'select') {
          // A select's third item is whether it is off; a form's options may carry a description there (a radio's), which is not that.
          p.input = select({ id: id, name: x.name, labelEl: l, label: x.label ? undefined : x.name, options: (x.options || []).map(function (q) { return typeof q[2] === 'string' ? [q[0], q[1]] : q; }), value: x.value });
          el.appendChild(p.input);
          p.input.addEventListener('change', function () { refresh(); if (o.onChange) o.onChange(x.name, p.input.value, hand); });
          return;
        }
        if (WHEN[x.kind]) {
          p.input = when({ kind: x.kind, id: id, name: x.name, labelEl: l, label: x.label ? undefined : x.name, value: x.value, min: x.min, max: x.max, optional: x.optional });
          el.appendChild(p.input);
          if (x.desc) make('div', 'ds-dlg__d', el).textContent = x.desc;
          p.input.addEventListener('change', function () { if (p.said) say(p, ''); refresh(); });
          return;
        }
        p.box = field(Object.assign({}, x, { id: id, label: '', named: true, cls: [x.cls, x.kind === 'area' || x.lines ? 'ds-dlg__area' : ''].filter(Boolean).join(' ') }));
        p.input = p.box.input;
        el.appendChild(p.box);
        if (x.desc) make('div', 'ds-dlg__d', el).textContent = x.desc;
        p.input.addEventListener('input', function () { if (p.said) say(p, ''); refresh(); });
      });
      var ok = null;
      var ex = null;
      if (o.extra) { ex = typeof o.extra === 'function' ? o.extra({ values: values, refresh: refresh }) : o.extra; if (ex) f.body.appendChild(ex); }
      // plainOk: a default button, not the primary one (a list's own act beside Done); noOk: no button but the close.
      ok = f.button(o.okLabel || 'Save', o.danger ? 'ds-btn--danger' : o.plainOk ? '' : 'ds-btn--primary', o.okIcon, 'submit');
      ok.setAttribute('data-ds-dlg', 'ok');
      if (o.noOk) { ok.hidden = true; ok.style.display = 'none'; }
      refresh();
      f.form.addEventListener('submit', async function (e) {
        e.preventDefault();
        if (ok.disabled || ok.getAttribute('aria-busy') === 'true') return;
        var v = values();
        if (o.required && !String(v[o.required] || '').trim()) {
          var r = control(o.required), box = r && r.closest('.ds-field, .ds-area');
          if (box) box.classList.add('is-invalid');
          if (r) r.focus();
          return;
        }
        f.alert('');
        if (o.onOk) {
          f.busy(ok, true);
          var a = await settle(o.onOk, v);
          f.busy(ok, false);
          if (a.error) {
            var p = parts.filter(function (q) { return q.f.name === a.field; })[0];
            if (p) { say(p, a.error); if (p.input) p.input.focus(); } else f.alert(a.error);
            return;
          }
        }
        out = v;
        f.close();
      });
      // Enter in a text field presses the button; in a text area it is a new line.
      f.el.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && e.target.matches && e.target.matches('input.ds-field__input') && !e.isComposing) { e.preventDefault(); f.form.requestSubmit(ok); }
      });
      // The first text field has the focus with its words selected; on a phone the keyboard waits to be asked for, unless
      // the form is that one field.
      var first = parts.filter(function (p) { return p.box; })[0], want = first && (!onPhone() || parts.length === 1);
      f.show(null);
      // Typed words are not thrown away unasked: with three fields changed, or any in a form of five or more, Esc, a press
      // outside, a drag and Cancel ask first. The boxes of o.extra that were there at the start count as its fields.
      var more = (ex ? list(ex, 'input, textarea, [role=switch], [role=checkbox], .ds-field--select') : []).map(function (el) { return { el: el, was: stateOf(el) }; });
      var was = values();
      function stateOf(el) { var a = el.getAttribute('aria-checked'); return a !== null ? a : el.type === 'checkbox' || el.type === 'radio' ? String(el.checked) : String(el.value === undefined ? el.textContent : el.value); }
      if (!o.noOk) f.asks(function () {
        var now = values(), n = parts.filter(function (p) { return now[p.f.name] !== was[p.f.name]; }).length
          + more.filter(function (m) { return m.el.isConnected && stateOf(m.el) !== m.was; }).length;
        if (!n || (n < 3 && parts.length + more.length < 5)) return false;
        leave().then(function (yes) { if (yes) f.close(); });
        return true;
      });
      if (want) {
        first.input.focus();
        if (first.input.tagName === 'INPUT') { if (typeof first.f.select === 'number') first.input.setSelectionRange(0, first.f.select); else first.input.select(); }
      }
    });
  }

  // ═══ Phase 7c: the page every remaining tab is built from (docs/build/redesign-7c.md, 1.1 and 1.2) ═══
  //
  // Each returns an element; none keeps a clock or asks a server. What a screen changes later it changes on the element
  // (setValue, setError, set, append), which writes only what differs, so a poll with the same answer draws nothing.
  //
  //   CrundiDS.empty({ icon, title, body, actions: [{ label, icon, primary, onClick }] })   nothing here yet, or nothing matches
  //   CrundiDS.failed(text, onRetry)                    why it did not load, and Retry (busy while what onRetry gives back settles)
  //   CrundiDS.notLoaded('the notes', err, onRetry, { icon, name, again })   the one form for a load that failed: "Could not load the
  //     notes: <reason>" with Retry, or the empty state "This server does not support notes" when the server has no such route.
  //   CrundiDS.answer(res, what)                        a fetch's answer as an object, or a throw (err.missing: no such route)
  //   CrundiDS.leave()                                  "Leave this page?", for anything changed and not saved
  //   CrundiDS.notice({ tone: 'bad' | 'warn' | 'info' | 'done', text, icon, action: { label, icon, onClick }, onClose })   the line at the top of a page
  //   CrundiDS.loading(label)                           the spinner, shown only once 200 ms have passed: the first time only
  //   CrundiDS.set({ label, desc, control, value, note, clip, stack, off, onClick, title })
  //     a setting row for a ds-card--list. control: an element at the right (a switch, a select, a button, a field), named by the
  //     label. value with onClick: the row is a button with its value and a chevron. off: greyed (desc says why).
  //     note: a few small words on the name's line instead of a value; the desc then has the row's full width. clip: the desc is
  //     somebody's own words (a skill's, a server's), so it is two lines at most; a press opens it, unless the row opens a page.
  //     el.setDesc(text), el.setError(text), el.setValue(text), el.setOff(on); '' takes the line away.
  //   CrundiDS.kv([{ k, v, copy, words, title, href }])   keys and values; href: the value is a link; copy: true, or the text to copy when it is not v; words: not
  //     mono. el.set(rows) again, writing only what changed (a selection in a value that did not change is kept).
  //   CrundiDS.pre({ text, label, copy, fill, max })    output. el.set(text), el.append(text, 'err' | 'warn'), el.clear(), el.all() (its words).
  //     It follows its end until it is scrolled up. copy: false for none. max: how many pieces are kept (4000), oldest dropped.
  //   CrundiDS.search({ placeholder, onInput(value), value })   el.value, el.clear(), el.focus(). Esc clears; an icon and a row of its
  //     own on the phone. onInput has the value trimmed, only when it changed.
  //   CrundiDS.field({ kind, name, value, label, placeholder, mono, … })   one field as CrundiDS.form draws it (its kinds but select,
  //     check, radio, note), for a page: el.input is the control, el.value what it holds. label: its accessible name, when no
  //     ds-label is over it (then id).
  //   CrundiDS.copy(text, said)                         to the clipboard, with the short message "Copied" (or said), or why not

  function actionButton(parent, a, cls) {
    var b = make('button', 'ds-btn' + (cls ? ' ' + cls : ''), parent);
    b.type = 'button';
    if (a.icon) icInto(b, a.icon);
    make('span', 'ds-spin', b).setAttribute('aria-hidden', 'true');
    make('span', '', b).textContent = a.label || '';
    on(b, 'click', function (e) {
      if (b.getAttribute('aria-busy') === 'true') return;
      var p = a.onClick ? a.onClick(e) : null;
      if (!p || typeof p.then !== 'function') return;
      b.setAttribute('aria-busy', 'true');
      var done = function () { b.removeAttribute('aria-busy'); };
      p.then(done, done);
    });
    return b;
  }

  function empty(o) {
    o = o || {};
    var el = make('div', 'ds-empty');
    if (o.icon) icInto(make('span', 'ds-empty__ic', el), o.icon);
    make('div', 'ds-empty__t', el).textContent = o.title || '';
    if (o.body) make('div', 'ds-empty__s', el).textContent = o.body;
    var acts = (o.actions || []).filter(Boolean);
    if (acts.length) {
      var row = make('div', 'ds-empty__a', el);
      acts.forEach(function (a) { actionButton(row, a, a.primary ? 'ds-btn--primary' : ''); });
    }
    return el;
  }

  var NOTICE_ICONS = { bad: 'alert-triangle', warn: 'alert-triangle', info: 'info', done: 'check' };
  function notice(o) {
    o = o || {};
    var tone = Object.prototype.hasOwnProperty.call(NOTICE_ICONS, o.tone) ? o.tone : 'info';
    var el = make('div', 'ds-alert ds-alert--' + tone);
    el.setAttribute('role', tone === 'bad' ? 'alert' : 'status');
    icInto(el, o.icon || NOTICE_ICONS[tone], 'ds-alert__ic');
    make('span', 'ds-alert__t', el).textContent = o.text || '';
    if (o.action) actionButton(el, o.action, 'ds-btn--sm ds-alert__act');
    // onClose: it can be sent away (the x, or a finger's drag to the side).
    if (o.onClose) {
      var x = make('button', 'ds-ib ds-ib--row ds-alert__x', el);
      x.type = 'button'; x.title = 'Dismiss'; x.setAttribute('aria-label', 'Dismiss');
      icInto(x, 'x');
      x.addEventListener('click', function () { if (el.parentNode) el.parentNode.removeChild(el); o.onClose(); });
    }
    return el;
  }
  // A list or a page that did not load: what, and the server's reason. what: 'the notes'. A route the server does not have
  // (err.missing, from answer below) is the empty state instead. again: something of it is on screen already.
  function notLoaded(what, err, onRetry, o) {
    o = o || {};
    if (err && err.missing) return empty({ icon: o.icon, title: 'This server does not support ' + (o.name || what), body: 'Update the server to use it.' });
    var why = String((err && err.message) || err || '').trim();
    return failed('Could not ' + (o.again ? 'refresh ' : 'load ') + what + (why ? ': ' + why : ''), onRetry);
  }
  // A fetch's answer as an object, or a throw whose words can be shown. missing on the error: the server has no such route
  // (404 with nothing said, or the words every unknown address gets), so it is older than this page.
  function answer(res, what) {
    return res.json().catch(function () { return null; }).then(function (d) {
      if (res.status === 405 || (res.status === 404 && (!d || !d.error || d.error === 'Not found'))) { var m = new Error('This server does not support ' + (what || 'this')); m.missing = true; throw m; }
      if (!d) throw new Error('The server gave no proper answer (' + res.status + ')');
      return d;
    });
  }
  function failed(text, onRetry) {
    return notice({ tone: 'bad', text: text || 'That did not work', action: onRetry ? { label: 'Retry', icon: 'refresh', onClick: onRetry } : null });
  }

  function loading(label) {
    var el = make('div', 'ds-load');
    el.setAttribute('role', 'status');
    el.setAttribute('aria-label', label || 'Loading');
    make('span', 'ds-spin', el).setAttribute('aria-hidden', 'true');
    return el;
  }

  function newId(p) { return p + '-' + Math.random().toString(36).slice(2, 9); }

  // Words of two lines at most, that a press opens and folds. They are a button only while they are longer than that: told by
  // one observer when their box changes, never measured on a clock.
  var clipSeen = null;
  function clipFit(n) {
    if (n.classList.contains('is-open')) return;
    var more = n.scrollHeight > n.clientHeight + 1;
    putClass(n, 'is-more', more);
    put(n, 'more', more, function (v) {
      if (v) { n.setAttribute('role', 'button'); n.setAttribute('tabindex', '0'); n.setAttribute('aria-expanded', 'false'); }
      else { n.removeAttribute('role'); n.removeAttribute('tabindex'); n.removeAttribute('aria-expanded'); }
    });
  }
  function clip(n) {
    var turn = function () {
      if (!n.classList.contains('is-more') || String(window.getSelection && window.getSelection() || '')) return;
      n.setAttribute('aria-expanded', String(n.classList.toggle('is-open')));
      clipFit(n);
    };
    on(n, 'click', turn);
    on(n, 'keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); turn(); } });
    if (!clipSeen && window.ResizeObserver) clipSeen = new window.ResizeObserver(function (l) { l.forEach(function (x) { if (x.target.isConnected) clipFit(x.target); else clipSeen.unobserve(x.target); }); });
    if (clipSeen) clipSeen.observe(n);
  }

  function set(o) {
    o = o || {};
    var go = typeof o.onClick === 'function', note = !!o.note && !o.stack;
    var el = make(go ? 'button' : 'div', 'ds-set' + (go ? ' ds-set--go' : '') + (o.stack ? ' ds-set--stack' : '') + (note ? ' ds-set--note' : ''));
    if (go) { el.type = 'button'; on(el, 'click', o.onClick); }
    if (o.title) el.setAttribute('title', o.title);
    var w = make('span', 'ds-set__w', el), ctl = o.control || null;
    // The name presses a switch and puts the writer in a field; a select only takes the focus, as it does everywhere, and a
    // plain button is not pressed by it: it says what it does ("Change"), so its own words stay, after the row's name.
    var target = ctl && (ctl.input || ctl), tag = target ? String(target.tagName || '').toUpperCase() : '', isSelect = !!(target && (target.__dsSelect || target.__dsWhen));
    var plain = tag === 'BUTTON' && !isSelect && !target.getAttribute('role');
    var press = !isSelect && !plain && (tag === 'BUTTON' || tag === 'INPUT' || tag === 'TEXTAREA');
    var l = make(press ? 'label' : 'span', 'ds-set__l', w);
    l.textContent = o.label || '';
    l.id = newId('ds-set');
    var lines = {}, value = null;
    function line(kind, text) {
      if (!lines[kind]) {
        if (!text) return;
        var n = lines[kind] = make('span', 'ds-set__' + kind + (kind === 'd' && o.clip ? ' ds-set__d--clip' : ''), null);
        n.id = l.id + '-' + kind;
        if (kind === 'e') n.setAttribute('role', 'alert');
        // What went wrong is under the row, over all of it: beside a control it would be a narrow column.
        if (kind === 'e' && !o.stack) el.appendChild(n); else if (kind === 'd' && lines.e && o.stack) w.insertBefore(n, lines.e); else w.appendChild(n);
        if (kind === 'd' && o.clip && !go) clip(n);
      }
      putText(lines[kind], text || '');
      putHidden(lines[kind], !text);
      if (kind === 'd' && o.clip && !go && el.isConnected) clipFit(lines.d);
      if (kind === 'e' && target && target.setAttribute) put(target, 'invalid', !!text, function (v) { if (v) target.setAttribute('aria-invalid', 'true'); else target.removeAttribute('aria-invalid'); });
      if (target && target.setAttribute) put(target, 'described', ['d', 'e'].filter(function (k) { return lines[k] && !lines[k].hidden; }).map(function (k) { return lines[k].id; }).join(' '), function (v) { if (v) target.setAttribute('aria-describedby', v); else target.removeAttribute('aria-describedby'); });
    }
    if (ctl || go || note || o.value !== undefined) {
      var c = make('span', 'ds-set__c', el);
      if (note) make('span', 'ds-set__n', c).textContent = o.note;
      else if (o.value !== undefined || go) { value = make('span', 'ds-set__v', c); putText(value, o.value === undefined || o.value === null ? '' : String(o.value)); }
      if (ctl) c.appendChild(ctl);
      if (go) icInto(c, 'chevron-right', 'ds-set__chev');
    }
    if (press) { if (!target.id) target.id = l.id + '-c'; l.setAttribute('for', target.id); }
    if (press || isSelect || plain) {
      var words = isSelect ? target.querySelector('.ds-field__v') : plain ? target : null;
      if (words && !words.id) words.id = l.id + '-v';
      target.setAttribute('aria-labelledby', l.id + (words ? ' ' + words.id : ''));
    }
    if (isSelect) on(l, 'click', function () { if (!target.disabled) target.focus(); });
    el.setDesc = function (t) { line('d', t); };
    el.setError = function (t) { line('e', t); };
    el.setValue = function (t) { if (value) putText(value, t === undefined || t === null ? '' : String(t)); };
    el.setOff = function (off) {
      putClass(el, 'ds-set--off', !!off && !go);
      var b = go ? el : target;
      if (b && 'disabled' in b) put(b, 'disabled', !!off, function (v) { b.disabled = v; });
    };
    if (o.desc) line('d', o.desc);
    if (o.off) el.setOff(true);
    return el;
  }

  function copyText(text, said) {
    var t = String(text === undefined || text === null ? '' : text);
    if (!t) return Promise.resolve(false);
    var say = function (words, kind) { if (window.CrundiToast) window.CrundiToast.show(words, kind); };
    var yes = function () { say(said || 'Copied'); return true; };
    // No clipboard for this page (plain http), or the browser refused: the older way, from a text box off the screen.
    var older = function () {
      var back = document.activeElement, ta = make('textarea', '', document.body), ok = false;
      ta.value = t; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.top = '0'; ta.style.opacity = '0';
      ta.select();
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      ta.parentNode.removeChild(ta);
      if (back && back.focus) back.focus({ preventScroll: true });
      if (ok) return yes();
      say('Could not copy', 'error');
      return false;
    };
    if (window.navigator && navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(t).then(yes, older);
    return Promise.resolve(older());
  }
  function rowTool(parent, icon, label, cls, run) {
    var b = make('button', 'ds-ib ds-ib--row' + (cls ? ' ' + cls : ''), parent);
    b.type = 'button';
    b.setAttribute('title', label);
    b.setAttribute('aria-label', label);
    icInto(b, icon);
    on(b, 'click', run);
    return b;
  }

  function kv(rows) {
    var el = make('div', 'ds-kv'), at = [];
    el.set = function (next) {
      next = (next || []).filter(Boolean);
      while (at.length > next.length) el.removeChild(at.pop().r);
      next.forEach(function (x, i) {
        var p = at[i];
        if (!p) { p = at[i] = { r: make('div', 'ds-kv__r', el) }; p.k = make('span', 'ds-kv__k', p.r); p.v = make('span', 'ds-kv__v', p.r); p.b = p.a = null; }
        var v = x.v === undefined || x.v === null ? '' : String(x.v);
        p.copy = x.copy === true ? v : x.copy ? String(x.copy) : '';
        putText(p.k, String(x.k || ''));
        // A link in the value's place: made once, its words and address written when they differ.
        if (x.href && !p.a) { putText(p.v, ''); p.a = make('a', 'ds-kv__a', p.v); p.a.target = '_blank'; p.a.rel = 'noopener'; }
        if (!x.href && p.a) { p.v.removeChild(p.a); p.a = null; }
        if (p.a) put(p.a, 'href', String(x.href), function (t) { p.a.setAttribute('href', t); });
        putText(p.a || p.v, v);
        putClass(p.v, 'ds-kv__v--words', !!x.words);
        put(p.v, 'title', x.title || '', function (t) { if (t) p.v.setAttribute('title', t); else p.v.removeAttribute('title'); });
        if (p.copy && !p.b) p.b = rowTool(p.r, 'copy', 'Copy', '', function () { copyText(p.copy); });
        if (p.b) { putHidden(p.b, !p.copy); put(p.b, 'label', 'Copy ' + lower(String(x.k || '')), function (t) { p.b.setAttribute('aria-label', t); p.b.setAttribute('title', t); }); }
      });
    };
    el.set(rows);
    return el;
  }

  var END_SLACK = 24;      // this near its end, output still follows it
  function pre(o) {
    o = o || {};
    var copies = o.copy !== false, el = make('div', 'ds-pre' + (copies ? ' ds-pre--copy' : '') + (o.fill ? ' ds-pre--fill' : ''));
    var t = make('pre', 'ds-pre__t', el), max = Number(o.max) || 4000;
    t.setAttribute('tabindex', '0');
    t.setAttribute('role', 'region');
    t.setAttribute('aria-label', o.label || 'Output');
    if (copies) rowTool(el, 'copy', 'Copy', 'ds-pre__copy', function () { copyText(el.all()); });
    var whole = null;      // what set() last wrote, while nothing was appended since
    // Read before a write: is it at its end? Not laid out yet (0 high) counts as at its end.
    function atEnd() { return t.scrollHeight - t.scrollTop - t.clientHeight <= END_SLACK; }
    function follow(was) { if (was) t.scrollTop = t.scrollHeight; }
    el.all = function () { return t.textContent; };
    el.clear = function () { el.set(''); };
    el.set = function (text) {
      text = String(text === undefined || text === null ? '' : text);
      if (whole === text) return;
      var was = atEnd();
      t.textContent = text;
      whole = text;
      follow(was);
    };
    el.append = function (text, kind) {
      text = String(text === undefined || text === null ? '' : text);
      if (!text) return;
      var was = atEnd();
      whole = null;
      if (kind === 'err' || kind === 'warn') make('span', kind === 'err' ? 'ds-pre__e' : 'ds-pre__w', t).textContent = text; else t.appendChild(document.createTextNode(text));
      while (t.childNodes && t.childNodes.length > max) t.removeChild(t.firstChild);
      follow(was);
    };
    // For a screen that shows it after it was written while hidden: a box that is not laid out cannot be scrolled.
    el.toEnd = function () { t.scrollTop = t.scrollHeight; };
    el.set(o.text);
    return el;
  }

  function search(o) {
    o = o || {};
    var name = o.placeholder || 'Search', el = make('div', 'ds-search');
    el.setAttribute('role', 'search');
    var open = make('button', 'ds-ib ds-search__open', el);
    open.type = 'button';
    open.setAttribute('title', name);
    open.setAttribute('aria-label', name);
    open.setAttribute('aria-expanded', 'false');
    icInto(open, 'search');
    var box = make('label', 'ds-field ds-field--28', make('div', 'ds-search__row', el));
    icInto(box, 'search');
    var input = make('input', 'ds-field__input', box), last = '';
    input.type = 'text';
    input.setAttribute('role', 'searchbox');
    input.setAttribute('inputmode', 'search');
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('autocapitalize', 'off');
    input.setAttribute('spellcheck', 'false');
    input.setAttribute('placeholder', name);
    input.setAttribute('aria-label', name);
    var x = rowTool(box, 'x', 'Clear', 'ds-search__x', function (e) { if (e && e.preventDefault) e.preventDefault(); put1(''); input.focus(); });
    function small() { return open.getClientRects ? open.getClientRects().length > 0 : false; }
    function said() {
      var v = String(input.value || '').trim();
      putHidden(x, !input.value);
      if (v === last) return;
      last = v;
      if (o.onInput) o.onInput(v);
    }
    function put1(v) { input.value = v; said(); }
    function show(yes) {
      el.classList.toggle('is-open', yes);
      open.classList.toggle('is-open', yes);
      open.setAttribute('aria-expanded', yes ? 'true' : 'false');
      var bar = el.closest && el.closest('.ds-bar');
      if (bar) bar.classList.toggle('ds-bar--find', yes);
    }
    // Closing it takes the words away too: a list never stays filtered by words that cannot be seen.
    function shut() { put1(''); show(false); if (small()) open.focus(); }
    on(open, 'click', function () { if (el.classList.contains('is-open')) shut(); else { show(true); input.focus(); } });
    on(input, 'input', said);
    on(input, 'keydown', function (e) {
      if (e.key !== 'Escape' || e.isComposing) return;
      if (input.value) { e.preventDefault(); e.stopPropagation(); put1(''); }
      else if (small() && el.classList.contains('is-open')) { e.preventDefault(); e.stopPropagation(); shut(); }
    });
    el.input = input;
    Object.defineProperty(el, 'value', { configurable: true, get: function () { return last; }, set: function (v) { put1(String(v || '')); if (v) show(true); } });
    el.clear = function () { shut(); };
    el.focus = function () { show(true); input.focus(); };
    input.value = o.value || '';
    last = String(input.value || '').trim();
    putHidden(x, !input.value);
    if (last) show(true);
    return el;
  }

  // ─── A picture fitted, zoomed and moved (Files' picture, 7b F10; the media viewer, redesign-7c.md 3.3) ───
  //
  //   CrundiDS.zoom(box, img, { bar, pctCls, onChange(k) }) -> { fit(), by(f), set(k), level(), write() }
  //     box: what the picture sits in; it takes the pointer and the keys (it is made focusable). img: the <img> in it, fitted
  //     by the screen's own CSS (never larger than its own size, nor than the box): fitted is 1. The wheel (with Ctrl, or a
  //     trackpad's pinch, faster), two fingers, + and -, a double click zoom about the point; a drag or the arrows move it
  //     while it is zoomed; 0 fits it. bar: where its buttons go, zoom out, the percentage (which fits it, or shows it at its
  //     own size) and zoom in; pctCls: a class more for the percentage. The box carries is-zoomed while it is zoomed. It
  //     writes on events only, a transform on the picture: nothing runs between them. A key it used is preventDefault'ed.

  function zoom(box, img, o) {
    o = o || {};
    var z = { k: 1, x: 0, y: 0 }, pts = {}, start = null, pct = null, pctT = null;
    img.draggable = false;
    box.tabIndex = 0;
    function zb(name, label, run) {
      var b = make('button', 'ds-ib', o.bar);
      b.type = 'button'; b.title = label; b.setAttribute('aria-label', label);
      icInto(b, name);
      b.addEventListener('click', run);
      return b;
    }
    if (o.bar) {
      zb('minus', 'Zoom out', function () { by(1 / 1.5); });
      pct = make('button', 'ds-btn ds-btn--ghost ds-btn--sm' + (o.pctCls ? ' ' + o.pctCls : ''), o.bar);
      pct.type = 'button'; pct.title = 'Fit it, or its own size';
      pctT = make('span', '', pct);
      pct.addEventListener('click', function () { if (z.k === 1) { var r = full(); if (Math.abs(r - 1) > 0.01) set(r); else set(2); } else fit(); });
      zb('plus', 'Zoom in', function () { by(1.5); });
    }
    // Its own size, against the fitted one.
    function full() { return img.naturalWidth && img.offsetWidth ? img.naturalWidth / img.offsetWidth : 1; }
    function hold() {
      var ex = Math.max(0, (img.offsetWidth * z.k - box.clientWidth) / 2), ey = Math.max(0, (img.offsetHeight * z.k - box.clientHeight) / 2);
      z.x = Math.max(-ex, Math.min(ex, z.x)); z.y = Math.max(-ey, Math.min(ey, z.y));
    }
    function write() {
      hold();
      var tf = z.k === 1 ? '' : 'translate(' + z.x.toFixed(1) + 'px,' + z.y.toFixed(1) + 'px) scale(' + z.k.toFixed(4) + ')';
      if (img.style.transform !== tf) img.style.transform = tf;
      if (box.classList.contains('is-zoomed') !== z.k > 1) box.classList.toggle('is-zoomed', z.k > 1);
      if (pctT) putText(pctT, Math.round(z.k / full() * 100) + '%');
      if (o.onChange) o.onChange(z.k);
    }
    function set(k, px, py) {
      var max = Math.max(8, full() * 8);
      k = Math.max(1, Math.min(max, k));
      // The point under the pointer stays where it is.
      var r = box.getBoundingClientRect(), cx = (px === undefined ? r.left + r.width / 2 : px) - r.left - r.width / 2, cy = (py === undefined ? r.top + r.height / 2 : py) - r.top - r.height / 2;
      z.x = cx - (cx - z.x) * (k / z.k); z.y = cy - (cy - z.y) * (k / z.k); z.k = k;
      write();
    }
    function by(f, px, py) { set(z.k * f, px, py); }
    function fit() { z.k = 1; z.x = z.y = 0; write(); }

    img.addEventListener('load', write);
    box.addEventListener('wheel', function (e) { e.preventDefault(); by(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)), e.clientX, e.clientY); }, { passive: false });
    box.addEventListener('dblclick', function (e) { if (z.k > 1) fit(); else set(Math.max(2, full()), e.clientX, e.clientY); });
    box.addEventListener('keydown', function (e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === '+' || e.key === '=') by(1.5); else if (e.key === '-') by(1 / 1.5); else if (e.key === '0') fit();
      else if (z.k > 1 && /^Arrow/.test(e.key)) { z.x += e.key === 'ArrowLeft' ? 40 : e.key === 'ArrowRight' ? -40 : 0; z.y += e.key === 'ArrowUp' ? 40 : e.key === 'ArrowDown' ? -40 : 0; write(); }
      else return;
      e.preventDefault();
    });
    function two() { var k = Object.keys(pts); return k.length < 2 ? null : [pts[k[0]], pts[k[1]]]; }
    function begin() {
      var t = two(), k = Object.keys(pts);
      start = t ? { d: Math.hypot(t[0].x - t[1].x, t[0].y - t[1].y) || 1, k: z.k } : k.length ? { x: pts[k[0]].x - z.x, y: pts[k[0]].y - z.y } : null;
    }
    box.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      pts[e.pointerId] = { x: e.clientX, y: e.clientY };
      try { box.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
      begin();
    });
    box.addEventListener('pointermove', function (e) {
      if (!pts[e.pointerId] || !start) return;
      pts[e.pointerId] = { x: e.clientX, y: e.clientY };
      var t = two();
      if (t && start.d) set(start.k * Math.hypot(t[0].x - t[1].x, t[0].y - t[1].y) / start.d, (t[0].x + t[1].x) / 2, (t[0].y + t[1].y) / 2);
      else if (z.k > 1 && start.x !== undefined) { z.x = e.clientX - start.x; z.y = e.clientY - start.y; write(); }
    });
    function lift(e) { if (pts[e.pointerId]) { delete pts[e.pointerId]; begin(); } }
    box.addEventListener('pointerup', lift);
    box.addEventListener('pointercancel', lift);
    write();
    return { fit: fit, by: by, set: set, write: write, level: function () { return z.k; } };
  }

  // ─── The date and time picker (redesign-7c.md, 1.4; Android: DsWhenField; both held to scripts/fixtures/when.json) ───
  //
  //   CrundiDS.when({ kind: 'date' | 'time' | 'datetime', value, min, max, optional, label | labelEl, onChange, id, name, size: 32 | 28, disabled })
  //     -> the field, a <button>. .value is 'YYYY-MM-DD', 'HH:MM' or 'YYYY-MM-DDTHH:MM', local, as the browser's own inputs give it, or
  //     '' when it is not set; setting it (or setValue(v)) says nothing. What the person chose is taken when the picker closes, however it
  //     closes, once: then `input`, `change` and onChange(value). Nothing chosen, nothing changes. min and max are values of the same
  //     kind (a day for a datetime too); setLimits(min, max). optional: the picker has Clear.
  //   A day chosen closes a date; a time and a datetime have Done. Keys: the arrows a day or a week, Page Up and Down a month, Home and End the
  //   week, Enter chooses; in the time's columns Up and Down, Left and Right between them, and any minute typed over them ("9:07", "907").
  //   CrundiDS.whenParts: its pure parts (text, grid, typed, firstDay, clamp), and body(o), the picker alone, as the style page draws it.
  //   "Today" is read when it opens; nothing ticks.

  var WHEN = { date: 1, time: 1, datetime: 1 };
  var MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function dayStr(y, m, d) { var x = new Date(2000, 0, 1); x.setFullYear(y, m, d); return ('000' + x.getFullYear()).slice(-4) + '-' + two(x.getMonth() + 1) + '-' + two(x.getDate()); }
  function dayOf(s) { var a = s.split('-').map(Number), x = new Date(2000, 0, 1); x.setFullYear(a[0], a[1] - 1, a[2]); return x; }
  function shiftDay(s, n) { var x = dayOf(s); return dayStr(x.getFullYear(), x.getMonth(), x.getDate() + n); }
  // A month on or back: the same day of it, or its last.
  function shiftMonth(s, n) { var x = dayOf(s), last = new Date(x.getFullYear(), x.getMonth() + n + 1, 0).getDate(); return dayStr(x.getFullYear(), x.getMonth() + n, Math.min(x.getDate(), last)); }
  // A value of the kind, or '': a day that does not exist (31 Feb) is not one.
  function whenValue(kind, v) {
    var m = /^(\d{4}-\d\d-\d\d)?(?:[T ](?=\d))?(?:(\d\d:\d\d)(?::\d\d(?:\.\d+)?)?)?$/.exec(String(v === undefined || v === null ? '' : v).trim());
    if (!m) return '';
    var d = m[1] || '', t = m[2] || '';
    if (d && shiftDay(d, 0) !== d) d = '';
    if (t && (Number(t.slice(0, 2)) > 23 || Number(t.slice(3)) > 59)) t = '';
    return kind === 'date' ? d : kind === 'time' ? t : d && t ? d + 'T' + t : '';
  }
  function whenText(kind, v) {
    v = whenValue(kind, v);
    if (!v) return { day: '', time: '' };
    var d = kind === 'time' ? '' : v.slice(0, 10), x = d ? dayOf(d) : null;
    return { day: x ? DAY_NAMES[x.getDay()].slice(0, 3) + ' ' + x.getDate() + ' ' + MONTHS[x.getMonth()] + ' ' + x.getFullYear() : '', time: kind === 'date' ? '' : v.slice(-5) };
  }
  // The 42 days shown for a month, from the first day of the week its first day is in.
  function whenGrid(year, month, first) {
    var lead = (new Date(year, month, 1).getDay() - first + 7) % 7, out = [];
    for (var i = 0; i < 42; i++) out.push(dayStr(year, month, 1 - lead + i));
    return out;
  }
  // What is typed over the columns: "9", "09:07", "9.07", "907", "1745". '' when it is not a time.
  function whenTyped(t) {
    t = String(t || '').trim();
    var m = /^(\d{1,2})[:. h](\d{1,2})$/i.exec(t) || /^(\d{1,2})$/.exec(t) || /^(\d{1,2})(\d\d)$/.exec(t);
    if (!m) return '';
    var h = Number(m[1]), n = Number(m[2] || 0);
    return h > 23 || n > 59 ? '' : two(h) + ':' + two(n);
  }
  // The week's first day here (0 is Sunday): the browser's own word for the locale, else its region's.
  function whenFirst(lang) {
    lang = lang || (window.navigator && navigator.language) || 'en-GB';
    try {
      var L = new Intl.Locale(lang), info = L.getWeekInfo ? L.getWeekInfo() : L.weekInfo;
      if (info && info.firstDay) return info.firstDay % 7;
    } catch (e) { /* an engine that does not say */ }
    var region = (String(lang).split('-')[1] || (String(lang).slice(0, 2) === 'en' ? 'US' : '')).toUpperCase();
    return /^(US|CA|MX|BR|JP|IN|IL|KR|TW|HK|PH|ZA|TH|CO|PE|VE|SA|ID|PK|BD|SG)$/.test(region) ? 0 : /^(AE|AF|BH|DJ|DZ|EG|IQ|IR|JO|KW|LY|OM|QA|SD|SY)$/.test(region) ? 6 : region === 'MV' ? 5 : 1;
  }
  function whenClamp(kind, v, min, max) {
    if (!v) return v;
    var lo = min ? (kind === 'datetime' && min.length === 10 ? min + 'T00:00' : min) : '', hi = max ? (kind === 'datetime' && max.length === 10 ? max + 'T23:59' : max) : '';
    return lo && v < lo ? lo : hi && v > hi ? hi : v;
  }
  function limitOf(kind, v) { return kind === 'datetime' ? whenValue('datetime', v) || whenValue('date', v) : whenValue(kind, v); }

  // The picker: what is inside the popover or the sheet. o: { kind, value, min, max, optional, today, first, onDone(), touch }.
  // .draft is what is chosen so far ('' until something is), .cleared that Clear was pressed.
  function whenBody(o) {
    var kind = o.kind, hasDay = kind !== 'time', hasTime = kind !== 'date', min = o.min || '', max = o.max || '';
    var el = make('div', 'ds-when'), b = make('div', 'ds-when__b', el);
    var day = hasDay && o.value ? o.value.slice(0, 10) : '', time = hasTime && o.value ? o.value.slice(-5) : '';
    var today = o.today || '', first = o.first || 0, cells = [], cur, shown, monthEl, prev, next, hours = [], mins = [], input = null, box = null;
    el.draft = '';
    function dayOff(d) { return (min && d < min.slice(0, 10)) || (max && d > max.slice(0, 10)); }
    function within(d) { return min && d < min.slice(0, 10) ? min.slice(0, 10) : max && d > max.slice(0, 10) ? max.slice(0, 10) : d; }
    // Is any minute of this hour, or this minute, to be had on the chosen day?
    function timeOff(from, to) {
      if (kind === 'time') return !!((min && to < min) || (max && from > max));
      if (!day) return false;
      return !!((min.length > 10 && day + 'T' + to < min) || (max.length > 10 && day + 'T' + from > max));
    }
    function choose() {
      if (kind === 'datetime') { if (!day) day = within(today); if (!time) time = '09:00'; }
      var v = whenClamp(kind, kind === 'date' ? day : kind === 'time' ? time : day + 'T' + time, min, max);
      el.draft = v;
      if (hasDay) day = v.slice(0, 10);
      if (hasTime) time = v.slice(-5);
      draw();
    }
    if (hasDay) {
      cur = within(day || today);
      shown = cur.slice(0, 7);
      var cal = make('div', 'ds-when__cal', b), h = make('div', 'ds-when__h', cal);
      prev = rowTool(h, 'chevron-left', 'Earlier month', '', function () { turn(-1); });
      monthEl = make('span', 'ds-when__m', h);
      monthEl.id = newId('ds-when');
      monthEl.setAttribute('aria-live', 'polite');
      next = rowTool(h, 'chevron-right', 'Later month', '', function () { turn(1); });
      [prev, next].forEach(function (x) { x.classList.remove('ds-ib--row'); });
      var g = make('div', 'ds-when__g', cal), row = make('div', 'ds-when__r', g);
      g.setAttribute('role', 'grid');
      g.setAttribute('aria-labelledby', monthEl.id);
      row.setAttribute('role', 'row');
      for (var i = 0; i < 7; i++) { var wd = make('span', 'ds-when__w', row), nm = DAY_NAMES[(first + i) % 7]; wd.textContent = nm.charAt(0); wd.setAttribute('role', 'columnheader'); wd.setAttribute('aria-label', nm); }
      for (var c = 0; c < 42; c++) {
        if (c % 7 === 0) { row = make('div', 'ds-when__r', g); row.setAttribute('role', 'row'); }
        var x = make('button', 'ds-when__d', row);
        x.setAttribute('type', 'button');
        x.setAttribute('role', 'gridcell');
        cells.push(x);
        on(x, 'click', pickDay);
      }
      on(g, 'keydown', calKey);
    }
    function pickDay(e) { cur = day = e.currentTarget.__day; shown = cur.slice(0, 7); choose(); if (kind === 'date' && o.onDone) o.onDone(); }
    function turn(n) { cur = within(shiftMonth(shown + '-01', n)); shown = shiftMonth(shown + '-01', n).slice(0, 7); draw(); }
    function go(d) { cur = within(d); shown = cur.slice(0, 7); draw(); cells.forEach(function (q) { if (q.__day === cur) q.focus(); }); }
    function calKey(e) {
      var at = cur, w = (dayOf(at).getDay() - first + 7) % 7;
      var to = e.key === 'ArrowLeft' ? shiftDay(at, -1) : e.key === 'ArrowRight' ? shiftDay(at, 1) : e.key === 'ArrowUp' ? shiftDay(at, -7) : e.key === 'ArrowDown' ? shiftDay(at, 7)
        : e.key === 'PageUp' ? shiftMonth(at, -1) : e.key === 'PageDown' ? shiftMonth(at, 1) : e.key === 'Home' ? shiftDay(at, -w) : e.key === 'End' ? shiftDay(at, 6 - w) : '';
      if (!to || e.altKey || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      go(to);
    }
    if (hasTime) {
      var t = make('div', 'ds-when__t', b);
      box = make('label', 'ds-field ds-field--28', t);
      input = make('input', 'ds-field__input ds-mono', box);
      input.setAttribute('type', 'text');
      input.setAttribute('inputmode', 'numeric');
      input.setAttribute('autocomplete', 'off');
      input.setAttribute('maxlength', '5');
      input.setAttribute('placeholder', 'HH:MM');
      input.setAttribute('aria-label', 'Time');
      on(input, 'input', function () {
        var v = whenTyped(input.value);
        box.classList.remove('is-invalid');
        if (!v || (String(input.value).trim().length < 3 && !/:/.test(input.value))) return;   // "1" may still become "17:45"
        time = v; choose(); reveal();
      });
      on(input, 'keydown', function (e) {
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); e.stopPropagation(); if (settleTyped() && o.onDone) o.onDone(); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); focusCol(hours, time ? Number(time.slice(0, 2)) : 9); }
      });
      on(input, 'blur', function () { settleTyped(); });
      var cols = make('div', 'ds-when__cols', t);
      [['Hours', 24, 1, hours], ['Minutes', 12, 5, mins]].forEach(function (k) {
        var col = make('div', 'ds-when__col', cols);
        col.setAttribute('role', 'listbox');
        col.setAttribute('aria-label', k[0]);
        for (var i = 0; i < k[1]; i++) {
          var x = make('button', 'ds-when__o', col);
          x.setAttribute('type', 'button');
          x.setAttribute('role', 'option');
          x.textContent = two(i * k[2]);
          x.__n = i * k[2];
          k[3].push(x);
          on(x, 'click', pickTime);
        }
        on(col, 'keydown', colKey);
      });
    }
    function settleTyped() {
      var raw = String(input.value || '').trim(), v = whenTyped(raw);
      if (raw && !v) { box.classList.add('is-invalid'); return false; }
      if (v && v !== time) { time = v; choose(); reveal(); }
      input.value = time;
      return true;
    }
    function pickTime(e) {
      var x = e.currentTarget, hour = hours.indexOf(x) >= 0;
      time = hour ? two(x.__n) + ':' + (time ? time.slice(3) : '00') : (time ? time.slice(0, 2) : '09') + ':' + two(x.__n);
      choose();
      input.value = time;   // also where a press leaves the focus in the field (Safari)
      box.classList.remove('is-invalid');
    }
    function focusCol(list, n) { var at = list.filter(function (x) { return x.__n <= n && !x.disabled; }), x = at[at.length - 1] || list.filter(function (q) { return !q.disabled; })[0]; if (x) x.focus(); }
    function colKey(e) {
      var list = e.currentTarget.contains(hours[0]) ? hours : mins, free = list.filter(function (x) { return !x.disabled; }), at = free.indexOf(document.activeElement), n = free.length;
      if (at < 0 || e.altKey || e.ctrlKey || e.metaKey) return;
      var to = e.key === 'ArrowDown' ? free[(at + 1) % n] : e.key === 'ArrowUp' ? free[(at - 1 + n) % n] : e.key === 'Home' ? free[0] : e.key === 'End' ? free[n - 1] : null;
      if (to) { e.preventDefault(); to.focus(); return; }
      if (e.key === 'ArrowRight' && list === hours) { e.preventDefault(); focusCol(mins, time ? Number(time.slice(3)) : 0); }
      else if (e.key === 'ArrowLeft' && list === mins) { e.preventDefault(); focusCol(hours, time ? Number(time.slice(0, 2)) : 9); }
      // Enter chooses, and goes on: from the hour to its minutes, from them to Done.
      else if (e.key === 'Enter') { e.preventDefault(); document.activeElement.click(); if (list === hours) focusCol(mins, Number(time.slice(3))); else done.focus(); }
    }
    // The columns at what is chosen: when it opens, and when a time is typed.
    function reveal() {
      [[hours, 0, 2], [mins, 3, 5]].forEach(function (k) {
        if (!k[0].length || !k[0][0].parentNode.clientHeight) return;
        var n = Number((time || '09:00').slice(k[1], k[2])), x = k[0].filter(function (q) { return q.__n <= n; }).pop(), col = x.parentNode;
        col.scrollTop = x.offsetTop - (col.clientHeight - x.offsetHeight) / 2;
      });
    }
    function draw() {
      if (hasDay) {
        var y = Number(shown.slice(0, 4)), m = Number(shown.slice(5)) - 1, days = whenGrid(y, m, first), stop = days.indexOf(cur) >= 0 ? cur : shown + '-01';
        putText(monthEl, MONTH_NAMES[m] + ' ' + y);
        put(prev, 'off', !!(min && shown <= min.slice(0, 7)), function (v) { prev.disabled = v; if (v) prev.setAttribute('disabled', ''); else prev.removeAttribute('disabled'); });
        put(next, 'off', !!(max && shown >= max.slice(0, 7)), function (v) { next.disabled = v; if (v) next.setAttribute('disabled', ''); else next.removeAttribute('disabled'); });
        cells.forEach(function (x, i) {
          var d = days[i], q = dayOf(d);
          x.__day = d;
          putText(x, String(q.getDate()));
          putClass(x, 'ds-when__d--far', d.slice(0, 7) !== shown);
          putClass(x, 'ds-when__d--today', d === today);
          put(x, 'label', d, function () { x.setAttribute('aria-label', DAY_NAMES[q.getDay()] + ' ' + q.getDate() + ' ' + MONTH_NAMES[q.getMonth()] + ' ' + q.getFullYear()); });
          put(x, 'now', d === today, function (v) { if (v) x.setAttribute('aria-current', 'date'); else x.removeAttribute('aria-current'); });
          put(x, 'sel', d === day, function (v) { x.setAttribute('aria-selected', v ? 'true' : 'false'); });
          put(x, 'off', !!dayOff(d), function (v) { x.disabled = v; if (v) x.setAttribute('disabled', ''); else x.removeAttribute('disabled'); });
          put(x, 'stop', d === stop, function (v) { x.setAttribute('tabindex', v ? '0' : '-1'); });
        });
      }
      if (hasTime) {
        if (document.activeElement !== input) input.value = time;
        var hh = time ? Number(time.slice(0, 2)) : -1, mm = time ? Number(time.slice(3)) : -1;
        hours.forEach(function (x) { one(x, x.__n === hh, x.__n === (hh < 0 ? 9 : hh), timeOff(two(x.__n) + ':00', two(x.__n) + ':59')); });
        mins.forEach(function (x) { var at = (hh < 0 ? '09' : two(hh)) + ':' + two(x.__n); one(x, x.__n === mm, x.__n === (mm < 0 ? 0 : Math.floor(mm / 5) * 5), timeOff(at, at)); });
      }
    }
    function one(x, sel, stop, off) {
      put(x, 'sel', sel, function (v) { x.setAttribute('aria-selected', v ? 'true' : 'false'); });
      put(x, 'stop', stop, function (v) { x.setAttribute('tabindex', v ? '0' : '-1'); });
      put(x, 'off', !!off, function (v) { x.disabled = v; if (v) x.setAttribute('disabled', ''); else x.removeAttribute('disabled'); });
    }
    var done = null, clear = o.optional && o.value;
    if (hasTime || clear) {
      var foot = make('div', 'ds-when__foot', el);
      if (clear) actionButton(foot, { label: 'Clear', onClick: function () { el.cleared = true; el.draft = ''; if (o.onDone) o.onDone(); } }, 'ds-btn--sm ds-btn--ghost ds-when__clear');
      if (hasTime) done = actionButton(foot, { label: 'Done', onClick: function () { if (settleTyped() && o.onDone) { if (!el.draft && !o.value) choose(); o.onDone(); } } }, 'ds-btn--sm ds-btn--primary');
    }
    el.reveal = reveal;
    el.settle = function () { if (input && !el.cleared) settleTyped(); };
    el.first = function () { return hasDay ? cells.filter(function (x) { return x.getAttribute('tabindex') === '0'; })[0] : input; };
    // Focus is on the picker itself when a pointer opened it: the first key goes to where it stands.
    el.enter = function (e) { if (/^(Arrow|Page|Home|End)/.test(e.key)) { e.preventDefault(); if (hasDay) go(cur); else focusCol(hours, time ? Number(time.slice(0, 2)) : 9); } };
    draw();
    return el;
  }

  function when(o) {
    o = o || {};
    var kind = WHEN[o.kind] ? o.kind : 'date', value = whenValue(kind, o.value), min = limitOf(kind, o.min), max = limitOf(kind, o.max), open = null;
    var el = make('button', 'ds-field ds-field--' + (o.size === 28 ? 28 : 32) + ' ds-field--select ds-field--' + kind + (o.cls ? ' ' + o.cls : ''));
    el.setAttribute('type', 'button');
    el.type = 'button';
    el.__dsWhen = true;
    icInto(el, kind === 'time' ? 'clock' : 'calendar');
    var v = make('span', 'ds-field__v', el), dayEl = make('span', '', v), timeEl = make('span', 'ds-mono', v);
    icInto(el, 'chevron-down', 'ds-field__chev');
    if (o.id) el.id = o.id;
    if (o.name) el.name = o.name;
    if (o.disabled) el.disabled = true;
    el.setAttribute('aria-haspopup', 'dialog');
    el.setAttribute('aria-expanded', 'false');
    if (o.labelEl) {
      if (!o.labelEl.id) o.labelEl.id = newId('ds-when');
      v.id = newId('ds-when');
      el.setAttribute('aria-labelledby', o.labelEl.id + ' ' + v.id);
      on(o.labelEl, 'click', function () { if (!el.disabled) el.focus(); });
    }
    function show() {
      var t = whenText(kind, value);
      putClass(dayEl, 'ds-when__none', !value);
      putText(dayEl, value ? t.day + (t.day && t.time ? ', ' : '') : 'Not set');
      putText(timeEl, t.time);
      if (!o.labelEl && o.label) put(el, 'name', o.label + ', ' + (value ? t.day + (t.day && t.time ? ', ' : '') + t.time : 'not set'), function (n) { el.setAttribute('aria-label', n); });
    }
    Object.defineProperty(el, 'value', { configurable: true, get: function () { return value; }, set: function (n) { value = whenValue(kind, n); show(); } });
    el.setValue = function (n) { el.value = n; };
    el.setLimits = function (lo, hi) { min = limitOf(kind, lo); max = limitOf(kind, hi); };
    function shut() { if (!open) return; if (open.sheet) { if (find('sheet') && find('sheet').el === open.el) closeSheet(); } else if (find('pop') && find('pop').el === open.el) closePop(); }
    function take(p) {
      if (open !== p) return;
      open = null;
      p.body.settle();
      var next = p.body.cleared ? '' : p.body.draft || value;
      if (next === value) return;
      value = next;
      show();
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      if (o.onChange) o.onChange(value);
    }
    function start(keyboard) {
      if (el.disabled || open) return;
      var asSheet = onPhone(), name = (o.labelEl ? o.labelEl.textContent : o.label || '').trim(), now = new Date();
      var m = make('div', asSheet ? 'ds ds-sheet ds-sheet--when' : 'ds ds-pop ds-pop--when');
      m.hidden = true;
      m.setAttribute('role', 'dialog');
      m.setAttribute('aria-label', name || (kind === 'time' ? 'Time' : 'Date'));
      if (asSheet) { m.setAttribute('aria-modal', 'true'); make('div', 'ds-sheet__grab', m); if (name) make('div', 'ds-sheet__title', m).textContent = name; }
      var body = whenBody({ kind: kind, value: value, min: min, max: max, optional: o.optional, today: dayStr(now.getFullYear(), now.getMonth(), now.getDate()), first: whenFirst(), onDone: shut });
      m.appendChild(body);
      on(m, 'keydown', function (e) { if (e.target === m) body.enter(e); });
      document.body.appendChild(m);
      var p = open = { el: m, body: body, sheet: asSheet }, first = body.first(), opts = { align: 'start', over: true };
      if (typeof keyboard === 'boolean') opts.keyboard = keyboard;
      if (asSheet) { opts.first = first; openSheet(m, opts); } else openPop(el, m, Object.assign({ sheet: false }, opts));
      if (!asSheet && document.activeElement !== m && first) first.focus();   // from the keyboard: on the day, not on the month's chevron
      var layer = find(asSheet ? 'sheet' : 'pop');
      layer.trigger = layer.back = el;
      el.setAttribute('aria-expanded', 'true');
      body.reveal();
      layer.gone = function () {
        take(p);
        if (layer.made && layer.scrim.parentNode) layer.scrim.parentNode.removeChild(layer.scrim);
        if (m.parentNode) m.parentNode.removeChild(m);
      };
    }
    on(el, 'click', function () { if (open && !open.el.hidden) shut(); else { if (open) take(open); start(); } });
    on(el, 'keydown', function (e) { if (e.key === 'ArrowDown' && (!open || open.el.hidden)) { e.preventDefault(); if (open) take(open); start(true); } });
    show();
    return el;
  }

  // One field with what belongs in it. The element is the box (a ds-field, or an area with its eye); .input is the control.
  function field(o) {
    o = o || {};
    var kind = o.kind || 'text', lines = kind === 'area' || !!o.lines, hidden = kind === 'secret';
    if (kind === 'date' || kind === 'time' || kind === 'datetime') { var w = when(o); w.input = w; return w; }
    var el, input;
    if (lines) {
      input = make('textarea', 'ds-area' + (hidden ? ' ds-area--hidden' : '') + (o.mono ? ' ds-mono' : '') + (o.cls ? ' ' + o.cls : ''));
      input.setAttribute('rows', String(o.rows || Number(o.lines) || 5));
      if (hidden) { el = make('div', 'ds-areabox'); el.appendChild(input); el.edge = input; } else el = input;
    } else {
      el = make('label', 'ds-field ds-field--32' + (o.cls ? ' ' + o.cls : ''));
      if (o.icon) icInto(el, o.icon);
      input = make('input', 'ds-field__input' + (o.mono || o.numeric ? ' ds-mono' : ''), el);
      input.setAttribute('type', hidden ? 'password' : 'text');
      if (kind === 'number') input.setAttribute('inputmode', o.step && o.step % 1 ? 'decimal' : 'numeric');
      if (o.numeric) input.setAttribute('inputmode', 'numeric');
      if (o.numeric && o.max) input.setAttribute('maxlength', String(o.max));
      if (o.unit) make('span', 'ds-field__note', el).textContent = o.unit;
    }
    input.setAttribute('autocomplete', o.autocomplete || 'off');
    input.setAttribute('autocapitalize', 'off');
    input.setAttribute('spellcheck', kind === 'area' && !o.mono ? 'true' : 'false');
    if (o.id) input.id = o.id;
    if (o.name) input.name = o.name;
    // An example is in the field's own font; words ("Optional", "Set. Leave empty to keep it") are never in mono.
    el.hint = function (text) {
      if (text) input.setAttribute('placeholder', text); else input.removeAttribute('placeholder');
      input.classList.toggle('is-words', /^[A-Z][a-z’]+([ .,:]|$)/.test(text || ''));
    };
    if (o.placeholder) el.hint(o.placeholder);
    if (o.label) input.setAttribute('aria-label', o.label);
    else if (!o.named && !o.id && o.placeholder) input.setAttribute('aria-label', o.placeholder);
    if (o.disabled) input.disabled = true;
    input.value = o.value === undefined || o.value === null ? '' : String(o.value);
    if (o.numeric) on(input, 'input', function () { var d = input.value.replace(/\D+/g, ''); if (d !== input.value) input.value = d; });
    if (kind === 'number') {
      // Up and Down step it, as the browser's own number field does; the wheel does not change it.
      on(input, 'keydown', function (e) {
        var d = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0;
        if (!d || e.altKey || e.ctrlKey || e.metaKey) return;
        e.preventDefault();
        var step = Number(o.step) || 1, n = numberOf(input.value);
        n = n === null || isNaN(n) ? (typeof o.min === 'number' ? o.min : 0) : Math.round((n + d * step) / step) * step;
        if (typeof o.min === 'number') n = Math.max(o.min, n);
        if (typeof o.max === 'number') n = Math.min(o.max, n);
        input.value = String(Number(n.toFixed(6)));
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      el.wrong = function () {
        var n = numberOf(input.value), lo = typeof o.min === 'number', hi = typeof o.max === 'number';
        if (n === null) return '';
        if (isNaN(n)) return 'Enter a number';
        if (!(o.step && o.step % 1) && n % 1) return 'Enter a whole number';
        if ((lo && n < o.min) || (hi && n > o.max)) return lo && hi ? 'From ' + o.min + ' to ' + o.max : lo ? 'At least ' + o.min : 'At most ' + o.max;
        return '';
      };
    }
    if (hidden) {
      var eye = rowTool(el, 'eye', 'Show', 'ds-field__eye', function (e) {
        if (e && e.preventDefault) e.preventDefault();
        var show = eye.getAttribute('aria-pressed') !== 'true';
        hide(!show);
        input.focus();
      });
      eye.setAttribute('aria-pressed', 'false');
      var hide = el.hide = function (yes) {
        if (lines) input.classList.toggle('ds-area--hidden', yes); else input.setAttribute('type', yes ? 'password' : 'text');
        eye.setAttribute('aria-pressed', yes ? 'false' : 'true');
        eye.setAttribute('aria-label', yes ? 'Show' : 'Hide');
        eye.setAttribute('title', yes ? 'Show' : 'Hide');
        while (eye.firstChild) eye.removeChild(eye.firstChild);
        icInto(eye, yes ? 'eye' : 'eye-off');
      };
    }
    el.input = input;
    if (el !== input) Object.defineProperty(el, 'value', {
      configurable: true,
      get: function () { var n = kind === 'number' ? numberOf(input.value) : 0; return kind === 'number' ? (n === null || isNaN(n) ? null : n) : input.value; },
      set: function (v) { input.value = v === undefined || v === null ? '' : String(v); },
    });
    return el;
  }
  // What a number field holds: null when it is empty, NaN when it is not a number. A decimal comma is one too.
  function numberOf(text) {
    var t = String(text || '').trim().replace(',', '.');
    return !t ? null : /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
  }

  window.CrundiDS = {
    openMenu: openMenu,
    menuAt: menuAt,
    ask: ask,
    form: form,
    empty: empty,
    failed: failed,
    notLoaded: notLoaded,
    answer: answer,
    leave: leave,
    frame: frame,
    dateText: dateText,
    codeLook: codeLook,
    notice: notice,
    loading: loading,
    set: set,
    kv: kv,
    pre: pre,
    search: search,
    field: field,
    when: when,
    whenParts: { value: whenValue, text: whenText, grid: whenGrid, typed: whenTyped, firstDay: whenFirst, clamp: whenClamp, body: whenBody },
    copy: copyText,
    closeMenu: function () { closeMenus(); },
    // A submenu alone (focus back on its item); the parent stays open.
    closeSubmenu: function () { var l = find('menu'); if (l && l.parent) closeMenu(); },
    placeMenu: function (trigger, menu, opts) { if (menu && !menu.hidden) placeAgain(trigger, menu, opts); },
    openSheet: openSheet,
    overCru: overCru,
    closeSheet: function () { closeSheet(); },
    // One step back, as Esc: the top menu, popover or sheet; false when none is open. A form with words in it asks first.
    back: closeTop,
    roving: roving,
    tabStop: tabStop,
    OFFLINE: OFFLINE,
    unreached: unreached,
    pace: pace,
    paceSentence: paceSentence,
    paceAge: paceAge,
    plainReason: plainReason,
    resetText: resetText,
    meter: meter,
    meters: meters,
    meterLabel: spoken,
    crop: crop,
    zoom: zoom,
    jump: jump,
    ic: ic,
    chatIcon: chatIcon,
    dayLabel: dayLabel,
    lineDiff: lineDiff,
    uploadError: uploadError,
    ctx: ctx,
    // The meter's figures, for a row that writes them as words ("136.0k of 1M"): used(tokens), size(window).
    ctxFigures: { used: tokText, size: tokRound },
    pullHint: pullHint,
    openPop: openPop,
    closePop: function () { closePop(); },
    popOpen: popOpen,
    gauge: gauge,
    gaugeModel: gaugeModel,
    parkedModel: parkedModel,
    parkedCard: parkedCard,
    peekStrip: peekStrip,
    // The parked card's words, for a screen that draws them elsewhere (the chooser's long step): labels and echoes.
    parkedWords: { label: PK_LABEL, busy: PK_BUSY, lead: PK_LEAD, note: PK_NOTE_CHAT },
    cruForm: cruForm,
    cruRings: cruRings,
    select: select,
    options: options,
    lrow: lrow,
    stat: stat,
    sect: sect,
    crumbs: crumbs,
    tree: tree,
    since: since,
    tick: tick,
    tickDrop: tickDrop,
    elapsed: elapsed,
  };
})();
