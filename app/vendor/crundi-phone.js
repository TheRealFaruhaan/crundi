/**
 * crundi-phone.js — Connect a phone: the dialog that shows the pairing picture
 * and waits for a phone to scan it (Settings, Phone app). Kept out of
 * webapp-html.js so it is an ordinary script.
 *
 *   CrundiPhone.connect({ apiFetch, toast })              open the pairing dialog
 *
 * The picture (the "mark") comes from the server as finished SVG, with its own
 * animation and its own ending built in. This file shows it, asks every
 * second or so what became of the code, and plays the ending when the answer
 * is "paired".
 */
(function () {
  'use strict';

  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
  function button(label, cls) { var b = el('button', 'ds-btn ' + cls, label); b.type = 'button'; return b; }
  function post(apiFetch, path, body) {
    return apiFetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.status === 404 ? { ok: false, error: 'This server does not support connecting a phone' } : r.json().catch(function () { return { ok: false, error: 'Bad answer from the server' }; }); });
  }

  // ─── Pairing ───
  var open = null;       // only one dialog at a time

  function connect(opts) {
    if (open) return;
    var apiFetch = opts.apiFetch, toast = opts.toast || function () {};
    var code = '', poll = 0, tick = 0, closed = false, paired = false, showingQr = false, current = null;

    var box = el('div', 'ar-ph'), pic = el('div', 'ar-ph__pic'), line = el('div', 'ar-ph__t', 'Getting a code'), small = el('div', 'ar-ph__s');
    line.setAttribute('aria-live', 'polite');
    var row = el('div', 'ar-ph__a'), swap = button('', 'ds-btn--sm'), again = button('New code', 'ds-btn--sm');
    // For the phone that is showing this page: it cannot be pointed at its
    // own screen. The link is the same code the picture holds, and the app
    // takes it pasted in.
    var copy = button('Copy the pairing link', 'ds-btn--sm');
    copy.onclick = function () { if (current && current.link) window.CrundiDS.copy(current.link, 'Link copied. Paste it in the app.'); };
    [swap, copy, again].forEach(function (b) { b.hidden = true; row.appendChild(b); });
    [pic, line, small, row].forEach(function (n) { box.appendChild(n); });
    open = window.CrundiDS.form({ title: 'Connect a phone', cancel: 'Close', noOk: true, extra: box });
    open.then(gone);

    function stop() { clearInterval(poll); clearInterval(tick); poll = tick = 0; }
    function gone() {
      if (closed) return;
      closed = true;
      stop();
      // A code left on a closed dialog is a login nobody is watching. Take it back.
      if (code && !paired) post(apiFetch, '/api/pair/cancel', { code: code }).catch(function () {});
      open = null;
      if (paired && opts.onPaired) { try { opts.onPaired(); } catch (e) { /* host's problem */ } }
    }
    function close() { if (!closed) window.CrundiDS.closeSheet(); }
    again.onclick = start;

    function show() {
      if (!current) return;
      // The picture is markup the server built for this purpose (crundi-code.js
      // and qr.js): finished SVG, with no script in it.
      pic.innerHTML = showingQr || !current.mark ? current.qr : current.mark;
      if (!current.mark) { swap.hidden = true; small.dataset.note = 'This address is too long for the Crundi code, so this is a QR code.'; }
      else { swap.hidden = false; swap.textContent = showingQr ? 'Show the Crundi code' : 'Show a QR code'; small.dataset.note = ''; }
    }
    swap.onclick = function () { showingQr = !showingQr; show(); };

    // No code: only the reason and New code, not an empty square where the picture would be.
    function none() { pic.textContent = ''; pic.hidden = true; again.hidden = false; }

    function start() {
      stop();
      again.hidden = true;
      line.textContent = 'Getting a code';
      small.textContent = '';
      pic.textContent = '';
      pic.hidden = false;
      pic.appendChild(window.CrundiDS.loading('Getting a code'));
      post(apiFetch, '/api/pair/start', { origin: location.origin }).then(function (d) {
        if (closed) return;
        if (!d || !d.ok) { line.textContent = (d && d.error) || 'Could not get a pairing code.'; none(); return; }
        current = d; code = d.code; showingQr = false;
        copy.hidden = !d.link;
        show();
        line.textContent = 'Open the Crundi app on your phone and point it here.';
        var left = d.expiresIn || 300;
        var warn = d.insecure ? 'This server is not using https. ' : '';
        var paint = function () { small.textContent = (small.dataset.note ? small.dataset.note + ' ' : '') + warn + 'Code expires in ' + Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0'); };
        paint();
        tick = setInterval(function () { left = Math.max(0, left - 1); paint(); }, 1000);
        poll = setInterval(function () {
          post(apiFetch, '/api/pair/status', { code: code }).then(function (s) {
            if (closed || !s || !s.ok) return;
            if (s.state === 'paired') return succeed(d, s.device || {});
            if (s.state === 'expired') { stop(); pic.textContent = 'Expired'; line.textContent = 'That code ran out before a phone used it.'; small.textContent = ''; swap.hidden = true; copy.hidden = true; again.hidden = false; code = ''; }
          }).catch(function () { /* the next ask will do */ });
        }, 1500);
      }).catch(function () { if (!closed) { line.textContent = 'Could not reach the server.'; none(); } });
    }

    function succeed(d, device) {
      paired = true;
      stop();
      small.textContent = '';
      // The ending is in the Crundi code itself; the QR code has none, so
      // bring the Crundi code back to play it on.
      if (d.mark && showingQr) { showingQr = false; show(); }
      swap.hidden = true; copy.hidden = true;
      var svg = pic.querySelector('svg');
      if (svg && d.mark && d.doneClass) svg.classList.add(d.doneClass);
      line.textContent = (device.name || 'Phone') + ' connected';
      toast((device.name || 'Phone') + ' connected', 'success');
      setTimeout(close, (d.doneMs || 1500) + 1800);
    }

    start();
  }

  // ─── Push ───
  window.CrundiPhone = { connect: connect };
})();
