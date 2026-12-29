#!/usr/bin/env node
/**
 * test-whatsnew-tour.mjs — the What's new tour's frame and art in a headless browser
 * (app/vendor/crundi-whatsnew.js, src/design-system/whatsnew.css, app/vendor/whatsnew/; the Reviewer's walk,
 * docs/build/next-2-review/tour.md T1-T17).
 *
 * Held to: while the tour is up a sideways swipe cannot take the browser Back (html overscroll-behavior-x: none,
 * T13); the page under it is inert, so Tab and a screen reader stay in the tour, and closing gives the page back
 * as it was (what was inert before stays so, T14); on a touch screen nothing is focused when it opens (T15); on a
 * phone the art's window ends where its stage does (T16); a phone shows "6 / 42" in place of more than 12 dots,
 * and the dots for a short tour (T17); in every step's art, released and waiting (whatsnew/next), no text is
 * drawn over other text or out of the stage at any point of its run (T1, T2), and under reduced motion nothing
 * moves (T3).
 *
 * WN_SHOTS=<folder> keeps the phone tour's pictures of step 6 (chat-model-menu) and the steps in whatsnew/next.
 * Skipped, loudly, with no headless browser. Windows-safe: \r\n normalised, HOME and USERPROFILE in a temp folder.
 * Run: node scripts/test-whatsnew-tour.mjs
 */
import { readFileSync, writeFileSync, existsSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'crundi-wntour-'));
const realHome = process.env.HOME, realProfile = process.env.USERPROFILE;
process.env.HOME = tmp; process.env.USERPROFILE = tmp;
process.env.DATA_DIR = join(tmp, 'data');
let failed = 0, passed = 0;
const ok = (c, l, why) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c || why === undefined ? '' : '\n      ' + (typeof why === 'string' ? why : JSON.stringify(why)).slice(0, 900))); if (c) passed++; else failed++; };

const headless = await import('../src/browser-headless.js');
if (!process.env.CRUNDI_CHROME) {
  if (realHome) process.env.HOME = realHome;
  if (realProfile) process.env.USERPROFILE = realProfile;
  try { const f = headless.findChrome(); if (f) process.env.CRUNDI_CHROME = f; } finally { process.env.HOME = tmp; process.env.USERPROFILE = tmp; }
}
if (!headless.isSupported()) {
  console.log('SKIP  whats-new tour: no headless browser on this machine (set CRUNDI_CHROME). NOT verified here.');
  rmSync(tmp, { recursive: true, force: true });
  process.exit(0);
}

const { getWebappHtml } = await import('../src/webapp-html.js');
const { iconPathsFromPage } = await import('../src/icons.js');
const DSM = await import('../src/design-system.js');
const WN = await import('../src/whatsnew.js');
const main = getWebappHtml('', '1.0.0').replace(/\r\n/g, '\n');
const iconsJs = DSM.iconsScript(iconPathsFromPage(main));
const tokens = (/:root\s*\{[\s\S]*?\n\s*\}/.exec(main) || [''])[0];
const wnDir = join(root, 'app', 'vendor', 'whatsnew');
const editions = WN.listEditions(wnDir);
const released = editions.filter((e) => !WN.isPrerelease(e.version));
const latest = released[released.length - 1];
let nextSteps = [];
try {
  nextSteps = JSON.parse(readFileSync(join(wnDir, 'next', 'steps.json'), 'utf8')).steps
    .map((s) => ({ ...s, art: readFileSync(join(wnDir, 'next', s.art), 'utf8').replace(/\r\n/g, '\n') }));
} catch { nextSteps = []; }

const page = '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
  + '<style>' + tokens + '\n' + DSM.DS_CSS + '\n' + DSM.TABS_CSS + '\nhtml,body{margin:0;height:100%;background:var(--bg0)}</style>'
  + '<script src="/vendor/crundi-icons.js"></script><script src="/vendor/crundi-ds.js"></script><script src="/vendor/crundi-whatsnew.js"></script>'
  + '</head><body class="ds"><header id="under"><button id="outside" type="button">Outside</button></header><div id="already" inert><button type="button">Was inert</button></div></body></html>';
const server = createServer((req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  const send = (type, body, code = 200) => { res.writeHead(code, { 'Content-Type': type }); res.end(body); };
  if (p === '/') return send('text/html; charset=utf-8', page);
  if (p === '/vendor/crundi-icons.js') return send('text/javascript; charset=utf-8', iconsJs);
  if (p === '/steps.json') return send('application/json', JSON.stringify({ latest: latest ? latest.steps.map((s) => ({ ...s, version: latest.version })) : [], next: nextSteps, palette: WN.PALETTE, version: latest ? latest.version : '' }));
  const v = /^\/vendor\/((?:fonts\/)?[a-z0-9._-]+)$/i.exec(p);
  if (v) { const f = join(root, 'app', 'vendor', v[1]); return existsSync(f) ? send(/\.woff2$/.test(f) ? 'font/woff2' : 'text/javascript; charset=utf-8', readFileSync(f)) : send('text/plain', '', 404); }
  return send('application/json', '{"ok":true}');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port;
const H = (msg) => headless.handle(msg);
const LIB = `
  const nap = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
  const D = window.__wn || (window.__wn = await (await fetch('/steps.json')).json());
  const openTour = async (steps) => { CrundiWhatsNew.open({ version: D.version, steps, palette: D.palette }); for (let i = 0; i < 40 && !$('.wn-root.in'); i++) await nap(25); await nap(60); };
  const closeTour = async () => { CrundiWhatsNew.close(); await nap(300); };
  const shown = (e) => !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0;
`;
const evalJs = async (key, code) => {
  const r = await H({ type: 'browserEval', key, code: '(async () => { try { return JSON.stringify(await (async () => {' + LIB + code + '})()); } catch (e) { return JSON.stringify({ thrown: String(e && e.stack || e) }); } })()' }).catch((e) => ({ ok: false, error: e.message }));
  if (!r.ok) return { thrown: r.error };
  try { return JSON.parse(r.result); } catch { return { thrown: 'unreadable: ' + r.result }; }
};
const shots = process.env.WN_SHOTS || '';
if (shots) mkdirSync(shots, { recursive: true });
const shot = async (key, name) => { if (!shots) return; const s = await H({ type: 'browserScreenshot', key }); if (s.ok) writeFileSync(join(shots, name), Buffer.from(s.data, 'base64')); };

// Every text box in the step's art at a moment of its run: drawn out of the stage, or over another text box.
const ART_AT = `const artAt = (frac) => {
  const wna = $('.wn-root .wn-stage .wna'); if (!wna) return { none: true };
  const anims = wna.getAnimations({ subtree: true });
  const end = Math.max(0, ...anims.map((a) => { const t = a.effect.getTiming(); return (t.delay || 0) + t.duration * (t.iterations === Infinity ? 1 : t.iterations); }));
  for (const a of anims) { a.pause(); a.currentTime = frac * end; }
  const sb = wna.getBoundingClientRect(), k = sb.width / 640;
  const vis = (e) => { const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden') return false; for (let x = e; x && x !== wna; x = x.parentElement) if (+getComputedStyle(x).opacity < 0.3) return false; return true; };
  const texts = [...wna.querySelectorAll('*')].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())).filter(vis).filter((e) => e.getBoundingClientRect().width > 0);
  const outside = [], over = [];
  for (const e of texts) { const b = e.getBoundingClientRect(); if (b.left < sb.left - 1 || b.right > sb.right + 1 || b.top < sb.top - 1 || b.bottom > sb.bottom + 1) outside.push(e.textContent.trim().slice(0, 30)); }
  for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) {
    const a = texts[i], c = texts[j]; if (a.contains(c) || c.contains(a)) continue;
    const A = a.getBoundingClientRect(), B = c.getBoundingClientRect();
    if (Math.min(A.right, B.right) - Math.max(A.left, B.left) > 4 * k && Math.min(A.bottom, B.bottom) - Math.max(A.top, B.top) > 4 * k) over.push(a.textContent.trim().slice(0, 24) + ' / ' + c.textContent.trim().slice(0, 24));
  }
  return { outside, over };
};`;

try {
  // ─── The desktop: inert under it, the swipe kept, the dots ───
  const dk = 'wntour-desk';
  let o = await H({ type: 'browserOpen', key: dk, url: base + '/', width: 1440, height: 900, mobile: false, dpr: 1 });
  ok(o.ok, 'the page opens at 1440', o.error);
  let r = await evalJs(dk, `const before = getComputedStyle(document.documentElement).overscrollBehaviorX;
    await openTour(D.latest);
    const o = { before, during: getComputedStyle(document.documentElement).overscrollBehaviorX, underInert: $('#under').inert, rootInert: $('.wn-root').inert, hoverNone: matchMedia('(hover: none)').matches, nextFocused: document.activeElement === $('.wn-foot .ds-btn--primary') };
    $('#outside').focus(); o.outsideFocus = document.activeElement === $('#outside');
    o.dots = shown($('.wn-dots')) && $$('.wn-dot').length; o.count = shown($('.wn-count'));
    await closeTour();
    o.after = getComputedStyle(document.documentElement).overscrollBehaviorX; o.underAfter = $('#under').inert; o.alreadyAfter = $('#already').inert;
    $('#outside').focus(); o.outsideAfter = document.activeElement === $('#outside');
    return o;`);
  ok(!r.thrown && r.before !== 'none' && r.during === 'none' && r.after !== 'none', 'T13: while the tour is up a sideways swipe cannot take the browser Back, and after it closes the page scrolls as before', r);
  ok(r.underInert === true && r.rootInert === false && r.outsideFocus === false, 'T14: the page under the tour is inert while it is up: focus cannot reach it', r);
  ok(r.underAfter === false && r.outsideAfter === true && r.alreadyAfter === true, 'T14: closing gives the page back, and what was inert before stays inert', r);
  // Headless Chrome may report no hover even at 1440; then this only shows the rule is followed either way.
  ok(r.nextFocused === !r.hoverNone, 'Next has the focus when the tour opens where there is a pointer that hovers (here: ' + (r.hoverNone ? 'none, so no focus' : 'one') + ')', r);
  ok(r.dots === latest.steps.length + 1 && r.count === true, 'the desktop keeps its dots beside the count', r);

  // The menus of steps 5 and 6 and each step waiting in whatsnew/next: nothing over other text, nothing out of the
  // stage, from 10% of the run to its end. (Other released steps draw a tooltip or a menu over the page on purpose.)
  const MENUS = ['chat-modes', 'chat-model-menu'];
  const all = [...latest.steps.map((s, i) => ({ n: latest.version + ' ' + (i + 1), s })).filter((x) => MENUS.includes(x.s.id)), ...nextSteps.map((s, i) => ({ n: 'next ' + (i + 1), s }))];
  const bad = [];
  for (const { n, s } of all) {
    r = await evalJs(dk, ART_AT + `await openTour([${JSON.stringify(s)}]); const out = [0.1, 0.35, 0.6, 1].map(artAt); await closeTour(); return out;`);
    if (r.thrown) { bad.push(n + ' ' + s.id + ': ' + r.thrown); continue; }
    const over = [...new Set(r.flatMap((x) => x.over || []))], outside = [...new Set(r.flatMap((x) => x.outside || []))];
    if (over.length || outside.length) bad.push(n + ' ' + s.id + (over.length ? ' OVER ' + over.join(' | ') : '') + (outside.length ? ' OUT ' + outside.join(' | ') : ''));
  }
  ok(all.length === MENUS.length + nextSteps.length && !bad.length, `T1, T2: in the art of ${all.map((x) => x.s.id).join(', ')} no text is drawn over other text or out of the stage, from 10% of its run to its end`, bad.join('\n      ') || all.map((x) => x.s.id));
  // The fold step's pointer taps the button where it is: Show more folded, Show less open.
  const fold = nextSteps.find((s) => s.id === 'chat-long-messages-fold');
  r = fold ? await evalJs(dk, `await openTour([${JSON.stringify(fold)}]); const anims = $('.wn-root .wn-stage .wna').getAnimations({ subtree: true }); const end = 9000; const out = []; for (const f of [0.46, 0.76]) { anims.forEach((a) => { a.pause(); a.currentTime = f * end; }); const p = $('.a-cfo .pt').getBoundingClientRect(), b = $('.a-cfo .bt').getBoundingClientRect(), x = p.left + p.width / 2, y = p.top + p.height / 2; out.push({ f, on: x >= b.left && x <= b.right && y >= b.top && y <= b.bottom, label: [...$$('.a-cfo .lb span')].filter((e) => +getComputedStyle(e).opacity > 0.5).map((e) => e.textContent).join() }); } await closeTour(); return out;`) : null;
  ok(!fold || (Array.isArray(r) && r.every((x) => x.on) && r[0].label === 'Show more' && r[1].label === 'Show less'), 'the fold step\'s pointer taps Show more, then Show less, where each is drawn', r);
  // F53: open, the reply under the bubble stays whole in the stage: its last line too, through the whole open moment.
  r = fold ? await evalJs(dk, `await openTour([${JSON.stringify(fold)}]); const anims = $('.wn-root .wn-stage .wna').getAnimations({ subtree: true }); const sb = $('.a-cfo').getBoundingClientRect(); const out = []; for (const f of [0.56, 0.6, 0.66, 0.72, 0.78]) { anims.forEach((a) => { a.pause(); a.currentTime = f * 9000; }); const last = [...$$('.a-cfo .cl i')].pop().getBoundingClientRect(); out.push({ f, over: Math.round(last.bottom - sb.bottom) }); } await closeTour(); return out;`) : null;
  ok(!fold || (Array.isArray(r) && r.every((x) => x.over <= 0)), 'F53: the fold step, open: the reply\'s last line is whole inside the stage', r);
  // F54: the last page says where the tour's row really is: Settings, or on a phone More, then Settings (the page says which).
  r = await evalJs(dk, `const said = async (where) => { CrundiWhatsNew.open({ version: D.version, steps: D.latest.slice(0, 2), palette: D.palette }, where ? { where } : {}); for (let i = 0; i < 40 && !$('.wn-root.in'); i++) await nap(25); await nap(60); for (let i = 0; i < 2; i++) { $('.wn-foot .ds-btn--primary').click(); await nap(80); } const t = ($('.wn-root .wn-body') || {}).textContent; await closeTour(); return t; }; return { desk: await said(''), phone: await said('More, then Settings') };`);
  ok(/any time from Settings, under What.s new\./.test(r.desk || '') && /any time from More, then Settings, under What.s new\./.test(r.phone || ''), 'F54: the last page says where to open it again: Settings, or More, then Settings', r);
  const pageSrc = readFileSync(join(root, 'src', 'webapp-html.js'), 'utf8').replace(/\r\n/g, '\n');
  ok(/CrundiWhatsNew\.open\(d, \{[\s\S]{0,200}where: isPhone\(\) \? 'More, then Settings' : 'Settings'/.test(pageSrc), 'F54: the page tells it where its row is, by its own phone layout');
  // T4: the pull-aside phone keeps its first bubble whole as the log moves up.
  const pull = latest.steps.find((s) => s.id === 'chat-pull-aside');
  r = pull ? await evalJs(dk, `await openTour([${JSON.stringify(pull)}]); const anims = $('.wn-root .wn-stage .wna').getAnimations({ subtree: true }); const end = Math.max(...anims.map((a) => (a.effect.getTiming().delay || 0) + a.effect.getTiming().duration)); const out = []; for (const f of [0, 0.35, 0.6, 1]) { anims.forEach((a) => { a.pause(); a.currentTime = f * end; }); out.push(Math.round($('.a-c3u .me').getBoundingClientRect().top - $('.a-c3u .ph').getBoundingClientRect().top)); } await closeTour(); return out;`) : null;
  ok(Array.isArray(r) && r.every((t) => t >= 1), 'T4: step 9\'s first bubble stays whole inside the phone through the run (its top below the phone\'s)', r);
  await H({ type: 'browserClose', key: dk });

  // ─── Reduced motion: nothing moves (T3) ───
  const rk = 'wntour-reduced';
  o = await H({ type: 'browserOpen', key: rk, url: base + '/', width: 1440, height: 900, mobile: false, dpr: 1 });
  r = await evalJs(rk, `const moving = [];
    for (const s of [...D.latest, ...D.next]) {
      // Each art's reduced-motion block, applied as it would be: its rules copied out of the @media and put in force.
      await openTour([s]);
      const st = $('.wn-root .wn-stage style'); const css = st ? st.textContent : '';
      const m = /@media\\s*\\(prefers-reduced-motion:\\s*reduce\\)\\s*\\{([\\s\\S]*)\\}\\s*$/.exec(css.trim());
      if (m) { const x = document.createElement('style'); x.textContent = m[1]; $('.wn-root .wn-stage').appendChild(x); }
      await nap(30);
      const run = $('.wn-root .wn-stage').getAnimations({ subtree: true }).filter((a) => a.playState === 'running');
      if (run.length) moving.push(s.id + ': ' + [...new Set(run.map((a) => a.animationName + ' on .' + String(a.effect.target.className).split(' ').join('.')))].join(', '));
      await closeTour();
    }
    return moving;`);
  ok(Array.isArray(r) && !r.length, 'T3: under reduced motion no step\'s art moves', r);
  await H({ type: 'browserClose', key: rk });

  // ─── A phone: 390, touch ───
  const pk = 'wntour-phone';
  o = await H({ type: 'browserOpen', key: pk, url: base + '/', width: 390, height: 844, mobile: true, dpr: 2 });
  ok(o.ok, 'the page opens at 390 (touch)', o.error);
  r = await evalJs(pk, `await openTour(D.latest);
    const fr = $('.wn-frame').getBoundingClientRect(), sb = $('.wn-stagebox').getBoundingClientRect();
    const o = { hoverNone: matchMedia('(hover: none)').matches, focus: document.activeElement === document.body ? 'body' : (document.activeElement && document.activeElement.textContent.trim()), gap: Math.round(fr.bottom - sb.bottom), dots: shown($('.wn-dots')), count: shown($('.wn-count')) && $('.wn-count').textContent };
    $('.wn-foot .ds-btn--primary').click(); $('.wn-foot .ds-btn--primary').click(); await nap(60); o.count3 = $('.wn-count').textContent;
    const c = $('.wn-count').getBoundingClientRect(), n = $('.wn-foot .ds-btn--primary').getBoundingClientRect(); o.countAbove = c.bottom <= n.top + 1 && c.height > 0;
    await closeTour();
    await openTour(D.latest.slice(0, 5)); o.fewDots = shown($('.wn-dots')) && $$('.wn-dot').length; o.fewCount = shown($('.wn-count'));
    await closeTour();
    return o;`);
  ok(!r.thrown && (!r.hoverNone || r.focus !== 'Next'), 'T15: on a touch screen the tour opens with no focus ring on Next', r);
  ok(r.gap <= 1, 'T16: on a phone the art\'s window ends where its stage does (no empty band under it)', r);
  ok(r.dots === false && r.count === '1 / ' + (latest.steps.length + 1) && r.count3 === '3 / ' + (latest.steps.length + 1) && r.countAbove, 'T17: a phone shows the count ("3 / 42") over the buttons in place of more than 12 dots', r);
  ok(r.fewDots === 6 && r.fewCount === false, 'T17: a short tour on a phone keeps its dots', r);
  await H({ type: 'browserClose', key: pk });
  // 360 x 640: the art still fits above the words.
  const sk = 'wntour-small';
  o = await H({ type: 'browserOpen', key: sk, url: base + '/', width: 360, height: 640, mobile: true, dpr: 2 });
  r = await evalJs(sk, `await openTour(D.latest); const art = $('.wn-art').getBoundingClientRect(), fr = $('.wn-frame').getBoundingClientRect(), sb = $('.wn-stagebox').getBoundingClientRect(); const o = { fr: [Math.round(fr.top), Math.round(fr.bottom)], art: [Math.round(art.top), Math.round(art.bottom)], sb: Math.round(sb.height), gap: Math.round(fr.bottom - sb.bottom) }; await closeTour(); return o;`);
  ok(!r.thrown && r.fr[1] <= r.art[1] + 1 && r.sb > 100 && r.gap <= 1, '360 x 640: the art\'s window fits its row, its stage whole and no band under it', r);
  await H({ type: 'browserClose', key: sk });

  // Pictures: the phone tour at step 6 and at each step waiting in whatsnew/next, their art at its end.
  if (shots) {
    const ph = 'wntour-shots';
    await H({ type: 'browserOpen', key: ph, url: base + '/', width: 390, height: 844, mobile: true, dpr: 2 });
    const six = latest.steps.findIndex((s) => s.id === 'chat-model-menu');
    const list = [...(six >= 0 ? [['tour-phone-step6-after.png', 'D.latest', six]] : []), ...nextSteps.map((s, i) => ['tour-phone-next-' + s.id + '.png', '[...D.latest, ...D.next]', latest.steps.length + i])];
    for (const [name, steps, at] of list) {
      await evalJs(ph, `await openTour(${steps}); CrundiWhatsNew.close(); await nap(300); await openTour(${steps}); for (let i = 0; i < ${at}; i++) $('.wn-foot .ds-btn--primary').click(); await nap(120); $('.wn-root .wn-stage').getAnimations({ subtree: true }).forEach((a) => a.finish()); await nap(60); return 1;`);
      await shot(ph, name);
      await evalJs(ph, 'await closeTour(); return 1;');
    }
    await H({ type: 'browserClose', key: ph });
  }
} finally {
  server.close();
  try { rmSync(tmp, { recursive: true, force: true }); } catch { /* leave it */ }
}
console.log(failed ? `\n${failed} FAILED, ${passed} passed` : `\nAll ${passed} whats-new tour checks passed.`);
process.exit(failed ? 1 : 0);
