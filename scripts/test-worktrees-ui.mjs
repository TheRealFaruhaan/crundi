/**
 * Worktrees under each project on the web page (docs/build/next-4.md E), driven in a browser: the whole page, signed
 * in, against a stub server with a live event stream and socket, at 1440, 800 and 390 (a phone, touch).
 *
 *   - an older server (no `worktrees` count on its projects): no arrow, no menu row, and never a request for them;
 *   - the arrow: in the 240 list, under the square of the 56 rail (its rows as a menu beside it), in the phone's sheet;
 *     nothing is asked until it is opened; open or not is kept per device;
 *   - the rows: branch, the dot of its chats, what applies in mono; groups (closed at first, then their rows); gone ones
 *     dimmed with Clean up only; a hundred of them drawn at once and quickly;
 *   - at rest nothing is asked and nothing in the rail or the top bar changes; the `worktrees` event with the rev the
 *     page has asks nothing; a new rev asks again with since=;
 *   - a worktree opened: its own workbench, "Project / branch" in the top bar, its own chats; Kanban, Notes and the
 *     other project-level tabs still ask for the project; the project's workbench lists the worktree's chats with the
 *     branch beside the title (and in the phone's strip);
 *   - menus: Open, New chat, New terminal, Open in Files, Merge back… (unavailable on a detached one, saying why),
 *     Remove…; New worktree… on the project; Remove's preview lists what would be lost; a refusal says why, with
 *     Close only; Clean up asks first about commits only a gone one holds;
 *   - a link to a gone worktree (#pc-open) opens its project and says so;
 *   - no confirm()/prompt()/alert(), no native select, nothing scrolls sideways, no error from a script.
 *
 * Skipped, loudly, without a headless browser. HOME and USERPROFILE point at a temp folder.
 */
import { readFileSync, mkdtempSync, rmSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';
import { SIDE_SCROLL } from './side-scroll.mjs';
import { PAGE_WATCH, SETTLE } from './settle.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'crundi-wt-ui-'));
// Its folder goes however the run ends, a script error too (Director, step 4); leave() below does it on a signal.
process.on('exit', () => { try { rmSync(tmp, { recursive: true, force: true }); } catch { /* temp */ } });
const realHome = process.env.HOME, realProfile = process.env.USERPROFILE;
process.env.HOME = tmp;
process.env.USERPROFILE = tmp;
process.env.CRUNDI_DATA_DIR = join(tmp, 'data');
let passed = 0, failed = 0;
function ok(cond, name, detail) {
  if (cond) { passed++; console.log('  ok   ' + name); return; }
  failed++;
  console.log('  FAIL ' + name + (detail === undefined ? '' : '\n       ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 1400)));
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const SHOTS = process.env.WT_UI_SHOTS || '';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

// ═══ The server's answers ═══
const row = (o) => Object.assign({ state: 'ok', kind: 'crundi', changes: 0, ahead: 0, behind: 0, against: 'origin/' + (o.branch || 'x'), locked: false, detached: false, owner: null, short: '~/wt/' + o.name, dir: '/home/me/wt/' + o.name, loose: null }, o);
function harbourList(rev) {
  const rows = [
    row({ alias: 'harbour@login-page-3fa91c', id: 'login-page-3fa91c', name: 'login-page', branch: 'login-page', changes: 3, ahead: 2 }),
    row({ alias: 'harbour@fix-upload-size-0b1c2d', id: 'fix-upload-size-0b1c2d', name: 'fix-upload-size', branch: 'fix/upload-size', ahead: 2, against: 'main' }),
    row({ alias: 'harbour@detached-aa11bb', id: 'detached-aa11bb', name: 'detached', branch: null, detached: true, kind: 'hand' }),
    row({ alias: 'harbour@main-1f51ea', id: 'main-1f51ea', name: 'main', branch: 'factory/sprint', kind: 'factory', owner: { label: 'Sprint 4', runId: 'run_1', running: true }, ahead: 1 }),
    row({ alias: 'harbour@lena-ed1cc2', id: 'lena-ed1cc2', name: 'lena', branch: 'collab/lena', kind: 'collaborator', owner: { label: 'Lena', running: true } }),
    row({ alias: 'harbour@old-idea-451c41', id: 'old-idea-451c41', name: 'old-idea', branch: 'old-idea', state: 'gone', kind: 'hand', loose: 2 }),
  ];
  // A short name with a long line (S.clash): "changed" stays, the line is not capped while the name has room.
  // More gone ones that alone hold commits (S.two: one more with 1; S.uncounted: a detached one git could not count).
  if (S.two) rows.push(row({ alias: 'harbour@spike-cache-5c0a11', id: 'spike-cache-5c0a11', name: 'spike/cache', branch: null, detached: true, state: 'gone', kind: 'hand', loose: 1 }));
  if (S.uncounted) rows.push(row({ alias: 'harbour@59fd93f-77e1aa', id: '59fd93f-77e1aa', name: '59fd93f', branch: null, detached: true, state: 'gone', kind: 'hand', loose: null }));
  if (S.clash) rows.splice(1, 0, row({ alias: 'harbour@clash-c1a5h0', id: 'clash-c1a5h0', name: 'ab', branch: 'ab', changes: 12, ahead: 0, doing: 'merge' }));
  return { ok: true, rev, project: 'harbour', repo: true, branch: 'main', root: '/home/me/crundi-project-worktrees/harbour', gone: rows.filter((x) => x.state === 'gone').length, worktrees: rows };
}
const manyList = (rev) => ({ ok: true, rev, project: 'atlas', repo: true, branch: 'main', root: '/home/me/wt/atlas', gone: 0,
  worktrees: Array.from({ length: 100 }, (_, i) => row({ alias: 'atlas@w' + i + '-abcdef', id: 'w' + i + '-abcdef', name: 'w' + i, branch: 'feature/number-' + i, changes: i % 4, ahead: i % 3 })) });
const S = { old: false, rev: 'b.1', calls: [], removed: [], pruned: [], refuse: false, uploads: [], slow: 0 };
function projectsNow() {
  const ps = [
    { alias: 'harbour', name: 'Harbour', path: '/home/me/harbour', worktrees: 6 },
    { alias: 'atlas', name: 'Atlas', path: '/home/me/atlas', worktrees: 100 },
    { alias: 'notes', name: 'Notes', path: '/home/me/notes', worktrees: 0 },
  ];
  return S.old ? ps.map((p) => { const q = Object.assign({}, p); delete q.worktrees; return q; }) : ps;
}
const TERMS = [
  { id: 'c0000000000000a1', project: 'harbour', worktree: { alias: 'harbour@login-page-3fa91c', id: 'login-page-3fa91c', branch: 'login-page' }, title: 'Login form', kind: 'ui', status: 'running', agentState: 'needs-input', order: 1 },
  { id: 'c0000000000000a2', project: 'harbour', title: 'Release notes', kind: 'ui', status: 'running', agentState: 'idle', order: 2 },
  { id: 'c0000000000000a3', project: 'harbour', worktree: { alias: 'harbour@login-page-3fa91c', id: 'login-page-3fa91c', branch: 'login-page' }, title: 'Tests', kind: 'terminal', status: 'running', order: 3 },
];
function api(m, p, body, q) {
  S.calls.push(m + ' ' + p + (q && q.toString() ? '?' + q.toString() : ''));
  if (p === '/api/status') return { ok: true, role: 'owner' };
  if (p === '/api/handshake') return { ok: true, server: { version: '1.21.12', capabilities: S.old ? ['project-icon-own'] : ['project-icon-own', 'worktrees'] } };
  if (p === '/api/projects' && m === 'GET') return { ok: true, projects: projectsNow() };
  if (p === '/api/projects/config') return { ok: true, projectsDir: '/home/me', mode: 'multi' };
  if (p === '/api/state') return { ok: true, terminals: S.old ? [] : TERMS };
  if (p === '/api/worktrees') {
    if (S.old) return undefined;
    const pr = q.get('project');
    const body = pr === 'atlas' ? manyList(S.rev) : pr === 'harbour' ? harbourList(S.rev) : { ok: true, rev: S.rev, project: pr, worktrees: [], gone: 0 };
    if (q.get('since') === S.rev) return { ok: true, rev: S.rev, same: true };
    return body;
  }
  // The preview (GET /api/worktrees/remove?alias=, previewBody in src/worktrees.js) and the changes (POST /api/worktrees/do).
  if (p === '/api/worktrees/remove') {
    if (S.refuse) return { ok: true, can: false, code: 'busy', reason: 'A chat is open in it: close it first', busy: [{ kind: 'chat', id: 'c0000000000000a1', title: 'Login form' }], alias: q.get('alias') };
    return { ok: true, can: true, alias: q.get('alias'), dir: '/home/me/wt/login-page', branch: 'login-page', into: 'main', merged: false, unmerged: 3,
      changes: [{ file: 'src/login.css', status: 'modified' }], moreChanges: 0, ignored: ['.env', 'data/'], moreIgnored: 0, ignoredFolders: [{ file: 'data/', files: 3, bytes: 9 }],
      skipped: [{ file: 'node_modules/', bytes: 52428800 }], loose: [], moreLoose: 0, closed: 2, services: ['web'], token: 'tok1' };
  }
  if (p === '/api/attachments/upload') { S.uploads.push(body.project); return { ok: true, path: '/tmp/up/' + (body.name || 'x') }; }
  if (p === '/api/worktrees/do') {
    if (body.act === 'remove') {
      // Gone while the dialog was open (Director, step 3): no preview, nothing left to remove.
      if (S.again === 'gone') { S.again = null; S.removed.push({ ...body, refused: 'gone' }); return { ok: false, code: 'gone', error: 'Its folder is gone' }; }
      // Asked again once (S.again: 'stale', 'confirm' or 'unmerged'), with a new preview: a late file, the branch no longer merged.
      if (S.again) {
        const code = S.again; S.again = null; S.removed.push({ ...body, refused: code });
        return { ok: false, code, error: 'asked again', preview: { ok: true, can: true, alias: body.alias, branch: 'login-page', into: 'main', merged: false, unmerged: 5,
          changes: [{ file: 'late.txt', status: 'untracked' }], moreChanges: 0, ignored: [], moreIgnored: 0, ignoredFolders: [], skipped: [], loose: [], moreLoose: 0, closed: 0, services: [], token: 'tok2' } };
      }
      S.removed.push(body); return { ok: true, removed: true, closed: 2, services: ['web'], branchDeleted: false };
    }
    if (body.act === 'prune') { S.pruned.push(body); return { ok: true, cleared: body.force ? ['harbour@old-idea-451c41'] : [], kept: body.force ? [] : [{ alias: 'harbour@old-idea-451c41', name: 'old-idea', loose: 2 }] }; }
    return { ok: true };
  }
  if (p === '/api/kanban' && m === 'GET') return { ok: true, board: { statuses: ['backlog', 'todo'], tasks: [] } };
  if (/^\/api\/(usage|voice|telegram|widgets|inbox|factory|notes|media|git|files|ui-sessions|services|schedules|approvals|whatsnew|kid|workers|secrets|mindmap|homepool|forwards|backup)/.test(p)) return { ok: true };
  return m === 'POST' ? { ok: true } : undefined;
}

// ═══ The words, without a browser ═══
{
  const vm = await import('node:vm');
  const box = { window: {} };
  vm.runInNewContext(readFileSync(join(root, 'app', 'vendor', 'crundi-worktrees.js'), 'utf8'), box);
  const W = box.window.CrundiWorktrees.words;
  const gone = (o) => row(Object.assign({ alias: 'h@g-000000', name: 'g', branch: null, detached: true, state: 'gone' }, o));
  ok(/it alone holds 2 commits/.test(W.tip(gone({ loose: 2 }))) && /it may alone hold commits: git could not count them/.test(W.tip(gone({ loose: null })))
    && !/hold/.test(W.tip(gone({ loose: 0 }))) && !/hold/.test(W.tip(gone({ branch: 'x', detached: false, loose: 0 }))),
  'words: a gone detached one says how many commits only it holds, that it may hold some when git could not count them (loose null), nothing at 0');
  // The live review (Director, step 3).
  ok(/no commit/.test(W.loseWords(2, 0)) && !/branch holds/.test(W.loseWords(2, 0)) && /3 commits no branch holds/.test(W.loseWords(0, 3)) && !/no commit\b/.test(W.loseWords(0, 3).replace('commits', ''))
    && /no commit/.test(W.loseWords(1, 2)) && /2 commits no branch holds/.test(W.loseWords(1, 2)), 'words (F52): Remove says what is lost: changes in no commit, commits no branch holds, or both', [W.loseWords(2, 0), W.loseWords(0, 3), W.loseWords(1, 2)]);
  ok(W.loseWords(1, 1) === 'Its changes are lost, they are in no commit, and so is 1 commit no branch holds.' && /and so are 2 commits no branch holds\.$/.test(W.loseWords(1, 2)), 'words (step 7): one commit with changes is "and so is 1 commit", two "and so are"', [W.loseWords(1, 1), W.loseWords(1, 2)]);
  ok(W.busyName({ kind: 'chat', title: 'Chat (new)' }) === 'Chat (new)' && W.busyName({ kind: 'chat', title: 'Login form' }) === 'Chat Login form' && W.busyName({ kind: 'terminal', title: 'Shell' }) === 'Terminal Shell',
    'words (F53): no "Chat Chat (new)"', [W.busyName({ kind: 'chat', title: 'Chat (new)' })]);
  const cw = W.cleanedWords({ cleared: ['h@a-000000'], kept: [{ alias: 'h@b-000000', name: 'b', loose: 2 }], closed: 2, services: ['web'] });
  ok(/^Forgot 1 gone worktree, with 2 closed chats and its service web; kept b, which alone holds commits$/.test(cw), 'words (F58): what Clean up forgot, with what went with it, and what it kept and why', cw);
  // F99 (Director's ruling): the PC's and Android's order (order_of in native-v2/crates/core/src/worktrees.rs). Own rows
  // by lower-cased name, compared with < and > (codepoints for these names, not localeCompare): '-' before '/', Latin
  // before Cyrillic (я U+044F before ё U+0451) before Arabic; a group's rows by the title shown, then by name; gone
  // ones last by name.
  const own = (name) => row({ alias: 'h@' + name, id: name, name, branch: name });
  const collab = (name, label) => row({ alias: 'h@' + name, id: name, name, branch: name, kind: 'collaborator', owner: label ? { label } : null });
  const list = [own('Zeta'), own('яблоко'), collab('omar', 'Omar'), own('a/b'), gone({ alias: 'h@zz', name: 'zz' }), own('سلام'), collab('lena', 'Lena'), own('Ёлка'),
    collab('collab/old-0a0b0c', null), own('a-b'), gone({ alias: 'h@aa', name: 'aa' }), own('alpha')];
  const g = W.groups(list);
  ok(same(g.own.map((r) => r.name), ['a-b', 'a/b', 'alpha', 'Zeta', 'яблоко', 'Ёлка', 'سلام']), 'F99: own rows by lower-cased name in the PC\'s order: a-b, a/b, Latin, Cyrillic, Arabic', g.own.map((r) => r.name));
  ok(same(g.groups.map((x) => x.rows.map((r) => W.label(r))), [['collab/old-0a0b0c', 'Lena', 'Omar']]), 'F99: Lena, collab/old-…, Omar gives collab/old-…, Lena, Omar (the title shown, lower-cased)', g.groups.map((x) => x.rows.map((r) => W.label(r))));
  ok(same(g.gone.map((r) => r.name), ['aa', 'zz']), 'F99: the gone ones last, by name', g.gone.map((r) => r.name));
  ok(W.groups(list) === g && W.groups(list.slice()) !== g, 'F99: worked out once per list read (the same list gives the same answer, a new list is sorted again)');
  ok(same(list.map((r) => r.name).slice(0, 3), ['Zeta', 'яблоко', 'omar']), 'F99: the server\'s list itself is left in its order');
}

// ═══ The frame ═══
const headless = await import('../src/browser-headless.js');
if (!process.env.CRUNDI_CHROME) {
  if (realHome) process.env.HOME = realHome;
  if (realProfile) process.env.USERPROFILE = realProfile;
  try { const found = headless.findChrome(); if (found) process.env.CRUNDI_CHROME = found; } finally { process.env.HOME = tmp; process.env.USERPROFILE = tmp; }
}
if (!headless.isSupported()) {
  console.log('worktrees ui: SKIP, no headless browser on this machine (set CRUNDI_CHROME). NOT verified here.');
  rmSync(tmp, { recursive: true, force: true });
  process.exit(0);
}
const { getWebappHtml } = await import('../src/webapp-html.js');
const { iconPathsFromPage } = await import('../src/icons.js');
const DSM = await import('../src/design-system.js');
const main = getWebappHtml('', '1.0.0').replace(/\r\n/g, '\n');
const iconsJs = DSM.iconsScript(iconPathsFromPage(main));
const WATCH = "<script>window.ASKED=[];window.CALLS=[];window.ERRS=[];['confirm','prompt','alert'].forEach(function(k){window[k]=function(t){ASKED.push(k+': '+t);return k==='prompt'?null:false;};});"
  + "window.addEventListener('error',function(e){ERRS.push(String(e.message));});window.addEventListener('unhandledrejection',function(e){ERRS.push('unhandled: '+String(e.reason&&e.reason.stack||e.reason));});"
  + "(function(){var f=window.fetch;window.fetch=function(u,i){var m=(i&&i.method)||'GET';CALLS.push(m+' '+String(u&&u.url||u));return f.apply(window,arguments);};})();<\/script>" + PAGE_WATCH;
const streams = new Set();
const server = createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'), p = u.pathname;
  const send = (type, body, code = 200) => { res.writeHead(code, { 'Content-Type': type }); res.end(body); };
  if (p === '/') return send('text/html; charset=utf-8', main.replace('<head>', '<head>' + WATCH));
  if (p === '/seed') return send('text/html; charset=utf-8', '<!DOCTYPE html><script>localStorage.clear();sessionStorage.clear();localStorage.setItem("crundi_token","tok");localStorage.setItem("crundi_refresh","ref");localStorage.setItem("crundi_last_project",' + JSON.stringify(u.searchParams.get('last') || 'harbour') + ');localStorage.setItem("crundi_rail_names",' + JSON.stringify(u.searchParams.get('names') || '1') + ');' + (u.searchParams.get('open') ? 'localStorage.setItem("crundi_wt_open",' + JSON.stringify(u.searchParams.get('open')) + ');' : '') + 'location.replace("/" + ' + JSON.stringify(u.searchParams.get('hash') || '') + ');<\/script>');
  if (p === '/vendor/crundi-icons.js') return send('text/javascript; charset=utf-8', iconsJs);
  const v = /^\/vendor\/((?:fonts\/|whatsnew\/)?[a-z0-9._-]+)$/i.exec(p);
  if (v) { const f = join(root, 'app', 'vendor', v[1]); return existsSync(f) ? send(/\.woff2$/.test(f) ? 'font/woff2' : /\.css$/.test(f) ? 'text/css' : 'text/javascript; charset=utf-8', readFileSync(f)) : send('text/plain', '', 404); }
  // The event stream: open, and what the test sends through /fx-event.
  if (p === '/api/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write('retry: 600000\n\n');
    res.write('event: state\ndata: ' + JSON.stringify({ terminals: S.old ? [] : TERMS, services: [] }) + '\n\n');
    streams.add(res);
    req.on('close', () => streams.delete(res));
    return;
  }
  let raw = ''; for await (const c of req) raw += c;
  let body = {}; try { body = raw ? JSON.parse(raw) : {}; } catch { /* a file */ }
  if (p === '/fx') { Object.assign(S, body); return send('application/json', '{"ok":true}'); }
  if (p === '/fx-get') return send('application/json', JSON.stringify({ calls: S.calls, removed: S.removed, pruned: S.pruned, uploads: S.uploads }));
  // A list that takes a while (S.slow ms): an event that comes during the read (review F48).
  if (p === '/api/worktrees' && S.slow) await new Promise((r) => setTimeout(r, S.slow));
  if (p === '/fx-event') { for (const s of streams) s.write('event: ' + body.event + '\ndata: ' + JSON.stringify(body.data) + '\n\n'); return send('application/json', '{"ok":true}'); }
  const a = api(req.method, p, body, u.searchParams);
  return a === undefined ? send('application/json', JSON.stringify({ ok: false, error: 'Not found' }), 404) : send('application/json', JSON.stringify(a));
});
// The socket: taken and kept, so the page is connected and at rest.
const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('connection', (sock) => { sock.on('message', () => {}); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port;

const PRE = `
  const wait = async (f, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { let v; try { v = await f(); } catch (e) { v = null; } if (v) return v; await new Promise((r) => (window.__st || setTimeout)(r, 25)); } return null; };
  const $$ = (s) => [...document.querySelectorAll(s)].filter((n) => n.getClientRects().length);
  const $ = (s) => $$(s)[0] || null;
  const click = (n) => n && n.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
  const ctx = (n) => n && n.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, view: window, clientX: n.getBoundingClientRect().left + 8, clientY: n.getBoundingClientRect().top + 8 }));
  const idle = (ms) => new Promise((r) => (window.__st || setTimeout)(r, ms || 250));
  const wt = () => CALLS.filter((c) => /\\/api\\/worktrees/.test(c));
  const fx = (o) => fetch('/fx', { method: 'POST', body: JSON.stringify(o) });
  const ev = (event, data) => fetch('/fx-event', { method: 'POST', body: JSON.stringify({ event, data }) });
  // The open question's list: [name, the quiet word at the row's end] per row.
  const LOSE = () => $$('.ds-dlg.is-open .ds-lose__r').map((r) => [(r.querySelector('.ds-lose__n') || {}).textContent || '', (r.querySelector('.ds-lose__k') || {}).textContent || '']);
  const esc = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  // Text, tooltips and labels that show a worktree's @ alias (review F54).
  const aliasSeen = () => { const seen = []; const re = /@[a-z0-9-]*-[0-9a-f]{6}\\b/i; document.querySelectorAll('body *').forEach((n) => { if (/^(SCRIPT|STYLE|TEMPLATE)$/.test(n.nodeName)) return; ['title', 'aria-label', 'placeholder', 'data-tip'].forEach((a) => { const v = n.getAttribute(a); if (v && re.test(v)) seen.push(a + ': ' + v); }); [...n.childNodes].forEach((c) => { if (c.nodeType === 3 && re.test(c.nodeValue)) seen.push('text: ' + c.nodeValue.trim().slice(0, 80)); }); }); return seen; };
  ${SETTLE}
  ${SIDE_SCROLL}
`;
const H = (msg) => headless.handle(msg);
const keys = [];
let leaving = false;
const leave = async (code) => {
  if (leaving) return; leaving = true;
  const t = setTimeout(() => process.exit(code), 5000);
  await headless.shutdown().catch(() => {});
  clearTimeout(t);
  try { rmSync(tmp, { recursive: true, force: true }); } catch { /* temp */ }
  process.exit(code);
};
for (const [sig, code] of [['SIGTERM', 143], ['SIGINT', 130], ['SIGHUP', 129]]) process.on(sig, () => leave(code));

async function page(w, h, mobile, query) {
  while (keys.length) await H({ type: 'browserClose', key: keys.pop() }).catch(() => {});
  const k = 'wt' + w + Math.random().toString(36).slice(2, 6);
  const o = await H({ type: 'browserOpen', key: k, url: base + '/seed?' + query, width: w, height: h, mobile, dpr: 1 });
  keys.push(k);
  const run = async (code) => {
    const r = await H({ type: 'browserEval', key: k, code: '(async () => { try { return JSON.stringify(await (async () => {' + PRE + code + '})()) || "null"; } catch (e) { return JSON.stringify({ thrown: String(e && e.stack || e) }); } })()' }).catch((e) => ({ ok: false, error: e.message }));
    if (!r.ok) return { thrown: r.error };
    try { return JSON.parse(r.result) ?? {}; } catch { return { thrown: 'unreadable: ' + r.result }; }
  };
  const shot = async (n) => { if (!SHOTS) return; const s = await H({ type: 'browserScreenshot', key: k }); if (s.ok) writeFileSync(join(SHOTS, n + '.png'), Buffer.from(s.data, 'base64')); };
  return { ok: o.ok, error: o.error, run, shot };
}
const up = `await wait(() => window.CrundiDS && document.readyState === 'complete' && $('#project-list') && document.querySelector('#project-list .shl-rail__it')); await wait(() => CALLS.some((c) => /\\/api\\/whatsnew/.test(c)), 4000); await idle(300); await settle(); return { up: !!document.querySelector('#project-list .shl-rail__it') };`;
// A phone's workbench lays two panes side by side in a row that scrolls (the mosaic's own way), so that one may.
const common = async (run, at) => {
  const x = await run(`const s = sideScroll('.mosaic-split.row');if (document.documentElement.scrollWidth > innerWidth + 1) s.push('the page is ' + document.documentElement.scrollWidth); return { s, sel: $$('select').length, asked: ASKED, errs: ERRS };`);
  ok(same(x.s, []) && x.sel === 0, at + 'nothing scrolls sideways, no native select', x);
  ok(same(x.asked, []) && same(x.errs, []), at + 'no confirm()/prompt()/alert(), no error from a script', x);
};
// At rest: nothing asked, nothing in the rail or the top bar changes, no worktree request, for 1.5 s.
const still = async (run, at) => {
  const x = await run(`await settle(); const n0 = CALLS.length; let n = 0; const what = []; const mo = new MutationObserver((l) => { n += l.length; l.slice(0, 3).forEach((m) => what.push(m.type + ' ' + (m.target.className || m.target.nodeName))); });
    ['#sidebar', '.shl-top', '#shl-strip'].forEach((s) => { const e = document.querySelector(s); if (e) mo.observe(e, { subtree: true, childList: true, characterData: true, attributes: true }); });
    await new Promise((r) => (window.__st || setTimeout)(r, 1500)); mo.disconnect(); return { calls: CALLS.slice(n0), changes: n, what };`);
  ok(x.calls && x.calls.length === 0 && x.changes === 0, at + 'at rest: no request, and nothing in the rail or the top bar changes', x);
};

try {
  // ─── An older server: nothing extra, no request ───
  for (const [w, h, mobile] of [[1440, 900, false], [390, 844, true]]) {
    const at = 'older server at ' + w + ': ';
    await fetch(base + '/fx', { method: 'POST', body: JSON.stringify({ old: true }) });
    const P = await page(w, h, mobile, 'names=1&open=' + encodeURIComponent('{"harbour":1}'));
    let r = await P.run(up);
    ok(r.up, at + 'the page draws', r);
    r = await P.run(`await idle(600); if (window.TOUCH) {} click(document.getElementById('shl-proj')); await idle(500); const rows = $$('.ds-mi, .ds-sheet__row').map((n) => n.textContent.trim()); esc(); await idle(200);
      return { arrows: document.querySelectorAll('.shl-wt-arrow, .shl-wt-rarrow, .shl-prow__wt, .shl-wt').length, asked: wt(), newRow: rows.some((t) => /New worktree/.test(t)) };`);
    ok(r.arrows === 0 && same(r.asked, []) && !r.newRow, at + 'no arrow, no New worktree…, and never a request for worktrees', r);
    await common(P.run, at);
  }
  await fetch(base + '/fx', { method: 'POST', body: JSON.stringify({ old: false, rev: 'b.1' }) });

  // ─── The 240 list (1440, 1280; from 641 to 1023 the names lie over the page, and the rail is 56) ───
  for (const [w, h] of [[1440, 900], [1280, 800]]) {
    const at = 'list at ' + w + ': ';
    await fetch(base + '/fx', { method: 'POST', body: JSON.stringify({ rev: 'b.1', removed: [], pruned: [], uploads: [] }) });
    const P = await page(w, h, false, 'names=1');
    let r = await P.run(up);
    ok(r.up, at + 'the page draws', r);
    r = await P.run(`await idle(400); return { arrows: $$('.shl-wt-arrow').map((n) => n.dataset.wtp), asked: wt(), dot: !!document.querySelector('#project-list .shl-rail__it[data-project="harbour"] .ds-dot--warn') };`);
    ok(same(r.arrows, ['harbour', 'atlas']) && same(r.asked, []), at + 'an arrow on each project with worktrees (none on one with 0), and nothing asked before it is opened', r);
    ok(r.dot, at + 'the project\'s dot counts its worktrees\' chats (one needs input)', r);
    await still(P.run, at + 'closed, ');
    r = await P.run(`click(document.querySelector('.shl-wt-arrow[data-wtp="harbour"]')); await wait(() => $('.shl-wt[data-wtp="harbour"] .shl-wt__row')); await settle();
      const rows = $$('.shl-wt[data-wtp="harbour"] .shl-wt__row').map((n) => ({ t: n.querySelector('.shl-wt__name').textContent, st: (n.querySelector('.shl-wt__st') || {}).textContent || '', gone: n.classList.contains('is-gone'), dot: !!n.querySelector('.ds-dot') }));
      return { rows, asked: wt(), kept: localStorage.getItem('crundi_wt_open'), expanded: document.querySelector('.shl-wt-arrow[data-wtp="harbour"]').getAttribute('aria-expanded') };`);
    ok(r.asked && r.asked.length === 1 && /project=harbour/.test(r.asked[0]), at + 'opening the arrow asks once, for that project', r);
    ok(r.rows && same(r.rows.map((x) => x.t), ['detached', 'fix/upload-size', 'login-page', 'Factory runs', 'Collaborators', 'old-idea']), at + 'its rows: Crundi\'s and by hand by name (F99, the PC\'s order), then a group per kind (closed), then the gone one', r);
    ok(r.rows && r.rows[2].st === '3 changed · ↑2' && r.rows[2].dot && r.rows[5].gone && r.rows[5].st === 'folder gone', at + 'a row: the branch, its chats\' dot, "3 changed · ↑2" in mono; gone: dimmed, "folder gone"', r);
    ok(r.kept === '{"harbour":1}' && r.expanded === 'true', at + 'open or not is kept on this device', r);
    if (w === 1440) await P.shot('web-rail-1440');
    // Stable attributes for the four-client pictures (review F43).
    r = await P.run(`const t = document.querySelector('[data-worktree-toggle="harbour"]'); const rows = $$('[data-worktree-row^="harbour@"]'); const g = $$('[data-worktree-group]');
      return { t: t && t.getAttribute('aria-expanded'), n: rows.length, al: rows.every((x) => x.dataset.worktreeRow === x.dataset.alias), kinds: rows.map((x) => x.dataset.worktreeKind), g: g.map((x) => x.dataset.worktreeGroup + ':' + x.getAttribute('aria-expanded')) };`);
    ok(r.t === 'true' && r.n === 4 && r.al && same(r.kinds, ['hand', 'crundi', 'crundi', 'hand']) && same(r.g, ['factory:false', 'collaborator:false']), at + 'stable attributes: data-worktree-toggle (aria-expanded), data-worktree-row and -kind on rows, data-worktree-group on groups', r);
    await still(P.run, at + 'open, ');
    // F55: the arrow is a button of its own (none in another), and focus stays on it when it is pressed.
    r = await P.run(`const nest = document.querySelectorAll('button button, button [role="button"], button [tabindex]').length; const f = () => document.activeElement && document.activeElement.dataset.worktreeToggle;
      const a = document.querySelector('.shl-wt-arrow[data-wtp="harbour"]'); a.focus(); click(a); await idle(200); const f1 = f(); const e1 = document.querySelector('.shl-wt-arrow[data-wtp="harbour"]').getAttribute('aria-expanded');
      click(document.activeElement); await idle(200); const f2 = f(); const e2 = document.querySelector('.shl-wt-arrow[data-wtp="harbour"]').getAttribute('aria-expanded'); await settle();
      const row = document.querySelector('#project-list .shl-rail__it[data-project="harbour"]').getBoundingClientRect(), ar = document.querySelector('.shl-wt-arrow[data-wtp="harbour"]').getBoundingClientRect();
      return { nest, f1, f2, e1, e2, inRow: ar.top >= row.top && ar.bottom <= row.bottom && ar.right <= row.right && ar.left > row.left + row.width / 2, asked: wt().length };`);
    ok(r.nest === 0 && r.f1 === 'harbour' && r.f2 === 'harbour' && r.e1 === 'false' && r.e2 === 'true' && r.asked === 1, at + 'F55: no button inside a button; focus stays on the arrow after each press', r);
    ok(r.inRow, at + 'F55: the arrow still sits at the end of its project\'s row', r);
    r = await P.run(`click($$('.shl-wt__grp').find((n) => /Factory runs/.test(n.textContent))); await idle(300); return { rows: $$('.shl-wt[data-wtp="harbour"] .shl-wt__row').map((n) => n.textContent.trim()), asked: wt().length };`);
    ok(r.rows && r.rows.some((t) => /^Sprint 4/.test(t)) && r.asked === 1, at + 'a group opens to its rows (the run\'s name) without asking again', r);
    // F60 c: a collaborator's row says its branch once in its tooltip.
    r = await P.run(`click($$('.shl-wt__grp').find((n) => /Collaborators/.test(n.textContent))); await idle(300); const l = $$('.shl-wt__row').find((n) => /^Lena/.test(n.textContent.trim())); return { tip: l && l.title };`);
    ok(r.tip && r.tip.split('collab/lena').length === 2 && /^Lena · branch collab\/lena · /.test(r.tip), at + 'F60 c: a collaborator\'s row says its branch once in its tooltip', r);
    // F98 (Director's ruling): a row inside a group carries the branch icon, as on the PC and Android; the group's own
    // icon is its heading's only.
    r = await P.run(`const svg = (n) => (n && n.querySelector('svg') || {}).innerHTML || '';
      const branch = svg($('[data-worktree-row="harbour@login-page-3fa91c"]'));
      const sub = $$('.shl-wt[data-wtp="harbour"] .shl-wt__row.is-sub').map((n) => ({ t: n.querySelector('.shl-wt__name').textContent, branch: svg(n) === branch }));
      const heads = $$('.shl-wt[data-wtp="harbour"] .shl-wt__grp').map((n) => ({ k: n.dataset.kind, branch: svg(n) === branch }));
      return { sub, heads, has: !!branch };`);
    ok(r.has && r.sub && same(r.sub.map((x) => x.t), ['Sprint 4', 'Lena']) && r.sub.every((x) => x.branch) && r.heads.length === 2 && r.heads.every((x) => !x.branch), at + 'F98: the rows in Factory runs and Collaborators carry the branch icon; the groups keep theirs', r);
    // The event: the same rev asks nothing; a new one asks again with since=.
    r = await P.run(`await ev('worktrees', { project: 'harbour', rev: 'b.1' }); await idle(500); const a = wt().length; await fx({ rev: 'b.2' }); await ev('worktrees', { project: 'harbour', rev: 'b.2' }); await wait(() => wt().length > a); await settle(); return { before: a, after: wt().slice(a) };`);
    ok(r.before === 1 && r.after && r.after.length === 1 && /since=b\.1/.test(r.after[0]), at + 'the event: the rev it has asks nothing; a new rev asks again with since=', r);
    // F48: an event that comes during a read is read after it.
    r = await P.run(`const a = wt().length; await fx({ slow: 700, rev: 'b.3' }); await ev('worktrees', { project: 'harbour', rev: 'b.3' }); await wait(() => wt().length > a); await idle(150);
      await fx({ rev: 'b.4' }); await ev('worktrees', { project: 'harbour', rev: 'b.4', worktree: 'harbour@login-page-3fa91c' }); await wait(() => wt().length > a + 1, 4000); await idle(900); await fx({ slow: 0 }); await settle(); return { after: wt().slice(a) };`);
    ok(r.after && r.after.length === 2 && /since=b\.2/.test(r.after[0]) && /since=b\.[34]/.test(r.after[1]) && /worktree=harbour%40login-page-3fa91c/.test(r.after[1]), at + 'F48: an event during a read is read after it (F51: that worktree only)', r);
    // A hundred.
    r = await P.run(`const t0 = performance.now(); click(document.querySelector('.shl-wt-arrow[data-wtp="atlas"]')); await wait(() => $$('.shl-wt[data-wtp="atlas"] .shl-wt__row').length === 100); const ms = performance.now() - t0; await settle();
      const box = document.getElementById('project-list'); const t1 = performance.now(); for (let i = 0; i < 20; i++) { box.scrollTop += 120; box.getBoundingClientRect(); } return { n: $$('.shl-wt[data-wtp="atlas"] .shl-wt__row').length, ms: Math.round(ms), scroll: Math.round(performance.now() - t1) };`);
    ok(r.n === 100 && r.ms < 1500 && r.scroll < 400, at + 'a hundred worktrees open at once and scroll smoothly', r);
    // F57: "changed" stays wherever the name keeps its minimum; a bare count says it in its tooltip.
    r = await P.run(`const rows = $$('.shl-wt[data-wtp="atlas"] .shl-wt__row').filter((n) => n.querySelector('[data-p="word"]'));
      const one = (n) => { const w = n.querySelector('[data-p="word"]'), st = n.querySelector('.shl-wt__st'), nm = n.querySelector('.shl-wt__name'); return { shown: w.getClientRects().length > 0, nameW: Math.round(nm.getBoundingClientRect().width), tip: st.title || '' }; };
      const all = rows.map(one); return { n: all.length, shown: all.filter((x) => x.shown).length, bareNoTip: all.filter((x) => !x.shown && !/changed/.test(x.tip)).length, sample: all.slice(0, 3) };`);
    ok(r.n > 0 && r.shown === r.n && r.bareNoTip === 0, at + 'F57: in the 240 list every row keeps the word "changed" (its name keeps its minimum)', r);
    r = await P.run(`document.getElementById('project-list').scrollTop = 0; await fx({ clash: true, rev: 'b.60' }); await ev('worktrees', { project: 'harbour', rev: 'b.60' }); await wait(() => $$('.shl-wt__row').find((n) => n.dataset.alias === 'harbour@clash-c1a5h0')); await settle();
      const n = $$('.shl-wt__row').find((x) => x.dataset.alias === 'harbour@clash-c1a5h0'); const st = n.querySelector('.shl-wt__st'); const o = { line: st.innerText, cut: st.scrollWidth > st.clientWidth + 1, cls: n.className };
      await fx({ clash: false, rev: 'b.61' }); await ev('worktrees', { project: 'harbour', rev: 'b.61' }); await wait(() => !$$('.shl-wt__row').find((x) => x.dataset.alias === 'harbour@clash-c1a5h0')); await settle(); return o;`);
    ok(r.line === '12 changed · merge' && !r.cut, at + 'F57: a short name ("ab") beside a long line keeps the whole line ("12 changed · merge"): the line is capped only last', r);
    // F91: the list drawn again (a worktrees event, its read landing a while later) keeps focus on the same item, the
    // list not scrolled; focus anywhere else is never taken.
    r = await P.run(`const L = document.getElementById('project-list'); let k = 0; const out = {};
      const flip = async (slow) => { k++; const was = $('[data-worktree-row="harbour@login-page-3fa91c"]'); await fx({ clash: k % 2 === 1, rev: 'f91.' + k, slow: slow || 0 }); await ev('worktrees', { project: 'harbour', rev: 'f91.' + k });
        const drawn = await wait(() => was && !was.isConnected, 4000); await idle(150); await fx({ slow: 0 }); return !!drawn; };
      const on = () => { const a = document.activeElement; return a && a !== document.body ? a.tagName + ':' + (a.dataset.worktreeToggle || a.dataset.worktreeRow || a.dataset.worktreeGroup || (a.classList.contains('shl-rail__it') ? 'p=' + a.dataset.project : a.id || a.className)) : 'body'; };
      const at = (n) => { n.focus({ preventScroll: true }); return on(); };
      const mid = $$('.shl-wt[data-wtp="atlas"] .shl-wt__row[data-worktree-row]')[50]; mid.scrollIntoView({ block: 'center' }); await idle(100);
      out.row0 = at(mid); const top = L.scrollTop; out.drawn1 = await flip(); out.row1 = on(); out.moved = Math.abs(L.scrollTop - top);
      L.scrollTop = 0; await idle(100);
      out.arrow0 = at(document.querySelector('.shl-wt-arrow[data-wtp="harbour"]')); out.drawn2 = await flip(600); out.arrow1 = on();
      out.proj0 = at(document.querySelector('#project-list .shl-rail__it[data-project="harbour"]')); out.drawn3 = await flip(); out.proj1 = on();
      out.grp0 = at(document.querySelector('[data-worktree-group="factory"]')); out.drawn4 = await flip(); out.grp1 = on();
      const inp = document.createElement('input'); inp.id = 'f91-input'; document.body.appendChild(inp); inp.focus(); out.drawn5 = await flip(); out.input = on(); inp.remove();
      if (k % 2) await flip(); await settle(); return out;`);
    ok(r.drawn1 && r.drawn2 && r.drawn3 && r.drawn4 && r.drawn5, at + 'F91: (each step drew the list again)', r);
    ok(r.row0 === r.row1 && /^BUTTON:atlas@w/.test(r.row1) && r.moved <= 1, at + 'F91: a worktree\'s row keeps focus when the list is drawn again, and the list does not scroll', r);
    ok(r.arrow0 === 'BUTTON:harbour' && r.arrow1 === 'BUTTON:harbour', at + 'F91: the arrow keeps focus when the read an event asked for lands', r);
    ok(r.proj0 === 'BUTTON:p=harbour' && r.proj1 === r.proj0 && r.grp0 === 'BUTTON:factory' && r.grp1 === r.grp0, at + 'F91: so do the project and a group', r);
    ok(r.input === 'INPUT:f91-input', at + 'F91: focus in an input elsewhere is not taken', r);
    // A worktree opened.
    r = await P.run(`document.getElementById('project-list').scrollTop = 0; click($$('.shl-wt__row').find((n) => /login-page/.test(n.textContent))); await wait(() => !document.getElementById('current-worktree').hidden); await settle();
      return { name: document.getElementById('current-project').textContent, wt: document.getElementById('current-worktree').textContent, cells: $$('#term-grid .term-cell .ds-ph__title').map((n) => n.textContent), on: $$('.shl-wt__row.is-on').length };`);
    ok(r.name === 'Harbour' && r.wt === '/ login-page' && same(r.cells, ['Login form', 'Tests']) && r.on === 1, at + 'a worktree opened: "Harbour / login-page", its own chats and terminals, its row lit', r);
    if (w === 1440) await P.shot('web-opened-1440');
    // F60 a: a file from a worktree's chat says its branch in its window's header. F54: no @ alias on the page.
    r = await P.run(`await CrundiFiles.open('harbour@login-page-3fa91c', '/home/me/wt/login-page/src/a.txt'); await idle(300); const k = $('.fw .fw__k'); const o = { k: k && k.textContent };
      o.seen = aliasSeen(); if (window.CrundiFiles.closeTop) CrundiFiles.closeTop(); await idle(200); return o;`);
    ok(r.k && /^login-page · /.test(r.k), at + 'F60 a: a worktree\'s file window says its branch in its header', r);
    ok(r.seen && r.seen.length === 0, at + 'F54: nothing on the page shows a worktree\'s @ alias', r);
    // F92: a file at the worktree's root says its branch once (not "login-page · login-page"); a project's own root as before.
    r = await P.run(`await CrundiFiles.open('harbour@login-page-3fa91c', '/home/me/wt/login-page/README.md'); await idle(300); const k = $('.fw .fw__k'); const o = { k: k && k.textContent.trim() };
      if (window.CrundiFiles.closeTop) CrundiFiles.closeTop(); await idle(200); return o;`);
    ok(r.k === 'login-page', at + 'F92: a file at a worktree\'s root says its branch once in the header', r);
    r = await P.run(`const a = CALLS.length; click(document.querySelector('#tab-bar .tab-btn[data-tab="kanban"]')); await idle(600); const k = CALLS.slice(a).filter((c) => /kanban/.test(c)); click(document.querySelector('#tab-bar .tab-btn[data-tab="workbench"]')); await idle(300); return { k };`);
    ok(r.k && r.k.length && r.k.every((c) => /project=harbour(&|$)/.test(c)), at + 'Kanban in a worktree is the project\'s', r);
    // The project's workbench lists the worktree's chats with the branch.
    r = await P.run(`click(document.querySelector('#project-list .shl-rail__it[data-project="harbour"]')); await wait(() => document.getElementById('current-worktree').hidden); await settle();
      return { cells: $$('#term-grid .term-cell .ds-ph__title').map((n) => n.textContent), tags: $$('#term-grid .shl-wt-tag').map((n) => n.textContent), seen: aliasSeen() };`);
    ok(r.seen && r.seen.length === 0, at + 'F54: in the project\'s workbench too, nothing shows a worktree\'s @ alias (the branch tag says "of Harbour")', r.seen);
    ok(same(r.cells, ['Login form', 'Release notes']) && same(r.tags, ['login-page']), at + 'the project\'s workbench: its own chats and its worktrees\' chats (not their terminals), the branch beside the title', r);
    if (w === 1440) await P.shot('web-project-workbench-1440');
    // F46: a file dropped on a worktree's chat, in the project's workbench, goes to the worktree's folder.
    r = await P.run(`const cell = document.querySelector('.term-cell[data-tid="c0000000000000a1"]'); const h = cell && (cell.querySelector('.term-head') || cell); const dt = new DataTransfer(); dt.items.add(new File(['hi'], 'note.txt', { type: 'text/plain' }));
      h.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })); await wait(async () => (await (await fetch('/fx-get')).json()).uploads.length, 3000); return { up: (await (await fetch('/fx-get')).json()).uploads };`);
    ok(r.up && same(r.up, ['harbour@login-page-3fa91c']), at + 'F46: a file dropped on a worktree\'s chat is saved in the worktree, not the project', r);
    // F50: a worktree's menu reads its row fresh, that one only.
    r = await P.run(`const a = wt().length; ctx($$('.shl-wt__row').find((n) => /login-page/.test(n.textContent))); await wait(() => $('#shl-wt-item .ds-mi')); await wait(() => wt().length > a, 2000); await idle(200); esc(); await idle(150); return { after: wt().slice(a) };`);
    ok(r.after && r.after.length === 1 && /worktree=harbour%40login-page-3fa91c/.test(r.after[0]), at + 'F50: opening a worktree\'s menu reads that row fresh, that one only', r);
    // Menus.
    r = await P.run(`ctx($$('.shl-wt__row').find((n) => /login-page/.test(n.textContent))); await wait(() => $('#shl-wt-item .ds-mi')); const a = $$('#shl-wt-item .ds-mi').map((n) => n.textContent.trim()); esc(); await idle(150);
      ctx($$('.shl-wt__row').find((n) => /^detached/.test(n.textContent.trim()))); await wait(() => $('#shl-wt-item .ds-mi')); const m = $$('#shl-wt-item .ds-mi').find((n) => /Merge back/.test(n.textContent)); const b = { off: m && m.getAttribute('aria-disabled'), why: m && m.textContent }; esc(); await idle(150);
      ctx($$('.shl-wt__row').find((n) => /old-idea/.test(n.textContent))); await wait(() => $('#shl-wt-item .ds-mi')); const c = $$('#shl-wt-item .ds-mi').map((n) => n.textContent.trim()); esc(); await idle(150);
      ctx(document.querySelector('#project-list .shl-rail__it[data-project="harbour"]')); await wait(() => $('#shl-proj-menu .ds-mi')); const d = $$('#shl-proj-menu .ds-mi').map((n) => n.textContent.trim()); esc(); await idle(150);
      return { a, b, c, d };`);
    ok(r.a && same(r.a, ['Open', 'New chat', 'New terminal', 'Open in Files', 'Merge back…', 'Remove…']), at + 'a worktree\'s menu', r);
    ok(r.b && r.b.off === 'true' && /not on a branch/.test(r.b.why), at + 'Merge back… on a detached one is unavailable and says why', r);
    ok(r.c && same(r.c, ['Clean up']), at + 'a gone one\'s menu is Clean up only', r);
    ok(r.d && r.d.includes('New worktree…') && r.d.includes('Clean up 1 gone'), at + 'the project\'s menu: New worktree…, Clean up', r);
    // As the PC client has it (Director, step 3): Open with the folder icon, a separator before Merge back…, "3 changed files".
    r = await P.run(`ctx($$('.shl-wt__row').find((n) => /login-page/.test(n.textContent))); await wait(() => $('#shl-wt-item .ds-mi')); await idle(300); const m = document.getElementById('shl-wt-item'); const items = [...m.querySelectorAll('.ds-mi, [role="separator"]')];
      const at = (t) => items.findIndex((n) => n.classList.contains('ds-mi') && n.textContent.trim() === t); const svg = (t) => (items[at(t)] && items[at(t)].querySelector('svg') || {}).innerHTML;
      const o = { sepBefore: at('Merge back…') > 0 && items[at('Merge back…') - 1].getAttribute('role') === 'separator', folder: !!svg('Open') && svg('Open') === svg('Open in Files'), desc: (m.querySelector('.ds-menu__desc, .ds-sheet__info') || {}).textContent }; esc(); await idle(150); return o;`);
    ok(r.sepBefore && r.folder && /^3 changed files · /.test(r.desc || ''), at + 'a worktree\'s menu as the PC client: Open with the folder icon, a separator before Merge back…, "3 changed files"', r);
    // New worktree…
    r = await P.run(`ctx(document.querySelector('#project-list .shl-rail__it[data-project="harbour"]')); await wait(() => $('#shl-proj-menu .ds-mi')); click($$('#shl-proj-menu .ds-mi').find((n) => /New worktree/.test(n.textContent))); const d = await wait(() => $('.ds-dlg.is-open input')); await idle(300);
      const t0 = $('.ds-dlg.is-open').innerText; d.focus(); d.value = 'search-box'; d.dispatchEvent(new Event('input', { bubbles: true })); await idle(200);
      const from = $$('.ds-dlg.is-open input')[1]; const t = $('.ds-dlg.is-open').innerText; return { t0, t, ph: from && from.placeholder };`);
    ok(r.t0 && /Branch/.test(r.t0) && /From/.test(r.t0) && /In \/home\/me\/crundi-project-worktrees\/harbour\/\n/.test(r.t0) && /Create/.test(r.t0) && /A branch, tag or commit; HEAD when empty/.test(r.t0) && r.ph === 'HEAD', at + 'New worktree…: Branch, with where its folder goes; From, HEAD when empty', r);
    ok(r.t && /In \/home\/me\/crundi-project-worktrees\/harbour\/search-box/.test(r.t), at + 'New worktree…: the real folder under the branch as it is typed', r);
    if (w === 1440) await P.shot('web-new-1440');
    await P.run(`click([...document.querySelectorAll('.ds-dlg.is-open .ds-btn')].find((n) => n.textContent === 'Cancel')); await idle(300); return 1;`);
    // Remove…: what would be lost, then the branch as a tick.
    r = await P.run(`ctx($$('.shl-wt__row').find((n) => /login-page/.test(n.textContent))); await wait(() => $('#shl-wt-item .ds-mi')); click($$('#shl-wt-item .ds-mi').find((n) => /Remove/.test(n.textContent))); await wait(() => $('.ds-dlg.is-open')); await idle(400);
      const btn = [...document.querySelectorAll('.ds-dlg.is-open .ds-dlg__foot .ds-btn')].pop(); return { t: $('.ds-dlg.is-open').innerText, ok: btn && btn.textContent.trim(), danger: !!(btn && /danger/.test(btn.className)) };`);
    ok(r.t && /Its changes are lost: they are in no commit\./.test(r.t) && /login\.css/.test(r.t) && /\.env/.test(r.t) && /data\/[\s\S]*3 files, 9 B/.test(r.t), at + 'Remove…: the files that would be lost, an ignored folder as one with its count and size', r);
    ok(r.t && /node_modules\/[\s\S]*50 MB, made again when needed/.test(r.t) && /2 closed chats go with it\./.test(r.t) && /Its service web is deleted\./.test(r.t), at + 'Remove…: build folders with their size, the closed chats and the service that go with it', r);
    ok(r.t && /Also delete the branch login-page: 3 commits not merged into main/.test(r.t) && r.ok === 'Remove and lose them' && r.danger, at + 'Remove…: the branch as a tick, and "Remove and lose them" (danger)', r);
    if (w === 1440) await P.shot('web-remove-1440');
    r = await P.run(`click([...document.querySelectorAll('.ds-dlg.is-open .ds-btn')].pop()); await wait(() => !$('.ds-dlg.is-open')); await idle(300); const g = await (await fetch('/fx-get')).json(); return { removed: g.removed };`);
    ok(r.removed && r.removed.length === 1 && r.removed[0].token === 'tok1' && r.removed[0].force === true, at + 'Remove sends the preview\'s token, and force for files that would go', r);
    // Asked again (stale, confirm, unmerged): the whole new list and a fresh tick, and only then the new token.
    for (const code of (w === 1440 ? ['stale', 'confirm', 'unmerged'] : [])) {
      r = await P.run(`await fetch('/fx', { method: 'POST', body: JSON.stringify({ again: '${code}', removed: [] }) }); ctx($$('.shl-wt__row').find((n) => /login-page/.test(n.textContent))); await wait(() => $('#shl-wt-item .ds-mi')); click($$('#shl-wt-item .ds-mi').find((n) => /Remove/.test(n.textContent))); await wait(() => $('.ds-dlg.is-open')); await idle(300);
        const tick = $('.ds-dlg.is-open .shl-wt-rm__branch input'); tick.checked = true; tick.dispatchEvent(new Event('change', { bubbles: true }));
        click([...document.querySelectorAll('.ds-dlg.is-open .ds-dlg__foot .ds-btn')].pop()); await wait(() => /late\.txt/.test($('.ds-dlg.is-open').innerText)); await idle(200);
        const t = $('.ds-dlg.is-open').innerText; const t2 = $('.ds-dlg.is-open .shl-wt-rm__branch input');
        const o = { t, title: $('.ds-dlg.is-open .ds-dlg__t, .ds-dlg.is-open h2') && $('.ds-dlg.is-open .ds-dlg__t, .ds-dlg.is-open h2').textContent, tick: t2 && t2.checked };
        click([...document.querySelectorAll('.ds-dlg.is-open .ds-dlg__foot .ds-btn')].pop()); await wait(() => !$('.ds-dlg.is-open')); await idle(300);
        const g = await (await fetch('/fx-get')).json(); o.sent = g.removed; return o;`);
      ok(r.t && /late\.txt/.test(r.t) && !/login\.css/.test(r.t) && /5 commits not merged into main/.test(r.t) && r.tick === false && /Remove login-page\?/.test(r.title || r.t),
        at + code + ': the new list is drawn whole, the title stays, and the tick is drawn again, off', r);
      ok(r.sent && r.sent.length === 2 && r.sent[0].refused === code && r.sent[1].token === 'tok2' && r.sent[1].deleteBranch === false && r.sent[1].force === true,
        at + code + ': the next press sends the new token, and no branch it did not show ticked', r && r.sent);
    }
    // A refusal: why, and Close only.
    r = await P.run(`await fx({ refuse: true }); ctx($$('.shl-wt__row').find((n) => /login-page/.test(n.textContent))); await wait(() => $('#shl-wt-item .ds-mi')); click($$('#shl-wt-item .ds-mi').find((n) => /Remove/.test(n.textContent))); await wait(() => $('.ds-dlg.is-open')); await idle(300);
      const o = { t: $('.ds-dlg.is-open').innerText, btns: $$('.ds-dlg.is-open .ds-dlg__foot .ds-btn').map((n) => n.textContent) }; click([...document.querySelectorAll('.ds-dlg.is-open .ds-btn')].find((n) => n.textContent === 'Close')); await fx({ refuse: false }); await idle(300); return o;`);
    ok(r.t && /close it first/.test(r.t) && /Login form/.test(r.t) && same(r.btns, ['Close']), at + 'a refusal says why and what is in the way, with Close only', r);
    // Gone while the dialog was open: said, Close only (Director, step 3).
    r = await P.run(`await fx({ again: 'gone' }); ctx($$('.shl-wt__row').find((n) => /login-page/.test(n.textContent))); await wait(() => $('#shl-wt-item .ds-mi')); click($$('#shl-wt-item .ds-mi').find((n) => /Remove/.test(n.textContent))); await wait(() => $('.ds-dlg.is-open')); await idle(300);
      click([...document.querySelectorAll('.ds-dlg.is-open .ds-dlg__foot .ds-btn')].pop()); await wait(() => /That worktree is gone/.test(($('.ds-dlg.is-open') || {}).innerText || '')); await idle(200);
      const o = { t: ($('.ds-dlg.is-open') || {}).innerText, btns: $$('.ds-dlg.is-open .ds-dlg__foot .ds-btn').map((n) => n.textContent) }; click([...document.querySelectorAll('.ds-dlg.is-open .ds-btn')].find((n) => n.textContent === 'Close')); await idle(300); return o;`);
    ok(r.t && /That worktree is gone/.test(r.t) && same(r.btns, ['Close']), at + 'Remove when it went away meanwhile: said, with Close only', r);
    // Clean up: asked first about commits only a gone one holds.
    r = await P.run(`ctx($$('.shl-wt__row').find((n) => /old-idea/.test(n.textContent))); await wait(() => $('#shl-wt-item .ds-mi')); click($$('#shl-wt-item .ds-mi').find((n) => /Clean up/.test(n.textContent))); await wait(() => $('.ds-dlg.is-open')); await idle(300); return { t: $('.ds-dlg.is-open').innerText, list: LOSE() };`);
    ok(r.t && /2 commits/.test(r.t), at + 'Clean up says first that a gone one alone holds 2 commits', r);
    ok(same(r.list, [['old-idea', '2 commits']]), at + 'F96: one holding: named in the list under the sentence, with its count at the row\'s end', r);
    r = await P.run(`click([...document.querySelectorAll('.ds-dlg.is-open .ds-btn')].pop()); await wait(() => !$('.ds-dlg.is-open')); await idle(400); const g = await (await fetch('/fx-get')).json(); return { pruned: g.pruned.slice(-1) };`);
    ok(r.pruned && r.pruned[0] && same(r.pruned[0].force, ['harbour@old-idea-451c41']), at + 'forgetting them anyway sends force: the worktrees it was told of, only (review F58)', r);
    // F96: two holding, then one git could not count: each named with what it holds, as both apps list them.
    // (The last Clean up's toast gone first, for the picture.)
    // `seen`: a row only the new list has, waited for before Clean up is asked (a row already there would not say
    // the list was read again: under load the dialog could open on the old one).
    const cleanAsk = (o, seen) => P.run(`await wait(() => !$$('body *').some((n) => !n.children.length && /^Forgot /.test(n.textContent)), 9000); await fx(${JSON.stringify(o)}); await ev('worktrees', { project: 'harbour', rev: '${o.rev}' }); await wait(() => $$('.shl-wt__row').some((n) => n.textContent.includes(${JSON.stringify(seen)}))); await settle();
      ctx($$('.shl-wt__row').find((n) => /old-idea/.test(n.textContent))); await wait(() => $('#shl-wt-item .ds-mi')); click($$('#shl-wt-item .ds-mi').find((n) => /Clean up/.test(n.textContent))); await wait(() => $('.ds-dlg.is-open .ds-lose')); await idle(300);
      const d = $('.ds-dlg.is-open'), p = d.querySelector('.ds-dlg__p'), l = d.querySelector('.ds-lose'), n = l.querySelector('.ds-lose__n'), k = l.querySelector('.ds-lose__k');
      return { title: d.querySelector('.ds-dlg__t').textContent, list: LOSE(), under: !!(p && (p.compareDocumentPosition(l) & 4)), mono: n.classList.contains('ds-mono'), kRight: Math.round(l.getBoundingClientRect().right - k.getBoundingClientRect().right), quiet: getComputedStyle(k).color !== getComputedStyle(n).color };`);
    r = await cleanAsk({ two: true, rev: 'f96.1' }, 'spike/cache');
    ok(r.title === 'Clean up 2 worktrees?' && same(r.list, [['old-idea', '2 commits'], ['spike/cache', '1 commit']]), at + 'F96: Clean up lists the two that hold commits: name, then "2 commits" / "1 commit"', r);
    ok(r.under && !r.mono && r.kRight > 0 && r.kRight < 24 && r.quiet, at + 'F96: the list under the sentence, the name plain, the count quiet at the row\'s end', r);
    if (w === 1440) await P.shot('web-cleanup-two-1440');
    await P.run(`esc(); await wait(() => !$('.ds-dlg.is-open')); await idle(200);`);
    r = await cleanAsk({ two: true, uncounted: true, rev: 'f96.2' }, '59fd93f');
    ok(same(r.list, [['old-idea', '2 commits'], ['spike/cache', '1 commit'], ['59fd93f', 'commits git could not count']]), at + 'F96: one git could not count says so in its row', r);
    await P.run(`esc(); await wait(() => !$('.ds-dlg.is-open')); await fx({ two: false, uncounted: false, rev: 'f96.3' }); await ev('worktrees', { project: 'harbour', rev: 'f96.3' }); await wait(() => !$$('.shl-wt__row').some((n) => /spike\\/cache/.test(n.textContent))); await settle();`);
    // F60 d: an event for a project whose list was never read takes the count it carries; the projects are not read again.
    r = await P.run(`await idle(500); const a = CALLS.length; await ev('worktrees', { project: 'notes', rev: 'b.9', count: 2 }); await wait(() => document.querySelector('.shl-wt-arrow[data-wtp="notes"]'), 2000); await idle(700); await ev('worktrees', { project: 'notes', rev: 'b.10', count: 2 }); await idle(700);
      return { arrow: !!document.querySelector('.shl-wt-arrow[data-wtp="notes"]'), calls: CALLS.slice(a) };`);
    ok(r.arrow && r.calls && !r.calls.some((c) => /\/api\/projects/.test(c)) && !r.calls.some((c) => /\/api\/worktrees/.test(c)), at + 'F60 d: an event for a list never read: its count from the event, nothing read', r);
    await common(P.run, at);
  }

  // ─── The 56 rail: the arrow under the square, its rows as a menu ───
  for (const [w, h] of [[1440, 900], [800, 900]]) {
    const at = 'rail at ' + w + ': ';
    const P = await page(w, h, false, 'names=0');
    let r = await P.run(up);
    // F60 b: right-click on a project's square: its menu, Clean up once its list says something is gone.
    r = await P.run(`await idle(300); ctx(document.querySelector('#project-list .shl-rail__it[data-project="harbour"]')); await wait(() => $$('#shl-proj-menu .ds-mi').some((n) => /Clean up/.test(n.textContent)), 3000); const d = $$('#shl-proj-menu .ds-mi').map((n) => n.textContent.trim()); esc(); await idle(200); return { d };`);
    ok(r.d && r.d[0] === 'Open' && r.d.includes('New worktree…') && r.d.includes('Clean up 1 gone'), at + 'F60 b: right-click on a project: Open, New worktree…, Clean up when something is gone', r);
    r = await P.run(`await idle(300); const ra = $$('.shl-wt-rarrow').map((n) => n.dataset.wtp); click(document.querySelector('.shl-wt-rarrow[data-wtp="harbour"]')); await wait(() => $('#shl-wt-menu .ds-mi')); await settle();
      const rows = $$('#shl-wt-menu .ds-mi').map((n) => n.textContent.trim()); const g = $$('#shl-wt-menu .ds-mi').find((n) => /Collaborators/.test(n.textContent)); click(g); await idle(300);
      const svgs = (n) => n ? [...n.querySelectorAll('svg')].map((s) => s.innerHTML) : [];
      const branchIc = svgs($('#shl-wt-menu [data-worktree-row="harbour@login-page-3fa91c"]'))[0], grpIc = svgs($('#shl-wt-menu [data-worktree-group="collaborator"]'))[0], lena = svgs($('#shl-wt-menu [data-worktree-row="harbour@lena-ed1cc2"]'));
      const f98 = { branch: !!branchIc && lena.includes(branchIc), grp: !!grpIc && grpIc !== branchIc && !lena.includes(grpIc) };
      return { f98, ra, rows, stays: !!$('#shl-wt-menu .ds-mi'), after: $$('#shl-wt-menu .ds-mi').map((n) => n.textContent.trim()), hooks: $$('#shl-wt-menu [data-worktree-row]').map((n) => n.dataset.worktreeKind), groups: $$('#shl-wt-menu [data-worktree-group]').map((n) => n.dataset.worktreeGroup) };`);
    ok(r.hooks && r.hooks.includes('crundi') && r.hooks.includes('collaborator') && r.hooks.length >= 5 && same(r.groups, ['factory', 'collaborator']), at + 'F56: the menu\'s rows and groups have the same hooks as the list\'s', r);
    ok(same(r.ra, ['harbour', 'atlas']), at + 'an arrow under each square with worktrees', r);
    ok(r.rows && /^detached/.test(r.rows[0]) && /^login-page/.test(r.rows[2]) && r.rows.some((t) => /^New worktree/.test(t)), at + 'its rows as a menu beside the rail, in the PC\'s order (F99), then New worktree…', r);
    ok(r.f98 && r.f98.branch && r.f98.grp, at + 'F98: in the menu, Lena\'s row carries the branch icon, Collaborators keeps its own', r);
    ok(r.stays && r.after.some((t) => /^Lena/.test(t)), at + 'a group opens in the menu, which stays open', r);
    await P.shot('web-rail56-' + w);
    // The owner's try, 31 Dec: a group opened in the menu draws the rail again, and the menu jumped to the page's corner.
    r = await P.run(`const M = () => $('#shl-wt-menu'), box = () => { const b = M().getBoundingClientRect(); return [b.left, b.top, b.bottom].map(Math.round); };
      const grp = (re) => $$('#shl-wt-menu [data-action="shl-wt-group"]').find((n) => re.test(n.textContent));
      const arrow = () => document.querySelector('.shl-wt-rarrow[data-wtp="harbour"]');
      const was = arrow(), at0 = box(), out = { at0, steps: [] };
      const step = async (what) => { await idle(200); out.steps.push([what, ...box(), arrow() !== was]); };
      click(grp(/Collaborators/)); await step('folded'); click(grp(/Factory/)); await step('another opened'); click(grp(/Collaborators/)); await step('both open');
      await fx({ clash: true, rev: 'jump.' + ${w} }); await ev('worktrees', { project: 'harbour', rev: 'jump.' + ${w} }); await idle(300); await step('an event');
      await fx({ clash: false, rev: 'jump2.' + ${w} }); await ev('worktrees', { project: 'harbour', rev: 'jump2.' + ${w} }); await idle(300);
      out.vh = innerHeight; out.exp = arrow().getAttribute('aria-expanded'); esc(); await idle(200); out.closed = !M() || M().hidden; out.expOff = arrow().getAttribute('aria-expanded');
      return out;`);
    ok(r.steps && r.steps.length === 4 && r.steps.some((s) => s[4]) && r.steps.every((s) => Math.abs(s[1] - r.at0[0]) <= 1 && Math.abs(s[2] - r.at0[1]) <= 1 && s[3] <= r.vh), at + 'groups opened and closed in the menu, and an event: the rail is drawn again, the menu stays where it is, inside the window', r);
    ok(r.exp === 'true' && r.closed && r.expOff === 'false', at + 'the arrow there now is the open menu\'s', r);
    await common(P.run, at);
  }
  // A low window: the menu has no room to grow under it, so its rows scroll inside and it still does not move.
  {
    const at = 'rail at 800 by 420: ';
    const P = await page(800, 420, false, 'names=0');
    let r = await P.run(up);
    r = await P.run(`await idle(300); click(document.querySelector('.shl-wt-rarrow[data-wtp="harbour"]')); await wait(() => $('#shl-wt-menu [data-action="shl-wt-group"]')); await settle();
      const M = $('#shl-wt-menu'), box = () => { const b = M.getBoundingClientRect(); return [b.left, b.top, b.bottom].map(Math.round); }; const at0 = box(); const steps = [];
      for (const re of [/Collaborators/, /Factory/, /Collaborators/, /Factory/]) { click($$('#shl-wt-menu [data-action="shl-wt-group"]').find((n) => re.test(n.textContent))); await idle(200); const g = $$('#shl-wt-menu [data-action="shl-wt-group"]').find((n) => re.test(n.textContent)).getBoundingClientRect(), b = M.getBoundingClientRect(); steps.push([...box(), g.top >= b.top - 1 && g.bottom <= b.bottom + 1]); }
      esc(); return { at0, steps, vh: innerHeight };`);
    ok(r.steps && r.steps.every((s) => Math.abs(s[0] - r.at0[0]) <= 1 && Math.abs(s[1] - r.at0[1]) <= 1 && s[2] <= r.vh && s[3]), at + 'the menu keeps its place and scrolls inside, the group pressed in view', r);
    await common(P.run, at);
  }

  // ─── The phone: the sheet, the strip, and a link to a gone worktree ───
  {
    const at = 'phone at 390: ';
    const P = await page(390, 844, true, 'names=1&open=' + encodeURIComponent('{"harbour":1}'));
    let r = await P.run(up);
    // The strip: a worktree's chat says its branch (beside the title, or in the tip while the shown chip has a word).
    r = await P.run(`await idle(300); return { chips: $$('#shl-strip .ds-chip').map((n) => ({ t: n.textContent, tip: n.title, wt: (n.querySelector('.ds-chip__wt') || {}).textContent || '' })) };`);
    ok(r.chips && r.chips.filter((c) => /login-page/.test(c.tip) || c.wt === 'login-page').length === 1 && r.chips.every((c) => !c.wt || c.wt === 'login-page'), at + 'the strip: a worktree\'s chat says its branch', r);
    r = await P.run(`click(document.getElementById('shl-proj')); await wait(() => $('#shl-projects .shl-wt__row')); await settle(); return { rows: $$('#shl-projects .shl-wt__row').map((n) => n.textContent.trim()).slice(0, 3), arrow: $$('#shl-projects .shl-prow__wt').length };`);
    ok(r.arrow === 2 && r.rows && /^detached/.test(r.rows[0]) && /^login-page/.test(r.rows[2]), at + 'the project sheet: an arrow on a project with worktrees, its rows under it (F99, the PC\'s order)', r);
    await P.shot('web-sheet-390');
    // F91 in the sheet: drawn again by an event, focus stays on the row and on the arrow it was on.
    r = await P.run(`let k = 0; const B = document.querySelector('#shl-projects .shl-sheet__body');
      const flip = async () => { k++; const was = document.querySelector('#shl-projects [data-worktree-row="harbour@login-page-3fa91c"]'); await fx({ clash: k % 2 === 1, rev: 'f91p.' + k }); await ev('worktrees', { project: 'harbour', rev: 'f91p.' + k }); const d = await wait(() => was && !was.isConnected, 4000); await idle(150); return !!d; };
      const on = () => { const a = document.activeElement; return a && B.contains(a) ? (a.dataset.worktreeRow || 'arrow=' + (a.dataset.worktreeToggle || '')) : (a ? a.tagName : 'none'); };
      const top = B.scrollTop; document.querySelector('#shl-projects [data-worktree-row="harbour@login-page-3fa91c"]').focus({ preventScroll: true }); const row0 = on(); const d1 = await flip(); const row1 = on();
      document.querySelector('#shl-projects .shl-prow__wt[data-worktree-toggle="harbour"]').focus({ preventScroll: true }); const ar0 = on(); const d2 = await flip(); const ar1 = on();
      if (k % 2) await flip(); await settle(); return { d1, d2, row0, row1, ar0, ar1, moved: Math.abs(B.scrollTop - top) };`);
    ok(r.d1 && r.d2 && r.row0 === 'harbour@login-page-3fa91c' && r.row1 === r.row0 && r.ar0 === 'arrow=harbour' && r.ar1 === r.ar0 && r.moved <= 1, at + 'F91: the sheet drawn again keeps focus on the row or the arrow it was on, not scrolled', r);
    // F96 on the phone: the two that hold commits listed in the question, as Android's sheet.
    r = await P.run(`await fx({ two: true, rev: 'f96p.1' }); await ev('worktrees', { project: 'harbour', rev: 'f96p.1' }); await wait(() => $$('#shl-projects .shl-wt__row').some((n) => /spike\\/cache/.test(n.textContent))); await settle();
      click($$('#shl-projects .shl-wt__row').find((n) => /old-idea/.test(n.textContent))); await wait(() => $$('.ds-mi, .ds-sheet__row').find((n) => /^Clean up/.test(n.textContent.trim()) && !n.closest('#shl-projects')));
      click($$('.ds-mi, .ds-sheet__row').find((n) => /^Clean up/.test(n.textContent.trim()) && !n.closest('#shl-projects'))); await wait(() => $('.ds-dlg.is-open .ds-lose')); await idle(400);
      return { title: ($('.ds-dlg.is-open .ds-dlg__t') || {}).textContent, list: LOSE() };`);
    ok(r.title === 'Clean up 2 worktrees?' && same(r.list, [['old-idea', '2 commits'], ['spike/cache', '1 commit']]), at + 'F96: Clean up lists the two that hold commits, each with its count', r);
    await P.shot('web-cleanup-two-390');
    await P.run(`click($$('.ds-dlg.is-open .ds-btn').find((n) => n.textContent.trim() === 'Cancel')); await wait(() => !$('.ds-dlg.is-open')); await fx({ two: false, rev: 'f96p.2' }); await ev('worktrees', { project: 'harbour', rev: 'f96p.2' }); await idle(300);
      if (!$('#shl-projects .shl-wt__row')) { click(document.getElementById('shl-proj')); } await wait(() => $('#shl-projects .shl-wt__row') && !$$('#shl-projects .shl-wt__row').some((n) => /spike\\/cache/.test(n.textContent))); await settle();`);
    r = await P.run(`click($$('#shl-projects .shl-wt__row').find((n) => /login-page/.test(n.textContent))); await wait(() => !document.getElementById('current-worktree').hidden); await settle(); const b = document.getElementById('shl-proj').getBoundingClientRect(); const wtE = document.getElementById('current-worktree');
      return { wt: wtE.textContent, h: Math.round(b.height), name: document.getElementById('current-project').getClientRects().length, pic: document.getElementById('shl-proj-pic').getClientRects().length, shown: wtE.innerText.trim(), cut: wtE.scrollWidth > wtE.clientWidth + 1, word: document.getElementById('shl-word').getClientRects().length + document.querySelector('.shl-slash').getClientRects().length, mark: document.getElementById('shl-mark').getClientRects().length };`);
    ok(r.wt === '/ login-page' && r.h <= 32, at + 'a worktree opened from the sheet; the top bar keeps one line', r);
    ok(r.name === 0 && r.pic === 1 && r.shown === 'login-page', at + 'short of room the project\'s name and the slash go, its picture stays, the branch shows', r);
    ok(r.word === 0 && r.mark === 1 && r.cut === false, at + 'the word crundi and its slash go too (the robot stays), and the branch is not cut', r);
    await P.shot('web-opened-390');
    await common(P.run, at);
  }
  {
    const at = 'a link to a worktree: ';
    const P = await page(1440, 900, false, 'names=1&hash=' + encodeURIComponent('#pc-open=' + encodeURIComponent('harbour@login-page-3fa91c') + '&path=' + encodeURIComponent('/home/me/wt/login-page/src')));
    let r = await P.run(up);
    r = await P.run(`await wait(() => !document.getElementById('current-worktree').hidden, 5000); await settle(); return { name: document.getElementById('current-project').textContent, wt: document.getElementById('current-worktree').textContent };`);
    ok(r.name === 'Harbour' && r.wt === '/ login-page', at + 'opens it', r);
  }
  {
    const at = 'a link to a gone worktree: ';
    const P = await page(1440, 900, false, 'names=1&hash=' + encodeURIComponent('#pc-open=' + encodeURIComponent('harbour@old-idea-451c41') + '&path=' + encodeURIComponent('/home/me/wt/old-idea/out')));
    let r = await P.run(up);
    r = await P.run(`await wait(() => $('.ds-toast.is-open'), 4000); await settle(); return { toast: ($('.ds-toast') || {}).textContent, name: document.getElementById('current-project').textContent, wt: document.getElementById('current-worktree').hidden };`);
    ok(/gone/.test(r.toast || '') && r.name === 'Harbour' && r.wt, at + 'opens its project and says so', r);
    await common(P.run, at);
  }
  // F59: a reload opens the worktree that was open, if it is still there; a gone one, its project, said so.
  {
    const at = 'a reload in a worktree: ';
    let P = await page(1440, 900, false, 'names=1&last=' + encodeURIComponent('harbour@login-page-3fa91c'));
    let r = await P.run(up);
    r = await P.run(`await wait(() => !document.getElementById('current-worktree').hidden, 5000); await settle(); return { name: document.getElementById('current-project').textContent, wt: document.getElementById('current-worktree').textContent };`);
    ok(r.name === 'Harbour' && r.wt === '/ login-page', at + 'F59: opens it again', r);
    // F100, as the PC client: its project's rows open, its row marked and in view; its group open when it is in one;
    // from the list the page reads anyway (no request of its own); what the person closes afterwards stays closed.
    const seen = (rowSel, boxSel) => `const on = $(${JSON.stringify(rowSel)}); const box = $(${JSON.stringify(boxSel)}); const a = on && on.getBoundingClientRect(), b = box && box.getBoundingClientRect();
      const inView = !!(a && b && a.height && a.top >= Math.max(0, b.top) - 1 && a.bottom <= Math.min(innerHeight, b.bottom) + 1);
      let scrolled = 0; for (let n = on && on.parentElement; n; n = n.parentElement) scrolled = Math.max(scrolled, n.scrollTop);`;
    r = await P.run(`await wait(() => $('#project-list .shl-wt__row.is-on'), 4000); await settle(); ${seen('#project-list .shl-wt__row.is-on', '#project-list')}
      return { open: document.querySelector('[data-worktree-toggle="harbour"]').getAttribute('aria-expanded'), on: on && on.dataset.alias, cur: on && on.getAttribute('aria-current'), inView, asked: wt() };`);
    ok(r.open === 'true' && r.on === 'harbour@login-page-3fa91c' && r.cur === 'true' && r.inView && r.asked && r.asked.length === 1, at + 'F100: its project\'s rows open, its row marked and in view, from the one read the open worktree makes anyway', r);
    P = await page(1440, 900, false, 'names=1&last=' + encodeURIComponent('atlas@w90-abcdef'));
    r = await P.run(up);
    r = await P.run(`await wait(() => $('#project-list .shl-wt__row.is-on'), 5000); await settle(); ${seen('#project-list .shl-wt__row.is-on', '#project-list')}
      return { on: on && on.dataset.alias, inView, scrolled, asked: wt().length };`);
    ok(r.on === 'atlas@w90-abcdef' && r.inView && r.scrolled > 0 && r.asked === 1, at + 'F100: far down a list of a hundred, its row is scrolled into view', r);
    await still(P.run, at + 'F100, after it: ');
    r = await P.run(`click(document.querySelector('.shl-wt-arrow[data-wtp="atlas"]')); await idle(300); await ev('worktrees', { project: 'atlas', rev: 'f100.1' }); await idle(800); await settle();
      return { open: document.querySelector('[data-worktree-toggle="atlas"]').getAttribute('aria-expanded'), rows: $$('.shl-wt[data-wtp="atlas"] .shl-wt__row').length };`);
    ok(r.open === 'false' && r.rows === 0, at + 'F100: closed by the person, it stays closed when its list is read again', r);
    P = await page(1440, 900, false, 'names=1&last=' + encodeURIComponent('harbour@lena-ed1cc2'));
    r = await P.run(up);
    r = await P.run(`await wait(() => $('#project-list .shl-wt__row.is-on'), 5000); await settle();
      return { grp: (document.querySelector('#project-list [data-worktree-group="collaborator"]') || { getAttribute: () => '' }).getAttribute('aria-expanded'), other: (document.querySelector('#project-list [data-worktree-group="factory"]') || { getAttribute: () => '' }).getAttribute('aria-expanded'), on: ($('#project-list .shl-wt__row.is-on') || {}).textContent };`);
    ok(r.grp === 'true' && r.other === 'false' && /^Lena/.test((r.on || '').trim()), at + 'F100: in a group, that group is open too (the others not), its row marked', r);
    // The phone's sheet the same.
    P = await page(390, 844, true, 'names=1&last=' + encodeURIComponent('atlas@w90-abcdef'));
    r = await P.run(up);
    r = await P.run(`await wait(() => !document.getElementById('current-worktree').hidden, 5000); await settle(); click(document.getElementById('shl-proj')); await wait(() => $('#shl-projects .shl-wt__row.is-on'), 4000); await idle(400);
      ${seen('#shl-projects .shl-wt__row.is-on', '#shl-projects .shl-sheet__body')}
      return { on: on && on.dataset.alias, inView, open: (document.querySelector('#shl-projects [data-worktree-toggle="atlas"]') || { getAttribute: () => '' }).getAttribute('aria-expanded') };`);
    ok(r.on === 'atlas@w90-abcdef' && r.inView && r.open === 'true', at + 'F100: on the phone, the project sheet has its rows open and its row marked and in view', r);
    P = await page(390, 844, true, 'names=1&last=' + encodeURIComponent('harbour@lena-ed1cc2'));
    r = await P.run(up);
    r = await P.run(`await wait(() => !document.getElementById('current-worktree').hidden, 5000); await settle(); click(document.getElementById('shl-proj')); await wait(() => $('#shl-projects .shl-wt__row.is-on'), 4000); await idle(300);
      return { grp: (document.querySelector('#shl-projects [data-worktree-group="collaborator"]') || { getAttribute: () => '' }).getAttribute('aria-expanded'), on: ($('#shl-projects .shl-wt__row.is-on') || {}).textContent };`);
    ok(r.grp === 'true' && /^Lena/.test((r.on || '').trim()), at + 'F100: on the phone, its group open too', r);
    if (SHOTS) await P.shot('web-reload-group-390');
    P = await page(1440, 900, false, 'names=1&last=' + encodeURIComponent('harbour@old-idea-451c41'));
    r = await P.run(up);
    r = await P.run(`await wait(() => $('.ds-toast.is-open'), 4000); await settle(); return { toast: ($('.ds-toast') || {}).textContent, name: document.getElementById('current-project').textContent, wt: document.getElementById('current-worktree').hidden };`);
    ok(/That worktree is gone/.test(r.toast || '') && r.name === 'Harbour' && r.wt, at + 'F59: a gone one: its project, and "That worktree is gone"', r);
    await common(P.run, at);
  }
} finally {
  for (const k of keys) await H({ type: 'browserClose', key: k }).catch(() => {});
  await headless.shutdown().catch(() => {});
  for (const s of streams) { try { s.end(); } catch { /* gone */ } }
  wss.close();
  server.close();
}
if (realHome) process.env.HOME = realHome;
rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
console.log(`\nworktrees ui: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
