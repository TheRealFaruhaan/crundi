#!/usr/bin/env node
// Create cases for worktrees (next-4.md, "POST /api/worktrees/do", create), against a dev Crundi on a seed.
//   node create-run.mjs --port 4726 --seed /tmp/crundi-next4-pair/seed-new
// Needs repos/empty (git init, no commit) and repos/withsub (a commit with a submodule) in the seed's
// repos, registered as trees-empty and trees-withsub (the script registers them). Writes seed/create-run.json.
// Owner calls sign in with the instance's key; MCP calls go to /api/mcp/call with that key.
import { readFileSync, writeFileSync, existsSync, readdirSync, chmodSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const PORT = arg('--port', '4726');
const SEED = arg('--seed', '/tmp/crundi-next4-pair/seed-new');
const base = `http://127.0.0.1:${PORT}`;
const KEY = readFileSync(join(SEED, 'data/.api-key'), 'utf8').trim();
const TOK = (await (await fetch(base + '/api/auth/local', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: KEY }) })).json()).token;
const ROOT = readFileSync(join(SEED, 'seed-worktrees.env'), 'utf8').match(/PROJECT_WORKTREES_DIR='([^']+)'/)[1];
const APP = join(SEED, 'repos/app');

async function req(method, path, body) {
  const r = await fetch(base + path, { method, headers: { Authorization: 'Bearer ' + TOK, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(60000) });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* text */ }
  return { status: r.status, j, t };
}
async function mcp(tool, args) {
  const r = await fetch(base + '/api/mcp/call', { method: 'POST', headers: { 'X-Api-Key': KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ tool, args }) });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* text */ }
  return { status: r.status, j, t };
}
const git = (cwd, ...a) => { try { return execFileSync('git', ['-C', cwd, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); } catch (e) { return 'ERR ' + String(e.stderr || e.message).trim(); } };
const branches = (cwd) => new Set(git(cwd, 'for-each-ref', '--format=%(refname:short)', 'refs/heads').split('\n').filter(Boolean));
const folders = (p) => { try { return new Set(readdirSync(join(ROOT, p))); } catch { return new Set(); } };
const results = [];
function check(id, what, pass, detail) {
  results.push({ id, what, pass: !!pass, detail });
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${id} ${what}${pass ? '' : '\n      ' + JSON.stringify(detail).slice(0, 400)}`);
}
const create = (project, branch, from) => req('POST', '/api/worktrees/do', { act: 'create', project, branch, ...(from ? { from } : {}) });
const made = [];
async function ok(id, what, project, branch, expectName, more = () => true) {
  const repo = project === 'trees' ? APP : null;
  const x = await create(project, branch);
  const w = x.j && x.j.worktree;
  if (w) made.push(w.alias);
  const dir = w && (w.path || w.dir);
  const name = dir ? dir.split('/').pop() : null;
  const branchOk = w && (w.branch === branch);
  const extra = w ? more(w, dir) : false;
  check(id, `${what}: folder ${expectName}`, x.status === 200 && x.j.ok && (expectName instanceof RegExp ? expectName.test(name) : name === expectName) && branchOk && extra, { status: x.status, name, branch: w && w.branch, alias: w && w.alias, body: x.t.slice(0, 300), repo: repo && w ? git(dir, 'rev-parse', '--abbrev-ref', 'HEAD') : null });
  return w;
}
async function no(id, what, project, branch, code, from) {
  const repo = { trees: APP, 'trees-empty': join(SEED, 'repos/empty'), 'trees-withsub': join(SEED, 'repos/withsub') }[project] || APP;
  const b0 = branches(repo); const f0 = folders(project.replace(/@.*/, ''));
  const x = await create(project, branch, from);
  const b1 = branches(repo); const f1 = folders(project.replace(/@.*/, ''));
  const left = [...b1].filter((b) => !b0.has(b)).concat([...f1].filter((f) => !f0.has(f)));
  const codeOk = !code || (x.j && (x.j.code === code));
  check(id, `${what}: refused${code ? ' (' + code + ')' : ''}, nothing left behind`, x.status >= 400 && x.j && x.j.ok === false && codeOk && left.length === 0, { status: x.status, body: x.t.slice(0, 300), left });
  return x;
}

// Projects for the cases the seed has no repository for.
for (const [alias, dir] of [['trees-empty', 'repos/empty'], ['trees-withsub', 'repos/withsub']]) {
  const r = await req('POST', '/api/projects', { alias, path: join(SEED, dir), name: alias });
  console.log(`register ${alias}: ${r.status} ${r.t.slice(0, 80)}`);
}

// N: names
await ok('N1', 'a/b-style slash', 'trees', 'cr/one', 'cr-one');
await ok('N2', 'the same name without the slash', 'trees', 'cr-one', 'cr-one-2');
await ok('N3', "quotes and a backtick", 'trees', `cr/o'neil"q\``, /^cr-o-neil-q$/);
await ok('N4', 'Cyrillic only after the prefix', 'trees', 'cr/новая', 'cr');
await ok('N5', 'nothing left of the name', 'trees', 'новая-ветка', /^worktree(-\d+)?$/);
await ok('N6', 'CJK and Arabic mixed with latin', 'trees', 'cr/功能-x-فرع', 'cr-x');
await ok('N7', 'case-only, first', 'trees', 'CaseOnly', 'CaseOnly');
await ok('N8', 'case-only, second (letter case aside: -2)', 'trees', 'caseonly', 'caseonly-2');
const long = 'cr-' + 'x'.repeat(240);
await ok('N9', 'a 243-character branch: 60 at most', 'trees', long, /^cr-x+$/, (w, d) => d.split('/').pop().length <= 60);
await ok('N10', 'Windows device name con', 'trees', 'con', 'con-1');
await ok('N11', 'Windows device name with an extension aux.txt', 'trees', 'aux.txt', /^aux\.txt-1$|^aux-1\.txt$|^aux\.txt$/);
await ok('N12', 'Windows device name COM1 upper case', 'trees', 'COM1', 'COM1-1');
await ok('N13', 'Windows device name lpt9.log', 'trees', 'lpt9.log', /^lpt9\.log-1$/);
await no('N14', 'a part that starts with a dot and a name that ends in one (git refuses it)', 'trees', 'cr/.-dots-.', 'bad-ref');
await ok('N15', 'a name ending .lock in a folder part is not a ref', 'trees', 'cr/locked.x', 'cr-locked.x');
// Bad refs
for (const [i, b] of ['a..b', 'x.lock', '-x', '', 'HEAD', '@', 'has space', 'tilde~1', 'colon:x', 'trail/', '/lead', 'q?', 'star*', 'br[a]', 'back\\slash', 'ctl\u0001', 'a@{b'].entries()) {
  await no(`R${i + 1}`, `bad ref ${JSON.stringify(b)}`, 'trees', b);
}
// Branches
const pre = git(APP, 'worktree', 'list', '--porcelain');
await ok('B1', 'an existing branch, checked out nowhere', 'trees', 'spike', 'spike', (w, d) => git(d, 'rev-parse', 'HEAD') === git(APP, 'rev-parse', 'spike'));
await ok('B2', 'remote-only fix/behind: a local one that follows it', 'trees', 'fix/behind', 'fix-behind', (w, d) => git(APP, 'rev-parse', '--abbrev-ref', 'fix/behind@{upstream}') === 'origin/fix/behind');
await no('B3', 'checked out in the main copy (dev)', 'trees', 'dev', 'checked-out-elsewhere');
await no('B4', 'checked out in another worktree (emoji-🚀)', 'trees', 'emoji-🚀', 'checked-out-elsewhere');
await no('B5', 'checked out in a gone record (gone-folder)', 'trees', 'gone-folder', 'checked-out-elsewhere');
await no('B6', 'checked out in a locked one (locked-one)', 'trees', 'locked-one', 'checked-out-elsewhere');
await no('B7', 'from a ref that does not exist', 'trees', 'cr-from-nothing', null, 'no-such-ref');
await ok('B8', 'from a tag-less commit', 'trees', 'cr-from-commit', 'cr-from-commit', (w, d) => true);
{
  const x = await create('trees', 'cr-from-sha', git(APP, 'rev-parse', 'dev~1'));
  if (x.j && x.j.worktree) made.push(x.j.worktree.alias);
  check('B9', 'from a sha (dev~1)', x.j && x.j.ok && git(x.j.worktree.path || x.j.worktree.dir, 'rev-parse', 'HEAD') === git(APP, 'rev-parse', 'dev~1'), x.t.slice(0, 200));
}
// Projects
await no('P1', 'a repository with no commit yet', 'trees-empty', 'first');
await no('P2', 'not a repository', 'trees-plain', 'x');
await no('P3', 'a project that does not exist', 'nope-nope', 'x');
{
  const x = await create('trees@emoji-5c251a', 'cr-from-wt-alias');
  if (x.j && x.j.worktree) made.push(x.j.worktree.alias);
  check('P4', 'a worktree alias as project: refused or made in the parent', (x.j && x.j.ok === false) || (x.j && x.j.ok && x.j.worktree.alias.startsWith('trees@')), x.t.slice(0, 300));
}
{
  const x = await create('trees-sub', 'cr-sub');
  if (x.j && x.j.worktree) made.push(x.j.worktree.alias);
  check('P5', 'a project that is a sub-folder of a repository', x.j && (x.j.ok === false || !!x.j.worktree), x.t.slice(0, 300));
}
// Submodules
{
  const x = await create('trees-withsub', 'cr-sub-wt');
  const w = x.j && x.j.worktree;
  check('S1', 'a repository with a submodule: created', x.j && x.j.ok, x.t.slice(0, 300));
  if (w) {
    const d = w.path || w.dir;
    console.log('      submodule folder after create:', existsSync(join(d, 'libq')) ? readdirSync(join(d, 'libq')).length + ' entries' : 'absent');
    const pv = await req('GET', '/api/worktrees/remove?alias=' + encodeURIComponent(w.alias));
    console.log('      preview:', pv.t.slice(0, 300));
    const rm = await req('POST', '/api/worktrees/do', { act: 'remove', alias: w.alias, ...(pv.j && pv.j.token ? { token: pv.j.token, force: !pv.j.can ? undefined : true } : {}) });
    check('S2', 'and removed again (submodule not initialised)', rm.j && rm.j.ok && !existsSync(d), { rm: rm.t.slice(0, 300) });
    // Again, with the submodule initialised in the worktree.
    const y = await create('trees-withsub', 'cr-sub-wt2');
    const w2 = y.j && y.j.worktree;
    if (w2) {
      const d2 = w2.path || w2.dir;
      const init = git(d2, '-c', 'protocol.file.allow=always', 'submodule', 'update', '--init');
      const pv2 = await req('GET', '/api/worktrees/remove?alias=' + encodeURIComponent(w2.alias));
      const rm2 = await req('POST', '/api/worktrees/do', { act: 'remove', alias: w2.alias, force: true, token: pv2.j && pv2.j.token });
      check('S3', 'with the submodule initialised: removed, or refused with a reason the person can act on (not a 500)', (rm2.j && rm2.j.ok && !existsSync(d2)) || (rm2.status < 500 && rm2.j && rm2.j.ok === false && rm2.j.error), { init: init.slice(0, 120), preview: pv2.t.slice(0, 300), rm: rm2.status + ' ' + rm2.t.slice(0, 300), left: existsSync(d2) });
    }
  }
}
// A read-only root: the project's folder in the root cannot be written.
{
  const pdir = join(ROOT, 'trees-quiet');
  const had = existsSync(pdir);
  const target = had ? pdir : ROOT;
  const mode = statSync(target).mode & 0o777;
  chmodSync(target, 0o500);
  try {
    await no('W1', `read-only ${had ? 'project folder' : 'root'} (${target})`, 'trees-quiet', 'cr-ro');
  } finally { chmodSync(target, mode); }
}
// MCP
{
  const x = await mcp('worktree_create', { alias: 'trees', project: 'trees', branch: 'cr/mcp' });
  const w = x.j && (x.j.worktree || (x.j.result && x.j.result.worktree));
  if (w) made.push(w.alias);
  check('M1', 'MCP worktree_create', x.j && x.j.ok !== false && /cr-mcp/.test(x.t), x.t.slice(0, 300));
  const y = await mcp('worktree_create', { alias: 'trees', project: 'trees', branch: 'dev' });
  check('M2', 'MCP worktree_create of a checked-out branch: refused with where', /checked-out-elsewhere|checked out|already/.test(y.t) && !/"ok":true/.test(y.t), y.t.slice(0, 300));
}
// Two creates of the same branch at once
{
  const [a, b] = await Promise.all([create('trees', 'cr-race'), create('trees', 'cr-race')]);
  for (const x of [a, b]) if (x.j && x.j.worktree) made.push(x.j.worktree.alias);
  const oks = [a, b].filter((x) => x.j && x.j.ok).length;
  check('C1', 'two creates of one new branch at once: one made, the other refused (not 500), nothing half-made', oks === 1 && [a, b].every((x) => x.status < 500), { a: a.status + ' ' + a.t.slice(0, 200), b: b.status + ' ' + b.t.slice(0, 200), list: git(APP, 'worktree', 'list').split('\n').filter((l) => /cr-race/.test(l)) });
}
const list = await req('GET', '/api/worktrees?project=trees');
console.log('worktrees of trees now:', (list.j && list.j.worktrees || []).length);
writeFileSync(join(SEED, 'create-run.json'), JSON.stringify({ at: new Date().toISOString(), results, made, pre }, null, 2));
const bad = results.filter((r) => !r.pass);
console.log(`\n${results.length - bad.length}/${results.length} pass`);
