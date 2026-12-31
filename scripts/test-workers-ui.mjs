/**
 * The Workers tab, web (docs/design-system.md, Patterns, Workers): app/vendor/crundi-workers.js and
 * src/design-system/workers.css, against the example data in scripts/fixtures/workers-storage-ui.json (Android tests
 * against the same file).
 *
 *   1. Pure, in Node: what the screens make of the fixtures (rows, storage states, groups, words, estimates, what can
 *      be removed and how, refusals, results, sizes) is the fixture's `expect`.
 *   2. The rules in the sources: no interval, no debug output, no native select, confirm or prompt, no CSS of its own
 *      in the script, the terminal's cursor still; the page's hooks in src/webapp-html.js.
 *   3. In a headless browser (skipped, loudly, when the machine has none), at 1440 and at 390 (touch): the list and the
 *      PC side by side or one at a time with Back, every section of a PC, storage with its estimates, Free space,
 *      clearing caches, removing (by name where work may be lost, refused where it cannot), a cleanup's progress and
 *      results, an offline PC, an older PC app, an older server; a same answer writes nothing, and a still screen has
 *      no timer, frame or animation.
 *
 * WORKERS_UI_SHOTS=<folder> keeps a picture of each state at each width (for a look, not a check).
 * Windows-safe: sources are normalised \r\n -> \n, HOME and USERPROFILE point at a temp folder.
 */
import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'crundi-workers-ui-'));
const realHome = process.env.HOME, realUserProfile = process.env.USERPROFILE;
process.env.HOME = tmp;
process.env.USERPROFILE = tmp;
process.env.CRUNDI_DATA_DIR = join(tmp, 'data');

const read = (...p) => readFileSync(join(root, ...p), 'utf8').replace(/\r\n/g, '\n');
let passed = 0, failed = 0;
function ok(cond, name, detail) {
  if (cond) { passed++; console.log('  ok   ' + name); }
  else { failed++; console.log('  FAIL ' + name + (detail === undefined ? '' : '\n       ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).split('\n').join('\n       '))); }
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const FX = JSON.parse(read('scripts', 'fixtures', 'workers-storage-ui.json'));
const SRC = read('app', 'vendor', 'crundi-workers.js');

// ─── 1. Pure ─────────────────────────────────────────────────────────────
console.log('workers ui: pure, against the fixtures');
{
  const win = { document: { addEventListener() {} }, setTimeout, clearTimeout };
  win.window = win;
  vm.runInContext(SRC, vm.createContext(win), { filename: 'crundi-workers.js' });
  const W = win.CrundiWorkers._, E = FX.expect, now = FX.now, ws = FX.list.workers, rep = FX.storage['w-studio'].report, cs = rep.copies;
  const pick = (e) => ({ bytes: e.bytes, n: e.n, kept: e.kept, skipped: e.skipped, ids: e.ids });
  const j = (x) => JSON.parse(JSON.stringify(x));
  ok(same(j(ws.map((w) => W.rowModel(w, FX.storage[w.id] || null, now))), E.rows), 'each PC\'s row: dot, name, what it is, free disk and what Crundi keeps');
  ok(same(Object.fromEntries(ws.map((w) => [w.id, W.storageState(w, FX.storage[w.id] || null, FX.caps)])), E.storageState) && E.storageState['w-laptop'] === 'offline' && E.storageState['w-build'] === 'needs-update' && E.storageState['w-old'] === 'revoked', 'storage: shown, offline, an older PC app, revoked');
  ok(W.storageState(ws[0], FX.storage['w-studio'], ['workers']) === E.storageStateOldServer && E.storageStateOldServer === 'no-server', 'storage: a server without worker-storage');
  ok(same(j(W.groups(rep).map((g) => ({ project: g.project, bytes: g.bytes, ids: g.copies.map((c) => c.id) }))), E.groups), 'copies by project, the biggest first; the clone, the jobs\' copy, then chats, newest first');
  ok(same(j(cs.map((c) => ({ id: c.id, name: W.copyName(c), sub: W.copySub(c, now), work: W.workWord(c), use: W.useWord(c), remove: W.removeCheck(c, rep, [c.id]) }))), E.copies), 'each copy\'s name, line, work and use words, and how it can be removed');
  ok(same(E.copies.map((c) => c.remove.how), ['blocked', 'safe', 'confirm', 'confirm', 'confirm', 'safe', 'safe', 'blocked']), 'held: a clone with chat folders, a factory\'s chat; by name: work, may-be work, a running chat; else plain');
  ok(same(j(W.removeCheck(cs[0], rep, cs.map((c) => c.id))), E.removeCloneWithItsChats) && E.removeCloneWithItsChats.how === 'safe', 'a clone goes with its chat folders in the same cleanup');
  ok(same(j(Object.fromEntries([0, 7, 30].map((d) => [d, pick(W.freeEstimate(rep, d, now))]))), E.freeSpace), 'Free space: what it would free, any age, 7 and 30 days, and what stays');
  ok(same(j(pick(W.cacheEstimate(rep, null))), E.cachesAll) && E.cachesAll.skipped === 1, 'Clear caches: what it would free, a copy in use passed by');
  ok(same(j(W.totals(rep)), E.totals), 'the totals: copies, caches, the worker\'s own files');
  ok(same(j(FX.states['studio-cleaned'].clean.results.map((r) => ({ id: r.id, words: W.resultWords(r) }))), E.results), 'a cleanup\'s results in words: removed, partly, refused');
  ok(same(j(W.REFUSED), E.refusals) && ['in-use', 'work', 'work-unknown', 'has-chats', 'not-found', 'busy'].every((k) => /\. [A-Z]/.test(E.refusals[k]) || /first|again|moment|name/.test(E.refusals[k])), 'every refusal is a sentence that says what to do');
  ok(same(E.sizes.map(([b]) => [b, W.size(b)]), E.sizes) && E.sizes.some(([, t]) => t === '14 GB'), 'sizes as the screens show them');
}

// ─── 2. The sources ──────────────────────────────────────────────────────
console.log('workers ui: the sources');
{
  const css = read('src', 'design-system', 'workers.css');
  const html = read('src', 'webapp-html.js');
  ok(!/setInterval|requestAnimationFrame/.test(SRC), 'no interval and no frame loop in the tab');
  ok(!/console\.(log|debug)|debugger/.test(SRC), 'no debug output');
  ok(!/\bconfirm\(|\bprompt\(|\balert\(|<select/.test(SRC.replace(/CrundiDS\.|DS\.|\.confirm|confirm:|var confirm|confirm\.push|confirm = /g, '')), 'no native select, confirm, prompt or alert');
  ok(!/STYLE_ID|<style|createElement\('style'\)/.test(SRC), 'its CSS is in workers.css, not in the script');
  ok(/cursorBlink: false/.test(SRC), 'the terminal\'s cursor does not blink (a blink would redraw a still screen)');
  ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(SRC + css), 'no emoji');
  ok(/\.wk-cp\b/.test(css) && !/@keyframes/.test(css), 'workers.css has the copies\' rows and no animation');
  ok(/msg\.type === 'worker-storage'/.test(html) && /caps: shlCaps/.test(html) && /workersView\.back\(\)/.test(html), 'the page hands the tab its storage messages, the capabilities and the phone\'s Back');
}

// ─── 3. In a browser ─────────────────────────────────────────────────────
console.log('workers ui: in a browser');
const headless = await import('../src/browser-headless.js');
if (!process.env.CRUNDI_CHROME) {
  process.env.HOME = realHome || tmp;
  if (realUserProfile) process.env.USERPROFILE = realUserProfile;
  try { const found = headless.findChrome(); if (found) process.env.CRUNDI_CHROME = found; } finally { process.env.HOME = tmp; process.env.USERPROFILE = tmp; }
}
if (!headless.isSupported()) {
  console.log('  SKIP the browser checks: no headless browser on this machine (none on the system, in Crundi\'s data folder or in the home\'s puppeteer cache; set CRUNDI_CHROME). NOT verified here.');
} else {
  const { getWebappHtml } = await import('../src/webapp-html.js');
  const SP = await import('../src/style-page.js');
  const DSM = await import('../src/design-system.js');
  const main = getWebappHtml('', '1.0.0').replace(/\r\n/g, '\n');
  const iconsJs = DSM.iconsScript(SP.iconPathsFromPage(main));
  const tokens = (/:root\s*\{[\s\S]*?\n\s*\}/.exec(main) || [''])[0];
  const page = '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<style>' + tokens + '\n' + DSM.DS_CSS + '\n' + read('src', 'design-system', 'workers.css') + '\nhtml,body{margin:0;height:100%;background:var(--bg0)}#host{height:100vh;display:flex;flex-direction:column}</style>'
    + '<script src="/vendor/crundi-icons.js"></script><script src="/vendor/crundi-ds.js"></script><script src="/vendor/crundi-workers.js"></script>'
    + '</head><body class="ds"><div id="host"></div></body></html>';
  const server = createServer((req, res) => {
    const p = new URL(req.url, 'http://x').pathname;
    if (p === '/') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(page); }
    if (p === '/fx.json') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(FX)); }
    if (p === '/vendor/crundi-icons.js') { res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' }); return res.end(iconsJs); }
    const v = /^\/vendor\/([a-z0-9._-]+)$/i.exec(p);
    if (v && existsSync(join(root, 'app', 'vendor', v[1]))) { res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' }); return res.end(readFileSync(join(root, 'app', 'vendor', v[1]))); }
    res.writeHead(404); res.end('');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const H = (msg) => headless.handle(msg);
  // The page's side: the fixtures as the server, its calls kept, the tab mounted.
  const PRE = `
    const wait = async (f, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { let v; try { v = await f(); } catch (e) { v = null; } if (v) return v; await new Promise((r) => setTimeout(r, 25)); } return null; };
    const $ = (s, r) => [...(r || document).querySelectorAll(s)].filter((n) => n.getClientRects().length)[0] || null;
    const $$ = (s, r) => [...(r || document).querySelectorAll(s)].filter((n) => n.getClientRects().length);
    const tx = (n) => (n ? n.textContent.replace(/\\s+/g, ' ').trim() : '');
    const idle = () => new Promise((r) => setTimeout(r, 200));
    const items = () => $$('.ds-mi, .ds-sheet__row').map((n) => tx(n.querySelector('.ds-mi__title') || n.querySelector('.ds-sheet__body > span') || n));
    const item = (t) => $$('.ds-mi, .ds-sheet__row').find((n) => tx(n.querySelector('.ds-mi__title') || n.querySelector('.ds-sheet__body > span') || n) === t);
    const dlg = () => $('.ds-dlg');
    const press = (t) => { const b = [...dlg().querySelectorAll('button')].find((x) => tx(x) === t); if (!b) throw new Error('no button ' + t + ' in ' + [...dlg().querySelectorAll('button')].map(tx)); b.click(); };
    const btn = (t, r) => $$('button', r).find((b) => tx(b).indexOf(t) === 0);
    const pc = (name) => $$('.wk-pc').find((n) => tx(n.querySelector('.ds-lrow__name')) === name);
    const cp = (folder) => $$('.wk-cp').find((n) => tx(n.querySelector('.wk-cp__f')) === folder);
    const calls = () => window.SRV.calls.filter((c) => c.action && c.action.indexOf('worker-storage-clean') === 0);
    const store = () => $('.wk-store');
    const toasts = window.TOASTS = window.TOASTS || [];
    window.NATIVE = window.NATIVE || 0;
    window.confirm = window.prompt = window.alert = () => { window.NATIVE++; return false; };
    const mount = async (o) => {
      o = o || {};
      const fx = await (await fetch('/fx.json')).json();
      // The fixtures' own time, running on from there: their "4 min ago" and "3 d ago" as they are written.
      if (!window.CLOCK) { const t0 = performance.now(); window.CLOCK = true; Date.now = () => Math.round(fx.now + performance.now() - t0); }
      const S = window.SRV = { fx, calls: [], list: JSON.parse(JSON.stringify(fx.list)), storage: JSON.parse(JSON.stringify(fx.storage)), caps: o.caps || fx.caps };
      const answer = (d, status) => new Response(JSON.stringify(d), { status: status || 200, headers: { 'Content-Type': 'application/json' } });
      const apiFetch = async (u, init) => {
        const b = init && init.body ? JSON.parse(init.body) : null;
        S.calls.push(b || { action: 'list' });
        if (!b) return answer(S.list);
        if (b.action === 'worker-storage-status') return S.storage[b.id] ? answer(S.storage[b.id]) : answer({ ok: false, error: 'No such PC.' }, 404);
        if (b.action === 'worker-storage') { const s = S.storage[b.id]; return answer(Object.assign({}, s, { started: true, scan: { req: 's9', state: 'running', startedAt: new Date().toISOString(), endedAt: null, error: '' } })); }
        if (b.action === 'set' && b.onlyWhenAwayMin !== undefined && S.refuseAway) return answer({ ok: false, error: 'The PC refused it.' }, 400);
        if (b.action === 'worker-storage-clean' && S.busy) return answer({ ok: false, busy: true, error: 'A cleanup is already under way on this PC.' });
        if (b.action === 'worker-storage-clean') return answer({ ok: true, started: true, clean: { req: 'c' + S.calls.length, state: 'running', startedAt: new Date().toISOString(), endedAt: null, error: '', results: [], freed: 0, asked: { copies: b.copies || [], confirm: b.confirm || [] } }, ending: [] });
        if (b.action === 'jobs') return answer({ ok: true, jobs: b.id === 'w-studio' ? [{ job: 'j1', command: 'cargo build --release -j4', project: 'crundi', branch: 'dev', commit: '469a68b5aa', source: 'chat', state: 'done', running: false, exitCode: 0, durationMs: 412000, createdAt: new Date(fx.now - 3600000).toISOString(), artifacts: { count: 2, bytes: 48234567 } }] : [] });
        if (b.action === 'history') return answer({ ok: true, history: [{ at: '2026-12-20T10:00:00.000Z', type: 'joined' }, { at: '2026-12-22T08:00:00.000Z', type: 'renamed', by: 'owner', to: 'Studio PC' }] });
        if (b.action === 'code') {
          // Listed as waiting too, as the server does: a code that is not on the list counts as used, and the page
          // takes it away (it did here, when a millisecond passed between the answer and the next read).
          const made = { code: 'P4XR-7KQM', expiresAt: new Date(Date.now() + 600000).toISOString() };
          S.list = Object.assign({}, S.list, { codes: (S.list.codes || []).filter((c) => c.code !== made.code).concat(made) });
          return answer(Object.assign({ ok: true }, made));
        }
        return answer({ ok: true });
      };
      document.getElementById('host').textContent = '';
      window.V = CrundiWorkers.mount(document.getElementById('host'), { apiFetch, toast: (t, k) => toasts.push([t, k || '']), icon: (n) => CrundiDS.ic(n), send: () => true, serverUrl: () => 'https://crundi.example', caps: () => Promise.resolve(S.caps) });
      V.show();
      return wait(() => $$('.wk-pc').length === 4 && (o.noStore || window.SRV.calls.filter((c) => c.action === 'worker-storage-status').length >= 3) && (o.noStore || tx(pc('Studio PC')).indexOf('Crundi') > 0));
    };
  `;
  const run = async (k, code) => {
    const r = await H({ type: 'browserEval', key: k, code: '(async () => { try { return JSON.stringify(await (async () => {' + PRE + code + '})()); } catch (e) { return JSON.stringify({ thrown: String(e && e.stack || e) }); } })()' }).catch((e) => ({ ok: false, error: e.message }));
    if (!r.ok) return { thrown: r.error };
    try { return JSON.parse(r.result); } catch { return { thrown: 'unreadable: ' + r.result }; }
  };
  const shot = async (k, n) => { if (!process.env.WORKERS_UI_SHOTS) return; await new Promise((r) => setTimeout(r, 150)); const s = await H({ type: 'browserScreenshot', key: k }); if (s.ok) writeFileSync(join(process.env.WORKERS_UI_SHOTS, n + '.png'), Buffer.from(s.data, 'base64')); };
  const IDLE = `
    await new Promise((r) => setTimeout(r, 400));
    const st = window.setTimeout, si = window.setInterval, rf = window.requestAnimationFrame; let timers = 0, frames = 0;
    window.setTimeout = function () { timers++; return st.apply(window, arguments); }; window.setInterval = function () { timers++; return si.apply(window, arguments); }; window.requestAnimationFrame = function (f) { frames++; return rf.call(window, f); };
    let changes = 0; const mo = new MutationObserver((l) => { changes += l.length; }); mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    await new Promise((r) => st(r, 1200)); mo.disconnect(); window.setTimeout = st; window.setInterval = si; window.requestAnimationFrame = rf;
    return { changes, timers, frames, anims: document.getAnimations().length };`;
  const still = (r) => r.changes === 0 && r.timers === 0 && r.frames === 0 && r.anims === 0;
  const SAME = `
    let n = 0; const mo = new MutationObserver((l) => { n += l.length; }); mo.observe(document.getElementById('host'), { subtree: true, childList: true, characterData: true, attributes: true });
    const before = SRV.calls.length; V.onMessage({ type: 'workers' }); await wait(() => SRV.calls.length > before); await new Promise((r) => setTimeout(r, 500));
    V.onMessage({ type: 'worker-storage', id: 'w-studio', storage: JSON.parse(JSON.stringify(SRV.storage['w-studio'])) }); await idle(); mo.disconnect(); return { n, asked: SRV.calls.length - before };`;
  const keys = [];
  const open = async (k, w, h, mobile) => { const o = await H({ type: 'browserOpen', key: k, url: base + '/', width: w, height: h, mobile: !!mobile, dpr: 1 }); keys.push(k); ok(o.ok, k + ': the page opens', o.error); return o.ok; };
  const E = FX.expect;
  let r;
  try {
    // ── Desktop, 1440 ──
    if (await open('wide', 1440, 900)) {
      const k = 'wide';
      r = await run(k, `await wait(() => window.CrundiWorkers && window.CrundiDS); const m = await mount(); const L = $('.wk-left').getBoundingClientRect(), R = $('.wk-page').getBoundingClientRect();
        return { m: !!m, rows: $$('.wk-pc').map((n) => [tx(n.querySelector('.ds-lrow__name')), tx(n.querySelector('.ds-lrow__sub')), $$('.ds-lrow__rt > span', n).map(tx)]), side: L.right <= R.left + 1 && L.width === 340, sel: tx($('.wk-pc.ds-lrow--sel .ds-lrow__name')), head: tx($('.wk-dbar .ds-crumbs__cur')), bar: tx($('.wk-bar')), title: !!$('.wk-bar .ds-bar__t'), back: !!$('.wk-dbar .ds-bar__back'), over: document.documentElement.scrollWidth > innerWidth, selects: document.querySelectorAll('select').length };`);
      ok(r.m && same(r.rows, E.rows.map((x) => [x.name, x.sub, x.rt])), 'wide: every PC is a row with its dot, name, what it is, free disk and what Crundi keeps', r);
      ok(r.side && r.sel === 'Studio PC' && r.head === 'Studio PC' && !r.title && !r.back && /4 PCs/.test(r.bar) && /2 online/.test(r.bar) && !r.over && r.selects === 0, 'wide: the list (340) at the left, the first PC chosen at the right; no tab name and no Back in the bars; nothing wider than the window', r);
      r = await run(k, `return { secs: $$('.wk-page .ds-sect__t').map(tx), figs: $$('.wk-figs.ds-card--list .ds-kv__k').map(tx), copies: $$('.wk-figs .ds-kv__r .ds-ib').map((b) => b.getAttribute('aria-label')), sw: $$('.wk-set .ds-switch').map((b) => [tx(b.closest('.wk-set').querySelector('.wk-set__t')), b.getAttribute('aria-checked')]), away: tx($('.wk-away')), tags: $$('.wk-tags .ds-tag').length, own: $$('.wk-tag--own').length, jobs: tx($('.wk-job')), log: $('[data-r="log"]').textContent.trim().split('\\n').length, warn: $$('[data-r="log"] .wk-pre__w').length, pre: !!$('.ds-pre [data-r="log"]'), btns: ['Rename', 'Edit', 'Open a terminal', 'Show', 'Revoke its key', 'Remove'].map((t) => !!btn(t)) };`);
      ok(same(r.secs.slice(0, 3), ['Labels', 'What it may do', 'Storage']) && ['Jobs', 'Terminal', 'Tools found', 'From the PC', 'History', 'Its key'].every((s) => r.secs.includes(s)), 'wide: a PC has its labels, permissions, storage, jobs, terminal, tools, log, history and key', r);
      ok(['Runs as', 'System', 'CPU', 'Memory', 'GPU', 'Free disk', 'Work folder', 'Power', 'Claude', 'Host name', 'Joined'].every((f) => r.figs.includes(f)) && same(r.copies, ['Copy work folder', 'Copy host name']), 'wide: its figures in one key-and-value list, as Android has them too; the folder and host name copy', r);
      ok(same(r.sw, [['Allow chats', 'true'], ['Allow commands', 'true'], ['Paused', 'false'], ['Not on battery', 'false']]) && r.away === 'Any time' && r.tags === 10 && r.own === 2, 'wide: allow chats, allow commands, pause, not on battery, only when away; its labels, its own marked', r);
      ok(/cargo build --release/.test(r.jobs) && /2 files back/.test(r.jobs) && r.log === 2 && r.warn === 1 && r.pre && r.btns.every(Boolean), 'wide: jobs, the log (the shared output box) with its warning, and every button', r);
      await shot(k, 'wide-pc');
      // A switch, the away choice: a menu, never a native select.
      r = await run(k, `$('.wk-set[data-key="paused"]').click(); await wait(() => SRV.calls.some((c) => c.action === 'set')); const set = SRV.calls.filter((c) => c.action === 'set')[0]; $('.wk-away').click(); await wait(() => items().length); const at = items(); item('After 10 min idle').click(); await wait(() => SRV.calls.filter((c) => c.action === 'set').length > 1); return { set, at, away: SRV.calls.filter((c) => c.action === 'set')[1] };`);
      ok(r.set && r.set.paused === true && r.set.id === 'w-studio' && r.at && r.at[0] === 'Any time' && r.away && r.away.onlyWhenAwayMin === 10, 'wide: a switch saves; Only when I am away is the shared select', r);
      // F20: a refused choice goes back to what the PC has (the select kept showing the refused one).
      r = await run(k, `SRV.refuseAway = true; const n0 = SRV.calls.filter((c) => c.action === 'set').length; $('.wk-away').click(); await wait(() => items().length); item('After 30 min idle').click(); await wait(() => SRV.calls.filter((c) => c.action === 'set').length > n0); await idle(); await idle();
        const o = { shown: tx($('.wk-away')), said: toasts.filter((x) => x[1] === 'error').map((x) => x[0]).pop() }; SRV.refuseAway = false; return o;`);
      ok(r.shown === 'Any time' && r.said === 'The PC refused it.', 'wide: F20, a refused "Only when I am away" goes back to the value the PC has, and says why', r);
      // Rename and labels are forms.
      r = await run(k, `btn('Rename').click(); await wait(dlg); const t = tx(dlg().querySelector('.ds-dlg__t')), v = dlg().querySelector('input').value; press('Cancel'); await wait(() => !dlg()); btn('Edit').click(); await wait(dlg); const l = dlg().querySelector('input').value; press('Cancel'); await wait(() => !dlg()); return { t, v, l };`);
      ok(r.t === 'Rename Studio PC' && r.v === 'Studio PC' && r.l === 'fast, studio', 'wide: Rename and the labels open the shared form', r);

      // Storage.
      r = await run(k, `store().scrollIntoView(); await idle(); const s = store(); return { disk: tx($('.wk-disk__l', s)), meta: $$('.wk-meta', s).map(tx).join(' | '), grps: $$('.wk-grp .ds-sect__t', s).map(tx), rows: $$('.wk-cp', s).map((n) => [tx(n.querySelector('.wk-cp__f')), tx(n.querySelector('.wk-cp__s'))]), acts: $$('.wk-acts .ds-btn', s).map((b) => [tx(b), b.disabled]), checks: $$('.wk-cp .ds-check', s).length, mline: $('.wk-mline', s).getAttribute('aria-label') };`);
      ok(/120 GB free of 476 GB/.test(r.disk) && /Crundi keeps 12.9 GB/.test(r.disk) && /120 GB free of 476 GB, Crundi keeps 12.9 GB/.test(r.mline), 'storage: the disk, free of total, with what Crundi keeps as a share', r);
      ok(/Measured 4 min ago, in 2.1 s/.test(r.meta) && /the worker’s own files 932 MB/.test(r.meta), 'storage: when it was measured, and what is copies, caches and its own files', r.meta);
      ok(same(r.grps, ['crundi', 'plain', 'The worker’s own files']) && r.rows.length === 12 && r.checks === 8, 'storage: the copies grouped by project, then the worker\'s own files', r);
      ok(/^Work not brought back · Chat worktree · used 5 min ago · Its chat is running$/.test(r.rows[1][1]) && /^May hold work · Chat worktree · not on the server’s record/.test(r.rows[4][1]), 'storage: each copy says whether it holds work, what it is, when it was used and whether it is in use', r.rows);
      ok(same(r.acts.map((a) => a[0]), ['Free space 1.5 GB', 'Clear caches 5.4 GB', 'Remove its own files 932 MB']) && r.acts.every((a) => !a[1]), 'storage: each action says what it would free before it asks', r.acts);
      await shot(k, 'wide-storage');
      // Free space: the days choice changes what it frees; sent as stale.
      r = await run(k, `btn('Free space').click(); await wait(dlg); const a = tx(dlg().querySelector('.wk-dlg-est')); dlg().querySelector('.ds-field--select').click(); await wait(() => items().length); item('Not used for 30 days').click(); await idle(); const b = tx(dlg().querySelector('.wk-dlg-est')); dlg().querySelector('.ds-field--select').click(); await wait(() => items().length); item('Not used for 7 days').click(); await idle(); const c = tx(dlg().querySelector('.wk-dlg-est')); return { a, b, c };`);
      ok(/^Frees 1.5 GB from 2 copies\. 2 other finished chats hold work or are in use, and stay\.$/.test(r.a) && r.b === 'Nothing to free with this choice.' && /^Frees 1.4 GB from 1 copy/.test(r.c), 'Free space: how much each choice frees, and what stays', r);
      await shot(k, 'wide-free-space');
      r = await run(k, `press('Free space'); await wait(() => calls().length); await wait(() => !dlg()); return calls()[0];`);
      ok(r && same(r.stale, { finished: true, days: 7 }) && !r.copies, 'Free space asks for the finished chats\' copies not used for 7 days', r);
      // A cleanup's progress, per item, then its results.
      r = await run(k, `V.onMessage({ type: 'worker-storage', id: 'w-studio', storage: SRV.fx.states['studio-cleaning'] }); await idle(); const c = $('.wk-run'); return { head: tx(c.querySelector('.ds-card__head')), rows: $$('.ds-card__row', c).map((n) => tx(n)), acts: $$('.wk-store .wk-acts .ds-btn').length, measure: btn('Measuring') || btn('Measure again') ? (btn('Measure again') || {}).getAttribute && btn('Measure again').getAttribute('aria-busy') : null, checks: $$('.wk-cp .ds-check').length };`);
      ok(/Cleaning up\s*1 of 3/.test(r.head) && /Fix the login form.*Removed.*1.4 GB/.test(r.rows[0]) && /Waiting/.test(r.rows[1]) && /Waiting/.test(r.rows[2]) && r.acts === 0 && r.checks === 0, 'a cleanup shows each item as it goes; nothing else can be asked meanwhile', r);
      await shot(k, 'wide-cleaning');
      r = await run(k, `V.onMessage({ type: 'worker-storage', id: 'w-studio', storage: SRV.fx.states['studio-cleaned'] }); await idle(); const c = $('.wk-run'); const out = { head: tx(c.querySelector('.ds-card__head')), rows: $$('.ds-card__row', c).map((n) => tx(n)), errs: $$('.wk-errs', c).map(tx), warn: c.classList.contains('ds-card--warn'), disk: tx($('.wk-disk__l')) }; return out;`);
      ok(/Cleanup done: freed 1.7 GB, 2 items not removed/.test(r.head) && /Partly removed: 2 files could not be removed/.test(r.rows[1]) && /Chat folders made from this clone are still on the PC\. Remove those first\./.test(r.rows[2]) && /out\.lock/.test(r.errs[0]) && r.warn && /122 GB free of 476 GB/.test(r.disk), 'its results: what went, what could not and why, the disk after', r);
      await shot(k, 'wide-cleaned');
      r = await run(k, `$('.wk-run [data-a="clean-seen"]').click(); await idle(); return { gone: !$('.wk-run'), acts: $$('.wk-store .wk-acts .ds-btn').length };`);
      ok(r.gone && r.acts === 3, 'the results put away, the actions are back', r);
      // Removing: work that may be lost is confirmed by its folder's name.
      r = await run(k, `const row = cp('crundi@a3c4d5e6f7a8b9c0'); row.querySelector('.wk-cp__more').click(); await wait(() => items().length); const at = items(); item('Remove…').click(); await wait(dlg); const d = dlg(), okb = [...d.querySelectorAll('button')].find((b) => tx(b) === 'Remove'), inp = d.querySelector('input');
        const t = tx(d.querySelector('.ds-dlg__t')), words = tx(d.querySelector('.ds-dlg__body')), off1 = okb.disabled; inp.value = 'crundi'; inp.dispatchEvent(new Event('input', { bubbles: true })); const off2 = okb.disabled; inp.value = 'crundi@a3c4d5e6f7a8b9c0'; inp.dispatchEvent(new Event('input', { bubbles: true })); const off3 = okb.disabled; return { at, t, words, off1, off2, off3 };`);
      ok(r.at && r.at.includes('Clear its caches') && r.at.includes('Remove…') && r.t === 'Remove Old experiment?' && /could not take it in.*type its folder’s name/.test(r.words) && r.off1 && r.off2 && !r.off3, 'Remove: work not on the server is removed only once its folder\'s name is typed', r);
      await shot(k, 'wide-remove-by-name');
      r = await run(k, `press('Remove'); await wait(() => calls().length > 1); await wait(() => !dlg()); return calls()[1];`);
      ok(r && same(r.copies, ['chat:a3c4d5e6f7a8b9c0']) && same(r.confirm, ['chat:a3c4d5e6f7a8b9c0']), 'Remove: sent with that copy confirmed', r);
      await run(k, `V.onMessage({ type: 'worker-storage', id: 'w-studio', storage: SRV.storage['w-studio'] }); await idle(); return 1;`);
      // What cannot be removed says why in the menu; a folder the server has no record of can be.
      r = await run(k, `cp('crundi').querySelector('.wk-cp__more').click(); await wait(() => items().length); const it = item('Remove…'); const a = [it.getAttribute('aria-disabled'), tx(it.querySelector('.ds-mi__desc'))]; document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await idle();
        cp('plain@copy-b2f3a4b5c6d7e8f9').querySelector('.wk-cp__more').click(); await wait(() => items().length); const it2 = item('Remove…'); const b = [it2.getAttribute('aria-disabled'), tx(it2.querySelector('.ds-mi__desc'))]; document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await idle();
        cp('crundi@a4d5e6f7a8b9c0d1').querySelector('.wk-cp__more').click(); await wait(() => items().length); const it3 = item('Remove…'); const c = [it3.getAttribute('aria-disabled'), tx(it3.querySelector('.ds-mi__desc'))]; document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await idle(); return { a, b, c };`);
      ok(r.a && r.a[0] === 'true' && /Remove those first/.test(r.a[1]) && r.b[0] === 'true' && /factory run holds this chat/.test(r.b[1]) && r.c[0] !== 'true' && /folder’s name/.test(r.c[1]), 'Remove: held copies say why; one the server has no record of asks for its name', r);
      // Several chosen: a safe one and one that may hold work, picked by name.
      r = await run(k, `for (const f of ['crundi@a1f3c2d4e5b6a7c8', 'plain@copy-b1e2f3a4b5c6d7e8', 'crundi@a4d5e6f7a8b9c0d1', 'crundi@a3c4d5e6f7a8b9c0']) { cp(f).querySelector('.ds-check__input').click(); await idle(); } const bar = tx($('.wk-chosen')); btn('Remove', $('.wk-chosen')).click(); await wait(dlg); const d = dlg(), words = tx(d.querySelector('.ds-dlg__body')), boxes = [...d.querySelectorAll('.ds-check')].map(tx); return { bar, words, boxes };`);
      ok(/^4 chosen · 3.9 GB/.test(r.bar) && /Clear caches 2 GB/.test(r.bar) && r.boxes.length === 2 && /^Remove crundi@a3c4d5e6f7a8b9c0 with what it holds/.test(r.boxes[0]) && /^Remove crundi@a4d5e6f7a8b9c0d1 with what it holds/.test(r.boxes[1]) && /2 copies hold nothing the server does not have/.test(r.words), 'chosen: their size and caches; those that may hold work are picked by name', r);
      await shot(k, 'wide-remove-chosen');
      r = await run(k, `[...dlg().querySelectorAll('.ds-check')][1].click(); await idle(); press('Remove'); await wait(() => calls().length > 2); await wait(() => !dlg()); return { c: calls()[2], chosen: !!$('.wk-chosen') };`);
      ok(r.c && same(r.c.copies, ['chat:a1f3c2d4e5b6a7c8', 'chat:b1e2f3a4b5c6d7e8', 'chat:a4d5e6f7a8b9c0d1']) && same(r.c.confirm, ['chat:a4d5e6f7a8b9c0d1']) && !r.chosen, 'chosen: only what was picked by name goes with its work; the choice is cleared', r);
      await run(k, `V.onMessage({ type: 'worker-storage', id: 'w-studio', storage: SRV.storage['w-studio'] }); await idle(); return 1;`);
      // Clear caches of every copy; the worker's own files.
      r = await run(k, `btn('Clear caches').click(); await wait(dlg); const words = tx(dlg().querySelector('.ds-dlg__body')), files = [...dlg().querySelectorAll('.ds-lose__r')].map(tx); press('Clear caches'); await wait(() => calls().length > 3); await wait(() => !dlg()); return { words, files, c: calls()[3] };`);
      ok(/Frees 5.4 GB\. 1 copy in use is passed by\./.test(r.words) && r.files.length === 4 && r.c && same(r.c.caches, { all: true }), 'Clear caches: every copy\'s, what it frees, those in use passed by', r);
      await run(k, `V.onMessage({ type: 'worker-storage', id: 'w-studio', storage: SRV.storage['w-studio'] }); await idle(); return 1;`);
      r = await run(k, `btn('Remove its own files').click(); await wait(dlg); const words = tx(dlg().querySelector('.ds-dlg__body')); press('Remove'); await wait(() => calls().length > 4); await wait(() => !dlg()); return { words, c: calls()[4] };`);
      ok(/last 10 minutes stays/.test(r.words) && r.c && same(r.c.caches, { copies: [], own: true }), 'the worker\'s own files, with what stays', r);
      await run(k, `V.onMessage({ type: 'worker-storage', id: 'w-studio', storage: SRV.storage['w-studio'] }); await idle(); return 1;`);
      // A refusal from the server is worded, the dialog stays.
      r = await run(k, `SRV.busy = true; btn('Remove its own files').click(); await wait(dlg); press('Remove'); await wait(() => $('.ds-dlg .ds-alert')); const a = tx($('.ds-dlg .ds-alert')); SRV.busy = false; press('Cancel'); await wait(() => !dlg()); return { a };`);
      ok(r.a === 'The PC is busy with another scan or cleanup. Try again in a moment.', 'a cleanup the PC cannot take now is said in plain words, in the open question', r);
      // Measure again.
      r = await run(k, `btn('Measure again').click(); await wait(() => SRV.calls.some((c) => c.action === 'worker-storage')); await idle(); return { busy: btn('Measuring').getAttribute('aria-busy') };`);
      ok(r.busy === 'true', 'Measure again asks the PC and says it is measuring', r);
      await run(k, `V.onMessage({ type: 'worker-storage', id: 'w-studio', storage: SRV.storage['w-studio'] }); await idle(); return 1;`);
      // A partial scan.
      r = await run(k, `V.onMessage({ type: 'worker-storage', id: 'w-studio', storage: SRV.fx.states['studio-partial'] }); await idle(); const a = tx($('.wk-store .ds-alert--warn')); V.onMessage({ type: 'worker-storage', id: 'w-studio', storage: SRV.storage['w-studio'] }); await idle(); return { a };`);
      ok(/stopped at its limit/.test(r.a), 'a partial scan is said plainly', r);
      // The same answer again writes nothing; a still screen draws nothing.
      ok((r = await run(k, SAME)).n === 0 && r.asked >= 1, 'wide: the same answers again change nothing on the screen', r);
      ok(still(r = await run(k, IDLE)), 'wide: nothing is drawn, no timer, no frame, no animation while still', r);
      // An offline PC: its last report with its age, no actions.
      r = await run(k, `pc('Laptop').click(); await wait(() => tx($('.wk-dbar .ds-crumbs__cur')) === 'Laptop'); await wait(() => $('.wk-store .wk-grp')); store().scrollIntoView(); await idle(); const s = store(); return { meta: tx($('.wk-meta', s)), acts: $$('.wk-acts', s).length, checks: $$('.ds-check', s).length, more: $$('.wk-cp__more', s).length, measure: !!btn('Measure', s), rows: $$('.wk-cp', s).length, term: tx($('[data-r="t-head"]')) };`);
      ok(/Laptop is offline: nothing can be measured or removed until it is back\. This is what it held when it was last measured, 3 d ago\./.test(r.meta) && r.acts === 0 && r.checks === 0 && r.more === 0 && !r.measure && r.rows === 3 && /When the PC is online/.test(r.term), 'offline: the last report with its age, and no actions', r);
      await shot(k, 'wide-offline');
      // An older PC app; a revoked PC.
      r = await run(k, `pc('Build box').click(); await wait(() => tx($('.wk-dbar .ds-crumbs__cur')) === 'Build box'); const a = tx($('.wk-store')); const sw = $$('.wk-set .ds-switch').map((b) => b.getAttribute('aria-checked')); const paused = tx($('.wk-set[data-key="paused"] .wk-set__d')); pc('Old desktop').click(); await wait(() => tx($('.wk-dbar .ds-crumbs__cur')) === 'Old desktop'); return { a, sw, paused, b: tx($('.wk-store')), alert: tx($('.wk-page .ds-alert')), again: !!btn('Let it join again') };`);
      ok(/Not supported by this version of the PC app on Build box\. Update it there/.test(r.a) && same(r.sw, ['false', 'true', 'true', 'false']) && /from the PC itself/.test(r.paused), 'an older PC app: storage says it is not supported; the rest stays', r);
      ok(/Its key was revoked, so nothing can be measured/.test(r.b) && /cannot connect until it joins again/.test(r.alert) && r.again, 'revoked: said, and it can be let in again', r);
      await shot(k, 'wide-needs-update');
      // Add a PC.
      r = await run(k, `btn('Add a PC').click(); await wait(() => tx($('.wk-code')) && tx($('.wk-cmd'))); return { code: tx($('.wk-code')), cmd: tx($('.wk-cmd')), meta: tx($('.wk-add .wk-meta')), waiting: $$('.wk-add .wk-kv').map(tx) };`);
      ok(r.code === 'P4XR-7KQM' && r.cmd === 'crundi-worker join https://crundi.example P4XR-7KQM' && /Works once, until \d\d:\d\d\./.test(r.meta) && r.waiting.length === 1 && /K7Q2-M9XA/.test(r.waiting[0]), 'Add a PC: the code, the command, until when, and the codes still waiting', r);
      await shot(k, 'wide-add');
      r = await run(k, `return { native: window.NATIVE, selects: document.querySelectorAll('select').length };`);
      ok(r.native === 0 && r.selects === 0, 'wide: no native confirm, prompt, alert or select was used', r);
    }

    // ── An older server: no worker-storage ──
    if (await open('old', 1440, 900)) {
      const k = 'old';
      r = await run(k, `await wait(() => window.CrundiWorkers && window.CrundiDS); await mount({ caps: ['workers'], noStore: true }); await idle(); return { s: tx($('.wk-store')), asked: SRV.calls.filter((c) => /worker-storage/.test(c.action)).length, rt: tx(pc('Studio PC').querySelector('.ds-lrow__rt')), secs: $$('.wk-page .ds-sect__t').map(tx).length };`);
      ok(/Not supported by this version of the server/.test(r.s) && r.asked === 0 && r.rt === '120 GB free' && r.secs >= 8, 'an older server: storage says so and is never asked; the rest is all there', r);
      await shot(k, 'wide-old-server');
    }

    // ── The phone, 390 ──
    if (await open('phone', 390, 844, true)) {
      const k = 'phone';
      r = await run(k, `await wait(() => window.CrundiWorkers && window.CrundiDS); await mount(); await idle(); return { left: !!$('.wk-left'), right: !!$('.wk-page'), title: tx($('.wk-bar .ds-bar__t')), h: Math.round(pc('Studio PC').getBoundingClientRect().height), over: document.documentElement.scrollWidth > innerWidth, sel: $$('.wk-pc.ds-lrow--sel').length };`);
      ok(r.left && !r.right && r.title === 'Workers' && r.h === 56 && !r.over && r.sel === 0, 'phone: the list alone under the tab name, rows of 56, nothing wider than the screen', r);
      await shot(k, 'phone-list');
      r = await run(k, `pc('Studio PC').click(); await wait(() => $('.wk-page')); return { left: !!$('.wk-left'), bar: !!$('.wk-bar'), back: !!$('.wk-dbar .ds-bar__back'), crumbs: tx($('.wk-dbar .ds-crumbs')), over: document.documentElement.scrollWidth > innerWidth };`);
      ok(!r.left && !r.bar && r.back && r.crumbs === 'Studio PC' && !r.over, 'phone: a PC on its own screen, with Back', r);
      await shot(k, 'phone-pc');
      r = await run(k, `store().scrollIntoView(); await idle(); const s = store(); const row = cp('crundi@a1f3c2d4e5b6a7c8'); return { h: Math.round(row.getBoundingClientRect().height), over: document.documentElement.scrollWidth > innerWidth, wide: Math.max(...$$('.wk-cp, .wk-acts, .wk-disk', s).map((n) => n.getBoundingClientRect().right)) <= innerWidth };`);
      ok(r.h >= 56 && !r.over && r.wide, 'phone: the copies are 56 high and fit the screen', r);
      await shot(k, 'phone-storage');
      r = await run(k, `const pick = async () => { cp('crundi@a1f3c2d4e5b6a7c8').querySelector('.ds-check__input').click(); await idle(); }; await pick(); await idle(); const b = $('.wk-chosen'), h = b && Math.round(b.getBoundingClientRect().height), kids = b ? [...b.children].map((n) => Math.round(n.getBoundingClientRect().top + n.getBoundingClientRect().height / 2)) : []; return { said: b && tx(b.querySelector('.wk-chosen__t')), shown: !!(b && b.querySelector('.wk-chosen__sz').getClientRects().length), h, line: Math.max(...kids.filter(Boolean)) - Math.min(...kids.filter(Boolean)), fits: b.lastElementChild.getBoundingClientRect().right <= b.getBoundingClientRect().right };`);
      await shot(k, 'phone-chosen');
      ok(/^1 chosen · \d/.test(r.said || '') && r.shown && r.h <= 48 && r.fits, 'phone: the chosen bar says how much, on one line', r);
      await run(k, `cp('crundi@a1f3c2d4e5b6a7c8').querySelector('.ds-check__input').click(); await idle(); return 1;`);
      r = await run(k, `cp('crundi@a1f3c2d4e5b6a7c8').click(); await wait(() => $('.ds-sheet')); const t = tx($('.ds-sheet .ds-sheet__title')); const at = items(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await idle(); return { t, at };`);
      ok(r.t === 'Fix the login form' && r.at.includes('Remove…'), 'phone: a tap on a copy opens its sheet', r);
      r = await run(k, `btn('Free space').click(); await wait(dlg); await idle(); const b = dlg().getBoundingClientRect(); return { bottom: Math.round(b.bottom), w: Math.round(b.width) };`);
      ok(r.bottom >= 840 && r.w === 390, 'phone: the form is a sheet from below', r);
      await shot(k, 'phone-free-space');
      r = await run(k, `press('Cancel'); await wait(() => !dlg()); V.onMessage({ type: 'worker-storage', id: 'w-studio', storage: SRV.fx.states['studio-cleaning'] }); await idle(); $('.wk-run').scrollIntoView(); return tx($('.wk-run .ds-card__head'));`);
      ok(/Cleaning up/.test(r), 'phone: a cleanup\'s progress', r);
      await shot(k, 'phone-cleaning');
      r = await run(k, `V.onMessage({ type: 'worker-storage', id: 'w-studio', storage: SRV.fx.states['studio-cleaned'] }); await idle(); $('.wk-run').scrollIntoView(); return tx($('.wk-run .ds-card__head'));`);
      await shot(k, 'phone-cleaned');
      ok(/Cleanup done/.test(r), 'phone: its results', r);
      ok(still(r = await run(k, IDLE)), 'phone: nothing is drawn while still', r);
      r = await run(k, `const a = V.back(); await idle(); const b = V.back(); return { a, b, left: !!$('.wk-left'), right: !!$('.wk-page') };`);
      ok(r.a === true && r.b === false && r.left && !r.right, 'phone: Back goes to the list, then lets the page go back', r);
      r = await run(k, `pc('Laptop').click(); await wait(() => tx($('.wk-dbar .ds-crumbs__cur')) === 'Laptop'); await wait(() => $('.wk-store .wk-grp')); store().scrollIntoView(); return 1;`);
      await shot(k, 'phone-offline');
      r = await run(k, `V.back(); await idle(); pc('Build box').click(); await wait(() => tx($('.wk-dbar .ds-crumbs__cur')) === 'Build box'); store().scrollIntoView(); return 1;`);
      await shot(k, 'phone-needs-update');
      r = await run(k, `V.back(); await idle(); btn('Add a PC').click(); await wait(() => tx($('.wk-code')) && tx($('.wk-cmd'))); return { over: document.documentElement.scrollWidth > innerWidth };`);
      ok(!r.over, 'phone: Add a PC fits', r);
      await shot(k, 'phone-add');
    }

    for (const k of keys) {
      const c = await H({ type: 'browserConsole', key: k });
      const errs = (c.logs || []).map((l) => l.text || JSON.stringify(l)).filter((t) => /Uncaught|TypeError|ReferenceError/.test(t));
      ok(errs.length === 0, k + ': no errors from the scripts', errs.join('\n'));
    }
  } finally {
    for (const k of keys) await H({ type: 'browserClose', key: k }).catch(() => {});
    await headless.shutdown().catch(() => {});
    server.close();
  }
}

process.env.HOME = realHome;
if (realUserProfile) process.env.USERPROFILE = realUserProfile;
rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
console.log(`\nworkers ui: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
