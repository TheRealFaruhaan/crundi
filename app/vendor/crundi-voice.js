/**
 * crundi-voice.js: the voice assistant in the web workbench, and so in the PC
 * client, which loads the same page (D39: parity with the phone).
 *
 *   window.CrundiVoice.open(opts)   the voice screen over the page
 *   window.CrundiVoice.close()
 *
 * opts: {
 *   apiFetch(path, init) -> Response   the page's signed-in fetch
 *   token() -> string                   for the live stream's WebSocket
 *   cells() -> [{ name, kind, service }]  projects as cells: kind working |
 *                                       waiting | needs | error | running | idle;
 *                                       service true (running) / false / null
 *   usage() -> { week, five }           0..1, or null
 *   host                                 shown at the top
 *   pageId                               this page's own id, sent with each turn: Cru moves
 *                                        this page (show_in_crundi) when the owner talked here
 *   uiWhere() -> string                  what the page shows ("project x, kanban tab"), for Cru
 * }
 *
 * Same design and rules as the phone (android/…/voice/): the Crundi head at
 * the centre of a contour visualizer that follows the live voice, the usage
 * arcs inside its disc, the projects as cells joined by strands, the liquid
 * mic. The microphone streams as 16 kHz PCM to /api/voice/listen (Deepgram
 * through the server); each utterance goes to /api/voice/turn; the answer is
 * spoken in the chosen Deepgram voice (streamed) or the browser's en-GB one.
 * Crundi's own voice never goes to the server. Its speech and cues play
 * through a WebRTC loopback inside the page, so Chrome's echo canceller
 * has them as the far end and takes them out of the microphone; and while
 * it speaks (or a cue plays) nothing at all is sent: the mic runs into a
 * local gate (createGate: louder than Crundi's echo, for a moment, and
 * speech by a real speech detector, createVad: Silero VAD run here, so noise
 * never cuts Crundi off) that decides here whether the owner is talking. When it is him,
 * Crundi stops at once and the stream resumes from a pre-roll of the last
 * second and a bit, so his first words are kept. On a server that knows
 * barge-in ('ready' echoFilter) the server's transcript filter ('saying' /
 * 'said') is the second net; an older server is paused as before and a loud
 * voice (speech, not noise) alone cuts in. The moment something is asked
 * a short cue ("One moment, Sir.") is played from clips loaded when the
 * screen opened, or said with the browser's voice. Yes/no to Crundi's
 * questions by voice; on a PC you may also type.
 */
(function () {
  'use strict';
  // Cru's typing box grows with what is in it (up to its max-height), as a chat's composer does.
  function growType(el) { if (!el || el.tagName !== 'TEXTAREA') return; el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight + 2, 160) + 'px'; }
  if (window.CrundiVoice) return;

  /** The mic's tone beyond the state: a problem (blocked) or offline (the live stream lost), as the phone's MicTone. */
  /**
   * Voice cannot work here (no Deepgram key, or this month's Deepgram limit reached): Cru can only be typed to, so
   * the header says Unavailable in the problem tone, not Listening; a typed turn still shows Thinking and Speaking.
   */
  function noVoice(st) { return !!(st && st.settings && !st.kid && !voiceUsable(st.settings) && st.phase !== 'think' && st.phase !== 'speak'); }
  function micTone(st) { return !st ? 'ready' : st.blockedWhy || st.needsMic || noVoice(st) ? 'problem' : st.wsLost ? 'offline' : 'ready'; }
  // Kid mode's big, bright cursor (dark outline: seen on any background), and a star over what can be tapped. The games' kit uses the same.
  var KID_CURSOR = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48"><path d="M5 3l34 18-15 4-6 15z" fill="#facc15" stroke="#111" stroke-width="3" stroke-linejoin="round"/></svg>');
  var KID_POINTER = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="56" height="56" viewBox="0 0 56 56"><path d="M28 3l7 16 17 2-13 12 4 17-15-9-15 9 4-17L4 21l17-2z" fill="#f472b6" stroke="#111" stroke-width="3" stroke-linejoin="round"/><circle cx="28" cy="28" r="4" fill="#fff"/></svg>');
  var PAUSE_AFTER_SPEECH_MS = 450, SILENCE_MS = 30000, ECHO_MS = 5000;
  /** A cue this close to its end is let finish before the reply; any further off, the reply cuts it. */
  var CUE_FINISH_MS = 300;
  /** After the level detector hears a voice over Crundi, one new word is enough to cut in, for this long. */
  var HINT_MS = 1500;
  /** What is kept of the microphone while Crundi speaks, to send when the owner cuts in. */
  var PREROLL_MS = 1300;
  /** Sent from this long before the owner's voice rose over Cru's (a soft first syllable). */
  var LEAD_MS = 600;
  /** The owner's voice is looked at over this much of the latest microphone (16 kHz samples). */
  var VOICE_WINDOW = 6400;

  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function words(t) { return String(t || '').toLowerCase().split(/[^\p{L}\p{N}']+/u).filter(Boolean); }
  /** Heard back: mostly Crundi's own words (the same rule as the phone's Speech.isEcho). */
  function isEcho(heard, said) {
    var h = words(heard), s = words(said);
    if (h.length < 2) return h.length === 1 && s.indexOf(h[0]) >= 0 && s.length <= 3;
    var set = {}; s.forEach(function (w) { set[w] = 1; });
    return h.filter(function (w) { return set[w]; }).length / h.length >= 0.6;
  }
  var FILLER = { um: 1, uh: 1, erm: 1, er: 1, hmm: 1, mm: 1, mhm: 1, ah: 1, oh: 1 };
  var STOP_WORDS = { stop: 1, wait: 1, cancel: 1, enough: 1, quiet: 1, pause: 1, hold: 1, no: 1, cru: 1, crew: 1, sorry: 1, actually: 1, hang: 1 };
  /**
   * [heard] while Crundi says [said] is the owner talking over it (the phone's
   * Speech.talksOver): not an echo, at least [min] (default 2) words that
   * aren't "um", one of them not Crundi's own; or one word like "stop" or "wait".
   */
  function talksOver(heard, said, min) {
    var h = words(heard).filter(function (w) { return !FILLER[w]; });
    if (!h.length || (said && isEcho(heard, said))) return false;
    var s = {}; words(said).forEach(function (w) { s[w] = 1; });
    var fresh = h.filter(function (w) { return !s[w]; });
    return (h.length >= (min || 2) && fresh.length > 0) || fresh.some(function (w) { return STOP_WORDS[w]; });
  }
  /** Only, or ending with, "scratch that" / "never mind" / "ignore that" (not "cancel": that answers Cru's questions). The phone's Speech.isDiscard. */
  var DISCARD = [['scratch', 'that'], ['never', 'mind'], ['nevermind'], ['ignore', 'that']];
  function isDiscard(t) {
    var w = words(t);
    return DISCARD.some(function (p) { return w.length >= p.length && p.every(function (x, i) { return w[w.length - p.length + i] === x; }); });
  }
  /** What a cancelled turn says: [acted] what it had already done ([{ what }] or strings). */
  function cancelledNotice(acted) {
    var a = (acted || []).map(function (x) { return typeof x === 'string' ? x : (x && x.what) || ''; }).filter(Boolean);
    return a.length ? 'Cancelled. Already done: ' + a.join('; ') + '.' : 'Cancelled.';
  }
  /** The cues when the server has none to offer (an older server): said with the browser's voice only. */
  var CUE_TEXTS = ['One moment, Sir.', 'Let me check.', 'On it, Sir.', 'Just a moment.', 'Looking now, Sir.', 'Right away, Sir.', 'Bear with me, Sir.', 'Let me see.'];
  /** One of [n] at random, never [last] (when there is a choice). */
  function pickCue(n, last, rnd) {
    if (n <= 0) return -1;
    if (n === 1) return 0;
    var i = Math.floor((rnd || Math.random)() * (n - 1));
    return last >= 0 && i >= last ? i + 1 : i;
  }

  /**
   * The share of a clip's loud 30 ms frames that are voiced: a clear pitch
   * between 70 and 400 Hz at 16 kHz (app/voice-wake/enroll.js voicedShare,
   * the phone's CruWake.voicedShare). Speech has it; a cough or a clap hardly.
   */
  function voicedShare(clip) {
    var N = 480, H = 240, peak = 0, i, k;
    for (i = 0; i + N <= clip.length; i += H) { var e0 = 0; for (k = 0; k < N; k++) e0 += clip[i + k] * clip[i + k]; peak = Math.max(peak, e0); }
    if (!peak) return 0;
    var loud = 0, voiced = 0;
    for (i = 0; i + N <= clip.length; i += H) {
      var e = 0; for (k = 0; k < N; k++) e += clip[i + k] * clip[i + k];
      if (e < peak * 0.05) continue;
      loud++;
      var best = 0;
      for (var lag = 40; lag <= 228; lag++) {
        var c = 0, e1 = 0, e2 = 0;
        for (k = 0; k + lag < N; k++) { var a = clip[i + k], b = clip[i + k + lag]; c += a * b; e1 += a * a; e2 += b * b; }
        var r = c / Math.sqrt((e1 * e2) || 1);
        if (r > best) best = r;
      }
      if (best > 0.45) voiced++;
    }
    return loud ? voiced / loud : 0;
  }

  /**
   * Is it the owner talking over Crundi? Decided here, from the microphone
   * alone (the phone's OwnerGate has the same rule). Levels are 0..1 on a
   * square-root scale (the mic's and the playback's alike).
   *
   * With Crundi's playback level known (its streamed voice, a cue clip),
   * how much of it comes back through the mic is learnt as it plays (falls
   * fast, rises slowly: the owner's voice hardly moves it), and only a voice
   * [overEcho] times louder than that echo counts. With it unknown (the
   * browser's own voice) the bar is the loudest of the last two seconds,
   * and high until there are some. Either way: held for [holdMs], and speech
   * (the speech detector, createVad: a door, a cough, music or a fan is not).
   */
  function createGate(o) {
    o = o || {};
    var holdMs = o.holdMs || 300, floor = 0.03, overNoise = 3.2, overEcho = 2, unknownOver = 1.6, unknownStart = 0.45;
    var est = 0.6, noise = 0.01, loud = 0, recent = [0, 0, 0, 0], hist = [], run = [];
    function pct90(a) { if (!a.length) return 0; var b = a.slice().sort(function (x, y) { return x - y; }); return b[Math.min(b.length - 1, Math.floor(b.length * 0.9))]; }
    return {
      /** Listening (nothing playing): how loud the room is. */
      learn: function (level) { noise = Math.min(0.2, Math.max(0.002, noise * 0.95 + level * 0.05)); },
      /** Crundi starts to play: count afresh (the echo learnt is kept). */
      start: function () { loud = 0; recent = [0, 0, 0, 0]; hist = []; run = []; },
      /** One stretch of microphone: [play] Crundi's level now (null: unknown); speech() true when it is speech (heardSpeech). True: it is him. */
      hear: function (level, play, ms, speech) {
        var gate;
        if (play != null) {
          recent.shift(); recent.push(play);
          var P = Math.max.apply(null, recent);
          // Learnt only while Crundi plays steadily (the mic lags the playback a little).
          if (P > 0.05 && Math.min.apply(null, recent) >= P * 0.5) { var r = level / P; est = Math.min(3, Math.max(0.02, r < est ? est + (r - est) * 0.3 : est + (r - est) * 0.01)); }
          gate = Math.max(floor, noise * overNoise, est * Math.max(P, 0.05) * overEcho + 0.03);
        } else {
          gate = Math.max(floor, noise * overNoise, pct90(hist) * unknownOver);
          if (hist.length < 6) gate = Math.max(gate, unknownStart);
        }
        if (level >= gate) { loud += ms; run.push(level); }
        else {
          // A short burst (a loud syllable of Crundi's) joins what the echo sounds like.
          if (play == null) { hist = hist.concat(run, [level]).slice(-24); }
          loud = 0; run = [];
        }
        if (loud < holdMs) return false;
        return !speech || !!speech();
      },
      /** How long it has been loud: his words began about then. */
      get loudMs() { return loud; },
      get echo() { return est; },
      get noise() { return noise; },
    };
  }

  // ─── The speech detector: Silero VAD v5 (MIT), run here ───
  /** Speech starts at this probability and lasts until it falls below the second (Silero's own defaults). */
  var VAD_ON = 0.5, VAD_OFF = 0.35;
  /** Barge-in needs this much unbroken speech: a door, a cough, music or a fan never gets there. */
  var SPEECH_MS = 250;
  /** Frames (32 ms) it runs before it is trusted: a sound out of nothing reads as speech for a moment. */
  var VAD_WARM = 30;
  /**
   * Speech rises and falls syllable by syllable; a hum or a held chord that
   * the detector takes for speech as it starts does not. Within the run of
   * speech (its first VAD_SKIP frames aside: the sound's own onset) the
   * loudest and quietest frames must be this far apart.
   */
  var SPEECH_SWING_DB = 10, VAD_SKIP = 3;
  /** One frame: 512 new samples at 16 kHz (32 ms), after 64 of the last frame's. */
  var VAD_FRAME = 512, VAD_CTX = 64;
  /** How many weights the file holds. */
  var VAD_WEIGHTS = 243073;

  /**
   * The weights file (app/vendor/silero-vad-16k.bin, made by
   * scripts/make-vad-weights.py): "SVAD", version 1, float16 weights.
   * The phone's SpeechDetector.kt reads the same file. Null when it is not that.
   */
  function parseVad(buf) {
    var dv = new DataView(buf);
    if (buf.byteLength !== 8 + 2 * VAD_WEIGHTS || dv.getUint32(0, false) !== 0x53564144 || dv.getUint32(4, true) !== 1) return null;
    var at = 8;
    function take(n) {
      var out = new Float32Array(n);
      for (var i = 0; i < n; i++, at += 2) {
        var h = dv.getUint16(at, true), s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, f = h & 1023;
        out[i] = e === 0 ? s * f * 5.960464477539063e-8 : e === 31 ? (f ? NaN : s * Infinity) : s * Math.pow(2, e - 15) * (1 + f / 1024);
      }
      return out;
    }
    var shapes = [[128, 129], [64, 128], [64, 64], [128, 64]], enc = [];
    for (var k = 0; k < 4; k++) enc.push({ o: shapes[k][0], c: shapes[k][1], s: k === 1 || k === 2 ? 2 : 1, w: take(shapes[k][0] * shapes[k][1] * 3), b: take(shapes[k][0]) });
    var W = { enc: enc, wih: take(512 * 128), whh: take(512 * 128), bl: take(512), wo: take(128), bo: take(1)[0] };
    return W;
  }

  var VAD_COS = null, VAD_SIN = null;
  /** The STFT of the model: a periodic Hann window, 256 points, bins 0..128. */
  function vadTables() {
    if (VAD_COS) return;
    VAD_COS = new Float32Array(129 * 256); VAD_SIN = new Float32Array(129 * 256);
    for (var k = 0; k < 129; k++) for (var n = 0; n < 256; n++) {
      var w = 0.5 - 0.5 * Math.cos(2 * Math.PI * n / 256), a = 2 * Math.PI * k * n / 256;
      VAD_COS[k * 256 + n] = Math.cos(a) * w; VAD_SIN[k * 256 + n] = Math.sin(a) * w;
    }
  }
  function sigm(x) { return 1 / (1 + Math.exp(-x)); }
  /** 1-D convolution, kernel 3, padding 1: [x] is c*T (channel-major); returns o*To. */
  function vadConv(L, x, T) {
    var To = Math.floor((T - 1) / L.s) + 1, out = new Float32Array(L.o * To);
    for (var o = 0; o < L.o; o++) for (var t = 0; t < To; t++) {
      var sum = L.b[o], t0 = t * L.s - 1;
      for (var c = 0; c < L.c; c++) {
        var wi = (o * L.c + c) * 3, xi = c * T;
        for (var k = 0; k < 3; k++) { var tt = t0 + k; if (tt >= 0 && tt < T) sum += L.w[wi + k] * x[xi + tt]; }
      }
      out[o * To + t] = sum > 0 ? sum : 0;
    }
    return { x: out, T: To };
  }

  /**
   * A streaming speech detector over 16 kHz audio. push() it the microphone
   * as it comes; [prob] is the latest frame's speech probability, [speech]
   * whether it is speech now (with hysteresis), [speechMs] how long it has
   * been speech without a break, [talking] true once that is someone
   * talking (SPEECH_MS of it, with speech's rise and fall). It hears any
   * voice: Cru's own echo is kept out by the gate's level rule, not here.
   */
  function createVad(W) {
    vadTables();
    var buf = new Float32Array(VAD_CTX + VAD_FRAME), fill = VAD_CTX, h = new Float32Array(128), c = new Float32Array(128);
    var xp = new Float32Array(640), mag = new Float32Array(129 * 4), g = new Float32Array(512);
    var me = { prob: 0, speech: false, speechMs: 0, frames: 0, talking: false }, db = new Float32Array(64);
    function frame() {
      var en = 0;
      for (var a = VAD_CTX; a < buf.length; a++) en += buf[a] * buf[a];
      db[me.frames % 64] = 10 * Math.log10(en / VAD_FRAME + 1e-10);
      for (var i = 0; i < 576; i++) xp[i] = buf[i];
      for (var j = 0; j < 64; j++) xp[576 + j] = buf[574 - j];   // reflect
      for (var t = 0; t < 4; t++) for (var k = 0; k < 129; k++) {
        var re = 0, im = 0, base = k * 256, off = t * 128;
        for (var n = 0; n < 256; n++) { var v = xp[off + n]; re += VAD_COS[base + n] * v; im += VAD_SIN[base + n] * v; }
        mag[k * 4 + t] = Math.sqrt(re * re + im * im);
      }
      var e = { x: mag, T: 4 };
      for (var l = 0; l < 4; l++) e = vadConv(W.enc[l], e.x, e.T);
      var x = e.x;   // 128 x 1
      for (var r = 0; r < 512; r++) {
        var s = W.bl[r], wi = r * 128;
        for (var q = 0; q < 128; q++) s += W.wih[wi + q] * x[q] + W.whh[wi + q] * h[q];
        g[r] = s;
      }
      var out = W.bo;
      for (var u = 0; u < 128; u++) {
        c[u] = sigm(g[128 + u]) * c[u] + sigm(g[u]) * Math.tanh(g[256 + u]);
        h[u] = sigm(g[384 + u]) * Math.tanh(c[u]);
        if (h[u] > 0) out += h[u] * W.wo[u];
      }
      var p = sigm(out);
      me.prob = p; me.frames++;
      me.speech = me.speech ? p >= VAD_OFF : p >= VAD_ON;
      me.speechMs = me.speech ? me.speechMs + 32 : 0;
      // Talking: speech long enough, and rising and falling as speech does.
      var run = Math.min(64, me.speechMs / 32), lo = Infinity, hi = -Infinity;
      for (var y = 0; y < run - VAD_SKIP; y++) { var d = db[(me.frames - 1 - y + 64) % 64]; if (d < lo) lo = d; if (d > hi) hi = d; }
      me.talking = me.speechMs >= SPEECH_MS && run - VAD_SKIP >= 5 && hi - lo >= SPEECH_SWING_DB;
      for (var z = 0; z < VAD_CTX; z++) buf[z] = buf[VAD_FRAME + z];
      fill = VAD_CTX;
    }
    /** [pcm]: 16 kHz samples, Int16Array or Float32Array (-1..1). */
    me.push = function (pcm) {
      var scale = pcm.BYTES_PER_ELEMENT === 2 ? 1 / 32768 : 1;
      for (var i = 0; i < pcm.length; i++) { buf[fill++] = pcm[i] * scale; if (fill === buf.length) frame(); }
    };
    me.reset = function () { buf.fill(0); fill = VAD_CTX; h.fill(0); c.fill(0); db.fill(0); me.prob = 0; me.speech = false; me.speechMs = 0; me.talking = false; };
    return me;
  }

  /**
   * The microphone level to draw: [level] only while the speech detector
   * hears someone talking (its [talking], as barge-in), and SHOWN_TAIL_MS after (a word's end is not cut); 0 for
   * noise and until the detector has warmed up. With no detector to be had
   * ([none]: the weights could not load) the level as it is. [st] keeps when
   * speech was last heard. The phone's SpeechCheck.shown has the same rule.
   */
  var SHOWN_TAIL_MS = 300;
  function shownLevel(vad, none, level, now, st) {
    if (!vad) return none ? level : 0;
    if (vad.frames < VAD_WARM) return 0;
    // Someone talking, as barge-in decides it (speech that rises and falls): a hum or music read as speech for a moment never counts.
    // Its own time (shownAt): the detector also hears Cru's own cues and the room, so it must never be taken for
    // "he is talking", which holds Cru's answer (18 Dec, the owner: a reply held for ever, the screen on Thinking).
    if (vad.talking) st.shownAt = now;
    return now - (st.shownAt || -1e12) < SHOWN_TAIL_MS ? level : 0;
  }

  /** The weights, fetched once per page. Resolves to null when they cannot be had (the voicing check stands in). */
  var vadWeights = null;
  function loadVad() {
    if (!vadWeights) {
      vadWeights = (typeof fetch === 'function' ? fetch('/vendor/silero-vad-16k.bin') : Promise.reject(new Error('no fetch')))
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })
        .then(parseVad)
        .catch(function () { vadWeights = null; return null; });
    }
    return vadWeights;
  }

  /** The last [maxMs] of microphone chunks, to send when the owner cuts in. */
  function createPreroll(maxMs) {
    var q = [], total = 0;
    return {
      push: function (chunk, ms) { q.push({ c: chunk, ms: ms }); total += ms; while (q.length > 1 && total - q[0].ms >= maxMs) total -= q.shift().ms; },
      /** Oldest first; [lastMs]: only about that much of the latest (what came before was not him). */
      drain: function (lastMs) {
        var keep = q;
        if (lastMs != null) { var t = 0, i = q.length; while (i > 0 && t < lastMs) { i--; t += q[i].ms; } keep = q.slice(i); }
        var out = keep.map(function (x) { return x.c; }); q = []; total = 0; return out;
      },
      clear: function () { q = []; total = 0; },
      get ms() { return total; },
    };
  }

  /** Opus at a speech-friendly bitrate for the loopback (it never leaves the machine). */
  function richOpus(sdp) {
    var m = /a=rtpmap:(\d+) opus\/48000/i.exec(sdp || '');
    if (!m) return sdp;
    var re = new RegExp('(a=fmtp:' + m[1] + ' [^\r\n]*)');
    return re.test(sdp) ? sdp.replace(re, function (l) { return /maxaveragebitrate/.test(l) ? l : l + ';maxaveragebitrate=96000'; }) : sdp;
  }

  /**
   * Crundi's voice through WebRTC inside the page: two connections joined to
   * each other here (no server, no STUN), the sound played from the second's
   * remote stream in an <audio>. That is what Chrome's echo canceller listens
   * to as the far end, so it takes Crundi out of the microphone. Resolves to
   * { dest, close } with dest the node to play into; rejects (play directly
   * instead) without WebRTC, or when it isn't connected in [timeoutMs].
   */
  function makeLoopback(ctx, W, timeoutMs) {
    W = W || window;
    return new Promise(function (resolve, reject) {
      if (!W.RTCPeerConnection || !ctx || !ctx.createMediaStreamDestination) { reject(new Error('no WebRTC here')); return; }
      var a = null, b = null, el = null, done = false, playing = false, joined = false, dest = null;
      var lb = { close: function () { try { a && a.close(); } catch (e) { /* gone */ } try { b && b.close(); } catch (e) { /* gone */ } try { if (el) { el.pause(); el.srcObject = null; } } catch (e) { /* gone */ } }, onlost: null };
      var timer = setTimeout(function () { fail(new Error('the loopback did not connect')); }, timeoutMs || 3000);
      function fail(e) { if (done) { if (lb.onlost) lb.onlost(e); return; } done = true; clearTimeout(timer); lb.close(); reject(e); }
      function ready() { if (done || !playing || !joined) return; done = true; clearTimeout(timer); lb.dest = dest; resolve(lb); }
      try {
        dest = ctx.createMediaStreamDestination();
        a = new W.RTCPeerConnection({ iceServers: [] }); b = new W.RTCPeerConnection({ iceServers: [] });
        a.onicecandidate = function (e) { if (e.candidate) Promise.resolve(b.addIceCandidate(e.candidate)).catch(function () { /* the next one */ }); };
        b.onicecandidate = function (e) { if (e.candidate) Promise.resolve(a.addIceCandidate(e.candidate)).catch(function () { /* the next one */ }); };
        b.oniceconnectionstatechange = function () {
          var st = b.iceConnectionState;
          if (st === 'connected' || st === 'completed') { joined = true; ready(); }
          else if (st === 'failed' || st === 'closed' || st === 'disconnected') fail(new Error('the loopback ' + st));
        };
        b.ontrack = function (e) {
          el = new W.Audio(); el.autoplay = true;
          el.srcObject = (e.streams && e.streams[0]) || new W.MediaStream([e.track]);
          Promise.resolve(el.play()).then(function () { playing = true; ready(); }, fail);
        };
        dest.stream.getAudioTracks().forEach(function (t) { a.addTrack(t, dest.stream); });
        Promise.resolve(a.createOffer())
          .then(function (o) { return a.setLocalDescription({ type: o.type, sdp: richOpus(o.sdp) }); })
          .then(function () { return b.setRemoteDescription(a.localDescription); })
          .then(function () { return b.createAnswer(); })
          .then(function (ans) { return b.setLocalDescription({ type: ans.type, sdp: richOpus(ans.sdp) }); })
          .then(function () { return a.setRemoteDescription(b.localDescription); })
          .catch(fail);
      } catch (e) { fail(e); }
    });
  }

  var S = null;   // the open session

  /**
   * Hand-over with a chat's voice mode (claude-chat.js): 'crundi-voice-open'
   * on window as the screen opens (before it asks for the microphone), so a
   * chat listening lets go of it and pauses; 'crundi-voice-close' when it
   * closes, so that chat carries on.
   */
  function announce(name, detail) {
    try { window.dispatchEvent(new CustomEvent(name, { detail: detail || {} })); } catch (e) { /* an old browser: nobody listens */ }
  }

  // ─── Cru's frame: one root drawn into the host the page gives it (D1) ───
  var FORMS = { float: 1, dock: 1, phone: 1 };
  function phoneWidth() { try { return !!(window.matchMedia && window.matchMedia('(max-width: 640px)').matches); } catch (e) { return false; } }
  /** The form asked for, or (an older caller, with no host) the phone under 641 wide, else floating. */
  function formOf(opts) { return opts && FORMS[opts.form] ? opts.form : phoneWidth() ? 'phone' : 'float'; }
  /** The element Cru draws into, if the page gave one (an older page's opts.host is its address, a string: no element). */
  function hostEl(h) { return h && h.nodeType === 1 ? h : null; }
  function icon(name, cls) { return window.CrundiDS && window.CrundiDS.ic ? window.CrundiDS.ic(name, cls) : ''; }
  /** The mark (the head), [px] square; its gradient and mask ids are its own, its colours the brand tokens (--brand-1, --brand-2, --brand-warm). */
  var headSeq = 0;
  function headMark() {
    var n = ++headSeq, g = 'crvhg' + n, m = 'crvhm' + n;
    return '<svg viewBox="0 0 96 96" aria-hidden="true"><defs><linearGradient id="' + g + '" gradientUnits="userSpaceOnUse" x1="14" y1="14" x2="82" y2="82"><stop offset="0" style="stop-color:var(--brand-1)"/><stop offset="1" style="stop-color:var(--brand-2)"/></linearGradient>' +
      '<mask id="' + m + '"><rect width="96" height="96" fill="#fff"/><rect x="32" y="43" width="10.5" height="18" rx="5.2" fill="#000"/><rect x="53.5" y="43" width="10.5" height="18" rx="5.2" fill="#000"/></mask></defs>' +
      '<path d="M48 27V17" fill="none" stroke-linecap="round" style="stroke:var(--brand-warm)" stroke-width="5.5"/><circle cx="48" cy="13" r="6.5" style="fill:var(--brand-warm)"/><rect x="11" y="26" width="74" height="57" rx="23" fill="url(#' + g + ')" mask="url(#' + m + ')"/></svg>';
  }

  // ─── The draft (C1, D4): what was typed to Cru, kept on this device until it is sent ───
  var DRAFT_KEY = 'crundi_cru_draft';
  function draftGet() { try { var d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); return d && typeof d.v === 'string' ? d.v : ''; } catch (e) { return ''; } }
  function draftPut(v) {
    try { if (v) localStorage.setItem(DRAFT_KEY, JSON.stringify({ v: String(v), t: Date.now() })); else localStorage.removeItem(DRAFT_KEY); } catch (e) { /* private mode: not kept */ }
  }
  /** The field's text changed (typed, dropped in, shared, sent): kept, unless this is the kid screen. */
  function draftSave() { if (!S || S.kid) return; var inp = S.ov.querySelector('.crv-type'); draftPut(inp ? inp.value : ''); }

  function markup() {
    return '<button type="button" class="crv-back" title="Back" aria-label="Back">' + icon('arrow-left') + '</button>' +
      '<div class="crv-head"><span class="crv-mark">' + headMark() + '</span><span class="crv-name">Cru</span>' +
      '<span class="crv-state"><i class="crv-state__dot"></i><span class="crv-state__w crv-st">Waking</span></span><span class="crv-sp"></span>' +
      // The chat view's usage (the owner, 18 Dec): the field's two rings straightened into two bars, week over five hours.
      '<button type="button" class="crv-ubars" hidden><svg class="crv-ubars__s" aria-hidden="true"></svg></button>' +
      // Admin mode (O10): the shield in --bad; hover or a tap says what it means.
      '<span class="crv-admin" hidden role="button" tabindex="0" aria-label="Admin mode is on" title="Admin mode is on: Cru can run any command. Turn it off in Settings, or say: admin mode off">' + icon('shield') + '<span class="crv-tip">Admin mode is on: Cru can run any command on the server. Turn it off in Settings, or say "admin mode off".</span></span>' +
      // Her voice off on this device (the switch is in the menu): seen without opening it.
      '<span class="crv-voff" hidden role="img" aria-label="Cru\'s voice is off" title="Cru\'s voice is off: she answers in writing. Turn it on in the menu">' + icon('volume-x', 'mic-off') + '</span>' +
      '<button type="button" class="ds-btn ds-btn--sm crv-fullx" hidden title="Back to the normal view">' + icon('minimize') + '<span>Normal view</span></button>' +
      '<button type="button" class="ds-ib crv-dockb" hidden></button>' +
      '<button type="button" class="ds-ib crv-menub" title="More" aria-label="More" aria-haspopup="menu" aria-expanded="false">' + icon('more') + '</button>' +
      '<button type="button" class="ds-ib crv-close" title="Close (Esc)" aria-label="Close">' + icon('x') + '</button>' +
      '<button type="button" class="ds-ib crv-lock" title="Grown-ups" aria-label="Grown-ups">' + icon('lock') + '</button></div><div class="crv-kidnote"></div>' +
      '<div class="crv-confirm" hidden><span class="crv-confirm__t">Compact Cru\'s conversation? It carries on from a summary; its notebook and memory search keep everything.</span><button type="button" class="ds-btn ds-btn--sm ds-btn--primary yes">Compact</button><button type="button" class="ds-btn ds-btn--sm ds-btn--ghost no">Cancel</button></div>' +
      '<div class="crv-field"><canvas aria-hidden="true"></canvas><div class="crv-cells" aria-hidden="true"></div>' +
      '<button type="button" class="crv-disc"><svg class="crv-rings" viewBox="0 0 104 104" aria-hidden="true"></svg><span class="crv-disc__mark">' + headMark() + '</span></button></div>' +
      '<div class="crv-scr"><div class="crv-scr-h"><span class="crv-scr-t"></span>' +
      '<button type="button" class="ds-ib crv-scr-min" title="Fold the panel" aria-label="Fold the panel">' + icon('chevron-up') + '</button>' +
      '<button type="button" class="ds-ib crv-scr-full" title="Full view: Cru\'s screen over the whole area" aria-label="Full view">' + icon('maximize') + '</button>' +
      '<button type="button" class="ds-ib crv-scr-x" title="Close the panel" aria-label="Close the panel">' + icon('x') + '</button></div>' +
      '<div class="crv-scr-b"></div><button type="button" class="crv-talk">Talk to Cru</button></div>' +
      '<div class="crv-chat"><button type="button" class="ds-btn ds-btn--sm ds-btn--ghost crv-more" hidden>Earlier messages</button><div class="crv-msgs"></div></div>' +
      '<div class="crv-words"><div class="crv-heard"><span class="crv-ht"></span><button type="button" class="ds-ib ds-ib--row crv-cx" hidden title="Cancel what I said" aria-label="Cancel what I said">' + icon('x') + '</button></div>' +
      '<div class="crv-q" hidden></div><div class="crv-reply"></div><div class="crv-over" hidden><button type="button" class="ds-btn ds-btn--sm ds-btn--ghost crv-overb">' + icon('message-square') + '<span>Chat view</span></button></div>' +
      '<div class="crv-detail" hidden></div><div class="crv-yesno" hidden><span class="crv-yesno__t">Say yes or no</span><button type="button" class="ds-btn ds-btn--sm crv-yn" data-yn="Yes, go ahead.">Yes</button><button type="button" class="ds-btn ds-btn--sm crv-yn" data-yn="No, don\'t.">No</button></div><div class="crv-note" hidden></div><div class="crv-again" hidden><button type="button" class="ds-btn ds-btn--sm crv-resend">Resend</button></div></div>' +
      '<div class="crv-hint"><span class="crv-hint__w">Say <kbd class="ds-kbd">Hey Cru</kbd>, or hold the mic<span class="crv-hint__ptt" hidden> or <span class="crv-pttk">' + keycaps(label()) + '</span></span> to talk</span><span class="crv-hint__hold" hidden></span></div>' +
      '<button type="button" class="crv-fs">Full screen</button>' +
      '<div class="crv-att" hidden></div><input class="crv-file" type="file" multiple hidden>' +
      '<div class="crv-bot"><div class="crv-bl">' +
      '<button type="button" class="ds-ib crv-ib crv-voiceb" title="Back to voice" aria-label="Back to voice">' + icon('mic') + '</button>' +
      '<button type="button" class="ds-ib crv-ib crv-attb" title="Attach a file, photo or video (or drop it here)" aria-label="Attach">' + icon('paperclip') + '</button>' +
      '<button type="button" class="ds-ib crv-ib crv-kbb" title="Type to Cru" aria-label="Type to Cru">' + icon('keyboard') + '</button></div>' +
      '<div class="ds-field crv-typebox"><textarea class="ds-field__input crv-type" rows="1" placeholder="Type to Cru" aria-label="Type to Cru"></textarea>' +
      '<button type="button" class="ds-ib crv-send" title="Send" aria-label="Send">' + icon('send') + '</button></div>' +
      '<button type="button" class="crv-mic" aria-label="Talk"><span class="crv-mic__r crv-mic__r2"></span><span class="crv-mic__r crv-mic__r1"></span>' + icon('mic') + '</button>' +
      '<div class="crv-br"><button type="button" class="ds-ib crv-ib crv-chatb" title="Chat view" aria-label="Chat view" aria-pressed="false">' + icon('message-square') + '</button>' +
      '<button type="button" class="ds-ib crv-ib crv-sleepb" title="Stop listening: the mic sleeps until Hey Cru or a tap on the mic" aria-label="Stop listening">' + icon('mic-off') + '</button>' +
      '<button type="button" class="ds-ib crv-mute" title="Mute the microphone" aria-label="Mute the microphone">' + icon('mic') + '</button></div></div>';
  }

  /** The root in its host, in its form: classes, the dock button, the hint, and the field drawn afresh. */
  function placeRoot(s, host, form, why) {
    var ov = s.ov;
    if (s.host && s.host !== host) { delete s.host.dataset.screen; delete s.host.dataset.form; delete s.host.dataset.why; }
    s.form = form; s.host = host || null; s.why = why || '';
    ['float', 'dock', 'phone'].forEach(function (f) { ov.classList.toggle('crv--' + f, f === form); });
    ov.classList.toggle('crv--layer', !s.host);
    // A page that frames the phone form draws Back itself: Cru keeps its header 56 in and draws none.
    var back = ov.querySelector('.crv-back'); if (back) back.hidden = !!s.host;
    // The phone has no close (Back, or the system's, leaves): the button is out of the header there, back in elsewhere.
    if (!s.closeBtn) s.closeBtn = ov.querySelector('.crv-close');
    var cx = s.closeBtn, lock = ov.querySelector('.crv-lock');
    if (cx && form === 'phone') { if (cx.parentNode) cx.remove(); }
    else if (cx && !cx.parentNode && lock) lock.parentNode.insertBefore(cx, lock);
    if (s.host) { if (ov.parentNode !== s.host) s.host.appendChild(ov); }
    else if (ov.parentNode !== document.body) document.body.appendChild(ov);
    screenMark(s);
    dockButton(s);
    var ptt = ov.querySelector('.crv-hint__ptt'); if (ptt) ptt.hidden = form === 'phone' || s.kid;
    if (form === 'dock' && s.chatTop !== undefined) renderChat(true);
  }
  /** The host's data-screen: 'on' while Cru shows a screen, 'full' in its full view, '' without one (the page's frame grows by CSS). */
  function screenMark(s) {
    if (!s.host) return;
    // The form and its reason too, for the page's CSS and its checks: data-form, data-why.
    s.host.dataset.form = s.form; s.host.dataset.why = s.why || '';
    var v = s.screen ? (s.screen.full && !s.kid ? 'full' : 'on') : '';
    if (s.host.dataset.screen !== v) s.host.dataset.screen = v;
  }
  /** The header's dock button (desktop forms, when the page can dock): "Dock as a side panel" or "Float", unavailable with why. */
  function dockButton(s) {
    var b = s.ov.querySelector('.crv-dockb');
    if (!b) return;
    var can = !!s.opts.onDock && s.form !== 'phone' && !s.kid;
    b.hidden = !can;
    if (!can) return;
    var docked = s.form === 'dock', narrow = s.why === 'narrow' || s.why === 'browser';
    var t = docked ? 'Float' : narrow ? (s.why === 'browser' ? 'Too narrow to dock beside the browser' : 'Too narrow to dock') : 'Dock as a side panel';
    b.innerHTML = icon(docked ? 'float' : 'dock');
    b.title = t; b.setAttribute('aria-label', docked ? 'Float' : 'Dock as a side panel');
    b.setAttribute('aria-disabled', !docked && narrow ? 'true' : 'false');
  }

  function open(opts) {
    if (S) return;
    opts = opts || {};
    announce('crundi-voice-open', { how: opts.how || '', form: opts.kid ? 'kid' : formOf(opts) });
    // (Kid mode announces 'kid', no form of the page's: the page frames nothing; the kid screen is Cru's own, the whole window.)
    var kid = !!opts.kid;
    // Kid mode is the whole window whatever the page asks: never a frame of the workbench's.
    var form = kid ? 'phone' : formOf(opts), host = kid ? null : hostEl(opts.host);
    if (kid) kidCss();
    var ov = el('div', 'ds crv cv-ov');
    ov.innerHTML = markup();
    var q = function (s) { return ov.querySelector(s); };
    var draft = kid ? '' : draftGet();
    S = {
      opts: opts, ov: ov, phase: 'start', heard: '', asked: '', reply: '', detail: '', notice: '', question: '', pending: '', reports: [],
      lastSaid: '', saidUntil: 0, quietSince: Date.now(), streaming: true, speaking: false,
      // live: the server drops Crundi's own words, so the stream stays on while it speaks (barge-in).
      // cancellable: the × by his words (the server's 'voice-cancel'; this page comes from that server). turn: numbers each question.
      cancellable: !(opts.capabilities && opts.capabilities.indexOf && opts.capabilities.indexOf('voice-cancel') < 0), turn: 0,
      live: false, hintAt: 0, cues: [], cueDevice: false, cueLast: -1, cue: null,
      // held: Crundi is talking (or just was): the mic goes to the local gate and the pre-roll, not the server.
      held: false, gate: createGate(), preroll: createPreroll(PREROLL_MS), ring: new Float32Array(VOICE_WINDOW), ringAt: 0, unknownVoice: false, route: 'direct',
      mic: 0, voice: 0, lvl: 0, t: 0, spin: 0, lastMs: 0,
      noise: 0.01, echo: 0.6, loudFor: 0, spokeFor: 0, recent: [0, 0, 0, 0], settings: null, caps: {},
      cells: [], usage: null, raf: 0, timer: 0,
      // The socket to the server (openLink): tries since it was lost, the one timer, down (lost), miss (news may have been missed).
      lk: { n: 0, timer: 0, down: false, miss: false, lostAt: 0, upAt: 0, at: 0, heardAt: 0 }, openedAt: Date.now(),
      // How it was opened: 'click' (stays), 'hover' (goes when the pointer leaves, if idle), 'ptt' (push to talk).
      how: opts.how || 'click', ptt: opts.how === 'ptt',
      // Kid mode: the child's screen (locked; only the PIN leaves it). screen: Cru's live panel.
      kid: kid, screen: null, video: createVideoGate(), sayAt: 0,
      // voiceOff: Cru's voice muted on this device. lastTyped: the owner's last message was typed, so what
      // Cru says unprompted (news, a wake-up, a report) is shown, not said, until he speaks again. Both kept.
      voiceOff: quietPref(), lastTyped: typedPref(),
      // Keyboard mode chosen last time on this device, or text typed and not sent (the draft): from the first moment.
      kb: (kbPref() || !!draft) && !kid,
      // The turns' opened workings and steps (this session only; every turn starts closed).
      openW: {}, openStep: {},
      // The replies' written details opened (this session only; every one starts folded).
      openD: {},
    };
    // Where focus was (the mark, as a rule): it goes back there when Cru closes (D16).
    S.focusBack = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
    placeRoot(S, host, form, opts.formWhy);
    // The parent's kid mode note (the page's: crundi-kid.js), seen in the phone form, where Cru covers the page's own card.
    if (!kid && opts.kidNote) { try { S.noteOff = opts.kidNote(q('.crv-kidnote')); } catch (x) { /* the page's own */ } }
    // Without a page's frame (a layer, floating or phone) Cru is its own dialog.
    if (!host && !kid) { ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', 'Cru'); }
    // Its own entrance only as a layer: a page's frame has its own.
    if (!host && (form === 'float' || form === 'phone')) ov.classList.add('is-in');
    ov.addEventListener('animationend', function (e) { if (e.target === ov) ov.classList.remove('is-in'); });
    ov.classList.toggle('quiet', S.voiceOff && !S.kid); quietButton();
    if (S.kb) { ov.classList.add('kb'); kbButton(); }
    if (S.kid) ov.classList.add('kid');
    if (draft) { var inp0 = q('.crv-type'); inp0.value = draft; growType(inp0); }
    watchChatScroll(S);
    watchField(S);
    ov.addEventListener('mouseenter', function () { if (S) clearTimeout(S.leaveTimer); });
    ov.addEventListener('mouseleave', function () { if (S) maybeLeave(); });
    ov.addEventListener('pointerdown', function () { if (S && S.how === 'hover') S.how = 'click'; });
    S.closeBtn.onclick = function (e) { e.stopPropagation(); close(); };
    q('.crv-back').onclick = function (e) { e.stopPropagation(); close(); };
    q('.crv-dockb').onclick = function (e) {
      e.stopPropagation();
      if (!S || !S.opts.onDock || this.getAttribute('aria-disabled') === 'true') return;
      try { S.opts.onDock(S.form === 'dock' ? 'float' : 'dock'); } catch (x) { /* the page's own */ }
    };
    q('.crv-scr-x').onclick = function (e) { e.stopPropagation(); closeScreen(); };
    q('.crv-fullx').onclick = function (e) { e.stopPropagation(); normalView(); };
    q('.crv-scr-full').onclick = function (e) { e.stopPropagation(); fullView(); };
    q('.crv-scr-min').onclick = function (e) { e.stopPropagation(); S.ov.classList.toggle('scr-min'); };
    q('.crv-lock').onclick = function (e) { e.stopPropagation(); pinPad(); };
    q('.crv-talk').onclick = function (e) { e.stopPropagation(); talkOverVideo(); };
    q('.crv-fs').onclick = function (e) { e.stopPropagation(); kidFullscreen(); };
    // A tap on Yes or No is the signed-in owner answering: typed, so no voice check applies.
    Array.prototype.forEach.call(ov.querySelectorAll('.crv-yn'), function (b) { b.onclick = function (e) { e.stopPropagation(); if (S && S.question) utter(b.getAttribute('data-yn'), true, true); }; });
    // The admin shield: a tap shows what it means for a few seconds.
    var adm = q('.crv-admin');
    adm.onclick = function (e) { e.stopPropagation(); adm.classList.toggle('is-tip'); clearTimeout(S.tipTimer); if (adm.classList.contains('is-tip')) S.tipTimer = setTimeout(function () { adm.classList.remove('is-tip'); }, 3500); };
    adm.onkeydown = function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); adm.onclick(e); } };
    q('.crv-menub').onclick = function (e) { e.stopPropagation(); moreMenu(this); };
    q('.crv-chatb').onclick = function (e) { e.stopPropagation(); chatView(!(S && S.chat)); };
    q('.crv-overb').onclick = function (e) { e.stopPropagation(); chatView(true); };
    q('.crv-sleepb').onclick = function (e) { e.stopPropagation(); if (this.getAttribute('aria-disabled') !== 'true') stopListening(); };
    // The rings (the disc) and the chat view's bars: the usage dialog, focus back to what opened it.
    q('.crv-disc').onclick = q('.crv-ubars').onclick = function (e) {
      e.stopPropagation();
      try { if (S.opts.openUsage) { S.opts.openUsage(this); return; } } catch (x) { /* the meters below */ }
      var m = document.getElementById('shl-meters'); if (m) m.click();
    };
    // The owner scrolling Cru's words himself: they stop following the speech until the next reply.
    ['wheel', 'touchstart', 'mousedown'].forEach(function (ev) { q('.crv-words').addEventListener(ev, function () { if (S) S.ownScroll = true; }, { passive: true }); });
    q('.crv-type').addEventListener('input', function () { growType(this); draftSave(); });
    q('.crv-send').onclick = function (e) {
      e.stopPropagation();
      // While a typed turn runs, Send is Stop: the turn is cancelled.
      if (S && S.phase === 'think' && canCancel(S) && this.classList.contains('is-stop')) { cancelWords(); return; }
      sendTyped();
    };
    // Files for Cru (capability 'voice-attach'): the paperclip, a drop anywhere on Cru, a pasted picture.
    q('.crv-attb').onclick = function (e) { e.stopPropagation(); q('.crv-file').click(); };
    q('.crv-file').onchange = function () { var f = q('.crv-file'); attachFiles(f.files); f.value = ''; };
    ov.addEventListener('dragover', function (e) { if (!S || S.kid) return; e.preventDefault(); e.stopPropagation(); ov.classList.add('is-drop'); });
    ov.addEventListener('dragleave', function (e) { if (e.target === ov) ov.classList.remove('is-drop'); });
    ov.addEventListener('drop', function (e) {
      if (!S || S.kid) return;
      e.preventDefault(); e.stopPropagation(); ov.classList.remove('is-drop');
      var dt = e.dataTransfer;
      if (dt && dt.files && dt.files.length) { attachFiles(dt.files); return; }
      // A kanban card, a file row, a mindmap idea... dragged from Crundi: its reference ("[Kanban Task ID: …]").
      var t = dt && dt.getData('text/plain');
      if (t) addRef(t);
    });
    q('.crv-type').addEventListener('paste', function (e) {
      var items = (e.clipboardData && e.clipboardData.files) || [];
      if (items.length) { e.preventDefault(); attachFiles(items); }
    });
    q('.crv-kbb').onclick = function (e) { e.stopPropagation(); if (S && S.kid) { kidMute(false, true); keyboard(!S.kb, false); return; } keyboard(true, true); };
    q('.crv-voiceb').onclick = function (e) { e.stopPropagation(); if (S && S.kid) { keyboard(false, false); return; } keyboard(false, true); };
    // Kid mode: the microphone off (Cru still talks, taps and games still work); tap again to listen.
    q('.crv-mute').onclick = function (e) { e.stopPropagation(); if (S) kidMute(!S.muted); };
    q('.crv-resend').onclick = function (e) { e.stopPropagation(); if (S) resendLost(S.lost); };
    q('.crv-more').onclick = function (e) { e.stopPropagation(); loadChat(true); };
    q('.crv-detail').onclick = function (e) { var b = e.target && e.target.closest ? e.target.closest('[data-dt]') : null; if (!b || !S) return; e.stopPropagation(); S.detailOpen = !S.detailOpen; S.ownScroll = true; render(); };
    q('.crv-msgs').onclick = function (e) {
      var t = e.target && e.target.closest ? e.target : null;
      if (!t) return;
      var yn = t.closest('[data-yn]'); if (yn) { e.stopPropagation(); if (S && S.question) utter(yn.getAttribute('data-yn'), true, true); return; }
      var ag = t.closest('[data-resend]'); if (ag) { e.stopPropagation(); var lm = S && (S.msgs || []).filter(function (x) { return x.lost && x.key === ag.getAttribute('data-resend'); })[0]; if (lm) resendLost(lm.lost); return; }
      var d = t.closest('.crv-drop'); if (d) { e.stopPropagation(); dropTapped(d.getAttribute('data-drop')); return; }
      // Opening or folding a turn's workings (or a step's result) leaves the conversation where it is.
      var dt = t.closest('[data-dt]'); if (dt) { e.stopPropagation(); var dk = dt.getAttribute('data-dt'); S.openD[dk] = !S.openD[dk]; keepScroll(); return; }
      var w = t.closest('.crv-wk__h'); if (w) { e.stopPropagation(); var k = w.getAttribute('data-wk'); S.openW[k] = !S.openW[k]; keepScroll(); return; }
      var st = t.closest('.crv-wk__s'); if (st) { e.stopPropagation(); var sk = st.getAttribute('data-step'); S.openStep[sk] = !S.openStep[sk]; keepScroll(); return; }
      var b = t.closest('.crv-say'); if (!b) return;
      e.stopPropagation(); sayAgain(Number(b.getAttribute('data-say')));
    };
    // The view the owner chose last time, on this device: the chat view unless he
    // went back to the voice view (the default since 10 Nov). Kid mode keeps its own screen.
    if (chatPref() && !S.kid) setTimeout(function () { if (S) chatView(true); }, 0);
    else if (S.form === 'dock' && !S.kid) setTimeout(function () { if (S && !S.msgs) loadChat(false); }, 0);
    setUnread(unread);
    q('.crv-confirm .no').onclick = function (e) { e.stopPropagation(); q('.crv-confirm').hidden = true; };
    q('.crv-confirm .yes').onclick = function (e) {
      e.stopPropagation();
      if (!S) return;
      q('.crv-confirm').hidden = true;
      S.notice = 'Compacting the conversation…'; render();
      post('/api/voice/compact').then(function (r) {
        if (!S) return;
        S.notice = r && r.ok ? 'Compacted: Cru carries on from a summary, its notebook kept.' : ((r && (r.error || r.skipped)) ? 'Not compacted: ' + (r.error || r.skipped) : 'Not compacted');
        render();
      }, function () { if (S) { S.notice = 'Not compacted'; render(); } });
    };
    q('.crv-cx').onclick = function (e) { e.stopPropagation(); cancelWords(); };
    micControls(q('.crv-mic'));
    // Keys go to Cru first while it is open (window, capture): Enter sends what was typed, Escape closes
    // (docked: gives the keys back to the workbench), and the page's own shortcuts don't fire underneath.
    S.onKey = function (e) {
      if (!S) return;
      // Kid mode: no key does anything but typing the PIN.
      if (S.kid) {
        if (e.target && e.target.classList && e.target.classList.contains('crv-pin-in')) { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); pinTry(); } return; }
        e.stopPropagation(); e.preventDefault(); return;
      }
      // Beside the page (floating or docked), keys elsewhere are the page's; the phone's Cru is the whole screen.
      var inside = S.ov.contains(e.target);
      // Floating, Esc closes Cru wherever focus is, unless the page is being typed in (its field keeps its own Esc).
      var t = e.target, typing = t && t !== document.body && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ''));
      var escAnywhere = e.key === 'Escape' && S.form === 'float' && !inside && !typing && !(t && t.closest && t.closest('[role="dialog"],[role="alertdialog"],[role="menu"],.ds-menu,.ds-sheet'));
      // A dialog of the page's under floating Cru: with the focus on nothing, Esc is of whichever was pressed last.
      if (escAnywhere && !S.pressedIn && pageDialog()) return;
      if (S.form !== 'phone' && !inside && !escAnywhere) return;
      if (e.key === 'Escape') {
        // The topmost layer only: an open menu, or a sheet over Cru (the usage sheet its rings opened, on the phone), closes first (the shared script has it).
        // Floating, a dialog of the page's is under her: that one stays, and she closes.
        if ((S.menuEl && !S.menuEl.hidden) || document.querySelector(S.form === 'float' ? '.ds-sheet.is-open.is-over-cru, .ds-menu.is-open.is-over-cru' : '.ds-sheet.is-open')) return;
        e.stopPropagation(); e.preventDefault();
        // Docked: the column stays and the keys go back to the workbench (where focus was before Cru took it).
        if (S.form === 'dock') { focusBack(S, true); return; }
        close(); return;
      }
      // Tab past her last control, with a dialog of the page's under her, goes into the dialog, never behind it.
      if (e.key === 'Tab' && S.form === 'float' && pageDialog()) {
        var tabs = Array.prototype.filter.call(S.ov.querySelectorAll('button, input, textarea, [tabindex="0"], a[href], iframe'), function (n) { return !n.disabled && n.getClientRects().length; });
        if (e.target === tabs[e.shiftKey ? 0 : tabs.length - 1]) { e.preventDefault(); e.stopPropagation(); intoDialog(pageDialog()).focus(); return; }
      }
      var inp = S.ov.querySelector('.crv-type');
      if (e.target === inp) {
        e.stopPropagation(); S.quietSince = Date.now();
        // Enter sends; Shift+Enter is a new line (the box keeps lines: a drawer's marks come in several).
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && (inp.value.trim() || attReady())) { e.preventDefault(); sendTyped(); }
      } else if (inside || e.target === document.body) e.stopPropagation();
    };
    window.addEventListener('keydown', S.onKey, true);
    S.onPress = function (e) { if (S) S.pressedIn = S.ov.contains(e.target); };
    window.addEventListener('pointerdown', S.onPress, true);
    // Focus that comes from a dialog of the page's goes back into it when she closes.
    ov.addEventListener('focusin', function (e) { var d = S && pageDialog(); if (d && e.relatedTarget && d.contains(e.relatedTarget)) S.focusBack = e.relatedTarget; });
    S.onMsg = onFrameMessage;
    window.addEventListener('message', S.onMsg);
    // A new usage sample (the page's 'crundi-usage'): the rings are drawn again then, never on a clock.
    S.onUsage = function () { if (S) refreshData(); };
    window.addEventListener('crundi-usage', S.onUsage);
    // The network back: the answer being waited on is asked for again (resendTurn), in case its response was lost.
    // The page says when its own connection to the server is back ('crundi-connected'): Cru's comes back then too.
    S.onOnline = function () { resendTurn(); relinkNow(true); };
    window.addEventListener('online', S.onOnline);
    window.addEventListener('crundi-connected', S.onOnline);
    if (S.kid) kidSetup();
    loadScreen();
    refreshData();
    arm();
    keepAwake();
    render();
    start();
    focusIn(S);
  }
  /**
   * Floating and phone Cru are dialogs: focus goes into them when opened by a click, a key or push to talk (the
   * field when typing, else the mic). Opened by hovering, focus stays where it is (the pointer only passed by).
   */
  function focusIn(s) {
    if (!s || s.kid || s.form === 'dock' || s.how === 'hover') return;
    setTimeout(function () {
      if (S !== s || s.ov.contains(document.activeElement)) return;
      var t = s.ov.querySelector(s.kb ? '.crv-type' : '.crv-mic');
      try { if (t) t.focus({ preventScroll: true }); } catch (e) { /* gone */ }
    }, 0);
  }
  /** The page's own dialog that is open, the top one, while floating Cru stands over it (one opened from her is hers). */
  function pageDialog() {
    var l = document.querySelectorAll('.ds-sheet.is-open:not(.is-over-cru), .shl-usage.visible:not(.is-over-cru), .md-v.is-open:not(.is-over-cru)');
    return l.length ? l[l.length - 1] : null;
  }
  function intoDialog(d) { return d.querySelector('[data-ds-dlg="cancel"]') || d.querySelector('button:not([disabled]), input, select, textarea') || d; }
  /** Cru closed (or the keys given back, docked): focus back where it was, else on the mark, if it was in Cru. */
  function focusBack(s, wasIn) {
    if (!wasIn) return;
    var a = s.opts && s.opts.anchor, back = s.focusBack;
    var ok = function (e) { return e && e.isConnected && !s.ov.contains(e) && e.focus; };
    // Docked, the workbench: the page's own hook (opts.focusWorkbench) if it has one, else where focus was if that was
    // not the mark, else focus simply leaves Cru.
    if (s.form === 'dock' && s.opts.focusWorkbench) { try { if (s.opts.focusWorkbench() !== false) return; } catch (e) { /* the page's own */ } }
    var t = s.form === 'dock' ? (ok(back) && back !== a ? back : null) : (ok(back) ? back : ok(a) ? a : null);
    // A dialog is open: the keys go into it (where they were, else its Cancel or its first control), never behind it.
    var d = s.form === 'float' ? pageDialog() : null;
    if (d && !(t && d.contains(t))) t = intoDialog(d);
    try { if (t) t.focus({ preventScroll: true }); else if (document.activeElement && s.ov.contains(document.activeElement)) document.activeElement.blur(); } catch (e) { /* gone */ }
  }

  /** The conversation drawn again where the owner is reading it (not taken to its end). */
  function keepScroll() {
    var box = S.ov.querySelector('.crv-chat'), top = box.scrollTop;
    S.chatStick = false; renderChat(false); box.scrollTop = top;
  }

  /** What was typed goes: sent as a turn (or the attachments alone), the field and the draft emptied. */
  function sendTyped() {
    if (!S) return;
    var inp = S.ov.querySelector('.crv-type');
    var v = inp.value.trim();
    if (!(v || attReady())) return;
    inp.value = ''; growType(inp); if (!S.kid) draftPut('');
    if (v) utter(v, true); else { inputMode(true); ask('', false, true); }
    try { inp.focus(); } catch (e) { /* gone */ }
  }

  /** Stop listening (the bottom bar): the mic sleeps until "Hey Cru" or a tap on the mic. */
  function stopListening() {
    if (!S || S.kb || S.kid || S.micOff) return;
    if (S.phase === 'speak') stopSpeaking(S);
    S.phase = 'ended'; S.heard = ''; sleepMic(); render();
  }

  // ─── The mic: a tap (wake, interrupt, listen again) or held (listen while held, release sends, slide off cancels) ───
  var HOLD_MS = 350, HOLD_CANCEL_PX = 80;
  function micControls(mic) {
    var h = null;
    var end = function (e, cancelled) {
      if (!h || (e && e.pointerId !== h.id)) return;
      var was = h; h = null;
      clearTimeout(was.timer);
      mic.classList.remove('is-press', 'is-hold');
      try { mic.releasePointerCapture(was.id); } catch (x) { /* gone */ }
      holdWords('');
      if (!S) return;
      if (!was.on) { if (!cancelled) tapMic(); return; }
      holdEnd(cancelled || was.off);
    };
    mic.addEventListener('pointerdown', function (e) {
      if (!S || (e.button !== undefined && e.button !== 0)) return;
      e.preventDefault();
      h = { id: e.pointerId, x: e.clientX, y: e.clientY, on: false, off: false };
      try { mic.setPointerCapture(e.pointerId); } catch (x) { /* fine */ }
      mic.classList.add('is-press');
      // Kid mode and keyboard mode: a tap only.
      if (S.kid || S.kb) return;
      h.timer = setTimeout(function () { if (h && S) { h.on = true; mic.classList.add('is-hold'); holdStart(); holdWords('held'); } }, HOLD_MS);
    });
    mic.addEventListener('pointermove', function (e) {
      if (!h || e.pointerId !== h.id || !h.on) return;
      h.off = Math.hypot(e.clientX - h.x, e.clientY - h.y) > HOLD_CANCEL_PX;
      mic.classList.toggle('is-hold', !h.off);
      holdWords(h.off ? 'cancel' : 'held');
    });
    mic.addEventListener('pointerup', function (e) { end(e, false); });
    mic.addEventListener('pointercancel', function (e) { end(e, true); });
    mic.addEventListener('lostpointercapture', function (e) { if (h && e.pointerId === h.id) end(e, !h.on); });
    // The keyboard: Enter or Space is a tap.
    mic.addEventListener('click', function (e) { if (e.detail === 0) tapMic(); });
    mic.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }
  /** While the mic is held, the hint line says what letting go does (the phone's words); '' puts the hint back. */
  var HOLD_WORDS = { held: 'Listening while held: let go to send, slide away to cancel', cancel: 'Let go to cancel' };
  function holdWords(k) {
    if (!S) return;
    var hint = S.ov.querySelector('.crv-hint'), w = S.ov.querySelector('.crv-hint__w'), hw = S.ov.querySelector('.crv-hint__hold');
    if (!hint || !w || !hw) return;
    var t = HOLD_WORDS[k] || '';
    if (hw.textContent !== t) hw.textContent = t;
    hw.hidden = !t; w.hidden = !!t;
    hw.classList.toggle('is-cancel', k === 'cancel');
    hint.classList.toggle('is-hold', !!t);
  }
  /** Held past 350 ms: listening while held, as push to talk (the chat composer's gesture and numbers). */
  function holdStart() {
    if (!S) return;
    S.reportOnly = false; S.reportCloseAt = 0; S.how = 'click';
    if (S.phase === 'speak') bargeIn();
    if (S.micOff) wakeMic();
    else if (S.phase === 'ended' && !S.notice) { S.phase = 'listen'; S.quietSince = Date.now(); }
    S.ptt = true; S.pttSent = false;
    render();
  }
  /** Let go: what was heard is sent now; slid off the mic first, it is dropped. */
  function holdEnd(cancelled) {
    if (!S) return;
    if (cancelled) { S.ptt = false; if (S.heard && (S.phase === 'listen' || S.phase === 'start')) takeBack(false); render(); return; }
    pttRelease();
  }

  /** Opened by hovering: close again once the pointer has gone, unless the owner is talking or it is busy. */
  function maybeLeave() {
    if (!S || S.how !== 'hover' || S.form !== 'float') return;
    clearTimeout(S.leaveTimer);
    S.leaveTimer = setTimeout(function () {
      if (!S || S.how !== 'hover') return;
      var busy = S.phase === 'think' || S.phase === 'speak' || S.heard || S.ov.querySelector('.crv-type').value;
      if (!busy) close();
    }, 700);
  }

  /** Push to talk: the key was let go. Send what was heard now, without waiting for a pause. */
  function pttRelease() {
    if (!S || !S.ptt) return;
    S.ptt = false; S.how = 'click';
    setTimeout(function () {
      if (!S) return;
      if (S.phase === 'listen' && S.heard && !S.pttSent) utter(S.heard, false);
      S.pttSent = false;
    }, 700);
  }

  /** The screen stays on while voice is open (Screen Wake Lock), and again after the page comes back. */
  function keepAwake() {
    if (!S) return;
    // The screen kept on where the browser can; the page shown again is watched everywhere (the field and a lost
    // answer pick up then, with or without a wake lock).
    if (navigator.wakeLock && navigator.wakeLock.request) navigator.wakeLock.request('screen').then(function (l) { if (S) S.wake = l; else l.release(); }).catch(function () { /* not allowed here */ });
    if (!S.onVis) {
      S.onVis = function () {
        if (!S) return;
        if (document.visibilityState === 'visible') { if (!S.wake || S.wake.released) keepAwake(); kick(); resendTurn(); relinkNow(false); }
        else if (S.lk.down && !S.ws) clearTimeout(S.lk.timer);   // hidden: no tries until it is shown again
      };
      document.addEventListener('visibilitychange', S.onVis);
    }
  }

  function close(force) {
    if (!S) return;
    if (S.kid && force !== 'kid-exit') return;
    var s = S; S = null;
    var wasIn = s.ov.contains(document.activeElement) || document.activeElement === document.body || !document.activeElement;
    announce('crundi-voice-close', { form: s.kid ? 'kid' : s.form });
    if (s.host) { delete s.host.dataset.screen; delete s.host.dataset.form; delete s.host.dataset.why; }
    if (s.onUsage) window.removeEventListener('crundi-usage', s.onUsage);
    if (s.noteOff) { try { s.noteOff(); } catch (e) { /* the page's own */ } }
    if (s.onOnline) { window.removeEventListener('online', s.onOnline); window.removeEventListener('crundi-connected', s.onOnline); }
    clearTimeout(s.lk.timer);
    try { if (s.wake) s.wake.release(); } catch (e) { /* gone */ }
    if (s.onVis) document.removeEventListener('visibilitychange', s.onVis);
    cancelAnimationFrame(s.raf); s.raf = 0; clearTimeout(s.timer);
    window.removeEventListener('keydown', s.onKey, true);
    if (s.onPress) window.removeEventListener('pointerdown', s.onPress, true);
    if (s.onMsg) window.removeEventListener('message', s.onMsg);
    if (s.onFs) document.removeEventListener('fullscreenchange', s.onFs);
    stopSpeaking(s);
    clearTimeout(s.releaseTimer); clearTimeout(s.thinkTimer); clearTimeout(s.quietTimer); clearTimeout(s.leaveTimer); clearTimeout(s.tipTimer); clearTimeout(s.pinTimer); if (s.req) clearTimeout(s.req.lostTimer);
    try { if (s.loop) s.loop.close(); } catch (e) { /* gone */ }
    try { if (s.ws) { s.ws.send(JSON.stringify({ type: 'stop' })); s.ws.close(); } } catch (e) { /* gone */ }
    try { if (s.proc) s.proc.disconnect(); if (s.stream) s.stream.getTracks().forEach(function (t) { t.stop(); }); if (s.ctx) s.ctx.close(); } catch (e) { /* gone */ }
    var vvp = window.visualViewport;
    if (s.onVv && vvp) { vvp.removeEventListener('resize', s.onVv); vvp.removeEventListener('scroll', s.onVv); }
    if (s.chatRo) s.chatRo.disconnect();
    if (s.fieldIo) s.fieldIo.disconnect();
    if (s.fieldRo) s.fieldRo.disconnect();
    if (s.onRm && RM) { try { RM.removeEventListener('change', s.onRm); } catch (e) { /* old */ } }
    // The menu or sheet was moved to <body> by the shared script: it goes with Cru.
    if (s.menuEl) { try { if (!s.menuEl.hidden && window.CrundiDS) { if (s.menuSheet) window.CrundiDS.closeSheet(); else window.CrundiDS.closeMenu(); } } catch (e) { /* closed */ } s.menuEl.remove(); }
    s.ov.remove();
    if (s.opts.onClose) { try { s.opts.onClose(); } catch (e) { /* the page's own */ } }
    focusBack(s, wasIn);
  }

  /**
   * The chat view keeps the newest message in view, as a Claude chat's log
   * does. It follows while the owner is at the bottom (chatStick, set by his
   * scrolling); the keyboard opening keeps the bottom of the conversation
   * where it was instead of hiding it; a send goes to it (ask). On a phone the
   * screen is fitted to the visual viewport, so on iOS too the keyboard makes
   * it shorter rather than covering its bottom.
   */
  function watchChatScroll(s) {
    var ov = s.ov, box = ov.querySelector('.crv-chat');
    s.chatStick = true; s.chatH = 0;
    var toBottom = function () { box.scrollTop = box.scrollHeight; };
    box.addEventListener('scroll', function () {
      if (S !== s || !box.clientHeight) return;
      // Scrolled by its own change of height (the keyboard): the observer decides, not this.
      if (s.chatH && box.clientHeight !== s.chatH) return;
      s.chatStick = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
    });
    if (window.ResizeObserver) {
      s.chatRo = new ResizeObserver(function () {
        if (S !== s) return;
        var h = box.clientHeight;
        if (h && h !== s.chatH) {
          if (s.chatStick) toBottom();
          // Reading up: what was at the bottom of the screen stays at the bottom.
          else if (s.chatH && h < s.chatH) box.scrollTop += s.chatH - h;
        }
        s.chatH = h;
      });
      try { s.chatRo.observe(box); } catch (e) { s.chatRo = null; }
    }
    var vv = window.visualViewport;
    if (!vv || s.kid) return;
    s.onVv = function () {
      if (S !== s) return;
      // The phone layer (no host of the page's): fitted to what the keyboard leaves.
      if (s.form === 'phone' && !s.host) {
        ov.style.bottom = 'auto'; ov.style.top = Math.round(vv.offsetTop) + 'px'; ov.style.height = Math.round(vv.height) + 'px';
      } else if (ov.style.height) { ov.style.bottom = ''; ov.style.top = ''; ov.style.height = ''; }
      if (chatOn() && s.chatStick) toBottom();
    };
    vv.addEventListener('resize', s.onVv); vv.addEventListener('scroll', s.onVv);
    s.onVv();
  }

  // ─── the server ───
  function api(path, init) { return S.opts.apiFetch(path, init).then(function (r) { return r.json().catch(function () { return { ok: false, error: 'HTTP ' + r.status }; }); }); }
  function post(path, body) { return api(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }); }

  /**
   * The page's projects (cells) and usage, read again: on opening, on each change of Cru's state, and when the
   * page says they changed (CrundiVoice.refresh). The field is drawn again only when what it shows changed.
   */
  function refreshData() {
    if (!S) return;
    var cells, usage;
    try { cells = (S.opts.cells ? S.opts.cells() : []).slice(0, 12); } catch (e) { cells = []; }
    try { usage = S.opts.usage ? (S.opts.usage() || null) : null; } catch (e) { usage = null; }
    var ck = JSON.stringify(cells), uk = JSON.stringify(usage) + '|' + Math.floor(Date.now() / 60000);
    if (ck !== S.cellsKey) { S.cellsKey = ck; S.cells = cells; layoutCells(); }
    if (uk !== S.usageKey) { S.usageKey = uk; S.usage = usage; drawRings(); }
  }

  function start() {
    var me = S;
    me.starting = true;
    post('/api/voice/warm').catch(function () { /* only a head start */ });
    api('/api/voice/settings').then(function (s) {
      if (S !== me) return;
      me.starting = false;
      if (s && s.ok === false && lostOnWay({ message: s.error })) { startLost(me); return; }
      if (me.startLost) { me.startLost = false; me.wsLost = false; me.lk.down = false; }
      if (!s || s.ok === false) { block(s && s.error ? s.error : 'The voice assistant is not available on this server.'); return; }
      S.settings = s; applyVolume(); refreshData();
      // The Claude Code brain needs no key: it runs on the subscription.
      if (!s.anthropicKeySet && s.brain !== 'claude-code') { block('There is no Claude API key on the server yet. Add one in Settings, Voice assistant.'); return; }
      // Keyboard mode when voice can't work here, or when the owner chose it last time on this device.
      // (Text typed and not sent, the draft, opens in keyboard mode too.)
      if (!voiceUsable(s) || (S.kb && !S.kid)) keyboard(true, false); else openMic();
      if (S.kid) setTimeout(function () { if (S && S.kid && !S.greeted) { S.greeted = true; ask('[Your friend is here: the kid screen just opened, fresh: whatever was on it before (a game, a drawing, a video) is over. Say hello.]', false, true, true); } }, 900);
    }).catch(function (e) {
      if (S !== me) return;
      me.starting = false;
      if (lostOnWay(e)) startLost(me); else block((e && e.message) || LOST);
    });
  }
  /** Opened while the server cannot be reached: tried again as a lost socket is, and Cru starts then. */
  function startLost(s) { s.startLost = true; linkLost(); }

  function block(why) { if (!S) return; S.phase = 'ended'; S.notice = why; S.blockedWhy = why; render(); }

  // ─── the microphone: 16 kHz PCM to the server, and the level ───
  function openMic() {
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).then(function (stream) {
      // Closed, asleep, or switched to typing (or muted) while the microphone was starting: let it go at once.
      if (S) S.needsMic = false;
      if (!S || S.kb || S.muted || S.micOff) { stream.getTracks().forEach(function (t) { t.stop(); }); return; }
      S.stream = stream;
      // The context Cru already plays in, if it is open (keyboard mode, the kid mute, a retry): one context, one output chain.
      var ctx = audioCtx();
      outNode();
      loadCues();
      var src = ctx.createMediaStreamSource(stream);
      S.src = src;
      var proc = ctx.createScriptProcessor(4096, 1, 1);
      S.proc = proc;
      var ratio = ctx.sampleRate / 16000;
      proc.onaudioprocess = function (ev) {
        if (!S) return;
        var x = ev.inputBuffer.getChannelData(0);
        var n = Math.floor(x.length / ratio), out = new Int16Array(n), sum = 0;
        for (var i = 0; i < n; i++) {
          var a = 0, from = Math.floor(i * ratio), to = Math.floor((i + 1) * ratio);
          for (var j = from; j < to; j++) a += x[j];
          var v = Math.max(-1, Math.min(1, a / Math.max(1, to - from)));
          out[i] = v * 32767; sum += v * v;
        }
        var level = Math.sqrt(Math.sqrt(sum / Math.max(1, n))), ms = x.length / ctx.sampleRate * 1000;
        S.mic = level;
        if (S.vad) S.vad.push(out); else if (!S.vadAsked) { S.vadAsked = true; var s0 = S; loadVad().then(function (W) { if (W && S === s0) s0.vad = createVad(W); }); }
        // What is drawn moves only for speech (10 Nov: it moved with the room's noise); the gates still get the raw level.
        S.micShown = shownLevel(S.vad, S.vadAsked && !S.vad && vadWeights === null, level, Date.now(), S);
        // Speech: the field and the mic's rings move (one frame loop, which stops once the level is flat again).
        if (S.micShown >= LEVEL_FLOOR && !S.raf) kick();
        var nowMs = Date.now(); if (level >= (S.micPeak || 0) || nowMs - (S.micPeakAt || 0) > 2000) { S.micPeak = level; S.micPeakAt = nowMs; }
        if (S.live) {
          if (S.held) {
            // Crundi is talking: nothing goes out; is it him?
            S.preroll.push(out.buffer, ms);
            keepVoice(out);
            if (S.gate.hear(level, S.unknownVoice ? null : playLevel(), ms, heardSpeech)) ownerSpoke();
            return;
          }
          if (!S.speaking && !S.cue) S.gate.learn(level);
        } else onLevel(level, ms);
        if (S.streaming && S.ws && S.ws.readyState === 1) S.ws.send(out.buffer);
      };
      src.connect(proc); proc.connect(ctx.destination);
      // A fresh microphone is heard at once (one let go for typing or the kid mute left the stream off).
      if (!S.speaking && !S.cue && !(S.video && S.video.playing)) S.streaming = true;
      openLink();
    }).catch(function () {
      if (!S) return;
      // The real state (as the phone's needsMic): Unavailable in the header and the mic shown unavailable; typing works meanwhile.
      S.needsMic = true; keyboard(true, false);
      S.notice = 'The microphone is not allowed here. Allow it for this site to talk; typing works meanwhile.'; render();
    });
  }

  // ─── Keyboard mode: Cru without the microphone (and without Deepgram) ───
  var KB_KEY = 'crundi_cru_keyboard';
  function kbPref() { try { return localStorage.getItem(KB_KEY) === '1'; } catch (e) { return false; } }
  function voiceUsable(s) { return !!(s && s.deepgramKeySet && !s.deepgramLimitReached); }
  function kidMute(on, quiet) {
    if (!S || !!S.muted === !!on) return;
    S.muted = !!on;
    S.ov.classList.toggle('muted', S.muted);
    var b = S.ov.querySelector('.crv-mute'); if (b) { b.title = S.muted ? 'Turn the microphone back on' : 'Mute the microphone'; b.setAttribute('aria-label', b.title); }
    if (quiet) { render(); return; }
    if (S.muted) {
      if (!S.kb) {
        stopMic();
        if (!S.ctx) { try { S.ctx = new (window.AudioContext || window.webkitAudioContext)(); outNode(); } catch (e) { /* silent then */ } }
        reportSocket();
        if (S.phase !== 'think' && S.phase !== 'speak') S.phase = 'listen';
      }
    } else if (!S.kb) { closeSocket(); S.phase = 'start'; openMic(); }
    render();
  }
  function keyboard(on, chosen) {
    if (!S) return;
    if (!on && !voiceUsable(S.settings)) { S.notice = S.settings && S.settings.deepgramLimitReached ? 'Voice is off: this month\'s Deepgram limit is reached.' : 'Voice needs a Deepgram key: add one in Settings, Voice assistant.'; render(); return; }
    if (chosen) { try { localStorage.setItem(KB_KEY, on ? '1' : '0'); } catch (e) { /* private mode */ } }
    S.kb = !!on;
    S.ov.classList.toggle('kb', S.kb);
    kbButton();
    var input = S.ov.querySelector('.crv-type');
    if (S.kb) {
      stopMic();
      // Cru still talks back: the speakers need their own audio context.
      if (!S.ctx) { try { S.ctx = new (window.AudioContext || window.webkitAudioContext)(); outNode(); loadCues(); } catch (e) { /* silent then */ } }
      reportSocket();
      S.phase = 'listen'; S.heard = ''; S.quietSince = Date.now();
      if (input) setTimeout(function () { try { input.focus(); } catch (e) { /* gone */ } }, 0);
    } else {
      closeSocket();
      S.phase = 'start';
      openMic();
    }
    render();
  }
  /** Stop listening: the microphone, its processing and the stream to the server. */
  function stopMic() {
    closeSocket();
    try { if (S.proc) { S.proc.onaudioprocess = null; S.proc.disconnect(); } if (S.src) S.src.disconnect(); } catch (e) { /* gone */ }
    try { if (S.stream) S.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { /* gone */ }
    S.proc = null; S.src = null; S.stream = null; S.live = false; S.streaming = false; S.held = false; S.mic = 0; S.micShown = 0;
  }
  function closeSocket() {
    var ws = S.ws; S.ws = null;
    clearTimeout(S.lk.timer);
    if (ws) S.lk.miss = true;
    try { if (ws) { ws.send(JSON.stringify({ type: 'stop' })); ws.close(); } } catch (e) { /* gone */ }
  }
  /**
   * Where this turn comes from, for Cru's context line ("the owner is looking at"):
   * the host, and what the page shows (its project and tab) so Cru can show him
   * things there (show_in_crundi, capability 'voice-ui-nav'). Starts with "web":
   * the server's device check (voice/device.js) reads that.
   */
  function turnWhere() {
    // The server's name: opts.serverHost (the shell's), opts.host when it is a string (an older page's), else where this page is.
    var addr = typeof S.opts.serverHost === 'string' ? S.opts.serverHost : typeof S.opts.host === 'string' ? S.opts.host : location.host;
    var w = 'web' + (addr ? ' (' + addr + ')' : '');
    var ui = '';
    try { ui = S.opts.uiWhere ? String(S.opts.uiWhere() || '') : ''; } catch (e) { ui = ''; }
    return ui ? (w + ', ' + ui).slice(0, 200) : w;
  }
  /** Keyboard mode's line to the server: Cru's reports and settings changes, no audio. */
  function reportSocket() { openLink(); }

  // ─── The one socket (the microphone's or keyboard mode's): brought back whenever it is lost ───
  // At once, then after 1, 2, 4 and 8 s, then every 15 s, each a little earlier or later (many pages come back
  // together after a restart); at once when the page's own connection is back or the page is shown again; never while
  // the page is hidden or Cru is closed. The PC client's rule is the same.
  var LINK_STEPS = [0, 1000, 2000, 4000, 8000, 15000];
  /** Up this long, the next loss starts from the first step again. */
  var LINK_STEADY_MS = 10000;
  /** Not ready by then: a failed try (a dead network can leave it hanging). A try this long says Offline, a blip does not. */
  var LINK_OPEN_MS = 15000, LINK_BLIP_MS = 1200;
  function linkWait(n, rnd) { return Math.round(LINK_STEPS[Math.min(n, LINK_STEPS.length - 1)] * (0.9 + 0.2 * (rnd || Math.random)())); }
  /** What the socket is for now: '' (none: asleep, paused, blocked), 'start' (never reached yet), 'kb' or 'mic'. */
  function linkKind(s) {
    if (!s || s.paused || s.blockedWhy) return '';
    if (s.startLost) return 'start';
    if (s.kb || s.muted) return 'kb';
    return s.micOff || !s.proc ? '' : 'mic';
  }
  function openLink() {
    var s = S, lk = s && s.lk, kind = linkKind(s);
    if (!kind) return;
    clearTimeout(lk.timer);
    lk.at = Date.now(); lk.upAt = 0;
    if (kind === 'start') { if (!s.starting) start(); return; }
    var tok = s.opts.token ? s.opts.token() : '';
    if (!tok && s.opts.token) { linkLost(); return; }
    var ws;
    try { ws = new WebSocket((location.protocol === 'https:' ? 'wss' : 'ws') + '://' + location.host + '/api/voice/listen?' + (kind === 'kb' ? 'keyboard=1' : 'encoding=linear16&sample_rate=16000') + '&token=' + encodeURIComponent(tok)); }
    catch (e) { linkLost(); return; }
    ws.binaryType = 'arraybuffer';
    s.ws = ws;
    var mine = function () { return S === s && s.ws === ws; };
    ws.onopen = function () { if (mine() && kind === 'kb') linkUp(); };
    ws.onmessage = function (m) {
      if (!mine()) return;
      var e; try { e = JSON.parse(m.data); } catch (x) { return; }
      lk.heardAt = Date.now();
      if (e.type === 'ready') { if (kind === 'kb') return; linkUp(); }
      heard(e);
    };
    ws.onclose = function () { if (mine()) linkLost(); };
    var late = function () { if (mine()) { var w = s.ws; linkLost(); try { w.close(); } catch (e) { /* gone */ } } };
    lk.timer = lk.down ? setTimeout(function () { if (!mine()) return; linkSay(); lk.timer = setTimeout(late, LINK_OPEN_MS - LINK_BLIP_MS); }, LINK_BLIP_MS) : setTimeout(late, LINK_OPEN_MS);
  }
  /** The socket is lost (or a try failed): one timer to the next try, nothing drawn while it waits. */
  function linkLost() {
    var s = S, lk = s.lk, now = Date.now();
    clearTimeout(lk.timer);
    s.ws = null;
    if (lk.upAt && now - lk.upAt >= LINK_STEADY_MS) lk.n = 0;
    lk.upAt = 0;
    if (!lk.down) lk.lostAt = now;
    lk.down = true; lk.miss = true;
    // The first try goes at once: only when that fails too is it said.
    if (lk.n) linkSay();
    if (document.visibilityState === 'hidden') return;
    lk.timer = setTimeout(function () { if (S === s) openLink(); }, linkWait(lk.n++));
  }
  var KID_LOST = 'Hold on, I am getting ready again!';
  /** Lost, said: the word Offline and its colour (no notice line: statuses take no space, the owner, 11 Nov); kid mode, a friendly line, never a bare error. */
  function linkSay() {
    if (S.kid) { if (S.notice !== KID_LOST) { S.notice = KID_LOST; render(); } return; }
    if (!S.wsLost) { S.wsLost = true; render(); }
  }
  /** Up (the server is ready): what came meanwhile is asked for, once. */
  function linkUp() {
    var s = S, lk = s.lk, was = lk.down, miss = lk.miss, said = s.wsLost || s.notice === KID_LOST;
    if (lk.upAt) return;
    clearTimeout(lk.timer);
    lk.upAt = lk.heardAt = Date.now(); lk.down = false; lk.miss = false;
    s.wsLost = false;
    if (s.notice === KID_LOST) s.notice = '';
    // Words half heard when it was lost have no end to come: a new stream begins.
    if (was && s.phase === 'listen' && !s.kb) s.heard = '';
    if (said) render();
    if (was) resendTurn();
    if (miss) catchUp();
  }
  /**
   * Try now: the page is shown again, or (page) the page's own connection to the server is back. The latter ends a try
   * under way on the old network, and a socket that still looks open but was silent since: it is dead without knowing it.
   */
  function relinkNow(page) {
    var s = S, lk = s && s.lk;
    if (!s || !linkKind(s) || document.visibilityState === 'hidden') return;
    if (lk.down) {
      if (s.ws && (!page || Date.now() - lk.at < 1000)) return;
      closeSocket(); lk.n = 1; openLink();
    } else if (page && s.ws && lk.upAt && Date.now() - lk.heardAt > 3000) {
      closeSocket(); lk.upAt = 0; lk.down = true; lk.lostAt = Date.now(); lk.n = 1; openLink();
    }
  }

  // ─── What came while the socket was away ───
  function norm(t) { return String(t == null ? '' : t).replace(/\s+/g, ' ').trim(); }
  function sameKey(m) {
    var out = norm((m.speak || '') + ' ' + (m.show || ''));
    return norm(m.said) + '\u0001' + out + (out || m.said ? '' : '\u0001' + mediaOf(m.media).map(function (x) { return x.kind + ':' + (x.id || x.url || x.title || x.name || ''); }).join(','));
  }
  /**
   * The conversation on this screen [have] with the server's last turns [raw] put in: each message once. One the
   * screen has already stays as it is (the same object: its workings, its pictures), one it never got comes in its
   * place. [mine] (his message of the turn still being answered) is left to its own answer, and news waiting to be
   * told ([waiting]: { speak, show }) to its telling. Gives { msgs, added, filled }.
   */
  function mergeTurns(have, raw, mine, waiting) {
    have = have || []; raw = (raw || []).slice();
    var mineSaid = norm(mine && mine.said);
    if (mineSaid) for (var a = raw.length - 1; a >= 0; a--) {
      var q = norm(raw[a].said);
      if (q && (q === mineSaid || q.indexOf(mineSaid) >= 0 || isEcho(q, mineSaid))) { raw.splice(a, 1); break; }
    }
    var got = expandTurns(raw).filter(function (m) { return norm(m.said) || norm(m.speak) || norm(m.show) || mediaOf(m.media).length; });
    (waiting || []).forEach(function (w) {
      var wk = sameKey({ speak: w.speak, show: w.show, media: w.media });
      for (var i = got.length - 1; i >= 0; i--) if (sameKey(got[i]) === wk) { got.splice(i, 1); break; }
    });
    var res = got.slice(), used = have.map(function () { return false; }), had = got.map(function () { return false; });
    // Newest first, each once: the same words said twice are two messages.
    var pass = function (same) {
      for (var g = got.length - 1; g >= 0; g--) {
        if (had[g]) continue;
        for (var h = have.length - 1; h >= 0; h--) if (!used[h] && have[h] !== mine && same(have[h], got[g])) { used[h] = had[g] = true; res[g] = have[h]; have[h].srv = got[g].at; break; }
      }
    };
    pass(function (h, g) { return sameKey(h) === sameKey(g); });
    // His words put right by the server (misheard names), the answer the same.
    pass(function (h, g) { var o = norm((h.speak || '') + ' ' + (h.show || '')); return h.live && h.said && g.said && o && o === norm((g.speak || '') + ' ' + (g.show || '')); });
    // His words without the answer (it was lost on the way): the answer comes in under them.
    var filled = 0;
    for (var g = got.length - 1; g >= 0; g--) {
      if (had[g] || !got[g].said) continue;
      for (var h = have.length - 1; h >= 0; h--) {
        var m = have[h];
        if (used[h] || !m.live || m === mine || m.speak || m.show || !(norm(m.said) === norm(got[g].said) || (m.lost && isEcho(got[g].said, m.said)))) continue;
        m.speak = got[g].speak || ''; m.show = got[g].show || ''; m.media = mediaOf(got[g].media); m.workings = m.workings || got[g].workings; m.lost = null; m.srv = got[g].at;
        used[h] = had[g] = true; res[g] = m; filled++; break;
      }
    }
    var added = got.filter(function (x, i) { return !had[i]; });
    // What only this screen has (older ones paged in, the turn being answered) stays after what it came after.
    var pos = -1;
    have.forEach(function (m, i) {
      if (used[i]) { pos = res.indexOf(m); return; }
      pos++;
      while (pos < res.length && added.indexOf(res[pos]) >= 0 && res[pos].at <= m.at) pos++;
      res.splice(pos, 0, m);
    });
    return { msgs: res, added: added, filled: filled };
  }
  /** The server's last turns [raw] into the conversation; gives what came of it (mergeTurns). */
  function takeTurns(s, raw) {
    var rq = s.req, r = mergeTurns(s.msgs, raw, rq && !rq.done ? rq.mine : null, s.reports);
    s.msgs = r.msgs;
    if (s.lost && s.lost.mine && !s.lost.mine.lost) { if (s.notice === LOST) s.notice = ''; s.lost = null; }
    return r;
  }
  /**
   * The socket is back (or news came with none open): the conversation, the live screen and the settings are read once
   * more. News not seen yet is shown, never said: its moment is gone. Read again if the reading itself fails.
   */
  function catchUp(n) {
    var s = S;
    if (!s) return;
    if (s.kid) { loadScreen(); api('/api/voice/kid').then(function (r) { if (S === s && r && r.ok && kidHook) kidHook(r); }).catch(function () { /* the page hears of it too */ }); return; }
    if (s.catching) { s.catchMore = true; return; }
    s.catching = true;
    var since = Math.max(s.openedAt, (s.lk.lostAt || Date.now()) - 120000);
    if (!n) { loadScreen(); readSettings(); }
    var ended = function () { s.catching = false; if (s.catchMore) { s.catchMore = false; if (S === s) catchUp(1); } };
    api('/api/voice/history?limit=40').then(function (r) {
      if (S !== s) return;
      if (!r || r.ok === false) throw new Error((r && r.error) || LOST);
      var first = !s.msgs, got = takeTurns(s, r.turns || []), added = got.added;
      if (first) s.moreChat = !!r.more;
      // The voice view shows the newest of it, as when it is told.
      var news = added.filter(function (m) { return !m.said && (m.speak || m.show) && m.at >= since; });
      s.caught = { at: Date.now(), keys: news.map(sameKey) };
      var last = news[news.length - 1];
      if (last && canTell(s)) { s.reply = last.speak || ''; s.detail = last.show || ''; s.notice = ''; s.question = ''; s.quietSince = Date.now(); }
      if (added.length || got.filled) render();
      if (chatOn() && shownNow()) markSeen();
      ended();
    }).catch(function () {
      if (S !== s) return;
      s.catching = false; s.catchMore = false;
      // The line went again: its return asks. Else a little later, a few times.
      if ((n || 0) < 3 && s.ws && !s.lk.down) setTimeout(function () { if (S === s && !s.lk.down) catchUp((n || 0) + 1); }, 2000);
      else s.lk.miss = true;
    });
  }
  /** News that was fetched just now and comes down the socket too: it is in the conversation already. */
  function caughtAlready(say, show, media) {
    var c = S.caught, k = c && Date.now() - c.at < 10000 ? c.keys.indexOf(sameKey({ speak: say, show: show, media: media })) : -1;
    if (k < 0) return false;
    c.keys.splice(k, 1);
    return true;
  }
  /** The settings as they are now, drawn only when they changed. */
  function readSettings() {
    var s = S;
    api('/api/voice/settings').then(function (r) { if (S !== s || !r || r.ok === false || JSON.stringify(r) === JSON.stringify(s.settings)) return; s.settings = r; applyVolume(); render(); }).catch(function () { /* next time */ });
  }

  function heard(e) {
    if (!S) return;
    if (e.type === 'ready') { S.live = !!e.echoFilter;
      // A new stream knows nothing of what is being said now: told again, so Cru's own words are dropped and the mic held.
      if (S.live && (S.speaking || S.cue)) { wsSend({ type: 'saying', text: S.cue ? S.cue.text : S.lastSaid }); hold(); }
      else if (S.held || !S.streaming) wsSend({ type: 'pause' });
      if (S.phase === 'start') { tone('listen'); S.phase = 'listen'; S.quietSince = Date.now(); if (S.reports.length) { var q = S.reports.shift(); tell(q.speak, q.show, q.media); } } }
    else if (e.type === 'update') { sayUpdate(e); return; }
    else if (e.type === 'report') { if (e.kid && typeof e.expressivity === 'number') S.nextExpr = e.expressivity; tell(e.speak || '', e.show || '', e.media); }
    // Cru changed the live screen; kid mode switched; a command for the game on screen.
    else if (e.type === 'screen') { showScreen(e.screen || null); return; }
    else if (e.type === 'kid') { if (kidHook) kidHook(e.kid || {}); return; }
    else if (e.type === 'game-command') { gameCommand(e.command || {}); return; }
    // An instant line from the server (a game being made, waiting for the parent): said if Cru is free.
    else if (e.type === 'say') { if (S.kid && e.text && S.phase === 'listen' && !S.heard && !S.video.playing && !S.paused) { S.reply = String(e.text); speak(String(e.text), { reflex: true, expressivity: typeof e.expressivity === 'number' ? e.expressivity : 1 }); render(); } return; }
    // The server dropped what he said ("scratch that"): clear it, or cancel the turn it started.
    else if (e.type === 'discard') { S.speechAt = 0; takeBack(true); }
    // He began speaking (Deepgram's speech started): what arrives now waits for him to finish.
    else if (e.type === 'speech') { if (!S.paused && !(S.video && S.video.playing)) speechSign(S); return; }
    else if ((e.type === 'interim' || e.type === 'utterance') && S.paused) return;
    else if ((e.type === 'interim' || e.type === 'utterance') && S.video.playing) {
      if (e.type === 'utterance' && S.video.wake(e.text, recentMicPeak())) { talkOverVideo(); }
      return;
    }
    else if (e.type === 'interim') {
      // Talking over Crundi: cut it off the moment his words come.
      // Kid mode: a child talks over Cru all the time; Cru finishes, then answers (utter keeps the words).
      if (S.phase === 'speak') { if (S.kid) return; if (S.live && talksOver(e.text, S.lastSaid, Date.now() - S.hintAt <= HINT_MS ? 1 : 2)) { cutIn(); S.heard = e.text; } else return; }
      else if (echo(e.text)) return;
      else if (S.phase === 'listen' || S.phase === 'start') { S.phase = 'listen'; S.heard = e.text; S.quietSince = Date.now(); speechSign(S); }
      else if (S.phase === 'think') { if (S.kid) return; if (S.cue && talksOver(e.text, S.cue.text)) stopCue(); S.heard = (S.pending + ' ' + e.text).trim(); speechSign(S); }
    }
    // Said just before Cru began speaking (the server ended it while the stream was paused):
    // asked once Cru has finished, never dropped and never cutting Cru off.
    else if (e.type === 'utterance' && e.held && holdUtterance(S, e.text)) inputMode(false);
    else if (e.type === 'utterance') { if (S.phase === 'listen') S.pttSent = true; utter(e.text, false); }
    else if (e.type === 'error') { S.notice = e.error; }
    // A setting changed on the server (Cru's volume, say): picked up at once.
    else if (e.type === 'settings') { readSettings(); return; }
    render();
  }

  /**
   * A held utterance (see heard): while Cru speaks it waits as what he said
   * meanwhile, and afterSpeech asks it. False when it is not for holding
   * (Cru is not speaking, kid mode, a take-back): utter() has it as usual.
   */
  function holdUtterance(s, text) {
    var t = String(text || '').trim();
    if (!s || !t || s.kid || s.phase !== 'speak' || isDiscard(t)) return false;
    s.pendingTyped = false; s.pending = (String(s.pending || '') + ' ' + t).trim(); s.heard = s.pending;
    return true;
  }

  /** Crundi's own words heard back: while it speaks, or for ECHO_MS after. */
  function echo(t) { return S.lastSaid && (S.speaking || Date.now() - S.saidUntil <= ECHO_MS) && isEcho(t, S.lastSaid); }

  /** [tap]: Yes or No tapped: typed for the server's voice check, but it leaves the input mode as it was. */
  function utter(text, typed, tap) {
    var t = String(text || '').trim();
    if (!t || !S) return;
    // His words are in: he has finished speaking (a reply or news held for him goes after them).
    if (!typed) S.speechAt = 0;
    if (!typed && echo(t)) { S.heard = ''; render(); if (S.heldReply || S.reports.length) whenQuiet(); return; }
    // "Scratch that" alone (an older server passes it on): take back, never ask it.
    if (!typed && isDiscard(t)) { if (S.phase === 'speak') { S.pending = ''; S.pendingTyped = false; if (S.live) cutIn(); } else takeBack(true); render(); return; }
    // A real message from the owner: how it came in decides whether Cru speaks up unprompted until the next.
    if (!tap) inputMode(!!typed);
    // Kid mode: one thing at a time. Said while Cru thinks or talks: not saved up;
    // Cru says "wait a moment" (thinking) or shows its wait sign (talking), and
    // listens again once it has answered.
    if (S.kid && (S.phase === 'think' || S.phase === 'speak')) { kidWait(); return; }
    // Said over Crundi (the stream stayed on): cut it off and ask that now (over a line of the turn: next, as below).
    if (S.phase === 'speak') { if (!typed && !(S.live && talksOver(t, S.lastSaid, 1))) return; cutIn(); }
    if (S.phase === 'think') { S.pendingTyped = (S.pending ? S.pendingTyped : true) && !!typed; S.pending = (S.pending + ' ' + t).trim(); S.heard = S.pending; if (S.heldReply) whenQuiet(); render(); return; }
    if (S.phase === 'ended' && !typed) return;
    // "Hey Cru" while already awake: here at once, without asking Claude.
    if (isCalling(t)) { var h = hereLine(); S.asked = t; S.heard = ''; S.reply = h; S.detail = ''; S.notice = ''; S.quietSince = Date.now(); if (speaks(S, 'reply', typed)) speak(h); render(); return; }
    ask(t, false, typed);
  }

  /** News, unasked (a watched chat finished or waits on the owner): said now if Cru is just listening, else once it is free. */
  // ─── Chat view: the conversation as message bubbles, remembered on this device ───
  /** How long a screen Cru opened for its own news keeps listening for an answer, after saying it. */
  var REPORT_LINGER_MS = 8000;
  var CHAT_KEY = 'crundi_cru_chat_view';
  /** A speaking head in profile, sound coming from its mouth (the owner's drawing): tap to hear a reply; it is also the Speaking sign. */
  // speaking-head from the one set; a page whose set does not have it yet (an older one) gets the same drawing.
  var SPEAKER_SVG = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 21v-4.4C2.2 15.2 1.5 13 1.5 11 1.5 6.6 4.9 3.5 9 3.5c3.6 0 5.8 2.5 6 5.5l1.5 3-1.5.5v2c0 .8-.6 1.5-1.5 1.5h-2V21"/><path d="M18.5 10.5a4 4 0 0 1 0 5"/><path d="M21 8.5a7 7 0 0 1 0 9"/></svg>';
  function speakerIcon() { return icon('speaking-head') || SPEAKER_SVG; }
  function chatPref() { try { return localStorage.getItem(CHAT_KEY) !== '0'; } catch (e) { return true; } }
  /** The chat view on or off (floating and phone; docked, the conversation always shows). Kept on this device. */
  function chatView(on) {
    if (!S) return;
    S.chat = !!on;
    try { localStorage.setItem(CHAT_KEY, on ? '1' : '0'); } catch (e) { /* private mode */ }
    S.ov.classList.toggle('chat', S.chat);
    var b = S.ov.querySelector('.crv-chatb');
    if (b) { b.setAttribute('aria-pressed', S.chat ? 'true' : 'false'); b.classList.toggle('is-on', S.chat); b.title = S.chat ? 'Back to the voice view' : 'Chat view'; }
    if (chatOn() && (!S.msgs || unread)) loadChat(false); else renderChat(true);
    if (chatOn()) markSeen(); else setUnread(unread);
    layoutCells();
    render();
    // The voice view's field back in view: it draws its present state (the chat view has no field, D10).
    kick();
  }
  function loadChat(older) {
    if (!S) return;
    var s = S, before = older && s.msgs && s.msgs.length ? s.msgs[0].srv || s.msgs[0].at : 0;
    api('/api/voice/history?limit=40' + (before ? '&before=' + before : '')).then(function (r) {
      if (S !== s || !r || r.ok === false) return;
      var raw = r.turns || [];
      if (older) s.msgs = expandTurns(raw).concat(s.msgs || []); else takeTurns(s, raw);
      s.moreChat = !!r.more;
      renderChat(!older);
    }).catch(function () { s.lk.miss = true; /* the socket back asks again (catchUp) */ });
  }
  /**
   * A turn from the history with lines said during it (say_now): his words, each line, then the answer, each its
   * own message. The turn's workings (an older server has none) stay with his words: they come right under them.
   */
  function expandTurns(list) {
    var out = [];
    (list || []).forEach(function (t) {
      var ups = Array.isArray(t.updates) ? t.updates.filter(function (u) { return String(u || '').trim(); }) : [];
      if (!ups.length) { out.push(t); return; }
      if (t.said) out.push({ at: t.at, said: t.said, speak: '', show: '', device: t.device, workings: t.workings });
      ups.forEach(function (u) { out.push({ at: t.at, said: '', speak: String(u).trim(), show: '', report: t.report }); });
      out.push({ at: t.at, said: '', speak: t.speak || '', show: t.show || '', media: t.media, report: t.report });
    });
    return out;
  }
  /** A finished exchange (or Cru speaking up) joins the chat view as it happens. */
  function chatAdd(said, speak, show, media) {
    var mm = mediaOf(media);
    if (!S || (!said && !speak && !show && !mm.length)) return;
    if (!S.msgs) S.msgs = [];
    S.msgs.push({ at: Date.now(), said: said || '', speak: speak || '', show: show || '', media: mm, live: true });
    if (chatOn()) renderChat(true);
  }
  /**
   * While Cru answers: what waits to be asked next (said or typed meanwhile),
   * shown as queued and asked as soon as the answer comes; and the words still
   * coming in (what was asked is in the conversation already). As the
   * phone's CruChat.queued and CruChat.hearing.
   */
  // Also while Cru speaks: words held then (holdUtterance) stay in sight as queued, never vanish (12 Nov).
  function queuedOf(st) { return st && (st.phase === 'think' || st.phase === 'speak') ? String(st.pending || '').trim() : ''; }
  function hearingOf(st) {
    var h = String((st && st.heard) || '').trim();
    if (!h) return '';
    if (st.phase === 'listen') return h;
    if (st.phase !== 'think') return '';
    var p = String(st.pending || '').trim(), rest = p && h.indexOf(p) === 0 ? h.slice(p.length).trim() : h;
    return rest === String(st.asked || '').trim() || rest === p ? '' : rest;
  }
  // ─── What Cru showed in its replies (voice/reply-media.js) ───
  /** Cru's media session on the server (chat-media.js): where its pictures and files are kept. */
  var CRU_MEDIA = 'cru-voice';
  /** A reply's media as it came (a turn, a report, the history): only objects with a kind. */
  function mediaOf(list) { return (Array.isArray(list) ? list : []).filter(function (x) { return x && typeof x === 'object' && typeof x.kind === 'string'; }).slice(0, 24); }
  /**
   * The reply's cards, drawn here with the live screen's blocks, and a place
   * for the rest (pictures, players, files, frames), which the chat panel's
   * own code draws (mountReplyMedia). Every text escaped.
   */
  function replyMediaHtml(m, i, time) {
    var cards = m.media.filter(function (x) { return x.kind === 'card'; });
    var other = m.media.length > cards.length;
    return '<div class="crv-mm">' + cards.map(function (c) {
      return '<div class="crv-card">' + (c.title ? '<div class="crv-card-t">' + esc(c.title) + '</div>' : '') + blocksHtml(c.blocks) + '</div>';
    }).join('') + (other ? '<div class="crv-mm-x" data-mi="' + i + '"></div>' : '') + (time ? '<time>' + esc(time) + '</time>' : '') + '</div>';
  }
  /** The chat panel's media node for a reply, made once per message (scrolling back and forth loads nothing twice). */
  function mountReplyMedia(list) {
    Array.prototype.forEach.call(list.querySelectorAll('.crv-mm-x[data-mi]'), function (slot) {
      var m = S.msgs && S.msgs[Number(slot.getAttribute('data-mi'))];
      if (!m || !m.media) return;
      if (m._mediaNode === undefined) {
        var node = null;
        try {
          var items = m.media.filter(function (x) { return x.kind !== 'card'; });
          if (S.opts.replyMedia) node = S.opts.replyMedia(items);
          else if (window.CrundiWidgets && window.CrundiWidgets.replyMedia) node = window.CrundiWidgets.replyMedia(CRU_MEDIA, items);
        } catch (e) { node = null; }
        m._mediaNode = node || null;
      }
      if (m._mediaNode) slot.appendChild(m._mediaNode);
      else slot.textContent = 'This needs a newer page to show.';
    });
  }
  /** A reply's words: the chat panel's Markdown when the page has it (as a Claude chat's), else plain. */
  /** The voice view's detail as Markdown in its own scrolling block (plain lines kept when the page has no Markdown). */
  function detailBody(t) { var h = replyHtml(t); return h.indexOf('<div class="crv-md">') === 0 ? h : '<div class="crv-md crv-md--plain">' + h + '</div>'; }
  function replyHtml(t) {
    try { if (window.CrundiChat && typeof window.CrundiChat.md === 'function') return '<div class="crv-md">' + window.CrundiChat.md(String(t || '')) + '</div>'; } catch (e) { /* plain below */ }
    return esc(t);
  }
  function renderChat(toEnd) {
    if (!S || !chatOn()) return;
    var box = S.ov.querySelector('.crv-chat'), list = S.ov.querySelector('.crv-msgs');
    var dayOf = function (at) { var d = new Date(at); return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); };
    var now = Date.now(), h = '', lastDay = '';
    // Thinking and Speaking in the conversation, as other chat apps show them: the speaking head by the reply being
    // said is on, typing dots where the next reply will appear.
    var sayingAt = speakingIndex(S.msgs || [], S.phase, S.lastSaid);
    var req = S.req && !S.req.done && S.phase === 'think' ? S.req : null;
    (S.msgs || []).forEach(function (m, i) {
      // A marker before the first message of each local day (the chat panel's own words, CrundiDS.dayLabel).
      var day = dayOf(m.at);
      if (day !== lastDay) { lastDay = day; var dl = window.CrundiDS && window.CrundiDS.dayLabel ? window.CrundiDS.dayLabel(m.at, now) : ''; if (dl) h += '<div class="crv-day">' + esc(dl) + '</div>'; }
      if (m.said) h += '<div class="crv-m me">' + saidHtml(m.said) + '<time>' + esc(clock(m.at)) + '</time></div>';
      // His turn's workings, right under his words: finished (from the answer or the history), or live while it runs.
      if (m.said) {
        if (req && m.key === req.id) h += workingsHtml(m.key, req.steps || [], 0, true);
        else if (m.workings && m.workings.length) h += workingsHtml(m.key || ('t' + m.at + ':' + i), m.workings, m.at, false);
        // It never got an answer: said so in its place, and the same message can be sent again from here.
        if (m.lost) h += '<div class="crv-again"><span class="crv-note">' + LOST + '</span><button type="button" class="ds-btn ds-btn--sm" data-resend="' + esc(m.key) + '">Resend</button></div>';
      }
      // The speaking head at the reply's right edge, on the line with its time: says this reply aloud on a tap (a
      // typed turn's reply is not said on its own), and is on while this reply is being said (tap again: stop).
      // The written detail (show) under the spoken reply: one folded row, opened in place (it can be very long).
      var dk = 'd' + (m.key || (m.at + ':' + i)), dOpen = !m.speak || !!S.openD[dk];
      if (m.speak || m.show) h += '<div class="crv-m cru">' + replyHtml(m.speak || '') + (m.show ? (m.speak ? detailRow(dk, m.show, dOpen) : '') + (dOpen ? '<div class="d">' + replyHtml(m.show) + '</div>' : '') : '') + '<div class="crv-meta"><time>' + esc(clock(m.at)) + '</time>'
        + (m.speak ? (i === sayingAt
          ? '<button type="button" class="ds-ib ds-ib--row crv-say is-on" data-say="' + i + '" title="Cru is saying this: tap to stop" aria-label="Cru is saying this: tap to stop">'
          : '<button type="button" class="ds-ib ds-ib--row crv-say" data-say="' + i + '" title="Say it aloud" aria-label="Say it aloud">') + speakerIcon() + '</button>' : '') + '</div></div>';
      // What the reply showed (pictures, players, files, frames, cards), under its words, as a Claude chat shows them.
      if (m.media && m.media.length) h += replyMediaHtml(m, i, !(m.speak || m.show) ? clock(m.at) : '');
    });
    // Cru thinking, then what is queued for next, then the words being heard right now.
    if (S.phase === 'think') h += '<div class="crv-typing" role="img" aria-label="Cru is thinking"><i></i><i></i><i></i></div>';
    var queued = queuedOf(S), hearing = hearingOf(S);
    // Each faded bubble has its own X (the owner, 10 Nov): that phrase goes before it reaches Cru; the answer
    // being worked on is not touched.
    var drop = function (which) { return '<button type="button" class="ds-ib ds-ib--row crv-drop" data-drop="' + which + '" title="Cancel this: it is not sent" aria-label="Cancel this message">' + icon('x') + '</button>'; };
    if (queued) h += '<div class="crv-lw">' + drop('queued') + '<div class="crv-m me live">' + esc(queued) + '<time>Queued: Cru answers it next</time></div></div>';
    if (hearing) h += '<div class="crv-lw">' + (S.cancellable ? drop('hearing') : '') + '<div class="crv-m me live">' + esc(hearing) + '</div></div>';
    // What the voice view shows under the reply: a question's Yes and No, and a note (an error, "compacted").
    if (S.question && S.phase !== 'think') h += '<div class="crv-yesno"><span class="crv-yesno__t">' + (S.kb ? 'Type yes or no' : 'Say yes or no') + '</span><button type="button" class="ds-btn ds-btn--sm" data-yn="Yes, go ahead.">Yes</button><button type="button" class="ds-btn ds-btn--sm" data-yn="No, don\'t.">No</button></div>';
    if (S.notice && !(S.lost && S.notice === LOST)) h += '<div class="crv-note">' + esc(S.notice) + '</div>';
    // Rebuilt only when it changed: render() runs on every word heard.
    if (h === S.chatHtml && !toEnd) return;
    S.chatHtml = h;
    var nearEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
    list.innerHTML = h || '<div class="crv-empty">No messages yet.</div>';
    mountReplyMedia(list);
    S.ov.querySelector('.crv-more').hidden = !S.moreChat;
    if (toEnd || nearEnd || S.chatStick) { box.scrollTop = box.scrollHeight; S.chatStick = true; }
  }

  /** The message whose reply is being said now (the last with those words), or -1 (as the phone's CruChat.speakingIndex). */
  function speakingIndex(msgs, phase, lastSaid) {
    if (phase !== 'speak') return -1;
    var t = String(lastSaid || '').trim();
    if (!t) return -1;
    for (var i = msgs.length - 1; i >= 0; i--) if (String(msgs[i].speak || '').trim() === t) return i;
    return -1;
  }
  /** The speaker on a reply: said now, when Cru is just listening (not while it thinks, talks or hears him). */
  function sayAgain(i) {
    var m = S && S.msgs && S.msgs[i];
    if (!m || !m.speak) return;
    // Tapped while it says this one: stop, and listen (as tapping over Cru does).
    if (S.phase === 'speak' && i === speakingIndex(S.msgs, S.phase, S.lastSaid)) { cutIn(); askHeld(); render(); return; }
    if (S.phase !== 'listen' || S.heard || S.pending || !speaks(S, 'tap')) return;
    S.quietSince = Date.now();
    speak(m.speak);
    render();
  }

  /**
   * He has begun speaking and not finished (12 Nov, the owner: "first he should be able to finish his
   * speaking, then the response arrives"): speech started, or words heard, within his pause (the
   * server's pauseMs, plus a margin), and no utterance since. Talking over Cru while it speaks is barge-in, not this.
   */
  var HELD_MAX_MS = 8000;
  function talkingMs(s) { return Math.min(5000, Math.max(1000, Number(s && s.settings && s.settings.pauseMs) || 2000)) + 700; }
  function talking(s, now) { return !!(s && !s.kid && s.speechAt && (now || Date.now()) - s.speechAt < talkingMs(s)); }
  /** A sign he is speaking (Deepgram's speech started, his words): only while Cru listens or thinks. */
  function speechSign(s, now) { if (s && !s.kid && (s.phase === 'listen' || s.phase === 'think')) s.speechAt = now || Date.now(); }

  /** Whether news can be told now: Cru is listening, and the owner is neither speaking nor waiting on an answer. */
  function canTell(s, now) { return !!s && s.phase === 'listen' && !s.pending && !s.heard && !talking(s, now); }

  /**
   * He has stopped (his words came, or nothing came after the sign): the reply held for him goes on,
   * or the news waiting is told. Still talking: looked at again when his pause would be over.
   */
  /**
   * A line Cru says during its turn (say_now, voice/say-now.js), for the request this screen is waiting
   * on: its own message in the conversation, and said now (Cru keeps working meanwhile). One being said:
   * the next waits for it. He typed, Cru is muted, or he is speaking: only shown. The server is told
   * once it has been said (or shown), so Cru's next step (the next ring, the next line) lines up with it.
   */
  function sayUpdate(e) {
    var rq = S.req, text = String(e.speak || '').trim();
    if (!rq || !e.id || e.requestId !== rq.id || rq.turn !== S.turn || rq.had[e.id]) return;
    rq.had[e.id] = 1;
    if (!text) { ackUpdate(e.id, 'shown'); return; }
    rq.shown = true;
    chatAdd('', text, '', null);
    var mid = S.phase === 'speak' && S.midTurn === S.turn;
    if (S.phase !== 'think' && !mid) { ackUpdate(e.id, 'shown'); render(); return; }
    if (!speaks(S, 'reply', rq.typed) || talking(S)) { if (!mid) { S.reply = text; S.detail = ''; } ackUpdate(e.id, 'shown'); render(); return; }
    if (mid) { S.updQ.push({ id: e.id, text: text }); return; }
    sayLine(e.id, text);
  }
  function sayLine(id, text) {
    S.midTurn = S.turn; S.updId = id; S.reply = text; S.detail = ''; S.notice = '';
    clearTimeout(S.thinkTimer);
    speak(text);
    render();
  }
  function ackUpdate(id, how) { if (id) post('/api/voice/update/ack', { id: id, how: how }).catch(function () { /* the tool stops waiting by itself */ }); }
  /** Lines still waiting to be said: only shown (the answer is here, or he cut in). */
  function dropUpdQ() { var q = (S && S.updQ) || []; if (S) S.updQ = []; q.forEach(function (u) { ackUpdate(u.id, 'shown'); }); }
  /** A line of the turn has been said: back to thinking (the turn goes on), then the next line, or the answer held for it. */
  function afterLine() {
    var id = S.updId; S.updId = ''; S.midTurn = 0;
    ackUpdate(id, 'said');
    S.speaking = false; S.saidUntil = Date.now(); S.unknownVoice = false;
    S.phase = 'think'; S.heard = S.pending || ''; S.quietSince = Date.now();
    resumeStream();
    // The answer came while the line was said: it waits for him now, capped as every hold (HELD_MAX_MS from here).
    if (S.heldReply) { if (!S.heldAt) S.heldAt = Date.now(); dropUpdQ(); whenQuiet(); render(); return; }
    var nx = S.updQ.shift();
    if (nx && !talking(S)) { sayLine(nx.id, nx.text); return; }
    if (nx) { ackUpdate(nx.id, 'shown'); dropUpdQ(); }
    // The calm pulse again while the answer is worked on.
    var s0 = S, turn = S.turn, pulse = function () { if (S !== s0 || S.phase !== 'think' || S.turn !== turn) return; tone('think'); S.thinkTimer = setTimeout(pulse, 4000); };
    clearTimeout(S.thinkTimer); S.thinkTimer = setTimeout(pulse, 4000);
    render();
  }
  /** Crundi has stopped talking: the microphone goes back to the server (as afterSpeech). */
  function resumeStream() {
    if (S.live) { said(); releaseLater(); }
    else setTimeout(function () { if (S && (S.phase === 'listen' || S.phase === 'think')) { S.streaming = true; try { S.ws && S.ws.send(JSON.stringify({ type: 'resume' })); } catch (e) { /* gone */ } } }, PAUSE_AFTER_SPEECH_MS);
  }

  function whenQuiet() {
    if (!S) return;
    clearTimeout(S.quietTimer); S.quietTimer = null;
    // An answer waits for him to finish, but not for ever: signs of speech with no words (noise, a cue heard back)
    // would hold it, and the screen with it, on Thinking (18 Dec). Past HELD_MAX_MS it goes; his words, when they
    // come, are asked next (or talk over it).
    var heldLong = S.heldReply && S.heldAt && Date.now() - S.heldAt >= HELD_MAX_MS;
    if (talking(S) && !heldLong) { S.quietTimer = setTimeout(whenQuiet, Math.max(100, Math.min(talkingMs(S) - (Date.now() - S.speechAt) + 50, S.heldReply && S.heldAt ? HELD_MAX_MS - (Date.now() - S.heldAt) + 10 : 1e9))); return; }
    // (A hold that ends in another, the answer's own after a say_now line's, keeps its start: one cap for both.)
    if (S.heldReply) { var f = S.heldReply; S.heldFrom = S.heldAt; S.heldReply = null; S.heldAt = 0; try { f(); } finally { if (S) S.heldFrom = 0; } return; }
    if (S.reports.length && canTell(S)) { var q = S.reports.shift(); tell(q.speak, q.show, q.media); }
  }

  /**
   * The answer has been said (or shown): the next news waiting, if any, made
   * ready to tell; null when there is none, or what he said meanwhile goes first.
   * Cru is back to listening before it is told (12 Nov: told from 'think' or
   * 'speak', tell() queued it again and the screen stayed thinking for good:
   * the report never came, and what the owner said next waited for ever).
   */
  function nextReport(s) {
    if (!s || !s.reports || !s.reports.length || s.pending) return null;
    s.phase = 'listen'; s.heard = '';
    return s.reports.shift();
  }

  function tell(say, show, media) {
    if (!S) return;
    if (!canTell(S)) { S.reports.push({ speak: say, show: show, media: media }); if (talking(S)) whenQuiet(); return; }
    S.reply = say; S.detail = show; S.heard = ''; S.notice = ''; S.question = ''; S.quietSince = Date.now();
    if (!caughtAlready(say, show, media)) chatAdd('', say, show, media);
    // Unprompted: said only while the owner is talking to Cru (his last message spoken) and its voice is on.
    if (say && speaks(S, 'unprompted')) speak(say); else afterSpeech();
    render();
  }

  /**
   * Whether Cru says this aloud. [kind]: 'reply' (the answer to what he just sent, [typed] or said),
   * 'unprompted' (news, a wake-up, a report, a panel's say: follows how his last message came in),
   * 'tap' (the speaker on a bubble). Muted, nothing is said. Kid mode always talks.
   */
  function speaks(s, kind, typed) {
    if (!s) return false;
    if (s.kid) return true;
    if (s.voiceOff) return false;
    if (kind === 'reply') return !typed;
    // Keyboard mode (S.kb, no microphone: chat): shown, never said (as on the phone).
    if (kind === 'unprompted') return !s.lastTyped && !s.kb;
    return true;
  }

  // ─── Cru's voice: muted, and the owner's last input mode (both kept on this device) ───
  var QUIET_KEY = 'crundi_cru_voice_off', TYPED_KEY = 'crundi_cru_last_typed';
  function quietPref() { try { return localStorage.getItem(QUIET_KEY) === '1'; } catch (e) { return false; } }
  function typedPref() { try { return localStorage.getItem(TYPED_KEY) === '1'; } catch (e) { return false; } }
  function inputMode(typed) {
    if (!S || S.lastTyped === typed) return;
    S.lastTyped = typed;
    try { localStorage.setItem(TYPED_KEY, typed ? '1' : '0'); } catch (e) { /* private mode */ }
  }
  /** Cru's voice off, as the "…" menu's switch shows it (drawn again if the menu is open). */
  function quietButton() {
    if (S && S.menuEl && !S.menuEl.hidden) drawMenu();
  }
  /** Type to Cru, pressed while typing (the kid screen's big keyboard button shows it). */
  function kbButton() {
    var b = S && S.ov.querySelector('.crv-kbb'); if (!b) return;
    b.setAttribute('aria-pressed', S.kb ? 'true' : 'false');
    b.title = S.kb ? 'Back to voice' : 'Type to Cru';
  }
  /** The mute button: muted, Cru stops talking now and says nothing more (replies shown) until it is turned on again. */
  function voiceOff(on) {
    if (!S || S.kid) return;
    S.voiceOff = !!on;
    try { localStorage.setItem(QUIET_KEY, S.voiceOff ? '1' : '0'); } catch (e) { /* private mode */ }
    S.ov.classList.toggle('quiet', S.voiceOff);
    quietButton();
    if (S.voiceOff && S.phase === 'speak') { cutIn(); askHeld(); }
    render();
  }

  /** What Cru says when called while it is already listening, one at random, never the same twice running (as the phone's Speech.HERE). */
  var HERE = ['Sir?', 'Yes?', 'Yes, Sir?', "I'm here, Sir.", 'Listening, Sir.', 'Here, Sir.', 'At your service, Sir.', "Yes, Sir. I'm listening.", 'Go ahead, Sir.'];
  var lastHere = '';
  function hereLine() { var c = HERE.filter(function (x) { return x !== lastHere; }); lastHere = c[Math.floor(Math.random() * c.length)]; return lastHere; }
  /** Just "Hey Cru", or the name alone (the phone's Speech.isCalling). */
  function isCalling(t) {
    var w = String(t).toLowerCase().split(/[^\p{L}\p{N}']+/u).filter(Boolean);
    while (w.length && /^(hey|hi|hello|ok|okay|oi|yo)$/.test(w[0])) w.shift();
    return w.length > 0 && w.length <= 2 && w.every(function (x) { return /^(cru|crew|kru|krew|crue|crews)$/.test(x); });
  }

  /**
   * [keep]: the last answer stays on screen (it was cut short by what the owner said meanwhile).
   * [typed]: typed here, not spoken: the server's voice check does not apply (capability 'voice-speaker').
   */
  // ─── Files and dropped items for Cru ───
  var ATT_MAX = 50 * 1024 * 1024;
  function attReady() { return !!(S && S.att && S.att.some(function (a) { return a.id || a.ref; })); }
  /** What goes with the next turn: the uploaded files and the dropped references; the tray empties. */
  function takeAtt() {
    var list = (S && S.att) || [];
    var ready = list.filter(function (a) { return a.id || a.ref; });
    S.att = list.filter(function (a) { return a.up; });
    renderAtt();
    return {
      attachments: ready.filter(function (a) { return a.id; }).map(function (a) { return a.id; }),
      refs: ready.filter(function (a) { return a.ref; }).map(function (a) { return a.ref; }),
      label: ready.map(function (a) { return a.ref ? '[The owner dropped in: ' + a.ref + ']' : '[The owner attached: "' + a.name + '" (' + (a.kind || 'file') + '), id ' + a.id + '.]'; }).join('\n'),
    };
  }
  function addRef(t) {
    if (!S) return;
    t = String(t).replace(/\s+/g, ' ').trim().slice(0, 400);
    if (!t) return;
    (S.att = S.att || []).push({ ref: t, name: t });
    renderAtt(); S.quietSince = Date.now();
  }
  /** A smaller JPEG of a picture, for Cru to look at (big photos stay whole for passing on). */
  function previewOf(file) {
    return new Promise(function (done) {
      if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) { done(null); return; }
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var k = Math.min(1, 1568 / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
        var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        var d = c.toDataURL('image/jpeg', 0.85); done({ b64: d.slice(d.indexOf(',') + 1), thumb: d });
      };
      img.onerror = function () { URL.revokeObjectURL(url); done(null); };
      img.src = url;
    });
  }
  function readB64(file) {
    return new Promise(function (done, fail) { var r = new FileReader(); r.onload = function () { var d = String(r.result); done(d.slice(d.indexOf(',') + 1)); }; r.onerror = function () { fail(new Error('Could not read the file')); }; r.readAsDataURL(file); });
  }
  function attachFiles(files) {
    if (!S || S.kid) return;
    Array.prototype.slice.call(files || [], 0, 10).forEach(function (file) {
      var a = { name: file.name || 'file', up: true }, s = S;
      (S.att = S.att || []).push(a); renderAtt();
      if (file.size > ATT_MAX) { a.up = false; a.bad = 'Too large (50 MB at most)'; renderAtt(); return; }
      previewOf(file).then(function (pv) {
        if (pv) { a.thumb = pv.thumb; renderAtt(); }
        return readB64(file).then(function (b64) {
          return post('/api/voice/attach', { name: file.name, type: file.type, data: b64, preview: pv ? pv.b64 : undefined, from: 'web' });
        });
      }).then(function (r) {
        if (S !== s) return;
        a.up = false;
        if (r && r.ok) { a.id = r.id; a.kind = r.kind; a.name = r.name; }
        else a.bad = (r && /404|not found/i.test(r.error || '')) ? 'This server does not take files for Cru yet: update it' : ((r && r.error) || 'Could not attach');
        renderAtt();
      }).catch(function (e) { if (S === s) { a.up = false; a.bad = e.message || 'Could not attach'; renderAtt(); } });
    });
    S.quietSince = Date.now();
  }
  function renderAtt() {
    if (!S) return;
    var box = S.ov.querySelector('.crv-att'), list = S.att || [];
    box.hidden = !list.length;
    box.innerHTML = list.map(function (a, i) {
      return '<span class="crv-chip' + (a.up ? ' is-up' : '') + (a.bad ? ' is-bad' : '') + '" title="' + esc(a.bad || a.name) + '">' + (a.thumb ? '<img src="' + a.thumb + '" alt="">' : '') + '<span>' + esc(a.bad ? a.name + ': ' + a.bad : a.name) + '</span><button type="button" class="ds-ib" data-i="' + i + '" title="Remove" aria-label="Remove">' + icon('x') + '</button></span>';
    }).join('');
    Array.prototype.forEach.call(box.querySelectorAll('button'), function (b) { b.onclick = function (e) { e.stopPropagation(); S.att.splice(Number(b.getAttribute('data-i')), 1); renderAtt(); }; });
  }

  /** A message of the owner's in the chat view: attached files and dropped items as chips. */
  function saidHtml(t) {
    return String(t || '').split('\n').map(function (l) {
      var m = l.match(/^\[The owner attached: "([^"]*)" \(([a-z]+)[^)]*\)/);
      if (m) return '<span class="att">' + esc(m[1]) + ' · ' + esc(m[2]) + '</span>';
      var r = l.match(/^\[The owner dropped in: (.*)\]$/);
      if (r) return '<span class="att">' + esc(r[1]) + '</span>';
      return esc(l);
    }).join('<br>');
  }

  /** A soft "sent", then, while Cru thinks, a calm pulse every few seconds (no spoken "let me check"). */
  function thinkSounds(turn) {
    tone('sent');
    clearTimeout(S.thinkTimer);
    var s0 = S, pulse = function () { if (S !== s0 || S.phase !== 'think' || S.turn !== turn) return; tone('think'); S.thinkTimer = setTimeout(pulse, 4000); };
    S.thinkTimer = setTimeout(pulse, 1400);
  }
  var LOST = 'Could not reach the server';
  /**
   * Resend, on a turn that was lost: the same request (voice/turns.js: had it arrived after all, its answer comes and it
   * is not run again), its answer in its place in the conversation. Not while another turn is being answered.
   */
  function resendLost(rq) {
    if (!S || !rq || !rq.done || S.kid || S.phase === 'think') return;
    if (S.phase === 'speak') cutIn();
    rq.turn = ++S.turn; rq.done = false; rq.lost = 0; rq.again = false; rq.at = Date.now(); rq.resent = true;
    if (rq.mine) rq.mine.lost = null;
    S.req = rq; S.updQ = []; S.lost = null; S.phase = 'think'; S.asked = S.heard = rq.mine ? rq.mine.said : ''; S.reply = ''; S.detail = ''; S.question = ''; S.notice = ''; S.quietSince = Date.now();
    thinkSounds(rq.turn);
    render(); renderChat();
    post('/api/voice/turn', rq.body).then(rq.handle).catch(rq.fail);
  }

  function ask(t, keep, typed, hidden) {
    // Words held while Cru spoke (holdUtterance), then he talked over it: one request, his words in order.
    if (!hidden && S.phase !== 'think' && String(S.pending || '').trim()) { t = (S.pending + ' ' + (t || '')).trim(); typed = !!typed && !!S.pendingTyped; S.pending = ''; S.pendingTyped = false; }
    S.waitSaid = false; if (S.kid) loadKidWait();
    if (!hidden) { S.reportOnly = false; S.reportCloseAt = 0; }
    // Sent: the chat view goes to it, wherever it was scrolled (renderChat, from render below).
    if (!hidden) S.chatStick = true;
    S.phase = 'think'; S.asked = hidden ? '' : t; S.heard = hidden ? '' : t; if (!keep) { S.reply = ''; S.detail = ''; } S.question = ''; S.notice = ''; S.lost = null; S.quietSince = Date.now();
    var turn = ++S.turn;
    thinkSounds(turn);
    render();
    var att = hidden ? { attachments: [], refs: [] } : takeAtt();
    if (att.attachments.length || att.refs.length) { S.asked = att.label + (t ? '\n' + t : ''); S.heard = S.asked; render(); }
    // What he said or typed is in the conversation at once, not only once answered (10 Nov: a typed
    // "Yes" never appeared). The id makes a resend of this request get this turn's answer (voice/turns.js).
    var requestId = 'w' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10), mine = null;
    if (!hidden && S.asked) { mine = { at: Date.now(), said: S.asked, speak: '', show: '', live: true, key: requestId }; (S.msgs = S.msgs || []).push(mine); if (S.chat) renderChat(true); }
    // What Cru says during this turn (say_now) comes on the socket for this request (sayUpdate).
    var rq = S.req = { id: requestId, turn: turn, typed: !!typed, had: {}, shown: false, at: Date.now(), done: false, mine: mine }; S.updQ = [];
    // The same request again gets the same turn's answer (voice/turns.js): sent again when the line comes back (resendTurn).
    rq.body = { text: t, where: turnWhere(), page: S.opts.pageId || undefined, locked: false, typed: !!typed, attachments: att.attachments, refs: att.refs, requestId: requestId, sayNow: !S.kid };
    // The network gone on the way (a phone changing networks, a tunnel restarting): the turn is held and asked for
    // again (the same request: the same answer), a few times over NET_TRIES_MS and whenever the line comes back
    // (resendTurn); only when that fails too is the error shown.
    rq.fail = function (e) {
      if (!S || rq.done || S.turn !== rq.turn || S.phase !== 'think') return;
      if (lostOnWay(e) && retryLost(rq)) return;
      rq.done = true; settleWorkings(rq, null); S.notice = (e && e.message && !lostOnWay(e) ? e.message : '') || LOST;
      // Lost: it can be sent again (Resend), by his words and in the voice view.
      if (mine && !S.kid && (!e || lostOnWay(e))) { mine.lost = rq; S.lost = rq; }
      afterSpeech(); render();
    };
    rq.handle = function handle(r) {
      if (!S) return;
      // The first answer settles the turn; a resend's copy of it (or the first, after a resend) is not applied twice.
      if (rq.done) return;
      // A gateway's error (the tunnel between, not Cru): as a lost response, asked for again.
      if (r && r.ok === false && /^HTTP 50[234]$/.test(r.error || '')) { rq.fail({ name: 'TypeError', message: r.error }); return; }
      // Cru is still saying a line of this turn (say_now): the answer comes once it has been said.
      if (S.turn === rq.turn && S.phase === 'speak' && S.midTurn === rq.turn) { S.heldReply = function () { handle(r); }; return; }
      // Cancelled: never said or shown as an error, just what it had already done; the message goes. Still waited
      // on (cancelled from elsewhere: the server, another screen), the turn ends here, back to listening.
      if (r && r.cancelled) {
        rq.done = true; settleWorkings(rq, r);
        if (mine && S.msgs) { S.msgs = S.msgs.filter(function (m) { return m !== mine; }); renderChat(); }
        if (S.turn === rq.turn && S.phase === 'think') { clearTimeout(S.thinkTimer); stopCue(); dropUpdQ(); S.question = ''; S.closing = false; S.notice = cancelledNotice(r.acted); afterSpeech(); render(); return; }
        if (S.phase === 'listen' && !S.heard) { S.notice = cancelledNotice(r.acted); render(); }
        return;
      }
      // Taken back meanwhile (or a newer question): not this answer's place.
      if (S.turn !== rq.turn || S.phase !== 'think') { rq.done = true; settleWorkings(rq, r); renderChat(); return; }
      rq.done = true;
      var ok = r && r.ok;
      // The turn's Workings row: finished now, from the answer (or the steps seen, from an older server), whatever
      // order its last steps came in.
      settleWorkings(rq, r);
      // Lines of this turn not said yet are only shown now (the answer is here); any this screen never got
      // (its socket dropped) join the conversation before the answer.
      dropUpdQ();
      if (ok && Array.isArray(r.updates)) r.updates.forEach(function (u) { if (u && u.id && !rq.had[u.id] && String(u.speak || '').trim()) { rq.had[u.id] = 1; rq.shown = true; chatAdd('', String(u.speak).trim(), '', null); } });
      S.reply = ok ? (r.speak || '') : ''; S.detail = ok ? (r.show || '') : ''; S.notice = ok ? '' : (r && r.error || 'Something went wrong');
      // The kid screen never shows a grown-up's error.
      if (!ok && S.kid) S.notice = 'Oops! I need a grown-up to help me. Let\'s try again soon!';
      S.question = ok && r.pending && r.pending.length ? r.pending[0].question : '';
      // The owner is done: close once the goodbye has been said.
      S.closing = !!(ok && r.close);
      // Background listening is the phone's: the server tells every open app (voice-phone-action-push); an older server cannot.
      if (ok && r.phoneActions && r.phoneActions.length) S.notice = !(S.opts.capabilities && S.opts.capabilities.indexOf && S.opts.capabilities.indexOf('voice-phone-action-push') < 0) ? 'Sent to the phone: the Crundi app does it while it is open there.' : 'Background listening is for the phone: turn it on from the Crundi app.';
      // Another voice ("Only act on my voice"): answered, but nothing was changed.
      if (ok && r.speaker && r.speaker.unrecognised) S.notice = 'Cru could not recognise who was speaking, so nothing was changed.';
      // Cru may have just turned itself up or down: the reply says so in the new volume.
      if (ok && typeof r.volume === 'number' && S.settings) { S.settings.volume = r.volume; applyVolume(); }
      // Kid Cru's mood: how lively its voice is.
      S.expr = ok && typeof r.expressivity === 'number' ? r.expressivity : null;
      var say = ok ? S.reply : S.notice;
      // After lines said during the turn, the answer is a message of its own (below them), not under his words.
      if (ok && rq.shown) { S.lastChatAsked = S.asked; chatAdd('', S.reply, S.detail, r.media); }
      else if (ok) { S.lastChatAsked = S.asked; if (mine && S.msgs && S.msgs.indexOf(mine) >= 0) { mine.speak = S.reply; mine.show = S.detail; mine.media = mediaOf(r.media); if (S.chat) renderChat(true); } else chatAdd(S.asked, S.reply, S.detail, r.media); }
      api('/api/voice/settings').then(function (s) { if (S && s && s.ok !== false) { var v = S.settings && S.settings.ttsVoice, r = S.settings && S.settings.speechRate; S.settings = s; applyVolume(); refreshData(); if (s.ttsVoice !== v || s.speechRate !== r || s.deepgramLimitReached) loadCues(); } });
      var go = function () {
        if (!S || S.turn !== rq.turn || S.phase !== 'think') return;
        // The owner spoke again while Crundi thought: that goes now, the answer stays on screen unsaid.
        if (S.pending) { var p = S.pending, pt = !!S.pendingTyped; S.pending = ''; S.pendingTyped = false; S.closing = false; stopCue(); ask(p, true, pt); render(); return; }
        // Typed: the answer is read, not said (no speech is made for it, so Cru works
        // without Deepgram); the speaker on its bubble says it. Muted, nothing is said. Kid mode always talks.
        if (say && speaks(S, 'reply', typed)) speak(say); else { stopCue(); afterSpeech(); }
        render();
      };
      // He has begun speaking again: he finishes first (whenQuiet), then what he said goes, or this is said.
      if (talking(S)) { S.heldReply = go; S.heldAt = S.heldFrom || Date.now(); whenQuiet(); render(); return; }
      go();
    };
    post('/api/voice/turn', rq.body).then(rq.handle).catch(rq.fail);
  }
  /**
   * A turn's steps are over: its Workings row becomes the finished one (chevron, the final count), from the
   * answer's workings, else the steps this screen saw with none left running. Any order: a step's end that comes
   * after the answer changes nothing (the request is no longer live: renderChat shows m.workings).
   */
  function settleWorkings(rq, r) {
    var m = rq && rq.mine;
    if (!m) return;
    var w = r && Array.isArray(r.workings) && r.workings.length ? r.workings : (rq.steps || []).filter(Boolean).map(function (x) { return { tool: x.tool, what: x.what, ok: x.running ? true : x.ok !== false, ms: x.ms || 0 }; });
    if (w.length) m.workings = w;
  }
  /**
   * The answer to the turn being waited on, asked for again (18 Dec): its response can be lost on the way (a phone
   * changing networks, a dropped tunnel) and nothing else would end Thinking. Safe: the server gives a resend of the
   * same request the same turn's result (voice/turns.js), never a second run. On events only (the voice socket back,
   * the page shown again, the network back), never on a clock.
   */
  /** A request that never reached an answer: the network, not the server (fetch's TypeError, a gateway's 502 to 504). */
  function lostOnWay(e) { return !!e && (e.name === 'TypeError' || /failed to fetch|networkerror|load failed|network|^HTTP 50[234]$/i.test(e.message || '')); }
  var NET_TRIES_MS = [2000, 5000, 10000];
  /** Ask again after the next wait; false once the waits are used up (the error is shown then). One timer, never a loop. */
  function retryLost(rq) {
    var n = rq.lost || 0;
    if (n >= NET_TRIES_MS.length) return false;
    rq.lost = n + 1;
    var s = S;
    clearTimeout(rq.lostTimer);
    rq.lostTimer = setTimeout(function () {
      if (S !== s || rq.done || S.turn !== rq.turn || S.phase !== 'think') return;
      rq.again = true;
      post('/api/voice/turn', rq.body).then(function (r) { rq.again = false; if (S === s) rq.handle(r); }, function (e) { rq.again = false; if (S === s) rq.fail(e); });
    }, NET_TRIES_MS[n]);
    return true;
  }
  function resendTurn() {
    var rq = S && S.req;
    if (!rq || rq.done || rq.again || !rq.body || S.phase !== 'think' || S.turn !== rq.turn || S.heldReply) return;
    if (Date.now() - rq.at < 3000) return;
    rq.again = true;
    var s = S;
    post('/api/voice/turn', rq.body).then(function (r) { rq.again = false; if (S === s) rq.handle(r); }).catch(function () { rq.again = false; });
  }

  // ─── taking back what was said ───
  /** The × by his words: until the answer comes, while there are words to take back. */
  function canCancel(s) { return !!(s && s.cancellable && s.heard && (s.phase === 'listen' || s.phase === 'think')); }

  function cancelWords() { if (canCancel(S)) { takeBack(false); render(); } }

  /**
   * The X on a faded bubble in the chat view: only that phrase goes, before it
   * reaches Cru. Queued: it is never asked (what is still coming in stays).
   * Being heard: the stream drops it. Cru's answer in progress is untouched.
   */
  function dropLive(st, which) {
    if (!st) return false;
    if (which === 'queued') {
      if ((st.phase !== 'think' && st.phase !== 'speak') || !String(st.pending || '').trim()) return false;
      var rest = hearingOf(st); st.pending = ''; st.heard = st.phase === 'speak' ? '' : (rest || st.asked || '');
      return true;
    }
    if (!hearingOf(st)) return false;
    if (st.phase === 'listen') { st.heard = ''; st.quietSince = Date.now(); return 'stream'; }
    st.heard = String(st.pending || '').trim() || st.asked || '';
    return 'stream';
  }
  function dropTapped(which) {
    var r = dropLive(S, which);
    if (!r) return;
    if (r === 'stream') wsSend({ type: 'discard' });
    render();
  }

  /**
   * Take back what the owner said. Listening: the words go (the stream is
   * told, unless it was the server that dropped them). Thinking: the turn is
   * cancelled on the server, with what he said meanwhile; its cue stops and
   * its answer is neither said nor shown.
   */
  function takeBack(fromServer) {
    if (!S) return;
    if (!fromServer) wsSend({ type: 'discard' });
    if (S.phase === 'listen' || S.phase === 'start') { S.heard = ''; S.quietSince = Date.now(); render(); return; }
    if (S.phase !== 'think') return;
    S.turn++; S.phase = 'listen'; S.heard = ''; S.pending = ''; S.notice = 'Cancelled.'; S.quietSince = Date.now();
    if (S.req && S.req.resent && S.req.mine && S.msgs) { var again = S.req.mine; S.msgs = S.msgs.filter(function (m) { return m !== again; }); }
    else if (S.msgs && S.msgs.length) { var lastM = S.msgs[S.msgs.length - 1]; if (lastM.live && lastM.key && !lastM.speak && !lastM.show) S.msgs.pop(); }
    stopCue();
    var s = S;
    post('/api/voice/cancel', {}).then(function (r) {
      if (S !== s) return;
      if (r && r.ok === false && /HTTP 404/.test(r.error || '')) { s.cancellable = false; return; }
      if (r && r.acted && r.acted.length && s.phase === 'listen' && !s.heard) { s.notice = cancelledNotice(r.acted); render(); }
    }).catch(function () { /* the answer will say */ });
    render();
  }

  function afterSpeech() {
    if (!S) return;
    // A line said during the turn (say_now): the turn goes on.
    if (S.midTurn && S.midTurn === S.turn && S.phase === 'speak') { afterLine(); return; }
    if (S.closing) { close(); return; }
    // News that came while Cru was busy.
    var q = nextReport(S);
    if (q) { S.speaking = false; S.saidUntil = Date.now(); tell(q.speak, q.show, q.media); return; }
    S.speaking = false; S.saidUntil = Date.now(); S.unknownVoice = false;
    S.phase = 'listen'; S.heard = ''; S.quietSince = Date.now();
    if (S.reportOnly && !S.reports.length) S.reportCloseAt = Date.now() + REPORT_LINGER_MS;
    resumeStream();
    if (S.pending) { var p = S.pending, pt = !!S.pendingTyped; S.pending = ''; S.pendingTyped = false; ask(p, false, pt); }
    render();
  }

  // ─── the local gate: Crundi's voice never goes to the server ───
  /** Crundi starts to talk (an answer or a cue): the mic stays local until the owner talks or it is done. */
  function hold() {
    if (!S) return;
    clearTimeout(S.releaseTimer);
    if (!S.held) { S.held = true; S.gate.start(); S.preroll.clear(); }
    S.streaming = false;
    wsSend({ type: 'pause' });
  }

  /** Back to the server: [withPreroll] the owner cut in, so what he said just before goes first. */
  function release(withPreroll) {
    if (!S) return;
    clearTimeout(S.releaseTimer);
    // From a little before he got loud (the start of his first word), never more than the pre-roll.
    var chunks = S.preroll.drain(Math.min(PREROLL_MS, S.gate.loudMs + LEAD_MS));
    S.held = false; S.streaming = true;
    wsSend({ type: 'resume' });
    if (withPreroll && S.ws && S.ws.readyState === 1) chunks.forEach(function (c) { try { S.ws.send(c); } catch (e) { /* gone */ } });
  }

  /** Crundi is done: the gate stays a moment (the room's echo), then the mic goes back to the server. */
  function releaseLater() {
    if (!S) return;
    clearTimeout(S.releaseTimer);
    S.releaseTimer = setTimeout(function () { if (S && S.held && !S.speaking && !S.cue) release(false); }, PAUSE_AFTER_SPEECH_MS);
  }

  /** The gate heard the owner: stop Crundi now, here, and send what he is saying from its start. */
  function ownerSpoke() {
    if (!S) return;
    if (S.phase === 'speak') { stopSpeaking(S); S.saidUntil = Date.now(); S.phase = 'listen'; S.heard = ''; S.quietSince = Date.now(); said(); }
    else if (S.cue) stopCue();
    release(true);
    render();
  }

  function keepVoice(pcm) {
    var r = S.ring, at = S.ringAt;
    for (var i = 0; i < pcm.length; i++) { r[at] = pcm[i] / 32768; at = (at + 1) % r.length; }
    S.ringAt = at;
  }
  /**
   * Is the owner speaking, not making a noise? The speech detector, once it
   * has run a moment: at least SPEECH_MS of unbroken speech. Without it (the
   * weights not loaded yet, or not to be had) the old voicing check stands in.
   */
  function heardSpeech() {
    if (S.vad && S.vad.frames >= VAD_WARM) return S.vad.talking;
    return recentVoicing() >= 0.3;
  }
  function recentVoicing() {
    var r = S.ring, n = r.length, c = new Float32Array(n);
    for (var i = 0; i < n; i++) c[i] = r[(S.ringAt + i) % n];
    return voicedShare(c);
  }

  /** Where Crundi's voice is played into: an analyser (its level), then the loopback or the speakers. */
  /** How loud Cru is (Settings, or Cru's own set_volume), 0.1 to 1. */
  function volume() {
    var v = S && S.settings && Number(S.settings.volume);
    return v >= 10 && v <= 100 ? v / 100 : 1;
  }
  function applyVolume() {
    if (S && S.outGain) { try { S.outGain.gain.value = volume(); } catch (e) { /* closing */ } }
    sendVolume();
  }

  /**
   * Cru's output chain belongs to another audio context than the one it plays in now
   * (or that one is closed). 12 Nov, the owner (PC, 1.21.6-dev.52): after Cru slept and
   * "Hey Cru" woke the open window, its replies came as text with no voice. Waking closed
   * the audio context and made a new one, but kept the volume and meter nodes of the old:
   * every line was then connected across contexts, which throws, and fell back to the
   * device's own voice, which the PC has not got. Leaving keyboard mode (or the kid
   * screen's mute) did the same: the microphone always made a new context.
   */
  function staleOutput(s) { return !!(s && s.out && (!s.ctx || s.ctx.state === 'closed' || s.out.context !== s.ctx)); }
  /** Forget the output chain (and its loopback): the next sound builds it afresh in the context of now. */
  function dropOutput(s) {
    try { if (s.loop) s.loop.close(); } catch (e) { /* gone */ }
    try { if (s.out) s.out.disconnect(); if (s.outGain) s.outGain.disconnect(); } catch (e) { /* gone */ }
    s.loop = null; s.out = null; s.outGain = null; s.outBuf = null; s.outAnalyser = null; s.route = 'direct'; s.nodes = [];
  }
  /** The audio context to use: the open one (woken if suspended), else a new one. */
  function audioCtx() {
    if (S.ctx && S.ctx.state !== 'closed') { if (S.ctx.state === 'suspended' && S.ctx.resume) { try { S.ctx.resume(); } catch (e) { /* later */ } } return S.ctx; }
    S.ctx = new (window.AudioContext || window.webkitAudioContext)();
    return S.ctx;
  }

  function outNode() {
    if (staleOutput(S)) dropOutput(S);
    if (S.out || !S.ctx) return S.outGain || S.out;
    // Cru's voice and cues -> its volume -> the level meter (the echo gate
    // measures what really plays) -> the speakers or the loopback.
    var ctx = S.ctx, an = ctx.createAnalyser(); an.fftSize = 512; an.connect(ctx.destination);
    var g = ctx.createGain(); g.gain.value = volume(); g.connect(an);
    S.out = an; S.outGain = g; S.outBuf = new Float32Array(an.fftSize);
    var s = S;
    makeLoopback(ctx, window, 3000).then(function (lb) {
      if (S !== s) { lb.close(); return; }
      an.disconnect(); an.connect(lb.dest); s.loop = lb; s.route = 'loopback';
      // Lost later: straight to the speakers again.
      lb.onlost = function () { if (S !== s || s.route !== 'loopback') return; try { an.disconnect(); } catch (e) { /* none */ } an.connect(ctx.destination); s.route = 'direct'; };
    }).catch(function () { /* played directly: the gate does the work */ });
    return g;
  }

  /** Crundi's level now, as the microphone's scale. */
  function playLevel() {
    if (!S.out) return 0;
    S.out.getFloatTimeDomainData(S.outBuf);
    var sum = 0, b = S.outBuf;
    for (var i = 0; i < b.length; i++) sum += b[i] * b[i];
    return Math.min(1, Math.sqrt(Math.sqrt(sum / b.length)) * 1.4);
  }

  // ─── speaking ───
  function wsSend(m) { try { if (S && S.ws && S.ws.readyState === 1) S.ws.send(JSON.stringify(m)); } catch (e) { /* gone */ } }
  /** Crundi stopped talking (live stream): the server keeps dropping its words a moment longer. */
  function said() { wsSend({ type: 'said' }); }

  function speak(text, opts) {
    opts = opts || {};
    if (S.video.playing) videoPause();
    S.speakOpts = opts;
    // A line that never reports its end (a device with no voice of its own, a stream that stalls) must not
    // leave the screen on "Speaking": past about twice its expected length, listening carries on (tick()).
    S.speakDeadline = Date.now() + (opts.reflex ? 2500 : 6000) + String(text || '').length * 140;
    S.phase = 'speak'; S.speaking = true; S.lastSaid = text; S.loudFor = 0; S.spokeFor = 0; S.hintAt = 0; S.unknownVoice = false;
    // The reply scrolls along as it is said (about 14 characters a second at normal speed).
    S.sayFrom = Date.now(); S.sayFor = Math.max(1500, String(text || '').length / (14 * ((S.settings && S.settings.speechRate) || 1)) * 1000); S.ownScroll = false;
    // Nothing goes to the server while Crundi talks: the gate here listens for the owner.
    // The server is still told what it says (its transcript filter is the second net).
    // An older server is paused, as before.
    if (S.live) { wsSend({ type: 'saying', text: text }); hold(); }
    else { S.streaming = false; wsSend({ type: 'pause' }); }
    // A cue nearly done is let finish; otherwise the answer takes over now.
    if (!S.cue || !S.cue.node || cueLeft() > CUE_FINISH_MS) stopCue();
    var voice = S.settings && S.settings.ttsVoice;
    // What is known of this line's playback, for speechOver() and idleSince(): not events alone (12 Nov).
    S.speakAt = Date.now(); S.playEndsAt = 0; S.streamLast = Date.now(); S.streamDone = null; S.speakVia = voice ? 'stream' : 'device';
    if (voice) streamSpeech(text).catch(function () { browserSpeech(text); });
    else browserSpeech(text);
  }

  function streamSpeech(text) {
    var token = S.speakToken = {};
    var ctx = S.ctx || (S.ctx = new (window.AudioContext || window.webkitAudioContext)());
    var an = outNode();
    // The level meter is S.out, behind the volume node outNode() hands back (the voice plays into that).
    // Taking the volume node for the meter threw on every frame while Cru talked: the mic froze (10 Nov).
    S.outAnalyser = S.out && S.out.getByteTimeDomainData ? S.out : null;
    var at = Math.max(ctx.currentTime + 0.05, S.cue && S.cue.ends ? S.cue.ends : 0), rate = 24000, carry = null, any = false;
    // Kid mode: how lively (the mood of Cru's reply, or of an instant line); a line not ready in 400 ms is said by the device instead.
    var o = S.speakOpts || {}, ex = typeof o.expressivity === 'number' ? o.expressivity : (typeof S.nextExpr === 'number' ? S.nextExpr : (typeof S.expr === 'number' ? S.expr : null));
    S.nextExpr = null;
    var late = null, s0 = S;
    var hasDeviceVoice = !!(window.speechSynthesis && speechSynthesis.getVoices && speechSynthesis.getVoices().length);
    if (o.reflex && hasDeviceVoice) late = setTimeout(function () { if (S === s0 && S.speakToken === token && !any) { S.speakToken = {}; browserSpeech(text); } }, 1500);
    return S.opts.apiFetch('/api/voice/speak?stream=1', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'audio/L16' }, body: JSON.stringify(ex == null ? { text: text } : { text: text, expressivity: ex }) }).then(function (res) {
      clearTimeout(late);
      if (!res.ok || !res.body || !/L16/i.test(res.headers.get('Content-Type') || '')) throw new Error('no stream');
      var reader = res.body.getReader();
      function pump() {
        return reader.read().then(function (r) {
          if (S && S.speakToken !== token) { try { reader.cancel(); } catch (e) { /* done */ } return; }
          if (r.done) { if (S) S.streamDone = token; var ends = Math.max(0, (at - ctx.currentTime) * 1000); setTimeout(function () { if (S && S.speakToken === token) { S.outAnalyser = null; afterSpeech(); } }, ends + 60); return; }
          var bytes = r.value;
          if (carry) { var m = new Uint8Array(carry.length + bytes.length); m.set(carry); m.set(bytes, carry.length); bytes = m; carry = null; }
          if (bytes.length % 2) { carry = bytes.slice(bytes.length - 1); bytes = bytes.slice(0, bytes.length - 1); }
          var n = bytes.length / 2; if (!n) return pump();
          var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
          var buf = ctx.createBuffer(1, n, rate), ch = buf.getChannelData(0);
          for (var i = 0; i < n; i++) ch[i] = view.getInt16(i * 2, true) / 32768;
          var node = ctx.createBufferSource(); node.buffer = buf; node.connect(an);
          at = Math.max(at, ctx.currentTime + 0.02); node.start(at); at += buf.duration; any = true;
          // When what is scheduled so far will have played, on the wall clock.
          if (S && S.speakToken === token) { S.playEndsAt = Date.now() + Math.max(0, at - ctx.currentTime) * 1000; S.streamLast = Date.now(); }
          (S.nodes = S.nodes || []).push(node);
          return pump();
        });
      }
      return pump();
    }).catch(function (e) { if (any) return; throw e; });
  }

  function browserSpeech(text) {
    if (!window.speechSynthesis) { afterSpeech(); return; }
    var u = new SpeechSynthesisUtterance(text);
    var vs = speechSynthesis.getVoices();
    u.voice = vs.find(function (v) { return /en-GB/i.test(v.lang) && /male|daniel|george|arthur|ryan/i.test(v.name); }) || vs.find(function (v) { return /en-GB/i.test(v.lang); }) || null;
    u.lang = 'en-GB';
    u.rate = (S && S.settings && S.settings.speechRate) || 1;   // the talking speed, as Deepgram's
    u.volume = volume();
    u.onboundary = function () { if (S) S.voiceBump = 0.6 + Math.random() * 0.35; };
    u.onend = function () { if (S && S.speaking) afterSpeech(); };
    u.onerror = function () { if (S && S.speaking) afterSpeech(); };
    // Kept: Chromium drops an utterance nothing holds, and its end never comes. speechOver() watches it too.
    if (S) { S.utter = u; S.speakVia = 'device'; S.deviceAt = Date.now(); }
    stopCue();
    // The browser's voice can't go through the loopback: the gate has only the mic to go by.
    if (S) S.unknownVoice = true;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  }

  /** The browser's own voice for [text] (British where it has one). */
  function deviceUtterance(text) {
    var u = new SpeechSynthesisUtterance(text);
    var vs = speechSynthesis.getVoices();
    u.voice = vs.find(function (v) { return /en-GB/i.test(v.lang) && /male|daniel|george|arthur|ryan/i.test(v.name); }) || vs.find(function (v) { return /en-GB/i.test(v.lang); }) || null;
    u.lang = 'en-GB';
    u.rate = (S && S.settings && S.settings.speechRate) || 1;
    u.volume = volume();
    return u;
  }

  // ─── the "one moment, Sir" cue ───
  /**
   * The cues for the voice in use: the server's clips (decoded now, so one
   * plays with no network wait) or, with the browser's own voice, the phrases
   * to say. An older server has no list: the browser's voice says ours, a
   * Deepgram voice plays none (it would not match).
   */
  /**
   * Cru's tones (9 Nov, replacing the spoken "one moment" cues): soft sine
   * notes through Cru's own volume. 'listen': two notes up (awake and
   * listening); 'sent': two notes down (what you said has gone); 'think': a
   * slow, quiet bloom while Cru works. The app plays the same (Tones.kt).
   */
  var TONES = {
    listen: [[659.25, 0, 0.11, 0.16], [880, 0.09, 0.16, 0.16]],
    sent: [[880, 0, 0.08, 0.13], [659.25, 0.07, 0.14, 0.13]],
    think: [[523.25, 0, 0.9, 0.07, 0.18], [783.99, 0, 0.9, 0.05, 0.18]],
  };
  var toneCtx = null;
  /** Cru's tone [kind] (see TONES); with no voice screen open (a chat in voice mode) on its own context, at [vol] 0..1. */
  function tone(kind, vol) {
    var notes = TONES[kind]; if (!notes) return;
    try {
      var ctx, out;
      if (S) { ctx = S.ctx || (S.ctx = new (window.AudioContext || window.webkitAudioContext)()); out = outNode() || ctx.destination; }
      else {
        ctx = toneCtx || (toneCtx = new (window.AudioContext || window.webkitAudioContext)());
        if (ctx.state === 'suspended' && ctx.resume) ctx.resume();
        out = ctx.createGain(); out.gain.value = vol >= 0 && vol <= 1 ? vol : 1; out.connect(ctx.destination);
      }
      var t0 = ctx.currentTime + 0.02;
      notes.forEach(function (n) {
        var o = ctx.createOscillator(), g = ctx.createGain(), at = t0 + n[1], dur = n[2], peak = n[3], rise = n[4] || 0.012;
        o.type = 'sine'; o.frequency.value = n[0];
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(peak, at + rise);
        g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
        o.connect(g); g.connect(out); o.start(at); o.stop(at + dur + 0.05);
      });
    } catch (e) { /* no audio here */ }
  }

  // The spoken cues are retired: tones say the same without words.
  function loadCues() { if (S) S.cues = []; }
  function loadCuesSpoken() {
    if (!S) return;
    var s = S, gen = s.cueGen = (s.cueGen || 0) + 1;
    var deviceVoice = !(s.settings && s.settings.ttsVoice) || (s.settings && s.settings.deepgramLimitReached);
    api('/api/voice/cues').then(function (r) {
      if (S !== s || s.cueGen !== gen) return;
      if (!r || r.ok === false || !Array.isArray(r.cues)) { s.cueDevice = deviceVoice; s.cues = deviceVoice ? CUE_TEXTS.map(function (t) { return { text: t }; }) : []; return; }
      if (r.device) { s.cueDevice = true; s.cues = r.cues.map(function (c) { return { text: c.text }; }); return; }
      s.cueDevice = false; s.cues = [];
      r.cues.filter(function (c) { return c.url; }).forEach(function (c) {
        s.opts.apiFetch(c.url).then(function (res) { if (!res.ok) throw new Error('HTTP ' + res.status); return res.arrayBuffer(); })
          .then(function (ab) { return new Promise(function (ok, no) { s.ctx.decodeAudioData(ab, ok, no); }); })
          .then(function (buf) { if (S === s && s.cueGen === gen) s.cues.push({ text: c.text, buf: buf }); })
          .catch(function () { /* that one is left out */ });
      });
      // Made for the first time just now: ask again in a while.
      if (r.cues.some(function (c) { return !c.url; })) setTimeout(function () { if (S === s && s.cueGen === gen) loadCues(); }, 20000);
    }).catch(function () { /* no cues */ });
  }

  /**
   * Kid mode: the child talked while Cru was busy. Thinking: a short "wait a
   * moment" line, at most once per answer (picked at random, never twice the
   * same in a row). Talking: Cru finishes; a wait sign shows a moment.
   */
  var KID_WAIT_LINES = ['Wait a moment!', 'Hold on, I\'m thinking!', 'One second, friend!', 'Just a moment, let me think!', 'Ooh, wait for me!'];
  function kidWait() {
    if (!S || !S.kid) return;
    S.waitAt = Date.now();
    setTimeout(render, 2600);
    if (S.phase === 'think' && !S.waitSaid && S.kidWaitCues && S.kidWaitCues.length) { S.waitSaid = true; playCue(S.kidWaitCues, 'kidWaitLast'); }
    render();
  }
  /** The wait lines, made once in kid Cru's voice (instant later, like the cues). */
  function loadKidWait() {
    if (!S || !S.kid || S.kidWaitCues) return;
    var s = S; s.kidWaitCues = [];
    var deviceVoice = !(s.settings && s.settings.ttsVoice) || (s.settings && s.settings.deepgramLimitReached);
    if (deviceVoice) { s.kidWaitDevice = true; s.kidWaitCues = KID_WAIT_LINES.map(function (t) { return { text: t }; }); return; }
    KID_WAIT_LINES.forEach(function (t) {
      S.opts.apiFetch('/api/voice/speak?stream=1', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'audio/L16' }, body: JSON.stringify({ text: t, expressivity: 1 }) })
        .then(function (res) { if (!res.ok || !/L16/i.test(res.headers.get('Content-Type') || '')) throw new Error('no audio'); return res.arrayBuffer(); })
        .then(function (ab) {
          if (S !== s) return;
          var ctx = s.ctx || (s.ctx = new (window.AudioContext || window.webkitAudioContext)());
          var n = Math.floor(ab.byteLength / 2); if (!n) return;
          var view = new DataView(ab), buf = ctx.createBuffer(1, n, 24000), ch = buf.getChannelData(0);
          for (var i = 0; i < n; i++) ch[i] = view.getInt16(i * 2, true) / 32768;
          s.kidWaitCues.push({ text: t, buf: buf });
        }).catch(function () { /* that line is left out */ });
    });
  }

  function playCue(list, lastKey) {
    list = list || (S && S.cues); lastKey = lastKey || 'cueLast';
    if (!S || !list || !list.length) return;
    var i = pickCue(list.length, S[lastKey], Math.random), c = list[i];
    if (!c) return;
    S[lastKey] = i;
    stopCue();
    var s = S, cue = { text: c.text, ends: 0 };
    var done = function () { if (S === s && s.cue === cue) { s.cue = null; if (s.live && !s.speaking) { said(); s.unknownVoice = false; releaseLater(); } } };
    if (c.buf && s.ctx) {
      var node = s.ctx.createBufferSource(); node.buffer = c.buf; node.connect(outNode() || s.ctx.destination);
      cue.node = node; cue.ends = s.ctx.currentTime + 0.01 + c.buf.duration;
      node.onended = done;
      node.start(s.ctx.currentTime + 0.01);
    } else if ((s.cueDevice || (list === s.kidWaitCues && s.kidWaitDevice)) && window.speechSynthesis) {
      var u = deviceUtterance(c.text);
      u.onend = done; u.onerror = done;
      cue.utter = u;
      s.unknownVoice = true;
      speechSynthesis.cancel(); speechSynthesis.speak(u);
    } else return;
    s.cue = cue;
    // Its own words coming back are not the owner's: and they are not sent at all.
    s.lastSaid = c.text; s.saidUntil = Date.now() + (c.buf ? c.buf.duration * 1000 : 1500);
    if (s.live) { wsSend({ type: 'saying', text: c.text }); hold(); }
  }

  /** How long the cue has still to play, ms (0 when none, or the browser's voice: unknown). */
  function cueLeft() { return S && S.cue && S.cue.node && S.ctx ? Math.max(0, (S.cue.ends - S.ctx.currentTime) * 1000) : 0; }

  function stopCue(s) {
    s = s || S;
    if (!s || !s.cue) return;
    var c = s.cue; s.cue = null;
    try { if (c.node) c.node.stop(); } catch (e) { /* done */ }
    try { if (c.utter && window.speechSynthesis) speechSynthesis.cancel(); } catch (e) { /* none */ }
    // Cut short while thinking: the server may stop dropping its words, and the mic goes back.
    if (s.live && !s.speaking) {
      try { if (s.ws && s.ws.readyState === 1) s.ws.send(JSON.stringify({ type: 'said' })); } catch (e) { /* gone */ }
      if (S === s) { s.unknownVoice = false; releaseLater(); }
    }
  }

  function stopSpeaking(s) {
    s.speakToken = {};
    (s.nodes || []).forEach(function (n) { try { n.stop(); } catch (e) { /* done */ } }); s.nodes = [];
    s.outAnalyser = null;
    try { window.speechSynthesis && speechSynthesis.cancel(); } catch (e) { /* none */ }
    stopCue(s);
    s.speaking = false;
  }

  function tapMic() {
    if (!S) return;
    S.reportOnly = false; S.reportCloseAt = 0;
    if (S.phase === 'speak') { bargeIn(); return; }
    if (S.phase === 'ended' && S.micOff) { wakeMic(); return; }
    if (S.phase === 'ended' && !S.notice) { S.phase = 'listen'; S.quietSince = Date.now(); render(); }
  }

  /**
   * Asleep: the microphone is let go (nothing is streamed, and on the PC its
   * own "Hey Cru" listener takes the microphone and wakes this screen). The
   * voice stays, so a report can still be said.
   */
  function sleepMic() {
    if (!S || S.micOff) return;
    S.micOff = true;
    closeSocket();
    // Asleep on purpose: not Offline. What comes meanwhile is fetched on waking.
    S.wsLost = false; S.lk.down = false; S.lk.miss = true;
    S.live = false; S.streaming = false;
    try { if (S.src) S.src.disconnect(); if (S.proc) S.proc.disconnect(); } catch (e) { /* gone */ }
    try { if (S.stream) S.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { /* gone */ }
    S.stream = null; S.src = null; S.proc = null;
  }

  /** "Hey Cru" on the PC, a tap, the shortcut: listening again, on the same screen. */
  function wakeMic() {
    if (!S || !S.micOff) return;
    S.micOff = false;
    // A fresh context for the microphone, and Cru's output chain with it (not the old one's nodes: see staleOutput).
    stopSpeaking(S);
    dropOutput(S);
    try { if (S.ctx) S.ctx.close(); } catch (e) { /* gone */ }
    S.ctx = null;
    S.notice = ''; S.heard = ''; S.streaming = true; S.quietSince = Date.now();
    // Typing, or the kid screen muted (paused and gone on): no microphone to open, only the socket.
    if (S.kb || S.muted) { S.phase = 'listen'; try { audioCtx(); outNode(); } catch (e) { /* silent then */ } reportSocket(); render(); return; }
    S.phase = 'start';
    render();
    openMic();
  }

  function bargeIn() {
    cutIn();
    askHeld();
    render();
  }

  /** Crundi stops talking now and listens: the owner talked over it (or tapped). */
  /** Cut off (a tap, muted) with words held while it spoke (holdUtterance): they are asked now. */
  function askHeld() {
    // Cut off a line of the turn (a tap, muted): an answer that came meanwhile goes on.
    if (S && S.phase === 'think' && S.heldReply) { whenQuiet(); return; }
    if (!S || !String(S.pending || '').trim() || S.phase !== 'listen') return;
    var p = S.pending, pt = !!S.pendingTyped; S.pending = ''; S.pendingTyped = false; ask(p, false, pt);
  }

  function cutIn() {
    // Over a line said during the turn (say_now): it stops, the turn goes on (what he says waits for its answer).
    var mid = S.midTurn && S.midTurn === S.turn && S.phase === 'speak';
    stopSpeaking(S);
    S.saidUntil = Date.now(); S.phase = mid ? 'think' : 'listen'; S.heard = mid ? (S.pending || '') : ''; S.quietSince = Date.now(); S.streaming = true; S.hintAt = 0;
    if (mid) { ackUpdate(S.updId, 'cut'); S.updId = ''; S.midTurn = 0; S.speaking = false; dropUpdQ(); }
    // Tapped: straight back to the server. Not the pre-roll: that is Cru's own voice.
    if (S.live) { said(); release(false); } else wsSend({ type: 'resume' });
  }

  /** The same echo-aware rule as the phone's BargeInDetector. */
  function onLevel(level, ms) {
    if (!S.speaking) { S.noise = Math.min(0.2, Math.max(0.002, S.noise * 0.95 + level * 0.05)); return; }
    S.spokeFor += ms;
    var v = S.voice; S.recent.shift(); S.recent.push(v);
    var peak = Math.max.apply(null, S.recent);
    if (S.spokeFor <= 700 && peak > 0.05) S.echo = Math.min(3, Math.max(0.05, Math.max(S.echo * 0.85, level / peak)));
    var gate = S.outAnalyser ? Math.max(0.03, S.noise * 3.2, S.echo * peak * 2.2 + 0.04) : Math.max(0.45, S.noise * 3.2);
    if (S.spokeFor <= 700) { S.loudFor = 0; return; }
    S.loudFor = level >= gate ? S.loudFor + ms : 0;
    // Speech, by the detector (its ring of voice is only kept for the live gate, so without it: the level alone, as before).
    if (S.loudFor < 400 || (S.vad && S.vad.frames >= VAD_WARM && !S.vad.talking)) return;
    // With the stream on, a voice that loud only lowers the bar for his words
    // (a cough or a door is not an interruption); an older server has only this.
    if (S.live) { S.hintAt = Date.now(); S.loudFor = 0; } else bargeIn();
  }

  /**
   * Has Cru finished saying its line? Read from what is known, checked every second, so a lost
   * event cannot leave the screen "Speaking" (12 Nov, the owner, PC: the speaking animation went on
   * after Cru stopped, until he spoke; the old net waited for the deadline plus 8 s, and took the
   * played chunks, never cleared, for audio still playing). Streamed: the stream is done (or has
   * sent nothing for 3 s) and what was scheduled has played. The device's voice: it says it is no
   * longer speaking. Either way, never past the later of its deadline and its playback, plus 8 s.
   */
  function speechOver(s, now, synthBusy) {
    if (!s || s.phase !== 'speak') return false;
    var end = Math.max(s.speakDeadline || 0, s.playEndsAt || 0);
    if (end && now > end + 8000) return true;
    if (s.speakVia === 'stream') {
      if (!s.playEndsAt) return typeof s.speakAt === 'number' && now - s.speakAt > 15000;
      var finished = s.streamDone === s.speakToken || (typeof s.streamLast === 'number' && now - s.streamLast > 3000);
      return finished && now > s.playEndsAt + 400;
    }
    if (s.speakVia === 'device') return typeof s.deviceAt === 'number' && now - s.deviceAt > 1500 && !synthBusy;
    return false;
  }
  /**
   * When the screen was last active: the owner spoke, typed or tapped, or Cru finished talking
   * (quietSince), and never before Cru's playback really ends (playEndsAt). Sleep and closing count
   * from here only: an end of speech reported early (or late) cannot make it sleep early or never.
   */
  function idleSince(s) { return Math.max(s.quietSince || 0, s.playEndsAt || 0); }

  /**
   * When the next timed thing is due (C3: one timeout, never an interval): a stuck "Speaking" checked each second
   * while Cru speaks; a screen Cru opened for its news closing; the screen closing itself after the owner's quiet
   * (Settings, a minute by default; docked, it never closes itself); the mic sleeping after SILENCE_MS. 0: nothing.
   */
  function nextDue(s, now) {
    var due = [];
    if (s.phase === 'speak') due.push(now + 1000);
    if (s.kid) return due.length ? due[0] : 0;
    var idleMs = ((s.settings && s.settings.screenCloseSeconds) || 60) * 1000;
    if (s.reportOnly && s.reportCloseAt) due.push(s.reportCloseAt);
    if ((s.phase === 'ended' || s.phase === 'listen') && !s.pending && !s.screen && s.form !== 'dock') due.push(idleSince(s) + idleMs);
    if (s.phase === 'listen' && !s.kb && !s.pending) due.push(idleSince(s) + SILENCE_MS);
    return due.length ? Math.max(now + 50, Math.min.apply(null, due)) : 0;
  }
  /** The one timeout, set for nextDue (an earlier one already set stays: tick sets the next). */
  function arm() {
    if (!S) return;
    var due = nextDue(S, Date.now());
    if (!due) { clearTimeout(S.timer); S.timer = 0; S.timerAt = 0; return; }
    if (S.timer && S.timerAt <= due) return;
    clearTimeout(S.timer);
    S.timerAt = due;
    S.timer = setTimeout(tick, due - Date.now());
  }
  function tick() {
    if (!S) return;
    S.timer = 0; S.timerAt = 0;
    var now = Date.now();
    // Stuck on "Speaking" with nothing playing: carry on listening.
    // (The device's own voice can report "speaking" for ever, on Linux in particular: past the deadline plus 3 s it is stopped anyway.)
    var synthBusy = false;
    try { synthBusy = !!(window.speechSynthesis && (speechSynthesis.speaking || speechSynthesis.pending)); } catch (e) { synthBusy = false; }
    if (S.phase === 'speak' && speechOver(S, now, synthBusy)) { S.speakDeadline = 0; stopSpeaking(S); afterSpeech(); if (!S) return; }
    // Kid mode stays, listening.
    if (!S.kid) {
      // After a short silence (Settings, default a minute) the voice screen closes itself; "Hey Cru" opens it again.
      // A panel on screen keeps it open (the mic still sleeps); docked, Cru is part of the workbench and stays.
      var idleMs = ((S.settings && S.settings.screenCloseSeconds) || 60) * 1000;
      // Opened by Cru's own news and said: closed again, unless the owner started talking.
      if (S.reportOnly && S.reportCloseAt && now > S.reportCloseAt && S.phase === 'listen' && !S.heard && !S.pending) { close(); return; }
      if ((S.phase === 'ended' || S.phase === 'listen') && !S.pending && !S.screen && S.form !== 'dock' && now - idleSince(S) > idleMs) { close(); return; }
      // (Typing: there is no microphone to put to sleep; its socket brings Cru's news.)
      if (S.phase === 'listen' && !S.kb && !S.pending && now - idleSince(S) > SILENCE_MS) { S.phase = 'ended'; sleepMic(); render(); }
    }
    arm();
  }

  // ─── The live screen (capability 'voice-screen'): Cru's own panel ───
  function loadScreen() {
    var s = S;
    api('/api/voice/screen').then(function (r) { if (S === s && r && r.ok !== false && r.screen !== undefined && JSON.stringify(r.screen || null) !== JSON.stringify(s.screen || null)) showScreen(r.screen); }).catch(function () { /* an older server: no panel */ });
  }
  var CHIP_TONES = { ok: 1, warn: 1, bad: 1, info: 1, muted: 1 };
  /** Cru's blocks, drawn here in Crundi's style; every text escaped. */
  function blocksHtml(blocks) {
    return (blocks || []).map(function (b) {
      if (b.type === 'heading') return '<div class="crv-b-h">' + esc(b.text) + '</div>';
      if (b.type === 'text') return '<div class="crv-b-t">' + esc(b.text) + '</div>';
      if (b.type === 'list') { var tag = b.ordered ? 'ol' : 'ul'; return '<' + tag + ' class="crv-b-l">' + (b.items || []).map(function (i) { return '<li>' + esc(i) + '</li>'; }).join('') + '</' + tag + '>'; }
      if (b.type === 'checklist') return '<ul class="crv-b-c">' + (b.items || []).map(function (i) { return '<li' + (i.done ? ' class="d"' : '') + '><i></i><span>' + esc(i.text) + '</span></li>'; }).join('') + '</ul>';
      if (b.type === 'table') return '<table class="crv-b-tb">' + (b.headers ? '<tr>' + b.headers.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr>' : '') + (b.rows || []).map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + esc(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</table>';
      if (b.type === 'progress') return '<div class="crv-b-p"><span>' + esc(b.label || '') + ' ' + esc(b.value) + '%</span><div><b style="width:' + Math.max(0, Math.min(100, Number(b.value) || 0)) + '%"></b></div></div>';
      if (b.type === 'image' && /^(https:|data:image\/)/i.test(b.url || '')) return '<img class="crv-b-i" alt="' + esc(b.alt || '') + '" src="' + esc(b.url) + '" referrerpolicy="no-referrer">';
      if (b.type === 'chips') return '<div class="crv-b-ch">' + (b.items || []).map(function (c) { return '<span class="is-' + (CHIP_TONES[c.tone] ? c.tone : 'info') + '">' + esc(c.text) + '</span>'; }).join('') + '</div>';
      return '';
    }).join('');
  }
  /** What Cru put up (null: nothing). A video or a page goes in a frame; a page's frame is kept when only its blocks change. */
  function showScreen(scr) {
    if (!S) return;
    var was = S.screen;
    S.screen = scr || null;
    S.ov.classList.toggle('has-scr', !!scr);
    S.ov.classList.toggle('full', !!(scr && scr.full) && !S.kid);
    screenMark(S);
    var fb = S.ov.querySelector('.crv-scr-full'); if (fb) fb.hidden = !scr || !!scr.video;
    // Full view hides the panel's own header: the way back is in Cru's. Its focus goes to the button that takes its place.
    var nb = S.ov.querySelector('.crv-fullx'), had = document.activeElement, isFull = S.ov.classList.contains('full');
    nb.hidden = !isFull;
    if (isFull && had === fb) nb.focus(); else if (!isFull && had === nb && fb && !fb.hidden) fb.focus();
    var body = S.ov.querySelector('.crv-scr-b');
    if (!scr) { body.innerHTML = ''; S.frame = null; S.vidFrame = null; S.video.reset(); S.ov.classList.remove('vid'); render(); return; }
    S.ov.querySelector('.crv-scr-t').textContent = scr.title || '';
    var same = was && scr && was.doc && scr.doc === was.doc && S.frame;
    if (scr.video && scr.video.embed) {
      if (!(was && was.video && was.video.embed === scr.video.embed && S.vidFrame)) {
        body.className = 'crv-scr-b frame'; body.innerHTML = '';
        var v = document.createElement('iframe');
        // youtube-nocookie only, no related videos, the player's API on (to know when it plays).
        var src = scr.video.embed;
        if (!/^https:\/\/www\.youtube-nocookie\.com\/embed\//.test(src)) return;
        v.src = src + (src.indexOf('?') < 0 ? '?' : '&') + 'enablejsapi=1&origin=' + encodeURIComponent(location.origin);
        v.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation');
        v.setAttribute('allow', 'autoplay; encrypted-media');
        v.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
        v.title = scr.title || 'Video';
        v.onload = function () { try { v.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 'cru' }), '*'); } catch (e) { /* gone */ } };
        body.appendChild(v); S.vidFrame = v; S.frame = null;
        S.video.loaded();
      }
    } else if (scr.doc) {
      if (!same) {
        body.className = 'crv-scr-b frame'; body.innerHTML = (scr.blocks && scr.blocks.length ? '' : '');
        var f = document.createElement('iframe');
        // Somebody else's page: an opaque origin, no network (its own CSP), never same-origin.
        f.setAttribute('sandbox', 'allow-scripts');
        f.setAttribute('allow', 'autoplay');
        f.setAttribute('referrerpolicy', 'no-referrer');
        f.title = scr.title || 'Cru';
        f.onload = function () { sendVolume(); };
        f.srcdoc = scr.doc;
        body.appendChild(f); S.frame = f; S.vidFrame = null; S.video.reset();
      }
    } else {
      body.className = 'crv-scr-b'; body.innerHTML = blocksHtml(scr.blocks); S.frame = null; S.vidFrame = null; S.video.reset();
    }
    // A page with blocks too: the blocks above the frame.
    if (scr.doc && scr.blocks && scr.blocks.length && !same) { var d = el('div', 'crv-scr-pre', blocksHtml(scr.blocks)); body.insertBefore(d, body.firstChild); }
    S.ov.classList.toggle('vid', !!S.video.playing);
    render();
  }
  function closeScreen() {
    if (!S || S.kid) return;
    showScreen(null);
    post('/api/voice/screen/close').catch(function () { /* the next push says */ });
  }
  /** The top bar's "Normal view": out of Cru's full UI at once, here and (from the server's push) on every screen; the content stays as the panel. */
  function normalView() {
    if (!S || !S.screen || !S.screen.full) return;
    var scr = {}; for (var k in S.screen) if (k !== 'full') scr[k] = S.screen[k];
    showScreen(scr);
    post('/api/voice/screen/normal').catch(function () { /* the next push says */ });
  }
  /** The panel's expand button: back to Cru's full view, here at once and (from the server's push) on every screen. */
  function fullView() {
    if (!S || !S.screen || S.screen.full || S.kid || S.screen.video) return;
    var scr = {}; for (var k in S.screen) scr[k] = S.screen[k];
    scr.full = true;
    showScreen(scr);
    post('/api/voice/screen/full').catch(function () { /* the next push says */ });
  }
  /** The game's sounds follow Cru's volume, and are muted while a video plays. */
  function sendVolume() {
    if (!S || !S.frame || !S.frame.contentWindow) return;
    try { S.frame.contentWindow.postMessage({ cru: 'volume', value: volume(), muted: !!S.video.playing }, '*'); } catch (e) { /* gone */ }
  }
  /** Cru tells the game to do something (game_command): next, easier, harder, hint, pause, resume, end. */
  function gameCommand(c) {
    if (!S || !S.frame || !S.frame.contentWindow || !c || !c.action) return;
    try { S.frame.contentWindow.postMessage({ type: 'command', action: String(c.action) }, '*'); } catch (e) { /* gone */ }
  }
  /** Messages from Cru's page or game (only from the frame this screen made) and from the video player. */
  function onFrameMessage(e) {
    if (!S) return;
    if (S.vidFrame && e.source === S.vidFrame.contentWindow) { videoMessage(e.data); return; }
    if (!S.frame || e.source !== S.frame.contentWindow) return;
    var m = e.data || {};
    if (m.cru === 'say') sayLocal(String(m.text || '').slice(0, 300));
    else if (m.cru === 'tell') screenTell(String(m.text || '').slice(0, 300));
    else if (m.cru === 'picture') showPicture(String(m.data || ''), String(m.label || ''));
    else if (m.type === 'game') gameEvent({ event: m.event, item: m.item, detail: m.detail, streak: m.streak });
    else if (m.cru === 'event') gameEvent(m.kind === 'result' ? { event: 'result', skill: m.skill, item: m.item, ok: m.ok, ms: m.ms } : { event: m.kind === 'wrong' ? 'miss' : m.kind === 'level' ? 'level-up' : m.kind, item: m.detail, detail: m.detail });
  }
  /** A game says a word (a letter, a picture's name): now, unless Cru is talking. */
  function sayLocal(t) {
    if (!t || !S || S.phase === 'speak' || S.phase === 'think' || S.video.playing || !speaks(S, 'unprompted')) return;
    if (Date.now() - S.sayAt < 600) return;
    S.sayAt = Date.now();
    speak(t, { reflex: true, expressivity: 1 });
  }
  /** The child shows Cru a picture (the drawing pad's camera): kept on the server, then Cru looks. */
  function showPicture(data, label) {
    if (!S || !S.kid || !/^data:image\/(png|jpeg|webp);base64,/.test(data) || data.length > 2500000) return;
    var s = S;
    post('/api/voice/kid/picture', { data: data, label: label }).then(function (r) {
      if (S !== s || !(r && r.ok)) return;
      // Busy talking or thinking: as soon as Cru is free.
      var go = function (n) { if (S !== s) return; if ((S.phase === 'speak' || S.phase === 'think') && n < 40) { setTimeout(function () { go(n + 1); }, 500); return; } screenTell('[The child tapped "Show Cru" to show you ' + (label || 'their drawing') + ': call look_at_picture, then tell them what you see.]'); };
      go(0);
    }).catch(function () { /* an older server */ });
  }
  /** Something tapped that Cru should hear: answered like something said. */
  function screenTell(t) {
    if (!t || !S || S.phase === 'think') return;
    S.phase = 'think'; render();
    var s = S;
    post('/api/voice/screen/event', { text: t }).then(function (r) {
      if (S !== s) return;
      if (S.phase === 'think') S.phase = 'listen';
      if (r && r.ok && (r.speak || r.show)) { if (typeof r.expressivity === 'number') S.nextExpr = r.expressivity; tell(r.speak || '', r.show || ''); }
      render();
    }).catch(function () { if (S === s && S.phase === 'think') { S.phase = 'listen'; render(); } });
  }
  /** A game event: the play log and levels, and the instant line to say (kid mode). */
  function gameEvent(ev) {
    if (!S || !ev || !ev.event || S.video.playing) return;
    var s = S;
    ev.speaking = S.phase === 'speak' || S.phase === 'think';
    post('/api/voice/kid/play', ev).then(function (r) {
      if (S !== s || !r || !r.reflex || !r.reflex.text) return;
      if (S.phase === 'speak' || S.phase === 'think') return;
      // After the game's own sound.
      setTimeout(function () { if (S === s && S.phase !== 'speak' && S.phase !== 'think') { S.reply = r.reflex.text; speak(r.reflex.text, { reflex: true, expressivity: r.reflex.expressivity }); render(); } }, 250);
    }).catch(function () { /* an older server */ });
  }

  // ─── A video on the live screen: speech does not reach Cru while it plays ───
  /**
   * The YouTube player tells its state (enablejsapi); while it plays, what
   * the microphone hears is the video, so nothing is a turn, no game event or
   * instant line fires, and only a tap on "Talk to Cru" (or a loud, clear
   * "Hey Cru" alone, over the video's level) gets Cru back: the video pauses.
   */
  function createVideoGate() {
    var st = 'none';
    return {
      get playing() { return st === 'playing'; },
      get state() { return st; },
      loaded: function () { st = 'loading'; },
      reset: function () { st = 'none'; },
      /** The player's state: 1 playing, 2 paused, 0 ended. Returns 'resume' when listening should come back. */
      player: function (code) {
        var was = st;
        st = code === 1 ? 'playing' : code === 2 ? 'paused' : code === 0 ? 'ended' : code === 3 ? (was === 'playing' ? 'playing' : 'buffering') : st;
        return was === 'playing' && st !== 'playing' ? 'resume' : st === 'playing' && was !== 'playing' ? 'mute' : '';
      },
      /** While it plays: only "Hey Cru" (or the name) alone, said loudly over it. */
      wake: function (text, micPeak) { return st === 'playing' && isCalling(text) && (micPeak || 0) >= 0.55; },
    };
  }
  function recentMicPeak() { return S && Date.now() - (S.micPeakAt || 0) < 2500 ? S.micPeak || 0 : 0; }
  function videoMessage(data) {
    var d = data;
    if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { return; } }
    if (!d || !S) return;
    var code = d.event === 'onStateChange' ? d.info : d.event === 'infoDelivery' && d.info && typeof d.info.playerState === 'number' ? d.info.playerState : null;
    if (code == null) return;
    var act = S.video.player(code);
    S.ov.classList.toggle('vid', S.video.playing);
    if (act === 'mute') { wsSend({ type: 'pause' }); S.streaming = false; S.heard = ''; }
    if (act === 'resume') { S.streaming = true; wsSend({ type: 'resume' }); S.phase = 'listen'; S.quietSince = Date.now(); tone('listen'); }
    render();
  }
  function videoPause() {
    if (!S || !S.vidFrame) return;
    try { S.vidFrame.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }), '*'); } catch (e) { /* gone */ }
  }
  /** "Talk to Cru" over a video: it pauses, and Cru listens. */
  function talkOverVideo() {
    if (!S) return;
    videoPause();
    S.video.player(2);
    S.ov.classList.remove('vid');
    S.streaming = true; wsSend({ type: 'resume' });
    S.phase = 'listen'; S.heard = ''; S.quietSince = Date.now();
    tone('listen'); render();
  }

  // ─── Kid mode (capability 'voice-kid'): the child's screen, left only with the PIN ───
  /**
   * Kid mode's own look (the child's screen: bright, big, its own cursor), kept here rather than in cru.css, injected
   * once when the kid screen first opens. Its thinking dots move only while Cru thinks; under reduced motion, not at all.
   */
  var KID_FONT = '"Comic Sans MS","Chalkboard SE",system-ui,sans-serif';
  var KID_CSS = '' +
    '.crv.kid{position:fixed;inset:0;z-index:2147483000;border:0;border-radius:0;box-shadow:none;color:#312e81;--crv-a:#facc15;--crv-b:#f472b6;' +
    'background:radial-gradient(circle at 10% 16%,rgba(251,191,36,.45) 0 8%,transparent 8.5%),radial-gradient(circle at 90% 22%,rgba(244,114,182,.38) 0 6%,transparent 6.5%),radial-gradient(circle at 82% 88%,rgba(52,211,153,.40) 0 7%,transparent 7.5%),radial-gradient(circle at 16% 86%,rgba(167,139,250,.40) 0 5.5%,transparent 6%),linear-gradient(175deg,#bae6fd 0%,#e0f2fe 45%,#fef9c3 100%)}' +
    '.crv.kid[data-st=think]{--crv-a:#a3e635;--crv-b:#22d3ee}.crv.kid[data-st=speak]{--crv-a:#f472b6;--crv-b:#facc15}.crv.kid[data-st=start]{--crv-a:#22d3ee;--crv-b:#a78bfa}' +
    '.crv.kid .crv-back,.crv.kid .crv-state,.crv.kid .crv-admin,.crv.kid .crv-voff,.crv.kid .crv-again,.crv.kid .crv-fullx,.crv.kid .crv-dockb,.crv.kid .crv-menub,.crv.kid .crv-close,.crv.kid .crv-confirm,.crv.kid .crv-hint,.crv.kid .crv-attb,.crv.kid .crv-att,.crv.kid .crv-chatb,.crv.kid .crv-sleepb,.crv.kid .crv-voiceb,.crv.kid .crv-cells,.crv.kid .crv-chat,.crv.kid .crv-detail,.crv.kid .crv-over,.crv.kid .crv-scr-x,.crv.kid .crv-scr-full,.crv.kid .crv-scr-min,.crv.kid .crv-scr-h,.crv.kid .crv-heard .crv-cx{display:none!important}' +
    '.crv.kid .crv-head{padding:18px 28px 0;height:auto}.crv.kid .crv-mark,.crv.kid .crv-mark svg{width:44px;height:44px}.crv.kid .crv-name{font:700 24px/1 ' + KID_FONT + ';color:#312e81}' +
    '.crv.kid .crv-lock{display:inline-flex;color:#6366f1;opacity:.5}.crv.kid .crv-lock:hover{opacity:.9}' +
    '.crv.kid .crv-words{max-width:min(1100px,92vw);margin:0 auto;padding:4px 24px 18px;overflow:visible;flex:none;text-align:center}' +
    '.crv.kid .crv-heard{justify-content:flex-end}.crv.kid .crv-ht{display:inline-block;background:#dbeafe;color:#1e3a8a;border-radius:24px;padding:10px 20px;font:700 clamp(17px,2vmin,26px)/1.3 ' + KID_FONT + ';box-shadow:0 4px 0 rgba(30,58,138,.12)}.crv.kid .crv-ht:empty{display:none}' +
    '.crv.kid .crv-reply{display:inline-block;position:relative;-webkit-line-clamp:unset;max-height:none;overflow:visible;background:#fff;color:#312e81;border-radius:28px;padding:16px 26px;margin-top:6px;font:700 clamp(20px,2.4vmin,34px)/1.3 ' + KID_FONT + ';box-shadow:0 6px 0 rgba(49,46,129,.15),0 10px 30px rgba(49,46,129,.12)}.crv.kid .crv-reply:empty{display:none}' +
    '.crv.kid .crv-reply:after{content:"";position:absolute;left:50%;bottom:-14px;margin-left:-14px;border:14px solid transparent;border-top-color:#fff;border-bottom:0}' +
    '.crv.kid .crv-reply.think{display:inline-block!important;min-width:90px;min-height:1em}.crv.kid .crv-reply.think::after{content:"";position:static;margin:0;border:0;display:inline-block;width:72px;height:18px;background:radial-gradient(circle,#6366f1 7px,transparent 8px) 0 50%/24px 18px repeat-x;animation:crv-kdots 1s ease-in-out infinite}' +
    '@keyframes crv-kdots{0%,100%{opacity:.35;transform:translateY(0)}50%{opacity:1;transform:translateY(-5px)}}@media (prefers-reduced-motion: reduce){.crv.kid .crv-reply.think::after{animation:none}}' +
    '.crv.kid.kwait .crv-reply::before{content:"Wait for me!";display:block;font-size:.6em;color:#b45309;margin-bottom:4px}.crv.kid.kwait .crv-reply.think::before{content:none}' +
    '.crv.kid .crv-note{color:#b45309;font:700 16px/1.4 ' + KID_FONT + '}' +
    '.crv.kid .crv-bot{padding:6px 24px 20px}.crv.kid .crv-mic{width:clamp(110px,15vmin,170px);height:clamp(110px,15vmin,170px)}.crv.kid .crv-mic>.ic{width:44px;height:44px}' +
    '.crv.kid .crv-kbb,.crv.kid .crv-mute{display:inline-flex;width:64px;height:64px;border-radius:50%;background:#fff;color:#4f46e5;box-shadow:0 5px 0 rgba(49,46,129,.18)}.crv.kid .crv-kbb>.ic,.crv.kid .crv-mute>.ic{width:28px;height:28px}.crv.kid .crv-kbb[aria-pressed=true]{background:#4f46e5;color:#fff}' +
    '.crv.kid.kb .crv-kbb{display:inline-flex}.crv.kid.kb .crv-mute{display:none}.crv.kid.muted .crv-mute{background:#fee2e2;color:#b91c1c}.crv.kid.muted .crv-mic{opacity:.35;filter:grayscale(1)}' +
    '.crv.kid.kb .crv-typebox{background:#fff;border:3px solid #a5b4fc;border-radius:28px;padding:8px 10px 8px 20px}.crv.kid.kb .crv-type{font:700 22px/1.3 ' + KID_FONT + ';color:#312e81;height:auto}.crv.kid.kb .crv-send{width:48px;height:48px;border-radius:50%}' +
    '.crv.kid.has-scr .crv-scr{flex:1 1 auto;min-height:0;padding:0 2vw}.crv.kid.has-scr .crv-words{flex:none;max-height:24vh}.crv.kid .crv-scr-b{border:0;background:transparent;box-shadow:none}.crv.kid .crv-scr-b iframe{height:100%}' +
    '.crv.kid,.crv.kid *{cursor:url("' + KID_CURSOR + '") 5 3,auto}.crv.kid button,.crv.kid .crv-mic,.crv.kid [role=button]{cursor:url("' + KID_POINTER + '") 28 28,pointer}' +
    '.crv.kid.vid .crv-talk{display:block;position:absolute;left:50%;bottom:14px;transform:translateX(-50%);padding:14px 26px;border-radius:999px;border:0;background:#f59e0b;color:#111;font:700 20px ' + KID_FONT + ';box-shadow:0 6px 0 rgba(0,0,0,.3);z-index:3}' +
    '.crv.kid.nofs .crv-fs{display:block;margin:6px auto 0;padding:8px 16px;border-radius:999px;border:1px solid #a5b4fc;background:#fff;color:#312e81;font:700 14px ' + KID_FONT + '}' +
    '.crv-pin{position:absolute;inset:0;z-index:5;display:flex;align-items:center;justify-content:center;background:color-mix(in srgb,var(--bg0) 94%,transparent)}.crv-pin-box{display:flex;flex-direction:column;align-items:center;gap:12px;color:var(--t1)}.crv-pin-box p{margin:0;font:400 14px/1.5 var(--sans);color:var(--t2)}' +
    '.crv-pin-in{width:220px;padding:8px;border:1px solid var(--line-2);border-radius:var(--r-ctl);background:var(--bg2);color:var(--t1);font:500 26px var(--mono);letter-spacing:.4em;text-align:center}.crv-pin-in:focus{outline:2px solid var(--accent);outline-offset:-1px}' +
    '.crv-pin-k{display:grid;grid-template-columns:repeat(3,64px);gap:10px}.crv-pin-k button{height:56px;border:1px solid var(--line-2);border-radius:var(--r-card);background:var(--bg2);color:var(--t1);font:400 20px var(--mono)}.crv-pin-e{min-height:18px;font-size:13px;color:var(--bad)}' +
    '.crv-break{position:absolute;inset:0;z-index:4;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;background:color-mix(in srgb,var(--bg0) 92%,transparent);font:700 26px ' + KID_FONT + ';color:#fde68a}';
  function kidCss() {
    if (document.getElementById('crv-kid-css')) return;
    var st = el('style'); st.id = 'crv-kid-css'; st.textContent = KID_CSS;
    document.head.appendChild(st);
  }
  var kidHook = null;
  function kidSetup() {
    // The PC app locks its window (kiosk); a browser goes full screen and holds the keys it can.
    try { if (window.api && window.api.kidLock) window.api.kidLock(true); } catch (e) { /* an older app */ }
    S.onFs = function () { if (S && S.kid) S.ov.classList.toggle('nofs', !document.fullscreenElement && !(window.api && window.api.kidLock)); };
    document.addEventListener('fullscreenchange', S.onFs);
    kidFullscreen();
  }
  function kidFullscreen() {
    if (!S || !S.kid || (window.api && window.api.kidLock)) return;
    var d = document.documentElement;
    var p = d.requestFullscreen ? d.requestFullscreen({ navigationUI: 'hide' }) : null;
    if (p && p.then) p.then(function () { try { if (navigator.keyboard && navigator.keyboard.lock) navigator.keyboard.lock(); } catch (e) { /* not here */ } if (S) S.ov.classList.remove('nofs'); }, function () { if (S) S.ov.classList.add('nofs'); });
    else S.ov.classList.add('nofs');
  }
  /** The grown-ups' lock: a PIN pad. */
  function pinPad() {
    if (!S || !S.kid || S.ov.querySelector('.crv-pin')) return;
    var box = el('div', 'crv-pin', '<div class="crv-pin-box"><p>Grown-ups: enter the PIN to leave kid mode</p><input class="crv-pin-in" type="password" inputmode="numeric" autocomplete="off" maxlength="8"><div class="crv-pin-k"></div><div class="crv-pin-e"></div></div>');
    var keys = box.querySelector('.crv-pin-k'), input = box.querySelector('.crv-pin-in');
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Back', '0', 'OK'].forEach(function (k) {
      var b = el('button', '', k === 'Back' ? '&larr;' : k);
      b.onclick = function (e) { e.stopPropagation(); if (k === 'OK') pinTry(); else if (k === 'Back') input.value = input.value.slice(0, -1); else if (input.value.length < 8) input.value += k; };
      keys.appendChild(b);
    });
    box.onclick = function (e) { if (e.target === box) box.remove(); };
    S.ov.appendChild(box);
    setTimeout(function () { try { input.focus(); } catch (e) { /* gone */ } }, 0);
    S.pinTimer = setTimeout(function () { if (box.parentNode) box.remove(); }, 60000);
  }
  function pinTry() {
    var box = S && S.ov.querySelector('.crv-pin');
    if (!box) return;
    var input = box.querySelector('.crv-pin-in'), err = box.querySelector('.crv-pin-e');
    var pin = String(input.value || '').replace(/\D/g, '');
    if (!pin) return;
    post('/api/voice/kid/exit', { pin: pin }).then(function (r) {
      if (r && r.ok) { kidExit(); return; }
      input.value = '';
      err.textContent = (r && r.error) || 'That is not the PIN';
    }).catch(function () { err.textContent = 'Could not reach the server'; });
  }
  /** Kid mode is over (the PIN, or another screen ended it): unlock and close. */
  function kidExit() {
    try { if (window.api && window.api.kidLock) window.api.kidLock(false); } catch (e) { /* an older app */ }
    try { if (navigator.keyboard && navigator.keyboard.unlock) navigator.keyboard.unlock(); } catch (e) { /* none */ }
    try { if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen(); } catch (e) { /* none */ }
    if (S && S.kid) close('kid-exit');
  }
  /**
   * The page tells the voice screen what kid mode is (at load, and on the
   * server's 'voice-kid' event): on, the kid screen opens over everything;
   * off, it goes.
   */
  function kidMode(state, opts) {
    var on = !!(state && state.on);
    if (on && !(S && S.kid)) { if (S) close(); open(Object.assign({}, opts || {}, { kid: true, how: 'click' })); }
    else if (!on && S && S.kid) kidExit();
  }
  kidHook = function (st) { if (S && S.kid && !st.on) kidExit(); else if (S && S.kid) kidPaused(!!st.paused); };
  /** A grown-up paused the kid screen from another device: a break scene, the microphone let go. */
  function kidPaused(on) {
    if (!S || !S.kid || !!S.paused === !!on) return;
    S.paused = !!on;
    var v = S.ov.querySelector('.crv-break');
    if (on) {
      stopSpeaking(S); videoPause(); sleepMic();
      if (!v) {
        v = el('div', 'crv-break', '<svg width="160" height="120" viewBox="0 0 160 120" aria-hidden="true"><circle cx="80" cy="60" r="36" fill="#facc15"/><path d="M66 56q4-4 8 0M86 56q4-4 8 0" stroke="#111" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M68 70q12 8 24 0" stroke="#111" stroke-width="3" fill="none" stroke-linecap="round"/></svg><div>Break time! See you soon.</div>');
        S.ov.appendChild(v);
      }
    } else {
      if (v) v.remove();
      if (S.micOff) wakeMic();
      tone('listen');
    }
  }

  // ─── the screen ───
  var STATE_WORD = { listen: 'Listening', think: 'Thinking', speak: 'Speaking', start: 'Waking', ended: 'Asleep' };
  function render() {
    if (!S) return;
    refreshData();
    if (chatOn()) renderChat(false);
    var q = function (s) { return S.ov.querySelector(s); };
    var ph = S.phase;
    // Admin mode on: always in view while it is.
    var adm = q('.crv-admin'); if (adm) adm.hidden = !(S.settings && S.settings.adminMode === true) || S.kid;
    var vo = q('.crv-voff'); if (vo) vo.hidden = !S.voiceOff || !!S.kid;
    // The PC lock: Cru works as always (your voice decides what it changes); its history and files stay out of view.
    var lockedNow = !!(S.opts.isLocked && S.opts.isLocked()); S.ov.classList.toggle('locked', lockedNow); if (lockedNow && S.chat) { S.chat = false; S.ov.classList.remove('chat'); }
    // The state: a dot in its colour and its word, in the header (Unavailable and Offline when the mic says so).
    // The mic asleep is never Listening (a typed turn's answer can leave the phase at listen while it sleeps).
    if (S.barsForm !== undefined && S.barsForm !== S.form) drawRings();
    var tn = micTone(S), sph = S.micOff && !S.kb && (ph === 'listen' || ph === 'start') ? 'ended' : ph, st = tn !== 'ready' ? tn : sph;
    // Keyboard mode stops the mic: waiting for typing is Ready, never Listening (owner, 18 Dec).
    var word = tn === 'problem' ? 'Unavailable' : tn === 'offline' ? 'Offline' : S.kb && (sph === 'listen' || sph === 'start') ? 'Ready' : (STATE_WORD[sph] || 'Asleep');
    var sw = q('.crv-st'); if (sw.textContent !== word) sw.textContent = word;
    if (S.ov.getAttribute('data-st') !== st) {
      S.ov.setAttribute('data-st', st);
      // The colours cross-fade (240 ms): the field follows them while they do.
      if (!still()) S.fadeUntil = Date.now() + 260;
      kick();
    }
    // Listening: the words as they come; thinking: what was asked, and what is queued for next under it.
    var h = ph === 'listen' ? S.heard : S.asked;
    // (While she listens the words being heard are the line above already: nothing is queued then.)
    var qd = S.kid ? '' : [queuedOf(S), ph === 'listen' ? '' : hearingOf(S)].filter(Boolean).join(' '), qe = q('.crv-q');
    if (qe) { qe.hidden = !qd; qe.textContent = qd ? 'Queued, answered next: “' + qd + '”' : ''; }
    // Kid mode: what the child said, while Cru thinks about it or while it waits for Cru to finish talking.
    if (S.kid) h = ph === 'speak' ? '' : ph === 'think' ? (S.heard || S.asked) : S.heard;
    S.ov.classList.toggle('kwait', !!(S.kid && S.waitAt && Date.now() - S.waitAt < 2500 && (ph === 'think' || ph === 'speak')));
    q('.crv-ht').textContent = h ? (S.kid ? h : '“' + h + '”') : (ph === 'listen' && !S.reply && !S.kid ? 'Ask me anything, Sir.' : '');
    q('.crv-cx').hidden = !canCancel(S);
    var rp = q('.crv-reply'), rtext = S.kid && ph === 'think' ? '' : S.reply;
    if (rp.textContent !== rtext) rp.textContent = rtext;
    rp.classList.toggle('think', !!(S.kid && ph === 'think'));
    // More than four lines: the chat view takes over (a button to it under the reply).
    var over = q('.crv-over'); if (over) over.hidden = S.kid || chatOn() || !rtext || rp.scrollHeight <= rp.clientHeight + 2;
    // The written detail: folded under the spoken reply (one row: Details and how long), opened in place; a new one
    // starts folded. Shown open when nothing was said with it.
    var d = q('.crv-detail'); d.hidden = !S.detail;
    if (S.detail !== S.detailWas) { S.detailWas = S.detail; S.detailOpen = false; }
    var folded = !!(S.reply && S.detail), dh = !S.detail ? '' : (folded ? detailRow('v', S.detail, S.detailOpen) : '') + (!folded || S.detailOpen ? '<div class="crv-detail__b">' + detailBody(S.detail) + '</div>' : '');
    if (S.detailHtml !== dh) { S.detailHtml = dh; d.innerHTML = dh; }
    q('.crv-yesno').hidden = !(S.question && ph !== 'think');
    var n = q('.crv-words .crv-note'); n.hidden = !S.notice; n.textContent = S.notice;
    var ag = q('.crv-words .crv-again'); if (ag) ag.hidden = !S.lost || S.notice !== LOST || ph === 'think';
    var mic = q('.crv-mic');
    mic.setAttribute('aria-label', ph === 'speak' ? 'Stop talking' : S.micOff ? 'Wake Cru' : 'Talk');
    mic.classList.toggle('is-off', tn === 'problem');
    // Stop listening stays in its place in voice mode: shown unavailable while the mic sleeps, never taken away.
    var sl = q('.crv-sleepb');
    if (sl) {
      var asleep = !!S.micOff || ph === 'ended' || tn === 'problem';
      sl.hidden = !!(S.kid || S.kb);
      if (sl.classList.contains('is-off') !== asleep) {
        sl.classList.toggle('is-off', asleep);
        sl.setAttribute('aria-disabled', asleep ? 'true' : 'false');
        sl.title = asleep ? 'The mic is asleep: tap the mic or say Hey Cru' : 'Stop listening: the mic sleeps until Hey Cru or a tap on the mic';
      }
    }
    // A question's Yes and No: said, or typed in keyboard mode.
    var ynt = q('.crv-yesno__t'), ynw = S.kb ? 'Type yes or no' : 'Say yes or no'; if (ynt && ynt.textContent !== ynw) ynt.textContent = ynw;
    // Typing: Send is Stop while a typed turn runs.
    var send = q('.crv-send'), stop = !!(S.kb && ph === 'think' && canCancel(S));
    if (send.classList.contains('is-stop') !== stop) {
      send.classList.toggle('is-stop', stop);
      send.innerHTML = icon(stop ? 'stop' : 'send');
      send.title = stop ? 'Stop' : 'Send'; send.setAttribute('aria-label', send.title);
    }
    arm();
    if (still()) kick();
  }

  /** While Cru talks, keep the part being said in view (unless the owner scrolled himself). Inside the frame loop. */
  function followSpeech() {
    if (!S || S.phase !== 'speak' || S.ownScroll || chatOn()) return;
    var w = S.ov.querySelector('.crv-words'), r = S.ov.querySelector('.crv-detail');
    if (!w || !r || r.hidden || w.scrollHeight - w.clientHeight < 4) return;
    var frac = Math.min(1, (Date.now() - (S.sayFrom || 0)) / (S.sayFor || 1));
    var top = r.offsetTop - w.offsetTop, target = top + frac * r.offsetHeight - w.clientHeight / 3;
    target = Math.max(0, Math.min(w.scrollHeight - w.clientHeight, target));
    if (Math.abs(target - w.scrollTop) > 1) w.scrollTop += (target - w.scrollTop) * 0.12;
  }

  // ─── Moving (C3, D10): the one way Cru draws over time ───
  //
  // A frame loop runs only while moving() is true. Every start goes through kick(); every frame asks moving() and
  // stops when it is false. A change (the state, the cells, the usage, the size) asks for one frame through kick()
  // too, which draws once and stops. Nothing runs while Cru is closed, its host is hidden, the page is hidden or
  // the field is off screen (an IntersectionObserver on the field), and under reduced motion only still frames.
  var RM = null;
  try { RM = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null; } catch (e) { RM = null; }
  function still() { return !!(RM && RM.matches); }
  var LEVEL_FLOOR = 0.02;
  /** The level the field follows now: the owner's voice while listening, Cru's while speaking, a little while thinking. */
  function levelTarget() {
    if (!S || still()) return 0;
    var ph = S.phase;
    if (ph === 'listen') { var m = S.micShown || 0; return m < LEVEL_FLOOR ? 0 : m; }
    if (ph === 'speak') return S.speaking ? Math.max(LEVEL_FLOOR, S.voice || 0) : 0;
    if (ph === 'think') return 0.12;
    return 0;
  }
  /** Something the loop draws can be seen, the page not hidden: the field (on screen), or in the chat view, which has no field (the owner, 18 Dec), the mic alone, so its rings still follow his voice (as the phone app's micOnScreen). */
  function shown() { return !!(S && document.visibilityState !== 'hidden' && (chatOn() ? micOnScreen() : S.fieldOn)); }
  /** The mic is in the bar (not keyboard mode) and Cru is laid out (its host not hidden). */
  function micOnScreen() { return !!(S && !S.kb && S.ov.querySelector('.crv-mic') && S.ov.getClientRects().length); }
  function moving(now) {
    if (!shown()) return false;
    // The chat view draws only the mic's rings: they move with his voice, or Cru's while she speaks, and nothing else.
    if (chatOn()) { if (still() || (S.phase !== 'listen' && S.phase !== 'speak')) return false; if (S.phase === 'speak' && S.speaking) return true; var tc = levelTarget(); return tc > 0 || Math.abs(S.lvl - tc) > 0.005; }
    if ((S.fadeUntil || 0) > (now || Date.now())) return true;
    if (still()) return false;
    if (S.phase === 'think') return true;
    if (S.phase === 'speak' && S.speaking) return true;
    var target = levelTarget();
    return target > 0 || Math.abs(S.lvl - target) > 0.005;
  }
  /** One frame now (a change), and on from there while moving(). */
  function kick() {
    if (!S || S.raf || !shown()) return;
    S.raf = requestAnimationFrame(frame);
  }
  function frame(ms) {
    if (!S) return;
    S.raf = 0;
    var dt = S.lastMs ? Math.min(0.05, Math.max(0, (ms - S.lastMs) / 1000)) : 0.016;
    S.lastMs = ms;
    // Cru's level: the output analyser (streamed voice), or a bump on each word (browser voice).
    if (S.outAnalyser && S.outAnalyser.getByteTimeDomainData) { var b = new Uint8Array(S.outAnalyser.fftSize); S.outAnalyser.getByteTimeDomainData(b); var sum = 0; for (var i = 0; i < b.length; i++) { var x = (b[i] - 128) / 128; sum += x * x; } S.voice = Math.min(1, Math.sqrt(Math.sqrt(sum / b.length)) * 1.4); }
    else if (S.speaking) { S.voiceBump = (S.voiceBump || 0.4) * 0.94; S.voice = 0.3 + S.voiceBump * 0.6 + 0.1 * Math.abs(Math.sin(S.t * 9)); }
    else S.voice = 0;
    var target = levelTarget();
    if (still()) S.lvl = 0;
    else {
      S.lvl += (target - S.lvl) * (target > S.lvl ? 0.45 : 0.15);
      if (Math.abs(S.lvl - target) <= 0.005) S.lvl = target;
      S.t += dt;
      if (S.phase === 'think') S.spin += dt * 0.6;
    }
    followSpeech();
    if (!chatOn()) { try { drawField(); } catch (e) { /* the next change draws again */ } }
    micRings();
    var now = Date.now();
    if (moving(now)) S.raf = requestAnimationFrame(frame);
    else S.lastMs = 0;
  }

  /** The field is watched: on screen or not (the loop's gate), and its size (the cells placed again, one frame). */
  function watchField(s) {
    var f = s.ov.querySelector('.crv-field');
    s.fieldOn = false;
    if (window.IntersectionObserver) {
      s.fieldIo = new IntersectionObserver(function (es) {
        if (S !== s) return;
        var on = es.some(function (e) { return e.isIntersecting; });
        if (on === s.fieldOn) return;
        s.fieldOn = on;
        if (on) kick();
      });
      s.fieldIo.observe(f);
    } else s.fieldOn = true;
    if (window.ResizeObserver) {
      s.fieldRo = new ResizeObserver(function () { if (S !== s) return; layoutCells(); kick(); });
      s.fieldRo.observe(f);
    }
    if (RM) {
      s.onRm = function () { if (S === s) { S.lvl = 0; kick(); } };
      try { RM.addEventListener('change', s.onRm); } catch (e) { s.onRm = null; }
    }
  }

  // Colours: what the stylesheet says now (the state's two, mid cross-fade while it fades), as [r, g, b].
  function rgbOf(c) {
    c = String(c || '').trim();
    var m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c);
    if (m) { var h = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1]; var n = parseInt(h, 16); return [n >> 16, n >> 8 & 255, n & 255]; }
    m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(c);
    if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
    m = /color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/i.exec(c);
    if (m) return [Number(m[1]) * 255, Number(m[2]) * 255, Number(m[3]) * 255];
    return [56, 189, 248];
  }
  function rgba(c, a) { return 'rgba(' + Math.round(c[0]) + ',' + Math.round(c[1]) + ',' + Math.round(c[2]) + ',' + a + ')'; }

  function fit(cv) {
    var d = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); }
    var g = cv.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); return { g: g, w: w, h: h };
  }

  var DISC_R = 52, CONTOURS = 12;
  /** A short field (the chat view's 160): 6 contour rings, the cells on the side arcs. */
  function compactField(H) { return H < 2 * (DISC_R + 40); }
  function contourCount(W, H) { return compactField(H) ? 6 : CONTOURS; }
  /** The space between two contour rings: the free radius shared out, 4 to 7 apart. */
  function ringGap(W, H) { var room = Math.max(8, Math.min(W, H) / 2 - DISC_R - 8); return Math.max(4, Math.min(7, room / contourCount(W, H))); }
  /** The field: the strands to the cells (still), then 12 contour rings round the disc, circles at a still level. */
  function drawField() {
    var cv = S.ov.querySelector('.crv-field canvas');
    if (!cv || cv.clientWidth < 40 || cv.clientHeight < 40) return;
    var f = fit(cv), g = f.g, W = f.w, H = f.h, cx = W / 2, cy = H / 2;
    var cs = getComputedStyle(S.ov);
    var A = rgbOf(cs.getPropertyValue('--crv-a')), B = rgbOf(cs.getPropertyValue('--crv-b')), line = cs.getPropertyValue('--line-2') || 'rgba(230,232,238,.12)';
    g.clearRect(0, 0, W, H);
    // Strands: 1 px --line-2, from the disc's edge to each cell.
    g.strokeStyle = line; g.lineWidth = 1;
    (S.cellPos || []).forEach(function (p) {
      var dx = p.x - cx, dy = p.y - cy, d = Math.hypot(dx, dy); if (d < DISC_R + 4) return;
      g.beginPath(); g.moveTo(cx + dx / d * DISC_R, cy + dy / d * DISC_R); g.lineTo(p.x - dx / d * 12, p.y - dy / d * 8); g.stroke();
    });
    // Contours: perfect circles at level 0, deformed by the shown level (the slow spin while thinking).
    var gap = ringGap(W, H), lvl = S.lvl, t = S.t, spin = S.spin, nC = contourCount(W, H);
    for (var k = 0; k < nC; k++) {
      var fr = k / (nC - 1), base = DISC_R + 6 + k * gap, amp = lvl * (3 + fr * fr * 22);
      var col = [A[0] + (B[0] - A[0]) * fr, A[1] + (B[1] - A[1]) * fr, A[2] + (B[2] - A[2]) * fr];
      g.strokeStyle = rgba(col, (0.55 - 0.43 * fr).toFixed(3));
      g.beginPath();
      if (amp < 0.05) g.arc(cx, cy, base, 0, Math.PI * 2);
      else {
        for (var s2 = 0; s2 <= 96; s2++) {
          var an = s2 / 96 * Math.PI * 2;
          var sh = 0.55 * Math.sin(an * 3 + t * 0.9 + fr * 1.2 + spin) + 0.3 * Math.sin(an * 5 - t * 0.7 + fr * 2.1 - spin) + 0.15 * Math.sin(an * 2 + t * 1.1);
          var rr = base + amp * sh;
          var x2 = cx + Math.cos(an - Math.PI / 2) * rr, y2 = cy + Math.sin(an - Math.PI / 2) * rr;
          if (s2) g.lineTo(x2, y2); else g.moveTo(x2, y2);
        }
        g.closePath();
      }
      g.stroke();
    }
  }
  /** The mic's two soft rings follow the level (inside the loop); still otherwise. */
  function micRings() {
    var r1 = S.ov.querySelector('.crv-mic__r1'), r2 = S.ov.querySelector('.crv-mic__r2');
    if (!r1 || !r2) return;
    var l = S.phase === 'listen' || S.phase === 'speak' ? S.lvl : 0, a = l > 0.004 ? 'scale(' + (1 + l * 0.18).toFixed(3) + ')' : '', b = l > 0.004 ? 'scale(' + (1 + l * 0.32).toFixed(3) + ')' : '';
    if (r1.style.transform !== a) r1.style.transform = a;
    if (r2.style.transform !== b) r2.style.transform = b;
  }

  // ─── Projects as cells (up to 12), still: two letters, a status dot (phase 2 Q4's colours) ───
  var CELL_DOT = { needs: 'is-warn', waiting: 'is-warn', working: 'is-ok', running: 'is-ok', error: 'is-bad', idle: 'is-none' };
  function letters(name) {
    var w = String(name || '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
    var t = w.length > 1 ? w[0].charAt(0) + w[1].charAt(0) : (w[0] || '?').slice(0, 2);
    return t.toUpperCase();
  }
  function layoutCells() {
    if (!S) return;
    var box = S.ov.querySelector('.crv-cells'), f = S.ov.querySelector('.crv-field');
    var W = f.clientWidth, H = f.clientHeight, cells = S.cells || [], n = cells.length;
    // Just outside the contour rings (a circle where the field allows, else what fits), never past its edges.
    var outer = DISC_R + 6 + (contourCount(W, H) - 1) * ringGap(W, H) + 16;
    var rx = Math.max(DISC_R + 30, Math.min(W / 2 - 26, outer)), ry = Math.max(DISC_R + 16, Math.min(H / 2 - 16, outer));
    // The short field: none above or below the disc; the cells go on its left and right arcs (50 degrees either
    // side of level, right side first from the top, as the phone's), wider than the rings and inside the field, dot and all.
    var compact = compactField(H), right = Math.ceil(n / 2), left = n - right, SIDE = 50 * Math.PI / 180;
    if (compact) { rx = Math.max(DISC_R + 30, Math.min(W / 2 - 26, 130)); ry = Math.max(0, H / 2 - 16); }
    var sideAt = function (j, m) { return m < 2 ? 0 : -SIDE + j * (2 * SIDE) / (m - 1); };
    S.cellPos = [];
    var html = '';
    for (var i = 0; i < n; i++) {
      var an = -Math.PI / 2 + (i + 0.5) / n * Math.PI * 2;
      if (compact) an = i < right ? sideAt(i, right) : Math.PI + sideAt(i - right, left);
      var x = W / 2 + Math.cos(an) * rx, y = H / 2 + Math.sin(an) * ry;
      S.cellPos.push({ x: x, y: y });
      var c = cells[i] || {}, dot = CELL_DOT[c.kind] || 'is-none';
      if (c.kind === 'idle' && c.service) dot = 'is-ok';
      html += '<span class="crv-cell" style="left:' + x.toFixed(1) + 'px;top:' + y.toFixed(1) + 'px" title="' + esc(c.name || '') + '">' + esc(letters(c.name)) + '<i class="crv-cell__dot ' + dot + '"></i></span>';
    }
    if (box.innerHTML !== html) box.innerHTML = html;
    kick();
  }

  // ─── The usage rings (T5): CrundiDS.cruRings drawn as SVG, the pace sentences as their label ───
  /** The page's usage sample as cruRings takes it; an older page's { week, five } fractions are read too. */
  function usageSides(u) {
    var side = function (v) {
      if (v === null || v === undefined) return null;
      if (typeof v === 'number') return { used: v * 100, resetsAt: null };
      return typeof v.used === 'number' ? { used: v.used, resetsAt: v.resetsAt || null } : null;
    };
    u = u || {};
    return { week: side(u.week), five: side(u.five), updatedAt: u.updatedAt || null, stale: !!u.stale, error: u.error || '' };
  }
  function arcPath(r, a0, a1) {
    var rad = function (a) { return (a - 90) * Math.PI / 180; };
    var x0 = 52 + r * Math.cos(rad(a0)), y0 = 52 + r * Math.sin(rad(a0)), x1 = 52 + r * Math.cos(rad(a1)), y1 = 52 + r * Math.sin(rad(a1));
    return 'M' + x0.toFixed(2) + ' ' + y0.toFixed(2) + 'A' + r + ' ' + r + ' 0 ' + (a1 - a0 > 180 ? 1 : 0) + ' 1 ' + x1.toFixed(2) + ' ' + y1.toFixed(2);
  }
  function ringSvg(ring, r) {
    var out = '';
    ring.arcs.forEach(function (a) {
      if (a.a1 - a.a0 < 0.05) return;
      var c = a.color.charAt(0) === '-' ? 'var(' + a.color + ')' : a.color;
      out += '<path d="' + arcPath(r, a.a0, a.a1) + '" fill="none" stroke="' + c + '" stroke-width="3" stroke-linecap="butt"/>';
    });
    if (ring.tick) {
      var an = (ring.tick.a - 90) * Math.PI / 180;
      out += '<path d="M' + (52 + (r - 5) * Math.cos(an)).toFixed(2) + ' ' + (52 + (r - 5) * Math.sin(an)).toFixed(2) + 'L' + (52 + (r + 5) * Math.cos(an)).toFixed(2) + ' ' + (52 + (r + 5) * Math.sin(an)).toFixed(2) + '" stroke="var(--t1)" stroke-width="2"/>';
    }
    return out;
  }
  function drawRings() {
    if (!S || !window.CrundiDS || !window.CrundiDS.cruRings) return;
    var u = usageSides(S.usage), r = window.CrundiDS.cruRings({ week: u.week, five: u.five, updatedAt: u.updatedAt, stale: u.stale, error: u.error, now: Date.now() });
    var svg = S.ov.querySelector('.crv-rings'), html = ringSvg(r.week, 46) + ringSvg(r.five, 38);
    if (svg.innerHTML !== html) svg.innerHTML = html;
    var disc = S.ov.querySelector('.crv-disc');
    if (disc.title !== r.label) { disc.title = r.label; disc.setAttribute('aria-label', r.label); }
    drawBars(r, !!(u.week || u.five));
  }
  /**
   * The chat view's usage in the header: the rings straightened (CrundiDS.cruRings' own segments, gaps, colours and
   * pace tick, degrees laid along the width). Two bars, 64 wide (56 on the phone), 3 high, radius 1.5, 3 apart, the
   * week on top; a tick 1 wide and 7 high in --t1, centred on its bar. Hidden without a usage sample, as the rings'
   * meaning is, and hidden docked or floating in the workbench (the page gives a host), whose top bar has the meters (the owner, 22 Dec).
   * Drawn only when what it shows changes.
   */
  var barSeq = 0;
  function barsSvg(r, W) {
    var n = ++barSeq, H = 3, top = [2, 8], out = '';
    var col = function (c) { return c.charAt(0) === '-' ? 'var(' + c + ')' : c; };
    var x = function (a) { return (a / 360 * W).toFixed(2); };
    [r.week, r.five].forEach(function (ring, k) {
      var y = top[k], id = 'crvbc' + n + '_' + k, clip = '', fill = '';
      ring.arcs.forEach(function (a) {
        if (a.a1 - a.a0 < 0.05) return;
        var w = ((a.a1 - a.a0) / 360 * W).toFixed(2);
        if (a.kind === 'track') { clip += '<rect x="' + x(a.a0) + '" y="' + y + '" width="' + w + '" height="' + H + '" rx="1.5"/>'; fill += '<rect x="' + x(a.a0) + '" y="' + y + '" width="' + w + '" height="' + H + '" rx="1.5" fill="' + col(a.color) + '"/>'; }
        else fill += '<rect x="' + x(a.a0) + '" y="' + y + '" width="' + w + '" height="' + H + '" fill="' + col(a.color) + '"/>';
      });
      out += '<clipPath id="' + id + '">' + clip + '</clipPath><g class="crv-ubar" clip-path="url(#' + id + ')">' + fill + '</g>';
      if (ring.tick) out += '<rect class="crv-ubar__tick" x="' + (ring.tick.a / 360 * W - 0.5).toFixed(2) + '" y="' + (y + H / 2 - 3.5) + '" width="1" height="7" fill="var(--t1)"/>';
    });
    return out;
  }
  function drawBars(r, has) {
    var b = S.ov.querySelector('.crv-ubars'), svg = b && b.querySelector('svg');
    if (!svg) return;
    b.hidden = !has || (S.form !== 'phone' && !!S.host);
    var W = S.form === 'phone' ? 56 : 64, key = W + '|' + JSON.stringify([r.week, r.five]);
    S.barsForm = S.form;
    if (b.title !== r.label) { b.title = r.label; b.setAttribute('aria-label', r.label); }
    if (S.barsKey === key) return;
    S.barsKey = key;
    svg.setAttribute('width', W); svg.setAttribute('height', 13); svg.setAttribute('viewBox', '0 0 ' + W + ' 13');
    svg.innerHTML = barsSvg(r, W);
  }

  // ─── The "…" menu (a sheet on the phone): spending, Chat view, Cru's voice off, Compact, Float as a bubble ───
  function spendLine() {
    var sp = null;
    try { sp = S.opts.spend ? S.opts.spend() : null; } catch (e) { sp = null; }
    var st = S.settings || {}, legacy = st.spend;
    // The words in the sans, the amounts alone in mono tabular figures (the line is markup: every value goes through esc).
    var num = function (t) { return '<span class="ds-mono crv-spend__n">' + esc(t) + '</span>'; };
    var money = function (v) { return num('$' + (Number(v) || 0).toFixed(2)); };
    // The most the server takes for a limit is what Settings saves for none.
    var cap = function (v) { v = Number(v) || 0; return v >= 100000 ? ', no limit' : ' of ' + num('$' + (v >= 100 || v === Math.floor(v) ? v.toFixed(0) : v.toFixed(2))); };
    var parts = [];
    if (sp && sp.claude) parts.push('Claude ' + money(sp.claude.used) + cap(sp.claude.limit));
    else if (legacy && (st.brain || 'api') === 'api') parts.push('Claude ' + money(legacy.claudeUsd) + cap(st.monthlyLimitUsd));
    if (sp && sp.deepgram) parts.push('Deepgram ' + money(sp.deepgram.used) + cap(sp.deepgram.limit));
    else if (legacy) parts.push('Deepgram ' + money(legacy.deepgramUsd) + cap(st.deepgramLimitUsd || 200));
    return parts.join(' · ');
  }
  function moreMenu(trigger) {
    if (!S || !window.CrundiDS) return;
    var phone = S.form === 'phone';
    if (S.menuEl && !S.menuEl.hidden) { if (S.menuSheet) window.CrundiDS.closeSheet(); else window.CrundiDS.closeMenu(); return; }
    if (S.menuEl && S.menuSheet !== phone) { S.menuEl.remove(); S.menuEl = null; }
    if (!S.menuEl) {
      S.menuEl = el('div', phone ? 'ds ds-sheet crv-menu' : 'ds ds-menu crv-menu');
      S.menuEl.setAttribute('role', 'menu'); S.menuEl.setAttribute('aria-label', 'Cru'); S.menuEl.hidden = true; S.menuEl.tabIndex = -1;
      S.menuSheet = phone;
      S.ov.appendChild(S.menuEl);
    }
    drawMenu();
    if (phone) {
      window.CrundiDS.openSheet(S.menuEl);
      // The sheet's scrim (the shared script's, made for this sheet alone) goes over Cru with it.
      var sc = S.menuEl.previousElementSibling; if (sc && sc.classList.contains('ds-scrim')) sc.classList.add('crv-scrim');
    } else window.CrundiDS.openMenu(trigger, S.menuEl, { align: 'end' });
  }
  function renderMenuIfOpen() { if (S && S.menuEl && !S.menuEl.hidden) drawMenu(); }
  function drawMenu() {
    var m = S.menuEl, phone = S.menuSheet, rows = [];
    var line = spendLine();
    var chatNew = unread > 0 && !chatOn();
    if (line) rows.push({ note: line });
    if (S.form !== 'dock') rows.push({ act: 'chat', icon: 'message-square', title: chatNew ? 'Chat view (new)' : 'Chat view', check: !!S.chat, dot: chatNew });
    rows.push({ act: 'quiet', icon: 'volume-x', alt: 'mic-off', title: 'Cru\'s voice off', sw: !!S.voiceOff });
    rows.push({ act: 'compact', icon: 'archive', title: 'Compact the conversation' });
    if (S.opts.bubble) rows.push({ act: 'bubble', icon: 'message-circle', title: 'Float as a bubble' });
    var h = phone ? '<div class="ds-sheet__grab"></div>' : '';
    rows.forEach(function (r) {
      // An icon the page's set does not have yet (an older page): the nearest one it has.
      var ri = icon(r.icon) || (r.alt ? icon(r.alt) : '');
      if (r.note) { h += '<div role="none" class="' + (phone ? 'ds-sheet__info' : 'ds-menu__note') + ' crv-spend">' + r.note + '</div>'; return; }
      var role = r.sw !== undefined || r.check !== undefined ? 'menuitemcheckbox' : 'menuitem', on = !!(r.sw || r.check);
      var sw = r.sw !== undefined ? '<span class="ds-switch' + (on ? ' is-on' : '') + '" aria-hidden="true"><span class="ds-switch__knob"></span></span>' : '';
      var tick = r.check !== undefined ? icon('check', phone ? 'ds-sheet__tick' : 'ds-mi__tick') : '';
      var dot = r.dot ? '<i class="crv-dot" aria-hidden="true"></i>' : '';
      var attrs = '" role="' + role + '" data-act="' + r.act + '"' + (role !== 'menuitem' ? ' aria-checked="' + (on ? 'true' : 'false') + '"' : '') + '>';
      if (phone) h += '<button type="button" class="ds-sheet__row' + (sw ? ' ds-sheet__row--switch' : '') + attrs + ri + '<span class="ds-sheet__body">' + esc(r.title) + '</span>' + dot + sw + tick + '</button>';
      else h += '<button type="button" class="ds-mi' + (sw ? ' ds-mi--switch' : '') + attrs + ri + '<span class="ds-mi__body"><span class="ds-mi__title">' + esc(r.title) + '</span></span>' + dot + sw + tick + '</button>';
    });
    m.innerHTML = h;
    if (!m._crvWired) {
      m._crvWired = true;
      m.addEventListener('click', function (e) {
        var b = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
        if (!b || !S) return;
        var a = b.getAttribute('data-act');
        // A switch keeps the menu open (the shared script closes it on any other item).
        if (a === 'quiet') { e.stopPropagation(); voiceOff(!S.voiceOff); drawMenu(); return; }
        if (a === 'chat') chatView(!S.chat);
        else if (a === 'compact') { var box = S.ov.querySelector('.crv-confirm'); box.hidden = false; }
        else if (a === 'bubble') { try { S.opts.bubble(); } catch (x) { /* the page's own */ } }
        if (S.menuSheet) window.CrundiDS.closeSheet(); else window.CrundiDS.closeMenu();
      });
    }
  }

  // Cru's unread messages (reports nobody heard): a dot on the mark (the page draws it), on "…" and the menu's Chat view (new).
  var unread = 0, cruButtons = [];
  function setUnread(n) {
    unread = Math.max(0, Number(n) || 0);
    // The class alone: the page owns the mark's words ("Talk to Cru, 3 unheard", shlMarkLabel watches the class).
    cruButtons.forEach(function (b) { b.classList.toggle('cru-unread', unread > 0); });
    if (S) {
      // Docked with the conversation showing, or in the chat view: a report that arrives is seen there.
      // (Kept unread: no socket of hers took it, asleep or lost, so it is fetched.)
      if (unread && chatOn() && shownNow()) { if (S.msgs) catchUp(1); markSeen(); return; }
      var mb = S.ov.querySelector('.crv-menub'); if (mb) mb.classList.toggle('is-new', unread > 0 && !chatOn());
    }
  }
  function shownNow() { return !!(S && document.visibilityState !== 'hidden' && S.ov.getClientRects().length); }
  function markSeen() {
    if (!unread || !S) return;
    setUnread(0);
    post('/api/voice/seen').catch(function () { /* next time */ });
  }

  /**
   * Wire the mark (the page's top-bar button): a click toggles (and keeps it open); hovering opens the floating
   * form only (docked or phone: a click), and it goes again when left idle; holding Ctrl+Space anywhere is push
   * to talk. getOpts({ how }) gives open()'s options, with the host and form the page chose.
   */
  function attach(button, getOpts) {
    if (!button || button._cvAttached) return;
    button._cvAttached = true;
    cruButtons.push(button); setUnread(unread);
    var hoverTimer = null;
    var optsFor = function (how) { var o = getOpts({ how: how }) || {}; o.anchor = button; o.how = how; return o; };
    button.addEventListener('click', function (e) { e.stopPropagation(); clearTimeout(hoverTimer); if (S) { if (S.how === 'hover') S.how = 'click'; else close(); } else open(optsFor('click')); });
    // Hovering is not asking: while a chat is in voice mode it keeps the microphone.
    // Only the floating form opens on hover (docked or phone: a click).
    button.addEventListener('mouseenter', function () {
      if (phoneWidth() || S || (window.CrundiChat && window.CrundiChat.voiceActive === true)) return;
      hoverTimer = setTimeout(function () { if (S) return; var o = optsFor('hover'); if (o.form && o.form !== 'float') return; open(o); }, 350);
    });
    button.addEventListener('mouseleave', function () { clearTimeout(hoverTimer); if (S) maybeLeave(); });
    var held = false;
    window.addEventListener('keydown', function (e) {
      if (recording || held || e.repeat) return;
      var k = shortcut();
      if (!matches(e, k)) return;
      e.preventDefault(); held = true;
      if (!S) open(optsFor('ptt')); else { S.ptt = true; S.pttSent = false; if (S.phase === 'speak') bargeIn(); else if (S.micOff) wakeMic(); }
    }, true);
    window.addEventListener('keyup', function (e) {
      if (!held) return;
      var k = shortcut();
      // Let go of the key, or of any modifier the shortcut needs.
      if (e.code === k.code || (k.ctrl && e.key === 'Control') || (k.alt && e.key === 'Alt') || (k.shift && e.key === 'Shift') || (k.meta && e.key === 'Meta')) { held = false; pttRelease(); }
    }, true);
  }

  /** The chat view is on screen: chosen (floating, phone), or always (docked). */
  function chatOn() { return !!(S && !S.kid && (S.chat || S.form === 'dock') && !S.ov.classList.contains('locked')); }

  /** The page moved Cru to another form or host (D1): the same session, no reconnect; the draft goes with the field. */
  function setForm(form, host, why) {
    if (!S || S.kid || !FORMS[form]) return;
    var was = S.form;
    placeRoot(S, hostEl(host) || S.host, form, why);
    S.ov.classList.remove('is-in');
    if (form === 'dock' && !S.msgs) loadChat(false);
    if (chatOn()) { renderChat(true); if (unread) markSeen(); }
    if (was !== form && S.menuEl && !S.menuEl.hidden) { if (S.menuSheet) window.CrundiDS.closeSheet(); else window.CrundiDS.closeMenu(); }
    announce('crundi-voice-form', { form: form, why: S.why });
    layoutCells(); render();
  }

  // ─── Workings (C2): each turn's steps, folded under the owner's words ───
  /** A live step (SSE 'voice-step'): only for the request this screen is waiting on. */
  function stepEvent(e) {
    if (!S || !e || !S.req || e.requestId !== S.req.id) return;
    var st = S.req.steps || (S.req.steps = []);
    if (typeof e.what === 'string') st[e.i] = { tool: String(e.tool || ''), what: e.what, running: true };
    else if (st[e.i]) { st[e.i].running = false; st[e.i].ok = e.ok !== false; st[e.i].ms = Number(e.ms) || 0; }
    if (chatOn()) renderChat(false);
  }
  // A step's icon by its kind, the first that matches the tool's name (the Android app's CruChat.icon, word for word).
  var STEP_ICON = [[/kanban|board|card|task/, 'kanban'], [/terminal|command|shell|bash|run/, 'terminal'], [/search|find|grep/, 'search'], [/web|fetch|browse|url/, 'globe'],
    [/memory|notebook|note/, 'book'], [/schedule|remind|wake/, 'clock'], [/say|speak|message|send/, 'message-square'], [/show|screen|image|picture/, 'image'],
    [/service|server/, 'server'], [/file|read|write/, 'file-text']];
  function stepIcon(tool) {
    var t = String(tool || '').toLowerCase();
    if (!t) return 'more';
    for (var i = 0; i < STEP_ICON.length; i++) if (STEP_ICON[i][0].test(t)) return STEP_ICON[i][1];
    return 'tool';
  }
  function stepValue(s) {
    if (s.running) return '';
    if (s.ok === false) return 'failed';
    return s.ms >= 1000 ? (s.ms / 1000).toFixed(1) + 's' : 'done';
  }
  /** How long a written detail is: in items when it is a list (two or more), else in lines. */
  function detailCount(t) {
    var lines = String(t || '').split('\n').filter(function (l) { return l.trim(); });
    var items = lines.filter(function (l) { return /^\s*(?:[-*\u2022]|\d+[.)])\s+/.test(l); });
    return items.length >= 2 ? plural(items.length, 'item') : plural(Math.max(1, lines.length), 'line');
  }
  /** The folded row of a written detail, in the Workings row's style: chevron, Details, how long. */
  function detailRow(key, t, open) {
    return '<button type="button" class="crv-wk__h crv-dt" data-dt="' + esc(key) + '" aria-expanded="' + (open ? 'true' : 'false') + '">' + icon('chevron-right') + '<span>Details</span><span class="crv-wk__n">' + esc(detailCount(t)) + '</span></button>';
  }
  function plural(n, one) { return n + ' ' + one + (n === 1 ? '' : 's'); }
  /** One turn's row: finished (from its workings) or running (the live steps). Every turn starts closed. */
  function workingsHtml(key, steps, at, running) {
    if (!steps || !steps.length) return '';
    var open = !!S.openW[key], now = null;
    if (running) for (var i = steps.length - 1; i >= 0; i--) if (steps[i] && steps[i].running) { now = steps[i]; break; }
    var count = steps.filter(Boolean).length;
    var h = '<div class="crv-wk"><button type="button" class="crv-wk__h" data-wk="' + esc(key) + '" aria-expanded="' + (open ? 'true' : 'false') + '">' +
      (running ? '<span class="ds-spin" aria-hidden="true"></span>' : icon('chevron-right')) + '<span>Workings</span><span class="crv-wk__n">' + esc(plural(count, 'step')) + '</span>' +
      (running && now ? '<span class="crv-wk__now">' + esc(now.what) + '</span>' : '<span class="crv-sp"></span>') +
      (at ? '<time class="crv-wk__t">' + esc(clock(at)) + '</time>' : '') + '</button>';
    if (open) {
      h += '<div class="crv-wk__steps">';
      steps.forEach(function (s, i) {
        if (!s) return;
        var sk = key + ':' + i, so = !!S.openStep[sk], v = stepValue(s);
        h += '<button type="button" class="ds-row ds-row--sm crv-wk__s" data-step="' + esc(sk) + '" aria-expanded="' + (so ? 'true' : 'false') + '">' + icon(stepIcon(s.tool)) + '<span class="ds-row__name">' + esc(s.what || s.tool || '') + '</span>' +
          (s.running ? '<span class="ds-spin" aria-hidden="true"></span>' : '<span class="ds-row__value' + (s.ok === false ? ' is-bad' : '') + '">' + esc(v) + '</span>') + '</button>';
        if (so && s.result) h += '<div class="crv-wk__r">' + esc(s.result) + '</div>';
      });
      h += '</div>';
    }
    return h + '</div>';
  }
  function clock(at) { var d = new Date(at); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }

  // ─── the push-to-talk shortcut: bindable, kept per device (Settings › Voice assistant) ───
  var SHORTCUT_KEY = 'crundi_voice_ptt';
  var DEFAULT_SHORTCUT = { ctrl: true, alt: false, shift: false, meta: false, code: 'Space' };
  var recording = false;
  function shortcut() { try { var k = JSON.parse(localStorage.getItem(SHORTCUT_KEY) || 'null'); if (k && k.code) return k; } catch (e) { /* default */ } return DEFAULT_SHORTCUT; }
  function matches(e, k) { return e.code === k.code && !!e.ctrlKey === !!k.ctrl && !!e.altKey === !!k.alt && !!e.shiftKey === !!k.shift && !!e.metaKey === !!k.meta; }
  /** "Ctrl+Space" as keycaps: one ds-kbd for each key, a space between. */
  function keycaps(l) { return String(l || '').split('+').map(function (k) { return '<kbd class="ds-kbd">' + esc(k) + '</kbd>'; }).join(' '); }
  function label(k) {
    k = k || shortcut();
    var key = k.code.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Arrow/, '').replace(/^Numpad/, 'Num ');
    return [k.ctrl && 'Ctrl', k.alt && 'Alt', k.shift && 'Shift', k.meta && (navigator.platform.indexOf('Mac') >= 0 ? 'Cmd' : 'Win'), key].filter(Boolean).join('+');
  }
  /** Wait for the next key combination and save it as the shortcut. done(label) when set; Escape cancels. */
  function recordShortcut(done) {
    recording = true;
    var on = function (e) {
      if (['Control', 'Alt', 'Shift', 'Meta'].indexOf(e.key) >= 0) return;   // a modifier alone is not a shortcut
      e.preventDefault(); e.stopPropagation();
      window.removeEventListener('keydown', on, true);
      recording = false;
      if (e.key === 'Escape') { done && done(null); return; }
      var k = { ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey, meta: e.metaKey, code: e.code };
      try { localStorage.setItem(SHORTCUT_KEY, JSON.stringify(k)); } catch (x) { /* not kept */ }
      done && done(label(k));
    };
    window.addEventListener('keydown', on, true);
  }
  function resetShortcut() { try { localStorage.removeItem(SHORTCUT_KEY); } catch (e) { /* none */ } return label(DEFAULT_SHORTCUT); }

  /** The PC: news while the dropdown is shut opens it and says it (src/webapp.js voiceReport). */
  function report(say, show, opts, media) {
    // Opened by Cru itself (news, a wake-up): it says it, and closes again unless the owner answers.
    if (!S) { open(opts || {}); if (S) { S.reportOnly = true; S.reports.push({ speak: say, show: show, media: media }); } return; }
    tell(say, show, media);
  }

  window.CrundiVoice = { _test: { isEcho: isEcho, talksOver: talksOver, pickCue: pickCue, CUE_TEXTS: CUE_TEXTS, voicedShare: voicedShare, createGate: createGate, createPreroll: createPreroll, createVad: createVad, parseVad: parseVad, shownLevel: shownLevel, SPEECH_MS: SPEECH_MS, VAD_WARM: VAD_WARM, makeLoopback: makeLoopback, richOpus: richOpus, isDiscard: isDiscard, cancelledNotice: cancelledNotice, canCancel: canCancel, createVideoGate: createVideoGate, blocksHtml: blocksHtml, replyMediaHtml: replyMediaHtml, mediaOf: mediaOf, isCalling: isCalling, speakingIndex: speakingIndex, speaks: speaks, staleOutput: staleOutput, speechOver: speechOver, idleSince: idleSince, SILENCE_MS: SILENCE_MS, queuedOf: queuedOf, hearingOf: hearingOf, dropLive: dropLive, canTell: canTell, nextReport: nextReport, holdUtterance: holdUtterance, talking: talking, speechSign: speechSign, expandTurns: expandTurns, mergeTurns: mergeTurns, linkWait: linkWait, linkKind: linkKind, usageSides: usageSides, nextDue: nextDue, stepValue: stepValue, letters: letters, DRAFT_KEY: DRAFT_KEY, draftGet: draftGet, draftPut: draftPut, formOf: formOf, peek: function () { return S; }, micTone: micTone, whenQuiet: whenQuiet, afterSpeech: function () { afterSpeech(); }, render: function () { render(); }, detailCount: detailCount, NET_TRIES_MS: NET_TRIES_MS, HELD_MAX_MS: HELD_MAX_MS, stepIcon: stepIcon, compactField: compactField, contourCount: contourCount, ringGap: ringGap, resendLost: resendLost, voiceOff: voiceOff }, open: open, close: function () { close(); },
    /** Kid mode from the page: { on, ... } (GET /api/voice/kid, SSE 'voice-kid'); opts as for open(). */
    kidMode: kidMode, get isKid() { return !!(S && S.kid); }, kidPaused: function (on) { kidPaused(on); }, attach: attach, tone: tone, setUnread: setUnread, get unread() { return unread; }, report: report,
    /** A reference dragged from Crundi (a kanban card, a file row...): into the typing box when typing, else a chip for the next turn. */
    dropRef: function (ref) {
      if (!S || S.kid || !ref) return false;
      var inp = S.ov.querySelector('.crv-type');
      if (S.kb && inp) { inp.value = (inp.value ? inp.value.replace(/\s*$/, ' ') : '') + ref + ' '; draftSave(); try { inp.focus(); } catch (e) { /* gone */ } S.quietSince = Date.now(); return true; }
      addRef(ref); return true;
    },
    /**
     * From elsewhere in Crundi (the browser drawer's "Send to Cru"): files and
     * words for the next turn, in typing mode, for the owner to send. False
     * when Cru's screen is not open (or is the kid screen).
     */
    share: function (text, files) {
      if (!S || S.kid) return false;
      if (files && files.length) attachFiles(files);
      if (!S.kb) keyboard(true);
      var inp = S.ov.querySelector('.crv-type');
      if (inp && text) { inp.value = (inp.value ? inp.value.replace(/\s*$/, '\n') : '') + text; growType(inp); draftSave(); try { inp.focus(); } catch (e) { /* gone */ } }
      S.quietSince = Date.now();
      return true;
    },
    shortcutLabel: function () { return label(); }, recordShortcut: recordShortcut, resetShortcut: resetShortcut, get isOpen() { return !!S; },
    /** The form Cru is open in ('float', 'dock', 'phone'), or '' when it is closed. */
    openForm: function () { return S ? S.form : ''; },
    /** The page moved Cru (D1): the same session into another form or host; the draft and the conversation go with it. */
    setForm: function (form, host, why) { setForm(form, host, why); },
    /** The page's projects or usage changed: read again, drawn again only if what Cru shows changed. */
    refresh: function () { if (S) { refreshData(); renderMenuIfOpen(); } },
    /** A step of the turn Cru is answering (SSE 'voice-step', capability 'cru-workings'): its Workings row moves on. */
    step: function (e) { stepEvent(e); },
    // The own-voice tools, shared with a chat's voice mode (claude-chat.js), which talks over its replies the same way.
    kit: { createGate: createGate, createPreroll: createPreroll, voicedShare: voicedShare, makeLoopback: makeLoopback },
    // The PC's "Hey Cru" (app/voice-wake/controller.js): an asleep screen has let the microphone go, and is woken where it is.
    // Typing (or muted on the kid screen) counts as holding it: the PC's own "Hey Cru" listener stays off too, so no microphone is open at all.
    get holdsMic() { return !!S && (!S.micOff || !!S.kb || !!S.muted); }, wake: function () { if (S && (S.kb || S.muted)) return true; if (S && S.micOff) { wakeMic(); return true; } return false; } };
})();
