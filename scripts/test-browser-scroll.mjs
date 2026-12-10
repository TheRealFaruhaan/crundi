#!/usr/bin/env node
/**
 * test-browser-scroll.mjs — browser_scroll scrolls the way a person does.
 *
 * Before: a scroll was one `scrollBy` in the page. No wheel or touch event,
 * one scroll event of the whole distance. A header that collapses when
 * someone scrolls (Dhivo's search header) stayed expanded over the content,
 * and the next click landed on it.
 *
 * Now (src/browser-scroll.js): trusted wheel ticks at a point over what is
 * to scroll, finger swipes while the tab emulates a touch device, and for a
 * host that has neither a stepped scroll by script; then it waits for the
 * page to settle and says how far it moved and whether it is at the end.
 *
 * The page below is the proof: a fixed header that covers the content while
 * expanded and collapses on a real wheel, a finger, or a gradual scroll, and
 * ignores a jump. It runs in the server's own headless browser (real Chrome,
 * the one test-widgets.mjs uses). Without a browser on the machine the real
 * part is skipped, loudly, rather than passed.
 *
 * Run: node scripts/test-browser-scroll.mjs
 */
import { readFileSync, existsSync } from 'node:fs';
import { planWheel, planSwipes, scrollWith, probeScript, aimScript, startScript, settleScript, stepsScript, vetScripts, WHEEL_CAPABILITY } from '../src/browser-scroll.js';

let failed = 0;
// How long is "it hung". Every wall-clock bound below is this one: a quiet
// machine does these in a second or two, a loaded shared one or a slow CI
// runner has taken ten, and a real hang is a step waiting out its 30 s. What
// each check proves beyond "no hang" (how many ticks or swipes, how far) is
// counted, not timed. Each of these checks prints its time in its line, so a
// slowdown that stays under the bound is still there to be seen in the log.
const NOT_A_HANG_MS = 28000;
const ok = (c, name, detail = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${name}${c || detail === '' ? '' : '\n      ' + String(detail).slice(0, 600)}`); if (!c) failed++; };
const sum = (a, k) => a.reduce((s, t) => s + t[k], 0);

// ─── The planner ───
{
  const p = planWheel(0, 600);
  ok(p.ticks.length === 6 && p.ticks.every((t) => t.dy === 100 && t.dx === 0 && t.wait > 0), 'wheel: 600 px is six notches of 100, a moment apart', JSON.stringify(p.ticks));
  const small = planWheel(0, 50);
  ok(small.ticks.length === 3 && sum(small.ticks, 'dy') === 50, 'wheel: a short scroll is still several ticks, adding up exactly', JSON.stringify(small.ticks));
  ok(planWheel(0, 5).ticks.length === 1 && planWheel(0, 5).ticks[0].dy === 5, 'wheel: a nudge is one tick');
  const far = planWheel(0, 5000);
  ok(far.ticks.length === 20 && sum(far.ticks, 'dy') === 5000 && far.ticks.every((t) => t.dy === 250) && far.ms <= 1000, 'wheel: a long way takes bigger ticks, not more than twenty, within about a second', `${far.ticks.length} ticks, ${far.ms} ms`);
  const up = planWheel(0, -250);
  ok(up.ticks.length === 3 && sum(up.ticks, 'dy') === -250 && up.ticks.every((t) => t.dy < 0), 'wheel: up is negative ticks', JSON.stringify(up.ticks));
  const both = planWheel(300, -120);
  ok(sum(both.ticks, 'dx') === 300 && sum(both.ticks, 'dy') === -120, 'wheel: sideways and down together add up on both axes');
  ok(planWheel(0, 0).ticks.length === 0 && planWheel('x', null).ticks.length === 0, 'wheel: nothing asked is no ticks');
  ok(planWheel(0, '300').ticks.length === 3, 'wheel: a number given as a string is fine');

  const sw = planSwipes('y', 600, { x: 195, y: 760 }, 640);
  const types = sw.steps.map((s) => s.type);
  ok(types[0] === 'touchStart' && types.at(-1) === 'touchEnd' && types.filter((t) => t === 'touchMove').length >= 4, 'swipe: a press, several moves, a release');
  const lastMove = sw.steps.filter((s) => s.type === 'touchMove').at(-1);
  ok(sw.steps[0].points[0].y === 760 && lastMove.points[0].y === 760 - 615 && lastMove.points[0].x === 195 && sw.covered === 600, 'swipe: scrolling down drags the finger up by the distance, and the touch slop more', JSON.stringify(lastMove));
  ok(lastMove.wait >= 100 && sw.steps.at(-1).points.length === 0, 'swipe: the finger rests before it lifts (no fling), and the release carries no points');
  const long = planSwipes('y', 2000, { x: 195, y: 760 }, 640);
  ok(long.steps.filter((s) => s.type === 'touchStart').length === 3 && long.covered === 3 * 625, 'swipe: a longer way is several swipes', String(long.covered));
  const capped = planSwipes('y', 9000, { x: 195, y: 760 }, 640);
  ok(capped.steps.filter((s) => s.type === 'touchStart').length === 3 && capped.covered === 3 * 625 && capped.ms < 1200, 'swipe: never more than three in one scroll; the rest is left for the caller', `${capped.covered} px, ${capped.ms} ms`);
  const upSw = planSwipes('y', -300, { x: 100, y: 100 }, 640);
  ok(upSw.covered === -300 && upSw.steps.filter((s) => s.type === 'touchMove').at(-1).points[0].y === 415, 'swipe: scrolling up drags the finger down');
  const side = planSwipes('x', 200, { x: 300, y: 50 }, 250);
  ok(side.steps.filter((s) => s.type === 'touchMove').at(-1).points[0].x === 85 && side.steps[0].points[0].y === 50, 'swipe: sideways moves along x only');
  ok(planSwipes('y', 300, null, 600).steps.length === 0 && planSwipes('y', 300, { x: 1, y: 1 }, 4).steps.length === 0, 'swipe: no room for a finger is no swipe');
  { const v = vetScripts(); let good = true; try { new Function('return ' + v.stack + '([[1,2]])'); new Function('return (' + v.mark + ')'); } catch { good = false; } ok(good, 'the two vet scripts parse'); }
  for (const [n, src] of [['probe', probeScript('#a "b"', 0, 100)], ['aim', aimScript(0, 600, 100, 3)], ['start', startScript(0, 100)], ['settle', settleScript(true)], ['steps', stepsScript([{ dx: 0, dy: 10, wait: 16 }], 5, 5)]]) {
    let good = true; try { new Function('return ' + src); } catch { good = false; }
    ok(good, `the ${n} script parses`);
  }
}

// ─── A host that cannot be asked anything about the page: what was done before ───
{
  const sent = [];
  const send = async (type, payload) => { sent.push({ type, ...payload }); return type === 'browserScroll' ? { ok: true } : { ok: false, error: 'Script error' }; };
  const r = await scrollWith({ send, can: { wheel: true, touch: true } }, 'k', { y: 400, selector: '#x' });
  ok(r.ok === true && r.input === 'jump' && sent.at(-1).type === 'browserScroll' && sent.at(-1).y === 400 && sent.at(-1).x === 0 && sent.at(-1).selector === '#x',
    'a page that cannot be asked: the host\'s own one-jump scroll, as before, never an error', JSON.stringify({ r, sent: sent.map((s) => s.type) }));
  const dead = await scrollWith({ send: async () => ({ ok: false, error: 'Browser not found' }) }, 'k', { y: 10 });
  ok(dead.ok === false && dead.error === 'Browser not found', 'a tab that is gone still says so', JSON.stringify(dead));
}

// ─── The page navigates under a swipe whose step then runs into its time limit ───
{
  const host = (can) => {
    const sent = [];
    let evals = 0;
    const send = async (type, payload) => {
      sent.push(type);
      if (type === 'browserEval') {
        evals++;
        // The first look finds a page a finger can scroll; every later one finds it gone.
        return { ok: true, result: JSON.stringify(evals === 1 ? { ok: true, pos: { x: 0, y: 0 }, max: { x: 0, y: 5000 }, touch: !!can.touch, start: { x: 195, y: 700, travel: 600 }, point: null, target: 'page', snap: false, vw: 390, vh: 844 } : { gone: true }) };
      }
      if (type === 'browserTouch') return { ok: false, error: 'A step of the touch gesture took longer than 2500 ms.' };
      return { ok: false, error: 'not on this host' };
    };
    return { send, sent, payload: null };
  };
  const phone = host({ touch: true });
  const r = await scrollWith({ send: phone.send, can: { wheel: true, touch: true } }, 'k', { y: 600 });
  ok(r.ok === true && r.navigated === true && r.input === 'touch' && phone.sent.includes('browserTouch') && /navigated during the scroll/.test(r.note || ''),
    'a swipe that was sent before the page navigated is still the input the answer names (not "none"), though its step ran out of time', JSON.stringify({ r, sent: phone.sent }));
  const plain = host({ touch: false });
  const n = await scrollWith({ send: plain.send, can: {} }, 'k', { y: 600 });
  ok(n.navigated === true && n.input !== 'touch' && n.input !== 'wheel' && !plain.sent.includes('browserTouch') && !plain.sent.includes('browserWheel'), 'when no swipe or tick was sent before it navigated, the answer names neither', JSON.stringify({ n, sent: plain.sent }));
}

// ─── Through browser.js, with the hosts it may meet ───
// Fake desktop apps (as scripts/test-browser-hosts.mjs makes them) that keep
// one scroll position and answer the page scripts the way a page would.
{
  const b = await import('../src/browser.js');
  function fakeApp(label, capabilities, { evalWorks = true } = {}) {
    const got = [];
    const app = { got, id: null, y: 0, max: 3000 };
    const pos = () => JSON.stringify({ pos: { x: 0, y: app.y }, max: { x: 0, y: app.max } });
    const move = (dy) => { app.y = Math.max(0, Math.min(app.max, app.y + dy)); };
    app.send = (m) => {
      got.push(m);
      if (!m.requestId) return;
      const reply = { type: 'browserResult', requestId: m.requestId, ok: true };
      if (m.type === 'browserEval') {
        if (!evalWorks) { reply.ok = false; reply.error = 'Script error'; }
        else if (m.code.includes("('probe',")) reply.result = JSON.stringify({ ok: true, touch: false, target: 'page', pos: { x: 0, y: app.y }, max: { x: 0, y: app.max }, point: { x: 640, y: 360 }, start: null, vw: 1280, vh: 720 });
        else if (m.code.includes('pageScrollSettle')) reply.result = pos();
        else if (m.code.includes('pageScrollSteps')) { for (const st of JSON.parse(/\)\((\[.*?\]),\d+,\d+,(?:true|false)\)$/s.exec(m.code)[1])) move(st.dy); reply.result = 'ok'; }
      }
      if (m.type === 'browserWheel') { for (const t of m.ticks) move(t.dy); }
      if (m.type === 'browserScroll') move(m.y);
      setImmediate(() => b.handleHostMessage(reply, app.id));
    };
    app.detach = b.setRemoteHost({ send: app.send, capabilities, deviceId: 'dev-' + label, name: label });
    app.id = app.detach.hostId;
    app.asked = (type) => got.filter((m) => m.type === type);
    return app;
  }
  const OLD = ['notify', 'browser-touch', 'browser-drawer', 'browser-mouse'];

  // An app from before browser-wheel (and the PC client, which announces the same four).
  const old = fakeApp('old', OLD);
  const o = await b.openBrowser({ alias: 'p', name: 'old', url: 'https://a.test', on: 'desktop' });
  const r1 = await b.scrollBrowser(o.key, { y: 600 });
  ok(o.ok && r1.ok === true && r1.moved.y === 600 && r1.position.y === 600 && r1.atBottom === false, 'browser_scroll on an app from before browser-wheel: it scrolls, and answers how far', JSON.stringify(r1));
  ok(old.asked('browserWheel').length === 0 && old.asked('browserScroll').length === 0 && old.asked('browserTouch').length === 0 && old.asked('browserEval').some((m) => m.code.includes('pageScrollSteps')),
    'that app is asked nothing it does not know: the stepped scroll goes through browser_eval', old.got.map((m) => m.type).join(','));
  ok(!('input' in r1), 'the answer does not say which way it was delivered');
  old.detach();

  // A current app.
  const cur = fakeApp('new', [...OLD, 'browser-wheel']);
  const n = await b.openBrowser({ alias: 'p', name: 'new', url: 'https://a.test', on: 'desktop' });
  const r2 = await b.scrollBrowser(n.key, { y: 600 });
  const w = cur.asked('browserWheel');
  ok(n.ok && r2.ok && w.length === 1 && w[0].key === n.key && w[0].x === 640 && w[0].y === 360 && w[0].ticks.length === 6 && typeof w[0].aim === 'string' && cur.asked('browserScroll').length === 0,
    'browser_scroll on an app that announces browser-wheel: one browserWheel with the ticks, at the point', JSON.stringify(w.map((m) => ({ x: m.x, y: m.y, n: m.ticks.length }))));
  ok(JSON.stringify(r2) === JSON.stringify(r1), 'the answer is the same on both', JSON.stringify(r2));
  const end = await b.scrollBrowser(n.key, { y: 99999 });
  ok(end.atBottom === true && end.moved.y === 2400 && /bottom/.test(end.note || '') && cur.asked('browserWheel').at(-1).ticks.reduce((s, t) => s + t.dy, 0) === 2400, 'no more wheel is sent than there is room to scroll', JSON.stringify(end));
  cur.detach();

  // A page that stops a pixel short of its end is at its end.
  const short = fakeApp('short', [...OLD, 'browser-wheel']);
  short.max = 3940;
  const realMove = short.send;
  short.send = (m) => { realMove(m); if (short.y > 3939) short.y = 3939; };
  short.detach();
  short.detach = b.setRemoteHost({ send: short.send, capabilities: [...OLD, 'browser-wheel'], deviceId: 'dev-short', name: 'short' });
  short.id = short.detach.hostId;
  const sh = await b.openBrowser({ alias: 'p', name: 'short', url: 'https://a.test', on: 'desktop' });
  const r4 = await b.scrollBrowser(sh.key, { y: 5000 });
  ok(sh.ok && r4.ok && r4.position.y === 3939 && r4.atBottom === true && /bottom/.test(r4.note || ''), 'a page that ends one pixel short of its maximum is at its bottom, and the answer says so', JSON.stringify(r4));
  short.detach();

  // An app whose page cannot be asked anything: the scroll it always had.
  const mute = fakeApp('mute', OLD, { evalWorks: false });
  const m = await b.openBrowser({ alias: 'p', name: 'mute', url: 'https://a.test', on: 'desktop' });
  const r3 = await b.scrollBrowser(m.key, { y: 300, selector: '#x' });
  const js = mute.asked('browserScroll');
  ok(m.ok && r3.ok === true && js.length === 1 && js[0].y === 300 && js[0].selector === '#x' && Object.keys(r3).join() === 'ok', 'a page that cannot be asked: the old browserScroll and the old answer { ok: true }', JSON.stringify(r3));
  mute.detach();
  const gone = await b.scrollBrowser('p:nothing', { y: 10 });
  ok(gone.ok === false && /No browser found/.test(gone.error || '') || /browser/i.test(gone.error || ''), 'a key that is not open is an error, as before', JSON.stringify(gone));
}

// ─── The sticky-header page, in real Chrome ───
const ROWS = 40;
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
  html,body{margin:0;font:16px sans-serif}
  #head{position:fixed;top:0;left:0;right:0;height:260px;background:#223;color:#fff;z-index:10}
  #head.small{height:56px}
  #content{padding-top:270px}
  #list{height:200px;overflow:auto;border:1px solid #888}
  #list div{height:40px}
  #wide{height:60px;overflow-x:auto;white-space:nowrap}
  #wide span{display:inline-block;width:200px;height:40px}
  #hidden{height:80px;overflow:hidden}
  #hidden div{height:400px}
  .row{display:block;width:100%;height:120px;border:0;border-bottom:1px solid #ccc;background:#fff}
</style></head><body>
<div id="head">Search header: expanded, it covers the content</div>
<div id="content">
  <div id="list">${Array.from({ length: 30 }, (_, i) => `<div>item ${i}</div>`).join('')}</div>
  <div id="wide">${Array.from({ length: 12 }, (_, i) => `<span>col ${i}</span>`).join('')}</div>
  <div id="hidden"><div>clipped</div></div>
  ${Array.from({ length: ROWS }, (_, i) => `<button class="row" id="row-${i}">row ${i}</button>`).join('')}
</div>
<script>
  // Like Dhivo's: the header collapses when SOMEONE scrolls down (a real
  // wheel, a finger, a gradual scroll) and opens again at the top. One jump
  // of the scroll position is not someone scrolling, and is ignored.
  var log = window.__log = { wheel: [], scroll: [], touch: [], clicks: [] };
  var head = document.getElementById('head'), lastY = 0, lastTouch = null;
  function small(on) { head.classList.toggle('small', on); }
  addEventListener('wheel', function (e) {
    log.wheel.push({ trusted: e.isTrusted, dy: e.deltaY, dx: e.deltaX, on: (e.target.closest('[id]') || {}).id || '' });
    if (e.isTrusted && e.deltaY > 0) small(true);
  }, { passive: true });
  addEventListener('touchstart', function (e) { lastTouch = e.touches[0].clientY; log.touch.push({ type: 'start', trusted: e.isTrusted }); }, { passive: true });
  addEventListener('touchmove', function (e) {
    var y = e.touches[0].clientY; log.touch.push({ type: 'move', trusted: e.isTrusted });
    if (lastTouch != null && y < lastTouch - 2) small(true);
    lastTouch = y;
  }, { passive: true });
  addEventListener('scroll', function () {
    var y = scrollY, d = y - lastY; lastY = y; log.scroll.push(d);
    if (y < 20) small(false); else if (d > 0 && d <= 160) small(true);
  });
  addEventListener('click', function (e) { log.clicks.push((e.target.closest('[id]') || {}).id || e.target.tagName); });
</script></body></html>`;

const headless = await import('../src/browser-headless.js');
if (!headless.isSupported()) {
  console.log('SKIP  the real page: no headless browser on this machine. NOT verified here.');
} else {
  const url = 'data:text/html;base64,' + Buffer.from(PAGE).toString('base64');
  /** The host, as browser.js talks to it; `refuse` makes it one that does not know an op. */
  const host = (refuse = []) => {
    const sent = [];
    const send = async (type, payload) => {
      sent.push({ type, ...payload });
      if (refuse.includes(type)) return { ok: false, error: 'Unsupported browser operation: ' + type };
      return headless.handle({ type, ...payload });
    };
    return { send, sent, of: (t) => sent.filter((s) => s.type === t) };
  };
  const ev = async (key, code) => { const r = await headless.handle({ type: 'browserEval', key, code }); if (!r.ok) throw new Error(r.error); try { return JSON.parse(r.result); } catch { return r.result; } };
  const state = (key) => ev(key, `JSON.stringify({ y: scrollY, small: document.getElementById('head').classList.contains('small'), list: document.getElementById('list').scrollTop, wide: document.getElementById('wide').scrollLeft, hidden: document.getElementById('hidden').scrollTop, wheel: __log.wheel, scroll: __log.scroll, touch: __log.touch, clicks: __log.clicks, max: document.documentElement.scrollHeight - innerHeight })`);
  const clear = (key) => ev(key, `(__log.wheel.length = 0, __log.scroll.length = 0, __log.touch.length = 0, __log.clicks.length = 0, 'ok')`);
  const click = async (key, x, y) => { await headless.handle({ type: 'browserMouse', key, action: 'click', x, y }); return (await state(key)).clicks.at(-1); };
  const open = async (key, extra = {}) => {
    const r = await headless.handle({ type: 'browserOpen', key, url, width: 800, height: 600, ...extra });
    if (!r.ok) throw new Error('could not open the test page: ' + r.error);
    await ev(key, `new Promise(function (r) { if (document.readyState === 'complete') r('ok'); else addEventListener('load', function () { r('ok'); }); })`);
  };
  const REAL = { wheel: true, touch: true };
  let n = 0;
  const fresh = async (extra) => { const key = 'scroll-test-' + (++n); await open(key, extra); return key; };

  try {
    // ── What it did before: one jump ──
    {
      const key = await fresh();
      const h = host();
      const r = await h.send('browserScroll', { key, x: 0, y: 600 });
      await new Promise((res) => setTimeout(res, 200));
      const s = await state(key);
      ok(r.ok && s.y === 600 && s.wheel.length === 0 && s.scroll.length === 1 && s.scroll[0] === 600, 'the old scroll: the position jumps, no wheel event, one scroll event of the whole distance', JSON.stringify({ y: s.y, wheel: s.wheel.length, scroll: s.scroll }));
      ok(s.small === false, 'the old scroll: the header stays expanded');
      const hit = await click(key, 400, 150);
      ok(hit === 'head', 'the old scroll: the next click lands on the header, not on the content', hit);
      await headless.handle({ type: 'browserClose', key });
    }

    // ── Now: a real wheel, in steps ──
    {
      const key = await fresh();
      const h = host();
      const t0 = Date.now();
      const r = await scrollWith({ send: h.send, can: REAL }, key, { y: 600 });
      const took = Date.now() - t0;
      const s = await state(key);
      ok(r.ok === true && r.input === 'wheel', 'a scroll goes as wheel input on a host that has it', JSON.stringify(r));
      ok(s.wheel.length >= 6 && s.wheel.every((w) => w.trusted) && s.wheel.every((w) => w.dy > 0 && w.dy <= 120), 'the page gets trusted wheel events, a notch each, in several steps', JSON.stringify(s.wheel));
      ok(s.scroll.length >= 3 && s.scroll.every((d) => d > 0 && d < 600), 'and several scroll events, none of them the whole distance', JSON.stringify(s.scroll));
      ok(s.y === 600 && r.moved.y === 600 && r.moved.x === 0 && r.position.y === 600 && r.atTop === false && r.atBottom === false && !('note' in r), 'it ends where it was asked to, and the answer says how far it moved and where it is', JSON.stringify(r));
      ok(s.small === true, 'the header collapses, as it does for a person');
      const hit = await click(key, 400, 150);
      ok(/^row-\d+$/.test(hit), 'the click after it lands on the content, not on the header', hit);
      ok(took < NOT_A_HANG_MS, `it waits for the page to settle, and does not hang (about two seconds on a quiet machine): ${took} ms`, took + ' ms');
      const wheelMsg = h.of('browserWheel')[0];
      ok(wheelMsg && wheelMsg.ticks.length === 6 && typeof wheelMsg.aim === 'string' && s.wheel.length === 6, 'six ticks for 600 px, each aimed before it is sent', JSON.stringify(wheelMsg && { x: wheelMsg.x, y: wheelMsg.y, n: wheelMsg.ticks.length }));
      // The list is under the middle of the page, and slides under the pointer as the page moves.
      ok(s.list === 0 && s.wide === 0, 'a scroller in the page (under its middle, then sliding under the pointer) does not take the page\'s scroll', JSON.stringify({ list: s.list, on: s.wheel.map((w) => w.on) }));
      ok(h.of('browserScroll').length === 0, 'the one-jump scroll is not used');
      ok((await ev(key, 'String(typeof window.__crundiScroll)')) === 'undefined', 'nothing of the scroll is left on the page');

      // Up again, part of the way.
      await clear(key);
      const up = await scrollWith({ send: h.send, can: REAL }, key, { y: -250 });
      const su = await state(key);
      ok(up.moved.y === -250 && su.y === 350 && su.wheel.every((w) => w.trusted && w.dy < 0) && su.wheel.length >= 3, 'scrolling up is wheel ticks the other way', JSON.stringify({ up, wheel: su.wheel }));
      // To the top: it says so, and the header opens again.
      const top = await scrollWith({ send: h.send, can: REAL }, key, { y: -5000 });
      const st = await state(key);
      ok(top.moved.y === -350 && top.position.y === 0 && top.atTop === true && /top/.test(top.note || '') && st.small === false, 'at the top the answer says so (and how far it really moved)', JSON.stringify(top));
      await clear(key);
      const again = await scrollWith({ send: h.send, can: REAL }, key, { y: -300 });
      const sa = await state(key);
      ok(again.ok && again.moved.y === 0 && again.atTop === true && /top/.test(again.note || '') && again.input === 'none' && sa.wheel.length === 0, 'already at the top: nothing is sent, and it says why', JSON.stringify(again));

      // A long way: bigger ticks, bounded time, the bottom said.
      await clear(key);
      const t1 = Date.now();
      const far = await scrollWith({ send: h.send, can: REAL }, key, { y: 100000 });
      const tookFar = Date.now() - t1;
      const sf = await state(key);
      ok(far.ok && far.atBottom === true && far.moved.y === sf.max && far.moved.y < 100000 && sf.y === sf.max && /bottom/.test(far.note || ''), 'past the end: it stops at the bottom and the answer says so', JSON.stringify(far));
      ok(tookFar < NOT_A_HANG_MS && sf.wheel.length <= 30, `a long way is still a bounded number of ticks and a bounded time: ${sf.wheel.length} ticks, ${tookFar} ms`, `${sf.wheel.length} ticks, ${tookFar} ms`);
      await clear(key);
      const stuck = await scrollWith({ send: h.send, can: REAL }, key, { y: 400 });
      ok(stuck.ok && stuck.moved.y === 0 && stuck.atBottom && /bottom/.test(stuck.note || '') && (await state(key)).wheel.length === 0, 'at the bottom already: no input, and the answer says it cannot go further', JSON.stringify(stuck));
      // Nothing asked.
      const none = await scrollWith({ send: h.send, can: REAL }, key, {});
      ok(none.ok === true && none.moved.y === 0 && none.input === 'none', 'a scroll of nothing is fine, as before', JSON.stringify(none));
      await headless.handle({ type: 'browserClose', key });
    }

    // ── A selector scrolls that element, not the page ──
    {
      const key = await fresh();
      const h = host();
      const r = await scrollWith({ send: h.send, can: REAL }, key, { y: 300, selector: '#list' });
      const s = await state(key);
      ok(r.ok && r.input === 'wheel' && s.list === 300 && s.y === 0 && r.moved.y === 300 && r.scrolled === 'div#list', 'a selector: that element scrolls, the page does not, and the answer names it', JSON.stringify({ r, list: s.list, y: s.y }));
      ok(s.wheel.length >= 3 && s.wheel.every((w) => w.trusted && w.on === 'list'), 'its wheel events land on the element');
      const w = h.of('browserWheel')[0];
      ok(w && w.y > 270 && w.y < 470, 'the wheel is over the element', JSON.stringify(w && { x: w.x, y: w.y }));
      const end = await scrollWith({ send: h.send, can: REAL }, key, { y: 5000, selector: '#list' });
      const se = await state(key);
      ok(end.atBottom === true && /div#list is at its bottom/.test(end.note || '') && se.y === 0 && se.list === 1000, 'at its end the element stops, the answer says so, and the page behind it has not moved', JSON.stringify({ end, y: se.y, list: se.list }));
      const more = await scrollWith({ send: h.send, can: REAL }, key, { y: 200, selector: '#list' });
      ok(more.moved.y === 0 && (await state(key)).y === 0, 'scrolling it again at its end does not leak into the page');
      // Sideways.
      const side = await scrollWith({ send: h.send, can: REAL }, key, { x: 300, selector: '#wide' });
      const ss = await state(key);
      ok(side.ok && ss.wide === 300 && side.moved.x === 300 && side.atLeft === false && ss.y === 0, 'x scrolls an element sideways', JSON.stringify(side));
      // An element only a script can scroll (overflow: hidden) is scrolled by script, as before.
      const hid = await scrollWith({ send: h.send, can: REAL }, key, { y: 120, selector: '#hidden' });
      ok(hid.ok && hid.input === 'script' && (await state(key)).hidden === 120 && hid.moved.y === 120, 'an element a wheel cannot scroll (overflow: hidden) is still scrolled, by script, as before', JSON.stringify(hid));
      // A selector that matches nothing was never an error.
      const miss = await scrollWith({ send: h.send, can: REAL }, key, { y: 100, selector: '#nope' });
      ok(miss.ok === true && /Nothing on the page matches "#nope"/.test(miss.note || '') && (await state(key)).y === 0, 'a selector that matches nothing: ok as before, and now it says nothing was scrolled', JSON.stringify(miss));
      // An element with nothing to scroll that way.
      const flat = await scrollWith({ send: h.send, can: REAL }, key, { y: 80, selector: '#wide' });
      ok(flat.ok && flat.moved.y === 0 && flat.input === 'none', 'an element with nothing to scroll that way says it did not move', JSON.stringify(flat));
      // An element that is covered (the expanded header is over the list): no pointer can reach it, so by script, and the page stays.
      await scrollWith({ send: h.send, can: REAL }, key, { y: -5000, selector: '#list' });
      await ev(key, `(scrollTo(0, 215), 'ok')`);   // the list is at 55..255, all of it under the 260 px header
      await new Promise((res) => setTimeout(res, 200));
      await ev(key, `(document.getElementById('head').classList.remove('small'), 'ok')`);
      const pageY = (await state(key)).y;
      const covered = await scrollWith({ send: h.send, can: REAL }, key, { y: 160, selector: '#list' });
      const sc = await state(key);
      ok(covered.ok && covered.input === 'script' && sc.list === 160 && sc.y === pageY, 'an element that is covered is scrolled by script: the right element, and the page stays', JSON.stringify({ covered, list: sc.list, y: sc.y, pageY }));
      await headless.handle({ type: 'browserClose', key });
    }

    // ── While the tab emulates a touch device: a finger ──
    {
      const key = await fresh({ width: 390, height: 844, mobile: true });
      const h = host();
      ok((await ev(key, `navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches ? 'yes' : 'no'`)) === 'yes', 'the tab emulates a touch device');
      const r = await scrollWith({ send: h.send, can: REAL }, key, { y: 600 });
      const s = await state(key);
      ok(r.ok && r.input === 'touch' && h.of('browserTouch').length >= 1 && h.of('browserWheel').length === 0, 'with touch emulation on, the scroll goes as finger swipes', JSON.stringify(r));
      ok(s.touch.filter((t) => t.type === 'move').length >= 4 && s.touch.every((t) => t.trusted) && s.wheel.every((w) => !w.trusted), 'touch events arrive (trusted), no real wheel', JSON.stringify({ touch: s.touch.length, wheel: s.wheel.length }));
      ok(s.y === 600 && r.moved.y === 600 && s.scroll.length >= 3, 'the page scrolls by what was asked, gradually', JSON.stringify({ y: s.y, scroll: s.scroll.length }));
      ok(s.small === true, 'the header collapses for a finger too');
      // A long way: swipes, then the rest in steps; the answer is exact.
      const swipesBefore = h.of('browserTouch').length;
      const tFar = Date.now();
      const far = await scrollWith({ send: h.send, can: REAL }, key, { y: 2500 });
      const tookFar = Date.now() - tFar;
      const swipes = h.of('browserTouch').length - swipesBefore;
      ok(far.ok && far.moved.y === 2500 && (await state(key)).y === 3100, 'a longer scroll by touch still ends where it was asked to', JSON.stringify(far));
      ok(swipes >= 2 && swipes <= 3 && tookFar < NOT_A_HANG_MS, `in at most three swipes and a bounded time; the rest goes in steps: ${swipes} swipes, ${tookFar} ms`, `${swipes} swipes, ${tookFar} ms`);
      const sel = await scrollWith({ send: h.send, can: REAL }, key, { y: -100000 });
      ok(sel.atTop === true && (await state(key)).y === 0, 'and back to the top');
      const list = await scrollWith({ send: h.send, can: REAL }, key, { y: 240, selector: '#list' });
      const sl = await state(key);
      ok(list.ok && Math.abs(sl.list - 240) < 2 && sl.y === 0 && list.scrolled === 'div#list', 'a selector by touch scrolls that element, not the page (a finger is exact to the pixel or one short)', JSON.stringify({ list, y: sl.y }));
      await headless.handle({ type: 'browserClose', key });
    }

    // ── A host that does not know the new way ──
    {
      // It never announced the capability (an app from before it, the PC client).
      const key = await fresh();
      const h = host(['browserWheel', 'browserTouch']);
      const r = await scrollWith({ send: h.send, can: { wheel: false, touch: false } }, key, { y: 600 });
      const s = await state(key);
      ok(r.ok === true && r.input === 'script' && h.of('browserWheel').length === 0 && h.of('browserTouch').length === 0 && h.of('browserScroll').length === 0, 'an older host: only browser_eval is used, nothing it does not know', JSON.stringify(r));
      ok(s.y === 600 && r.moved.y === 600 && s.scroll.length >= 3 && s.scroll.every((d) => d > 0 && d < 600), 'it still scrolls in steps: several scroll events, none the whole distance', JSON.stringify(s.scroll));
      ok(s.wheel.length >= 6 && s.wheel.every((w) => !w.trusted && w.dy > 0), 'with the wheel events listeners look for (not trusted ones)', JSON.stringify(s.wheel.length));
      ok(s.small === true, 'and the header reacts');
      const hit = await click(key, 400, 150);
      ok(/^row-\d+$/.test(hit), 'the click after it lands on the content', hit);
      const shape = { ...r }; delete shape.input;
      const realKey = await fresh();
      const real = await scrollWith({ send: host().send, can: REAL }, realKey, { y: 600 });
      const realShape = { ...real }; delete realShape.input;
      ok(JSON.stringify(shape) === JSON.stringify(realShape), 'the answer is the same as with real input', JSON.stringify(shape) + ' vs ' + JSON.stringify(realShape));
      await headless.handle({ type: 'browserClose', key: realKey });
      const end = await scrollWith({ send: h.send, can: { wheel: false, touch: false } }, key, { y: 100000 });
      ok(end.atBottom === true && /bottom/.test(end.note || ''), 'it says when it is at the bottom, too', JSON.stringify(end));
      const sel = await scrollWith({ send: h.send, can: { wheel: false, touch: false } }, key, { y: 200, selector: '#list' });
      ok(sel.ok && sel.moved.y === 200 && sel.scrolled === 'div#list', 'a selector works the same way there');
      await headless.handle({ type: 'browserClose', key });
    }
    {
      // A page that holds still for the first steps (Dhivo does, while its header folds): what is left is tried again.
      const key = await fresh();
      await ev(key, `(function () { var n = 0; addEventListener('wheel', function (e) { if (++n <= 3) e.preventDefault(); }, { passive: false }); return 'ok'; })()`);
      const r = await scrollWith({ send: host().send, can: { wheel: false, touch: false } }, key, { y: 600 });
      ok(r.ok && r.input === 'script' && r.moved.y === 600 && (await state(key)).y === 600, 'the script way: steps a page cancels do not scroll, and what is left is tried again', JSON.stringify(r));
      await headless.handle({ type: 'browserClose', key });
      // A page that cancels EVERY wheel (a dialog holding the scroll): wheel input cannot move it. The old scroll
      // moved it all the same, so it still does, in one jump as before, and the answer says why.
      const key2 = await fresh();
      await ev(key2, `(addEventListener('wheel', function (e) { e.preventDefault(); }, { passive: false }), 'ok')`);
      const held = await scrollWith({ send: host().send, can: { wheel: false, touch: false } }, key2, { y: 600 });
      ok(held.ok === true && held.input === 'jump' && held.moved.y === 600 && /The page takes the wheel here and does not scroll for it/.test(held.note || ''), 'a page that cancels every wheel is still moved, by the one jump it always got, and the answer says why', JSON.stringify(held));
      const real = await scrollWith({ send: host().send, can: REAL }, key2, { y: 600 });
      ok(real.ok === true && real.input === 'jump' && real.moved.y === 600 && (await state(key2)).y === 1200 && /The page takes the wheel/.test(real.note || ''), 'and the same when the host has a real wheel', JSON.stringify(real));
      await headless.handle({ type: 'browserClose', key: key2 });
    }
    {
      // It said it could, and then refuses the op: the scroll still happens.
      const key = await fresh();
      const h = host(['browserWheel']);
      const r = await scrollWith({ send: h.send, can: REAL }, key, { y: 600 });
      const s = await state(key);
      ok(r.ok === true && r.input === 'script' && h.of('browserWheel').length === 1 && s.y === 600 && s.small === true && s.scroll.length >= 3, 'a host that refuses the new op: no error, the stepped scroll takes over', JSON.stringify({ r, scroll: s.scroll.length }));
      await headless.handle({ type: 'browserClose', key });
    }
    {
      // A touch tab on a host with touch but no wheel (an app from before browser-wheel): swipes still work.
      const key = await fresh({ width: 390, height: 844, mobile: true });
      const h = host(['browserWheel']);
      const r = await scrollWith({ send: h.send, can: { wheel: false, touch: true } }, key, { y: 500 });
      ok(r.ok && r.input === 'touch' && r.moved.y === 500, 'an older host that can replay touch still swipes on a touch tab', JSON.stringify(r));
      await headless.handle({ type: 'browserClose', key });
    }
    // ── Scrollers that snap: settled where the snap puts them ──
    // A small move on a snapping scroller goes a whole interval, forward or
    // back, so corrections and top-ups made it overshoot by several, or
    // thrash back to where it started. Now: one input for the whole way.
    {
      const doc = (body, css = '') => 'data:text/html;base64,' + Buffer.from(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0}${css}</style></head><body>${body}</body></html>`).toString('base64');
      const sections = (n) => Array.from({ length: n }, (_, i) => `<section>section ${i}</section>`).join('');
      const PAGES = {
        // The page itself snaps, a screen at a time.
        page: { url: doc(sections(10), 'html{scroll-snap-type:y mandatory}section{height:100vh;scroll-snap-align:start}'), sel: undefined, axis: 'y', interval: (vw, vh) => vh, read: 'scrollY' },
        // A feed in a box that fills the screen (the page does not scroll).
        feed: { url: doc(`<div id="feed">${sections(10)}</div>`, 'body{overflow:hidden}#feed{height:100vh;overflow-y:auto;scroll-snap-type:y mandatory}section{height:100vh;scroll-snap-align:start}'), sel: undefined, axis: 'y', interval: (vw, vh) => vh, read: 'document.getElementById("feed").scrollTop' },
        // A carousel of 320 px cards, by selector.
        carousel: { url: doc(`<p>above</p><div id="car">${Array.from({ length: 14 }, (_, i) => `<div class="card">card ${i}</div>`).join('')}</div><div style="height:3000px">below</div>`, '#car{display:flex;overflow-x:auto;scroll-snap-type:x mandatory}.card{flex:0 0 320px;height:220px;scroll-snap-align:start;box-sizing:border-box;border:1px solid #999}'), sel: '#car', axis: 'x', interval: () => 320, read: 'document.getElementById("car").scrollLeft' },
      };
      const KINDS = [
        ['wheel', REAL, { width: 800, height: 600 }],
        ['script', { wheel: false, touch: false }, { width: 800, height: 600 }],
        ['touch', REAL, { width: 390, height: 844, mobile: true }],
      ];
      for (const [kind, can, size] of KINDS) {
        for (const [name, P] of Object.entries(PAGES)) {
          const I = P.interval(size.width, size.height);
          const results = [];
          for (const frac of [0.4, 1, 2.2]) {
            const key = 'snap-' + (++n);
            const o = await headless.handle({ type: 'browserOpen', key, url: P.url, ...size });
            if (!o.ok) throw new Error(o.error);
            await new Promise((res) => setTimeout(res, 250));
            const want = Math.round(I * frac);
            const r = await scrollWith({ send: host().send, can }, key, { [P.axis]: want, selector: P.sel });
            const at = Number(await ev(key, `String(Math.round(${P.read}))`));
            results.push({ frac, want, moved: r.moved && r.moved[P.axis], at, input: r.input, note: r.note });
            await headless.handle({ type: 'browserClose', key });
          }
          const [less, one, more] = results;
          const agree = results.every((x) => x.moved === x.at);
          ok(agree && less.moved > 0 && less.moved <= I, `snap, ${kind}, ${name}: less than one interval moves at most one, never backwards, never nothing`, JSON.stringify(less) + ' interval ' + I);
          ok(agree && one.moved === I, `snap, ${kind}, ${name}: exactly one interval moves one`, JSON.stringify(one) + ' interval ' + I);
          ok(agree && (more.moved === 2 * I || more.moved === 3 * I), `snap, ${kind}, ${name}: 2.2 intervals moves two or three`, JSON.stringify(more) + ' interval ' + I);
          ok(results.every((x) => !/did not move/.test(x.note || '')), `snap, ${kind}, ${name}: never the "did not move" note`, JSON.stringify(results.map((x) => x.note)));
        }
      }

      // ── Something under the pointer takes the wheel (a map, a canvas, an editor) ──
      const counting = `window.__took = { trusted: 0, untrusted: 0 }; document.getElementById('blk').addEventListener('wheel', function (e) { e.preventDefault(); __took[e.isTrusted ? 'trusted' : 'untrusted']++; }, { passive: false });`;
      const MAP = doc(`<p style="height:80px;margin:0">above the map</p><div id="blk" style="height:600px;background:#9bd">a map: it zooms with the wheel</div><div style="height:4000px">below</div><script>${counting}</script>`);
      const SMALL_MAP = doc(`<p style="height:150px;margin:0">above the map</p><div id="blk" style="height:300px;background:#9bd">a map: it zooms with the wheel</div><div style="height:4000px">below</div><script>${counting}</script>`);
      const CANVAS = doc(`<div style="height:4000px">a long page</div><div id="blk" style="position:fixed;inset:0;background:rgba(0,0,0,.05)">a canvas over everything</div><script>${counting}</script>`);
      const openDoc = async (url, size = { width: 800, height: 600 }) => { const key = 'take-' + (++n); const o = await headless.handle({ type: 'browserOpen', key, url, ...size }); if (!o.ok) throw new Error(o.error); await new Promise((res) => setTimeout(res, 250)); return key; };
      const took = async (key) => ({ ...(await ev(key, 'JSON.stringify(__took)')), y: Number(await ev(key, 'String(Math.round(scrollY))')) });
      {
        // Room beside it that stays free while the page moves (below the map): the wheel goes there.
        const key0 = await openDoc(SMALL_MAP);
        const h0 = host();
        const r0 = await scrollWith({ send: h0.send, can: REAL }, key0, { y: 500 });
        const t0 = await took(key0);
        ok(r0.ok && r0.input === 'wheel' && r0.moved.y === 500 && t0.y === 500 && !r0.note, 'a block in the middle of the page that cancels the wheel: the page scrolls by what was asked, with the wheel aimed beside it', JSON.stringify({ r0, t0 }));
        ok(t0.trusted === 0 && t0.untrusted === 0, 'with a free point beside it, the block under the middle gets no tick at all', JSON.stringify(t0));
        await headless.handle({ type: 'browserClose', key: key0 });
        // A block that would slide under any free point (the only room is above it): the page still scrolls, past it.
        const key = await openDoc(MAP);
        const h = host();
        const r = await scrollWith({ send: h.send, can: REAL }, key, { y: 500 });
        const t = await took(key);
        ok(r.ok && r.moved.y === 500 && t.y === 500 && r.input === 'script', 'a block with room only above it (it would slide under the pointer): the page still scrolls by what was asked, past it', JSON.stringify({ r, t }));
        ok(t.trusted === 1 && t.untrusted === 0, 'that block gets the one tick that shows it takes the wheel (a listener alone proves nothing), and no more', JSON.stringify(t));
        ok(/^div#blk takes the wheel here \(a map, an editor, or a dialog open over the page\), so the page was scrolled past it by script, in steps\.$/.test(r.note || ''), 'the answer names what took the wheel, so the caller knows something may be over what it scrolled', r.note);
        // The page remembers it: the next scroll sends it nothing, and still says what is there.
        const r1 = await scrollWith({ send: h.send, can: REAL }, key, { y: 100 });
        const t1 = await took(key);
        ok(r1.ok && r1.moved.y === 100 && t1.trusted === t.trusted && t1.untrusted === 0, 'a later scroll of the same page sends that block nothing more: it is remembered', JSON.stringify({ r1, t1 }));
        await headless.handle({ type: 'browserClose', key });
        const key2 = await openDoc(MAP);
        const r2 = await scrollWith({ send: host().send, can: { wheel: false, touch: false } }, key2, { y: 500 });
        const t2 = await took(key2);
        ok(r2.ok && r2.input === 'script' && r2.moved.y === 500 && t2.trusted === 0 && t2.untrusted <= 1 && /div#blk takes the wheel here/.test(r2.note || ''), 'the same on a host without a real wheel: the steps go past the block after its first cancel, and the answer names it', JSON.stringify({ r2, t2 }));
        await headless.handle({ type: 'browserClose', key: key2 });
      }
      {
        // Nowhere beside it: a canvas over the whole page.
        const key = await openDoc(CANVAS);
        const r = await scrollWith({ send: host().send, can: REAL }, key, { y: 500 });
        const t = await took(key);
        ok(r.ok && r.moved.y === 500 && t.y === 500 && r.input === 'script', 'an overlay over the whole page that cancels the wheel: the page is still scrolled (in steps, by script, past it)', JSON.stringify({ r, t }));
        ok(/^div#blk takes the wheel here \(a map, an editor, or a dialog open over the page\)/.test(r.note || ''), 'and the answer says so, naming the overlay: a dialog may be open over what was scrolled', r.note);
        ok(t.trusted === 1 && t.untrusted === 0, 'the overlay gets the one tick that shows it takes the wheel, and no more', JSON.stringify(t));
        await headless.handle({ type: 'browserClose', key });
        const key2 = await openDoc(CANVAS);
        const r2 = await scrollWith({ send: host().send, can: { wheel: false, touch: false } }, key2, { y: 500 });
        const t2 = await took(key2);
        ok(r2.ok && r2.moved.y === 500 && t2.untrusted <= 1 && /div#blk takes the wheel here/.test(r2.note || ''), 'the same on a host without a real wheel, with the same note', JSON.stringify({ r2, t2 }));
        await headless.handle({ type: 'browserClose', key: key2 });
      }
      {
        // Under the middle with room beside it (below), at 1280x720: an editor that scrolls ITSELF on the wheel.
        // The wheel goes beside it from the first tick: it gets none, and its own text does not move.
        const editing = `window.__took = { trusted: 0, untrusted: 0 }; var b = document.getElementById('blk'); b.addEventListener('wheel', function (e) { e.preventDefault(); b.scrollTop += e.deltaY; __took[e.isTrusted ? 'trusted' : 'untrusted']++; }, { passive: false });`;
        const EDITOR = doc(`<p style="height:100px;margin:0">above the editor</p><div id="blk" style="height:500px;overflow:hidden;background:#dde"><div style="height:3000px">an editor: it scrolls its own text with the wheel</div></div><div style="height:6000px">below</div><script>${editing}</script>`);
        for (const [kind, can] of [['wheel', REAL], ['script', { wheel: false, touch: false }]]) {
          const key = await openDoc(EDITOR, { width: 1280, height: 720 });
          const r = await scrollWith({ send: host().send, can }, key, { y: 500 });
          const t = await took(key);
          const own = Number(await ev(key, 'String(document.getElementById("blk").scrollTop)'));
          ok(r.ok && r.input === kind && r.moved.y === 500 && t.y === 500, `${kind}: a block under the middle, a free point beside it: the page scrolls by what was asked`, JSON.stringify({ r, t }));
          if (kind === 'wheel') ok(t.trusted === 0 && t.untrusted === 0 && own === 0 && !r.note, 'wheel: the host looked first, so the block gets no tick at all, and an editor\'s own text does not move', JSON.stringify({ t, own }));
          else ok(t.trusted === 0 && t.untrusted <= 1 && own <= 100 && /^div takes the wheel here/.test(r.note || ''), 'script: a host that cannot look sends the block the one event that shows it takes the wheel, no more, and the answer names what was under the pointer (the text inside it)', JSON.stringify({ t, own, note: r.note }));
          await headless.handle({ type: 'browserClose', key });
        }
      }
      {
        // Off the screen at first: a 500 px block at 900..1400 that slides under the pointer mid-scroll.
        // (Chrome sends wheel events in the middle of a scroll as not cancelable, so the page cannot see who
        // would cancel one: the block got two ticks before it was known. Now the host looks first.)
        const LATER = doc(`<div style="height:900px">a long page</div><div id="blk" style="height:500px;background:#9bd">a map further down</div><div style="height:8000px">below</div><script>${counting}</script>`);
        const key = await openDoc(LATER, { width: 1280, height: 720 });
        const h = host();
        const down = await scrollWith({ send: h.send, can: REAL }, key, { y: 1200 });
        const t1 = await took(key);
        ok(down.ok && down.moved.y === 1200 && t1.y === 1200, 'a block that slides under the pointer mid-scroll: the page still ends where it was asked to', JSON.stringify({ down, t1 }));
        ok(t1.trusted === 0 && t1.untrusted === 0, 'and it gets no tick, however far the page was still moving: the host looks at what comes under the pointer before it is there', JSON.stringify(t1));
        const up = await scrollWith({ send: h.send, can: REAL }, key, { y: -1200 });
        const t2 = await took(key);
        ok(up.ok && up.moved.y === -1200 && t2.y === 0 && t2.trusted === 0 && t2.untrusted === 0, 'nor on the way back up', JSON.stringify({ up, t2 }));
        ok(down.input === 'wheel' && up.input === 'wheel', 'both ways by real wheel input, aimed where the block is not and will not be');
        ok((await ev(key, 'String(typeof window.__crundiScroll)')) === 'undefined', 'only that list stays on the page between scrolls');
        await headless.handle({ type: 'browserClose', key });
      }
      {
        // A frame under the middle of the page scrolls its own document: the wheel is not aimed at it.
        const FRAME = doc(`<p style="height:150px;margin:0">above the frame</p><iframe id="fr" style="display:block;width:100%;height:300px;border:0" srcdoc="<div style='height:5000px'>inside the frame</div>"></iframe><div style="height:4000px">below</div>`);
        const key = await openDoc(FRAME);
        await new Promise((res) => setTimeout(res, 300));
        const r = await scrollWith({ send: host().send, can: REAL }, key, { y: 600 });
        const inner = Number(await ev(key, 'String(Math.round(document.getElementById("fr").contentWindow.scrollY))'));
        ok(r.ok && r.input === 'wheel' && r.moved.y === 600 && inner === 0, 'a scrollable frame under the middle of the page: the page scrolls, the frame\'s own document does not', JSON.stringify({ r, inner }));
        await headless.handle({ type: 'browserClose', key });
      }
      {
        // One pixel of slack in the page is not room: the box under its middle is what scrolls.
        const APP = doc(`<div id="box" style="position:fixed;inset:0;overflow:auto"><div style="height:5000px">the app's content</div></div>`, 'body{height:calc(100vh + 1px)}');
        const key = await openDoc(APP, { width: 390, height: 844, mobile: true });
        const slack = Number(await ev(key, 'String(document.documentElement.scrollHeight - innerHeight)'));
        const r = await scrollWith({ send: host().send, can: REAL }, key, { y: 300 });
        const box = Number(await ev(key, 'String(Math.round(document.getElementById("box").scrollTop))'));
        ok(slack === 1 && r.ok && r.scrolled === 'div#box' && r.moved.y === 300 && box === 300, 'a page with one pixel of slack: the box its content scrolls in is found and scrolled', JSON.stringify({ slack, r, box }));
        await headless.handle({ type: 'browserClose', key });
      }
    }
    // ── A listener is a hint, never a verdict ──
    // An element that merely HAS a wheel listener that could cancel is not a wheel-taker. Only one that was
    // SEEN to take a tick is. Pages whose content sits in something that listens scroll by real wheel input,
    // with no note, exactly as before the hosts could look.
    {
      const doc = (body, css = '') => 'data:text/html;base64,' + Buffer.from(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0}${css}</style></head><body>${body}</body></html>`).toString('base64');
      const BIG = { width: 1280, height: 720 };
      const open2 = async (url, size = BIG) => { const key = 'hint-' + (++n); const o = await headless.handle({ type: 'browserOpen', key, url, ...size }); if (!o.ok) throw new Error(o.error); await new Promise((res) => setTimeout(res, 250)); return key; };
      const num = async (key, code) => Number(await ev(key, `String(${code})`));
      const paras = (k) => Array.from({ length: k }, (_, i) => `<p style="height:80px;margin:0">paragraph ${i}</p>`).join('');
      const COUNT = `window.__n = { t: 0, u: 0 };`;

      // (1) <main> round the content, with a listener that never cancels.
      {
        const key = await open2(doc(`<main id="app">${paras(80)}</main><script>${COUNT} document.getElementById('app').addEventListener('wheel', function (e) { __n[e.isTrusted ? 't' : 'u']++; });</script>`));
        const h = host();
        const r = await scrollWith({ send: h.send, can: REAL }, key, { y: 600 });
        ok(r.ok && r.input === 'wheel' && r.moved.y === 600 && !r.note, 'a <main> round the content whose wheel listener never cancels: scrolled by real wheel input, no note', JSON.stringify(r));
        ok((await num(key, '__n.t')) >= 6 && (await num(key, '__n.u')) === 0, 'its listener gets the trusted wheel events, as it does for a person', await ev(key, 'JSON.stringify(__n)'));
        const before = h.of('browserWheel').length;
        const r2 = await scrollWith({ send: h.send, can: REAL }, key, { y: 600 });
        ok(r2.ok && r2.input === 'wheel' && r2.moved.y === 600 && !r2.note && h.of('browserWheel').length > before, 'a second scroll of that page is by wheel again: nothing was remembered against it', JSON.stringify(r2));
        ok((await ev(key, 'JSON.stringify((window.__crundiWheelTakers || []).length)')) === 0, 'nothing is remembered as a wheel-taker');
        await headless.handle({ type: 'browserClose', key });
      }
      // (2) It cancels only with ctrl held (a zoom gesture), which a scroll never has.
      {
        const key = await open2(doc(`<main id="app">${paras(80)}</main><script>document.getElementById('app').addEventListener('wheel', function (e) { if (e.ctrlKey) e.preventDefault(); }, { passive: false });</script>`));
        const r = await scrollWith({ send: host().send, can: REAL }, key, { y: 600 });
        ok(r.ok && r.input === 'wheel' && r.moved.y === 600 && !r.note, 'a listener that cancels only with ctrl held: wheel, no note', JSON.stringify(r));
        await headless.handle({ type: 'browserClose', key });
      }
      // (3) Every row listens.
      {
        const key = await open2(doc(Array.from({ length: 80 }, (_, i) => `<div class="row" style="height:80px">row ${i}</div>`).join('') + `<script>${COUNT} var f = function (e) { __n[e.isTrusted ? 't' : 'u']++; }; document.querySelectorAll('.row').forEach(function (r) { r.addEventListener('wheel', f); });</script>`));
        const r = await scrollWith({ send: host().send, can: REAL }, key, { y: 600 });
        ok(r.ok && r.input === 'wheel' && r.moved.y === 600 && !r.note && (await num(key, '__n.t')) >= 6, 'every row has a wheel listener: wheel, no note', JSON.stringify(r));
        await headless.handle({ type: 'browserClose', key });
      }
      // (4) The scroller itself listens.
      {
        const key = await open2(doc(`<div id="list" style="height:400px;overflow:auto">${paras(60)}</div><script>${COUNT} document.getElementById('list').addEventListener('wheel', function (e) { __n[e.isTrusted ? 't' : 'u']++; });</script>`));
        const r = await scrollWith({ send: host().send, can: REAL }, key, { y: 300, selector: '#list' });
        ok(r.ok && r.input === 'wheel' && r.moved.y === 300 && !r.note && (await num(key, '__n.t')) >= 3, 'the scroller itself has a wheel listener: wheel, no note', JSON.stringify(r));
        await headless.handle({ type: 'browserClose', key });
      }

      // Wheel-hijack smooth scroll: a script cancels every wheel and moves the page itself, eased. That is how
      // such a page scrolls: what cancels there is no wheel-taker. On the window, and on a wrapper.
      const HIJACK = (on) => `var target = null; function run() { if (target === null) return; var cur = scrollY, diff = target - cur; if (Math.abs(diff) < 0.5) { target = null; return; } scrollTo(0, cur + diff * 0.3); requestAnimationFrame(run); } ${on}.addEventListener('wheel', function (e) { e.preventDefault(); var was = target; target = (target === null ? scrollY : target) + e.deltaY; if (was === null) requestAnimationFrame(run); }, { passive: false });`;
      for (const [where, on] of [['the window', 'window'], ['a wrapper', `document.getElementById('wrap')`]]) {
        const key = await open2(doc(`<div id="wrap">${paras(120)}</div><script>${HIJACK(on)}</script>`));
        const h = host();
        const three = [];
        for (let i = 0; i < 3; i++) three.push(await scrollWith({ send: h.send, can: REAL }, key, { y: 600 }));
        const y = await num(key, 'Math.round(scrollY)');
        ok(three.every((r) => r.ok && r.input === 'wheel' && !r.note), `wheel-hijack smooth scroll on ${where}: three scrolls, each by real wheel input, no note`, JSON.stringify(three.map((r) => [r.input, r.moved.y, r.note || ''])));
        ok(three.every((r) => Math.abs(r.moved.y - 600) <= 60) && Math.abs(y - 1800) <= 120, `...and the page ends about where it was asked to (its own easing decides the last pixels)`, JSON.stringify({ moved: three.map((r) => r.moved.y), y }));
        ok((await ev(key, 'JSON.stringify((window.__crundiWheelTakers || []).length)')) === 0, `...nothing on it is remembered as a wheel-taker`);
        await headless.handle({ type: 'browserClose', key });
      }
      // The same wrapper on a phone tab: a finger, three times (what cancelled the wheel does not refuse a finger).
      {
        const key = await open2(doc(`<div id="wrap">${paras(120)}</div><script>${HIJACK(`document.getElementById('wrap')`)}</script>`), { width: 390, height: 844, mobile: true });
        const h = host();
        const three = [];
        for (let i = 0; i < 3; i++) three.push(await scrollWith({ send: h.send, can: REAL }, key, { y: 600 }));
        ok(three.every((r) => r.ok && r.input === 'touch' && !r.note && Math.abs(r.moved.y - 600) <= 40), 'the same wrapper on a phone tab: touch, touch, touch, no note', JSON.stringify(three.map((r) => [r.input, r.moved.y, r.note || ''])));
        await headless.handle({ type: 'browserClose', key });
      }

      // Maps that DO take the wheel, with room beside them: no tick at all, and the scroll stays real wheel input.
      const MAPJS = `window.__took = { trusted: 0, untrusted: 0 }; document.querySelectorAll('.map').forEach(function (m) { m.addEventListener('wheel', function (e) { e.preventDefault(); __took[e.isTrusted ? 'trusted' : 'untrusted']++; }, { passive: false }); });`;
      for (const [what, body] of [
        ['a map at 110..610', `<p style="height:110px;margin:0">above</p><div class="map" style="height:500px;background:#9bd">map</div>${paras(80)}`],
        ['a map at 0..600', `<div class="map" style="height:600px;background:#9bd">map</div>${paras(80)}`],
        ['a narrow map in the middle', `<div class="map" style="position:absolute;left:440px;top:60px;width:400px;height:3000px;background:#9bd">map</div>${paras(80)}`],
      ]) {
        const key = await open2(doc(`${body}<script>${MAPJS}</script>`));
        const r = await scrollWith({ send: host().send, can: REAL }, key, { y: 600 });
        const t = await ev(key, 'JSON.stringify(__took)');
        ok(r.ok && r.input === 'wheel' && r.moved.y === 600 && !r.note && t.trusted === 0 && t.untrusted === 0, `${what}: no tick for it, the page scrolls by real wheel input beside it`, JSON.stringify({ r, t }));
        await headless.handle({ type: 'browserClose', key });
      }
      // The block that slides under the pointer mid-scroll: down, up, down.
      {
        const key = await open2(doc(`<div style="height:900px">a long page</div><div class="map" style="height:500px;background:#9bd">a map further down</div><div style="height:8000px">below</div><script>${MAPJS}</script>`));
        const h = host();
        const runs = [];
        for (const y of [1200, -1200, 1200]) runs.push(await scrollWith({ send: h.send, can: REAL }, key, { y }));
        const t = await ev(key, 'JSON.stringify(__took)');
        ok(runs.every((r, i) => r.ok && r.input === 'wheel' && !r.note && r.moved.y === [1200, -1200, 1200][i]) && t.trusted === 0 && t.untrusted === 0, 'a 500 px block at 900..1400, down, up and down again: no tick for it, real wheel input each time', JSON.stringify({ runs: runs.map((r) => [r.input, r.moved.y]), t }));
        await headless.handle({ type: 'browserClose', key });
      }
      // A grid of maps with no free point: one tick shows that they take the wheel; then the page goes past them.
      {
        const grid = Array.from({ length: 30 }, () => `<div class="map" style="float:left;width:33.33%;height:400px;box-sizing:border-box;border:1px solid #fff;background:#9bd">map</div>`).join('');
        const key = await open2(doc(`${grid}<script>${MAPJS}</script>`));
        const h = host();
        const r = await scrollWith({ send: h.send, can: REAL }, key, { y: 600 });
        const t = await ev(key, 'JSON.stringify(__took)');
        ok(r.ok && r.input === 'script' && r.moved.y === 600 && /^div\.map takes the wheel here/.test(r.note || ''), 'a grid of maps with no free point: scrolled past them by script, and the answer names them', JSON.stringify(r));
        ok(t.trusted === 1 && t.untrusted === 0, '...after ONE tick was seen to be cancelled: no second one in that scroll', JSON.stringify(t));
        const r2 = await scrollWith({ send: h.send, can: REAL }, key, { y: 400 });
        const t2 = await ev(key, 'JSON.stringify(__took)');
        ok(r2.ok && r2.moved.y === 400 && t2.trusted <= 2 && t2.untrusted === 0 && /div\.map takes the wheel here/.test(r2.note || ''), '...and a later scroll costs at most one more: one cancelled tick a scroll where no point is free', JSON.stringify({ r2, t2 }));
        await headless.handle({ type: 'browserClose', key });
      }

      // A host that takes the aim but drops the look (it announces browser-wheel, and knows no more): trusted
      // ticks all the same, at the points it is given.
      {
        const key = await open2(doc(`<main id="app">${paras(80)}</main><script>${COUNT} document.getElementById('app').addEventListener('wheel', function (e) { __n[e.isTrusted ? 't' : 'u']++; });</script>`));
        const h = host();
        const noLook = async (type, payload) => { if (type === 'browserWheel') { const { vet, ...rest } = payload; return h.send(type, rest); } return h.send(type, payload); };
        const r = await scrollWith({ send: noLook, can: REAL }, key, { y: 600 });
        ok(r.ok && r.input === 'wheel' && r.moved.y === 600 && !r.note && (await num(key, '__n.t')) >= 6, 'a host that cannot look still sends trusted ticks: wheel, the full distance', JSON.stringify(r));
        await headless.handle({ type: 'browserClose', key });
      }

      // ── One seen cancel is not generalised ──
      // What is blamed is the element under the pointer for that tick: not others with the same listener, not
      // the element that owns the listener. And it is only a hint afterwards: the next scrolls go by wheel.
      const threeScrolls = async (key, can, read) => {
        const h = host(), out = [];
        for (let i = 0; i < 3; i++) {
          const before = await ev(key, read);
          const r = await scrollWith({ send: h.send, can }, key, { y: 600 });
          const after = await ev(key, read);
          out.push({ r, before, after, wheels: h.of('browserWheel').length });
        }
        return out;
      };
      // (`stopped`: events a map could and did cancel. By wheel the browser sends some ticks in the middle of a
      // scroll as not cancelable: a map then hears one, the page moves all the same, and nothing was cancelled.)
      const SHARED = `window.__n = { row: { t: 0, u: 0 }, map: { t: 0, u: 0 }, app: { t: 0, u: 0 }, stopped: 0 }; function hit(k, e) { __n[k][e.isTrusted ? 't' : 'u']++; if (k === 'map' && e.cancelable) __n.stopped++; }`;
      const READ = 'JSON.stringify(__n)';
      const rowsHtml = (k) => Array.from({ length: k }, (_, i) => `<div class="row" style="height:80px">row ${i}</div>`).join('');
      // (a) Rows and a map share ONE listener function; the map is under the middle at first.
      const ROWS_AND_MAP = doc(`<div class="row" style="height:120px">row top</div><div class="map" style="height:500px;background:#9bd">map</div>${rowsHtml(100)}<script>${SHARED} var f = function (e) { var m = this.classList.contains('map'); hit(m ? 'map' : 'row', e); if (m) e.preventDefault(); }; document.querySelectorAll('.row, .map').forEach(function (el) { el.addEventListener('wheel', f, { passive: false }); });</script>`);
      {
        const key = await open2(ROWS_AND_MAP);
        const runs = await threeScrolls(key, REAL, READ);
        const [a, b, c] = runs;
        ok(a.r.moved.y === 600 && a.after.map.t - a.before.map.t === 1 && a.r.input === 'script' && /^div\.map takes the wheel here/.test(a.r.note || ''), 'rows and a map with one listener function, the map under the middle: one tick is cancelled, the scroll is finished by script, and the note names the MAP', JSON.stringify(a));
        ok([b, c].every((x) => x.r.input === 'wheel' && !x.r.note && x.r.moved.y === 600 && x.after.row.t - x.before.row.t >= 6 && x.after.map.t === x.before.map.t), 'the next two scrolls (the map gone from the middle) are by wheel, no note, six trusted ticks at the rows each: the rows are not blamed for sharing its listener', JSON.stringify([b, c].map((x) => [x.r.input, x.r.note || '', x.after])));
        await headless.handle({ type: 'browserClose', key });
        // (c) The same page on a host with no real wheel: the rows still hear its wheel events, and the note comes only when a cancel was seen in that scroll.
        const key2 = await open2(ROWS_AND_MAP);
        const s3 = await threeScrolls(key2, { wheel: false, touch: false }, READ);
        ok(s3.every((x) => x.r.input === 'script' && x.r.moved.y === 600) && s3[0].after.map.u <= 1 && /^div\.map takes the wheel here/.test(s3[0].r.note || ''), 'the same page, script only: the first scroll sees the map cancel one event and says so', JSON.stringify(s3[0]));
        ok(s3.slice(1).every((x) => !x.r.note && x.after.row.u - x.before.row.u >= 6 && x.after.map.u === x.before.map.u), '...and the next two carry no note, with the rows hearing every wheel event again', JSON.stringify(s3.slice(1).map((x) => [x.r.note || '', x.after])));
        await headless.handle({ type: 'browserClose', key: key2 });
      }
      // (a) Cards with one listener function, every fifth a map (four to a row, so the maps are not all in one column).
      {
        const cards = Array.from({ length: 90 }, (_, i) => `<div id="k${i}" class="card${i % 5 === 2 ? ' map' : ''}" style="float:left;width:25%;height:240px;box-sizing:border-box;border:1px solid #fff;background:${i % 5 === 2 ? '#9bd' : '#eee'}">${i % 5 === 2 ? 'map' : 'card'} ${i}</div>`).join('');
        const CARDS = doc(`${cards}<script>${SHARED} var f = function (e) { var m = this.classList.contains('map'); hit(m ? 'map' : 'row', e); if (m) e.preventDefault(); }; document.querySelectorAll('.card').forEach(function (el) { el.addEventListener('wheel', f, { passive: false }); });</script>`);
        for (const [kind, can] of [['wheel', REAL], ['script', { wheel: false, touch: false }]]) {
          const key = await open2(CARDS);
          const runs = await threeScrolls(key, can, READ);
          const tk = kind === 'wheel' ? 't' : 'u';
          ok(runs.every((x) => x.r.ok && x.r.moved.y === 600 && x.after.stopped - x.before.stopped <= 1 && x.after.map[tk] - x.before.map[tk] <= 2), `cards with one listener function, every fifth a map (${kind}): in each of three scrolls a map cancels one event at most`, JSON.stringify(runs.map((x) => [x.r.input, x.after.map, x.after.stopped])));
          ok(runs.every((x) => !x.r.note || /^div#k\d+\.card\.map takes the wheel here/.test(x.r.note)), `...and a note, when there is one, names a map, never an ordinary card (${kind})`, JSON.stringify(runs.map((x) => x.r.note || '')));
          // (By wheel a map may get a tick the browser sent as not cancelable, in the middle of a scroll: the page
          // moves for it, no cancel is seen, and no note is due. By script every event can be cancelled.)
          ok(runs.every((x) => (kind === 'wheel' ? (!x.r.note || x.after.map[tk] > x.before.map[tk]) : ((x.after.map[tk] === x.before.map[tk]) === !x.r.note))), `...a note comes only for a scroll in which a map got an event${kind === 'script' ? ', and always then' : ''} (${kind})`, JSON.stringify(runs.map((x) => [x.r.note ? 'note' : '', x.after.map[tk] - x.before.map[tk]])));
          if (kind === 'wheel') ok(runs.some((x) => x.r.input === 'wheel') && runs.every((x) => x.r.input === 'wheel' || x.r.note), '...scrolls in which no map cancelled anything are by wheel', JSON.stringify(runs.map((x) => x.r.input)));
          await headless.handle({ type: 'browserClose', key });
        }
      }
      // (b) ONE listener on a wrapper round everything, which cancels only when the wheel is over a map.
      {
        const WRAP = doc(`<div id="app">${rowsHtml(40)}<div class="map" style="height:500px;background:#9bd">map</div>${rowsHtml(100)}</div><script>${SHARED} document.getElementById('app').addEventListener('wheel', function (e) { var m = !!e.target.closest('.map'); hit(m ? 'map' : 'app', e); if (m) e.preventDefault(); }, { passive: false });</script>`);
        for (const [kind, can] of [['wheel', REAL], ['script', { wheel: false, touch: false }]]) {
          const key = await open2(WRAP);
          const tk = kind === 'wheel' ? 't' : 'u';
          // No map on screen (it is 3200 px down): three scrolls.
          const far = await threeScrolls(key, can, READ);
          ok(far.every((x) => x.r.input === kind && !x.r.note && x.r.moved.y === 600 && x.after.app[tk] - x.before.app[tk] >= 6 && x.after.map[tk] === 0), `a wrapper whose one listener cancels only over a map, no map on screen (${kind}): three scrolls alike, no note, the wrapper's listener hears every tick`, JSON.stringify(far.map((x) => [x.r.input, x.r.note || '', x.after])));
          ok((await ev(key, 'JSON.stringify((window.__crundiWheelTakers || []).length)')) === 0, `...nothing is remembered: the wrapper is not blamed (${kind})`);
          // Bring the map under the middle, and scroll over it.
          await ev(key, `(scrollTo(0, 2900), 'ok')`);
          await new Promise((res) => setTimeout(res, 200));
          const b0 = await ev(key, READ);
          const over = await scrollWith({ send: host().send, can }, key, { y: 600 });
          const b1 = await ev(key, READ);
          ok(over.ok && over.moved.y === 600 && b1.map[tk] - b0.map[tk] <= 1 && (!over.note || /^div\.map takes the wheel here/.test(over.note)) && !/div#app/.test(over.note || ''), `...with the map under the pointer: at most one event is cancelled, and a note names the map, never the wrapper (${kind})`, JSON.stringify({ over, b0, b1 }));
          // Past it again (no map on screen): as before.
          await ev(key, `(scrollTo(0, 5000), 'ok')`);
          await new Promise((res) => setTimeout(res, 200));
          const past = await threeScrolls(key, can, READ);
          ok(past.every((x) => x.r.input === kind && !x.r.note && x.r.moved.y === 600 && x.after.app[tk] - x.before.app[tk] >= 6 && x.after.map[tk] === x.before.map[tk]), `...and past it, three more scrolls go as if nothing had happened (${kind})`, JSON.stringify(past.map((x) => [x.r.input, x.r.note || '', x.after])));
          await headless.handle({ type: 'browserClose', key });
        }
      }
      // A smooth-scroll script that only starts moving 200 ms after the wheel: still how that page scrolls, no cancel.
      // Whether a page "moved in time" is judged within 300 ms, so this case is one of timing by nature: the
      // page notes how long it really took to start moving (__lag). On a machine too slow just now for a
      // 200 ms timer to fire within those 300 ms the case is tried again (three times at most). The first
      // FAIR try, one where the page did start within 250 ms, decides: it passes or it fails, and a try
      // that went well on a page that was late proves nothing. Only when no try was fair is the case
      // skipped, and said.
      {
        const SLOW = `var target = null, w0 = 0; window.__lag = 0; function run() { if (target === null) return; var cur = scrollY, diff = target - cur; if (Math.abs(diff) < 0.5) { target = null; return; } if (w0) { __lag = Math.max(__lag, performance.now() - w0); w0 = 0; } scrollTo(0, cur + diff * 0.3); requestAnimationFrame(run); } document.getElementById('wrap').addEventListener('wheel', function (e) { e.preventDefault(); if (target === null && !w0) w0 = performance.now(); var d = e.deltaY; setTimeout(function () { var was = target; target = (target === null ? scrollY : target) + d; if (was === null) requestAnimationFrame(run); }, 200); }, { passive: false });`;
        const FAIR_LAG_MS = 250;
        const tries = [];
        // Until a try was FAIR (the page was in time): that one decides, whichever way it went.
        for (let attempt = 0; attempt < 3 && !tries.some((t) => t.lag < FAIR_LAG_MS); attempt++) {
          const key = await open2(doc(`<div id="wrap">${paras(160)}</div><script>${SLOW}</script>`));
          const h = host();
          const three = [];
          const t0 = Date.now();
          for (let i = 0; i < 3; i++) three.push(await scrollWith({ send: h.send, can: REAL }, key, { y: 600 }));
          const took = Date.now() - t0;
          const lag = Math.round(await num(key, '__lag'));
          const takers = await ev(key, 'JSON.stringify((window.__crundiWheelTakers || []).length)');
          const moved = three.every((r) => r.ok && r.input === 'wheel' && !r.note && Math.abs(r.moved.y - 600) <= 100);
          tries.push({ good: moved && takers === 0, moved, takers, lag, said: JSON.stringify(three.map((r) => [r.input, r.moved.y, r.note || ''])) + ` ${took} ms, the page started moving after ${lag} ms` });
          await headless.handle({ type: 'browserClose', key });
        }
        const best = tries.find((t) => t.lag < FAIR_LAG_MS) || null;
        if (!best) console.log(`SKIP  a wheel-hijack scroll that starts 200 ms after the wheel: this machine was too slow for it just now (the page took ${tries.map((t) => t.lag).join(', ')} ms to start moving; the case needs under ${FAIR_LAG_MS}). NOT verified in this run.`);
        else {
          ok(best.moved, 'a wheel-hijack scroll that starts 200 ms after the wheel: three scrolls by wheel, no note', best.said);
          ok(best.takers === 0, '...and its wrapper is not remembered as anything', best.said);
        }
      }

      // A page-wide smooth-scroll script that waits 400 ms before it moves: every wheel is cancelled and at first
      // nothing moves. More used to be sent on top (a second and third dose); now the page is given the time.
      {
        const LATE = `var acc = 0, t = null; addEventListener('wheel', function (e) { e.preventDefault(); acc += e.deltaY; clearTimeout(t); t = setTimeout(function () { scrollBy(0, acc); acc = 0; }, 400); }, { passive: false });`;
        for (const [kind, can, oldMost] of [['wheel', REAL, 1800], ['script', { wheel: false, touch: false }, 1200]]) {
          const key = await open2(doc(`${paras(160)}<script>${LATE}</script>`));
          const r = await scrollWith({ send: host().send, can }, key, { y: 600 });
          // Until its late timer has moved it (it does within 1.2 s on a quiet machine), then long enough for a second dose to show.
          for (let waited = 0; waited < 15000 && (await num(key, 'Math.round(scrollY)')) < 600; waited += 100) await new Promise((res) => setTimeout(res, 100));
          await new Promise((res) => setTimeout(res, 1200));
          const y = await num(key, 'Math.round(scrollY)');
          ok(r.ok && y <= oldMost && y >= 600, `a page-wide wheel hijack that moves 400 ms late (${kind}): the page ends no further than it did before this work (${oldMost} px for a scroll of 600)`, JSON.stringify({ y, r }));
          ok(y === 600 && r.moved.y === 600 && r.input === kind && !r.note, `...in fact where it was asked to, once: nothing more is sent while the page is only late (${kind})`, JSON.stringify({ y, r }));
          await headless.handle({ type: 'browserClose', key });
        }
      }
      // browser_touch's own gestures wait for the page as they always did: a tap whose handler is busy for
      // three and a half seconds is still a tap (only a scroll's swipes have a short limit per step).
      {
        const key = await open2(doc(`<button id="b" style="width:300px;height:200px">tap</button><script>window.__taps = 0; document.getElementById('b').addEventListener('touchstart', function () { var end = Date.now() + 3500; while (Date.now() < end) { /* busy */ } __taps++; }, { passive: true });</script>`), { width: 390, height: 844, mobile: true });
        const t0 = Date.now();
        const r = await headless.handle({ type: 'browserTouch', key, steps: [{ type: 'touchStart', points: [{ x: 100, y: 80, id: 0 }], wait: 50 }, { type: 'touchEnd', points: [], wait: 0 }] });
        const took = Date.now() - t0;
        ok(r.ok === true && took >= 3300 && (await num(key, '__taps')) === 1, 'a tap on a page whose touchstart handler is busy 3.5 s succeeds, as before', JSON.stringify(r) + ` ${took} ms`);
        const q = await headless.handle({ type: 'browserTouch', key, stepTimeout: 800, steps: [{ type: 'touchStart', points: [{ x: 100, y: 80, id: 0 }], wait: 50 }, { type: 'touchEnd', points: [], wait: 0 }] });
        ok(q.ok === false && /stopped answering touch input/.test(q.error || ''), 'a step limit is used only when the message asks for one (a scroll\'s swipes do)', JSON.stringify(q));
        await new Promise((res) => setTimeout(res, 3200));
        await headless.handle({ type: 'browserClose', key });
      }
      // A finger's scroll whose last stretch goes by script over something that cancels the wheel: the note
      // says what was sent (a wheel event for those pixels), not that a finger's scroll "took the wheel".
      {
        const key = await open2(doc(`<div id="all">${paras(200)}</div><script>document.getElementById('all').addEventListener('wheel', function (e) { e.preventDefault(); }, { passive: false });</script>`), { width: 390, height: 844, mobile: true });
        const r = await scrollWith({ send: host().send, can: REAL }, key, { y: 5000 });
        ok(r.ok && r.input === 'touch' && r.moved.y === 5000 && /cancelled the wheel event sent with the last few pixels/.test(r.note || '') && !/takes the wheel here/.test(r.note || ''), 'a finger\'s scroll finished by script past something that cancels the wheel: the note is worded for what was sent', JSON.stringify(r));
        await headless.handle({ type: 'browserClose', key });
      }

      // ── The five everyday pages ──
      {
        // Smooth scrolling asked for by the page's CSS.
        const key = await open2(doc(paras(120), 'html{scroll-behavior:smooth}'));
        const r = await scrollWith({ send: host().send, can: REAL }, key, { y: 600 });
        const r2 = await scrollWith({ send: host().send, can: { wheel: false, touch: false } }, key, { y: 600 });
        ok(r.ok && r.input === 'wheel' && r.moved.y === 600 && r2.input === 'script' && r2.moved.y === 600 && (await num(key, 'Math.round(scrollY)')) === 1200, 'a page with scroll-behavior: smooth: the asked distance, by wheel and by script', JSON.stringify([r, r2]));
        await headless.handle({ type: 'browserClose', key });
      }
      {
        // A list that grows as its end comes near (infinite scroll).
        const key = await open2(doc(`<div id="l"></div><script>var l = document.getElementById('l'); function more(k) { for (var i = 0; i < k; i++) { var p = document.createElement('p'); p.style.cssText = 'height:80px;margin:0'; p.textContent = 'row ' + l.children.length; l.appendChild(p); } } more(14); addEventListener('scroll', function () { if (l.children.length < 200 && scrollY + innerHeight > document.documentElement.scrollHeight - 300) more(14); });</script>`));
        const first = await num(key, 'document.documentElement.scrollHeight - innerHeight');
        const r = await scrollWith({ send: host().send, can: REAL }, key, { y: 3000 });
        const y = await num(key, 'Math.round(scrollY)');
        ok(r.ok && r.input === 'wheel' && r.moved.y === y && y > first && !/did not move/.test(r.note || ''), 'a list that grows as it is scrolled: it goes past where the page first ended, and the answer is where the page is', JSON.stringify({ r, first, y }));
        await headless.handle({ type: 'browserClose', key });
      }
      {
        // A board: columns that each scroll, filling the screen, on a page that scrolls too.
        const col = `<div class="col" style="flex:1;height:100vh;overflow-y:auto">${paras(40)}</div>`;
        const key = await open2(doc(`<div style="display:flex">${col}${col}${col}${col}</div>${paras(40)}`));
        const r = await scrollWith({ send: host().send, can: REAL }, key, { y: 400 });
        const cols = await ev(key, 'JSON.stringify([].map.call(document.querySelectorAll(".col"), function (c) { return c.scrollTop; }))');
        ok(r.ok && r.moved.y === 400 && (await num(key, 'Math.round(scrollY)')) === 400 && cols.every((v) => v === 0) && !r.note, 'a board of scrollers: the page scrolls, no column does', JSON.stringify({ r, cols }));
        const one = await scrollWith({ send: host().send, can: REAL }, key, { y: 300, selector: '.col' });
        ok(one.ok && one.moved.y === 300 && one.scrolled === 'div.col', '...and a column scrolls when it is the one asked for', JSON.stringify(one));
        await headless.handle({ type: 'browserClose', key });
      }
      {
        // A wide page, scrolled sideways.
        const key = await open2(doc(`<div style="width:6000px;height:300px;background:linear-gradient(90deg,#eee,#999)">wide</div>${paras(4)}`));
        const r = await scrollWith({ send: host().send, can: REAL }, key, { x: 600 });
        ok(r.ok && r.input === 'wheel' && r.moved.x === 600 && r.moved.y === 0 && r.atLeft === false && (await num(key, 'Math.round(scrollX)')) === 600, 'a wide page: x scrolls it sideways by real wheel input', JSON.stringify(r));
        await headless.handle({ type: 'browserClose', key });
      }

      // ── A page that navigates in the middle of a scroll ──
      // The rest of the ticks went to the new page, and the answer said the scroll was done there.
      {
        const http = await import('node:http');
        const pageB = `<!doctype html><title>B</title><body style="margin:0">${paras(200)}</body>`;
        const pageA = `<!doctype html><title>A</title><body style="margin:0">${paras(200)}<script>var went = false; addEventListener('wheel', function () { if (went) return; went = true; setTimeout(function () { location.href = '/b'; }, 150); }, { passive: true });</script></body>`;
        const pageAnchor = `<!doctype html><title>B</title><body style="margin:0"><div style="height:250px"></div><div id="a250" style="height:20px">the anchor, 250 px down</div>${paras(200)}<script>window.__w = 0; addEventListener('wheel', function () { __w++; }, { passive: true });</script></body>`;
        const pageTo = (to, ms) => pageA.replace(`location.href = '/b'`, `location.href = '${to}'`).replace('}, 150);', `}, ${ms});`);
        const srv = http.createServer((req, res) => {
          res.writeHead(200, { 'Content-Type': 'text/html' });
          const u = new URL(req.url, 'http://x');
          res.end(u.pathname === '/b' ? pageB : u.pathname === '/anchor' ? pageAnchor : u.pathname === '/to' ? pageTo(u.searchParams.get('u'), Number(u.searchParams.get('ms')) || 150) : pageA);
        });
        let port = 0;
        for (let p = 4560; p <= 4569 && !port; p++) {
          port = await new Promise((resolve) => { srv.once('error', () => resolve(0)); srv.listen(p, '127.0.0.1', () => resolve(p)); });
        }
        if (!port) console.log('SKIP  a page that navigates mid-scroll: no free port from 4560 to 4569. NOT verified here.');
        else {
          try {
            for (const [kind, can] of [['wheel', REAL], ['script', { wheel: false, touch: false }]]) {
              const key = await open2(`http://127.0.0.1:${port}/a`);
              const h = host();
              const r = await scrollWith({ send: h.send, can }, key, { y: 5000 });
              await new Promise((res) => setTimeout(res, 400));
              const title = await ev(key, 'document.title');
              const y = await num(key, 'Math.round(scrollY)');
              ok(title === 'B' && (kind === 'script' ? y === 0 : y <= 250), `${kind}: the page that navigated mid-scroll does not get the rest of the scroll: the new page is at its top (or one tick down, by wheel: one that was already on its way)`, JSON.stringify({ title, y }));
              ok(r.ok === true && r.navigated === true && /navigated during the scroll/.test(r.note || '') && /wheel tick that was already on its way may have reached it/.test(r.note || '') === (kind === 'wheel') && r.moved.y < 5000 && !('atBottom' in r), `${kind}: the answer says the page navigated and how far the first one had moved${kind === 'wheel' ? ', and that one tick may have reached the new one' : ' (and speaks of no wheel tick: none was sent)'}`, JSON.stringify(r));
              await headless.handle({ type: 'browserClose', key });
            }
            // The new page is left alone. One that opens at an anchor exactly one tick down used to be "put back"
            // to its top, though no wheel event had reached it.
            for (let i = 0; i < 3; i++) {
              const key = await open2(`http://127.0.0.1:${port}/to?u=${encodeURIComponent('/anchor#a250')}&ms=${[150, 260, 90][i]}`);
              const r = await scrollWith({ send: host().send, can: REAL }, key, { y: 5000 });
              await new Promise((res) => setTimeout(res, 400));
              const at = await ev(key, 'JSON.stringify({ title: document.title, y: Math.round(scrollY), wheel: window.__w })');
              ok(r.navigated === true && at.title === 'B' && at.y === 250 + 250 * at.wheel && at.wheel <= 1, `a new page that opens at an anchor is left where it opened (run ${i + 1}): moved only by a wheel tick that really reached it, never put back`, JSON.stringify({ at, note: r.note }));
            }
            // A finger on a phone tab: a page that navigates under a swipe must not hold the scroll for the
            // command timeout (30 s): each touch step waits two and a half seconds at most.
            {
              let worst = 0, all = true;
              for (let i = 0; i < 5; i++) {
                const key = await open2(`http://127.0.0.1:${port}/to?u=${encodeURIComponent('/b')}&ms=${[150, 60, 220, 120, 300][i]}`, { width: 390, height: 844, mobile: true });
                await ev(key, `(addEventListener('touchmove', function () { if (window.went2) return; window.went2 = true; setTimeout(function () { location.href = '/b'; }, ${[150, 60, 220, 120, 300][i]}); }, { passive: true }), 'ok')`);
                const t0 = Date.now();
                const r = await scrollWith({ send: host().send, can: REAL }, key, { y: 5000 });
                worst = Math.max(worst, Date.now() - t0);
                await new Promise((res) => setTimeout(res, 300));
                all = all && r.ok === true && r.navigated === true && (await ev(key, 'document.title')) === 'B';
                await headless.handle({ type: 'browserClose', key });
              }
              ok(all && worst < NOT_A_HANG_MS, `a phone tab that navigates under a swipe: the answer says so, and no run waits out a 30 s step: worst ${worst} ms`, `worst ${worst} ms`);
            }
          } finally { await new Promise((resolve) => srv.close(resolve)); }
        }
      }

      // ── Time: the look must not make a scroll slow ──
      {
        const timed = async (key, y) => { const t0 = Date.now(); const r = await scrollWith({ send: host().send, can: REAL }, key, { y }); return { ms: Date.now() - t0, r }; };
        const plain = await open2(doc(Array.from({ length: 200 }, (_, i) => `<p style="height:60px;margin:0">paragraph ${i}</p>`).join('')));
        const a = await timed(plain, 1500);
        ok(a.r.input === 'wheel' && a.r.moved.y === 1500 && a.ms < NOT_A_HANG_MS, `a plain page, 1500 px, without a hang (well within two and a half seconds on a quiet machine): ${a.ms} ms`, a.ms + ' ms');
        await headless.handle({ type: 'browserClose', key: plain });
        const deep = await open2(doc(`<div id="r"></div><script>var n = document.getElementById('r'); for (var i = 0; i < 400; i++) { var d = document.createElement('div'); n.appendChild(d); n = d; } for (var j = 0; j < 150; j++) { var p = document.createElement('p'); p.style.cssText = 'height:60px;margin:0'; p.textContent = 'deep ' + j; n.appendChild(p); }</script>`));
        const b = await timed(deep, 600);
        ok(b.r.input === 'wheel' && b.r.moved.y === 600 && b.ms < NOT_A_HANG_MS, `a page nested 400 deep, 600 px, without a hang (within two seconds on a quiet machine): ${b.ms} ms`, b.ms + ' ms');
        await headless.handle({ type: 'browserClose', key: deep });
        const many = await open2(doc(`<div id="g"></div><script>var g = document.getElementById('g'); for (var i = 0; i < 30000; i++) { var d = document.createElement('span'); d.textContent = 'c' + i; d.style.cssText = 'display:inline-block;width:38px;height:20px'; d.addEventListener('wheel', function () {}); g.appendChild(d); }</script>`));
        await new Promise((res) => setTimeout(res, 500));
        const c = await timed(many, 3000);
        ok(c.r.input === 'wheel' && c.r.moved.y === 3000 && !c.r.note && c.ms < NOT_A_HANG_MS, `30,000 elements that each listen for the wheel, 3000 px: by wheel, no note, and nowhere near a hang (about two seconds on a quiet machine): ${c.ms} ms`, c.ms + ' ms ' + JSON.stringify(c.r));
        await headless.handle({ type: 'browserClose', key: many });
      }
    }
  } finally {
    const profile = headless.profilePath();
    await headless.shutdown();
    ok(!!profile && !existsSync(profile), 'the browser is stopped and its profile folder is removed from the temp folder', profile);
  }
}

// ─── One path, every host ───
{
  const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
  const browser = read('src/browser.js');
  ok(/import \{ scrollWith, WHEEL_CAPABILITY \} from '\.\/browser-scroll\.js';/.test(browser) && /const r = await scrollWith\(\{ send: \(type, payload, ms\) => sendIpc\(type, payload, ms\)/.test(browser), 'browser.js scrolls through browser-scroll.js, over the IPC of the tab\'s host');
  ok(/case 'browser_scroll': return b\.scrollBrowser\(args\.key, \{ x: args\.x, y: args\.y, selector: args\.selector \}\);/.test(read('src/browser-dispatch.js')), 'the chat tool browser_scroll calls it, with the arguments it always had');
  ok(/case 'scroll': return call\('browser_scroll', \{ key, y: Number\(i\.y\) \|\| 0, selector: i\.selector \}\);/.test(read('src/voice/browser-tools.js')), 'Cru\'s browser_do scroll calls the same chat tool: one path');
  ok(WHEEL_CAPABILITY === 'browser-wheel', 'the capability a host announces is browser-wheel');
  const main = read('app/main.js');
  ok(/capabilities: \[[^\]]*'browser-wheel'[^\]]*\]/.test(main) && /async browserWheel\(msg\) \{/.test(main) && /runWheel\(\{ send:/.test(main), 'the desktop app announces browser-wheel and replays the ticks (app/main.js, app/browser-pointer.js)');
  ok(/async browserScroll\(msg\) \{/.test(main) && /async browserScroll\(msg\) \{/.test(read('src/browser-headless.js')), 'both hosts still answer the old browserScroll, for an older server');
  const tools = read('src/mcp-tools.js');
  ok(/name: 'browser_scroll', description: '[^']*wheel[^']*'/.test(tools) && /properties: \{ key: \{ type: 'string', description: 'Browser instance key' \}, x: \{ type: 'number'[^}]*\}, y: \{ type: 'number'[^}]*\}, selector: \{ type: 'string'[^}]*\} \}, required: \['key'\]/.test(tools), 'the tool says how it scrolls now; its arguments are the same');
}

console.log(failed ? `\n${failed} check(s) failed.` : '\nAll browser-scroll checks passed.');
process.exit(failed ? 1 : 0);
