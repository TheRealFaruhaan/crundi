// Git, end to end against a fresh test server: today's acts of the tab on a small
// repository (the list, staging, discard, the diff in a window, commit, pull and push
// without a remote, idle), then the try's repositories (scripts/git-fixture.mjs buildTry,
// as scripts/seed-git-try.mjs makes them): a line staged, commit and amend, the graph's
// search, a branch, a stash, a merge with its conflicts solved by Choose and by Edit, an
// abort, two commits copied, a branch that is open in a worktree, and an idle tab that
// moves no counter over two polls.
//
//   native-v2/tools/stub-server.sh 4780
//   CRUNDI_TEST_SERVER=http://localhost:4780 CRUNDI_TEST_PORT=4781 NATIVE_BIN=… xvfb-run -a -s "-screen 0 1440x900x24" node test/workspace/git.mjs [small|try]
//
// (With a word it runs that half alone; each half wants a fresh server.)

import * as t from '../lib.mjs';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildTry } from '../../../scripts/git-fixture.mjs';

const only = process.argv[2] || '';
const T = await t.begin('git');
const act = (op, ...args) => T.ui(`workspace:git-${op}`, ...args.map(String));
const G = (s) => s.workspace.git;
/** Wait until `test` holds of the state (every step here takes a second or two); a failure says how Git is. */
async function until(what, test, ms = 9000) {
  const end = Date.now() + ms;
  let s = null;
  while (Date.now() < end) {
    s = await T.state();
    try { if (test(s)) { t.check(what, true); return s; } } catch { /* not yet */ }
    await t.sleep(150);
  }
  const g = G(s) || {};
  t.check(what, false, { toast: s.toast, branch: g.branch, state: g.state, mode: g.mode, bands: g.bands, ask: await ask(), diff: g.diff?.file, conflict: g.conflict && { ...g.conflict, text: undefined }, wins: g.wins, staged: g.staged, changes: g.changes });
  return null;
}
// (No optional locks: a status that refreshes the index would stand in the way of the server's own git.)
const git = (dir, ...a) => execFileSync('git', ['--no-optional-locks', ...a], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();
/** The question that is open, as the driver sees it. */
const ask = async () => (await act('show', 'props')).ask;
async function asked(what, test = () => true) {
  const end = Date.now() + 10000;
  let q = null;
  while (Date.now() < end) { q = await ask(); if (q && test(q)) { t.check(what, true); return q; } await t.sleep(150); }
  t.check(what, false, q);
  return null;
}
/** The open question's yes. */
const yes = () => act('answer', 'yes');
/** A press on what has these words, as a person's. */
async function press(words, ms = 6000) {
  // (What the step before changed is drawn first: a button that was off a moment ago is on.)
  await t.sleep(300);
  const end = Date.now() + ms;
  let f = null;
  while (Date.now() < end) {
    f = await T.ui('find', words);
    if (f?.ok) { await T.mouse('click', f.x + f.w / 2, f.y + f.h / 2); return true; }
    await t.sleep(150);
  }
  t.check(`"${words}" is on screen`, false, f);
  return false;
}
const total = (r = {}) => Object.entries(r).filter(([k]) => k.startsWith('git')).reduce((n, [, v]) => n + v, 0);
/** The tab stands still for `ms`: no part of Git draws, and the window draws no frame. */
async function still(what, ms) {
  await T.settle();
  const r0 = (await T.state()).renders, m = T.frames.mark();
  await t.sleep(ms);
  const r1 = (await T.state()).renders;
  t.check(`${what}: no counter of Git moves`, total(r1) === total(r0), { r0, r1 });
  t.check(`${what}: no frame is drawn`, T.frames.since(m).frames === 0, T.frames.since(m));
}

// ─── A small repository: the checks that were test/workspace.mjs's ───
if (only !== 'try') {
  const P = T.projDir;
  const put = (f, x) => { mkdirSync(join(P, f, '..'), { recursive: true }); writeFileSync(join(P, f), x); };
  put('src/app.js', 'function hello(name) {\n  // greet\n  const n = 42;\n  return "Hello, " + name;\n}\nmodule.exports = { hello };\n');
  put('README.md', '# Demo\n\nA demo project.\n');
  put('.gitignore', '.claude/\n');
  git(P, 'init', '-q', '-b', 'main');
  git(P, 'config', 'user.name', 'Ada Lovelace'); git(P, 'config', 'user.email', 'ada@example.com');
  git(P, 'add', '-A'); git(P, 'commit', '-q', '-m', 'First');
  put('src/app.js', 'function hello(name) {\n  // greet them\n  const n = 43;\n  return "Hi, " + name;\n}\nmodule.exports = { hello };\n\nfunction bye() { return 1; }\n');
  put('README.md', '# Demo\n\nA changed demo project.\n');
  put('docs/notes.txt', 'new notes\n');
  git(P, 'add', 'README.md');

  await T.ui('tab', 'git');
  await act('refresh');
  const has = (l, f) => l.some((x) => x.file === f);
  let s = await until('Git lists the staged and the changed files', (s) => G(s).state === 'ok' && G(s).branch === 'main' && has(G(s).staged, 'README.md') && has(G(s).changes, 'src/app.js') && has(G(s).changes, 'docs/notes.txt'));
  t.check('the list is Staged and its file, Changes and their two', G(s)?.rows === 5, G(s)?.list);
  await act('stage', 'docs/notes.txt');
  await until('Stage moves a file to Staged', (s) => has(G(s).staged, 'docs/notes.txt'));
  await act('unstage', 'docs/notes.txt');
  await until('Unstage moves it back', (s) => has(G(s).changes, 'docs/notes.txt') && !has(G(s).staged, 'docs/notes.txt'));
  await act('stage-all');
  await until('Stage all stages every change', (s) => G(s).changes.length === 0 && G(s).staged.length === 3);
  await act('unstage-all');
  await until('Unstage all unstages them', (s) => G(s).staged.length === 0 && G(s).changes.length === 3);
  {
    await T.settle();
    const r0 = (await T.state()).renders;
    await act('refresh');
    await t.sleep(1500);
    const r1 = (await T.state()).renders;
    t.check('a refresh with nothing new does not redraw Git', total(r1) === total(r0), { r0, r1 });
  }

  // The diff in a window: its changes one by one, and one of them staged.
  await act('window', 'src/app.js', '0');
  s = await until('the diff opens in a window', (s) => G(s).wins.some((w) => w.diff.file === 'src/app.js' && w.diff.view?.place));
  await act('diff-step', 'next');
  // (The tab behind it shows no diff meanwhile: the one "Stage" on screen is the window's.)
  await act('mode', 'graph');
  // Both changes stand in one part of the file; the whole file has a head for each.
  await act('whole', 1);
  await until('the whole file has a head for each change', (s) => G(s).wins[0].diff.view.whole && G(s).wins[0].diff.view.place);
  await press('Stage');
  await until('Stage on a change stages that change alone', () => /^MM src\/app.js/m.test(git(P, 'status', '--porcelain')));
  await act('whole', 0);
  await act('mode', 'changes');
  await act('window', 'docs/notes.txt', '0');
  await until('a second one beside it', (s) => G(s).wins.length === 2);
  t.check('a diff in a window is no dialog', !(await T.state()).dialog);
  const ids = (await T.state()).workspace.wins.map((w) => w.id);
  await T.ui('workspace:win-close', String(ids[0]));
  await until('Close closes one of them', (s) => G(s).wins.length === 1);
  await T.ui('workspace:win-close', String(ids[1]));
  await until('the windows close', (s) => G(s).wins.length === 0);
  await act('unstage-all');
  await until('nothing is staged', (s) => G(s).staged.length === 0);

  await act('discard', 'README.md');
  await asked('Discard asks first', (q) => /README\.md/.test(JSON.stringify(q)));
  t.check('nothing is thrown away before the answer', /changed/.test(readFileSync(join(P, 'README.md'), 'utf8')));
  await yes();
  await until('README.md is back to its last commit', () => readFileSync(join(P, 'README.md'), 'utf8') === '# Demo\n\nA demo project.\n');

  await act('stage', 'src/app.js');
  await until('the file is staged', (s) => has(G(s).staged, 'src/app.js'));
  await act('message', '   ');
  await act('commit');
  await t.sleep(600);
  t.check('an empty message commits nothing', git(P, 'log', '--oneline').split('\n').length === 1);
  await act('commit', 'Greet them');
  await until('Commit commits', () => /Greet them/.test(git(P, 'log', '--oneline', '-1')));
  await until('the box is empty again', (s) => G(s).list.text === '' && G(s).staged.length === 0);
  await act('pull');
  await until('Pull without a remote says why it cannot', (s) => G(s).bands.fails.length > 0 || /remote|upstream|follow/i.test(s.toast || ''), 8000);
  await act('push');
  await t.sleep(800);
  t.check('Push without a remote says why it cannot', await (async () => { const x = await T.state(); return G(x).bands.fails.length > 0 || /remote/i.test(x.toast || '') || !!(await ask()); })(), (await T.state()).toast);
  await T.key('Escape');
  await T.ui('toasts-clear');
  await still('the tab open for 3 s', 3000);
}

// ─── The try's repositories ───
if (only !== 'small') {
  const at = join(T.projDir, '..', 'try');
  mkdirSync(at, { recursive: true });
  const R = buildTry(at, { tryRoot: join(T.projDir, '..') });
  const P = R.gitproj;
  const added = await T.api.http('POST', '/api/projects', { alias: 'try-git', name: 'Git try', path: P });
  t.check('the try is a project', added.status < 300, added.body);
  await until('it is in the list', (s) => JSON.stringify(s.projects || s).includes('try-git'));
  await T.ui('select-project', 'try-git');
  await T.ui('tab', 'git');
  await until('Git shows its repositories', (s) => G(s).project === 'try-git' && G(s).state === 'ok' && G(s).repos.length === 3 && G(s).changes.length === 6);

  // (Two polls of 8 s, and nothing in the repository changes.)
  await act('open', 'src/server.js', '0');
  await until('a file\'s diff', (s) => G(s).diff?.file === 'src/server.js' && G(s).diff.view?.ready);
  await still('an unchanged repository over two polls', 17000);

  // One changed line of a change of two.
  await act('layout', 'unified');
  await act('lines', 0, 1);
  await until('two lines are chosen', (s) => G(s).diff.view.chosen === 2);
  await press('Stage 2 lines');
  await until('…and only they are staged', () => { const d = git(P, 'diff', '--cached', '--', 'src/server.js'); return /\+.*step\(3, "fast"\)/.test(d) && !/checked/.test(d); });
  t.check('the rest stays as it was', /checked/.test(git(P, 'diff', '--', 'src/server.js')));

  // A commit, and the same one again with another message.
  await act('commit', 'Step three is fast');
  await until('the commit is made', () => git(P, 'log', '-1', '--format=%s') === 'Step three is fast');
  const first = git(P, 'rev-parse', 'HEAD');
  await until('the box is empty', (s) => G(s).list.text === '' && !G(s).pushing);
  await act('amend', 1);
  await until('Amend brings its message back', (s) => /Step three is fast/.test(G(s).list.text));
  await act('commit', 'Step three is quick');
  await until('Amend makes it again', () => git(P, 'log', '-1', '--format=%s') === 'Step three is quick' && git(P, 'rev-parse', 'HEAD') !== first && git(P, 'rev-parse', 'HEAD~1') === git(P, 'rev-parse', `${first}~1`));

  // From Files: its menu's File history and Blame, and Open in Git over an open file that is changed.
  const helper = join(P, 'tools/helper/helper.sh');
  await T.ui('tab', 'files');
  await T.ui('workspace:files-open', helper);
  const inFiles = (s) => (s.workspace.files.tabs || []).find((x) => x.title === helper && x.state === 'text');
  // (Open in Git is in its menu once Git says that it is changed.)
  await until('Files has it open', (s) => !!inFiles(s)?.git);
  await T.ui('workspace:win-tool', String(inFiles(await T.state())?.id), 'git');
  await until('Open in Git shows its changes, in its own repository', (s) => s.tab === 'git' && G(s).repo === 'tools/helper' && G(s).diff?.file === 'helper.sh' && G(s).diff.view?.ready);
  await act('mode', 'graph');
  await until('that repository\'s graph', (s) => G(s).graph?.graph?.rows > 0);
  await T.ui('tab', 'files');
  await T.ui('workspace:files-do', 'history', join(P, 'src/server.js'));
  await until('File history shows a file\'s commits, in another repository', (s) => s.tab === 'git' && G(s).repo === '' && G(s).tool?.kind === 'history' && G(s).tool.data?.commits.length > 1 && G(s).tool.diff?.file === 'src/server.js');
  await T.ui('tab', 'files');
  await T.ui('workspace:files-do', 'blame', helper);
  await until('Blame shows who wrote its lines', (s) => s.tab === 'git' && G(s).repo === 'tools/helper' && G(s).tool?.kind === 'blame' && G(s).tool.data?.lines > 0);
  await act('back');
  await until('Back leaves it', (s) => !G(s).tool);
  await act('repo', '');
  await act('mode', 'changes');

  // The graph and its search.
  await act('show', 'graph');
  await until('the graph', (s) => G(s).graph?.graph?.rows > 20);
  await act('show', 'search', 'Hotfix');
  await until('its search finds three', (s) => G(s).graph.graph.search === 'Hotfix' && G(s).graph.graph.first.length === 3 && G(s).graph.graph.first.every((r) => /Hotfix/.test(r.subject)));
  await act('show', 'search', '');
  await until('all are back', (s) => G(s).graph.graph.rows > 20);

  // A branch from an earlier commit is stopped by the work in the folder, which is said; one from here takes it along.
  await act('show', 'ask', 'new-branch', '1');
  await asked('New branch asks for its name');
  await t.sleep(400);
  await T.key('try/late');
  await yes();
  await until('work in the way is said, with a way out', (s) => G(s).bands.fails.some((f) => f.code === 'dirty' && f.ways.includes('Stash them, then try again')));
  t.check('…and nothing moved', git(P, 'branch', '--show-current') === 'dev' && git(P, 'branch', '--list', 'try/late') === '');
  await act('show', 'ask', 'new-branch', '0');
  await asked('New branch asks again');
  await t.sleep(400);
  await T.key('try/one');
  await yes();
  await until('the branch is there', () => git(P, 'branch', '--list', 'try/one') !== '');
  if (git(P, 'branch', '--show-current') !== 'dev') {
    await until('…and is the one in use', (s) => G(s).branch === 'try/one');
    await act('show', 'ask', 'checkout', 'dev');
  }
  await until('dev again', (s) => G(s).branch === 'dev' && git(P, 'branch', '--show-current') === 'dev');

  // A branch that is open in a worktree is not switched to here.
  await act('show', 'ask', 'checkout', 'fix/login');
  await t.sleep(1500);
  t.check('a branch open in a worktree stays there', git(P, 'branch', '--show-current') === 'dev' && git(R.fix, 'branch', '--show-current') === 'fix/login');
  await T.key('Escape');
  await T.ui('toasts-clear');

  // The work is put aside.
  await act('mode', 'changes');
  const stashes = git(P, 'stash', 'list').split('\n').length;
  await act('show', 'stashes');
  await t.sleep(600);
  await press('Stash');
  await until('the changes are put aside', () => git(P, 'stash', 'list').split('\n').length === stashes + 1 && git(P, 'status', '--porcelain', '--ignore-submodules') === '');

  // A merge that conflicts, given up.
  const merge = async () => {
    await act('show', 'ask', 'merge', 'feature/clash');
    await asked('Merge shows what it brings', (q) => q.ok === 'Merge' && !q.waits);
    await yes();
    await until('the merge stops on two conflicts', (s) => G(s).bands.doing?.kind === 'merge' && G(s).list.rows.filter((r) => r.k === 'Conflicts' && !r.done).length === 2);
  };
  const before = git(P, 'rev-parse', 'HEAD');
  await merge();
  await press('Abort…');
  await asked('Abort asks');
  await yes();
  await until('Abort puts everything back', (s) => !G(s).bands.doing && git(P, 'status', '--porcelain', '--ignore-submodules') === '' && git(P, 'rev-parse', 'HEAD') === before);

  // Again, solved: one file by Choose, one by Edit.
  await merge();
  await act('mode', 'changes');
  await act('open', 'src/config.js', '0');
  await until('the conflict is shown', (s) => G(s).conflict?.file === 'src/config.js' && G(s).conflict.count >= 1);
  await act('conflict', 'pick', 0, 'b');
  let s = await until('a side is chosen', (s) => G(s).conflict.picks.length === 1);
  for (let i = 1; i < (G(s)?.conflict.count || 1); i++) await act('conflict', 'pick', i, 'b');
  await until('it can be marked', (s) => G(s).conflict.ready);
  await press('Mark resolved');
  await until('it is resolved with the other side\'s port', () => !/<<<<|>>>>/.test(readFileSync(join(P, 'src/config.js'), 'utf8')) && /8080/.test(readFileSync(join(P, 'src/config.js'), 'utf8')) && !/^(UU|AA) src\/config.js/m.test(git(P, 'status', '--porcelain')));
  await act('open', 'README.md', '0');
  await until('the next conflict', (s) => G(s).conflict?.file === 'README.md' && G(s).conflict.count === 1);
  await act('conflict', 'text', '# Git try\n\nBoth say this.\n');
  await press('Mark resolved');
  await until('it is resolved as it was written', () => readFileSync(join(P, 'README.md'), 'utf8') === '# Git try\n\nBoth say this.\n' && !/^(UU|AA) /m.test(git(P, 'status', '--porcelain')));
  // (The word is on the band while Continue is still off: a press then is lost.)
  await until('…and the band\'s Continue is on: no file left in conflict', (s) => G(s).bands.doing?.go === true);
  await press('Continue');
  await until('Continue commits the merge', (s) => !G(s).bands.doing && git(P, 'rev-list', '--parents', '-1', 'HEAD').split(' ').length === 3);

  // Two commits of another branch, copied here in their order.
  await act('show', 'graph');
  await until('the graph has them', (s) => G(s).graph?.graph?.first.length > 5);
  const [one, two] = ['feature/ready~5', 'feature/ready~4'].map((r) => git(P, 'rev-parse', r));
  await act('show', 'pick', one);
  await act('show', 'pick', two);
  await until('two are chosen', (s) => G(s).graph.graph.picks === 2);
  await press('Cherry-pick 2 commits');
  await until('both are on dev, the older first', () => git(P, 'log', '-2', '--format=%s') === 'Ready: step 2\nReady: step 1');

  // The work comes back.
  await act('show', 'stashes');
  await t.sleep(800);
  await press('Pop');
  await until('the work is back', () => / src\/server\.js/.test(git(P, 'status', '--porcelain')) && git(P, 'stash', 'list').split('\n').length === stashes);
  t.check('nothing of it is lost', existsSync(join(P, 'notes/todo.md')) && /checked/.test(readFileSync(join(P, 'src/server.js'), 'utf8')));
}

await T.end();
