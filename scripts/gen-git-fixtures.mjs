#!/usr/bin/env node
/**
 * gen-git-fixtures.mjs — the git fixtures both clients draw from (spec 7b,
 * section 9), written from the real routes (src/git-routes.js) on throwaway
 * repositories made by scripts/git-fixture.mjs: fixed names, dates (UTC, one
 * minute apart) and identity, so the hashes never change.
 *
 *   node scripts/gen-git-fixtures.mjs            write scripts/fixtures/git/*.json and git-graph/*.json
 *   node scripts/gen-git-fixtures.mjs --check    compare instead (npm run check): exit 1 on a difference
 *   node scripts/gen-git-fixtures.mjs --android  also write Android's copies under
 *                                                android/app/src/test/resources/{git,git-graph}/
 *
 * What changes from run to run is put in a fixed form: tokens, revs and
 * operation ids by their order in each file (tok-1, rev-1, g_1), times of an
 * operation, and folders, which start at /home/me. geometry.json is the
 * mockup's and is never written here.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync, utimesSync, readdirSync } from 'node:fs';
import { join, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import { sandbox, routesRepo } from './git-fixture.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const GIT_DIR = join(HERE, 'fixtures', 'git');
const GRAPH_DIR = join(HERE, 'fixtures', 'git-graph');
const ANDROID = join(HERE, '..', 'android', 'app', 'src', 'test', 'resources');
const check = process.argv.includes('--check');
const android = process.argv.includes('--android');
void routesRepo;

const sb = sandbox('git-fixtures');
const ROOT = sb.root;
const HOME_AS = '/home/me';

// ─── The repositories ───

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lines = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1)).join('');

function demoProject() {
  const origin = sb.repo('demo-origin.git', { bare: true, branch: 'dev' });
  const lib = sb.repo('shared-src');
  sb.change(lib, { 'shared.txt': 'shared\n' }, 'Shared: first');
  sb.change(lib, { 'shared.txt': 'shared\nmore\n' }, 'Shared: more');
  const d = sb.repo('demo', { branch: 'dev' });
  const a = (v) => `function load() {\n${lines(8, (i) => `\tlet v${i} = ${i};\n`)}\tlet a = ${v};\n\tlet b = a + 1;\n\treturn b;\n}\n${lines(24, (i) => `// filler ${i}\n`)}export { load };\n\n// end`;
  sb.change(d, { 'src/a.js': a(1), 'src/webapp.js': lines(12, (i) => `line ${i}\n`), 'src/git/run.js': lines(20, (i) => `run ${i}\n`), 'docs/old name.md': '# Notes\n\nKept as they are.\n', 'win.txt': 'one\ntwo\nthree\n', 'assets/logo.png': Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]), 'README.md': '# Demo\n' }, 'First commit');
  sb.sh(d, 'tag', 'v1.0');
  sb.sh(d, 'remote', 'add', 'origin', origin);
  // A relative address (beside the origin), so the commit holds no temporary folder and its hash stays the same.
  sb.sh(d, 'submodule', '--quiet', 'add', '../shared-src', 'libs/shared');
  sb.sh(join(d, 'libs/shared'), 'checkout', '-q', 'HEAD~1');
  sb.sh(d, 'add', 'libs/shared');
  sb.commit(d, 'Add the shared library');
  sb.sh(d, 'checkout', '-q', '-b', 'feature/x');
  sb.change(d, { 'src/login.js': 'export const login = () => true;\n' }, 'Add the login form');
  sb.sh(d, 'checkout', '-q', 'dev');
  sb.change(d, { 'README.md': '# Demo\n\nThe header, fixed.\n' }, 'Fix the header');
  sb.stamp(); sb.sh(d, 'merge', '-q', '--no-ff', '-m', 'Merge feature/x into dev', '-m', 'Brings the login form.', 'feature/x');
  sb.sh(d, 'tag', '-a', 'v1.1', '-m', 'Version 1.1');
  sb.sh(d, 'push', '-q', '-u', 'origin', 'dev', 'feature/x', '--tags');
  sb.change(d, { 'src/git/run.js': lines(20, (i) => `run ${i}\n`) + 'run 21\n' }, 'Run grows');
  sb.sh(d, 'mv', 'src/login.js', 'src/signin.js');
  sb.commit(d, 'Rename the login form');
  sb.change(d, { 'src/signin.js': 'export const login = (u) => !!u;\n' }, 'Sign-in checks the user');
  sb.sh(d, 'branch', 'feature/old', 'v1.0');
  // A linked worktree beside it, on fix/login.
  const wt = join(ROOT, 'demo-fix');
  sb.sh(d, 'worktree', 'add', '-q', '-b', 'fix/login', wt, 'dev');
  sb.change(wt, { 'src/fix.js': 'fixed\n' }, 'Fix the sign-in loop');
  // A nested repository with its own changes.
  const helper = sb.repo('demo/tools/helper', { branch: 'main' });
  sb.change(helper, { 'tool.sh': 'echo tool\n' }, 'Helper: first');
  sb.write(helper, 'tool.sh', 'echo tool, changed\n');
  sb.write(d, '.gitignore', 'tools/helper/\n');
  sb.commit(d, 'Ignore the helper');
  // A stash.
  sb.write(d, 'src/webapp.js', lines(12, (i) => `line ${i}\n`) + 'stashed\n');
  sb.stamp(); sb.sh(d, 'stash', 'push', '-q', '-m', 'Before the rewrite');
  // Uncommitted work: staged, unstaged, partly staged, a rename, a moved submodule, a binary, CRLF, a new file.
  sb.write(d, 'src/git/run.js', lines(9, (i) => `run ${i}\n`) + 'run ten, staged\n' + lines(11, (i) => `run ${i + 10}\n`));
  sb.sh(d, 'add', 'src/git/run.js');
  sb.write(d, 'src/webapp.js', lines(4, (i) => `line ${i}\n`) + 'line five, changed\n' + lines(7, (i) => `line ${i + 5}\n`));
  sb.sh(d, 'mv', 'docs/old name.md', 'docs/new name.md');
  sb.sh(join(d, 'libs/shared'), 'checkout', '-q', 'main');
  sb.write(d, 'assets/logo.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 9, 9, 9]));
  sb.write(d, 'win.txt', 'one\r\ntwo\r\nthree\r\n');
  sb.write(d, 'notes/café.txt', 'one\ntwo\nthree\n');
  sb.write(d, 'src/a.js', a(1).replace('\tlet v1 = 1;', '\tlet v1 = 100;'));
  sb.sh(d, 'add', 'src/a.js');
  sb.write(d, 'src/a.js', a(2).replace('\tlet v1 = 1;', '\tlet v1 = 100;').replace('\tlet b = a + 1;\n', '\tlet b = a * 2;\n\tconsole.log(a, b);\n').replace('export { load };\n', "export { load };\nexport const version = '1.22';\n"));
  sb.write(d, 'data/big.csv', lines(6000, (i) => `line ${i} of a long new file\n`));
  return { dir: d, wt, helper, origin };
}

function soloProject() {
  const d = sb.repo('solo', { branch: 'main' });
  sb.change(d, { 'README.md': '# Solo\n' }, 'Solo: first');
  sb.write(d, 'README.md', '# Solo\n\nChanged.\n');
  return d;
}

function clashProject() {
  const d = sb.repo('clash', { branch: 'dev' });
  sb.change(d, { 'src/a.js': 'function load() {\n\tlet a = 1;\n}\n', 'src/gone.js': 'gone\n', 'README.md': 'readme\n', 'img.bin': Buffer.from([0, 1, 2, 3]) }, 'First commit');
  sb.sh(d, 'checkout', '-q', '-b', 'feature/clash');
  sb.change(d, { 'src/a.js': 'function load() {\n\tlet a = 3;\n}\n', 'img.bin': Buffer.from([0, 3, 3, 3]) }, 'Add the login form');
  sb.sh(d, 'rm', '-q', 'src/gone.js');
  sb.commit(d, 'Remove gone.js');
  sb.sh(d, 'checkout', '-q', 'dev');
  sb.change(d, { 'src/a.js': 'function load() {\n\tlet a = 2;\n}\n', 'src/gone.js': 'gone, changed\n', 'img.bin': Buffer.from([0, 2, 2, 2]) }, 'Change it here');
  return d;
}

function rebaseProject() {
  const d = sb.repo('busy', { branch: 'dev' });
  sb.change(d, { 'src/a.js': 'one\n' }, 'First commit');
  sb.sh(d, 'checkout', '-q', '-b', 'feature/x');
  sb.change(d, { 'src/a.js': 'one, mine\n' }, 'Mine: change a');
  sb.change(d, { 'src/b.js': 'b\n' }, 'Mine: add b');
  sb.sh(d, 'checkout', '-q', 'dev');
  sb.change(d, { 'src/a.js': 'one, theirs\n' }, 'Theirs: change a');
  sb.sh(d, 'checkout', '-q', 'feature/x');
  sb.stamp();
  sb.try(d, 'rebase', 'dev');
  return d;
}

function brokenProject() {
  const d = sb.repo('broken', { branch: 'main' });
  sb.change(d, { 'README.md': '# Broken\n' }, 'Broken: first');
  const bad = sb.repo('broken/lib/bad', { branch: 'main' });
  sb.change(bad, { 'x.txt': 'x\n' }, 'Bad: first');
  sb.write(d, '.gitignore', 'lib/bad/\n');
  sb.commit(d, 'Ignore lib/bad');
  writeFileSync(join(bad, '.git', 'index'), 'this is not an index');
  return d;
}

/** Graph repositories: one per git-graph/ fixture. */
function graphRepos() {
  const g = {};
  const r = (name, branch = 'main') => sb.repo(join('graphs', name), { branch });
  // linear
  let d = r('linear');
  for (let i = 1; i <= 4; i++) sb.change(d, { 'f.txt': `${i}\n` }, `Commit ${i}`);
  g.linear = d;
  // one-merge
  d = r('one-merge', 'dev');
  sb.change(d, { 'f.txt': '1\n' }, 'First commit');
  sb.sh(d, 'checkout', '-q', '-b', 'feature/x');
  sb.change(d, { 'login.txt': 'x\n' }, 'Add the login form');
  sb.sh(d, 'checkout', '-q', 'dev');
  sb.change(d, { 'f.txt': '2\n' }, 'Fix the header');
  sb.stamp(); sb.sh(d, 'merge', '-q', '--no-ff', '-m', 'Merge feature/x into dev', 'feature/x');
  g['one-merge'] = d;
  // crossing: two branches merged in the order that makes their lines cross
  d = r('crossing');
  sb.change(d, { 'f.txt': 'base\n' }, 'Base');
  sb.sh(d, 'checkout', '-q', '-b', 'feature/a'); sb.change(d, { 'a.txt': '1\n' }, 'A one');
  sb.sh(d, 'checkout', '-q', '-b', 'feature/b', 'main'); sb.change(d, { 'b.txt': '1\n' }, 'B one');
  sb.sh(d, 'checkout', '-q', 'feature/a'); sb.change(d, { 'a.txt': '2\n' }, 'A two');
  sb.sh(d, 'checkout', '-q', 'feature/b'); sb.change(d, { 'b.txt': '2\n' }, 'B two');
  sb.sh(d, 'checkout', '-q', 'main'); sb.change(d, { 'f.txt': 'main\n' }, 'Main moves');
  sb.stamp(); sb.sh(d, 'merge', '-q', '--no-ff', '-m', 'Merge feature/b', 'feature/b');
  sb.stamp(); sb.sh(d, 'merge', '-q', '--no-ff', '-m', 'Merge feature/a', 'feature/a');
  g.crossing = d;
  // octopus
  d = r('octopus');
  sb.change(d, { 'f.txt': 'base\n' }, 'Base');
  for (const b of ['topic/a', 'topic/b', 'topic/c']) { sb.sh(d, 'checkout', '-q', '-b', b, 'main'); sb.change(d, { [b.replace('/', '-') + '.txt']: b + '\n' }, `Work on ${b}`); }
  sb.sh(d, 'checkout', '-q', 'main');
  sb.stamp(); sb.sh(d, 'merge', '-q', '-m', 'Octopus merge of three topics', 'topic/a', 'topic/b', 'topic/c');
  g.octopus = d;
  // many-branches: twelve lanes at once
  d = r('many-branches');
  sb.change(d, { 'f.txt': 'base\n' }, 'Base');
  for (let i = 1; i <= 12; i++) { sb.sh(d, 'checkout', '-q', '-b', `b${String(i).padStart(2, '0')}`, 'main'); sb.change(d, { [`b${i}.txt`]: `${i}\n` }, `Branch ${i}`); }
  sb.sh(d, 'checkout', '-q', 'main');
  g['many-branches'] = d;
  // detached: HEAD on a commit of its own, no branch
  d = r('detached');
  sb.change(d, { 'f.txt': '1\n' }, 'One');
  sb.change(d, { 'f.txt': '2\n' }, 'Two');
  sb.sh(d, 'checkout', '-q', '--detach', 'HEAD~1');
  sb.change(d, { 'f.txt': 'detached\n' }, 'Made without a branch');
  g.detached = d;
  // two-roots: two histories joined
  d = r('two-roots');
  sb.change(d, { 'f.txt': 'one\n' }, 'Root one');
  sb.sh(d, 'checkout', '-q', '--orphan', 'other');
  sb.sh(d, 'rm', '-q', '-rf', '.');
  sb.change(d, { 'g.txt': 'two\n' }, 'Root two');
  sb.sh(d, 'checkout', '-q', 'main');
  sb.stamp(); sb.sh(d, 'merge', '-q', '--allow-unrelated-histories', '-m', 'Join the two histories', 'other');
  g['two-roots'] = d;
  // paged: thirty commits over branches and merges
  d = r('paged');
  sb.change(d, { 'f.txt': '0\n' }, 'Start');
  for (let k = 1; k <= 5; k++) {
    sb.sh(d, 'checkout', '-q', '-b', `topic/${k}`, 'main');
    sb.change(d, { [`t${k}.txt`]: '1\n' }, `Topic ${k}: one`);
    sb.change(d, { [`t${k}.txt`]: '2\n' }, `Topic ${k}: two`);
    sb.sh(d, 'checkout', '-q', 'main');
    sb.change(d, { 'f.txt': `${k}\n` }, `Main ${k}`);
    if (k % 2) { sb.stamp(); sb.sh(d, 'merge', '-q', '--no-ff', '-m', `Merge topic/${k}`, `topic/${k}`); }
    sb.change(d, { 'f.txt': `${k}b\n` }, `Main ${k}b`);
  }
  g.paged = d;
  return g;
}

// ─── The routes, called as the server calls them ───

const { createGitRoutes } = await import('../src/git-routes.js');
const events = [];
const routes = createGitRoutes({ json: (res, body, status = 200) => { res.status = status; res.body = body; }, readBody: async (req) => req.body, broadcastOwner: (e, d) => events.push({ e, d }), dataDir: join(ROOT, '.data') });
const projects = {};
const getProject = (alias) => (projects[alias] ? { alias, path: projects[alias] } : null);
async function route(method, path, q = {}, body = null) {
  const res = {};
  const url = new URL(`http://x${path}?${new URLSearchParams(Object.entries(q).filter(([, v]) => v != null)).toString()}`);
  const handled = await routes.handle({ method, body: body ? JSON.stringify(body) : '{}' }, res, { path, url, principal: { role: 'owner' }, getProject });
  if (!handled) throw new Error(`not a route: ${method} ${path}`);
  return res.body;
}
const get = (path, q) => route('GET', path, q);
const post = (path, b) => route('POST', path, {}, b);

// ─── Putting what moves into a fixed form ───

function fixed(value) {
  const maps = { token: new Map(), rev: new Map(), id: new Map() };
  const place = (kind, v, prefix) => { if (!maps[kind].has(v)) maps[kind].set(v, `${prefix}${maps[kind].size + 1}`); return maps[kind].get(v); };
  const rootForms = [ROOT, ROOT.split(sep).join('/')];
  const path = (s) => { for (const r of rootForms) if (s.startsWith(r)) return HOME_AS + s.slice(r.length).split(sep).join('/'); return s; };
  const walk = (v, key) => {
    if (Array.isArray(v)) return v.map((x) => walk(x, key));
    if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = walk(x, k); return o; }
    if (typeof v !== 'string' && typeof v !== 'number') return v;
    if (key === 'token' && typeof v === 'string') return place('token', v, 'tok-');
    if (key === 'rev' && typeof v === 'string' && v !== 'HEAD') return place('rev', v, 'rev-');
    if (key === 'id' && typeof v === 'string' && /^g_/.test(v)) return place('id', v, 'g_');
    if (key === 'startedAt' && typeof v === 'number') return v ? 1797800000000 : 0;
    if (key === 'endedAt' && typeof v === 'number') return v ? 1797800004000 : 0;
    if (key === 'fetchedAt' && typeof v === 'string') return '2026-01-01T12:00:00.000Z';
    if (typeof v === 'string' && /127\.0\.0\.1:\d+/.test(v)) v = v.replace(/http:\/\/127\.0\.0\.1:\d+/g, 'https://git.example.com');
    if (typeof v === 'string') {
      const p = path(v);
      if (p !== v) return p;
      let s = v;
      for (const r of rootForms) s = s.split(r).join(HOME_AS);
      return s;
    }
    return v;
  };
  return walk(value);
}

const out = new Map(); // file → content
const put = (dir, name, value) => out.set(join(dir, name + '.json'), JSON.stringify(fixed(value), null, 1) + '\n');

// ─── Build and ask ───

const demo = demoProject();
const solo = soloProject();
const clash = clashProject();
const busy = rebaseProject();
const broken = brokenProject();
const graphs = graphRepos();
Object.assign(projects, { demo: demo.dir, solo, clash, busy, broken });
for (const [k, d] of Object.entries(graphs)) projects['g-' + k] = d;
// The time a remote was last fetched from: fixed.
for (const d of [demo.dir]) { const f = join(d, '.git', 'FETCH_HEAD'); writeFileSync(f, ''); utimesSync(f, new Date('2026-01-01T12:00:00Z'), new Date('2026-01-01T12:00:00Z')); }

// repos
put(GIT_DIR, 'repos-one', await get('/api/git/repos', { project: 'solo' }));
const several = await get('/api/git/repos', { project: 'demo' });
put(GIT_DIR, 'repos-several', several);
put(GIT_DIR, 'repos-same', await get('/api/git/repos', { project: 'solo', since: (await get('/api/git/repos', { project: 'solo' })).rev }));
put(GIT_DIR, 'repos-doing', await get('/api/git/repos', { project: 'busy' }));
put(GIT_DIR, 'repos-error', await get('/api/git/repos', { project: 'broken' }));

// info and diffs
put(GIT_DIR, 'info-mixed', await get('/api/git/info', { project: 'demo' }));
const diff = (file, of, more = {}) => get('/api/git/diff', { project: 'demo', file, parts: '1', of, ...more });
put(GIT_DIR, 'diff-words', await diff('src/a.js', 'work'));
put(GIT_DIR, 'diff-crlf', await diff('win.txt', 'work'));
put(GIT_DIR, 'diff-nonewline', await diff('src/a.js', 'work', { context: 'all' }));
put(GIT_DIR, 'diff-binary', await diff('assets/logo.png', 'work'));
put(GIT_DIR, 'diff-renamed', await diff('docs/new name.md', 'index'));
put(GIT_DIR, 'diff-new', await diff('notes/café.txt', 'work'));
put(GIT_DIR, 'diff-submodule', await diff('libs/shared', 'work'));
const big = await diff('data/big.csv', 'work');
put(GIT_DIR, 'diff-truncated', { ...big, hunks: big.hunks.map((h) => ({ ...h, lines: h.lines.slice(0, 60) })), about: 'The answer as sent, its one hunk cut to its first 60 lines here to keep this file small: the server sends up to 5,000 lines or 400 KB, then truncated: true.' });

// refs, stash, show, compare, history, blame
put(GIT_DIR, 'refs', await get('/api/git/refs', { project: 'demo' }));
put(GIT_DIR, 'stash', await get('/api/git/stash', { project: 'demo' }));
const mergeHash = sb.sh(demo.dir, 'rev-parse', 'v1.1^{commit}').trim();
put(GIT_DIR, 'show-merge', await get('/api/git/show', { project: 'demo', hash: mergeHash, parts: '1' }));
put(GIT_DIR, 'compare', await get('/api/git/compare', { project: 'demo', from: 'feature/old', to: 'dev' }));
put(GIT_DIR, 'file-history', await get('/api/git/file-history', { project: 'demo', file: 'src/signin.js' }));
put(GIT_DIR, 'blame', await get('/api/git/blame', { project: 'demo', file: 'src/a.js', count: '14' }));

// questions
put(GIT_DIR, 'do-confirm', await post('/api/git/do', { project: 'demo', act: 'discard', files: ['src/a.js'] }));
const confirm2 = await post('/api/git/do', { project: 'demo', act: 'discard', files: ['src/webapp.js', 'notes/café.txt'] });
put(GIT_DIR, 'do-stale', await post('/api/git/do', { project: 'demo', act: 'discard', files: ['src/webapp.js', 'notes/café.txt'], token: confirm2.preview.token + 'x' }));
put(GIT_DIR, 'preview-reset', await post('/api/git/preview', { project: 'demo', act: 'reset', hash: sb.sh(demo.dir, 'rev-parse', 'HEAD~2').trim(), mode: 'hard' }));
put(GIT_DIR, 'do-dirty', await post('/api/git/do', { project: 'demo', act: 'checkout', ref: 'feature/old' }));

// conflicts: a merge (both-modified, deleted-by-them, binary), a rebase
await post('/api/git/do', { project: 'clash', act: 'merge', ref: 'feature/clash' });
put(GIT_DIR, 'info-conflicts', await get('/api/git/info', { project: 'clash' }));
put(GIT_DIR, 'conflicts', await get('/api/git/conflicts', { project: 'clash' }));
put(GIT_DIR, 'conflict-text', await get('/api/git/conflict', { project: 'clash', file: 'src/a.js' }));
put(GIT_DIR, 'conflict-delete', await get('/api/git/conflict', { project: 'clash', file: 'src/gone.js' }));
put(GIT_DIR, 'conflict-binary', await get('/api/git/conflict', { project: 'clash', file: 'img.bin' }));
put(GIT_DIR, 'conflict-rebase', await get('/api/git/conflict', { project: 'busy', file: 'src/a.js' }));

// graphs
const graphFixture = async (name, extra = {}) => {
  const g = await get('/api/git/graph', { project: 'g-' + name, limit: '300' });
  if (!g.ok) throw new Error(`graph ${name}: ${g.error}`);
  const commits = g.rows.map(({ hash, short, parents, author, email, date, subject }) => ({ hash, short, parents, author, email, date, subject }));
  return { commits, rows: g.rows, ...extra };
};
for (const name of ['linear', 'one-merge', 'crossing', 'octopus', 'many-branches', 'detached', 'two-roots']) put(GRAPH_DIR, name, await graphFixture(name));
{
  const pages = [];
  let cursor = null;
  do {
    const p = await get('/api/git/graph', { project: 'g-paged', limit: '10', cursor });
    pages.push(p.rows); cursor = p.cursor;
  } while (cursor && pages.length < 10);
  put(GRAPH_DIR, 'paged', await graphFixture('paged', { pages, about: 'Pages of 10: together every commit once, none missing, each in an order the parents allow, and the lanes joined from page to page. They need not be the one long page\'s order.' }));
  const first = await get('/api/git/graph', { project: 'g-paged', limit: '10' });
  sb.sh(graphs.paged, 'commit', '-q', '--allow-empty', '-m', 'Moved meanwhile');
  put(GIT_DIR, 'graph-stale', await get('/api/git/graph', { project: 'g-paged', limit: '10', cursor: first.cursor }));
}

// operations: done, running (a remote that never answers), failed (one that answers 500 after the 2 s)
const done = await post('/api/git/do', { project: 'solo', act: 'branch-create', name: 'fix/login' });
put(GIT_DIR, 'do-done', done);
put(GIT_DIR, 'op-done', await get('/api/git/op', { id: done.op.id }));
const hang = http.createServer(() => {});
const late = http.createServer((req, res) => setTimeout(() => { res.statusCode = 500; res.end('no'); }, 2600));
await new Promise((r) => hang.listen(0, '127.0.0.1', r));
await new Promise((r) => late.listen(0, '127.0.0.1', r));
sb.sh(solo, 'remote', 'add', 'origin', `http://127.0.0.1:${hang.address().port}/x.git`);
sb.sh(clash, 'remote', 'add', 'origin', `http://127.0.0.1:${late.address().port}/x.git`);
const running = await post('/api/git/do', { project: 'solo', act: 'fetch', remote: 'origin' });
put(GIT_DIR, 'op-running', { ...running, op: { ...running.op, line: running.op.line || '' } });
await post('/api/git/cancel', { id: running.op.id });
const failing = await post('/api/git/do', { project: 'clash', act: 'fetch', remote: 'origin' });
let failed = null;
for (let i = 0; i < 100; i++) { failed = await get('/api/git/op', { id: failing.op.id }); if (failed.op.state !== 'running') break; await sleep(100); }
put(GIT_DIR, 'op-failed', failed);
hang.close(); late.close();

// the words
const W = await import('../src/git/words.js');
out.set(join(GIT_DIR, 'words.json'), JSON.stringify(W.allWords(), null, 1) + '\n');

sb.done();

// ─── Write, or compare ───

const norm = (s) => s.replace(/\r\n/g, '\n');
let differ = 0;
for (const [file, content] of out) {
  if (check) {
    const have = existsSync(file) ? norm(readFileSync(file, 'utf8')) : null;
    if (have !== content) { differ++; console.log(`DIFFERS  ${file.slice(HERE.length - 'scripts'.length)}${have === null ? ' (missing)' : ''}`); }
    continue;
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  if (android) {
    const rel = file.startsWith(GRAPH_DIR) ? join('git-graph', file.slice(GRAPH_DIR.length + 1)) : join('git', file.slice(GIT_DIR.length + 1));
    mkdirSync(dirname(join(ANDROID, rel)), { recursive: true });
    writeFileSync(join(ANDROID, rel), content);
  }
}
if (!check) {
  // Graph fixtures this script no longer writes are not left behind as if they were current.
  const mine = new Set([...out.keys()].filter((f) => f.startsWith(GRAPH_DIR)).map((f) => f.slice(GRAPH_DIR.length + 1)));
  for (const f of readdirSync(GRAPH_DIR)) if (f.endsWith('.json') && !mine.has(f)) rmSync(join(GRAPH_DIR, f));
  if (android) writeFileSync(join(ANDROID, 'git', '.generated'), 'Copied from scripts/fixtures/git by scripts/gen-git-fixtures.mjs --android; test-git-fixtures holds them equal.\n');
}
console.log(check ? (differ ? `\ngit fixtures: ${differ} differ (node scripts/gen-git-fixtures.mjs writes them)` : `git fixtures: all ${out.size} as the routes answer`) : `git fixtures: wrote ${out.size}${android ? ' and Android\'s copies' : ''}`);
process.exit(differ ? 1 : 0);
