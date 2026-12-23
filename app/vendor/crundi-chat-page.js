/**
 * crundi-chat-page.js — the compact chat at /chat/<id> (src/chat-page.js).
 *
 * One conversation, full height, with a small header in the design system's
 * chat panel header pattern (ds-ph): back, the project's picture, the chat's
 * title, the state and project under it, "…". It is what a chat bubble on a
 * phone shows. The "…" list (Q20 of docs/build/redesign-2.md) is a sheet on
 * a phone and a menu in a wider window, through the shared CrundiDS
 * (crundi-ds.js), with each row shown only where it applies.
 *
 * The conversation itself is not drawn here. window.CrundiChat (claude-chat.js)
 * does that, exactly as it does in the workbench; this file is the host it
 * expects: the signed-in fetch, the socket, and the few things round the edge.
 *
 * Inside the phone app there is a bridge, window.CrundiNative. Everything it
 * offers is optional and asked for by name, so this page is the same page in
 * an ordinary browser, where the bridge is simply not there:
 *
 *   CrundiNative.session()        -> '{"token":"…","refreshToken":"…"}' the app's page login
 *   CrundiNative.saveSession(json)   the page renewed it; keep the new one
 *
 * And, with a server that offers it, window.CrundiLogin: a message channel
 * only this server's own frames can see, over which the app hands out the
 * page login it keeps and renews for every page (PageLogin in the app). The
 * page then holds the access token only, in memory, and never a refresh token.
 *   CrundiNative.close()             the back arrow: put the bubble away
 *   CrundiNative.openMain(path)      "Open in Crundi": show this in the full app
 *   CrundiNative.chatState(json)     title, project, state: for the bubble's own label
 *   CrundiNative.download(url, name) save a file of the server's to the phone
 *   CrundiNative.seen(chatId)        this chat is on screen: its notification can go
 */
(function () {
  'use strict';

  var VERSION = document.body.getAttribute('data-version') || '';
  var sid = '';
  try { sid = decodeURIComponent(location.pathname.replace(/^\/chat\//, '').replace(/\/+$/, '')); } catch (e) { sid = ''; }
  // The widget renderer is window.CrundiNative too (it has mount) and keeps an app's bridge as window.CrundiApp.
  var native = (function () { var b = window.CrundiApp || window.CrundiNative; return b && typeof b.mount !== 'function' ? b : null; })();
  // In the phone app's bubble, which has a Back of its own.
  var inBubble = !!(native && typeof native.close === 'function');
  var $ = function (id) { return document.getElementById(id); };
  var bridge = function (name) {
    if (!native || typeof native[name] !== 'function') return undefined;
    // "undefined" has to mean one thing only: the app has no such call, so
    // the page must do it itself. Most of the app's calls return nothing,
    // which is undefined too, and read that way a call that WORKED was done
    // a second time by the page: a file saved twice, once by each.
    try { var r = native[name].apply(native, Array.prototype.slice.call(arguments, 1)); return r === undefined ? true : r; } catch (e) { return undefined; }
  };

  // ─── Sign-in ───
  // The same two tokens the main page keeps, in the same place, so a browser
  // that is signed in to Crundi is signed in here. In the app they come from
  // the bridge, which holds them outside the web view.
  var token = '', refreshToken = '';
  // See window.CrundiLogin above. The same rule as the main page.
  // Embedded in Crundi's own page (the live graph): use its sign-in, which
  // works wherever that page does, the phone app included.
  var FRAME_LOGIN = (function () { try { return window.top !== window.self && window.top.location.origin === location.origin && window.top.crundiFrameSession ? window.top.crundiFrameSession : null; } catch (e) { return null; } })();
  var APP_LOGIN = !FRAME_LOGIN && !!window.CrundiLogin;
  var appSeq = 0, appWait = {};
  if (APP_LOGIN) {
    window.CrundiLogin.onmessage = function (e) {
      var m = null;
      try { m = JSON.parse(e.data); } catch (err) { return; }
      var done = m && appWait[m.id];
      if (!done) return;
      delete appWait[m.id];
      done(m);
    };
  }
  function askAppLogin(op) {
    return new Promise(function (resolve) {
      var id = 'l' + (++appSeq);
      var timer = setTimeout(function () { delete appWait[id]; resolve(null); }, 30000);
      appWait[id] = function (m) { clearTimeout(timer); resolve(m); };
      try { window.CrundiLogin.postMessage(JSON.stringify({ id: id, op: op, stale: token || '' })); }
      catch (err) { clearTimeout(timer); delete appWait[id]; resolve(null); }
    });
  }
  function takeAppLogin(m) {
    if (!m || !m.token) return false;
    token = m.token;
    return true;
  }
  function readSession() {
    if (FRAME_LOGIN) { token = FRAME_LOGIN.token(); return; }
    if (APP_LOGIN) return;   // asked for at start, over the channel
    var fromApp = bridge('session');
    if (typeof fromApp === 'string' && fromApp) {
      try { var s = JSON.parse(fromApp); token = s.token || ''; refreshToken = s.refreshToken || ''; return; } catch (e) { /* fall through */ }
    }
    try { token = localStorage.getItem('crundi_token') || ''; refreshToken = localStorage.getItem('crundi_refresh') || ''; } catch (e) { /* no storage */ }
  }
  function storeSession(d) {
    if (!d || !d.token) return false;
    token = d.token;
    if (d.refreshToken) refreshToken = d.refreshToken;
    try { localStorage.setItem('crundi_token', token); if (d.refreshToken) localStorage.setItem('crundi_refresh', refreshToken); } catch (e) { /* ignore */ }
    bridge('saveSession', JSON.stringify({ token: token, refreshToken: refreshToken }));
    return true;
  }
  var refreshing = null;
  function refreshSession() {
    if (refreshing) return refreshing;
    if (FRAME_LOGIN) {
      refreshing = Promise.resolve(FRAME_LOGIN.renew()).then(function (ok) { token = FRAME_LOGIN.token(); refreshing = null; return !!ok && !!token; }, function () { refreshing = null; return false; });
      return refreshing;
    }
    if (APP_LOGIN) {
      refreshing = askAppLogin('renew').then(takeAppLogin).then(function (ok) { refreshing = null; return ok; });
      return refreshing;
    }
    // Another tab, or the main page, may have renewed it since this page read
    // it. Sending the spent one would look like a stolen token to the server.
    try { var stored = localStorage.getItem('crundi_refresh'); if (stored && stored !== refreshToken) refreshToken = stored; } catch (e) { /* ignore */ }
    if (!refreshToken) return Promise.resolve(false);
    refreshing = fetch('/api/auth/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: refreshToken }) })
      .then(function (r) { return r.json(); })
      .then(function (d) { return d && d.ok ? storeSession(d) : false; })
      .catch(function () { return false; })
      .then(function (ok) { refreshing = null; return ok; });
    return refreshing;
  }

  /**
   * Before connecting again. Inside the app, check the token rather than
   * renew it: a dropped connection is usually the network changing hands,
   * and apiFetch renews by itself if the check is refused. Elsewhere, renew
   * as before.
   */
  function reconnectAuth() {
    if (!APP_LOGIN) return refreshSession();
    return apiFetch('/api/session-check').then(function () { return true; }, function () { return false; });
  }

  var stopped = false;       // a state nothing on this page can recover from
  function apiFetch(path, opts, retried) {
    opts = opts || {};
    opts.headers = opts.headers || {};
    if (token) opts.headers.Authorization = 'Bearer ' + token;
    if (VERSION) opts.headers['X-Crundi-Web'] = VERSION;
    return fetch(path, opts).then(function (res) {
      if (res.status === 426) { res.clone().json().then(onRefused).catch(function () {}); return res; }
      if (res.status !== 401 || retried || path.indexOf('/api/auth/') === 0) return res;
      return refreshSession().then(function (ok) {
        if (ok) return apiFetch(path, opts, true);
        note('Signed out', 'Sign in to Crundi to see this chat.', 'Sign in', function () { openMain('/'); });
        return res;
      });
    });
  }
  // fetch cannot report how much of an upload has gone; attachments use XHR.
  function apiUpload(path, payload, onProgress) {
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      xhr.open('POST', path);
      xhr.setRequestHeader('Content-Type', 'application/json');
      if (token) xhr.setRequestHeader('Authorization', 'Bearer ' + token);
      if (VERSION) xhr.setRequestHeader('X-Crundi-Web', VERSION);
      xhr.upload.onprogress = function (ev) { if (ev.lengthComputable && onProgress) onProgress(ev.loaded / ev.total); };
      xhr.upload.onload = function () { if (onProgress) onProgress(1); };
      xhr.onload = function () {
        // A refusal in JSON keeps its HTTP status beside what it said, so the upload's alert words it right (U3).
        var d; try { d = JSON.parse(xhr.responseText); } catch (e) { d = undefined; }
        if (d !== undefined) { if (xhr.status >= 400 && d && typeof d === 'object') { d.ok = false; if (!d.status) d.status = xhr.status; } resolve(d); return; }
        // Not JSON, so something between here and the server answered instead.
        var said = String(xhr.responseText || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
        reject(new Error('The upload was answered with HTTP ' + xhr.status + (said ? ' (' + said + ')' : ', and nothing else') + ', not by Crundi. Something between this device and the server may have blocked it.'));
      };
      xhr.onerror = function () { reject(new Error('Network error')); };
      xhr.onabort = function () { reject(new Error('Upload cancelled')); };
      xhr.send(JSON.stringify(payload));
    });
  }

  // ─── What Claude shows in the chat ───
  // Pictures, video, sound, files to download and live frames are drawn by
  // the widgets file, the same one the workbench uses. It needs a host for
  // three things a page has to do for it.
  function mediaUrl(u) { return u + (u.indexOf('?') < 0 ? '?' : '&') + 'token=' + encodeURIComponent(token || ''); }
  // The answer is the workbench's: { ok, error? }. A caller that says a
  // failure itself (quiet: a widget's alert line with Retry; its files
  // answer HEAD) has the file asked about first, so one that is gone or
  // refused is said there, not saved as an error page.
  function download(o) {
    var name = String(o.name || 'download');
    var abs = new URL(mediaUrl(o.url), location.href).href;
    var save = function () {
      // In the app, the phone's own downloader saves it to Downloads. In a
      // browser, an ordinary download link does.
      if (bridge('download', abs, name) !== undefined) { toast('Downloading ' + name); return { ok: true }; }
      var a = document.createElement('a');
      a.href = abs; a.download = name; a.rel = 'noopener';
      document.body.appendChild(a); a.click(); a.remove();
      return { ok: true };
    };
    if (!o.quiet) return save();
    return apiFetch(o.url, { method: 'HEAD' }).then(function (r) {
      if (r.ok) return save();
      // A HEAD answer has no words: the GET's refusal (a few bytes of JSON) says why.
      return apiFetch(o.url).then(function (g) {
        if (g.ok) { try { if (g.body) g.body.cancel(); } catch (e) { /* nothing to stop */ } return save(); }
        return g.json().then(function (j) { return j && j.error ? String(j.error) : ''; }, function () { return ''; }).then(function (w) {
          return { ok: false, error: w || 'Download failed (' + g.status + ')' };
        });
      });
    }, function () { return { ok: false, error: 'the server cannot be reached' }; });
  }
  // ─── A file path in the chat ───
  // It opens as it does in the workbench: a file window of app/vendor/crundi-files.js (the whole screen on a phone), with
  // its line numbers, colours, Find, Edit and Save. That script and the editor are fetched with the first file, not with
  // the page: a bubble has to open at once. Where the path really is is the server's to say: Claude writes them whole,
  // from the project, and from the project with a slash in front, and only the server can tell which of those exists.
  var filesReady = null, fileRoots = {}, fileSpare = false;
  function loadScript(src) {
    return new Promise(function (ok, no) {
      var s = document.createElement('script');
      s.src = src; s.onload = ok; s.onerror = function () { s.remove(); no(new Error('It could not be loaded')); };
      document.head.appendChild(s);
    });
  }
  function filesHere() {
    if (filesReady) return filesReady;
    var at = document.body.dataset;
    // Without the editor a file still opens, in a plain text box.
    filesReady = loadScript(at.codemirror).catch(function () {}).then(function () { return loadScript(at.files); }).then(function () {
      window.CrundiFiles.configure({
        apiFetch: apiFetch, toast: toast, download: download, copy: copyText,
        project: function () { return meta.project || ''; }, role: function () { return viewerRole || 'owner'; }, caps: function () { return caps || []; },
        root: function (alias) { return fileRoots[alias] || ''; },
        // Its history and what it changed are the Git tab's: on the main page. The phone app has its own.
        openInGit: inBubble ? null : function (path, view, at1) { openMain('/#git-open=' + [meta.project || '', path, view || '', at1 ? at1.repo : '', at1 ? at1.file : ''].map(encodeURIComponent).join('&')); },
      });
    });
    filesReady.catch(function () { filesReady = null; });
    return filesReady;
  }
  // Where the project's folder is: it tells a file inside it from one that may only be read.
  function fileRoot(alias) {
    if (fileRoots[alias] !== undefined) return Promise.resolve();
    return apiFetch('/api/files/list?project=' + encodeURIComponent(alias)).then(function (r) { return r.json(); }).then(function (d) { if (d && d.ok && d.root) fileRoots[alias] = d.root; }).catch(function () { /* asked again with the next file */ });
  }
  function openPath(raw) {
    var said = String(raw || '').trim(), line = /:(\d+)(:\d+)?$/.exec(said), p = said.replace(/:\d+(:\d+)?$/, ''), alias = meta.project || '';
    if (!p) return;
    apiFetch('/api/files/resolve?project=' + encodeURIComponent(alias) + '&path=' + encodeURIComponent(p))
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d || !d.ok) { toast('File not found: ' + p, 'error'); return; }
        if (d.dir) { toast('That is a folder: ' + p); return; }
        return Promise.all([filesHere(), fileRoot(alias)]).then(function () {
          if (!fileSpare && !inBubble) { try { history.pushState({ cpFile: 1 }, ''); fileSpare = true; } catch (e) { /* Back leaves, as before */ } }
          return window.CrundiFiles.open(alias, d.file, line ? { line: Number(line[1]) } : {});
        });
      })
      .catch(function () { toast('Could not open ' + p, 'error'); });
  }
  /** The file in front goes (asking first about text that is not saved). -> whether there was one. */
  function fileBack() { return !!(window.CrundiFiles && window.CrundiFiles.back()); }
  // The browser's Back closes the file. One entry of the history is kept in front of the chat for it, from the first
  // file on; with none open, Back goes on to where it was going.
  window.addEventListener('popstate', function () {
    if (!fileSpare) return;
    fileSpare = false;
    if (fileBack()) { try { history.pushState({ cpFile: 1 }, ''); fileSpare = true; } catch (e) { /* the next Back leaves */ } return; }
    history.back();
  });
  document.addEventListener('keydown', function (e) {
    if (e.defaultPrevented || !window.CrundiFiles) return;
    if (e.key === 'Escape') { if (window.CrundiFiles.closeTop()) e.preventDefault(); }
    else if (e.key === 's' && (e.ctrlKey || e.metaKey) && window.CrundiFiles.saveTop()) e.preventDefault();
  });

  function toolExtra(entry) {
    var W = window.CrundiWidgets;
    if (!W || !entry) return null;
    try {
      var media = W.toolMedia ? W.toolMedia(sid, entry) : null;
      if (media) return media;
      // A widget Claude built and placed in the chat, or the pictures it took
      // of one: the workbench draws these under the tool call, so this does.
      if (entry.status !== 'done' || entry.isError) return null;
      var id = String((entry.input && entry.input.id) || '').toLowerCase();
      var name = String(entry.name || '');
      if (!id || !meta.project) return null;
      if (/widget_render$/.test(name) && W.shotsNode) return W.shotsNode(meta.project, id);
      if (/widget_open$/.test(name) && entry.input.slot === 'inline' && W.inlineNode) return W.inlineNode(meta.project, id);
    } catch (e) { /* draw the tool call without its extra */ }
    return null;
  }

  // ─── A secret Claude is asking for ───
  // The main page shows these wherever you are. This page had no such thing,
  // so a request raised from a chat open in a bubble was simply invisible: it
  // sat for three minutes and failed. Requests from this chat (and ones no
  // chat is named for) are shown over the top of it, with the same two
  // answers: approve with the PIN, or deny.
  var asks = [], askArmed = '', askError = '', askShown = '', askAuto = false;
  var askAllow = { on: false, duration: '1h' };   // "Allow for this chat" on the open card
  var CS = window.CrundiChatSecrets || null;
  // How the lock is typed (PIN or passphrase) and the "set a passphrase"
  // prompt after an old one is accepted: crundi-secret-lock.js.
  var SL = window.CrundiSecretLock || null, slReady = false;
  function slInit() { if (SL && !slReady) { slReady = true; SL.configure({ apiFetch: apiFetch, toast: toast }); } }
  function canAllow(r) { return !!(CS && CS.isSupported() && r && r.kind === 'run' && r.sessionId === sid); }
  function loadAsks() {
    if (stopped || !view || document.visibilityState !== 'visible') return;
    slInit();
    apiFetch('/api/secrets').then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (!d) return;
      asks = (d.requests || []).filter(function (r) { return r.sessionId ? r.sessionId === sid : (!r.project || r.project === meta.project); });
      drawAsks();
    }).catch(function () { /* the next look will do */ });
  }
  function askPost(body) {
    return apiFetch('/api/secrets', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json(); }).catch(function (e) { return { ok: false, error: e.message }; });
  }
  function drawAsks() {
    var host = $('cp-ask');
    if (askArmed && !asks.some(function (r) { return r.id === askArmed; })) { askArmed = ''; askError = ''; }
    // The PIN box is on the card from the start: typing the PIN is the
    // approval. The first request opens by itself (without taking the
    // keyboard); Approve on another card moves the box there.
    if (!askArmed && asks.length) { askArmed = asks[0].id; askAuto = true; }
    // Rebuilt only when something changed: rebuilding under someone who is
    // half-way through a PIN would eat the digits.
    var sig = asks.map(function (r) { return r.id; }).join(',') + '|' + askArmed + '|' + askError;
    if (sig === askShown) return;
    askShown = sig;
    host.textContent = '';
    host.classList.toggle('on', asks.length > 0);
    asks.forEach(function (r) {
      var run = r.kind === 'run';
      var card = document.createElement('div'); card.className = 'cp-ask-card';
      var add = function (cls, text) { var n = document.createElement('div'); n.className = cls; n.textContent = text; card.appendChild(n); return n; };
      add('cp-ask-head ds-t-label', (run ? 'Run a command with ' : 'Release ') + r.secretName);
      if (r.reason) add('ds-t-desc', r.reason);
      if (run) { add('cp-ask-cmd', r.command); add('ds-t-desc', 'The value is bound to $' + r.envName + ' and never shown to Claude.'); }
      else add('ds-t-desc', 'Claude will be able to read this value.');
      var row = document.createElement('div'); row.className = 'cp-ask-row';
      var btn = function (text, cls, fn) { var b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.className = 'ds-btn' + (cls === 'go' ? ' ds-btn--primary' : ''); b.onclick = fn; row.appendChild(b); return b; };
      if (askArmed === r.id) {
        // The shared field (ds-field): its focus ring, colours and disabled look.
        var pinBox = document.createElement('label'); pinBox.className = 'ds-field';
        var pin = document.createElement('input');
        pin.className = 'ds-field__input cp-pin';
        pin.setAttribute('inputmode', 'numeric'); pin.setAttribute('maxlength', '6'); pin.setAttribute('autocomplete', 'off');
        pin.placeholder = 'PIN'; pin.setAttribute('aria-label', '6-digit PIN');
        var lock = r.lock === 'passphrase' && SL ? 'passphrase' : 'pin';
        if (lock === 'passphrase') { SL.field(pin, 'passphrase', r.secretName); pin.className = 'ds-field__input'; }
        pinBox.appendChild(pin);
        row.appendChild(pinBox);
        var unlock = function () {
          var v = lock === 'passphrase' ? String(pin.value || '') : String(pin.value || '').trim();
          if (lock === 'passphrase' ? !SL.lockOk('passphrase', v) : !/^[0-9]{6}$/.test(v)) { askError = lock === 'passphrase' ? 'Enter the passphrase' : 'Enter a 6-digit PIN'; drawAsks(); return; }
          var allow = canAllow(r) ? CS.allowForChat(askAllow) : null;
          var body = { action: 'approve', reqId: r.id, pin: v };
          if (allow) body.allowForChat = allow;
          askPost(body).then(function (d) {
            // A wrong PIN leaves the request waiting on purpose, so the card
            // stays and says why.
            if (!d || !d.ok) { askError = (d && d.error) || 'Wrong PIN'; askShown = ''; drawAsks(); return; }
            askArmed = ''; askError = ''; askAllow = { on: false, duration: askAllow.duration };
            toast(allow && d.preauthorised ? 'Approved, and allowed for this chat' : 'Approved'); loadAsks();
            // An old lock: offer to set a passphrase now, with the one just typed.
            if ((d.needsUpgrade || r.needsUpgrade) && SL) SL.upgrade({ id: r.secretId, name: r.secretName, lock: r.lock, pin: v });
          });
        };
        pin.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); unlock(); } });
        btn('Approve', 'go', unlock);
        btn('Reject', '', function () { askArmed = ''; askError = ''; askPost({ action: 'deny', reqId: r.id }).then(loadAsks); });
        if (!askAuto) setTimeout(function () { try { pin.focus(); } catch (e) { /* not focusable yet */ } }, 30);
      } else {
        btn('Approve', 'go', function () { askArmed = r.id; askAuto = false; askError = ''; askAllow = { on: false, duration: askAllow.duration }; drawAsks(); });
        btn('Reject', '', function () { askPost({ action: 'deny', reqId: r.id }).then(loadAsks); });
      }
      card.appendChild(row);
      if (askArmed === r.id && canAllow(r)) card.appendChild(CS.allowRow(askAllow));
      if (askArmed === r.id && askError) add('cp-ask-err ds-t-desc', askError);
      host.appendChild(card);
    });
  }
  setInterval(loadAsks, 2500);
  document.addEventListener('visibilitychange', loadAsks);

  // ─── Widgets docked to this chat, and what the server announces ───
  // A widget Claude docks to a chat sits above the conversation. The widgets
  // file draws it; it has to be told when the list of widgets changes and
  // when one has new data, which the server announces on its event stream.
  function dock() {
    if (!view || !window.CrundiWidgets || !window.CrundiWidgets.syncDock) return;
    try { window.CrundiWidgets.syncDock($('cp-body'), sid); } catch (e) { /* the chat still works without its widget */ }
  }
  var es = null;
  function listen() {
    if (es) { try { es.close(); } catch (e) { /* already closed */ } es = null; }
    if (stopped || !window.EventSource) return;
    es = new EventSource('/api/events?token=' + encodeURIComponent(token));
    es.addEventListener('widget', function (e) {
      // Not followed by dock(): the widgets file fetches the widgets again
      // and calls onChange or onChrome when it has them, which docks. Docking
      // here as well ran on what was known BEFORE the change, so a widget just
      // collapsed was drawn open again and then collapsed a second time.
      try { var d = JSON.parse(e.data); if (window.CrundiWidgets) window.CrundiWidgets.handleEvent(d); } catch (x) { /* a malformed frame must not stop the stream */ }
    });
    // A secret request the moment it is raised, not at the next look.
    es.addEventListener('secret-requests', function () { loadAsks(); });
    // The Director's run changed (a PIN, a limit, a crash, the result, a PC away): its cards again (3.9).
    es.addEventListener('factoryRun', function (e) {
      if (!factoryRunId) return;
      try { var d = JSON.parse(e.data); if (d && d.id === factoryRunId) loadFactoryCards(); } catch (x) { /* a malformed frame must not stop the stream */ }
    });
    // This chat's pre-authorised secrets, the moment they change.
    es.addEventListener('chat-secrets', function (e) { try { if (CS) CS.handleEvent(JSON.parse(e.data)); } catch (x) { /* a malformed frame must not stop the stream */ } });
    // "Bring changes back", should the socket be away while it runs.
    es.addEventListener('pc-pull', function (e) { try { var d = JSON.parse(e.data); if (PP && d && d.chat === sid) PP.handleEvent(d); } catch (x) { /* a malformed frame must not stop the stream */ } });
    // The whole workbench, every few seconds: what the server says this
    // chat is doing (Catching up). Read only while a turn shows at work.
    es.addEventListener('state', function (e) {
      // Who is looking (the server sends it with every state): for the collaborator tag. Read until known.
      if (!viewerRole) { try { var r = JSON.parse(e.data).role; if (r) { viewerRole = r === 'collaborator' ? 'collaborator' : 'owner'; paintHead(); } } catch (x) { /* next push */ } }
      if (pk) { parkedFromState(e.data); return; }
      // Put away from elsewhere (the workbench, idle parking): the server lists it parked; the card shows in place
      // (3.2), whether or not this page heard the chat's exit first.
      if (view && !ownPark && !stopped && e.data.indexOf('"parked"') >= 0) {
        try {
          var dp = JSON.parse(e.data), lp = (dp && dp.terminals) || [];
          for (var j = 0; j < lp.length; j++) if (lp[j] && lp[j].id === sid && lp[j].kind === 'parked') { afterExit(); return; }
        } catch (x) { /* a malformed frame must not stop the stream */ }
      }
      if (meta.state !== 'working') { serverState = null; return; }
      try {
        var d = JSON.parse(e.data), t = null, list = (d && d.terminals) || [];
        for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === sid) { t = list[i]; break; }
        serverState = t ? (t.status === 'exited' ? 'exited' : (t.agentState || '')) : null;
      } catch (x) { /* a malformed frame must not stop the stream */ }
    });
    es.onerror = function () {
      // The stream is checked at connect, with a token that lasts fifteen
      // minutes. A browser retries with the same address for ever, so it is
      // closed here and opened again with a fresh token.
      try { es.close(); } catch (x) { /* already closed */ }
      es = null;
      setTimeout(function () { if (!stopped) reconnectAuth().then(listen); }, 5000);
    };
  }

  // ─── The edges ───
  function toast(msg, type) { if (window.CrundiToast) CrundiToast.show(msg, type); }
  /** Cover the chat with a plain statement, and at most one thing to do about it. */
  function note(title, text, action, onAction) {
    stopped = true;
    var el = $('cp-note');
    el.textContent = '';
    var b = document.createElement('b'); b.textContent = title; el.appendChild(b);
    var p = document.createElement('div'); p.textContent = text; el.appendChild(p);
    if (action) { var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'ds-btn ds-btn--primary'; btn.textContent = action; btn.onclick = onAction; el.appendChild(btn); }
    el.className = 'on';
    // A note about no chat in particular: no project tile beside the header's words (it would be an empty one).
    var mk = $('cp-mark');
    if (mk && !mk.textContent && !mk.firstChild) mk.hidden = true;
    connLine('');
  }
  function onRefused(body) {
    if (!body || body.error !== 'client_too_old') return;
    var kind = (body.client && body.client.kind) || '';
    if (kind === 'web') {
      // The page is behind the server: loading it again is the update. Once.
      var tried = true;
      try { tried = sessionStorage.getItem('crundi_gate_reload') === String(body.minimum); sessionStorage.setItem('crundi_gate_reload', String(body.minimum)); } catch (e) { /* do not risk a loop */ }
      if (!tried) { location.reload(); return; }
    }
    note('Update required', (kind === 'web' ? 'This page' : 'This app') + ' is older than this server accepts. Version ' + body.minimum + ' or newer is needed.');
  }
  // Shown inside the main page (a factory employee's chat opens in a frame):
  // "back" and "open in Crundi" act on the main page, not inside the frame.
  var framed = (function () { try { return window.top !== window.self && window.top.location.origin === location.origin; } catch (e) { return false; } })();
  // The workbench page at a widget (its Widgets tab opens at it): in the phone app's bubble the app itself shows it,
  // in a browser a new tab, or this one when a new tab is refused.
  // No "noopener" feature: with it window.open always returns null, which read as "blocked" and sent this page away
  // too. The new tab is cut from this one by hand instead; only a refused or failed open falls back to this page.
  function openWidget(id) {
    var path = '/?widget=' + encodeURIComponent(String(id || ''));
    if (bridge('openMain', path) !== undefined) return;
    var w = null;
    try { w = window.open(path, '_blank'); } catch (e) { w = null; }
    if (!w) { openMain(path); return; }
    try { w.opener = null; } catch (e) { /* the tab is open; it only keeps its way back to this one */ }
  }
  function openMain(path) {
    if (bridge('openMain', path) !== undefined) return;
    if (framed) { window.top.location.href = path; return; }
    location.href = path;
  }

  // ─── Header ───
  // Phase 3: icon (the chat's own, 3.13), since (when the turn at work began, D15), waiting (what it waits on, 3.2.6),
  // agents (the view's counts, 3.7.2), sid and cost (the D10 row), each from the view, the socket or the list.
  var meta = { title: '', project: '', state: '', exited: false, icon: null, since: 0, waiting: null, agents: null, sid: '', cost: 0 };
  // The state words of the panel header (Q12) and the dot of each state (Q4):
  // needs input and waiting amber, working green with the live pulse (only
  // while it works), idle green and still, an exited chat no dot.
  var STATE_WORDS = { working: 'Working', 'needs-input': 'Needs input', waiting: 'Waiting' };
  var STATE_DOTS = { working: 'ds-dot ds-dot--ok is-live', 'needs-input': 'ds-dot ds-dot--warn', waiting: 'ds-dot ds-dot--warn', idle: 'ds-dot ds-dot--ok' };
  // A project's two letters, by the one rule every client draws a project's
  // picture with (the workbench's projectInitials, src/webapp-html.js): the
  // first letters of its first two words, or the first two of a one-word
  // name ("Atlas" AT, "dhivo-socials" DS), from its display name.
  function letters(name) {
    var raw = String(name || '');
    var parts = raw.split(/[\s_.\-]+/).filter(Boolean);
    var ini = '';
    if (parts.length >= 2) ini = (parts[0][0] || '') + (parts[1][0] || '');
    else if (parts.length === 1) ini = parts[0].slice(0, 2);
    ini = ini.replace(/[^A-Za-z0-9]/g, '');
    if (ini.length < 2) {
      var an = raw.replace(/[^A-Za-z0-9]/g, '');
      if (an) ini = an.slice(0, 2);
    }
    return (ini || '?').toUpperCase();
  }
  // The project as people see it: its display name (projectName, capability
  // 'chat-project-name'), else its alias on an older server.
  function projectLabel() { return meta.projectName || meta.project || ''; }
  function setText(el, t) { if (el.textContent !== t) el.textContent = t; }
  // Who is looking: 'owner' or 'collaborator', from the server's state push (unknown until it comes).
  var viewerRole = '';
  // ─── The plan pill ───
  // The same states and words as the workbench's chat header (planTagFor in
  // src/webapp-html.js) and Android's DsPlanPill: Planning while Claude works
  // one out (a plain pill), Plan with its state when there is one to read (a
  // button that opens it). Drawn only when the state changes.
  function planTagFor() {
    var st = meta.planStatus || '';
    if (st === 'proposed') return { cls: 'proposed', label: 'Plan', read: true, title: 'Plan awaiting your approval: click to read it' };
    if (st === 'executing') return { cls: 'executing', label: 'Plan', read: true, title: 'Approved plan: click to read it' };
    if (st === 'rejected') return { cls: 'rejected', label: 'Plan', read: true, title: 'Plan sent back for revision: click to read it' };
    if (meta.permissionMode === 'plan') return { cls: 'planning', label: 'Planning', read: false, title: 'Plan mode: Claude is working one out' };
    return null;
  }
  function paintPlan() {
    var slot = $('cp-plan-slot'), p = planTagFor(), sig = p ? p.cls : '';
    // Where the pill is not drawn (the phone's "…" sheet, the pill folded), Planning is the sheet's first line, in the
    // pill's own words, as the workbench's sheet has it (F334); a plan to read has its "Show the plan" row instead.
    var info = $('cp-plan-info'), say = p && !p.read ? p.title : '';
    if (info) { if (info.textContent !== say) info.textContent = say; if (info.hidden !== !say) info.hidden = !say; }
    if (slot.getAttribute('data-st') === sig) return;
    slot.setAttribute('data-st', sig);
    slot.textContent = '';
    if (!p) return;
    var pill = document.createElement(p.read ? 'button' : 'span');
    if (p.read) { pill.type = 'button'; pill.setAttribute('aria-label', 'Show the plan'); pill.onclick = function (e) { e.stopPropagation(); if (view && view.togglePlan) view.togglePlan(); }; }
    // A header tool (ds-ph__tool): shown wider than a phone, folded under 640 with the others, where the "…"
    // sheet's "Show the plan" row stands for it, as on the workbench and Android.
    pill.className = 'ds-pill ds-pill--plan is-' + p.cls + ' ds-ph__tool';
    pill.title = p.title;
    var dot = document.createElement('span'); dot.className = 'ds-dot'; dot.setAttribute('aria-hidden', 'true');
    pill.appendChild(dot);
    pill.appendChild(document.createTextNode(p.label));
    slot.appendChild(pill);
  }
  function paintHead() {
    var t = $('cp-title');
    setText(t, meta.title || 'Chat');
    t.title = meta.title || 'Chat';
    // A title the person typed is marked as theirs (Claude leaves it alone).
    $('cp-by').hidden = meta.titleBy !== 'person' || t.hidden;
    document.title = (meta.title || 'Chat') + ' · Crundi';
    setText($('cp-sheet-t'), meta.title || 'Chat');
    // What it waits on (from the server, never guessed), as the workbench's header says it (D14, D15): "Needs input"
    // when it waits on the owner (a permission, a question, the plan, homepool, the PC), "Waiting" on a background
    // task or the usage limit; the --warn dot in both, no timer, the wait's words as the line's tip.
    var waiting = !meta.exited && meta.waiting && meta.waiting.words ? meta.waiting : null;
    var shown = waiting ? (waiting.kind === 'task' || waiting.kind === 'limit' ? 'waiting' : 'needs-input') : meta.state;
    var word = pk ? pkWord() : meta.exited ? 'Exited' : (STATE_WORDS[shown] || '');
    // A chat on one of the owner's PCs says which, and when that PC is away.
    // ...and while its changes are being brought back (pc.pulling: started here, on another page or on the phone).
    // Said first, in few words: on a phone the line is cut at its end.
    var pc = meta.pc && meta.pc.name ? (meta.pc.pulling ? 'bringing back from ' : 'on ') + meta.pc.name + (meta.pc.online ? '' : ' · PC offline') : '';
    // A collaborator's chat, seen by the owner: whose it is (a collaborator is shown only their own chats).
    var whose = meta.collabName && viewerRole === 'owner' ? meta.collabName : '';
    setText($('cp-proj'), [projectLabel(), whose, pc, word].filter(Boolean).join(' · '));
    var projTip = whose ? whose + '\u2019s chat (outside collaborator). You can type here; it runs in their sandbox and counts toward their tokens.' : '';
    if ($('cp-proj').title !== projTip) $('cp-proj').title = projTip;
    paintPlan();
    var subTip = waiting ? String(waiting.words) + (waiting.more ? ' and ' + waiting.more + ' more' : '') : '';
    if ($('cp-sub').title !== subTip) $('cp-sub').title = subTip;
    paintChic();
    paintClock();
    var dot = $('cp-dot'), dc = pk ? 'ds-dot ds-dot--parked' : meta.exited ? '' : (STATE_DOTS[shown] || '');
    if (dot.className !== (dc || 'ds-dot')) dot.className = dc || 'ds-dot';
    dot.hidden = !dc;
    paintPc();
    paintMark();
    paintRows();
    bridge('chatState', JSON.stringify({ id: sid, title: meta.title, project: meta.project, state: meta.state, mark: meta.mark || null }));
  }
  // The chat's own icon before its title (15; capability 'chat-icons'), drawn only when it changes.
  function paintChic() {
    var el = $('cp-chic'), i = meta.icon, key = i && i.name ? i.name + '/' + (i.color || '') : '';
    if (el.getAttribute('data-k') === key) return;
    el.setAttribute('data-k', key);
    el.innerHTML = key && window.CrundiDS && window.CrundiDS.chatIcon ? window.CrundiDS.chatIcon(i, 15) : '';
    el.hidden = !el.innerHTML;
  }
  // The working timer after the state's word (D15): "0:42", "1:02:05". One timeout, a second at a time, only while
  // the chat works, waits on nothing and the page is shown; it stops the moment any of those ends (rule 2).
  var clockTimer = 0;
  function clockText(ms) {
    var t = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, x = t % 60;
    return (h ? h + ':' + (m < 10 ? '0' : '') + m : String(m)) + ':' + (x < 10 ? '0' : '') + x;
  }
  function paintClock() {
    clearTimeout(clockTimer);
    clockTimer = 0;
    var el = $('cp-time');
    var on = !meta.exited && meta.state === 'working' && !meta.waiting && meta.since > 0;
    if (el.hidden === on) el.hidden = !on;
    if (!on || document.visibilityState === 'hidden') return;
    setText(el, clockText(Date.now() - meta.since));
    clockTimer = setTimeout(paintClock, 1000 - (Date.now() % 1000) + 5);
  }
  document.addEventListener('visibilitychange', paintClock);
  // The header's Agents and Background commands (3.7.2) and the phone's one mark on "…" (O3e), each written only
  // when it changed; the view calls this when a count or a running state changes, never on a timer.
  var AG = [{ kind: 'agent', part: 'agents', name: 'Agents' }, { kind: 'task', part: 'tasks', name: 'Background commands' }];
  function paintAgents() {
    var s = meta.agents;
    AG.forEach(function (k) {
      var b = $('cp-ag-' + k.kind), p = s ? s[k.part] : null, n = p ? p.n : 0;
      if (b.hidden !== !n) b.hidden = !n;
      setText(b.querySelector('.ds-ib__n'), n ? String(n) : '');
      var dot = b.querySelector('.ds-dot'), run = !!(p && p.running);
      if (dot.hidden === run) dot.hidden = !run;
      var tip = n ? p.label : k.name;
      if (b.title !== tip) b.title = tip;
      var al = k.name + (n ? ': ' + p.label : '');
      if (b.getAttribute('aria-label') !== al) b.setAttribute('aria-label', al);
    });
    var mk = $('cp-mk'), any = !!s && s.agents.n + s.tasks.n > 0, live = !!s && s.agents.running + s.tasks.running > 0;
    var c = 'ds-dot ds-dot--rail cp-mk ' + (live ? 'ds-dot--ok is-live' : 'ds-dot--idle');
    if (mk.className !== c) mk.className = c;
    if (mk.hidden === any) mk.hidden = !any;
    var fl = 'More' + (live ? ', agents or commands running' : any ? ', agents or commands finished' : '');
    if ($('cp-more').getAttribute('aria-label') !== fl) $('cp-more').setAttribute('aria-label', fl);
    paintRows();
  }
  AG.forEach(function (k) {
    $('cp-ag-' + k.kind).onclick = function (e) { e.stopPropagation(); if (view && view.openAgents) view.openAgents(k.kind, $('cp-ag-' + k.kind)); };
  });
  // Where a wait points (3.2.6): the Background commands list here; the limits and the PCs are the main page's.
  function waitOpen(w) {
    if (!w) return;
    // A factory's Director (D4): its run waits on the person; the card is on this page, else in the run's view.
    if (w.kind === 'factory') { if (!showFactoryCard(w.target)) openMain('/#factory-run=' + encodeURIComponent((w.target && w.target.runId) || factoryRunId)); return; }
    if (w.kind === 'task' && view && view.openAgents) { var b = $('cp-ag-task'); view.openAgents('task', b && b.offsetParent !== null ? b : null); return; }
    if (w.kind === 'limit' || w.kind === 'pc') openMain('/');
  }
  // The project's picture (ds-pic): its own icon or the one found in its
  // folder, through the address the server gives (it changes with the
  // picture), else its two letters. Only touched when it changes: this runs
  // on every change of state.
  function paintMark() {
    var mark = $('cp-mark'), m = meta.mark || {};
    var pic = m.icon ? markIcon(m.icon) : '';
    var key = pic ? 'i:' + pic : 'l:' + letters(projectLabel());
    if (mark.getAttribute('data-shown') === key) return;
    mark.setAttribute('data-shown', key);
    mark.textContent = '';
    if (pic) {
      var img = document.createElement('img');
      img.className = 'ds-pic__img'; img.alt = ''; img.src = pic;
      mark.appendChild(img);
    } else mark.textContent = letters(projectLabel());
  }
  // The project's icon, fetched once per address as this page's login. The
  // address changes when the file does. Until it arrives, and for good if it
  // cannot be had (the file was removed, the server is older), the letters.
  var markIcons = {};
  function markIcon(u) {
    if (Object.prototype.hasOwnProperty.call(markIcons, u)) return markIcons[u];
    markIcons[u] = '';
    apiFetch(u).then(function (r) { return r && r.ok ? r.blob() : null; }).then(function (b) {
      if (!b || !b.size) return;
      markIcons[u] = URL.createObjectURL(b);
      paintHead();
    }).catch(function () { /* the letters stay */ });
    return '';
  }
  function loadMeta() {
    return apiFetch('/api/ui-sessions').then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (!d) return false;
      var s = (d.sessions || []).filter(function (x) { return x.id === sid; })[0];
      // Not running: parked (put away, closed while idle, or by a restart) shows the parked card (redesign-4.md 3.2,
      // D8); anything else, or a server without GET /api/panes/<id>, today's "Chat closed".
      if (!s) {
        return loadParked().then(function (pane) {
          if (!pane) { note('Chat closed', 'This chat is no longer open on the server.', 'Open Crundi', function () { openMain('/'); }); return false; }
          parkedMeta(pane);
          return 'parked';
        });
      }
      // Running again (resumed here, or from another page) while the card shows: back to the live chat in place.
      if (pk) { goLive(sid); return false; }
      meta.title = s.longTitle || s.title || 'Chat';
      // Who named it ('person', 'auto', 'unknown' or ''; nothing on an older server).
      meta.titleBy = s.titleBy || '';
      // A collaborator's chat (theirs, or one the owner is looking at): Claude does not name those.
      meta.collaborator = !!s.collaborator;
      // Whose chat it is, for the owner looking at a collaborator's (the line under the title says so, as the
      // workbench's header does); and the plan's state, for the pill.
      meta.collabName = s.collaborator ? (s.collaborator.name || 'Collaborator') : '';
      meta.planStatus = s.planStatus || '';
      meta.permissionMode = s.permissionMode || '';
      meta.project = s.project || '';
      meta.projectName = s.projectName || '';
      meta.exited = s.status === 'exited';
      meta.state = meta.exited ? '' : (s.agentState || '');
      meta.mark = s.mark || null;
      meta.pc = s.where && s.pc ? s.pc : null;
      meta.icon = s.icon && s.icon.name ? s.icon : null;
      if (meta.state === 'working' && s.workingSince && !meta.since) meta.since = Number(s.workingSince) || 0;
      if (s.waitingOn !== undefined) meta.waiting = s.waitingOn || null;
      paintHead();
      return true;
    }).catch(function () { return false; });
  }

  // ─── Socket ───
  var ws = null, view = null, retry = 0, retryTimer = 0, everOpen = false;
  function wsSend(obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }
  function present() {
    var active = document.visibilityState === 'visible';
    // This chat is being looked at: its notification can come down.
    if (active && view) bridge('seen', sid);
    wsSend({ type: 'presence', active: active, engaged: active, project: meta.project || '' });
  }
  // The reconnecting line at the header's foot (ds-reconn, see #cp-conn in
  // chat-page.js). It waits a moment, so a blip shows nothing; then it sweeps
  // amber while it tries (a live state: only while reconnecting), is a still
  // red line while the device is offline, and is green once when it is back,
  // fading in 1.6 s, then hidden. The words are for screen readers.
  var connShowing = false, connPainted = false, connWait = null, connBackTimer = null;
  function connSay(t) { var say = $('cp-conn-say'); if (say && say.textContent !== t) say.textContent = t; }
  function connPaint() {
    var el = $('cp-conn');
    var offline = navigator.onLine === false;
    el.className = 'ds-reconn ' + (offline ? 'is-off' : 'is-busy');
    el.hidden = false;
    connPainted = true;
    connSay(offline ? 'This device is offline.' : 'Reconnecting');
  }
  function connLine(state) {
    var el = $('cp-conn');
    if (!el) return;
    clearTimeout(connBackTimer);
    if (state === 'on') {
      if (connPainted) { connPaint(); return; }
      if (!connShowing) { connShowing = true; clearTimeout(connWait); connWait = setTimeout(connPaint, 1200); }
      return;
    }
    clearTimeout(connWait);
    var painted = connPainted;
    connShowing = false; connPainted = false;
    if (state === 'back' && painted) {
      el.className = 'ds-reconn is-back';
      el.hidden = false;
      connSay('Connected again.');
      connBackTimer = setTimeout(function () { el.hidden = true; el.className = 'ds-reconn'; }, 1700);
    } else {
      el.hidden = true;
      el.className = 'ds-reconn';
    }
  }
  window.addEventListener('offline', function () { if (connShowing) connLine('on'); });
  window.addEventListener('online', function () { if (connShowing) connLine('on'); netChanged(); });
  // The phone changed network (Wi-Fi to mobile data and back): the open
  // socket was made on the old one and is dead without knowing it, so what
  // the reply still had to say, and the turn's end, would go nowhere. A new
  // socket now (it replays the conversation on open).
  var netChangedAt = 0;
  function netChanged() {
    if (stopped || Date.now() - netChangedAt < 1000) return;
    netChangedAt = Date.now(); retry = 0; connect();
  }
  // Only a change of kind (wifi, cellular): the event also fires when just its speed estimate moves.
  try {
    var nc = navigator.connection, ncType = nc && nc.type;
    if (nc && nc.addEventListener) nc.addEventListener('change', function () { if (nc.type !== ncType) { ncType = nc.type; netChanged(); } });
  } catch (e) { /* not offered */ }

  function connect() {
    clearTimeout(retryTimer);
    if (stopped || pk) return;
    if (ws) { ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null; try { ws.close(); } catch (e) { /* ignore */ } }
    var url = (location.protocol === 'https:' ? 'wss:' : 'ws:') + '//' + location.host + '/ws?token=' + encodeURIComponent(token) + (VERSION ? '&web=' + encodeURIComponent(VERSION) : '');
    ws = new WebSocket(url);
    ws.onopen = function () {
      everOpen = true; retry = 0;
      connLine('back');
      // The server replays the conversation on subscribe, which is also how a
      // dropped connection catches up on what it missed.
      if (view) view.resubscribe();
      present();
    };
    ws.onmessage = function (e) {
      var msg; try { msg = JSON.parse(e.data); } catch (err) { return; }
      if (!view || msg.id !== sid) return;
      heardAt = Date.now();
      // "Bring changes back" from this chat's PC, as it goes and how it ended.
      if (msg.type === 'pc-pull') { if (PP) PP.handleEvent(msg); return; }
      if (msg.type === 'ui-history') {
        view.applyHistory(msg.session);
        streamingNow = !!(msg.session && (msg.session.messages || []).slice(-6).some(function (m) { return m && m.streaming; }));
        // The Director of a factory run: a way to its live graph.
        var fb = $('cp-factory');
        // Not when shown inside the live graph itself (?in=graph): it is right there.
        if (fb && !/[?&]in=graph(&|$)/.test(location.search) && msg.session && msg.session.factory && msg.session.factory.runId) {
          var runId = msg.session.factory.runId;
          fb.hidden = false;
          fb.onclick = function () { openMain('/#factory-run=' + encodeURIComponent(runId)); };
        }
        // The Director's chat: what its run waits on the person for, as cards under the band (3.9).
        if (msg.session && msg.session.factory && msg.session.factory.role === 'manager' && msg.session.factory.runId) {
          factoryRunId = msg.session.factory.runId;
          loadFactoryCards();
        }
        if (msg.session) {
          meta.factory = !!(msg.session.factory && msg.session.factory.runId);
          // A factory's manager (its Director) is never put away, as on the workbench.
          meta.factoryManager = meta.factory && msg.session.factory.role === 'manager';
        }
        // The D10 row's session id and cost, and the chat's icon.
        if (msg.session) {
          if (msg.session.sessionId) meta.sid = msg.session.sessionId;
          if (typeof msg.session.totalCostUsd === 'number') meta.cost = msg.session.totalCostUsd;
          if (msg.session.icon !== undefined) meta.icon = msg.session.icon && msg.session.icon.name ? msg.session.icon : null;
        }
        if (msg.session) { meta.exited = msg.session.status === 'exited'; meta.state = meta.exited ? '' : (msg.session.state || ''); if (msg.session.title && !meta.title) meta.title = msg.session.title; if (msg.session.where && msg.session.pc) meta.pc = msg.session.pc; paintHead(); }
      }
      if (msg.type === 'ui-event') {
        view.applyEvent(msg.event);
        var ev = msg.event || {};
        if (ev.type === 'delta') streamingNow = true;
        else if (ev.type === 'patch' && ev.patch && ev.patch.streaming === false) streamingNow = false;
        else if (ev.type === 'state' && ev.state !== 'working') streamingNow = false;
        if (ev.type === 'state' && typeof ev.state === 'string') { meta.state = ev.state; meta.exited = false; paintHead(); }
        if (ev.type === 'exit') { meta.state = ''; meta.exited = true; paintHead(); afterExit(); }
        // A new title arrives as a change to the session's details; the list
        // has the whole of it, long form included.
        if (ev.type === 'init' && ev.sessionId) meta.sid = ev.sessionId;
        if (ev.type === 'meta' && typeof ev.totalCostUsd === 'number') meta.cost = ev.totalCostUsd;
        if (ev.type === 'meta' && ev.icon !== undefined) { meta.icon = ev.icon && ev.icon.name ? ev.icon : null; paintChic(); }
        // A rename made anywhere (the workbench, Android, Claude naming it) reaches the header and the tab's title at
        // once (F78); who gave it, when the event says.
        if (ev.type === 'meta' && typeof ev.title === 'string' && ev.title && ev.title !== meta.title) {
          meta.title = ev.title;
          if (typeof ev.titleBy === 'string') meta.titleBy = ev.titleBy;
          paintHead();
        }
        if (ev.type === 'meta' && ev.pc) { meta.pc = ev.pc; paintHead(); }
        else if (ev.type === 'meta') loadMeta();
      }
    };
    ws.onclose = function () {
      if (stopped || pk) return;
      connLine('on');
      retry++;
      // A socket is checked at connect only, and an access token lasts fifteen
      // minutes: a refusal here is usually just a token that has aged out.
      var again = function () { retryTimer = setTimeout(connect, Math.min(15000, 600 * Math.pow(1.7, retry))); };
      if (!everOpen || retry % 3 === 0) reconnectAuth().then(again); else again();
    };
    ws.onerror = function () { /* onclose follows and does the work */ };
  }
  document.addEventListener('visibilitychange', function () {
    present();
    if (document.visibilityState !== 'visible') return;
    if (!ws || ws.readyState > 1) { retry = 0; connect(); }
    // Open, but the page was away (a bubble folded, the phone asleep) and a
    // reply may have ended meanwhile: ask for the conversation again, as a
    // reconnect does. It replaces what is drawn.
    else if (ws.readyState === 1 && view) { heardAt = Date.now(); view.resubscribe(); }
  });
  setInterval(present, 60000);

  // ─── Catching up ───
  // A bubble that stopped mid-sentence and said "working" for ever: the
  // socket had gone quiet without closing, which a browser cannot see (it
  // has no way to ping). So while the chat shows a turn at work, two signs
  // that it has fallen behind, and a new socket for either (it replays the
  // conversation on open): the server's own list, on the event stream, has
  // said for a while that the chat is not working; or nothing at all has come
  // for it in two minutes (a long tool run is quiet too, so not sooner).
  // A third: a reply being written (text comes several times a second) has
  // had nothing more for fifteen seconds; it stopped mid-word.
  var heardAt = Date.now(), serverState = null, disagreeSince = 0, caughtUpAt = 0, streamingNow = false;
  function catchUp() { caughtUpAt = Date.now(); disagreeSince = 0; heardAt = caughtUpAt; retry = 0; connect(); }
  setInterval(function () {
    if (stopped || !view || document.visibilityState !== 'visible') return;
    if (meta.state !== 'working') { disagreeSince = 0; return; }
    var now = Date.now();
    if (serverState !== null && serverState !== 'working') {
      if (!disagreeSince) disagreeSince = now;
      if (now - disagreeSince >= 8000 && (!caughtUpAt || now - caughtUpAt >= 30000)) { catchUp(); return; }
    } else disagreeSince = 0;
    var quiet = now - Math.max(heardAt, caughtUpAt);
    if (streamingNow && quiet >= (!caughtUpAt || heardAt > caughtUpAt ? 15000 : 30000)) { catchUp(); return; }
    if (quiet >= 120000) catchUp();
  }, 2000);

  // ─── Buttons ───
  var DS = window.CrundiDS || null;
  function back() {
    // A file being shown is what is in front: back puts that away first.
    if (fileBack()) return;
    if (bridge('close') !== undefined) return;
    // In a frame, the main page has its own Close; history.back() here would
    // move the main page through its history instead.
    if (framed) { try { window.top.postMessage({ type: 'crundi-chat-close' }, location.origin); } catch (e) { /* fine */ } return; }
    if (history.length > (fileSpare ? 2 : 1)) history.back(); else location.href = '/';
  }
  $('cp-back').onclick = back;
  // In the phone app's bubble, Back puts the bubble away, and says so.
  if (inBubble) { $('cp-back').title = 'Put the bubble away'; $('cp-back').setAttribute('aria-label', 'Put the bubble away'); }

  // Renaming is done in the header itself: the title becomes a box to type
  // in. A dialog would be the obvious way, and a web view inside an app
  // shows none unless the app builds one, so the obvious way does nothing.
  function renameHere() {
    var t = $('cp-title');
    if (t.hidden) return;
    // The shared field (ds-field) takes the title's place for as long as it
    // is being typed in: its focus ring is drawn outside it, where the title
    // (which cuts what overflows it) would hide it.
    var field = document.createElement('label');
    field.className = 'ds-field cp-rename';
    var box = document.createElement('input');
    box.className = 'ds-field__input';
    box.value = meta.title || '';
    box.setAttribute('aria-label', 'Chat name');
    box.setAttribute('maxlength', '80');
    field.appendChild(box);
    t.hidden = true;
    $('cp-by').hidden = true;
    t.parentNode.insertBefore(field, t);
    var done = false;
    var finish = function (save) {
      if (done) return;
      done = true;
      var next = String(box.value || '').trim();
      field.remove();
      t.hidden = false;
      paintHead();
      if (!save || !next || next === meta.title) return;
      apiFetch('/api/ui-sessions/' + encodeURIComponent(sid) + '/rename', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: next }) })
        .then(function (r) { return r.json(); })
        .then(function (d) { if (d && d.ok === false) toast(d.error || 'Could not rename it', 'error'); else loadMeta(); })
        .catch(function () { toast('Could not rename it', 'error'); });
    };
    box.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); finish(true); } if (e.key === 'Escape') { e.stopPropagation(); finish(false); } });
    box.addEventListener('blur', function () { finish(true); });
    setTimeout(function () { try { box.focus(); box.select(); } catch (e) { /* not focusable yet */ } }, 30);
  }

  // ─── A factory's cards (docs/build/redesign-7a.md 3.9) ───
  // The Director's chat shows what its run waits on the person for (view.waiting: permissions that reached the
  // top, Ask me, a secret's PIN, a cap, a crash, the finished run's decision, a PC away) as the run view's cards,
  // drawn by crundi-factory-cards.js (CrundiFactoryCards.render), answered from here. Asked again when the chat's
  // waitingOn changes (the server pokes it when the run's does), when the page comes back, and after an answer;
  // never on a timer. An older server (no 'factory-run-view') or a page without the cards keeps the band alone.
  // The cards sit in the chat's band (opts.band): between the transcript and the wait line, as in the run view's
  // docked chat (3.4.4), never over the transcript.
  var factoryRunId = '', fcLoading = null, fcAgain = false, fcBand = null, fcRun = null, fcWaiting = [];
  function factoryHost() { return fcBand; }
  function factoryBand(el) {
    fcBand = el;
    paintFactoryCards(fcWaiting);
    return function () { if (fcBand === el) fcBand = null; };
  }
  function loadFactoryCards() {
    if (!factoryRunId || !window.CrundiFactoryCards) return;
    if (/[?&]in=graph(&|$)/.test(location.search)) return;   // inside the live graph: its own cards are right there
    if (caps && !can('factory-run-view')) { fcWaiting = []; paintFactoryCards(fcWaiting); return; }
    if (fcLoading) { fcAgain = true; return; }
    fcLoading = apiFetch('/api/factory-runs/get?id=' + encodeURIComponent(factoryRunId))
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        fcRun = d && d.run ? d.run : fcRun;
        // A request of the Director's own (own: true) is this chat's own permission prompt, already in the transcript: not a second card.
        fcWaiting = (d && d.run && d.run.view ? (d.run.view.waiting || []) : []).filter(function (w) { return !(w && w.own); });
        paintFactoryCards(fcWaiting);
      })
      .catch(function () { /* kept as drawn; the next change asks again */ })
      .then(function () { fcLoading = null; if (fcAgain) { fcAgain = false; loadFactoryCards(); } });
  }
  function paintFactoryCards(waiting) {
    var host = factoryHost();
    if (!host || !window.CrundiFactoryCards) return;
    var n = window.CrundiFactoryCards.render(host, waiting || [], { onAnswer: answerFactory, onOpen: function () { openMain('/#factory-run=' + encodeURIComponent(factoryRunId)); } });
    host.hidden = !n;
  }
  function runPost(body) {
    return apiFetch('/api/factory-runs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) {
        if (r.status === 400 || r.status === 404 || r.status === 501) return r.json().then(function (d) { return d && d.error && /Unknown factory run action/.test(d.error) ? { ok: false, error: 'This server does not support it' } : (d || { ok: false, error: 'This server does not support it' }); });
        return r.json();
      })
      .then(function (d) { loadFactoryCards(); return d || { ok: false }; }, function () { return { ok: false, error: 'Crundi could not be reached' }; });
  }
  // The same answers as the run view's bench (crundi-factory-bench.js answer()), in the same words: this page is
  // the Director's chat, so what the bench opens this chat for (the PIN's request, the result card) is shown here.
  var moveAsked = '';
  function answerFactory(item, ans) {
    var id = factoryRunId;
    ans = ans || {};
    if (item.kind === 'permission') {
      if (caps && !can('factory-person-permission')) return { ok: false, error: 'This server does not support answering it here: the Director answers it in its chat' };
      var pb = { action: 'permission', runId: id, id: item.id, allow: !!ans.allow, scope: ans.scope === 'run' ? 'run' : 'once' };
      if (ans.note) pb.note = ans.note;
      return runPost(pb);
    }
    if (item.kind === 'ask') {
      var ab = { action: 'ask', id: id, tokenId: item.tokenId };
      if (ans.skip) ab.skip = true;
      else if (ans.other) ab.other = ans.other;
      else { ab.replyId = ans.replyId; ab.note = ans.note || ''; }
      return runPost(ab);
    }
    var a = ans.action;
    if (a === 'carry-on') return runPost({ action: 'resume', id: id });
    if (a === 'recover') return runPost({ action: 'recover', id: id, note: '' });
    if (a === 'move') {
      var away = ((fcRun && fcRun.pcsAway) || []).filter(function (x) { return x && x.overdue !== false; })[0] || {};
      var who = (away.employees || []).join(', ') || 'Its people';
      // No browser dialog here (a web view in an app does not show one): the first press asks, the second moves.
      var mk = id + '|' + (away.workerId || '');
      if (moveAsked !== mk) { moveAsked = mk; return { ok: false, error: 'Move ' + who + ' from ' + (away.worker || 'the PC') + ' to this server? Their steps start again here from the run’s worktree; work on the PC since their last handoff does not come back. Press Move to this server again to move them.' }; }
      moveAsked = '';
      return runPost({ action: 'moveToServer', id: id, worker: away.workerId || '' });
    }
    // Unlock: the PIN is asked in this chat (its secret request); Open the result: its card in this chat.
    if (a === 'unlock') { loadAsks(); return { ok: true }; }
    if (a === 'open' && fcRun && fcRun.resultEntry && view && view.scrollToEntry && view.scrollToEntry(fcRun.resultEntry)) return { ok: true };
    openMain('/#factory-run=' + encodeURIComponent(id));
    return { ok: true };
  }
  // The waiting line pressed: bring its card into view. False when it is not on this page.
  function showFactoryCard(target) {
    var host = factoryHost();
    if (!host || host.hidden || !target) return false;
    host.scrollIntoView({ block: 'nearest' });
    return true;
  }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && factoryRunId) loadFactoryCards(); });

  // ─── What the server can do ───
  // Asked once: 'chat-aside' (Ask on the side). An older server, or one
  // that cannot be asked, has none, and the row is not shown.
  var caps = null;
  function loadCaps() {
    return apiFetch('/api/handshake').then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      caps = (d && d.server && d.server.capabilities) || [];
      paintRows();
    }).catch(function () { caps = []; });
  }
  function can(name) { return !!caps && caps.indexOf(name) >= 0; }

  // ─── The "…" list ───
  // One list (Q20), drawn twice by chat-page.js: #cp-sheet for a phone,
  // #cp-menu wider. Each row is shown only where it applies. Secrets is a
  // header button where there is room, so it is a row only where that
  // button is folded away (the phone).
  var hasPlan = false, parkOk = true;
  // The one phone breakpoint (docs/build/redesign-2.md 2.1), written once: the
  // stylesheet's rules are this query and its inverse, so no width (a zoomed
  // page at 640.5) falls between them.
  var PHONE_MQ = '(max-width: 640px)';
  var phoneMq = window.matchMedia ? window.matchMedia(PHONE_MQ) : null;
  function isWide() { return !!phoneMq && !phoneMq.matches; }
  // The widgets file's isMobile, the workbench's isPhone: sheets and the dock above the messages under 640, anchored
  // menus and the dock beside the messages (900 or wider) above it. The pointer decides only the key tools, there and here.
  function isPhone() { return phoneMq ? phoneMq.matches : (window.innerWidth || 0) <= 640; }
  function rows(act) { return Array.prototype.slice.call(document.querySelectorAll('#cp-menu [data-do="' + act + '"], #cp-sheet [data-do="' + act + '"]')); }
  function rowText(act, text) { rows(act).forEach(function (r) { var t = r.querySelector('.cp-row-t'); if (t && t.textContent !== text) t.textContent = text; }); }
  function rowValue(act, text) { rows(act).forEach(function (r) { var v = r.querySelector('.cp-row-v'); if (v && v.textContent !== text) v.textContent = text; }); }
  // A row's second line (a sheet row's or a menu item's description): hidden when empty, written only when changed.
  function rowDesc(act, text) { rows(act).forEach(function (r) { var d = r.querySelector('.cp-row-d'); if (!d) return; if (d.textContent !== text) d.textContent = text; if (d.hidden === !!text) d.hidden = !text; }); }
  // The session row's second line: the cost in mono, then "so far" (a figure in mono, words in Geist).
  function rowCost(act, cost) {
    rows(act).forEach(function (r) {
      var d = r.querySelector('.cp-row-d');
      if (!d || d.getAttribute('data-cost') === cost) return;
      d.setAttribute('data-cost', cost);
      while (d.firstChild) d.removeChild(d.firstChild);
      if (cost) { var m = document.createElement('span'); m.className = 'ds-mono'; m.textContent = cost; d.appendChild(m); d.appendChild(document.createTextNode(' so far')); }
      d.hidden = !cost;
    });
  }
  function showRow(act, on) { rows(act).forEach(function (r) { if (r.hidden === !!on) r.hidden = !on; }); var sep = document.querySelector('#cp-menu [data-sep="' + act + '"]'); if (sep) sep.hidden = !on; }
  function folded(el) { return !el || el.hidden || getComputedStyle(el).display === 'none'; }
  function sidShort() { return String(meta.sid || '').slice(0, 8); }
  function costText() { return meta.cost > 0 ? '$' + Number(meta.cost).toFixed(4) : ''; }
  // A row's live dot after its figure (Agents and Background commands while one runs).
  function rowDot(act, on) {
    rows(act).forEach(function (r) {
      var d = r.querySelector('.cp-row-dot');
      if (!d && !on) return;
      if (!d) { d = document.createElement('span'); d.className = 'ds-dot ds-dot--ok is-live cp-row-dot'; d.setAttribute('aria-hidden', 'true'); (r.querySelector('.ds-sheet__value') || r).appendChild(d); }
      if (d.hidden === !!on) d.hidden = !on;
    });
  }
  function paintRows() {
    // Parked: only what applies to a chat with nothing running (redesign-4.md 3.2): Text size, Open in Crundi, Put the
    // bubble away, and Close for good.
    if (pk) { allRows().forEach(function (a) { showRow(a, a === 'open' || a === 'close' ? !meta.factory : a === 'away' ? inBubble : a === 'textsize' ? folded($('cp-font')) : false); }); return; }
    var running = !meta.exited;
    var wide = isWide();
    // D10: the wider menu opens with "Session 1a2b3c4d · $0.4210"; the phone's sheet has "Copy session id".
    var cost = costText();
    showRow('sidinfo', wide && !!meta.sid);
    // The sheet's row: the id mono on the right, the cost as its second line (shared/agreed-chat-sheet-rows.md).
    if (meta.sid) { rowText('sidinfo', 'Session ' + sidShort() + (cost ? ' · ' + cost : '')); rowValue('sid', sidShort()); rowCost('sid', cost); }
    showRow('sid', !wide && !!meta.sid);
    // Context: the phone's home of the meter (the bar has no room for it there), and the wider menu's once the
    // composer's meter has folded (a page under 520, F75); a row of information (3.8).
    var c = (!wide || folded(document.querySelector('#cp-chat .ds-composer__bar > .ds-ctx'))) && view && view.context ? view.context() : null;
    var ctxOn = !!c && (c.tokens > 0 || c.window > 0);
    showRow('ctx', ctxOn);
    // The meter is its own child of the value: CrundiDS.ctx owns that element's class, so the value keeps cp-row-v and
    // is found again on every later paint (F36).
    if (ctxOn && window.CrundiDS && window.CrundiDS.ctx) rows('ctx').forEach(function (r) {
      var v = r.querySelector('.cp-row-v');
      if (!v) return;
      var m = v.firstElementChild;
      if (!m) { m = document.createElement('span'); v.appendChild(m); }
      window.CrundiDS.ctx(m, { tokens: c.tokens, window: c.window, compactAt: c.compactAt, long: true });
    });
    // Agents and Background commands: rows where their header buttons are folded (the phone), when there are any.
    AG.forEach(function (k) {
      var p = meta.agents ? meta.agents[k.part] : null, n = p ? p.n : 0;
      var on = n > 0 && folded($('cp-ag-' + k.kind)) && !wide;
      var act = k.kind === 'agent' ? 'agents' : 'tasks';
      showRow(act, on);
      if (on) { rowValue(act, String(n)); rowDot(act, !!p.running); }
    });
    var sched = !!(view && view.openScheduled);
    showRow('sched', sched);
    if (sched) { var sn = view.scheduledCount ? view.scheduledCount() : 0; rowValue('sched', sn ? String(sn) : ''); }
    // Enter sends: on the phone, or where the bar folded its keys hint (3.7.6).
    var keys = document.querySelector('#cp-chat .ds-keys-tg');
    var enterOn = !!(view && view.enterSends && view.setEnterSends) && running && (!wide || folded(keys));
    showRow('enter', enterOn);
    if (enterOn) { var es = view.enterSends() ? 'true' : 'false'; rows('enter').forEach(function (r) { if (r.getAttribute('aria-checked') !== es) r.setAttribute('aria-checked', es); }); }
    // Icon…: on a server without chat icons it stays, unavailable, and says why (F69), once its list is known.
    var iconOn = !!caps && !!(window.CrundiChatIcons && typeof window.CrundiChatIcons.open === 'function');
    showRow('icon', iconOn);
    if (iconOn) {
      var iconOff = !can('chat-icons');
      rows('icon').forEach(function (r) { if ((r.getAttribute('aria-disabled') === 'true') !== iconOff) { if (iconOff) r.setAttribute('aria-disabled', 'true'); else r.removeAttribute('aria-disabled'); } r.classList.toggle('is-unavailable', iconOff); });
      rowDesc('icon', iconOff ? 'This server does not support it' : '');
    }
    showRow('plan', hasPlan);
    showRow('rename', true);
    // "Let Claude name it": offered for a title that is held (the person typed
    // it, or it comes from a save that does not say who did). Not in a
    // collaborator's chat: Claude names no chat of theirs (the server refuses).
    showRow('autotitle', (meta.titleBy === 'person' || meta.titleBy === 'unknown') && !meta.collaborator);
    var csOk = !!(CS && CS.isSupported());
    showRow('secrets', csOk && folded($('cp-secrets')));
    // Text size is a header button where there is room, and a row where it is folded away.
    showRow('textsize', folded($('cp-font')));
    showRow('pull', !!(PP && meta.pc));
    showRow('aside', can('chat-aside') && running);
    showRow('stop', meta.state === 'working');
    showRow('open', true);
    showRow('away', inBubble);
    // Put away (park): end its Claude now and keep it to resume later. The
    // owner's alone (a collaborator's chats are never parked, the server
    // answers 403), and only for a chat with a Claude to end.
    showRow('park', !meta.collaborator && !meta.factoryManager && running && parkOk);
    // A factory's chat lives as long as its run: the server refuses to close it.
    showRow('close', !meta.factory);
  }
  var listOpen = null;   // the element of the list that is open
  function openList() {
    paintRows();
    disarm();
    if (!DS) return;
    if (isWide()) { listOpen = $('cp-menu'); DS.openMenu($('cp-more'), listOpen, { align: 'end' }); }
    else { listOpen = $('cp-sheet'); DS.openSheet(listOpen); }
    // Whose the title is may have changed elsewhere (renamed on another page): asked afresh as the list opens.
    loadMeta();
  }
  function closeList() {
    if (!DS || !listOpen) return;
    if (listOpen.id === 'cp-menu') DS.closeMenu(); else DS.closeSheet();
    listOpen = null;
  }
  $('cp-more').onclick = function (e) {
    e.stopPropagation();
    if (listOpen && !listOpen.hidden) { closeList(); return; }
    openList();
  };
  // Stop and Close ask for a second press (3 s), as the workbench's close does.
  // A sheet is touched ('Tap again'); the menu of a wider window is clicked.
  // While armed the row is drawn armed (is-armed in ds.css: --bad on --bad-dim).
  var armed = '', armTimer = 0;
  var ARMED_WORDS = { stop: 'again to stop Claude', close: 'again to close the chat' };
  var ROW_WORDS = { stop: 'Stop Claude', close: 'Close chat' };
  function armLook(act, on) {
    rows(act).forEach(function (r) {
      var t = r.querySelector('.cp-row-t');
      var inSheet = r.classList.contains('ds-sheet__row');
      var words = on ? (inSheet ? 'Tap ' : 'Click ') + ARMED_WORDS[act] : ROW_WORDS[act];
      if (t && t.textContent !== words) t.textContent = words;
      r.classList.toggle('is-armed', on);
    });
  }
  function disarm() {
    clearTimeout(armTimer);
    if (!armed) return;
    var was = armed; armed = '';
    armLook(was, false);
  }
  function arm(act) {
    disarm();
    armed = act;
    armLook(act, true);
    armTimer = setTimeout(disarm, 3000);
  }
  function onRow(e) {
    var row = e.target && e.target.closest ? e.target.closest('[data-do]') : null;
    if (!row) return;
    var act = row.getAttribute('data-do');
    // An unavailable row (Icon… on an older server) stays and says why; a press does nothing.
    if (row.getAttribute('aria-disabled') === 'true') { e.stopPropagation(); return; }
    if (ROW_WORDS[act] && armed !== act) {
      // The first tap: the list stays open (the menu would close on a chosen item).
      e.stopPropagation();
      arm(act);
      return;
    }
    // Context is information, and Enter sends a switch: the list stays open for both.
    if (act === 'ctx') { e.stopPropagation(); return; }
    if (act === 'enter') { e.stopPropagation(); if (view && view.setEnterSends) { view.setEnterSends(!view.enterSends()); paintRows(); } return; }
    disarm();
    var from = isWide() ? $('cp-more') : null;
    closeList();
    if (act === 'sidinfo' || act === 'sid') copyText(meta.sid, 'Session id copied');
    if ((act === 'agents' || act === 'tasks') && view && view.openAgents) view.openAgents(act === 'agents' ? 'agent' : 'task', null);
    if (act === 'sched' && view && view.openScheduled) setTimeout(function () { view.openScheduled(from); }, 0);
    if (act === 'icon' && window.CrundiChatIcons && window.CrundiChatIcons.open) setTimeout(function () { window.CrundiChatIcons.open(sid, from, meta.icon || null, { apiFetch: apiFetch, toast: toast }); }, 0);
    if (act === 'open') openMain('/chat/' + encodeURIComponent(sid));
    if (act === 'plan' && view && view.togglePlan) view.togglePlan();
    if (act === 'rename') renameHere();
    if (act === 'autotitle') letClaudeNameIt();
    if (act === 'secrets' && CS) CS.open(sid, { trigger: $('cp-secrets') });
    if (act === 'pull') openPull();
    if (act === 'aside') openAside();
    if (act === 'stop') stopClaude();
    if (act === 'textsize') openFontSheet();
    if (act === 'park') parkChat();
    // Puts the bubble away, whatever is shown in it (Back puts a shown file away first).
    if (act === 'away') bridge('close');
    if (act === 'close') closeChat();
  }
  $('cp-menu').addEventListener('click', onRow);
  $('cp-sheet').addEventListener('click', onRow);
  if (phoneMq && phoneMq.addEventListener) phoneMq.addEventListener('change', function () { closeList(); paintRows(); });

  // Copies, and says so; where the browser will not (no clipboard), the words to select by hand.
  function copyText(text, said) {
    if (!text) return;
    var done = function () { toast(said || 'Copied'); };
    var fallback = function () {
      var ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      var ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      ta.remove();
      if (ok) done(); else toast('Could not copy: ' + text, 'error');
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback);
    else fallback();
  }
  function letClaudeNameIt() {
    apiFetch('/api/ui-sessions/' + encodeURIComponent(sid) + '/auto-title', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d || d.ok === false) { toast((d && d.error) || 'Could not give the title back to Claude', 'error'); return; }
        toast(d.when === 'now' ? 'Claude named it: ' + (d.long || d.title) : 'Claude will name it when its next turn ends');
        loadMeta();
      })
      .catch(function () { toast('Could not give the title back to Claude', 'error'); });
  }
  function stopClaude() {
    apiFetch('/api/ui-sessions/' + encodeURIComponent(sid) + '/interrupt', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      .then(function (r) { return r.json(); })
      .then(function (d) { if (d && d.ok === false) toast(d.error || 'Could not stop Claude', 'error'); else toast('Stopped'); })
      .catch(function () { toast('Could not stop Claude', 'error'); });
  }
  // The chat has left this page (closed, or put away): in the app's bubble the
  // bubble goes too; in the main page's frame its Close does; else the page says so.
  function goneFromHere(title, text) {
    if (bridge('close') !== undefined) return;
    if (framed) { try { window.top.postMessage({ type: 'crundi-chat-close' }, location.origin); } catch (e) { /* fine */ } return; }
    note(title, text, 'Open Crundi', function () { openMain('/'); });
  }
  function parkChat() {
    ownPark = true;
    apiFetch('/api/panes/' + encodeURIComponent(sid) + '/park', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      .then(function (r) {
        // An older server without the route: say so, and stop offering it.
        if (r.status === 404 || r.status === 405) { parkOk = false; paintRows(); return { ok: false, error: 'This server does not support putting a chat away. Update the server to use it.' }; }
        return r.json();
      })
      .then(function (d) {
        if (!d || d.ok === false) { ownPark = false; toast((d && d.error) || 'Could not put it away', 'error'); return; }
        goneFromHere('Put away', 'This chat is put away. Resume it from Crundi.');
      })
      .catch(function () { ownPark = false; toast('Could not put it away', 'error'); });
  }
  function closeChat() {
    // A parked chat is closed for good (the workbench's "Close this pane for good"): its record goes.
    if (pk) {
      apiFetch('/api/panes/' + encodeURIComponent(sid) + '/discard', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
        .then(function (r) { return r.json(); })
        .then(function (d) { if (d && d.ok === false) { toast(d.error || 'Could not close the chat', 'error'); return; } goneFromHere('Chat closed', 'You closed this chat.'); })
        .catch(function () { toast('Could not close the chat', 'error'); });
      return;
    }
    apiFetch('/api/ui-sessions/' + encodeURIComponent(sid) + '/close', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      .then(function (r) { return r.json().then(function (d) { return { status: r.status, d: d }; }, function () { return { status: r.status, d: null }; }); })
      .then(function (x) {
        // Refused (a factory's chat while its run is going): say why, keep it.
        if (x.status === 409 || (x.d && x.d.ok === false)) { toast((x.d && x.d.error) || 'This chat cannot be closed right now.', 'error'); return; }
        goneFromHere('Chat closed', 'You closed this chat.');
      })
      .catch(function () { toast('Could not close the chat', 'error'); });
  }

  // ─── Text size (641 and wider: "Aa" in the header) ───
  // The same size store as the workbench (crundi_term_font, per chat; a
  // change also becomes the default for new chats), so a chat is the same
  // size here and there. Chat text scales by --cc-fs, as in the workbench.
  var FONT_BASE = 13;
  function fontStore() { try { return JSON.parse(localStorage.getItem('crundi_term_font') || '{}') || {}; } catch (e) { return {}; } }
  function fontNow() {
    var px = Number(fontStore()[sid]);
    if (!px) { try { px = Number((JSON.parse(localStorage.getItem('crundi_font_default') || '{}') || {}).chat); } catch (e) { px = 0; } }
    return px >= 9 && px <= 24 ? px : FONT_BASE;
  }
  function applyFont(px) {
    $('cp-chat').style.setProperty('--cc-fs', String(px / FONT_BASE));
    setText($('cp-font-now'), px + ' px');
    setText($('cp-font-sheet-t'), 'Text size · ' + px + ' px');
    rowValue('textsize', px + ' px');
    // A− and A+ say the size they give, as the workbench's menu does.
    Array.prototype.forEach.call(document.querySelectorAll('[data-font] .cp-font-v'), function (v) {
      var dir = Number(v.parentNode.getAttribute('data-font'));
      setText(v, Math.max(9, Math.min(24, px + dir)) + ' px');
    });
  }
  function setFont(dir) {
    var px = dir === 0 ? FONT_BASE : Math.max(9, Math.min(24, fontNow() + (dir < 0 ? -1 : 1)));
    try {
      var all = fontStore(); all[sid] = px; localStorage.setItem('crundi_term_font', JSON.stringify(all));
      var def = JSON.parse(localStorage.getItem('crundi_font_default') || '{}') || {}; def.chat = px; localStorage.setItem('crundi_font_default', JSON.stringify(def));
    } catch (e) { /* this page still shows it */ }
    applyFont(px);
  }
  applyFont(fontNow());
  $('cp-font').onclick = function (e) {
    e.stopPropagation();
    if (!DS) return;
    var m = $('cp-font-menu');
    if (!m.hidden) { DS.closeMenu(); return; }
    applyFont(fontNow());
    DS.openMenu($('cp-font'), m, { align: 'end' });
  };
  $('cp-font-menu').addEventListener('click', function (e) {
    var b = e.target && e.target.closest ? e.target.closest('[data-font]') : null;
    if (!b) return;
    var dir = Number(b.getAttribute('data-font'));
    setFont(dir);
    // A− and A+ leave the menu open to be pressed again; Reset closes it.
    if (dir !== 0) e.stopPropagation();
  });
  // On a phone, where "Aa" is folded away: the "…" list's Text size row
  // opens the same three as a sheet.
  function openFontSheet() { if (!DS) return; applyFont(fontNow()); DS.openSheet($('cp-font-sheet')); }
  $('cp-font-sheet').addEventListener('click', function (e) {
    var b = e.target && e.target.closest ? e.target.closest('[data-font]') : null;
    if (!b) return;
    var dir = Number(b.getAttribute('data-font'));
    setFont(dir);
    if (dir === 0 && DS) DS.closeSheet();
  });

  // ─── Ask on the side (capability 'chat-aside') ───
  // A question answered from the conversation so far, without adding to it,
  // even while Claude is working. The phone app's sheet, in the same words.
  var aside = { q: '', asking: false, answer: null, error: null, seq: 0 };
  function asideDraw(focus) {
    var host = $('cp-aside-body');
    host.textContent = '';
    var el = function (tag, cls, text, parent) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; (parent || host).appendChild(n); return n; };
    var button = function (label, cls, fn, parent) { var b = el('button', 'ds-btn' + (cls ? ' ' + cls : ''), label, parent); b.type = 'button'; b.onclick = fn; return b; };
    if (!aside.asking && aside.answer === null && aside.error === null) {
      el('div', 'cp-aside-why ds-t-desc', 'Ask about this chat without adding to it. It is answered from the conversation so far, even while Claude is working.');
      // The shared composer field (ds-composer): its focus ring and colours.
      var comp = el('div', 'ds-composer');
      var box = el('textarea', 'ds-composer__text', null, comp); box.value = aside.q; box.placeholder = 'Your question'; box.maxLength = 2000; box.setAttribute('aria-label', 'Your question');
      var row = el('div', 'cp-aside-row');
      button('Close', 'ds-btn--ghost', function () { DS.closeSheet(); }, row);
      var go = button('Ask', 'ds-btn--primary', function () { askAside(box.value); }, row);
      go.disabled = !box.value.trim();
      box.addEventListener('input', function () { aside.q = box.value; go.disabled = !box.value.trim(); });
      box.addEventListener('keydown', function (e) { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && box.value.trim()) { e.preventDefault(); askAside(box.value); } });
      if (focus) setTimeout(function () { try { box.focus(); } catch (e) { /* not yet */ } }, 30);
      return;
    }
    el('div', 'cp-aside-q ds-t-desc', aside.q);
    if (aside.error !== null) el('div', 'cp-aside-err ds-t-desc', aside.error);
    else if (aside.answer === null) {
      // The shared spinner while it is asked, as Android's sheet (F305); it turns only while this line shows.
      var w = el('div', 'cp-aside-wait ds-t-meta');
      el('span', 'ds-spin', null, w);
      el('span', null, 'Asking… this can take a few seconds', w);
    } else {
      // The answer as Markdown, drawn by the chat's own safe renderer (claude-chat.js escapes everything first),
      // as Claude's words in the chat and Android's sheet (F305); plain text where the renderer is missing.
      var mdf = window.CrundiChat && typeof window.CrundiChat.md === 'function' ? window.CrundiChat.md : null;
      var a = el('div', 'cp-aside-a' + (mdf ? ' ds-md' : ''), mdf ? null : aside.answer);
      if (mdf) {
        a.innerHTML = mdf(aside.answer);
        // A file path is a button in the chat (it opens the file there); here it is only words, shown as code.
        a.querySelectorAll('.cc-path').forEach(function (n) { n.classList.remove('cc-path'); n.removeAttribute('title'); n.removeAttribute('data-path'); n.classList.add('ds-md__path'); });
      }
    }
    var foot = el('div', 'cp-aside-row');
    el('span', 'cp-aside-note ds-t-meta', 'Not added to the conversation', foot);
    if (aside.answer !== null || aside.error !== null) button('Ask another', 'ds-btn--ghost', function () { var keep = aside.error !== null ? aside.q : ''; aside = { q: keep, asking: false, answer: null, error: null, seq: aside.seq }; asideDraw(true); }, foot);
    button('Close', '', function () { DS.closeSheet(); }, foot);
  }
  function openAside() {
    if (!DS) return;
    if (!aside.asking) aside = { q: aside.answer === null && aside.error === null ? aside.q : '', asking: false, answer: null, error: null, seq: aside.seq };
    asideDraw(true);
    DS.openSheet($('cp-aside'));
  }
  function askAside(q) {
    q = String(q || '').trim();
    if (!q) return;
    var mine = ++aside.seq;
    aside = { q: q, asking: true, answer: null, error: null, seq: mine };
    asideDraw(false);
    apiFetch('/api/ui-sessions/' + encodeURIComponent(sid) + '/aside', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question: q }) })
      .then(function (r) { if (r.status === 404 || r.status === 405) return { ok: false, error: 'This server does not support side questions. Update the server to use it.' }; return r.json(); })
      .then(function (d) {
        if (aside.seq !== mine) return;
        aside.asking = false;
        if (d && d.ok && typeof d.answer === 'string') aside.answer = d.answer; else aside.error = (d && d.error) || 'No answer';
        asideDraw(false);
      })
      .catch(function () { if (aside.seq !== mine) return; aside.asking = false; aside.error = 'Could not ask: check the connection and try again.'; asideDraw(false); });
  }

  // ─── Bring changes back from the PC this chat runs on ───
  // The same dialog as the workbench's (crundi-pc-pull.js): what would come,
  // what stays there, the transfer with Cancel, and where it went. "Open the
  // folder" goes to the main page, which shows it in Files. A row in the "…"
  // list.
  var PP = window.CrundiPcPull || null;
  if (PP) {
    PP.configure({
      apiFetch: apiFetch, toast: toast,
      openPlace: function (dest) { openMain('/#pc-open=' + encodeURIComponent(dest.project || meta.project || '') + '&path=' + encodeURIComponent(dest.path || '')); },
    });
  }
  function openPull() { if (PP && meta.pc) PP.open(sid, { pcName: meta.pc.name || '' }); }
  function paintPc() {
    var on = !!(PP && meta.pc);
    var busy = on && !!meta.pc.pulling;
    // While a pull is under way the row says so, and opens the dialog to see how far it is.
    rowText('pull', busy ? 'Bringing changes back from ' + (meta.pc.name || 'the PC') + ': see how far it is' : on ? 'Bring changes back from ' + (meta.pc.name || 'the PC') : 'Bring changes back');
  }
  // ─── Secrets pre-authorised for this chat ───
  // The header's Secrets button (where there is room) and the list's row
  // (where there is not) open the shared dialog. Shown only when the server
  // offers it.
  function paintLock() {
    if (!CS) return;
    var ok = CS.isSupported();
    var n = ok ? CS.grants(sid).length : 0;
    var lock = $('cp-secrets');
    lock.hidden = !ok;
    lock.classList.toggle('is-on', n > 0);
    setText(lock.querySelector('.ds-ib__n'), n ? String(n) : '');
    var label = n ? n + ' secret' + (n === 1 ? '' : 's') + ' pre-authorised for this chat' : 'Pre-authorise secrets for this chat';
    lock.title = label; lock.setAttribute('aria-label', 'Secrets for this chat: ' + label);
    rowValue('secrets', n ? String(n) : '');
    paintRows();
  }
  $('cp-secrets').onclick = function (e) { e.stopPropagation(); if (CS) CS.open(sid, { trigger: $('cp-secrets') }); };
  function startSecrets() {
    if (!CS || secretsStarted) return;
    secretsStarted = true;
    CS.configure({ apiFetch: apiFetch, toast: toast });
    CS.onChange(function (which) { if (!which || which === sid) paintLock(); });
    CS.supported().then(function (yes) { if (yes) CS.load(sid); paintLock(); drawAsksAgain(); });
  }
  function drawAsksAgain() { askShown = ''; drawAsks(); }
  // ─── A parked chat (redesign-4.md 3.2, D8; capability 'parked-gauge') ───
  // The chat is not running here: put away, closed while idle, or by a restart. The page shows the parked card in the
  // composer's place over the transcript at 45% (GET /api/panes/<id>, the transcript from /api/panes/<id>/preview drawn
  // by the chat body), drawn by the shared CrundiDS.parkedModel / parkedCard / peekStrip, as the workbench and Android
  // draw it. Resume, Compact and resume and New session post /api/panes/<id>/resume; the same id comes back live in
  // place, another id is the page of that chat. Peek shows the transcript whole with the chat body's own composer
  // under the peek strip: anything that would change the chat resumes it first, then goes. Nothing ticks: the card's
  // "when" words are worked out when it is drawn (on each event), never on a timer.
  var pk = null;            // { row, busy, error, peek, view } while the card shows
  var ownPark = false;      // this page's own Put away: today's behaviour (the bubble goes, or the note)
  var secretsStarted = false;
  var ROWS_ALL = null;
  function allRows() {
    if (!ROWS_ALL) {
      ROWS_ALL = [];
      Array.prototype.forEach.call(document.querySelectorAll('#cp-sheet [data-do], #cp-menu [data-do]'), function (r) {
        var a = r.getAttribute('data-do');
        if (ROWS_ALL.indexOf(a) < 0) ROWS_ALL.push(a);
      });
    }
    return ROWS_ALL;
  }
  function loadParked() {
    // Only a pane's id can be parked; an older server has no such route (404 or 405): today's note then.
    if (!/^[0-9a-f]{16}$/.test(sid)) return Promise.resolve(null);
    return apiFetch('/api/panes/' + encodeURIComponent(sid)).then(function (r) { return r.status === 200 ? r.json() : null; })
      .then(function (d) { return d && d.ok && d.pane && d.pane.paneKind === 'ui' ? d.pane : null; })
      .catch(function () { return null; });
  }
  function parkedMeta(pane) {
    if (!pk) pk = { row: pane, busy: '', error: '', peek: false, view: null };
    else pk.row = pane;
    meta.title = pane.longTitle || pane.title || meta.title || 'Chat';
    meta.titleBy = pane.titleBy || '';
    meta.project = pane.project || meta.project || '';
    if (pane.projectName) meta.projectName = pane.projectName;
    meta.icon = pane.icon && pane.icon.name ? pane.icon : meta.icon;
    meta.state = ''; meta.exited = false; meta.since = 0; meta.waiting = null; meta.agents = null;
    paintHead();
    paintAgents();
  }
  var PK_ECHO = { resume: 'Resuming…', compact: 'Compacting…', 'new': 'Starting…' };
  function pkModel() {
    var m = DS && DS.parkedModel ? DS.parkedModel(pk.row, Date.now()) : null;
    if (!m) return null;
    m.busy = pk.busy || '';
    m.error = pk.error || '';
    return m;
  }
  // The header's state words: why it closed (O5), or while it comes back the pressed button's echo.
  function pkWord() {
    if (pk.busy) return PK_ECHO[pk.busy] || '';
    var m = pkModel();
    return m ? m.why : 'Parked';
  }
  function pkDraw() {
    if (!pk || !DS || !DS.parkedCard) return;
    var m = pkModel();
    if (!m) return;
    DS.parkedCard($('cp-pk'), m, { act: pkAct, peek: function () { pkPeek(true); }, dismiss: function () { pk.error = ''; } });
    var strip = pkStrip();
    if (strip && DS.peekStrip) DS.peekStrip(strip, m, { hide: function () { pkPeek(false); } });
  }
  // The strip goes above the chat body's composer, in its column.
  function pkStrip() {
    var el = $('cp-pk-strip');
    var comp = document.querySelector('#cp-chat .cc-composer');
    if (!el && comp && comp.parentNode) {
      el = document.createElement('div');
      el.id = 'cp-pk-strip';
      comp.parentNode.insertBefore(el, comp);
    }
    if (el) el.hidden = !(pk && pk.peek);
    return el;
  }
  function showParked() {
    if (!pk || stopped) return;
    var host = $('cp-body');
    host.classList.add('ds-pk-host');
    $('cp-chat').classList.add('ds-pk-log');
    $('cp-pk').hidden = false;
    pkDraw();
    // Parked, its dock goes (liveChats is empty now); live again, mountLive docks it once more.
    dock();
    if (pk.view) return;
    var mine = pk;
    apiFetch('/api/panes/' + encodeURIComponent(sid) + '/preview').then(function (r) { return r.json(); }).then(function (d) {
      if (pk !== mine || !d || !d.ok || mine.view) return;
      // The chat body fed the stored transcript and never connected (the workbench's parked mount). Its draft is kept
      // by this same id, so what was typed shows when peeking.
      // The same options as the live chat's: while parked its calls go through peekFetch and nothing reaches the
      // socket; once the chat runs again this same view is the live one (goLive), so the transcript stays (F59).
      mine.view = window.CrundiChat.mount($('cp-chat'), chatOpts());
      mine.messages = d.messages || [];
      mine.view.applyHistory(pkSnap('parked'));
      pkDraw();
    }).catch(function () { /* the card stands without the transcript behind it */ });
  }
  // Peeking: the transcript whole and the composer, which needs a running snapshot to take typing; Hide puts the card back.
  function pkPeek(on) {
    if (!pk || !pk.view) { if (pk) { pk.peek = false; } return; }
    if (pk.peek === on) return;
    pk.peek = on;
    $('cp-body').classList.toggle('is-peek', on);
    pk.view.applyHistory(pkSnap(on ? 'running' : 'parked'));
    if (on && pk.view.toPlace) pk.view.toPlace();
    pkDraw();
    // O7: Peek and Hide move focus to the composer and back to Peek; after a pointer, with no ring.
    var quiet = Date.now() - pointerAt < 800;
    var to = on ? document.querySelector('#cp-chat .cc-composer textarea') : $('cp-pk').querySelector('[data-pk="peek"]');
    if (to) { try { to.focus({ preventScroll: true, focusVisible: !quiet }); } catch (e) { /* not focusable */ } }
  }
  var pointerAt = 0;
  document.addEventListener('pointerdown', function () { pointerAt = Date.now(); }, true);
  // What the chat body is fed while parked: the stored transcript, and the model the card knows (F33), so the peek
  // composer's model pill names it.
  function pkSnap(status) {
    var g = (pk && pk.row && pk.row.gauge) || {};
    return { status: status, state: 'idle', messages: (pk && pk.messages) || [], model: g.model || '' };
  }
  // While peeking, anything that would change the chat resumes it first, then goes. Reads of the server's own
  // lists (the handshake's capabilities, the models, the defaults) go to the server, as live: the chat body keeps
  // them for its whole life, and this view becomes the live chat (goLive). Reads about this chat come back empty:
  // nothing runs to answer them.
  function peekFetch(path, init) {
    var changes = init && init.method && String(init.method).toUpperCase() !== 'GET';
    if (!changes) return String(path).indexOf('/' + sid) >= 0 ? Promise.resolve(new Response('{}')) : apiFetch(path, init);
    if (!pk || !pk.peek) return Promise.resolve(new Response('{}'));
    return pkResume('resume').then(function (d) {
      if (!d || !d.ok) throw new Error((d && d.error) || 'Could not resume');
      var next = d.id && d.id !== sid ? String(path).split('/' + sid + '/').join('/' + d.id + '/') : path;
      return apiFetch(next, init).then(function (res) { goLive(d.id || sid); return res; }, function (e) { goLive(d.id || sid); throw e; });
    });
  }
  function pkResume(mode) {
    pk.busy = mode; pk.error = '';
    paintHead(); pkDraw();
    return apiFetch('/api/panes/' + encodeURIComponent(sid) + '/resume', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: mode }) })
      .then(function (r) {
        if (r.status === 404 || r.status === 405) return { ok: false, error: 'This server does not support it' };
        return r.json().catch(function () { return { ok: false, error: 'The server answered with something unreadable' }; });
      }, function () { return { ok: false, error: 'Could not resume: the server cannot be reached. Check the connection and try again' }; })
      .then(function (d) {
        if (!d || !d.ok) { if (pk) { pk.busy = ''; pk.error = (d && d.error) || 'Could not resume'; paintHead(); pkDraw(); } }
        return d;
      });
  }
  function pkAct(mode) {
    if (!pk || pk.busy) return;
    pkResume(mode).then(function (d) { if (d && d.ok) goLive(d.id || sid); });
  }
  // Back to the live chat: the same id in place, another id (the old one was taken) the page of that chat.
  function goLive(id) {
    if (id && id !== sid) { location.replace('/chat/' + encodeURIComponent(id) + location.search); return; }
    if (!pk) return;
    var old = pk;
    pk = null;
    // The transcript stays where it is: the peek view becomes the live chat, and the socket's history replaces it.
    var keep = old.view || null;
    var host = $('cp-body');
    host.classList.remove('ds-pk-host', 'is-peek');
    $('cp-chat').classList.remove('ds-pk-log');
    if (!keep) $('cp-chat').textContent = '';
    var strip = $('cp-pk-strip');
    if (strip) strip.remove();
    var card = $('cp-pk');
    card.hidden = true;
    card.textContent = '';
    card.className = '';
    card.__dsPk = null;
    meta.exited = false;
    loadMeta().then(function (found) {
      if (found === true && !stopped) { mountLive(keep); return; }
      try { if (keep) keep.destroy(); } catch (e) { /* gone */ }
    });
  }
  // A chat that ends while shown here: put away from another device, or parked for idleness, it shows the card in
  // place. This page's own Put away keeps today's behaviour (parkChat).
  var exitLoading = false;
  function afterExit() {
    if (ownPark || pk || exitLoading) return;
    exitLoading = true;
    loadParked().then(function (pane) {
      exitLoading = false;
      if (!pane || ownPark || pk || stopped) return;
      try { if (view) view.destroy(); } catch (e) { /* gone */ }
      view = null;
      if (ws) { ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null; try { ws.close(); } catch (e) { /* closed */ } ws = null; }
      clearTimeout(retryTimer);
      $('cp-chat').textContent = '';
      connLine('');
      parkedMeta(pane);
      showParked();
    });
  }
  // The state stream while parked: the row as the server has it now (a Settings change moves the gauge's tick), or
  // the chat running again (resumed from another page or device).
  function parkedFromState(data) {
    var d; try { d = JSON.parse(data); } catch (x) { return; }
    var list = (d && d.terminals) || [], t = null;
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === sid) { t = list[i]; break; }
    if (!pk || pk.busy) return;
    // Closed for good elsewhere (its record went): the page says so, as for a chat that is no longer open.
    if (!t) { closedForGood(); return; }
    if (t.kind !== 'parked') { goLive(sid); return; }
    var was = JSON.stringify(pk.row), now = JSON.stringify(Object.assign({}, t, { icon: t.icon || pk.row.icon }));
    if (was === now) return;
    pk.row = JSON.parse(now);
    parkedMeta(pk.row);
    pkDraw();
  }

  function closedForGood() {
    var old = pk;
    pk = null;
    try { if (old && old.view) old.view.destroy(); } catch (e) { /* gone */ }
    // The header no longer says parked: the chat has ended.
    meta.exited = true; meta.state = '';
    paintHead();
    note('Chat closed', 'This chat is no longer open on the server.', 'Open Crundi', function () { openMain('/'); });
  }

  // ─── Start ───
  function start() {
    if (!sid || !/^[A-Za-z0-9_-]{1,80}$/.test(sid)) { note('Not a chat', 'This address does not name a chat.', 'Open Crundi', function () { openMain('/'); }); return; }
    if (!window.CrundiChat) { note('Could not load', 'The chat could not be loaded. Check the connection and try again.', 'Try again', function () { location.reload(); }); return; }
    readSession();
    if (FRAME_LOGIN) token = FRAME_LOGIN.token();
    if (!APP_LOGIN && !token && !refreshToken) { note('Signed out', 'Sign in to Crundi to see this chat.', 'Sign in', function () { openMain('/'); }); return; }
    var ready = APP_LOGIN
      ? askAppLogin('get').then(function (m) { return takeAppLogin(m) || refreshSession(); })
      : (token ? Promise.resolve(true) : refreshSession());
    ready.then(function () { return loadMeta(); }).then(function (found) {
      if (!found || stopped) return;
      if (found === 'parked') { listen(); loadCaps(); showParked(); return; }
      mountLive();
    });
  }
  // The chat body's options, live or parked: while the card shows (pk) its requests go through peekFetch, nothing
  // goes to the socket, and what it reports does not move the header.
  function chatPlaceOpt() {
    var store = null;
    try { store = window.sessionStorage; } catch (e) { return null; }
    var keep = window.CrundiChat.place(sid, store);
    var shut = function () { return !!(pk && !pk.peek); };
    return { get: function () { return shut() ? null : keep.get(); }, set: function (at) { if (!shut()) keep.set(at); } };
  }
  function chatOpts() {
    var live = function (fn) { return function () { if (!pk) return fn.apply(null, arguments); }; };
    return {
      sessionId: sid,
      project: meta.project,
      // The chat is the page here: the full-screen log (--bg0, a centred column).
      full: true,
      // Where the reader stopped, for a reload of this page (this tab's own storage, so a chat opened anew, from its
      // bubble or a notification, still opens at its newest message). A parked chat behind its card neither reads
      // nor writes it; Peek does.
      place: chatPlaceOpt(),
      apiFetch: function (path, init) { return pk ? peekFetch(path, init) : apiFetch(path, init); },
      apiUpload: function () { return apiUpload.apply(null, arguments); },
      // For the voice input's own socket (/api/voice/listen); in Peek what is said goes out as a message, which resumes the chat first.
      token: function () { return token; },
      toast: toast,
      wsSend: function (obj) { if (!pk) wsSend(obj); },
      toolExtra: toolExtra,
      openPath: openPath,
      // Phase 3 (1.4): what the header shows, each when it changes (never on a timer).
      onAgents: live(function (sum) { meta.agents = sum || null; paintAgents(); }),
      onState: live(function (x) {
        if (!x || typeof x.state !== 'string') return;
        meta.since = x.state === 'working' ? Number(x.since) || meta.since || 0 : 0;
        if (x.state !== meta.state && !meta.exited) { meta.state = x.state; paintHead(); } else paintClock();
      }),
      // What the chat waits on (from the server, never guessed): the header's state follows it, drawn when it changes.
      onWaiting: live(function (w) {
        var was = meta.waiting ? JSON.stringify(meta.waiting) : ''; meta.waiting = w || null;
        if (was !== (meta.waiting ? JSON.stringify(meta.waiting) : '')) { paintHead(); if (factoryRunId) loadFactoryCards(); }
      }),
      onWaitingOpen: live(waitOpen),
      // The factory's cards, between the transcript and the wait line (3.9): drawn only for a Director's chat.
      band: factoryBand,
      openAside: live(function () { openAside(); }),
      onChatMeta: live(function (patch) {
        if (!patch) return;
        if (typeof patch.title === 'string' && patch.title) { meta.title = patch.title; paintHead(); }
        // Whether there is a plan to show. The workbench has a pill for it
        // in the chat's header; here it is a row in the "…" list.
        if ('plan' in patch) { hasPlan = !!patch.plan; meta.planStatus = patch.plan ? (patch.plan.status || '') : ''; paintRows(); paintPlan(); }
        if (patch.permissionMode) { meta.permissionMode = patch.permissionMode; paintPlan(); }
      }),
    };
  }
  // existing: the peek view, kept as the live chat when it comes back in place (goLive).
  function mountLive(existing) {
    {
      if (window.CrundiWidgets) {
        window.CrundiWidgets.configure({
          apiFetch: apiFetch, toast: toast, isMobile: isPhone,
          mediaUrl: mediaUrl, refreshAuth: refreshSession, download: download,
          // The sign-in an upload's own request carries (it reports its progress, which a fetch cannot).
          authHeaders: function () { var hd = {}; if (token) hd.Authorization = 'Bearer ' + token; if (VERSION) hd['X-Crundi-Web'] = VERSION; return hd; },
          // The chat on screen, while it is live: a parked chat docks nothing (its widget is in the Widgets tab only),
          // as on the workbench, where a parked pane is not one of liveChats.
          liveChats: function () { return pk ? [] : [sid]; },
          onChange: function () { dock(); }, onChrome: function () { dock(); },
          // This page has no Widgets tab and no workbench to put a pane in: Open in the Widgets tab and Open as a
          // pane open the workbench page at the widget (redesign-6.md O8).
          openTab: openWidget, openPane: openWidget,
        });
        try { Promise.resolve(window.CrundiWidgets.setProject(meta.project || '')).then(dock); } catch (e) { /* widgets then simply do not draw */ }
      }
      view = existing || window.CrundiChat.mount($('cp-chat'), chatOpts());
      connect();
      listen();
      startSecrets();
      loadCaps();
    }
  }
  start();
})();
