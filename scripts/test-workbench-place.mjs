/**
 * The workbench comes back to where the person was (O-4): src/webapp-html.js (crundi_wb_place), the reader's place in
 * a chat (app/vendor/claude-chat.js, CrundiChat.place) and the compact chat page.
 *
 * In a headless browser (skipped, loudly, when the machine has none), the whole page against a stub server:
 *   - at 1920 with more panels than fit, at 900 and at 390 (touch), a reload, a project switched away and back, and a
 *     restart of the server (the chats come back parked) keep the shown panel, the focus, the sideways scroll, the
 *     sizes and the order; the first frame that draws the panels is already there, and nothing takes the focus;
 *   - a widget's pane, whose list arrives after the first drawing, keeps its place and the sizes beside it;
 *   - a panel laid over the screen is there again, and Esc leaves it for good;
 *   - a panel that is gone falls back to the first one, and is shown again when it comes back;
 *   - a link or a notification that opens a chat wins, in this project and in another;
 *   - with a global widget's pane in both projects, a switch opens each at its own place and writes nothing (F224); a
 *     terminal the page gives the keyboard by itself is not kept; odd stored JSON is as good as none;
 *   - nothing is written while idle, a scroll is written once, and storage that refuses changes nothing else;
 *   - a chat opens where its reader had stopped; one followed at its newest message keeps nothing.
 *
 * Windows-safe: files read are normalised \r\n -> \n; HOME and USERPROFILE point at a temp folder.
 */
import { readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { PAGE_WATCH, SETTLE } from './settle.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'crundi-wb-place-'));
const realHome = process.env.HOME;
const realUserProfile = process.env.USERPROFILE;
process.env.HOME = tmp;
process.env.USERPROFILE = tmp;
process.env.CRUNDI_DATA_DIR = join(tmp, 'data');

const read = (...p) => readFileSync(join(root, ...p), 'utf8').replace(/\r\n/g, '\n');
let passed = 0, failed = 0;
function ok(cond, name, detail) {
  if (cond) { passed++; console.log('  ok   ' + name); }
  else { failed++; console.log('  FAIL ' + name + (detail ? '\n       ' + String(detail).split('\n').join('\n       ') : '')); }
}

console.log('workbench place: the source');
const HTML = read('src', 'webapp-html.js');
const PAGE = read('app', 'vendor', 'crundi-chat-page.js');
ok(!/setInterval\([^\n]*wbPlace/.test(HTML), 'the place is written on a change, never on a clock');
ok(/place: window\.CrundiChat\.place\(t\.id, localStorage\)/.test(HTML) && /window\.sessionStorage/.test(PAGE) && /place: chatPlaceOpt\(\)/.test(PAGE),
  'a chat\'s place: the workbench keeps it on the device, the compact page for its own reload');
ok(/k\.indexOf\('crundi_chat_at_'\) !== 0/.test(read('app', 'vendor', 'claude-chat.js')), 'a chat\'s place ages out with the drafts');

console.log('workbench place: in a browser');
const headless = await import('../src/browser-headless.js');
if (!process.env.CRUNDI_CHROME) {
  process.env.HOME = realHome || tmp;
  if (realUserProfile) process.env.USERPROFILE = realUserProfile;
  try { const found = headless.findChrome(); if (found) process.env.CRUNDI_CHROME = found; } finally { process.env.HOME = tmp; process.env.USERPROFILE = tmp; }
}
if (!headless.isSupported()) {
  console.log('  SKIP the browser checks: no headless browser on this machine (set CRUNDI_CHROME). NOT verified here.');
} else {
  const { getWebappHtml } = await import('../src/webapp-html.js');
  const SP = await import('../src/style-page.js');
  const DSM = await import('../src/design-system.js');
  const main = getWebappHtml('', '1.0.0');
  const iconsJs = DSM.iconsScript(SP.iconPathsFromPage(main.replace(/\r\n/g, '\n')));
  // What each painted frame shows of the workbench, from the page's first moment, and every write of the place.
  const SAMPLER = `<script>(() => {
    const log = window.__frames = [], writes = window.__writes = [];
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) { if (/^crundi_(wb_place|chat_at_)/.test(k)) { writes.push(k); if (window.__refuse) throw new Error('refused'); } return set.call(this, k, v); };
    // Its own frames are the browser's (not counted by settle()); it samples for 2.5 s from the first frame that draws the
    // panels, not from the page's start, which a loaded machine can put later than that (9eb48e45726df8d5).
    const raf = window.requestAnimationFrame.bind(window);
    let t0 = 0;
    const f = () => {
      const g = document.getElementById('term-grid');
      if (g && g.querySelector('.term-cell') && g.clientWidth) {
        const c = document.querySelector('#shl-strip:not([hidden]) [aria-selected="true"]'), fo = g.querySelector('.term-cell.is-focus');
        const l = JSON.stringify({ chip: c ? c.dataset.key : '', focus: fo ? fo.dataset.cellkey : '', left: Math.round(g.scrollLeft) });
        if (log[log.length - 1] !== l) log.push(l);
        if (!t0) t0 = performance.now();
      }
      if (!t0 || performance.now() - t0 < 2500) raf(f);
    };
    raf(f);
  })();</script>`;
  // After the sampler: settle() (scripts/settle.mjs) waits for what the page has under way, the widget list that comes late too.
  const page = main.replace('<head>', '<head>' + SAMPLER + PAGE_WATCH);

  const project = (a) => ({ alias: a, path: join(tmp, a), name: a, icon: '' });
  const fixture = (...f) => JSON.parse(read('scripts', 'fixtures', ...f));
  const JOURNAL = fixture('factory-journal-v1.json');
  const RUN = { id: 'run_r7', short: 'r7', factoryName: 'A factory with a very long name that no header has the room for', project: 'demo', managerChatId: 'chat_dir', status: 'running', handoffs: 34, createdAt: new Date().toISOString(), view: fixture('factory-view', 'r7-running.json').view };
  const projects = [project('demo'), project('other')];
  let terminals, widgets, widgetDelay;
  const chat = (id, i, p) => ({ id, project: p || 'demo', title: 'Chat ' + id, order: i, status: 'running', kind: 'ui', state: 'idle' });
  const reset = (n) => { terminals = Array.from({ length: n }, (_, i) => chat('c' + (i + 1), i)).concat([chat('o1', 0, 'other'), chat('o2', 1, 'other')]); widgets = []; widgetDelay = 0; };
  const park = () => { terminals = terminals.map((t) => Object.assign({}, t, { kind: 'parked', paneKind: 'ui', status: 'parked', reason: 'restart', parkedAt: Date.now() })); };
  const streams = new Set();
  const state = () => ({ role: 'owner', projects, terminals, services: [] });
  const push = () => { for (const s of streams) s.write('event: state\ndata: ' + JSON.stringify(state()) + '\n\n'); };
  const server = createServer((req, res) => {
    const u = new URL(req.url, 'http://x'), p = u.pathname;
    const json = (o) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    const html = (h) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(h); };
    if (p === '/') return html(page);
    if (p === '/seed') return html('<!DOCTYPE html><script>localStorage.clear();sessionStorage.clear();localStorage.setItem("crundi_token","tok");localStorage.setItem("crundi_refresh","ref");localStorage.setItem("crundi_last_project","demo");'
      + (u.searchParams.get('stack') ? 'localStorage.setItem("crundi_mobile_mosaic","0");' : '') + 'location.replace("/' + (u.searchParams.get('run') ? '#factory-run=' + u.searchParams.get('run') : '') + '");</script>');
    if (p === '/vendor/crundi-icons.js') { res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' }); return res.end(iconsJs); }
    const vm = /^\/vendor\/([a-z0-9._-]+)$/i.exec(p);
    if (vm) {
      const f = join(root, 'app', 'vendor', vm[1]);
      if (!existsSync(f)) { res.writeHead(404); return res.end(''); }
      res.writeHead(200, { 'Content-Type': vm[1].endsWith('.css') ? 'text/css' : 'text/javascript; charset=utf-8' });
      return res.end(readFileSync(f));
    }
    if (p === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write('event: state\ndata: ' + JSON.stringify(state()) + '\n\n');
      streams.add(res); req.on('close', () => streams.delete(res));
      return;
    }
    if (p === '/api/widgets') { const list = u.searchParams.get('project') === 'demo' ? widgets.filter((w) => w.project !== 'other') : widgets.filter((w) => w.global || w.project === 'other'); setTimeout(() => json({ ok: true, widgets: list }), widgetDelay); return; }
    if (p === '/api/projects') return json({ projects });
    if (p === '/api/state') return json(state());
    if (p === '/api/status') return json({ uptime: '1m', projectCount: 2 });
    if (p === '/api/handshake') return json({ ok: true, server: { version: '1.0.0', capabilities: ['handshake', 'factory-run-view'] } });
    if (p === '/api/factory-runs/get') return json({ ok: true, run: RUN });
    if (p === '/api/factory-runs/events') return json({ ok: true, events: JOURNAL.events, from: Number(u.searchParams.get('from')) || 0, total: JOURNAL.events.length });
    if (p === '/api/whatsnew') return json({ ok: true, steps: [] });
    if (p.startsWith('/api/')) return json({ ok: true });
    res.writeHead(404); res.end('');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const H = (msg) => headless.handle(msg);
  const evalJs = async (key, code) => {
    const r = await H({ type: 'browserEval', key, code: '(async () => { try { return JSON.stringify(await (async () => {' + code + '})()); } catch (e) { return JSON.stringify({ thrown: String(e && e.stack || e) }); } })()' }).catch((e) => ({ ok: false, error: e.message }));
    if (!r.ok) return { thrown: r.error };
    try { return JSON.parse(r.result); } catch { return { thrown: 'unreadable: ' + r.result }; }
  };
  const LIB = `
    const nap = (ms) => new Promise((r) => (window.__st || setTimeout)(r, ms));
    const wait = async (f, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = f(); if (v) return v; await nap(40); } return null; };
    ${SETTLE}
    const G = () => document.getElementById('term-grid');
    const cell = (k) => G().querySelector('.term-cell[data-cellkey="' + k + '"]');
    const go = (a) => document.querySelector('.shl-rail__it[data-project="' + a + '"]').click();
    const place = () => {
      const g = G(), box = g.getBoundingClientRect(), chip = document.querySelector('#shl-strip:not([hidden]) [aria-selected="true"]'), fo = g.querySelector('.term-cell.is-focus'), full = g.querySelector('.pane-full'), a = document.activeElement;
      return { focus: fo ? fo.dataset.cellkey : '', chip: chip ? chip.dataset.key : '', left: Math.round(g.scrollLeft), top: Math.round(g.scrollTop), max: g.scrollWidth - g.clientWidth,
        seen: [...g.querySelectorAll('.term-cell')].filter((c) => { const r = c.getBoundingClientRect(); return r.width > 1 && r.left < box.right - 3 && r.right > box.left + 3 && r.top < box.bottom - 3 && r.bottom > box.top + 3; }).map((c) => c.dataset.cellkey),
        order: [...g.querySelectorAll('.term-cell')].map((c) => c.dataset.cellkey), sizes: [...g.querySelectorAll('.mosaic-leaf, .mosaic-split .mosaic-split')].map((l) => Math.round(parseFloat(l.style.flex) * 10)),
        full: full ? full.dataset.cellkey : '', typing: !!(a && /^(TEXTAREA|INPUT)$/.test(a.tagName)), frames: window.__frames, writes: window.__writes.length };
    };
  `;
  // A page is read once it has done what it was doing (settle()), not at a fixed 700 or 900 ms: on a busy PC the widget
  // list, which comes half a second late here, came later still and the place was read without its pane.
  const landed = 'await wait(() => G() && G().querySelectorAll(".term-cell").length > 1); await nap(700); await settle(); return place();';
  const opened = async (key, w, h, mobile, stack) => {
    const o = await H({ type: 'browserOpen', key, url: base + '/seed' + (stack ? '?stack=1' : ''), width: w, height: h, mobile: !!mobile, dpr: 1 });
    if (!o.ok) return { thrown: o.error };
    return evalJs(key, LIB + landed);
  };
  const reload = async (key) => { await H({ type: 'browserNavigate', key, url: base + '/' }); return evalJs(key, LIB + landed); };
  const same = (a, b, keys) => keys.every((k) => JSON.stringify(a[k]) === JSON.stringify(b[k]));
  const J = (...x) => x.map((o) => JSON.stringify(o)).join('\n');

  try {
    // ── 1920: more panels than fit ──
    {
      const key = 'wbp-wide', all = ['focus', 'left', 'order', 'sizes'];
      reset(8);
      widgets = [{ id: 'w1', title: 'Board', state: 'open', slot: 'cell', project: 'demo', rev: 1 }];
      let r = await opened(key, 1920, 1080);
      ok(r.max > 200 && r.order && r.order.length === 9 && r.order.includes('widget:w1'), '1920: nine panels, more than fit', J(r));
      // Uneven sizes and an order of the person's own, as the page keeps them; then a place.
      await evalJs(key, LIB + `const m = JSON.parse(localStorage.getItem('crundi_wb_mosaic')); const k = m.demo.kids; const w = k.find((x) => x.key === 'widget:w1'); k.splice(k.indexOf(w), 1); k.splice(2, 0, w); m.demo.sizes = [8, 14, 9, 13, 10, 12, 11, 13, 10]; localStorage.setItem('crundi_wb_mosaic', JSON.stringify(m)); return 1;`);
      widgetDelay = 500;
      r = await reload(key);
      ok(r.order && r.order[2] === 'widget:w1' && r.sizes[2] === 90 && r.sizes[1] === 140, '1920: a widget\'s pane whose list arrives late keeps its place and the sizes beside it', J(r));
      const was = await evalJs(key, LIB + `G().scrollLeft = 260; const c = cell('live:c6'); c.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); await nap(600); await settle(); return place();`);
      ok(was.left === 260 && was.focus === 'live:c6', '1920: somewhere', J(was));
      r = await reload(key);
      ok(same(r, was, all) && !r.typing, '1920: a reload comes back to it: focus, sideways scroll, sizes, order; the focus is not taken', J(was, r));
      ok(r.frames && r.frames.length && JSON.parse(r.frames[0]).focus === 'live:c6' && JSON.parse(r.frames[0]).left > 0 && r.frames.every((f) => JSON.parse(f).focus === 'live:c6'), '1920: from the first frame that draws the panels', J(r.frames));
      r = await evalJs(key, LIB + `go('other'); await nap(900); await settle(); const o = place(); go('demo'); await nap(1100); await settle(); return { o, d: place() };`);
      ok(r.o && r.o.focus === 'live:o1' && r.o.left === 0 && same(r.d, was, all), '1920: another project and back', J(was, r));
      r = await evalJs(key, LIB + `const n = window.__writes.length; await nap(1500); await settle(); const idle = window.__writes.length - n; for (let i = 0; i < 6; i++) { G().scrollLeft = 100 + i * 10; await nap(30); } await nap(600); await settle(); return { idle, scroll: window.__writes.length - n };`);
      ok(r.idle === 0 && r.scroll === 1, '1920: nothing written while idle, a scroll once when it stops', J(r));
      // A panel over the whole screen.
      r = await evalJs(key, LIB + `cell('live:c3').querySelector('.term-full').click(); await nap(500); await settle(); return place();`);
      ok(r.full === 'live:c3', '1920: a panel over the whole screen', J(r));
      // (This browser may give the page its own full screen; a reload ends that, never the kept panel.)
      r = await reload(key);
      ok(r.full === 'live:c3', '1920: it is over the screen again after a reload', J(r));
      r = await evalJs(key, LIB + `const c = cell('live:c3').getBoundingClientRect(); const covers = c.width >= innerWidth - 1 && c.height >= innerHeight - 1; go('other'); await nap(700); await settle(); const o = place(); const body = document.body.classList.contains('has-pane-full'); go('demo'); await nap(900); await settle(); const b = place(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await nap(300); await settle(); return { covers, o: o.full, body, back: b.full, esc: place().full };`);
      ok(r.covers && r.o === '' && !r.body && r.back === 'live:c3' && r.esc === '', '1920: it covers the app, belongs to its project alone, and Esc leaves it', J(r));
      r = await reload(key);
      ok(r.full === '', '1920: once left it stays left', J(r));
      // The server restarts: the chats come back parked, on the open page and after a reload.
      await evalJs(key, LIB + `G().scrollLeft = 240; cell('live:c6').dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); await nap(600); await settle(); return 1;`);
      park(); push();
      r = await evalJs(key, LIB + 'await nap(900); await settle(); return place();');
      const parked = await reload(key);
      ok(r.focus === 'live:c6' && r.left === 240 && same(parked, r, all) && same(r, was, ['order', 'sizes']), '1920: the chats come back parked in the same place', J(r, parked));
      // Gone, then there again.
      const keep = terminals;
      terminals = keep.filter((t) => t.id !== 'c6'); push();
      r = await evalJs(key, LIB + 'await nap(700); await settle(); return place();');
      const gone = await reload(key);
      terminals = keep; push();
      const back = await evalJs(key, LIB + 'await nap(700); await settle(); return place();');
      ok(r.focus === 'live:c1' && gone.focus === 'live:c1' && back.focus === 'live:c6', '1920: a panel that is gone falls back to the first; it is taken up again when it comes back', J(r, gone, back));
    }

    // ── 390, one at a time, and 900 ──
    for (const [w, h, mobile] of [[390, 844, true], [900, 900, false]]) {
      const key = 'wbp-' + w;
      reset(6);
      let r = await opened(key, w, h, mobile);
      ok(r.chip === 'live:c1' && r.order && r.order.length === 6, `${w}: opens at the first panel when nothing is kept`, J(r));
      const was = await evalJs(key, LIB + `document.querySelector('#shl-strip [data-key="live:c4"]').click(); await nap(700); await settle(); return place();`);
      ok(was.chip === 'live:c4' && was.seen.includes('live:c4'), `${w}: the fourth panel shown by its chip`, J(was));
      r = await reload(key);
      ok(same(r, was, ['chip', 'focus', 'seen', 'order', 'sizes']) && !r.typing, `${w}: a reload shows it again, and nothing takes the focus`, J(was, r));
      ok(r.frames && r.frames.length && r.frames.every((f) => JSON.parse(f).chip === 'live:c4'), `${w}: the first panel never flashes`, J(r.frames));
      r = await evalJs(key, LIB + `go('other'); await nap(900); await settle(); const o = place(); go('demo'); let moved = 0; for (let i = 0; i < 12; i++) { await new Promise(requestAnimationFrame); moved = Math.max(moved, Math.abs(cell('live:c4').getBoundingClientRect().left - G().getBoundingClientRect().left)); } await nap(800); await settle(); return { o, d: place(), moved };`);
      ok(r.o && r.o.focus === 'live:o1' && same(r.d, was, ['chip', 'focus', 'seen']) && !r.d.typing, `${w}: another project and back`, J(was, r));
      if (mobile) ok(r.moved < 12, `${w}: it does not slide in from the first column`, J(r.moved));
      park(); push();
      const live = await evalJs(key, LIB + 'await nap(800); await settle(); return place();');
      r = await reload(key);
      ok(same(live, was, ['chip', 'focus', 'seen']) && same(r, was, ['chip', 'focus', 'seen']), `${w}: the server restarted, the chats parked: still the fourth`, J(live, r));
      // A link wins, here and in another project; the place follows it.
      r = await evalJs(key, LIB + `window.crundiOpenChat('c2'); await nap(600); await settle(); const a = place(); window.crundiOpenChat('o2'); await nap(1000); await settle(); const b = place(); go('demo'); await nap(900); await settle(); return { a, b, c: place() };`);
      ok(r.a && r.a.chip === 'live:c2' && r.a.seen.includes('live:c2') && r.b.focus === 'live:o2' && r.b.seen.includes('live:o2') && r.c.focus === 'live:c2', `${w}: a link or a notification wins, and becomes the place`, J(r));
      r = await reload(key);
      ok(r.chip === 'live:c2', `${w}: after a reload too`, J(r));
      r = await evalJs(key, LIB + `window.__refuse = true; document.querySelector('#shl-strip [data-key="live:c5"]').click(); await nap(500); await settle(); return place();`);
      ok(r.chip === 'live:c5' && r.seen.includes('live:c5'), `${w}: storage that refuses changes nothing else`, J(r));
    }

    // ── F224 ──
    for (const [w, h, mobile] of [[900, 900, false], [390, 844, true]]) {
      const key = 'wbp-glob-' + w;
      reset(4);
      terminals.push(chat('o3', 2, 'other'));
      widgets = [{ id: 'wg', title: 'Everywhere', state: 'open', slot: 'cell', project: '', global: true, rev: 1 }, { id: 'wo', title: 'Of the other', state: 'open', slot: 'cell', project: 'other', rev: 1 }];
      await opened(key, w, h, mobile);
      const kept = `const kept = () => JSON.parse(localStorage.getItem('crundi_wb_place') || '{}'), chip = (k) => document.querySelector('#shl-strip [data-key="' + k + '"]').click();`;
      const r = await evalJs(key, LIB + kept + `
        await wait(() => cell('widget:wg')); chip('widget:wg'); await nap(500); await settle(); const a = place();
        go('other'); await nap(1100); await settle(); const b = place(), wrote = kept().other || null;
        chip('live:o2'); await nap(400); await settle(); go('demo'); await nap(1100); await settle(); const c = place(); go('other'); await nap(1100); await settle();
        return { a, b, wrote, c, d: place(), kept: kept() };`);
      ok(r.a && r.a.chip === 'widget:wg' && r.b.order.includes('widget:wg') && r.b.order.includes('widget:wo') && r.b.chip === 'live:o1' && r.wrote === null, `${w}: with a global widget's pane shown, another project opens at its own first panel, and the page writes no place for it (F224)`, J(r));
      ok(r.c && r.c.chip === 'widget:wg' && r.d.chip === 'live:o2' && r.kept.demo.shown === 'widget:wg' && r.kept.other.shown === 'live:o2', `${w}: and each comes back at its own`, J(r));
      const odd = [];
      for (const v of ['5', '"x"', '[1]', 'null', '{"demo":7}']) {
        await evalJs(key, `for (const k of ['crundi_wb_place', 'crundi_wb_cells', 'crundi_wb_mosaic', 'crundi_term_font', 'crundi_font_default']) localStorage.setItem(k, ${JSON.stringify(v)}.replace('{"demo":7}', k === 'crundi_wb_place' ? '{"demo":7}' : '{}')); localStorage.setItem('crundi_last_project', 'demo'); return 1;`);
        await reload(key);
        odd.push(await evalJs(key, LIB + kept + `chip('live:c3'); await nap(500); await settle(); return { v: ${JSON.stringify(v)}, chip: place().chip, kept: (kept().demo || {}).shown };`));
      }
      ok(odd.every((x) => x.chip === 'live:c3' && x.kept === 'live:c3'), `${w}: stored JSON that is no object is as good as none: a press shows its panel and is kept`, J(...odd));
    }
    {
      const key = 'wbp-term';
      reset(4);
      terminals[0] = Object.assign(terminals[0], { kind: 'terminal' });
      await opened(key, 1920, 1080);
      await evalJs(key, `localStorage.setItem('crundi_wb_place', JSON.stringify({ demo: { shown: 'live:gone', focus: 'gone' } })); return 1;`);
      await reload(key);
      const r = await evalJs(key, LIB + `
        const kept = () => (JSON.parse(localStorage.getItem('crundi_wb_place') || '{}').demo || {}).focus, tab = (t) => document.querySelector('#tab-bar .tab-btn[data-tab="' + t + '"]').click();
        tab('kanban'); await nap(400); await settle(); tab('workbench'); await nap(600); await settle();
        const a = document.activeElement, out = { typing: !!(a && a.closest('.term-cell') && a.closest('.term-cell').dataset.cellkey), byPage: kept() };
        cell('live:c1').dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); await nap(200); await settle(); out.byPress = kept();
        return out;`);
      ok(r.typing && r.byPage === 'gone' && r.byPress === 'c1', '1920: a terminal the page gives the keyboard by itself is not kept as the place; a press on it is (F224)', J(r));
    }

    // A stored layout that is damaged, or empty of panels, is laid out anew; never a blank Workbench (UAT r4).
    {
      const key = 'wbp-mosaic', seen = [];
      reset(3);
      await opened(key, 1920, 1080);
      for (const v of ['{"demo":{"uat7e":7}}', '{"uat7e":7,"demo":7}', '{"demo":{"t":"split","dir":"row","kids":[{"t":"leaf"}],"sizes":[100]}}', '{"demo":{"t":"split","kids":3}}']) {
        await evalJs(key, `localStorage.setItem('crundi_wb_mosaic', ${JSON.stringify(v)}); return 1;`);
        await reload(key);
        seen.push(await evalJs(key, `return [...document.querySelectorAll('#term-grid .term-cell')].filter((e) => e.checkVisibility() && e.offsetWidth > 100).length;`));
      }
      ok(seen.every((n) => n >= 3), '1920: a damaged stored layout is laid out anew, every panel in sight', J(seen));
    }

    // ── 390, all stacked ──
    {
      const key = 'wbp-stack';
      reset(5);
      let r = await opened(key, 390, 844, true, true);
      const was = await evalJs(key, LIB + `const g = G(); g.scrollTop = Math.round((g.scrollHeight - g.clientHeight) * 0.6); await nap(700); await settle(); return place();`);
      r = await reload(key);
      ok(was.top > 100 && Math.abs(r.top - was.top) < 3 && r.chip === was.chip, '390 stacked: the stack comes back as far down as it was', J(was, r));
    }

    // The run screen's docked Director chat, its header as the page draws it: "Director" and the short id are whole at any
    // width, the factory's name is what gives way (here, as it needs the whole page).
    {
      const key = 'wbp-dock';
      reset(2); terminals[0].id = 'chat_dir';
      await H({ type: 'browserOpen', key, url: base + '/seed?run=run_r7', width: 1920, height: 1000, dpr: 1 });
      const r = await evalJs(key, LIB + `
        const head = await wait(() => document.querySelector('.fac-dchat > .term-head'), 12000), host = head.parentElement, vis = (e) => !!e && e.checkVisibility(), out = {};
        await nap(1200); await settle();
        const whole = (e) => e.scrollWidth <= e.clientWidth + 1 && e.getBoundingClientRect().right <= head.getBoundingClientRect().right + 0.5;
        for (const w of [420, 320, 380, 520, 640]) { host.style.width = w + 'px'; await nap(60);
          const t = head.querySelector('.ds-ph__title'), k = head.querySelector('.fac-idk'), n = head.querySelector('.fac-idn');
          out[w] = { t: t.textContent, whole: whole(t), id: vis(k) ? k.textContent + (k.getBoundingClientRect().right <= k.closest('.ds-ph__kind').getBoundingClientRect().right + 0.5 ? '' : ' cut') : null, cut: vis(n) ? n.scrollWidth > n.clientWidth : null, name: vis(n) ? Math.round(n.getBoundingClientRect().width) : 0, over: head.scrollWidth > head.clientWidth }; }
        host.style.width = ''; return out;`);
      if (process.env.PLACE_SHOT) { const sh = await H({ type: 'browserScreenshot', key }); if (sh.ok) writeFileSync(process.env.PLACE_SHOT, Buffer.from(sh.data, 'base64')); }
      ok(!r.thrown && Object.values(r).every((x) => x.t === 'Director' && x.whole && !/cut/.test(x.id || '') && !x.over) && /r7$/.test(r[420].id) && r[420].cut, 'the docked chat\'s header: "Director" and the run\'s short id are never cut, 320 to 640 wide', J(r));
    }

    // ── The reader's place in a chat ──
    {
      const r = await evalJs('wbp-stack', LIB + `
        const host = document.createElement('div'); host.style.cssText = 'position:fixed;inset:0;display:flex;flex-direction:column;z-index:99'; document.body.appendChild(host);
        const msgs = Array.from({ length: 40 }, (_, i) => ({ id: 'e' + i, kind: i % 2 ? 'assistant-text' : 'user', text: 'Line ' + i + ' of the transcript. '.repeat(8) }));
        const open = () => { const v = window.CrundiChat.mount(host, { sessionId: 'rp', project: 'demo', apiFetch: () => Promise.resolve(new Response('{}')), place: window.CrundiChat.place('rp', localStorage) }); v.applyHistory({ status: 'running', state: 'idle', messages: msgs }); return v; };
        const log = () => host.querySelector('.cc-log'), end = () => log().scrollHeight - log().clientHeight;
        let v = open(); await nap(200); await settle();
        const first = Math.abs(log().scrollTop - end()) < 3, none = localStorage.getItem('crundi_chat_at_rp');
        log().scrollTop = 900; await nap(500); await settle();
        const at = log().scrollTop; v.destroy(); v = open(); await nap(200); await settle();
        const again = log().scrollTop;
        const steps = []; for (let i = 0; i < 4; i++) { v.destroy(); v = open(); await nap(400); await settle(); steps.push(log().scrollTop); }
        v.applyEvent({ type: 'entry', entry: { id: 'new1', kind: 'assistant-text', text: 'A new answer' } }); await nap(200); await settle();
        const still = log().scrollTop;
        log().scrollTop = 1200; await nap(60); v.destroy(); v = open(); await nap(100); await settle();   // left before the wait is over
        const quick = log().scrollTop;
        log().scrollTop = end(); await nap(500); await settle(); const cleared = localStorage.getItem('crundi_chat_at_rp'); v.destroy();
        localStorage.setItem('crundi_chat_at_rp', JSON.stringify({ id: 'nowhere', off: 3, t: Date.now() })); v = open(); await nap(200); await settle();
        const lost = Math.abs(log().scrollTop - end()) < 3; v.destroy();
        // Parked: shut it shows its end and keeps nothing; Peek (toPlace) goes to the kept place.
        const keep = window.CrundiChat.place('rp', localStorage); keep.set({ id: 'e9', off: 12 });
        let peek = false;
        v = window.CrundiChat.mount(host, { sessionId: 'rp', project: 'demo', apiFetch: () => Promise.resolve(new Response('{}')), place: { get: () => (peek ? keep.get() : null), set: (at) => { if (peek) keep.set(at); } } });
        v.applyHistory({ status: 'parked', state: 'idle', messages: msgs }); await nap(500); await settle();
        const shut = { end: Math.abs(log().scrollTop - end()) < 3, kept: (keep.get() || {}).id };
        peek = true; v.toPlace(); const e9 = log().querySelector('[data-id="e9"]');
        const peeked = Math.round(log().getBoundingClientRect().top - e9.getBoundingClientRect().top); v.destroy(); host.remove();
        return { shut, peeked, first, none, at, again, steps, still, quick, cleared, lost };`);
      ok(r.first && r.none === null, 'a chat opens at its newest message when nothing is kept', J(r));
      ok(r.at > 500 && Math.abs(r.again - r.at) < 3 && Math.abs(r.still - r.at) < 3 && new Set(r.steps).size === 1, 'read further up, it opens there again and again without creeping, and a new message does not move it', J(r));
      ok(Math.abs(r.quick - 1200) < 3, 'a chat left just after a scroll keeps that place', J(r));
      ok(r.cleared === null && r.lost, 'back at the newest message nothing is kept; an entry that is gone opens it at the end', J(r));
      ok(r.shut && r.shut.end && r.shut.kept === 'e9' && Math.abs(r.peeked - 12) < 2, 'a parked chat shows its end and keeps the place; Peek goes to it', J(r));
    }
  } finally {
    for (const s of streams) { try { s.end(); } catch { /* gone */ } }
    try { await headless.shutdown(); } catch { /* gone */ }
    server.close();
  }
}
try { rmSync(tmp, { recursive: true, force: true }); } catch { /* Windows may hold it */ }
console.log(failed ? `\n${failed} FAILED, ${passed} passed` : `\nAll ${passed} workbench place checks passed.` + (headless.isSupported() ? '' : ' The browser checks were SKIPPED (no headless browser): NOT verified here.'));
process.exit(failed ? 1 : 0);
