#!/usr/bin/env node
/**
 * test-worktrees-routes.mjs — worktrees asked of a real server (docs/build/next-4.md B, C, D).
 *
 * One server on 127.0.0.1 with throwaway data and repositories, the owner and a real collaborator (Ann, on "mine"),
 * and stand-in chats (no Claude is started). Checks by what the server answers:
 *   - the capability, the arrow's count in /api/projects and /api/state (the owner's only);
 *   - GET /api/worktrees, GET /api/worktrees/remove, POST /api/worktrees/do, and the `worktrees` event to the
 *     owner's pages only;
 *   - a collaborator against every new route, every MCP tool, a worktree's alias on old routes (git, files, Kanban,
 *     chats, terminals, services) and the worktree's folder: refused each time;
 *   - a worktree's alias: its folder for git, its project for Kanban (HTTP and MCP), `worktree` on its chats;
 *   - Remove through the route and through MCP: busy, what would be lost, the token, never forced by MCP;
 *   - card cfe17c00207401d1: main-gone in info, repos and the worktree route; `label` on each repository.
 * Windows-safe: a made home, no fixed port, no paths compared as text.
 *
 * Run: node scripts/test-worktrees-routes.mjs
 */
import { mkdirSync, writeFileSync, existsSync, rmSync, realpathSync, readFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { sandbox } from './git-fixture.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => import(pathToFileURL(join(ROOT, p)).href);
const wait = (ms) => new Promise((f) => setTimeout(f, ms));
let failed = 0;
const ok = (c, name, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + name + (c || extra === undefined ? '' : ' ' + JSON.stringify(extra).slice(0, 500))); if (!c) failed++; };
const same = (a, b) => { try { return realpathSync.native(a) === realpathSync.native(b); } catch { return resolve(a) === resolve(b); } };

const sb = sandbox('wt-routes');
// Its folder goes however the run ends: a check that throws, ^C, a timeout (Director, step 4).
process.on('exit', () => sb.done());
for (const [s, c] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) process.on(s, () => process.exit(c));
const data = join(sb.root, 'data');
mkdirSync(data);
for (const k of Object.keys(process.env)) if (/^(TELEGRAM|CLOUDFLARE|CF_|CRUNDI_|ALLOWED_)/.test(k)) delete process.env[k];
Object.assign(process.env, {
  DATA_DIR: data, DOTENV_PATH: join(data, '.env'), PROJECTS_DIR: join(sb.root, 'none'),
  COLLAB_WORKTREES_DIR: join(sb.root, 'collab'), FACTORY_WORKTREES_DIR: join(sb.root, 'factory'), PROJECT_WORKTREES_DIR: join(sb.root, 'pw'),
  HOMEPOOL_DISABLE: '1', DISABLE_TUNNEL: '1', WEB_HOST: '127.0.0.1',
  // No probe of Deepgram's hosts (a TCP connect at start): this test reaches nothing outside.
  DEEPGRAM_HOST: 'api.deepgram.com',
});
writeFileSync(process.env.DOTENV_PATH, '');
const G = (dir, ...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const projects = {};
for (const p of ['mine', 'other']) {
  const dir = sb.repo(p);
  sb.write(dir, '.gitignore', '.env\n'); sb.write(dir, 'a.txt', 'a\n'); sb.commit(dir, 'First');
  projects[p] = { path: dir, name: p };
}
// Two repositories of one name inside "other": their labels tell them apart.
for (const d of ['work/api', 'old/api']) { const r = join(projects.other.path, d); mkdirSync(r, { recursive: true }); G(r, 'init', '-q', '-b', 'main'); writeFileSync(join(r, 'f'), 'x'); G(r, 'add', '.'); G(r, 'commit', '-qm', 'x'); }
// A worktree whose main repository is gone, as a project of its own.
const doomed = sb.repo('doomed'); sb.write(doomed, 'a.txt', 'a\n'); sb.commit(doomed, 'First');
const orphan = join(sb.root, 'orphan'); G(doomed, 'worktree', 'add', '-q', '-b', 'o', orphan);
rmSync(doomed, { recursive: true, force: true });
projects.orphan = { path: orphan, name: 'orphan' };
writeFileSync(join(data, 'projects.json'), JSON.stringify(projects));

const { config } = await mod('src/config.js');
if (!String(config.dataDir).startsWith(sb.root)) throw new Error('not the throwaway data: ' + config.dataDir);
Object.assign(config, { tlsMode: 'off', webPort: 0 });
const collaborators = await mod('src/collaborators.js');
const { createWebApp } = await mod('src/webapp.js');
const kanban = await mod('src/kanban-store.js');

// ─── Stand-in chats ───
const chats = [];
const turnEnds = [];
const claudeUi = new Proxy({
  list: () => chats, has: (id) => chats.some((c) => c.id === id), meta: (id) => { const c = chats.find((x) => x.id === id); return c ? { ...c, alias: c.project, cwd: c.cwd || '' } : null; },
  entriesForAlias: () => [], closeCollaboratorSessions: () => [], onTurnEnd: (f) => turnEnds.push(f),
  create: async (alias) => ({ ok: true, id: 'made', project: String(alias).toLowerCase(), kind: 'ui' }),
  // The snapshot as claude-ui.js gives it: project the chat's alias (a worktree's is the @ alias).
  history: (id) => { const c = chats.find((x) => x.id === id); return c ? { id: c.id, project: c.project, title: c.title, kind: 'ui', messages: [], cwd: c.cwd || '' } : null; },
}, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : () => null) });

const app = createWebApp({ config, claudeTerminals: null, claudeUi, bot: null, mcpDispatch: async () => ({ ok: true }), serverLogs: [], onServerLog: () => {}, getChatId: () => null, setChatId: () => {} });
await app.start(0);
const base = 'http://127.0.0.1:' + app.getPort();
const call = async (token, method, path, body) => {
  const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let d; try { d = JSON.parse(text); } catch { d = { text }; }
  return { status: r.status, d };
};
const stream = async (token) => {
  const stop = new AbortController();
  const res = await fetch(base + '/api/events?token=' + encodeURIComponent(token), { signal: stop.signal });
  const s = { heard: [], close: () => stop.abort(), of: (n) => s.heard.filter((e) => e.name === n) };
  (async () => { let buf = ''; try { for await (const c of res.body) { buf += Buffer.from(c).toString('utf8'); for (let i; (i = buf.indexOf('\n\n')) >= 0; buf = buf.slice(i + 2)) { const m = /(?:^|\n)event: (.*)\ndata: (.*)$/.exec(buf.slice(0, i)); if (m) s.heard.push({ name: m[1], data: JSON.parse(m[2]) }); } } } catch { /* closed */ } })();
  await wait(150);
  return s;
};
// This test asks nothing of the internet.
{ const realFetch = globalThis.fetch; globalThis.fetch = (u, o) => (/^http:\/\/127\.0\.0\.1:/.test(String(u)) ? realFetch(u, o) : Promise.reject(new Error('this test asks nothing of the internet'))); }
const apiKey = (await import('node:fs')).readFileSync(join(data, '.api-key'), 'utf8').trim();
const mcp = (key, tool, args) => fetch(base + '/api/mcp/call', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Api-Key': key }, body: JSON.stringify({ tool, args }) }).then(async (x) => ({ status: x.status, d: await x.json() }));

try {
  const owner = (await call('', 'POST', '/api/auth/setup', { method: 'password', password: 'the-owners-password' })).d.token;
  const c = await collaborators.createMany({ name: 'Ann', projects: ['mine'], days: 1 });
  const ann = (await call('', 'POST', '/api/auth/collab', { name: 'Ann', passcode: c.passcode })).d.token;
  const annKey = collaborators.apiKeyOf(c.collaborators[0].id);
  ok(!!owner && !!ann && !!annKey, 'the owner and Ann are signed in');

  const hs = await call(owner, 'GET', '/api/handshake');
  ok((hs.d.server?.capabilities || hs.d.capabilities || []).includes('worktrees'), 'the server names the capability worktrees', hs.d);

  // ─── Create, through the route ───
  const ownerEv = await stream(owner), annEv = await stream(ann);
  const made = await call(owner, 'POST', '/api/worktrees/do', { act: 'create', project: 'mine', branch: 'login-page' });
  ok(made.status === 200 && made.d.ok && /^mine@login-page-[0-9a-f]{6}$/.test(made.d.worktree.alias) && same(made.d.worktree.dir, join(sb.root, 'pw', 'mine', 'login-page')), 'create: made in Crundi\'s root, with its alias', made.d);
  const wdir = made.d.worktree.dir;
  const WA = made.d.worktree.alias, WID = WA.split('@')[1], WQ = encodeURIComponent(WA);
  await wait(200);
  ok(ownerEv.of('worktrees').some((e) => e.data.project === 'mine' && e.data.rev), 'the owner\'s page hears the worktrees event');
  ok(annEv.of('worktrees').length === 0, 'Ann\'s page does not');

  // ─── The count, the owner's only ───
  const pr = await call(owner, 'GET', '/api/projects');
  ok(pr.d.projects.find((p) => p.alias === 'mine').worktrees === 2 && pr.d.projects.find((p) => p.alias === 'other').worktrees === 0, '/api/projects: each project with its worktrees count (Ann\'s and the new one)');
  ok(!pr.d.projects.some((p) => p.alias.includes('@')), '/api/projects: no worktree is a project of the list');
  const st = await call(owner, 'GET', '/api/state');
  ok(st.d.projects.find((p) => p.alias === 'mine').worktrees === 2, '/api/state: the same count');
  const apr = await call(ann, 'GET', '/api/projects'), ast = await call(ann, 'GET', '/api/state');
  ok(apr.d.projects.length === 1 && !('worktrees' in apr.d.projects[0]) && !('worktrees' in ast.d.projects[0]), 'Ann\'s /api/projects and /api/state carry no count', [apr.d.projects, ast.d.projects]);

  // ─── A still screen starts no git: the count, the state, the projects ───
  {
    const { createRequire, syncBuiltinESMExports } = await import('node:module');
    const cp = createRequire(import.meta.url)('node:child_process');
    const was = cp.spawn; let gits = 0;
    cp.spawn = function (cmd, ...rest) { if (/(^|[\\/])git(\.exe)?$/i.test(String(cmd))) gits++; return was.call(this, cmd, ...rest); };
    syncBuiltinESMExports();
    for (let i = 0; i < 10; i++) { await call(owner, 'GET', '/api/state'); await call(owner, 'GET', '/api/projects'); await call(owner, 'GET', '/api/terminals'); }
    await wait(1200);
    const still = gits;
    await call(owner, 'GET', '/api/worktrees?project=mine');
    cp.spawn = was; syncBuiltinESMExports();
    ok(still === 0 && gits > 0, 'no git for the count, the state or the projects; git only when the rows are asked for', { still, gits });
  }

  // ─── The list ───
  const L = await call(owner, 'GET', '/api/worktrees?project=mine');
  ok(L.status === 200 && L.d.ok && L.d.repo === true && L.d.branch === 'main' && L.d.worktrees.length === 2 && L.d.worktrees[0].kind === 'crundi' && L.d.worktrees[0].state === 'ok', 'GET /api/worktrees: the shape of B', L.d);
  const madeRow = L.d.worktrees.find((w) => w.alias === WA);
  ok(madeRow && made.d.worktree.project === madeRow.project && madeRow.project === null, 'create answers project as the list has it (null), never the @ alias (server review F12)', [made.d.worktree.project, madeRow && madeRow.project]);
  const annsRow = L.d.worktrees[1];
  ok(annsRow.kind === 'collaborator' && annsRow.owner.label === 'Ann' && annsRow.owner.running === true, 'Ann\'s real worktree: a collaborator\'s, named, her access open', annsRow);
  const annsRm = await call(owner, 'GET', '/api/worktrees/remove?alias=' + encodeURIComponent(annsRow.alias));
  ok(annsRm.d.can === false && annsRm.d.code === 'collaborator', 'Remove refuses a collaborator\'s open session (a real one)', annsRm.d);
  const S = await call(owner, 'GET', `/api/worktrees?project=mine&since=${encodeURIComponent(L.d.rev)}`);
  ok(S.d.same === true && S.d.rev === L.d.rev, 'since: unchanged is { same }');
  ok((await call(owner, 'GET', '/api/worktrees?project=nope')).status === 404, 'an unknown project: 404');

  // ─── Ann against every new route, tool, alias and folder ───
  const refused = (r) => r.status === 403 || r.status === 404;
  for (const [m, p, b] of [
    ['GET', '/api/worktrees?project=mine'], ['GET', `/api/worktrees?project=${WQ}`],
    ['GET', `/api/worktrees/remove?alias=${WQ}`],
    ['POST', '/api/worktrees/do', { act: 'create', project: 'mine', branch: 'anns' }],
    ['POST', '/api/worktrees/do', { act: 'remove', alias: WA, force: true }],
    ['POST', '/api/worktrees/do', { act: 'prune', project: 'mine' }],
  ]) { const r = await call(ann, m, p, b); ok(refused(r) && !r.d.worktrees && !r.d.worktree, `Ann: ${m} ${p}${b ? ' ' + b.act : ''} is refused`, r); }
  ok(existsSync(wdir) && !existsSync(join(sb.root, 'pw', 'mine', 'anns')), 'and nothing was made or removed for her');
  for (const [m, p, b] of [
    ['GET', `/api/git/info?project=${WQ}`], ['GET', `/api/git/repos?project=${WQ}`],
    ['GET', `/api/git/info?project=mine&worktree=${encodeURIComponent(wdir)}`],
    ['GET', `/api/files/list?project=${WQ}`], ['GET', `/api/kanban?project=${WQ}`],
    ['POST', '/api/kanban', { action: 'addTask', project: WA, title: 'x' }],
    ['POST', '/api/ui-sessions/create', { project: WA }],
    ['POST', '/api/terminals/create', { project: WA, shellOnly: true }],
    ['POST', '/api/git/do', { project: WA, act: 'fetch' }],
  ]) { const r = await call(ann, m, p, b); ok(refused(r), `Ann: a worktree's alias or folder on ${m} ${p.split('?')[0]} is refused`, r); }
  const lst = await call(ann, 'GET', `/api/files/list?project=mine&dir=${encodeURIComponent(wdir)}`);
  ok(!JSON.stringify(lst.d).includes('login-page') || lst.status >= 400, 'Ann: the worktree\'s folder is not listed through her Files', lst.d);
  for (const [tool, args] of [['worktree_list', { alias: 'mine' }], ['worktree_create', { alias: 'mine', branch: 'anns' }], ['worktree_remove', { alias: 'mine', path: wdir }], ['kanban_list', { alias: WA }]]) {
    const r = await mcp(annKey, tool, args);
    ok(r.status === 403 && !r.d.worktrees, `Ann's chat: ${tool}${tool === 'kanban_list' ? ' with a worktree\'s alias' : ''} is refused`, r);
  }
  const { listedTools } = await mod('src/mcp-tools.js');
  const { COLLABORATOR_MCP_TOOLS } = await mod('src/access-policy.js');
  ok(!listedTools({ scope: 'collaborator', inChat: true, collaboratorTools: COLLABORATOR_MCP_TOOLS }).some((t) => t.name.startsWith('worktree_')) && listedTools({ inChat: true }).some((t) => t.name === 'worktree_create'), 'the worktree tools are listed to the owner\'s chats only');
  const { collaboratorHidden } = await mod('src/worktree-roots.js');
  ok(collaboratorHidden({ dataDir: data }).some((d) => same(d, join(sb.root, 'pw')) || resolve(d) === resolve(join(sb.root, 'pw'))), 'Crundi\'s worktree root is in what a collaborator\'s git, services and chats never see');

  // ─── A worktree's alias, for the owner ───
  const gi = await call(owner, 'GET', `/api/git/info?project=${WQ}`);
  ok(gi.d.ok && gi.d.branch === 'login-page', 'git in a worktree\'s alias runs in its folder', gi.d);
  await call(owner, 'POST', '/api/kanban', { action: 'addTask', project: WA, title: 'From the worktree' });
  ok(JSON.stringify(kanban.getBoard('mine')).includes('From the worktree') && !JSON.stringify((await call(owner, 'GET', `/api/kanban?project=${WQ}`)).d).includes(WA), 'Kanban asked under a worktree\'s alias is its project\'s');
  const kt = await mcp(apiKey, 'kanban_add_task', { alias: WA, title: 'By its chat' });
  ok(kt.d.ok && JSON.stringify(kanban.getBoard('mine')).includes('By its chat'), 'MCP: a worktree chat\'s Kanban is its project\'s', kt.d);
  chats.push({ id: 'wchat', project: WA, kind: 'ui', title: 'In the worktree', status: 'running', pending: [], cwd: wdir });
  const st2 = await call(owner, 'GET', '/api/state');
  const t = st2.d.terminals.find((x) => x.id === 'wchat');
  ok(t && t.project === 'mine' && t.worktree && t.worktree.alias === WA && t.worktree.id === WID && t.worktree.branch === 'login-page', 'state: a worktree\'s chat names its project, and worktree { alias, id, branch }', t);
  const evBefore = ownerEv.of('worktrees').length;
  for (const f of turnEnds) { try { f('wchat', []); } catch { /* a stand-in's */ } }
  await wait(200);
  ok(ownerEv.of('worktrees').length > evBefore && ownerEv.of('worktrees').pop().data.project === 'mine' && annEv.of('worktrees').length === 0, 'a worktree\'s chat ending its turn tells the owner\'s pages (worktrees, its project)');
  // The live review (Director, step 3): the event names the worktree and carries the count (F50, F60 d); the list
  // reads one worktree again on asking (F51); a commit in the project tells its worktrees, staging does not (F49).
  const lastEv = ownerEv.of('worktrees').pop();
  ok(lastEv && lastEv.data.worktree === WA && lastEv.data.count === 2, 'F50, F60 d: the event names the worktree and carries the count', lastEv);
  const l1 = await call(owner, 'GET', '/api/worktrees?project=mine');
  const l2 = await call(owner, 'GET', `/api/worktrees?project=mine&worktree=${WQ}`);
  ok(l1.d.ok && l2.d.ok && l2.d.worktrees.some((w) => w.alias === WA) && l2.d.worktrees.length === l1.d.worktrees.length, 'F51: GET /api/worktrees with worktree= answers the whole list', l2.d);
  const l3 = await call(owner, 'GET', `/api/worktrees?project=mine&worktree=${WQ}&since=${encodeURIComponent(l2.d.rev)}`);
  ok(l3.d.ok && l3.d.same === true, 'F51: with since= and nothing changed: same', l3.d);
  // The first git event after a start has no tips to compare with: it tells (unknown is changed). Then only a move does.
  writeFileSync(join(projects.mine.path, 'f49-first.txt'), 'x');
  await call(owner, 'POST', '/api/git/stage', { project: 'mine', files: ['f49-first.txt'] });
  await wait(900);
  writeFileSync(join(projects.mine.path, 'f49.txt'), 'x');
  const e0 = ownerEv.of('worktrees').length;
  const sg = await call(owner, 'POST', '/api/git/stage', { project: 'mine', files: ['f49.txt'] });
  await wait(900);
  const e1 = ownerEv.of('worktrees').length;
  const cm = await call(owner, 'POST', '/api/git/commit', { project: 'mine', message: 'f49' });
  await wait(900);
  const e49 = ownerEv.of('worktrees').slice(e1);
  ok(sg.d.ok !== false && cm.d.ok !== false && e1 === e0 && e49.some((e) => e.data.project === 'mine' && !e.data.worktree), 'F49: a commit in the project tells its worktrees changed (without naming one); staging alone does not', { sg: sg.d, cm: cm.d, e0, e1, e49 });
  // A chat made in a worktree is answered as the lists have it: project the project's, worktree beside it (F12).
  const mc = await call(owner, 'POST', '/api/ui-sessions/create', { project: WA });
  ok(mc.d.ok && mc.d.project === 'mine' && mc.d.worktree && mc.d.worktree.alias === WA && mc.d.worktree.branch === 'login-page', 'a chat made in a worktree: its answer names the project, with worktree, as the lists do (server review F12)', mc.d);
  const us = await call(owner, 'GET', '/api/ui-sessions');
  const u = us.d.sessions.find((x) => x.id === 'wchat');
  ok(u && u.project === 'mine' && u.projectName === 'mine' && u.worktree?.alias === WA, 'ui-sessions: its project, its name, and worktree', u);
  // F34: the chat's snapshot says it the same way: project the project's, worktree beside it; on the socket too.
  const snap = await call(owner, 'GET', '/api/ui-sessions/wchat/history');
  ok(snap.d.ok && snap.d.session.project === 'mine' && snap.d.session.worktree?.alias === WA && snap.d.session.worktree.branch === 'login-page', 'the chat\'s snapshot: project the project\'s, worktree beside it, as the lists (server review F34)', snap.d);
  const wsSrc = readFileSync(join(ROOT, 'src', 'webapp.js'), 'utf8');
  ok(/const h = forViewer\(withWorktree\(claudeUi\.history\(sid\)\)\)/.test(wsSrc) && /session: forViewer\(withWorktree\(ev\.session\)\)/.test(wsSrc), 'the socket\'s ui-history and its history events are shaped the same (F34)');
  // A service in the worktree: alias the project's, worktree beside it, the key keeps the worktree's alias.
  const { registerService } = await mod('src/service-registry.js');
  const reg = registerService({ alias: WA, name: 'web', cwd: wdir, command: 'node -e 0' });
  const svcOf = (list) => (list || []).find((x) => x.key === (reg.key || `${WA}:web`));
  const sv1 = svcOf((await call(owner, 'GET', '/api/services')).d.services), sv2 = svcOf((await call(owner, 'GET', '/api/state')).d.services);
  ok(sv1 && sv1.alias === 'mine' && sv1.worktree?.alias === WA && sv1.key.startsWith(WA + ':') && sv2 && sv2.alias === 'mine' && sv2.worktree?.id === WID, 'services: alias the project\'s, worktree beside it, the key the worktree\'s', [sv1, sv2]);
  const asv = [(await call(ann, 'GET', '/api/services')).d.services || [], (await call(ann, 'GET', '/api/state')).d.services || []];
  ok(!asv.flat().some((x) => x.worktree || String(x.key).includes('@')), 'Ann sees no service of the owner\'s worktree, though it names her project', asv);
  // Ann's body naming a project she was not given: refused as the query is.
  const ab = await call(ann, 'POST', '/api/kanban', { action: 'addTask', project: 'other', title: 'not hers' });
  ok(ab.status === 403 && !JSON.stringify(kanban.getBoard('other')).includes('not hers'), 'Ann: a body naming another project is refused as the query is', ab);
  ok(!(await call(ann, 'GET', '/api/state')).d.terminals.some((x) => x.id === 'wchat'), 'Ann never sees the owner\'s worktree chat');

  // ─── Remove, through the route ───
  const busy = await call(owner, 'GET', `/api/worktrees/remove?alias=${WQ}`);
  ok(busy.d.can === false && busy.d.code === 'busy' && /In the worktree/.test(busy.d.reason), 'remove preview: a chat running in it, named', busy.d);
  const busy2 = await call(owner, 'POST', '/api/worktrees/do', { act: 'remove', alias: WA, force: true });
  ok(busy2.status === 409 && busy2.d.code === 'busy' && existsSync(wdir), 'remove: refused while it runs');
  const own = await mcp(apiKey, 'worktree_remove', { chatAlias: 'mine', sessionId: 'wchat', path: wdir });
  ok(own.d.ok === false && own.d.code === 'own', 'MCP: a chat cannot remove the worktree it runs in', own.d);
  chats.length = 0;
  writeFileSync(join(wdir, 'a.txt'), 'changed'); writeFileSync(join(wdir, '.env'), 'SECRET');
  const pv = await call(owner, 'GET', `/api/worktrees/remove?alias=${WQ}`);
  ok(pv.d.can === true && pv.d.changes.some((x) => x.file === 'a.txt') && pv.d.ignored.includes('.env') && pv.d.token && pv.d.branch === 'login-page' && pv.d.merged === true, 'remove preview: what would be lost, the token, the branch', pv.d);
  const viaMcp = await mcp(apiKey, 'worktree_remove', { chatAlias: 'mine', path: wdir });
  ok(viaMcp.d.ok === false && viaMcp.d.code === 'confirm' && viaMcp.d.preview.changes.length && existsSync(wdir), 'MCP: with anything to lose, refused, listed, never forced', viaMcp.d);
  ok(!JSON.stringify(viaMcp.d).includes(pv.d.token) && !('token' in viaMcp.d.preview), 'MCP: the answer carries no token (server review F15)', viaMcp.d);
  const nt = await call(owner, 'POST', '/api/worktrees/do', { act: 'remove', alias: WA, force: true, token: 'old' });
  ok(nt.status === 409 && nt.d.code === 'stale' && nt.d.preview.token === pv.d.token, 'remove: a token that is not the list\'s is stale, with the list');
  const rm = await call(owner, 'POST', '/api/worktrees/do', { act: 'remove', alias: WA, force: true, token: pv.d.token, deleteBranch: true });
  ok(rm.d.ok && !existsSync(wdir) && rm.d.branchDeleted === 'login-page', 'remove: with the token, and the merged branch on asking', rm.d);
  // The worktree field is cached by alias a few seconds, and forgotten on remove (server review F11).
  chats.push({ id: 'late', project: WA, kind: 'ui', title: 'Left over', status: 'running', pending: [] });
  const st3 = (await call(owner, 'GET', '/api/state')).d.terminals.find((x) => x.id === 'late');
  ok(st3 && st3.project === 'mine' && st3.worktree && st3.worktree.alias === WA && st3.worktree.branch === null, 'state after remove: the worktree read anew (its branch no longer known), not the cached one', st3);
  chats.length = 0;

  // ─── MCP for the owner's chat ───
  const ml = await mcp(apiKey, 'worktree_create', { chatAlias: 'mine', branch: 'parallel' });
  ok(ml.d.ok && /^mine@parallel-[0-9a-f]{6}$/.test(ml.d.worktree.alias), 'MCP: worktree_create', ml.d);
  const inv = await collaborators.create({ name: 'Zed', project: ml.d.worktree.alias, days: 1 });
  ok(inv.ok === false, 'a worktree\'s alias cannot be shared with a collaborator', inv);
  const mll = await mcp(apiKey, 'worktree_list', { chatAlias: ml.d.worktree.alias });
  ok(mll.d.ok && mll.d.project === 'mine' && mll.d.worktrees.length === 2, 'MCP: worktree_list from a worktree\'s chat lists its project\'s');
  const mr = await mcp(apiKey, 'worktree_remove', { chatAlias: 'mine', path: ml.d.worktree.dir, delete_branch: true });
  ok(mr.d.ok && mr.d.branchDeleted === 'parallel', 'MCP: worktree_remove with nothing to lose', mr.d);
  const pz = await call(owner, 'POST', '/api/worktrees/do', { act: 'prune', project: 'mine' });
  ok(pz.d.ok && Array.isArray(pz.d.cleared), 'prune');
  // F58: force as the aliases agreed to, through the route.
  const gm = await call(owner, 'POST', '/api/worktrees/do', { act: 'create', project: 'mine', branch: 'f58-route' });
  G(gm.d.worktree.dir, 'checkout', '-q', '--detach'); writeFileSync(join(gm.d.worktree.dir, 'n.txt'), 'n'); G(gm.d.worktree.dir, 'add', '.'); G(gm.d.worktree.dir, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'only here');
  rmSync(gm.d.worktree.dir, { recursive: true, force: true });
  const pk = await call(owner, 'POST', '/api/worktrees/do', { act: 'prune', project: 'mine', force: ['mine@someone-else-000000'] });
  ok(pk.d.ok && pk.d.kept.some((k) => k.alias === gm.d.worktree.alias) && !pk.d.cleared.length, 'F58: force naming other aliases keeps one that holds commits, and names it', pk.d);
  const pf = await call(owner, 'POST', '/api/worktrees/do', { act: 'prune', project: 'mine', force: [gm.d.worktree.alias] });
  ok(pf.d.ok && pf.d.cleared.length === 1 && !pf.d.kept.length && typeof pf.d.closed === 'number' && Array.isArray(pf.d.services), 'F58: force naming it clears it', pf.d);

  // ─── Card cfe17c00207401d1 ───
  const mg = await call(owner, 'GET', '/api/git/info?project=orphan');
  ok(mg.d.ok === false && mg.d.code === 'main-gone' && mg.d.error === 'The repository this worktree belongs to is gone' && resolve(mg.d.path) === resolve(doomed), 'info: main-gone, in words, with where it was', mg.d);
  const mgr = await call(owner, 'GET', '/api/git/repos?project=orphan');
  ok(mgr.d.ok && mgr.d.repos.length === 1 && mgr.d.repos[0].code === 'main-gone' && resolve(mgr.d.repos[0].path) === resolve(doomed), 'repos: the entry says main-gone', mgr.d);
  const mgw = await call(owner, 'GET', '/api/worktrees?project=orphan');
  ok(mgw.d.ok && mgw.d.repo === false && mgw.d.code === 'main-gone' && mgw.d.worktrees.length === 0, 'the worktree route says main-gone too', mgw.d);
  const lr = await call(owner, 'GET', '/api/git/repos?project=other');
  const labels = (lr.d.repos || []).map((r) => r.label).sort();
  ok(labels.includes('work/api') && labels.includes('old/api') && labels.includes('other'), 'repos: label, the shortest end of the path that tells two of a name apart', labels);

  ownerEv.close(); annEv.close();
} finally {
  await app.stop?.();
}
sb.done?.();
console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
