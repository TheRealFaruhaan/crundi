#!/usr/bin/env node
/**
 * test-chat-fold.mjs — long messages fold in the chat log (card 14802f66d1d1d1d2, docs/build/next-2.md C):
 * app/vendor/claude-chat.js foldBody and src/design-system/chat-log.css .cc-fold, in a headless browser, on the
 * chat mounted as every web host mounts it (the workbench's panels, the compact chat page, the Director's dock).
 *
 * Held to: 10 drawn lines stays whole, 11 folds to 6 with "Show more"; drawn lines, not characters (one long
 * paragraph that wraps folds, and unfolds when the log is wide enough); a new text size measures again; the
 * button is a real button with aria-expanded and aria-controls, 44 high on touch; opened, it stays open through a
 * new message, a reconnect's history and a remount; opening keeps the bubble's top, "Show less" at its end
 * leaves it in view; the whole text is there to copy; the browser's find (the folded text scrolled inside
 * itself), a Tab to a link in the hidden part and a jump with a match open it; Claude's answers never fold; at
 * rest nothing changes and nothing animates; 500 messages open in one pass.
 *
 * FOLD_SHOTS=<folder> keeps pictures (folded and open, 1440 and 390). Skipped, loudly, with no headless browser.
 * Windows-safe: \r\n normalised, HOME and USERPROFILE point at a temp folder.
 * Run: node scripts/test-chat-fold.mjs
 */
import { readFileSync, writeFileSync, existsSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'crundi-fold-'));
const realHome = process.env.HOME, realProfile = process.env.USERPROFILE;
process.env.HOME = tmp; process.env.USERPROFILE = tmp;
process.env.DATA_DIR = join(tmp, 'data');
const read = (...p) => readFileSync(join(root, ...p), 'utf8').replace(/\r\n/g, '\n');
let failed = 0, passed = 0;
const ok = (c, l, why) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c || why === undefined ? '' : '\n      ' + (typeof why === 'string' ? why : JSON.stringify(why)).slice(0, 900))); if (c) passed++; else failed++; };

const headless = await import('../src/browser-headless.js');
if (!process.env.CRUNDI_CHROME) {
  if (realHome) process.env.HOME = realHome;
  if (realProfile) process.env.USERPROFILE = realProfile;
  try { const f = headless.findChrome(); if (f) process.env.CRUNDI_CHROME = f; } finally { process.env.HOME = tmp; process.env.USERPROFILE = tmp; }
}
if (!headless.isSupported()) {
  console.log('SKIP  chat fold: no headless browser on this machine (set CRUNDI_CHROME). NOT verified here.');
  rmSync(tmp, { recursive: true, force: true });
  process.exit(0);
}

const { getWebappHtml } = await import('../src/webapp-html.js');
const { iconPathsFromPage } = await import('../src/icons.js');
const DSM = await import('../src/design-system.js');
const main = getWebappHtml('', '1.0.0').replace(/\r\n/g, '\n');
const iconsJs = DSM.iconsScript(iconPathsFromPage(main));
const tokens = (/:root\s*\{[\s\S]*?\n\s*\}/.exec(main) || [''])[0];
const page = '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
  + '<style>' + tokens + '\n' + DSM.DS_CSS + '\n' + DSM.CHAT_CSS + '\nhtml,body{margin:0;height:100%;background:var(--bg0)}#host{position:fixed;inset:0;display:flex;flex-direction:column}</style>'
  + '<script src="/vendor/crundi-icons.js"></script><script src="/vendor/crundi-ds.js"></script><script src="/vendor/claude-chat.js"></script>'
  + '</head><body class="ds"><div id="host"></div></body></html>';
// A web font that comes late (F23): /held is the page with its font files held back until /release-fonts.
let heldFonts = [];
// Until they come, its text is drawn in a monospace font, not the system's own: the swap then changes the
// lines on every system (Windows' Segoe UI is close enough to Geist that no message crossed 10 lines, VM 30 Dec).
const heldPage = page.split('/vendor/fonts/').join('/vendor/fonts/held-').replace('</style>', ':root{--sans:"Geist",monospace}</style>');
const server = createServer((req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  const send = (type, body, code = 200) => { res.writeHead(code, { 'Content-Type': type }); res.end(body); };
  if (p === '/') return send('text/html; charset=utf-8', page);
  if (p === '/held') return send('text/html; charset=utf-8', heldPage);
  if (p === '/release-fonts') { const h = heldFonts; heldFonts = []; h.forEach((f) => f()); return send('application/json', JSON.stringify({ released: h.length })); }
  const hf = /^\/vendor\/fonts\/held-([a-z0-9._-]+)$/i.exec(p);
  if (hf) { const f = join(root, 'app', 'vendor', 'fonts', hf[1]); heldFonts.push(() => (existsSync(f) ? send('font/woff2', readFileSync(f)) : send('text/plain', '', 404))); return; }
  if (p === '/vendor/crundi-icons.js') return send('text/javascript; charset=utf-8', iconsJs);
  const v = /^\/vendor\/((?:fonts\/)?[a-z0-9._-]+)$/i.exec(p);
  if (v) { const f = join(root, 'app', 'vendor', v[1]); return existsSync(f) ? send(/\.woff2$/.test(f) ? 'font/woff2' : 'text/javascript; charset=utf-8', readFileSync(f)) : send('text/plain', '', 404); }
  return send('application/json', '{"ok":true}');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port;
const H = (msg) => headless.handle(msg);
const evalJs = async (key, code) => {
  const r = await H({ type: 'browserEval', key, code: '(async () => { try { return JSON.stringify(await (async () => {' + LIB + code + '})()); } catch (e) { return JSON.stringify({ thrown: String(e && e.stack || e) }); } })()' }).catch((e) => ({ ok: false, error: e.message }));
  if (!r.ok) return { thrown: r.error };
  try { return JSON.parse(r.result); } catch { return { thrown: 'unreadable: ' + r.result }; }
};
const J = (x) => JSON.stringify(x);
const shots = process.env.FOLD_SHOTS || '';
if (shots) mkdirSync(shots, { recursive: true });
const shot = async (key, name) => { if (!shots) return; const s = await H({ type: 'browserScreenshot', key }); if (s.ok) writeFileSync(join(shots, name), Buffer.from(s.data, 'base64')); };

// Browser code before each check: a mounted chat with a history, and its helpers.
const LIB = `
  const nap = (ms) => new Promise((r) => setTimeout(r, ms));
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const host = document.getElementById('host');
  const lines = (n, w) => Array.from({ length: n }, (_, i) => 'Line ' + (i + 1) + (w ? ' ' + w : '')).join('\\n');
  const user = (id, text, by) => ({ id, kind: 'user', text, by });
  const said = (id, text) => ({ id, kind: 'assistant-text', text });
  window.mountChat = window.mountChat || ((msgs, sid) => { if (window.V) window.V.destroy(); host.innerHTML = ''; window.V = window.CrundiChat.mount(host, { sessionId: sid || 'fold', project: 'demo', apiFetch: () => Promise.resolve(new Response('{}')) }); window.V.applyHistory({ status: 'running', state: 'idle', messages: msgs }); return window.V; });
  const log = () => host.querySelector('.cc-log');
  const bub = (id) => host.querySelector('.cc-entry[data-id="' + id + '"] .cc-fold');
  const btn = (id) => { const b = bub(id); return b && b.querySelector('.cc-fold-btn'); };
  const lh = (id) => parseFloat(getComputedStyle(bub(id).firstChild).lineHeight);
  const textH = (id) => bub(id).firstChild.getBoundingClientRect().height;
  const state = (id) => { const b = bub(id), k = btn(id); return { long: b.classList.contains('is-long'), folded: b.classList.contains('is-folded'), btn: k ? ((k.querySelector('.cc-fold-lbl') || {}).dataset || {}).l || k.textContent.trim() : '', expanded: k ? k.getAttribute('aria-expanded') : null, rows: Math.round(textH(id) / lh(id) * 100) / 100 }; };
`;

const HIST = `[
  user('ten', lines(10)), said('a1', lines(30, 'of an answer that is long')), user('eleven', lines(11)),
  user('wrap', 'A paragraph of one line that wraps. '.repeat(25)),
  user('link', lines(8) + '\\nSee https://example.com/hidden-link for it\\n' + lines(4) + '\\nneedle-at-the-end'),
  user('factory', lines(40, 'of a factory prompt'), 'system'),
  said('a2', 'Done.'),
]`;

try {
  const key = 'fold-1440';
  let o = await H({ type: 'browserOpen', key, url: base + '/', width: 1440, height: 900, mobile: false, dpr: 1 });
  ok(o.ok, 'the page opens at 1440', o.error);

  let r = await evalJs(key, `mountChat(${HIST}); await frame(); return { ten: state('ten'), eleven: state('eleven'), wrap: state('wrap'), factory: state('factory'), answer: !!host.querySelector('.cc-entry[data-id="a1"] .cc-fold'), lh: lh('ten') };`);
  ok(!r.thrown && !r.ten.long && !r.ten.btn && Math.abs(r.ten.rows - 10) < 0.2, '10 drawn lines: shown whole, no control', r);
  ok(r.eleven && r.eleven.folded && r.eleven.btn === 'Show more' && r.eleven.expanded === 'false' && Math.abs(r.eleven.rows - 6) < 0.05, '11 lines: folded to exactly 6 (never half a line), "Show more", aria-expanded false', r.eleven);
  ok(r.factory && r.factory.folded, 'a factory\'s prompt (Crundi\'s, by system) folds too', r.factory);
  ok(r.answer === false, 'Claude\'s answers never fold, however long');
  ok(r.wrap && !r.wrap.long, '925 characters in one paragraph that fits in 10 drawn lines at this width: whole (drawn lines, not characters)', r.wrap);
  await shot(key, 'fold-web-1440-folded.png');

  r = await evalJs(key, `const k = btn('eleven'), b = bub('eleven'); return { tag: k.tagName, type: k.type, controls: k.getAttribute('aria-controls') === b.firstChild.id && !!b.firstChild.id, inside: b.contains(k) && k.getBoundingClientRect().top >= b.firstChild.getBoundingClientRect().bottom - 1, h: Math.round(k.getBoundingClientRect().height), tab: k.tabIndex, chev: !!k.querySelector('svg') };`);
  ok(r.tag === 'BUTTON' && r.type === 'button' && r.controls && r.inside && r.tab === 0 && r.chev, 'the control: a button with a chevron under the text, inside the bubble, a keyboard stop, aria-controls its text', r);

  // The whole text is there to copy.
  r = await evalJs(key, `const b = bub('eleven'); const s = getSelection(); s.removeAllRanges(); const rg = document.createRange(); rg.selectNodeContents(b.firstChild); s.addRange(rg); const t = s.toString(); s.removeAllRanges(); return { t, all: b.firstChild.textContent };`);
  ok(r.t === Array.from({ length: 11 }, (_, i) => 'Line ' + (i + 1)).join('\n') && r.all === r.t, 'folded, the whole text is still there: selecting it and copying gives every line', r.t);

  // Opening keeps the bubble's top; the state survives an update, a reconnect's history and a remount.
  r = await evalJs(key, `log().scrollTop = 0; await frame(); const b = bub('factory'); b.scrollIntoView({ block: 'start' }); log().scrollTop -= 40; await frame();
    const t0 = b.getBoundingClientRect().top; btn('factory').click(); await frame(); const t1 = bub('factory').getBoundingClientRect().top; const open = state('factory');
    window.V.applyEvent({ type: 'entry', entry: { id: 'n1', kind: 'assistant-text', text: 'A new answer' } }); await frame(); const afterNew = state('factory');
    mountChat(${HIST}.concat([said('n1', 'A new answer')])); await frame(); const afterRemount = state('factory');
    window.V.applyHistory({ status: 'running', state: 'idle', messages: ${HIST}.concat([said('n1', 'A new answer'), said('n2', 'And another')]) }); await frame(); const afterReconnect = state('factory');
    return { t0, t1, open, afterNew, afterRemount, afterReconnect, other: state('eleven') };`);
  ok(!r.thrown && Math.abs(r.t0 - r.t1) < 1, 'opening keeps the bubble\'s top where it was', r);
  ok(r.open && !r.open.folded && r.open.btn === 'Show less' && r.open.expanded === 'true' && r.open.rows > 39, 'open: every line, "Show less", aria-expanded true', r.open);
  ok(r.afterNew && !r.afterNew.folded && r.afterRemount && !r.afterRemount.folded && r.afterReconnect && !r.afterReconnect.folded && r.other.folded, 'it stays open through a new message, a remount and a reconnect\'s history; the others stay folded', r);
  await shot(key, 'fold-web-1440-open.png');

  // "Show less" at the end of a long one: the bubble stays in view, at the top of the log.
  r = await evalJs(key, `const k = btn('factory'); k.scrollIntoView({ block: 'end' }); await frame(); const lr = log().getBoundingClientRect(); const before = bub('factory').getBoundingClientRect().top;
    k.click(); await frame(); const b = bub('factory').getBoundingClientRect(); return { before, lrTop: lr.top, lrBottom: lr.bottom, top: b.top, bottom: b.bottom, folded: state('factory').folded };`);
  ok(r.folded && r.before < r.lrTop && r.top >= r.lrTop - 1 && r.bottom <= r.lrBottom + 1, '"Show less" from the end of a long one whose top was above the view: that bubble whole in view, never somewhere else in the log', r);

  // The browser's find, a Tab to a hidden link, a jump with a match.
  r = await evalJs(key, `const t = bub('link').firstChild; const was = state('link').folded; t.scrollTop = 60; await nap(50); await frame(); return { was, now: state('link').folded, top: t.scrollTop };`);
  ok(r.was && r.now === false && r.top === 0, 'find in the page (the folded text scrolled inside itself to the match): it opens, at its top', r);
  r = await evalJs(key, `mountChat(${HIST}, 'fold-tab'); await frame(); const a = bub('link').querySelector('a'); const was = state('link').folded; a.focus(); await nap(50); await frame(); return { was, a: !!a, now: state('link').folded, focused: document.activeElement === a };`);
  ok(r.a && r.was && r.now === false && r.focused, 'a Tab to a link in the hidden part opens it, the link focused', r);
  // F30: the find's match stays where the find put it, in view, once the fold has opened.
  r = await evalJs(key, `mountChat(${HIST}, 'fold-find'); await frame(); const b = bub('factory'); b.scrollIntoView({ block: 'start' }); await frame();
    const t = b.firstChild, tn = t.firstChild, at = tn.textContent.indexOf('Line 30 of'); const rg = document.createRange(); rg.setStart(tn, at); rg.setEnd(tn, at + 7);
    // The browser's find scrolls the folded text inside itself until the match shows, as scrollIntoView does.
    t.scrollTop = rg.getBoundingClientRect().top - t.getBoundingClientRect().top - lh('factory') * 2; const seen = rg.getBoundingClientRect().top;
    await nap(50); await frame(); const lr = log().getBoundingClientRect(), m = rg.getBoundingClientRect();
    return { open: !state('factory').folded, seen: Math.round(seen), now: Math.round(m.top), lrTop: Math.round(lr.top), lrBottom: Math.round(lr.bottom) };`);
  ok(r.open && r.now >= r.lrTop && r.now + 10 <= r.lrBottom && Math.abs(r.now - r.seen) < 2, 'F30: the browser\'s find opens the fold and its match stays where the find showed it, in view', r);

  // A new text size, and a narrower or wider log, measure again; the open state is per chat.
  r = await evalJs(key, `mountChat(${HIST}, 'fold-c'); await frame(); const s0 = state('eleven'), h0 = lh('eleven'); host.style.setProperty('--cc-fs', '1.5'); await nap(60); await frame(); const s1 = state('eleven'), h1 = lh('eleven'); host.style.removeProperty('--cc-fs'); await nap(60); await frame(); return { s0, s1, h0, h1 };`);
  ok(r.h1 > r.h0 && r.s1.folded && Math.abs(r.s1.rows - 6) < 0.05, 'a bigger text size: measured again, still exactly 6 lines of the new size', r);
  r = await evalJs(key, `host.style.right = 'auto'; host.style.width = '2600px'; await nap(80); await frame(); const wide = state('wrap'); host.style.width = '420px'; await nap(80); await frame(); const narrow = state('wrap'), ten = state('ten'); host.style.width = ''; host.style.right = ''; await nap(80); await frame(); return { wide, narrow, ten };`);
  ok(r.wide && !r.wide.long && r.narrow && r.narrow.folded && !r.ten.long, 'resized: the paragraph folds when the log is narrow enough to wrap it past 10 lines, and is whole again when wide; short ones never fold', r);

  // F25: an empty message (a bubble with no width) does not stop the measuring of every other bubble.
  r = await evalJs(key, `mountChat([user('empty', ''), user('ten', lines(10)), said('a', 'An answer')], 'fold-empty'); await frame();
    window.V.applyEvent({ type: 'entry', entry: user('fifteen', lines(15)) }); await frame(); const fifteen = state('fifteen');
    host.style.setProperty('--cc-fs', '1.5'); await nap(60); await frame(); const bigger = state('fifteen'); host.style.removeProperty('--cc-fs'); await nap(60); await frame();
    return { fifteen, bigger, ten: state('ten') };`);
  ok(!r.thrown && r.fifteen.folded && Math.abs(r.fifteen.rows - 6) < 0.05, 'F25: with an empty message in the history, a new 15-line message folds', r);
  ok(r.bigger && r.bigger.folded && Math.abs(r.bigger.rows - 6) < 0.05 && !r.ten.long, 'F25: and a bigger text size measures it again: exactly 6 lines of the new size', r);

  // F32: "Show more" is never copied with the text; two views of one chat on a page: ids unique, opened in both.
  r = await evalJs(key, `mountChat(${HIST}, 'fold-copy'); await frame(); const e = host.querySelector('.cc-entry[data-id="eleven"]'), n = e.nextElementSibling;
    const rg = document.createRange(); rg.setStartBefore(e); rg.setEndAfter(n); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(rg);
    const copied = rg.cloneContents().textContent, selText = sel.toString(); sel.removeAllRanges(); return { copied: copied.includes('Show more') || copied.includes('Show less'), said: selText.includes('Show more'), lines: copied.includes('Line 11'), label: btn('eleven').getAttribute('aria-label') };`);
  ok(!r.thrown && !r.copied && !r.said && r.lines, 'F32: a selection across a folded message holds all its lines and never "Show more"', r);
  ok(/^Show more/.test(r.label || '') && r.label.length > 'Show more'.length, 'F32: the control says which message it opens', r.label);
  r = await evalJs(key, `mountChat(${HIST}, 'fold-two'); const h2 = document.createElement('div'); h2.id = 'host2'; h2.style.cssText = 'position:fixed;left:0;top:0;width:700px;height:600px;display:flex;flex-direction:column'; document.body.appendChild(h2);
    const V2 = window.CrundiChat.mount(h2, { sessionId: 'fold-two', project: 'demo', apiFetch: () => Promise.resolve(new Response('{}')) }); V2.applyHistory({ status: 'running', state: 'idle', messages: ${HIST} }); await frame(); await nap(50);
    const ids = [...document.querySelectorAll('.cc-fold-text')].map((t) => t.id); const ctl = [...document.querySelectorAll('.cc-fold-btn')].every((b) => { const t = document.getElementById(b.getAttribute('aria-controls')); return t && t.closest('.cc-fold') === b.closest('.cc-fold'); });
    btn('eleven').click(); await frame(); const other = h2.querySelector('.cc-entry[data-id="eleven"] .cc-fold'); const o = { unique: new Set(ids).size === ids.length, n: ids.length, ctl, otherOpen: other && !other.classList.contains('is-folded') };
    V2.destroy(); h2.remove(); return o;`);
  ok(!r.thrown && r.unique && r.ctl, 'F32: two views of one chat on the page: every fold id unique, each control naming its own text', r);
  ok(r.otherOpen === true, 'F32: opened in one view, it is open in the other at once', r);

  // F47: a view that is hidden keeps the reader's place when the other view opens or closes a message above it.
  const LONG = `[user('top', lines(11)), ...Array.from({ length: 12 }, (_, i) => said('s' + i, lines(6, 'of an answer'))), user('big', lines(40, 'of a long prompt')),
    ...Array.from({ length: 30 }, (_, i) => said('m' + i, lines(5, 'of an answer in the middle'))), user('low', lines(20))]`;
  const TWO = `mountChat(${LONG}, 'fold-hide'); const h2 = document.createElement('div'); h2.id = 'host2'; h2.style.cssText = 'position:fixed;left:0;top:0;width:700px;height:600px;display:flex;flex-direction:column;background:#000'; document.body.appendChild(h2);
    const V2 = window.CrundiChat.mount(h2, { sessionId: 'fold-hide', project: 'demo', apiFetch: () => Promise.resolve(new Response('{}')) }); V2.applyHistory({ status: 'running', state: 'idle', messages: ${LONG} }); await frame(); await nap(60);
    const log2 = h2.querySelector('.cc-log');
    const place = () => { for (const n of log2.children) { if (!n.offsetHeight || !n.dataset.id) continue; const top = n.offsetTop - (n.offsetParent === log2 ? 0 : log2.offsetTop); if (top + n.offsetHeight > log2.scrollTop) return { id: n.dataset.id, off: Math.round(log2.scrollTop - top) }; } return null; };
    const m = h2.querySelector('.cc-entry[data-id="m12"]'); log2.scrollTop = m.offsetTop - (m.offsetParent === log2 ? 0 : log2.offsetTop) + 20; log2.dispatchEvent(new Event('scroll')); await frame(); await nap(30);
    const before = place();`;
  r = await evalJs(key, `${TWO}
    h2.style.display = 'none'; await frame(); await nap(30);
    btn('big').click(); await frame(); await nap(30);
    h2.style.display = 'flex'; await frame(); await nap(60);
    const opened = place(), otherOpen = !h2.querySelector('.cc-entry[data-id="big"] .cc-fold').classList.contains('is-folded');
    // The other way, from a place of its own: read a little further down, then hidden while the message is closed above.
    log2.scrollTop += 137; log2.dispatchEvent(new Event('scroll')); await frame(); await nap(30); const before2 = place();
    h2.style.display = 'none'; await frame(); await nap(30);
    btn('big').click(); await frame(); await nap(30);
    h2.style.display = 'flex'; await frame(); await nap(60);
    const closed = place(), otherFolded = h2.querySelector('.cc-entry[data-id="big"] .cc-fold').classList.contains('is-folded');
    V2.destroy(); h2.remove(); return { before, opened, before2, closed, otherOpen, otherFolded };`);
  const same = (a, b) => a && b && a.id === b.id && Math.abs(a.off - b.off) <= 1;
  ok(!r.thrown && r.otherOpen && same(r.before, r.opened), 'F47: "Show more" above the place in one view while the other is hidden: shown again, the other is open and the reader is where they were', r);
  ok(!r.thrown && r.otherFolded && same(r.before2, r.closed), 'F47: and "Show less" the other way: shown again, folded, and the reader where they were', r);
  // F48: a long message that comes while the view is hidden folds when it is shown again at the same width.
  r = await evalJs(key, `${TWO}
    h2.style.display = 'none'; await frame(); await nap(30);
    V2.applyEvent({ type: 'entry', entry: user('late', lines(15)) }); await frame(); await nap(30);
    h2.style.display = 'flex'; await frame(); await nap(60);
    const b = h2.querySelector('.cc-entry[data-id="late"] .cc-fold'), o = { folded: b && b.classList.contains('is-folded'), btn: !!(b && b.querySelector('.cc-fold-btn')), place: place(), before };
    V2.destroy(); h2.remove(); return o;`);
  ok(!r.thrown && r.folded && r.btn, 'F48: a long message that came while the view was hidden folds when it is shown again, at the same width', r);
  // F60: a factory result's follow-ups keep their line breaks, as on the PC client.
  r = await evalJs(key, `mountChat([{ id: 'fr', kind: 'factory-result', runId: 'r1', state: 'merged', factory: 'Team', summary: 'Done.', diff: { count: 0, files: [] }, followUps: [{ id: 'F9', text: 'First line\\nSecond line\\nThird line', where: 'a.js' }] }], 'fold-fr'); await frame();
    const fu = host.querySelector('.cc-fr__fu'); if (!fu) return { none: true }; fu.closest('details').open = true; await frame();
    const fuLh = parseFloat(getComputedStyle(fu).lineHeight); return { ws: getComputedStyle(fu).whiteSpace, lines: Math.round(fu.getBoundingClientRect().height / fuLh), text: fu.innerText };`);
  ok(!r.thrown && !r.none && r.ws === 'pre-line' && r.lines === 3, 'F60: a factory result\'s follow-up keeps its line breaks', r);
  // F49: the label's start of the message is cut at a word, with an ellipsis.
  r = await evalJs(key, `mountChat([user('lanes', 'The lanes, in the order they light: 1. Grilled cheese 2. Soup 3. Salad\\n' + lines(12))], 'fold-snip'); await frame(); return { label: btn('lanes').getAttribute('aria-label') };`);
  ok(r.label === 'Show more: The lanes, in the order they light: 1. Grilled\u2026', 'F49: the label is cut at a word, with an ellipsis', r);

  // F24: "Show less" inside an agent's transcript keeps its prompt in view in the panel, and the chat behind stays put.
  r = await evalJs(key, `const agMsgs = Array.from({ length: 40 }, (_, i) => said('ag-m' + i, 'Step ' + i + ' of the agent, with a line of words to read'));
    if (window.V) window.V.destroy(); host.innerHTML = ''; window.V = window.CrundiChat.mount(host, { sessionId: 'fold-ag', project: 'demo', apiFetch: () => Promise.resolve(new Response('{}')) });
    window.V.applyHistory({ status: 'running', state: 'idle', messages: ${HIST}, agents: [{ toolUseId: 'ag1', kind: 'agent', description: 'Explore the code', subagentType: 'Explore', prompt: lines(160, 'of the prompt'), status: 'completed', messages: agMsgs }] });
    await frame(); const logTop0 = log().scrollTop; const trig = document.createElement('button'); host.appendChild(trig); window.V.openAgents('agent', trig); await nap(100);
    const go = document.querySelector('.cc-agrow__open'); if (!go) return { noRow: true }; go.click(); await nap(100); await frame();
    const panel = host.querySelector('.cc-agpanel-body'), pb = () => panel.querySelector('.cc-agpanel-prompt'); const k0 = pb().querySelector('.cc-fold-btn'); if (!k0) return { noBtn: true };
    k0.click(); await frame(); const k = pb().querySelector('.cc-fold-btn'); k.scrollIntoView({ block: 'end' }); await frame(); const st = panel.scrollTop, logTop1 = log().scrollTop;
    k.click(); await frame(); const pr = pb().getBoundingClientRect(), br = panel.getBoundingClientRect();
    return { st, folded: pb().classList.contains('is-folded'), top: Math.round(pr.top), bottom: Math.round(pr.bottom), bTop: Math.round(br.top), bBottom: Math.round(br.bottom), logMoved: log().scrollTop - logTop1 };`);
  ok(!r.thrown && !r.noRow && !r.noBtn && r.folded && r.st > 200 && r.top >= r.bTop - 1 && r.top < r.bBottom && r.logMoved === 0, 'F24: "Show less" at the end of an agent\'s long prompt: the prompt comes into view in its panel, the chat behind does not move', r);

  // At rest: nothing changes, nothing animates.
  r = await evalJs(key, `mountChat(${HIST}, 'fold-d'); await nap(300); let n = 0; const mo = new MutationObserver((l) => { n += l.length; }); mo.observe(host, { subtree: true, childList: true, attributes: true, characterData: true }); await nap(2000); mo.disconnect(); return { n, anims: document.getAnimations().length };`);
  ok(r.n === 0 && r.anims === 0, 'at rest nothing in the chat changes and nothing animates over 2 s', r);

  // 500 messages: one pass, no jump, the end in view.
  r = await evalJs(key, `const m = []; for (let i = 0; i < 250; i++) { m.push(user('u' + i, i % 3 ? 'Short ' + i : lines(14 + (i % 5)))); m.push(said('s' + i, 'Answer ' + i)); }
    const t0 = performance.now(); mountChat(m, 'fold-500'); const t1 = performance.now(); const end1 = log().scrollHeight - log().clientHeight - log().scrollTop; await frame(); await nap(100);
    const end2 = log().scrollHeight - log().clientHeight - log().scrollTop; return { ms: Math.round(t1 - t0), folded: host.querySelectorAll('.cc-fold.is-folded').length, end1, end2 };`);
  ok(r.folded === 84 && Math.abs(r.end1) < 2 && Math.abs(r.end2) < 2, `500 messages: every long one folded in the same pass as the history (${r.ms} ms), landing on the end with no jump`, r);

  await H({ type: 'browserClose', key });

  // F23: a web font that arrives late (font-display: swap) is measured again: no message left folded at 10 lines or
  // whole at 11 under the font it ends with.
  const fk = 'fold-font';
  o = await H({ type: 'browserOpen', key: fk, url: base + '/held', width: 720, height: 900, mobile: false, dpr: 1 });
  ok(o.ok, 'the page opens at 720 with its fonts held back', o.error);
  r = await evalJs(fk, `const pool = 'fold a measure width sample line of test the bubble word is long enough to wrap'.split(' ');
    const text = (k) => Array.from({ length: k }, (_, i) => pool[(i * 7) % pool.length]).join(' ');
    const m = []; for (let k = 60; k <= 200; k += 2) { m.push(user('p' + k, text(k))); }
    mountChat(m, 'fold-font'); await frame(); await nap(50);
    const before = {}; for (let k = 60; k <= 200; k += 2) before[k] = state('p' + k).long;
    const status = document.fonts.status, loaded = [...document.fonts].filter((f) => f.status === 'loaded').length;
    await fetch('/release-fonts'); await document.fonts.ready; await nap(300); await frame();
    const wrong = [];
    for (let k = 60; k <= 200; k += 2) { const b = bub('p' + k), real = Math.round(b.firstChild.scrollHeight / lh('p' + k)), s = state('p' + k); if ((real > 10) !== s.long || (real <= 10 && s.btn)) wrong.push('p' + k + ': ' + real + ' lines, ' + (s.long ? 'folded' : 'whole')); }
    let changed = 0; for (let k = 60; k <= 200; k += 2) { const real = Math.round(bub('p' + k).firstChild.scrollHeight / lh('p' + k)); if ((real > 10) !== before[k]) changed++; }
    return { status, loaded, changed, wrong: wrong.slice(0, 5), nWrong: wrong.length };`);
  ok(!r.thrown && r.status === 'loading' && r.changed > 0, 'F23 (the test itself): the late font changes some messages from 10 to 11 drawn lines or back (' + r.changed + ')', r);
  ok(r.nWrong === 0, 'F23: once the font has come, every message is folded exactly when it is drawn on more than 10 lines', r);
  await H({ type: 'browserClose', key: fk });

  // A phone: 390, touch.
  const pk = 'fold-390';
  o = await H({ type: 'browserOpen', key: pk, url: base + '/', width: 390, height: 844, mobile: true, dpr: 2 });
  ok(o.ok, 'the page opens at 390 (touch)', o.error);
  r = await evalJs(pk, `mountChat(${HIST}, 'fold-p'); await frame(); const k = btn('factory'); return { s: state('factory'), ten: state('ten'), wrap: state('wrap'), h: Math.round(k.getBoundingClientRect().height), coarse: matchMedia('(pointer:coarse)').matches };`);
  ok(r.s && r.s.folded && Math.abs(r.s.rows - 6) < 0.05 && !r.ten.long && r.wrap.folded, '390: folded to 6 lines of the phone\'s text size; the paragraph that was whole at 1440 wraps past 10 here and folds', r);
  ok(!r.coarse || r.h >= 44, '390 on touch: the control is 44 high to a finger', r);
  await evalJs(pk, `bub('factory').scrollIntoView({ block: 'center' }); await frame();`);
  await shot(pk, 'fold-web-390-folded.png');
  await evalJs(pk, `btn('factory').click(); await frame(); bub('factory').scrollIntoView({ block: 'start' }); await frame();`);
  await shot(pk, 'fold-web-390-open.png');
  await H({ type: 'browserClose', key: pk });
} finally {
  try { await headless.shutdown(); } catch { /* gone */ }
  server.close();
  try { rmSync(tmp, { recursive: true, force: true }); } catch { /* Windows holds it a moment */ }
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
