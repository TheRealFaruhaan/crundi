#!/usr/bin/env node
/**
 * test-factory-flow-idle.mjs — nothing is drawn while idle, in the flow
 * bundle (app/vendor/factory-flow.js; docs/build/redesign-7a.md 5 and 7.1).
 *
 * In a headless browser (skipped, loudly, when the machine has none), the
 * live run view is mounted on three real runs (scripts/fixtures/flow-canvas/
 * runs.json: running with branches out, paused, finished and waiting for the
 * person's decision), with no events coming in. After it has drawn:
 *   - no commit of the view happens over 5 s (a running run's timers change
 *     only their own figures, on the one shared tick);
 *   - nothing on the page changes but those figures (and, paused or finished,
 *     nothing at all: the shared tick is not even running);
 *   - document.getAnimations() is empty (no flowing dash, no endless pulse);
 *   - no request is made (no poll; the 60 s safety net is far off).
 * The editor, mounted on a factory shaped like the mockup's, changes nothing
 * over 3 s either, and has no animation; nor does the run's Detail, alone
 * (mountDetail) or as the run view's Detail.
 *
 * FLOW_SERVE=<port> serves the pages on 127.0.0.1 for a look (and the
 * pictures) instead of checking: /?view=run&fx=running|paused|finished,
 * /?view=editor[&closed=<id,id>], /?view=detail&fx=…, /?view=run&fx=…&slot=1
 * (the host's chat column handed over with chatSlot); stop it by its PID.
 *
 * Run: node scripts/test-factory-flow-idle.mjs
 */
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, extname, normalize } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const read = (...p) => readFileSync(join(root, ...p), 'utf8').replace(/\r\n/g, '\n');
let failed = 0, passed = 0;
const ok = (c, l, why = '') => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c || !why ? '' : '\n      ' + why)); if (c) passed++; else failed++; };

// A home of its own (the browser module keeps its profile there), the real one remembered to find Chrome.
const realHome = process.env.HOME, realUserProfile = process.env.USERPROFILE;
const tmp = mkdtempSync(join(tmpdir(), 'flow-idle-'));
process.env.HOME = tmp; process.env.USERPROFILE = tmp;
process.env.DATA_DIR = join(tmp, 'data');

const { layoutFactory } = await import('../src/factory-model.js');
const { redesign, big } = await import('./fixtures/flow-canvas/redesign.mjs');
const runs = JSON.parse(read('scripts', 'fixtures', 'flow-canvas', 'runs.json'));
const factory = layoutFactory(redesign());
// The server's tree of the definition, as GET /api/factories/get sends it (the phone's read view draws it as it comes).
const { definitionTree } = await import('../src/factory-view.js');
const { normalizeFactory } = await import('../src/factory-model.js');
const tree = definitionTree(normalizeFactory(factory));
// ?fac=big: the bigger factory, shaped like this redesign's own (the lane checks, F23/F38).
const bigFactory = layoutFactory(big());
// ?fac=crundi: this run's own factory (factories/crundi-redesign.json); ?fac=three: three levels; ?fac=onward: Finish onward (the pictures, F220, F260).
const { layoutExamples } = await import('./fixtures/flow-canvas/redesign.mjs');
const example = (name) => { const e = layoutExamples().find(([n]) => n === name); return e ? layoutFactory(normalizeFactory(e[1])) : null; };
const facs = { mockup: { factory, tree }, big: { factory: bigFactory, tree: definitionTree(normalizeFactory(bigFactory)) } };
for (const [k, name] of [['crundi', 'crundi-redesign'], ['three', 'three levels'], ['onward', 'Finish onward']]) { const f = example(name); if (f) facs[k] = { factory: f, tree: definitionTree(normalizeFactory(f)) }; }

const { getWebappHtml } = await import('../src/webapp-html.js');
const DSM = await import('../src/design-system.js');
const main = getWebappHtml('', '1.0.0').replace(/\r\n/g, '\n');
const rootCss = /:root\s*\{[^}]*\}/.exec(main)[0];
// The page's flat icon set, as Crundi serves it (/vendor/crundi-icons.js): the bundle draws its icons from it.
const { iconPathsFromPage } = await import('../src/icons.js');
const iconsJs = DSM.iconsScript(iconPathsFromPage(main));

const CAPS = ['factory-branches', 'factory-secrets', 'factory-pause-options', 'factory-run-limits', 'factory-finish-onward', 'factory-autocompact', 'factory-run-view', 'factory-dry-run'];
function page() {
  const data = JSON.stringify({ facs, runs: Object.fromEntries(Object.entries(runs).filter(([k]) => k !== 'note')), caps: CAPS }).replace(/</g, '\\u003c');
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>${rootCss}\n${DSM.DS_CSS}\n${DSM.SHELL_CSS}\n${DSM.CHAT_CSS}\n${DSM.FACTORY_CSS}\nhtml, body { margin: 0; height: 100%; background: var(--bg0); } #host { position: fixed; inset: 0; }</style>
<link rel="stylesheet" href="/vendor/factory-flow.css"></head><body class="ds"><div id="host"></div>
<script src="/vendor/crundi-icons.js"></script>
<script src="/vendor/crundi-ds.js"></script>
<script>window.__FX = ${data};</script>
<script src="/vendor/factory-flow.js"></script>
<script>
(function () {
  var q = new URLSearchParams(location.search), FX = window.__FX;
  FX.factory = FX.facs[q.get('fac') || 'mockup'].factory; FX.tree = FX.facs[q.get('fac') || 'mockup'].tree;
  window.__requests = []; window.__gets = 0;
  if (q.get('safety')) window.__FF_SAFETY_MS = +q.get('safety');
  var reply = function (v) { return Promise.resolve({ ok: true, json: function () { return Promise.resolve(v); } }); };
  var run = FX.runs[q.get('fx') || 'running'];
  // Shapes of the run for the checks and the pictures: ?fig=<ms> its clock, ?status=stopped|merged|discarded (with that
  // outcome), ?own=1 the Director's own permission waiting on the person, ?cr=<title> a change request's title.
  run = JSON.parse(JSON.stringify(run));
  if (q.get('fig')) { var ms = +q.get('fig'); run.run.view.figures.elapsedMs = ms; run.run.view.figures.since = run.run.status === 'running' ? Date.now() - ms : 0; run.run.createdAt = new Date(Date.now() - ms).toISOString(); }
  // ?status=crashed: crashed while paused (F207: Recover, never Resume); ?wait=1 a Wait on the first step; ?refuse=1 every action refused.
  if (q.get('status') === 'crashed') { run.run.status = 'crashed'; run.run.crash = { reason: 'the server restarted' }; run.run.paused = { by: 'person', at: run.run.createdAt }; run.run.view.figures.since = 0; }
  else if (q.get('status')) { var st = q.get('status'); run.run.status = st === 'stopped' ? 'stopped' : 'finished'; if (st !== 'stopped') run.run.outcome = { how: st, commit: 'abc1234def' }; run.run.view.figures.since = 0; }
  if (q.get('cap')) run.run.capHit = { which: 'maxHandoffs', limit: 200 };
  if (q.get('wait') && run.run.tokens[0]) run.run.tokens[0].wait = { kind: 'manual', what: 'The staging deploy to finish', since: run.run.createdAt };
  if (q.get('own')) run.run.view.waiting = [{ kind: 'permission', id: 'own:q1', own: true, title: 'Allow pnpm build', mono: 'pnpm build', sub: 'Director', head: 'Director wants to run a command', passedBy: '', why: '', cwd: '', canRule: false }];
  if (q.get('cr')) { run.run.cr = { title: q.get('cr') }; run.run.short = 'r7'; }
  // ?long=1: long names everywhere (the side-scroll checks, O-5).
  if (q.get('long')) { var jl = JSON.stringify(run); [['Mobile lead', 'Mobile platform lead for every phone app'], ['Web agent', 'Web agent for the whole design system rebuild'], ['Sync agent', 'Synchronisation agent for offline drafts']].forEach(function (p) { jl = jl.split(p[0]).join(p[1]); }); run = JSON.parse(jl);
    // And the long real content O-5 met (F216): paths with no space to break at, a long branch, long loop labels, a
    // long summary and message, review findings with long paths, a long change request.
    var LP = 'android/app/src/main/java/mv/obitech/crundi/ui/planning/FactoryRunCanvasDrawingWithEveryLaneAndDetour.kt:1384';
    var R = run.run;
    R.branch = 'factory/crundi-redesign-director-uat-round-3-every-client-matches-' + R.id + '-pc-builder-1-pc-w316';
    R.parentBranch = 'redesign/phase-7a-factory-screens-and-the-compact-chat-page-' + R.id;
    R.cr = { title: 'Make the factory canvas, the compact chat page and the phone app show every lane, detour and closed department the same way' };
    R.loops = (R.loops || []).map(function (l) { return Object.assign({}, l, { from: 'Approved by the reviewer after the second look at everything?', to: 'Web agent for the whole design system rebuild' }); });
    R.findings = [
      { id: 'F216', status: 'open', blocking: true, by: 'UAT', text: 'With Review findings open a long path makes the page wide: ' + LP, where: LP },
      { id: 'F233', status: 'claimed', blocking: false, by: 'Web reviewer', text: 'The Working mark sits on the name', where: 'tools/factory-flow/src/convert.js:placeSideWords/routeAroundEveryClosedDepartment' },
      { id: 'F20', status: 'closed', blocking: false, reopened: 2, by: 'Director', text: 'One sentence has no full stop.', where: 'tools/factory-flow/src/Editor.jsx:161,Inspector.jsx:332,Panel.jsx:185' },
    ];
    run.events.forEach(function (e) { if (e.type === 'handoff' && e.payload) { e.payload.summary = 'Finished the lanes and the detours in ' + LP + ' and checked them at 360, 390, 1280 and 1920 with every department closed and then opened again'; (e.payload.send || []).forEach(function (b) { b.message = 'Build ' + LP + ' and its tests'; }); } });
    if (R.view && Array.isArray(R.view.out)) R.view.out.forEach(function (o) { o.words = 'Editing ' + LP; });
  }
  function apiFetch(url, opts) {
    window.__requests.push(url);
    var u = new URL(url, location.origin);
    if (u.pathname === '/api/handshake') return reply({ server: { capabilities: FX.caps } });
    if (u.pathname === '/api/skills') return reply({ skills: [] });
    if (u.pathname === '/api/secrets') return reply({ ok: true, secrets: [] });
    if (u.pathname === '/api/factories/get' && q.get('store')) return reply({ ok: true, factory: window.__srv.f });
    if (u.pathname === '/api/factories/get') return reply({ ok: true, factory: FX.factory, tree: FX.tree, autocompactSizes: [200000, 300000, 400000, 600000, 800000, 1000000], modelWindows: { opus: 1000000, sonnet: 1000000, haiku: 200000, fable: 1000000 } });
    if (u.pathname === '/api/factory-runs' && opts && opts.method === 'POST' && q.get('refuse')) return reply({ ok: false, error: 'This run is not paused, so it cannot be resumed' });
    if (u.pathname === '/api/factory-runs') return reply({ ok: true, runs: [{ id: 'r7', factoryId: FX.factory.id }] });
    // ?store=1: a server that keeps the factory and its version, as src/factory-store.js does (window.__srv: what it has, the versions the saves came on, how it answers).
    if (u.pathname === '/api/factories' && q.get('store')) {
      var srv = window.__srv, b = JSON.parse(opts.body);
      if (b.action !== 'save') return reply({ ok: true });
      srv.bases.push(b.baseVersion);
      var a = srv.mode === 'refuse' ? { ok: false, error: 'The disk is full' } : b.baseVersion !== srv.f.version ? { ok: false, conflict: true } : (srv.f = Object.assign({}, b.definition, { version: srv.f.version + 1 }), { ok: true, factory: srv.f });
      return new Promise(function (r) { setTimeout(function () { r({ ok: true, status: 200, json: function () { return Promise.resolve(JSON.parse(JSON.stringify(a))); } }); }, 120); });
    }
    if (u.pathname === '/api/factories') return reply({ ok: true, factory: { version: FX.factory.version + 1 } });
    if (u.pathname === '/api/factory-runs/get') {
      // ?safety=<ms>: the 60 s safety refetch made short, each answer with its clocks moved on (as a live server's are).
      if (!q.get('safety')) return reply({ ok: true, run: run.run });
      var n = ++window.__gets, rr = JSON.parse(JSON.stringify(run.run));
      rr.timeLeftMs = 3600000 - n * 1000; rr.elapsedMs = n * 1000; rr.usedMinutes = n;
      if (rr.view && rr.view.figures) rr.view.figures.elapsedMs = (rr.view.figures.elapsedMs || 0) + n * 1000;
      return reply({ ok: true, run: rr });
    }
    // The run's changes (F199): a long path, a long line, added and removed lines, ?diff=none|error|big for the other states.
    if (u.pathname === '/api/factory-runs/diff') {
      var dk = q.get('diff') || '';
      if (dk === 'error') return reply({ ok: false, error: 'The run\u2019s worktree is gone' });
      if (dk === 'none') return reply({ ok: true, diff: '' });
      var dl = ['diff --git a/android/app/src/main/java/mv/obitech/crundi/ui/planning/FactoryRunCanvasDrawing.kt b/android/app/src/main/java/mv/obitech/crundi/ui/planning/FactoryRunCanvasDrawing.kt', 'index 3f2a1c0..9b8e7d6 100644', '--- a/android/app/src/main/java/mv/obitech/crundi/ui/planning/FactoryRunCanvasDrawing.kt', '+++ b/android/app/src/main/java/mv/obitech/crundi/ui/planning/FactoryRunCanvasDrawing.kt', '@@ -10,6 +10,7 @@ fun drawLanes()', ' val lanes = laneRuns(edges)', '-val old = lanes.map { it.x }', '+val drawn = lanes.map { it.x + offsetFor(it, frames, closedDepartments, theDirectorsOwnNodeAndEveryOtherObstacleOnTheWay) }', ' return drawn'];
      if (dk === 'big') for (var bi = 0; bi < 2500; bi++) dl.push('+line ' + bi);
      return reply({ ok: true, diff: dl.join('\\n') + '\\n', truncated: dk === 'big' });
    }
    // ?evfail=1: the events cannot be read until Retry is pressed once.
    if (u.pathname === '/api/factory-runs/events' && q.get('evfail') && !window.__retried) return reply({ ok: false, error: 'The run\u2019s journal could not be read' });
    if (u.pathname === '/api/factory-runs/events') { var from = +u.searchParams.get('from') || 0; return reply({ ok: true, from: from, total: run.events.length, events: run.events.slice(from) }); }
    return reply({ ok: false, error: 'not here' });
  }
  var host = document.getElementById('host');
  if (q.get('closed')) localStorage.setItem('crundi.factoryFlow.closed:' + (q.get('view') === 'run' ? run.run.factoryId : FX.factory.id), JSON.stringify(q.get('closed').split(',')));
  else { localStorage.removeItem('crundi.factoryFlow.closed:' + FX.factory.id); localStorage.removeItem('crundi.factoryFlow.closed:' + run.run.factoryId); }
  window.__srv = { f: JSON.parse(JSON.stringify(FX.factory)), bases: [], mode: '' }; window.__left = []; window.__started = 0;
  if (q.get('view') === 'editor') window.__handle = CrundiFactoryFlow.mountEditor(host, { apiFetch: apiFetch, factoryId: FX.factory.id, workers: [], onStart: function () { window.__started++; }, onRuns: function () { window.__left.push('runs'); }, onClose: function () { window.__left.push('back'); } });
  else if (q.get('view') === 'detail' && CrundiFactoryFlow.mountDetail) window.__handle = CrundiFactoryFlow.mountDetail(host, { apiFetch: apiFetch, runId: run.run.id, subscribe: function () { return function () {}; } });
  else if (q.get('slot')) {
    // A host shaped like the run screen (crundi-factory-bench.js): its canvas, its reopen button, its chat column, handed over with chatSlot.
    host.innerHTML = '<div class="fac-run__work" style="display:flex;height:100%"><div class="fac-run__canvas" style="flex:1;position:relative;min-width:0"><div class="fac-run__flow" style="position:absolute;inset:0"></div><button class="fac-run__reopen" hidden>Chat</button></div><aside class="fac-dchat" style="display:flex;flex-direction:column;background:var(--bg1)"><div class="ds-ph"><span class="ds-ph__title">Director</span></div><div style="flex:1;padding:16px;color:var(--t2);font-size:13px">The Director\u2019s chat (the host\u2019s)</div></aside></div>';
    window.__handle = CrundiFactoryFlow.mountViewer(host.querySelector('.fac-run__flow'), { apiFetch: apiFetch, runId: run.run.id, subscribe: function () { return function () {}; }, openChat: function () {} });
    window.__handle.chatSlot(host.querySelector('.fac-dchat'));
  }
  else window.__handle = CrundiFactoryFlow.mountViewer(host, { apiFetch: apiFetch, runId: run.run.id, subscribe: function () { return function () {}; }, openChat: function () {}, chrome: q.get('chrome') !== '0', mode: q.get('mode') || undefined });
})();
</script></body></html>`;
}

const TYPES = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.svg': 'image/svg+xml' };
const server = createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(page()); }
  if (u.pathname === '/vendor/crundi-icons.js') { res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' }); return res.end(iconsJs); }
  if (u.pathname.startsWith('/vendor/')) {
    const f = normalize(join(root, 'app', u.pathname));
    if (f.startsWith(join(root, 'app', 'vendor')) && existsSync(f)) { res.writeHead(200, { 'Content-Type': TYPES[extname(f)] || 'application/octet-stream' }); return res.end(readFileSync(f)); }
  }
  res.writeHead(404); res.end('');
});
const servePort = Number(process.env.FLOW_SERVE) || 0;
await new Promise((r) => server.listen(servePort, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
if (servePort) { console.log('serving ' + base + '/?view=run&fx=running | /?view=editor; stop it with its PID'); await new Promise(() => {}); }

const headless = await import('../src/browser-headless.js');
if (!process.env.CRUNDI_CHROME) {
  process.env.HOME = realHome || tmp; if (realUserProfile) process.env.USERPROFILE = realUserProfile;
  try { const found = headless.findChrome(); if (found) process.env.CRUNDI_CHROME = found; } finally { process.env.HOME = tmp; process.env.USERPROFILE = tmp; }
}
if (!headless.isSupported()) {
  console.log('SKIP  the idle checks: no headless browser on this machine (set CRUNDI_CHROME). NOT verified here.');
  server.close(); rmSync(tmp, { recursive: true, force: true });
  process.exit(0);
}
const H = (msg) => headless.handle(msg);
const evalJs = async (key, code) => {
  const r = await H({ type: 'browserEval', key, code: '(async () => { try { return JSON.stringify(await (async () => {' + code + '})()); } catch (e) { return JSON.stringify({ thrown: String(e && e.stack || e) }); } })()' }).catch((e) => ({ ok: false, error: e.message }));
  if (!r.ok) return { thrown: r.error };
  try { return JSON.parse(r.result); } catch { return { thrown: 'unreadable: ' + r.result }; }
};
// Watch the page for `ms`: commits of the view, changes outside the timers, changes inside them, animations, requests.
const watch = (ms) => `
  await new Promise((r) => setTimeout(r, 1500));
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const c0 = window.__handle.commits ? window.__handle.commits() : 0, q0 = window.__requests.length;
  let outside = [], timers = 0;
  const mo = new MutationObserver((list) => { for (const m of list) { const t = m.target.nodeType === 1 ? m.target : m.target.parentElement; if (t && t.closest && t.closest('.ff-timer, .ff-rt')) timers++; else outside.push((t && t.className && String(t.className.baseVal != null ? t.className.baseVal : t.className)) || m.type); } });
  mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  await new Promise((r) => setTimeout(r, ${ms}));
  mo.disconnect();
  const anims = document.getAnimations().map((a) => (a.animationName || a.constructor.name) + ' on ' + (a.effect && a.effect.target && a.effect.target.className && (a.effect.target.className.baseVal || a.effect.target.className)));
  return { commits: (window.__handle.commits ? window.__handle.commits() : 0) - c0, outside: outside.slice(0, 6), outsideN: outside.length, timers, anims, requests: window.__requests.slice(q0), nodes: document.querySelectorAll('.react-flow__node').length, timerEls: document.querySelectorAll('.ff-timer, .ff-rt').length };
`;

try {
  for (const fx of ['running', 'paused', 'finished']) {
    const key = 'flow-idle-' + fx;
    const opened = await H({ type: 'browserOpen', key, url: base + '/?view=run&fx=' + fx, width: 1280, height: 800, mobile: false, dpr: 1 });
    ok(opened.ok, `${fx}: the run view opens`, opened.error);
    if (!opened.ok) continue;
    const r = await evalJs(key, watch(5000));
    if (r.thrown) { ok(false, `${fx}: the page could be read`, r.thrown); continue; }
    ok(r.nodes > 5, `${fx}: the run is drawn (${r.nodes} nodes)`);
    ok(r.commits === 0, `${fx}: no commit of the view over 5 s with no events`, r.commits + ' commits');
    ok(r.outsideN === 0, `${fx}: nothing on the page changes but the timers' figures`, JSON.stringify(r.outside));
    if (fx === 'running') ok(r.timerEls > 0 && r.timers > 0, 'running: its live timers count on the shared tick', `${r.timerEls} timers, ${r.timers} changes`);
    else ok(r.timers === 0, `${fx}: still times, nothing ticks`, r.timers + ' timer changes');
    ok(r.anims.length === 0, `${fx}: no animation (getAnimations() is empty)`, JSON.stringify(r.anims));
    ok(r.requests.length === 0, `${fx}: no request in 5 s (no poll)`, JSON.stringify(r.requests));
    await H({ type: 'browserClose', key });
  }
  {
    const key = 'flow-idle-editor';
    const opened = await H({ type: 'browserOpen', key, url: base + '/?view=editor&closed=designlead', width: 1440, height: 900, mobile: false, dpr: 1 });
    ok(opened.ok, 'editor: opens', opened.error);
    if (opened.ok) {
      const r = await evalJs(key, watch(3000));
      if (r.thrown) ok(false, 'editor: the page could be read', r.thrown);
      else {
        ok(r.nodes > 10, `editor: the factory is drawn (${r.nodes} nodes, a closed department among them)`);
        ok(r.outsideN === 0 && r.timers === 0, 'editor: nothing changes over 3 s', JSON.stringify(r.outside));
        ok(r.anims.length === 0, 'editor: no animation', JSON.stringify(r.anims));
      }
      // Every panel draws: the "…" menu's Settings and Dry run, the issues, a manager, a person (a broken panel shows the editor's could-not-draw notice).
      const p = await evalJs(key, `
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const broken = () => /could not draw/.test(document.body.textContent);
        const btn = (re, root = document) => [...root.querySelectorAll('button, [role=menuitem]')].find((x) => re.test(x.textContent.trim()));
        const out = {};
        for (const [name, re] of [['settings', /^Settings/], ['dry run', /^Dry run/]]) {
          document.querySelector('[aria-label^="More: Tidy"]').click(); await sleep(200);
          const it = btn(re); if (it) it.click(); await sleep(400);
          out[name] = !it ? 'no menu item' : broken() ? 'broken' : document.querySelector('.ff-right .ds-ph') ? 'ok' : 'no panel';
        }
        document.querySelector('.ds-issues').click(); await sleep(400);
        out.issues = broken() ? 'broken' : document.querySelector('.ff-right .ds-ph') ? 'ok' : 'no panel';
        for (const who of ['Web lead', 'Shell dev']) {
          const row = [...document.querySelectorAll('.ff-left *')].find((x) => x.children.length === 0 && x.textContent.trim() === who);
          if (row) row.click(); await sleep(400);
          out[who] = !row ? 'no row' : broken() ? 'broken' : document.querySelector('.ff-right .ds-ph') ? 'ok' : 'no panel';
        }
        return out;
      `);
      ok(!p.thrown && Object.values(p).every((v) => v === 'ok'), 'editor: Settings, Dry run, Issues, a manager and a person each draw their panel', JSON.stringify(p));
      await H({ type: 'browserClose', key });
    }
  }
  // Lanes and their words, as drawn (F23, F38): on the mockup's factory and a bigger one (Finish onward, a department
  // inside a department, an Ask me with three replies back to the Director), saved, after Tidy, after Close all and
  // Open all, and in the run view. Every connection back up the flow runs, with its turns, at least 8 px inside the
  // innermost frame that holds both its ends and crosses no other frame; no words lie on a step or on other words, or
  // across a frame's border; a saved layout does not move by itself, and Tidy puts every step where the server's
  // layoutFactory does (the server's node sizes, not the measured ones).
  const geometry = `
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const tr = (el) => { const m = /translate\\(([-\\d.]+)px,\\s*([-\\d.]+)px\\)/.exec(el.style.transform || ''); return m ? { x: +m[1], y: +m[2] } : null; };
    const nodes = [...document.querySelectorAll('.react-flow__node')].map((el) => { const p = tr(el); return p && { id: el.getAttribute('data-id'), frame: /^frame:/.test(el.getAttribute('data-id') || ''), x: p.x, y: p.y, w: parseFloat(el.style.width) || el.offsetWidth, h: parseFloat(el.style.height) || el.offsetHeight }; }).filter(Boolean);
    const frames = nodes.filter((n) => n.frame), steps = nodes.filter((n) => !n.frame);
    const inside = (f, p, m = 0) => p.x >= f.x + m && p.x <= f.x + f.w - m && p.y >= f.y + m && p.y <= f.y + f.h - m;
    const bad = [];
    for (const path of document.querySelectorAll('.react-flow__edge-path')) {
      const nums = (path.getAttribute('d') || '').match(/-?[\\d.]+/g) || [];
      const pts = []; for (let i = 0; i + 1 < nums.length; i += 2) pts.push({ x: +nums[i], y: +nums[i + 1] });
      if (pts.length < 2) continue;
      const a = pts[0], b = pts[pts.length - 1];
      const g = path.closest('[data-id]'); const id = (g && g.getAttribute('data-id')) || path.id;
      // Every line (F220, F23): through no step and no closed box but its own two ends (the ones it starts and ends on).
      {
        const near = (n, p) => p.x >= n.x - 14 && p.x <= n.x + n.w + 14 && p.y >= n.y - 14 && p.y <= n.y + n.h + 14;
        const others = steps.filter((n) => !near(n, a) && !near(n, b));
        for (let i = 1; i < pts.length; i++) {
          const p = pts[i - 1], q = pts[i];
          const hit = others.find((n) => Math.max(p.x, q.x) > n.x + 1 && Math.min(p.x, q.x) < n.x + n.w - 1 && Math.max(p.y, q.y) > n.y + 1 && Math.min(p.y, q.y) < n.y + n.h - 1);
          if (hit) { bad.push(id + ' runs through ' + hit.id); break; }
        }
      }
      if (!(b.y < a.y - 20)) continue;
      const home = frames.filter((f) => inside(f, a) && inside(f, b)).sort((p, q) => p.w * p.h - q.w * q.h)[0];
      if (!home) { bad.push(id + ' in no frame'); continue; }
      const out = pts.slice(1, -1).find((p) => !inside(home, p, 7.99));   // a frame's own size, not offsetHeight's whole px: its border is 8 past its lines by rule
      if (out) bad.push(id + ' at ' + out.x.toFixed(2) + ',' + out.y.toFixed(2) + ' is under 8 inside ' + home.id + ' (' + [home.x, home.y, home.x + home.w, home.y + home.h].map((n) => n.toFixed(2)).join(',') + ')');
      for (const f of frames) {
        if (f === home || (inside(f, a) && inside(f, b))) continue;
        for (let i = 1; i < pts.length; i++) {
          const p = pts[i - 1], q = pts[i];
          const x0 = Math.min(p.x, q.x), x1 = Math.max(p.x, q.x), y0 = Math.min(p.y, q.y), y1 = Math.max(p.y, q.y);
          if (x1 > f.x && x0 < f.x + f.w && y1 > f.y && y0 < f.y + f.h && !(inside(f, a) || inside(f, b))) { bad.push(id + ' crosses ' + f.id); break; }
        }
      }
    }
    const words = [...document.querySelectorAll('.ff-elabel')].map((el) => { const m = /translate\\(([-\\d.]+)px,\\s*([-\\d.]+)px\\)\\s*$/.exec(el.style.transform || ''); return m && { t: el.textContent, x0: +m[1] - el.offsetWidth / 2, x1: +m[1] + el.offsetWidth / 2, y0: +m[2] - el.offsetHeight / 2, y1: +m[2] + el.offsetHeight / 2 }; }).filter(Boolean);
    const meet = (p, q) => p.x0 < q.x1 && p.x1 > q.x0 && p.y0 < q.y1 && p.y1 > q.y0;
    const box = (n) => ({ x0: n.x, x1: n.x + n.w, y0: n.y, y1: n.y + n.h });
    for (const w of words) {
      for (const st of steps) if (meet(w, box(st))) bad.push('"' + w.t + '" on ' + st.id);
      for (const f of frames) {
        const fb = box(f), crossesBorder = meet(w, fb) && !(w.x0 >= fb.x0 + 4 && w.x1 <= fb.x1 - 4 && w.y0 >= fb.y0 + 4 && w.y1 <= fb.y1 - 4);
        if (crossesBorder) bad.push('"' + w.t + '" across the border of ' + f.id);
      }
    }
    for (let i = 0; i < words.length; i++) for (let j = i + 1; j < words.length; j++) if (meet(words[i], words[j])) bad.push('"' + words[i].t + '" on "' + words[j].t + '"');
    return { bad, steps: steps.length, frames: frames.length, at: Object.fromEntries(steps.map((n) => [n.id, [Math.round(n.x), Math.round(n.y)]])) };
  `;
  // After the click, wait until the drawing has settled (its lines and places the same 300 ms apart, at most 6 s):
  // on a loaded machine the measuring and drawing again take longer than a fixed wait.
  const clickText = (re) => `{ const b = [...document.querySelectorAll('button, [role=menuitem]')].find((x) => ${re}.test(x.textContent.trim())); if (b) b.click();
    const snap = () => [...document.querySelectorAll('.react-flow__edge-path')].map((x) => x.getAttribute('d')).join('|') + [...document.querySelectorAll('.react-flow__node')].map((x) => x.style.transform + x.offsetWidth + 'x' + x.offsetHeight).join('|');
    await new Promise((r) => setTimeout(r, 600));
    for (let i = 0, last = snap(); i < 20; i++) { await new Promise((r) => setTimeout(r, 300)); const now = snap(); if (now === last) break; last = now; } }`;
  for (const fac of ['mockup', 'big']) {
    const key = 'flow-lanes-' + fac;
    const opened = await H({ type: 'browserOpen', key, url: base + '/?view=editor&fac=' + fac, width: 1920, height: 1080, mobile: false, dpr: 1 });
    ok(opened.ok, `lanes, ${fac}: the editor opens`, opened.error);
    if (!opened.ok) continue;
    const saved = facs[fac].factory, tidy = layoutFactory(saved);
    const same = (at, want) => { const off = []; for (const n of want.nodes) { const p = at[n.id]; if (p && (p[0] !== Math.round(n.position.x) || p[1] !== Math.round(n.position.y))) off.push(n.id + ' ' + p.join(',') + ' not ' + n.position.x + ',' + n.position.y); } return off; };
    const r0 = await evalJs(key, 'await new Promise((r) => setTimeout(r, 2000));' + geometry);
    if (r0.thrown) { ok(false, `lanes, ${fac}: the page could be read`, r0.thrown); continue; }
    ok(r0.steps > 15 && r0.bad.length === 0, `lanes, ${fac}, saved: every loop and return 8 px inside its own frame, no words on a step, on words or across a border (${r0.steps} steps, ${r0.frames} frames)`, r0.bad.join('\n'));
    const r1 = await evalJs(key, 'await new Promise((r) => setTimeout(r, 3000));' + geometry);
    ok(!r1.thrown && same(r1.at, saved).length === 0, `lanes, ${fac}: a saved layout does not move by itself (3 s after it is drawn)`, r1.thrown || same(r1.at, saved).join('; '));
    const r2 = await evalJs(key, `document.querySelector('[aria-label^="More: Tidy"]').click(); await new Promise((r) => setTimeout(r, 300)); ${clickText('/^Tidy the layout/')}` + geometry);
    ok(!r2.thrown && r2.bad.length === 0, `lanes, ${fac}, after Tidy: the same`, r2.thrown || r2.bad.join('\n'));
    ok(!r2.thrown && same(r2.at, tidy).length === 0, `lanes, ${fac}: Tidy puts every step where the server's layoutFactory does`, r2.thrown || same(r2.at, tidy).join('; '));
    const r3 = await evalJs(key, clickText('/^Close all$/') + geometry);
    ok(!r3.thrown && r3.bad.length === 0, `lanes, ${fac}, after Close all: the same`, r3.thrown || r3.bad.join('\n'));
    const r4 = await evalJs(key, clickText('/^Open all$/') + geometry);
    ok(!r4.thrown && r4.bad.length === 0 && same(r4.at, tidy).length === 0, `lanes, ${fac}, after Open all: the same, and nothing moved`, r4.thrown || r4.bad.concat(same(r4.at, tidy)).join('\n'));
    if (process.env.FLOW_LANE_SHOTS) {
      const shot = await H({ type: 'browserScreenshot', key }).catch(() => null);
      if (shot && shot.data) (await import('node:fs')).writeFileSync(join(process.env.FLOW_LANE_SHOTS, 'lanes-' + fac + '-1920.png'), Buffer.from(shot.data, 'base64'));
    }
    await H({ type: 'browserClose', key });
  }
  for (const fx of ['running', 'finished']) {
    const key = 'flow-lanes-run-' + fx;
    const opened = await H({ type: 'browserOpen', key, url: base + '/?view=run&fx=' + fx, width: 1920, height: 1080, mobile: false, dpr: 1 });
    if (!opened.ok) { ok(false, `lanes, run view ${fx}: opens`, opened.error); continue; }
    const r0 = await evalJs(key, 'await new Promise((r) => setTimeout(r, 2000));' + geometry);
    ok(!r0.thrown && r0.steps > 5 && r0.bad.length === 0, `lanes, run view (${fx}): every loop and return 8 px inside its own frame, the words clear`, r0.thrown || r0.bad.join('\n'));
    if (process.env.FLOW_LANE_SHOTS) {
      const shot = await H({ type: 'browserScreenshot', key }).catch(() => null);
      if (shot && shot.data) (await import('node:fs')).writeFileSync(join(process.env.FLOW_LANE_SHOTS, 'lanes-run-' + fx + '-1920.png'), Buffer.from(shot.data, 'base64'));
    }
    const r1 = await evalJs(key, clickText('/^Close all$/') + geometry);
    ok(!r1.thrown && r1.bad.length === 0, `lanes, run view (${fx}), after Close all: the same`, r1.thrown || r1.bad.join('\n'));
    await H({ type: 'browserClose', key });
  }
  // The Dry run's holder (F247): no floating mark; the step that holds the work says it itself, as in the live run:
  // its dot and "Working" (Deciding, Waiting on you, ×2) in its sub line; a closed department the same. Every wait is
  // for a state of the page, never a time; on the mockup's factory and the big one.
  for (const fac of ['mockup', 'big']) {
    const key = 'flow-holder-' + fac;
    const opened = await H({ type: 'browserOpen', key, url: base + '/?view=editor&fac=' + fac, width: 1920, height: 1080, mobile: false, dpr: 1 });
    if (opened.ok) {
      const r = await evalJs(key, `
        const until = async (what, test) => { for (let i = 0; i < 400; i++) { const v = test(); if (v) return v; await new Promise((r) => requestAnimationFrame(r)); } throw new Error('never: ' + what); };
        const btn = (re) => [...document.querySelectorAll('button, [role=menuitem]')].find((x) => re.test(x.textContent.trim()));
        const words = /^(Working|Deciding|Waiting on you|Waiting|On a job|Waiting for its branches)( ×\d+)?$/;
        (await until('the canvas', () => document.querySelector('.ff-node') && document.querySelector('[aria-label^="More: Tidy"]'))).click();
        (await until('Dry run', () => btn(/^Dry run/))).click();
        (await until('Start a dry run', () => btn(/^Start a dry run$/))).click();
        await until('the choices', () => document.querySelector('.ff-choice-pill'));
        for (const b of [...document.querySelectorAll('.ff-choice-pill')]) b.click();
        (await until('Send out', () => btn(/^Send out$/))).click();
        const held = await until('a step that says it holds the work', () => { const l = [...document.querySelectorAll('.ff-node')].filter((el) => { const s = el.querySelector('.ff-node-sub'); return s && words.test(s.textContent.trim()) && el.querySelector('.ff-dot'); }); return l.length ? l : null; });
        const out = { held: held.length, marks: document.querySelectorAll('.ff-hold').length, says: held.map((el) => el.querySelector('.ff-node-sub').textContent.trim()) };
        (await until('Close all', () => btn(/^Close all$/))).click();
        // Closed: the steps outside every department still say it; a closed box says only a holder's words (convert test: its steps').
        await until('the departments closed', () => document.querySelector('.ff-dept') && !document.querySelector('.ff-frame:not(.ff-dirframe)'));
        out.still = [...document.querySelectorAll('.ff-node .ff-node-sub')].filter((s) => words.test(s.textContent.trim())).length;
        out.box = [...document.querySelectorAll('.ff-dept .ff-dept-line span:last-child')].map((s) => s.textContent.trim()).filter((t) => !words.test(t)).join(', ') || 'ok';
        out.marksClosed = document.querySelectorAll('.ff-hold').length;
        return out;
      `);
      ok(!r.thrown && r.held >= 1 && r.marks === 0 && r.marksClosed === 0 && r.still >= 1 && r.box === 'ok', `dry run, ${fac}: no holder mark; the step that holds the work says it with its dot and sub line (${(r.says || []).join(', ')}), and still does with every department closed (F247)`, JSON.stringify(r));
      await H({ type: 'browserClose', key });
    } else ok(false, 'dry run: the editor opens', opened.error);
  }
  // A Dry run adds nothing: the palette is greyed and says why, on the desktop's column and the phone's Add and Team; a
  // person still opens, and ending it lights the palette again.
  for (const phone of [false, true]) {
    const key = 'flow-dry-palette' + (phone ? '-phone' : '');
    const opened = await H({ type: 'browserOpen', key, url: base + '/?view=editor&fac=mockup', width: phone ? 390 : 1440, height: phone ? 844 : 900, mobile: phone, dpr: 1 });
    if (!opened.ok) { ok(false, 'dry run palette: the editor opens', opened.error); continue; }
    const HEAD = `
      const until = async (what, test) => { for (let i = 0; i < 400; i++) { const v = test(); if (v) return v; await new Promise((r) => requestAnimationFrame(r)); } throw new Error('never: ' + what); };
      const btn = (re) => [...document.querySelectorAll('button, [role=menuitem]')].find((x) => re.test(x.textContent.trim()) && x.getClientRects().length);
      const tab = (name) => document.querySelector('.ff-phonebar') && [...document.querySelectorAll('.ff-ptab')].find((x) => x.textContent.trim() === name);
      const show = async (name) => { const t = tab(name); if (t && t.getAttribute('aria-pressed') !== 'true') t.click(); await until(name, () => name === 'Dry run' ? btn(/^(Start a|End the) dry run$/) : document.querySelector('.ff-addrow')); };
      const pal = () => { const rows = [...document.querySelectorAll('.ff-addrow')], add = document.querySelector('.ff-team__add'), why = document.querySelector('.ff-left__why');
        return { n: rows.length, off: rows.filter((x) => x.getAttribute('aria-disabled') === 'true' && x.title === 'End the dry run first').length, drag: document.querySelectorAll('.ff-left-in [draggable=true]').length, add: add.disabled, why: why ? why.textContent : '', color: getComputedStyle(rows[0].querySelector('.ds-row__name')).color, nodes: document.querySelectorAll('.react-flow__node').length }; };`;
    const r = await evalJs(key, HEAD + `
      if (${phone}) (await until('Edit the flow', () => btn(/^Edit the flow$/))).click();
      await until('the canvas', () => document.querySelector('.ff-node'));
      const out = {}; await show('Add'); out.before = pal();
      if (tab('Dry run')) await show('Dry run'); else { document.querySelector('[aria-label^="More: Tidy"]').click(); (await until('Dry run', () => btn(/^Dry run/))).click(); }
      (await until('Start a dry run', () => btn(/^Start a dry run$/))).click(); await until('it runs', () => btn(/^End the dry run$/));
      await show('Add'); out.dry = pal(); document.querySelector('.ff-addrow').click(); await new Promise((r) => setTimeout(r, 100)); out.after = pal().nodes; return out;`);
    if (process.env.FLOW_DRY_SHOTS) { const s = await H({ type: 'browserScreenshot', key }).catch(() => null); if (s && s.data) (await import('node:fs')).writeFileSync(join(process.env.FLOW_DRY_SHOTS, 'dry-palette-' + (phone ? '390' : '1440') + '.png'), Buffer.from(s.data, 'base64')); }
    const e = await evalJs(key, HEAD + `
      const who = document.querySelector('.ff-team__p'), name = who.textContent.trim(); who.click(); await until('their panel', () => document.querySelector('.ff-pane'));
      const out = { person: !!name }; if (tab('Dry run')) await show('Dry run'); else { document.querySelector('[aria-label^="More: Tidy"]').click(); (await until('Dry run', () => btn(/^Dry run/))).click(); }
      (await until('End', () => btn(/^End the dry run$/))).click(); await show('Add'); out.lit = pal(); return out;`);
    const b = r.before || {}, d = r.dry || {}, l = e.lit || {};
    ok(!r.thrown && !e.thrown && b.n > 5 && !b.add && !b.why && b.drag > 0 && d.off === d.n && d.n === b.n && d.drag === 0 && d.add && /^Nothing can be added during a dry run/.test(d.why) && d.color !== b.color && r.after === d.nodes && l.off === 0 && !l.why && !l.add && l.drag === b.drag,
      `dry run, ${phone ? 'phone' : 'desktop'}: the palette is greyed and says why, nothing is added from it, a person still opens, and ending it lights it again`, JSON.stringify({ r, e }));
    await H({ type: 'browserClose', key });
  }
  // The fields of a person, a step, a connection and the settings during a Dry run: nothing in them can be changed and the
  // panel says so; text boxes are read-only with their words whole, everything else that changes something is off with why,
  // and what only opens or goes somewhere stays. Words typed just before the start are saved, and there during and after it.
  for (const phone of [false, true]) {
    const key = 'flow-dry-fields' + (phone ? '-phone' : ''), W = phone ? 390 : 1440;
    const opened = await H({ type: 'browserOpen', key, url: base + '/?view=editor&fac=mockup&store=1', width: W, height: phone ? 844 : 900, mobile: phone, dpr: 1 });
    if (!opened.ok) { ok(false, 'dry run fields: the editor opens', opened.error); continue; }
    const HEAD = `
      const until = async (what, test) => { for (let i = 0; i < 600; i++) { const v = test(); if (v) return v; await new Promise((r) => requestAnimationFrame(r)); } throw new Error('never: ' + what); };
      const S = window.__srv, phone = ${phone};
      const btn = (re) => [...document.querySelectorAll('button, [role=menuitem]')].find((x) => re.test(x.textContent.trim()) && x.getClientRects().length);
      const tab = async (name) => { const t = [...document.querySelectorAll('.ff-ptab')].find((x) => x.textContent.trim() === name); if (t.getAttribute('aria-pressed') !== 'true') t.click(); await until(name, () => t.getAttribute('aria-pressed') === 'true'); };
      const more = async (re) => { document.querySelector('.ff-bar [aria-label^="More"]').click(); (await until('the menu', () => btn(re))).click(); };
      const pane = () => document.querySelector('.ff-pane'), title = () => { const t = document.querySelector('.ff-pane .ds-ph__title'); return t ? t.textContent : ''; };
      const put = (el, v) => { Object.getOwnPropertyDescriptor(el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); };
      const box = (re) => { const l = [...document.querySelectorAll('.ff-pane .ff-f')].find((x) => re.test((x.querySelector('.ds-label') || x).textContent)); return l && l.querySelector('input, textarea'); };
      const person = async (re) => { if (phone) await tab('Team'); (await until('the team', () => [...document.querySelectorAll('.ff-team__p')].find((x) => re.test(x.textContent)))).click(); await until('their panel', () => pane() && re.test(title())); };
      const step = async (id) => { const was = title(); document.querySelector('.react-flow__node[data-id="' + id + '"]').click(); await until('the step ' + id, () => pane() && title() !== was); };
      const edge = async (id) => { document.querySelector('.react-flow__edge[data-id="' + id + '"]').dispatchEvent(new MouseEvent('click', { bubbles: true })); await until('the connection ' + id, () => pane() && title() === 'Connection'); };
      const settings = async () => { await more(/^Settings/); await until('the settings', () => pane() && /Factory settings/.test(pane().textContent)); for (const h of document.querySelectorAll('.ff-pane .ds-sect__tg[aria-expanded="false"]')) h.click(); await until('every section', () => !document.querySelector('.ff-pane .ds-sect__tg[aria-expanded="false"]')); };
      const dryPane = async () => { if (phone) await tab('Dry run'); else await more(/^Dry run/); };
      // What takes a change in the panel: the text boxes (writable, read-only, greyed), and each other control, live or off with why.
      const look = () => {
        const p = pane(), boxes = [...p.querySelectorAll('input:not([type=checkbox]), textarea')], ctl = [...p.querySelectorAll('button, select, input[type=checkbox]')];
        const name = (x) => x.getAttribute('aria-label') || (x.type === 'checkbox' ? 'check' : x.textContent.trim());
        const off = ctl.filter((x) => x.disabled), why = (x) => (x.type === 'checkbox' ? x.closest('label') : x).title;
        return { note: (p.querySelector('.ff-held__why') || {}).textContent || '', first: !!p.querySelector('.ff-pbody > .ff-held__why:first-child'), boxes: boxes.length, write: boxes.filter((x) => !x.readOnly && !x.disabled).length, grey: boxes.filter((x) => x.disabled).length,
          checks: ctl.filter((x) => x.type === 'checkbox').length, live: ctl.filter((x) => !x.disabled && !x.classList.contains('ds-sect__tg')).map(name), folds: p.querySelectorAll('.ds-sect__tg:not(:disabled)').length, off: off.length, silent: off.filter((x) => why(x) !== 'End the dry run first').map(name), words: boxes.map((x) => x.value).join('|') };
      };
      const all = async () => { const o = {}; await person(/^Spec writer/); o.person = look(); await step('dShell'); o.step = look(); await step('askOrder'); o.ask = look(); await edge('e12'); o.edge = look(); await settings(); o.settings = look(); return o; };`;
    const shot = async (name) => { if (!process.env.FLOW_DRY_SHOTS) return; const s = await H({ type: 'browserScreenshot', key }).catch(() => null); if (s && s.data) (await import('node:fs')).writeFileSync(join(process.env.FLOW_DRY_SHOTS, `dry-${name}-${W}.png`), Buffer.from(s.data, 'base64')); };
    const r = await evalJs(key, HEAD + `
      if (phone) (await until('Edit the flow', () => btn(/^Edit the flow$/))).click();
      await until('the canvas', () => document.querySelector('.ff-node'));
      const out = { before: await all() };
      // Typed, and the dry run started before the save went.
      await person(/^Spec writer/); const n = S.bases.length, p = box(/^Persona/); p.focus(); put(p, 'Writes the spec. Then asks.');
      await dryPane(); (await until('Start a dry run', () => btn(/^Start a dry run$/))).click(); await until('it runs', () => btn(/^End the dry run$/));
      out.early = S.bases.length - n;
      const persona = () => S.f.roster.find((x) => x.id === 'specw').persona;
      await until('what was typed is saved', () => persona() === 'Writes the spec. Then asks.');
      out.version = S.f.version; out.dry = await all();
      // Pressed and typed all the same: nothing of it lands.
      await person(/^Spec writer/); out.shown = box(/^Persona/).value; const was = JSON.stringify(S.f);
      for (const b of document.querySelectorAll('.ff-pane .ff-held')) b.click();
      await new Promise((r) => setTimeout(r, 1500));
      out.kept = JSON.stringify(S.f) === was && title() === 'Spec writer';
      // A box's words can still be selected; a held control says why under the pointer.
      const b = box(/^Persona/); b.focus(); b.select(); out.select = b.selectionEnd - b.selectionStart;
      out.under = getComputedStyle(document.querySelector('.ff-pane .ff-held')).pointerEvents;
      document.querySelector('.ff-pane .ff-pbody').scrollTop = 0; b.blur();
      return out;`);
    await shot('fields-person');
    await evalJs(key, HEAD + `await step('dShell'); return 1;`); await shot('fields-step');
    await evalJs(key, HEAD + `await settings(); document.querySelector('.ff-pane .ff-pbody').scrollTop = 0; return 1;`); await shot('fields-settings');
    const e = await evalJs(key, HEAD + `
      const out = {};
      // Reports to goes on to the Director, whose own fields are held too.
      await person(/^Spec writer/); document.querySelector('.ff-reports').click(); await until('who they report to', () => title() !== 'Spec writer'); out.reports = look().note !== '';
      // A step's own Edit their persona opens the person.
      await step('specw'); btn(/^Edit their persona$/).click(); await until('the person', () => box(/^Persona/)); out.opens = title();
      await dryPane(); (await until('End', () => btn(/^End the dry run$/))).click(); await until('it ended', () => btn(/^Start a dry run$/));
      out.version = S.f.version; out.after = await all();
      // And a change lands again.
      await person(/^Spec writer/); out.shown = box(/^Persona/).value; put(box(/^Persona/), 'After it.'); await until('saved', () => S.f.roster.find((x) => x.id === 'specw').persona === 'After it.'); out.saved = true;
      return out;`);
    const kinds = ['person', 'step', 'ask', 'edge', 'settings'], B = r.before || {}, D = r.dry || {}, A = e.after || {};
    // Live while it runs: the panel's own Copy as JSON and Close (the settings have none), and Reports to.
    const mayLive = { person: 'Copy as JSON,Reports to: Director,Close', step: 'Copy as JSON,Close', ask: 'Copy as JSON,Close', edge: 'Copy as JSON,Close', settings: 'Copy as JSON' };
    const bad = kinds.filter((k) => { const b = B[k], d = D[k], a = A[k]; return !(b && d && a) || b.note || a.note || b.write < 1 || d.note !== 'Nothing can be changed during a dry run. End it first.' || !d.first || d.write || d.grey || d.boxes !== b.boxes || d.off < 1 || d.silent.length || d.checks !== b.checks
      || [...d.live].sort().join() !== mayLive[k].split(',').sort().join() || d.folds !== b.folds || (k !== 'person' && d.words !== b.words) || a.write !== b.write || a.off !== b.off || a.live.join() !== b.live.join(); });
    ok(!r.thrown && !e.thrown && !bad.length && B.settings.folds > 2 && B.settings.checks > 1 && B.edge.checks === 1 && r.kept && r.under === 'auto' && e.reports && e.opens === 'Spec writer',
      `dry run, ${phone ? 'phone' : 'desktop'}: a person's, a step's, a connection's and the settings' fields are held and say why; Copy as JSON, Close, folding, Reports to and Edit their persona stay; ending it lights them again`, JSON.stringify({ bad, r, e }));
    ok(!r.thrown && !e.thrown && r.early === 0 && r.shown === 'Writes the spec. Then asks.' && r.select === r.shown.length && e.version === r.version && e.shown === r.shown && e.saved,
      `dry run, ${phone ? 'phone' : 'desktop'}: what was typed just before the start is saved and still there during and after it, and nothing else is saved while it runs`, JSON.stringify({ early: r.early, shown: r.shown, select: r.select, v: [r.version, e.version], after: e.shown, saved: e.saved, thrown: r.thrown || e.thrown }));
    await H({ type: 'browserClose', key });
  }
  // The person panel's fields by keyboard (F251, F252), waiting for states, never times: Reports to jumps only on a
  // press (Enter, Space or a click), never on Down, Up or a letter; Model, Auto-compact and Finish goes to open on a
  // letter AND go to that letter's item, as every select does.
  {
    const key = 'flow-keys';
    const opened = await H({ type: 'browserOpen', key, url: base + '/?view=editor&fac=big', width: 1920, height: 1080, mobile: false, dpr: 1 });
    if (opened.ok) {
      const r = await evalJs(key, `
        const until = async (what, test) => { for (let i = 0; i < 400; i++) { const v = test(); if (v) return v; await new Promise((r) => requestAnimationFrame(r)); } throw new Error('never: ' + what); };
        const frames = (n) => new Promise((r) => { const go = (k) => (k ? requestAnimationFrame(() => go(k - 1)) : r()); go(n); });
        const key = (k) => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
        const menu = () => document.querySelector('.ff-portal .ds-menu');
        const field = (re) => [...document.querySelectorAll('button.ds-field--select')].find((b) => re.test(b.getAttribute('aria-label') || ''));
        const people = await until('the team', () => { const l = [...document.querySelectorAll('.ff-team__p')]; return l.length > 3 ? l : null; });
        const out = {};
        // Reports to: an employee's.
        // A person (no crown: no tone on the row's icon) with a manager to report to.
        const kind = (b) => { const c = b.querySelector('svg').getAttribute('class') || ''; return /ff-tone-warn/.test(c) ? 'director' : /ff-tone-accent/.test(c) ? 'manager' : 'employee'; };
        let rep = null;
        for (const b of people.filter((x) => kind(x) === 'employee')) {
          b.click();
          rep = await until('their panel', () => field(/^Reports to/) && document.querySelector('.ff-team__p.is-sel') === b ? field(/^Reports to/) : null);
          if (!rep.disabled) break;
        }
        const was = rep.getAttribute('aria-label');
        rep.focus();
        for (const k of ['ArrowDown', 'ArrowUp', 'a', 's', 'm']) key(k);
        await frames(6);
        out.repStill = !menu() && field(/^Reports to/) && field(/^Reports to/).getAttribute('aria-label') === was;
        out.repPopup = rep.getAttribute('aria-haspopup');
        rep.focus(); rep.click();
        out.repJumps = await until('the jump to the manager', () => { const b = field(/^Reports to/); return !b || b.getAttribute('aria-label') !== was ? 'yes' : null; });
        // The panel it opened has the focus: its own Reports to, or the Director's name.
        out.repFocus = await until('the focus in the new panel', () => { const a = document.activeElement; return a && a !== document.body && a.isConnected && a.closest('.ff-pane') ? a.getAttribute('aria-label') || a.tagName : null; });
        // A pick in a list gives the focus back to its field.
        const pickOn = async (re) => {
          const fld = await until(String(re), () => field(re));
          fld.focus(); fld.click();
          const m = await until('its list', () => menu());
          const it = m.querySelector('[aria-checked="true"]') || m.querySelector('[role^="menuitem"]');
          it.focus(); it.click();
          await until('its list closed', () => !menu());
          await frames(3);
          return document.activeElement === field(re) ? 'ok' : 'lost';
        };
        out.pickModel = await pickOn(/^Model and effort/);
        out.pickCompact = await pickOn(/^Auto-compact/);
        // A letter opens the select and goes to its item: on every field with a list.
        const letterOn = async (re) => {
          const fld = await until(String(re), () => field(re));
          if (fld.disabled) return 'disabled';
          fld.click();
          const m = await until('its list', () => menu());
          const chosen = m.querySelector('[aria-checked="true"]');
          const names = [...m.querySelectorAll('[role^="menuitem"]:not([aria-disabled="true"])')].filter((x) => x !== chosen).map((x) => x.querySelector('.ds-mi__title').textContent.trim());
          key('Escape');
          await until('its list closed', () => !menu() && document.activeElement === fld);
          const target = names.find((t) => /^\\S/.test(t));
          if (!target) return 'no item';
          key(target[0]);
          await until('the list opened by a letter', () => menu() && menu().contains(document.activeElement));
          const at = document.activeElement.querySelector('.ds-mi__title').textContent.trim();
          key('Escape');
          await until('closed again', () => !menu());
          return at.toLowerCase().startsWith(target[0].toLowerCase()) ? 'ok' : 'went to ' + at + ' for ' + target[0];
        };
        out.model = await letterOn(/^Model and effort/);
        out.compact = await letterOn(/^Auto-compact/);
        // Finish goes to: a manager's whose branch carries on.
        for (const b of [...document.querySelectorAll('.ff-team__p')].filter((x) => kind(x) === 'manager')) {
          b.click();
          await until('their panel', () => document.querySelector('.ff-team__p.is-sel') === b && field(/^Model and effort/));
          if (field(/^Finish goes to/)) { out.finish = await letterOn(/^Finish goes to/); break; }
        }
        return out;
      `);
      ok(!r.thrown && r.repStill && r.repPopup == null && r.repJumps === 'yes', 'Reports to: Down, Up and letters do nothing, only a press jumps to the manager (F251)', JSON.stringify(r));
      ok(!r.thrown && !!r.repFocus && r.pickModel === 'ok' && r.pickCompact === 'ok', 'Reports to puts the focus in the panel it opens, and a pick in Model or Auto-compact gives it back to the field (F251)', JSON.stringify(r));
      ok(!r.thrown && r.model === 'ok' && r.compact === 'ok' && r.finish === 'ok', 'Model, Auto-compact and Finish goes to: a letter opens the list and goes to its item (F252)', JSON.stringify(r));
      await H({ type: 'browserClose', key });
    } else ok(false, 'keys: the editor opens', opened.error);
  }
  // The phone's sheet (under 641): Tab and Shift+Tab move among its rows and stay inside it (F253).
  {
    const key = 'flow-sheet-tab';
    const opened = await H({ type: 'browserOpen', key, url: base + '/?view=detail&fx=running', width: 390, height: 844, mobile: true, dpr: 1 });
    if (opened.ok) {
      const r = await evalJs(key, `
        const until = async (what, test) => { for (let i = 0; i < 400; i++) { const v = test(); if (v) return v; await new Promise((r) => requestAnimationFrame(r)); } throw new Error('never: ' + what); };
        const key = (k, shift = false) => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey: shift, bubbles: true, cancelable: true }));
        const fld = await until('the field', () => [...document.querySelectorAll('button.ds-field--select')].find((b) => /^Department: /.test(b.getAttribute('aria-label') || '')));
        fld.click();
        const sheet = await until('the sheet', () => { const s = document.querySelector('.ff-portal .ds-sheet'); return s && s.contains(document.activeElement) ? s : null; });
        const rows = [...sheet.querySelectorAll('[role^="menuitem"]:not([aria-disabled="true"])')];
        const seen = [];
        for (let i = 0; i < rows.length + 2; i++) { key('Tab'); seen.push(rows.indexOf(document.activeElement)); }
        for (let i = 0; i < 3; i++) { key('Tab', true); seen.push(rows.indexOf(document.activeElement)); }
        return { n: rows.length, seen, open: !!document.querySelector('.ff-portal .ds-sheet'), inside: sheet.contains(document.activeElement) };
      `);
      const wraps = r.seen && r.seen.every((i) => i >= 0) && new Set(r.seen).size === r.n;
      ok(!r.thrown && r.n >= 2 && r.open && r.inside && wraps, 'the phone\'s sheet: Tab and Shift+Tab move among its rows and stay inside it (F253)', JSON.stringify(r));
      await H({ type: 'browserClose', key });
    } else ok(false, 'sheet: the detail opens', opened.error);
  }
  // The run in its states (UAT r2): the crumbs give the title up first (F200); the Director's own permission shows
  // the needs bar and a Detail entry (F202); a stopped run has nothing out and nothing to answer (F62, F206); a merged
  // or discarded run offers no diff (F199) and its frame and Director say how it ended (F91); the time fits at 390
  // under and over an hour (F193, F194); and no browser dialog is left in the bundle (F201).
  {
    const bundle = read('app', 'vendor', 'factory-flow.js');
    ok(!/window\.(confirm|prompt|alert)\(/.test(bundle), 'no window.confirm, prompt or alert left in the flow: the design system\'s dialog asks (F201)');
    // O-2: no browser-native list anywhere in the flow; every select is the design system's menu (sheet on the phone).
    const { readdirSync } = await import('node:fs');
    const srcDir = join(root, 'tools', 'factory-flow', 'src');
    const natives = readdirSync(srcDir).filter((n) => /\.(jsx?|css)$/.test(n)).filter((n) => /<select\b|ds-field__sel|\(\s*['"]select['"]\s*,/.test(read('tools', 'factory-flow', 'src', n)));
    ok(natives.length === 0 && !/\(\s*"select"\s*,\s*\{/.test(bundle) && !/ds-field__sel/.test(bundle), 'the flow\'s source and its bundle draw no <select> and no ds-field__sel: every list is the design system\'s menu (O-2)', natives.join(', '));
    const LONG = encodeURIComponent('Rebuild the Kanban and Factory tabs on the design system with every feature kept on every client and more');
    const cases = [
      ['crumbs', '/?view=run&fx=running&cr=' + LONG, 1280, 800, false, `
        const cut = (el) => el.scrollWidth > el.clientWidth + 1;
        const c = [...document.querySelectorAll('.ff-bar .ds-crumbs__c, .ff-bar .ds-crumbs__cur')];
        return { factories: cut(c[0]), name: cut(c[1]), short: c[2] ? cut(c[2]) : 'none', shortText: c[2] && c[2].textContent, title: cut(document.querySelector('.ff-bar__cr')) };`,
        (r) => r.factories === false && r.name === false && r.short === false && r.shortText === 'r7' && r.title === true, 'crumbs: with a long title, the title gives way; "Factories", the name and the short id are not cut (F200)'],
      ['crumbs-narrow', '/?view=run&fx=running&cr=' + LONG, 1100, 800, false, `
        const cut = (el) => el.scrollWidth > el.clientWidth + 1;
        const c = [...document.querySelectorAll('.ff-bar .ds-crumbs__c, .ff-bar .ds-crumbs__cur')];
        return { factories: cut(c[0]), name: cut(c[1]), short: cut(c[2]), title: document.querySelector('.ff-bar__cr').getBoundingClientRect().width };`,
        (r) => r.factories === false && r.short === false && (r.title === 0 || r.name === false), 'crumbs, narrower: the title is gone before the name gives way; "Factories" and the short id are still whole (F200)'],
      ['own', '/?view=run&fx=running&own=1', 1920, 1080, false, `
        const bar = document.querySelector('.ff-needs') ? document.querySelector('.ff-needs').textContent : '';
        [...document.querySelectorAll('.ds-seg__item')].find((b) => b.textContent === 'Detail').click();
        await new Promise((r) => setTimeout(r, 500));
        return { bar, detail: [...document.querySelectorAll('.ff-actor-head')].map((x) => x.textContent) };`,
        (r) => /Waiting for you: allow pnpm build/.test(r.bar) && r.detail.some((t) => /Director wants to run a command/.test(t)), 'the Director\'s own permission: the needs bar says it, and Detail lists it (F202)'],
      ['stopped', '/?view=run&fx=running&status=stopped&own=1', 1920, 1080, false, `
        [...document.querySelectorAll('.ds-seg__item')].find((b) => b.textContent === 'Detail').click();
        await new Promise((r) => setTimeout(r, 500));
        const t = document.querySelector('.ff-detail').textContent;
        return { outNow: /Out now/.test(t), line: document.querySelector('.ff-dline').textContent, actors: document.querySelectorAll('.ff-detail .ff-actor').length, needs: !!document.querySelector('.ff-needs'), change: [...document.querySelectorAll('.ff-detail button')].some((b) => b.textContent.trim() === 'Change') };`,
        (r) => !r.outNow && /nothing is out now/.test(r.line) && r.actors === 0 && !r.needs && !r.change, 'a stopped run: Detail says nothing is out now, offers no answer and no change (F62, F206)'],
      ['merged', '/?view=run&fx=finished&status=merged', 1920, 1080, false, `
        [...document.querySelectorAll('.ds-seg__item')].find((b) => b.textContent === 'Detail').click();
        await new Promise((r) => setTimeout(r, 500));
        return { diff: [...document.querySelectorAll('button')].some((b) => /Open the diff/.test(b.textContent)), state: document.querySelector('.ff-runstate').textContent };`,
        (r) => !r.diff && /Merged/.test(r.state), 'a merged run with no canDiff from the server: no Open the diff (F199)'],
      ['discarded', '/?view=run&fx=finished&status=discarded', 1920, 1080, false, `
        const dir = document.querySelector('.ff-dirframe .ff-frame-sub').textContent;
        const node = [...document.querySelectorAll('.ff-dir .ff-node-sub')].map((x) => x.textContent).join('|');
        [...document.querySelectorAll('.ds-seg__item')].find((b) => b.textContent === 'Detail').click();
        await new Promise((r) => setTimeout(r, 500));
        return { dir, node, state: document.querySelector('.ff-runstate').textContent, diff: [...document.querySelectorAll('button')].some((b) => /Open the diff/.test(b.textContent)) };`,
        (r) => r.dir === 'Discarded' && r.node === 'Discarded' && /Discarded/.test(r.state) && !r.diff, 'a discarded run: its bar, the Director\'s frame and its node read Discarded, and no diff (F91, F199)'],
      ...['kept', 'undone'].map((how) => [how, '/?view=detail&fx=finished&status=' + how, 1280, 800, false, `
        return { diff: [...document.querySelectorAll('button')].some((b) => /Open the diff/.test(b.textContent)) };`,
        (r) => !r.diff, 'a run that ended ' + how + ', no canDiff from the server: no Open the diff (F230)']),
      // The run's changes (F199): the design system's dialog at 1280 (680 wide, centred, over a scrim), its sheet at 390
      // (the full width, from the bottom), the diff in mono with added and removed lines in --ok and --bad on 8%, the
      // long line scrolling inside the diff and never the page, a long diff drawn 2000 lines at a time.
      ['diff-desktop', '/?view=detail&fx=finished', 1280, 800, false, `
        const b=[...document.querySelectorAll('button')].find(x=>/Open the diff/.test(x.textContent)); if(!b) return 'no button: '+[...document.querySelectorAll('button')].map(x=>x.textContent).join('|'); b.click(); await new Promise(r=>setTimeout(r,700)); const d=document.querySelector('.ff-diffdlg'); const r=d.getBoundingClientRect(); const add=d.querySelector('.cc-dl.is-add'), del=d.querySelector('.cc-dl.is-del'); const bd=d.querySelector('.cc-diff__b'); return {r:[r.x,r.y,r.width,r.height].map(Math.round), add: add && getComputedStyle(add).color+' '+getComputedStyle(add).backgroundColor, del: del && getComputedStyle(del).color, font: getComputedStyle(d.querySelector('.cc-diff')).fontFamily.slice(0,30), focus: document.activeElement.className+' '+document.activeElement.getAttribute('aria-label'), scrW: document.documentElement.scrollWidth, inner:[bd.scrollWidth,bd.clientWidth,bd.scrollHeight,bd.clientHeight], scrim: !!document.querySelector('.ds-scrim.is-open'), more: (d.querySelector('.cc-diff__all')||{}).textContent, alerts:[...d.querySelectorAll('.ds-alert')].map(a=>a.textContent)}`,
        (r) => r.r && r.r[2] === 680 && Math.abs(r.r[0] + r.r[2] / 2 - 640) <= 1 && r.scrim && /Geist Mono/.test(r.font) && r.add === 'rgb(95, 185, 138) color(srgb 0.372549 0.72549 0.541176 / 0.08)' && r.del === 'rgb(208, 115, 108)' && r.scrW === 1280 && r.inner[0] > r.inner[1] && !r.more && !r.alerts.length,
        'the run\'s changes at 1280: the 680 dialog over a scrim, mono, added and removed lines in the status colours, a long line scrolling inside it (F199)'],
      ['diff-phone', '/?view=detail&fx=finished&diff=big', 390, 844, true, `
        const b=[...document.querySelectorAll('button')].find(x=>/Open the diff/.test(x.textContent)); if(!b) return 'no button: '+[...document.querySelectorAll('button')].map(x=>x.textContent).join('|'); b.click(); await new Promise(r=>setTimeout(r,700)); const d=document.querySelector('.ff-diffdlg'); const r=d.getBoundingClientRect(); const add=d.querySelector('.cc-dl.is-add'), del=d.querySelector('.cc-dl.is-del'); const bd=d.querySelector('.cc-diff__b'); return {r:[r.x,r.y,r.width,r.height].map(Math.round), add: add && getComputedStyle(add).color+' '+getComputedStyle(add).backgroundColor, del: del && getComputedStyle(del).color, font: getComputedStyle(d.querySelector('.cc-diff')).fontFamily.slice(0,30), focus: document.activeElement.className+' '+document.activeElement.getAttribute('aria-label'), scrW: document.documentElement.scrollWidth, inner:[bd.scrollWidth,bd.clientWidth,bd.scrollHeight,bd.clientHeight], scrim: !!document.querySelector('.ds-scrim.is-open'), more: (d.querySelector('.cc-diff__all')||{}).textContent, alerts:[...d.querySelectorAll('.ds-alert')].map(a=>a.textContent)}`,
        (r) => r.r && r.r[0] === 0 && r.r[2] === 390 && r.r[1] + r.r[3] === 844 && r.scrW === 390 && r.inner[2] > r.inner[3] && r.more === 'Show 509 more lines' && r.alerts.length === 1,
        'the run\'s changes at 390: the bottom sheet, the full width, the diff scrolling inside it, 2000 lines and Show 509 more lines, the long-diff warning (F199)'],
      ['time-under', '/?view=detail&fx=running&fig=1800000', 390, 844, true, `
        const row = [...document.querySelectorAll('.ff-lim')].find((x) => x.textContent.startsWith('Time'));
        const v = row.lastElementChild.getBoundingClientRect(), card = row.closest('.ff-dpanel').getBoundingClientRect();
        return { text: row.lastElementChild.textContent, inside: v.right <= card.right - 8, tile: document.querySelector('.ff-dstats3').textContent };`,
        (r) => /^30:0\d of 8:00:00$/.test(r.text) && r.inside && /30:0\d/.test(r.tile), 'Run limits at 390, under an hour: "30:00 of 8:00:00" (m:ss) inside the card (F193, F194)'],
      ['time-over', '/?view=detail&fx=running&fig=6730000', 390, 844, true, `
        const row = [...document.querySelectorAll('.ff-lim')].find((x) => x.textContent.startsWith('Time'));
        const v = row.lastElementChild.getBoundingClientRect(), card = row.closest('.ff-dpanel').getBoundingClientRect();
        return { text: row.lastElementChild.textContent, inside: v.right <= card.right - 8 };`,
        (r) => /^1:52:1\d of 8:00:00$/.test(r.text) && r.inside, 'Run limits at 390, over an hour: "1:52:10 of 8:00:00" (h:mm:ss) inside the card (F193, F194)'],
      ['approved', '/?view=run&fx=running', 1920, 1080, false, `
        [...document.querySelectorAll('.ds-seg__item')].find((b) => b.textContent === 'Detail').click();
        await new Promise((r) => setTimeout(r, 500));
        const row = [...document.querySelectorAll('.ff-lim')].find((x) => /Approved\?/.test(x.textContent));
        const name = row.firstElementChild;
        return { full: name.scrollWidth <= name.clientWidth, title: name.title };`,
        (r) => r.full && /Approved\?/.test(r.title), 'Run limits at 1920: the loop\'s full name ("… to Approved?"), its title the same (F28)'],
      ['select', '/?view=run&fx=running', 1920, 1080, false, `
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const key = (k) => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
        [...document.querySelectorAll('.ds-seg__item')].find((b) => b.textContent === 'Detail').click();
        await sleep(500);
        const fld = [...document.querySelectorAll('button.ds-field--select')].find((b) => /^Department: /.test(b.getAttribute('aria-label') || ''));
        const before = fld.textContent;
        fld.click(); await sleep(300);
        const menu = document.querySelector('.ff-portal .ds-menu');
        const fr = fld.getBoundingClientRect(), mr = menu.getBoundingClientRect();
        const items = [...menu.querySelectorAll('[role="menuitemradio"]')];
        const chosen = menu.querySelector('[aria-checked="true"]');
        const out = { before, n: items.length, width: Math.round(mr.width) === Math.round(fr.width) && Math.round(mr.left) === Math.round(fr.left), under: mr.top >= fr.bottom,
          tick: !!chosen && getComputedStyle(chosen.querySelector('.ds-mi__tick')).visibility === 'visible', focusChosen: document.activeElement === chosen, cap: parseFloat(menu.style.maxHeight) > 0 };
        key('ArrowDown'); out.arrow = document.activeElement !== chosen && menu.contains(document.activeElement);
        const other = items.find((x) => x !== chosen);
        const letters = other.querySelector('.ds-mi__title').textContent.slice(0, 3);
        key('Home');
        for (const c of letters) key(c);
        out.typed = document.activeElement === other || document.activeElement.querySelector('.ds-mi__title').textContent.startsWith(letters);
        const pick = document.activeElement.querySelector('.ds-mi__title').textContent;
        document.activeElement.click(); await sleep(300);
        out.closed = !document.querySelector('.ff-portal .ds-menu'); out.after = fld.textContent; out.pick = pick; out.focusBack = document.activeElement === fld;
        fld.click(); await sleep(300);
        key('Escape'); await sleep(200);
        out.esc = !document.querySelector('.ff-portal .ds-menu') && document.activeElement === fld;
        out.named = fld.getAttribute('aria-label') === 'Department: ' + fld.textContent;
        // Closed, Down, Up or a letter opens it (F241); Tab closes it and focus is on the field (F228).
        fld.focus(); key('ArrowDown'); await sleep(300);
        out.down = !!document.querySelector('.ff-portal .ds-menu') && document.querySelector('.ff-portal .ds-menu').contains(document.activeElement);
        key('Tab'); await sleep(200);
        out.tab = !document.querySelector('.ff-portal .ds-menu') && document.activeElement === fld;
        key('ArrowUp'); await sleep(300); out.up = !!document.querySelector('.ff-portal .ds-menu'); key('Escape'); await sleep(200);
        const names = [...items].map((x) => x.querySelector('.ds-mi__title').textContent);
        const target = names.find((t) => t !== fld.textContent);
        key(target[0]); await sleep(300);
        out.letter = !!document.querySelector('.ff-portal .ds-menu') && document.activeElement.querySelector('.ds-mi__title') && document.activeElement.querySelector('.ds-mi__title').textContent.toLowerCase().startsWith(target[0].toLowerCase());
        key('Escape'); await sleep(200);
        return out;`,
        (r) => r.named && r.n >= 2 && r.width && r.under && r.tick && r.focusChosen && r.cap && r.arrow && r.typed && r.closed && r.after === r.pick && r.after !== r.before && r.focusBack && r.esc,
        'a select (Department history): the menu at the field\'s width under it, a tick on the chosen one, arrow keys, typing the first letters, the pick shown, focus back on the field, Esc; the field named with its value (O-2)'],
      ['select-keys', '/?view=run&fx=running', 1920, 1080, false, null,
        (r) => r.down && r.tab && r.up && r.letter,
        'a closed select opens with Down, Up or a letter (that letter\'s item focused) (F241); Tab closes the list and focus is on the field (F228)', 'select'],
      ['side-360', '/?view=run&fx=running', 360, 800, true, `
        const wide = [...document.querySelectorAll('body *')].filter((el) => !el.closest('.react-flow') && /auto|scroll/.test(getComputedStyle(el).overflowX) && el.scrollWidth > el.clientWidth + 1).map((el) => String(el.className));
        return { page: document.scrollingElement.scrollWidth <= innerWidth, wide, wraps: getComputedStyle(document.querySelector('.ff-working')).flexWrap };`,
        (r) => r.page && r.wide.length === 0 && r.wraps === 'wrap', 'the run at 360 with touch: nothing scrolls sideways; who is working wraps'],
      ['select-phone', '/?view=detail&fx=running', 390, 844, true, `
        const fld = [...document.querySelectorAll('button.ds-field--select')].find((b) => /^Department: /.test(b.getAttribute('aria-label') || ''));
        fld.click(); await new Promise((r) => setTimeout(r, 400));
        const sheet = document.querySelector('.ff-portal .ds-sheet');
        return { sheet: !!sheet, title: sheet && sheet.querySelector('.ds-sheet__title') ? sheet.querySelector('.ds-sheet__title').textContent : '', tick: !!(sheet && sheet.querySelector('[aria-checked="true"] .ds-sheet__value .ic')), scrolls: sheet && getComputedStyle(sheet).overflowY };`,
        (r) => r.sheet && r.title === 'Department' && r.tick && r.scrolls === 'hidden', 'a select on the phone: the sheet, its title, a tick on the chosen one (O-2)'],
      // F235: on a long list (a short screen) the grab bar and the title stay, only the list scrolls.
      ['select-phone-long', '/?view=detail&fx=running', 390, 170, true, `
        const fld = [...document.querySelectorAll('button.ds-field--select')].find((b) => /^Department: /.test(b.getAttribute('aria-label') || ''));
        fld.click(); await new Promise((r) => setTimeout(r, 400));
        const sheet = document.querySelector('.ff-portal .ds-sheet'), list = sheet.querySelector('.ff-msheet__list'), title = sheet.querySelector('.ds-sheet__title');
        const t0 = title.getBoundingClientRect().top, g0 = sheet.querySelector('.ds-sheet__grab').getBoundingClientRect().top;
        list.scrollTop = 1000; await new Promise((r) => setTimeout(r, 100));
        return { long: list.scrollHeight > list.clientHeight, moved: list.scrollTop > 0, sheetStill: sheet.scrollTop === 0, title: title.getBoundingClientRect().top === t0, grab: sheet.querySelector('.ds-sheet__grab').getBoundingClientRect().top === g0, inside: sheet.getBoundingClientRect().bottom <= innerHeight + 0.5 };`,
        (r) => r.long && r.moved && r.sheetStill && r.title && r.grab && r.inside, 'a select\'s sheet on a long list: the grab bar and the title stay, only the list scrolls (F235)'],
      // F207: a crashed run offers Recover (its line under the bar), never Resume; F238: no green on it, nor on a stopped one.
      ...[['crashed', 'ds-dot--bad', 'Crashed'], ['stopped', 'ds-dot--parked', 'Stopped']].map(([st, dot, word]) => ['still-' + st, '/?view=run&fx=running&status=' + st, 1920, 1080, false, `
        const bar = document.querySelector('.ff-bar');
        return { resume: [...bar.querySelectorAll('button')].some((b) => /Resume/.test(b.textContent)), recover: [...document.querySelectorAll('.ff-needs button')].some((b) => b.textContent === 'Recover'),
          dot: document.querySelector('.ff-runstate .ds-dot').className, word: document.querySelector('.ff-runstate').textContent,
          green: [...document.querySelectorAll('.ff-dot.live, .ds-dot--ok, .react-flow__edge-path.t-hot, .ff-node.busy')].map((x) => String(x.className.baseVal != null ? x.className.baseVal : x.className)).slice(0, 4) };`,
        (r) => !r.resume && r.recover === (st === 'crashed') && r.dot.includes(dot) && r.word === word && r.green.length === 0,
        'a ' + st + ' run: ' + word + ' with a ' + dot.slice(8) + ' dot, ' + (st === 'crashed' ? 'Recover and no Resume (F207), ' : '') + 'no green dot or line anywhere (F238)']),
      // F207: an action the server refuses shows its words under the bar.
      ['refused', '/?view=run&fx=paused&refuse=1', 1920, 1080, false, `
        const b = [...document.querySelectorAll('.ff-bar button')].find((x) => /Resume/.test(x.textContent));
        b.click(); await new Promise((r) => setTimeout(r, 500));
        const e = document.querySelector('.ff-barerr');
        return { err: e ? e.textContent : '', once: [...document.querySelectorAll('.ds-alert')].filter((a) => /cannot be resumed/.test(a.textContent)).length };`,
        (r) => /This run is not paused, so it cannot be resumed/.test(r.err) && r.once === 1, 'an action the server refuses: its words under the bar, once (F207)'],
      // A run whose events cannot be read says why, with Retry (never "Loading the run" for ever); Retry reads it.
      ['load-failed', '/?view=run&fx=running&evfail=1', 1280, 800, false, `
        const words = (document.querySelector('.ff-loaderr') || { textContent: '' }).textContent;
        const retry = [...document.querySelectorAll('.ff-loaderr button')].find((b) => b.textContent === 'Retry');
        window.__retried = true; if (retry) retry.click(); await new Promise((r) => setTimeout(r, 800));
        return { words, retry: !!retry, after: !!document.querySelector('.react-flow') && !document.querySelector('.ff-loaderr') };`,
        (r) => /journal could not be read/.test(r.words) && r.retry && r.after, 'a run whose events cannot be read: the reason and Retry, and Retry reads it'],
      // Let it carry on only while the run takes it (F207, F232): a stopped run that hit its limit has none.
      ...[['running', true], ['stopped', false]].map(([st, shows]) => ['cap-' + st, '/?view=run&fx=running&cap=1' + (st === 'stopped' ? '&status=stopped' : ''), 1280, 800, false, `
        const bar = [...document.querySelectorAll('button')].some((b) => b.textContent === 'Let it carry on');
        [...document.querySelectorAll('.ds-seg__item')].find((b) => b.textContent === 'Detail').click(); await new Promise((r) => setTimeout(r, 400));
        return { bar, detail: [...document.querySelectorAll('button')].some((b) => b.textContent === 'Let it carry on') };`,
        (r) => r.bar === shows && r.detail === shows, 'a ' + st + ' run that hit its limit: ' + (shows ? 'Let it carry on, in the bar\'s line and Detail' : 'no Let it carry on anywhere') + ' (F207, F232)']),
      // F240: a running run waiting on a permission says Waiting on you, in --warn.
      ['perm-state', '/?view=run&fx=running&own=1', 1920, 1080, false, `
        return { word: document.querySelector('.ff-runstate').textContent, dot: document.querySelector('.ff-runstate .ds-dot').className };`,
        (r) => r.word === 'Waiting on you' && r.dot.includes('ds-dot--warn'), 'a running run waiting on a permission: the bar says Waiting on you, in --warn (F240)'],
      // F232: End the wait now and Now: waiting only while the run takes answers.
      ...[['running', true], ['stopped', false]].map(([st, shows]) => ['wait-' + st, '/?view=run&fx=running&wait=1' + (st === 'stopped' ? '&status=stopped' : ''), 1920, 1080, false, `
        const end = [...document.querySelectorAll('button')].some((b) => b.textContent === 'End the wait now');
        [...document.querySelectorAll('.ds-seg__item')].find((b) => b.textContent === 'Detail').click(); await new Promise((r) => setTimeout(r, 400));
        const endDetail = [...document.querySelectorAll('button')].some((b) => b.textContent === 'End the wait now');
        return { end, endDetail };`,
        (r) => r.end === shows && r.endDetail === shows, (shows ? 'a running run with a Wait: End the wait now' : 'a stopped run with a Wait: no End the wait now, in the side panel or Detail') + ' (F232)']),
    ];
    // O-5 (F216 with F193): Detail at 360 and 390 with touch, every section open and Run limits' Change open, long
    // names and over 10 hours, running, stopped and merged, on the run page and in the workbench's mountDetail:
    // nothing scrolls sideways and nothing reaches past the Detail's edges (so nothing is cut off either).
    const SIDE = `
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const d = [...document.querySelectorAll('.ds-seg__item')].find((b) => b.textContent === 'Detail');
      if (d) { d.click(); await sleep(500); }
      for (let k = 0; k < 3; k++) for (const b of document.querySelectorAll('.ff-detail [aria-expanded="false"]')) { if (!b.closest('.ds-field--select')) { b.click(); await sleep(60); } }
      const ch = [...document.querySelectorAll('.ff-detail button')].find((b) => b.textContent.trim() === 'Change'); if (ch) { ch.click(); await sleep(300); }
      const host = document.querySelector('.ff-detail'), hr = host.getBoundingClientRect();
      const wide = [], past = [];
      for (const el of document.querySelectorAll('body *')) {
        if (el.closest('.react-flow')) continue;
        if (/auto|scroll/.test(getComputedStyle(el).overflowX) && el.scrollWidth > el.clientWidth + 1) wide.push(String(el.className).slice(0, 40));
        const r = el.getBoundingClientRect();
        if (r.width && host.contains(el) && (r.right > hr.right + 0.5 || r.left < hr.left - 0.5)) past.push(String(el.className || el.tagName).slice(0, 40));
      }
      const cut = [...host.querySelectorAll('*')].filter((el) => !el.children.length && getComputedStyle(el).textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent.slice(0, 40));
      return { sw: host.scrollWidth, cw: host.clientWidth, page: document.scrollingElement.scrollWidth - innerWidth, wide, cut, past: past.slice(0, 8), time: ([...document.querySelectorAll('.ff-lim')].find((x) => x.textContent.startsWith('Time')) || { textContent: '' }).textContent };`;
    for (const w of [360, 390]) {
      for (const [k, q] of [['running', 'fx=running'], ['stopped', 'fx=running&status=stopped'], ['merged', 'fx=finished&status=merged']]) {
        cases.push(['side-' + k + '-' + w, '/?view=run&long=1&fig=40000000&' + q, w, 800, true, SIDE,
          (r) => r.sw === r.cw && r.page === 0 && r.wide.length === 0 && r.past.length === 0 && r.cut.length === 0 && (k !== 'running' || /^11:06:\d\d of /.test(r.time.replace(/^Time/, ''))),
          `Detail at ${w} with touch, a ${k} run, every section open, long names, over 10 hours: no sideways scroll, nothing past its edges, no text cut (O-5, F216)`]);
      }
      cases.push(['side-bench-' + w, '/?view=detail&fx=running&long=1&fig=40000000', w, 800, true, SIDE,
        (r) => r.sw === r.cw && r.page === 0 && r.wide.length === 0 && r.past.length === 0 && r.cut.length === 0, `the workbench's Detail (mountDetail) at ${w}: no sideways scroll, nothing past its edges, no text cut (O-5)`]);
    }
    const kept = new Map();
    for (const [name, url, w, h, mobile, code, pass, label, from] of cases) {
      // A check on what an earlier case found (from: its name).
      if (from) { const r = kept.get(from) || {}; ok(!r.thrown && pass(r), label, JSON.stringify(r)); continue; }
      const key = 'flow-state-' + name;
      const opened = await H({ type: 'browserOpen', key, url: base + url, width: w, height: h, mobile, dpr: 1 });
      if (!opened.ok) { ok(false, label + ': opens', opened.error); continue; }
      const r = await evalJs(key, 'await new Promise((r) => setTimeout(r, 1800));' + code);
      kept.set(name, r);
      ok(!r.thrown && pass(r), label, JSON.stringify(r));
      await H({ type: 'browserClose', key });
    }
  }
  // The phone: the read view, Edit the flow, then each bottom tab draws its sheet.
  {
    const key = 'flow-idle-phone';
    const opened = await H({ type: 'browserOpen', key, url: base + '/?view=editor', width: 390, height: 844, mobile: true, dpr: 1 });
    ok(opened.ok, 'phone editor: opens', opened.error);
    if (opened.ok) {
      const p = await evalJs(key, `
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        await sleep(2000);
        const broken = () => /could not draw/.test(document.body.textContent);
        const out = { read: broken() ? 'broken' : /Edit the flow/.test(document.body.textContent) ? 'ok' : 'no read view' };
        const edit = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Edit the flow');
        if (edit) edit.click(); await sleep(600);
        for (const tab of [...document.querySelectorAll('.ff-phonebar button')]) {
          const name = tab.textContent.trim();
          tab.click(); await sleep(400);
          out[name] = broken() ? 'broken' : 'ok';
          if (broken()) break;
        }
        return out;
      `);
      ok(!p.thrown && Object.keys(p).length > 4 && Object.values(p).every((v) => v === 'ok'), 'phone editor: the read view and every bottom tab draw', JSON.stringify(p));
      await H({ type: 'browserClose', key });
    }
  }
  // chatSlot: the host's chat column goes into the view, at the right under the bar; hidden in Detail and while the host hides it.
  {
    const key = 'flow-idle-slot';
    const opened = await H({ type: 'browserOpen', key, url: base + '/?view=run&fx=running&slot=1', width: 1600, height: 900, mobile: false, dpr: 1 });
    ok(opened.ok, 'chatSlot: the run view opens with the host\'s chat column', opened.error);
    if (opened.ok) {
      const r = await evalJs(key, `
        await new Promise((r) => setTimeout(r, 2000));
        const aside = document.querySelector('.fac-dchat'), bar = document.querySelector('.ff-bar');
        const a = aside.getBoundingClientRect(), b = bar.getBoundingClientRect();
        const inView = !!aside.closest('.ff-chatcol');
        const right = Math.round(a.right) === Math.round(innerWidth) && a.top >= b.bottom - 1 && a.width > 300;
        [...document.querySelectorAll('.ds-seg__item')].find((x) => x.textContent === 'Detail').click();
        await new Promise((r) => setTimeout(r, 300));
        const hiddenInDetail = aside.getBoundingClientRect().width === 0;
        [...document.querySelectorAll('.ds-seg__item')].find((x) => x.textContent === 'Live').click();
        await new Promise((r) => setTimeout(r, 300));
        const back = aside.getBoundingClientRect().width > 300;
        document.querySelector('.fac-run__work').classList.add('fac-run__work--nochat');
        await new Promise((r) => setTimeout(r, 300));
        const hostHides = aside.getBoundingClientRect().width === 0;
        return { inView, right, hiddenInDetail, back, hostHides, reopenShown: getComputedStyle(document.querySelector('.fac-run__reopen')).display !== 'none' && !document.querySelector('.fac-run__reopen').hidden };
      `);
      if (r.thrown) ok(false, 'chatSlot: the page could be read', r.thrown);
      else {
        ok(r.inView && r.right, 'chatSlot: the chat column sits at the right under the bar', JSON.stringify(r));
        ok(r.hiddenInDetail && r.back, 'chatSlot: hidden in Detail, back in Live', JSON.stringify(r));
        ok(r.hostHides && !r.reopenShown, 'chatSlot: hidden while the host hides it; the host\'s reopen button is not drawn over the bar', JSON.stringify(r));
      }
      await H({ type: 'browserClose', key });
    }
  }
  // An edit is never lost or fought (24 Dec; the PC client's save_tests.rs and typing_tests.rs show the same): one save at
  // a time, Back only with everything saved, a box keeps what is typed until it is left, a conflict stays until Reload.
  {
    const key = 'flow-saves';
    const opened = await H({ type: 'browserOpen', key, url: base + '/?view=editor&store=1', width: 1440, height: 1400, mobile: false, dpr: 1 });
    if (opened.ok) {
      const r = await evalJs(key, `
        const until = async (what, test) => { for (let i = 0; i < 600; i++) { const v = test(); if (v) return v; await new Promise((r) => requestAnimationFrame(r)); } throw new Error('never: ' + what); };
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const S = window.__srv, out = {};
        const boxOf = (re) => { const l = [...document.querySelectorAll('.ff-right .ff-f')].find((x) => re.test((x.querySelector('.ds-label') || x).textContent)); return l && l.querySelector('input, textarea'); };
        const put = (el, v) => { Object.getOwnPropertyDescriptor(el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); };
        const typed = (el, t) => { const seen = []; el.focus(); put(el, ''); for (const c of t) { put(el, el.value + c); seen.push(el.value); } return seen; };
        const press = (re) => { const b = [...document.querySelectorAll('button')].reverse().find((x) => re.test(x.textContent.trim())); if (!b) throw new Error('no button ' + re); b.click(); };
        const word = () => document.querySelector('.ff-save').textContent;
        const name = await until('the settings', () => boxOf(/^Name$/));
        const v0 = S.f.version;
        // Two saves at once.
        put(name, 'Pair 1'); press(/^Save$/); put(name, 'Pair 2');
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true })); window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }));
        await until('both saved', () => S.f.name === 'Pair 2'); await sleep(300);
        out.two = { bases: S.bases.map((v) => v - v0).join(), word: word(), name: S.f.name };
        // The boxes that clean: every section open.
        for (const h of document.querySelectorAll('.ff-right .ds-sect__tg[aria-expanded="false"]')) h.click();
        const five = await until('the limits', () => boxOf(/^5-hour, pause at/));
        out.eighty = typed(five, '80').join(); five.blur(); await sleep(50);
        out.high = typed(five, '800').join(); five.blur(); await sleep(50); out.left = five.value;
        const rules = await until('the rules', () => document.querySelector('.ff-right textarea.ds-mono'));
        typed(rules, 'Bash(npm test)\\nWebFetch \\n'); out.rules = rules.value; rules.blur(); await sleep(50); out.rulesLeft = rules.value;
        await until('saved', () => JSON.stringify(S.f.settings.rules) === '["Bash(npm test)","WebFetch"]' && S.f.settings.limits.pauseAt5h === 100);
        await until('at rest', () => /^Saved/.test(word()));
        // Back on a refused save: stay, why, both ways; Runs the same; no run started from an older version.
        S.mode = 'refuse'; put(name, 'Mine');
        press(/^Start a factory$/); await sleep(400); out.started = window.__started;
        press(/^Factories$/);
        const ask = () => document.querySelector('.fac-ask');
        await until('the question', ask);
        out.ask = ask().textContent; out.asked = window.__left.length;
        press(/^Stay$/); await until('it closed', () => !ask()); out.stay = { left: window.__left.length, name: name.value };
        // Export and Duplicate: not of the older version. The host's own question (a run opened from elsewhere) is the same one.
        const more = async (re) => { document.querySelector('.ff-bar [aria-label^="More"]').click(); await until('the menu', () => [...document.querySelectorAll('.ds-mi')].some((x) => x.offsetParent && re.test(x.textContent))); [...document.querySelectorAll('.ds-mi')].find((x) => x.offsetParent && re.test(x.textContent)).click(); await sleep(400); return (document.querySelector('.ff-toast') || {}).textContent; };
        const asked0 = window.__requests.length, saves0 = S.bases.length; out.export = await more(/^Export/); out.dup = await more(/^Duplicate/); out.sent = window.__requests.slice(asked0).filter((x) => /factories/.test(x)).length - (S.bases.length - saves0);
        const go = window.__handle.leave(); await until('the question', ask); press(/^Stay$/); out.elsewhere = await go; await until('it closed', () => !ask());
        S.mode = ''; press(/^Factories$/); await until('it went', () => window.__left.length); out.back = { left: window.__left.join(), name: S.f.name, asked: !!ask() };
        S.mode = 'refuse'; put(name, 'Not kept'); press(/^Runs/); await until('the question', ask);
        press(/^Leave without saving$/); await until('it went', () => window.__left.length === 2); out.leave = window.__left.join() + ' ' + S.f.name;
        // Someone else saved it: the words and Reload stay, nothing more is sent.
        S.mode = ''; S.f = Object.assign({}, S.f, { name: 'Theirs', version: S.f.version + 1 });
        put(name, 'Mine 1'); await until('the conflict', () => /Changed elsewhere/.test(word()));
        const n = S.bases.length;
        put(name, 'Mine 2'); await sleep(1500);
        out.conflict = { word: word(), more: S.bases.length - n, name: name.value };
        press(/^Factories$/); await until('the question', ask); out.conflictAsk = ask().textContent; press(/^Stay$/); await until('it closed', () => !ask());
        press(/^Reload$/); await until('theirs', () => name.value === 'Theirs'); out.reloaded = word();
        put(name, 'Ours'); await until('saved', () => S.f.name === 'Ours'); await sleep(200); out.after = word();
        return out;
      `);
      ok(!r.thrown && r.two.bases === '0,1' && /^Saved/.test(r.two.word), 'saves: one at a time, the second on the version the first brought', JSON.stringify(r.thrown || r.two));
      ok(!r.thrown && r.eighty === '8,80' && r.high === '8,80,800' && r.left === '100', 'typing a number: what is typed stands, held to its range on leaving', JSON.stringify(r.thrown || r));
      ok(!r.thrown && r.rules === 'Bash(npm test)\nWebFetch \n' && r.rulesLeft === 'Bash(npm test)\nWebFetch', 'typing rules: new lines and spaces stand, tidied on leaving', JSON.stringify(r.thrown || r));
      ok(!r.thrown && r.asked === 0 && /Leave without saving\?/.test(r.ask) && /The disk is full/.test(r.ask) && r.stay.left === 0 && r.stay.name === 'Mine', 'Back on a refused save: it stays, says why, and Stay keeps the edits', JSON.stringify(r.thrown || r));
      ok(!r.thrown && r.back.left === 'back' && r.back.name === 'Mine' && !r.back.asked && r.leave === 'back,runs Mine', '  saved, Back goes without asking; Leave without saving goes and lets them go', JSON.stringify(r.thrown || r));
      ok(!r.thrown && /^Not exported: your last changes/.test(r.export) && /^Not copied: your last changes/.test(r.dup) && r.sent === 0, 'Export and Duplicate: neither goes on with the version without the last edits, and each says so', JSON.stringify(r.thrown || r));
      ok(!r.thrown && r.elsewhere === false, 'the host asks the same question before a run takes the editor\'s place', JSON.stringify(r.thrown || r));
      ok(!r.thrown && r.started === 0, 'Start a factory: no run starts from a version without the last edits', JSON.stringify(r.thrown || r));
      ok(!r.thrown && /Changed elsewhere/.test(r.conflict.word) && /Reload/.test(r.conflict.word) && r.conflict.more === 0 && r.conflict.name === 'Mine 2' && /changed elsewhere/.test(r.conflictAsk) && /^Saved/.test(r.reloaded) && /^Saved/.test(r.after),
        'a conflict: "Changed elsewhere" and Reload stay while typing goes on, nothing more is sent, Reload shows theirs', JSON.stringify(r.thrown || r));
      await H({ type: 'browserClose', key });
    } else ok(false, 'saves: the editor opens', opened.error);
  }
  // The bar at the desktop's narrower widths: no name under what follows it, nothing past the bar's end, and the names keep some room.
  for (const [view, q] of [['editor', 'view=editor&fac=big'], ['run', 'view=run&fx=running'], ['detail', 'view=run&fx=running&mode=detail']]) {
    const key = 'flow-bar-' + view;
    const opened = await H({ type: 'browserOpen', key, url: base + '/?' + q, width: 1384, height: 700, mobile: false, dpr: 1 });
    if (!opened.ok) { ok(false, `the bar, ${view}: opens`, opened.error); continue; }
    const r = await evalJs(key, `
      for (let i = 0; i < 400 && !document.querySelector('.ff-bar .ds-crumbs'); i++) await new Promise((r) => requestAnimationFrame(r));
      const seg = [...document.querySelectorAll('.ff-bar .ds-seg__item')].find((b) => /^Detail/.test(b.textContent)); if (seg && ${JSON.stringify(view)} === 'detail') seg.click();
      const host = document.getElementById('host'), bad = [];
      for (const w of [1384, 1240, 1239, 1200, 1100, 1040, 968, 900, 860, 800, 744]) {
        host.style.width = w + 'px';
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const bar = document.querySelector('.ff-bar'), R = (e) => e.getBoundingClientRect(), B = R(bar);
        const kids = [...bar.children].filter((e) => R(e).width > 0), names = [...bar.querySelectorAll('.ds-crumbs__c, .ds-crumbs__cur')];
        kids.forEach((e, i) => { if (i && R(e).left < R(kids[i - 1]).right - 0.5) bad.push(w + ': ' + e.className + ' starts inside ' + kids[i - 1].className); });
        const C = R(bar.querySelector('.ds-crumbs'));
        for (const e of names) if (R(e).right > C.right + 0.5) bad.push(w + ': ' + e.textContent + ' is cut by the crumbs');
        if (R(names[1]).width < 40) bad.push(w + ': the name has ' + Math.round(R(names[1]).width));
        if (R(kids[kids.length - 1]).right > B.right + 0.5) bad.push(w + ': past the end by ' + Math.round(R(kids[kids.length - 1]).right - B.right));
      }
      return { bad };
    `);
    ok(!r.thrown && r.bad.length === 0, `the bar, ${view}: from 1384 to 744 wide the names have room and nothing overlaps`, r.thrown || r.bad.join('\n      '));
    await H({ type: 'browserClose', key });
  }
  // The mount points the hosts call (WS's run screen, the Factories tab, the phone's run screen), and the viewer's chatSlot.
  {
    const key = 'flow-idle-api';
    const opened = await H({ type: 'browserOpen', key, url: base + '/?view=run&fx=running', width: 1280, height: 800, mobile: false, dpr: 1 });
    if (opened.ok) {
      const r = await evalJs(key, `await new Promise((r) => setTimeout(r, 800)); const F = window.CrundiFactoryFlow || {}; return { editor: typeof F.mountEditor, viewer: typeof F.mountViewer, detail: typeof F.mountDetail, version: F.version, slot: typeof (window.__handle && window.__handle.chatSlot), destroy: typeof (window.__handle && window.__handle.destroy) };`);
      ok(!r.thrown && r.editor === 'function' && r.viewer === 'function' && r.detail === 'function' && r.slot === 'function' && r.destroy === 'function' && r.version >= 3, 'mount points: mountEditor, mountViewer, mountDetail, the viewer\'s chatSlot and destroy are there', JSON.stringify(r));
      await H({ type: 'browserClose', key });
    } else ok(false, 'mount points: the page opens', opened.error);
  }
  // The safety refetch (F120, F121): made short here, its answers moving only the clocks: it fetches, and redraws nothing;
  // with the view hidden (the host's display none) it does not fetch at all.
  {
    const key = 'flow-idle-safety';
    const opened = await H({ type: 'browserOpen', key, url: base + '/?view=run&fx=running&safety=400', width: 1280, height: 800, mobile: false, dpr: 1 });
    if (opened.ok) {
      const r = await evalJs(key, `
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        await sleep(1500);
        const c0 = window.__handle.commits ? window.__handle.commits() : -1, g0 = window.__gets;
        await sleep(2000);
        const fetched = window.__gets - g0, commits = (window.__handle.commits ? window.__handle.commits() : -1) - c0;
        document.getElementById('host').style.display = 'none';
        await sleep(600);
        const g1 = window.__gets;
        await sleep(2000);
        const whileHidden = window.__gets - g1;
        document.getElementById('host').style.display = '';
        await sleep(900);
        return { fetched, commits, whileHidden, caughtUp: window.__gets - g1 - whileHidden };
      `);
      if (r.thrown) ok(false, 'safety refetch: the page could be read', r.thrown);
      else {
        ok(r.fetched >= 2 && r.commits === 0, 'safety refetch: it fetches, and an answer that moved only the clocks redraws nothing', JSON.stringify(r));
        ok(r.whileHidden === 0 && r.caughtUp >= 1, 'safety refetch: none while the view is hidden; one catch-up when it is shown again', JSON.stringify(r));
      }
      await H({ type: 'browserClose', key });
    } else ok(false, 'safety refetch: the page opens', opened.error);
  }
  // The run's Detail (3.5): alone (mountDetail, the phone's run screen) and as the run view's Detail, on a running run:
  // its lanes are drawn once per change of the data, so nothing changes while no event comes in.
  for (const [label, url, click] of [['detail (mountDetail)', '/?view=detail&fx=running', ''], ['run view, Detail', '/?view=run&fx=running', "[...document.querySelectorAll('.ds-seg__item')].find((b) => b.textContent === 'Detail').click();"]]) {
    const key = 'flow-idle-' + label.replace(/[^a-z]+/gi, '-');
    const opened = await H({ type: 'browserOpen', key, url: base + url, width: 1440, height: 900, mobile: false, dpr: 1 });
    ok(opened.ok, `${label}: opens`, opened.error);
    if (!opened.ok) continue;
    const r = await evalJs(key, (click ? 'await new Promise((r) => setTimeout(r, 1500)); ' + click : '') + watch(4000).replace('nodes: document.querySelectorAll(\'.react-flow__node\').length', "nodes: document.querySelectorAll('.ff-hrow').length"));
    if (r.thrown) ok(false, `${label}: the page could be read`, r.thrown);
    else {
      ok(r.nodes > 3, `${label}: the handoffs are listed (${r.nodes} rows)`);
      ok(r.commits === 0, `${label}: no commit of the view over 4 s`, String(r.commits));
      ok(r.outsideN === 0, `${label}: nothing on the page changes but the timers' figures`, JSON.stringify(r.outside));
      ok(r.anims.length === 0, `${label}: no animation`, JSON.stringify(r.anims));
      ok(r.requests.length === 0, `${label}: no request in 4 s (no poll)`, JSON.stringify(r.requests));
    }
    await H({ type: 'browserClose', key });
  }
} finally {
  await headless.shutdown().catch(() => {});
  server.close();
  rmSync(tmp, { recursive: true, force: true });
}
console.log(failed ? `\n${failed} FAILED, ${passed} passed` : `\nAll ${passed} idle checks passed.`);
process.exit(failed ? 1 : 0);
