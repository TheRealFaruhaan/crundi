/**
 * crundi-signin.js — the page before the app: signing in, the first run's set-up and restore, the collaborator's
 * passcode, and the phone app that has to pair again (docs/build/redesign-7c.md, section 4). window.CrundiSignin.
 *
 *   var s = CrundiSignin.mount(host, ctx)     host: .ar-in, with the mark in it; the screens are drawn in its .ar-col
 *   s.start()                                 ask the server how it is signed in to, and show that
 *   s.pair({ can, go })                       the phone app: no form here, one way forward
 *   s.stuck(retry)                            start-up has had no answer
 *
 *   ctx: { store(data) → bool   keep the session the server gave,
 *          done(how)            signed in: open the app. how: 'password' | 'provider' | 'collaborator' | 'setup',
 *          desktop() → bool     the PC app: a provider opens in the system browser,
 *          bot                  the bot's name, for Telegram's own button,
 *          problem              why a sign-in that left the page came back without one,
 *          refused(body)        this page is too old for the server (426),
 *          bytes(n) }
 *
 * Every answer has its words here: a refusal as the server says it, no answer, a slow one, and a server that does not
 * know the way asked for. Nothing runs on a timer but what a person is waiting for (a provider's answer, a restore).
 */
(function () {
  'use strict';

  var SLOW = 6000, GIVE_UP = 45000;
  var PROVIDERS = {
    telegram: { label: 'Telegram', box: 24, d: 'M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z' },
    google: { label: 'Google', box: 24, d: 'M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z' },
    github: { label: 'GitHub', box: 16, d: 'M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z' },
  };

  function DS() { return window.CrundiDS; }
  function h(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined && text !== null) n.textContent = text; return n; }
  function icon(name) { var s = h('span'); s.innerHTML = DS().ic(name); return s.firstChild || s; }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function phone() { return !!(window.matchMedia && window.matchMedia('(max-width: 640px)').matches); }

  /** Ask the server. It gives the answer's object, or throws an error whose words can be shown as they are. */
  function send(path, body, o) {
    o = o || {};
    var ctl = window.AbortController ? new AbortController() : null;
    var slow = setTimeout(function () { if (o.slow) o.slow(); }, SLOW);
    var end = setTimeout(function () { if (ctl) ctl.abort(); }, o.wait || GIVE_UP);
    var opts = body === undefined ? { cache: 'no-store' } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
    if (ctl) opts.signal = ctl.signal;
    return fetch(path, opts).then(function (r) {
      return r.json().catch(function () { return null; }).then(function (d) {
        if (r.status === 426 && o.refused) o.refused(d);
        // A route this server does not have: 404 with nothing said, or the words every unknown address gets.
        if ((r.status === 404 || r.status === 405) && (!d || !d.error || d.error === 'Not found')) { var m = new Error('This server does not support ' + (o.what || 'that')); m.missing = true; throw m; }
        if (!d) throw new Error('The server gave no proper answer (' + r.status + '). Try again.');
        return d;
      });
    }, function (e) {
      throw new Error(e && e.name === 'AbortError' ? 'The server did not answer. Try again.' : 'Could not reach the server. Check the connection and try again.');
    }).then(function (d) { clearTimeout(slow); clearTimeout(end); return d; }, function (e) { clearTimeout(slow); clearTimeout(end); throw e; });
  }

  function mount(host, ctx) {
    var col = host.querySelector('.ar-col'), views = {}, cur = null, poll = 0, methods = null;

    // ─── What a screen is made of ───
    function button(label, o) {
      o = o || {};
      var b = h('button', 'ds-btn' + (o.primary ? ' ds-btn--primary' : o.ghost ? ' ds-btn--ghost' : ''));
      b.type = o.submit ? 'submit' : 'button';
      if (o.id) b.id = o.id;
      if (o.icon) b.appendChild(typeof o.icon === 'string' ? icon(o.icon) : o.icon);
      var sp = h('span', 'ds-spin'); sp.setAttribute('aria-hidden', 'true'); b.appendChild(sp);
      b.appendChild(h('span', '', label));
      if (o.run) b.addEventListener('click', o.run);
      return b;
    }
    /** A named field; .f is the shared field (its input is .f.input), .wrong(text) says what is not right with it. */
    function field(id, label, o) {
      var w = h('div', 'ar-f'), l = h('label', 'ds-label', label), f = DS().field(Object.assign({ id: id, name: id }, o || {})), err = null;
      l.htmlFor = id;
      w.appendChild(l); w.appendChild(f);
      if (o && o.desc) w.appendChild(h('div', 'ds-dlg__d', o.desc));
      w.f = f;
      w.wrong = function (text) {
        if (f.classList) f.classList.toggle('is-invalid', !!text);
        if (text) f.input.setAttribute('aria-invalid', 'true'); else f.input.removeAttribute('aria-invalid');
        if (text && typeof text === 'string') { if (!err) { err = h('div', 'ds-dlg__err'); err.setAttribute('role', 'alert'); w.appendChild(err); } err.textContent = text; }
        else if (err) { w.removeChild(err); err = null; }
      };
      f.input.addEventListener('input', function () { if (f.input.hasAttribute('aria-invalid')) w.wrong(''); });
      return w;
    }
    function tick(id, label) {
      var l = h('label', 'ds-check'), i = h('input', 'ds-check__input'), b = h('span', 'ds-check__box');
      i.type = 'checkbox'; i.id = id;
      b.appendChild(icon('check'));
      l.appendChild(i); l.appendChild(b); l.appendChild(h('span', 'ds-check__t', label));
      l.input = i;
      return l;
    }
    /** One screen: its name (left out where the mark says it), one line at the top for what went wrong or is slow. */
    function view(title, tag) {
      var v = h(tag || 'div', 'ar-v'), line = null;
      if (tag === 'form') v.setAttribute('novalidate', '');
      if (title) v.appendChild(h('h1', 'ar-t', title));
      var slot = h('div', 'ar-say'); slot.setAttribute('aria-live', 'polite'); v.appendChild(slot);
      v.say = function (text, tone) {
        if (line) { slot.removeChild(line); line = null; }
        if (text) { line = DS().notice({ tone: tone || 'bad', icon: tone === 'info' ? 'clock' : undefined, text: text }); slot.appendChild(line); if (slot.isConnected) slot.scrollIntoView({ block: 'nearest' }); }
      };
      v.slow = function () { v.say('The server is taking a while to answer', 'info'); };
      v.add = function () { Array.prototype.forEach.call(arguments, function (x) { if (x) v.appendChild(x); }); return v; };
      return v;
    }
    function show(name, focus) {
      var v = views[name];
      if (cur === v) return v;
      cur = v;
      clear(col);
      col.appendChild(v);
      // A phone's keyboard waits to be asked for.
      if (focus && !phone()) setTimeout(function () { try { focus.focus(); } catch (e) { /* gone */ } }, 60);
      return v;
    }
    /** Press a button, wait for the server, and say what it said when it was no. */
    async function run(v, btn, what) {
      if (btn.getAttribute('aria-busy') === 'true') return;
      btn.setAttribute('aria-busy', 'true');
      v.say('');
      try { await what(); } catch (e) { v.say((e && e.message) || 'That did not work'); } finally { btn.removeAttribute('aria-busy'); }
    }
    function post(v, path, body, o) { return send(path, body, Object.assign({ slow: v.slow, refused: ctx.refused }, o || {})); }
    function no(d, words) { return new Error((d && d.error) || words); }

    // ─── Signing in ───
    function signin(m) {
      var v = views.signin = view(''), first = null;
      // Telegram is a button like the others, driving Telegram's own script (its popup). Its embedded button stays the
      // way in when that cannot work: no bot id from the server, or the PC app, where a popup opens in the system
      // browser and can never answer this page.
      var tgButton = m.telegram && /^[0-9]+$/.test(String(m.telegramBotId || '')) && !ctx.desktop();
      var embed = h('div', 'ar-tg'), box = h('div', 'ar-ways'), any = false;
      embed.hidden = true;
      v.add(embed);
      v.ways = [];
      function way(k, press) {
        var P = PROVIDERS[k], s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        s.setAttribute('class', 'ic'); s.setAttribute('viewBox', '0 0 ' + P.box + ' ' + P.box); s.setAttribute('aria-hidden', 'true');
        p.setAttribute('fill', 'currentColor'); p.setAttribute('d', P.d); s.appendChild(p);
        var b = button('Sign in with ' + P.label, { id: 'oauth-btn-' + k, icon: s, run: press });
        v.ways.push(b); box.appendChild(b); any = true;
        return b;
      }
      v.embed = function (words) {
        if (!embed.childElementCount) telegramEmbed(embed);
        embed.hidden = false;
        if (v.tg) v.tg.hidden = true;
        if (words) v.say(words);
      };
      if (m.telegram && !tgButton) { v.embed(); any = true; }
      if (tgButton) { telegramLib(); v.tg = way('telegram', function () { telegramLogin(v, m.telegramBotId); }); }
      // Only what is on. A server from before a provider sends no field for it.
      ['google', 'github'].filter(function (k) { return m[k] === true; }).forEach(function (k) { way(k, function () { providerLogin(v, k); }); });
      if (box.childElementCount) v.add(box);
      if (m.password) {
        if (any) v.add(h('div', 'ar-or', 'or'));
        var f = h('form', 'ar-form'), pw = field('login-password', 'Password', { kind: 'secret', autocomplete: 'current-password' });
        var code = field('login-code', '6-digit code', { numeric: true, max: 6, autocomplete: 'one-time-code' }), go = button('Sign in', { primary: true, submit: true, id: 'login-submit' });
        f.id = 'password-login'; f.setAttribute('novalidate', ''); f.setAttribute('autocomplete', 'on');
        [pw, code, go].forEach(function (x) { f.appendChild(x); });
        f.addEventListener('submit', function (e) {
          e.preventDefault();
          if (!pw.f.value || code.f.value.length < 6) { pw.wrong(pw.f.value ? '' : 'Enter the password'); code.wrong(code.f.value.length < 6 ? 'Enter the 6 digits your authenticator shows' : ''); (pw.f.value ? code : pw).f.input.focus(); return; }
          run(v, go, async function () {
            var d = await post(v, '/api/auth/password', { password: pw.f.value, code: code.f.value }, { what: 'signing in with a password' });
            v.say('');
            if (!d.ok) { code.f.value = ''; code.wrong(true); code.f.input.focus(); throw no(d, 'Sign-in failed'); }     // a code is used once
            if (ctx.store(d)) { pw.f.value = ''; code.f.value = ''; ctx.done('password'); }
          });
        });
        v.add(f);
        first = pw.f.input;
      }
      if (!any && !m.password) v.say('No way of signing in is turned on for this server');
      // Outside collaborators have a door of their own: no password here, no authenticator.
      v.add(button('I was invited to a project', { ghost: true, id: 'collab-login-link', run: collaborator }));
      if (ctx.problem) { v.say(ctx.problem); ctx.problem = ''; }
      show('signin', first);
    }
    function back() { if (methods) signin(methods); else start(); }

    // ─── Google and GitHub ───
    // The PC app runs the flow in the system browser (Google refuses embedded ones), and so does any page not on the
    // server's public address, since the provider can only send people back there. Those wait by asking; an ordinary
    // browser on the public address is sent there and back.
    function stopWaiting() { clearTimeout(poll); poll = 0; }
    function providerLogin(v, k) {
      stopWaiting();
      var b = v.ways.filter(function (x) { return x.id === 'oauth-btn-' + k; })[0], label = PROVIDERS[k].label;
      v.ways.forEach(function (x) { if (x !== b) x.disabled = true; });
      run(v, b, async function () {
        try {
          var d = await post(v, '/api/auth/oauth/start', { provider: k, origin: location.origin, desktop: ctx.desktop() }, { what: 'signing in with ' + label });
          if (cur !== v) return;     // another way in was opened meanwhile
          v.say('');
          if (!d.ok) throw no(d, 'Could not start the sign-in');
          if (d.mode === 'redirect') { location.href = d.url; return; }
          waiting(label, d);
        } finally { v.ways.forEach(function (x) { x.disabled = false; }); }
      });
    }
    function waiting(label, d) {
      var v = views.waiting = view('Finish signing in with ' + label), until = Date.now() + 10 * 60 * 1000;
      var openIt = function () { try { window.open(d.url, '_blank', 'noopener'); } catch (e) { /* the button is still there */ } };
      v.add(h('p', 'ar-p', 'It is open in your browser. When it asks, check it shows this code:'), h('div', 'ar-code ds-mono', d.confirmCode || ''),
        // A browser may refuse a window opened after a wait, so there is a button to press too.
        button('Open the sign-in page', { icon: 'external-link', run: openIt }), button('Cancel', { ghost: true, run: function () { stopWaiting(); back(); } }));
      v.out = function () { stopWaiting(); back(); };
      show('waiting');
      openIt();
      function over(text) { stopWaiting(); back(); views.signin.say(text); }
      async function ask() {
        poll = 0;
        if (Date.now() > until) { over('The sign-in timed out. Try again.'); return; }
        var p = null;
        try { p = await send('/api/auth/oauth/poll', { pollId: d.pollId }); } catch (e) { /* the network blinked: asked again */ }
        if (cur !== v) return;     // cancelled meanwhile
        if (p && p.status === 'done' && ctx.store(p)) { stopWaiting(); ctx.done('provider'); return; }
        if (p && (p.status === 'failed' || p.status === 'expired')) { over(p.status === 'expired' ? 'The sign-in expired. Try again.' : (p.error || 'Sign-in failed')); return; }
        poll = setTimeout(ask, 1500);
      }
      poll = setTimeout(ask, 1500);
    }

    // ─── Telegram ───
    // Telegram's script, loaded on its own (no data-telegram-login, so it draws nothing) for its Telegram.Login.auth
    // popup. The user it hands back is posted to /api/auth exactly as the embedded button's own data is, and the
    // server checks it the same way (the hash signed with the bot token, the allowed name).
    var libLoading = null;
    function libReady() { return !!(window.Telegram && window.Telegram.Login && window.Telegram.Login.auth); }
    function telegramLib() {
      if (libReady()) return Promise.resolve(true);
      if (libLoading) return libLoading;
      libLoading = new Promise(function (resolve) {
        var s = document.createElement('script');
        s.async = true;
        s.src = 'https://telegram.org/js/telegram-widget.js?22';
        s.onload = function () { resolve(libReady()); };
        s.onerror = function () { libLoading = null; resolve(false); };
        document.head.appendChild(s);
      });
      return libLoading;
    }
    function telegramLogin(v, botId) {
      run(v, v.tg, async function () {
        if (!(await telegramLib())) { v.embed('Could not load Telegram’s sign-in. Use the Telegram button below.'); return; }
        window.Telegram.Login.auth({ bot_id: botId, request_access: 'write' }, function (user) {
          // false: the popup was closed, cancelled, or blocked by the browser.
          if (!user) { v.embed('Telegram sign-in did not finish. Try the Telegram button below.'); return; }
          run(v, v.tg, async function () {
            var d = await post(v, '/api/auth', { telegramLogin: user }, { what: 'signing in with Telegram' });
            v.say('');
            if (!d.ok) throw no(d, 'Sign-in failed');
            if (ctx.store(d)) ctx.done('provider');
          });
        });
      });
    }
    /** Telegram's embedded button. */
    function telegramEmbed(box) {
      if (!ctx.bot) { box.appendChild(DS().notice({ tone: 'bad', text: 'Telegram sign-in is on, but this server does not know its bot’s name' })); return; }
      var s = document.createElement('script');
      s.async = true;
      s.src = 'https://telegram.org/js/telegram-widget.js?22';
      s.setAttribute('data-telegram-login', ctx.bot);
      s.setAttribute('data-size', 'large');
      s.setAttribute('data-radius', '8');
      // The redirect flow (data-auth-url), not the callback one (data-onauth): that relies on a cross-site popup and
      // postMessage, which Edge's tracking prevention blocks. The redirect is a plain navigation, works in every
      // browser, and the server sends the person back with the token in the address's fragment.
      s.setAttribute('data-auth-url', location.origin + '/auth/telegram/callback');
      s.setAttribute('data-request-access', 'write');
      box.appendChild(s);
    }

    // ─── A collaborator ───
    // In place of the owner's ways in, not under them: they have no account here and no password, so three ways in
    // would be three chances to try the wrong one.
    function collaborator() {
      stopWaiting();
      if (!views.collab) {
        var v = views.collab = view('Invited to a project', 'form');
        var name = v.who = field('collab-login-name', 'Your name', { autocomplete: 'username' }), pass = field('collab-login-pass', 'Passcode', { kind: 'secret', autocomplete: 'current-password' });
        var go = button('Sign in', { primary: true, submit: true, id: 'collab-login-submit' });
        v.id = 'collab-login';
        v.out = back;
        v.add(name, pass, go, button('Back to the normal sign-in', { ghost: true, id: 'collab-login-back', run: back }));
        v.addEventListener('submit', function (e) {
          e.preventDefault();
          if (!name.f.value.trim() || !pass.f.value) { name.wrong(name.f.value.trim() ? '' : 'Enter the name you were given'); pass.wrong(pass.f.value ? '' : 'Enter the passcode'); (name.f.value.trim() ? pass : name).f.input.focus(); return; }
          run(v, go, async function () {
            var d = await post(v, '/api/auth/collab', { name: name.f.value.trim(), passcode: pass.f.value }, { what: 'collaborators' });
            v.say('');
            // The server does not say which part was wrong, or whether the access has run out: anything more here would
            // turn this into a way to find out who has access.
            if (!d.ok) { pass.f.value = ''; pass.wrong(true); pass.f.input.focus(); throw no(d, 'Sign-in failed'); }
            if (ctx.store(d)) { pass.f.value = ''; ctx.done('collaborator'); }
          });
        });
      }
      show('collab', views.collab.who.f.input);
    }

    // ─── First run: nothing is set up, and nothing else works until it is ───
    function setup() {
      if (!views.setup) {
        var v = views.setup = view('Set up a way to sign in', 'form'), pw = v.pw = field('setup-pw', 'Password', { kind: 'secret', autocomplete: 'new-password', desc: 'At least 12 characters' });
        var go = button('Set password', { primary: true, submit: true, id: 'setup-submit' });
        v.id = 'login-setup';
        v.add(h('p', 'ar-p', 'Nothing else on this server works until you do. Telegram, Google and GitHub can be added later, in Settings.'), pw, go,
          button('Restore from a backup instead', { ghost: true, id: 'setup-restore-link', run: restore }));
        v.addEventListener('submit', function (e) {
          e.preventDefault();
          if (pw.f.value.length < 12) { pw.wrong(true); pw.f.input.focus(); v.say('The password needs at least 12 characters'); return; }
          run(v, go, async function () {
            var d = await post(v, '/api/auth/setup', { method: 'password', password: pw.f.value }, { what: 'setting a password here' });
            v.say('');
            if (!d.ok) throw no(d, 'Could not set that');
            // The server gives a session too: setting it up signs you in, and never locks you out of your own change.
            ctx.store(d);
            pw.f.value = '';
            enrol(d);
          });
        });
      }
      show('setup', views.setup.pw.f.input);
    }
    // Once, right after the password: without the code's source the next sign-in is not possible.
    function enrol(d) {
      var v = views.enrol = view('Add this to your authenticator app'), done = button('Continue', { primary: true, id: 'setup-done', run: function () { ctx.done('setup'); } });
      var card = h('div', 'ds-card ds-card--list'), have = tick('setup-saved', 'I have added it to my authenticator app');
      card.appendChild(DS().kv([{ k: 'Code', v: d.totpSecret, copy: true }]));
      done.disabled = true;
      have.input.addEventListener('change', function () { done.disabled = !have.input.checked; });
      v.add(h('p', 'ar-p', 'Signing in needs a 6-digit code as well as the password. This is shown once: without it you will not be able to sign in again.'), card);
      if (d.uri) { var a = h('a', 'ds-btn'); a.id = 'setup-uri'; a.href = d.uri; a.appendChild(icon('external-link')); a.appendChild(h('span', '', 'Open the authenticator')); v.add(a); }
      v.add(have, done);
      show('enrol');
    }

    // ─── First run, the other way: a whole Crundi from a backup in S3-compatible storage ───
    function restore() {
      if (!views.restore) {
        var v = views.restore = view('Restore from a backup', 'form'), at = null, mode = '';
        var F = v.F = {
          endpoint: field('lr-endpoint', 'Endpoint', { mono: true, placeholder: 'https://ACCOUNT.r2.cloudflarestorage.com' }), bucket: field('lr-bucket', 'Bucket', { mono: true }), region: field('lr-region', 'Region', { mono: true, placeholder: 'auto' }),
          prefix: field('lr-prefix', 'Folder', { mono: true, value: 'crundi/' }), key: field('lr-key', 'Access key ID', { mono: true }), secret: field('lr-secret', 'Secret access key', { kind: 'secret', mono: true, autocomplete: 'new-password' }),
          pass: field('lr-pass', 'Backup passphrase', { kind: 'secret' }),
        };
        var vhost = tick('lr-vhost', 'Virtual-hosted addresses (bucket in the hostname)'), two = h('div', 'ar-two'), pick = h('div', 'ar-pick');
        var find = button('Find backups', { primary: true, id: 'lr-find', submit: true }), go = button('Restore', { primary: true, id: 'lr-go', submit: true });
        var ask = h('div', 'ar-form'), found = h('div', 'ar-form'), bar = progress(), other = button('Set up a new password instead', { ghost: true, id: 'lr-back', run: setup });
        v.id = 'login-restore';
        v.out = function () { if (!other.hidden) setup(); };     // not while it restores
        two.appendChild(F.bucket); two.appendChild(F.region);
        [F.endpoint, two, F.prefix, F.key, F.secret, vhost, find].forEach(function (x) { ask.appendChild(x); });
        [pick, F.pass, go].forEach(function (x) { found.appendChild(x); });
        found.hidden = true; bar.hidden = true;
        v.add(h('p', 'ar-p', 'The storage your backups are in. The settings and the sign-in they were made with come back.'), ask, found, bar, other);
        var storage = function () {
          return { endpoint: F.endpoint.f.value.trim(), bucket: F.bucket.f.value.trim(), region: F.region.f.value.trim() || 'auto', prefix: F.prefix.f.value.trim(),
            accessKeyId: F.key.f.value.trim(), secretAccessKey: F.secret.f.value.trim(), pathStyle: !vhost.input.checked };
        };
        // Another storage is another list: what was found goes, and Find backups is the thing to press again.
        var fresh = function () { found.hidden = true; at = null; find.classList.add('ds-btn--primary'); };
        ask.addEventListener('input', fresh);
        vhost.input.addEventListener('change', fresh);
        var look = function () {
          run(v, find, async function () {
            var d = await post(v, '/api/backup/setup/list', { storage: storage() }, { what: 'restoring on a first run', wait: 90000 });
            v.say('');
            if (!d.ok) throw no(d, 'Could not list the bucket');
            var items = d.items || [];
            fresh();
            if (!items.length) { v.say('No backups in this folder. Check its name.', 'warn'); return; }
            clear(pick);
            at = items[0].key;
            pick.appendChild(DS().options({ label: 'Backups', value: at, onPick: function (k) { at = k; }, options: items.map(function (it) {
              return [it.key, DS().dateText(it.at, { today: true }), [it.host, ctx.bytes(it.size)].filter(Boolean).join(' · ')];
            }) }));
            find.classList.remove('ds-btn--primary');
            found.hidden = false;
            if (!phone()) F.pass.f.input.focus();
          });
        };
        v.addEventListener('submit', function (e) {
          e.preventDefault();
          if (found.hidden) { look(); return; }
          if (e.submitter === find) { look(); return; }
          if (!F.pass.f.value) { F.pass.wrong('Enter the passphrase the backup was made with'); F.pass.f.input.focus(); return; }
          run(v, go, async function () {
            var d = await post(v, '/api/backup/setup/restore', { storage: storage(), key: at, passphrase: F.pass.f.value }, { what: 'restoring on a first run', wait: 90000 });
            v.say('');
            if (!d.ok) throw no(d, 'Could not start the restore');
            mode = d.restartMode;
            busy(true);
            watch();
          });
        });
        var busy = function (on) { ask.hidden = found.hidden = other.hidden = on; bar.hidden = !on; if (on) bar.put(null, 'Starting'); };
        var watch = async function () {
          var d = null;
          try { d = await send('/api/backup/setup/status'); } catch (e) { d = null; }
          if (d && d.running) { bar.put(d.running); setTimeout(watch, 800); return; }
          var a = d && d.restoreAttempt;
          if (a && !a.ok) { busy(false); v.say(a.error || 'The restore did not work'); return; }
          if (a && a.ok) {
            if (!mode) { bar.hidden = true; v.say('The backup is ready. Restart Crundi to finish restoring it.', 'done'); return; }
            bar.put(null, 'Restored. Crundi is restarting: sign in with the backup’s password when it is back.');
            again(Date.now());
            return;
          }
          setTimeout(watch, 800);     // not started yet, or the server is already restarting
        };
        var again = async function (since) {
          await new Promise(function (r) { setTimeout(r, 2500); });
          try { var m = await send('/api/auth/methods'); if (m && m.ok && !m.setupRequired) { location.href = location.pathname; return; } } catch (e) { /* still restarting */ }
          if (Date.now() - since < 180000) again(since);
          else { bar.hidden = true; v.say('Crundi has not come back yet. Reload this page in a moment.', 'warn'); }
        };
      }
      show('restore', views.restore.F.endpoint.f.input);
    }
    /** How far a restore is, or the spinner where that cannot be known. */
    function progress() {
      var el = h('div', 'ar-run'), top = h('div', 'ar-run__t'), spin = h('span', 'ds-spin'), t = h('span'), m = h('span', 'ds-mline'), f = h('span', 'ds-mline__fill');
      spin.setAttribute('aria-hidden', 'true');
      top.appendChild(spin); top.appendChild(t); m.appendChild(f); el.appendChild(top); el.appendChild(m);
      el.put = function (r, words) {
        var known = !!(r && r.total && ['unpacking', 'collecting', 'tidying'].indexOf(r.phase) < 0), say = words || '';
        if (!say) { say = window.CrundiSettings && window.CrundiSettings.backupPhase ? window.CrundiSettings.backupPhase(r) : 'working'; say = say.charAt(0).toUpperCase() + say.slice(1); }
        if (t.textContent !== say) t.textContent = say;
        m.hidden = !known; spin.hidden = known;
        if (known) { var w = Math.min(100, Math.round(100 * r.done / r.total)) + '%'; if (f.style.width !== w) f.style.width = w; }
      };
      return el;
    }

    // ─── The phone app, and a start-up with no answer ───
    function pair(o) {
      var v = views.pair = view('Pair this phone again');
      v.add(h('p', 'ar-p', 'Its sign-in ended, or was removed from another device. The app signs in by pairing, not with a password.'),
        h('p', 'ar-p', 'On a computer, or in the browser on this phone, open Crundi, then Settings, Phone app, and press Connect.' + (o.can ? '' : ' In this app, remove this server in the app settings first, then pair again.')),
        button(o.can ? 'Pair this phone' : 'Open app settings', { primary: true, run: function () { try { o.go(); } catch (e) { v.say('Open the app settings to pair this phone again'); } } }));
      show('pair');
    }
    function silent(name, words, retry) {
      // "Could not reach the server. Check the connection and try again.": what happened is the heading, what to do is under it.
      var m = /^(.+?)\. (.+)$/.exec(words || ''), v = views[name] = view(m ? m[1] : 'The server did not answer');
      var p = h('p', 'ar-p', m && m[2] !== 'Try again.' ? m[2] : 'It may still be starting. Wait a moment, then try again.');
      p.setAttribute('role', 'alert');
      v.add(p, button('Try again', { primary: true, run: retry }));
      show(name);
    }
    function stuck(retry) {
      if (cur) return;      // a screen is up: it says its own
      silent('stuck', '', retry || function () { location.reload(); });
    }

    // ─── Which ways this server offers ───
    // Asked, not assumed: the same page is served by a PC with everything on it and by a container with no bot at all.
    async function start() {
      var v = views.load = view(''), wait = DS().loading('Loading'), m = null;
      v.add(wait);
      show('load');
      try {
        m = await send('/api/auth/methods', undefined, { slow: v.slow, refused: ctx.refused });
      } catch (e) {
        // A server from before this was asked signs in with Telegram alone.
        if (e.missing) m = { ok: true, telegram: true, password: false };
        else { silent('load', e.message, start); return; }
      }
      methods = m && m.ok ? m : { ok: true, telegram: true, password: false };
      if (methods.setupRequired) { if (/[?&]restore=1/.test(location.search)) restore(); else setup(); }
      else signin(methods);
    }

    // Esc is the step back, where there is one; what was typed is still there on the way in again.
    host.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !e.defaultPrevented && cur && cur.out && cur.isConnected) { e.preventDefault(); cur.out(); } });

    // ─── Room for a phone's keyboard ───
    // visualViewport shrinks when it opens, the only sure sign of it. Below a phone's height with the keyboard up the
    // mark goes: it is decoration, and the field being typed in is not.
    var vv = window.visualViewport, fit = function () { host.classList.toggle('is-compact', vv.height < 520); };
    if (vv) { vv.addEventListener('resize', fit); fit(); }
    // And a field near the foot can still be under it: browsers disagree about bringing it up.
    host.addEventListener('focusin', function (e) {
      if (!e.target.matches || !e.target.matches('input') || !phone()) return;
      setTimeout(function () { try { e.target.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (x) { /* an older browser */ } }, 250);
    });

    return { start: start, pair: pair, stuck: stuck, stop: stopWaiting };
  }

  window.CrundiSignin = { mount: mount, send: send };
})();
