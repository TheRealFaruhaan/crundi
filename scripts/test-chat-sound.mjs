#!/usr/bin/env node
/**
 * test-chat-sound.mjs: a sound shown in a chat (show_audio, a recording) as app/vendor/crundi-widgets.js draws it
 * (soundItem; its look is cc-snd in src/design-system/chat-log.css), the twin of Android's ui/chats/AudioCard.kt.
 *
 *   1. In Node: the made-up shape is bar for bar the one Java draws for the same name; both pages carry the card.
 *   2. In a headless browser (skipped, loudly, without one), at 1280 and 390, with sounds made here: the layout; the
 *      real shape for a small file that is on screen, a larger one only once it is played; a file that cannot be decoded
 *      keeps the made-up shape; no timer, frame or change at rest, when paused, when hidden and when scrolled away;
 *      seeking by key and by a real drag; one sound at a time; back to the start at the end; what is said when a sound
 *      will not load; and the compact chat page's "Update required" with its robot.
 *
 * CHAT_SOUND_SHOTS=<folder> keeps a picture of each width (for a look, not a check).
 * Windows-safe: \r\n is normalised, HOME and USERPROFILE point at a temp folder.
 */
import { readFileSync, writeFileSync, existsSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'crundi-chat-sound-'));
const realHome = process.env.HOME, realProfile = process.env.USERPROFILE;
process.env.HOME = tmp;
process.env.USERPROFILE = tmp;
process.env.CRUNDI_DATA_DIR = join(tmp, 'data');
const read = (...p) => readFileSync(join(root, ...p), 'utf8').replace(/\r\n/g, '\n');
let passed = 0, failed = 0;
function ok(cond, name, detail) {
  if (cond) { passed++; console.log('  ok   ' + name); return; }
  failed++;
  console.log('  FAIL ' + name + (detail === undefined ? '' : '\n       ' + JSON.stringify(detail).slice(0, 900)));
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ─── 1. In Node ───
const wjs = read('app', 'vendor', 'crundi-widgets.js');
{
  const cut = wjs.slice(wjs.indexOf('  function standInWave('), wjs.indexOf('  var sndWaves = new Map()'));
  const stand = vm.runInNewContext('var SND_BARS = 120;' + cut + '; standInWave', { window: { BigInt } });
  const at = (n) => { const w = stand(n); return [0, 1, 7, 40, 77, 119].map((i) => Math.round(w[i] * 1e4) / 1e4); };
  // From an implementation of its own, held to Java's published values ("hello".hashCode(), new Random(42).nextInt()).
  const REF = {"harbour-voice-over.wav": [0.1841, 0.2243, 0.6133, 0.266, 0.4654, 0.1441], "Привет ✓.mp3": [0.1992, 0.3423, 0.5526, 0.5256, 0.3932, 0.15], "Audio": [0.1961, 0.2312, 0.6965, 0.3912, 0.7402, 0.193]};
  for (const [n, v] of Object.entries(REF)) ok(same(at(n), v), 'the made-up shape of ' + JSON.stringify(n) + ' is the one Android draws', at(n));
  ok(stand('Audio').length === 120 && stand('Audio').every((v) => v > 0 && v <= 1), '120 bars, each over 0 and at most 1');
  const css = read('src', 'design-system', 'chat-log.css');
  ok(/^\.cc-snd\{[^}]*max-width:440px/m.test(css) && !/wg-maud/.test(wjs) && !/setInterval/.test(wjs.slice(wjs.indexOf('// ─── A sound (show_audio'), wjs.indexOf("* A frame: a site's own embed"))), 'its look is in chat-log.css, the old bar is gone, and it has no interval');
}

// ─── 2. In a browser ───
/** A 16 bit mono WAV of [sec] seconds: a tone, quiet in its first half and loud in its second. */
function wav(sec, rate = 8000) {
  const n = Math.floor(sec * rate), b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(i * 2 * Math.PI * 330 / rate) * 32000 * (i < n / 2 ? 0.1 : 0.9)), 44 + i * 2);
  return b;
}
const FILES = { '1111111111111111.wav': wav(12), '2222222222222222.wav': wav(8), '3333333333333333.mp3': Buffer.alloc(4000, 0x41) };
const ITEMS = [
  { kind: 'audio', name: '1111111111111111.wav', filename: 'harbour-voice-over.wav', caption: 'Voice-over for the harbour film, take 2', size: 192044, duration: 12 },
  { kind: 'audio', name: '2222222222222222.wav', filename: 'interview.wav', caption: '', size: 20 * 1024 * 1024, duration: 8 },
  { kind: 'audio', name: '3333333333333333.mp3', filename: 'broken.mp3', caption: '', size: 4000, duration: 0 },
];
const shots = process.env.CHAT_SOUND_SHOTS || '';
if (shots) mkdirSync(shots, { recursive: true });
const headless = await import('../src/browser-headless.js');
if (!process.env.CRUNDI_CHROME) {
  // Looked for with the real home folder: a Chrome may be in the home's puppeteer cache.
  if (realHome) process.env.HOME = realHome;
  if (realProfile) process.env.USERPROFILE = realProfile;
  try { const found = headless.findChrome(); if (found) process.env.CRUNDI_CHROME = found; } finally { process.env.HOME = tmp; process.env.USERPROFILE = tmp; }
}
if (!headless.isSupported()) {
  console.log('chat sound: SKIP, no headless browser on this machine (set CRUNDI_CHROME). NOT verified here.');
} else {
  const { getWebappHtml } = await import('../src/webapp-html.js');
  const { iconPathsFromPage } = await import('../src/icons.js');
  const { getChatPageHtml } = await import('../src/chat-page.js');
  const DSM = await import('../src/design-system.js');
  const main = getWebappHtml('', '1.0.0').replace(/\r\n/g, '\n');
  const icons = iconPathsFromPage(main), iconsJs = DSM.iconsScript(icons);
  const tokens = (/:root\s*\{[\s\S]*?\n\s*\}/.exec(main) || [''])[0];
  const page = '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>' + tokens + '\n' + DSM.DS_CSS + '\n' + DSM.CHAT_CSS
    + '\nhtml,body{margin:0;height:100%;background:var(--bg0)}#log{height:100vh;overflow:auto;box-sizing:border-box;padding:12px}.ic{width:1em;height:1em}</style>'
    + '<script>window.ERRS=[];window.ASKS=[];addEventListener("error",function(e){ERRS.push(String(e.message))});addEventListener("unhandledrejection",function(e){ERRS.push("unhandled: "+e.reason)});</script>'
    + ['crundi-icons.js', 'crundi-ds.js', 'crundi-widgets.js'].map((f) => '<script src="/vendor/' + f + '"></script>').join('') + '</head><body class="ds"><div id="log"><div id="host"></div><div style="height:3000px"></div></div></body></html>';
  const chatPage = getChatPageHtml({ version: '1.0.0', rootCss: tokens, dsCss: DSM.DS_CSS, chatCss: DSM.CHAT_CSS, icons, tag: () => 't' });
  const server = createServer((req, res) => {
    const u = new URL(req.url, 'http://x'), p = u.pathname;
    const send = (type, body, code = 200, more = {}) => { res.writeHead(code, { 'Content-Type': type, ...more }); res.end(body); };
    if (p === '/') return send('text/html; charset=utf-8', page);
    if (p === '/seed') return send('text/html; charset=utf-8', '<!DOCTYPE html><script>localStorage.setItem("crundi_token","tok");localStorage.setItem("crundi_refresh","ref");sessionStorage.setItem("crundi_gate_reload","9.0.0");location.replace("/chat/5eed000000000001");</script>');
    if (p.startsWith('/chat/')) return send('text/html; charset=utf-8', chatPage);
    if (p === '/vendor/crundi-icons.js') return send('text/javascript; charset=utf-8', iconsJs);
    const v = /^\/vendor\/([a-z0-9._-]+)$/i.exec(p);
    if (v) { const f = join(root, 'app', 'vendor', v[1]); return existsSync(f) ? send('text/javascript; charset=utf-8', readFileSync(f)) : send('text/plain', '', 404); }
    const f = p === '/api/chat-media' ? FILES[u.searchParams.get('name')] : null;
    if (f) {
      const r = /^bytes=(\d+)-(\d*)$/.exec(String(req.headers.range || '')), type = /wav$/.test(u.searchParams.get('name')) ? 'audio/wav' : 'audio/mpeg';
      if (!r) return send(type, f, 200, { 'Accept-Ranges': 'bytes', 'Content-Length': f.length });
      const a = Number(r[1]), b = Math.min(f.length - 1, r[2] ? Number(r[2]) : f.length - 1);
      return send(type, f.subarray(a, b + 1), 206, { 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${a}-${b}/${f.length}`, 'Content-Length': b - a + 1 });
    }
    // Everything else: a server that will not talk to a page this old.
    return send('application/json', JSON.stringify({ ok: false, error: 'client_too_old', minimum: '9.0.0', client: { kind: 'web', version: '1.0.0' } }), 426);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const H = (m) => headless.handle(m);
  let leaving = false;
  const leave = async (code) => { if (leaving) return; leaving = true; const t = setTimeout(() => process.exit(code), 5000); await headless.shutdown().catch(() => {}); clearTimeout(t); try { rmSync(tmp, { recursive: true, force: true }); } catch { /* the next clean-up */ } process.exit(code); };
  for (const [sig, code] of [['SIGTERM', 143], ['SIGINT', 130], ['SIGHUP', 129]]) process.on(sig, () => leave(code));
  process.stdout.on('error', (e) => { if (e.code === 'EPIPE') leave(1); });
  const PRE = `
    const idle = (ms) => new Promise((r) => setTimeout(r, ms || 250));
    const wait = async (f, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { let v; try { v = await f(); } catch (e) { v = null; } if (v) return v; await idle(25); } return null; };
    const cards = [...document.querySelectorAll('.cc-snd')], C = (i) => ({ card: cards[i], play: cards[i].querySelector('.cc-snd__play'), wave: cards[i].querySelector('.cc-snd__wave'), cv: cards[i].querySelector('canvas'), a: cards[i].querySelector('audio'), at: cards[i].querySelector('.cc-snd__at').textContent, label: cards[i].querySelector('.cc-snd__play').title });
    const box = (n) => { const r = n.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map((v) => Math.round(v)); };
    const key = (n, k) => n.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    // What the drawn bars are: the height of each, and whether it is a played one (--t2; the rest are --line-2, thin over the card).
    const bars = (cv) => { const g = cv.getContext('2d'), w = cv.width, h = cv.height, n = Math.max(8, Math.floor(cv.clientWidth / 3.5)), d = g.getImageData(0, 0, w, h).data, out = [];
      for (let i = 0; i < n; i++) { const x = Math.floor((i + 0.5) * w / n); let c = 0, lit = 0; for (let y = 0; y < h; y++) { const o = (y * w + x) * 4; if (d[o + 3] > 15) { c++; if (d[o + 3] > 100) lit++; } } out.push([c / h, lit > c / 2]); } return out; };
    const mean = (l) => l.reduce((a, b) => a + b, 0) / l.length;
    const quiet = async () => { const st = window.setTimeout, si = window.setInterval, rf = window.requestAnimationFrame; let timers = 0, frames = 0, n = 0; const what = [];
      window.setTimeout = function () { timers++; return st.apply(window, arguments); }; window.setInterval = function () { timers++; return si.apply(window, arguments); }; window.requestAnimationFrame = function (f) { frames++; return rf.call(window, f); };
      const mo = new MutationObserver((l) => { n += l.length; what.push(l[0].target.className); }); mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
      await new Promise((r) => st(r, 700)); mo.disconnect(); window.setTimeout = st; window.setInterval = si; window.requestAnimationFrame = rf;
      return { timers, frames, changes: n, what: what.slice(0, 4), anims: document.getAnimations().length }; };
  `;
  const STILL = { timers: 0, frames: 0, changes: 0, anims: 0 };
  const still = (r) => !!r && Object.keys(STILL).every((k) => r[k] === STILL[k]);
  const keys = [];
  try {
    for (const [w, h, mobile] of [[1280, 900, false], [390, 844, true]]) {
      const k = 'snd' + w, at = w + ': ';
      const o = await H({ type: 'browserOpen', key: k, url: base + '/', width: w, height: h, mobile, dpr: mobile ? 2 : 1 });
      keys.push(k);
      if (!o.ok) { ok(false, at + 'the page opens', o.error); continue; }
      const run = async (code) => {
        const r = await H({ type: 'browserEval', key: k, code: '(async () => { try { return JSON.stringify(await (async () => {' + PRE + code + '})()) || "null"; } catch (e) { return JSON.stringify({ thrown: String(e && e.stack || e) }); } })()' }).catch((e) => ({ ok: false, error: e.message }));
        if (!r.ok) return { thrown: r.error };
        try { return JSON.parse(r.result) || {}; } catch { return { thrown: 'unreadable: ' + r.result }; }
      };
      const mouse = (action, x, y) => H({ type: 'browserMouse', key: k, action, x, y });
      const shot = async (n) => { if (!shots) return; const s = await H({ type: 'browserScreenshot', key: k }); if (s.ok) writeFileSync(join(shots, 'sound-' + w + (n ? '-' + n : '') + '.png'), Buffer.from(s.data, 'base64')); };

      let r = await run(`await wait(() => window.CrundiWidgets && document.readyState === 'complete');
        window.GOT = []; window.SAVED = []; window.AGAIN = 0;
        // The first file is held back, to see what is drawn until it is there.
        let let_ = null; window.OPEN = () => let_ && let_(); const gate = new Promise((x) => { let_ = x; });
        CrundiWidgets.configure({ apiFetch: (u, i) => { GOT.push(decodeURIComponent(u).replace(/.*name=/, '')); return gate.then(() => fetch(u, i)); }, mediaUrl: (u) => u + '&token=tok', refreshAuth: async () => { AGAIN++; }, download: (o) => { SAVED.push(o.name); }, toast: () => {} });
        const n = CrundiWidgets.toolMedia('s', { status: 'done', name: 'mcp__crundi__show_audio', result: ${JSON.stringify(JSON.stringify({ ok: true, items: ITEMS }))} });
        document.getElementById('host').appendChild(n);
        await wait(() => [...document.querySelectorAll('.cc-snd canvas')].every((c) => c.width > 300 || c.width * 1 > 200)); await idle(300);
        window.FIRST = [...document.querySelectorAll('.cc-snd canvas')].map((c) => JSON.stringify(bars(c)));
        return { n: document.querySelectorAll('.cc-snd').length, got: GOT };`);
      ok(r.n === 3 && same(r.got, ['1111111111111111.wav']), at + 'three cards; only the small one on screen is fetched, one at a time, the large one not at all', r);

      r = await run(`const c = C(0), i = (s) => cards[0].querySelector(s); return { card: box(c.card), play: box(c.play), wave: box(c.wave), title: box(i('.cc-snd__t')), down: box(i('[title=Download]')), t: i('.cc-snd__t').textContent, t1: cards[1].querySelector('.cc-snd__t').textContent, at: c.at, len: i('.cc-snd__len').textContent, len2: cards[2].querySelector('.cc-snd__len').textContent,
        mute: getComputedStyle(i('[title=Mute]')).display, side: document.getElementById('log').scrollWidth > innerWidth, role: c.wave.getAttribute('role'), v: ['valuemin', 'valuemax', 'valuenow', 'valuetext'].map((x) => c.wave.getAttribute('aria-' + x)), bg: getComputedStyle(c.play).backgroundColor, r: getComputedStyle(c.card).borderRadius };`);
      const wide = Math.min(440, w - 24);
      ok(r.card && r.card[2] === wide && r.card[3] >= 90 && r.card[3] <= 98 && r.r === '12px' && !r.side, at + 'a card of at most 440, about 94 high, radius 12, nothing sideways', r);
      ok(r.play && r.play[2] === 44 && r.play[3] === 44 && r.wave[3] === 34 && r.play[0] < r.wave[0] && r.wave[0] === r.title[0] && r.title[1] < r.wave[1] && r.down[0] > r.wave[0] + r.wave[2], at + 'the round button of 44, then the name over the waveform of 34, then Download', r);
      ok(r.t === ITEMS[0].caption && r.t1 === 'interview.wav' && r.at === '0:00' && r.len === '0:12' && r.len2 === '--:--' && r.mute === 'none', at + 'the caption, or the file\'s name; its times, "--:--" when the length is not known; Mute only while it plays', r);
      ok(r.role === 'slider' && same(r.v, ['0', '12', '0', '0:00 of 0:12']), at + 'the waveform is a slider that says its place', r);

      r = await run(`const before = FIRST.slice(); OPEN(); await wait(() => JSON.stringify(bars(C(0).cv)) !== before[0]); await wait(() => GOT.length === 2); await idle(500);
        const b = bars(C(0).cv).map((x) => x[0]), q = b.length >> 2; return { quiet: mean(b.slice(2, 2 * q - 2)), loud: mean(b.slice(2 * q + 2, -2)), kept: before[1] === JSON.stringify(bars(C(1).cv)), broken: before[2] === JSON.stringify(bars(C(2).cv)), got: GOT };`);
      ok(r.quiet < 0.3 && r.loud > 0.9, at + 'the small file\'s real shape comes when it is decoded: quiet first, then loud', r);
      ok(r.broken === true && same(r.got, ['1111111111111111.wav', '3333333333333333.mp3']), at + 'a file that cannot be decoded keeps the made-up shape', r);
      ok(r.kept === true, at + 'the large one keeps its made-up shape until it is played', r);
      ok(still(r = await run('await idle(400); return quiet();')), at + 'at rest nothing runs: no timer, frame, change or animation', r);
      await shot('');

      // The keys.
      r = await run(`const c = C(0), o = []; c.wave.focus(); for (const k of ['ArrowRight', 'ArrowUp', 'ArrowLeft', 'PageUp', 'Home', 'ArrowLeft', 'End']) { key(c.wave, k); o.push(c.wave.getAttribute('aria-valuenow')); } key(c.wave, 'ArrowLeft'); await idle(200); return { o, at: C(0).at, paused: c.a.paused, label: C(0).label, lit: bars(c.cv).filter((x) => x[1]).length / bars(c.cv).length, q: await quiet() };`);
      ok(same(r.o, ['5', '10', '5', '10', '0', '0', '11']) && r.at === '0:06' && r.paused && r.label === 'Play' && still(r.q), at + 'the arrows move it five seconds, Page Up and Down, Home and End too, and do not start it', r);
      ok(r.lit > 0.5 && r.lit < 0.62, at + 'the bars up to there are the played ones', r);

      // A real drag: where it is let go is where it plays from.
      const wv = (await run('return { b: box(C(0).wave) };')).b || [0, 0, 0, 0], X = (f) => wv[0] + wv[2] * f, Y = wv[1] + 17;
      await mouse('down', X(0.1), Y); await mouse('move', X(0.2), Y); await mouse('move', X(0.25), Y);
      r = await run('await idle(150); const c = C(0); return { at: c.at, paused: c.a.paused, cur: c.a.currentTime, lit: bars(c.cv).filter((x) => x[1]).length / bars(c.cv).length };');
      ok(r.at === '0:03' && r.paused && r.lit > 0.2 && r.lit < 0.3, at + 'while it is dragged the time and the bars follow, and it has not moved yet', r);
      await mouse('up', X(0.25), Y);
      r = await run(`const c = C(0); await wait(() => !c.a.paused && c.a.currentTime > 3.2); const q = await quiet(); return { cur: c.a.currentTime, paused: c.a.paused, label: C(0).label, frames: q.frames, timers: q.timers, mute: getComputedStyle(cards[0].querySelector('[title=Mute]')).display, h: box(c.card)[3] };`);
      ok(!r.paused && r.cur > 3 && r.cur < 6 && r.label === 'Pause' && r.frames > 5 && r.timers === 0 && r.mute !== 'none', at + 'let go, it plays from there: frames while it plays, the button says Pause', r);
      await shot('playing');

      r = await run(`const c = C(0), log = document.getElementById('log'); log.scrollTop = 2000; await idle(200); const off = await quiet(), on = !c.a.paused; log.scrollTop = 0; await idle(200); const back = (await quiet()).frames;
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); await idle(100); const hid = await quiet(); delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); await idle(100); const shown = (await quiet()).frames; return { off, on, back, hid, shown };`);
      ok(still(r.off) && r.on && r.back > 5, at + 'scrolled away it plays on and draws nothing; back on screen it draws again', r);
      ok(still(r.hid) && r.shown > 5, at + 'and nothing on a page that is not shown', r);

      // One at a time, the larger one's shape once it is played, mute, and the end.
      let b2 = (await run('return { b: box(C(1).play) };')).b || [0, 0, 0, 0];
      await mouse('click', b2[0] + 22, b2[1] + 22);
      r = await run(`await wait(() => !C(1).a.paused && C(1).a.currentTime > 0 && FIRST[1] !== JSON.stringify(bars(C(1).cv).map((x) => [x[0], false]))); await wait(() => GOT.length === 3); await idle(400); const b = bars(C(1).cv).map((x) => x[0]), q = b.length >> 1; const m = cards[1].querySelector('[title=Mute]'); m.click(); await idle(60); const o = { first: C(0).a.paused, label: C(0).label, second: !C(1).a.paused, got: GOT[2], quiet: mean(b.slice(2, q - 2)), loud: mean(b.slice(q + 2, -2)), muted: C(1).a.muted, said: m.title }; m.click(); return o;`);
      ok(r.first && r.label === 'Play' && r.second, at + 'one sound at a time: the second stops the first', r);
      ok(r.got === '2222222222222222.wav' && r.quiet < 0.3 && r.loud > 0.9, at + 'the large file\'s shape is worked out once it is played', r);
      ok(r.muted && r.said === 'Unmute', at + 'Mute, under Download', r);
      r = await run(`const c = C(1); key(c.wave, 'End'); await wait(() => c.a.paused && c.a.currentTime === 0); await idle(150); return { cur: c.a.currentTime, at: C(1).at, label: C(1).label, q: await quiet() };`);
      ok(r.cur === 0 && r.at === '0:00' && r.label === 'Play' && still(r.q), at + 'at the end it is back at the start, ready to play, and nothing runs', r);

      // A sound that will not load: asked for once more with a fresh sign-in, then said.
      b2 = (await run('return { b: box(C(2).play) };')).b || [0, 0, 0, 0];
      await mouse('click', b2[0] + 22, b2[1] + 22);
      r = await run(`const s = (x) => cards[2].querySelector(x); await wait(() => getComputedStyle(s('.cc-snd__again')).display !== 'none'); await idle(200); const o = { say: s('.cc-snd__again').textContent, off: s('.cc-snd__play').disabled, again: AGAIN, shape: FIRST[2] === JSON.stringify(bars(C(2).cv)), len: getComputedStyle(s('.cc-snd__len')).display, q: await quiet() };
        cards[2].querySelector('[title=Download]').click(); o.saved = SAVED; o.errs = ERRS; return o;`);
      ok(r.say === 'Could not load · retry' && r.off && r.again === 1 && r.shape && r.len === 'none' && still(r.q), at + 'one that will not load says so and can be tried again, with its made-up shape', r);
      ok(same(r.saved, ['broken.mp3']) && same(r.errs, []), at + 'Download saves the file under its name; no error from a script', r);
      await shot('failed');

      // The compact chat page, for a page that is too old.
      const g = 'gate' + w, o2 = await H({ type: 'browserOpen', key: g, url: base + '/seed', width: w, height: h, mobile, dpr: mobile ? 2 : 1 });
      keys.push(g);
      const x = o2.ok ? await H({ type: 'browserEval', key: g, code: `(async () => { const t0 = Date.now(); while (!document.querySelector('#cp-note.on') && Date.now() - t0 < 6000) await new Promise((r) => setTimeout(r, 50)); const n = document.getElementById('cp-note'), m = n.querySelector('.cb-mini'), wd = n.querySelector('.cb-word'); return JSON.stringify({ text: n.innerText, wide: Math.round(n.querySelector('button').getBoundingClientRect().width), left: getComputedStyle(n.querySelector('b')).textAlign, m: m && [Math.round(m.getBoundingClientRect().width), Math.round(m.getBoundingClientRect().height)], wd: wd && Math.round(wd.getBoundingClientRect().height), over: m && m.getBoundingClientRect().bottom < n.querySelector('b').getBoundingClientRect().top, anims: document.getAnimations().length, b: (n.querySelector('.ds-btn') || {}).textContent }); })()` }) : { ok: false, error: o2.error };
      let y = {}; try { y = JSON.parse(x.result); } catch { y = { thrown: x.error || x.result }; }
      ok(/Update required/.test(y.text || '') && /This page is version 1\.0\.0\. This server needs version 9\.0\.0 or newer\./.test(y.text || '') && y.b === 'Reload', at + 'the compact chat page: Update required, in the main page\'s words, with Reload', y);
      ok(y.wide === Math.min(360, w - 48) && y.left === 'left', at + 'in a column of 360, its words at the left and its button as wide', y);
      ok(same(y.m, [72, 72]) && y.wd === 24 && y.over && y.anims === 0, at + 'with the robot and the name over it, still', y);
      if (shots) { const s = await H({ type: 'browserScreenshot', key: g }); if (s.ok) writeFileSync(join(shots, 'update-required-' + w + '.png'), Buffer.from(s.data, 'base64')); }
      while (keys.length) await H({ type: 'browserClose', key: keys.pop() }).catch(() => {});
    }
  } finally {
    await headless.shutdown().catch(() => {});
    server.close();
  }
}

if (realHome) process.env.HOME = realHome;
rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
console.log(`\nchat sound: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
