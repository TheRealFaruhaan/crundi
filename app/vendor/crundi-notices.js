/**
 * crundi-notices.js — what the page says over the app, whatever is open under it: a newer page is ready, this client is
 * too old for the server, and the files being saved (docs/build/redesign-7c.md, section 4). window.CrundiNotices.
 *
 *   CrundiNotices.sync(onUpdate)              "a newer version of this page is ready": Update, or put it away
 *   CrundiNotices.outdated(o)                 the whole window: this server needs a newer client
 *       o: { kind: 'web' | 'desktop' | the phone's, have, needs, updater (window.api of the PC app, or null), reload(), mark: the mark and the
 *           name as markup (src/brand.js), over the words as on the page before the app }
 *   CrundiNotices.download(name, onCancel)    a row in the download tray:
 *       { going(words, share 0 to 1 or null), saved(words), failed(words), cancelled(), gone() }
 *
 * Nothing here runs by itself but a row's going away once it is finished.
 */
(function () {
  'use strict';

  function DS() { return window.CrundiDS; }
  function h(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined && text !== null) n.textContent = text; return n; }
  function put(n, text) { if (n.textContent !== text) n.textContent = text; }
  function iconInto(n, name) { if (n.__ic === name) return; n.__ic = name; n.innerHTML = DS().ic(name); }
  function button(label, primary, run) { var b = h('button', 'ds-btn' + (primary ? ' ds-btn--primary' : ''), label); b.type = 'button'; b.addEventListener('click', run); return b; }
  function closer(label, cls, run) { var b = h('button', 'ds-ib ds-ib--row ' + cls); b.type = 'button'; b.title = label; b.setAttribute('aria-label', label); iconInto(b, 'x'); b.addEventListener('click', run); return b; }

  // ─── A newer page is ready ───
  function sync(onUpdate) {
    if (document.getElementById('pwa-update-banner')) return;
    var box = h('div', 'ds ar-float'), gone = function () { box.remove(); };
    box.id = 'pwa-update-banner';
    var n = DS().notice({ tone: 'info', icon: 'refresh', text: 'A newer version of this page is ready. The server itself isn’t changed.', action: { label: 'Update', onClick: function () { gone(); onUpdate(); } } });
    n.appendChild(closer('Not now: it updates by itself the next time Crundi is opened', 'ds-alert__x', gone));
    box.appendChild(n);
    document.body.appendChild(box);
  }

  // ─── This client is too old ───
  function outdated(o) {
    if (document.getElementById('update-required')) return;
    var wrap = h('div', 'ds ar-in ar-in--over'), col = h('div', 'ar-col'), v = h('div', 'ar-v'), title = h('h1', 'ar-t', 'Update required');
    wrap.id = 'update-required';
    wrap.setAttribute('role', 'alertdialog');
    title.id = 'update-required-t';
    wrap.setAttribute('aria-labelledby', title.id);
    var what = o.kind === 'web' ? 'This page' : o.kind === 'desktop' ? 'This Crundi client' : 'This app';
    var status = h('p', 'ar-p'), acts = h('div', 'ar-form');
    status.setAttribute('role', 'status');
    [title, h('p', 'ar-p', what + ' is version ' + o.have + '. This server needs version ' + o.needs + ' or newer.'), status, acts].forEach(function (n) { v.appendChild(n); });
    var updater = o.updater;
    if (updater) {
      // The version the server needs may be a dev build, which a client following production releases is never offered.
      // Without a way to follow dev builds from here it would sit on this screen with nothing to find, and no way to
      // reach its own settings.
      var needsDev = String(o.needs).indexOf('-') >= 0;
      var install = button('Install update', true, function () { try { updater.installUpdate(); } catch (e) { put(status, 'Could not start the update.'); } });
      var toDev = button('Switch to dev builds', true, function () {
        put(status, 'Switching to dev builds…');
        Promise.resolve(updater.setUpdateChannel('dev')).then(look).catch(function () { put(status, 'Could not switch the update channel.'); });
      });
      var check = button('Check for update', false, look);
      install.hidden = toDev.hidden = true;
      var show = function (s) {
        if (!s) return;
        var found = s.available || s.downloaded || s.downloading;
        var offerDev = !found && needsDev && s.channel !== 'dev' && !!updater.setUpdateChannel;
        put(status, s.downloaded ? 'Version ' + (s.version || '') + ' is ready to install.'
          : s.downloading ? 'Downloading the update: ' + Math.round(s.percent || 0) + '%'
          : s.available ? 'Version ' + (s.version || '') + ' is available.'
          : offerDev ? 'The version this server needs is a dev build, and this client follows production releases only. Switch it to dev builds to get the update.'
          : 'No newer client was found yet. If the server was only just updated, the client build may still be on its way: check again in a few minutes.');
        install.hidden = !(s.available || s.downloaded);
        toDev.hidden = !offerDev;
      };
      if (updater.onUpdateStatus) { try { updater.onUpdateStatus(show); } catch (e) { /* the status stays the button's */ } }
      [install, toDev, check].forEach(function (b) { acts.appendChild(b); });
      look();
    } else if (o.kind === 'web') {
      put(status, 'Reloading did not bring the newer page. Close this tab or window and open Crundi again.');
      acts.appendChild(button('Reload', true, function () { o.reload(); }));
    } else {
      put(status, o.kind === 'desktop' ? 'Open the client’s own update option, or install the newest client.' : 'Update the app, then open it again.');
    }
    function look() {
      put(status, 'Checking for an update…');
      return Promise.resolve(updater.checkForUpdates()).then(show).catch(function () { put(status, 'Could not check for an update.'); });
    }
    if (o.mark) { var mark = h('div', 'ar-in__mark'); mark.innerHTML = o.mark; wrap.appendChild(mark); }
    col.appendChild(v);
    wrap.appendChild(col);
    document.body.appendChild(wrap);
    var first = acts.querySelector('.ds-btn:not([hidden])');
    if (first) first.focus({ preventScroll: true });
  }

  // ─── The download tray ───
  var tray = null;
  function download(name, onCancel) {
    if (!tray) { tray = h('div', 'ds ar-dls'); tray.setAttribute('aria-live', 'polite'); document.body.appendChild(tray); }
    var row = h('div', 'ar-dl'), ic = h('span', 'ar-dl__ic'), w = h('span', 'ar-dl__w'), sub = h('span', 'ar-dl__s', 'Starting'), bar = h('span', 'ds-mline'), fill = h('span', 'ds-mline__fill'), over = false, out = 0;
    var x = closer('Cancel', 'ar-dl__x', function () { if (over) gone(); else onCancel(); });
    iconInto(ic, 'download');
    bar.appendChild(fill); bar.hidden = true;
    var n = h('span', 'ar-dl__n', name); n.title = name;
    [n, sub, bar].forEach(function (e) { w.appendChild(e); });
    [ic, w, x].forEach(function (e) { row.appendChild(e); });
    tray.appendChild(row);
    function gone() { clearTimeout(out); row.remove(); }
    function end(cls, icon, text, ms) {
      over = true;
      row.classList.add(cls);
      iconInto(ic, icon);
      bar.hidden = true;
      put(sub, text);
      x.title = 'Dismiss'; x.setAttribute('aria-label', 'Dismiss');
      out = setTimeout(gone, ms);
    }
    return {
      going: function (words, share) { put(sub, words); bar.hidden = share === null || share === undefined; if (!bar.hidden) fill.style.width = Math.max(0, Math.min(100, share * 100)).toFixed(1) + '%'; },
      saved: function (words) { end('is-done', 'check', words, 4500); },
      failed: function (words) { end('is-bad', 'alert-circle', words, 7000); },
      cancelled: function () { end('is-off', 'download', 'Cancelled', 1200); },
      gone: gone,
    };
  }

  window.CrundiNotices = { sync: sync, outdated: outdated, download: download };
})();
