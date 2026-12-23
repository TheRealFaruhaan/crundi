/**
 * crundi-secret-lock.js — how a secret's lock is typed, re-locked and edited,
 * in the browser.
 *
 * Shared by the workbench (src/webapp-html.js), the compact chat page
 * (/chat/<id>, crundi-chat-page.js), the chat pre-authorise dialog
 * (crundi-chat-secrets.js) and the factory start prompts
 * (crundi-factories.js), so every place that asks for a lock asks the same way:
 *
 *   - field(input, lock): a 6-digit PIN field (digits only, as always) for an
 *     old secret, a plain password field for a passphrase;
 *   - lockOk(lock, text): enough to send;
 *   - passphraseOk(text) / RULE: what a NEW lock must be (8+ characters, not
 *     digits only), the server's rule (src/secrets-store.js);
 *   - upgrade({...}): after an old lock was accepted, "set a passphrase" right
 *     there, using the lock just typed (kept in this call only, never stored);
 *   - edit({...}): change a secret's lock, value, name or description, the first
 *     two proven by its current lock; add({...}): a new one;
 *   - ask({...}): a secret's PIN (with six dots that fill) or passphrase.
 *
 * Capabilities: 'secret-passphrase' (lock kinds), 'secret-edit' (action
 * 'edit') and 'secret-upgrade' (needsUpgrade). supports(cap) asks the
 * handshake once. A server without them has 6-digit PINs only, and the
 * upgrade and edit are not offered.
 *
 * No prompt/confirm/alert: a web view inside the phone app shows none.
 */
(function () {
  'use strict';

  var MIN = 8;
  var RULE = 'At least ' + MIN + ' characters, and not only digits';
  var UNSUPPORTED = 'This server does not support this yet. Update the server to use it.';

  var host = { apiFetch: null, toast: function () {} };
  var caps = null, capsAsk = null;

  function configure(o) {
    o = o || {};
    if (o.apiFetch) host.apiFetch = o.apiFetch;
    if (o.toast) host.toast = o.toast;
  }

  function fetcher() { return host.apiFetch; }

  /** Does the server list this capability? (Asked once.) */
  function supports(cap) {
    if (caps) return Promise.resolve(caps.indexOf(cap) >= 0);
    var f = fetcher();
    if (!f) return Promise.resolve(false);
    if (!capsAsk) {
      capsAsk = f('/api/handshake').then(function (r) { return r.json(); })
        .then(function (hs) { caps = (hs && hs.server && hs.server.capabilities) || []; return caps; })
        .catch(function () { capsAsk = null; return []; });
    }
    return capsAsk.then(function (c) { return c.indexOf(cap) >= 0; });
  }

  function passphraseOk(t) {
    t = String(t == null ? '' : t);
    return Array.from(t).length >= MIN && /[^0-9]/.test(t);
  }
  function lockOk(lock, t) {
    t = String(t == null ? '' : t);
    return lock === 'passphrase' ? t.length > 0 && t.length <= 1024 : /^[0-9]{6}$/.test(t);
  }
  function kindOf(x) { return x && x.lock === 'passphrase' ? 'passphrase' : 'pin'; }
  function askText(lock) { return lock === 'passphrase' ? 'Enter the passphrase' : 'Enter a 6-digit PIN'; }

  /**
   * Make an input ask for this lock. A PIN keeps the old field exactly
   * (numeric keyboard, 6 digits, anything else dropped as typed); a
   * passphrase takes any text. Safe to call again on the same input.
   */
  function field(input, lock, label) {
    if (!input) return input;
    var pass = lock === 'passphrase';
    input.type = 'password';
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('autocapitalize', 'off');
    input.setAttribute('spellcheck', 'false');
    if (pass) {
      input.removeAttribute('inputmode'); input.removeAttribute('maxlength'); input.removeAttribute('pattern');
      input.placeholder = 'Passphrase';
      input.setAttribute('aria-label', label ? 'Passphrase for ' + label : 'Passphrase');
      input.classList.add('csl-pass');
      input.oninput = null;
    } else {
      input.setAttribute('inputmode', 'numeric'); input.setAttribute('maxlength', '6');
      input.placeholder = 'PIN';
      input.setAttribute('aria-label', label ? 'PIN for ' + label : '6-digit PIN');
      input.classList.remove('csl-pass');
    }
    input.dataset.lock = pass ? 'passphrase' : 'pin';
    return input;
  }

  function post(body) {
    var f = fetcher();
    if (!f) return Promise.resolve({ ok: false, error: 'Not ready' });
    return f('/api/secrets', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) {
        if (r.status === 404) return { ok: false, error: UNSUPPORTED, unsupported: true };
        return r.json().catch(function () { return { ok: false, error: 'The server answered with HTTP ' + r.status + '.' }; });
      })
      .then(function (d) { if (d && !d.ok && /Unknown secrets action/.test(d.error || '')) return { ok: false, error: UNSUPPORTED, unsupported: true }; return d; })
      .catch(function (e) { return { ok: false, error: e.message }; });
  }

  // ─── Dialogs: CrundiDS.form, a dialog or a sheet on a phone; Esc and a press outside cancel ───
  var showing = 0, queue = [];
  function shown(p) {
    showing++;
    return p.then(function (v) { showing--; var next = !showing && queue.shift(); if (next) next(); return v; });
  }
  function DS() { return window.CrundiDS; }
  function newLock(names, o) {
    o = o || {};
    return [
      { name: names[0], label: o.label || 'Passphrase', kind: 'secret', autocomplete: 'new-password', required: true, desc: RULE + '. It is never stored: lost, the secret can only be deleted and made again.', show: o.show, check: function (v) { return passphraseOk(v) ? '' : RULE + '.'; } },
      { name: names[1], label: 'The same again', kind: 'secret', autocomplete: 'new-password', required: true, show: o.show, check: function (v, all) { return v === all[names[0]] ? '' : 'The two do not match.'; } },
    ];
  }
  /** The field a lock is typed in, as CrundiDS.form and CrundiDS.field take it. */
  function lockField(lock, name) {
    return lock === 'passphrase'
      ? { name: name || 'lock', label: 'Passphrase', kind: 'secret', required: true }
      : { name: name || 'lock', label: '6-digit PIN', kind: 'secret', numeric: true, max: 6, required: true };
  }

  /**
   * Ask for a lock and use it. o: { title, words, lock, okLabel, name, run(typed) -> { ok, error, needsUpgrade }, onDone(answer, typed) }
   * A PIN has six dots under its field that fill. A wrong one stays, with the server's words. Resolves to whether it was accepted.
   */
  function ask(o) {
    var lock = o.lock === 'passphrase' ? 'passphrase' : 'pin', got = null, typed = '';
    var dots = null;
    if (lock === 'pin') {
      dots = document.createElement('div');
      dots.className = 'cc-dots'; dots.setAttribute('aria-hidden', 'true');
      for (var i = 0; i < 6; i++) dots.appendChild(document.createElement('span'));
      setTimeout(function () {
        var inp = dots.isConnected && dots.closest('form') && dots.closest('form').elements.lock;
        if (inp) inp.addEventListener('input', function () { for (var k = 0; k < 6; k++) dots.children[k].classList.toggle('is-on', k < inp.value.length); });
      }, 0);
    }
    return shown(DS().form({
      title: o.title, intro: o.words, okLabel: o.okLabel || 'Show', fields: [lockField(lock)], extra: dots,
      onOk: function (v) {
        if (!lockOk(lock, v.lock)) return { ok: false, field: 'lock', error: askText(lock) };
        return Promise.resolve(o.run(v.lock)).then(function (d) {
          if (d && d.ok) { got = d; typed = v.lock; return d; }
          return { ok: false, field: 'lock', error: (d && d.error) || 'That did not unlock it' };
        });
      },
    })).then(function () {
      if (got && o.onDone) o.onDone(got, typed);
      typed = '';
      return !!got;
    });
  }

  /**
   * Offer to re-lock a secret whose old lock was just accepted.
   * o: { id, name, lock ('pin'|'passphrase'), pin (the lock just typed), onUpdated(newPin), onDone() }
   * Asks only when the server lists 'secret-upgrade'. The old lock lives in this call only.
   */
  function upgrade(o) {
    o = o || {};
    if (!o.id || !o.pin) return;
    supports('secret-upgrade').then(function (yes) {
      if (!yes) return;
      var show = function () { drawUpgrade(o); };
      if (showing) queue.push(show); else show();
    });
  }
  function drawUpgrade(o) {
    var oldPin = String(o.pin);
    shown(DS().form({
      title: 'A new lock for ' + (o.name || 'this secret'), okLabel: 'Update', cancel: 'Not now',
      intro: o.lock !== 'passphrase' ? 'It uses an old 6-digit PIN. Set a passphrase in its place.' : 'It uses an older, weaker lock. Set a passphrase to seal it again; it may be the same one.',
      fields: newLock(['a', 'b'], { label: 'New passphrase' }),
      onOk: function (v) {
        return post({ action: 'edit', id: o.id, pin: oldPin, newPin: v.a }).then(function (d) {
          if (!d || !d.ok) return { ok: false, error: (d && d.error) || 'Could not update it.' };
          host.toast('Lock updated', 'success');
          if (o.onUpdated) try { o.onUpdated(v.a); } catch (e) { /* the caller's */ }
          return true;
        });
      },
    })).then(function () { oldPin = ''; if (o.onDone) o.onDone(); });
  }

  /**
   * Edit a secret. s: { id, name, description, lock }. o.onSaved(result, newPin?)
   * Any of: a new name or description, a new value, a new passphrase. The last two need its current lock, which is asked
   * for once one of them is there (and is what the value is sealed with when the lock does not change).
   */
  function edit(s, o) {
    o = o || {};
    if (!s || !s.id) return;
    var lock = kindOf(s), needs = function (v) { return !!v.relock || !!v.value; };
    var cur = lockField(lock, 'pin');
    cur.label = lock === 'pin' ? 'Its PIN now' : 'Its passphrase now';
    cur.show = needs;
    shown(DS().form({
      title: 'Edit secret', okLabel: 'Save', required: 'name',
      fields: [
        { name: 'name', label: 'Name', value: s.name || '', mono: true },
        { name: 'value', label: 'New value', kind: 'secret', lines: 3, mono: true, placeholder: 'Leave empty to keep it' },
        { name: 'description', label: 'Description', kind: 'area', rows: 2, value: s.description || '', desc: 'Claude searches names and descriptions' },
        { name: 'relock', kind: 'check', label: lock === 'pin' ? 'Replace the 6-digit PIN with a passphrase' : 'Change the passphrase' },
      ].concat(newLock(['a', 'b'], { label: 'New passphrase', show: function (v) { return !!v.relock; } }), [cur]),
      onOk: function (v) {
        var name = String(v.name || '').trim(), meta = name !== (s.name || '') || v.description !== (s.description || ''), body = { action: 'edit', id: s.id };
        if (!meta && !needs(v)) return true;
        if (needs(v) && !lockOk(lock, v.pin)) return { ok: false, field: 'pin', error: askText(lock) };
        if (meta) { body.name = name; body.description = v.description; }
        if (needs(v)) { body.pin = v.pin; if (v.relock) body.newPin = v.a; if (v.value) body.value = v.value; }
        else body.action = 'updateMeta';       // the name or the description alone needs no lock
        return post(body).then(function (d) {
          if (!d || !d.ok) return { ok: false, field: /Incorrect|PIN must|passphrase$/i.test((d && d.error) || '') ? 'pin' : '', error: (d && d.error) || 'Could not save it.' };
          host.toast('Secret saved', 'success');
          if (o.onSaved) try { o.onSaved(d, body.newPin || '', body.pin || ''); } catch (e) { /* the caller's */ }
          return true;
        });
      },
    })).then(function () { if (o.onDone) o.onDone(); });
  }

  /** Add a secret. o.onSaved(answer). A server without passphrases ('secret-passphrase') is given a 6-digit PIN. */
  function add(o) {
    o = o || {};
    supports('secret-passphrase').then(function (pass) {
      shown(DS().form({
        title: 'Add a secret', okLabel: 'Add', required: 'name',
        fields: [
          { name: 'name', label: 'Name', placeholder: 'AWS access key', mono: true, required: true },
          { name: 'value', label: 'Value', kind: 'secret', lines: 3, mono: true, required: true },
          { name: 'description', label: 'Description', kind: 'area', rows: 2, desc: 'Claude searches names and descriptions' },
        ].concat(pass ? newLock(['pin', 'again']) : [
          { name: 'pin', label: '6-digit PIN', kind: 'secret', numeric: true, max: 6, required: true, desc: 'It is never stored: lost, the secret can only be deleted and made again.' },
        ]),
        onOk: function (v) {
          if (!pass && !lockOk('pin', v.pin)) return { ok: false, field: 'pin', error: askText('pin') };
          return post({ action: 'add', name: v.name.trim(), description: v.description, value: v.value, pin: v.pin }).then(function (d) {
            if (!d || !d.ok) return { ok: false, error: (d && d.error) || 'Could not add it.' };
            host.toast('Secret added', 'success');
            if (o.onSaved) o.onSaved(d);
            return true;
          });
        },
      }));
    });
  }

  window.CrundiSecretLock = {
    RULE: RULE, MIN: MIN, UNSUPPORTED: UNSUPPORTED,
    configure: configure, supports: supports,
    passphraseOk: passphraseOk, lockOk: lockOk, kindOf: kindOf, askText: askText,
    field: field,
    lockField: lockField, ask: ask, upgrade: upgrade, edit: edit, add: add, post: post,
  };
})();
