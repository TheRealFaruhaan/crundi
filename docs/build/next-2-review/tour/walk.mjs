#!/usr/bin/env node
// Walk the What's new tour of a running dev Crundi as a person would, at one size, and measure every step.
//
//   node docs/build/next-2-review/tour/walk.mjs --size desktop|phone --url http://127.0.0.1:4780 --key <API_KEY>
//        --out <folder> --state <DATA_DIR>/whatsnew.json --cdp 4781 [--next <folder>|none] [--next-version 1.21.12]
//
// --next (default: app/vendor/whatsnew/next of this tree): the steps waiting for the next release. The server does not
// serve that folder (src/whatsnew.js listEditions takes only folders named for a version, and WHATSNEW_DIR is the
// tree's own app/vendor/whatsnew, with no flag or environment variable to point it elsewhere), so the walk adds
// them itself: it intercepts the page's GET /api/whatsnew (DevTools Fetch domain) and appends them, built as
// listEditions builds a step, labelled --next-version (default: package.json's version without its prerelease
// part). Only when the server offers steps (a tour that would open) or for ?all=1 (opened again): what the
// release will do, since a step already seen is then marked seen with the rest. --next none: the server's alone.
//
// Before it starts it sets the server's What's new record to a new install's ({fresh:true}), so the tour opens
// by itself as after an install. Then: every step forward (desktop: Next, Right, Enter, PageDown in turn; phone:
// a tap on Next and a swipe in turn), back again with Left, PageUp, Back, a swipe, the dots and the recap's rows;
// closed (Escape on desktop, Skip on the phone); the page loaded again (it must not come back); opened again
// from Settings (desktop) or More (phone); Done. Each step: overflowing or cut text in the words and in the
// animation, the animation's timing, and four frames of it (seeked, so they are the same every run).
// Writes <out>/<size>/NN.png (whole screen), <out>/<size>/art-NN-F.png (the art at four moments), report.json.
import { mkdirSync, writeFileSync } from 'node:fs';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from './cdp.mjs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const size = arg('size', 'desktop'), url = arg('url', 'http://127.0.0.1:4780'), apiKey = arg('key', ''), outRoot = arg('out', '.'), stateFile = arg('state', '');
const cdpPort = Number(arg('cdp', '4781'));
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const nextDir = arg('next', join(ROOT, 'app', 'vendor', 'whatsnew', 'next'));
const nextVersion = arg('next-version', String(JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version).replace(/-.*$/, ''));
// The waiting steps, as src/whatsnew.js listEditions would give them were the folder named for a version.
const nextSteps = [];
if (nextDir !== 'none' && existsSync(join(nextDir, 'steps.json'))) {
  const t = (v, n) => String(v == null ? '' : v).slice(0, n);
  for (const s of JSON.parse(readFileSync(join(nextDir, 'steps.json'), 'utf8')).steps || []) {
    let art = ''; try { art = s.art ? readFileSync(join(nextDir, String(s.art)), 'utf8') : ''; } catch { art = ''; }
    nextSteps.push({ id: String(s.id), version: nextVersion, tag: t(s.tag, 40), title: t(s.title, 120), body: t(s.body, 600),
      keys: (Array.isArray(s.keys) ? s.keys : []).slice(0, 5).map((k) => ({ keys: (k.keys || []).slice(0, 4).map((x) => t(x, 16)), text: t(k.text, 120) })).filter((k) => k.text),
      artTitle: t(s.artTitle || s.tag, 40), art: art.length <= 64 * 1024 ? art : '', page: '' });
  }
}
const phone = size === 'phone';
const W = phone ? 390 : 1440, H = phone ? 844 : 900, DSF = phone ? 2 : 1;
const out = join(outRoot, size); mkdirSync(out, { recursive: true });
const report = { size, viewport: `${W}x${H}@${DSF}`, steps: [], flow: [], problems: [], next: { dir: nextDir, version: nextVersion, ids: nextSteps.map((s) => s.id), injected: [] } };
const flow = (s) => { report.flow.push(s); console.log('[' + size + '] ' + s); };
const problem = (s) => { report.problems.push(s); console.log('[' + size + '] PROBLEM ' + s); };

if (stateFile) writeFileSync(stateFile, JSON.stringify({ seen: '0.0.0', ids: [], fresh: true }));

// Headless Chrome has no mouse, so it answers (hover: none) and the tour takes it for a touch screen (no focus on
// Next, T15). A desktop has a mouse: say so at launch (Emulation.setEmulatedMedia does not cover hover).
const b = await launch({ port: cdpPort, profile: join(outRoot, '.chrome-' + size),
  args: phone ? [] : ['--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4'] });
const { send, evaluate, sleep } = b;
try {
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: DSF, mobile: phone });
  if (!phone) await send('Emulation.setFocusEmulationEnabled', { enabled: true }); // a desktop window has focus
  if (phone) {
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36' });
  }
  const errors = [];
  b.on((d) => {
    if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception ? d.params.exceptionDetails.exception.description : d.params.exceptionDetails.text);
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(d.params.args.map((a) => a.value || a.description || '').join(' '));
  });
  if (nextSteps.length) {
    await send('Fetch.enable', { patterns: [{ urlPattern: '*/api/whatsnew*', requestStage: 'Response' }] });
    b.on(async (d) => {
      if (d.method !== 'Fetch.requestPaused') return;
      const p = d.params, u = new URL(p.request.url);
      try {
        if (u.pathname !== '/api/whatsnew' || p.responseStatusCode !== 200) { await send('Fetch.continueRequest', { requestId: p.requestId }); return; }
        const rb = await send('Fetch.getResponseBody', { requestId: p.requestId });
        const j = JSON.parse(rb.base64Encoded ? Buffer.from(rb.body, 'base64').toString('utf8') : rb.body);
        const all = u.searchParams.get('all') === '1';
        let added = 0;
        if (j && j.ok && Array.isArray(j.steps) && (all || j.steps.length)) {
          const have = new Set(j.steps.map((s) => s.id));
          for (const s of nextSteps) if (!have.has(s.id)) { j.steps.push(s); added++; }
        }
        report.next.injected.push({ url: u.pathname + u.search, server: j.steps.length - added, added });
        await send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 200,
          responseHeaders: (p.responseHeaders || []).filter((h) => !/^(content-length|content-encoding)$/i.test(h.name)),
          body: Buffer.from(JSON.stringify(j)).toString('base64') });
      } catch (e) {
        problem('could not add the next steps to ' + u.pathname + ': ' + e.message);
        try { await send('Fetch.continueRequest', { requestId: p.requestId }); } catch { /* gone */ }
      }
    });
    flow('next steps added from ' + nextDir + ' as ' + nextVersion + ': ' + nextSteps.map((s) => s.id).join(', '));
  }
  const nav = async (u) => { await send('Page.navigate', { url: u }); await sleep(800); for (let i = 0; i < 40; i++) { if (await evaluate('document.readyState') === 'complete') break; await sleep(250); } };
  const tourOpen = () => evaluate("!!document.querySelector('.wn-root.in')");
  const waitTour = async (ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (await tourOpen()) { await sleep(400); return true; } await sleep(250); } return false; };
  const centre = (sel) => evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;const b=e.getBoundingClientRect();if(!b.width)return null;return {x:b.x+b.width/2,y:b.y+b.height/2,w:b.width,h:b.height}})()`);
  // A finger's tap. (Input.synthesizeTapGesture gives no click in headless Chrome; a plain touch start and end does.)
  const tap = async (x, y) => { await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await sleep(40); await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(60); };
  const click = async (sel) => {
    const c = await centre(sel); if (!c) throw new Error('nothing to click: ' + sel);
    if (phone) await tap(c.x, c.y);
    else {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: c.x, y: c.y });
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: c.x, y: c.y, button: 'left', clickCount: 1 });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: c.x, y: c.y, button: 'left', clickCount: 1 });
    }
    await sleep(350); return c;
  };
  const KEYS = { ArrowRight: 39, ArrowLeft: 37, Enter: 13, PageDown: 34, PageUp: 33, Escape: 27, Tab: 9, k: 75 };
  const key = async (k, mods = 0) => {
    const code = KEYS[k];
    const base = { key: k, code: k.length === 1 ? 'Key' + k.toUpperCase() : k, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code, modifiers: mods };
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base, ...(k === 'Enter' ? { text: '\r' } : {}) });
    if (k === 'Enter') await send('Input.dispatchKeyEvent', { type: 'char', ...base, text: '\r' });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
    await sleep(300);
  };
  const swipe = async (dir) => { // 'left' = next
    const y = Math.round(H * 0.62), x0 = dir === 'left' ? W - 60 : 60, x1 = dir === 'left' ? 60 : W - 60;
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
    for (let i = 1; i <= 6; i++) { await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (x1 - x0) * i / 6, y: y + i }] }); await sleep(20); }
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(400);
  };
  const at = () => evaluate("(document.querySelector('.wn-count')||{}).textContent||''");
  const atIndex = async () => evaluate("(()=>{const d=[...document.querySelectorAll('.wn-dot')];return d.findIndex(x=>x.classList.contains('on'))})()");

  // In the page: everything measurable about the step on screen.
  const MEASURE = `(() => {
    const r = document.querySelector('.wn-root'); if (!r) return null;
    const q = (s) => r.querySelector(s), bx = (e) => { const b = e.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), bottom: Math.round(b.bottom), right: Math.round(b.right) }; };
    const copy = q('.wn-copy'), foot = q('.wn-foot'), top = q('.wn-top'), frame = q('.wn-frame'), box = q('.wn-stagebox'), stage = q('.wn-stage');
    const p = [], m = { index: [...r.querySelectorAll('.wn-dot')].findIndex((x) => x.classList.contains('on')), count: (q('.wn-count') || {}).textContent, title: (q('.wn-title') || {}).textContent || '', eyebrow: (q('.wn-eyebrow') || {}).textContent || '' };
    const ft = foot.getBoundingClientRect().top, tb = top.getBoundingClientRect().bottom;
    m.foot = bx(foot); m.top = bx(top); m.copy = bx(copy); m.frame = frame ? bx(frame) : null; m.box = box ? bx(box) : null;
    m.copyScroll = { sh: copy.scrollHeight, ch: copy.clientHeight, oy: getComputedStyle(copy).overflowY };
    const parts = [...copy.querySelectorAll('.wn-eyebrow, .wn-title, .wn-body, .wn-krow')];
    if (parts.length) {
      const first = parts[0].getBoundingClientRect(), last = parts[parts.length - 1].getBoundingClientRect();
      m.textTop = Math.round(first.top); m.textBottom = Math.round(last.bottom);
      if (first.top < tb - 0.5) p.push('words start under the top bar (' + Math.round(first.top) + ' < ' + Math.round(tb) + ')');
      if (m.copyScroll.oy !== 'auto' && m.copyScroll.oy !== 'scroll' && last.bottom > ft + 0.5) p.push('words run under the buttons and cannot be scrolled to (' + Math.round(last.bottom) + ' > ' + Math.round(ft) + ')');
      if ((m.copyScroll.oy === 'auto' || m.copyScroll.oy === 'scroll') && last.bottom > ft + 0.5) m.needsScroll = Math.round(last.bottom - ft);
    }
    for (const e of parts.concat([...copy.querySelectorAll('kbd')])) {
      if (e.scrollWidth > e.clientWidth + 1) p.push('words wider than their box: ' + (e.className || e.tagName) + ' "' + e.textContent.slice(0, 50) + '"');
      const b = e.getBoundingClientRect(); if (b.right > innerWidth + 0.5 || b.left < -0.5) p.push('words past the screen edge: "' + e.textContent.slice(0, 50) + '"');
    }
    // A key row whose keys wrapped under each other.
    for (const k of copy.querySelectorAll('.wn-k')) { const ks = [...k.children]; if (ks.length > 1 && ks[ks.length - 1].getBoundingClientRect().top > ks[0].getBoundingClientRect().top + 4) m.keysWrap = (m.keysWrap || 0) + 1; }
    if (frame) {
      const fb = frame.getBoundingClientRect();
      if (fb.bottom > ft + 0.5) p.push('the animation runs under the buttons (' + Math.round(fb.bottom) + ' > ' + Math.round(ft) + ')');
      if (fb.top < tb - 0.5) p.push('the animation starts under the top bar');
      if (fb.right > innerWidth + 0.5) p.push('the animation is past the right edge');
      if (box) { const bb = box.getBoundingClientRect(); m.scale = +(bb.width / 640).toFixed(3); if (bb.bottom > fb.bottom + 0.5) p.push('the stage is cut at the bottom of its window (' + Math.round(bb.bottom - fb.bottom) + 'px)'); if (bb.height < 40) p.push('the stage is ' + Math.round(bb.height) + 'px high'); }
    }
    // Overlap between the words and the art (phone: stacked).
    if (frame && parts.length) { const fb = frame.getBoundingClientRect(), c = copy.getBoundingClientRect(); if (fb.right > c.left + 1 && fb.left < c.right - 1 && fb.bottom > c.top + 1 && fb.top < c.bottom - 1) p.push('the animation and the words overlap'); }
    // Footer: buttons wrap or are cut.
    for (const e of foot.querySelectorAll('.ds-btn')) { if (e.hidden) continue; const b = e.getBoundingClientRect(); if (b.width && (b.right > innerWidth + 0.5 || b.bottom > innerHeight + 0.5)) p.push('a button is off the screen: ' + e.textContent); if (e.scrollWidth > e.clientWidth + 1) p.push('a button\\'s label is cut: ' + e.textContent); }
    const dots = [...foot.querySelectorAll('.wn-dot')].filter((d) => d.getBoundingClientRect().width); if (dots.length) { const ys = new Set(dots.map((d) => Math.round(d.getBoundingClientRect().top))); m.dotRows = ys.size; } else m.dotRows = 0;
    const cnt = q('.wn-count'); m.countShown = !!(cnt && cnt.getBoundingClientRect().width);
    m.focus = document.activeElement ? (document.activeElement.className || document.activeElement.tagName) : '';
    m.problems = p;
    return m;
  })()`;

  // The stage: its animations, and text cut or out of the stage at a given moment.
  const STAGE = `((frac) => {
    const stage = document.querySelector('.wn-root .wn-stage'); if (!stage) return null;
    const wna = stage.querySelector('.wna'); if (!wna) return { none: true, problems: ['no .wna root: the step has no animation'] };
    const anims = stage.getAnimations({ subtree: true });
    const t = anims.map((a) => { const c = a.effect.getComputedTiming(); const tm = a.effect.getTiming(); return { name: a.animationName || a.constructor.name, dur: Math.round(tm.duration), delay: Math.round(tm.delay || 0), it: tm.iterations, state: a.playState }; });
    // Rule 2 (scripts/test-whatsnew.mjs): each plays once, or a fixed number of times, and stays on its last frame.
    const durs = [...new Set(t.map((x) => x.delay + x.dur * (x.it === Infinity ? 1 : x.it)))];
    const D = t.length ? Math.max(...durs) : 0;
    const p = [];
    if (!t.length) p.push('no animation runs');
    const inf = t.filter((x) => x.it === Infinity); if (inf.length) p.push(inf.length + ' animation(s) never stop: ' + [...new Set(inf.map((x) => x.name))].join(', '));
    if (frac != null) for (const a of anims) { a.pause(); a.currentTime = frac * D + 0; }
    const sb = wna.getBoundingClientRect(), k = sb.width / 640;
    const cut = [], outside = [];
    for (const e of wna.querySelectorAll('*')) {
      const own = [...e.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim()).map((n) => n.textContent.trim()).join(' ');
      if (!own) continue;
      const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) continue;
      const b = e.getBoundingClientRect(); if (!b.width || !b.height) continue;
      // Only what is on screen at this moment: an ancestor faded out hides it too.
      let vis = true; for (let x = e; x && x !== wna; x = x.parentElement) { if (+getComputedStyle(x).opacity < 0.05) { vis = false; break; } } if (!vis) continue;
      if ((cs.overflow !== 'visible' || cs.textOverflow === 'ellipsis') && e.scrollWidth > e.clientWidth + 1 && cs.textOverflow !== 'ellipsis') cut.push(own.slice(0, 40));
      if (b.left < sb.left - 1 || b.right > sb.right + 1 || b.top < sb.top - 1 || b.bottom > sb.bottom + 1) outside.push(own.slice(0, 40) + ' [' + Math.round((b.left - sb.left) / k) + ',' + Math.round((b.top - sb.top) / k) + ' ' + Math.round(b.width / k) + 'x' + Math.round(b.height / k) + ']');
    }
    // Text drawn over other text (two text boxes on top of each other), at this moment.
    const texts = [...wna.querySelectorAll('*')].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())).filter((e) => { const cs = getComputedStyle(e); if (cs.visibility === 'hidden') return false; for (let x = e; x && x !== wna; x = x.parentElement) if (+getComputedStyle(x).opacity < 0.3) return false; return true; });
    const over = [];
    for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) {
      const a = texts[i], c = texts[j]; if (a.contains(c) || c.contains(a)) continue;
      const A = a.getBoundingClientRect(), B = c.getBoundingClientRect();
      const ix = Math.min(A.right, B.right) - Math.max(A.left, B.left), iy = Math.min(A.bottom, B.bottom) - Math.max(A.top, B.top);
      if (ix > 4 * k && iy > 4 * k) over.push('"' + a.textContent.trim().slice(0, 24) + '" / "' + c.textContent.trim().slice(0, 24) + '"');
    }
    return { count: t.length, durs, D, problems: p, cut: [...new Set(cut)], outside: [...new Set(outside)], over: [...new Set(over)].slice(0, 6) };
  })`;
  const resume = "document.querySelector('.wn-root .wn-stage') && document.querySelector('.wn-root .wn-stage').getAnimations({subtree:true}).forEach(a=>a.play())";
  const shot = async (file, clip) => {
    const r = await send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip: { ...clip, scale: 1 } } : {}) });
    writeFileSync(file, Buffer.from(r.data, 'base64'));
  };

  async function measureStep(i, how) {
    const m = await evaluate(MEASURE);
    const fr = await evaluate("(()=>{const f=document.querySelector('.wn-root .wn-frame');if(!f)return null;const b=f.getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height}})()");
    const FR = [0.1, 0.35, 0.6, 1];
    const frames = [];
    for (let f = 0; f < FR.length; f++) {
      const s = await evaluate(STAGE + '(' + FR[f] + ')');
      frames.push(s);
      if (fr) await shot(join(out, `art-${String(i + 1).padStart(2, '0')}-${f}.png`), fr);
      if (f === 2) await shot(join(out, String(i + 1).padStart(2, '0') + '.png'));
    }
    await evaluate(resume);
    const st = frames[0] || {};
    const rec = { n: i + 1, how, ...m, anim: st ? { count: st.count, durs: st.durs, D: st.D, problems: st.problems } : null,
      cut: [...new Set(frames.flatMap((x) => (x && x.cut) || []))], outside: [...new Set(frames.flatMap((x) => (x && x.outside) || []))], over: [...new Set(frames.flatMap((x) => (x && x.over) || []))] };
    report.steps.push(rec);
    const all = [...(m ? m.problems : []), ...((st && st.problems) || [])];
    console.log(`[${size}] ${rec.count} ${rec.title.slice(0, 50)} | anims ${st && st.count} ${(st && st.durs || []).join('/')}ms${all.length ? ' | ' + all.join('; ') : ''}${rec.cut.length ? ' | CUT ' + rec.cut.join(' | ') : ''}${rec.outside.length ? ' | OUT ' + rec.outside.slice(0, 4).join(' | ') : ''}${rec.over.length ? ' | OVER ' + rec.over.slice(0, 3).join(' | ') : ''}${m && m.needsScroll ? ' | scroll ' + m.needsScroll : ''}`);
  }

  // ─── 1. The tour opens by itself after an install ───
  await nav(url + '/?key=' + apiKey);
  const opened = await waitTour(15000);
  flow('opens by itself on a new install: ' + opened);
  if (!opened) { problem('the tour did not open by itself'); throw new Error('no tour'); }
  b.on((d) => { if (d.method === 'Page.frameNavigated' && !d.params.frame.parentId) flow('page navigated to ' + d.params.frame.url.slice(0, 60)); });
  // T13: a sideways swipe in the tour must not also be the browser's Back. The tour sets this on the page while it is up.
  const osb = await evaluate("getComputedStyle(document.documentElement).overscrollBehaviorX");
  flow('page overscroll-behavior-x while the tour is up: ' + osb);
  if (osb !== 'none') {
    problem('the page keeps its overscroll while the tour is up: a right swipe can leave Crundi (T13)');
    if (phone) await evaluate("(()=>{const s=document.createElement('style');s.textContent='html{overscroll-behavior-x:none}';document.head.appendChild(s)})()");
  }
  const N = await evaluate("document.querySelectorAll('.wn-dot').length");
  flow('dots (steps + recap): ' + N + '; version tag: ' + await evaluate("(document.querySelector('.wn-top .ds-tag')||{}).textContent"));
  flow('focus on open: ' + await evaluate("(()=>{const a=document.activeElement;return (a===document.body?'(nothing)':a.textContent.trim().slice(0,20))+'; (hover: none) '+matchMedia('(hover: none)').matches})()"));
  flow('Back hidden on the first step: ' + await evaluate("[...document.querySelectorAll('.wn-foot .ds-btn')].find(b=>/Back/.test(b.textContent)).hidden"));

  // ─── 2. Every step, forward ───
  const fwd = phone ? ['tap Next', 'swipe'] : ['click Next', 'ArrowRight', 'Enter', 'PageDown'];
  for (let i = 0; i < N; i++) {
    const idx = await atIndex();
    if (idx !== i) problem(`expected step ${i + 1}, on ${idx + 1}`);
    await measureStep(i, i === 0 ? 'opened' : fwd[(i - 1) % fwd.length]);
    if (i === N - 1) break;
    const how = fwd[i % fwd.length];
    if (how === 'click Next' || how === 'tap Next') await click('.wn-foot .ds-btn--primary');
    else if (how === 'swipe') await swipe('left');
    else await key(how);
  }
  flow('on the recap: Skip hidden ' + await evaluate("getComputedStyle(document.querySelector('.wn-skip')).visibility") + ', Next reads ' + JSON.stringify(await evaluate("document.querySelector('.wn-foot .ds-btn--primary').textContent")));
  const recapRows = await evaluate("document.querySelectorAll('.wn-recap .wn-li').length");
  flow('recap rows: ' + recapRows);
  const recapFit = await evaluate("(()=>{const l=document.querySelector('.wn-recap');return l?{sh:l.scrollHeight,ch:l.clientHeight}:null})()");
  flow('recap list scrolls: ' + JSON.stringify(recapFit));

  // ─── 3. Back again ───
  const backHidden = () => evaluate("[...document.querySelectorAll('.wn-foot .ds-btn')].find(b=>/Back/.test(b.textContent)).hidden");
  if (!phone) {
    await key('ArrowLeft'); flow('ArrowLeft from the recap: ' + await at());
    await key('PageUp'); flow('PageUp: ' + await at());
    await click('.wn-foot .ds-btn:not(.ds-btn--primary)'); flow('Back: ' + await at());
    // The dots: the first, then the last.
    await click('.wn-dot:first-child'); flow('first dot: ' + await at() + ', Back hidden ' + await backHidden());
    await key('ArrowLeft'); flow('ArrowLeft on the first step: ' + await at());
    const dotHit = await evaluate("(()=>{const d=document.querySelector('.wn-dot');const s=getComputedStyle(d,'::before');const b=d.getBoundingClientRect();return {w:b.width,h:b.height,before:s.inset}})()");
    flow('dot size and hit area: ' + JSON.stringify(dotHit));
    await click('.wn-dot:last-child'); flow('last dot: ' + await at());
  } else {
    await swipe('right'); flow('swipe right from the recap: ' + await at());
    await click('.wn-foot .ds-btn:not(.ds-btn--primary)'); flow('tap Back: ' + await at());
    // A vertical drag is not a swipe.
    const before = await at();
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 700 }] });
    await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 230, y: 500 }] });
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(300);
    flow('vertical drag leaves the step alone: ' + (before === await at()));
    // A long tour on the phone has a count ("6 / 42") in place of its dots, by design (T17): no dots to tap.
    const cd = await evaluate("(()=>{const c=document.querySelector('.wn-count'),d=document.querySelector('.wn-dots');const cb=c.getBoundingClientRect();return {count:c.textContent,countShown:!!cb.width,countBox:[Math.round(cb.x),Math.round(cb.y),Math.round(cb.width),Math.round(cb.height)],dotsShown:!!d.getBoundingClientRect().width}})()");
    flow('count in place of the dots: ' + JSON.stringify(cd));
    if (N > 12 && (!cd.countShown || cd.dotsShown)) problem('phone: expected the count and no dots for ' + N + ' steps: ' + JSON.stringify(cd));
    // To the recap again, its row 3, then Back to the first step as a thumb would.
    await click('.wn-foot .ds-btn--primary'); await click('.wn-foot .ds-btn--primary'); flow('tap Next twice: ' + await at());
  }
  // A recap row opens its step.
  await click('.wn-recap .wn-li:nth-child(3)'); flow('recap row 3 opens: ' + await at() + ' ' + await evaluate("document.querySelector('.wn-title').textContent"));
  if (phone) {
    await click('.wn-foot .ds-btn:not(.ds-btn--primary)'); await click('.wn-foot .ds-btn:not(.ds-btn--primary)');
    flow('tap Back twice: ' + await at() + ', Back hidden ' + await backHidden());
    await swipe('right'); flow('swipe right on the first step: ' + await at());
  }

  // ─── 4. Keys do not reach the app, focus stays in the tour ───
  if (!phone) {
    // The page under the tour is inert while it is up (by design, T14): Tab goes round Skip, Back and Next, and past the
    // last of them to the browser's own controls (the document itself, as headless Chrome reports it), never into the app.
    const walled = await evaluate("(()=>{const k=[...document.body.children].filter(n=>!n.classList.contains('wn-root')&&n.tagName!=='SCRIPT');return {inert:k.filter(n=>n.inert).length,of:k.length}})()");
    flow('page under the tour inert: ' + walled.inert + ' of ' + walled.of + ' children of body');
    if (walled.inert < walled.of) problem('page under the tour not all inert: ' + JSON.stringify(walled));
    const outside = [], seq = [];
    for (let i = 0; i < 12; i++) {
      await key('Tab');
      const f = await evaluate("(()=>{const a=document.activeElement;if(!a||a===document.body||a===document.documentElement)return {where:'document'};const r=a.closest('.wn-root');return {where:r?'tour':'app',what:(a.textContent||'').trim().slice(0,12)||a.id||a.className||a.tagName}})()");
      seq.push(f.where === 'tour' ? f.what : f.where === 'document' ? '(browser)' : 'APP:' + f.what);
      if (f.where === 'app') outside.push(i + 1 + ':' + f.what);
    }
    flow('Tab x12: ' + seq.join(' > '));
    if (outside.length) problem('Tab reached the app under the tour: ' + outside.slice(0, 4).join(', '));
    if (!seq.some((x) => /Next/.test(x)) || !seq.some((x) => /Skip/.test(x))) problem('Tab did not go round the tour\'s buttons: ' + seq.join(' > '));
    await key('k', 2); // Ctrl+K
    const jumped = await evaluate("!!document.querySelector('.ds-dlg.is-open, .jump.is-open, [class*=jump][class*=open], .ds-palette.is-open')");
    flow('Ctrl+K under the tour opens something: ' + jumped);
    if (jumped) problem('Ctrl+K reached the app under the tour');
    await key('Escape');
  } else {
    await click('.wn-skip');
  }
  await sleep(600);
  flow('closed (' + (phone ? 'Skip' : 'Escape') + '): ' + !(await tourOpen()) + ', root gone ' + !(await evaluate("!!document.querySelector('.wn-root')")) + ', page overscroll-behavior-x back to ' + await evaluate("getComputedStyle(document.documentElement).overscrollBehaviorX") + ', inert left: ' + await evaluate("[...document.body.children].filter(n=>n.inert).length"));
  const idle = await evaluate("document.getAnimations().filter(a=>a.playState==='running').map(a=>{const t=a.effect&&a.effect.target;return (a.animationName||a.transitionProperty||'anim')+' on '+(t?(t.className&&t.className.baseVal!=null?t.className.baseVal:t.className)||t.tagName:'?')}).slice(0,10)");
  flow('running animations on the page after closing: ' + JSON.stringify(idle));
  if (idle.length) problem('after closing, still running: ' + idle.join(', '));
  const seenState = await evaluate("fetch('/api/whatsnew',{headers:{Authorization:'Bearer '+localStorage.getItem('crundi_token')}}).then(r=>r.json()).then(d=>d.steps.length)");
  flow('steps /api/whatsnew still offers after closing: ' + seenState);

  // ─── 5. Loaded again: it does not come back ───
  await nav(url + '/');
  const back = await waitTour(7000);
  flow('comes back after a reload: ' + back);
  if (back) problem('the tour came back after it was closed');

  // ─── 6. Opened again from Settings (desktop) or More (phone), as a person would ───
  const visibleBox = (sel) => evaluate(`(()=>{const b=[...document.querySelectorAll(${JSON.stringify(sel)})].find(x=>{const r=x.getBoundingClientRect();return r.width&&r.height});if(!b)return null;const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,top:r.top,bottom:r.bottom,t:b.textContent.trim().slice(0,40)}})()`);
  // Scroll (a finger's drag, or the mouse wheel) until the row is on screen, then press it.
  const reach = async (sel, where) => {
    for (let i = 0; i < 12; i++) {
      const r = await visibleBox(sel);
      if (!r) return null;
      if (r.top >= 0 && r.bottom <= H - (phone ? 8 : 0)) {
        // Only once it has stopped moving (rows that load late push it down).
        await sleep(500); const r2 = await visibleBox(sel);
        if (r2 && Math.abs(r2.y - r.y) < 1) return r2;
        continue;
      }
      const dy = r.bottom > H ? -1 : 1;
      if (phone) {
        const x = Math.round(W / 2), y0 = Math.round(H * (dy < 0 ? 0.8 : 0.45)), y1 = y0 + dy * 220;
        await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0 }] });
        for (let k = 1; k <= 8; k++) { await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y0 + (y1 - y0) * k / 8 }] }); await sleep(16); }
        await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else {
        await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: where.x, y: where.y, deltaX: 0, deltaY: -dy * 300 });
      }
      await sleep(400);
      if (i === 0) flow('scrolled to reach ' + sel);
    }
    return visibleBox(sel);
  };
  const press = async (r) => {
    if (phone) await tap(r.x, r.y);
    else { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r.x, y: r.y }); await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: r.x, y: r.y, button: 'left', clickCount: 1 }); await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r.x, y: r.y, button: 'left', clickCount: 1 }); }
  };
  // The app shows after its sign-in: wait for its shell, not only for the document.
  for (let i = 0; i < 40 && !(await visibleBox(phone ? '.ds-nav__it' : '.tab-btn[data-tab="settings"]')); i++) await sleep(250);
  if (phone) {
    const more = await evaluate("(()=>{const b=[...document.querySelectorAll('button,a')].find(x=>{const r=x.getBoundingClientRect();return r.width&&/^\\s*More\\s*$/.test(x.textContent)});if(!b)return null;const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,cls:b.className}})()");
    flow('More in the bottom bar: ' + JSON.stringify(more));
    if (more) { await tap(more.x, more.y); await sleep(700); }
    await shot(join(out, 'more-sheet.png'));
    const row = await reach('.ds-sheet.is-open [data-action="whats-new"]');
    flow('What\u2019s new row in More: ' + JSON.stringify(row));
    if (row) { await shot(join(out, 'more-sheet-row.png')); await press(row); }
  } else {
    const tab = await visibleBox('.tab-btn[data-tab="settings"]');
    flow('Settings in the top bar: ' + JSON.stringify(tab));
    if (tab) await press(tab);
    for (let i = 0; i < 20 && !(await visibleBox('#settings-panel [data-st-page="whatsnew"]')); i++) await sleep(250);
    const list = await visibleBox('#settings-panel .st-row');
    const row = list ? await reach('#settings-panel [data-st-page="whatsnew"]', list) : null;
    flow('Settings row: ' + JSON.stringify(row));
    if (row) { await shot(join(out, 'settings-whatsnew.png')); await press(row); }
  }
  const re = await waitTour(6000);
  const reN = re ? await evaluate("document.querySelectorAll('.wn-dot').length") : 0;
  flow('opened again: ' + re + (re ? ', ' + reN + ' steps with the recap, starts at ' + await at() : ''));
  if (!re) problem('could not open it again from ' + (phone ? 'More' : 'Settings'));
  if (re) {
    if (phone) { for (let i = 0; i < reN - 1; i++) await click('.wn-foot .ds-btn--primary'); }
    else await click('.wn-dot:last-child');
    flow('at the end: ' + await at() + ', the button reads ' + JSON.stringify(await evaluate("document.querySelector('.wn-foot .ds-btn--primary').textContent.trim()")));
    await click('.wn-foot .ds-btn--primary');
    await sleep(500);
    flow('Done closes it: ' + !(await tourOpen()) + ', page under it no longer inert: ' + await evaluate("![...document.body.children].some(n=>n.inert&&n.id==='app')"));
  }
  // ─── 7. Reduced motion ───
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await evaluate("window.CrundiWhatsNew && fetch('/api/whatsnew?all=1',{headers:{Authorization:'Bearer '+localStorage.getItem('crundi_token')}}).then(r=>r.json()).then(d=>window.CrundiWhatsNew.open(d,{}))");
  await sleep(800);
  const rm = []; const rmNames = [];
  for (let i = 0; i < N - 1; i++) { const c = await evaluate("document.querySelector('.wn-root .wn-stage').getAnimations({subtree:true}).filter(a=>a.playState==='running').map(a=>a.animationName)"); rm.push(c.length); if (c.length) { rmNames.push((i + 1) + ': ' + [...new Set(c)].join(' ')); problem('moves under reduced motion, step ' + (i + 1) + ': ' + [...new Set(c)].join(', ')); } await evaluate("document.querySelector('.wn-foot .ds-btn--primary').click()"); await sleep(120); }
  flow('reduced motion, running animations per step: ' + rm.join(','));
  report.reducedMotion = rm; report.reducedMotionNames = rmNames;
  await evaluate('window.CrundiWhatsNew && window.CrundiWhatsNew.close()');
  report.errors = errors;
  if (errors.length) flow('page errors: ' + JSON.stringify(errors.slice(0, 10)));
} catch (e) {
  problem('walk stopped: ' + e.message);
} finally {
  writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 1));
  await b.close();
}
