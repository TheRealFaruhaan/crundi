/**
 * crundi-settings-cru.js — Settings' pages for Cru, and the PIN: Voice assistant, Kid mode, PIN and PC lock
 * (docs/design-system.md, Patterns, Settings; docs/build/redesign-7c.md 2.2 and 2.3). Adds them to crundi-settings.js.
 *
 * What it needs of the page beside it, in ctx.voice: shortcutLabel(), recordShortcut(done), resetShortcut(), and `wake` (the
 * PC app's "Hey Cru", or nothing). Both microphones here (enrolling the owner's voice, training Hey Cru) are let go of the
 * moment their page is left.
 */
(function () {
  'use strict';
  var S = window.CrundiSettings;
  if (!S) return;
  var K = S.kit, h = K.h, row = K.row, card = K.card, part = K.part, words = K.words, btn = K.btn, tool = K.tool, toggle = K.toggle, pick = K.pick, swap = K.swap, clear = K.clear, why = K.why;
  function DS() { return window.CrundiDS; }
  function stack() { var s = h('div', 'st-stack'); s.hidden = true; return s; }
  /** The page's own save: what the server refuses is a throw with its reason. */
  function saver(p) { return async function (body) { return p.api.ok(await p.api.post('/api/voice/settings', body)); }; }
  function withNow(list, now) { var l = list.slice(); if (now !== undefined && now !== null && l.map(String).indexOf(String(now)) < 0) l.push(Number(now)); return l.sort(function (a, b) { return a - b; }); }
  function money(n) { return '$' + (Number(n) || 0).toFixed(2); }

  // ─── The microphone, one recorder for both trainings ───

  /** open(rate, need) -> { rate, on(fn), close() }; fn gets each piece of sound. need: that rate or nothing. */
  async function mic(rate, need, size) {
    var stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false }), ctx = null;
    try {
      try { ctx = new AudioContext({ sampleRate: rate }); } catch (e) { if (need) throw e; ctx = new AudioContext(); }
      if (need && ctx.sampleRate !== rate) throw new Error('This device cannot record at 16 kHz');
      var src = ctx.createMediaStreamSource(stream), proc = ctx.createScriptProcessor(size, 1, 1), mute = ctx.createGain(), fn = null;
      mute.gain.value = 0;
      src.connect(proc); proc.connect(mute); mute.connect(ctx.destination);
      proc.onaudioprocess = function (e) { if (fn) fn(new Float32Array(e.inputBuffer.getChannelData(0))); };
      if (ctx.state === 'suspended') await ctx.resume();
      return {
        rate: ctx.sampleRate,
        on: function (f) { fn = f; },
        close: function () {
          fn = null;
          try { proc.onaudioprocess = null; } catch (e) { /* gone */ }
          try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { /* gone */ }
          try { ctx.close(); } catch (e) { /* gone */ }
        },
      };
    } catch (err) {
      stream.getTracks().forEach(function (t) { t.stop(); });
      if (ctx) { try { ctx.close(); } catch (e) { /* gone */ } }
      throw err;
    }
  }
  function loud(c) { var sum = 0; for (var k = 0; k < c.length; k++) sum += c[k] * c[k]; return Math.sqrt(sum / (c.length || 1)); }
  function level() { var m = h('span', 'ds-mline st-level'), f = h('span', 'ds-mline__fill'); m.appendChild(f); m.put = function (rms) { f.style.width = Math.min(100, Math.round(Math.sqrt(rms) * 250)) + '%'; }; return m; }
  /** 16-bit mono WAV. */
  function wav(chunks, n, rate) {
    var buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf), o = 44;
    function tag(at, t) { for (var i = 0; i < 4; i++) v.setUint8(at + i, t.charCodeAt(i)); }
    tag(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); tag(8, 'WAVE'); tag(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
    v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); tag(36, 'data'); v.setUint32(40, n * 2, true);
    chunks.forEach(function (c) { for (var i = 0; i < c.length; i++) { var x = Math.max(-1, Math.min(1, c[i])); v.setInt16(o, x < 0 ? x * 32768 : x * 32767, true); o += 2; } });
    return new Blob([buf], { type: 'audio/wav' });
  }

  // ═══ Cru › Voice assistant ═══

  var EFFORT = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' };
  function secs(n) { return n < 60 ? n + ' seconds' : n % 60 ? Math.floor(n / 60) + ' min ' + (n % 60) + ' s' : n / 60 + (n === 60 ? ' minute' : ' minutes'); }
  function speed(r) { return Math.abs(r - 1) < 0.001 ? 'Normal' : (Math.round(r * 100) / 100) + 'x'; }

  S.add({
    id: 'voice', group: 'Cru', title: 'Voice assistant', icon: 'mic',
    when: function () { return !!window.CrundiVoice; },
    render: function (p) {
      p.load(function () { return p.api.get('/api/voice/settings', 'the voice assistant').then(p.api.ok); }, function (s) { voice(p, s); }, 'the voice assistant');
    },
  });

  function voice(p, s) {
    var A = p.api, save = saver(p), models = s.models || [], col = p.col, player = null;
    p.leave(function () { if (player) player.pause(); });

    // Brain
    var brain = card(), effortRow = null;
    if (s.brain) brain.appendChild(row({ label: 'Brain', desc: 'Each keeps a conversation of its own.', control: pick([['api', 'Claude API'], ['claude-code', 'Claude Code']], s.brain, function (v) { return save({ brain: v }).then(compared); }) }));
    var model = pick(models.map(function (m) { return [m.id, m.label]; }), s.model, async function (v) { await save({ model: v }); s.model = v; efforts(); });
    brain.appendChild(row({ label: 'Model', desc: 'From the next conversation.', control: model }));
    if (Array.isArray(s.efforts) && s.effort) {
      var effort = pick([], '', function (v) { return save({ effort: v }).then(function () { s.effort = v; }); });
      effortRow = row({ label: 'Effort', desc: 'Lower is quicker and costs less. From the next answer.', control: effort });
      brain.appendChild(effortRow);
      var efforts = function () {
        var m = models.filter(function (x) { return x.id === s.model; })[0] || {};
        effort.setOptions((Array.isArray(m.efforts) && m.efforts.length ? m.efforts : s.efforts).map(function (e) { return [e, EFFORT[e] || e]; }), s.effort);
        effort.put(effort.value);
      };
      efforts();
    } else efforts = function () { /* an older server */ };
    if (s.brain) brain.appendChild(row({ label: 'Stop Claude Code after', desc: 'Your next message starts it again, in the same conversation.', control: pick(withNow([5, 10, 15, 30, 60, 120], s.cliIdleMinutes).map(function (n) { return [String(n), n + ' minutes idle']; }), s.cliIdleMinutes, function (v) { return save({ cliIdleMinutes: Number(v) }); }) }));
    var stats = stack();
    col.appendChild(part('Brain', [brain, stats]));
    async function compared() {
      if (!s.brain) return;
      var r = null;
      try { r = await A.get('/api/voice/brain-stats'); } catch (e) { r = null; }
      if (p.gone || !r || !r.ok || !r.stats || !r.stats.length) return;
      swap(stats, JSON.stringify(r.stats), function () {
        var c = card(), sec = function (ms) { return (ms / 1000).toFixed(1) + ' s'; };
        r.stats.forEach(function (g) {
          var name = ((models.filter(function (m) { return m.id === g.model; })[0] || {}).label || String(g.model || '')).replace(/^Claude /, '');
          c.appendChild(row({ label: (g.brain === 'claude-code' ? 'Claude Code' : 'Claude API') + ', ' + name, desc: g.turns + (g.turns === 1 ? ' turn' : ' turns') + (g.failed ? ', ' + g.failed + ' failed' : '') + ', up to ' + sec(g.p90Ms) + ', ' + Math.round(g.cacheReadShare * 100) + '% cached', value: sec(g.medianMs) + ', $' + g.costPerTurnUsd.toFixed(4) }));
        });
        return [c, words('The median turn and what one costs. Claude Code’s are list prices, to compare: your subscription pays them.')];
      });
    }
    compared();

    // Voice
    var v = card(), voices = null, named = function (id) { return ((voices || []).filter(function (x) { return x.model === id; })[0] || {}).name || id; };
    var vr = row({ label: 'Voice', value: s.ttsVoice ? s.ttsVoice : 'The device’s own', onClick: chooser });
    v.appendChild(vr);
    if (s.ttsVoice && s.deepgramKeySet) list().then(function () { if (!p.gone) vr.setValue(named(s.ttsVoice)); });
    v.appendChild(row({ label: 'Talking speed', control: pick(withNow([0.85, 1, 1.15, 1.3, 1.5], s.speechRate || 1).map(function (r) { return [String(r), speed(r)]; }), s.speechRate || 1, function (x) { return save({ speechRate: Number(x) }); }) }));
    if (s.volume !== undefined) v.appendChild(row({ label: 'Volume', desc: 'On every device. Or say louder or quieter.', control: pick(withNow([25, 40, 55, 70, 85, 100], s.volume).map(function (x) { return [String(x), x + '%']; }), s.volume, function (x) { return save({ volume: Number(x) }); }) }));
    v.appendChild(row({ label: 'Pause before sending', desc: 'How long you may stop to think.', control: pick(withNow([1500, 2000, 2500, 3000, 4000], s.pauseMs || 2000).map(function (x) { return [String(x), x / 1000 + ' seconds']; }), s.pauseMs || 2000, function (x) { return save({ pauseMs: Number(x) }); }) }));
    if (s.screenCloseSeconds) v.appendChild(row({ label: 'Close the voice screen after', desc: 'Hey Cru opens it again.', control: pick(withNow([30, 45, 60, 120, 300], s.screenCloseSeconds).map(function (x) { return [String(x), secs(x) + ' of silence']; }), s.screenCloseSeconds, function (x) { return save({ screenCloseSeconds: Number(x) }); }) }));
    col.appendChild(part('Voice', v));
    async function list() { if (!voices) { try { var r = await A.get('/api/voice/voices'); voices = r && r.ok ? r.voices || [] : []; } catch (e) { voices = []; } } return voices; }
    // Every voice, with Hear and Use: a step further in, so the page itself stays short.
    function chooser() {
      var y = p.page.scrollTop, whole = Array.prototype.slice.call(col.children), now = s.ttsVoice || '', only = { british: true, male: false };
      var box = h('div', 'st-stack'), kept = whole.map(function (n) { return n.hidden; });
      whole.forEach(function (n) { n.hidden = true; });
      col.appendChild(box);
      p.top();
      p.title('Voice', function () { p.title('', null); if (player) player.pause(); if (box.parentNode) col.removeChild(box); whole.forEach(function (n, i) { n.hidden = kept[i]; }); p.page.scrollTop = y; });
      function mark(label, key) { var l = h('label', 'ds-check'), i = h('input', 'ds-check__input'), b = h('span', 'ds-check__box'); i.type = 'checkbox'; i.checked = only[key]; b.appendChild(K.icon('check')); l.appendChild(i); l.appendChild(b); l.appendChild(h('span', 'ds-check__t', label)); i.addEventListener('change', function () { only[key] = i.checked; draw(); }); return l; }
      var filters = h('div', 'st-acts'); filters.appendChild(mark('British', 'british')); filters.appendChild(mark('Male', 'male'));
      var hold = h('div');
      async function use(id) { var d = await save({ ttsVoice: id }); now = s.ttsVoice = d.ttsVoice || ''; vr.setValue(now ? named(now) : 'The device’s own'); draw(); }
      async function hear(id) {
        try {
          var r = await A.raw('/api/voice/speak', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'Yes, Sir. Your weekly usage is at forty two percent, and all four services are running.', voice: id }) });
          if (!r.ok) throw new Error('no sound');
          var url = URL.createObjectURL(await r.blob());
          if (player) player.pause();
          player = new Audio(url);
          player.onended = function () { URL.revokeObjectURL(url); };
          player.play().catch(function () { /* no sound allowed yet */ });
        } catch (e) { p.ctx.toast('Could not play that voice', 'error'); }
      }
      function acts(id, can) { return K.group([can ? btn('Hear', function () { return hear(id); }, { sm: true, icon: 'play' }) : null, btn(id === now ? 'In use' : 'Use', function () { return use(id).catch(function (err) { p.ctx.toast(why(err), 'error'); }); }, { sm: true, off: id === now })]); }
      function draw() {
        clear(hold);
        var c = card(row({ label: 'The device’s own voice', desc: 'Costs nothing. Sounds different on each device.', control: acts('', false) }));
        var fit = (voices || []).filter(function (x) { return (!only.british || !x.accent || /brit|uk|england/i.test(x.accent)) && (!only.male || !x.gender || x.gender === 'male'); });
        fit.forEach(function (x) { c.appendChild(row({ label: x.name, desc: [x.accent || 'accent not listed', x.gender].filter(Boolean).join(', '), control: acts(x.model, true) })); });
        hold.appendChild(c);
        if (s.deepgramKeySet && !fit.length) hold.appendChild(DS().empty({ icon: 'search', title: 'No voice is both' }));
      }
      if (!s.deepgramKeySet) { draw(); box.appendChild(hold); box.appendChild(words('Cru’s own voices need a Deepgram key, under Keys.')); return; }
      box.appendChild(filters); box.appendChild(hold);
      if (voices) draw(); else { hold.appendChild(DS().loading()); list().then(function () { if (!p.gone) draw(); }); }
    }

    // Your voice (an older server has none: the part stays away)
    var mine = h('section', 'st-part'); mine.hidden = true;
    col.appendChild(mine);
    speaker(p, mine, save);

    // What Cru may do
    var may = card();
    if (s.adminMode !== undefined) may.appendChild(row({ label: 'Admin mode', desc: s.adminCapable === false ? 'Needs Sonnet or above: choose another model first.' : 'Any command on this server as the Crundi user, without asking, also on its own. Every command is logged. A spoken one only in your voice.', control: toggle(!!s.adminMode, function (on) { return save({ adminMode: on }); }) }));
    if (s.away && Array.isArray(s.awayClasses)) {
      var allow = (s.away.allow || []).slice(), boxes = [], stopped = null;
      var own = toggle(!!s.away.on, async function (on) { await save({ away: { on: on, allow: allow } }); s.away.on = on; boxes.forEach(function (b) { b.setOff(!on); }); });
      may.appendChild(row({ label: 'On its own', desc: 'With nobody talking to it (a wake-up, a job it took on), Cru may do what is on below without asking. The rest comes to your phone.', control: own }));
      s.awayClasses.forEach(function (c) {
        var r = row({ label: c.label, control: toggle(allow.indexOf(c.id) >= 0, async function (on) { var next = allow.filter(function (x) { return x !== c.id; }).concat(on ? [c.id] : []); await save({ away: { on: !!s.away.on, allow: next } }); allow = next; }) });
        r.classList.add('st-in');
        if (!s.away.on) r.setOff(true);
        boxes.push(r); may.appendChild(r);
      });
      stopped = row({ label: 'Stop everything', desc: 'Switches this off, pauses every ticker, trigger and job of Cru’s, and drops its questions.', control: btn('Stop', function () {
        return DS().ask({ title: 'Stop everything Cru does on its own?', body: 'Its tickers, triggers and jobs pause until they are switched on again.', confirm: 'Stop everything', danger: true }, { icon: 'stop', onOk: async function () {
          var d = A.ok(await A.post('/api/voice/away/stop', { everything: true }));
          own.set(false); s.away.on = false; boxes.forEach(function (b) { b.setOff(true); });
          p.ctx.toast('Stopped: ' + (d.wakeupsPaused || 0) + ' wake-ups and ' + (d.jobsPaused || 0) + ' jobs paused', 'success');
          wakes();
        } });
      }, { danger: true, icon: 'stop' }) });
      may.appendChild(stopped);
    }
    if (may.firstChild) col.appendChild(part('What Cru may do', may));

    // Spending
    var sp = s.spend || {};
    function num(value, o) { return DS().field(Object.assign({ kind: 'number', value: value }, o)); }
    // Blank means no limit: the most the server takes (it has no word for none), shown back as an empty box. A typed 0 stays 0.
    var NO_LIMIT = 100000;
    function cap(v) { return num(v >= NO_LIMIT ? null : v, { min: 0, max: NO_LIMIT, unit: '$ a month', placeholder: 'No limit' }); }
    function capOf(f) { return f.value === null ? NO_LIMIT : f.value; }
    var lim = { c: cap(s.monthlyLimitUsd), cd: num(s.billingDay || 1, { min: 1, max: 31 }), d: cap(s.deepgramLimitUsd), dd: num(s.deepgramBillingDay || 1, { min: 1, max: 31 }) };
    var lr = {
      c: row({ label: 'Claude API limit', desc: money(sp.claudeUsd) + ' used, ' + (Number(sp.turns) || 0) + ' requests, starts again ' + K.day(s.nextReset) + '. At the limit Cru stops answering through the API.', control: lim.c }),
      cd: row({ label: 'Claude API billing day', control: lim.cd }),
      d: row({ label: 'Deepgram limit', desc: money(sp.deepgramUsd) + ' used, starts again ' + K.day(s.deepgramNextReset) + '. At the limit the device listens and talks by itself.', control: lim.d }),
      dd: row({ label: 'Deepgram billing day', control: lim.dd }) };
    var reached = [s.limitReached ? 'the Claude API' : '', s.deepgramLimitReached ? 'Deepgram' : ''].filter(Boolean).join(' and ');
    var limWas = '', limits = function () { return Object.keys(lim).map(function (k) { return lim[k].input.value; }).join(' '); };
    limWas = limits();
    var acts = h('div', 'st-acts st-acts--end');
    acts.appendChild(btn('Save limits', async function () {
      var bad = Object.keys(lim).filter(function (k) { var w = lim[k].wrong() || (lim[k].value === null && (k === 'cd' || k === 'dd') ? 'Enter a number' : ''); lr[k].setError(w); return w; });
      if (bad.length) return;
      try { await save({ monthlyLimitUsd: capOf(lim.c), deepgramLimitUsd: capOf(lim.d), billingDay: lim.cd.value, deepgramBillingDay: lim.dd.value }); limWas = limits(); p.ctx.toast('Limits saved', 'success'); } catch (err) { p.ctx.toast('Not saved: ' + why(err), 'error'); }
    }));
    col.appendChild(part('Spending limits', [reached ? DS().notice({ tone: 'warn', text: 'This month’s limit of ' + reached + ' is reached' }) : null, card(lr.c, lr.cd, lr.d, lr.dd), acts]));

    // Keys
    var KEPT = 'Set. Leave empty to keep it';
    var keys = [['anthropicKey', 'Claude API key', s.anthropicKeySet, ''], ['deepgramKey', 'Deepgram key', s.deepgramKeySet, 'Listening and speaking.'], ['anthropicAdminKey', 'Anthropic Admin key', s.anthropicAdminKeySet, 'Optional: only to show what the whole account used.']], kc = card();
    keys.forEach(function (k) { k.f = DS().field({ kind: 'secret', mono: true, placeholder: k[2] ? KEPT : 'Not set' }); kc.appendChild(row({ label: k[1], desc: k[3], control: k.f, stack: true })); });
    var ka = h('div', 'st-acts st-acts--end');
    ka.appendChild(btn('Save keys', async function () {
      var body = {};
      keys.forEach(function (k) { var x = k.f.value.trim(); if (x) body[k[0]] = x; });
      if (!Object.keys(body).length) { p.ctx.toast('Type a key to change it'); return; }
      try { await save(body); p.ctx.toast('Keys saved', 'success');
        // In place: limits being typed above stay as they are.
        keys.forEach(function (k) { if (body[k[0]]) { s[k[0] + 'Set'] = true; k.f.hint(KEPT); } k.f.value = ''; });
        voices = null;
      } catch (err) { p.ctx.toast('Not saved: ' + why(err), 'error'); }
    }));
    col.appendChild(part('Keys', [kc, ka]));
    p.dirty(function () { return limits() !== limWas || keys.some(function (k) { return k.f.value; }) || (mine.__busy || device.__busy ? 'The recording is not finished.' : false); });

    // Tickers and triggers
    var wake = h('section', 'st-part'); wake.hidden = true;
    col.appendChild(wake);
    async function wakes(r) {
      if (!r) { try { r = await A.get('/api/voice/wakeups'); } catch (e) { r = null; } }
      if (p.gone || !r || !r.ok) return;
      var l = r.limits || {};
      swap(wake, JSON.stringify([r.tickers, r.triggers, l]), function () {
        var all = (r.tickers || []).concat(r.triggers || []), c = card();
        all.forEach(function (x) {
          async function act(action) { wakes(A.ok(await A.post('/api/voice/wakeups', { id: x.id, action: action }))); }
          var t = toggle(!!x.enabled, function (on) { return act(on ? 'enable' : 'disable'); });
          c.appendChild(row({ label: x.name, desc: [x.summary, x.purpose, 'Last woke Cru ' + (x.lastFiredAt ? K.at(x.lastFiredAt) : 'never') + (x.fires ? ', ' + x.fires + ' in all' : '') + '. Made by ' + (x.createdBy === 'owner' ? 'you.' : 'Cru.')].filter(Boolean).join(' · '), control: K.group([
            x.builtin ? null : tool('trash', 'Delete ' + x.name, function () { DS().ask({ title: 'Delete ' + x.name + '?', body: 'Cru can make it again if you ask.', confirm: 'Delete', danger: true }, { icon: 'trash', onOk: function () { return act('delete'); } }); }), t], t) }));
        });
        return [DS().sect({ title: 'Tickers and triggers' }), all.length ? c : DS().empty({ icon: 'zap', title: 'Nothing wakes Cru by itself', body: 'Try: Cru, wake me with a briefing at half seven on weekdays.' }),
          words('A ticker repeats on a schedule, a trigger fires when something happens. Ask Cru to add one. At most ' + (l.perHour || 12) + ' an hour (' + (l.firedLastHour || 0) + ' in the last one), and none once a spending limit is reached.')];
      });
    }
    wakes();
    p.on('voice-wakeups', function () { wakes(); });     // one went off, or was changed by Cru or from another device

    // Memory
    var book = h('div', 'st-stack'), hits = stack(), find = DS().field({ icon: 'search', placeholder: 'Search what was said before' }), timer = 0, asked = 0;
    p.leave(function () { clearTimeout(timer); });
    find.input.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(look, 350); });
    async function look() {
      var q = find.value.trim(), me = ++asked, r = null;
      if (!q) { swap(hits, '', null); return; }
      try { r = await A.get('/api/voice/memory/search?q=' + encodeURIComponent(q)); } catch (e) { r = null; }
      if (p.gone || me !== asked) return;
      var found = (r && r.results) || [];
      swap(hits, q + JSON.stringify(found), function () {
        if (!found.length) return DS().empty({ icon: 'search', title: 'Nothing matches “' + q + '”' });
        var c = card();
        found.forEach(function (x) { c.appendChild(row({ label: x.kind + ', ' + K.at(x.at), clip: true, desc: String(x.text || '').slice(0, 400) })); });
        return c;
      });
    }
    async function memory() {
      var r = null;
      try { r = A.ok(await A.get('/api/voice/memory', 'Cru’s notebook')); } catch (err) { if (!p.gone) swap(book, 'x', function () { return words(why(err)); }); return; }
      if (p.gone) return;
      swap(book, JSON.stringify(r.files), function () {
        var c = card();
        (r.files || []).forEach(function (f) {
          var lines = String(f.text || '').split('\n').filter(function (x) { return x.trim(); }).length;
          c.appendChild(row({ label: f.path, value: lines + (lines === 1 ? ' line' : ' lines'), onClick: function () {
            DS().form({ title: f.path, wide: true, okLabel: 'Save', fields: [{ name: 'text', kind: 'area', rows: 16, mono: true, value: f.text, desc: 'What Cru keeps for good. Empty it to have Cru forget it.' }], onOk: async function (x) { A.ok(await A.post('/api/voice/memory', { path: f.path, text: x.text })); } }).then(function (x) { if (x) memory(); });
          } }));
        });
        return [r.files && r.files.length ? c : null, words((r.files && r.files.length ? '' : 'Nothing in the notebook yet. ') + r.entries + ' things remembered. Meaning search: ' + r.meaning + '.')];
      });
    }
    col.appendChild(part('Memory', [card(row({ label: 'Fresh conversation', desc: 'Nothing is lost: the search below still finds every earlier turn.', control: btn('Start one', async function () { try { A.ok(await A.post('/api/voice/reset', {})); p.ctx.toast('Cru starts a fresh conversation', 'success'); } catch (err) { p.ctx.toast(why(err), 'error'); } }) })), find, hits, book]));
    memory();

    // On this device
    var device = h('section', 'st-part'), dc = card(), V = p.ctx.voice || {};
    device.appendChild(DS().sect({ title: 'On this device' })); device.appendChild(dc);
    if (V.shortcutLabel) {
      var key = row({ label: 'Push to talk', desc: 'Hold it anywhere in Crundi and talk.', value: V.shortcutLabel(), control: K.group([
        btn('Change', function () { key.setDesc('Press the keys you want. Esc keeps the old ones.'); V.recordShortcut(function (l) { if (l) key.setValue(l); key.setDesc('Hold it anywhere in Crundi and talk.'); }); }, { sm: true }),
        tool('rotate-ccw', 'Back to the usual keys', function () { var l = V.resetShortcut(); if (l) key.setValue(l); })]) });
      dc.appendChild(key);
    }
    if (V.wake) hey(p, device, dc, V.wake);
    if (dc.firstChild) col.appendChild(device);
  }

  // ─── The owner's voice ───
  //
  // Enrolled with this device's microphone, one phrase at a time, each checked by the server; then, if it can, the short
  // replies (a bare yes or no).

  var MAX_S = 15;
  function speaker(p, host, save) {
    var A = p.api, st = null, z = { on: false, mode: 'phrases', pos: 0, got: [], rec: null, busy: false, msg: '', bad: false }, m = null, meter = null;
    p.leave(function () { drop(); z.on = false; });
    // Another tab in front: the microphone is let go of. What was read stays, and Record opens it again.
    p.on('hide', function () { if (!m && !z.rec) return; drop(); z.msg = ''; draw(); });
    function drop() { if (m) m.close(); m = null; z.rec = null; }
    A.get('/api/voice/speaker').then(function (r) { if (r && r.ok && !p.gone) { st = r; draw(); } }).catch(function () { /* an older server */ });

    function said() { return z.msg ? words(z.rec ? 'Listening' : z.msg, !z.rec && z.bad ? 'bad' : '') : z.rec ? words('Listening') : null; }
    function start(mode, msg) { drop(); Object.assign(z, { on: true, mode: mode === 'words' ? 'words' : 'phrases', pos: 0, got: [], busy: false, msg: msg || '', bad: false }); draw(); }
    function end(msg, bad) { drop(); Object.assign(z, { on: false, busy: false, msg: msg || '', bad: !!bad }); draw(); }

    function draw() {
      if (p.gone) return;
      host.__busy = z.on;
      host.hidden = false;
      clear(host);
      host.appendChild(DS().sect({ title: 'Your voice' }));
      if (!z.on) {
        if (!st.available) { host.appendChild(words('The voice check needs onnxruntime-node, which is not installed on this server.')); return; }
        var c = card(), sw = st.shortWords;
        c.appendChild(row({ label: st.enrolled ? 'Enrolled' + (st.enrolledAt ? ' ' + K.day(st.enrolledAt) : '') : 'Not enrolled', desc: st.enrolled ? st.phrases + ' phrases, ' + st.seconds + ' s of speech' : 'Cru acts on any voice. Read a few short phrases so it knows yours: about a minute.', control: K.group([
          btn(st.enrolled ? 'Enrol again' : 'Enrol', function () { start(); }, { sm: true }), st.enrolled ? tool('trash', 'Forget my voice', forget) : null]) }));
        if (st.enrolled && sw) c.appendChild(row({ label: 'Short replies', desc: sw.trained ? sw.words + ' of ' + (st.wordPrompts || []).length + ' taught' : 'Not taught: a bare yes or no is too short to tell', control: btn(sw.trained ? 'Teach again' : 'Teach', function () { start('words'); }, { sm: true }) }));
        var only = row({ label: 'Only act on my voice', desc: 'Anyone may ask Cru things. Only your voice, or typing, changes anything.', control: toggle(!!st.ownerOnly, function (on) { return save({ ownerOnly: on }).then(function () { st.ownerOnly = on; }); }) });
        if (!st.enrolled) only.setOff(true);
        c.appendChild(only);
        host.appendChild(c);
        if (z.msg) host.appendChild(said());
        return;
      }
      var wordsMode = z.mode === 'words', list = (wordsMode ? st.wordPrompts : st.prompts) || [], kept = z.got.filter(function (g) { return g.accepted; }).length, min = (wordsMode ? st.minWords : st.minPhrases) || 5;
      var box = h('div', 'ds-card st-train'), acts = h('div', 'st-acts');
      if (z.pos < list.length) {
        box.appendChild(h('div', 'st-train__n', (z.pos + 1) + ' of ' + list.length + (wordsMode ? ', say it ' + (st.wordRepeats || 3) + ' times with a short pause between' : '')));
        box.appendChild(h('div', 'st-train__t', list[z.pos]));
        acts.appendChild(btn(z.rec ? 'Stop' : 'Record', function () { if (z.rec) stop(); else return record(); }, { primary: true, icon: z.rec ? 'stop' : 'mic', off: z.busy }));
        meter = level(); acts.appendChild(meter);
        if (wordsMode && !z.rec) acts.appendChild(btn('Skip', function () { z.pos++; z.msg = ''; draw(); }, { off: z.busy }));
        if (kept >= min && !z.rec) acts.appendChild(btn('Finish now', finish, { off: z.busy }));
      } else if (kept >= min) {
        box.appendChild(h('div', 'st-train__n', wordsMode ? 'All short replies said' : 'All phrases read'));
        acts.appendChild(btn('Finish', finish, { primary: true, off: z.busy }));
      } else {
        box.appendChild(h('div', 'st-train__n', 'At least ' + min + ' are needed, ' + kept + ' so far'));
        acts.appendChild(btn('Start over', function () { start(z.mode); }, { primary: true }));
      }
      acts.appendChild(btn(wordsMode && !(st.shortWords && st.shortWords.trained) ? 'Not now' : 'Cancel', function () { end('', false); }));
      box.appendChild(acts);
      var line = said(); if (line) box.appendChild(line);
      z.got.forEach(function (g) {
        var r = h('div', 'st-got' + (g.accepted ? '' : ' st-got--bad'));
        r.appendChild(K.icon(g.accepted ? 'check' : 'x'));
        r.appendChild(h('span', '', wordsMode ? (list[g.n] || '') + (g.accepted ? ', learnt from ' + g.sayings + (g.sayings === 1 ? ' saying' : ' sayings') : '') + (g.problem ? ': ' + g.problem : '')
          : 'Phrase ' + (g.n + 1) + ', ' + g.seconds + ' s' + (g.consistency !== undefined && g.consistency !== null ? ', ' + Math.round(g.consistency * 100) + '% like the others' : '') + (g.problem ? ': ' + g.problem : '')));
        box.appendChild(r);
      });
      host.appendChild(box);
    }
    async function record() {
      if (z.busy || z.rec) return;
      try { if (!m) m = await mic(16000, false, 2048); } catch (err) { z.msg = 'Could not open the microphone: ' + why(err); z.bad = true; draw(); return; }
      if (!z.on || p.gone) { drop(); return; }
      var r = z.rec = { chunks: [], n: 0, rate: m.rate };
      z.msg = '';
      draw();
      m.on(function (c) { if (z.rec !== r) return; r.chunks.push(c); r.n += c.length; if (meter) meter.put(loud(c)); if (r.n >= r.rate * MAX_S) stop(); });
    }
    async function stop() {
      var r = z.rec, d = null;
      if (!r) return;
      z.rec = null; z.busy = true; z.msg = 'Checking'; z.bad = false;
      if (m) m.on(null);
      draw();
      var first = !z.got.some(function (x) { return x.accepted; }), w = z.mode === 'words';
      try { d = await (await A.raw(w ? '/api/voice/speaker/words?word=' + z.pos + (first ? '&restart=1' : '') : '/api/voice/speaker/enrol' + (first ? '?restart=1' : ''), { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav(r.chunks, r.n, r.rate) })).json(); } catch (e) { d = null; }
      z.busy = false;
      if (!z.on || p.gone) return;
      if (!d || !d.ok) { z.msg = (d && d.error) || 'Could not reach the server'; z.bad = true; draw(); return; }
      z.got.push({ n: z.pos, accepted: !!d.accepted, seconds: d.seconds, consistency: d.consistency, sayings: d.sayings || 0, problem: d.problem || '' });
      if (d.accepted) { z.pos++; z.msg = ''; } else { z.msg = d.problem || 'Try that one again'; z.bad = true; }
      draw();
    }
    async function finish() {
      if (z.busy) return;
      z.busy = true;
      var d = null, w = z.mode === 'words';
      try { d = A.ok(await A.post(w ? '/api/voice/speaker/words/finish' : '/api/voice/speaker/finish', {})); } catch (err) { z.busy = false; z.msg = why(err); z.bad = true; draw(); return; }
      z.busy = false;
      st = Object.assign({}, st, d);
      if (w) end('Cru knows your short replies now');
      else if (st.shortWords && (st.wordPrompts || []).length) start('words', 'Cru knows your voice now. Next, if you like, the short replies: a bare yes or no is then known to be you.');
      else end('Cru knows your voice now');
    }
    function forget() {
      DS().ask({ title: 'Forget your voice?', body: 'Cru acts on any voice again, and admin mode no longer checks who is speaking.', confirm: 'Forget it', danger: true }, { icon: 'trash', onOk: async function () { st = Object.assign({}, st, A.ok(await A.del('/api/voice/speaker'))); } }).then(function (yes) { if (yes) end(''); });
    }
  }

  // ─── "Hey Cru" on the PC app ───
  //
  // Five recordings of the owner made here (16 kHz mono, as the app's listener hears it), each checked by the app and then
  // trained there. The app lets go of the microphone meanwhile and takes it back after. An older app has no training: it
  // listens for "Hey Crundi".

  var TAKES = 5, RATE = 16000;
  function hey(p, host, c, W) {
    var can = !!(W.train && W.trainBegin && W.trainEnd && W.check && W.forget), now = {}, z = { on: false, takes: [], todo: [], pos: 0, rec: null, busy: false, msg: '', bad: false }, m = null, meter = null;
    var sw = toggle(false, async function (on) { apply(await W.set(on)); });
    var r = row({ label: 'Listen for “' + (can ? 'Hey Cru' : 'Hey Crundi') + '”', desc: 'While this PC is plugged in.', control: sw }), tr = can ? row({ label: 'Training', desc: '', control: K.group([btn('Train', begin, { sm: true }), tool('trash', 'Forget the training', forget)]) }) : null, box = stack();
    c.appendChild(r); if (tr) c.appendChild(tr);
    host.appendChild(box);
    p.leave(function () { if (z.on) stop(); });
    // Another tab in front ends it: until then the app does not listen for its name.
    p.on('hide', function () { if (z.on && !z.busy) { z.msg = ''; stop(); } });
    function drop() { if (m) m.close(); m = null; z.rec = null; }
    function apply(s) {
      if (s && typeof s === 'object') now = Object.assign({}, now, s);
      if (p.gone) return;
      sw.set(!!now.enabled);
      sw.disabled = can && (!now.trained || z.on);
      r.setDesc(z.on ? 'While this PC is plugged in.' : now.enabled ? now.label || 'While this PC is plugged in.' : now.error || (can && !now.trained ? 'Train it first: say it five times so it knows your voice.' : 'While this PC is plugged in.'));
      if (tr) {
        tr.setDesc(!now.trained ? 'Not trained' : 'Trained' + (now.trainedAt ? ' ' + K.day(now.trainedAt) : '') + (now.voiceCheck === 'on' ? '. Only your voice wakes Cru.' : now.voiceCheck === 'off' ? '. Train again so that only your voice wakes Cru.' : ''));
        var b = tr.querySelectorAll('button'); b[0].say(now.trained ? 'Train again' : 'Train'); b[0].disabled = z.on; b[1].hidden = !now.trained; b[1].disabled = z.on;
      }
      if (z.busy) draw();
    }
    Promise.resolve(W.status()).then(function (s) { apply(typeof s === 'string' ? { label: s } : s); if (!can && W.get) return Promise.resolve(W.get()).then(function (on) { apply({ enabled: !!on }); }); }).catch(function () { /* an older app */ });
    if (W.onStatus) { var un = W.onStatus(apply); if (typeof un === 'function') p.leave(un); }

    function draw() {
      if (p.gone) return;
      host.__busy = z.on;
      clear(box);
      box.hidden = !z.on && !z.msg;
      if (!z.on) { if (z.msg) box.appendChild(words(z.msg, z.bad ? 'bad' : '')); return; }
      var t = h('div', 'ds-card st-train');
      if (z.busy) { t.appendChild(h('div', 'st-train__n', now.installing ? 'Downloading the wake word model first, then a few seconds more' : 'Setting it up, a few seconds')); box.appendChild(t); return; }
      t.appendChild(h('div', 'st-train__n', (z.todo[z.pos] + 1) + ' of ' + TAKES));
      t.appendChild(h('div', 'st-train__t', 'Hey Cru'));
      var acts = h('div', 'st-acts');
      acts.appendChild(btn(z.rec ? 'Stop' : 'Record', function () { if (z.rec) done(); else return record(); }, { primary: true, icon: z.rec ? 'stop' : 'mic' }));
      meter = level(); acts.appendChild(meter);
      acts.appendChild(btn('Cancel', function () { z.msg = ''; return stop(); }));
      t.appendChild(acts);
      if (z.rec || z.msg) t.appendChild(words(z.rec ? 'Listening' : z.msg, !z.rec && z.bad ? 'bad' : ''));
      box.appendChild(t);
    }
    async function begin() {
      if (z.on) return;
      Object.assign(z, { on: true, takes: new Array(TAKES).fill(null), todo: [0, 1, 2, 3, 4], pos: 0, rec: null, busy: false, bad: false, msg: 'Press Record, then say it the way you always would.' });
      try { apply(await W.trainBegin()); } catch (e) { apply(); }
      draw();
    }
    async function record() {
      if (z.busy || z.rec) return;
      try { if (!m) m = await mic(RATE, true, 1024); } catch (err) { z.msg = 'Could not open the microphone: ' + why(err); z.bad = true; draw(); return; }
      if (!z.on || p.gone) { drop(); return; }
      var k = z.rec = { chunks: [], n: 0, floor: 1, spoke: false, quiet: 0 };
      draw();
      // It ends after 3 s, or a short quiet once something was said.
      m.on(function (s) {
        if (z.rec !== k) return;
        k.chunks.push(s); k.n += s.length;
        var rms = loud(s);
        if (meter) meter.put(rms);
        if (rms < k.floor) k.floor = rms;
        if (rms > Math.max(0.02, k.floor * 4)) { k.spoke = true; k.quiet = 0; } else if (k.spoke) k.quiet += s.length;
        if ((k.spoke && k.quiet >= RATE * 0.6) || k.n >= RATE * 3) done();
      });
    }
    async function done() {
      var k = z.rec, o = 0, c1;
      if (!k) return;
      z.rec = null;
      if (m) m.on(null);
      var all = new Float32Array(k.n);
      k.chunks.forEach(function (x) { all.set(x, o); o += x.length; });
      z.msg = 'Checking'; z.bad = false; draw();
      try { c1 = await W.check(all); } catch (err) { c1 = { ok: false, why: 'Could not check it: ' + why(err) }; }
      if (!z.on || p.gone) return;
      if (!c1 || !c1.ok) { z.msg = ((c1 && c1.why) || 'That did not work.') + ' Record it again.'; z.bad = true; draw(); return; }
      z.takes[z.todo[z.pos]] = all;
      z.pos++;
      if (z.pos < z.todo.length) { z.msg = 'Got it'; draw(); return; }
      z.busy = true; z.msg = ''; drop(); draw();
      var t;
      try { t = await W.train(z.takes); } catch (err) { t = { ok: false, why: 'Setting it up failed: ' + why(err), redo: [] }; }
      z.busy = false;
      if (!z.on || p.gone) return;
      if (t && t.ok) { z.msg = t.voiceCheck === 'on' ? 'Done. Only your voice wakes Cru.' : t.note ? 'Done. ' + t.note : 'Done'; z.bad = !!(t.note && t.voiceCheck !== 'on'); return stop(); }
      var redo = t && Array.isArray(t.redo) ? t.redo.filter(function (n) { return n >= 0 && n < TAKES; }) : [];
      Object.assign(z, { todo: redo.length ? redo : [0, 1, 2, 3, 4], pos: 0, msg: (t && t.why) || 'That did not work. Record them again.', bad: true });
      draw();
    }
    async function stop() {
      if (!z.on) return;
      z.on = false; drop();
      try { apply(await W.trainEnd()); } catch (e) { apply(); }
      draw();
    }
    function forget() {
      DS().ask({ title: 'Forget the “Hey Cru” training?', body: 'Listening stops until it is trained again.', confirm: 'Forget it', danger: true }, { icon: 'trash', onOk: async function () { var s = await W.forget(); if (s && s.error) throw new Error(s.error); z.msg = ''; apply(s); } }).then(function () { draw(); });
    }
  }

  // ═══ Cru › Kid mode ═══
  //
  // Starting it, how kid Cru talks, the overnight games, what the child is learning, the games, and kid Cru's notes about
  // the child. Nothing here is ever shown on the kid screen. The PIN is a page of its own.

  var RANGE = 'month', NS = 'http://www.w3.org/2000/svg';
  /** Mastery over time: a line, nothing else. */
  function spark(series, w, h1) {
    var pts = (series || []).filter(function (x) { return x && typeof x.mastery === 'number'; });
    if (pts.length < 2) return h('span', 'st-quiet', pts.length ? 'One day so far' : '');
    var x = function (i) { return Math.round(i / (pts.length - 1) * (w - 4)) + 2; }, y = function (v) { return Math.round((1 - Math.max(0, Math.min(1, v))) * (h1 - 4)) + 2; };
    var s = document.createElementNS(NS, 'svg'), l = document.createElementNS(NS, 'path');
    s.setAttribute('class', 'st-spark'); s.setAttribute('width', w); s.setAttribute('height', h1); s.setAttribute('viewBox', '0 0 ' + w + ' ' + h1); s.setAttribute('role', 'img'); s.setAttribute('aria-label', 'Mastery over time');
    l.setAttribute('d', pts.map(function (q, i) { return (i ? 'L' : 'M') + x(i) + ' ' + y(q.mastery); }).join(' '));
    s.appendChild(l);
    return s;
  }
  S.add({
    id: 'kid', group: 'Cru', title: 'Kid mode', icon: 'smile',
    when: function (k) { return !!k.kid; },
    sub: function (k) { return k.kid && k.kid.on ? 'On now' : ''; },
    render: function (p) {
      var A = p.api, none = function () { return null; };
      p.load(function () { return Promise.all([A.get('/api/voice/kid', 'kid mode').then(A.ok), A.get('/api/voice/settings').catch(none), A.get('/api/voice/kid/games').catch(none), A.get('/api/voice/kid/friend').catch(none)]); }, function (got) { draw(got[0], got[1], got[2], got[3]); }, 'kid mode');
      function draw(k, s, games, friend) {
        var save = saver(p), col = p.col, on = !!k.on;
        p.on('voice-kid', function (d) { if (d && !!d.on !== on) p.again(); });
        if (on) {
          // The card over the tabs stands here instead while this page is open (.shl-notices): said once, with its buttons.
          var host = h('div', 'st-stack st-kid'), off = p.ctx.kid && p.ctx.kid.note ? p.ctx.kid.note(host) : null;
          if (off) p.leave(off);
          host.appendChild(host.firstChild ? words((k.since ? 'Since ' + K.at(k.since) + '. ' : '') + 'On its own screen only the PIN ends it.') : DS().notice({ tone: 'warn', icon: 'smile', text: 'Kid mode is on' + (k.since ? ' since ' + K.at(k.since) : '') + '. On its own screen only the PIN ends it.' }));
          col.appendChild(host);
        }
        var start = row({ label: 'Start kid mode here', desc: k.pinSet ? '' : 'Set a PIN first: it is the only way out.', control: btn('Start', async function () {
          try { p.ctx.kid.started(A.ok(await A.post('/api/voice/kid/start', { by: 'settings' }))); } catch (err) { start.setError(why(err)); }
        }, { primary: true }) });
        if (on || !k.pinSet) start.setOff(true);
        col.appendChild(part('', card(start, row({ label: 'Uses your PIN', value: k.pinSet ? 'Set' : 'Not set', onClick: function () { p.open('pin'); } })),
          'A locked full screen where Cru is your child’s friend: learning games, chats and stories, and only the YouTube channels you approve. It has its own conversation and never sees your work. If your child says something worrying, Cru answers kindly, sends them to a grown-up they trust, and sends you a short note. Nothing is recorded. Cru can also start it when you ask.'));

        if (s && s.ok) {
          // While it runs the server refuses every voice setting: these are off, and one line says why.
          var first = col.children.length;
          col.appendChild(part('How kid Cru talks', card(
            row({ label: 'Chattiness', control: pick([['quiet', 'Quiet'], ['normal', 'Normal'], ['chatty', 'Chatty']], s.kidChattiness, function (v) { return save({ kidChattiness: v }); }) }),
            row({ label: 'Voice', control: pick([['flux-gemma-en', 'Gemma, lively'], ['flux-heather-en', 'Heather'], ['flux-brooke-en', 'Brooke'], ['flux-meghan-en', 'Meghan'], ['flux-cole-en', 'Cole'], ['', 'Same as Cru']], s.kidVoice, function (v) { return save({ kidVoice: v }); }) }),
            row({ label: 'Wait before answering', desc: 'Small children pause longer.', control: pick(withNow([2500, 3200, 4000, 5000], s.kidPauseMs).map(function (n) { return [String(n), n / 1000 + ' seconds']; }), s.kidPauseMs, function (v) { return save({ kidPauseMs: Number(v) }); }) }),
            row({ label: 'Instant cheers in games', desc: 'A quick line the moment something goes right, or is tried again.', control: toggle(s.kidReflex !== false, function (v) { return save({ kidReflex: v }); }) })),
            on ? 'Kid mode is on: end it to change these' : ''));
          var g = Object.assign({ improve: true, from: '01:00', to: '05:00' }, s.kidGames || {});
          var keep = function (o) { var next = Object.assign({}, g, o); return save({ kidGames: { improve: next.improve !== false, from: next.from, to: next.to } }).then(function () { g = next; }); };
          var time = function (name, label) { var w = DS().when({ kind: 'time', value: g[name], label: label }); w.addEventListener('change', function () { var o = {}; o[name] = w.value; keep(o).catch(function (err) { w.value = g[name]; p.ctx.toast('Not saved: ' + why(err), 'error'); }); }); return w; };
          col.appendChild(part('Improve games overnight', card(
            row({ label: 'On a night after it was used', control: toggle(g.improve !== false, function (v) { return keep({ improve: v }); }) }),
            row({ label: 'From', control: time('from', 'From') }), row({ label: 'To', control: time('to', 'To') })),
            'Your own Claude Code improves a game or two and makes a new one, from what your child played. Each change is checked for safety before it is used; one that fails stays off.'));
          if (on) Array.prototype.slice.call(col.children, first).forEach(function (b) { b.querySelectorAll('.ds-set').forEach(function (r) { r.setOff(true); }); });
        }

        // Progress
        var prog = h('div', 'st-stack'), range = K.seg([['week', 'Week'], ['month', 'Month'], ['all', 'All']], RANGE, function (v) { RANGE = v; progress(); }, 'Period');
        col.appendChild(part('Progress', prog, '', range));
        async function progress() {
          var r = null, want = RANGE;
          try { r = await A.get('/api/voice/kid/progress?range=' + want); } catch (e) { r = null; }
          if (p.gone || want !== RANGE) return;
          swap(prog, want + JSON.stringify(r), function () {
            if (!r || !r.ok) return DS().notLoaded('the progress', r && r.error, function () { prog.__stKey = null; return progress(); });
            var notes1 = r.notes || [], out = [], played = (r.areas || []).filter(function (a) { return a.level || (a.series || []).length; }), c = card();
            if (!played.length) return DS().empty({ icon: 'smile', title: 'Nothing measured yet', body: 'Levels come from the games your child plays.' });
            out = notes1.map(function (n) { return words(n); });
            played.forEach(function (a) {
              var trend = { up: 'rising', down: 'dipping', steady: 'steady' }[a.trend] || '';
              var side = h('span', 'st-ctls'); side.appendChild(spark(a.series, 96, 24)); side.appendChild(h('span', 'st-quiet', 'Level ' + (a.level || '-') + ' of 5' + (trend ? ', ' + trend : '')));
              c.appendChild(row({ label: a.label, clip: true, desc: [a.about, a.mastered && a.mastered.length ? 'Mastered: ' + a.mastered.join('; ') : '', a.learning && a.learning.length ? 'Learning now: ' + a.learning.join('; ') : ''].filter(Boolean).join(' · '), control: side }));
            });
            out.push(c);
            var pt = r.playTime || [];
            if (pt.length) {
              var max = Math.max.apply(null, [1].concat(pt.map(function (x) { return x.minutes; }))), bars = h('div', 'st-bars');
              pt.slice(-31).forEach(function (x) { var b = h('span', 'st-bars__b'); b.style.height = Math.max(2, Math.round(x.minutes / max * 46)) + 'px'; b.title = K.day(x.date) + ': ' + x.minutes + ' min'; bars.appendChild(b); });
              out.push(words('Played ' + Math.round(pt.reduce(function (n, x) { return n + x.minutes; }, 0)) + ' minutes'), bars);
            }
            var acts = h('div', 'st-acts');
            acts.appendChild(btn('Reset progress', function () { return DS().ask({ title: 'Reset the progress?', body: 'Every level and the whole history are forgotten.', confirm: 'Reset', danger: true }, { icon: 'trash', onOk: async function () { A.ok(await A.post('/api/voice/kid/progress/reset', {})); } }).then(function (yes) { if (yes) progress(); }); }, { danger: true, sm: true, off: on }));
            out.push(acts);
            return out;
          });
        }
        progress();

        // Games
        if (games && games.ok) {
          var gbox = h('div', 'st-stack');
          col.appendChild(part('Games', gbox));
          var list = function (d) {
            clear(gbox);
            var c = card();
            (d.games || []).forEach(function (x) {
              async function act(action) { A.ok(await A.post('/api/voice/kid/games', { id: x.id, action: action })); list(A.ok(await A.get('/api/voice/kid/games'))); }
              var t = toggle(x.enabled !== false, function (v) { return act(v ? 'enable' : 'disable'); }, { off: on });
              var name = x.title + (x.isNew ? ', new' : '') + (x.changedByWorkshop ? ', version ' + x.version : '');
              c.appendChild(row({ label: name, clip: true, desc: [(x.skills || []).join(', '), x.ageRange ? 'ages ' + x.ageRange : '', x.createdBy === 'workshop' ? 'made overnight' : ''].filter(Boolean).join(' · '), control: K.group([x.hasPrev ? btn('Roll back', function () { return DS().ask({ title: 'Roll back ' + x.title + '?', body: 'The version before the last overnight change comes back.', confirm: 'Roll back' }, { icon: 'undo', onOk: function () { return act('rollback'); } }); }, { sm: true, off: on }) : null, t], t) }));
            });
            gbox.appendChild((d.games || []).length ? c : DS().empty({ icon: 'gamepad', title: 'No games yet' }));
            var run = d.workshop && d.workshop.runs && d.workshop.runs[0];
            if (run) gbox.appendChild(words('Last night’s work, ' + K.at(run.at) + ': ' + (run.created || []).length + ' new, ' + (run.updated || []).length + ' improved, ' + (run.failed || []).length + ' refused by the checks.' + (run.summary ? ' ' + run.summary.slice(0, 300) : '')));
          };
          list(games);
          // Made or improved overnight, or switched from another device.
          p.on('voice-kid-games', async function () { try { var d = A.ok(await A.get('/api/voice/kid/games')); if (!p.gone) list(d); } catch (e) { /* what is shown stays */ } });
          // Seen: a new game is no longer marked new the next time.
          if ((games.games || []).some(function (x) { return x.isNew; }) && !on) A.post('/api/voice/kid/games', { action: 'seen', id: '' }).catch(none);
        }

        // The child, and the parent's words to kid Cru
        var name = row({ label: 'What your child calls you', desc: '“Let me ask Daddy!” Empty: your grown-up.', value: k.parentName || 'Not set', onClick: function () {
          if (on) { p.ctx.toast('End kid mode first'); return; }
          DS().form({ title: 'What your child calls you', okLabel: 'Save', fields: [{ name: 'name', value: k.parentName || '', placeholder: 'Daddy, Mummy, Baba', check: function (v) { return v.length > 60 ? 'At most 60 letters' : ''; } }], onOk: async function (v) { A.ok(await A.post('/api/voice/kid/parent-name', { name: v.name.trim() })); k.parentName = v.name.trim(); } }).then(function (v) { if (v) name.setValue(k.parentName || 'Not set'); });
        } });
        col.appendChild(part('', card(name)));
        var notes = DS().pre({ label: 'What kid Cru remembers', text: (friend && friend.text) || 'Nothing yet' });
        col.appendChild(part('What kid Cru remembers', notes, 'A first name and likes only, never an address, a school or anything private.', btn('Clear', function () {
          return DS().ask({ title: 'Clear what kid Cru remembers?', body: 'It starts again with your child, as if they had just met.', confirm: 'Clear', danger: true }, { icon: 'trash', onOk: async function () { A.ok(await A.del('/api/voice/kid/friend')); } }).then(function (yes) { if (yes) notes.set('Nothing yet'); });
        }, { sm: true, off: on })));
        col.appendChild(part('Your instructions for kid Cru', DS().pre({ label: 'Your instructions for kid Cru', text: k.instructions || 'None yet' }), 'Tell Cru outside kid mode (“the kid’s name is Sara”, “no videos after 7 pm”), or edit kid-mode.md in its notebook. Kid mode can only read it.'));
      }
    },
  });

  // ═══ Access › PIN and PC lock ═══
  //
  // One PIN for both: it opens the PC lock and ends kid mode. Asks only /api/lock (and what the list already knows of kid
  // mode), and sends only POST /api/voice/kid/pin and /api/lock/…

  var LOCK = { full: 'Full', visible: 'Screen visible' };
  S.add({
    id: 'pin', group: 'Access', title: 'PIN and PC lock', icon: 'lock',
    when: function (k) { return !!k.kid; },
    sub: function (k) { return k.kid && !k.kid.pinSet ? 'Not set' : ''; },
    render: function (p) {
      var A = p.api, lock = null, has = !!(p.know.kid || {}).pinSet;
      p.load(function () { return A.get('/api/lock').then(A.ok).catch(function (err) { if (err && err.missing) return null; throw err; }); }, function (d) {
        lock = d;
        if (d && d.pinSet !== undefined) has = !!d.pinSet;
        var set1 = btn('Set', ask), pin = row({ label: 'PIN', desc: 'Opens the PC lock and ends kid mode', value: '', control: set1 });
        p.col.appendChild(card(pin));
        var st = null, now = null, auto = null, after = null, as = null, ra = null, rs = null;
        if (lock) {
          now = btn('Lock now', function (e, b) {
            if (lock.on) return end();
            DS().menuAt(0, 0, [{ label: LOCK.visible, desc: 'What is on it stays in view, and nothing can be pressed.', icon: 'eye', run: function () { start('visible'); } }, { label: LOCK.full, desc: 'Only the lock screen shows.', icon: 'lock', run: function () { start('full'); } }], { title: 'Lock now', trigger: b, align: 'end' });
          });
          st = row({ label: 'PC lock', desc: '', control: now });
          var a = lock.auto = lock.auto || { on: false, minutes: 10, mode: 'full' };
          var put1 = async function (o) { var next = Object.assign({}, lock.auto, o), r = A.ok(await A.post('/api/lock/auto', { on: !!next.on, minutes: Number(next.minutes) || 10, mode: next.mode || 'full' })); lock.auto = Object.assign({}, next, r.auto || {}); paint(); };
          auto = toggle(!!a.on, function (on) { return put1({ on: on }); });
          after = pick((lock.autoMinutes || [1, 2, 5, 10, 15, 30, 60]).map(function (m) { return [String(m), m >= 60 ? m / 60 + ' hour' : m + ' min']; }), a.minutes, function (v) { return put1({ minutes: Number(v) }); });
          as = pick([['visible', LOCK.visible], ['full', LOCK.full]], a.mode || 'full', function (v) { return put1({ mode: v }); });
          ra = row({ label: 'After', control: after }); rs = row({ label: 'As', control: as });
          ra.classList.add('st-in'); rs.classList.add('st-in');
          var au = row({ label: 'Auto lock', desc: 'With no key or mouse used on the PC, and when the PC itself locks.', control: auto });
          st.auto = au;
          p.col.appendChild(part('', card(st, au, ra, rs), 'On the PC: Ctrl + Shift + L locks it with the screen visible, Super + Shift + L in full. There only the PIN opens it; from here or the phone you can unlock it at once. Hey Cru still works while it is locked.'));
        }
        function paint() {
          if (p.gone) return;
          var kid = !!(p.know.kid || {}).on;
          pin.setValue(has ? 'Set' : 'Not set');
          set1.say(has ? 'Change' : 'Set');
          pin.setOff(kid);
          pin.setDesc(kid ? 'Kid mode is on: end it to change the PIN' : 'Opens the PC lock and ends kid mode');
          if (!st) return;
          st.setDesc(!has ? 'Set a PIN first' : !lock.on ? 'Unlocked' : 'Locked' + (lock.since ? ' since ' + K.at(lock.since) : '') + (lock.mode === 'visible' ? ', screen visible' : ''));
          now.say(lock.on ? 'Unlock' : 'Lock now');
          st.setOff(!has && !lock.on);
          st.auto.setOff(!has);
          auto.set(!!lock.auto.on); after.put(lock.auto.minutes); as.put(lock.auto.mode || 'full');
          ra.hidden = rs.hidden = !lock.auto.on || !has;
        }
        async function start(mode) { st.setError(''); try { lock = Object.assign(lock, { since: 0 }, A.ok(await A.post('/api/lock/start', { mode: mode, by: 'settings' }))); paint(); } catch (err) { st.setError(why(err)); } }
        async function end() { st.setError(''); try { A.ok(await A.post('/api/lock/end', {})); lock.on = false; paint(); } catch (err) { st.setError(why(err)); } }
        function ask() {
          return DS().form({ title: has ? 'Change the PIN' : 'Set a PIN', okLabel: has ? 'Change' : 'Set', required: 'pin', fields: [{ name: 'pin', kind: 'secret', numeric: true, max: 8, label: has ? 'New PIN' : 'PIN', autocomplete: 'new-password', desc: '4 to 8 digits. Five wrong tries lock it for a minute, then longer.', check: function (v) { return /^[0-9]{4,8}$/.test(v) ? '' : '4 to 8 digits'; } }],
            onOk: async function (v) { A.ok(await A.post('/api/voice/kid/pin', { pin: v.pin })); has = true; if (p.know.kid) p.know.kid.pinSet = true; } }).then(function (v) { if (v) { paint(); p.news(); p.ctx.toast('PIN saved', 'success'); } });
        }
        p.on('pc-lock', function (x) { if (!lock || !x) return; ['on', 'mode', 'since', 'by', 'pinSet'].forEach(function (k) { if (x[k] !== undefined) lock[k] = x[k]; }); if (x.auto) lock.auto = x.auto; if (x.pinSet !== undefined) has = !!x.pinSet; paint(); });
        p.on('voice-kid', paint);
        paint();
      }, 'the PIN and the PC lock');
    },
  });
})();
