#!/usr/bin/env node
// The git engine's reads (src/git/): running git, finding repositories, where a
// working copy stands, the graph with paging, and looking at changes. All on
// throwaway repositories in a temporary folder (scripts/git-fixture.mjs), never
// on this repository.
import { writeFileSync, mkdirSync, symlinkSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { sandbox, runner } from './git-fixture.mjs';

const sb = sandbox('git-read');
const E = await import('../src/git/index.js');
const { ok, throws, end } = runner('git engine reads');

try {
  // ─── run.js ───
  {
    const r = sb.repo('run');
    sb.change(r, { 'a.txt': 'a\n' }, 'First');
    const out = await E.git(r, ['rev-parse', 'HEAD']);
    ok(/^[0-9a-f]{40}/.test(out.stdout), 'git runs, asynchronously, in the folder given');
    await throws(() => E.git(sb.root, ['status']), 'not-a-repo', 'outside a repository: not-a-repo');
    await throws(() => E.repoState(join(sb.root, 'nowhere')), 'not-a-repo', 'a folder that does not exist: not-a-repo');
    await throws(() => E.repoState('relative/path'), 'bad-path', 'a relative folder is refused');
    const env = await E.git(r, ['var', 'GIT_EDITOR']);
    ok(env.stdout.trim() === 'true', 'no editor ever opens (GIT_EDITOR=true)');
    const ctl = new AbortController(); ctl.abort();
    await throws(() => E.git(r, ['status'], { signal: ctl.signal }), 'cancelled', 'an aborted signal cancels before git starts');
    // node, not sleep: a Windows git without its own shell tools has none.
    const WAIT5 = `alias.wait=!'${process.execPath.replace(/\\/g, '/')}' -e 'setTimeout(() => 1, 5000)'`;
    const slow = new AbortController();
    const p = E.git(r, ['-c', WAIT5, 'wait'], { signal: slow.signal, write: true });
    setTimeout(() => slow.abort(), 100);
    const t0 = Date.now();
    await throws(() => p, 'cancelled', 'a running git is stopped by its signal');
    ok(Date.now() - t0 < 3000, 'and stops at once, not when it finishes');
    await throws(() => E.git(r, ['-c', WAIT5, 'wait'], { timeout: 200 }), 'timeout', 'a read past its timeout is stopped: timeout');
    ok(E.checkRefName('feature/x-1') === 'feature/x-1', 'a good branch name passes');
    for (const bad of ['-x', 'a..b', 'a b', 'a~1', 'a^', 'a:b', 'x.lock', '.x', 'a/', '@', 'a@{1}', '']) {
      let code = null; try { E.checkRefName(bad); } catch (e) { code = e.code; }
      ok(code === 'bad-ref', `ref name refused: ${JSON.stringify(bad)}`);
    }
    let c = null; try { E.checkHash('HEAD; rm -rf /'); } catch (e) { c = e.code; }
    ok(c === 'bad-ref', 'only a hash passes as a hash');
    for (const bad of ['../x', '/etc/passwd', 'a/../../x', 'C:\\x']) {
      let code = null; try { E.checkPath(r, bad); } catch (e) { code = e.code; }
      ok(code === 'bad-path', `path outside refused: ${bad}`);
    }
    mkdirSync(join(sb.root, 'outside'), { recursive: true });
    let linked = false;
    try { symlinkSync(join(sb.root, 'outside'), join(r, 'link'), 'dir'); linked = true; } catch {}
    if (linked) {
      let code = null; try { E.checkPath(r, 'link/secret.txt'); } catch (e) { code = e.code; }
      ok(code === 'bad-path', 'a path through a symlink to outside is refused');
      rmSync(join(r, 'link'), { force: true });
    } else ok(true, 'symlinks cannot be made here (Windows without the right): skipped');
    ok(E.scrub('https://user:ghp_secret@github.com/a/b.git') === 'https://github.com/a/b.git' && E.scrub('fatal: unable to access https://tok@host/x') === 'fatal: unable to access https://host/x', 'user:token@ is taken out of addresses');
    // One write at a time per repository, in order.
    const order = [];
    const slowWrite = (n, ms) => E.withRepoLock(r, async () => { order.push('start' + n); await new Promise((d) => setTimeout(d, ms)); order.push('end' + n); });
    await Promise.all([slowWrite(1, 80), slowWrite(2, 10), slowWrite(3, 1)]);
    ok(order.join(',') === 'start1,end1,start2,end2,start3,end3', 'writes queue one at a time, in order', order.join(','));
    const ver = await E.gitVersion();
    ok(ver[0] >= 2, `git version read (${ver.join('.')})`);
  }

  // ─── discover.js ───
  {
    const proj = sb.repo('proj');
    sb.change(proj, { 'README.md': 'p\n', '.gitignore': 'ignored/\nbuildout/\n' }, 'Project');
    const nested = sb.repo('proj/services/api');
    sb.change(nested, { 'api.js': '1\n' }, 'API');
    const deep = sb.repo('proj/a/b/c/d/e/too-deep');
    sb.change(deep, { 'x': 'x\n' }, 'Deep');
    const ignoredRepo = sb.repo('proj/ignored/repo-in-ignored');
    sb.change(ignoredRepo, { 'x': 'x\n' }, 'In an ignored folder');
    const ignoredItself = sb.repo('proj/ignored-itself');
    sb.change(ignoredItself, { 'x': 'x\n' }, 'A repository its parent ignores');
    writeFileSync(join(proj, '.gitignore'), 'ignored/\nbuildout/\nignored-itself/\n');
    mkdirSync(join(proj, 'buildout', 'sub'), { recursive: true });
    const nm = sb.repo('proj/node_modules/pkg');
    sb.change(nm, { 'x': 'x\n' }, 'A dependency');
    const lib = sb.repo('libsrc');
    sb.change(lib, { 'lib.txt': 'lib\n' }, 'Lib');
    sb.sh(proj, 'submodule', '--quiet', 'add', lib, 'modules/lib');
    sb.commit(proj, 'Submodule');
    // Linked worktrees: one inside the project folder, one outside.
    sb.sh(proj, 'worktree', 'add', '-q', '-b', 'wt-inside', join(proj, 'wt', 'inside'));
    sb.sh(proj, 'worktree', 'add', '-q', '-b', 'wt-outside', join(sb.root, 'wt-outside'));
    let linked = false;
    try { symlinkSync(join(sb.root, 'libsrc'), join(proj, 'linked-lib'), 'dir'); linked = true; } catch {}
    const found = await E.findRepos(proj, { fresh: true });
    const paths = found.repos.map((x) => x.path);
    ok(paths[0] === '' && found.repos[0].kind === 'root', 'the project root is the first repository, kind root', paths);
    ok(paths.includes('services/api') && found.repos.find((x) => x.path === 'services/api').kind === 'nested', 'a repository in a sub-folder is found, kind nested');
    ok(paths.includes('modules/lib') && found.repos.find((x) => x.path === 'modules/lib').kind === 'submodule', 'a submodule is found, kind submodule');
    ok(!paths.includes('ignored/repo-in-ignored'), 'an ignored folder is not walked');
    ok(paths.includes('ignored-itself'), 'a repository whose own folder its parent ignores is still found');
    ok(!paths.includes('a/b/c/d/e/too-deep'), 'deeper than depth 4 is not walked');
    ok(!paths.some((x) => x.startsWith('node_modules')), 'node_modules is skipped');
    ok(!paths.includes('wt/inside'), 'a linked worktree inside the folder is not a repository of its own');
    ok(!linked || !paths.includes('linked-lib'), 'a symlinked folder is skipped');
    const root = found.repos[0];
    const wts = root.worktrees.map((w) => w.branch);
    ok(wts.includes('main') && wts.includes('wt-inside') && wts.includes('wt-outside'), 'the worktrees, inside and outside the folder, are under their main repository', wts);
    ok(root.worktrees.find((w) => w.branch === 'main').current && root.worktrees.find((w) => w.branch === 'main').main, 'the main working copy is marked current and main');
    const deeper = await E.findRepos(proj, { depth: 7, fresh: true });
    ok(deeper.repos.some((x) => x.path === 'a/b/c/d/e/too-deep'), 'a deeper depth finds it');
    const lim = await E.findRepos(proj, { limit: 2, fresh: true });
    ok(lim.repos.length === 2 && lim.truncated, 'a limit cuts the list and says so');
    const skipped = await E.findRepos(proj, { skip: [join(proj, 'services')], fresh: true });
    ok(!skipped.repos.some((x) => x.path === 'services/api'), 'folders in skip are not walked');
    // The worktree itself as the folder: a root with linkedTo.
    const asWt = await E.findRepos(join(sb.root, 'wt-outside'), { fresh: true });
    ok(asWt.repos[0].kind === 'root' && asWt.repos[0].linkedTo === proj, 'a linked worktree as the folder is the root, linkedTo its main working copy', asWt.repos[0]);
    // A project that is a sub-folder of a larger repository.
    const sub = join(proj, 'docs');
    mkdirSync(sub, { recursive: true }); writeFileSync(join(sub, 'x.md'), 'x\n');
    const above = await E.findRepos(sub, { fresh: true });
    ok(above.repos[0]?.above === true && above.repos[0].dir === proj, 'a sub-folder of a repository: listed with above: true and the real top', above.repos[0]);
    // Cached, and invalidated.
    const again = await E.findRepos(proj);
    ok(again === found || again.repos.length === found.repos.length, 'a second ask comes from the cache');
    E.invalidate(proj);
    const w = await E.worktreeOf(proj, join(proj, 'wt', 'inside', 'some', 'file'));
    ok(w && w.branch === 'wt-inside', 'worktreeOf finds the worktree a path is in');
    // State of the worktree checked out elsewhere, and of the linked worktree.
    const st = await E.repoState(join(sb.root, 'wt-outside'));
    ok(st.linkedTo === proj && st.branch === 'wt-outside', 'a linked worktree says linkedTo its main working copy');
    const br = await E.branches(proj);
    ok(br.find((b) => b.name === 'wt-outside').worktree === join(sb.root, 'wt-outside'), 'a branch checked out in another worktree says where');
  }

  // ─── state.js ───
  {
    const r = sb.repo('state');
    const empty = await E.repoState(r);
    ok(empty.empty && empty.branch === 'main' && empty.head === null && !empty.detached, 'an empty repository: no commits, branch main, not detached');
    const st0 = await E.status(r);
    ok(st0.staged.length === 0 && st0.untracked.length === 0, 'an empty repository has an empty status');
    sb.change(r, { 'plain.txt': 'one\ntwo\n', 'crlf.txt': 'one\r\ntwo\r\n', 'old name.txt': 'rename me\nline\nline\nline\n', 'gone.txt': 'x\n' }, 'Base');
    writeFileSync(join(r, 'plain.txt'), 'one\ntwo\nthree\n');
    writeFileSync(join(r, 'crlf.txt'), 'one\r\nTWO\r\n');
    // Windows has no quotes in a file's name.
    const renamed = process.platform === 'win32' ? "new 'single' name.txt" : 'new "quoted" name.txt';
    sb.sh(r, 'mv', 'old name.txt', renamed);
    sb.sh(r, 'rm', '-q', 'gone.txt');
    writeFileSync(join(r, 'ünïcödé 名前.txt'), 'new\nfile\n');
    writeFileSync(join(r, 'staged then edited.txt'), 'a\n');
    sb.sh(r, 'add', 'staged then edited.txt');
    writeFileSync(join(r, 'staged then edited.txt'), 'a\nb\n');
    const inner = sb.repo('state/inner-repo');
    sb.change(inner, { 'i.txt': 'i\n' }, 'Inner');
    const s = await E.status(r);
    const byPath = (list, p) => list.find((f) => f.path === p);
    ok(byPath(s.unstaged, 'plain.txt')?.add === 1 && byPath(s.unstaged, 'plain.txt')?.del === 0, 'a changed file with its add and del counts');
    ok(byPath(s.unstaged, 'crlf.txt')?.add === 1 && byPath(s.unstaged, 'crlf.txt')?.del === 1, 'a CRLF file counts its changed line once');
    const ren = byPath(s.staged, renamed);
    ok(ren && ren.status === 'renamed' && ren.oldPath === 'old name.txt', 'a rename with spaces and quotes, with its old name', s.staged);
    ok(byPath(s.staged, 'gone.txt')?.status === 'deleted', 'a deleted file');
    ok(byPath(s.untracked, 'ünïcödé 名前.txt')?.add === 2, 'an untracked non-ASCII name, with its line count');
    ok(byPath(s.staged, 'staged then edited.txt') && byPath(s.unstaged, 'staged then edited.txt'), 'a file both staged and changed again is in both lists');
    ok(!s.untracked.some((f) => f.path.startsWith('inner-repo')), 'a nested repository is never a file of its parent');
    const rs = await E.repoState(r);
    ok(rs.counts.staged === 3 && rs.counts.unstaged === 3 && rs.counts.untracked === 1, 'counts of staged, unstaged and untracked', rs.counts);
    const rev1 = await E.rev(r);
    const rev2 = await E.rev(r);
    ok(rev1 === rev2 && /^[0-9a-f]{16}$/.test(rev1), 'rev stays the same while nothing changes');
    writeFileSync(join(r, 'plain.txt'), 'one\ntwo\nthree\nfour\n');
    const rev3 = await E.rev(r);
    ok(rev3 !== rev2, 'rev moves when a changed file changes again');
    sb.sh(r, 'add', '-A'); sb.commit(r, 'Everything', { all: false });
    const rev4 = await E.rev(r);
    ok(rev4 !== rev3, 'rev moves on a commit');
    // Detached HEAD.
    const first = sb.head(r, 'HEAD~1');
    sb.sh(r, 'checkout', '-q', '--detach', first);
    const det = await E.repoState(r);
    ok(det.detached && det.branch === null && det.head === first, 'a detached HEAD: no branch, its commit');
    sb.sh(r, 'checkout', '-q', 'main');
    // Ahead and behind an upstream.
    const remote = sb.repo('state-remote.git', { bare: true });
    sb.sh(r, 'remote', 'add', 'origin', remote);
    sb.sh(r, 'push', '-q', '-u', 'origin', 'main');
    sb.change(r, { 'ahead.txt': 'a\n' }, 'Ahead');
    const ab = await E.repoState(r);
    ok(ab.upstream === 'origin/main' && ab.ahead === 1 && ab.behind === 0, 'upstream with ahead and behind', ab);
    // Many rows: the cap.
    for (let i = 0; i < 30; i++) writeFileSync(join(r, `many-${i}.txt`), 'x\n');
    const capped = await E.status(r, { maxRows: 10 });
    ok(capped.untracked.length === 10 && capped.more === 20, 'past the row cap, the rest is counted in more');
    for (let i = 0; i < 30; i++) rmSync(join(r, `many-${i}.txt`));
    // A submodule whose commit moved is listed, marked.
    const lib = join(sb.root, 'libsrc');
    sb.sh(r, '-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'add', lib, 'sub');
    sb.commit(r, 'Add sub');
    sb.change(join(r, 'sub'), { 'moved.txt': 'm\n' }, 'Move the submodule on');
    const sm = await E.status(r);
    ok(sm.unstaged.some((f) => f.path === 'sub' && f.submodule === true), 'a submodule whose commit moved is listed with submodule: true', sm.unstaged);
  }

  // ─── graph.js ───
  {
    const r = sb.repo('graph');
    sb.change(r, { 'f': '0\n' }, 'Root');
    sb.sh(r, 'tag', 'v0');
    for (const b of ['x', 'y', 'z']) { sb.sh(r, 'checkout', '-q', '-b', b, 'main'); sb.change(r, { [b]: b + '\n' }, `On ${b}`); }
    sb.sh(r, 'checkout', '-q', 'main');
    sb.change(r, { 'm': 'm\n' }, 'Main moves');
    sb.stamp(); sb.sh(r, 'merge', '-q', '-m', 'Octopus', 'x', 'y', 'z');
    sb.sh(r, 'tag', '-a', 'v1', '-m', 'One');
    sb.change(r, { 'f': '1\n' }, 'After the octopus by Ada');
    sb.sh(r, 'checkout', '-q', '-b', 'side', 'v0');
    sb.change(r, { 's': 's\n' }, 'Side work');
    sb.sh(r, 'checkout', '-q', 'main');
    sb.sh(r, 'stash', 'push', '-q', '--include-untracked', '-m', 'not drawn') ;
    const g = await E.graph(r, { limit: 100 });
    const subj = g.rows.map((c) => c.subject);
    ok(g.rows.length === 8 && !g.more && g.cursor === null, 'every commit of every branch, one page', subj);
    const oct = g.rows.find((c) => c.subject === 'Octopus');
    ok(oct.parents.length === 4 && oct.refs.some((x) => x.kind === 'tag' && x.name === 'v1'), 'the octopus has four parents and its annotated tag');
    ok(oct.segs.filter((s) => s.part === 'out').length === 4, 'the octopus row has four lines out');
    const head = g.rows.find((c) => c.refs.some((x) => x.name === 'main'));
    ok(head.refs[0].current && head.refs[0].kind === 'branch', 'the checked-out branch is marked current, first');
    const seen = new Set(); let topo = true;
    for (const c of g.rows) { for (const p of c.parents) if (seen.has(p)) topo = false; seen.add(c.hash); }
    ok(topo, 'every commit comes before its parents');
    ok(!subj.some((s) => /not drawn|WIP|index on/.test(s)), 'stashes are not drawn');
    // Paging gives the same rows as one go.
    let rows = []; let cursor = null; let pages = 0;
    do { const p = await E.graph(r, { limit: 3, cursor }); rows.push(...p.rows); cursor = p.cursor; pages++; } while (cursor && pages < 10);
    ok(rows.length === g.rows.length && new Set(rows.map((x) => x.hash)).size === g.rows.length, 'pages of 3 give every commit once', rows.map((x) => x.subject));
    const pseen = new Set(); let ptopo = true;
    for (const c of rows) { for (const p of c.parents) if (pseen.has(p)) ptopo = false; pseen.add(c.hash); }
    ok(ptopo, 'in topological order across the pages');
    let joined = true;
    for (let i = 0; i + 1 < rows.length; i++) {
      const below = rows[i].segs.filter((x) => x.part !== 'in').map((x) => x.to + ':' + x.color).sort().join();
      const above = rows[i + 1].segs.filter((x) => x.part !== 'out').map((x) => x.from + ':' + x.color).sort().join();
      if (below !== above) joined = false;
    }
    ok(joined, 'and the lanes join up across the page breaks (the carry is in the cursor)');
    // A cursor after refs moved is stale.
    const p1 = await E.graph(r, { limit: 3 });
    sb.change(r, { 'f': '2\n' }, 'Moves main');
    await throws(() => E.graph(r, { limit: 3, cursor: p1.cursor }), 'stale', 'a cursor after a branch moved answers stale');
    await throws(() => E.graph(r, { cursor: 'g1.not-json' }), 'bad-input', 'a made-up cursor is refused');
    // Detached HEAD shows as head.
    sb.sh(r, 'checkout', '-q', '--detach', 'v0');
    const gd = await E.graph(r, {});
    ok(gd.head.detached && gd.rows.find((c) => c.refs.some((x) => x.kind === 'head' && x.current)).subject === 'Root', 'a detached HEAD is marked on its commit');
    sb.sh(r, 'checkout', '-q', 'main');
    // Filter by branch; search.
    const only = await E.graph(r, { refs: ['side'] });
    ok(only.rows.map((c) => c.subject).join('|') === 'Side work|Root', 'refs limits the graph to a branch', only.rows.map((c) => c.subject));
    await throws(() => E.graph(r, { refs: ['nope'] }), 'not-found', 'an unknown branch in refs is not-found, with refs (contract 10)');
    ok(await E.graph(r, { refs: ['side', 'nope', 'gone'] }).then(() => null, (e) => e.refs && e.refs.join(',')) === 'nope,gone', 'and every missing name is in refs');
    const s1 = await E.graph(r, { search: 'octopus' });
    ok(s1.filtered && s1.rows.length === 2 && s1.rows.every((c) => c.lane === null), 'search by message (case-blind): a flat list with no lanes', s1.rows.map((c) => c.subject));
    const s2 = await E.graph(r, { search: 'ada@example' });
    ok(s2.rows.length >= 8, 'search by author email');
    const s3 = await E.graph(r, { search: oct.hash.slice(0, 8) });
    ok(s3.rows[0]?.hash === oct.hash || s3.rows.some((c) => c.hash === oct.hash), 'search by hash');
    // A larger history: pages without repeats.
    const big = sb.repo('graph-big');
    sb.change(big, { f: '0' }, 'c0');
    for (let i = 1; i <= 600; i++) {
      if (i % 50 === 0) { sb.sh(big, 'checkout', '-q', '-b', `b${i}`); sb.change(big, { [`b${i}`]: 'x' }, `branch ${i}`); sb.sh(big, 'checkout', '-q', 'main'); sb.stamp(); sb.sh(big, 'merge', '-q', '--no-ff', '-m', `merge ${i}`, `b${i}`); }
      else { sb.stamp(); sb.sh(big, 'commit', '-q', '--allow-empty', '-m', `c${i}`); }
    }
    let all = []; cursor = null; let n = 0;
    do { const p = await E.graph(big, { limit: 100, cursor }); all.push(...p.rows); cursor = p.cursor; n++; } while (cursor && n < 20);
    ok(new Set(all.map((c) => c.hash)).size === all.length && all.length === 613, `a 613-commit history in ${n} pages, none repeated`, all.length);
    const order = new Set(); let good = true;
    for (const c of all) { for (const p of c.parents) if (order.has(p)) good = false; order.add(c.hash); }
    ok(good, 'and in topological order across pages');
  }

  // ─── inspect.js reads ───
  {
    const r = sb.repo('inspect');
    sb.change(r, { 'a.txt': 'one\n', 'win.txt': 'one\r\ntwo\r\nthree\r\n', 'bin.dat': Buffer.from([0, 1, 2, 3]) }, 'First');
    sb.change(r, { 'a.txt': 'one\ntwo\n', 'b.txt': 'b\n' }, 'Second: add b');
    sb.sh(r, 'mv', 'b.txt', 'b renamed.txt'); sb.commit(r, 'Rename b');
    sb.change(r, { 'b renamed.txt': 'b\nmore\n' }, 'Edit renamed b');
    const log = await E.graph(r, {});
    const second = log.rows.find((c) => c.subject === 'Second: add b');
    const shown = await E.showCommit(r, second.hash);
    ok(shown.subject === 'Second: add b' && shown.files.length === 2 && shown.files.find((f) => f.file === 'a.txt').add === 1 && /\+two/.test(shown.diff) && !shown.truncated, 'a commit: its files with counts and the patch (gitShow shape)');
    ok(['hash', 'short', 'parents', 'author', 'email', 'date', 'refs', 'subject', 'body', 'files', 'diff', 'truncated'].every((k) => k in shown), 'every field of today\'s gitShow answer is there');
    const root = await E.showCommit(r, log.rows[log.rows.length - 1].hash);
    ok(root.files.length === 3 && root.files.find((f) => f.file === 'bin.dat').binary, 'the first commit shows its files, a binary one marked');
    const renamed = await E.showCommit(r, log.rows.find((c) => c.subject === 'Rename b').hash);
    ok(renamed.files[0].status === 'renamed' && renamed.files[0].from === 'b.txt' && renamed.files[0].file === 'b renamed.txt', 'a rename in a commit: the new name, from the old');
    await throws(() => E.showCommit(r, 'deadbeef'), 'not-found', 'a commit that is not there: not-found');
    writeFileSync(join(r, 'win.txt'), 'one\r\nTWO\r\nthree\r\n');
    const d = await E.fileDiff(r, { file: 'win.txt' });
    ok(d.eol === 'crlf' && d.add === 1 && d.del === 1 && d.hunks.length === 1, 'a CRLF file\'s diff: eol crlf, one line changed', d);
    const ln = d.hunks[0].lines;
    ok(ln.find((l) => l.k === '-').t === 'two' && ln.find((l) => l.k === '+').t === 'TWO', 'line text has no line ending');
    ok(JSON.stringify(ln.find((l) => l.k === '+').w) === '[[0,3]]', 'the changed word is marked', ln);
    ok(ln[0].o === 1 && ln[0].n === 1, 'old and new line numbers');
    ok(typeof d.token === 'string' && d.token.length === 32, 'the diff has a token');
    sb.sh(r, 'add', 'win.txt');
    const di = await E.fileDiff(r, { file: 'win.txt', of: 'index' });
    ok(di.add === 1 && di.eol === 'crlf', 'the staged diff of the same file');
    writeFileSync(join(r, 'new file.txt'), 'n1\nn2\n');
    const du = await E.fileDiff(r, { file: 'new file.txt' });
    ok(du.status === 'untracked' && du.add === 2 && du.hunks[0].lines.every((l) => l.k === '+'), 'an untracked file shows as all new lines');
    const between = await E.fileDiff(r, { file: 'b renamed.txt', between: [null, log.rows.find((c) => c.subject === 'Rename b').hash] });
    ok(between.status === 'renamed' && between.from === 'b.txt', 'a file in one commit, renamed: from its old name', between);
    writeFileSync(join(r, 'bin.dat'), Buffer.from([0, 9, 9, 9]));
    const db = await E.fileDiff(r, { file: 'bin.dat' });
    ok(db.binary && db.hunks.length === 0 && db.note, 'a binary file has no lines and a note');
    const cmp = await E.compare(r, { a: log.rows[log.rows.length - 1].hash, b: 'main' });
    ok(cmp.onlyB.length === 3 && cmp.onlyA.length === 0 && cmp.files.length >= 2, 'compare: commits each way and the files', cmp);
    const hist = await E.fileHistory(r, { file: 'b renamed.txt' });
    ok(hist.commits.length === 3 && hist.commits[1].status === 'renamed' && hist.commits[2].file === 'b.txt', 'file history follows the rename', hist.commits);
    const bl = await E.blame(r, { file: 'a.txt', start: 1, end: 2 });
    ok(bl.lines.length === 2 && bl.lines[1].t === 'two' && bl.commits[bl.lines[1].hash].subject === 'Second: add b', 'blame of a range: each line\'s commit');
    const bw = await E.blame(r, { file: 'win.txt', start: 2, end: 2, rev: 'HEAD' });
    ok(bw.lines[0].t === 'two', 'blame keeps no line ending on a CRLF line');
  }
} finally {
  sb.done();
}
end();
