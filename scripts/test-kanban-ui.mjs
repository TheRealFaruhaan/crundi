/**
 * The Kanban, web (docs/build/redesign-7.md 3.1): the board and list in src/webapp-html.js, drawn with the shared
 * components and src/design-system/kanban.css.
 *
 *   1. The source: the panel is inside the ds scope, the old kanban-card markup is gone, the live update (D9)
 *      follows the board wherever it is on screen.
 *   2. In a headless browser (skipped, loudly, when the machine has none), the whole page against a stub server
 *      that serves scripts/fixtures/factory-view/kanban-tasks.json as the board:
 *      - at 1920 and 1280 the columns sit side by side, 272 to 360 wide, 8 apart, Other last in --warn; a card shows
 *        its subtasks, done count, progress line (--ok when all done) and its run line (O3);
 *      - at 700 the columns stack as folding sections; at 390 (a phone, touch) List is the default;
 *      - nothing is wider than the window, and once drawn nothing animates and nothing changes while idle;
 *      - the toolbar folds by its own width: 480 (Trash, History, Media to icons), 360 (Board and List to icons),
 *        300 (Add task to its plus); Board|List is never cut, down to 320;
 *      - Move to moves the card (the POST is captured), the current column ticked; Edit saves; Trash restores;
 *        History lists; List groups by column, remembered per device;
 *      - a kanban event re-reads the board while it is on screen, and not when it is not.
 *
 * KANBAN_SERVE=<port> keeps the stub up (127.0.0.1 only) for a look in a browser, and runs no checks.
 * Windows-safe: files read are normalised \r\n -> \n; HOME and USERPROFILE point at a temp folder.
 */
import { readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'crundi-kanban-web-'));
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

// ─── 1. The source ───────────────────────────────────────────────────────
console.log('kanban (web): the source');
const HTML = read('src', 'webapp-html.js');
ok(/<div class="ds kanban-panel tab-panel" id="kanban-panel"/.test(HTML), 'the Kanban panel is inside the ds scope');
ok(!/class="kanban-card|'kanban-card'|\.kanban-card\b/.test(HTML), 'the old kanban-card markup and styles are gone');
ok(/es\.addEventListener\('kanban'[\s\S]{0,400}kanbanVisible\(\)/.test(HTML), 'the live update follows the board wherever it is on screen (D9)');
{
  const at = (name) => { const i = HTML.indexOf('function ' + name + '('); return i < 0 ? '' : HTML.slice(i, HTML.indexOf('\n    }\n', i)); };
  ok(/kanUnfoldAround\(card\);\s*flashEl\(card\)/.test(at('flashKanbanTarget')) && /kanUnfoldAround\(row\)/.test(at('flashKanbanTarget')) && /kanUnfoldAround\(target\);/.test(HTML),
    'Ctrl K, a mind map link and Cru\'s move unfold a folded column or group before they show the card (WS-40)');
  ok(/kanFold\.delete\(tg\.dataset\.kfold\);\s*kanFoldSave\(\);/.test(at('kanUnfoldAround')), 'the unfold is the person\'s own fold undone, and kept');
  const sub = at('kanStartSubtask');
  ok(/kanLayout = 'board'; toast\('Showing the board to add a subtask'\)/.test(sub) && !/localStorage|KAN_LAYOUT_KEY/.test(sub), 'Add subtask from the List says it shows the board, for this visit only (the List stays the saved layout) (WS-41)');
}
const CSS = read('src', 'design-system', 'kanban.css');
ok(!/@keyframes|animation\s*:/.test(CSS), 'kanban.css has no animation');

// ─── 2. In a browser ─────────────────────────────────────────────────────
console.log('kanban (web): in a browser');
const { SIDE_SCROLL } = await import('./side-scroll.mjs');
const headless = await import('../src/browser-headless.js');
// The browser is looked for with the real home folder (a Chrome in the home's puppeteer cache); CRUNDI_CHROME wins.
if (!process.env.CRUNDI_CHROME) {
  const home = process.env.HOME, profile = process.env.USERPROFILE;
  process.env.HOME = realHome || home;
  if (realUserProfile) process.env.USERPROFILE = realUserProfile;
  try { const found = headless.findChrome(); if (found) process.env.CRUNDI_CHROME = found; } finally { process.env.HOME = home; process.env.USERPROFILE = profile; }
}
const noBrowser = !headless.isSupported();
if (noBrowser) {
  console.log('  SKIP the browser checks: no headless browser on this machine (none on the system, in Crundi\'s data folder or in the home\'s puppeteer cache; set CRUNDI_CHROME). NOT verified here.');
} else {
  const { getWebappHtml } = await import('../src/webapp-html.js');
  const SP = await import('../src/style-page.js');
  const DSM = await import('../src/design-system.js');
  const main = getWebappHtml('', '1.0.0');
  const icons = SP.iconPathsFromPage(main.replace(/\r\n/g, '\n'));
  const iconsJs = DSM.iconsScript(icons);

  // The board: the fixture's cards (column -> status), with subtasks, one card in a column the board does not
  // have (Other), one deleted card and one deleted subtask, and two history rows.
  const FX = JSON.parse(read('scripts', 'fixtures', 'factory-view', 'kanban-tasks.json'));
  // k1's run, as the server's factory-view gives it (its short name and line come from the fixture, which test-factory-view.mjs keeps current).
  const K1RUN = FX.tasks.find((t) => t.id === 'k1').run;
  const K1RE = new RegExp('Factory ' + K1RUN.short + '(?![0-9a-z])');
  const iso = (ms) => new Date(ms).toISOString();
  const statusOf = (c) => (c === 'inprogress' ? 'in_progress' : c);
  const todo = (id, text, done, deleted) => ({ id, text, done: !!done, deleted: !!deleted, deletedAt: deleted ? iso(FX.now - 60000) : null });
  const extra = {
    k1: { description: 'Move the Kanban and Factory tabs onto the design system.', todos: [todo('t1', 'Board and list', true), todo('t2', 'Factories list'), todo('t3', 'Bench panel'), todo('t9', 'Old toolbar', false, true)] },
    k2: { todos: [todo('t4', 'Design system', true), todo('t5', 'Features that stay', true)] },
    k4: { description: 'Every new feature, one line each.' },
  };
  let board;
  const freshBoard = () => {
    const tasks = FX.tasks.map((t) => Object.assign({ id: t.id, title: t.title, description: '', status: statusOf(t.column), todos: [], deleted: false, createdAt: iso(FX.now), updatedAt: iso(FX.now) }, t.run ? { run: t.run } : {}, extra[t.id] || {}));
    tasks.push({ id: 'k5', title: 'Native browser: lower drawing lag', description: '', status: 'review', todos: [], deleted: false });
    const gone = { id: 'k6', title: 'Old spike: Slint renderer', description: '', status: 'backlog', todos: [], deleted: true, deletedAt: iso(FX.now - 120000) };
    return {
      statuses: ['backlog', 'todo', 'in_progress', 'done'],
      tasks: tasks.concat([gone]),
      deletedTasks: [gone],
      history: [
        // Oldest first, as the server keeps it; the page shows the newest first.
        { id: 'h2', ts: iso(FX.now - 60000), action: 'task.add', message: 'Added task "Write the release notes"', taskId: 'k4' },
        { id: 'h1', ts: iso(FX.now - 30000), action: 'task.move', message: 'Moved task "Docs sweep" to done', taskId: 'k2' },
      ],
    };
  };
  board = freshBoard();
  const posts = [];
  let kanbanGets = 0;
  const streams = new Set();
  const project = { alias: 'demo', path: join(tmp, 'demo'), name: 'demo', icon: '' };

  const server = createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const p = u.pathname;
    const json = (o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (p === '/') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(main); }
    // Signed in before the page loads: a token, the project, and (?layout=) the device's layout.
    if (p === '/seed') {
      const lay = u.searchParams.get('layout');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end('<!DOCTYPE html><script>localStorage.clear();localStorage.setItem("crundi_token","tok");localStorage.setItem("crundi_refresh","ref");localStorage.setItem("crundi_last_project","demo");'
        + (lay ? 'localStorage.setItem("crundi_kanban_layout",' + JSON.stringify(lay) + ');' : '') + 'location.replace("/");</script>');
    }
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
      res.write('event: state\ndata: ' + JSON.stringify({ role: 'owner', projects: [project], terminals: [], services: [] }) + '\n\n');
      streams.add(res);
      req.on('close', () => streams.delete(res));
      return;
    }
    if (p === '/api/kanban' && req.method === 'GET') { kanbanGets++; return json({ ok: true, board: Object.assign({}, board, { tasks: u.searchParams.get('includeDeleted') ? board.tasks : board.tasks.filter((t) => !t.deleted) }) }); }
    if (p === '/api/kanban' && req.method === 'POST') {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        let b = {}; try { b = JSON.parse(body); } catch { /* none */ }
        posts.push(b);
        const t = board.tasks.find((x) => x.id === b.taskId);
        if (b.action === 'moveTask' && t) t.status = b.status;
        if (b.action === 'updateTask' && t) { if (b.title !== undefined) t.title = b.title; if (b.description !== undefined) t.description = b.description; }
        if (b.action === 'restoreTask' && t) { t.deleted = false; board.deletedTasks = board.deletedTasks.filter((x) => x.id !== t.id); }
        json({ ok: true, task: t || null });
      });
      return;
    }
    if (p === '/api/status') return json({ uptime: '1m', projectCount: 1 });
    if (p === '/api/projects' || p === '/api/state') return json({ projects: [project] });
    if (p === '/api/handshake') return json({ ok: true, server: { version: '1.0.0', capabilities: ['handshake', 'kanban-card-run'] } });
    if (p === '/api/whatsnew') return json({ ok: true, steps: [] });
    if (p === '/api/media/list') return json({ ok: true, items: [] });
    if (p.startsWith('/api/')) return json({ ok: true });
    res.writeHead(404); res.end('');
  });
  const servePort = Number(process.env.KANBAN_SERVE) || 0;
  await new Promise((r) => server.listen(servePort, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  if (servePort) { console.log('  serving ' + base + '/seed (then the Kanban tab); stop it with its PID'); await new Promise(() => {}); }
  const sse = (event, data) => { for (const s of streams) s.write('event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n'); };

  const H = (msg) => headless.handle(msg);
  const evalJs = async (key, code) => {
    const r = await H({ type: 'browserEval', key, code: '(async () => { try { return JSON.stringify(await (async () => {' + code + '})()); } catch (e) { return JSON.stringify({ thrown: String(e && e.stack || e) }); } })()' }).catch((e) => ({ ok: false, error: e.message }));
    if (!r.ok) return { thrown: r.error };
    try { return JSON.parse(r.result); } catch { return { thrown: 'unreadable: ' + r.result }; }
  };
  const wait = 'const wait = async (f, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = f(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } return null; };'
    + 'const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));';
  // Opens the page signed in, goes to the Kanban tab and waits for the board (or the list).
  const openKanban = async (key, width, height, mobile, layout) => {
    const o = await H({ type: 'browserOpen', key, url: base + '/seed' + (layout ? '?layout=' + layout : ''), width, height, mobile: !!mobile, dpr: 1 });
    if (!o.ok) return { thrown: o.error };
    return evalJs(key, wait + `
      await wait(() => document.querySelector('#shl-proj') && /demo/i.test(document.querySelector('#shl-proj').textContent));
      document.querySelector('.tab-btn[data-tab="kanban"]').click();
      const got = await wait(() => document.querySelector('#kanban-panel .kan-board, #kanban-panel .kan-list'));
      await frames(); await new Promise((r) => setTimeout(r, 300));
      return { got: !!got, view: got ? (got.classList.contains('kan-board') ? 'board' : 'list') : null, text: got ? '' : document.querySelector('#kanban-panel').textContent.slice(0, 200) };
    `);
  };
  const errorsOf = async (key) => {
    const r = await H({ type: 'browserConsole', key });
    return (r.logs || []).filter((l) => /error/i.test(l.type || l.level || '') || /Uncaught|TypeError|ReferenceError/.test(l.text || ''))
      .map((l) => l.text || JSON.stringify(l))
      // The stub answers what the Kanban needs; the rest of the page asks for more than it is given.
      .filter((t) => /kan|Kanban/.test(t));
  };
  const idle = `
    await new Promise((r) => setTimeout(r, 400));
    let changes = 0; const mo = new MutationObserver((l) => { changes += l.length; });
    const kp = document.getElementById('kanban-panel');
    mo.observe(kp, { subtree: true, childList: true, characterData: true, attributes: true });
    await new Promise((r) => setTimeout(r, 1200)); mo.disconnect();
    const anims = document.getAnimations().filter((a) => { const t = a.effect && a.effect.target; return t && t.closest && t.closest('#kanban-panel'); });
    return { anims: anims.length, all: document.getAnimations().length, changes };
  `;

  try {
    // ── The board at 1920 and 1280 ──
    for (const [w, h] of [[1920, 1080], [1280, 900]]) {
      const key = 'kan-' + w;
      board = freshBoard();
      let r = await openKanban(key, w, h, false, 'board');
      ok(r.got && r.view === 'board', `${w}: the board is drawn`, JSON.stringify(r));
      if (!r.got) continue;
      r = await evalJs(key, `
        const cols = [...document.querySelectorAll('#kanban-panel .kan-col')].filter((c) => !c.hidden);
        const rects = cols.map((c) => c.getBoundingClientRect());
        const heads = cols.map((c) => c.querySelector('.ds-sect__t').textContent);
        const other = cols[cols.length - 1].querySelector('.kan-col__h--other');
        const gaps = rects.slice(1).map((rc, i) => Math.round(rc.left - rects[i].right));
        const k1 = document.querySelector('.kan-card[data-ktask="k1"]');
        const k2 = document.querySelector('.kan-card[data-ktask="k2"]');
        const run = k1 && k1.querySelector('.kan-run');
        return {
          heads, widths: rects.map((rc) => Math.round(rc.width)), gaps, same: new Set(rects.map((rc) => Math.round(rc.top))).size,
          otherWarn: !!other && getComputedStyle(other.querySelector('.ds-sect__t') || other).color,
          warn: getComputedStyle(document.querySelector('#kanban-panel')).getPropertyValue('--warn').trim(),
          stacked: document.querySelector('.kan-root').classList.contains('kan-root--stack'),
          subs: k1 ? k1.querySelectorAll('.kan-sub:not(.kan-sub--new)').length : -1,
          count: k1 && k1.querySelector('.kan-meta').textContent.replace(/\\s+/g, ' ').trim(),
          mlineOk: k1 && k1.querySelector('.ds-mline').classList.contains('ds-mline--ok'),
          k2Ok: k2 && k2.querySelector('.ds-mline').classList.contains('ds-mline--ok'),
          run: run && run.textContent.replace(/\\s+/g, ' ').trim(),
          runDot: run && !!run.querySelector('.ds-dot'),
          // Every card with a run: its meta row is one line, the run's words cut, and "…" its last item (WS-5).
          metas: [...document.querySelectorAll('.kan-card')].filter((c) => c.querySelector('.kan-run')).map((c) => {
            const m = c.querySelector('.kan-meta'), kids = [...m.children].filter((x) => x.offsetWidth > 0);
            const tops = new Set(kids.map((x) => Math.round(x.getBoundingClientRect().top + x.getBoundingClientRect().height / 2)));
            const l = c.querySelector('.kan-run__l');
            return { one: tops.size === 1, lastMore: !!kids[kids.length - 1] && (kids[kids.length - 1].matches('[data-kmore], .ds-ib, .kan-card__addsub') || /…|more/i.test(kids[kids.length - 1].getAttribute('aria-label') || '')),
              cut: !l || getComputedStyle(l).textOverflow === 'ellipsis', tone: l ? [...l.classList].join(' ') : '', color: l ? getComputedStyle(l).color : '' };
          }),
          t2: getComputedStyle(document.querySelector('#kanban-panel')).getPropertyValue('--t2').trim(),
          bad: getComputedStyle(document.querySelector('#kanban-panel')).getPropertyValue('--bad').trim(),
          slot: document.querySelectorAll('.kan-col .kan-slot').length,
          over: document.documentElement.scrollWidth > innerWidth + 1,
          wide: [...document.querySelectorAll('.kan-bar__w')].filter((b) => b.offsetWidth > 0).length,
        };
      `);
      ok(JSON.stringify(r.heads) === JSON.stringify(['Backlog', 'To do', 'In progress', 'Done', 'Other']), `${w}: the columns in order, Other last`, JSON.stringify(r.heads));
      ok(r.same === 1 && !r.stacked, `${w}: side by side`, JSON.stringify(r));
      ok(r.widths && r.widths.every((x) => x >= 272 && x <= 360), `${w}: every column 272 to 360 wide`, JSON.stringify(r.widths));
      ok(r.gaps && r.gaps.every((g) => g === 8), `${w}: 8 between columns`, JSON.stringify(r.gaps));
      ok(r.otherWarn && r.warn, `${w}: Other's head in --warn`, JSON.stringify([r.otherWarn, r.warn]));
      ok(r.subs === 3 && /1\/3/.test(r.count) && r.mlineOk === false && r.k2Ok === true, `${w}: a card's subtasks, done count, and the line --ok only when all are done`, JSON.stringify(r));
      ok(r.run && K1RE.test(r.run) && r.run.includes(K1RUN.line) && r.runDot, `${w}: the run line on the card (O3)`, r.run);
      ok(r.slot === 4, `${w}: a dashed Add task in every column but Other`, r.slot);
      ok(r.metas && r.metas.length >= 2 && r.metas.every((m) => m.one && m.lastMore && m.cut), `${w}: a card with a run keeps its meta row on one line, the run's words cut, "…" at its end`, JSON.stringify(r.metas));
      const toned = (r.metas || []).filter((m) => /kan-run__l--(warn|bad)/.test(m.tone));
      ok(toned.length >= 1 && toned.every((m) => m.color !== (r.metas.find((x) => !/--/.test(x.tone)) || {}).color), `${w}: the run's words take their tone (kan-run__l--warn and --bad are drawn)`, JSON.stringify(r.metas));
      ok(!r.over, `${w}: nothing wider than the window`);
      // A narrow card with subtasks, attachments, ideas and a run: "…" is inside, the run's number still read.
      const foot = await evalJs(key, `
        const m = document.querySelector('.kan-card[data-ktask="k1"] .kan-meta'), was = m.innerHTML, run = m.querySelector('.kan-run');
        [['3'], ['2']].forEach(([n]) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'kan-meta__b x-clip'; const i = m.closest('.kan-root').querySelector('.kan-meta .ic').cloneNode(true); const s = document.createElement('span'); s.className = 'ds-mono'; s.textContent = n; b.append(i, s); m.insertBefore(b, run); });
        const out = {};
        for (const px of [246, 280, 320]) {
          m.style.width = px + 'px';
          const r0 = m.getBoundingClientRect(), more = m.querySelector('.kan-card__more').getBoundingClientRect(), f = m.querySelector('.kan-run__f');
          out[px] = { inside: more.right <= r0.right + 0.5 && more.width > 0, over: m.scrollWidth > m.clientWidth, number: f.scrollWidth <= f.clientWidth, t: f.textContent };
        }
        m.style.width = ''; m.innerHTML = was;
        return out;
      `);
      ok(foot && [246, 280, 320].every((px) => foot[px] && foot[px].inside && !foot[px].over && foot[px].number), `${w}: subtasks, attachments, ideas and a run on a narrow card: "…" stays inside, "Factory r7" is whole`, JSON.stringify(foot));
      ok(r.wide === 3, `${w}: Trash, History and Media with their words`, r.wide);
      r = await evalJs(key, idle);
      ok(r.anims === 0 && r.changes === 0, `${w}: once drawn, nothing animates and nothing changes`, JSON.stringify(r));
      const errs = await errorsOf(key);
      ok(errs.length === 0, `${w}: no Kanban error in the console`, errs.join('\n'));
      if (w === 1280) {
        // ── Toolbar folds by its own width ──
        r = await evalJs(key, wait + `
          const bar = document.querySelector('.kan-bar');
          const at = async (px) => {
            bar.style.width = px + 'px'; await frames();
            const vis = (sel) => [...bar.querySelectorAll(sel)].filter((e) => e.getBoundingClientRect().width > 0 && getComputedStyle(e).display !== 'none').length;
            const seg = bar.querySelector('.kan-seg').getBoundingClientRect(), br = bar.getBoundingClientRect();
            return { wide: vis('.kan-bar__w'), icons: vis('.kan-bar__i'), segWords: vis('.kan-seg__l'), segIcons: vis('.kan-seg .ds-seg__ic'), addWord: vis('.kan-bar__l'), cut: seg.right > br.right + 0.5 || seg.left < br.left - 0.5, over: bar.scrollWidth > bar.clientWidth + 1 };
          };
          const out = { w520: await at(520), w470: await at(470), w350: await at(350), w320: await at(320), w290: await at(290) };
          bar.style.width = ''; await frames();
          return out;
        `);
        ok(r.w520 && r.w520.wide === 3 && r.w520.icons === 0 && r.w520.segWords === 2 && r.w520.addWord === 1, 'the toolbar at 520: every word', JSON.stringify(r.w520));
        ok(r.w470 && r.w470.wide === 0 && r.w470.icons === 3 && r.w470.segWords === 2, 'under 480: Trash, History and Media fold to icons (Trash keeps its count)', JSON.stringify(r.w470));
        ok(r.w350 && r.w350.segWords === 0 && r.w350.segIcons === 2 && r.w350.addWord === 1, 'under 360: Board and List fold to icons', JSON.stringify(r.w350));
        ok(r.w290 && r.w290.addWord === 0, 'under 300: Add task folds to its plus', JSON.stringify(r.w290));
        ok(r.w320 && !r.w320.cut && !r.w320.over && r.w290 && !r.w290.cut, 'Board|List is never cut, down to 320 (and 290)', JSON.stringify([r.w320, r.w290]));

        // ── Move to: the card menu, the current column ticked, the POST ──
        const before = posts.length;
        r = await evalJs(key, wait + `
          document.querySelector('.kan-card[data-ktask="k4"] [data-kmenu]').click();
          const menu = await wait(() => [...document.querySelectorAll('.kan-rows.is-open')][0]);
          const titles = menu ? [...menu.querySelectorAll('.ds-mi__title')].map((e) => e.textContent) : [];
          const del = menu && [...menu.querySelectorAll('.ds-mi')].find((e) => /Delete/.test(e.textContent));
          const mv = menu && [...menu.querySelectorAll('.ds-mi')].find((e) => /Move to/.test(e.textContent));
          if (mv) mv.click();
          const sub = await wait(() => [...document.querySelectorAll('.kan-rows.is-open')].find((m) => m !== menu));
          const ticked = sub ? [...sub.querySelectorAll('[aria-checked="true"]')].map((e) => e.textContent.trim()) : [];
          const done = sub && [...sub.querySelectorAll('.ds-mi')].find((e) => e.textContent.trim() === 'Done');
          if (done) done.click();
          const moved = await wait(() => { const c = document.querySelector('.kan-card[data-ktask="k4"]'); return c && c.closest('[data-kcol="done"]'); });
          return { titles, danger: !!del && del.classList.contains('ds-mi--danger'), ticked, moved: !!moved, open: document.querySelectorAll('.kan-rows.is-open').length };
        `);
        ok(JSON.stringify(r.titles) === JSON.stringify(['Add subtask', 'Attach media', 'Brainstorm in the Mind map', 'Edit', 'Move to', 'Delete']) && r.danger, 'the card menu: Add subtask, Attach media, Brainstorm, Edit, Move to, Delete (danger)', JSON.stringify(r));
        ok(JSON.stringify(r.ticked) === JSON.stringify(['Backlog']), 'Move to ticks the current column', JSON.stringify(r.ticked));
        const mv = posts.slice(before).find((b) => b.action === 'moveTask');
        ok(mv && mv.taskId === 'k4' && mv.status === 'done' && mv.project === 'demo', 'Move to posts moveTask to Done', JSON.stringify(posts.slice(before)));
        ok(r.moved && r.open === 0, 'the card is drawn in Done and the menu is closed', JSON.stringify(r));

        // ── Edit ──
        const b2 = posts.length;
        r = await evalJs(key, wait + `
          document.querySelector('.kan-card[data-ktask="k4"] [data-kmenu]').click();
          const menu = await wait(() => document.querySelector('.kan-rows.is-open'));
          [...menu.querySelectorAll('.ds-mi')].find((e) => /Edit/.test(e.textContent)).click();
          const dlg = await wait(() => document.querySelector('.ds-dlg.is-open'));
          if (!dlg) return { dlg: false };
          const inp = dlg.querySelector('input'); const sel = dlg.querySelector('.ds-field--select'); const ta = dlg.querySelector('textarea');
          const w = Math.round(dlg.getBoundingClientRect().width);
          const out = { dlg: true, w, title: inp && inp.value, col: sel && sel.value, native: dlg.querySelectorAll('select').length, opts: 0, desc: ta && ta.value, labels: [...dlg.querySelectorAll('.ds-label')].map((l) => l.textContent) };
          // Its Column is the shared select (O-2): the list over the dialog, what is chosen is what the form saves.
          const choose = async (word) => {
            sel.click();
            const m = await wait(() => document.querySelector('.ds-menu--select.is-open')); const its = [...m.querySelectorAll('.ds-mi')], b = its[0].getBoundingClientRect();
            out.opts = its.length; out.over = m.contains(document.elementFromPoint(b.left + 9, b.top + 9)); out.same = Math.round(m.getBoundingClientRect().width) === Math.round(sel.getBoundingClientRect().width);
            its.find((e) => e.textContent.trim() === word).click();
            await wait(() => !document.querySelector('.ds-menu--select')); return sel.form.elements.status.value;
          };
          out.chose = [await choose('To do'), await choose('Done')]; out.still = !dlg.hidden;
          inp.value = 'Write the release notes for 4.3';
          [...dlg.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Save').click();
          await wait(() => /4\\.3/.test((document.querySelector('.kan-card[data-ktask="k4"] .kan-card__t') || {}).textContent || ''));
          out.after = (document.querySelector('.kan-card[data-ktask="k4"] .kan-card__t') || {}).textContent;
          return out;
        `);
        ok(r.dlg && r.w === 560, 'Edit is the shared dialog, 560 wide', JSON.stringify(r));
        ok(r.title === 'Write the release notes' && r.col === 'done' && r.opts === 4 && r.desc === 'Every new feature, one line each.' && JSON.stringify(r.labels) === JSON.stringify(['Title', 'Column', 'Description']), 'Edit holds Title, Column and Description', JSON.stringify(r));
        ok(r.native === 0 && r.over && r.same && r.still && JSON.stringify(r.chose) === '["todo","done"]', 'its Column is the shared select, not the browser\'s: the list over the dialog, as wide as the field (O-2)', JSON.stringify(r));
        const up = posts.slice(b2).find((b) => b.action === 'updateTask');
        ok(up && up.taskId === 'k4' && up.title === 'Write the release notes for 4.3', 'Save posts updateTask with the new title', JSON.stringify(posts.slice(b2)));
        ok(r.after === 'Write the release notes for 4.3', 'the card shows the new title', r.after);

        // ── List ──
        r = await evalJs(key, wait + `
          document.querySelector('[data-kact="layout"][data-layout="list"]').click();
          const list = await wait(() => document.querySelector('#kanban-panel .kan-list'));
          if (!list) return { list: false };
          const groups = [...list.querySelectorAll('.kan-grp')].map((g) => g.querySelector('.ds-sect__t').textContent + ':' + g.querySelectorAll('.kan-li').length);
          const k1 = list.querySelector('.kan-li[data-ktask="k1"] .ds-lrow__sub');
          return { list: true, groups, k1: k1 && k1.textContent, layout: localStorage.getItem('crundi_kanban_layout') };
        `);
        ok(r.list && JSON.stringify(r.groups) === JSON.stringify(['Backlog:0', 'To do:0', 'In progress:2', 'Done:2', 'Other:1']), 'List groups the cards by column (O2)', JSON.stringify(r.groups));
        ok(r.k1 && /Subtasks 1\/3/.test(r.k1) && K1RE.test(r.k1), 'a list row: "Subtasks 1/3 · Factory ' + K1RUN.short + ' …"', r.k1);
        ok(r.layout === 'list', 'the layout is remembered on this device', r.layout);
        r = await evalJs(key, idle);
        ok(r.anims === 0 && r.changes === 0, 'the list, once drawn: nothing animates and nothing changes', JSON.stringify(r));

        // ── Trash and History ──
        const b3 = posts.length;
        r = await evalJs(key, wait + `
          document.querySelector('.kan-bar__w[data-kact="view-trash"]').click();
          await wait(() => document.querySelector('#kanban-panel .kan-tsec'));
          const secs = [...document.querySelectorAll('.kan-tsec')].map((s) => s.querySelector('.ds-sect__t').textContent + ':' + s.querySelectorAll('.kan-li').length);
          const pressed = document.querySelector('.kan-bar__w[data-kact="view-trash"]').getAttribute('aria-pressed');
          const rb = document.querySelector('[data-kact="restore-task"]'); if (rb) rb.click();
          await wait(() => !document.querySelector('[data-kact="restore-task"]'));
          document.querySelector('.kan-bar__w[data-kact="view-history"]').click();
          await wait(() => document.querySelector('#kanban-panel .kan-hist'));
          const hist = [...document.querySelectorAll('.kan-hist')].map((h) => h.querySelector('.kan-hist__m').textContent);
          return { secs, pressed, hist };
        `);
        ok(JSON.stringify(r.secs) === JSON.stringify(['Deleted tasks:1', 'Deleted subtasks:1']) && r.pressed === 'true', 'Trash: deleted tasks and deleted subtasks, each with Restore', JSON.stringify(r));
        const rs = posts.slice(b3).find((b) => b.action === 'restoreTask');
        ok(rs && rs.taskId === 'k6', 'Restore posts restoreTask', JSON.stringify(posts.slice(b3)));
        ok(r.hist && r.hist.length === 2 && /Docs sweep/.test(r.hist[0]), 'History lists the board\'s changes', JSON.stringify(r.hist));

        // ── The live update (D9): on screen it re-reads, off screen it does not ──
        r = await evalJs(key, wait + `document.querySelector('[data-kact="layout"][data-layout="board"]').click(); await wait(() => document.querySelector('#kanban-panel .kan-board')); return true;`);
        let g0 = kanbanGets;
        sse('kanban', { project: 'demo' });
        await new Promise((r2) => setTimeout(r2, 800));
        ok(kanbanGets > g0, 'a kanban event re-reads the board while it is on screen', kanbanGets - g0);
        await evalJs(key, `document.querySelector('.tab-btn[data-tab="notes"]').click(); return true;`);
        await new Promise((r2) => setTimeout(r2, 300));
        g0 = kanbanGets;
        sse('kanban', { project: 'demo' });
        await new Promise((r2) => setTimeout(r2, 800));
        ok(kanbanGets === g0, 'and not while another tab is showing', kanbanGets - g0);
      }
      await H({ type: 'browserClose', key });
    }

    // ── 700: stacked, folding sections ──
    {
      const key = 'kan-700';
      board = freshBoard();
      let r = await openKanban(key, 700, 900, false, 'board');
      ok(r.got && r.view === 'board', '700: the board is drawn', JSON.stringify(r));
      if (r.got) {
        r = await evalJs(key, wait + `
          const root = document.querySelector('.kan-root');
          const heads = [...document.querySelectorAll('.kan-col [data-kfold]')];
          const first = heads[0];
          const body = first && first.closest('.kan-col').querySelector('.kan-col__body');
          if (first) first.click();
          await frames();
          const after = document.querySelector('.kan-col [data-kfold]');
          const body2 = after && after.closest('.kan-col').querySelector('.kan-col__body');
          const res = { stacked: root.classList.contains('kan-root--stack'), heads: heads.length, folded: !!body2 && (body2.hidden || body2.offsetHeight === 0), expanded: after && after.getAttribute('aria-expanded'), over: document.documentElement.scrollWidth > innerWidth + 1 };
          if (after) after.click();
          return res;
        `);
        ok(r.stacked && r.heads === 5, '700: the columns stack as folding sections', JSON.stringify(r));
        ok(r.folded && r.expanded === 'false', '700: a section folds', JSON.stringify(r));
        ok(!r.over, '700: nothing wider than the window');
        r = await evalJs(key, idle);
        ok(r.anims === 0 && r.changes === 0, '700: nothing animates, nothing changes', JSON.stringify(r));
      }
      await H({ type: 'browserClose', key });
    }

    // ── 390, a phone: List by default, nothing wider than the phone ──
    {
      const key = 'kan-390';
      board = freshBoard();
      let r = await openKanban(key, 390, 844, true, null);
      ok(r.got && r.view === 'list', '390: List is the phone\'s default', JSON.stringify(r));
      if (r.got) {
        r = await evalJs(key, wait + `
          const bar = document.querySelector('.kan-bar').getBoundingClientRect();
          const seg = document.querySelector('.kan-seg').getBoundingClientRect();
          const out = { over: document.documentElement.scrollWidth > innerWidth + 1, cut: seg.right > bar.right + 0.5, rows: document.querySelectorAll('.kan-li').length };
          document.querySelector('.kan-li[data-ktask="k1"] [data-kmenu]').click();
          const sheet = await wait(() => document.querySelector('.ds-sheet.kan-rows.is-open'));
          out.sheet = !!sheet;
          if (sheet) { [...sheet.querySelectorAll('.ds-sheet__row')].find((e) => /Move to/.test(e.textContent)).click(); }
          const sub = await wait(() => { const s = document.querySelector('.ds-sheet.kan-rows.is-open'); return s && s.querySelector('[data-back]') ? s : null; });
          out.drill = sub ? [...sub.querySelectorAll('.ds-sheet__row:not([data-back])')].map((e) => e.textContent.trim()) : null;
          if (window.CrundiDS && CrundiDS.closeSheet) CrundiDS.closeSheet();
          return out;
        `);
        ok(r.rows === 5 && !r.over && !r.cut, '390: every card a row, nothing wider than the phone, Board|List whole', JSON.stringify(r));
        const ed = await evalJs(key, wait + `
          document.querySelector('.kan-li[data-ktask="k1"] [data-kmenu]').click();
          const sheet = await wait(() => document.querySelector('.ds-sheet.kan-rows.is-open'));
          [...sheet.querySelectorAll('.ds-sheet__row')].find((e) => /^Edit/.test(e.textContent.trim())).click();
          const dlg = await wait(() => document.querySelector('.ds-dlg.is-open')); const sel = dlg.querySelector('.ds-field--select');
          const inset = (e) => { const r = document.createRange(); r.selectNodeContents(e); return Math.round(r.getBoundingClientRect().left); }, insets = [inset(dlg.querySelector('.ds-sheet__title')), inset(dlg.querySelector('.ds-label')), Math.round(dlg.querySelector('.ds-field').getBoundingClientRect().left)];
          sel.click(); const m = await wait(() => document.querySelector('.ds-sheet--select.is-open')); await new Promise((r) => setTimeout(r, 300));
          const out = { insets, title: m.querySelector('.ds-sheet__title').textContent, under: !dlg.hidden };
          [...m.querySelectorAll('.ds-sheet__row')].find((e) => e.textContent.trim() === 'Done').click();
          await wait(() => !document.querySelector('.ds-sheet--select')); out.value = sel.value; out.open = !dlg.hidden;
          dlg.querySelector('[data-ds-dlg="cancel"]').click(); await wait(() => !document.querySelector('.ds-dlg.is-open'));
          return out;
        `);
        ok(ed.title === 'Column' && ed.under && ed.value === 'done' && ed.open, '390: Edit\'s Column opens a sheet over the dialog\'s, which stays open with the choice (O-2)', JSON.stringify(ed));
        ok(ed.insets && new Set(ed.insets).size === 1, '390: the dialog\'s title and its body start at one inset', JSON.stringify(ed.insets));
        ok(r.sheet && JSON.stringify(r.drill) === JSON.stringify(['Backlog', 'To do', 'In progress', 'Done']), '390: the card menu is a sheet, Move to drills in', JSON.stringify(r));
        await evalJs(key, wait + `document.querySelector('[data-kact="layout"][data-layout="board"]').click(); await wait(() => document.querySelector('#kanban-panel .kan-board')); await new Promise((r) => setTimeout(r, 400)); return true;`);
        r = await evalJs(key, `const col = [...document.querySelectorAll('.kan-col:not(.is-folded)')].find((c) => c.querySelector('.kan-card')); const h = col && col.querySelector('.kan-col__h'), c1 = col && col.querySelector('.kan-card');
          return { stacked: document.querySelector('.kan-root').classList.contains('kan-root--stack'), over: document.documentElement.scrollWidth > innerWidth + 1, gap: h && c1 ? Math.round(c1.getBoundingClientRect().top - h.getBoundingClientRect().bottom) : -1 };`);
        ok(r.stacked && !r.over, '390: Board stacks its columns, nothing wider than the phone', JSON.stringify(r));
        ok(r.gap === 8, '390: a section\'s first card sits 8 under its head\'s hairline', JSON.stringify(r));
        r = await evalJs(key, idle);
        ok(r.anims === 0 && r.changes === 0, '390: nothing animates, nothing changes', JSON.stringify(r));
        const errs = await errorsOf(key);
        ok(errs.length === 0, '390: no Kanban error in the console', errs.join('\n'));
      }
      await H({ type: 'browserClose', key });
    }
    // ── Touch: nothing scrolls sideways that is not meant to (the owner's try: a sideways scrollbar under the List,
    //    from the 44 px touch area of the rows' "…"). 700 is a narrow panel, 1280 a touch screen's board. ──
    for (const [w, h] of [[390, 844], [360, 740], [700, 900], [1280, 900]]) {
      const key = 'kan-side-' + w;
      board = freshBoard();
      let r = await openKanban(key, w, h, true, 'list');
      ok(r.got, `${w}, touch: the List is drawn`, JSON.stringify(r));
      if (!r.got) continue;
      r = await evalJs(key, wait + SIDE_SCROLL + `
        const out = { coarse: matchMedia('(pointer: coarse)').matches };
        const see = async (name, act, sel) => {
          const b = act && [...document.querySelectorAll('#kanban-panel ' + act)].find((x) => x.offsetWidth);
          if (act && !b) { out[name] = ['no button ' + act]; return; }
          if (b) b.click();
          const el = await wait(() => document.querySelector('#kanban-panel ' + sel)); await frames();
          out[name] = el ? sideScroll('.kan-root:not(.kan-root--stack) > .kan-board') : ['not drawn'];
        };
        await see('list', '', '.kan-list');
        const more = document.querySelector('.kan-li__more'), b = getComputedStyle(more, '::before'), mr = more.getBoundingClientRect();
        out.area = [parseFloat(b.width), parseFloat(b.height)];
        const at = document.elementFromPoint(mr.right + 6, mr.top + mr.height / 2);
        out.edgeTap = !!at && at.closest('.kan-li__more') === more;
        await see('trash', '[data-kact="view-trash"]', '.kan-page[data-kscroll="trash"]');
        await see('history', '[data-kact="view-history"]', '.kan-page[data-kscroll="history"]');
        await see('board', '[data-layout="board"]', '.kan-board');
        return out;
      `);
      ok(r.coarse, `${w}: the page is on touch`, JSON.stringify(r));
      for (const v of ['list', 'board', 'trash', 'history']) ok(r[v] && !r[v].length, `${w}, touch: ${v} does not scroll sideways`, JSON.stringify(r[v] || r));
      ok(r.area && r.area[0] >= 44 && r.area[1] >= 44 && r.edgeTap, `${w}, touch: a row's "…" keeps its whole 44 px area`, JSON.stringify([r.area, r.edgeTap]));
      if (process.env.KANBAN_SHOTS) {
        await evalJs(key, wait + `document.querySelector('#kanban-panel [data-layout="list"]').click(); await frames(); return 1;`);
        const s = await H({ type: 'browserScreenshot', key });
        if (s.ok) writeFileSync(join(process.env.KANBAN_SHOTS, 'r6-kanban-list-touch-' + w + '.png'), Buffer.from(s.data, 'base64'));
      }
      await H({ type: 'browserClose', key });
    }
  } finally {
    for (const s of streams) { try { s.end(); } catch { /* gone */ } }
    try { await headless.shutdown(); } catch { /* gone */ }
    server.close();
  }
}

try { rmSync(tmp, { recursive: true, force: true }); } catch { /* Windows may hold it */ }
console.log(failed ? `\n${failed} FAILED, ${passed} passed` : `\nAll ${passed} Kanban (web) checks passed.` + (noBrowser ? ' The browser checks were SKIPPED (no headless browser): the Kanban is NOT verified here.' : ''));
process.exit(failed ? 1 : 0);
