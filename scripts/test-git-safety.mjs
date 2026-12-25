#!/usr/bin/env node
/**
 * test-git-safety.mjs — what keeps work from being lost (docs/build/redesign-7b.md
 * 2.1, 3.3, 11), through the routes, on throwaway repositories only:
 *   - every act that loses something, sent without a token, is refused with
 *     `confirm` and its preview, and changes nothing at all (refs, index, files,
 *     stash, the operation in progress);
 *   - the preview's token is `stale` after a change in between, and still changes
 *     nothing; with the fresh token exactly what the preview listed goes;
 *   - names and paths that are options (`-x`), climb out (`..`), or lead out
 *     through a link are refused before git sees them;
 *   - a remote's user and password never reach an answer;
 *   - the fixture and the try's seed refuse folders outside the temporary
 *     folder and the try's.
 *
 * Run: node scripts/test-git-safety.mjs
 */
import http from 'node:http';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, existsSync, symlinkSync, mkdirSync, writeFileSync, lstatSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { sandbox, runner } from './git-fixture.mjs';
import { insideTry } from './try-guard.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const { ok, end } = runner('git safety');
const sb = sandbox('git-safety');
const { createGitRoutes } = await import('../src/git-routes.js');

// ─── The repositories ───

const origin = sb.repo('origin.git', { bare: true });
const r = sb.repo('safe');
sb.change(r, { 'a.txt': 'a1\na2\na3\n', 'b.txt': 'b\n', 'keep.txt': 'keep\n' }, 'First');
sb.change(r, { 'a.txt': 'a1\na2\na3\na4\n' }, 'Second');
sb.sh(r, 'remote', 'add', 'origin', origin);
sb.sh(r, 'push', '-q', '-u', 'origin', 'main');
sb.change(r, { 'c.txt': 'c\n' }, 'Third, not pushed');
sb.change(r, { 'c.txt': 'c\nc2\n' }, 'Fourth, not pushed');
sb.sh(r, 'checkout', '-q', '-b', 'only-here');
sb.change(r, { 'o.txt': 'o\n' }, 'Only on this branch');
sb.sh(r, 'push', '-q', 'origin', 'only-here');
sb.sh(r, 'checkout', '-q', 'main');
sb.sh(r, 'branch', 'merged-one', 'HEAD~1');
sb.sh(r, 'checkout', '-q', '-b', 'mine', 'HEAD~1');
sb.change(r, { 'm.txt': 'm\n' }, 'Mine, never pushed');
sb.sh(r, 'checkout', '-q', 'main');
sb.sh(r, 'tag', 'v1', 'HEAD~2');
sb.sh(r, 'checkout', '-q', '--detach', 'main');
sb.change(r, { 'lonely.txt': 'lonely\n' }, 'Only a tag has this');
sb.sh(r, 'tag', 'lonely');
sb.sh(r, 'checkout', '-q', 'main');
sb.write(r, 'stashed.txt', 'stashed\n');
sb.sh(r, 'stash', 'push', '-q', '-u', '-m', 'Kept for later');
// Uncommitted: a change, a partly staged file, a new file.
sb.write(r, 'a.txt', 'a1\nA2\na3\na4\n');
sb.write(r, 'b.txt', 'b\nb staged\n');
sb.sh(r, 'add', 'b.txt');
sb.write(r, 'b.txt', 'b\nb staged\nb not\n');
sb.write(r, 'new.txt', 'new\n');
// Outside the repository, and a link to it from inside.
const outside = join(sb.root, 'outside');
mkdirSync(outside, { recursive: true });
writeFileSync(join(outside, 'secret.txt'), 'not yours\n');
let canLink = true;
try { symlinkSync(outside, join(r, 'out-link'), 'dir'); sb.write(r, '.git/info/exclude', 'out-link\n'); } catch { canLink = false; }
// A repository whose remote carries a user and password, on a port nothing listens on.
const cred = sb.repo('cred');
sb.change(cred, { 'f.txt': 'f\n' }, 'Cred: first');
sb.sh(cred, 'remote', 'add', 'origin', 'http://alice:s3cr3t-word@127.0.0.1:9/nothing.git');
sb.sh(cred, 'config', 'branch.main.remote', 'origin');
sb.sh(cred, 'config', 'branch.main.merge', 'refs/heads/main');

// ─── The routes, on a server of their own ───

const projects = { safe: { path: r, alias: 'safe' }, cred: { path: cred, alias: 'cred' } };
const json = (res, data, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
const readBody = (req) => new Promise((res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => res(b)); });
const routes = createGitRoutes({ json, readBody, dataDir: join(sb.root, 'data') });
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (!(await routes.handle(req, res, { path: url.pathname, url, principal: { kind: 'owner' }, getProject: (a) => projects[a] || null }))) json(res, { ok: false, error: 'no route' }, 404);
  } catch (e) { json(res, { ok: false, error: String(e) }, 500); }
});
await new Promise((res) => server.listen(0, '127.0.0.1', res));
const base = `http://127.0.0.1:${server.address().port}`;
const call = async (method, path, body) => {
  const x = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await x.text(); let d; try { d = JSON.parse(t); } catch { d = t; }
  return { status: x.status, d };
};
const doAct = (body, project = 'safe') => call('POST', '/api/git/do', { project, ...body });
const get = (path, q) => call('GET', `${path}?${new URLSearchParams({ project: 'safe', ...q })}`);

/** Everything a losing act could change: refs, HEAD, the index, every file's content, the stash, the state files. */
function snapshot(dir = r) {
  const h = createHash('sha256');
  h.update(sb.sh(dir, 'for-each-ref', '--format=%(refname) %(objectname)'));
  h.update(sb.try(dir, 'rev-parse', 'HEAD').out + sb.try(dir, 'symbolic-ref', '-q', 'HEAD').out);
  h.update(sb.sh(dir, 'ls-files', '-s'));
  h.update(sb.sh(dir, 'stash', 'list', '--format=%H'));
  const walk = (d) => {
    for (const n of readdirSync(d).sort()) {
      if (n === '.git') continue;
      const p = join(d, n);
      const st = lstatSync(p);
      if (st.isSymbolicLink()) { h.update('link ' + relative(dir, p)); continue; }
      if (st.isDirectory()) walk(p);
      else { h.update(relative(dir, p)); h.update(readFileSync(p)); }
    }
  };
  walk(dir);
  for (const f of ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply']) h.update(f + existsSync(join(dir, '.git', f)));
  return h.digest('hex');
}

try {
  // ─── Every losing act, without a token ───
  const stashHash = sb.sh(r, 'rev-parse', 'refs/stash').trim();
  const head = sb.head(r);
  const losing = [
    ['discard of a changed file', { act: 'discard', files: ['a.txt'] }, (p) => p.files.length === 1 && p.files[0].file === 'a.txt'],
    ['discard of a new file', { act: 'discard', files: ['new.txt'] }, (p) => p.files[0].file === 'new.txt'],
    ['discard of everything', { act: 'discard', all: true }, (p) => JSON.stringify(p.files.map((f) => f.file).sort()) === JSON.stringify(['a.txt', 'b.txt', 'new.txt'])],
    ['check out, discarding the changes', { act: 'checkout', ref: 'merged-one', changes: 'discard' }, (p) => p.files.length >= 2],
    ['check out a commit without a branch', { act: 'checkout', hash: sb.head(r, 'merged-one') }, (p) => /without a branch/.test(p.title)],
    ['hard reset', { act: 'reset', hash: sb.head(r, 'HEAD~2'), mode: 'hard' }, (p) => p.commits.length === 2],
    ['delete a merged branch (always asks)', { act: 'branch-delete', name: 'merged-one' }, (p) => p.commits.length === 0 && /Delete merged-one/.test(p.title)],
    ['delete a branch with commits of its own', { act: 'branch-delete', name: 'mine' }, (p) => p.commits.length === 1 && p.commits[0].subject === 'Mine, never pushed' && p.body === '1 commit is only on this branch'],
    ['delete a branch its remote branch keeps', { act: 'branch-delete', name: 'only-here' }, (p) => p.commits.length === 0 && p.body === 'Its commits stay on origin/only-here'],
    ['delete a branch here and on origin', { act: 'branch-delete', name: 'only-here', remote: true }, (p) => p.commits.length === 1 && p.commits[0].subject === 'Only on this branch' && /here and on origin/.test(p.title)],
    ['delete a branch on the remote', { act: 'remote-branch-delete', name: 'origin/only-here' }, (p) => /on origin/.test(p.title)],
    ['delete a tag', { act: 'tag-delete', name: 'v1' }, (p) => /v1/.test(p.title)],
    ['delete the only tag on a commit', { act: 'tag-delete', name: 'lonely' }, (p) => /lonely/.test(p.title)],
    ['drop a stash', { act: 'stash-drop', hash: stashHash }, (p) => /Kept for later/.test(p.body)],
    ['rebase', { act: 'rebase', onto: 'only-here' }, (p) => /Rebase main onto only-here/.test(p.title)],
    ['force push', { act: 'push', force: true }, (p) => /Overwrite origin\/main with yours\?/.test(p.title) && p.body === 'Nothing on origin is lost' && p.confirm === 'Force push'],
    ['discard lines', null, null],
  ];
  // Lines: the diff's token comes from the diff route.
  const dl = await get('/api/git/diff', { file: 'a.txt', parts: '1' });
  const hunk = dl.d?.hunks?.[0];
  if (hunk) losing[losing.length - 1] = ['discard lines', { act: 'lines', file: 'a.txt', to: 'discard', diff: dl.d.token, hunks: [{ id: hunk.id, lines: hunk.lines.map((l, i) => i).filter((i) => hunk.lines[i].k === '+' || hunk.lines[i].k === '-').slice(0, 1) }] }, (p) => /Discard 1 line of a.txt/.test(p.title)];
  else losing.pop();
  ok(!!hunk, 'the diff of a.txt has a hunk and a token', dl.d);

  const before = snapshot();
  for (const [name, body, check] of losing) {
    const x = await doAct(body);
    const p = x.d?.preview;
    ok(x.d?.ok === false && x.d.code === 'confirm' && p && p.token, `${name}: without a token, confirm with the preview`, x.d);
    ok(p && check(p), `${name}: the preview says what goes`, p);
    ok(snapshot() === before, `${name}: and nothing changed`);
    const w = await doAct({ ...body, token: 'not-the-token' });
    ok(w.d?.code === 'stale' && snapshot() === before, `${name}: a wrong token is stale and changes nothing`, w.d?.code);
  }
  ok(sb.head(r) === head, 'HEAD is where it was');

  // ─── Stale after a change, and exactly what the preview lists goes ───
  {
    const p1 = (await doAct({ act: 'discard', files: ['a.txt', 'new.txt'] })).d.preview;
    sb.write(r, 'a.txt', 'a1\nA2\na3\na4\nand one more\n');
    const mid = snapshot();
    const s = await doAct({ act: 'discard', files: ['a.txt', 'new.txt'], token: p1.token });
    ok(s.d.code === 'stale' && s.d.preview?.token && s.d.preview.token !== p1.token, 'discard: an edit after the preview makes the token stale, with the new preview', s.d);
    ok(snapshot() === mid && readFileSync(join(r, 'a.txt'), 'utf8').includes('and one more'), 'and the edit is still there');
    const d = await doAct({ act: 'discard', files: ['a.txt', 'new.txt'], token: s.d.preview.token });
    ok(d.d.ok === true, 'with the new token it goes', d.d);
    ok(readFileSync(join(r, 'a.txt'), 'utf8') === 'a1\na2\na3\na4\n' && !existsSync(join(r, 'new.txt')), 'a.txt is as committed and new.txt is gone');
    ok(readFileSync(join(r, 'b.txt'), 'utf8') === 'b\nb staged\nb not\n' && readFileSync(join(r, 'keep.txt'), 'utf8') === 'keep\n', 'and nothing it did not list changed (b.txt, keep.txt)');
  }
  {
    // Hard reset: the commits listed are exactly the ones that leave main.
    const to = sb.head(r, 'HEAD~2');
    const want = sb.sh(r, 'rev-list', `${to}..HEAD`).trim().split('\n');
    const p = (await doAct({ act: 'reset', hash: to, mode: 'hard' })).d.preview;
    ok(JSON.stringify(p.commits.map((c) => c.hash).sort()) === JSON.stringify(want.sort()), 'hard reset: the preview lists exactly the commits that leave', p.commits);
    sb.change(r, { 'keep.txt': 'keep\nmoved\n' }, 'A commit after the preview');
    const s = await doAct({ act: 'reset', hash: to, mode: 'hard', token: p.token });
    ok(s.d.code === 'stale', 'a commit after the preview makes it stale', s.d.code);
    ok(s.d.preview.commits.length === 3, 'and the new preview lists the new commit too', s.d.preview.commits.length);
    sb.sh(r, 'reset', '-q', '--hard', 'HEAD~1');
  }
  {
    // A branch: its commits as listed; a commit added in between makes it stale.
    const p = (await doAct({ act: 'branch-delete', name: 'only-here' })).d.preview;
    sb.sh(r, 'branch', '-f', 'only-here', 'v1');
    const s = await doAct({ act: 'branch-delete', name: 'only-here', token: p.token });
    ok(s.d.code === 'stale' && sb.try(r, 'rev-parse', '--verify', '-q', 'refs/heads/only-here').code === 0, 'delete a branch that moved after the preview: stale, and the branch stays', s.d.code);
    const d = await doAct({ act: 'branch-delete', name: 'only-here', token: s.d.preview.token });
    ok(d.d.ok === true && sb.try(r, 'rev-parse', '--verify', '-q', 'refs/heads/only-here').code !== 0, 'with the new token it goes', d.d);
  }
  {
    // A stash: dropped by its hash, so a stash pushed in between does not shift which one goes.
    const p = (await doAct({ act: 'stash-drop', hash: stashHash })).d.preview;
    sb.write(r, 'other.txt', 'other\n');
    sb.sh(r, 'stash', 'push', '-q', '-u', '-m', 'Pushed in between');
    const d = await doAct({ act: 'stash-drop', hash: stashHash, token: p.token });
    const left = sb.sh(r, 'stash', 'list', '--format=%gs').trim();
    ok(d.d.ok === true && /Pushed in between/.test(left) && !/Kept for later/.test(left), 'drop by hash: the one asked about goes, the one pushed since stays', [d.d, left]);
  }

  // ─── Names and paths ───
  const refused = async (name, body, codes = ['bad-ref', 'bad-path', 'bad-input', 'not-found']) => {
    const s = snapshot();
    const x = await doAct(body);
    ok(x.d?.ok === false && (codes.includes(x.d.code) || x.status === 403), `${name}: refused`, [x.status, x.d]);
    ok(snapshot() === s, `${name}: nothing changed`);
  };
  await refused('a branch named like an option', { act: 'branch-create', name: '--orphan' }, ['bad-ref']);
  await refused('a branch named -f', { act: 'branch-create', name: '-f' }, ['bad-ref']);
  await refused('checking out an option', { act: 'checkout', ref: '--detach' });
  await refused('merging an option', { act: 'merge', ref: '--abort' });
  await refused('a rebase onto an option', { act: 'rebase', onto: '--root' });
  await refused('a name with ..', { act: 'branch-create', name: 'a..b' }, ['bad-ref']);
  await refused('a tag named -d', { act: 'tag-create', name: '-d' }, ['bad-ref']);
  await refused('a hash that is an option', { act: 'cherry-pick', hashes: ['--abort'] });
  await refused('discarding a file above the repository', { act: 'discard', files: ['../outside/secret.txt'] }, ['bad-path']);
  await refused('discarding an absolute path', { act: 'discard', files: [join(outside, 'secret.txt')] }, ['bad-path']);
  await refused('discarding a file named like an option', { act: 'discard', files: ['--', '-f'] }, ['bad-path', 'not-found']);
  ok(readFileSync(join(outside, 'secret.txt'), 'utf8') === 'not yours\n', 'the file outside is untouched');
  {
    const x = await get('/api/git/diff', { file: '../outside/secret.txt' });
    ok(x.d?.ok === false && !JSON.stringify(x.d).includes('not yours'), 'the diff of a file above the repository is refused', x.d);
    const y = await call('GET', `/api/git/info?project=safe&repo=${encodeURIComponent('../outside')}`);
    ok(y.status === 403, 'a repo above the project is refused', [y.status, y.d]);
    const z = await get('/api/git/blame', { file: '../outside/secret.txt' });
    ok(z.d?.ok === false && !JSON.stringify(z.d).includes('not yours'), 'blame above the repository is refused');
  }
  if (canLink) {
    await refused('discarding through a link out', { act: 'discard', files: ['out-link/secret.txt'] }, ['bad-path']);
    const x = await get('/api/git/diff', { file: 'out-link/secret.txt' });
    ok(x.d?.ok === false && !JSON.stringify(x.d).includes('not yours'), 'the diff through a link out is refused', x.d);
    const y = await call('GET', `/api/git/info?project=safe&repo=out-link`);
    ok(y.status === 403 || y.d?.code === 'not-a-repo', 'a repo through a link out is refused', [y.status, y.d]);
    ok(readFileSync(join(outside, 'secret.txt'), 'utf8') === 'not yours\n', 'the file through the link is untouched');
  } else console.log('SKIP  links: this system will not make one here');

  // ─── Credentials ───
  {
    const f = await doAct({ act: 'fetch' }, 'cred');
    const op = f.d.op;
    let final = f.d;
    if (op && op.state === 'running') {
      for (let i = 0; i < 100 && final.op?.state === 'running'; i++) { await new Promise((res) => setTimeout(res, 100)); final = (await call('GET', `/api/git/op?project=cred&id=${op.id}`)).d; }
    }
    const text = JSON.stringify(final);
    ok(final.ok === false || final.op?.state === 'failed', 'a fetch from a closed port fails', final);
    ok(!text.includes('s3cr3t-word') && !text.includes('alice:'), 'its answer carries no user or password', text.slice(0, 400));
    const refs = await call('GET', '/api/git/refs?project=cred');
    ok(refs.d.ok && !JSON.stringify(refs.d).includes('s3cr3t-word') && !JSON.stringify(refs.d).includes('alice'), 'the remote\'s address in refs has no user or password', refs.d.remotes);
    const info = await call('GET', '/api/git/info?project=cred');
    ok(!JSON.stringify(info.d).includes('s3cr3t-word'), 'nor info');
  }

  // ─── The fixture and the seed stay in their folders ───
  {
    const { sandbox: sbx } = await import('./git-fixture.mjs');
    const env = { ...process.env };
    let threw = '';
    try { sbx('x', { at: join(HERE, '..', 'never-here') }); } catch (e) { threw = e.message; }
    ok(/refusing/.test(threw) && !existsSync(join(HERE, '..', 'never-here')), 'git-fixture refuses a folder in this repository', threw);
    threw = '';
    // (Compared as the fixture does: on Windows a temp HOME may be spelt RUNNER~1 or in another case.)
    const home = join(env.HOME && !insideTry(tmpdir(), env.HOME) ? env.HOME : '/nonexistent-home', 'crundi-never-here');
    try { sbx('x', { at: home }); } catch (e) { threw = e.message; }
    ok(/outside the temporary folder/.test(threw) && !existsSync(home), 'git-fixture refuses a folder outside the temporary folder and the try\'s', threw);
    Object.assign(process.env, env);
    const { seedGit } = await import('./seed-git-try.mjs');
    const tryRoot = join(sb.root, 'try');
    mkdirSync(join(tryRoot, 'devdata'), { recursive: true });
    const s1 = await seedGit({ dataDir: join(tryRoot, 'devdata'), alias: 'demo', tryFolder: join(sb.root, 'not-the-try') });
    ok(s1.ok === false && /outside this try/.test(s1.error) && !existsSync(join(sb.root, 'not-the-try')), 'the seed refuses a folder outside the try', s1.error);
    const s2 = await seedGit({ dataDir: join(tryRoot, 'devdata'), alias: 'Bad Alias', tryFolder: tryRoot });
    ok(s2.ok === false, 'and an alias that is not one', s2.error);
  }
} finally {
  server.close();
  sb.done();
}
end();
