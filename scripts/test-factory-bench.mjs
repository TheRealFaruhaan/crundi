#!/usr/bin/env node
/**
 * The workbench Factory panel and the run screen's Director column (phase 7a, docs/build/redesign-7a.md 3.4.4,
 * 3.4.5, 3.6 and 3.7; 7.1): app/vendor/crundi-factory-bench.js (window.CrundiFactoryBench).
 *
 *   1. In the source: the panel is built from the design system's pieces, nothing runs on a clock but the shared tick,
 *      no emoji, and the page loads it after the factory cards.
 *   2. In a headless browser (skipped, loudly, when the machine has none), from the fixtures of
 *      scripts/fixtures/factory-view in a workbench-like frame (the panel's real ds-ph header markup):
 *      the Tree of r7 running (the Waiting for you card, the tiles, Departments and branches with Open all and
 *      Close all, the tree); the header's folds at 564, 504 and 447 by the header's own width, and nothing past its
 *      edge at 370; the Waiting card's Allow once posts the permission; the panel with nothing running (3.7) from
 *      list-rows; the phone's "…" sheet; the run screen's Director column with its band (an ask answered posts
 *      action "ask"); nothing animates and nothing changes over 1.5 s on r7 paused, a finished run waiting and the
 *      idle panel; and the shared 1 s tick runs only while a live timer shows (r7 running) and not on r7 paused.
 *
 * BENCH_SERVE=<port> (4893-4899 here) keeps the harness up on 127.0.0.1 for a look in a browser and runs no checks:
 *   /?fx=r7-running|r7-paused|branched-finished|idle&mode=panel|run&w=<panel width>&view=tree|canvas&caps=0
 * BENCH_SHOTS=<folder> also writes the pictures (bench-<state>-<width>.png) there.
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
const readJson = (...p) => JSON.parse(read(...p));
const tmp = mkdtempSync(join(tmpdir(), 'crundi-fac-bench-'));
const realHome = process.env.HOME;
const realUserProfile = process.env.USERPROFILE;
process.env.HOME = tmp;
process.env.USERPROFILE = tmp;

let passed = 0, failed = 0;
function ok(cond, name, detail) {
  if (cond) { passed++; console.log('PASS  ' + name); }
  else { failed++; console.log('FAIL  ' + name + (detail ? '\n      ' + String(detail).split('\n').join('\n      ') : '')); }
}

// ─── 1. The source ───────────────────────────────────────────────────────
const SRC = read('app', 'vendor', 'crundi-factory-bench.js');
const CSS = read('src', 'design-system', 'factory.css');
const PAGE = read('src', 'webapp-html.js');
ok(/D\(\)\.tree\(|CrundiDS\.tree\(/.test(SRC) && /D\(\)\.sect\(/.test(SRC) && /D\(\)\.stat\(/.test(SRC) && /ds-card ds-card--list ds-card--warn/.test(SRC), 'the panel is built from the shared pieces (tree, sect, stat, the list card)');
ok(!/setInterval\(/.test(SRC) && !/requestAnimationFrame/.test(SRC) && (SRC.match(/setTimeout\(/g) || []).length === 4 && /function tickAdd\(root\) \{ D\(\)\.tick\(root\); \}/.test(SRC) && (SRC.match(/, 60000\)/g) || []).length === 2,
  'nothing runs on a clock but the page\'s one shared tick (CrundiDS.tick, D10), the one safety refetch a minute (D6), a closed sheet\'s removal and the view\'s one half second to draw');
const DSJS = read('app', 'vendor', 'crundi-ds.js');
ok(/function tick\(root\)/.test(DSJS) && /tickT = setTimeout\(tickRun, 1000/.test(DSJS) && /new IntersectionObserver/.test(DSJS) && !/setInterval\(/.test(read('app', 'vendor', 'crundi-factories.js')),
  'one shared tick for the page (CrundiDS.tick): the Factories tab and the panel both use it; it re-arms on show through an observer, not a clock');
ok(!/FALLBACK|function runRow\(|function triggerRow\(|function pausedText\(|capsAsked|flowLoading/.test(SRC), 'the panel keeps no copies of the Factories kit\'s pieces (caps, the flow bundle, rows, paused words)');
ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(SRC), 'no emoji in the panel');
ok(/\/\* ═══ Bench \(crundi-factory-bench\.js\) ═══ \*\//.test(CSS) && /@container ds-ph \(max-width: 545px\)/.test(CSS), 'factory.css has the panel\'s section and its header folds');
ok(/crundi-factory-cards\.js[^\n]*\n[^\n]*crundi-factory-bench\.js/.test(PAGE), 'the page loads the panel after the factory cards');
ok(/window\.CrundiFactoryBench \|\| window\.CrundiFactories/.test(PAGE) && /mountChat: \(el, chatId, o\) =>/.test(PAGE) && /panelHead: \(\) =>/.test(PAGE), 'the page mounts the panel and gives it mountChat and panelHead');

// The docked Director chat is the chat panel (3.4.4, DIRECTOR-DECISIONS 14): the live chat header's own tools and rows,
// with Pin, Full screen and Close; the run screen mounts it through the page's mountChatPanel.
ok(/mountChatPanel: \(el, chatId, o\) => facDockPanel\(el, chatId, o\)/.test(PAGE) && /function headHtmlDock\(t, run\)/.test(PAGE), 'the page gives the run screen the chat panel (mountChatPanel, headHtmlDock)');
{
  const dock = (PAGE.match(/function headHtmlDock\(t, run\) \{[\s\S]*?\n    \}/) || [''])[0];
  ok(/planTagHtml\(t\)/.test(dock) && /chatAgBtnHtml\(t, AG_KINDS\[0\]\)/.test(dock) && /chatAgBtnHtml\(t, AG_KINDS\[1\]\)/.test(dock) && /chatSecretsBtnHtml\(t\)/.test(dock) && /liveFontBtnHtml\(t\)/.test(dock) && /pin: true, full: true/.test(dock) && /act: 'fac-dock-close'/.test(dock),
    'the docked header has every chat-header tool: plan, Agents, Background commands, Secrets, Text size, "…", Pin, Full screen, Close', dock.slice(0, 300));
}
ok(/function facDockMoreRows\(t\) \{\s*const rows = liveMoreRows\(t\)/.test(PAGE) && /case 'fac-dock-open'/.test(PAGE), 'its "…" is the live chat\'s rows (Rename, Icon, Bring changes back, Ask on the side) with Open in the workbench');
ok(/const docked = head\.dataset\.dock === '1'/.test(PAGE) && /const dock = facDockOf\(tid\);\s*if \(t && dock\) updateCellHead\(dock, t\);/.test(PAGE), 'the docked header is kept current as the workbench\'s is (updateCellHead)');
ok(/ctx\.mountChatPanel\(dom\.aside, run\.managerChatId/.test(SRC) && /store\('crundi\.facRun\.chatPin', on\)/.test(SRC) && /if \(chatPin \|\| e\.button !== 0\) return;/.test(SRC), 'the run screen mounts the chat panel; Pin locks the column\'s width, which its edge drags');

ok(/w\.kind === 'factory' && w\.target && w\.target\.runId[\s\S]{0,200}CrundiFactoryBench\.openRunAt\(factoryCtx\(\), w\.target\.runId, \{ id: w\.target\.id/.test(PAGE),
  'a factory wait line (the workbench Director chat\'s, the docked one\'s) opens the run screen at its card (WS-3, WS-16, WS-42)');
ok(/\.fac-dchat > \.ds-ph \.shl-lh-font, \.fac-dchat > \.ds-ph \.pane-pin, \.fac-dchat > \.ds-ph \.term-full \{ display: none; \}/.test(PAGE) && /\.fac-dchat > \.ds-ph \.chat-secrets-btn \{ display: none; \}/.test(PAGE),
  'the docked Director chat\'s header folds as a chat header does (Text size, Pin, Full screen under 591; Secrets under 439), so its title stays whole (WS-3)');
ok(/filter\(function \(w\) \{ return !w\.own; \}\)/.test(SRC), 'the docked chat\'s band leaves out the Director\'s own requests (decision 22); the Waiting card keeps them');
ok(/fac-run__work--slot/.test(SRC) && /\.fac-run__work--slot \{ grid-template-columns: minmax\(0, 1fr\); \}/.test(CSS), 'one chat slot: once the live view holds the chat column, the run screen\'s grid has one column (no empty 420 band, WS-1, WS-2)');

// ─── The stub server's data, from the fixtures ───────────────────────────
const FX = (name) => readJson('scripts', 'fixtures', 'factory-view', name + '.json');
const JOURNAL = readJson('scripts', 'fixtures', 'factory-journal-v1.json');
function dataOf(fx) {
  const list = FX('list-rows');
  const base = { id: 'run_r7', short: 'r7', factoryId: 'f_red', factoryName: 'Crundi redesign', project: 'crundi', managerChatId: 'chat_dir', handoffs: 34 };
  const triggers = [
    { id: 't1', name: 'Nightly at 02:00', enabled: true, kind: 'schedule', project: 'crundi', factoryId: 'f_bug', factoryName: 'Bug triage', schedule: { at: '02:00', days: [] }, history: [] },
    { id: 't2', name: 'Card moves to To do', enabled: false, kind: 'kanban', project: 'crundi', factoryId: 'f_red', factoryName: 'Crundi redesign', kanban: { status: 'todo' }, history: [] },
  ];
  if (fx === 'idle') {
    // Nothing running: the list's rows, each live one as it ends (a crashed run as failed, the rest merged).
    const LIVE = ['starting', 'running', 'waiting', 'paused', 'crashed', 'finishing'];
    const ended = (r) => (r.status === 'crashed'
      ? { ...r, status: 'failed', view: { line: r.view.line, lineTone: 'bad', figures: { ...r.view.figures, since: undefined } } }
      : { ...r, status: 'finished', view: { line: 'Merged into dev', lineTone: '', figures: { ...r.view.figures, since: undefined } } });
    const runs = list.runs.map((r) => (LIVE.includes(r.status) ? ended(r) : r))
      .map((r) => ({ project: 'crundi', createdAt: new Date(list.now - 9e6).toISOString(), ...r }));
    return { now: list.now, runs, run: null, triggers };
  }
  const f = FX(fx);
  const run = { ...base, status: f.status, createdAt: new Date(f.now - 6.73e6).toISOString(), view: f.view };
  // Somebody works in the running fixture (the server's view.working).
  if (fx === 'r7-running') run.view = { ...f.view, working: true };
  if (f.status === 'paused') { run.status = 'running'; run.paused = { by: 'person', at: f.now - 6e4 }; }
  if (f.status === 'finished') run.status = 'waiting';
  return { now: f.now, runs: [run], run, triggers };
}

// webapp-html.js's facPhoneOrder, as the harness's "…" sheet uses it (the real order, not a stand-in).
const FAC_PHONE_ORDER = (() => { const i = PAGE.indexOf('function facPhoneOrder(rows) {'); const j = PAGE.indexOf('\n    }\n', i); return i < 0 || j < 0 ? '' : PAGE.slice(i, j + 6); })();
ok(FAC_PHONE_ORDER.length > 200, 'the page has facPhoneOrder, the Factory panel\'s phone order (O5)');
const PAGE_JS = 'window.__FAC_PHONE_ORDER = ' + FAC_PHONE_ORDER.replace('function facPhoneOrder', 'function') + ';\n' + `
(function () {
  var D = window.__DATA, Q = new URLSearchParams(location.search);
  var posts = window.__POSTS = [], toasts = window.__TOASTS = [], opened = window.__OPENED = [], wsOut = window.__WS = [];
  // The fixtures' clock: every since moves to now, so a timer reads what the fixture says.
  var shift = Date.now() - D.now;
  (function walk(o) { if (!o || typeof o !== 'object') return; for (var k in o) { if (k === 'since' && typeof o[k] === 'number') o[k] += shift; else walk(o[k]); } })(D);
  // Timers the page sets, to see the shared tick run and stop: the second-long ones are counted.
  // The minute's safety refetch (60000) is kept, so a test can let its minute pass.
  var st = window.setTimeout; window.__TICKS = 0; window.__SAFE = [];
  window.setTimeout = function (fn, ms) { if (ms === 60000) window.__SAFE.push(fn); if (ms > 0 && ms <= 1005) window.__TICKS++; return st.apply(window, arguments); };
  // ?case=: the run as a check needs it. crashed: paused, then the server restarted; wait, work: nobody or somebody works
  // (the server's view.working); answered: nothing waits any more. ?caps=0: an older server (no view, no short id).
  var kase = Q.get('case'), R = D.run;
  window.__WAITING = R && R.view && R.view.waiting;
  if (kase === 'crashed') { R.status = 'crashed'; R.paused = { by: 'person' }; R.crash = { reason: 'Crundi restarted' }; if (R.view.figures) delete R.view.figures.since; }
  // over: stopped, with what it had out still in it, and an older server's waiting list; crashed the same.
  if (kase === 'stopped' || kase === 'crashed') { R.tokens = [{ id: 't5', label: 'Wait for the build', wait: { kind: 'time', deadline: new Date(Date.now() + 6e5).toISOString() } }]; }
  if (kase === 'crashed') R.view.waiting = [{ kind: 'crash', title: 'The run stopped unexpectedly', sub: 'Crundi restarted' }].concat(R.view.waiting || []);
  if (kase === 'stopped') { R.status = 'stopped'; if (Q.get('cap')) R.capHit = { which: 'maxHandoffs' }; if (R.view.figures) delete R.view.figures.since; }
  // Long: a factory's name longer than any header; its id stays whole.
  if (Q.get('long')) R.factoryName = 'A factory with a very long name that no header has the room for, whatever its width';
  if (kase === 'paused') R.status = 'paused';
  if (kase === 'finishing') R.status = 'finishing';
  // badrun: events the live view cannot draw a run from.
  window.__EVENTS_OK = D.events;
  if (Q.get('badrun')) D.events = [{ v: 1, type: 'start', at: Date.now(), seq: 1, run: null }];
  if (kase === 'wait' || kase === 'work') { R.view.working = kase === 'work'; R.view.waiting = []; }
  if (kase === 'answered') R.view.waiting = [];
  if (Q.get('caps') === '0' && R) { delete R.view; delete R.short; R.status = 'running'; R.waitingOn = 'ask'; R.asks = [{ tokenId: 't9', prompt: 'Designer chose blue. Keep it?', replies: [{ id: 'r1', label: 'Keep blue' }] }]; }
  window.__GETS = 0; window.__EVGETS = 0;
  if (Q.get('noevents')) D.events = [];
  var caps = Q.get('caps') === '0' ? [] : ['factory-run-view', 'factory-person-permission', 'factory-pause-options'];
  function reply(o) { return Promise.resolve({ ok: true, json: function () { return Promise.resolve(JSON.parse(JSON.stringify(o))); } }); }
  function apiFetch(path, opts) {
    var u = new URL(path, location.origin);
    if (opts && opts.method === 'POST') { posts.push({ path: u.pathname, body: JSON.parse(opts.body || '{}') }); return reply({ ok: true }); }
    if (u.pathname === '/api/factory-runs/get') window.__GETS++;
    if (u.pathname === '/api/factory-runs/events') window.__EVGETS++;
    if (!window.__MEND && (Q.get('fail') || '').split(',').indexOf(u.pathname.split('/api/')[1]) >= 0) return reply({ ok: false, error: 'The server is busy' });
    switch (u.pathname) {
      case '/api/handshake': return reply({ server: { capabilities: caps } });
      case '/api/factory-runs': return reply({ ok: true, runs: D.runs });
      case '/api/factory-runs/get': return D.run ? reply({ ok: true, run: D.run }) : reply({ ok: false, error: 'Run not found' });
      case '/api/factory-runs/events': return reply({ ok: true, events: D.events, from: Number(u.searchParams.get('from')) || 0, total: D.events.length });
      case '/api/factory-triggers': return reply({ ok: true, triggers: Q.get('trig') === '0' ? [] : D.triggers });
      default: return reply({ ok: false, error: 'not in the stub' });
    }
  }
  var ic = function (n) { return window.CrundiDS.ic(n); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function clock(ms) { var s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60; return (h ? h + ':' + (m < 10 ? '0' : '') + m : String(m)) + ':' + (x < 10 ? '0' : '') + x; }
  function dot(st) { return st === 'input' || st === 'waiting' ? 'ds-dot--warn' : st === 'working' ? 'ds-dot--ok is-live' : st === 'running' ? 'ds-dot--ok' : st === 'parked' ? 'ds-dot--parked' : ''; }
  // The workbench's panel header (webapp-html.js panelHeadHtml), the same markup.
  function headHtml(fh) {
    var h = '<span class="ds-ph__ic" title="Drag to move" aria-hidden="true">' + ic('factory') + '</span>';
    var buttons = [{ icon: 'refresh', label: 'Refresh', act: 'wb-refresh' }];
    if (fh) {
      h += fh.titleHtml;
      if (fh.state && fh.state.st) {
        var since = Number(fh.state.since) || 0;
        h += '<span class="ds-ph__state"' + (since ? ' data-since="' + since + '"' : '') + ' title="' + esc(fh.state.tip || '') + '"><span class="ds-dot ' + dot(fh.state.st) + '" aria-hidden="true"></span>'
          + (since ? '<span class="shl-ph__time ds-mono" aria-live="off">' + clock(Date.now() - since) + '</span>' : '') + '</span>';
      }
      buttons = fh.buttons;
    } else h += '<span class="ds-ph__title">Factory</span>';
    h += '<span class="ds-ph__sp"></span><span class="ds-ph__tools">';
    buttons.forEach(function (b) {
      if ('raw' in b) { h += b.raw || ''; return; }
      h += '<button type="button" class="ds-ib ds-ph__tool' + (b.cls ? ' ' + b.cls : '') + '" data-action="' + b.act + '" data-ic="' + b.icon + '" title="' + esc(b.label) + '" aria-label="' + esc(b.label) + '">' + ic(b.icon) + '</button>';
    });
    h += '<button type="button" class="ds-ib ds-ph__fold" data-action="ph-more" title="More" aria-label="More" aria-haspopup="menu" aria-expanded="false">' + ic('more') + '</button>';
    h += '<button type="button" class="ds-ib ds-ph__tool pane-pin" data-action="pane-pin" data-ic="pin" title="Pin size and position" aria-label="Pin size and position" aria-pressed="false">' + ic('pin') + '</button>';
    h += '<button type="button" class="ds-ib ds-ph__tool term-full" data-action="pane-full" data-ic="maximize" title="Full screen" aria-label="Full screen">' + ic('maximize') + '</button>';
    h += '<button type="button" class="ds-ib ds-ph__close term-close" data-action="wb-close" title="Close panel" aria-label="Close panel">' + ic('x') + '</button>';
    return h + '</span>';
  }
  // The "…" rows (webapp-html.js shlRowHtml), as a sheet on the phone and a menu on a desktop.
  function rowHtml(r, sheet) {
    if (r.sep) return '<div class="' + (sheet ? 'shl-sheet__sep' : 'ds-menu__sep') + '" role="separator"></div>';
    if (r.info) return '<div class="' + (sheet ? 'ds-sheet__info' : 'ds-menu__desc') + '">' + esc(r.info) + '</div>';
    var data = ' data-action="' + r.act + '"' + Object.keys(r.data || {}).map(function (k) { return ' data-' + k + '="' + esc(r.data[k]) + '"'; }).join('');
    if (sheet) return '<button type="button" class="ds-sheet__row shl-row' + (r.danger ? ' ds-sheet__row--danger' : '') + (r.radio ? ' is-on' : '') + '"' + (r.radio !== undefined ? ' aria-current="' + !!r.radio + '"' : '') + data + '>' + ic(r.icon) + '<span class="shl-row__t"><span class="shl-row__title">' + esc(r.title) + '</span></span>' + (r.radio ? '<span class="ds-sheet__value">' + ic('check') + '</span>' : '') + '</button>';
    return '<button type="button" class="ds-mi' + (r.danger ? ' ds-mi--danger' : '') + '" role="' + (r.radio !== undefined ? 'menuitemradio' : 'menuitem') + '"' + (r.radio !== undefined ? ' aria-checked="' + !!r.radio + '"' : '') + data + '>' + ic(r.icon) + '<span class="ds-mi__body"><span class="ds-mi__title">' + esc(r.title) + '</span></span></button>';
  }
  var phone = window.matchMedia('(max-width: 640px)').matches;
  var PANE = [{ icon: 'split-right', title: 'Split right', act: 'pane-split' }, { icon: 'split-down', title: 'Split down', act: 'pane-split' }, { icon: 'chevron-left', title: 'Move left', act: 'pane-move' }, { icon: 'chevron-right', title: 'Move right', act: 'pane-move' }];
  // The page's own order for the Factory panel's phone sheet (webapp-html.js facPhoneOrder, O5), run as the page runs it.
  var facPhoneOrder = window.__FAC_PHONE_ORDER;
  function openMore(btn) {
    var fh = window.__VIEW && window.__VIEW.head ? window.__VIEW.head() : null;
    var head = btn.closest('.term-head');
    // As shlPanelMore builds it: the folded tools first (every tool on the phone but Open in Factories), the panel's rows,
    // then on the phone the Factory panel's reorder and Close.
    var rows = [];
    [].slice.call(head.querySelectorAll('.ds-ph__tool')).forEach(function (b) {
      if (b.tagName !== 'BUTTON') return;
      if (!phone && getComputedStyle(b).display !== 'none') return;
      if (phone && b.classList.contains('fac-ph-open')) return;
      rows.push({ icon: b.dataset.ic, title: b.getAttribute('aria-label'), act: 'noop' });
    });
    rows = rows.concat(((fh && fh.more) || []).filter(function (r) { return phone || !r.phoneOnly; })).concat(PANE);
    if (phone) rows = facPhoneOrder(rows).concat([{ sep: true }, { icon: 'x', title: 'Close panel', act: 'noop' }]);
    var el = document.getElementById('hx-more');
    if (el) el.remove();
    el = document.createElement('div');
    el.id = 'hx-more';
    el.hidden = true;
    el.className = phone ? 'ds ds-sheet shl-sheet' : 'ds ds-menu shl-menu';
    el.setAttribute('role', phone ? 'dialog' : 'menu');
    el.innerHTML = (phone ? '<div class="ds-sheet__grab"></div><div class="ds-sheet__title">Factory</div>' : '') + rows.map(function (r) { return rowHtml(r, phone); }).join('');
    document.body.appendChild(el);
    if (phone) window.CrundiDS.openSheet(el); else window.CrundiDS.openMenu(btn, el, { align: 'end' });
  }
  document.addEventListener('click', function (e) {
    var a = e.target.closest('[data-action]');
    if (!a) return;
    var v = window.__VIEW, d = a.dataset;
    switch (d.action) {
      case 'ph-more': openMore(a); return;
      case 'fac-view': if (v && v.setView) v.setView(d.view); break;
      case 'fac-open': if (v && v.openTab) v.openTab(); break;
      case 'fac-pause': case 'fac-resume': case 'fac-recover': case 'fac-stop': if (v && v.act) v.act(d.action.slice(4), a); break;
      default: return;
    }
    if (a.closest('#hx-more')) { if (phone) window.CrundiDS.closeSheet(); else window.CrundiDS.closeMenu(); }
  });
  var ctx = {
    apiFetch: apiFetch, toast: function (m, k) { toasts.push([m, k]); }, icon: ic,
    currentProject: function () { return 'crundi'; }, projects: function () { return [{ alias: 'crundi', name: 'Crundi' }]; },
    flowJs: '/vendor/factory-flow.js', flowCss: '/vendor/factory-flow.css',
    openManagerChat: function (id) { opened.push(['chat', id]); return true; },
    openTab: function (id) { opened.push(['tab', id]); },
    mountChat: function (el, chatId, o) {
      if (!window.CrundiChat) return null;
      var view = window.CrundiChat.mount(el, { sessionId: chatId, project: 'crundi', apiFetch: apiFetch, apiUpload: function () { return Promise.reject(new Error('no uploads here')); },
        token: function () { return ''; }, toast: ctx.toast, wsSend: function (m) { wsOut.push(m); }, band: o && o.band, onState: o && o.onState, onWaiting: o && o.onWaiting,
        openPath: function () {}, toolExtra: function () { return null; } });
      view.applyHistory({ sessionId: 'sess-dir', messages: [
        { id: 'm1', kind: 'user', text: 'Start phase 7a round 2: the web screens.' },
        { id: 'm2', kind: 'assistant-text', text: 'Round 2 is out to Web shell and Web chat. Panel dev asks to run **pnpm build** in the web worktree, and Web shell asks how the run screen should treat the Director’s chat on a phone.' },
      ] });
      return { destroy: function () { try { view.destroy(); } catch (e) {} } };
    },
    panelHead: function () {
      var head = document.querySelector('#term-grid .term-cell[data-wbid="wb1"] > .term-head');
      if (!head) return;
      var h = headHtml(window.__VIEW && window.__VIEW.head ? window.__VIEW.head() : null);
      if (head.__h === h) return;
      head.__h = h;
      head.innerHTML = h;
    },
  };
  window.__CTX = ctx;
  localStorage.setItem('crundi.facRun.phoneView', JSON.stringify(Q.get('pv') || 'tree'));
  localStorage.setItem('crundi.facRun.chatHidden', 'false');
  if (Q.get('view')) localStorage.setItem('crundi.facBench.view', JSON.stringify(Q.get('view')));
  if (Q.get('mode') === 'run') {
    // Every frame from the first: where the pieces of the run screen are, to see one drawn out of place (F205).
    var F = window.__FRAMES = [];
    var box = function (sel) { var e = document.querySelector(sel); if (!e || !e.offsetParent) return null; var b = e.getBoundingClientRect(); return b.height ? [Math.round(b.left), Math.round(b.top), Math.round(b.right), Math.round(b.bottom)] : null; };
    (function frame() {
      var f = JSON.stringify({ chat: box('.fac-dchat'), bar: box('.ff-bar'), canvas: box('.ff-canvas'), zoom: box('.ff-zoom'), legend: box('.ff-legend, .ff-legend-btn'), seg: box('.ff-bar .ds-seg') });
      if (F[F.length - 1] !== f) F.push(f);
      if (performance.now() < 6000) requestAnimationFrame(frame);
    })();
    if (Q.get('focus')) window.CrundiFactoryBench.openRunAt(ctx, 'run_r7', { id: Q.get('focus') });
    window.__VIEW = window.CrundiFactoryBench.mountRun(document.getElementById('run'), ctx, 'run_r7', { onClose: function () { opened.push(['close']); } });
  } else {
    var w = Number(Q.get('w')) || 0;
    if (w) document.querySelector('#term-grid .term-cell').style.width = w + 'px';
    window.__VIEW = window.CrundiFactoryBench.mountPanel(document.getElementById('factory-panel'), ctx);
    ctx.panelHead();
    window.__VIEW.load('crundi');
  }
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
const R_OVER = new Set(['merged', 'discarded']);
const servePort = Number(process.env.BENCH_SERVE) || 0;
const shots = process.env.BENCH_SHOTS || '';
const noBrowser = !headless.isSupported();

async function harness() {
  const { getWebappHtml } = await import('../src/webapp-html.js');
  const SP = await import('../src/style-page.js');
  const DSM = await import('../src/design-system.js');
  const main = getWebappHtml('', '1.0.0').replace(/\r\n/g, '\n');
  // The main page's own styles: the tokens, ds.css, the shell's, the chat's and factory.css, as the workbench has them.
  const styles = [...main.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
  const icons = SP.iconPathsFromPage(main);
  const js = (...p) => read('app', 'vendor', ...p);
  const files = {
    '/vendor/crundi-icons.js': [DSM.iconsScript(icons), 'text/javascript'],
    '/vendor/crundi-ds.js': [js('crundi-ds.js'), 'text/javascript'],
    '/vendor/claude-chat.js': [js('claude-chat.js'), 'text/javascript'],
    '/vendor/crundi-chat-icons.js': [js('crundi-chat-icons.js'), 'text/javascript'],
    '/vendor/crundi-factory-cards.js': [js('crundi-factory-cards.js'), 'text/javascript'],
    '/vendor/crundi-factories.js': [js('crundi-factories.js'), 'text/javascript'],
    '/vendor/crundi-factory-bench.js': [js('crundi-factory-bench.js'), 'text/javascript'],
    '/vendor/factory-flow.js': [js('factory-flow.js'), 'text/javascript'],
    '/vendor/factory-flow.css': [js('factory-flow.css'), 'text/css'],
    '/page.js': [PAGE_JS, 'text/javascript'],
  };
  const frame = '<div class="hx-wb"><div class="hx-left"></div><div class="term-grid mosaic" id="term-grid"><div class="term-cell ds-pn shl-panel wb-cell" data-wbid="wb1" data-ctype="panel">'
    + '<div class="term-head ds ds-ph"></div><div class="term-body wb-cell-body" data-wb="wb1"><div id="factory-panel" class="factory-panel tab-panel wb-embedded"></div></div></div></div></div>';
  const page = (q) => {
    const data = { ...dataOf(q.get('fx') || 'r7-running'), events: JOURNAL.events };
    const run = q.get('mode') === 'run';
    return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>' + styles
      + '\nhtml, body { margin: 0; height: 100%; overflow: hidden; } #run { height: 100vh; }'
      + '\n.hx-wb { display: flex; gap: 8px; height: 100vh; box-sizing: border-box; padding: 8px; background: var(--bg0); }'
      + '\n.hx-left { flex: 1 1 auto; border-radius: 12px; border: 1px solid var(--line); background: var(--bg1); }'
      + '\n.hx-wb > .term-grid { display: flex !important; flex: none; height: 100%; } .hx-wb .term-cell { flex: none; width: 640px; min-width: 0; height: 100%; }'
      + '\n@media (max-width: 640px) { .hx-wb { padding: 0; } .hx-left { display: none; } .hx-wb > .term-grid { flex: 1 1 auto; } .hx-wb .term-cell { width: auto !important; flex: 1 1 auto; border-radius: 0; } }'
      + '</style></head><body class="ds">' + (run ? '<div id="run"></div>' : frame)
      + '<script>window.__DATA = ' + JSON.stringify(data).replace(/</g, '\\u003c') + ';</script>'
      + ['crundi-icons.js', 'crundi-ds.js', 'claude-chat.js', 'crundi-chat-icons.js', 'crundi-factory-cards.js', 'crundi-factories.js', 'crundi-factory-bench.js'].map((f) => '<script src="/vendor/' + f + '"></script>').join('')
      + '<script src="/page.js"></script></body></html>';
  };
  const server = createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const f = files[u.pathname];
    // The live view's styles come late, as on a slow line: the view waits for them (F205).
    if (f && u.pathname === '/vendor/factory-flow.css') { setTimeout(() => { res.writeHead(200, { 'Content-Type': f[1] + '; charset=utf-8' }); res.end(f[0]); }, 400); return; }
    if (f) { res.writeHead(200, { 'Content-Type': f[1] + '; charset=utf-8' }); return res.end(f[0]); }
    // The design system's fonts (Geist, Geist Mono), as the page serves them: without them the pictures fall back to the system's.
    if (/^\/vendor\/fonts\/[A-Za-z-]+\.woff2$/.test(u.pathname)) { res.writeHead(200, { 'Content-Type': 'font/woff2' }); return res.end(readFileSync(join(root, 'app', u.pathname.slice(1)))); }
    if (u.pathname === '/') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(page(u.searchParams)); }
    res.writeHead(404); res.end('');
  });
  await new Promise((r) => server.listen(servePort, '127.0.0.1', r));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

if (servePort) {
  if (servePort < 4893 || servePort > 4899) { console.log('BENCH_SERVE takes a port from 4893 to 4899'); process.exit(1); }
  const { base } = await harness();
  console.log('  serving ' + base + '/?fx=r7-running|r7-paused|branched-finished|idle&mode=panel|run&w=<width>&view=tree|canvas; stop it with its PID ' + process.pid);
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
  const settle = 'await new Promise((r) => setTimeout(r, 600)); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));';
  const errorsOf = async (key) => { const r = await H({ type: 'browserConsole', key }); return (r.logs || []).filter((l) => /error/i.test(l.type || l.level || '') || /Uncaught|TypeError|ReferenceError/.test(l.text || '')).map((l) => l.text || JSON.stringify(l)); };
  const open = async (key, q, width, height, mobile) => {
    const o = await H({ type: 'browserOpen', key, url: base + '/?' + q, width, height: height || 1000, mobile: !!mobile, dpr: 1 });
    ok(o.ok, 'the harness opens: ' + q + ' at ' + width, o.error);
    return o.ok;
  };
  const shot = async (key, name) => {
    if (!shots) return;
    const r = await H({ type: 'browserScreenshot', key });
    if (r.ok) { mkdirSync(shots, { recursive: true }); writeFileSync(join(shots, name + '.png'), Buffer.from(r.data, 'base64')); }
  };
  const stillFor = `
    const t0 = window.__TICKS; let n = 0; const seen = [];
    const mo = new MutationObserver((l) => { n += l.length; for (const x of l) if (seen.length < 5) seen.push(x.type + ' ' + (x.target.className || x.target.nodeName) + ' ' + (x.attributeName || '')); });
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    await new Promise((r) => setTimeout(r, 1500)); mo.disconnect();
    return { n, seen, anims: document.getAnimations().map((a) => (a.animationName || a.constructor.name) + ' on ' + (a.effect && a.effect.target && a.effect.target.className)), ticks: window.__TICKS - t0 };
  `;
  try {
    // ── The Tree of r7 running, 640 wide in the workbench ──
    let key = 'bench-tree';
    const fxRun = FX('r7-running');
    if (await open(key, 'fx=r7-running&view=tree', 1920)) {
      const r = await evalJs(key, settle + `
        const p = document.getElementById('factory-panel'), head = document.querySelector('.term-head');
        const card = p.querySelector('.fac-wcard');
        const rows = card ? [...card.querySelectorAll('.ds-card__row')].map((x) => x.textContent.trim()) : [];
        const tiles = [...p.querySelectorAll('.fac-tiles .ds-stat')].map((x) => x.textContent.replace(/\\s+/g, ' ').trim());
        const sect = [...p.querySelectorAll('.ds-sect')].map((s) => s.textContent.replace(/\\s+/g, ' ').trim());
        const tools = [...p.querySelectorAll('.fac-sect__tools .ds-ib')].map((b) => b.getAttribute('aria-label'));
        const tree = p.querySelectorAll('.fac-tree .ds-tn').length;
        return { rows, n: card && card.querySelector('.ds-card__n').textContent, tiles, sect, tools, tree,
          title: head.querySelector('.ds-ph__title').textContent, run: head.querySelector('.fac-ph-run').textContent,
          seg: [...head.querySelectorAll('.fac-ph-seg .ds-seg__item')].map((b) => b.textContent + ':' + b.getAttribute('aria-checked')),
          since: !!head.querySelector('.ds-ph__state[data-since]'), live: !!head.querySelector('.ds-dot.is-live'),
          foot: [...p.querySelectorAll('.fac-bench__foot .ds-btn')].map((b) => b.textContent),
          over: p.scrollWidth > p.clientWidth + 1 };
      `);
      ok(!r.thrown, 'the panel draws r7 running', r.thrown);
      ok(r.n === '2' && r.rows.length === 2 && /^Allow pnpm build/.test(r.rows[0]) && /Allow once$/.test(r.rows[0]) && /Answer in the Director’s chat/.test(r.rows[1]), 'the Waiting for you card: the permission with Allow once, the ask opening the Director\'s chat', JSON.stringify(r.rows));
      ok(r.tiles.length === 3 && /^Time/.test(r.tiles[0]) && /34/.test(r.tiles[1]) && /200/.test(r.tiles[1]) && /18\.40/.test(r.tiles[2]), 'the tiles: Time, Handoffs 34 of 200, Cost', JSON.stringify(r.tiles));
      ok(r.sect.some((s) => /^Departments and branches/.test(s)) && JSON.stringify(r.tools) === JSON.stringify(['Open all', 'Close all']), 'Departments and branches, with Open all and Close all', JSON.stringify([r.sect, r.tools]));
      ok(r.tree > 0 && r.tree <= fxRun.view.tree.length, 'the tree has its rows (' + r.tree + ' of ' + fxRun.view.tree.length + ' shown)', r.tree);
      ok(r.title === 'Factory' && r.run === 'Crundi redesign, r7' && JSON.stringify(r.seg) === JSON.stringify(['Tree:true', 'Canvas:false']) && r.since, 'the header: Factory, the run and its id, the dot and timer, Tree | Canvas', JSON.stringify(r));
      ok(JSON.stringify(r.foot) === JSON.stringify(['Pause', 'Stop', 'Run detail']), 'the foot: Pause, Stop, Run detail', JSON.stringify(r.foot));
      ok(!r.over, 'nothing wider than the panel', r.over);
      await shot(key, 'bench-tree-1920');

      // The shared tick: a live timer shows, so it runs and the time moves.
      const t = await evalJs(key, `
        const el = document.querySelector('#factory-panel [data-ds-since]'); const a = el && el.textContent, t0 = window.__TICKS;
        await new Promise((r) => setTimeout(r, 2100));
        return { a, b: el && el.textContent, ticks: window.__TICKS - t0 };
      `);
      ok(t.a && t.b && t.a !== t.b && t.ticks >= 2 && t.ticks <= 3, 'the shared 1 s tick runs while a live timer shows (r7 running), once a second', JSON.stringify(t));

      // Open all and Close all, then the folds by the header's width.
      const f = await evalJs(key, `
        const p = document.getElementById('factory-panel'), cell = document.querySelector('.term-cell');
        const btn = (l) => [...p.querySelectorAll('.fac-sect__tools .ds-ib')].find((b) => b.getAttribute('aria-label') === l);
        btn('Close all').click(); await new Promise((r) => setTimeout(r, 50));
        const closed = p.querySelectorAll('.fac-tree .ds-tn').length;
        btn('Open all').click(); await new Promise((r) => setTimeout(r, 50));
        const opened = p.querySelectorAll('.fac-tree .ds-tn').length;
        const shown = (sel) => { const e = document.querySelector('.term-head ' + sel); return !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0; };
        const at = async (w) => { cell.style.width = w + 'px'; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); const h = document.querySelector('.term-head'), hr = h.getBoundingClientRect();
          const past = [...h.querySelectorAll('button, .ds-ph__state')].filter((e) => getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().right > hr.right + 0.5).length;
          return { open: shown('.fac-ph-open'), pin: shown('.pane-pin'), full: shown('.term-full'), time: shown('.shl-ph__time'), label: shown('.fac-ph-seg__t'), dot: shown('.ds-ph__state .ds-dot'), past }; };
        const out = {};
        for (const w of [564, 563, 504, 503, 447, 446, 370, 360]) out[w] = await at(w);
        cell.style.width = '640px';
        return { closed, opened, out };
      `);
      ok(f.closed < f.opened, 'Close all folds the departments, Open all opens them', JSON.stringify(f));
      const o = f.out || {};
      ok(o[564] && o[564].open && o[564].pin && o[564].full && o[563] && !o[563].open && !o[563].pin && !o[563].full, 'under 564 Open in Factories, Pin and Full screen fold into the "…"', JSON.stringify([o[564], o[563]]));
      ok(o[504] && o[504].time && o[503] && !o[503].time && o[503].dot, 'under 504 the timer goes and the dot stays', JSON.stringify([o[504], o[503]]));
      ok(o[447] && o[447].label && o[446] && !o[446].label, 'under 447 Tree | Canvas keeps its icons only', JSON.stringify([o[447], o[446]]));
      ok(o[370] && o[370].past === 0 && o[360] && o[360].past === 0, 'at 370 and 360 nothing in the header goes past its edge', JSON.stringify([o[370], o[360]]));

      // The Waiting card's Allow once posts the permission.
      const a = await evalJs(key, `
        const row = document.querySelector('#factory-panel .fac-wcard .ds-card__row');
        row.querySelector('.ds-btn').click(); await new Promise((r) => setTimeout(r, 100));
        const ask = document.querySelectorAll('#factory-panel .fac-wcard .ds-card__row')[1]; ask.click(); await new Promise((r) => setTimeout(r, 50));
        return { posts: window.__POSTS, opened: window.__OPENED };
      `);
      const perm = (a.posts || []).find((p) => p.body.action === 'permission');
      ok(perm && perm.path === '/api/factory-runs' && perm.body.id === 'p7' && perm.body.runId === 'run_r7' && perm.body.allow === true && perm.body.scope === 'once', 'Allow once posts { action: permission, id, runId, allow, scope: once }', JSON.stringify(a.posts));
      ok((a.opened || []).some((x) => x[0] === 'tab' && x[1] === 'run_r7'), 'the ask row opens the run screen, at its card in the Director\'s chat (where it is answered)', JSON.stringify(a.opened));
      const errs = await errorsOf(key);
      ok(errs.length === 0, 'no console error on the Tree', errs.join('\n'));
      await H({ type: 'browserClose', key });
    }

    // ── Pictures of the Tree at the narrow widths, the Canvas ──
    if (shots) {
      for (const w of [560, 500, 440, 360]) {
        key = 'bench-narrow-' + w;
        if (await open(key, 'fx=r7-running&view=tree&w=' + w, 1920)) { await evalJs(key, settle); await shot(key, 'bench-tree-' + w); await H({ type: 'browserClose', key }); }
      }
      key = 'bench-canvas';
      if (await open(key, 'fx=r7-running&view=canvas', 1920)) { await evalJs(key, settle + 'await new Promise((r) => setTimeout(r, 1200));'); await shot(key, 'bench-canvas-1920'); await H({ type: 'browserClose', key }); }
    }

    // ── Canvas: the wait line over the live view ──
    key = 'bench-canvas-check';
    if (await open(key, 'fx=r7-running&view=canvas', 1920)) {
      const r = await evalJs(key, settle + `
        const p = document.getElementById('factory-panel'), wl = p.querySelector('.fac-waitline');
        const seg = [...document.querySelectorAll('.term-head .fac-ph-seg .ds-seg__item')].map((b) => b.getAttribute('aria-checked'));
        const t = wl && wl.textContent; wl && wl.click(); await new Promise((r) => setTimeout(r, 100));
        return { t, seg, opened: window.__OPENED, pauses: [...p.querySelectorAll('button')].filter((b) => b.textContent.trim() === 'Pause').length, needs: !!p.querySelector('.ff-needs') };
      `);
      ok(r.t && /Waiting for you: allow pnpm build and 1 more/.test(r.t) && JSON.stringify(r.seg) === '["false","true"]', 'Canvas: the wait line says what waits', JSON.stringify(r));
      ok((r.opened || []).some((x) => x[0] === 'tab' && x[1] === 'run_r7'), 'a click on the wait line opens the run screen at its card', JSON.stringify(r));
      ok(r.pauses === 1 && !r.needs, 'Canvas mounts the live view bare (chrome: false): one Pause (the foot\'s) and one wait line (the panel\'s), no second set', JSON.stringify(r));
      await H({ type: 'browserClose', key });
    }

    // ── Idle and still: r7 paused, a finished run waiting, nothing running ──
    for (const [fx, label] of [['r7-paused', 'r7 paused'], ['branched-finished', 'a finished run waiting for its decision'], ['idle', 'nothing running (3.7)']]) {
      key = 'bench-still-' + fx;
      if (!(await open(key, 'fx=' + fx + '&view=tree', 1920))) continue;
      const r = await evalJs(key, settle + stillFor);
      ok(r.anims && r.anims.length === 0, label + ': nothing animates', JSON.stringify(r.anims));
      ok(r.n === 0, label + ': nothing changes over 1.5 s', JSON.stringify(r.seen));
      ok(r.ticks === 0, label + ': no tick runs (no live timer shows)', r.ticks);
      if (fx === 'r7-paused') {
        const x = await evalJs(key, `const p = document.getElementById('factory-panel'); return { alert: (p.querySelector('.fac-extra .ds-alert') || {}).textContent || '', foot: [...p.querySelectorAll('.fac-bench__foot .ds-btn')].map((b) => b.textContent), dot: !!document.querySelector('.term-head .ds-dot--parked'), time: !!document.querySelector('.term-head .shl-ph__time') };`);
        ok(/Paused/.test(x.alert) && x.foot[0] === 'Resume' && x.dot && !x.time, 'r7 paused: the paused line, Resume first, the parked dot and no timer', JSON.stringify(x));
        await shot(key, 'bench-paused-1920');
      }
      if (fx === 'idle') {
        const x = await evalJs(key, `const p = document.getElementById('factory-panel'); return { lede: (p.querySelector('.fac-idle__lede') || {}).textContent || '', start: (p.querySelector('.fac-idle__start') || {}).textContent, sects: [...p.querySelectorAll('.ds-sect')].map((s) => s.textContent.replace(/\\s+/g, ' ').trim()), runs: p.querySelectorAll('.fac-idle__list')[0].querySelectorAll('.ds-lrow').length, trig: p.querySelectorAll('.fac-idle__list')[1].querySelectorAll('.ds-lrow').length, head: document.querySelector('.term-head').textContent.trim(), refresh: !!document.querySelector('.term-head [data-action="wb-refresh"]') };`);
        ok(/One runs at a time per project/.test(x.lede) && x.start === 'Start a factory', 'idle: the explainer and Start a factory', JSON.stringify(x));
        ok(/^Earlier runs\s*3/.test(x.sects[0] || '') && x.runs === 3 && /^Triggers\s*2/.test(x.sects[1] || '') && x.trig === 2, 'idle: Earlier runs (3) and Triggers (2) from the list', JSON.stringify(x));
        ok(x.head === 'Factory' && x.refresh, 'idle: the header is Factory and Refresh', JSON.stringify(x));
        await shot(key, 'bench-idle-1920');
      }
      const errs = await errorsOf(key);
      ok(errs.length === 0, label + ': no console error', errs.join('\n'));
      await H({ type: 'browserClose', key });
    }

    // ── Decision 11: the measured two-line heights (scripts/fixtures/planning-components.json "measured", A1's) ──
    const MEASURED = readJson('scripts', 'fixtures', 'planning-components.json').measured;
    ok(MEASURED && MEASURED.lrow2 && MEASURED.listCardRow2 && MEASURED.treeRow2, 'the fixture carries the measured block (lrow2, listCardRow2, treeRow2), as Android\'s copy');
    const measure = `
      const box = document.createElement('div'); box.className = 'ds'; box.style.cssText = 'position:absolute;left:0;top:0;width:360px';
      document.body.appendChild(box);
      const D = window.CrundiDS;
      const lr = D.lrow({ name: 'Finish onward', id: 'r7', sub: 'Merged into dev', rt: [[{ mono: 'Today 19:42' }], [{ mono: '1:52:10' }]], dot: 'idle' });
      box.appendChild(lr);
      const card = document.createElement('div'); card.className = 'ds-card ds-card--list'; box.appendChild(card);
      card.innerHTML = '<div class="ds-card__head">Head</div><div class="ds-card__row"><span class="ds-card__ric"></span><span class="ds-card__rb"><span class="ds-card__rt">Allow pnpm build</span><span class="ds-card__rs">Panel dev, Web shell</span></span></div>';
      const row = card.querySelector('.ds-card__row');
      const tw = document.createElement('div'); box.appendChild(tw);
      D.tree([{ id: 'a', parent: '', level: 0, kind: 'department', icon: 'users', name: 'Web shell', k: '', sub: 'Round 1, Web reviewer working' }], { el: tw, label: 'Tree', folds: {}, now: Date.now() });
      const tn = tw.querySelector('.ds-tn');
      const h = (e) => e ? Math.round(e.getBoundingClientRect().height * 2) / 2 : 0;
      const out = { lrow2: h(lr), listCardRow2: h(row), treeRow2: h(tn) };
      box.remove();
      return out;
    `;
    for (const [w, which] of [[1920, 'desktop'], [390, 'phone']]) {
      key = 'bench-measure-' + w;
      if (await open(key, 'fx=idle', w, 844, w < 641)) {
        const m = await evalJs(key, settle + measure);
        const want = { lrow2: MEASURED.lrow2[which], listCardRow2: MEASURED.listCardRow2[which], treeRow2: MEASURED.treeRow2[which] };
        const off = Object.keys(want).filter((k) => !(Math.abs((m[k] || 0) - want[k]) <= 0.5));
        ok(!m.thrown && off.length === 0, 'decision 11 at ' + w + ': a two-line list row, card row and tree row are the measured heights (Android\'s) ' + JSON.stringify(want), JSON.stringify(m));
        await H({ type: 'browserClose', key });
      }
    }

    // ── CrundiFactoryCards, drawn (not only read): a secret's request has no "Allow for this run"; Something else and
    //    Skip only with their flags; focus() brings a card up and focuses it (WS-44, the wait lines' landing) ──
    key = 'bench-cards';
    if (await open(key, 'fx=idle', 1920)) {
      const c = await evalJs(key, settle + `
        const el = document.createElement('div'); el.className = 'ds'; document.body.appendChild(el);
        const words = () => [...el.querySelectorAll('button, input')].map((b) => b.textContent.trim() || b.getAttribute('aria-label') || '');
        const C = window.CrundiFactoryCards;
        C.render(el, [{ kind: 'permission', id: 's1', title: 'Use the secret', secret: true, canRule: true, sub: 'Panel dev' }]);
        const secret = words();
        C.render(el, [{ kind: 'permission', id: 'p1', title: 'Allow pnpm build', mono: 'pnpm build', canRule: true, sub: 'Panel dev' }]);
        const perm = words();
        C.render(el, [{ kind: 'permission', id: 'p2', title: 'Allow rm', mono: 'rm -rf x', canRule: false, sub: 'Panel dev' }]);
        const noRule = words();
        C.render(el, [{ kind: 'ask', tokenId: 't1', title: 'Keep blue?', replies: [{ id: 'r1', label: 'Keep blue' }] }]);
        const bare = words();
        C.render(el, [{ kind: 'ask', tokenId: 't2', title: 'Keep blue?', replies: [{ id: 'r1', label: 'Keep blue' }], other: true, skip: true }, { kind: 'permission', id: 'p3', title: 'Allow ls', mono: 'ls', sub: 'x' }]);
        const flags = words();
        const f = C.focus(el, { id: 'p3' }), focused = document.activeElement && el.contains(document.activeElement) && document.activeElement.closest('[data-fac-key]').getAttribute('data-fac-key');
        el.remove();
        return { secret, perm, noRule, bare, flags, f, focused };
      `);
      ok(!c.thrown && c.secret.indexOf('Allow for this run') < 0 && c.perm.indexOf('Allow for this run') >= 0 && c.noRule.indexOf('Allow for this run') < 0, 'the cards, drawn: "Allow for this run" for a command, never for a secret or a request that cannot become a rule', JSON.stringify(c));
      ok(!c.thrown && !c.bare.some((w) => /Something else|^Skip$/.test(w)) && c.flags.some((w) => /Something else/.test(w)) && c.flags.indexOf('Skip') >= 0, 'the Ask card, drawn: Something else and Skip only with their flags', JSON.stringify(c));
      ok(c.f === true && c.focused === 'p:p3', 'CrundiFactoryCards.focus brings an item\'s card up by its id alone (a wait line\'s) and focuses it', JSON.stringify([c.f, c.focused]));
      await H({ type: 'browserClose', key });
    }

    // ── Touch: nothing scrolls sideways for the 44 px areas of its small controls: the panel (also a narrow one on a
    //    tablet), idle and running, its "…" sheet, the run screen's Tree, Canvas and Detail ──
    for (const [q, w, h] of [['fx=r7-running&view=tree', 390, 844], ['fx=r7-running&view=tree', 360, 740], ['fx=idle', 390, 844], ['fx=idle', 360, 740], ['fx=r7-paused&case=crashed&view=tree', 390, 844],
      ['fx=r7-running&view=tree&w=360', 1280, 900], ['fx=r7-running&view=tree&w=640', 1280, 900], ['fx=idle&w=360', 1280, 900], ['fx=r7-running&view=canvas&w=460', 1280, 900],
      ['fx=r7-running&mode=run', 390, 844], ['fx=r7-running&mode=run', 360, 740], ['fx=r7-running&mode=run', 1280, 900], ['fx=r7-running&mode=run&caps=0', 390, 844]]) {
      key = 'bench-side';
      if (!(await open(key, q, w, h, true))) continue;
      const r = await evalJs(key, settle + SIDE_SCROLL + `
        const nap = (ms) => new Promise((r) => setTimeout(r, ms)), out = { coarse: matchMedia('(pointer: coarse)').matches }, all = '.fac-perm__cmd';
        const seen = (sel, t) => [...document.querySelectorAll(sel)].find((e) => e.checkVisibility() && (!t || t.test(e.getAttribute('aria-label') || e.title || e.textContent)));
        const see = (name) => { const s = sideScroll(all); if (s.length) out[name] = s; };
        see('first');
        const detail = seen('#run .ds-seg__item', /^Detail$/);
        if (${/mode=run/.test(q)}) { if (!detail) out.missing = 'Detail'; else { detail.click(); await nap(700); see('detail'); } }
        const more = seen('.term-head [data-action="ph-more"], .fac-run__ph button', /^More/);
        if (more) { more.click(); await nap(500); see('more'); }
        return out;
      `);
      ok(r.coarse && Object.keys(r).length === 1, `touch, ${w}: ${q} does not scroll sideways`, JSON.stringify(r));
      await H({ type: 'browserClose', key });
    }

    // ── The phone, 390 ──
    key = 'bench-phone';
    if (await open(key, 'fx=r7-running&view=tree', 390, 844, true)) {
      const r = await evalJs(key, settle + `
        const p = document.getElementById('factory-panel');
        const shown = (e) => !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().height > 0;
        return { dock: shown(p.querySelector('.fac-dock')), foot: shown(p.querySelector('.fac-bench__foot')), tiles: shown(p.querySelector('.fac-tiles')), rowH: Math.round(p.querySelector('.fac-wcard .ds-card__row').getBoundingClientRect().height), over: document.documentElement.scrollWidth > innerWidth + 1 };
      `);
      ok(r.dock && !r.foot && !r.tiles && r.rowH >= 52 && !r.over, 'the phone: the dock to the Director, no foot or tiles (in the "…"), rows 52, nothing wider than the phone', JSON.stringify(r));
      await shot(key, 'bench-phone-390');
      const s = await evalJs(key, `
        document.querySelector('.term-head [data-action="ph-more"]').click(); await new Promise((r) => setTimeout(r, 400));
        const sh = document.getElementById('hx-more');
        return { open: sh && sh.classList.contains('is-open'), rows: sh ? [...sh.querySelectorAll('.ds-sheet__row, .ds-sheet__info')].map((x) => x.textContent.trim()) : [] };
      `);
      const order = ['Tree', 'Canvas', 'Run detail', 'Pause', 'Pin size and position', 'Full screen', 'Split right', 'Split down', 'Move left', 'Move right', 'Stop', 'Close panel'];
      ok(s.open && /Time/.test(s.rows[0] || '') && JSON.stringify(s.rows.slice(1)) === JSON.stringify(order), 'the phone\'s "…" in O5\'s order: the figures, Tree and Canvas, Run detail, Pause; the panel\'s rows; Stop last, then Close (no Open in Factories, which is Run detail)', JSON.stringify(s.rows));
      await shot(key, 'bench-phone-sheet-390');
      await H({ type: 'browserClose', key });
    }
    if (shots) {
      key = 'bench-phone-idle';
      if (await open(key, 'fx=idle', 390, 844, true)) { await evalJs(key, settle); await shot(key, 'bench-idle-390'); await H({ type: 'browserClose', key }); }
    }

    // ── The run screen: the Director's chat docked at the right, its band ──
    key = 'bench-run';
    if (await open(key, 'fx=r7-running&mode=run', 1920)) {
      const r = await evalJs(key, settle + 'await new Promise((r) => setTimeout(r, 600));' + `
        const aside = document.querySelector('.fac-dchat');
        const band = aside && aside.querySelector('.cc-band');
        const w = aside && Math.round(aside.getBoundingClientRect().width);
        return { w, chat: !!(aside && aside.querySelector('.cc-entry')), band: band ? [...band.querySelectorAll('[data-fac-key]')].map((c) => c.getAttribute('data-fac-key')) : null, hidden: band && band.hidden,
          head: aside && aside.querySelector('.ds-ph') ? aside.querySelector('.ds-ph').textContent.replace(/\\s+/g, ' ').trim() : '' };
      `);
      ok(!r.thrown && r.w === 420 && r.chat, 'the run screen: the Director\'s chat docked at the right, 420 wide', JSON.stringify(r));
      ok(r.band && r.band.length === 2 && !r.hidden, 'the chat\'s band holds the factory\'s cards: the permission and the ask', JSON.stringify(r.band));
      await shot(key, 'bench-run-1920');
      const a = await evalJs(key, `
        document.querySelector('.fac-dchat .cc-band .fac-ask .cc-q__pick').click(); await new Promise((r) => setTimeout(r, 150));
        return window.__POSTS;
      `);
      const ask = (a || []).find((p) => p.body && p.body.action === 'ask');
      ok(ask && ask.body.id === 'run_r7' && ask.body.tokenId === 't9' && ask.body.replyId === 'r1', 'a reply in the band posts { action: ask, id, tokenId, replyId }', JSON.stringify(a));
      const errs = await errorsOf(key);
      ok(errs.length === 0, 'the run screen: no console error', errs.join('\n'));
      await H({ type: 'browserClose', key });
    }
    key = 'bench-run-phone';
    if (await open(key, 'fx=r7-running&mode=run', 390, 844, true)) {
      const r = await evalJs(key, settle + `
        const host = document.getElementById('run');
        return { ph: !!host.querySelector('.fac-run__ph'), seg: [...host.querySelectorAll('.fac-run__seg .ds-seg__item')].map((b) => b.textContent), card: !!host.querySelector('.fac-wcard'), dock: !!host.querySelector('.fac-dock'), over: document.documentElement.scrollWidth > innerWidth + 1 };
      `);
      ok(r.ph && JSON.stringify(r.seg) === '["Live","Detail"]' && r.card && r.dock && !r.over, 'the phone\'s run: its header, Live | Detail, the Waiting card, the dock', JSON.stringify(r));
      await shot(key, 'bench-run-390');
      // The phone's Canvas: the viewer's drawer overlays, so the canvas takes the body's whole height.
      const c = await evalJs(key, `
        const host = document.getElementById('run');
        const more = [...host.querySelectorAll('button')].find((x) => /^More/.test(x.getAttribute('aria-label') || x.title || ''));
        if (more) more.click(); await new Promise((r) => setTimeout(r, 400));
        const row = [...document.querySelectorAll('.ds-sheet__row, .ds-mi')].find((x) => x.offsetParent && x.textContent.trim() === 'Canvas');
        if (row) row.click();
        ` + settle + `
        if (!row) return { more: !!more, rows: [...document.querySelectorAll('.ds-sheet__row, .ds-mi')].filter((x) => x.offsetParent).map((x) => x.textContent.trim()) };
        const body = document.querySelector('.fac-run__pbody--canvas'); const cv = body && body.querySelector('.ff-canvas');
        const line = body && body.querySelector('.fac-waitline');
        return { body: body ? Math.round(body.getBoundingClientRect().height) : 0, canvas: cv ? Math.round(cv.getBoundingClientRect().height) : 0, line: line ? Math.round(line.getBoundingClientRect().height) : 0 };
      `);
      ok(c.canvas > 0 && c.canvas >= c.body - c.line - 2, 'the phone\'s Canvas fills the body under its wait line (no empty half)', JSON.stringify(c));
      await shot(key, 'bench-run-canvas-390');
      await H({ type: 'browserClose', key });
    }

    // ── UAT round 2 ──
    // F205: from the first frame to the last, the run screen's pieces are where they end up, or not drawn.
    key = 'bench-frames';
    if (await open(key, 'fx=r7-running&mode=run', 1920)) {
      const r = await evalJs(key, 'await new Promise((r) => setTimeout(r, 2500)); return { frames: window.__FRAMES.map((f) => JSON.parse(f)) };');
      const fr = r.frames || [];
      const last = fr[fr.length - 1] || {};
      const inside = (a, b) => !a || !b || (a[0] >= b[0] - 1 && a[1] >= b[1] - 1 && a[2] <= b[2] + 1 && a[3] <= b[3] + 1);
      const bad = fr.filter((f) => (f.chat && f.chat[2] - f.chat[0] !== 420) || (f.chat && f.canvas && f.chat[0] < f.canvas[2] - 1) || !inside(f.zoom, f.canvas) || !inside(f.legend, f.canvas) || (f.bar && f.canvas && f.canvas[1] < f.bar[3] - 1) || !inside(f.seg, f.bar) || (f.bar && f.bar[2] - f.bar[0] !== 1920));
      ok(fr.length > 1 && last.chat && last.canvas && last.zoom && bad.length === 0, 'the run screen opens with no frame out of place: the chat 420 at the right or not there, the zoom and the legend in the canvas, the bar whole (F205)', JSON.stringify(r.thrown || { n: fr.length, last, bad: bad.slice(0, 4) }));
      await H({ type: 'browserClose', key });
    }

    // F207: a crashed run offers Recover alone, also when it was paused before.
    for (const [w, h, mode] of [[1920, 1000, 'panel'], [390, 844, 'panel'], [390, 844, 'run']]) {
      key = 'bench-crashed-' + mode + w;
      if (!(await open(key, 'fx=r7-paused&case=crashed&view=tree&mode=' + mode, w, h, w === 390))) continue;
      const r = await evalJs(key, settle + `
        if (${w === 1920}) return { rows: [...document.querySelectorAll('.fac-bench__foot .ds-btn')].filter((b) => b.offsetParent).map((b) => b.textContent.trim()) };
        const more = document.querySelector('.term-head [data-action="ph-more"]') || [...document.querySelectorAll('#run button')].find((x) => /^More/.test(x.getAttribute('aria-label') || ''));
        more.click(); await new Promise((r) => setTimeout(r, 400));
        const rows = [...document.querySelectorAll('.ds-sheet__row')].filter((x) => x.offsetParent);
        const words = rows.map((x) => x.textContent.trim());
        return { rows: words };
      `);
      await shot(key, 'r6-crashed-' + mode + '-' + w);
      ok(r.rows && r.rows.includes('Recover') && r.rows.includes('Stop') && !r.rows.some((x) => /^(Resume|Pause|Let it carry on)$/.test(x)), 'a crashed run that was paused offers Recover, not Resume: the ' + (mode === 'run' ? 'run screen\'s sheet' : w === 1920 ? 'panel\'s foot' : 'panel\'s sheet') + ' at ' + w + ' (F207)', JSON.stringify(r));
      const p = await evalJs(key, `
        const b = [...document.querySelectorAll('.fac-bench__foot .ds-btn, .ds-sheet__row')].find((x) => x.offsetParent && x.textContent.trim() === 'Recover');
        b.click(); await new Promise((r) => setTimeout(r, 500));
        const go = [...document.querySelectorAll('.fac-pause .ds-btn')].find((x) => x.offsetParent && x.textContent.trim() === 'Recover');
        if (!go) return { none: true };
        go.click(); await new Promise((r) => setTimeout(r, 200));
        return { sent: window.__POSTS.map((x) => x.body.action) };
      `);
      ok(p.sent && p.sent.join() === 'recover', 'and its Recover asks for a note and recovers, at ' + w + ' (' + mode + ')', JSON.stringify(p));
      await H({ type: 'browserClose', key });
    }

    // F232: a crashed run says Crashed, not Paused, and offers only its Recover; a stopped one offers nothing.
    for (const [q, w, h, mode] of [['crashed', 1920, 1000, 'panel'], ['crashed', 390, 844, 'panel'], ['crashed', 390, 844, 'run'], ['stopped', 390, 844, 'run'], ['stopped', 1920, 1000, 'run']]) {
      key = 'bench-over-' + q + mode + w;
      if (!(await open(key, 'fx=' + (q === 'crashed' ? 'r7-paused' : 'r7-running') + '&case=' + q + '&view=tree&mode=' + mode + (w === 390 ? '&cap=1' : ''), w, h, w === 390))) continue;
      const r = await evalJs(key, settle + `
        const at = document.getElementById(${JSON.stringify(mode)} === 'run' ? 'run' : 'factory-panel'), seen = (e) => e.checkVisibility();
        const btns = [...at.querySelectorAll('button')].filter(seen).map((b) => b.textContent.trim()).filter(Boolean);
        const out = { text: at.innerText, btns, waits: at.querySelectorAll('.fac-waitc').length, cards: at.querySelectorAll('.fac-dchat [data-fac-key]').length };
        const more = [...at.querySelectorAll('button')].find((x) => /^More/.test(x.getAttribute('aria-label') || '') && seen(x));
        if (${mode === 'run' && w === 390}) { more.click(); await new Promise((r) => setTimeout(r, 400)); out.sheet = [...document.querySelectorAll('.ds-sheet__row')].filter(seen).map((x) => x.textContent.trim()); window.CrundiDS.closeSheet(); }
        return out;
      `);
      await shot(key, 'r8-' + q + '-' + mode + '-' + w);
      const words = (r.btns || []).join('|');
      ok(!r.thrown && r.waits === 0 && !/End the wait|Resume|Allow|Let it carry on|Treat as/.test(words), 'a ' + q + ' run offers no answer, no "End the wait now" and no Resume (' + mode + ', ' + w + ', F232)', JSON.stringify(r.thrown || r.btns));
      if (q === 'crashed') ok(/(^|\n)Crashed(\n|$)/.test(r.text) && !/Paused/.test(r.text) && /Recover/.test(words + (r.sheet || []).join('|')), 'it says Crashed, not Paused, and has its Recover (' + mode + ', ' + w + ')', r.text);
      else ok((!r.sheet || !/Stop|Pause|Resume|Recover/.test(r.sheet.join('|'))) && r.cards === 0, 'nor a Stop in its "…", nor a card in the Director\'s chat (' + w + ')', JSON.stringify([r.sheet, r.cards]));
      await H({ type: 'browserClose', key });
    }

    // F223: what changed while the run screen was hidden is read when it shows, whatever the status: on the desktop, the
    // phone's Canvas and the phone's Detail.
    // The fixture's run also waits on the person, so once it moves again its word is "Waiting on you" (F240).
    for (const [w, h, form] of [[1920, 1000, 'desktop'], [390, 844, 'canvas'], [390, 844, 'detail']]) {
      for (const [from, to, said] of [['finishing', 'merged', 'Merged'], ['crashed', 'recovered', 'Waiting on you'], ['paused', 'resumed', 'Waiting on you'], ['finishing', 'discarded', 'Discarded']]) {
        key = 'bench-stale-' + form + to;
        const q = 'fx=' + (from === 'finishing' ? 'r7-running' : 'r7-paused') + '&case=' + from + '&mode=run' + (form === 'canvas' ? '&pv=canvas' : '');
        if (!(await open(key, q, w, h, w === 390))) continue;
        const r = await evalJs(key, settle + `
          const host = document.getElementById('run'), wait = (ms) => new Promise((r) => setTimeout(r, ms)), R = window.__DATA.run;
          if (${form === 'detail'}) { [...document.querySelectorAll('.fac-run__seg .ds-seg__item')].find((b) => b.textContent === 'Detail').click(); await wait(700); }
          const word = () => { const e = document.querySelector('.ff-runstate'); return e ? e.textContent : ''; };
          const picks = () => [...host.querySelectorAll('.ff-host button')].filter((b) => b.checkVisibility() && /^(Merge into|Keep the branch|Discard)/.test(b.textContent)).length;
          const was = { word: word(), picks: picks() };
          host.style.display = 'none'; await wait(100);
          delete R.paused; delete R.crash;
          if (${to === 'merged' || to === 'discarded'}) { R.status = 'finished'; R.outcome = { how: ${JSON.stringify(to)}, commit: 'abc1234' }; if (R.view) R.view.waiting = []; } else R.status = 'running';
          window.CrundiFactories.runEvent({ id: 'run_r7' }); await wait(200);
          const ev0 = window.__EVGETS, hidden = window.__GETS;
          host.style.display = ''; await wait(500);
          const back = { word: word(), picks: picks(), ev: window.__EVGETS - ev0 };
          host.style.display = 'none'; await wait(100); const ev1 = window.__EVGETS; host.style.display = ''; await wait(400);
          return { was, back, again: window.__EVGETS - ev1 };
        `);
        ok(!r.thrown && r.back.ev >= 1 && (form !== 'desktop' || (r.back.word.startsWith(said) && r.was.word !== r.back.word)) && (form !== 'detail' || (from !== 'finishing' ? true : r.was.picks > 0) && (R_OVER.has(to) ? r.back.picks === 0 : true)),
          from + ', hidden, ' + to + ', shown: the live view is read again (' + form + ', F223)', JSON.stringify(r));
        if (R_OVER.has(to)) ok(r.again === 0, 'and once only: shown again with nothing new, a run that is over is not read', JSON.stringify(r));
        await H({ type: 'browserClose', key });
      }
    }

    // F227: a live view that cannot draw the run leaves the Director's chat in the run screen's own column.
    for (const [q, what] of [['fail=factory-runs/events', 'its events do not load'], ['noevents=1', 'it has no events yet'], ['badrun=1', 'its events cannot be drawn']]) {
      key = 'bench-nodraw-' + what.length;
      if (!(await open(key, 'fx=r7-running&mode=run&' + q, 1920))) continue;
      const r = await evalJs(key, settle + `
        const wait = (ms) => new Promise((r) => setTimeout(r, ms)), shown = () => { const c = document.querySelector('.fac-dchat').getBoundingClientRect(), b = document.querySelector('.fac-run__reopen'); return { w: Math.round(c.width), right: Math.round(c.right), reopen: b.checkVisibility(), cols: getComputedStyle(document.querySelector('.fac-run__work')).gridTemplateColumns.split(' ').length }; };
        const open = shown(); window.__VIEW.showChat(false); await wait(100); const shut = shown();
        document.querySelector('.fac-run__reopen').click(); await wait(100);
        return { open, shut, again: shown() };
      `);
      await shot(key, 'r8-nodraw-' + what.length + '-1920');
      Object.assign(r, await evalJs(key, `
        const wait = (ms) => new Promise((r) => setTimeout(r, ms)), shown = () => { const c = document.querySelector('.fac-dchat').getBoundingClientRect(); return { w: Math.round(c.width), cols: getComputedStyle(document.querySelector('.fac-run__work')).gridTemplateColumns.split(' ').length }; };
        window.__MEND = true; window.__DATA.events = window.__EVENTS_OK; window.CrundiFactories.runEvent({ id: 'run_r7' }); await wait(700);
        return { mended: shown(), inView: !!document.querySelector('.ff-chatcol .fac-dchat') };
      `));
      ok(!r.thrown && r.open.w === 420 && r.open.right === 1920 && !r.open.reopen && r.shut.w === 0 && r.shut.reopen && r.again.w === 420, 'the live view cannot draw the run (' + what + '): the Director\'s chat is there, closes and comes back (F227)', JSON.stringify(r));
      if (!/badrun/.test(q)) ok(r.inView && r.mended.w === 420 && r.mended.cols === 1, 'and once it draws, it takes the chat as ever', JSON.stringify(r));
      await H({ type: 'browserClose', key });
    }

    // A long factory name gives way; the short id and "Director" are whole.
    for (const [q, w, h] of [['mode=run', 1920, 1000], ['mode=run', 390, 844], ['mode=run', 360, 740], ['view=tree', 390, 844], ['view=tree', 1920, 1000]]) {
      key = 'bench-long-' + w + q.length;
      if (!(await open(key, 'fx=r7-running&long=1&' + q, w, h, w < 641))) continue;
      const r = await evalJs(key, settle + `
        const ids = [...document.querySelectorAll('.fac-idk')].filter((e) => e.checkVisibility()), box = (e) => e.getBoundingClientRect();
        const whole = (e) => { let r = box(e).right; for (let p = e.parentElement; p; p = p.parentElement) if (getComputedStyle(p).overflow !== 'visible' && box(p).right < r - 0.6) return false; return e.scrollWidth <= e.clientWidth + 1; };
        const d = document.querySelector('.fac-dchat .ds-ph__title');
        return { ids: ids.map((e) => [e.textContent.trim(), whole(e), e.previousElementSibling.scrollWidth > e.previousElementSibling.clientWidth]), dir: d ? [d.textContent, d.scrollWidth <= d.clientWidth] : null };
      `);
      await shot(key, 'r8-long-' + (q === 'mode=run' ? 'run' : 'panel') + '-' + w);
      ok(!r.thrown && r.ids.length > 0 && r.ids.every((x) => /r7$/.test(x[0]) && x[1] && x[2]) && (!r.dir || r.dir[1]), 'a very long factory name is what is cut: the short id' + (r.dir ? ' and "Director" are' : ' is') + ' whole (' + q + ', ' + w + ')', JSON.stringify(r));
      await H({ type: 'browserClose', key });
    }

    // F88: the header's word "Factory" is whole or gone, never cut; at 458 it is gone.
    key = 'bench-word';
    if (await open(key, 'fx=r7-running&view=tree', 1920)) {
      const r = await evalJs(key, settle + `
        const cell = document.querySelector('.term-cell'), w = document.querySelector('.fac-ph-word'), out = [];
        for (let i = 340; i <= 700; i += 2) { cell.style.width = i + 'px'; if (w.offsetParent && w.scrollWidth > w.clientWidth) out.push(i); }
        cell.style.width = '458px';
        await new Promise((r) => setTimeout(r, 100));
        const run = document.querySelector('.fac-ph-run');
        return { cut: out, at458: !!w.offsetParent, run: run.textContent, runCut: run.scrollWidth > run.clientWidth, head: document.querySelector('.term-head').clientWidth };
      `);
      ok(!r.thrown && r.cut.length === 0 && r.at458 === false && !r.runCut, 'the panel\'s header never cuts "Factory", from 340 to 700 wide; at 458 the word is gone and the run\'s name is whole (F88)', JSON.stringify(r));
      await shot(key, 'r6-bench-header-458');
      await H({ type: 'browserClose', key });
    }

    // F209's rule in the panel and on the phone's run screen: the header's dot pulses only while somebody works.
    for (const [q, live] of [['wait', false], ['work', true]]) {
      for (const [w, h, mode] of [[1920, 1000, 'panel'], [390, 844, 'run']]) {
        key = 'bench-dot-' + q + w;
        if (!(await open(key, 'fx=r7-running&view=tree&case=' + q + '&mode=' + mode, w, h, w === 390))) continue;
        const r = await evalJs(key, settle + `const d = document.querySelector('.ds-ph__state .ds-dot'); return { live: d.classList.contains('is-live'), ok: d.classList.contains('ds-dot--ok'), time: !!document.querySelector('.ds-ph__state .ds-mono') };`);
        ok(r.live === live && r.ok && r.time, (live ? 'somebody works: the header\'s dot pulses' : 'a run that only waits: its header\'s dot is green and still, its time still counts') + ' (' + mode + ', ' + w + ')', JSON.stringify(r));
        await H({ type: 'browserClose', key });
      }
    }

    // F240: a run that waits on the person is --warn and still in the header, also while somebody works and its clock runs.
    for (const [w, h, mode] of [[1920, 1000, 'panel'], [390, 844, 'run']]) {
      key = 'bench-dot-asked' + w;
      if (!(await open(key, 'fx=r7-running&view=tree&mode=' + mode, w, h, w === 390))) continue;
      const r = await evalJs(key, settle + `const d = document.querySelector('.ds-ph__state .ds-dot'); return { asks: (window.__DATA.run.view.waiting || []).length, live: d.classList.contains('is-live'), warn: d.classList.contains('ds-dot--warn'), time: !!document.querySelector('.ds-ph__state .ds-mono') };`);
      ok(r.asks > 0 && r.warn && !r.live && r.time, 'a run that waits on you: its header\'s dot is amber and still, its time counts (' + mode + ', ' + w + ')', JSON.stringify(r));
      await H({ type: 'browserClose', key });
    }

    // F240: finished, its clock stopped, waiting for Merge, Keep or Discard: amber too on the phone's page.
    key = 'bench-dot-finished';
    if (await open(key, 'fx=branched-finished&mode=run', 390, 844, true)) {
      const r = await evalJs(key, settle + `const d = document.querySelector('.ds-ph__state .ds-dot'); return { asks: (window.__DATA.run.view.waiting || []).length, status: window.__DATA.run.status, warn: !!d && d.classList.contains('ds-dot--warn') };`);
      ok(r.asks > 0 && r.warn, 'a finished run that waits for your decision: its header\'s dot is amber (run, 390)', JSON.stringify(r));
      await H({ type: 'browserClose', key });
    }

    // F103: the run screen's minute refetch passes while it is hidden, and is armed again when it shows.
    key = 'bench-rearm';
    if (await open(key, 'fx=r7-running&mode=run', 1920)) {
      const r = await evalJs(key, settle + `
        const host = document.getElementById('run'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const armed = window.__SAFE.length, g0 = window.__GETS;
        host.style.display = 'none'; await wait(100);
        window.__SAFE.slice(-1)[0](); await wait(200);
        const hidden = { gets: window.__GETS - g0, armed: window.__SAFE.length - armed };
        window.CrundiFactories.runEvent({ id: 'run_r7' }); await wait(200);
        const event = window.__GETS - g0;
        host.style.display = ''; await wait(400);
        return { armed, hidden, event, shown: { gets: window.__GETS - g0, armed: window.__SAFE.length - armed } };
      `);
      ok(r.armed >= 1 && r.hidden && r.hidden.gets === 0 && r.hidden.armed === 0 && r.event === 0, 'hidden, the run screen reads nothing: not at its minute, nor at an event', JSON.stringify(r));
      ok(r.shown && r.shown.gets >= 1 && r.shown.armed >= 1, 'shown again, it reads what came and its minute is armed again (F103)', JSON.stringify(r));
      await H({ type: 'browserClose', key });
    }

    // F187: the item was answered before its run was opened at it. A card that comes later does not take the focus.
    key = 'bench-focus';
    if (await open(key, 'fx=r7-running&mode=run&case=answered', 1920)) {
      const r = await evalJs(key, settle + `
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        window.__VIEW.showChat(false);
        window.CrundiFactoryBench.openRunAt(window.__CTX, 'run_r7', { id: 'p7' }); await wait(100);
        document.activeElement && document.activeElement.blur();
        window.__DATA.run.view.waiting = window.__WAITING;
        window.CrundiFactories.runEvent({ id: 'run_r7' }); await wait(400);
        const work = document.querySelector('.fac-run__work'), chat = document.querySelector('.fac-dchat');
        const later = { cards: chat.querySelectorAll('[data-fac-key]').length, open: !work.classList.contains('fac-run__work--nochat'), inCard: !!(document.activeElement && document.activeElement.closest('[data-fac-key]')) };
        window.CrundiFactoryBench.openRunAt(window.__CTX, 'run_r7', { id: 'p7' }); await wait(200);
        return { later, asked: { open: !work.classList.contains('fac-run__work--nochat'), inCard: !!(document.activeElement && document.activeElement.closest('[data-fac-key]')) } };
      `);
      ok(r.later && r.later.cards > 0 && !r.later.open && !r.later.inCard, 'an answered item\'s place is forgotten: a later card opens no chat and takes no focus (F187)', JSON.stringify(r));
      ok(r.asked && r.asked.open && r.asked.inCard, 'and opened at a card that waits, the chat shows with the focus in it', JSON.stringify(r));
      await H({ type: 'browserClose', key });
    }
    key = 'bench-focus-fresh';
    if (await open(key, 'fx=r7-running&mode=run&focus=p7', 1920)) {
      const r = await evalJs(key, settle + `await new Promise((r) => setTimeout(r, 1200)); const c = document.activeElement && document.activeElement.closest('[data-fac-key]'); return { card: c && c.getAttribute('data-fac-key') };`);
      ok(r.card === 'p:p7', 'a run opened from a wait line has the focus in its card, once the chat is drawn', JSON.stringify(r));
      await H({ type: 'browserClose', key });
    }

    // F214: an older server's run on the phone: one Live | Detail, the question it waits on, and its controls.
    key = 'bench-old-phone';
    if (await open(key, 'fx=r7-running&mode=run&caps=0', 390, 844, true)) {
      const r = await evalJs(key, settle + 'await new Promise((r) => setTimeout(r, 800));' + `
        const host = document.getElementById('run');
        const segs = [...host.querySelectorAll('.ds-seg')].filter((s) => s.offsetParent && /^Live\\s*Detail$/.test(s.textContent.trim())).length;
        const body = host.querySelector('.fac-run__pbody'), cv = host.querySelector('.ff-canvas'), line = host.querySelector('.fac-waitline');
        const out = { segs, title: host.querySelector('.ds-ph__title').textContent, line: line && line.offsetParent ? line.textContent : '', canvas: cv ? Math.round(cv.getBoundingClientRect().height) : 0, body: Math.round(body.getBoundingClientRect().height), over: document.documentElement.scrollWidth > innerWidth + 1 || (body.scrollWidth > body.clientWidth + 1 && getComputedStyle(body).overflowX !== 'hidden') };
        [...host.querySelectorAll('button')].find((x) => /^More/.test(x.getAttribute('aria-label') || '')).click(); await new Promise((r) => setTimeout(r, 400));
        out.rows = [...document.querySelectorAll('.ds-sheet__row')].filter((x) => x.offsetParent).map((x) => x.textContent.trim());
        window.CrundiDS.closeSheet(); await new Promise((r) => setTimeout(r, 500));
        return out;
      `);
      await shot(key, 'r6-oldserver-phone-run-390');
      ok(r.segs === 1 && r.canvas > 0 && r.canvas >= r.body - 42 && !r.over, 'an older server\'s run on the phone: one Live | Detail, the canvas under it (F214)', JSON.stringify(r));
      ok(r.line === 'Waiting for your answer: Designer chose blue. Keep it?' && r.rows && r.rows.join('|') === 'Live|Run detail|Pause|Stop' && !/,\s*$/.test(r.title), 'its question is said on the wait line, and Pause and Stop are in the "…"', JSON.stringify(r));
      const d = await evalJs(key, `
        [...document.querySelectorAll('.fac-run__seg .ds-seg__item')].find((b) => b.textContent === 'Detail').click();` + settle + `
        return { segs: [...document.querySelectorAll('#run .ds-seg')].filter((s) => s.offsetParent && /^Live\\s*Detail$/.test(s.textContent.trim())).length, detail: !!document.querySelector('.ff-viewer--detail') };
      `);
      ok(d.segs === 1 && d.detail, 'and one in its Detail', JSON.stringify(d));
      await H({ type: 'browserClose', key });
    }

    // F94 in the panel and the run screen: a request that failed says why, with Retry.
    key = 'bench-fail';
    if (await open(key, 'fx=idle&fail=factory-runs,factory-triggers', 1920)) {
      const r = await evalJs(key, settle + `
        const p = document.getElementById('factory-panel'), t0 = p.innerText;
        await new Promise((r) => setTimeout(r, 100));
        window.__MEND = true; p.querySelector('.fac-msg__act').click(); await new Promise((r) => setTimeout(r, 500));
        return { t0, after: p.innerText };
      `);
      ok(/Could not load the runs: The server is busy/.test(r.t0 || '') && !/Start a factory/.test(r.t0) && /Earlier runs/.test(r.after) && !/Could not load/.test(r.after), 'the panel: runs that did not load say so, with Retry, not "nothing runs" (F94)', JSON.stringify(r));
      await H({ type: 'browserClose', key });
    }
    key = 'bench-fail-trig';
    if (await open(key, 'fx=idle&fail=factory-triggers', 1920)) {
      const r = await evalJs(key, settle + `return { t: document.getElementById('factory-panel').innerText };`);
      ok(/Earlier runs/.test(r.t || '') && /Could not load the triggers: The server is busy/.test(r.t) && !/Start a factory at a time/.test(r.t), 'and its triggers the same', JSON.stringify(r));
      await H({ type: 'browserClose', key });
    }
    key = 'bench-fail-run';
    if (await open(key, 'fx=r7-running&mode=run&fail=factory-runs/get', 390, 844, true)) {
      const r = await evalJs(key, settle + `
        const h = document.getElementById('run'), t0 = h.innerText, bs = [...h.querySelectorAll('.ds-btn')].map((b) => b.textContent.trim());
        window.__MEND = true; h.querySelector('.fac-msg__act').click(); await new Promise((r) => setTimeout(r, 700));
        return { t0, bs, ok: !!h.querySelector('.fac-run__ph') };
      `);
      ok(/Could not load the run: The server is busy/.test(r.t0 || '') && r.bs.join('|') === 'Retry|Back' && r.ok, 'a run that did not load says why, with Retry and Back', JSON.stringify(r));
      await H({ type: 'browserClose', key });
    }
    // The phone's Canvas, once chosen, is there when a run is opened again.
    key = 'bench-canvas-kept';
    if (await open(key, 'fx=r7-running&mode=run&pv=canvas', 390, 844, true)) {
      const r = await evalJs(key, settle + `return { canvas: !!document.querySelector('.fac-run__pbody--canvas'), tree: !!document.querySelector('.fac-run__tree') };`);
      ok(r.canvas && !r.tree, 'the phone\'s Canvas, once chosen, is what the next run opens in', JSON.stringify(r));
      await H({ type: 'browserClose', key });
    }
    ok(/D\(\)\.elapsed\(ms\)/.test(SRC), 'every duration here is CrundiDS.elapsed (F194)');
  } finally {
    try { await headless.shutdown(); } catch { /* gone */ }
    server.close();
  }
}

try { rmSync(tmp, { recursive: true, force: true }); } catch { /* Windows may hold it */ }
console.log(failed ? `\n${failed} FAILED, ${passed} passed` : `\nAll ${passed} Factory panel checks passed.` + (noBrowser ? ' The browser checks were SKIPPED (no headless browser).' : ''));
process.exit(failed ? 1 : 0);
