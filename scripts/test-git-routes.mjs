#!/usr/bin/env node
/**
 * test-git-routes.mjs — every /api/git/* route on a real web app, in process, on
 * 127.0.0.1 and a port the system picks (docs/build/redesign-7b.md 3, 11):
 *   - today's ten routes and stageHunk answer as recorded from the base commit
 *     (scripts/fixtures/git/legacy-routes.json): every field they had is there
 *     with the same value;
 *   - every new read and act with `repo`, and with `worktree` (accepted, unknown,
 *     another repository's); `do` answers after 2 s with the operation running,
 *     `op` and `cancel` follow it, and no route waits for another meanwhile;
 *   - the `git` and `git-op` events; discovery skips the four worktree roots;
 *   - a collaborator: the routes they may reach, and what the routes leave out
 *     or refuse for them (show and diff only on their own branch).
 * Throwaway repositories only (scripts/git-fixture.mjs), never this one.
 *
 * Run: node scripts/test-git-routes.mjs
 */
import { mkdirSync, writeFileSync, readFileSync, existsSync, realpathSync, rmSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import { sandbox, runner, routesRepo, pushFromElsewhere } from './git-fixture.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const { ok, end } = runner('git routes');
const sb = sandbox('git-routes');
const legacy = JSON.parse(readFileSync(join(HERE, 'fixtures', 'git', 'legacy-routes.json'), 'utf8'));

// ─── The repositories ───

// 1. Today's routes replay on this one; built exactly as the recording's.
const { dir: proj, origin } = routesRepo(sb);

// 2. Several repositories in one project: a nested one, a submodule, a linked worktree beside it.
const lib = sb.repo('lib-src');
sb.change(lib, { 'lib.txt': 'a library\n' }, 'Library: first');
const multi = sb.repo('multi');
sb.change(multi, { 'README.md': '# Multi\n', 'src/app.js': 'one\ntwo\nthree\n', 'clash.txt': 'base\n' }, 'Multi: first');
sb.sh(multi, 'tag', 'v1');
sb.sh(multi, 'checkout', '-q', '-b', 'feature/x');
sb.change(multi, { 'src/x.js': 'x\n' }, 'Add x');
sb.change(multi, { 'src/x.js': 'x\nx2\n' }, 'Grow x');
sb.sh(multi, 'checkout', '-q', '-b', 'feature/clash', 'main');
sb.change(multi, { 'clash.txt': 'theirs\n' }, 'Clash: theirs');
sb.sh(multi, 'checkout', '-q', 'main');
sb.change(multi, { 'clash.txt': 'ours\n' }, 'Clash: ours');
const helper = sb.repo('multi/tools/helper');
sb.change(helper, { 'tool.sh': 'echo tool\n' }, 'Helper: first');
sb.write(helper, 'tool.sh', 'echo tool, changed\n');
sb.sh(multi, 'submodule', '--quiet', 'add', lib, 'libs/shared');
sb.write(multi, '.gitignore', 'tools/helper/\n');
sb.commit(multi, 'Add the submodule; ignore tools');
const wt = join(sb.root, 'multi-wt');
sb.sh(multi, 'worktree', 'add', '-q', '-b', 'fix/login', wt, 'main');
const projWt = join(sb.root, 'proj-wt'); // made after today's routes replay: its branch would show in their answers
sb.write(multi, 'src/app.js', 'one\nTWO\nthree\n');

// 3. The worktree roots, inside a project, to be skipped: the factory's, collaborators', the workers', the projects'.
const h = join(sb.root, 'h');
mkdirSync(h, { recursive: true });
const data = join(h, 'data');
mkdirSync(data, { recursive: true });
const rootsRepo = (rel) => { const d = sb.repo(join('h', rel)); sb.change(d, { 'f.txt': rel + '\n' }, 'In ' + rel); return d; };
rootsRepo('real');
rootsRepo('fw/run-1');
rootsRepo('cw/collab-1');
rootsRepo('data/workers/worktrees/w1');
rootsRepo('crundi-project-worktrees/p1');

// ─── The web app ───

for (const k of Object.keys(process.env)) if (/^(TELEGRAM|CLOUDFLARE|CF_|CRUNDI_)/.test(k)) delete process.env[k];
process.env.HOME = process.env.USERPROFILE = h;
process.env.FACTORY_WORKTREES_DIR = join(h, 'fw');
process.env.COLLAB_WORKTREES_DIR = join(h, 'cw');
process.env.DATA_DIR = data;
process.env.DOTENV_PATH = join(data, '.env');
writeFileSync(process.env.DOTENV_PATH, '');
process.env.PROJECTS_DIR = join(sb.root, 'no-projects-here');
process.env.HOMEPOOL_DISABLE = '1';
process.env.DISABLE_TUNNEL = '1';
writeFileSync(join(data, 'projects.json'), JSON.stringify({
  proj: { path: proj, name: 'Routes' }, multi: { path: multi, name: 'Multi' }, roots: { path: h, name: 'Roots' },
}));
const { config } = await import('../src/config.js');
config.tlsMode = 'off'; config.webPort = 0; config.webHost = '127.0.0.1';
const { createWebApp } = await import('../src/webapp.js');
const app = createWebApp({ config, claudeTerminals: null, claudeUi: null, bot: null, mcpDispatch: async () => ({}), serverLogs: [], onServerLog: () => {}, getChatId: () => null, setChatId: () => {} });
await app.start(0);
const base = 'http://127.0.0.1:' + app.getPort();

let token = '';
const call = async (method, path, body) => {
  const t0 = Date.now();
  const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let d = null; try { d = JSON.parse(text); } catch { d = text; }
  return { status: r.status, d, ms: Date.now() - t0 };
};
const qs = (o) => Object.entries(o || {}).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
const get = (path, q) => call('GET', `${path}?${qs(q)}`);
const post = (path, body) => call('POST', path, body);
const doAct = (project, body) => post('/api/git/do', { project, ...body });

let r = await post('/api/auth/setup', { method: 'password', password: 'git-routes-test' });
token = r.d && (r.d.token || r.d.accessToken) || '';
ok(!!token, 'signed in as the owner', r.d);

const events = [];
const sse = http.get(base + '/api/events?token=' + encodeURIComponent(token), (res) => {
  let buf = '';
  res.setEncoding('utf8');
  res.on('data', (c) => { buf += c; let i; while ((i = buf.indexOf('\n\n')) >= 0) { const blk = buf.slice(0, i); buf = buf.slice(i + 2); const ev = /^event: (.*)$/m.exec(blk); const da = /^data: (.*)$/m.exec(blk); if (ev) { let x = null; try { x = JSON.parse(da ? da[1] : 'null'); } catch {} events.push({ event: ev[1], data: x }); } } });
});
sse.on('error', () => {});
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
const waitFor = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = fn(); if (v) return v; await sleep(50); } return null; };

try {
  // ─── Today's routes, as recorded ───
  const legacyKeys = (want, got, at) => {
    if (Array.isArray(want)) {
      // git 2.48 and later make origin/HEAD on a fetch, older ones do not.
      if (/\.refs$/.test(at) && Array.isArray(got)) { const real = (l) => l.filter((x) => x !== 'origin/HEAD'); got = real(got); want = real(want); }
      if (!Array.isArray(got) || got.length !== want.length) return `${at}: ${JSON.stringify(got)?.slice(0, 300)} is not ${want.length} long`;
      for (let i = 0; i < want.length; i++) { const e = legacyKeys(want[i], got[i], `${at}[${i}]`); if (e) return e; }
      return '';
    }
    if (want && typeof want === 'object') {
      if (!got || typeof got !== 'object') return `${at}: missing`;
      for (const k of Object.keys(want)) { const e = legacyKeys(want[k], got[k], `${at}.${k}`); if (e) return e; }
      return '';
    }
    return want === got ? '' : `${at}: ${JSON.stringify(got)} where today answers ${JSON.stringify(want)}`;
  };
  for (const s of legacy.steps) {
    // The dates the recording had, so the commits made here have its hashes.
    if (s.do === 'stamp') { process.env.GIT_AUTHOR_DATE = process.env.GIT_COMMITTER_DATE = s.date; continue; }
    if (s.do === 'push-from-elsewhere') { pushFromElsewhere(sb, origin, { date: s.date }); continue; }
    const got = s.method === 'GET' ? await get(s.path, { project: 'proj', ...s.query }) : await post(s.path, { project: 'proj', ...s.body });
    const want = { ...s.answer };
    if (s.path === '/api/git/pull') { ok(got.d.ok && typeof got.d.output === 'string', 'today\'s pull: ok with its output'); delete want.output; }
    const e = legacyKeys(want, got.d, s.path);
    ok(!e && got.status === 200, `today's ${s.method} ${s.path}${s.query ? ' ' + qs(s.query) : ''} answers as recorded`, e);
  }
  r = await post('/api/git/commit', { project: 'proj' });
  ok(r.status === 400 && r.d.error === 'Missing project or message', 'today\'s commit without a message: 400 with today\'s words');
  r = await get('/api/git/info', { project: 'nope' });
  ok(r.status === 404 && r.d.error === 'Project not found', 'an unknown project: 404 as today');
  r = await post('/api/git/stage', { project: 'proj', files: ['src/a.js'] });
  ok(r.d.ok && /^[0-9a-f]{16}$/.test(r.d.rev), 'a write that worked carries the repository\'s rev');

  // ─── repos and addressing ───
  r = await get('/api/git/repos', { project: 'multi' });
  const repos = r.d.repos || [];
  const byRepo = (p) => repos.find((x) => x.repo === p);
  ok(r.d.ok && r.d.truncated === false && repos.length === 3 && byRepo('')?.kind === 'root' && byRepo('tools/helper')?.kind === 'nested' && byRepo('libs/shared')?.kind === 'submodule',
    'repos: the root, a nested one (its parent ignores it) and a submodule', repos.map((x) => [x.repo, x.kind]));
  const root = byRepo('');
  ok(root && root.head.branch === 'main' && !root.head.detached && /^[0-9a-f]{40}$/.test(root.head.hash) && root.head.short === root.head.hash.slice(0, 7) && root.head.unborn === false, 'an entry\'s head', root?.head);
  ok(root && root.counts.unstaged === 1 && root.counts.files === 1 && root.stashes === 0 && root.doing === null && root.op === null && root.upstream === null, 'its counts, stashes, doing, op, upstream', root);
  ok(root && root.worktrees.length === 1 && root.worktrees[0].branch === 'fix/login' && root.worktrees[0].name === 'multi-wt' && root.worktrees[0].current === false && root.above === false && root.linkedTo === null, 'its linked worktree, by folder', root?.worktrees);
  ok(/^[0-9a-f]{16}$/.test(r.d.rev) && /^[0-9a-f]{16}$/.test(root?.rev), 'the list and each repository carry a rev');
  const listRev = r.d.rev;
  r = await get('/api/git/repos', { project: 'multi', since: listRev });
  ok(r.d.ok && r.d.same === true && r.d.rev === listRev && !r.d.repos, 'since the same rev: same, and nothing else');
  sb.write(helper, 'tool.sh', 'echo tool, changed twice\n');
  r = await get('/api/git/repos', { project: 'multi', since: listRev });
  ok(r.d.ok && !r.d.same && r.d.rev !== listRev, 'a second edit in the nested repository moves the list\'s rev');

  r = await get('/api/git/repos', { project: 'roots', fresh: '1' });
  const rootsSeen = (r.d.repos || []).map((x) => x.repo).sort();
  ok(r.d.ok && JSON.stringify(rootsSeen) === JSON.stringify(['real']), 'the four worktree roots are skipped: the factory\'s, collaborators\', the workers\', the projects\'', rootsSeen);

  r = await get('/api/git/info', { project: 'multi', repo: 'tools/helper' });
  ok(r.d.ok && r.d.repo === 'tools/helper' && r.d.kind === 'nested' && r.d.branch === 'main' && r.d.files.length === 1 && r.d.files[0].file === 'tool.sh' && r.d.files[0].status === 'modified', 'info with repo: that repository\'s own files', r.d.files);
  r = await get('/api/git/info', { project: 'multi' });
  const infoRoot = r.d;
  ok(infoRoot.ok && !infoRoot.files.some((f) => f.file.startsWith('tools/')) && infoRoot.files.some((f) => f.file === 'src/app.js' && f.from === null && f.conflict === null && f.submodule === false && f.binary === false) && infoRoot.more === 0,
    'info of the root: no nested repository as a file, each row with from, conflict, submodule, binary', infoRoot.files);
  ok(infoRoot.rev && infoRoot.head && infoRoot.counts && Array.isArray(infoRoot.worktrees), 'info has a repos entry spread in');
  r = await get('/api/git/info', { project: 'multi', since: infoRoot.rev });
  ok(r.d.same === true && r.d.rev === infoRoot.rev, 'info since the same rev: same');
  r = await get('/api/git/info', { project: 'multi', repo: 'src' });
  ok(r.status === 200 && r.d.ok === false && r.d.code === 'not-a-repo' && r.d.error === 'Not a git repository', 'repo that is not a repository\'s top: not-a-repo', r.d);
  r = await get('/api/git/info', { project: 'multi', repo: '../proj' });
  ok(r.status === 403, 'repo outside the project: 403', r.status);
  r = await get('/api/git/info', { project: 'multi', worktree: wt });
  ok(r.d.ok && r.d.branch === 'fix/login' && r.d.dir === realpathSync(wt), 'worktree: accepted when the repository lists it, and everything runs there', [r.d.branch, r.d.dir]);
  r = await get('/api/git/info', { project: 'multi', worktree: join(sb.root, 'nowhere') });
  ok(r.status === 400 && r.d.code === 'bad-path', 'an unknown worktree: refused', r.d);
  sb.sh(proj, 'worktree', 'add', '-q', '-b', 'elsewhere', projWt, 'HEAD');
  r = await get('/api/git/info', { project: 'multi', worktree: projWt });
  ok(r.status === 400, 'another repository\'s worktree: refused', r.d);
  r = await doAct('multi', { worktree: wt, act: 'branch-create', name: 'from-wt' });
  ok(r.d.ok && r.d.op.state === 'done' && sb.sh(wt, 'branch', '--list', 'from-wt').trim(), 'an act with worktree runs there', r.d);

  // ─── Diffs in parts and commits ───
  r = await get('/api/git/diff', { project: 'multi', file: 'src/app.js', parts: '1', of: 'work' });
  ok(r.d.ok && r.d.hunks.length === 1 && r.d.add === 1 && r.d.del === 1 && r.d.token && r.d.eol === 'lf' && r.d.hunks[0].lines.some((l) => l.k === '+' && l.t === 'TWO' && l.w), 'diff parts=1 of work: hunks, counts, changed words, a token', r.d);
  // A whole hunk (no lines picked) is said with its changed lines, not as 0.
  r = await doAct('multi', { act: 'lines', file: 'src/app.js', to: 'stage', diff: r.d.token, hunks: [{ id: r.d.hunks[0].id }] });
  ok(r.d.ok && r.d.op.said === 'Staged 2 lines', 'lines: a whole hunk staged says its lines', r.d);
  r = await get('/api/git/diff', { project: 'multi', file: 'src/app.js', parts: '1', of: 'index' });
  r = await doAct('multi', { act: 'lines', file: 'src/app.js', of: 'index', to: 'unstage', diff: r.d.token, hunks: [{ id: r.d.hunks[0].id }] });
  ok(r.d.ok && r.d.op.said === 'Unstaged 2 lines' && !sb.sh(multi, 'diff', '--cached', '--name-only').trim(), 'lines: the whole hunk unstaged again', r.d);
  const firstMulti = sb.head(multi, 'v1');
  r = await get('/api/git/diff', { project: 'multi', file: 'src/app.js', parts: '1', of: `commit:${firstMulti}` });
  ok(r.d.ok && r.d.status === 'added' && r.d.add === 3, 'diff of commit:<hash>: that commit\'s own change', r.d);
  r = await get('/api/git/diff', { project: 'multi', file: 'src/x.js', parts: '1', of: `range:main..feature/x` });
  ok(r.d.ok && r.d.status === 'added' && r.d.add === 2, 'diff of range:a..b', r.d);
  r = await get('/api/git/diff', { project: 'multi', file: 'src/app.js', parts: '1', of: 'nonsense' });
  ok(r.status === 400, 'a diff of something unknown: 400');
  r = await get('/api/git/diff', { project: 'multi', file: '../outside.txt', parts: '1' });
  ok(r.d.ok === false && r.d.code === 'bad-path', 'a file outside the repository: bad-path', r.d);

  const mergeHash = (() => { sb.sh(multi, 'checkout', '-q', '-b', 'merged', 'main'); sb.stamp(); sb.sh(multi, 'merge', '-q', '--no-ff', '-m', 'Merge feature/x', 'feature/x'); const x = sb.head(multi); sb.sh(multi, 'checkout', '-q', 'main'); return x; })();
  r = await get('/api/git/show', { project: 'multi', hash: mergeHash, parts: '1' });
  const cm = r.d.commit;
  ok(r.d.ok && cm.parents.length === 2 && cm.committer === 'Ada Lovelace' && cm.committedAt && cm.subject === 'Merge feature/x' && cm.refs.some((x) => x.name === 'merged' && x.kind === 'branch') && cm.files.length === 1 && cm.files[0].file === 'src/x.js' && cm.files[0].from === null && cm.more === 0 && !('diff' in cm),
    'show parts=1: a merge commit with committer, refs as objects, files and no patch', cm);
  const first = cm.parents[0].hash || cm.parents[0], second = cm.parents[1].hash || cm.parents[1];
  r = await get('/api/git/show', { project: 'multi', hash: mergeHash, parts: '1', against: second });
  ok(r.d.ok && r.d.commit.against === second && !r.d.commit.files.some((x) => x.file === 'src/x.js'), 'show against the merge\'s other parent: its own files, not what the branch brought', r.d.commit);
  r = await get('/api/git/show', { project: 'multi', hash: mergeHash, parts: '1', against: first });
  ok(r.d.ok && r.d.commit.files.length === 1 && r.d.commit.files[0].file === 'src/x.js', 'against its first parent: as without', r.d.commit);
  r = await get('/api/git/show', { project: 'multi', hash: mergeHash, parts: '1', against: mergeHash });
  ok(r.d.ok === false && r.d.code === 'bad-input', 'against a commit that is no parent of it: refused', r.d);
  r = await get('/api/git/show', { project: 'multi', hash: mergeHash });
  ok(r.d.ok && typeof r.d.commit.diff === 'string' && Array.isArray(r.d.commit.refs) && typeof r.d.commit.refs[0] === 'string', 'show without parts: today\'s shape');

  // ─── graph, refs, stash, compare, history, blame ───
  r = await get('/api/git/graph', { project: 'multi', limit: '3' });
  ok(r.d.ok && r.d.rows.length === 3 && r.d.cursor && r.d.total === null && r.d.flat === false && r.d.rows.every((x) => typeof x.lane === 'number' && Array.isArray(x.segs)) && /^[0-9a-f]{16}$/.test(r.d.rev), 'graph: rows with lanes, a cursor for the next page', r.d);
  const g1 = r.d;
  const rest = [];
  let cur = g1.cursor; let pages = 0;
  while (cur && pages < 20) { const p = await get('/api/git/graph', { project: 'multi', limit: '3', cursor: cur }); rest.push(...p.d.rows); cur = p.d.cursor; pages++; }
  const all = await get('/api/git/graph', { project: 'multi', limit: '300' });
  const hashes = [...g1.rows, ...rest].map((x) => x.hash);
  ok(new Set(hashes).size === hashes.length && JSON.stringify([...hashes].sort()) === JSON.stringify(all.d.rows.map((x) => x.hash).sort()), 'graph pages: every commit once, none missing', [hashes.length, all.d.rows.length]);
  const refsOnMain = all.d.rows.find((x) => x.refs.some((y) => y.name === 'main'))?.refs || [];
  ok(refsOnMain.find((y) => y.name === 'main')?.current === true && refsOnMain.every((y) => y.name !== 'origin/HEAD'), 'graph refs: the current branch, no origin/HEAD', refsOnMain);
  const fixRef = all.d.rows.flatMap((x) => x.refs).find((y) => y.name === 'fix/login');
  ok(fixRef && fixRef.worktree && fixRef.worktree.name === 'multi-wt' && fixRef.worktree.dir, 'a branch checked out in a linked worktree carries it as { dir, name }', fixRef);
  r = await get('/api/git/graph', { project: 'multi', q: 'Grow' });
  ok(r.d.ok && r.d.flat === true && r.d.rows.length === 1 && r.d.rows[0].subject === 'Grow x', 'graph with q: a flat list', r.d.rows);
  sb.sh(multi, 'checkout', '-q', '-b', 'moved-meanwhile'); sb.commit(multi, 'A new tip', { all: false, allowEmpty: true }); sb.sh(multi, 'checkout', '-q', 'main');
  r = await get('/api/git/graph', { project: 'multi', limit: '3', cursor: g1.cursor });
  ok(r.d.ok === false && r.d.code === 'stale' && r.d.error === 'This changed since you were asked. Check it again', 'a cursor after the refs moved: stale', r.d);

  r = await get('/api/git/refs', { project: 'multi' });
  const fx = r.d.branches?.find((x) => x.name === 'feature/x');
  ok(r.d.ok && r.d.head.branch === 'main' && r.d.branches.find((x) => x.name === 'main').current && fx && fx.merged === false && r.d.branches.find((x) => x.name === 'fix/login').worktree?.name === 'multi-wt' && r.d.tags.some((t) => t.name === 'v1' && t.annotated === false) && Array.isArray(r.d.remotes), 'refs: branches with merged and worktree, tags, remotes', r.d);

  sb.write(multi, 'stash-me.txt', 'x\n');
  r = await doAct('multi', { act: 'stash-save', message: 'Before the rewrite', untracked: true });
  ok(r.d.ok && r.d.op.state === 'done' && r.d.op.said === 'Stashed 2 files', 'stash-save, and what it said', r.d.op);
  r = await get('/api/git/stash', { project: 'multi' });
  const st0 = r.d.stashes?.[0];
  ok(r.d.ok && r.d.stashes.length === 1 && st0.message === 'Before the rewrite' && st0.branch === 'main' && st0.files === 2 && /^[0-9a-f]{40}$/.test(st0.hash), 'stash: by hash, with its message, branch and files', r.d);
  r = await get('/api/git/diff', { project: 'multi', file: 'stash-me.txt', parts: '1', of: `stash:${st0.hash}` });
  ok(r.d.ok && r.d.add === 1, 'diff of stash:<hash>, an untracked file in it', r.d);
  r = await get('/api/git/show', { project: 'multi', hash: st0.hash, parts: '1' });
  ok(r.d.ok && r.d.commit.files.some((f) => f.file === 'src/app.js'), 'show of a stash\'s hash');

  // Card 60a28b402c67eb2b: one part (capability git-stash-parts). The folder is clean here (all stashed above).
  {
    const { serverCapabilities } = await import('../src/client-version.js');
    ok(serverCapabilities().includes('git-stash-parts'), 'the handshake names git-stash-parts');
    const before = (await get('/api/git/stash', { project: 'multi' })).d.stashes.length;
    sb.write(multi, 'src/app.js', 'one\ntwo\nthree\nfour\n'); sb.write(multi, 'clash.txt', 'base\nstaged\n'); sb.sh(multi, 'add', 'src/app.js', 'clash.txt');
    sb.write(multi, 'README.md', '# Multi, changed\n'); sb.write(multi, 'part-new.txt', 'n\n');
    r = await doAct('multi', { act: 'stash-save', what: 'staged' });
    const st = sb.sh(multi, 'status', '--porcelain').split('\n').filter(Boolean).sort();
    ok(r.status === 200 && r.d.ok && r.d.op.said === 'Stashed 2 staged files' && JSON.stringify(st) === JSON.stringify([' M README.md', '?? part-new.txt']), 'stash-save what staged: the staged files only, "Stashed 2 staged files"', { said: r.d.op?.said, st });
    r = await get('/api/git/stash', { project: 'multi' });
    ok(r.d.stashes.length === before + 1 && r.d.stashes[0].message === 'Staged changes' && r.d.stashes[0].files === 2, 'named "Staged changes" by itself, with its 2 files', r.d.stashes[0]);
    r = await doAct('multi', { act: 'stash-save', what: 'unstaged', files: ['README.md'] });
    ok(r.d.ok && r.d.op.said === 'Stashed README.md' && sb.sh(multi, 'status', '--porcelain').trim() === '?? part-new.txt', 'one file: "Stashed README.md", the untracked one left', r.d.op);
    ok((await get('/api/git/stash', { project: 'multi' })).d.stashes[0].message === 'README.md', 'a stash of one file is named by it');
    r = await doAct('multi', { act: 'stash-save', what: 'unstaged', message: 'Scratch' });
    ok(r.d.ok && r.d.op.said === 'Stashed part-new.txt' && sb.sh(multi, 'status', '--porcelain').trim() === '' && (await get('/api/git/stash', { project: 'multi' })).d.stashes[0].message === 'Scratch', 'unstaged: the untracked file too; a message given names it', r.d.op);
    r = await doAct('multi', { act: 'stash-save', what: 'staged' });
    ok(r.status === 400 && r.d.ok === false && r.d.code === 'empty', 'nothing staged: 400 empty', { status: r.status, d: r.d });
    sb.write(multi, 'clash.txt', 'base\nSTAGED\n'); sb.sh(multi, 'add', 'clash.txt'); sb.write(multi, 'clash.txt', 'base\nFOLDER\n');
    r = await doAct('multi', { act: 'stash-save', what: 'unstaged' });
    ok(r.status === 409 && r.d.code === 'overlap' && JSON.stringify(r.d.files) === JSON.stringify(['clash.txt']) && /^clash\.txt has staged and unstaged changes too close together to stash apart$/.test(r.d.error), 'the same lines on both sides: 409 overlap with the file', { status: r.status, d: r.d });
    r = await doAct('multi', { act: 'stash-save', what: 'unstaged', files: ['README.md'] });
    ok(r.status === 409 && r.d.code === 'stale' && JSON.stringify(r.d.files) === JSON.stringify(['README.md']), 'a file no longer in that part: 409 stale', { status: r.status, d: r.d });
    r = await doAct('multi', { act: 'stash-save', what: 'everything' });
    ok(r.status === 400 && r.d.code === 'bad-input', 'what other than staged or unstaged: 400', { status: r.status, d: r.d });
    r = await doAct('multi', { act: 'stash-save', what: 'staged', files: 'clash.txt' });
    ok(r.status === 400 && r.d.code === 'bad-input', 'files not a list: 400', { status: r.status, d: r.d });
    // As it was for what follows: the clash undone, these stashes dropped.
    sb.sh(multi, 'reset', '-q', '--hard');
    for (let i = 0; i < 3; i++) sb.sh(multi, 'stash', 'drop', '-q');
    // An index.lock another program holds: the stash is made, the files cannot be put back (stash-kept). Its words say
    // why and which part, and the answer names the stash (the engine's part, cause and hash reach them).
    sb.write(multi, 'README.md', '# Multi, locked\n');
    writeFileSync(join(multi, '.git', 'index.lock'), '');
    r = await doAct('multi', { act: 'stash-save', what: 'unstaged' });
    rmSync(join(multi, '.git', 'index.lock'), { force: true });
    const keptHash = sb.sh(multi, 'rev-parse', 'stash@{0}').trim();
    ok(r.d.ok === false && r.d.code === 'stash-kept' && r.d.error === 'The stash was made, but the files could not be put back: another program is using this repository (index.lock). Nothing is lost: the changes are in the stash and still here too'
      && r.d.part === 'folder' && r.d.cause === 'locked' && r.d.stash === keptHash, 'index.lock held: stash-kept says why, its part and the stash', { status: r.status, d: r.d, keptHash });
    sb.sh(multi, 'reset', '-q', '--hard'); sb.sh(multi, 'stash', 'drop', '-q');
    ok((await get('/api/git/stash', { project: 'multi' })).d.stashes.length === before, '(the stashes made here dropped again)');
  }

  r = await get('/api/git/compare', { project: 'multi', from: 'main', to: 'feature/x' });
  ok(r.d.ok && r.d.aheadCount === 2 && r.d.ahead.length === 2 && r.d.ahead[0].parents && r.d.behindCount >= 1 && r.d.filesCount === 1 && r.d.files[0].file === 'src/x.js' && /^[0-9a-f]{7}$/.test(r.d.base), 'compare: ahead in to, behind, files from the base', r.d);
  r = await get('/api/git/file-history', { project: 'multi', file: 'src/x.js' });
  ok(r.d.ok && r.d.commits.length === 0 && r.d.cursor === null, 'file-history of a file not on this branch: none');
  r = await get('/api/git/file-history', { project: 'multi', file: 'src/app.js' });
  ok(r.d.ok && r.d.commits.length === 1 && r.d.commits[0].status === 'added' && r.d.commits[0].add === 3 && r.d.commits[0].email === 'ada@example.com' && r.d.commits[0].parents, 'file-history: commits with status and counts', r.d);
  r = await get('/api/git/blame', { project: 'multi', file: 'src/app.js' });
  ok(r.d.ok && r.d.lines === 3 && r.d.start === 1 && r.d.text.length === 3 && r.d.blocks.length === 1 && r.d.blocks[0].count === 3 && r.d.blocks[0].uncommitted === false && r.d.blocks[0].previous === null, 'blame: the text and blocks', r.d);

  // ─── Acts: questions, tokens, stale ───
  sb.write(multi, 'src/app.js', 'one\nTWO\nthree\nfour\n');
  r = await doAct('multi', { act: 'discard', files: ['src/app.js'] });
  ok(r.d.ok === false && r.d.code === 'confirm' && r.d.preview.act === 'discard' && r.d.preview.title === 'Discard your changes to app.js?' && r.d.preview.token && r.d.preview.files[0].file === 'src/app.js' && r.d.preview.conflicts === null && r.d.preview.note === '', 'discard without a token: confirm, with the question', r.d);
  const tk = r.d.preview.token;
  sb.write(multi, 'src/app.js', 'one\nTWO\nthree\nfour\nfive\n');
  r = await doAct('multi', { act: 'discard', files: ['src/app.js'], token: tk });
  ok(r.d.ok === false && r.d.code === 'stale' && r.d.preview.token !== tk && readFileSync(join(multi, 'src/app.js'), 'utf8').includes('five'), 'a changed file since: stale, the new question, nothing discarded', r.d);
  r = await doAct('multi', { act: 'discard', files: ['src/app.js'], token: r.d.preview.token });
  ok(r.d.ok && r.d.op.said === 'Discarded your changes to app.js' && readFileSync(join(multi, 'src/app.js'), 'utf8') === 'one\ntwo\nthree\n', 'with the token: discarded, and said so', r.d.op);
  r = await post('/api/git/preview', { project: 'multi', act: 'merge', ref: 'feature/x' });
  ok(r.d.ok && r.d.preview.title === 'Merge feature/x into main' && r.d.preview.body === '2 commits, 1 file' && r.d.preview.act === 'merge', 'preview of a merge: the form\'s words, nothing changed', r.d.preview);
  sb.sh(multi, 'branch', 'old', 'HEAD~1');
  r = await doAct('multi', { act: 'branch-delete', name: 'old' });
  ok(r.d.ok === false && r.d.code === 'confirm' && r.d.preview.title === 'Delete old?' && r.d.preview.body === 'Its commits are in main', 'branch-delete asks even when merged', r.d.preview);
  r = await doAct('multi', { act: 'branch-delete', name: 'old', token: r.d.preview.token });
  ok(r.d.ok && /^Deleted old \(it was at [0-9a-f]{7}\)$/.test(r.d.op.said), 'and deletes with its token', r.d.op);
  r = await doAct('multi', { act: 'branch-delete', name: 'merged' });
  ok(r.d.ok === false && r.d.code === 'confirm' && r.d.preview.body === '1 commit is only on this branch' && r.d.preview.commits.length === 1, 'a branch with a commit of its own: the question lists it', r.d.preview);
  r = await doAct('multi', { act: 'branch-delete', name: 'main' });
  ok(r.d.ok === false && r.d.code === 'current-branch' && r.d.error === 'main is the branch you are on. Check out another one first' && !r.d.preview, 'the branch you are on: refused before any question, in words', r.d);
  r = await doAct('multi', { act: 'branch-delete', name: 'fix/login' });
  ok(r.d.ok === false && r.d.code === 'checked-out-elsewhere' && r.d.error.startsWith('fix/login is checked out in another folder: ') && !r.d.preview, 'a branch another folder has: refused before any question', r.d);
  r = await doAct('multi', { act: 'checkout', ref: 'fix/login' });
  ok(r.d.ok === false && r.d.code === 'checked-out-elsewhere' && r.d.error.startsWith('fix/login is checked out in another folder: '), 'checkout of a branch another folder has: refused, in words', r.d);
  r = await doAct('multi', { act: 'nonsense' });
  ok(r.status === 400 && r.d.code === 'bad-input', 'an unknown act: 400');
  r = await doAct('multi', { act: 'branch-create', name: 'bad name' });
  ok(r.d.ok === false && r.d.code === 'bad-ref' && r.d.error === 'That name will not work: spaces and ~ ^ : ? * [ \\ are not allowed', 'a name with a space: bad-ref, in words', r.d);

  // ─── Conflicts: a merge, then a stash that stops ───
  r = await doAct('multi', { act: 'merge', ref: 'feature/clash' });
  ok(r.d.ok === false && r.d.code === 'conflict' && r.d.files?.[0] === 'clash.txt' && r.d.doing?.kind === 'merge' && r.d.doing.label === 'Merging feature/clash into main', 'a merge that conflicts: conflict, with files and doing', r.d);
  r = await get('/api/git/conflicts', { project: 'multi' });
  ok(r.d.ok && r.d.files.length === 1 && r.d.files[0].kind === 'both-modified' && r.d.files[0].hunks === 1 && r.d.canContinue === false && r.d.doing.kind === 'merge' && r.d.resolved.length === 0 && !!r.d.sides.a.label && !!r.d.sides.b.label && r.d.sides.a.label !== r.d.sides.b.label, 'conflicts: the file, its hunks, whose each side is, doing', r.d);
  r = await get('/api/git/conflict', { project: 'multi', file: 'clash.txt' });
  ok(r.d.ok && r.d.parts.length === 1 && r.d.parts[0].a === 'ours\n' && r.d.parts[0].b === 'theirs\n' && r.d.sides.a.yours === true && r.d.sides.b.label === 'feature/clash' && r.d.token && r.d.eol === 'lf' && r.d.text.includes('<<<<<<<'), 'conflict: parts, sides, token, the text', r.d);
  const ctk = r.d.token;
  r = await doAct('multi', { act: 'resolve', file: 'clash.txt', conflict: 'not-the-token', how: 'a' });
  ok(r.d.ok === false && r.d.code === 'stale', 'resolve with an old conflict token: stale');
  r = await doAct('multi', { act: 'resolve', file: 'clash.txt', conflict: ctk, how: 'parts', choices: ['ba'] });
  ok(r.d.ok && readFileSync(join(multi, 'clash.txt'), 'utf8') === 'theirs\nours\n' && r.d.op.said === 'Resolved clash.txt', 'resolve by parts', r.d);
  r = await get('/api/git/repos', { project: 'multi' });
  ok(r.d.repos.find((x) => x.repo === '').doing?.kind === 'merge', 'repos: doing while the merge waits');
  r = await doAct('multi', { act: 'abort' });
  ok(r.d.ok === false && r.d.code === 'confirm' && r.d.preview.title === 'Abort the merge?' && /The file you resolved is undone/.test(r.d.preview.body), 'abort asks, and says what was resolved', r.d.preview);
  r = await doAct('multi', { act: 'continue' });
  ok(r.d.ok && r.d.op.said === 'Finished the merge' && sb.sh(multi, 'log', '-1', '--format=%P').trim().split(' ').length === 2, 'continue: the merge is made', r.d);

  sb.write(multi, 'clash.txt', 'stashed side\n');
  r = await doAct('multi', { act: 'stash-save', message: 'clash stash' });
  const clashStash = (await get('/api/git/stash', { project: 'multi' })).d.stashes[0].hash;
  sb.write(multi, 'clash.txt', 'committed side\n');
  sb.commit(multi, 'Clash with the stash');
  r = await doAct('multi', { act: 'stash-pop', hash: clashStash });
  ok(r.d.ok === false && r.d.code === 'conflict' && r.d.kept === true, 'a stash pop that conflicts keeps the stash', r.d);
  r = await get('/api/git/conflicts', { project: 'multi' });
  ok(r.d.doing?.kind === 'conflicts' && r.d.doing.label === 'Applying a stash' && r.d.doing.canSkip === false, 'doing: "Applying a stash", no Skip', r.d.doing);
  const ct2 = (await get('/api/git/conflict', { project: 'multi', file: 'clash.txt' })).d.token;
  r = await doAct('multi', { act: 'resolve', file: 'clash.txt', conflict: ct2, how: 'b' });
  r = await get('/api/git/conflicts', { project: 'multi' });
  ok(r.d.files.length === 0 && r.d.canContinue === true && r.d.doing?.kind === 'conflicts', 'all resolved: still under way until Continue', r.d);
  r = await doAct('multi', { act: 'abort' });
  ok(r.d.code === 'confirm' && r.d.preview.title === 'Stop applying the stash?' && /The stash stays in the list/.test(r.d.preview.body), 'abort says what happens to the stash', r.d.preview);
  r = await doAct('multi', { act: 'continue' });
  ok(r.d.ok && r.d.op.said === 'Finished applying the stash', 'continue ends it when nothing is left', r.d.op);
  r = await get('/api/git/conflicts', { project: 'multi' });
  ok(r.d.doing === null, 'and nothing is under way after');
  sb.sh(multi, 'checkout', '-q', '--', '.');
  sb.sh(multi, 'reset', '-q', '--hard', 'HEAD');

  // ─── 2 s then op; cancel; no route waits for another ───
  const hang = http.createServer(() => { /* never answers: a remote that takes for ever */ });
  await new Promise((res) => hang.listen(0, '127.0.0.1', res));
  sb.sh(multi, 'remote', 'add', 'slow', `http://127.0.0.1:${hang.address().port}/slow.git`);
  const before = events.length;
  const started = Date.now();
  const pFetch = doAct('multi', { act: 'fetch', remote: 'slow' });
  await sleep(300);
  const meanwhile = await get('/api/git/info', { project: 'multi' });
  const other = await doAct('proj', { act: 'branch-create', name: 'meanwhile' });
  ok(meanwhile.d.ok && meanwhile.ms < 1700 && other.d.ok && other.d.op.state === 'done', 'while a fetch waits, info and an act on another repository answer at once', [meanwhile.ms, other.d]);
  r = await pFetch;
  ok(r.d.ok && r.d.op.state === 'running' && r.d.op.canCancel === true && Date.now() - started >= 1900 && /^g_/.test(r.d.op.id) && r.d.op.title === 'Fetching slow' && r.d.op.endedAt === 0, 'do answers after 2 s with the operation running', r.d.op);
  const id = r.d.op.id;
  const busy = await doAct('multi', { act: 'branch-create', name: 'while-busy' });
  ok(busy.d.ok === false && busy.d.code === 'busy' && busy.d.error === 'Another git operation is running here', 'another act in the same repository meanwhile: busy', busy.d);
  r = await get('/api/git/repos', { project: 'multi' });
  ok(r.d.repos.find((x) => x.repo === '').op?.id === id, 'repos shows the running operation');
  r = await get('/api/git/op', { id });
  ok(r.d.ok && r.d.op.id === id && r.d.op.state === 'running', 'op: the same operation');
  r = await post('/api/git/cancel', { id });
  ok(r.d.ok === true, 'cancel', r.d);
  const endOp = await waitFor(async () => null) || null; void endOp;
  let last = null;
  for (let i = 0; i < 60; i++) { last = await get('/api/git/op', { id }); if (last.d.op.state !== 'running') break; await sleep(100); }
  ok(last.d.op.state === 'cancelled' && last.d.op.error?.code === 'cancelled' && last.d.op.endedAt > 0, 'the operation ends cancelled', last.d.op);
  r = await post('/api/git/cancel', { id });
  ok(r.d.ok === false, 'cancelling it again: not possible');
  hang.close();
  const gop = await waitFor(() => events.slice(before).filter((e) => e.event === 'git-op' && e.data?.op?.id === id));
  ok(gop && gop.some((e) => e.data.op.state === 'running') && gop.some((e) => e.data.op.state === 'cancelled') && gop[0].data.project === 'multi' && gop[0].data.repo === '', 'git-op events: started and ended, with project and repo', gop?.map((e) => e.data.op.state));
  const gev = await waitFor(() => events.slice(before).find((e) => e.event === 'git' && e.data?.project === 'proj'));
  ok(gev && /^[0-9a-f]{16}$/.test(gev.data.rev) && gev.data.repo === '', 'a git event after a write, with project, repo and rev', gev);

  // ─── What a fetch brought ───
  await doAct('proj', { act: 'fetch', remote: 'origin' });
  pushFromElsewhere(sb, origin, { file: 'fetched.txt', message: 'For the fetch' });
  r = await doAct('proj', { act: 'fetch', remote: 'origin' });
  ok(r.d.op?.said === 'Fetched. origin has 1 new commit', 'fetch says how many commits came', r.d.op);
  r = await doAct('proj', { act: 'fetch', remote: 'origin' });
  ok(r.d.op?.said === 'Fetched. Nothing new', 'and that nothing did', r.d.op);

  // ─── Push to a remote chosen by name ───
  const mirror = join(sb.root, 'mirror.git');
  sb.sh(sb.root, 'init', '-q', '--bare', mirror);
  sb.sh(proj, 'remote', 'add', 'mirror', mirror);
  const originWas = sb.sh(proj, 'ls-remote', 'origin');
  r = await doAct('proj', { act: 'push', remote: 'mirror' });
  const br = String(sb.sh(proj, 'branch', '--show-current')).trim();
  ok(r.d.ok && r.d.op.state === 'done' && String(sb.sh(proj, 'ls-remote', 'mirror')).includes(`refs/heads/${br}`), 'push with a remote goes to that remote', r.d);
  ok(String(sb.sh(proj, 'ls-remote', 'origin')) === String(originWas), 'and not to the upstream');
  r = await doAct('proj', { act: 'push', remote: 'nowhere' });
  ok(r.d.ok === false && r.d.code === 'no-remote', 'an unknown remote is refused', r.d);

  // ─── A collaborator ───
  const { mayAccess, ROLE_COLLABORATOR } = await import('../src/access-policy.js');
  const collab = { role: ROLE_COLLABORATOR, username: 'c', collabId: 'c1', projects: ['multi'], roots: { multi: wt } };
  const may = ['GET /api/git/repos', 'GET /api/git/info', 'GET /api/git/diff', 'GET /api/git/log', 'GET /api/git/show', 'POST /api/git/stage', 'POST /api/git/unstage', 'POST /api/git/commit'];
  const never = ['POST /api/git/do', 'POST /api/git/preview', 'POST /api/git/cancel', 'GET /api/git/graph', 'GET /api/git/refs', 'GET /api/git/stash', 'GET /api/git/compare', 'GET /api/git/op', 'GET /api/git/conflicts', 'GET /api/git/conflict', 'GET /api/git/blame', 'GET /api/git/file-history', 'POST /api/git/push', 'POST /api/git/pull', 'POST /api/git/discard', 'POST /api/git/stageHunk'];
  ok(may.every((x) => mayAccess(collab, ...x.split(' '))) && never.every((x) => !mayAccess(collab, ...x.split(' '))), 'the collaborator\'s list: what they may reach, and what never', never.filter((x) => mayAccess(collab, ...x.split(' '))));
  const { createGitRoutes } = await import('../src/git-routes.js');
  const answers = [];
  const routes = createGitRoutes({ json: (res, body, status = 200) => answers.push({ status, body }), readBody: async () => '{}', isConfined: () => true, dataDir: data });
  const getProject = (alias) => (alias === 'multi' ? { alias: 'multi', path: wt } : null);
  const ownerProject = (alias) => (alias === 'multi' ? { alias: 'multi', path: multi } : null);
  const asCollab = async (path, q, who = collab, gp = getProject) => { answers.length = 0; await routes.handle({ method: 'GET' }, null, { path, url: new URL(`http://x${path}?${qs(q)}`), principal: who, getProject: gp, ownerProject }); return answers[0]; };
  const cr = await asCollab('/api/git/repos', { project: 'multi' });
  const ce = cr.body.repos?.[0];
  ok(cr.body.ok && cr.body.repos.length === 1 && ce.head.branch === 'fix/login' && !('above' in ce) && !('linkedTo' in ce) && !('worktrees' in ce), 'a collaborator\'s repos: their worktree, without above, linkedTo and worktrees', ce);
  ok((await asCollab('/api/git/info', { project: 'multi', worktree: multi })).status === 403, 'worktree is refused for them');
  const onMainOnly = sb.head(multi, 'feature/x');
  ok((await asCollab('/api/git/show', { project: 'multi', hash: onMainOnly })).status === 403, 'show of a commit their branch does not hold: 403');
  ok((await asCollab('/api/git/show', { project: 'multi', hash: firstMulti })).body.ok === true, 'show of one it holds: answered');
  ok((await asCollab('/api/git/diff', { project: 'multi', file: 'src/x.js', parts: '1', of: `commit:${onMainOnly}` })).status === 403, 'diff of a commit not on their branch: 403');
  ok((await asCollab('/api/git/diff', { project: 'multi', file: 'src/x.js', parts: '1', of: 'range:main..feature/x' })).status === 403, 'diff of a range: 403');
  ok((await asCollab('/api/git/diff', { project: 'multi', file: 'x', parts: '1', of: `stash:${clashStash}` })).status === 403, 'diff of a stash: 403');
  // F133: a parent that is neither the commit's own nor on their branch.
  ok((await asCollab('/api/git/diff', { project: 'multi', file: 'src/x.js', parts: '1', of: `commit:${firstMulti}:${onMainOnly}` })).status === 403, 'diff of their commit against a parent from another branch: 403 (F133)');
  // F9: repo is refused, and git runs only where .git really is one of the project's worktrees.
  ok((await asCollab('/api/git/info', { project: 'multi', repo: 'sub' })).status === 403, 'repo is refused for them (F9)');
  const { collaboratorGitOk } = await import('../src/git-routes.js');
  ok(!(await collaboratorGitOk(wt, multi)), 'their real worktree passes the .git check', await collaboratorGitOk(wt, multi));
  ok(!!(await collaboratorGitOk(multi, multi)), 'the main repository (a .git folder) does not', await collaboratorGitOk(multi, multi));
  ok(!!(await collaboratorGitOk(wt, null)), 'nor anything without the owner\'s project');
  const fake = join(sb.root, 'fake-wt');
  mkdirSync(fake, { recursive: true });
  writeFileSync(join(fake, '.git'), `gitdir: ${join(multi, '.git')}\n`);
  ok(!!(await collaboratorGitOk(fake, multi)), 'a .git file naming the main git dir does not (F9: the replaced .git file)', await collaboratorGitOk(fake, multi));
  const otherRepo = sb.repo('elsewhere');
  const otherWt = join(sb.root, 'elsewhere-wt');
  sb.sh(otherRepo, 'worktree', 'add', '-q', '-b', 'x', otherWt);
  ok(!!(await collaboratorGitOk(otherWt, multi)), 'a worktree of another repository does not', await collaboratorGitOk(otherWt, multi));
  const fakeCollab = { ...collab, roots: { multi: fake } };
  const fakeGp = (alias) => (alias === 'multi' ? { alias: 'multi', path: fake } : null);
  const fr = await asCollab('/api/git/repos', { project: 'multi' }, fakeCollab, fakeGp);
  ok(fr.status === 403, 'a collaborator whose .git was replaced: 403, no git run', fr);
  ok((await asCollab('/api/git/info', { project: 'multi' }, fakeCollab, fakeGp)).status === 403, 'and info too');
} finally {
  try { sse.destroy(); } catch {}
  try { await app.stop?.(); } catch {}
  sb.done();
}
end();
process.exit(0);
