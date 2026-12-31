#!/usr/bin/env node
/**
 * The Factories tab (phase 7a, docs/build/redesign-7a.md 3.2 and 3.8; 7.1 "test-factory-screens"):
 *
 *   1. In the source: the old injected fx- CSS is gone, the tab's pieces are the design system's, the shared kit is
 *      exported for the Factory panel, and nothing in the file runs on a clock but the shared tick.
 *   2. In a headless browser (skipped, loudly, when the machine has none): the tab drawn from a stub of the server at
 *      1920, 1100 and 390 wide: three columns, then two, then the phone's folding sections; a factory row expands with
 *      its actions; the filter; New factory's three ways; Delete asks in the shared dialog and Cancel sends nothing;
 *      the start form refuses an empty title; All runs and its status chips; a trigger's dialog; Cleanup; and nothing
 *      moves or redraws while nothing changes (getAnimations() empty but the live dot of a working run).
 *
 * FACTORY_SHOTS=<folder> also writes the pictures (r4-factories-<state>-<width>.png) there.
 *
 * FACTORY_SERVE=<port> keeps the harness up on 127.0.0.1 for a look in a browser (?w=phone etc. are the same page)
 * and runs no checks; ?idle=1 serves the data with no run going.
 *
 * Windows-safe: files read are normalised \r\n -> \n; HOME and USERPROFILE point at a temp folder.
 */
import { readFileSync, mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => readFileSync(join(root, ...p), 'utf8').replace(/\r\n/g, '\n');
const tmp = mkdtempSync(join(tmpdir(), 'crundi-fac-screens-'));
const realHome = process.env.HOME;
const realUserProfile = process.env.USERPROFILE;
process.env.HOME = tmp;
process.env.USERPROFILE = tmp;
process.env.CRUNDI_CHROME_MOTION = '1'; // the dots' pulse is checked: also where the system asks for reduced motion

let passed = 0, failed = 0;
function ok(cond, name, detail) {
  if (cond) { passed++; console.log('PASS  ' + name); }
  else { failed++; console.log('FAIL  ' + name + (detail ? '\n      ' + String(detail).split('\n').join('\n      ') : '')); }
}

// ─── 1. The source ───────────────────────────────────────────────────────
const SRC = read('app', 'vendor', 'crundi-factories.js');
const CSS = read('src', 'design-system', 'factory.css');
ok(!/injectCss|fx-styles|'\.fx-/.test(SRC), 'the old injected fx- CSS is gone from crundi-factories.js (D8)');
ok(!/--text-primary|--bg-card|--bg-hover|--border\b|--accent-hover|--accent-dim/.test(SRC), 'crundi-factories.js reads no old token');
ok(/\.fac-tab \{/.test(CSS) && /\.fac-cols \{/.test(CSS) && /@container fac-tab \(max-width: 1279px\)/.test(CSS), 'factory.css has the tab: three columns, two under 1280 by the tab\'s own width');
ok(/kit = \{[\s\S]*openStart: openStart[\s\S]*openTrigger: openTrigger[\s\S]*triggerRow: triggerRow[\s\S]*runRow: runRow[\s\S]*waitCard: waitCard[\s\S]*confirm: confirmDialog/.test(SRC), 'the kit the Factory panel uses is exported (openStart, openTrigger, triggerRow, runRow, waitCard, confirm)');
ok(!/setInterval\(/.test(SRC) && !/requestAnimationFrame/.test(SRC), 'nothing in the file runs on a clock (D10)');
ok(/function tick\(root\) \{ var D = DS\(\); if \(D && D\.tick && root\) D\.tick\(root\); \}/.test(SRC) && /tick: tick,/.test(SRC), 'its live timers go on the page\'s one shared tick (CrundiDS.tick), which stops by itself (UAT r1 WS-36)');
ok(/show: function \(\) \{ visible = true; if \(!sub\) load\(\); \}/.test(SRC), 'show() loads once, no redundant branch (WS-37)');
ok(/autoNote\.textContent = why; autoNote\.hidden = !why;/.test(SRC) && /'ds-field__note fac-start__autonote'/.test(SRC), 'on an older server Recover\'s "does not support it" is a field note, not only a tooltip (WS-35)');
ok(!/'(Copied|Saved|Deleted|Started|Factory started|No earlier runs|No run is in this state|Nothing to clean up|Could not save|It did not load|Could not load the factories)\.'/.test(SRC), 'single-line messages end with no full stop (WS-22)');
{
  // A single sentence has no full stop, wherever it is said (F20): messages, dialogs' bodies, hints. Two keep theirs.
  const one = [...SRC.matchAll(/(?:toast|msg|invalid|make|confirmDialog|new Error|return|error:|body:)[^\n]*?'((?:[^'\\\n]|\\.)*[a-z)"]\.)'/g)].map((m) => m[1]).filter((t) => !/[.?!:]["”)]?\s+\S/.test(t.slice(0, -1)) && / /.test(t) && !/^\. |^ ?[a-z(]/.test(t)
    // The ends of messages of two sentences, joined from parts.
    && !['A secret could not be unlocked.', ', so it will not see them.'].includes(t));
  ok(one.length === 0, 'no single sentence ends with a full stop (F20)', one.join('\n'));
}
ok(/if \(auth\) wh = Object\.assign\(\{\}, wh, \{ auth: auth\.value/.test(SRC), 'the webhook\'s security inputs are kept across a kind switch (WS-29)');
ok(/'Blank'[\s\S]*'From a template…'[\s\S]*'A copy of…'/.test(SRC), 'New factory offers Blank, From a template… and A copy of… (Android\'s sheet, now on the web)');
ok(/Runs that already started keep their own copy'/.test(SRC), 'Delete asks with today\'s words');

{
  // O-2 (the owner's try): no list drawn by the browser itself in a 7a screen. The one select is CrundiDS.select.
  const bench = read('app', 'vendor', 'crundi-factory-bench.js'), web = read('src', 'webapp-html.js');
  const kan = web.slice(web.indexOf('function kanBarHtml'), web.indexOf('async function kanOpenEdit'));
  const native = /<select|['"]select['"]\s*,\s*['"][^'"]*ds-field|createElement\(['"]select|make\(['"]select/;
  ok(kan.length > 5000 && !native.test(SRC) && !native.test(bench) && !native.test(kan), 'the Factories and Kanban code draws no native <select> (O-2)');
  ok(!/ds-field__sel\b/.test(read('src', 'design-system', 'ds.css')) && /select: select,/.test(read('app', 'vendor', 'crundi-ds.js')), 'ds.css dresses no native select, and crundi-ds.js has the shared one (O-2)');
}

// ─── The stub server's data ──────────────────────────────────────────────
function data(idle) {
  const now = Date.now();
  const iso = (ms) => new Date(now - ms).toISOString();
  const tpl = [{ id: 'title', label: 'Goal', hint: 'What should change', required: true }, { id: 'done', label: 'Done when', hint: 'The checks', list: true }];
  const factories = [
    // stepCount: its steps without Start and End (the server's); the others are an older server's rows, nodeCount alone.
    { id: 'f_red', stepCount: 38, name: 'Crundi redesign (Director)', description: 'Moves Crundi onto the new design system, department by department, with UAT reviewing each phase.', runnable: true, errorCount: 0, employeeCount: 21, nodeCount: 40, updatedAt: iso(3600e3), departments: ['Design system', 'Web shell', 'Web chat', 'Android', 'Native client', 'UAT'], people: ['Director', 'Web lead', 'Panel dev'], autoRecover: true, crTemplate: tpl, secrets: [] },
    { id: 'f_dep', name: 'Dependency bumps', description: 'Bumps and tests.', runnable: true, errorCount: 0, employeeCount: 4, nodeCount: 6, updatedAt: iso(9e7), departments: [], people: ['Bumper'], autoRecover: false, crTemplate: tpl, secrets: [] },
    { id: 'f_bug', name: 'Bug triage (Director)', description: '', runnable: false, errorCount: 2, employeeCount: 6, nodeCount: 12, updatedAt: iso(2e8), departments: ['Triage', 'Fix'], people: ['Triage lead'], autoRecover: false, crTemplate: tpl, secrets: [] },
    { id: 'f_docs', name: 'Docs sweep', description: '', runnable: true, errorCount: 0, employeeCount: 2, nodeCount: 4, updatedAt: iso(3e8), departments: [], people: [], autoRecover: false, crTemplate: tpl, secrets: [] },
    { id: 'f_rel', name: 'Release notes', description: '', runnable: true, errorCount: 0, employeeCount: 3, nodeCount: 5, updatedAt: iso(4e8), departments: [], people: [], autoRecover: false, crTemplate: tpl, secrets: [] },
    { id: 'f_new', name: 'Translations, Dhivehi', description: '', runnable: true, errorCount: 0, employeeCount: 2, nodeCount: 3, updatedAt: iso(5e8), departments: [], people: [], autoRecover: false, crTemplate: tpl, secrets: [] },
  ];
  const run = (id, short, fid, name, status, ago, extra) => Object.assign({ id, short, factoryId: fid, factoryName: name, project: 'crundi', status, task: 'A change', createdAt: iso(ago), updatedAt: iso(ago - 6e5), handoffs: 12, usage: { costUsd: 3.2 } }, extra || {});
  const runs = [
    run('run_r7', 'r7', 'f_red', 'Crundi redesign', idle ? 'finished' : 'running', 6.73e6, idle ? { view: { line: 'Merged into dev', lineTone: '', figures: { elapsedMs: 6.73e6, handoffs: 34, maxHandoffs: 200, costUsd: 18.4 } } } : { view: { line: '2 waiting on you, Web shell out', lineTone: 'warn', figures: { elapsedMs: 6.73e6, maxMinutes: 480, handoffs: 34, maxHandoffs: 200, costUsd: 18.4, since: now - 6.73e6 } } }),
    run('run_r21', 'r21', 'f_dep', 'Dependency bumps', 'stopped', 2.5e7, { view: { line: 'Failed at Test: vite 7 breaks the worker build', lineTone: 'bad', figures: { elapsedMs: 644e3, costUsd: 1.1 } } }),
    run('run_r14', 'r14', 'f_bug', 'Bug triage', 'finished', 1.8e8, { outcome: { how: 'merged into dev' } }),
    run('run_r9', 'r9', 'f_docs', 'Docs sweep', 'finished', 3.6e8, { view: { line: 'Merged into dev, 14 files', figures: { elapsedMs: 723e3, costUsd: 0.94 } } }),
  ];
  const triggers = [
    { id: 't1', name: 'Nightly at 02:00', enabled: true, kind: 'schedule', project: 'crundi', factoryId: 'f_bug', schedule: { at: '02:00', days: [] }, kanban: { status: 'todo' }, cr: { title: 'Triage', sections: {} }, mergeMode: '', ifBusy: 'queue', history: [] },
    { id: 't2', name: 'Card moves to Ready', enabled: true, kind: 'kanban', project: 'crundi', factoryId: 'f_red', schedule: { at: '09:00', days: [] }, kanban: { status: 'todo' }, cr: { title: '{{card.title}}', sections: {} }, mergeMode: '', ifBusy: 'queue', history: [{ at: iso(3e6), outcome: 'started', source: 'card' }] },
    { id: 't3', name: 'Webhook from CI', enabled: false, kind: 'webhook', project: 'crundi', factoryId: 'f_dep', schedule: { at: '09:00', days: [] }, kanban: { status: 'todo' }, cr: { title: '{{payload.message}}', sections: {} }, mergeMode: '', ifBusy: 'manager', webhook: { auth: 'key', key: 'abcdef1234567890', signatureHeader: 'x-crundi-signature' }, history: [] },
  ];
  const templates = [{ id: 'tp1', name: 'Feature team', goodFor: 'A feature from spec to merge', description: 'Spec, build, review.', team: ['Builder', 'Reviewer'] }];
  const cleanup = { items: [{ id: 'c1', kind: 'kept-branch', branch: 'factory/old-r3', project: 'crundi', factoryName: 'Docs sweep', why: 'Kept after a run', ageMs: 9e8 }, { id: 'c2', kind: 'run', status: 'stopped', project: 'crundi', path: '/w/r5', why: 'A stopped run', bytes: 123456789, ageMs: 3e8, uncommitted: 2 }], settings: { autoDeleteDays: 0 } };
  return { factories, runs, triggers, templates, cleanup };
}

const PAGE_JS = `
(function () {
  var D = window.__DATA, posts = window.__POSTS = [], Q = new URLSearchParams(location.search);
  // ?run=wait: the run only waits (the server's working: false); work: somebody works; old: an older server, which says neither, nor a short id.
  if (Q.get('run')) {
    var r7 = D.runs[0]; r7.view.line = 'Waiting until 09:00'; r7.view.lineTone = '';
    if (Q.get('run') === 'old') { D.runs.forEach(function (x) { delete x.short; }); } else r7.view.working = Q.get('run') === 'work';
    // ?run=<a status>: the live run is in that state (decision 28: the saved factory's row says it).
    if (/^(crashed|paused|starting|finishing)$/.test(Q.get('run'))) { r7.status = Q.get('run'); r7.waitingOn = ''; }
    if (Q.get('run') === 'usage' || Q.get('run') === 'ask') r7.waitingOn = Q.get('run');
  }
  function reply(o) { return Promise.resolve({ ok: true, json: function () { return Promise.resolve(o); } }); }
  function apiFetch(path, opts) {
    var u = new URL(path, location.origin);
    if (opts && opts.method === 'POST') {
      var body = JSON.parse(opts.body || '{}'); posts.push({ path: u.pathname, body: body });
      if (u.pathname === '/api/factory-runs' && body.action === 'start') return reply({ ok: true, run: { id: 'run_new' } });
      if (u.pathname === '/api/factory-triggers' && body.action === 'save') return reply({ ok: true, trigger: Object.assign({ id: 't9', history: [] }, body.trigger) });
      return reply({ ok: true });
    }
    if (Q.get('fail') === '1' && u.pathname === '/api/factories') return Promise.reject(new Error('Network down'));
    if (Q.get('fail') === 'all' && !window.__MEND && /^\\/api\\/(factories|factory-runs|factory-triggers)$/.test(u.pathname)) return reply({ ok: false, error: 'The server is busy' });
    switch (u.pathname) {
      case '/api/factories': return reply({ ok: true, factories: D.factories });
      case '/api/factory-templates': return reply({ ok: true, templates: D.templates });
      case '/api/factory-runs': return reply({ ok: true, runs: D.runs });
      case '/api/factory-triggers': return reply({ ok: true, triggers: D.triggers });
      case '/api/factory-cleanup': return reply(Object.assign({ ok: true }, D.cleanup));
      case '/api/factory-runs/precheck': return reply({ ok: true, branch: 'dev', dirty: false, active: null });
      case '/api/handshake': return reply({ server: { capabilities: ['factory-run-view'] } });
      default: return reply({ ok: false, error: 'not in the stub' });
    }
  }
  var toasts = window.__TOASTS = [];
  var ctx = { apiFetch: apiFetch, toast: function (m, k) { toasts.push([m, k]); }, icon: function () { return ''; },
    currentProject: function () { return 'crundi'; }, projects: function () { return [{ alias: 'crundi', name: 'Crundi' }]; },
    flowJs: '/none.js', flowCss: '/none.css', openManagerChat: function () { return false; }, openTab: function (id) { window.__OPENED = id; } };
  window.__CTX = ctx;
  window.__VIEW = window.CrundiFactories.mountTab(document.getElementById('root'), ctx);
  window.__VIEW.show();
})();
`;

const { SIDE_SCROLL } = await import('./side-scroll.mjs');
const headless = await import('../src/browser-headless.js');
if (!process.env.CRUNDI_CHROME) {
  const home = process.env.HOME, profile = process.env.USERPROFILE;
  process.env.HOME = realHome || home;
  if (realUserProfile) process.env.USERPROFILE = realUserProfile;
  try { const found = headless.findChrome(); if (found) process.env.CRUNDI_CHROME = found; } finally { process.env.HOME = home; process.env.USERPROFILE = profile; }
}
const servePort = Number(process.env.FACTORY_SERVE) || 0;
const noBrowser = !headless.isSupported();

async function harness() {
  const { getWebappHtml } = await import('../src/webapp-html.js');
  const SP = await import('../src/style-page.js');
  const DSM = await import('../src/design-system.js');
  const main = getWebappHtml('', '1.0.0').replace(/\r\n/g, '\n');
  const styles = [...main.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
  const icons = SP.iconPathsFromPage(main);
  const files = {
    '/vendor/crundi-icons.js': DSM.iconsScript(icons),
    '/vendor/crundi-ds.js': read('app', 'vendor', 'crundi-ds.js'),
    '/vendor/crundi-factories.js': read('app', 'vendor', 'crundi-factories.js'),
    '/page.js': PAGE_JS,
  };
  const page = (idle) => '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>' + styles
    + '\nhtml, body { margin: 0; height: 100%; } #root { height: 100vh; }</style></head><body class="ds"><div id="root"></div>'
    + '<script>window.__DATA = ' + JSON.stringify(data(idle)) + ';</script>'
    + '<script src="/vendor/crundi-icons.js"></script><script src="/vendor/crundi-ds.js"></script><script src="/vendor/crundi-factories.js"></script><script src="/page.js"></script></body></html>';
  const server = createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (files[u.pathname]) { res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' }); return res.end(files[u.pathname]); }
    // The design system's fonts (Geist, Geist Mono), as the page serves them: without them the pictures fall back to the system's.
    if (/^\/vendor\/fonts\/[A-Za-z-]+\.woff2$/.test(u.pathname)) { res.writeHead(200, { 'Content-Type': 'font/woff2' }); return res.end(readFileSync(join(root, 'app', u.pathname.slice(1)))); }
    if (u.pathname === '/') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(page(u.searchParams.get('idle') === '1')); }
    res.writeHead(404); res.end('');
  });
  await new Promise((r) => server.listen(servePort, '127.0.0.1', r));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

if (servePort) {
  const { base } = await harness();
  console.log('  serving ' + base + '/ (?idle=1 for no run going); stop it with its PID');
  await new Promise(() => {});
}

// ─── 2. In a browser ─────────────────────────────────────────────────────
if (noBrowser) {
  console.log('  SKIP the browser checks: no headless browser on this machine (none on the system, in Crundi\'s data folder or in the home\'s puppeteer cache; set CRUNDI_CHROME). NOT verified here.');
} else {
  const { server, base } = await harness();
  const H = (msg) => headless.handle(msg);
  const evalJs = async (key, code) => {
    const r = await H({ type: 'browserEval', key, code: '(async () => { try { return JSON.stringify(await (async () => {' + code + '})()); } catch (e) { return JSON.stringify({ thrown: String(e && e.stack || e) }); } })()' }).catch((e) => ({ ok: false, error: e.message }));
    if (!r.ok) return { thrown: r.error };
    try { return JSON.parse(r.result); } catch { return { thrown: 'unreadable: ' + r.result }; }
  };
  const shots = process.env.FACTORY_SHOTS || '';
  const shot = async (key, name) => {
    if (!shots) return;
    const r = await H({ type: 'browserScreenshot', key });
    if (r.ok) { mkdirSync(shots, { recursive: true }); writeFileSync(join(shots, name + '.png'), Buffer.from(r.data, 'base64')); }
  };
  const settle = 'await new Promise((r) => setTimeout(r, 500)); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));';
  const errorsOf = async (key) => { const r = await H({ type: 'browserConsole', key }); return (r.logs || []).filter((l) => /error/i.test(l.type || l.level || '') || /Uncaught|TypeError|ReferenceError/.test(l.text || '')).map((l) => l.text || JSON.stringify(l)); };
  try {
    // The desktop, 1920.
    let key = 'fac-1920';
    let o = await H({ type: 'browserOpen', key, url: base + '/', width: 1920, height: 1000, dpr: 1 });
    ok(o.ok, 'the harness opens at 1920', o.error);
    let r = await evalJs(key, settle + `
      const cols = getComputedStyle(document.querySelector('.fac-cols')).gridTemplateColumns.split(' ').length;
      const rows = document.querySelectorAll('.fac-flist > .fac-fitem').length;
      const heads = [...document.querySelectorAll('.fac-pn .ds-ph__title')].map((e) => e.textContent);
      const bar = [...document.querySelectorAll('.fac-tab__bar .ds-btn')].map((b) => b.textContent);
      const start = document.querySelector('.fac-start__go');
      return { cols, rows, heads, bar, startDisabled: start.disabled, rlist: document.querySelectorAll('.fac-rlist .ds-lrow').length, foot: document.querySelector('.fac-lfoot').textContent };
    `);
    ok(!r.thrown, 'the tab draws at 1920', r.thrown);
    ok(r.cols === 3, 'three columns at 1920 (400 | 1fr | 1fr)', r.cols);
    ok(r.rows === 6, 'every saved factory is a row', r.rows);
    ok(JSON.stringify(r.heads) === JSON.stringify(['Start a factory', 'Saved factories', 'Recent runs', 'Triggers']), 'the four panels: Start, Saved factories, Recent runs, Triggers', JSON.stringify(r.heads));
    ok(JSON.stringify(r.bar) === JSON.stringify(['All runs', 'Cleanup', 'Import', 'New factory']), 'the bar: All runs, Cleanup, Import, New factory', JSON.stringify(r.bar));
    ok(r.startDisabled === false, 'Start a factory is ready once the precheck is fine', r.startDisabled);
    ok(r.rlist === 4 + 3, 'Recent runs and Triggers have their rows', r.rlist);
    ok(/6 factories, 1 running/.test(r.foot), 'the foot counts the factories and the running one', r.foot);
    await shot(key, 'r4-factories-list-1920');

    // Run rows: the name, the server's mono id, the change request's title; time and cost joined by " · ".
    r = await evalJs(key, `
      const row = document.querySelector('.fac-pn--runs .ds-lrow');
      const nm = row.querySelector('.ds-lrow__name');
      const rt2 = row.querySelectorAll('.ds-lrow__rt > span')[1];
      const first = document.querySelector('.fac-flist > .fac-fitem');
      return { id: (nm.querySelector('.ds-lrow__id') || {}).textContent, note: (nm.querySelector('.ds-lrow__note') || {}).textContent, noteC: getComputedStyle(nm.querySelector('.ds-lrow__note')).color, rt2: rt2.textContent,
        firstSel: first.classList.contains('is-sel') && !!first.querySelector('.fac-fx'), sub: first.querySelector('.ds-lrow__sub').textContent, sub2: document.querySelectorAll('.fac-flist > .fac-fitem')[1].querySelector('.ds-lrow__sub').textContent };
    `);
    ok(r.id === 'r7' && r.note === 'A change', 'a run row: the name, the server\'s short id r7 in mono, then the change request\'s title (WS-7, WS-13)', JSON.stringify(r));
    ok(/^\d+:\d\d(:\d\d)? · \$\d+\.\d\d$/.test(r.rt2), 'its time and cost are joined by " · " (WS-34)', r.rt2);
    ok(r.firstSel, 'on arrival the first factory is selected and open, as the mockup (WS-14)', JSON.stringify(r));
    ok(/^6 departments, 21 people, 38 steps · edited 1 h ago$/.test(r.sub) && /4 people, 6 steps/.test(r.sub2), 'a saved factory\'s line keeps its steps (stepCount; an older server\'s nodeCount) and when it was edited (WS-26, F195)', r.sub);

    // Recent runs in the panel a window of 1024 gives it (268): when, how long and the cost on a line of their own, so
    // the name is not cut and the change's title can be read; nothing is left out.
    r = await evalJs(key, `
      const pn = document.querySelector('.fac-pn--runs'), row = pn.querySelector('.ds-lrow'), R = (e) => e.getBoundingClientRect(), ff = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const wide = R(row.querySelector('.ds-lrow__rt')).left > R(row.querySelector('.ds-lrow__name')).right;
      const text = row.textContent;
      row.querySelector('.ds-lrow__nm').textContent = 'Orchard website'; row.querySelector('.ds-lrow__note').textContent = 'Sell a crate of plums';
      pn.style.cssText = 'width:268px;flex:none'; await ff();
      const nm = row.querySelector('.ds-lrow__nm'), out = { wide, name: nm.scrollWidth <= nm.clientWidth + 1, note: Math.round(R(row.querySelector('.ds-lrow__note')).width), under: R(row.querySelector('.ds-lrow__rt')).top >= R(row.querySelector('.ds-lrow__sub')).bottom - 1, same: text.length > 10, over: pn.querySelector('.fac-pn__body').scrollWidth > pn.querySelector('.fac-pn__body').clientWidth };
      pn.style.cssText = ''; row.querySelector('.ds-lrow__nm').textContent = 'x'; return out;
    `);
    ok(!r.thrown && r.wide && r.name && r.note >= 60 && r.under && !r.over, 'Recent runs in a narrow panel: the name whole, the title readable, the times under them', JSON.stringify(r));

    // The design system's fonts (the owner's 7a check): the tab is drawn in Geist and its figures in Geist Mono.
    r = await evalJs(key, `
      await document.fonts.ready;
      const fam = (sel) => { const e = document.querySelector(sel); return e ? getComputedStyle(e).fontFamily : ''; };
      return { tab: fam('.fac-tab'), title: fam('.fac-fitem .ds-lrow__name'), mono: fam('.fac-tab .ds-mono'),
        loaded: [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/"/g, '')) };
    `);
    ok(/^"?Geist"?,/.test(r.tab) && /^"?Geist"?,/.test(r.title) && /^"?Geist Mono"?,/.test(r.mono) && r.loaded.indexOf('Geist') >= 0 && r.loaded.indexOf('Geist Mono') >= 0, 'the tab is in Geist and its figures in Geist Mono, both loaded', JSON.stringify(r));

    r = await evalJs(key, `
      const anims = document.getAnimations().map((a) => a.effect && a.effect.target).filter((t) => !(t && t.classList && t.classList.contains('is-live') && t.classList.contains('ds-dot')));
      return { other: anims.length, live: document.querySelectorAll('.ds-dot.is-live').length };
    `);
    ok(r.other === 0, 'nothing animates on the tab but the live dot of the working run', r.other);

    // The selected row shows its actions (open on arrival); a press closes it and opens it again.
    r = await evalJs(key, `
      const row0 = document.querySelector('.fac-flist .fac-fitem .ds-lrow');
      row0.click(); await new Promise((r) => setTimeout(r, 50));
      const closed = !document.querySelector('.fac-fitem.is-sel');
      document.querySelector('.fac-flist .fac-fitem .ds-lrow').click(); await new Promise((r) => setTimeout(r, 50));
      if (!closed) return { acts: null };
      const x = document.querySelector('.fac-fitem.is-sel .fac-fx');
      return { acts: x ? [...x.querySelectorAll('.fac-fx__acts .ds-btn')].map((b) => b.textContent) : null, pills: x ? x.querySelectorAll('.ds-pill--dash').length : 0, mark: x && x.querySelector('.fac-fx__mark').textContent };
    `);
    ok(r.acts && r.acts.join('|') === 'Edit|Open run r7|Start|Duplicate|Export|Delete', 'the selected factory: Edit, Open run r7, Start, Duplicate, Export, Delete', JSON.stringify(r.acts));
    ok(r.pills === 6 && r.mark === 'Ready', 'its departments as dashed pills, and Ready', JSON.stringify(r));

    // Delete asks; Cancel sends nothing.
    r = await evalJs(key, `
      const del = [...document.querySelectorAll('.fac-fx__acts .ds-btn')].find((b) => b.textContent === 'Delete');
      del.click(); await new Promise((r) => setTimeout(r, 250));
      const d = [...document.querySelectorAll('.fac-ask')].find((x) => !x.hidden);
      const t = d && d.querySelector('.fac-dlg__t').textContent, body = d && d.querySelector('.fac-ask__body').textContent;
      const btns = d ? [...d.querySelectorAll('.fac-dlg__foot .ds-btn')].map((b) => b.textContent + (b.classList.contains('ds-btn--danger') ? '(danger)' : '')) : [];
      const w = d ? Math.round(d.getBoundingClientRect().width) : 0;
      d && d.querySelector('.fac-dlg__foot .ds-btn').click();
      await new Promise((r) => setTimeout(r, 450));
      return { t, body, btns, w, posts: window.__POSTS.filter((p) => p.body.action === 'delete').length, gone: !document.querySelector('.fac-ask:not([hidden])') };
    `);
    ok(r.t === 'Delete "Crundi redesign (Director)"?' && r.body === 'Runs that already started keep their own copy', 'Delete asks in the shared dialog with today\'s words', JSON.stringify(r));
    ok(r.btns.join('|') === 'Cancel|Delete(danger)' && r.posts === 0 && r.gone, 'Cancel (default) and Delete (danger); Cancel closes it and sends nothing', JSON.stringify(r));
    ok(r.w === 440, 'a question is the shared dialog at 440 (its width named with no shell class, as the compact page requires)', r.w);

    // The filter.
    r = await evalJs(key, `
      const f = document.querySelector('.fac-ltools input'); f.value = 'triage'; f.dispatchEvent(new Event('input'));
      const n = document.querySelectorAll('.fac-flist > .fac-fitem').length;
      f.value = 'panel dev'; f.dispatchEvent(new Event('input'));
      const byPerson = document.querySelectorAll('.fac-flist > .fac-fitem').length;
      f.value = ''; f.dispatchEvent(new Event('input'));
      return { n, byPerson };
    `);
    ok(r.n === 1 && r.byPerson === 1, 'the filter finds by name and by person', JSON.stringify(r));

    // New factory: three ways.
    r = await evalJs(key, `
      const nb = [...document.querySelectorAll('.fac-tab__bar .ds-btn')].find((b) => b.textContent === 'New factory');
      nb.click(); await new Promise((r) => setTimeout(r, 100));
      const m = document.querySelector('.fac-rows.ds-menu:not([hidden])');
      const rows = m ? [...m.querySelectorAll('.ds-mi__title')].map((e) => e.textContent) : null;
      window.CrundiDS.closeMenu();
      return { rows };
    `);
    ok(r.rows && r.rows.join('|') === 'Blank|From a template…|A copy of…', 'New factory: Blank, From a template…, A copy of…', JSON.stringify(r.rows));

    // The start form refuses an empty title.
    r = await evalJs(key, `
      document.querySelector('.fac-start__go').click(); await new Promise((r) => setTimeout(r, 100));
      const t = document.querySelector('.fac-start input.ds-field__input');
      return { invalid: t.getAttribute('aria-invalid'), toast: (window.__TOASTS.slice(-1)[0] || [])[0], starts: window.__POSTS.filter((p) => p.body.action === 'start').length };
    `);
    ok(r.invalid === 'true' && r.toast === 'Give the change request a title' && r.starts === 0, 'the start form refuses an empty title, on the field', JSON.stringify(r));

    // A trigger's dialog.
    r = await evalJs(key, `
      document.querySelector('.fac-pn--trig .ds-lrow').click(); await new Promise((r) => setTimeout(r, 300));
      const d = [...document.querySelectorAll('.fac-dlg--trigger')].find((x) => !x.hidden);
      const kinds = d ? [...d.querySelectorAll('.fac-kind .ds-seg__item')].map((b) => b.textContent) : null;
      const foot = d ? [...d.querySelectorAll('.fac-dlg__foot .ds-btn')].map((b) => b.textContent) : null;
      const sw = d && d.querySelector('.ds-switch[role="switch"]');
      const w = d ? Math.round(d.getBoundingClientRect().width) : 0;
      window.CrundiDS.closeSheet(); await new Promise((r) => setTimeout(r, 450));
      return { kinds, foot, sw: !!sw, w };
    `);
    ok(r.kinds && r.kinds.join('|') === 'Kanban|Time|Webhook', 'the trigger dialog: Start when is Kanban | Time | Webhook', JSON.stringify(r.kinds));
    ok(r.foot && r.foot.join('|') === 'Delete|Run now|Save' && r.sw, 'and Delete, Run now, Save, with On as a switch', JSON.stringify(r));
    ok(r.w === 680, 'the trigger dialog is the wide one, 680', r.w);

    // A run opened from elsewhere while the editor holds what could not be saved: the editor asks first; the last run asked for opens.
    r = await evalJs(key, `
      const nap = (ms) => new Promise((r) => setTimeout(r, ms)), was = [window.CrundiFactoryFlow, window.CrundiFactoryBench], out = {}, runs = [];
      let answer, asked = 0, gone = 0;
      let close; const mountRun = (h, a) => { runs.push(a.runId); close = a.onClose; return { destroy() {} }; };
      window.CrundiFactoryFlow = { mountEditor: () => ({ destroy() { gone++; }, leave: () => { asked++; return new Promise((r) => { answer = r; }); } }), mountViewer: mountRun };
      window.CrundiFactoryBench = null;
      [...document.querySelectorAll('.fac-fitem .ds-btn')].find((b) => b.textContent === 'Edit').click(); await nap(300);
      window.__VIEW.openRun('r1'); window.__VIEW.openRun('r2'); await nap(30); out.asking = [asked, gone, runs.length].join();
      answer(false); await nap(30); out.stay = [gone, runs.length].join();
      window.__VIEW.openRun('r1'); window.__VIEW.openRun('r2'); answer(true); await nap(100); out.go = [asked, gone, runs.join()].join();
      [window.CrundiFactoryFlow, window.CrundiFactoryBench] = was; close(); await nap(300);
      return out;
    `);
    ok(!r.thrown && r.asking === '1,0,0' && r.stay === '0,0' && r.go === '2,1,r2', 'a run opened over the editor waits for its question; Stay keeps the editor', JSON.stringify(r.thrown || r));

    // Its factory is gone: it says so and Save asks for another, never the first of the list by itself.
    r = await evalJs(key, `
      const nap = (ms) => new Promise((r) => setTimeout(r, ms)), saves = () => window.__POSTS.filter((p) => p.body.action === 'save' && p.body.trigger).map((p) => p.body.trigger.factoryId);
      await window.CrundiFactories.kit.openTrigger(window.__CTX, 'crundi', { id: 't8', name: 'Old', enabled: true, kind: 'schedule', project: 'crundi', factoryId: 'f_gone', schedule: { at: '09:00', days: [] }, kanban: { status: 'todo' }, cr: { title: 'T', sections: { goal: 'Kept' } }, history: [] }); await nap(300);
      const d = [...document.querySelectorAll('.fac-dlg--trigger')].find((x) => !x.hidden), fac = d.querySelector('.ds-field--select'), save = [...d.querySelectorAll('.fac-dlg__foot .ds-btn')].find((b) => b.textContent === 'Save');
      const out = { shown: fac.textContent, value: fac.value }; save.click(); await nap(100);
      Object.assign(out, { saved: saves().join(), invalid: fac.getAttribute('aria-invalid'), toast: (window.__TOASTS.slice(-1)[0] || [])[0] });
      out.opts = fac.value; fac.value = 'f_docs'; if (fac.value === 'f_gone') fac.value = 'f_red'; out.picked = fac.value; fac.dispatchEvent(new Event('input', { bubbles: true })); fac.dispatchEvent(new Event('change', { bubbles: true })); save.click(); await nap(200);
      out.then = saves().join(); if ([...document.querySelectorAll('.fac-dlg--trigger')].some((x) => !x.hidden)) window.CrundiDS.closeSheet(); await nap(450);
      return out;
    `);
    ok(!r.thrown && r.shown === 'No longer there' && r.value === 'f_gone' && r.saved === '' && r.invalid === 'true' && /pick another/.test(r.toast) && r.then === r.picked && r.picked !== 'f_gone', 'a trigger whose factory is gone says so, and Save asks for another', JSON.stringify(r.thrown || r));

    // It opens drawn, at its size (no empty dialog that then jumps), and keeps what was typed across a kind switch.
    r = await evalJs(key, `
      const rows = [...document.querySelectorAll('.fac-pn--trig .ds-lrow')];
      rows[2].click();
      await new Promise((r) => requestAnimationFrame(() => r()));
      const d = [...document.querySelectorAll('.fac-dlg--trigger')].find((x) => !x.hidden);
      const h0 = d ? Math.round(d.getBoundingClientRect().height) : 0;
      await new Promise((r) => setTimeout(r, 400));
      const h1 = d ? Math.round(d.getBoundingClientRect().height) : 0;
      const idem = () => [...d.querySelectorAll('input')].find((i) => i.placeholder === '{{payload.messageId}}');
      idem().value = '{{payload.id}}';
      const seg = [...d.querySelectorAll('.fac-kind .ds-seg__item')];
      seg.find((b) => b.textContent === 'Time').click();
      seg.find((b) => b.textContent === 'Webhook').click();
      const kept = idem() && idem().value;
      window.CrundiDS.closeSheet(); await new Promise((r) => setTimeout(r, 450));
      return { h0, h1, kept };
    `);
    ok(r.h0 > 300 && r.h0 === r.h1, 'the trigger dialog opens drawn at its size, with no jump (WS-19)', JSON.stringify(r));
    ok(r.kept === '{{payload.id}}', 'Webhook, Time, Webhook keeps the typed idempotency key (WS-29)', JSON.stringify(r));

    // Cleanup.
    r = await evalJs(key, `
      [...document.querySelectorAll('.fac-tab__bar .ds-btn')].find((b) => b.textContent === 'Cleanup').click();
      await new Promise((r) => setTimeout(r, 300));
      const d = [...document.querySelectorAll('.fac-dlg--cleanup')].find((x) => !x.hidden);
      const del = [...d.querySelectorAll('.fac-dlg__foot .ds-btn')].find((b) => b.textContent === 'Delete selected');
      const before = del.disabled;
      d.querySelector('.fac-clean__row input').click();
      const after = del.disabled;
      const warn = d.querySelectorAll('.fac-clean__warn').length;
      window.CrundiDS.closeSheet(); await new Promise((r) => setTimeout(r, 450));
      return { rows: d.querySelectorAll('.fac-clean__row').length, before, after, warn };
    `);
    ok(r.rows === 2 && r.before === true && r.after === false && r.warn === 1, 'Cleanup: its rows with checkboxes, the lost-work warning, Delete selected once one is chosen', JSON.stringify(r));

    // All runs and its chips.
    r = await evalJs(key, `
      [...document.querySelectorAll('.fac-tab__bar .ds-btn')].find((b) => b.textContent === 'All runs').click();
      await new Promise((r) => setTimeout(r, 100));
      const chips = [...document.querySelectorAll('.fac-chips .fac-chip')].map((c) => c.firstChild.textContent);
      const all = document.querySelectorAll('.fac-pn--all .ds-lrow').length;
      [...document.querySelectorAll('.fac-chips .fac-chip')].find((c) => c.firstChild.textContent === 'Finished').click();
      const fin = document.querySelectorAll('.fac-pn--all .ds-lrow').length;
      const crumbs = document.querySelector('.fac-tab__bar .ds-crumbs').textContent;
      document.querySelector('.fac-tab__bar .ds-crumbs__c').click();
      await new Promise((r) => setTimeout(r, 50));
      return { chips, all, fin, crumbs, back: !!document.querySelector('.fac-cols') };
    `);
    ok(r.all === 4 && r.fin === 2 && r.chips[0] === 'All', 'All runs: every run, and its status chips filter', JSON.stringify(r));
    ok(/Factories.*All runs/.test(r.crumbs) && r.back, 'All runs sits under Factories in the crumbs, which lead back', JSON.stringify(r));
    let errs = await errorsOf(key);
    ok(errs.length === 0, 'no console error at 1920', errs.join('\n'));

    // A failed fetch says so, with Retry (not the empty list's words).
    key = 'fac-fail';
    o = await H({ type: 'browserOpen', key, url: base + '/?fail=1', width: 1920, height: 1000, dpr: 1 });
    r = await evalJs(key, settle + `const a = document.querySelector('.fac-flist .ds-alert, .fac-flist .fac-msg'); return { t: a && a.textContent, retry: !!(a && [...a.querySelectorAll('.ds-btn')].find((b) => b.textContent === 'Retry')), empty: /No factories of your own yet/.test(document.body.textContent) };`);
    ok(r.t && /Could not load the factories/.test(r.t) && r.retry && !r.empty, 'a failed fetch shows the error with Retry (WS-30)', JSON.stringify(r));

    // Under 1280: two columns.
    key = 'fac-1100';
    o = await H({ type: 'browserOpen', key, url: base + '/', width: 1100, height: 900, dpr: 1 });
    r = await evalJs(key, settle + `return { cols: getComputedStyle(document.querySelector('.fac-cols')).gridTemplateColumns.split(' ').length, over: document.documentElement.scrollWidth > innerWidth + 1 };`);
    ok(r.cols === 2 && !r.over, 'under 1280: two columns, nothing wider than the window', JSON.stringify(r));

    // The phone, 390.
    key = 'fac-390';
    o = await H({ type: 'browserOpen', key, url: base + '/', width: 390, height: 844, mobile: true, dpr: 1 });
    r = await evalJs(key, settle + `
      const go = document.querySelector('.fac-phone__go');
      const heads = [...document.querySelectorAll('.fac-pgrp')].filter((g) => !g.hidden).map((g) => g.querySelector('.ds-sect__t').textContent);
      return { go: go && Math.round(go.getBoundingClientRect().height), goW: go && Math.round(go.getBoundingClientRect().width), heads, rows: document.querySelectorAll('.fac-flist > .fac-fitem').length, more: (document.querySelector('.fac-pgrp__all') || {}).textContent, over: document.documentElement.scrollWidth > innerWidth + 1, right: document.querySelector('.fac-sortb').textContent, trig: document.querySelector('.fac-pgrp:last-child .ds-sect__r').textContent };
    `);
    ok(r.go === 44 && r.goW > 340, 'the phone: Start a factory is the full-width primary, 44 high', JSON.stringify(r));
    ok(JSON.stringify(r.heads) === JSON.stringify(['Running', 'Saved factories', 'Earlier runs', 'Triggers']), 'the phone\'s sections: Running, Saved factories, Earlier runs, Triggers', JSON.stringify(r.heads));
    ok(r.rows === 4 && r.more === 'Show all 6' && r.right === 'Last run' && r.trig === '1 paused', 'four factories, Show all 6, Last run as the sort, "1 paused" on Triggers', JSON.stringify(r));
    ok(!r.over, 'nothing wider than the phone', r.over);
    await shot(key, 'r4-factories-phone-390');

    // The phone's saved rows: a hairline between them, the last run mono; a tap opens the read view, never in place.
    r = await evalJs(key, `
      const items = [...document.querySelectorAll('.fac-flist > .fac-fitem')];
      const line = getComputedStyle(items[1]).borderTopWidth;
      const mono = !!items[0].querySelector('.ds-lrow__rt .ds-mono');
      items[0].querySelector('.ds-lrow').click();
      await new Promise((r) => setTimeout(r, 300));
      const full = document.querySelector('.fac-tab__full');
      const res = { line, mono, radius: getComputedStyle(document.querySelectorAll('.fac-flist > .fac-fitem')[1]).borderTopLeftRadius, expanded: !!document.querySelector('.fac-fx'), opened: !!full && !full.hidden };
      window.__VIEW.show();
      return res;
    `);
    ok(r.line === '1px' && r.mono && r.radius === '0px', 'the phone\'s saved factories: a straight hairline between rows, the last run in mono (WS-21, F19)', JSON.stringify(r));
    ok(r.opened && !r.expanded, 'on the phone a saved factory opens its read view, not in place (WS-6)', JSON.stringify(r));

    // The phone's start sheet: nothing focused on a tap, its foot one row (Clear form, Start) under a full-width hairline.
    o = await H({ type: 'browserOpen', key: 'fac-390s', url: base + '/', width: 390, height: 844, mobile: true, dpr: 1 });
    r = await evalJs('fac-390s', settle + `
      const go = document.querySelector('.fac-phone__go');
      go.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); go.click();
      await new Promise((r) => setTimeout(r, 400));
      const d = [...document.querySelectorAll('.fac-dlg--start')].find((x) => !x.hidden);
      if (!d) return { none: true };
      const foot = d.querySelector('.fac-dlg__foot');
      const bs = [...foot.querySelectorAll('.ds-btn')].map((b) => ({ t: b.textContent, y: Math.round(b.getBoundingClientRect().top + b.getBoundingClientRect().height / 2), x: Math.round(b.getBoundingClientRect().left) }));
      const ae = document.activeElement;
      return { bs, footW: Math.round(foot.getBoundingClientRect().width), sheetW: Math.round(d.getBoundingClientRect().width), focus: ae && ae.tagName, focusIsField: !!(ae && /INPUT|TEXTAREA|SELECT/.test(ae.tagName)) };
    `);
    await shot('fac-390s', 'r4-factories-start-390');
    ok(r.bs && r.bs.length === 2 && r.bs[0].t === 'Clear form' && /Start a factory/.test(r.bs[1].t) && r.bs[0].y === r.bs[1].y && r.bs[0].x < r.bs[1].x, 'the phone\'s start sheet: Clear form and Start a factory on one row (WS-18)', JSON.stringify(r));
    ok(r.footW === r.sheetW && !r.focusIsField, 'its foot hairline runs the sheet\'s full width, and a tap open focuses no field (WS-18)', JSON.stringify(r));
    await H({ type: 'browserClose', key: 'fac-390s' });
    errs = await errorsOf(key);
    ok(errs.length === 0, 'no console error at 390', errs.join('\n'));

    // On touch the small controls reach 44 px: nothing in the tab, its sheets or its dialogs scrolls sideways for it.
    for (const [w, h] of [[390, 844], [360, 740], [1000, 900], [1920, 1000]]) {
      for (const what of ['list', 'start', 'cleanup', 'trigger', 'runs']) {
        if (what === 'start' && w > 640) continue;
        key = 'fac-side-' + what + '-' + w;
        o = await H({ type: 'browserOpen', key, url: base + '/', width: w, height: h, mobile: true, dpr: 1 });
        r = await evalJs(key, settle + SIDE_SCROLL + `
          const nap = (ms) => new Promise((r) => setTimeout(r, ms)), what = ${JSON.stringify(what)}, phone = ${w <= 640};
          const press = (e) => { e.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); e.click(); };
          const seen = (sel, t) => [...document.querySelectorAll(sel)].find((e) => e.checkVisibility() && (!t || e.textContent.trim() === t));
          [...document.querySelectorAll('.ds-sect__tg[aria-expanded="false"]')].forEach((b) => b.click()); await nap(100);
          if (what === 'list') { const row = seen('.fac-flist .fac-fitem .ds-lrow'); if (row) press(row); }
          if (what === 'start') press(seen('.fac-phone__go'));
          if (what === 'trigger') { const b = seen('button', 'Add trigger') || seen('button', 'Add a trigger'); if (!b) return { missing: what }; press(b); }
          if (what === 'cleanup' || what === 'runs') {
            const name = what === 'runs' ? 'All runs' : 'Cleanup';
            let b = seen('button', name);
            if (!b) { const more = seen('.fac-tab__bar [aria-haspopup]') || seen('.fac-tab__bar .ds-ib'); if (more) press(more); await nap(400); b = seen('.ds-sheet__row, .ds-mi', name); }
            if (!b) return { missing: what }; press(b);
          }
          await nap(600);
          const dlg = [...document.querySelectorAll('.fac-dlg')].some((d) => d.checkVisibility());
          return { coarse: matchMedia('(pointer: coarse)').matches, dlg, side: sideScroll('.fac-perm__cmd') };
        `);
        ok(r.coarse && !r.missing && r.side && !r.side.length && r.dlg === ['start', 'cleanup', 'trigger'].includes(what), `touch, ${w}: ${what} does not scroll sideways`, JSON.stringify(r));
        await H({ type: 'browserClose', key });
      }
    }

    // O-2: the start form's Factory opens the system's menu, as wide as the field, with a select's keys and events.
    key = 'fac-select';
    o = await H({ type: 'browserOpen', key, url: base + '/', width: 1920, height: 1000, dpr: 1 });
    const selJs = `
      const nap = (ms) => new Promise((r) => setTimeout(r, ms || 60));
      const field = (name, root) => [...(root || document).querySelectorAll('.fac-fld')].filter((f) => f.checkVisibility() && f.querySelector('.ds-label').textContent === name).map((f) => f.querySelector('button.ds-field--select'))[0];
      const press = (e, k) => { const ev = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }); e.dispatchEvent(ev); return ev.defaultPrevented; };
      const tap = (e) => { e.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); e.click(); };
      const list = () => [...document.querySelectorAll('.ds-menu--select, .ds-sheet--select')].find((m) => m.checkVisibility());
      const items = () => [...list().querySelectorAll('.ds-mi, .ds-sheet__row')];
      const words = (e) => e.textContent.trim();
      const still = (e) => Promise.race([Promise.all(e.getAnimations().map((a) => a.finished)), nap(5000)]); // it has finished opening: a busy machine is slower than any fixed wait
    `;
    r = await evalJs(key, settle + selJs + `
      const f = field('Factory'), out = { native: document.querySelectorAll('select').length };
      out.name = f.getAttribute('aria-labelledby').split(' ').map((i) => document.getElementById(i).textContent).join(' ');
      const seen = []; for (const ev of ['input', 'change']) f.addEventListener(ev, () => seen.push(ev + ' ' + f.value));
      tap(f); await nap(250);
      const m = list(); await still(m);
      out.open = { w: [Math.round(m.getBoundingClientRect().width), Math.round(f.getBoundingClientRect().width)], left: Math.round(m.getBoundingClientRect().left - f.getBoundingClientRect().left), under: Math.round(m.getBoundingClientRect().top - f.getBoundingClientRect().bottom),
        ticked: items().filter((e) => e.getAttribute('aria-checked') === 'true').map(words), off: items().filter((e) => e.getAttribute('aria-disabled') === 'true').map(words), n: items().length, exp: f.getAttribute('aria-expanded') };
      return Object.assign(out, { seen });
    `);
    ok(!r.thrown && r.native === 0 && r.open.w[0] === r.open.w[1] && r.open.left === 0 && r.open.under === 4, 'the Factory field opens a menu at its own width, 4 under it; no native select in the page (O-2)', JSON.stringify(r));
    ok(r.open && r.open.n === 6 && r.open.ticked.join() === 'Crundi redesign (Director)' && r.open.off.length === 1 && /draft: 2 to fix/.test(r.open.off[0]) && r.open.exp === 'true' && r.name === 'Factory Crundi redesign (Director)', 'the chosen one is ticked, the draft greyed, the field named by its label and value', JSON.stringify(r));
    await shot(key, 'r6-select-open-1920');
    r = await evalJs(key, selJs + `
      const f = field('Factory'), out = {}, seen = [];
      for (const ev of ['input', 'change']) f.addEventListener(ev, () => seen.push(ev + ' ' + f.value));
      const at = () => (document.activeElement && list() && list().contains(document.activeElement) ? words(document.activeElement) : '');
      press(document.activeElement, 'ArrowDown'); out.down = at();                       // opened by the mouse: from the chosen one on
      items().find((e) => e.getAttribute('aria-disabled') === 'true').click(); out.draft = [f.value, !!list()];
      press(document.activeElement, 'Escape'); await nap(); out.esc = [!!list(), document.activeElement === f, f.value, document.querySelectorAll('.ds-menu--select').length];
      press(f, 'ArrowDown'); await nap(); out.opened = at();
      press(document.activeElement, 'End'); out.end = at(); press(document.activeElement, 'ArrowDown'); out.wrap = at();
      press(document.activeElement, 't'); out.t = at(); await nap(800); press(document.activeElement, 'd'); out.d1 = at(); press(document.activeElement, 'd'); out.d2 = at(); press(document.activeElement, 'd'); out.d3 = at();
      await nap(800); for (const k of 'docs s') press(document.activeElement, k); out.word = at();
      document.activeElement.click(); await nap(); out.picked = [f.value, f.textContent, document.activeElement === f, !!list(), f.getAttribute('aria-expanded')];
      press(f, 'c'); await nap(); out.typed = at(); press(document.activeElement, 'Escape'); await nap();
      out.same = seen.length; tap(f); await nap(); items().find((e) => e.getAttribute('aria-checked') === 'true').click(); await nap(); out.same = seen.length - out.same;
      f.disabled = true; press(f, 'ArrowDown'); tap(f); await nap(); out.disabled = !!list(); f.disabled = false;
      out.code = (f.value = 'f_dep', [f.value, f.textContent, seen.length]);
      return Object.assign(out, { seen });
    `);
    ok(r.down === 'Dependency bumps' && r.draft && r.draft[0] === 'f_red' && r.draft[1] === true, 'opened by the mouse, Down goes on from the chosen one; a draft cannot be chosen', JSON.stringify(r));
    ok(r.esc && !r.esc[0] && r.esc[1] && r.esc[2] === 'f_red' && r.esc[3] === 0, 'Esc closes it, focus is back on the field, nothing chosen, and the list has left the page', JSON.stringify(r));
    ok(/^Crundi redesign/.test(r.opened) && /^Translations/.test(r.end) && /^Crundi redesign/.test(r.wrap) && /^Translations/.test(r.t) && /^Dependency/.test(r.d1) && /^Docs/.test(r.d2) && /^Dependency/.test(r.d3) && /^Docs/.test(r.word) && /^Crundi/.test(r.typed || ''), 'its keys: Down opens it at the chosen one, End, round to the first, letters (again for the next, or a word), and a letter on the closed field', JSON.stringify(r));
    ok(r.picked && r.picked[0] === 'f_docs' && /^Docs sweep/.test(r.picked[1]) && r.picked[2] && !r.picked[3] && r.picked[4] === 'false' && JSON.stringify(r.seen) === '["input f_docs","change f_docs"]' && r.same === 0, 'a choice: the value, input then change once, focus back on the field; the same one again says nothing', JSON.stringify(r));
    ok(r.disabled === false && r.code && r.code[0] === 'f_dep' && /Dependency/.test(r.code[1]) && r.code[2] === 2, 'disabled it does not open; set by the form\'s code it shows the new value and fires nothing', JSON.stringify(r));
    r = await evalJs(key, selJs + `
      tap([...document.querySelectorAll('.ds-btn')].find((b) => b.textContent.trim() === 'Add trigger')); await nap(400);
      const d = [...document.querySelectorAll('.fac-dlg')].find((x) => x.checkVisibility()), names = [...d.querySelectorAll('.fac-fld')].filter((f) => f.checkVisibility() && f.querySelector('.ds-field--select')).map((f) => f.querySelector('.ds-label').textContent);
      const f = field('If a run is already going', d); f.scrollIntoView({ block: 'center' }); await nap(200); tap(f); await nap(250);
      const m = list(), top = document.elementFromPoint(m.getBoundingClientRect().left + 20, m.getBoundingClientRect().top + 20);
      const out = { names, over: m.contains(top), n: items().length, native: document.querySelectorAll('select').length };
      press(document.activeElement, 'Escape'); await nap(); out.dlg = d.checkVisibility(); out.list = !!list();
      return out;
    `);
    ok(!r.thrown && r.names.length >= 5 && r.over && r.n === 3 && r.native === 0 && r.dlg && !r.list, 'the trigger dialog\'s selects are the same, over the dialog; Esc closes the list and leaves the dialog', JSON.stringify(r));
    await H({ type: 'browserClose', key });
    // F235: a list longer than the sheet (Project, with 40 of them): the handle and the title stay, the list alone
    // scrolls, opened with the chosen one in view; a finger in a scrolled list scrolls it, from its top it drags the sheet.
    for (const [w, h] of [[390, 844], [360, 640]]) {
      key = 'fac-select-long-' + w;
      o = await H({ type: 'browserOpen', key, url: base + '/', width: w, height: h, mobile: true, dpr: 1 });
      r = await evalJs(key, settle + selJs + `
        tap(document.querySelector('.fac-phone__go')); await nap(400);
        const d = [...document.querySelectorAll('.fac-dlg--start')].find((x) => x.checkVisibility()), f = field('Project', d) || field('Factory', d);
        f.setOptions(Array.from({ length: 40 }, (_, i) => ['p' + i, 'project-' + i]), 'p31');
        tap(f); await nap(300); const m = list(); await still(m);
        const box = (e) => e.getBoundingClientRect(), see = (e) => { const b = box(e), t = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return !!t && (t === e || e.contains(t)); };
        const L = m.querySelector('.ds-sheet__list'), on = items().find((e) => e.getAttribute('aria-checked') === 'true');
        const at = () => [Math.round(box(m.querySelector('.ds-sheet__grab')).top - box(m).top), Math.round(box(m.querySelector('.ds-sheet__title')).top - box(m).top)];
        const out = { h: Math.round(box(m).height), max: Math.round(innerHeight * 0.88), grab: see(m.querySelector('.ds-sheet__grab')), title: see(m.querySelector('.ds-sheet__title')), chosen: words(on), seen: see(on), at: at(), sheet: m.scrollTop, scrolls: L.scrollHeight > L.clientHeight };
        const drag = (dy) => { const y = box(L).top + 60, t = (yy) => [new Touch({ identifier: 1, target: L, clientX: 100, clientY: yy })]; const fire = (type, yy, end) => L.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: end ? [] : t(yy), changedTouches: t(yy) })); fire('touchstart', y); fire('touchmove', y + 20); fire('touchmove', y + dy); const moved = m.style.transform; fire('touchmove', y); fire('touchend', y, true); return moved; };
        out.dragScrolled = drag(50); L.scrollTop = 0; await nap(50); out.atTop = at(); out.dragTop = drag(50); await nap(300);
        press(document.activeElement, 'End'); await nap(100); out.end = [words(document.activeElement), see(document.activeElement)]; out.atEnd = at(); out.sheetEnd = m.scrollTop;
        return out;
      `);
      ok(!r.thrown && r.h <= r.max && r.scrolls && r.grab && r.title && r.chosen === 'project-31' && r.seen && r.sheet === 0, 'a long select list at ' + w + ': the sheet opens with its handle and title in sight and the chosen one in the list (F235)', JSON.stringify(r));
      ok(r.at && r.at.join() === r.atTop.join() && r.at.join() === r.atEnd.join() && r.sheetEnd === 0 && r.end[0] === 'project-39' && r.end[1], 'only the list scrolls, to its end too', JSON.stringify(r));
      ok(r.dragScrolled === '' && r.dragTop === 'translateY(50px)', 'pulled down in a scrolled list the sheet stays; from the list\'s top it moves', JSON.stringify(r));
      await shot(key, 'r8-select-long-' + w);
      await H({ type: 'browserClose', key });
    }
    key = 'fac-select-390';
    o = await H({ type: 'browserOpen', key, url: base + '/', width: 390, height: 844, mobile: true, dpr: 1 });
    r = await evalJs(key, settle + selJs + `
      tap(document.querySelector('.fac-phone__go')); await nap(400);
      const d = [...document.querySelectorAll('.fac-dlg--start')].find((x) => x.checkVisibility()), f = field('Factory', d);
      tap(f); await nap(400);
      const m = list(); await still(m);
      const b = m.getBoundingClientRect(), z = document.elementFromPoint(20, Math.max(2, b.top - 30));
      return { sheet: m.classList.contains('ds-sheet'), bottom: Math.round(innerHeight - b.bottom), w: Math.round(b.width), title: m.querySelector('.ds-sheet__title').textContent, rowH: Math.round(items()[0].getBoundingClientRect().height), form: d.checkVisibility(), scrim: z.classList.contains('ds-scrim--over') };
    `);
    ok(r.sheet && r.bottom === 0 && r.w === 390 && r.title === 'Factory' && r.rowH >= 44 && r.form && r.scrim, 'at 390 it is a sheet titled Factory over the start sheet, which stays under its scrim (O-2)', JSON.stringify(r));
    await shot(key, 'r6-select-open-390');
    r = await evalJs(key, selJs + `
      const d = [...document.querySelectorAll('.fac-dlg--start')].find((x) => x.checkVisibility()), f = field('Factory', d);
      items().find((e) => /^Docs sweep/.test(words(e))).click(); await nap(200);
      const out = { value: f.value, list: !!list(), form: d.checkVisibility(), scrims: document.querySelectorAll('.ds-scrim--over').length };
      tap(f); await nap(300); document.querySelector('.ds-scrim--over').click(); await nap(200);
      return Object.assign(out, { after: [!!list(), d.checkVisibility(), f.value, document.documentElement.style.overflowY] });
    `);
    ok(r.value === 'f_docs' && !r.list && r.form && r.scrims === 0 && r.after && !r.after[0] && r.after[1] && r.after[2] === 'f_docs' && r.after[3] === 'hidden', 'a choice, or a tap on the scrim, closes the list alone: the start sheet is still open, and the page behind it still held', JSON.stringify(r));
    await H({ type: 'browserClose', key });

    // Idle: nothing moves, nothing is drawn.
    key = 'fac-idle';
    o = await H({ type: 'browserOpen', key, url: base + '/?idle=1', width: 1920, height: 1000, dpr: 1 });
    r = await evalJs(key, settle + `
      let changes = 0; const mo = new MutationObserver((l) => { changes += l.length; }); mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
      await new Promise((r) => setTimeout(r, 1500)); mo.disconnect();
      return { anims: document.getAnimations().length, changes };
    `);
    ok(r.anims === 0 && r.changes === 0, 'with no run going: no animation, and nothing changes over 1.5 s', JSON.stringify(r));
    key = 'fac-live';
    o = await H({ type: 'browserOpen', key, url: base + '/', width: 1920, height: 1000, dpr: 1 });
    r = await evalJs(key, settle + `
      // Read again each time (a redraw replaces the row), and with room for a busy machine: the tick is once a second.
      const now = () => (document.querySelector('.fac-rlist [data-ds-since]') || {}).textContent;
      const a = now(); let b = a;
      for (const t0 = Date.now(); b === a && Date.now() - t0 < 8000;) { await new Promise((r) => setTimeout(r, 100)); b = now(); }
      return { a, b };
    `);
    ok(r.a && r.b && r.a !== r.b, 'a running run\'s time moves on the shared tick', JSON.stringify(r));

    // F209: a run's dot pulses only while somebody works. One that only waits, or an older server's, has a still dot.
    for (const [q, want, what] of [['wait', 0, 'a run that only waits: getAnimations() is empty'], ['old', 0, 'an older server, which does not say who works: a still dot'], ['work', 2, 'somebody works: the saved factory\'s dot and the run\'s pulse']]) {
      for (const [w, h] of [[1920, 1000], [390, 844]]) {
        key = 'fac-dot-' + q + '-' + w;
        o = await H({ type: 'browserOpen', key, url: base + '/?run=' + q, width: w, height: h, mobile: w === 390, dpr: 1 });
        r = await evalJs(key, settle + `
          const first = document.querySelector('.fac-flist > .fac-fitem .ds-lrow__rt');
          return { anims: document.getAnimations().length, dots: document.querySelectorAll('.ds-dot--ok:not(.fac-trow__dot)').length, rt: first && first.textContent, time: document.querySelectorAll('[data-ds-since]').length };
        `);
        ok(r.anims === want && r.dots === 2 && r.time >= 1, what + ', at ' + w + ' (F209)', JSON.stringify(r));
        if (q === 'old') ok(r.rt === 'Running', 'with no short id the row says "Running", no comma left over, at ' + w + ' (F203)', JSON.stringify(r));
        if (q === 'wait') await shot(key, 'r6-factories-wait-still-' + w);
        await H({ type: 'browserClose', key });
      }
    }

    // A saved factory's row says its run's own word (decision 28), at both widths.
    for (const [q, word] of [['work', 'Running'], ['crashed', 'Crashed'], ['paused', 'Paused'], ['usage', 'Paused'], ['ask', 'Waiting on you']]) {
      for (const [w, h] of [[1920, 1000], [390, 844]]) {
        key = 'fac-word-' + q + '-' + w;
        o = await H({ type: 'browserOpen', key, url: base + '/?run=' + q, width: w, height: h, mobile: w === 390, dpr: 1 });
        r = await evalJs(key, settle + `
          const rt = document.querySelector('.fac-flist > .fac-fitem .ds-lrow__rt'), row = rt.closest('.ds-lrow'), name = row.querySelector('.ds-lrow__t') || row;
          return { rt: rt.textContent, over: document.documentElement.scrollWidth > innerWidth + 1, fits: rt.getBoundingClientRect().right <= row.getBoundingClientRect().right + 1, name: name.offsetWidth, foot: (document.querySelector('.fac-tab') || document.body).innerText.replace(/\\s+/g, ' ').match(/factor(?:y|ies), (\\d+) running/) };
        `);
        if (w === 1920) ok(r.foot && r.foot[1] === (word === 'Running' ? '1' : '0'), 'and the panel\'s foot counts it as running only then', JSON.stringify(r.foot));
        ok(new RegExp('^' + word + ', r[0-9a-z]+$').test(r.rt) && !r.over && r.fits && r.name > 60, 'the row says "' + word + ', r…" at ' + w, JSON.stringify(r));
        if (q === 'crashed') await shot(key, 'r7-factories-crashed-' + w);
        await H({ type: 'browserClose', key });
      }
    }

    // F94: the requests fail. Every list says why, with Retry; none says it is empty, nor counts 0.
    for (const [w, h] of [[1920, 1000], [390, 844]]) {
      key = 'fac-fail-' + w;
      o = await H({ type: 'browserOpen', key, url: base + '/?fail=all', width: w, height: h, mobile: w === 390, dpr: 1 });
      r = await evalJs(key, settle + `
        if (${w === 390}) [...document.querySelectorAll('.fac-pgrp .ds-sect__tg[aria-expanded="false"]')].forEach((b) => b.click());
        await new Promise((r) => setTimeout(r, 200));
        const shown = [...document.querySelectorAll('.fac-msg--bad')].filter((m) => m.offsetParent);
        const before = { msgs: shown.map((m) => m.textContent), text: document.querySelector('.fac-tab').innerText, fields: document.querySelectorAll('.fac-start button.ds-field--select').length, pick: [...document.querySelectorAll('.fac-start button.ds-field--select')].map((b) => (b.querySelector('.ds-field__v') || b).textContent.trim()) };
        return before;
      `);
      await shot(key, 'r6-factories-failed-' + w);
      const want = w === 390 ? ['factories', 'runs', 'triggers'] : ['factories', 'factories', 'runs', 'triggers'];
      ok(!r.thrown && JSON.stringify(r.msgs.sort()) === JSON.stringify(want.map((x) => 'Could not load the ' + x + ': The server is busyRetry')), 'the requests fail: ' + (w === 390 ? 'Saved factories, Earlier runs and Triggers' : 'the start form, Saved factories, Recent runs and Triggers') + ' each say why, with Retry, at ' + w + ' (F94)', JSON.stringify(r));
      ok(!/No runs yet|No earlier runs|No factories|Start a factory at a time|\b0\b/.test(r.text || '') && (w === 390 || r.fields > 0) && !(r.pick || ['No factories yet']).includes('No factories yet'), 'and none says it is empty, at ' + w, JSON.stringify([r.fields, r.pick, r.text]));
      r = await evalJs(key, `
        window.__MEND = true;
        [...document.querySelectorAll('.fac-msg__act')].filter((b) => b.offsetParent && b.textContent === 'Retry').pop().click();
        await new Promise((r) => setTimeout(r, 400));
        return { left: document.querySelectorAll('.fac-msg--bad').length, rows: document.querySelectorAll('.fac-flist > .fac-fitem').length };
      `);
      ok(r.left === 0 && r.rows > 0, 'Retry reads them again, at ' + w, JSON.stringify(r));
      await H({ type: 'browserClose', key });
    }
  } finally {
    try { await headless.shutdown(); } catch { /* gone */ }
    server.close();
  }
}

try { rmSync(tmp, { recursive: true, force: true }); } catch { /* Windows may hold it */ }
console.log(failed ? `\n${failed} FAILED, ${passed} passed` : `\nAll ${passed} Factories tab checks passed.` + (noBrowser ? ' The browser checks were SKIPPED (no headless browser).' : ''));
process.exit(failed ? 1 : 0);
