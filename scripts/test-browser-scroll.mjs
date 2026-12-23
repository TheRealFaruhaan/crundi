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
 *
 * The page TABLE ("who takes the wheel": every page that was ever found, and
 * a grid of generated ones) is NOT part of this run: it takes from ten
 * minutes (its sample) to hours (the whole grid), and runs only when asked
 * for with SCROLL_TABLE=found | sample | grid (see the switches by the
 * table). The default run, which `npm run check` does, is the direct tests.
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

  // (Thrown to leave after the table, when only the table was asked for: SCROLL_TABLE.)
  const TABLE_ONLY = new Error('the table only');
  let tableRan = 0;
  try {
    // ── The table: who takes the wheel, a wrapper or a map ──
    //
    // One cancelled tick has to tell "a map cancelled it" from "a wrapper's
    // listener cancelled it, over this one thing" from "this page takes every
    // wheel". Three rounds of rules written for the pages at hand each broke
    // other pages, so every page that was ever found is HERE, in one table,
    // each run both ways (a host with a real wheel, a host with none), three
    // scrolls from the top, and the same five things are held on every row,
    // in this order of weight:
    //
    //   (a) the distance is right and the note is true: it names the element
    //       whose listener cancelled (the map; or, where the listener is on a
    //       wrapper or on what scrolls, the map or the part of it the pointer
    //       was on), never the scroller, never something that cancelled nothing;
    //   (b) the scroller, and anything it sits in, is never blamed or remembered;
    //   (c) rows that listen and do not cancel keep hearing the wheel (trusted
    //       ticks on a wheel host, the script way's events on the other);
    //   (d) what cancels gets ONE tick in the first scroll;
    //   (e) a later scroll costs it no further tick and gives no further note.
    //
    // Then the same is held on pages nobody wrote by hand, composed from what
    // those findings vary (GRID below). Where one cancelled tick cannot tell
    // two layouts apart, the row says which of the five gives way and why
    // (`excused`), so that it is stated here and not found later. The rule
    // itself is the table above S.judge in src/browser-scroll.js.
    //
    // THE TABLE IS OPT-IN. Without SCROLL_TABLE none of its rows run (the direct tests at the end of this part do):
    // SCROLL_TABLE=found  the pages that were found, alone (some 150 rows, a few minutes)
    // SCROLL_TABLE=sample those and a sample of the grid, alone (some 470 rows, about twelve minutes; 'only' is the same)
    // SCROLL_TABLE=grid   this part with EVERY combination of the grid (some 5,700 pages, hours)
    // SCROLL_TABLE=skip   run everything but this part (not its direct tests either)
    // SCROLL_SRC=<file>   take scrollWith from another copy of browser-scroll.js (an earlier one, to compare)
    // SCROLL_ROWS=<file>  write every row's outcome there, one JSON per line
    // SCROLL_TABS=<n>     how many rows run at a time, each in a tab of its own (4)
    // SCROLL_ONLY=<text>  only the rows whose name holds that text (and say what each scroll did). It picks from the
    //                     rows of THIS run: of the grid that is the sample (one page in twenty-four, or in forty-eight)
    //                     unless SCROLL_TABLE=grid is set too. A text no row holds is said, and fails.
    if (process.env.SCROLL_TABLE !== 'skip') {
      const { pathToFileURL } = await import('node:url');
      const { resolve: resolvePath } = await import('node:path');
      const { appendFileSync, writeFileSync: writeRows } = await import('node:fs');
      const tableScroll = process.env.SCROLL_SRC ? (await import(pathToFileURL(resolvePath(process.env.SCROLL_SRC)).href)).scrollWith : scrollWith;
      const rowsFile = process.env.SCROLL_ROWS || '';
      if (rowsFile) writeRows(rowsFile, '');
      if (process.env.SCROLL_TABLE) failed = 0;   // (this part alone: what ran before it is not what is asked)
      const VIEW = { width: 1000, height: 800 };
      const htmlDoc = (body, css = '') => 'data:text/html;base64,' + Buffer.from(`<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0}${css}</style></head><body>${body}</body></html>`).toString('base64');
      const tileRow = (attrs, k) => Array.from({ length: k }, (_, i) => `<div ${attrs(i)} style="float:left;width:16.66%;height:150px;box-sizing:border-box;border:1px solid #fff">t${i}</div>`).join('');
      const rowsOf = (k, word = 'row') => Array.from({ length: k }, (_, i) => `<div ${word === 'row' ? `id="r${i}" ` : ''}class="row" style="height:80px">${word} ${i}</div>`).join('');

      /**
       * What every page of the table answers the checks with, whoever wrote the page: __info() (what cancels, what scrolls
       * and what is round it, where it is, a point outside what cancels, the counters) and __top() (back to the start).
       *   meta: { scroller (selector, '' for the page), zone (what cancels), listener (what has the listener; ':window' and
       *           ':document' for those), axis ('y' | 'x'), dir (1 | -1: the way the scroll goes), start, count }
       * Both ends of what scrolls are MEASURED here, by moving it to each end once as the page loads (not worked out from
       * its style, which is what the code under test does): a page that runs right to left starts at 0 and ends at -max.
       * count: the page's own counters do not tell its things apart; a listener of the window counts what each heard.
       */
      const oracleJs = (meta) => `
          window.__meta = ${JSON.stringify(meta)};
          window.__n = window.__n || { zone: { t: 0, u: 0 }, row: { t: 0, u: 0 }, on: [], per: {} };
          if (!__n.per) __n.per = {};
          var label = function (el) { var s = el.tagName.toLowerCase(); if (el.id) s += '#' + el.id; var c = typeof el.className === 'string' ? el.className.trim() : ''; if (c) s += '.' + c.split(/\\s+/).slice(0, 2).join('.'); return s; };
          // (What cancels, by name, as the page was made: a thing that removes itself is still what the note may name.)
          window.__zone0 = [].map.call(document.querySelectorAll(__meta.zone), label);
          var __scroller = function () { return __meta.scroller ? document.querySelector(__meta.scroller) : document.scrollingElement; };
          var __at = function () { var root = document.scrollingElement, S = __scroller(), x = __meta.axis === 'x'; return S === root ? (x ? scrollX : scrollY) : (x ? S.scrollLeft : S.scrollTop); };
          var __go = function (v) { var root = document.scrollingElement, S = __scroller(), x = __meta.axis === 'x'; if (S === root) { if (x) scrollTo(v, scrollY); else scrollTo(scrollX, v); } else if (x) S.scrollLeft = v; else S.scrollTop = v; };
          window.__ends = (function () { var was = __at(); __go(-1e7); var lo = __at(); __go(1e7); var hi = __at(); __go(was); return { lo: lo, hi: hi }; })();
          ${meta.count ? `window.addEventListener('wheel', function (e) { var zs = document.querySelectorAll(__meta.zone); for (var i = 0; i < zs.length; i++) if (zs[i] === e.target || zs[i].contains(e.target)) { var id = zs[i].id || 'zone' + i; __n.per[id] = (__n.per[id] || 0) + 1; } }, { capture: true, passive: true });` : ''}
          window.__info = function () {
            var root = document.scrollingElement, S = __scroller();
            var zone = [].slice.call(document.querySelectorAll(__meta.zone));
            var inZone = function (el) { return zone.some(function (z) { return z === el || z.contains(el); }); };
            var r = S === root ? { left: 0, top: 0, right: innerWidth, bottom: innerHeight } : S.getBoundingClientRect();
            // A point the wheel could go to that is not on what cancels, and that the scroll (the way it goes) does not
            // bring what cancels under within the next notch or two; a fixed header stays where it is.
            var fr = [0.5, 0.25, 0.75, 0.08, 0.92, 0.97, 0.03], outside = false, rowAt = false, bareAt = false;
            var Lw = __meta.listener.charAt(0) === ':' ? null : document.querySelector(__meta.listener);
            if (Lw === document.body || Lw === document.documentElement) Lw = null;
            var at = function (x, y) { var el = y < r.bottom && y >= r.top && x < r.right && x >= r.left ? document.elementFromPoint(x, y) : null; return el && !/^(IFRAME|HTML|BODY)$/.test(el.tagName) && el !== S && (S === root || S.contains(el)) ? el : null; };
            var ox = __meta.axis === 'x' ? __meta.dir : 0, oy = __meta.axis === 'x' ? 0 : __meta.dir;
            for (var i = 0; i < fr.length; i++) for (var j = 0; j < fr.length; j++) {
              var x = Math.round(r.left + (r.right - r.left) * fr[j]), y = Math.round(r.top + (r.bottom - r.top) * fr[i]);
              var el = at(x, y);
              // (The bare page, or the bare inside of what scrolls: the wheel can go there, and nothing listens there.)
              var raw = y < r.bottom && y >= r.top && x < r.right && x >= r.left ? document.elementFromPoint(x, y) : null;
              if (raw && (raw === S || (S === root && /^(HTML|BODY)$/.test(raw.tagName)))) bareAt = true;
              if (!el || inZone(el)) continue;
              var stays = true;
              if (!el.closest('header')) for (var k = 40; k <= 160 && stays; k += 40) { var below = at(x + ox * k, y + oy * k); if (below && inZone(below)) stays = false; }
              if (!stays) continue;
              outside = true;
              if (el.closest('.row')) rowAt = true;
              // (A point with nothing that listens under it, as far as a look at the page can tell: no row, and not in
              // the listener's element. A host that looks sends the wheel there, and then no row hears it.)
              else if (!(Lw && (Lw === el || Lw.contains(el)))) bareAt = true;
            }
            var rounds = []; for (var n = S; n && n.nodeType === 1; n = n.parentElement) rounds.push(label(n));
            var inside = {}; zone.forEach(function (z) { [].forEach.call(z.querySelectorAll('*'), function (x) { inside[label(x)] = 1; }); });
            var L = __meta.listener.charAt(0) === ':' ? null : document.querySelector(__meta.listener);
            var names = zone.map(label); __zone0.forEach(function (z) { if (names.indexOf(z) < 0) names.push(z); });
            // (A page of somebody else's may count in plain numbers, and name what was hit in "targets".)
            var count = function (v, both) { return typeof v === 'number' ? { t: v, u: both ? v : 0 } : (v || { t: 0, u: 0 }); };
            return JSON.stringify({
              n: { zone: count(__n.zone, false), row: count(__n.row, true), on: __n.on || __n.targets || [], per: __n.per || {}, raced: __n.raced || 0 }, outside: outside, rowAt: rowAt, bareAt: bareAt, pos: __at(), lo: __ends.lo, hi: __ends.hi,
              kept: (window.__crundiWheelTakers || []).map(function (k) { return { name: label(k), gone: !k.isConnected, round: k === S || k.contains(S), isZone: zone.indexOf(k) >= 0, inZone: inZone(k) }; }),
              names: { rounds: rounds, zone: names, inside: Object.keys(inside), listenerIsZone: !!L && zone.indexOf(L) >= 0, zoneRound: zone.some(function (z) { return z === S || z.contains(S); }), listenerRound: !L || L === document.body || L === document.documentElement || L === S || L.contains(S) },
            });
          };
          window.__top = function () { __go(__meta.start || 0); return 'ok'; };`;

      /**
       * A page, from what the findings vary:
       *   scroller  'page' | 'app' (#app, 100vh, overflow auto: the page itself does not scroll) | 'box' (#box, by selector)
       *   listener  'map' (on each map) | 'wrapper' (#app round the content) | 'scroller' (on what scrolls) | 'shell' (round what scrolls) | 'inner' (#inner, all the content, inside #app)
       *   cancels   'map' (over a map only) | 'all' (every wheel)
       *   tiles     'same' (one class) | 'none' (no class) | 'bands' (classes that differ) | 'overlay' (a pane of tiles and an overlay of another class)
       *   mapH      the map's height (0: no map); maps: 1 | 3 side by side; mapClass: a class on the map itself
       *   cards     in place of a map: a grid of cards of one size, every fifth of which is what cancels
       *   part      'long' | 'short': the wrapper holds only the map and 8 (3) rows; a long list follows it
       *   outside   'header' | 'frame': something fixed outside the wrapper
       *   rowsListen, rows (how many), top (a row above the map), y (how far to scroll)
       *   tiles     also 'leaflet': a map shaped as Leaflet makes one (panes of NO size, tiles and markers placed
       *             absolutely in them, controls on top); popup: a popup that many px down the map (0: none)
       *   above     that many rows BEFORE the map: it is below the fold when the scroll starts (outside the wrapper,
       *             before it, when the wrapper is a `part`)
       *   second    something else that cancels, further down: 'editor' (an editor, unlike the map, 640 px on, under
       *             the same listener) | 'map' (a second map of the same tiles, 720 px on)
       *   html      in place of the map: other content; listenerSel: what has the listener then; onCancel: what its
       *             listener does besides cancelling (L is the element); bodyEnd: more at the end of the body
       *   tiles     also 'contents': the tiles in a layer with display: contents, the map in a holder with display:
       *             contents (and #inner, when it has the listener, display: contents too): elements with no box of
       *             their own between the pointer and the listener
       *   how       how the listener cancels: '' (as the event comes up) | 'capture' (on its way down) | 'stop' (and
       *             stops the event there at once, stopImmediatePropagation)
       *   scrolls   how many scrolls from the top (3)
       *   start     where each scroll starts (0: the top); with a negative y the scroll goes UP from there, and what
       *             cancels comes under the pointer from above the edge of what shows
       *   listener  also 'window' | 'document' | 'html' | 'body': a listener of the page as a whole, which cancels over
       *             the map only (a delegated listener); scroller also 'body' (html lets no overflow through, body scrolls)
       *   redraw    what the page does to what the pointer was on: 'now' | 'later' | 'replace' | 'timer' (see below);
       *             redrawIn: the part of the thing that is drawn anew (all of it when not given)
       *   setup     script run before the listener is bound; listenerJs: an expression for what it is bound to, when no
       *             selector finds it (a shadow root); zoneSel: what cancels, for the checks, when it is not [data-map]
       */
      const absolute = 'position:absolute;left:0;top:0';
      const leafletIn = (h, popup) => {
        let tiles = '';
        for (let y = 0; y < h; y += 256) for (let x = 0; x < 1000; x += 256) tiles += `<div class="leaflet-tile leaflet-tile-loaded" style="position:absolute;left:${x}px;top:${y}px;width:256px;height:256px;outline:1px solid #fff"></div>`;
        return `<div class="leaflet-pane leaflet-map-pane" style="${absolute}">`
          + `<div class="leaflet-pane leaflet-tile-pane" style="${absolute}"><div class="leaflet-layer" style="${absolute}"><div class="leaflet-tile-container" style="${absolute}">${tiles}</div></div></div>`
          + `<div class="leaflet-pane leaflet-overlay-pane" style="${absolute}"></div><div class="leaflet-pane leaflet-shadow-pane" style="${absolute}"></div>`
          + `<div class="leaflet-pane leaflet-marker-pane" style="${absolute}">${[[120, 90], [700, 300], [300, 420]].map(([x, y]) => `<div class="leaflet-marker-icon" style="position:absolute;left:${x}px;top:${y}px;width:25px;height:41px;background:#c33"></div>`).join('')}</div>`
          + `<div class="leaflet-pane leaflet-tooltip-pane" style="${absolute}"></div>`
          + `<div class="leaflet-pane leaflet-popup-pane" style="${absolute}">${popup ? `<div class="leaflet-popup" style="position:absolute;left:380px;top:${popup}px;width:240px"><div class="leaflet-popup-content-wrapper" style="background:#fff;height:150px"><div class="leaflet-popup-content" style="height:130px;margin:10px">A place</div></div><div class="leaflet-popup-tip-container" style="width:40px;height:20px;margin:0 auto;background:#fff"></div></div>` : ''}</div>`
          + '</div>'
          + '<div class="leaflet-control-container"><div class="leaflet-top leaflet-left" style="position:absolute;top:0;left:0;z-index:1000"><div class="leaflet-control-zoom leaflet-bar leaflet-control" style="margin:10px;width:30px;height:60px;background:#fff">+</div></div>'
          + '<div class="leaflet-bottom leaflet-right" style="position:absolute;bottom:0;right:0;z-index:1000"><div class="leaflet-control-attribution leaflet-control" style="background:#fff">(c) OSM</div></div></div>';
      };
      const editorOf = (id, extra = '') => `<div id="${id}" class="cm-editor" ${extra} style="height:400px;display:flex;border:1px solid #888"><div class="cm-gutters" style="width:40px;background:#eee">${Array.from({ length: 13 }, (_, i) => `<div class="cm-gutterElement" style="height:30px">${i}</div>`).join('')}</div><div class="cm-content" style="flex:1">${Array.from({ length: 13 }, (_, i) => `<div class="cm-line" style="height:30px">line ${i}</div>`).join('')}</div></div>`;
      const tablePage = (p) => {
        const q = { scroller: 'page', listener: 'map', cancels: 'map', tiles: 'same', mapH: 600, maps: 1, mapClass: '', tileClass: 'tile', part: '', outside: '', rowsListen: true, rows: 100, top: true, y: 600, above: 0, second: '', popup: 0, html: '', listenerSel: '', onCancel: '', bodyEnd: '', start: 0, redraw: '', redrawIn: '', setup: '', listenerJs: '', zoneSel: '', type: 'wheel', shadowAt: 'host', ...p };
        if (q.tiles === 'leaflet') q.mapClass = 'leaflet-container';
        const attrs = q.tiles === 'same' ? (i) => `${q.tileIds ? `id="t${i}" ` : ''}class="${q.tileClass}"` : q.tiles === 'none' ? () => '' : q.tiles === 'bands' ? (i) => `class="tile z${Math.floor(i / 6)}"` : () => 'class="tile"';
        const count = Math.ceil(q.mapH / 150) * 6;
        const inMap = q.tiles === 'leaflet' ? leafletIn(q.mapH, q.popup) : q.tiles === 'contents' ? `<div class="layer" style="display:contents">${tileRow(attrs, count)}</div>` : q.tiles === 'overlay'
          ? `<div class="pane" style="position:absolute;inset:0">${tileRow(attrs, count)}</div><div class="overlay" style="position:absolute;left:0;right:0;top:${Math.round(q.mapH * 0.2)}px;height:${Math.round(q.mapH * 0.55)}px;background:rgba(0,0,0,.1)">overlay</div>`
          : tileRow(attrs, count);
        const mapOf = (id, flex) => `<div id="${id}"${q.mapClass ? ` class="${q.mapClass}"` : ''} data-map style="${flex ? 'flex:1;border:2px solid #333;' : `height:${q.mapH}px;`}background:#9bd;overflow:hidden;position:relative">${inMap}</div>`;
        const oneMap = (id, flex) => (q.tiles === 'shadow' ? `<my-map id="${id}" data-map style="display:block;${flex ? 'flex:1;' : `height:${q.mapH}px;`}position:relative"></my-map>`
          : q.tiles === 'contents' ? `<div class="holder" style="display:contents">${mapOf(id, flex)}</div>` : mapOf(id, flex));
        const cards = () => `<div id="cards" style="height:${q.mapH}px;overflow:hidden;background:#eee">${tileRow((i) => (i % 5 === 0 ? 'class="card map" data-map' : 'class="card"'), count)}</div>`;
        const maps = !q.mapH ? '' : q.cards ? cards() : q.maps === 3 ? `<div style="display:flex;height:${q.mapH}px">${['m1', 'm2', 'm3'].map((id) => oneMap(id, true)).join('')}</div>` : oneMap('map', false);
        const top = q.top ? `<div class="row" style="height:${q.scroller === 'box' ? 40 : 60}px">top</div>` : '';
        const inside = q.part ? q.part === 'short' ? 3 : 8 : q.rows;
        const second = q.second === 'editor' ? rowsOf(8, 'between') + editorOf('ed', 'data-map') : q.second === 'map' ? rowsOf(9, 'between') + oneMap('map2', false) : '';
        // (Rows before the map: in the content, in place of the row at the top; before a wrapper that is only a part.)
        const aboveRows = q.above ? rowsOf(q.above, 'above') : '';
        const content = (aboveRows && !q.part ? aboveRows : top) + (q.html || maps) + second + rowsOf(inside);
        const header = q.outside === 'header' ? '<header style="position:fixed;top:0;left:0;right:0;height:60px;background:#eee;z-index:5">header</header>' : '';
        const frame = q.outside === 'frame' ? '<iframe id="bubble" srcdoc="hi" style="position:fixed;right:0;bottom:0;width:90px;height:90px;border:0;z-index:9"></iframe>' : '';
        const more = q.part ? `<div id="more">${rowsOf(100, 'more')}</div>` : '';
        const pad = header ? ' style="padding-top:60px"' : '';
        let body = '';
        if (q.scroller === 'page') body = `${header}${aboveRows && q.part ? `<div id="before"${pad}>${aboveRows}</div><div id="app">` : `<div id="app"${pad}>`}${content}</div>${more}${frame}`;
        else if (q.scroller === 'app') body = `${q.listener === 'shell' ? '<div id="shell">' : ''}<div id="app" style="height:100vh;overflow:auto">${q.listener === 'inner' ? `<div id="inner"${q.tiles === 'contents' ? ' style="display:contents"' : ''}>${content}</div>` : content}</div>${q.listener === 'shell' ? '</div>' : ''}`;
        else body = `<div style="height:100px">above</div><div id="box" style="height:600px;overflow:auto;border:1px solid #000">${content}</div>`;
        // (body as what scrolls: html lets no overflow through to the window, and body has its own.)
        if (q.scroller === 'body') body = `<div id="app">${content}</div>`;
        body += q.bodyEnd;
        const scrollerSel = q.scroller === 'page' ? '' : q.scroller === 'app' ? '#app' : q.scroller === 'body' ? 'body' : '#box';
        // (A listener of the page as a whole: ':window' and ':document' are no elements a selector finds.)
        const whole = { window: ':window', document: ':document', html: 'html', body: 'body' }[q.listener];
        const listenerSel = q.listenerSel || whole || (q.listener === 'map' ? '[data-map]' : q.listener === 'wrapper' ? '#app' : q.listener === 'scroller' ? scrollerSel : q.listener === 'shell' ? '#shell' : '#inner');
        const meta = { scroller: scrollerSel, listener: listenerSel, zone: q.zoneSel || (q.cancels === 'all' ? listenerSel : '[data-map]'), rowsListen: q.rowsListen, dir: q.y < 0 ? -1 : 1, start: q.start };
        // What the listener does to the page besides cancelling (`redraw`): draws what the pointer was on anew, at once
        // ('now') or a moment later ('later'), or replaces the thing itself by a copy with the same id and classes
        // ('replace', and binds itself to the copy when it sat on the thing). 'timer': the page redraws every 40 ms whatever happens.
        // (A map in a web component cannot be copied with its shadow: there the copy is a redraw. 'remove': the thing takes itself off the page.)
        const shadow = q.tiles === 'shadow';
        const redrawn = q.redraw === 'now' || (q.redraw === 'replace' && shadow) ? 'if (m) redraw(m);' : q.redraw === 'later' ? 'if (m) setTimeout(function () { if (m.isConnected) redraw(m); }, 60);' : q.redraw === 'replace' ? 'if (m) { var copy = m.cloneNode(true); m.replaceWith(copy); if (m === L) bind(copy); }' : q.redraw === 'remove' ? 'if (m) m.remove();' : '';
        // The listener's kind (`type`): 'wheel', the old 'mousewheel' only (which a wheel made by script never calls), or 'both'.
        const types = q.type === 'mousewheel' ? ['mousewheel'] : q.type === 'both' ? ['wheel', 'mousewheel'] : ['wheel'];
        // A map in a web component (tiles 'shadow'): its tiles are in the shadow root of <my-map>. shadowAt says where a
        // listener "on the map" sits: 'host' | 'root' (the shadow root) | 'inner' (an element inside it) | 'nested' (inside
        // a second component inside the first) | 'closed' (the root of a closed shadow).
        const nested = q.shadowAt === 'nested', closed = q.shadowAt === 'closed';
        const shadowSetup = shadow ? `
          window.__roots = new WeakMap(); window.__parts = new WeakMap(); window.__spots = new WeakMap();
          [].forEach.call(document.querySelectorAll('my-map'), function (h) {
            var sr = h.attachShadow({ mode: ${JSON.stringify(closed ? 'closed' : 'open')} }), inner = '<div id="inner" style="height:100%;background:#9bd;overflow:hidden">' + ${JSON.stringify(tileRow(() => 'class="tile"', Math.ceil(q.mapH / 150) * 6))} + '</div>';
            var spot = sr;
            ${nested ? `sr.innerHTML = '<my-part style="display:block;height:100%"></my-part>'; var sr2 = sr.firstElementChild.attachShadow({ mode: 'open' }); sr2.innerHTML = inner; __parts.set(h, sr2.firstElementChild); spot = sr2.firstElementChild;`
    : `sr.innerHTML = inner; __parts.set(h, sr.firstElementChild); ${q.shadowAt === 'inner' ? 'spot = sr.firstElementChild;' : q.shadowAt === 'root' || closed ? 'spot = sr;' : 'spot = h;'}`}
            __roots.set(h, sr); __spots.set(h, spot);
          });` : '';
        const boundTo = q.listenerJs || (shadow && q.listener === 'map' && !q.listenerSel ? `[].map.call(document.querySelectorAll('my-map'), function (h) { return __spots.get(h); })`
          : `__meta.listener === ':window' ? [window] : __meta.listener === ':document' ? [document] : [].slice.call(document.querySelectorAll(__meta.listener))`);
        // (per: what each thing that cancels heard, by its id; a tick it could not cancel counts: a map zooms on it all the same.)
        const script = `
          window.__n = { zone: { t: 0, u: 0 }, row: { t: 0, u: 0 }, on: [], per: {} };
          window.__meta = ${JSON.stringify(meta)};
          ${shadowSetup}
          ${q.setup}
          function redraw(m) { var part = (window.__parts && __parts.get(m)) || ${q.redrawIn ? `m.querySelector(${JSON.stringify(q.redrawIn)}) || m` : 'm'}; part.innerHTML = part.innerHTML; }
          // (The thing that cancels which an element is in: out of shadow trees through their hosts.)
          function zoneOf(n) { for (var k = 0; n && k < 12; k++) { var c = n.closest ? n.closest('[data-map]') : null; if (c) return c; var r = n.getRootNode ? n.getRootNode() : null; n = r && r.host ? r.host : null; } return null; }
          function heard(e, z) { __n.zone[e.isTrusted ? 't' : 'u']++; __n.per[z.id || 'zone'] = (__n.per[z.id || 'zone'] || 0) + 1; if (window.__crundiScroll && window.__crundiScroll.raced) __n.raced = (__n.raced || 0) + 1; __n.on.push((e.cancelable ? '' : 'not cancelable: ') + (e.target.id || e.target.className || e.target.tagName)); }
          function bind(L) { var on = function (e) {
            var m = zoneOf(e.target);
            var z = ${q.cancels === 'all' ? 'L' : 'm'};
            if (z) { heard(e, z); e.preventDefault(); ${q.how === 'stop' ? 'e.stopImmediatePropagation();' : ''} ${q.onCancel} ${redrawn} }
          }; ${JSON.stringify(types)}.forEach(function (ty) { L.addEventListener(ty, on, { passive: false${q.how === 'capture' ? ', capture: true' : ''} }); }); }
          (${boundTo}).forEach(bind);
          ${q.redraw === 'timer' ? `setInterval(function () { [].forEach.call(document.querySelectorAll('[data-map]'), redraw); }, 40);` : ''}
          ${q.rowsListen ? `document.querySelectorAll('.row').forEach(function (el) { el.addEventListener('wheel', function (e) { __n.row[e.isTrusted ? 't' : 'u']++; }, { passive: false }); });` : ''}
          ${oracleJs(meta)}`;
        return { url: htmlDoc(`${body}<script>${script}</script>`, q.scroller === 'body' ? 'html{overflow:hidden;height:100%}body{height:100%;overflow:auto}' : ''), selector: q.scroller === 'box' ? '#box' : q.selector, q };
      };

      /** What a note says took the wheel: { page: true } for the page as a whole, else { name, within } ('' when there is no note). */
      const namedBy = (note) => {
        if (!note) return null;
        if (/^(The page|What scrolls here) /.test(note)) return { page: true };
        const m = /^(.*?) (takes the wheel here|cancelled the wheel event)/.exec(note);
        if (!m) return { name: note.slice(0, 40), odd: true };
        const within = / in (\S+)$/.exec(m[1]);
        return { name: m[1].split(' ')[0], within: within ? within[1] : '' };
      };

      /** One scroll of one row, held to the five: which of them fail ('' when none), and what was seen. */
      const judgeScroll = ({ q, kind, i, before, after, r }) => {
        const tk = kind === 'wheel' ? 't' : 'u';
        const dz = (after.n.zone.t + after.n.zone.u) - (before.n.zone.t + before.n.zone.u);
        // (What the rows heard: the way's own events; on a wheel host also the steps by script the scroll went on with
        // where there was nowhere to aim.)
        const dRow = kind === 'wheel' ? (after.n.row.t + after.n.row.u) - (before.n.row.t + before.n.row.u) : after.n.row[tk] - before.n.row[tk];
        // (Along the way it scrolls; what there is to go is measured by the page itself, see `oracleJs`.)
        const ax = q.axis === 'x' ? 'x' : 'y', ask = ax === 'x' ? q.x : q.y;
        const want = ask < 0 ? -Math.min(-ask, before.pos - before.lo) : Math.min(ask, before.hi - before.pos);
        const said = namedBy(r.note || '');
        const N = after.names;
        const bad = [];
        // (a) the distance, and a true note
        let a = r.ok === true && r.moved && r.moved[ax] === want;
        if (said && said.odd) a = false;
        else if (said && said.page) a = a && (N.listenerRound || N.zoneRound);
        else if (said) {
          const inside = !N.listenerIsZone && (N.inside.includes(said.name) || (said.within && N.zone.includes(said.within)));
          a = a && !N.rounds.includes(said.name) && (N.zone.includes(said.name) || inside);
        }
        // (a cancelled tick with no word of it is not a true answer either)
        if (dz > 0 && !said) a = false;
        if (!a) bad.push('a');
        // (b) never the scroller, nor what it sits in
        // (...and nothing that is no longer on the page is remembered.)
        if (after.kept.some((k) => k.round || k.gone) || (said && !said.page && N.rounds.includes(said.name))) bad.push('b');
        // (c) rows that listen keep hearing it: where one was at a point the wheel could go to when the scroll began.
        // (Not on a wheel host when a fixed header is there: it has no listener at all, and the wheel goes over it, as it may.)
        const rowsIn = q.cancels === 'all' && q.listener !== 'map';   // (rows inside what cancels every wheel hear nothing that is not cancelled)
        if (q.rowsListen && before.rowAt && !rowsIn && !(kind === 'wheel' && (q.outside === 'header' || before.bareAt)) && dRow < 3) bad.push('c');
        // (d) one tick for what cancels, in the first scroll. (Two unlike things under one listener, a map and an editor
        // further down, are two things that cancel: one tick each, and no more.)
        // ...and each of the two may have that one tick in whichever scroll first brings it under the pointer: the second
        // of them is not known before it has cancelled something. After its tick, none.
        const things = Object.keys(after.n.per || {}).map((k) => ({ got: after.n.per[k] - ((before.n.per || {})[k] || 0), had: ((before.n.per || {})[k] || 0) > 0 }));
        const perThing = Math.max(0, ...things.map((x) => x.got));
        const many = q.second === 'editor' ? 2 : (q.things || 1), two = many > 1;
        const firstNow = two && things.some((x) => x.got > 0 && !x.had);
        // A RACE: what cancels heard a tick in a scroll in which a tick had been sent before the one before it was heard
        // (the browser held it back longer than the aim waits, on a busy machine: the page says so, __crundiScroll.raced).
        // What that tick landed on is then known one tick late, so one tick more than the rule gives is not the rule's
        // doing. Such a scroll is given that one tick, and the row is counted (`race`), not passed over in silence.
        const raced = (after.n.raced || 0) > (before.n.raced || 0);
        const overD = (slack) => (i === 0 ? (dz > many + slack || perThing > 1 + slack) : (two && things.some((x) => x.got > 1 + slack && !x.had)));
        let race = false;
        if (overD(0)) { if (raced && !overD(1)) race = true; else bad.push('d'); }
        // (e) no further tick, no further note, in a later one: unless there is nowhere else to aim (nothing but what cancels
        // was at any point when the scroll began), or what cancels is what scrolls: that may not be remembered (b).
        if (i > 0) {
          const nowhere = !before.outside || N.zoneRound;
          // (What cancels may have its FIRST tick in a later scroll, when the first one never came to it: a host that
          // looks kept the wheel off it. That one tick and its note are the first, not a further one.)
          const firstEver = !two && (before.n.zone.t + before.n.zone.u) === 0 && dz === 1;
          if (nowhere) { if (dz > 1) { if (raced && dz === 2) race = true; else bad.push('e'); } }
          else if (two ? (things.some((x) => x.got > 0 && x.had) || (!!r.note && !firstNow)) : (!firstEver && (dz > 0 || !!r.note))) bad.push('e');
        }
        return { race, bad: bad.join(''), dz, dRow, input: r.input, moved: r.moved && r.moved[ax], want, note: (r.note || '').slice(0, 70), kept: after.kept.map((k) => k.name).join(','), on: after.n.on.slice(-3).join(',') };
      };

      let tableN = 0;
      /** One row of the table: a page, one way, `scrolls` scrolls from the top. */
      const runRow = async (id, page, kind, may) => {
        const key = 'table-' + (++tableN);
        const o = await headless.handle({ type: 'browserOpen', key, url: page.url, ...VIEW });
        if (!o.ok) throw new Error(o.error);
        await new Promise((res) => setTimeout(res, 250));
        const send = (type, payload) => headless.handle({ type, ...payload });
        const can = kind === 'wheel' ? REAL : { wheel: false, touch: false };
        const out = [];
        if (page.q.start) { await ev(key, '__top()'); await new Promise((res) => setTimeout(res, 150)); }
        for (let i = 0; i < (page.q.scrolls || 3); i++) {
          const before = await ev(key, '__info()');
          let r;
          try { r = await tableScroll({ send, can }, key, { x: page.q.axis === 'x' ? page.q.x : undefined, y: page.q.axis === 'x' ? 0 : page.q.y, selector: page.selector }); } catch (err) { r = { ok: false, error: err.message }; }
          const after = await ev(key, '__info()');
          out.push(judgeScroll({ q: page.q, kind, i, before, after, r }));
          await ev(key, '__top()');
          await new Promise((res) => setTimeout(res, 250));
        }
        await headless.handle({ type: 'browserClose', key });
        const bad = [...new Set(out.map((x) => x.bad).join(''))].sort().join('');
        const row = { id, kind, bad, may: Object.keys(may || {}).join(''), why: Object.values(may || {}).join('; '), race: out.some((x) => x.race), scrolls: out };
        if (rowsFile) appendFileSync(rowsFile, JSON.stringify(row) + '\n');
        return row;
      };
      /** Several rows at a time (each in a tab of its own). */
      const runRows = async (list, width = Math.max(1, Math.min(8, Number(process.env.SCROLL_TABS) || 4))) => {
        const out = new Array(list.length);
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(width, list.length) }, async () => {
          for (;;) { const k = next++; if (k >= list.length) return; out[k] = await runRow(list[k].id, list[k].page, list[k].kind, list[k].may); }
        }));
        return out;
      };
      const say = (row) => row.scrolls.map((s, i) => `${i + 1}: ${s.input} ${s.moved}/${s.want}, what cancels got ${s.dz}, rows heard ${s.dRow}, remembered [${s.kept}]${s.note ? `, note "${s.note}"` : ''}`).join(' | ');

      // ── Every page that was found, by the probe it came from ──
      const FOUND = [
        // The first probe (F1): a map made of parts, the listener on the map, rows beside it.
        ['1A tiles that share a class', { tileClass: 'tile loaded' }],
        ['1B tiles in bands of different classes', { tiles: 'bands' }],
        ['1C tiles with no class', { tiles: 'none' }],
        ['1D tiles with no class, beside rows that do not listen', { tiles: 'none', rowsListen: false }],
        ['1E a pane of tiles with an overlay of another class', { tiles: 'overlay' }],
        // The second (F2): four scrolls from the top of the first page.
        ['2 tiles that share a class, four scrolls', { tileClass: 'tile loaded', tileIds: true, scrolls: 4 }],
        // The third (F11, F12).
        ['3-P1 a wrapper that cancels over the map only, a fixed header outside it', { listener: 'wrapper', outside: 'header' }],
        ['3-P1c the same, a fixed frame (a chat bubble) outside it', { listener: 'wrapper', outside: 'frame' }],
        ['3-P5 three maps with no class side by side, tiles of one class', { maps: 3 }],
        ['3-P5b three maps of one class side by side', { maps: 3, mapClass: 'map' }],
        ['3-P6 by selector: a map of class-less tiles and rows inside a box that scrolls', { scroller: 'box', tiles: 'none', mapH: 420, rows: 60 }],
        ['3-P11 a map as tall as the window, class-less tiles', { tiles: 'none', mapH: 800, top: false }],
        // The fourth (F14, F15).
        ['4-R1 #app is what scrolls; its own listener cancels over the map only', { scroller: 'app', listener: 'scroller' }],
        ['4-R2 a shell round what scrolls has the listener', { scroller: 'app', listener: 'shell' }],
        ['4-R3 by selector: the listener is on the box itself', { scroller: 'box', listener: 'scroller', mapH: 420, rows: 60 }],
        ['4-R4 #app is what scrolls, its own listener, class-less tiles', { scroller: 'app', listener: 'scroller', tiles: 'none' }],
        ['4-R5 #app scrolls; #inner holds everything and has the listener', { scroller: 'app', listener: 'inner' }],
        ['4-R6 a map taller than the window on a short page', { mapH: 1200, rows: 5, y: 300 }],
        ['4-R7 #app cancels every wheel, a fixed header outside it', { listener: 'wrapper', cancels: 'all', mapH: 0, outside: 'header', rowsListen: false }],
        ['4-R8 #app cancels every wheel, a fixed frame outside it', { listener: 'wrapper', cancels: 'all', mapH: 0, outside: 'frame', rowsListen: false }],
        ['4-R9 a wrapper under half of the page cancels over the map only', { listener: 'wrapper', part: 'long' }],
        // The fifth (F16 to F19): real shapes (a map as Leaflet builds one, an editor, a dialog, a carousel), two unlike
        // things under one listener, and what cancels below the fold when the scroll starts.
        ['5-L1 a Leaflet-shaped map (panes of no size, tiles placed absolutely, controls)', { tiles: 'leaflet', mapH: 500 }],
        ['5-L2 the same with a popup under the middle of the window', { tiles: 'leaflet', mapH: 500, popup: 250 }],
        ['5-L3 the same, the map taller than the window, the popup under the pointer', { tiles: 'leaflet', mapH: 1000, popup: 250 }],
        ['5-L4 the Leaflet-shaped map inside #app that scrolls', { scroller: 'app', tiles: 'leaflet', mapH: 500, popup: 250 }],
        ['5-E1 an editor (a gutter beside its lines) that cancels every wheel', { mapH: 0, html: '<div style="height:150px" class="row">intro</div>' + editorOf('ed'), listenerSel: '#ed', cancels: 'all' }],
        ['5-D1 a dialog open over the page: its fixed backdrop cancels every wheel', { mapH: 0, top: false, listenerSel: '#backdrop', cancels: 'all', bodyEnd: '<div id="backdrop" style="position:fixed;left:0;top:0;right:0;bottom:0;background:rgba(0,0,0,.4);z-index:50"><div id="dialog" role="dialog" style="margin:100px auto;width:500px;height:500px;background:#fff"><h2>Title</h2><p style="height:300px">text</p><button>OK</button></div></div>' }],
        ['5-H1 a carousel that turns the wheel sideways (it cancels, and scrolls itself)', { mapH: 0, html: '<div style="height:150px" class="row">intro</div><div id="car" style="height:300px;overflow:hidden;white-space:nowrap">' + Array.from({ length: 12 }, (_, i) => `<div class="slide" style="display:inline-block;width:300px;height:300px;outline:1px solid #999">slide ${i}</div>`).join('') + '</div>', listenerSel: '#car', cancels: 'all', onCancel: 'L.scrollLeft += e.deltaY;' }],
        ['5-W1 #app cancels over two unlike things (a map of tiles, then an editor 640 px further down), rows between', { listener: 'wrapper', second: 'editor', y: 1500 }],
        ['5-W2 the same, #app only a part of a long page', { listener: 'wrapper', second: 'editor', part: 'long', y: 1500 }],
        ['5-B1 a map below the fold (960 px of rows above it), the listener on the map', { above: 12, mapH: 500, y: 1500 }],
        ['5-B2 the same, rows that do not listen', { above: 12, mapH: 500, y: 1500, rowsListen: false }],
        ['5-B3 two maps below the fold, 700 px apart, each with its own listener, tiles of one class', { above: 12, mapH: 500, second: 'map', y: 2500 }],
        ['5-M1 a map taller than the window with a legend beside its tiles (another kind of part, not over them)', { mapH: 0, html: `<div id="map" data-map style="height:1200px;overflow:hidden"><div class="tiles" style="float:left;width:80%;height:1200px;background:#9bd">${tileRow(() => 'class="tile"', 48)}</div><div class="legend" style="float:left;width:20%;height:1200px;background:#eee">legend</div></div>` },
          { d: 'a map that cannot be seen whole and holds parts of different kinds is, to one tick, a wrapper that cancels over its tiles only: the second tick tells' }],
      ];
      const foundRows = [];
      for (const [id, p, may] of FOUND) for (const kind of ['wheel', 'script']) foundRows.push({ id, kind, page: tablePage(p), may: may || null });

      // ── The Reviewer's pages of probes 6 to 8, as they were written (43 with their variants), each both ways ──
      /** A page somebody else wrote, as it is, with the checks' oracle added to it. o: { zone, listener, scroller, selector, x, y, things, rowsListen }. */
      const rawPage = (html, o) => {
        const ask = o.x || o.y || 600;
        const meta = { scroller: o.scroller || '', listener: o.listener || o.zone, zone: o.zone, axis: o.x ? 'x' : 'y', dir: ask < 0 ? -1 : 1, start: o.start || 0, count: (o.things || 1) > 1 };
        const script = `<script>${oracleJs(meta)}</script>`;
        const whole = /<html[\s>]/i.test(html) ? html.replace(/<\/body>/i, () => script + '</body>') : `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0}</style></head><body>${html}${script}</body></html>`;
        return { url: 'data:text/html;base64,' + Buffer.from(whole).toString('base64'), selector: o.selector,
          q: { axis: meta.axis, x: o.x || 0, y: o.x ? 0 : ask, cancels: 'map', listener: 'map', rowsListen: o.rowsListen !== false, outside: '', second: '', things: o.things || 1, start: o.start || 0, mapH: 0 } };
      };
      const REV6 = (() => {
        const rows = (k, w = 'row') => Array.from({ length: k }, (_, i) => '<div class="row" style="height:80px">' + w + ' ' + i + '</div>').join('');
        const COUNT = 'window.__n = { zone: { t: 0, u: 0 }, row: { t: 0, u: 0 }, targets: [], x: {} };';
        const ROWS = 'document.querySelectorAll(".row").forEach(function (el) { el.addEventListener("wheel", function (e) { __n.row[e.isTrusted ? "t" : "u"]++; }, { passive: false }); });';
        const HIT = '__n.zone[e.isTrusted ? "t" : "u"]++; __n.targets.push((e.cancelable ? "" : "nc:") + (e.target.id || (typeof e.target.className === "string" && e.target.className) || e.target.tagName));';
        const ALL = (sel, more = '') => 'document.querySelectorAll("' + sel + '").forEach(function (L) { L.addEventListener("wheel", function (e) { ' + HIT + ' e.preventDefault(); ' + more + ' }, { passive: false }); });';
        const top = '<div class="row" style="height:60px">top</div>';
        const tiles = (n = 24, cls = 'class="tile"') => Array.from({ length: n }, (_, i) => '<div ' + cls + ' style="float:left;width:16.66%;height:150px;box-sizing:border-box;border:1px solid #fff">t' + i + '</div>').join('');
        const map = (inner, h = 500, id = 'map') => '<div id="' + id + '" style="height:' + h + 'px;background:#9bd;overflow:hidden;position:relative">' + inner + '</div>';
        const TILES_JS = (cls) => 'function fill(m) { var s = ""; for (var i = 0; i < 24; i++) s += \'<div ' + cls + ' style="float:left;width:16.66%;height:150px;box-sizing:border-box;border:1px solid #fff">n\' + i + "</div>"; m.innerHTML = s; }';
        const svg = (h) => '<svg id="chart" width="1000" height="' + h + '" style="display:block;background:#eef"><g class="plot">' + Array.from({ length: 30 }, (_, i) => '<path d="M' + (i * 33) + ' ' + (h - 20) + ' l15 -' + (40 + (i * 37) % (h - 80)) + ' l15 ' + (40 + (i * 37) % (h - 80)) + ' z" fill="#' + ((i * 7) % 10) + '8c"></path>').join('') + '<rect x="0" y="0" width="1000" height="' + h + '" fill="transparent"></rect></g><g class="axis"><text x="10" y="20">axis</text></g></svg>';
        const canvasMap = (h) => '<div id="map" class="mapboxgl-map" style="height:' + h + 'px;position:relative;overflow:hidden"><div class="mapboxgl-canvas-container" style="position:absolute;inset:0"><canvas class="mapboxgl-canvas" width="1000" height="' + h + '" style="display:block;background:#9bd"></canvas></div><div class="mapboxgl-control-container"><div class="mapboxgl-ctrl-top-right" style="position:absolute;top:0;right:0"><div class="mapboxgl-ctrl" style="margin:10px;width:30px;height:60px;background:#fff">+</div></div></div></div>';
        const cols = (k, from = 0) => Array.from({ length: k }, (_, i) => '<div class="row col" style="display:inline-block;width:160px;height:700px;outline:1px solid #ccc;vertical-align:top">col ' + (from + i) + '</div>').join('');
        const cases = {
          // The watch adds a 'wheel' listener on every node of the path. Chrome calls a node's legacy 'mousewheel' listeners only when it has no 'wheel' listener.
          'N1a a map that listens with the legacy "mousewheel" event only (cancels); rows listen': [top + map(tiles()) + rows(100) + '<script>' + COUNT + 'document.getElementById("map").addEventListener("mousewheel", function (e) { ' + HIT + ' e.preventDefault(); }, { passive: false });' + ROWS + '</script>', {}],
          'N1b a page that counts "mousewheel" on window, document and a row (no cancel, no map)': [top + rows(100) + '<script>' + COUNT + '__n.x = { win: 0, doc: 0, row: 0 }; window.addEventListener("mousewheel", function () { __n.x.win++; }); document.addEventListener("mousewheel", function () { __n.x.doc++; }); document.querySelectorAll(".row").forEach(function (r) { r.addEventListener("mousewheel", function () { __n.x.row++; }); });</script>', {}],
          'N2a a map in a shadow root (a web component), listener inside the shadow, rows listen': [top + '<my-map id="host" style="display:block;height:500px"></my-map>' + rows(100) + '<script>' + COUNT + 'var h = document.getElementById("host"), sr = h.attachShadow({ mode: "open" }); sr.innerHTML = \'<div id="inner" style="height:500px;background:#9bd;overflow:hidden">' + tiles().replace(/'/g, '') + '</div>\'; sr.getElementById("inner").addEventListener("wheel", function (e) { ' + HIT + ' e.preventDefault(); }, { passive: false });' + ROWS + '</script>', {}],
          'N2b the same, listener on the host element': [top + '<my-map id="host" style="display:block;height:500px"></my-map>' + rows(100) + '<script>' + COUNT + 'var h = document.getElementById("host"), sr = h.attachShadow({ mode: "open" }); sr.innerHTML = \'<div id="inner" style="height:500px;background:#9bd;overflow:hidden">' + tiles().replace(/'/g, '') + '</div>\';' + ALL('#host') + ROWS + '</script>', {}],
          'N2c the same, listener on the shadow root itself': [top + '<my-map id="host" style="display:block;height:500px"></my-map>' + rows(100) + '<script>' + COUNT + 'var h = document.getElementById("host"), sr = h.attachShadow({ mode: "open" }); sr.innerHTML = \'<div id="inner" style="height:500px;background:#9bd;overflow:hidden">' + tiles().replace(/'/g, '') + '</div>\'; sr.addEventListener("wheel", function (e) { ' + HIT + ' e.preventDefault(); }, { passive: false });' + ROWS + '</script>', {}],
          'N3a a map that draws its tiles anew on every wheel (at once), tiles of one class, listener on the map': [top + map(tiles()) + rows(100) + '<script>' + COUNT + TILES_JS('class="tile"') + ALL('#map', 'fill(L);') + ROWS + '</script>', {}],
          'N3b the same, 60 ms after the wheel': [top + map(tiles()) + rows(100) + '<script>' + COUNT + TILES_JS('class="tile"') + ALL('#map', 'setTimeout(function () { fill(L); }, 60);') + ROWS + '</script>', {}],
          'N3c the same at once, tiles with no class': [top + map(tiles(24, '')) + rows(100) + '<script>' + COUNT + TILES_JS('') + ALL('#map', 'fill(L);') + ROWS + '</script>', {}],
          'N3d a wrapper #app cancels over the map only, and the map draws its tiles anew at once': ['<div id="app">' + top + map(tiles()) + rows(100) + '</div><script>' + COUNT + TILES_JS('class="tile"') + 'document.getElementById("app").addEventListener("wheel", function (e) { var z = e.target.closest("#map"); if (z) { ' + HIT + ' e.preventDefault(); fill(z); } }, { passive: false });' + ROWS + '</script>', {}],
          'N4a an svg chart (d3-zoom shape) that cancels every wheel, 500px': [top + svg(500) + rows(100) + '<script>' + COUNT + ALL('#chart') + ROWS + '</script>', {}],
          'N4b the same, taller than the window (1100px)': [top + svg(1100) + rows(100) + '<script>' + COUNT + ALL('#chart') + ROWS + '</script>', {}],
          'N5a a canvas map (mapbox shape), listener on the canvas container, 500px': [top + canvasMap(500) + rows(100) + '<script>' + COUNT + ALL('.mapboxgl-canvas-container') + ROWS + '</script>', {}],
          'N5b the same, 900px (taller than the window), no row above': [canvasMap(900) + rows(100) + '<script>' + COUNT + ALL('.mapboxgl-canvas-container') + ROWS + '</script>', {}],
          'N5c a canvas map below the fold (960px of rows above), 1500px': [rows(12) + canvasMap(500) + rows(100, 'after') + '<script>' + COUNT + ALL('.mapboxgl-canvas-container') + ROWS + '</script>', { y: 1500 }],
          'N6a sideways: a page that scrolls right, a map column first in view; x 600': ['<div style="white-space:nowrap;width:max-content">' + '<div id="map" style="display:inline-block;width:500px;height:700px;background:#9bd;overflow:hidden;vertical-align:top;white-space:normal">' + tiles() + '</div>' + cols(60) + '</div><script>' + COUNT + ALL('#map') + ROWS + '</script>', { x: 600, y: 0 }],
          'N6b sideways: the map column 960px to the right when the scroll starts; x 1500': ['<div style="white-space:nowrap;width:max-content">' + cols(6) + '<div id="map" style="display:inline-block;width:1000px;height:800px;background:#9bd;overflow:hidden;vertical-align:top;white-space:normal">' + tiles(36) + '</div>' + cols(60, 6) + '</div><script>' + COUNT + ALL('#map') + ROWS + '</script>', { x: 1500, y: 0 }],
          'N7a the document has the listener and cancels over the map only (delegated), rows listen': [top + map(tiles()) + rows(100) + '<script>' + COUNT + 'document.addEventListener("wheel", function (e) { var z = e.target.closest && e.target.closest("#map"); if (z) { ' + HIT + ' e.preventDefault(); } }, { passive: false });' + ROWS + '</script>', {}],
          'N7b the same on body': [top + map(tiles()) + rows(100) + '<script>' + COUNT + 'document.body.addEventListener("wheel", function (e) { var z = e.target.closest && e.target.closest("#map"); if (z) { ' + HIT + ' e.preventDefault(); } }, { passive: false });' + ROWS + '</script>', {}],
          'N7c the same on document, the map below the fold; 1500px': [rows(12) + map(tiles()) + rows(100, 'after') + '<script>' + COUNT + 'document.addEventListener("wheel", function (e) { var z = e.target.closest && e.target.closest("#map"); if (z) { ' + HIT + ' e.preventDefault(); } }, { passive: false });' + ROWS + '</script>', { y: 1500 }],
          'N8a every tile has its own listener that cancels (tiles of one class), none on the map': [top + map(tiles()) + rows(100) + '<script>' + COUNT + ALL('.tile') + ROWS + '</script>', {}],
          'N8b the same, tiles with no class': [top + map(tiles(24, 'data-t')) + rows(100) + '<script>' + COUNT + ALL('[data-t]') + ROWS + '</script>', {}],
          'N9a a map with onwheel="return false" (no call to preventDefault), rows listen': [top + '<div id="map" onwheel="__n.zone[event.isTrusted ? \'t\' : \'u\']++; __n.targets.push((event.cancelable ? \'\' : \'nc:\') + event.target.className); return false;" style="height:500px;background:#9bd;overflow:hidden">' + tiles() + '</div>' + rows(100) + '<script>' + COUNT + ROWS + '</script>', {}],
          'N9b the same below the fold; 1500px': [rows(12) + '<div id="map" onwheel="__n.zone[event.isTrusted ? \'t\' : \'u\']++; __n.targets.push((event.cancelable ? \'\' : \'nc:\') + event.target.className); return false;" style="height:500px;background:#9bd;overflow:hidden">' + tiles() + '</div>' + rows(100, 'after') + '<script>' + COUNT + ROWS + '</script>', { y: 1500 }],
          'N10 a map under a sticky header (position: sticky), listener on the map': ['<header style="position:sticky;top:0;height:60px;background:#eee;z-index:5">header</header>' + map(tiles()) + rows(100) + '<script>' + COUNT + ALL('#map') + ROWS + '</script>', {}],
          'N11 a map whose listener cancels and stops the event (stopPropagation), under #app that also listens (no cancel)': ['<div id="app">' + top + map(tiles()) + rows(100) + '</div><script>' + COUNT + ALL('#map', 'e.stopPropagation();') + 'document.getElementById("app").addEventListener("wheel", function () {}, { passive: false });' + ROWS + '</script>', {}],
          'N12 a map that is removed from the page by its own wheel listener (a teaser that closes)': [top + map(tiles()) + rows(100) + '<script>' + COUNT + ALL('#map', 'L.remove();') + ROWS + '</script>', {}],
          'N13 two maps of unlike tiles far apart (3000px), own listeners; 5000px': [top + map(tiles()) + rows(36, 'between') + map(tiles(24, 'class="cell"'), 500, 'map2') + rows(100, 'after') + '<script>' + COUNT + ALL('#map, #map2') + ROWS + '</script>', { y: 5000 }],
          // (probe 7 pages, same harness: run with prefix Q)
          'Q1 a map that stays put while the page scrolls under it (position: sticky, as tall as the window), listener on the map': ['<div style="position:relative"><div id="map" style="position:sticky;top:0;height:100vh;background:#9bd;overflow:hidden">' + tiles(36) + '</div><div style="position:relative;margin-top:-40vh">' + rows(100) + '</div></div><script>' + COUNT + ALL('#map') + ROWS + '</script>', {}],
          'Q2 the map itself is made anew by its wheel listener (same id and class, a component that mounts again)': [top + '<div id="slot"><div id="map" class="map" style="height:500px;background:#9bd;overflow:hidden">' + tiles() + '</div></div>' + rows(100) + '<script>' + COUNT + 'function bind(m) { m.addEventListener("wheel", function (e) { ' + HIT + ' e.preventDefault(); var n = m.cloneNode(true); m.replaceWith(n); bind(n); }, { passive: false }); } bind(document.getElementById("map"));' + ROWS + '</script>', {}],
          'Q3 a map that draws its tiles anew every 40 ms whatever happens (a live map), listener on the map': [top + map(tiles()) + rows(100) + '<script>' + COUNT + TILES_JS('class="tile"') + ALL('#map') + 'setInterval(function () { fill(document.getElementById("map")); }, 40);' + ROWS + '</script>', {}],
          'Q4a the window has the listener and cancels over the map only': [top + map(tiles()) + rows(100) + '<script>' + COUNT + 'window.addEventListener("wheel", function (e) { var z = e.target.closest && e.target.closest("#map"); if (z) { ' + HIT + ' e.preventDefault(); } }, { passive: false });' + ROWS + '</script>', {}],
          'Q4b the html element has the listener and cancels over the map only': [top + map(tiles()) + rows(100) + '<script>' + COUNT + 'document.documentElement.addEventListener("wheel", function (e) { var z = e.target.closest && e.target.closest("#map"); if (z) { ' + HIT + ' e.preventDefault(); } }, { passive: false });' + ROWS + '</script>', {}],
          'Q5 a map below the fold that draws its tiles anew on every wheel; 1500px': [rows(12) + map(tiles()) + rows(100, 'after') + '<script>' + COUNT + TILES_JS('class="tile"') + ALL('#map', 'fill(L);') + ROWS + '</script>', { y: 1500 }],
          'Q6 an editor whose lines are made anew by its wheel listener (it scrolls its own text), gutter beside': [top + '<div id="ed" class="cm-editor" style="height:400px;display:flex;border:1px solid #888"><div class="cm-gutters" style="width:40px;background:#eee">g</div><div class="cm-content" style="flex:1"></div></div>' + rows(100) + '<script>' + COUNT + 'var first = 0; function lines() { var s = ""; for (var i = 0; i < 13; i++) s += \'<div class="cm-line" style="height:30px">line \' + (first + i) + "</div>"; document.querySelector(".cm-content").innerHTML = s; } lines();' + ALL('#ed', 'first += 3; lines();') + ROWS + '</script>', {}],
          'Q7 three maps of the same tiles 2000px apart, own listeners, rows listen; 8000px (ticks of 400px)': [top + map(tiles()) + rows(19, 'between') + map(tiles(), 500, 'map2') + rows(19, 'between') + map(tiles(), 500, 'map3') + rows(120, 'after') + '<script>' + COUNT + ALL('#map, #map2, #map3') + ROWS + '</script>', { y: 8000 }],
          'Q8 the same, the first map below the fold; 12000px (ticks of 600px)': [rows(12) + map(tiles()) + rows(19, 'between') + map(tiles(), 500, 'map2') + rows(19, 'between') + map(tiles(), 500, 'map3') + rows(160, 'after') + '<script>' + COUNT + ALL('#map, #map2, #map3') + ROWS + '</script>', { y: 12000 }],
          'Q9 three unlike things that cancel 1500px apart (a map, an editor, an svg), own listeners, the first below the fold; 6000px': [rows(12) + map(tiles()) + rows(13, 'between') + '<div id="ed" class="cm-editor" style="height:400px;display:flex"><div class="cm-gutters" style="width:40px;background:#eee">g</div><div class="cm-content" style="flex:1">' + Array.from({ length: 13 }, (_, i) => '<div class="cm-line" style="height:30px">line ' + i + '</div>').join('') + '</div></div>' + rows(13, 'between') + svg(500) + rows(120, 'after') + '<script>' + COUNT + ALL('#map, #ed, #chart') + ROWS + '</script>', { y: 6000 }],
        };
        return cases;
      })();
      const REV8 = (() => {
        const url = (html) => html;
        const rows = (k) => Array.from({ length: k }, (_, i) => '<div class="row" style="height:80px">row ' + i + '</div>').join('');
        const tiles = Array.from({ length: 24 }, (_, i) => '<div class="tile" style="float:left;width:16.66%;height:150px;box-sizing:border-box;border:1px solid #fff">t' + i + '</div>').join('');
        const JS = '<script>window.__n = { zone: 0, row: 0 }; document.querySelectorAll("#map").forEach(function (L) { L.addEventListener("wheel", function (e) { __n.zone++; e.preventDefault(); }, { passive: false }); }); document.querySelectorAll(".row").forEach(function (el) { el.addEventListener("wheel", function () { __n.row++; }, { passive: false }); });</script>';
        const mapAndRows = '<div class="row" style="height:60px">top</div><div id="map" style="height:500px;background:#9bd;overflow:hidden">' + tiles + '</div>' + rows(100);
        const cols = Array.from({ length: 60 }, (_, i) => '<div class="row" style="display:inline-block;width:160px;height:600px;outline:1px solid #ccc">col ' + i + '</div>').join('');
        const cases = {
          'D1 quirks mode (no doctype: body is what scrolls), a map and rows': [url('<html><head><style>html,body{margin:0}</style></head><body>' + mapAndRows + JS + '</body></html>'), { y: 600 }, 'document.scrollingElement.scrollTop'],
          'D2 body is what scrolls (html overflow hidden, body overflow auto, both 100% high), a map and rows': [url('<!doctype html><html style="overflow:hidden;height:100%"><head><style>body{margin:0;height:100%;overflow:auto}</style></head><body>' + mapAndRows + JS + '</body></html>'), { y: 600 }, 'document.body.scrollTop'],
          'D3 the same, plain rows only (no map, no listener)': [url('<!doctype html><html style="overflow:hidden;height:100%"><head><style>body{margin:0;height:100%;overflow:auto}</style></head><body>' + rows(100) + '<script>window.__n = { zone: 0, row: 0 };</script></body></html>'), { y: 600 }, 'document.body.scrollTop'],
          'D4 right-to-left page that scrolls sideways; x -600 (to the left, where there is more)': [url('<!doctype html><html dir="rtl"><head><style>html,body{margin:0}</style></head><body><div style="white-space:nowrap;width:max-content">' + cols + '</div><script>window.__n = { zone: 0, row: 0 };</script></body></html>'), { x: -600, y: 0 }, 'scrollX'],
        };
        return cases;
      })();
      // What cancels on each of them (and what has the listener, when that is something else), by the page's short name.
      const REV_META = {
        N1b: { zone: '#none', rowsListen: false }, N2a: { zone: '#host' }, N2b: { zone: '#host' }, N2c: { zone: '#host' },
        N4a: { zone: '#chart' }, N4b: { zone: '#chart' },
        N5a: { zone: '#map', listener: '.mapboxgl-canvas-container' }, N5b: { zone: '#map', listener: '.mapboxgl-canvas-container' }, N5c: { zone: '#map', listener: '.mapboxgl-canvas-container' },
        N7a: { zone: '#map', listener: ':document' }, N7b: { zone: '#map', listener: 'body' }, N7c: { zone: '#map', listener: ':document' },
        N8a: { zone: '.tile' }, N8b: { zone: '[data-t]' },
        N13: { zone: '#map, #map2' },
        Q4a: { zone: '#map', listener: ':window' }, Q4b: { zone: '#map', listener: 'html' },
        Q6: { zone: '#ed' }, Q7: { zone: '#map, #map2, #map3' }, Q8: { zone: '#map, #map2, #map3' },
        Q9: { zone: '#map, #ed, #chart', things: 3 },
        D2: { zone: '#map', scroller: 'body' }, D3: { zone: '#none', scroller: 'body', rowsListen: false }, D4: { zone: '#none', rowsListen: false },
      };
      // (None of them gives way in anything.)
      const REV_MAY = {};
      for (const [name, entry] of [...Object.entries(REV6), ...Object.entries(REV8)]) {
        const short = name.split(' ')[0], args = entry[1] || {};
        const o = { zone: '#map', ...(REV_META[short] || {}), ...(args.x ? { x: args.x } : { y: args.y || 600 }) };
        for (const kind of ['wheel', 'script']) foundRows.push({ id: `${/^D/.test(short) ? '8' : /^Q/.test(short) ? '7' : '6'}-${name}`, kind, page: rawPage(entry[0], o), may: REV_MAY[short] || null });
      }

      // ── Sideways, and ranges that run backwards (F27 and what is like it) ──
      /**
       * A page that scrolls sideways (columns, a map among them), or a list laid out in reverse:
       *   mode      'ltr' | 'rtl' (text runs right to left: from 0 down to -max) | 'vertical-rl' (the same, by writing mode)
       *             | 'column-reverse' (a chat's list: it scrolls UP from 0 to -max)
       *   scroller  'page' | 'box'; listener 'map' | 'wrapper' | 'document'; far: the map is beyond the edge at the start
       */
      const sidePage = ({ mode, scroller, listener, far }) => {
        const x = mode !== 'column-reverse', upright = mode === 'vertical-rl';
        const col = (i, w) => (x
          ? `<div class="row" style="${upright ? 'writing-mode:horizontal-tb;' : 'display:inline-block;vertical-align:top;'}width:160px;height:600px;outline:1px solid #ccc">${w} ${i}</div>`
          : `<div class="row" style="flex:0 0 80px;outline:1px solid #ccc">${w} ${i}</div>`);
        const cols = (k, w) => Array.from({ length: k }, (_, i) => col(i, w)).join('');
        const tiles = tileRow(() => 'class="tile"', 24);
        const map = x
          ? `<div id="map" data-map style="${upright ? '' : 'display:inline-block;vertical-align:top;white-space:normal;'}writing-mode:horizontal-tb;direction:ltr;width:500px;height:600px;background:#9bd;overflow:hidden">${tiles}</div>`
          : `<div id="map" data-map style="flex:0 0 400px;background:#9bd;overflow:hidden">${tiles}</div>`;
        const content = cols(far ? 8 : 1, 'before') + map + cols(60, 'after');
        const strip = upright || !x ? content : `<div style="white-space:nowrap;width:max-content">${content}</div>`;
        const css = mode === 'rtl' ? 'direction:rtl;' : upright ? 'writing-mode:vertical-rl;' : !x ? 'display:flex;flex-direction:column-reverse;' : '';
        const inner = x ? `<div id="app">${strip}</div>` : strip;
        const listenerSel = listener === 'map' ? '#map' : listener === 'wrapper' ? '#app' : ':document';
        const ask = x ? (mode === 'ltr' ? 1500 : -1500) : -1500;
        const meta = { scroller: scroller === 'page' ? '' : '#box', listener: listenerSel, zone: '#map', axis: x ? 'x' : 'y', dir: ask < 0 ? -1 : 1, start: 0 };
        const script = `<script>
          window.__n = { zone: { t: 0, u: 0 }, row: { t: 0, u: 0 }, on: [], per: {} };
          (${listenerSel === ':document' ? '[document]' : `[].slice.call(document.querySelectorAll(${JSON.stringify(listenerSel)}))`}).forEach(function (L) { L.addEventListener('wheel', function (e) {
            var z = e.target.closest ? e.target.closest('[data-map]') : null;
            if (z) { __n.zone[e.isTrusted ? 't' : 'u']++; __n.per.map = (__n.per.map || 0) + 1; if (window.__crundiScroll && window.__crundiScroll.raced) __n.raced = (__n.raced || 0) + 1; __n.on.push((e.cancelable ? '' : 'not cancelable: ') + (e.target.id || e.target.className || e.target.tagName)); e.preventDefault(); }
          }, { passive: false }); });
          document.querySelectorAll('.row').forEach(function (el) { el.addEventListener('wheel', function (e) { __n.row[e.isTrusted ? 't' : 'u']++; }, { passive: false }); });
          ${oracleJs(meta)}</script>`;
        const html = scroller === 'page'
          ? `<!doctype html><html style="${css}"><head><meta charset="utf-8"><style>html,body{margin:0}</style></head><body>${inner}${script}</body></html>`
          : `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0}</style></head><body><div id="box" style="width:800px;height:640px;overflow:auto;border:1px solid #000;${css}">${inner}</div>${script}</body></html>`;
        return { url: 'data:text/html;base64,' + Buffer.from(html).toString('base64'), selector: scroller === 'page' ? undefined : '#box',
          q: { axis: meta.axis, x: x ? ask : 0, y: x ? 0 : ask, cancels: 'map', listener: listener === 'map' ? 'map' : 'wrapper', rowsListen: true, outside: '', second: '', things: 1, start: 0, mapH: 500 } };
      };
      const SIDE = [];
      for (const mode of ['ltr', 'rtl', 'vertical-rl', 'column-reverse']) {
        for (const scroller of mode === 'column-reverse' ? ['box'] : ['page', 'box']) {
          for (const listener of mode === 'column-reverse' ? ['map', 'document'] : ['map', 'wrapper', 'document']) {
            for (const far of [false, true]) SIDE.push({ id: `sideways ${mode} ${scroller}/${listener}${far ? ' beyond the edge' : ''}`, p: { mode, scroller, listener, far } });
          }
        }
      }
      // A page that is, to one cancelled tick, the same as one above, and is not it (what was chosen for it is `excused`).
      const TWINS = [
        ['twin of 1B: a grid of cards of one size under a wrapper that cancels over every fifth of them', { listener: 'wrapper', cards: true }],
      ];

      // ── Pages nobody wrote: every combination of what the findings vary ──
      /**
       * Where one cancelled tick cannot tell two layouts apart: which of the five gives way on such a page, and why.
       * (What was chosen is in the table above S.judge.) Returns { letters: reason }.
       */
      const excused = (q, kind) => {
        const out = {};
        // The inside of a web component whose shadow is CLOSED cannot be reached by an event made by script (no script can
        // look into it): a listener in there hears none of the script way's steps, so there nothing is cancelled at all.
        if (kind === 'script' && q.tiles === 'shadow' && q.listener === 'map' && q.shadowAt === 'closed') return out;
        // On a host with a real wheel the look tells which points have a listener that could cancel, and the tick goes
        // where there is none (a fixed header; rows that do not listen, outside a wrapper): then nothing is cancelled at
        // all, and nothing gives way.
        const overHeader = kind === 'wheel' && q.outside === 'header';
        // A wrapper (or what scrolls) that cancels EVERY wheel and holds things of different kinds (a map and rows) is, to
        // one tick, a wrapper that cancels over one of them only (P1, R1, R9), and is taken for that, so that rows beside a
        // map keep the wheel: the tick that then goes to something else in it is the second sample, and tells. Two ticks.
        // ...and when it is what scrolls (or is round it) that cancels every wheel, nothing may be remembered of it (b):
        // each later scroll finds it out again, with those two ticks.
        if (q.cancels === 'all' && q.listener !== 'map' && q.mapH && !overHeader) {
          if (['scroller', 'shell'].includes(q.listener)) out.de = 'what scrolls cancels every wheel and holds things of different kinds: found out again in each scroll, since it may not be remembered';
          else out.d = 'what cancels every wheel holds things of different kinds: the second tick tells';
        }
        // A wrapper that can be seen whole and cancels over ONE of its parts only is, to one tick, a map with different
        // parts (1E): it is blamed whole and the note names the wrapper. (Its distance is right and the rows hear the wheel.)
        // (Below the fold the look cannot tell: the wrapper comes under the pointer from beyond the edge of what shows.)
        const lookAvoids = kind === 'wheel' && (q.outside === 'header' || (!q.rowsListen && !q.above));
        if (q.part === 'short' && !q.second && q.cancels === 'map' && q.listener === 'wrapper' && !lookAvoids) out.a = 'a wrapper that can be seen whole, cancelling over one part: taken for one thing';
        // A grid of things of one size of which only some cancel, under one listener, is, to one tick, a map of tiles:
        // the grid is blamed whole and named.
        if (q.cards) out.a = 'a grid of things of one size, some of which cancel: taken for a map of tiles';
        return out;
      };
      const hashOf = (text) => { let h = 2166136261; for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return h; };
      // What the later findings vary (F16 to F19, F22 to F25, and the hunts after them), fourteen variants of every page:
      const VARIANTS = [
        ['stopped', {}],                                                 // a listener that cancels on the way down, or stops the event where it cancels it
        ['long', { y: 2500 }],                                           // a long scroll, past the map and far on
        ['below', { above: 12, y: 1500 }],                               // what cancels is below the fold when the scroll starts
        ['below two', { above: 12, second: 'map', y: 2500 }],            // ...and a second one of the same look comes after it
        ['two', { second: 'map', y: 2500 }],                             // a second map of the same look, below the fold, the first in view
        ['unlike', { second: 'editor', y: 1500 }],                       // two unlike things that cancel (a map, then an editor)
        ['below unlike', { above: 12, second: 'editor', y: 2500 }],      // ...both below the fold
        ['up', { above: 12, start: 2600, y: -2000 }],                    // scrolling UP past it: what cancels comes from above the edge
        ['up two', { above: 12, second: 'map', start: 4200, y: -3200 }], // ...two of them, of the same look
        ['redrawn', { redraw: 'by name' }],                              // the page draws what the pointer was on anew (at once, a moment later, on a timer), or replaces it
        ['redrawn below', { above: 12, y: 1500, redraw: 'by name' }],    // ...below the fold
        ['redrawn unlike', { second: 'editor', y: 1500, redraw: 'by name' }], // ...a map and an editor
        ['shadow', { tiles: 'shadow', shadowAt: 'by name' }],            // the map is a web component: a listener "on the map" is on its host, its shadow root, an element in it, in a nested one, or a closed root
        ['shadow below', { tiles: 'shadow', shadowAt: 'by name', above: 12, y: 1500 }],
      ];
      const REDRAWS = ['now', 'later', 'timer', 'replace', 'remove'];
      const SHADOWS = ['host', 'root', 'inner', 'nested', 'closed'];
      const GRID = [];
      {
        const places = [
          ['page', 'map', 'map', ''], ['page', 'wrapper', 'map', ''], ['page', 'wrapper', 'all', ''], ['page', 'wrapper', 'map', 'long'], ['page', 'wrapper', 'all', 'long'], ['page', 'wrapper', 'map', 'short'],
          ['app', 'map', 'map', ''], ['app', 'scroller', 'map', ''], ['app', 'scroller', 'all', ''], ['app', 'shell', 'map', ''], ['app', 'shell', 'all', ''], ['app', 'inner', 'map', ''], ['app', 'inner', 'all', ''],
          ['box', 'map', 'map', ''], ['box', 'scroller', 'map', ''], ['box', 'scroller', 'all', ''],
          // A listener of the page as a whole that cancels over the map only (F23), and body as what scrolls (F26). (Of
          // these the page "as found" is one, not six: what is outside and whether the rows listen go by its name.)
          ['page', 'window', 'map', '', 1], ['page', 'document', 'map', '', 1], ['page', 'html', 'map', '', 1], ['page', 'body', 'map', '', 1],
          ['body', 'map', 'map', '', 1], ['body', 'scroller', 'map', '', 1],
        ];
        for (const [scroller, listener, cancels, part, lite] of places) {
          const shows = scroller === 'box' ? 600 : 800;
          for (const tiles of ['same', 'none', 'bands', 'overlay', 'leaflet', 'contents']) {
            for (const size of ['small', 'window', 'tall']) {
              const mapH = size === 'small' ? shows / 2 : size === 'window' ? shows : shows * 1.5;
              if (part === 'short' && size !== 'small') continue;   // (a wrapper that can be seen whole holds a small map)
              const base = { scroller, listener, cancels, part, tiles, mapH, top: size !== 'window', ...(tiles === 'leaflet' ? { popup: Math.round(mapH / 4) } : {}) };
              const name = `${scroller}/${listener}${part ? `(${part})` : ''}/${cancels} ${tiles} ${size}`;
              const outsides = scroller === 'page' ? ['', 'header', 'frame'] : [''];   // (something fixed outside the wrapper)
              // The page as it was found: the map at the top, a short scroll, every way of what is outside and of the rows.
              const h0 = hashOf(name);
              for (const outside of lite ? [outsides[h0 % outsides.length]] : outsides) {
                for (const rowsListen of lite ? [(h0 >> 3) % 2 === 0] : [true, false]) GRID.push({ id: `${name}${outside ? ` +${outside}` : ''}${rowsListen ? '' : ' quiet-rows'}`, p: { ...base, outside, rowsListen }, variant: '' });
              }
              // ...and what the later findings vary, each on every such page (what is outside, whether the rows listen
              // and how the listener cancels then go by the row's name, so that each comes up with each many times).
              for (const [variant, more] of VARIANTS) {
                if (more.tiles && tiles !== 'same') continue;   // (a variant that sets the shape itself: once for each place and size)
                const h = hashOf(`${name} ${variant}`);
                const outside = outsides[h % outsides.length], rowsListen = (h >> 3) % 2 === 0;
                const how = variant === 'stopped' ? ['capture', 'stop'][(h >> 5) % 2] : ['', 'capture', 'stop'][(h >> 5) % 3];
                const redraw = more.redraw ? REDRAWS[(h >> 8) % REDRAWS.length] : '';
                const shadowAt = more.shadowAt ? SHADOWS[(h >> 8) % SHADOWS.length] : '';
                // (The listener's kind: 'wheel' on half of them, the old 'mousewheel' only on a quarter, both on a quarter.)
                const type = ['wheel', 'mousewheel', 'wheel', 'both'][(h >> 12) % 4];
                GRID.push({ id: `${name} | ${variant}${redraw ? ` (${redraw})` : ''}${shadowAt ? ` (${shadowAt})` : ''}${outside ? ` +${outside}` : ''}${rowsListen ? '' : ' quiet-rows'}${how ? ` ${how}` : ''}${type !== 'wheel' ? ` ${type}` : ''}`,
                  p: { ...base, outside, rowsListen, how, type, ...more, ...(redraw ? { redraw } : {}), ...(shadowAt ? { shadowAt } : {}) }, variant });
              }
            }
          }
        }
      }
      // Two things that cancel on one page, in the places a listener can sit (the fifth probe's W pages, composed).
      const EXTRA = [
        ['two unlike things (a map, then an editor) under the listener of #app, which scrolls', { scroller: 'app', listener: 'scroller', second: 'editor', y: 1500 }],
        ['two unlike things under the listener of a shell round what scrolls', { scroller: 'app', listener: 'shell', second: 'editor', y: 1500 }],
        ['two unlike things under the listener of #inner, inside what scrolls', { scroller: 'app', listener: 'inner', second: 'editor', y: 1500 }],
        ['two unlike things under the listener of the box that scrolls, by selector', { scroller: 'box', listener: 'scroller', second: 'editor', mapH: 420, y: 1500 }],
        ['two unlike things, each with its own listener', { second: 'editor', y: 1500 }],
        ['two maps of the same tiles under one wrapper, the second below the fold', { listener: 'wrapper', second: 'map', y: 1500 }],
        ['two Leaflet-shaped maps, each with its own listener, the second below the fold', { tiles: 'leaflet', mapH: 500, popup: 250, second: 'map', y: 1500 }],
      ];
      // In every run: one page in twenty-four of the first kind and one in forty-eight of the others, picked by its name
      // (each value of each thing they vary comes up many times).
      const everyRun = process.env.SCROLL_TABLE === 'grid' ? GRID : GRID.filter((g) => hashOf(g.id) % (g.variant ? 48 : 24) === 0);
      const gridRows = [];
      for (const g of everyRun) for (const kind of ['wheel', 'script']) { const page = tablePage(g.p); gridRows.push({ id: g.id, kind, page, may: excused(page.q, kind) }); }
      for (const [id, p] of [...EXTRA, ...TWINS]) for (const kind of ['wheel', 'script']) { const page = tablePage(p); gridRows.push({ id, kind, page, may: excused(page.q, kind) }); }
      // (Of the sideways pages: one in four in every run, all of them with every combination.)
      for (const g of process.env.SCROLL_TABLE === 'grid' ? SIDE : SIDE.filter((x) => hashOf(x.id) % 4 === 0)) for (const kind of ['wheel', 'script']) gridRows.push({ id: g.id, kind, page: sidePage(g.p), may: {} });

      // (The table's rows run only when they are asked for: see the switches above.)
      const tableAsked = !!process.env.SCROLL_TABLE;
      if (!tableAsked) { foundRows.length = 0; gridRows.length = 0; }
      if (process.env.SCROLL_TABLE === 'found') gridRows.length = 0;
      const only = tableAsked ? (process.env.SCROLL_ONLY || '') : '';
      if (only) {
        for (const list of [foundRows, gridRows]) for (let i = list.length - 1; i >= 0; i--) if (!list[i].id.includes(only)) list.splice(i, 1);
        // (A text no row of this run holds: said, not left to look like something else that failed.)
        ok(foundRows.length + gridRows.length > 0, `SCROLL_ONLY: some row of this run holds ${JSON.stringify(only)} in its name`, `none does. It picks from the rows of this run: every page that was found, and of the grid ${process.env.SCROLL_TABLE === 'grid' ? 'every combination' : 'the sample only (set SCROLL_TABLE=grid for every combination)'}`);
      }
      const t0 = Date.now();
      const beyond = (row) => [...row.bad].filter((c) => !row.may.includes(c)).join('');
      const found = await runRows(foundRows);
      for (const row of found) ok(beyond(row) === '', `table, ${row.id} (${row.kind}): the distance and the note are right, the scroller is not blamed, the rows hear the wheel, one tick, none later${row.may ? ` (but for ${row.may}: ${row.why})` : ''}`, `fails ${row.bad}: ${say(row)}`);
      const grid = await runRows(gridRows);
      if (only) for (const row of [...found, ...grid]) console.log(`      ${row.id} (${row.kind}) ${row.bad ? `fails ${row.bad}` : 'holds'}: ${say(row)} | on: ${row.scrolls.map((x) => x.on).join(' / ')}`);
      for (const row of grid) if (beyond(row)) ok(false, `grid, ${row.id} (${row.kind}): the five hold`, `fails ${beyond(row)}${row.may ? ` (beyond ${row.may}, which gives way here: ${row.why})` : ''}: ${say(row)}`);
      const gridBad = grid.filter((row) => beyond(row)).length, gaveWay = grid.filter((row) => row.bad && !beyond(row)).length;
      if (tableAsked) ok(gridBad === 0, `grid: ${grid.length} rows (${everyRun.length} pages of ${GRID.length} combinations, ${EXTRA.length} pages with two things that cancel and ${TWINS.length} twin, each by wheel and by script, three scrolls): the five hold on every one, but for ${gaveWay} where one cancelled tick cannot tell two layouts apart and the row says what gives way`, `${gridBad} rows fail`);
      // What gives way is said by kind, so that it is seen when a kind appears or goes; and an excuse is held to what it
      // says: a letter it allows that failed on no row of its kind is said (with every combination run, it fails: an
      // excuse nothing needs would let a later loss of that letter pass unseen).
      const kinds = {};
      for (const row of [...found, ...grid]) {
        if (!row.may) continue;
        const k = kinds[row.why] = kinds[row.why] || { rows: 0, gave: 0, held: 0, letters: new Set(), used: new Set() };
        k.rows++;
        if (row.bad) k.gave++; else k.held++;
        // ('a|d': either of them; each row gives way in one, and it is not asked that both come up.)
        if (row.may.includes('|')) k.either = true;
        for (const c of row.may) if (c !== '|') k.letters.add(c);
        for (const c of row.bad) if (row.may.includes(c)) k.used.add(c);
      }
      const racedRows = [...found, ...grid].filter((row) => row.race);
      if (racedRows.length) console.log(`      (${racedRows.length} row(s) with one tick more than the rule gives, in a scroll where a tick was sent before the one before it had been heard, on a busy machine: ${racedRows.slice(0, 6).map((row) => `${row.id} (${row.kind})`).join('; ')})`);
      const whole = process.env.SCROLL_TABLE === 'grid' && !only;
      for (const [why, k] of Object.entries(kinds)) {
        const unused = k.either ? [] : [...k.letters].filter((c) => !k.used.has(c));
        console.log(`      (gives way on ${k.gave} of ${k.rows} rows that may, in ${[...k.used].sort().join('') || 'nothing'}: ${why}${k.held ? `; ${k.held} of them hold all five` : ''}${unused.length ? `; (${unused.join('')}) was allowed and failed on none` : ''})`);
        if (whole) ok(unused.length === 0 && k.held === 0, `every row that may give way does, in what it says (${[...k.letters].sort().join('')}): ${why}`, `${k.held} hold all five${unused.length ? `, (${unused.join('')}) failed on none` : ''}`);
      }
      // ── What the watch itself sees (found by reading it line by line, after F16) ──
      {
        const openPage = async (body) => {
          const key = 'watch-' + (++tableN);
          const o = await headless.handle({ type: 'browserOpen', key, url: htmlDoc(body), ...VIEW });
          if (!o.ok) throw new Error(o.error);
          await new Promise((res) => setTimeout(res, 250));
          return key;
        };
        const send = (type, payload) => headless.handle({ type, ...payload });
        const keptOf = (key) => ev(key, 'JSON.stringify((window.__crundiWheelTakers || []).map(function (n) { return n.id || n.tagName; }))');
        const mapAndRows = '<div class="row" style="height:60px">top</div><div id="m" style="height:300px;background:#9bd">map</div>' + rowsOf(60);
        // Two wheel events before anybody reads the verdict (a tick the browser held back and one after it): the one
        // that was cancelled is not lost under the one that went through.
        {
          const key = await openPage(mapAndRows + '<script>document.getElementById("m").addEventListener("wheel", function (e) { e.preventDefault(); }, { passive: false });</script>');
          await ev(key, probeScript('', 0, 600));
          await ev(key, '(function () { var S = window.__crundiScroll; var w = function (el) { var e = new WheelEvent("wheel", { bubbles: true, cancelable: true, composed: true, deltaY: 100 }); S.watch(e, S.pathOf(el)); el.dispatchEvent(e); S.sentOne(); }; w(document.getElementById("m")); w(document.getElementById("r5")); return "ok"; })()');
          const st = await ev(key, settleScript(true));
          ok(st && st.cancelled === 1 && /^div#m/.test(st.took || ''), 'two wheel events before a verdict is read: the cancelled one is still judged (it is not lost under the one after it)', JSON.stringify(st));
          await headless.handle({ type: 'browserClose', key });
        }
        // A passive listener that calls preventDefault on every wheel cancels nothing: nothing is blamed for its calls.
        for (const kind of ['wheel', 'script']) {
          const key = await openPage('<div id="app">' + mapAndRows + '</div><script>window.__calls = 0; document.getElementById("app").addEventListener("wheel", function (e) { __calls++; e.preventDefault(); }, { passive: true });</script>');
          const r = await tableScroll({ send, can: kind === 'wheel' ? REAL : { wheel: false, touch: false } }, key, { y: 600 });
          const calls = await ev(key, '__calls'), kept = await keptOf(key);
          ok(r.ok && r.moved.y === 600 && r.input === kind && !r.note && kept.length === 0 && calls > 2, `a passive listener that calls preventDefault on every wheel (${kind}): the scroll goes ${kind === 'wheel' ? 'by wheel' : 'in steps'} all the way, no note, nothing blamed`, JSON.stringify({ r, kept, calls }));
          await headless.handle({ type: 'browserClose', key });
        }
        // A listener of the DOCUMENT that cancels every wheel on its way down (a scroll lock): the page as a whole took
        // it, not the element that happened to be under the pointer.
        for (const kind of ['wheel', 'script']) {
          const key = await openPage(mapAndRows + '<script>document.addEventListener("wheel", function (e) { e.preventDefault(); }, { passive: false, capture: true });</script>');
          const r = await tableScroll({ send, can: kind === 'wheel' ? REAL : { wheel: false, touch: false } }, key, { y: 600 });
          const kept = await keptOf(key);
          ok(r.ok && r.moved.y === 600 && r.input === 'jump' && /^The page takes the wheel here/.test(r.note || '') && kept.length === 0, `a listener of the document that cancels every wheel on its way down (${kind}): the page took it (not what was under the pointer), nothing is remembered, and it is moved in one jump as before`, JSON.stringify({ r, kept }));
          await headless.handle({ type: 'browserClose', key });
        }
        // A page's old 'mousewheel' listeners are called on a node only while that node has no 'wheel' listener: the
        // watch must not silence them for the length of the scroll (F24). The page here counts what a real wheel gives
        // it (a 'wheel' listener on body: every tick; 'mousewheel' on the window, the document and each row), and keeps
        // a list of every listener anybody adds to it after it has loaded, less those taken off again.
        const tracker = `(function () { var live = []; var add = EventTarget.prototype.addEventListener, rem = EventTarget.prototype.removeEventListener;
          var cap = function (o) { return o === true || !!(o && o.capture); };
          EventTarget.prototype.addEventListener = function (t, f, o) { if (window.__tracking && f) live.push([this, t, f, cap(o)]); return add.apply(this, arguments); };
          EventTarget.prototype.removeEventListener = function (t, f, o) { for (var i = live.length - 1; i >= 0; i--) if (live[i][0] === this && live[i][1] === t && live[i][2] === f && live[i][3] === cap(o)) { live.splice(i, 1); break; } return rem.apply(this, arguments); };
          window.__left = function () { return live.map(function (l) { return l[1] + ' on ' + (l[0] === window ? 'window' : l[0] === document ? 'document' : (l[0].id || l[0].nodeName)); }); }; })();`;
        const counting = `window.__mw = { ticks: 0, win: 0, doc: 0, row: 0, onRow: 0 };
          document.body.addEventListener('wheel', function (e) { __mw.ticks++; if (e.target.closest && e.target.closest('.row')) __mw.onRow++; });
          window.addEventListener('mousewheel', function () { __mw.win++; }); document.addEventListener('mousewheel', function () { __mw.doc++; });
          document.querySelectorAll('.row').forEach(function (r) { r.addEventListener('mousewheel', function () { __mw.row++; }); });`;
        {
          // ...first with nothing of ours on the page: four ticks of a real wheel.
          const bare = await openPage(mapAndRows + `<script>${counting}</script>`);
          await headless.handle({ type: 'browserWheel', key: bare, x: 500, y: 500, ticks: [1, 2, 3, 4].map(() => ({ dx: 0, dy: 100, wait: 60 })) });
          await new Promise((res) => setTimeout(res, 400));
          const plain = await ev(bare, 'JSON.stringify(__mw)');
          await headless.handle({ type: 'browserClose', key: bare });
          ok(plain.ticks === 4 && plain.win === 4 && plain.doc === 4 && plain.row === plain.onRow && plain.row >= 1, 'a real wheel with nothing of ours on the page: every tick calls the page\'s "mousewheel" listeners on the window and the document, and the row\'s when it is on a row', JSON.stringify(plain));
          for (const kind of ['wheel', 'script']) {
            const key = await openPage(mapAndRows + `<script>${tracker}${counting} window.__tracking = true;</script>`);
            const r = await tableScroll({ send, can: kind === 'wheel' ? REAL : { wheel: false, touch: false } }, key, { y: 400 });
            const mw = await ev(key, 'JSON.stringify(__mw)'), left = await ev(key, 'JSON.stringify(__left())'), state = await ev(key, 'typeof window.__crundiScroll');
            // (...and the two functions the watch wraps for the length of the scroll are the browser's own again.)
            const plain = await ev(key, '(function () { var n = function (f) { return /\\[native code\\]/.test(Function.prototype.toString.call(f)); }; return n(Event.prototype.preventDefault) && n(Object.getOwnPropertyDescriptor(Event.prototype, "returnValue").set); })()');
            if (kind === 'wheel') ok(r.ok && r.input === 'wheel' && r.moved.y === 400 && mw.ticks >= 3 && mw.win === mw.ticks && mw.doc === mw.ticks && mw.row === mw.onRow, 'a scroll by wheel: the page\'s own "mousewheel" listeners hear exactly what a real wheel gives them (every tick on the window and the document, the row\'s when it is on a row)', JSON.stringify({ r, mw }));
            ok(Array.isArray(left) && left.length === 0 && state === 'undefined' && plain === true, `after a scroll (${kind}) nothing of ours is left on the page: no listener, no state, and preventDefault and returnValue are the browser's own (only what it remembers took the wheel is kept, on purpose)`, JSON.stringify({ left, state, plain }));
            await headless.handle({ type: 'browserClose', key });
          }
        }
        {
          const key = await openPage('<div class="row" style="height:60px">top</div><div id="m" style="height:500px;background:#9bd">map</div>' + rowsOf(60) + '<script>window.__mw = 0; document.getElementById("m").addEventListener("mousewheel", function (e) { __mw++; e.preventDefault(); }, { passive: false }); document.querySelectorAll(".row").forEach(function (r) { r.addEventListener("wheel", function () {}, { passive: false }); });</script>');
          const first = await tableScroll({ send, can: REAL }, key, { y: 600 });
          const heardFirst = await ev(key, '__mw');
          await ev(key, 'scrollTo(0, 0); "ok"');
          await new Promise((res) => setTimeout(res, 250));
          const second = await tableScroll({ send, can: REAL }, key, { y: 600 });
          const heardBoth = await ev(key, '__mw');
          ok(first.ok && first.moved.y === 600 && heardFirst === 1 && /^div#m takes the wheel here/.test(first.note || '') && second.moved.y === 600 && heardBoth === 1 && !second.note,
            'a map that takes the wheel through "mousewheel" only: it is heard, has its one tick and is named; the next scroll costs it nothing', JSON.stringify({ first, heardFirst, second, heardBoth }));
          await headless.handle({ type: 'browserClose', key });
        }
        // However a scroll ends, the page has its own preventDefault and returnValue again, and nothing of the scroll on it.
        {
          const mine = '(function () { var n = function (f) { return /\\[native code\\]/.test(Function.prototype.toString.call(f)); }; return JSON.stringify({ prevent: n(Event.prototype.preventDefault), returnValue: n(Object.getOwnPropertyDescriptor(Event.prototype, "returnValue").set), state: typeof window.__crundiScroll, left: window.__left ? __left() : [] }); })()';
          const clean = (s) => !!s && s.prevent === true && s.returnValue === true && s.state === 'undefined' && s.left.length === 0;
          const page = mapAndRows + `<script>${tracker} document.getElementById("m").addEventListener("wheel", function (e) { e.preventDefault(); }, { passive: false }); window.__tracking = true;</script>`;
          // (while it runs, they ARE wrapped: so the checks below look at something)
          {
            const key = await openPage(page);
            await ev(key, probeScript('', 0, 600));
            const during = await ev(key, mine);
            const st = await ev(key, settleScript(true));
            const after = await ev(key, mine);
            ok(during.prevent === false && during.state === 'object' && !!st && clean(after), 'during a scroll preventDefault is wrapped on the prototype; after its last settle the page has its own again and nothing of the scroll on it', JSON.stringify({ during, after }));
            await headless.handle({ type: 'browserClose', key });
          }
          // An error in the middle (the last settle fails, here made to): the server asks the page to take it all off.
          {
            const key = await openPage(page);
            let failed = 0;
            const flaky = (type, payload) => { if (type === 'browserEval' && /,true\)$/.test(payload.code || '') && !failed) { failed++; throw new Error('the call ran into its time limit'); } return headless.handle({ type, ...payload }); };
            let r; try { r = await tableScroll({ send: flaky, can: { wheel: false, touch: false } }, key, { y: 600 }); } catch (err) { r = { error: err.message }; }
            const after = await ev(key, mine);
            ok(failed === 1 && clean(after), 'a scroll whose last call into the page failed: the page is asked once more, and has its own again at once', JSON.stringify({ r, after }));
            await headless.handle({ type: 'browserClose', key });
          }
          // The host is lost in the middle and never comes back: the page takes it off by itself, within some 22 seconds.
          {
            const key = await openPage(page);
            let calls = 0;
            const lost = (type, payload) => { calls++; if (calls > 1) throw new Error('the host is gone'); return headless.handle({ type, ...payload }); };
            let r; try { r = await tableScroll({ send: lost, can: { wheel: false, touch: false } }, key, { y: 600 }); } catch (err) { r = { error: err.message }; }
            const during = await ev(key, mine);
            await new Promise((res) => setTimeout(res, 23500));
            const after = await ev(key, mine);
            ok(during.prevent === false && during.state === 'object' && clean(after), 'a scroll whose host was lost after its first call (nobody ever comes back): the page takes it all off by itself after 20 seconds without a call', JSON.stringify({ r, during, after }));
            await headless.handle({ type: 'browserClose', key });
          }
          // Two scrolls that overlap (a second starts before the first has ended): the second's end leaves the page its own.
          {
            const key = await openPage(page);
            await ev(key, probeScript('', 0, 600));
            await ev(key, probeScript('', 0, 300));
            await ev(key, settleScript(true));
            const after = await ev(key, mine);
            ok(clean(after), 'two scrolls that overlap (a second begins before the first has ended): after the end the page has its own again', JSON.stringify(after));
            await headless.handle({ type: 'browserClose', key });
          }
          // A page (or a library) that has replaced Event.prototype.preventDefault itself, BEFORE the scroll: it is called
          // through for every cancel, and it is what is there again afterwards.
          {
            const key = await openPage('<div class="row" style="height:60px">top</div><div id="m" style="height:500px;background:#9bd">map</div>' + rowsOf(60) + '<script>window.__theirs = 0; (function () { var own = Event.prototype.preventDefault; Event.prototype.preventDefault = window.__mine = function () { window.__theirs++; return own.apply(this, arguments); }; })(); document.getElementById("m").addEventListener("wheel", function (e) { e.preventDefault(); }, { passive: false }); document.querySelectorAll(".row").forEach(function (r) { r.addEventListener("wheel", function () {}, { passive: false }); });</script>');
            await ev(key, 'scrollTo(0, 0); "ok"');
            const r = await tableScroll({ send, can: { wheel: false, touch: false } }, key, { y: 600 });
            const after = await ev(key, 'JSON.stringify({ same: Event.prototype.preventDefault === window.__mine, called: window.__theirs, state: typeof window.__crundiScroll })');
            ok(r.ok && r.moved.y === 600 && /^div#m takes the wheel here/.test(r.note || '') && after.same === true && after.called >= 1 && after.state === 'undefined', 'a page that has put its own preventDefault on the prototype before the scroll: its own is called for the cancel, and is what is there afterwards', JSON.stringify({ r, after }));
            await headless.handle({ type: 'browserClose', key });
          }
          // ...and DURING the scroll: the page's own stays (it is not put back to what was there before it), and still cancels.
          {
            const key = await openPage(mapAndRows);
            await ev(key, probeScript('', 0, 600));
            await ev(key, '(function () { var own = Event.prototype.preventDefault; Event.prototype.preventDefault = window.__mine = function () { window.__theirs = (window.__theirs || 0) + 1; return own.apply(this, arguments); }; return "ok"; })()');
            await ev(key, settleScript(true));
            const after = await ev(key, '(function () { var e = new WheelEvent("wheel", { cancelable: true }); e.preventDefault(); return JSON.stringify({ same: Event.prototype.preventDefault === window.__mine, cancels: e.defaultPrevented, called: window.__theirs, state: typeof window.__crundiScroll }); })()');
            ok(after.same === true && after.cancels === true && after.called >= 1 && after.state === 'undefined', 'a page that puts its own preventDefault on the prototype during the scroll: its own is left there, and it still cancels', JSON.stringify(after));
            await headless.handle({ type: 'browserClose', key });
          }
        }
        // A page with a 'wheel' listener of its own on the window, the document, html and body calls none of the watch's
        // listeners there: a tick is heard on what is at its point, or on something that sits in. Here the map is a
        // child of body and has the listener itself, so EVERY node of the tick's way has one: the first tick passes
        // unseen (the one limit of listening this way), the watch then takes a 'wheel' listener on the window after all
        // (which silences nothing on such a page), and the second tick is seen.
        {
          const key = await openPage('<div class="row" style="height:60px">top</div><div id="m" style="height:500px;background:#9bd">map</div>' + rowsOf(60) + '<script>window.__z = 0; [window, document, document.documentElement, document.body].forEach(function (n) { n.addEventListener("wheel", function () {}); }); document.getElementById("m").addEventListener("wheel", function (e) { __z++; e.preventDefault(); }, { passive: false }); document.querySelectorAll(".row").forEach(function (r) { r.addEventListener("wheel", function () {}, { passive: false }); });</script>');
          const r = await tableScroll({ send, can: REAL }, key, { y: 600 });
          const z = await ev(key, '__z'), kept = await keptOf(key);
          ok(r.ok && r.moved.y === 600 && z === 2 && /^div#m takes the wheel here/.test(r.note || '') && kept.join() === 'm', 'a page with its own "wheel" listeners on every node of the tick\'s way (window, document, html, body, the map): the cancel is seen at the second tick, and the map named', JSON.stringify({ r, z, kept }));
          await headless.handle({ type: 'browserClose', key });
        }
        {
          const key = await openPage('<div class="row" style="height:60px">top</div><div id="m" style="height:500px;background:#9bd"><div style="height:500px">map</div></div>' + rowsOf(60) + '<script>window.__z = 0; [window, document, document.documentElement, document.body].forEach(function (n) { n.addEventListener("wheel", function () {}); }); document.getElementById("m").addEventListener("wheel", function (e) { __z++; e.preventDefault(); }, { passive: false }); document.querySelectorAll(".row").forEach(function (r) { r.addEventListener("wheel", function () {}, { passive: false }); });</script>');
          const r = await tableScroll({ send, can: REAL }, key, { y: 600 });
          const z = await ev(key, '__z'), kept = await keptOf(key);
          ok(r.ok && r.moved.y === 600 && z === 1 && /^div#m takes the wheel here/.test(r.note || '') && kept.join() === 'm', '...and with anything in the map that has no "wheel" listener of its own (a tile), the first tick is seen: one tick, the map named', JSON.stringify({ r, z, kept }));
          await headless.handle({ type: 'browserClose', key });
        }
        // A frame below the fold scrolls its own document: no tick goes to it when the scroll brings it up.
        {
          const key = await openPage(rowsOf(12) + '<iframe id="f" style="display:block;width:100%;height:500px;border:0" srcdoc="<body style=\'margin:0;height:3000px\'><script>window.__w = 0; addEventListener(\'wheel\', function () { __w++; });</scr' + 'ipt>frame</body>"></iframe>' + rowsOf(100, 'after'));
          await new Promise((res) => setTimeout(res, 300));
          const r = await tableScroll({ send, can: REAL }, key, { y: 1500 });
          const inFrame = await ev(key, 'JSON.stringify({ w: document.getElementById("f").contentWindow.__w, y: document.getElementById("f").contentWindow.scrollY })');
          ok(r.ok && r.moved.y === 1500 && inFrame.w === 0 && inFrame.y === 0, 'a frame that comes up from below the fold in the middle of a scroll by wheel: no tick goes into it, and the page moves all the way', JSON.stringify({ r, inFrame }));
          await headless.handle({ type: 'browserClose', key });
        }
        // Ranges that run backwards down the page: a chat's list (column-reverse) starts at 0 and scrolls UP to -max; so
        // does a page in a vertical writing mode that runs right to left.
        for (const kind of ['wheel', 'script']) {
          const can = kind === 'wheel' ? REAL : { wheel: false, touch: false };
          const key = await openPage('<div id="chat" style="height:600px;overflow:auto;display:flex;flex-direction:column-reverse">' + Array.from({ length: 80 }, (_, i) => `<div class="row" style="flex:0 0 80px">message ${i}</div>`).join('') + '</div>');
          const a = await tableScroll({ send, can }, key, { y: -600, selector: '#chat' });
          const ya = await ev(key, 'document.getElementById("chat").scrollTop');
          const b = await tableScroll({ send, can }, key, { y: -100000, selector: '#chat' });
          const yb = await ev(key, 'document.getElementById("chat").scrollTop'), top = await ev(key, '(function () { var c = document.getElementById("chat"); return c.clientHeight - c.scrollHeight; })()');
          ok(a.ok && a.moved.y === -600 && ya === -600 && !a.note && a.atTop === false && a.atBottom === false, `a chat's list laid out in reverse, 600 px up from where it starts (${kind}): it moves (it starts at its bottom, at 0)`, JSON.stringify({ a, ya }));
          ok(b.ok && Math.abs(yb - top) <= 1 && b.atTop === true && /at its top/.test(b.note || ''), `...and all the way up: its top is at -max, and the answer says so (${kind})`, JSON.stringify({ b, yb, top }));
          await headless.handle({ type: 'browserClose', key });
          const page = 'watch-' + (++tableN);
          const o = await headless.handle({ type: 'browserOpen', key: page, url: 'data:text/html;base64,' + Buffer.from(`<!doctype html><html style="writing-mode:vertical-lr;direction:rtl"><head><meta charset="utf-8"><style>html,body{margin:0}</style></head><body>${Array.from({ length: 4 }, (_, i) => `<div class="row" style="width:160px;height:3000px;outline:1px solid #ccc">b${i}</div>`).join('')}</body></html>`).toString('base64'), ...VIEW });
          if (!o.ok) throw new Error(o.error);
          await new Promise((res) => setTimeout(res, 250));
          const c = await tableScroll({ send, can }, page, { y: -600 });
          const yc = await ev(page, 'scrollY');
          ok(c.ok && c.moved.y === -600 && yc === -600 && !c.note, `a page in a vertical writing mode that runs right to left, 600 px up (${kind}): it moves`, JSON.stringify({ c, yc }));
          await headless.handle({ type: 'browserClose', key: page });
        }
        // A page that runs right to left scrolls sideways from 0 DOWN to -max: there is room to the left, and its
        // left edge is at -max (F27).
        for (const kind of ['wheel', 'script']) {
          const key = 'watch-' + (++tableN);
          const cols = Array.from({ length: 30 }, (_, i) => `<div style="display:inline-block;width:160px;height:700px;outline:1px solid #ccc;vertical-align:top">col ${i}</div>`).join('');
          const url = 'data:text/html;base64,' + Buffer.from(`<!doctype html><html dir="rtl"><head><meta charset="utf-8"><style>html,body{margin:0}</style></head><body><div style="white-space:nowrap;width:max-content">${cols}</div></body></html>`).toString('base64');
          const o = await headless.handle({ type: 'browserOpen', key, url, ...VIEW });
          if (!o.ok) throw new Error(o.error);
          await new Promise((res) => setTimeout(res, 250));
          const can = kind === 'wheel' ? REAL : { wheel: false, touch: false };
          const a = await tableScroll({ send, can }, key, { x: -600, y: 0 });
          const xa = await ev(key, 'scrollX');
          const b = await tableScroll({ send, can }, key, { x: -100000, y: 0 });
          const xb = await ev(key, 'scrollX'), far = await ev(key, 'document.scrollingElement.clientWidth - document.scrollingElement.scrollWidth');
          const c = await tableScroll({ send, can }, key, { x: 300, y: 0 });
          const xc = await ev(key, 'scrollX');
          ok(a.ok && a.moved.x === -600 && xa === -600 && !a.note && a.atLeft === false && a.atRight === false, `a right-to-left page, 600 px to the left (${kind}): it moves, and is at neither edge`, JSON.stringify({ a, xa }));
          ok(b.ok && Math.abs(xb - far) <= 1 && b.atLeft === true && /at its left edge/.test(b.note || ''), `...and all the way: its left edge is at -max, and the answer says so (${kind})`, JSON.stringify({ b, xb, far }));
          ok(c.ok && c.moved.x === 300 && Math.abs(xc - (xb + 300)) <= 1 && !c.note, `...and back to the right from there (${kind})`, JSON.stringify({ c, xc }));
          await headless.handle({ type: 'browserClose', key });
        }
      }
      tableRan = found.length + grid.length;
      console.log(`      (the table: ${tableRan} rows in ${Math.round((Date.now() - t0) / 1000)} s)`);
      if (process.env.SCROLL_TABLE) throw TABLE_ONLY;
    }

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
          else ok(t.trusted === 0 && t.untrusted <= 1 && own <= 100 && /^div#blk takes the wheel here/.test(r.note || ''), 'script: a host that cannot look sends the block the one event that shows it takes the wheel, no more, and the answer names the editor, whose listener cancelled (not the nameless text inside it that was under the pointer)', JSON.stringify({ t, own, note: r.note }));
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
        ok(a.r.moved.y === 600 && a.after.map.t - a.before.map.t === 1 && a.after.stopped === 1 && /^div\.map takes the wheel here \(a map, an editor, or a dialog open over the page\), so the rest of the scroll went by wheel beside it\.$/.test(a.r.note || ''), 'rows and a map with one listener function, the map under the middle: one tick is cancelled, and the note names the MAP', JSON.stringify(a));
        // (Before: after that one cancel every other point "had a listener", so the rest went by script, to the
        // page itself, and the rows' listener heard nothing of it.)
        ok(a.r.input === 'wheel' && a.after.row.t - a.before.row.t >= 5 && a.after.row.u === 0 && a.after.map.u === 0 && a.wheels >= 1, '...and the rest of that scroll goes on by wheel beside the map: the rows hear trusted ticks, and nothing is sent by script', JSON.stringify(a));
        ok([b, c].every((x) => x.r.input === 'wheel' && !x.r.note && x.r.moved.y === 600 && x.after.row.t - x.before.row.t >= 6 && x.after.map.t === x.before.map.t), 'the next two scrolls (the map gone from the middle) are by wheel, no note, six trusted ticks at the rows each: the rows are not blamed for sharing its listener', JSON.stringify([b, c].map((x) => [x.r.input, x.r.note || '', x.after])));
        await headless.handle({ type: 'browserClose', key });
        // (c) The same page on a host with no real wheel: the rows still hear its wheel events, and the note comes only when a cancel was seen in that scroll.
        const key2 = await open2(ROWS_AND_MAP);
        const s3 = await threeScrolls(key2, { wheel: false, touch: false }, READ);
        ok(s3.every((x) => x.r.input === 'script' && x.r.moved.y === 600) && s3[0].after.map.u <= 1 && /^div\.map takes the wheel here \(a map, an editor, or a dialog open over the page\), so the page was scrolled past it by script, in steps\.$/.test(s3[0].r.note || ''), 'the same page, script only: the first scroll sees the map cancel one event and says so', JSON.stringify(s3[0]));
        ok(s3[0].after.row.u - s3[0].before.row.u >= 4, '...and the rows hear the wheel events of the rest of that scroll (they went to the page itself, past every listener)', JSON.stringify(s3[0].after));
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
      // ── After a seen cancel the wheel goes on beside what took it; what is remembered ranks last ──
      {
        // Back at the top of the rows-and-map page, the map is under the middle again. It was blamed in the
        // first scroll: the next one's first tick goes beside it (it ranks below a mere listener), also on a
        // host that cannot look (the page remembers it; no look is needed for that).
        for (const [kind, strip] of [['a host that looks', false], ['a host that cannot look', true]]) {
          const key = await open2(ROWS_AND_MAP);
          const h = host();
          const send = strip ? (async (type, payload) => { if (type === 'browserWheel') { const { vet, ...rest } = payload; return h.send(type, rest); } return h.send(type, payload); }) : h.send;
          const r1 = await scrollWith({ send, can: REAL }, key, { y: 600 });
          const n1 = await ev(key, READ);
          ok(r1.ok && r1.input === 'wheel' && r1.moved.y === 600 && n1.map.t === 1 && n1.row.t >= 5 && n1.row.u === 0, `${kind}: the scroll that starts over the map costs it one tick and goes on by wheel at the rows`, JSON.stringify({ r1, n1 }));
          await ev(key, `(scrollTo(0, 0), 'ok')`);
          await new Promise((res) => setTimeout(res, 200));
          const r2 = await scrollWith({ send, can: REAL }, key, { y: 600 });
          const n2 = await ev(key, READ);
          ok(r2.ok && r2.input === 'wheel' && r2.moved.y === 600 && !r2.note && n2.map.t === 1 && n2.row.t - n1.row.t >= 6, `${kind}: back at the top, the next scroll's first tick does not land on the map again: it is remembered, and ranks below a listener`, JSON.stringify({ r2, n2 }));
          await headless.handle({ type: 'browserClose', key });
        }
      }
      {
        // Cards with one listener function, every fifth a map: each scroll is by wheel to its end. A map
        // that cancelled is stepped round (so are the other maps: they look the same), the cards hear
        // the ticks, and a map remembered from an earlier scroll gets none.
        const cards = Array.from({ length: 90 }, (_, i) => `<div id="k${i}" class="card${i % 5 === 2 ? ' map' : ''}" style="float:left;width:25%;height:240px;box-sizing:border-box;border:1px solid #fff;background:${i % 5 === 2 ? '#9bd' : '#eee'}">${i % 5 === 2 ? 'map' : 'card'} ${i}</div>`).join('');
        const CARDS = doc(`${cards}<script>window.__n = { card: { t: 0, u: 0 }, map: { t: 0, u: 0 }, stopped: 0, by: {} }; var f = function (e) { var m = this.classList.contains('map'); __n[m ? 'map' : 'card'][e.isTrusted ? 't' : 'u']++; if (m) { __n.by[this.id] = (__n.by[this.id] || 0) + 1; if (e.cancelable) __n.stopped++; e.preventDefault(); } }; document.querySelectorAll('.card').forEach(function (el) { el.addEventListener('wheel', f, { passive: false }); });</script>`);
        const key = await open2(CARDS);
        const h = host();
        const runs = [];
        for (let i = 0; i < 3; i++) {
          const before = await ev(key, READ);
          const known = await ev(key, 'JSON.stringify((window.__crundiWheelTakers || []).map(function (n) { return n.id; }))');
          const r = await scrollWith({ send: h.send, can: REAL }, key, { y: 600 });
          runs.push({ r, before, known, after: await ev(key, READ) });
        }
        ok(runs.every((x) => x.r.ok && x.r.input === 'wheel' && x.r.moved.y === 600 && x.after.card.t - x.before.card.t >= 5 && x.after.card.u === 0 && x.after.map.u === 0), 'cards with every fifth a map: each of three scrolls goes by wheel to its end, the cards hearing the ticks, nothing sent by script', JSON.stringify(runs.map((x) => [x.r.input, x.r.moved.y, x.after.card, x.after.map])));
        ok(runs.every((x) => x.after.stopped - x.before.stopped <= 1 && (!x.r.note || /^div#k\d+\.card\.map takes the wheel here .* went by wheel beside it\.$/.test(x.r.note))), '...a map cancels one tick a scroll at most, and the note then names it and says the scroll went on by wheel', JSON.stringify(runs.map((x) => [x.after.stopped - x.before.stopped, x.r.note || ''])));
        ok(runs.every((x) => x.known.every((id) => (x.after.by[id] || 0) === (x.before.by[id] || 0))), '...and a map remembered from an earlier scroll gets no tick in a later one', JSON.stringify(runs.map((x) => [x.known, x.after.by])));
        await headless.handle({ type: 'browserClose', key });
      }

      // ── A wrapper round everything whose listener cancels: the page's way, or a taker? ──
      const namedRows = (k) => Array.from({ length: k }, (_, i) => `<div id="r${i}" class="row" style="height:80px">row ${i}</div>`).join('');
      const takers = (key) => ev(key, 'JSON.stringify((window.__crundiWheelTakers || []).map(function (n) { return n.id || n.tagName; }))');
      {
        // A smooth-scroll script on a wrapper that waits until the wheel has been still for 400 ms, then moves
        // the page. That is later than a cancel is waited for (300 ms), so a row under the pointer used to be
        // blamed and named ("div#r3.row takes the wheel here"), though it cancels nothing, and remembered,
        // one more with every scroll. The page moved all the same: nothing took the wheel, and no note is due.
        const DEBOUNCE = `var acc = 0, t = null; document.getElementById('wrap').addEventListener('wheel', function (e) { e.preventDefault(); acc += e.deltaY; clearTimeout(t); t = setTimeout(function () { scrollBy(0, acc); acc = 0; }, 400); }, { passive: false });`;
        for (const [kind, can] of [['wheel', REAL], ['script', { wheel: false, touch: false }]]) {
          const key = await open2(doc(`<div id="wrap">${namedRows(200)}</div><script>${DEBOUNCE}</script>`));
          const h = host();
          const out = [];
          for (let i = 0; i < 3; i++) {
            const y0 = await num(key, 'Math.round(scrollY)');
            const r = await scrollWith({ send: h.send, can }, key, { y: 600 });
            // (Its late timer may still be to come: until the page has been still for a while.)
            let y = await num(key, 'Math.round(scrollY)');
            for (let quiet = 0; quiet < 900;) { await new Promise((res) => setTimeout(res, 150)); const now = await num(key, 'Math.round(scrollY)'); if (now === y) quiet += 150; else { quiet = 0; y = now; } }
            out.push({ r, went: y - y0, kept: await takers(key) });
          }
          ok(out.every((x) => x.r.ok && !x.r.note), `a wrapper's smooth scroll that moves 400 ms after the wheel (${kind}): no note, three scrolls running: the row under the pointer cancels nothing`, JSON.stringify(out.map((x) => [x.r.input, x.r.moved.y, x.went, x.r.note || ''])));
          ok(out.every((x) => x.kept.length === 0), `...and nothing is remembered as a wheel-taker, however many scrolls (${kind})`, JSON.stringify(out.map((x) => x.kept)));
          ok(out.every((x) => x.went >= 600 && x.went <= 800), `...the page ends where it was asked to, or one late dose of its own further: never short (${kind})`, JSON.stringify(out.map((x) => [x.r.moved.y, x.went])));
          await headless.handle({ type: 'browserClose', key });
        }
      }
      {
        // A smooth-scroll wrapper that does not move for one tick (it drops the first wheel of a burst) and
        // scrolls for every other. The row that was under the pointer for the dropped tick was named and
        // remembered, though it cancels nothing. To ONE cancelled tick this wrapper is the same as one that
        // holds the wheel (the next case, and R8 in the table): every part of it looks like the one under
        // the pointer, the tick is cancelled, nothing moves. No second tick is sent to find out (it would be
        // one more for a wrapper that holds the wheel), so for that scroll it is taken for one: the note names
        // the wrapper, whose listener it was, never a row, and the rest goes by script. The NEXT scroll finds
        // out: its first tick is cancelled and the page moves, so that is how this page scrolls, by wheel
        // again, no note, and the wrapper is forgotten.
        const STALL = `var target = null, heard = 0; function run() { if (target === null) return; var cur = scrollY, diff = target - cur; if (Math.abs(diff) < 0.5) { target = null; return; } scrollTo(0, cur + diff * 0.3); requestAnimationFrame(run); } document.getElementById('wrap').addEventListener('wheel', function (e) { e.preventDefault(); if (++heard === 1) return; var was = target; target = (target === null ? scrollY : target) + e.deltaY; if (was === null) requestAnimationFrame(run); }, { passive: false });`;
        for (const [kind, can] of [['wheel', REAL], ['script', { wheel: false, touch: false }]]) {
          const key = await open2(doc(`<div id="wrap">${namedRows(200)}</div><script>${STALL}</script>`));
          const h = host();
          const r = await scrollWith({ send: h.send, can }, key, { y: 600 });
          await new Promise((res) => setTimeout(res, 400));
          const y = await num(key, 'Math.round(scrollY)');
          const kept = await takers(key);
          const r2 = await scrollWith({ send: h.send, can }, key, { y: 600 });
          const kept2 = await takers(key);
          ok(r.ok && /^div#wrap takes the wheel here \(a map, an editor, or a dialog open over the page\), so the page was scrolled past it by script, in steps\.$/.test(r.note || '') && JSON.stringify(kept) === '["wrap"]' && Math.abs(y - 600) <= 100,
            `a smooth-scroll wrapper that does not move for one tick (${kind}): for that scroll the note names the wrapper, whose listener cancelled it (never a row), and the page ends where it was asked to`, JSON.stringify({ r, kept, y }));
          ok(r2.ok && !r2.note && r2.input === kind && kept2.length === 0 && Math.abs(r2.moved.y - 600) <= 100, `...the next scroll finds that it scrolls for the wheel: by ${kind === 'wheel' ? 'real wheel input' : 'wheel events the wrapper hears'}, no note, and nothing is remembered any more (${kind})`, JSON.stringify({ r2, kept2 }));
          await headless.handle({ type: 'browserClose', key });
        }
      }
      {
        // A wrapper that holds the scroll (a dialog is open: every wheel is cancelled, nothing moves). What
        // takes the wheel there is the wrapper, not the row that happened to be under the pointer: the note
        // names the element whose listener cancelled. It hears ONE tick: every part of it looks like the one
        // that was under the pointer, so a second, at another of them, could only be cancelled as well.
        const key = await open2(doc(`<div id="hold">${namedRows(120)}</div><script>window.__held = { t: 0, u: 0 }; document.getElementById('hold').addEventListener('wheel', function (e) { e.preventDefault(); __held[e.isTrusted ? 't' : 'u']++; }, { passive: false });</script>`));
        const r = await scrollWith({ send: host().send, can: REAL }, key, { y: 600 });
        const held = await ev(key, 'JSON.stringify(__held)');
        ok(r.ok && r.moved.y === 600 && /^div#hold takes the wheel here \(a map, an editor, or a dialog open over the page\), so the page was scrolled past it by script, in steps\.$/.test(r.note || ''), 'a wrapper that holds the scroll: the note names the wrapper, whose listener cancelled, not the row under the pointer', JSON.stringify(r));
        ok(held.t === 1 && held.u === 0 && JSON.stringify(await takers(key)) === '["hold"]', '...after one tick, and it is the wrapper that is remembered', JSON.stringify({ held, kept: await takers(key) }));
        await headless.handle({ type: 'browserClose', key });
      }
      {
        // What took the wheel has no id and no class, and nothing round it has: "div" alone cannot be found.
        // It is named by what it reads, its size and its place in the window.
        const key = await open2(doc(`<p style="height:80px;margin:0">above the map</p><div style="height:600px;background:#9bd">a map with no name: it zooms with the wheel</div><div style="height:4000px">below</div><script>document.querySelectorAll('div')[0].addEventListener('wheel', function (e) { e.preventDefault(); }, { passive: false });</script>`), { width: 800, height: 600 });
        const r = await scrollWith({ send: host().send, can: REAL }, key, { y: 500 });
        ok(r.ok && r.moved.y === 500 && /^div "a map with no name: it zooms with the wh\.\.\." \(\d+ x 600 px, 0 px from the left and 80 px from the top of the window\) takes the wheel here/.test(r.note || ''), 'an element with no id or class that takes the wheel is named so that a person can find it: what it reads, how big it is, where it is', r.note);
        await headless.handle({ type: 'browserClose', key });
        // One with a role and a label of its own says those.
        const key2 = await open2(doc(`<p style="height:80px;margin:0">above</p><section role="region" aria-label="Delivery map" style="height:600px;background:#9bd"><span>tiles</span></section><div style="height:4000px">below</div><script>document.querySelector('section').addEventListener('wheel', function (e) { e.preventDefault(); }, { passive: false });</script>`), { width: 800, height: 600 });
        const r2 = await scrollWith({ send: host().send, can: { wheel: false, touch: false } }, key2, { y: 500 });
        ok(r2.ok && r2.moved.y === 500 && /^section\[role=region\] "Delivery map" \(/.test(r2.note || ''), '...its role and its label, when it has them', r2.note);
        await headless.handle({ type: 'browserClose', key: key2 });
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
          } finally { await new Promise((resolve) => { srv.close(resolve); srv.closeAllConnections(); }); }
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
  } catch (err) {
    if (err !== TABLE_ONLY) throw err;
  } finally {
    const profile = headless.profilePath();
    await headless.shutdown();
    // (Only the table was asked for and no row of it ran: no browser was started, so there is no profile to look for.)
    if (!(process.env.SCROLL_TABLE && tableRan === 0 && !profile)) ok(!!profile && !existsSync(profile), 'the browser is stopped and its profile folder is removed from the temp folder', profile);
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
