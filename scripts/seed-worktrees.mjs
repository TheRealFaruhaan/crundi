#!/usr/bin/env node
/**
 * The worktrees' try-out ground (docs/build/next-4.md G): repositories of its own, with a worktree
 * of every kind and the records a dev Crundi needs to tell who made each.
 *
 *   node scripts/seed-worktrees.mjs <folder> [--data <dir>] [--alias <prefix>] [--size big] [--json]
 *   node scripts/seed-worktrees.mjs <folder> --undo [--data <dir>]
 *
 * <folder>        everything is made inside it, and nothing outside it is ever written (checked
 *                 before every write and every delete; links followed). It must not be inside a git
 *                 repository, nor be or hold the live server's data.
 * --data <dir>    the dev Crundi's DATA_DIR, inside <folder> (default <folder>/data). owner-try.sh gives
 *                 its <try>/devdata with <folder> = <try>.
 * --alias <p>     the projects' prefix (default "trees"): <p>, <p>-wt, <p>-orphan, <p>-plain, <p>-sub, <p>-quiet,
 *                 and with --size big also <p>-many (100 worktrees) and <p>-01.. so there are 30.
 * --undo          takes away what an earlier run made, by its manifest (<folder>/.seed-worktrees.json):
 *                 the folders it made, and its records in a data folder it did not make. Run it with
 *                 the dev Crundi stopped (a running one writes its records back from memory).
 * --json          prints the manifest: every worktree with the kind, state and owner a server should
 *                 report for it (the oracle of scripts/test-seed-worktrees.mjs and of the review).
 *
 * The dev Crundi started against it needs the roots this seed used (it prints them, and writes
 * <folder>/seed-worktrees.env):
 *   FACTORY_WORKTREES_DIR=<folder>/trees/factory  COLLAB_WORKTREES_DIR=<folder>/trees/collab
 *   PROJECT_WORKTREES_DIR=<folder>/trees/crundi   DATA_DIR=<data>   (workers: <data>/workers/worktrees)
 *
 * Kinds, made the way Crundi makes them:
 *   crundi        <folder>/trees/crundi/<project>/<name>, folder names by next-4.md C's rule
 *   factory       factory-git.js createRunWorktree / createBranchWorktree, with the run's journal in
 *                 <data>/factory-runs/<run>/events.jsonl: one running (crashed after a restart, still
 *                 unfinished; autoRecover off so it never starts a chat), one finished (kept)
 *   collaborator  collaborators.js create(): one live access, one expired (its worktree not cleaned
 *                 yet); and one in the old root <data>/worktrees that no record names
 *   worker        <data>/workers/worktrees/<project>/<chat> on pc/<pc>/<chat8> (workers-chats.js
 *                 worktreeOf, pullBranch), a chat record in <data>/workers/chats.json and the PC in
 *                 <data>/workers.json for one; the other's record is gone
 *   hand          anywhere else: a branch, detached with loose commits, locked, ignored files, a merge
 *                 in progress, folder gone (prunable), two records that differ only in case, one
 *                 that is a project of its own, one with a very long branch
 *   main gone     <p>-orphan is a worktree whose main repository was deleted
 *   never pruned  <p>-quiet: no factory run used it, so its gone ones (one locked) outlive a restart; <p>'s
 *                 own "gone" is pruned by a server 30 s after it starts (webapp.js factoryHousekeeping)
 * Branch names with slashes, quotes, punctuation next to where a space would be, Cyrillic, Chinese,
 * Arabic and an emoji.
 */
import { existsSync, mkdirSync, writeFileSync, readFileSync, rmSync, realpathSync, readdirSync, symlinkSync } from 'node:fs';
import { join, resolve, dirname, relative, isAbsolute, sep, basename } from 'node:path';
import { homedir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { insideTry } from './try-guard.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..');
const MANIFEST = '.seed-worktrees.json';
const T0 = Date.UTC(2026, 11, 1, 9, 0, 0) / 1000;
const DAY = 86400000;

export const ROOTS = (folder) => ({
  factory: join(folder, 'trees', 'factory'),
  collab: join(folder, 'trees', 'collab'),
  crundi: join(folder, 'trees', 'crundi'),
  hand: join(folder, 'trees', 'hand'),
  repos: join(folder, 'repos'),
});

/** The worker PC and the chats of the seed (fixed, so the review can name them). */
export const WORKER = { id: 'w_seedtrees01', name: 'Trees PC' };
export const CHAT_KEPT = '5eed0001-7ee5-4c0d-9a11-000000000001';
export const CHAT_GONE = '5eed0002-7ee5-4c0d-9a11-000000000002';
export const RUN_RUNNING = 'run_seedtrees_live';
export const RUN_DONE = 'run_seedtrees_done';
/** A branch name with quotes; on Windows without the double quote, which a ref's file name cannot hold (F19). */
export const QUOTE_BRANCH = process.platform === 'win32' ? 'fix/o\'neil-quote' : 'fix/o\'neil-"quote"';

const within = (parent, child) => { const r = relative(parent, child); return r === '' || (!r.startsWith('..') && !isAbsolute(r)); };

function insideRepo(p) {
  let at = resolve(p);
  while (!existsSync(at)) at = dirname(at);
  try { execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: at, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, GIT_CEILING_DIRECTORIES: '' } }); return true; } catch { return false; }
}

/** Why <folder> or <data> may not be used, or ''. */
export function refusal(folder, data) {
  const f = resolve(folder), d = resolve(data);
  const h = resolve(process.env.SEED_REAL_HOME || homedir());
  if (f === sep || f === h || within(f, h)) return `${f} is the home folder or holds it`;
  for (const live of [join(h, '.config', 'crundi'), join(h, '.local', 'share', 'crundi')]) {
    if (within(live, f) || within(f, live) || within(live, d)) return `${f} is or holds the live server's data (${live})`;
  }
  if (within(REPO_ROOT, f) || within(f, REPO_ROOT)) return `${f} is this repository's folder`;
  if (insideRepo(f)) return `${f} is inside a git repository: the seed makes repositories of its own`;
  if (!insideTry(f, d)) return `The data folder ${d} is outside ${f}`;
  return '';
}

export async function seedWorktrees({ folder, data, alias = 'trees', size = 'small', log = () => {} }) {
  if (!folder) return { ok: false, error: 'Give the folder to seed into' };
  const F = resolve(String(folder));
  const D = resolve(String(data || join(F, 'data')));
  if (!/^[a-z][a-z0-9-]{0,40}$/.test(alias)) return { ok: false, error: 'The alias: lowercase letters, digits and -' };
  const why = refusal(F, D);
  if (why) return { ok: false, error: why };
  mkdirSync(F, { recursive: true });
  const root = realpathSync.native(F);
  if (existsSync(join(root, MANIFEST))) return { ok: false, error: `${root} is seeded already: --undo first` };
  const dataMade = !existsSync(D);
  // What of the data folder's own the seed will make: taken away whole by --undo; the rest is edited back.
  const DATA_PARTS = ['.env', 'projects.json', 'collaborators.json', 'workers.json', 'factory-runs', 'workers', 'worktrees'];
  const newInData = dataMade ? [] : DATA_PARTS.filter((n) => !existsSync(join(D, n))).map((n) => join(D, n));
  const R = ROOTS(root);
  const guard = (p) => { if (!insideTry(root, p)) throw new Error(`seed-worktrees: refusing ${p}: outside ${root}`); return p; };
  for (const k of ['factory', 'collab', 'crundi', 'hand', 'repos']) if (existsSync(R[k])) return { ok: false, error: `${R[k]} is there already` };

  // This process only: the roots, a fixed identity, no machine git config, a home of its own.
  const home = guard(join(root, '.home'));
  mkdirSync(home, { recursive: true });
  const empty = join(home, 'empty.gitconfig'); writeFileSync(empty, '');
  Object.assign(process.env, {
    SEED_REAL_HOME: process.env.SEED_REAL_HOME || homedir(),
    HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, '.config'),
    GIT_CONFIG_GLOBAL: empty, GIT_CONFIG_SYSTEM: empty, GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Ada Lovelace', GIT_AUTHOR_EMAIL: 'ada@example.com',
    GIT_COMMITTER_NAME: 'Ada Lovelace', GIT_COMMITTER_EMAIL: 'ada@example.com',
    GIT_TERMINAL_PROMPT: '0',
    DATA_DIR: D, DOTENV_PATH: process.env.DOTENV_PATH || join(D, '.env'), CRUNDI_DEV: process.env.CRUNDI_DEV || '1',
    FACTORY_WORKTREES_DIR: R.factory, COLLAB_WORKTREES_DIR: R.collab, PROJECT_WORKTREES_DIR: R.crundi,
  });
  delete process.env.PROJECTS_DIR;
  mkdirSync(D, { recursive: true });
  if (!existsSync(process.env.DOTENV_PATH)) writeFileSync(guard(process.env.DOTENV_PATH), '');
  const { config } = await import('../src/config.js');
  if (resolve(config.dataDir) !== D) return { ok: false, error: `This process already uses the data folder ${config.dataDir}: run the seed in a process of its own` };

  const man = {
    v: 1, folder: root, data: D, dataMade, alias, size, at: new Date().toISOString(),
    env: { DATA_DIR: D, FACTORY_WORKTREES_DIR: R.factory, COLLAB_WORKTREES_DIR: R.collab, PROJECT_WORKTREES_DIR: R.crundi },
    made: [R.factory, R.collab, R.crundi, R.hand, R.repos, home], newInData, projects: [], collaborators: [], chats: [], workers: [], runs: [],
    worktrees: [],
  };
  // Written first and after every part, so a seed that fails half way can still be undone.
  const saveMan = () => writeFileSync(join(root, MANIFEST), JSON.stringify(man, null, 1));
  saveMan();

  let tick = 0;
  const g = (cwd, ...args) => {
    tick++;
    const at = `${T0 + tick * 60} +0000`;
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at } }).trim();
  };
  // F103: on Windows a branch past 260 characters of path ('cannot lock ref … Filename too long') needs
  // core.longpaths. Set on the seed's own repositories only (their .git/config, which their worktrees share),
  // never the machine's; outside g() so the dates, and so the hashes, are the same on every system.
  const longPaths = (dir) => { if (process.platform === 'win32') execFileSync('git', ['config', 'core.longpaths', 'true'], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] }); };
  const write = (dir, file, text) => { const p = guard(join(dir, file)); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text); };
  const commit = (dir, file, text, msg) => { write(dir, file, text); g(dir, 'add', '-A'); g(dir, 'commit', '-q', '-m', msg); return g(dir, 'rev-parse', 'HEAD'); };
  const repo = (name, branch = 'dev') => {
    const dir = guard(join(R.repos, name));
    mkdirSync(dir, { recursive: true });
    g(dir, 'init', '-q', '-b', branch);
    longPaths(dir);
    write(dir, '.gitignore', '.env\nnode_modules/\ndist/\n');
    commit(dir, 'README.md', `# ${name}\n`, 'First');
    return dir;
  };
  const { registerProject, getProject } = await import('../src/project-store.js');
  const project = (a, dir, title) => {
    if (getProject(a)) throw new Error(`seed-worktrees: the project ${a} exists already in ${D}`);
    const r = registerProject(a, dir, title);
    if (r && r.ok === false) throw new Error(r.error);
    man.projects.push(a);
  };
  /** One expected row: what a server should say about it. */
  const expect = (project, path, row) => { man.worktrees.push({ project, path, ...row }); };
  /** `git worktree add` from repo, then the row. */
  const add = (repoDir, path, { branch = null, newBranch = null, from = 'HEAD', detach = false } = {}) => {
    guard(path); mkdirSync(dirname(path), { recursive: true });
    const args = ['worktree', 'add', '-q'];
    if (detach) args.push('--detach');
    if (newBranch) args.push('-b', newBranch);
    args.push(path);
    if (branch && !newBranch) args.push(branch); else args.push(from);
    g(repoDir, ...args);
    return path;
  };
  /** The name of git's record of a linked worktree (the last part of the gitdir in its .git file). */
  const recordOf = (wt) => basename(readFileSync(join(wt, '.git'), 'utf8').replace(/^gitdir:\s*/, '').trim());
  const P = alias;
  const crundiDir = (proj, name) => join(R.crundi, proj, name);

  try {
    // ── <p>: the main project, on dev, with an origin ──
    const app = repo('app');
    commit(app, 'src/app.js', 'export const a = 1;\n', 'App');
    commit(app, 'src/config.js', 'export const port = 4000;\n', 'Config');
    const origin = guard(join(R.repos, 'app-origin.git'));
    g(R.repos, 'init', '-q', '--bare', '-b', 'dev', origin);
    longPaths(origin);
    g(app, 'remote', 'add', 'origin', origin);
    g(app, 'push', '-q', '-u', 'origin', 'dev');
    project(P, app, 'Worktrees try');

    // Crundi's own, from the menu or MCP.
    const login = add(app, crundiDir(P, 'login-page'), { newBranch: 'login-page' });
    g(login, 'push', '-q', '-u', 'origin', 'login-page');
    commit(login, 'src/login.js', 'export const login = () => true;\n', 'Login form');
    commit(login, 'src/login.css', '.login { margin: 0 }\n', 'Login styles');
    write(login, 'src/app.js', 'export const a = 2;\n');
    write(login, 'src/new.js', 'staged\n'); g(login, 'add', 'src/new.js');
    write(login, 'notes.txt', 'untracked\n');
    expect(P, login, { kind: 'crundi', branch: 'login-page', name: 'login-page', changes: 3, ahead: 2, behind: 0, against: 'origin/login-page' });

    const behind = add(app, crundiDir(P, 'fix-behind'), { newBranch: 'fix/behind' });
    commit(behind, 'fix.txt', 'one\n', 'Fix one');
    g(behind, 'push', '-q', '-u', 'origin', 'fix/behind');
    g(behind, 'reset', '-q', '--hard', 'HEAD~1');
    expect(P, behind, { kind: 'crundi', branch: 'fix/behind', changes: 0, ahead: 0, behind: 1, against: 'origin/fix/behind' });

    // Two branches whose folder names would meet: a/b and a-b get a-b and a-b-2.
    expect(P, add(app, crundiDir(P, 'a-b'), { newBranch: 'a/b' }), { kind: 'crundi', branch: 'a/b', against: 'dev', ahead: 0, behind: 0 });
    expect(P, add(app, crundiDir(P, 'a-b-2'), { newBranch: 'a-b' }), { kind: 'crundi', branch: 'a-b' });
    // Quotes, punctuation where spaces would be, other scripts, an emoji (folders by C's rule).
    // Windows keeps a branch as a file under refs/heads, and a file name there cannot hold a double quote (F19).
    expect(P, add(app, crundiDir(P, 'fix-o-neil-quote'), { newBranch: QUOTE_BRANCH }), { kind: 'crundi', branch: QUOTE_BRANCH });
    expect(P, add(app, crundiDir(P, 'feat-plus-comma-eq-bang-hash-at-x'), { newBranch: 'feat/plus+comma,eq=bang!hash#at@x' }), { kind: 'crundi', branch: 'feat/plus+comma,eq=bang!hash#at@x' });
    expect(P, add(app, crundiDir(P, 'worktree'), { newBranch: 'ветка/проверка' }), { kind: 'crundi', branch: 'ветка/проверка' });
    expect(P, add(app, crundiDir(P, 'worktree-2'), { newBranch: '功能/测试' }), { kind: 'crundi', branch: '功能/测试' });
    expect(P, add(app, crundiDir(P, 'worktree-3'), { newBranch: 'فرع/تجربة' }), { kind: 'crundi', branch: 'فرع/تجربة' });
    expect(P, add(app, crundiDir(P, 'emoji'), { newBranch: 'emoji-🚀' }), { kind: 'crundi', branch: 'emoji-🚀' });

    // A merge in progress, with a conflict.
    const clash = add(app, crundiDir(P, 'clash'), { newBranch: 'clash' });
    commit(clash, 'src/config.js', 'export const port = 5000;\n', 'Port 5000');
    commit(app, 'src/config.js', 'export const port = 6000;\n', 'Port 6000');
    try { g(clash, 'merge', '-q', 'dev'); } catch { /* the conflict is the point */ }
    expect(P, clash, { kind: 'crundi', branch: 'clash', doing: 'merge' });

    // By hand.
    expect(P, add(app, join(R.hand, 'spike'), { newBranch: 'spike' }), { kind: 'hand', branch: 'spike' });
    const loose = add(app, join(R.hand, 'detached'), { detach: true, from: 'HEAD~1' });
    commit(loose, 'try1.txt', '1\n', 'Loose one');
    commit(loose, 'try2.txt', '2\n', 'Loose two');
    expect(P, loose, { kind: 'hand', branch: null, detached: true, loose: 2 });
    const locked = add(app, join(R.hand, 'locked'), { newBranch: 'locked-one' });
    g(app, 'worktree', 'lock', '--reason', 'On the USB disk', locked);
    expect(P, locked, { kind: 'hand', branch: 'locked-one', locked: true, lockReason: 'On the USB disk' });
    const env = add(app, join(R.hand, 'with-env'), { newBranch: 'env-work' });
    write(env, '.env', 'SECRET=not-a-real-one\n');
    write(env, 'node_modules/left-pad/index.js', 'module.exports = 1;\n');
    write(env, 'dist/out.js', 'built\n');
    write(env, 'README.md', '# app, edited\n');
    expect(P, env, { kind: 'hand', branch: 'env-work', changes: 1, ignored: ['.env'] });
    const gone = add(app, join(R.hand, 'gone'), { newBranch: 'gone-folder' });
    rmSync(guard(gone), { recursive: true, force: true });
    expect(P, gone, { kind: 'hand', branch: 'gone-folder', state: 'gone' });
    // Two of git's records that differ only in letter case.
    // On a folder system blind to case (Windows, macOS) git names the second record review1 or so: the name it chose.
    { const up = add(app, join(R.hand, 'upper', 'Review'), { newBranch: 'case-upper' }); expect(P, up, { kind: 'hand', branch: 'case-upper', record: recordOf(up) }); }
    { const lo = add(app, join(R.hand, 'lower', 'review'), { newBranch: 'case-lower' }); expect(P, lo, { kind: 'hand', branch: 'case-lower', record: recordOf(lo) }); }
    const long = 'very-long-branch-name-'.repeat(9) + 'end';
    expect(P, add(app, join(R.hand, 'long'), { newBranch: long }), { kind: 'hand', branch: long });
    // A link inside a worktree that leads out of it (for the collaborator's cases).
    const linked = add(app, join(R.hand, 'with-link'), { newBranch: 'with-link' });
    symlinkSync(R.crundi, guard(join(linked, 'to-crundi-root')), 'dir');
    expect(P, linked, { kind: 'hand', branch: 'with-link', changes: 1 });
    // A linked worktree that is a project of its own.
    const own = add(app, join(R.hand, 'own-project'), { newBranch: 'own-project' });
    project(`${P}-wt`, own, 'A worktree that is a project');
    expect(P, own, { kind: 'hand', branch: 'own-project', project: `${P}-wt` });
    saveMan();

    // ── Factory runs: one running, one finished ──
    const fg = await import('../src/factory-git.js');
    const { normalizeFactory } = await import('../src/factory-model.js');
    const { JOURNAL_VERSION, reduce } = await import('../src/factory-journal.js');
    const fx = JSON.parse(readFileSync(join(HERE, 'fixtures', 'factory-finish-onward.json'), 'utf8'));
    const factory = normalizeFactory({ ...fx, settings: { ...(fx.settings || {}), autoRecover: false } });
    const run = async (runId, task, finished) => {
      const wt = await fg.createRunWorktree({ repo: app, project: P, runId, name: task });
      if (!wt.ok) throw new Error(`factory worktree: ${wt.error}`);
      commit(wt.path, 'factory.txt', `${task}\n`, 'factory: step 1');
      const t = Date.now() - (finished ? 2 * DAY : 3600000);
      let n = 0, rec = null; const events = [];
      const ev = (e) => { const x = { ...e, at: new Date(t + (n++) * 60000).toISOString() }; events.push(x); rec = reduce(rec, x); };
      ev({ type: 'start', v: JOURNAL_VERSION, id: runId, project: P, factory, task, cr: null, factoryId: 'f_seedtrees', factoryVersion: 1,
        wt: { repo: app, root: wt.root, path: wt.path, branch: wt.branch, parentBranch: wt.parentBranch, baseCommit: wt.baseCommit, dirty: false } });
      ev({ type: 'begin' });
      let branchWt = null;
      if (!finished) {
        const b = await fg.createBranchWorktree({ repo: app, parentPath: wt.path, root: wt.root, name: 'web', branchPrefix: wt.branch, key: 'wsweb1' });
        if (!b.ok) throw new Error(`factory branch worktree: ${b.error}`);
        branchWt = b;
      } else ev({ type: 'kept', commit: '' });
      const dir = guard(join(D, 'factory-runs', runId));
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'events.jsonl'), events.map((e) => JSON.stringify(e)).join('\n') + '\n');
      man.runs.push(runId); man.made.push(dir);
      const owner = { label: task, runId, running: !finished };
      expect(P, wt.path, { kind: 'factory', branch: wt.branch, owner, status: rec.state.status, refuse: finished ? null : 'factory' });
      if (branchWt) expect(P, branchWt.path, { kind: 'factory', branch: branchWt.branch, owner, refuse: 'factory' });
    };
    await run(RUN_RUNNING, 'Login page, running', false);
    await run(RUN_DONE, 'Settings page, finished', true);
    saveMan();

    // ── Collaborators: a live access, an expired one, and one in the old root with no record ──
    const collab = await import('../src/collaborators.js');
    for (const [name, live] of [['Lena', true], ['Omar', false]]) {
      const r = await collab.create({ name, project: P, days: 7, withPasscode: true });
      if (!r.ok) throw new Error(`collaborator ${name}: ${r.error}`);
      man.collaborators.push(r.collaborator.id);
      const path = r.collaborator.worktreePath || JSON.parse(readFileSync(join(D, 'collaborators.json'), 'utf8')).collaborators.find((c) => c.id === r.collaborator.id).worktreePath;
      expect(P, path, { kind: 'collaborator', branch: r.collaborator.branch, owner: { label: name, live }, refuse: live ? 'collaborator' : null });
    }
    { // Omar's access ran out yesterday; maintenance has not cleaned his worktree yet.
      const f = join(D, 'collaborators.json');
      const all = JSON.parse(readFileSync(f, 'utf8'));
      for (const c of all.collaborators) if (c.name === 'Omar' && man.collaborators.includes(c.id)) c.expiresAt = Date.now() - DAY;
      writeFileSync(f, JSON.stringify(all, null, 2), { mode: 0o600 });
    }
    const legacy = add(app, guard(join(D, 'worktrees', `${P}--old-0a0b0c`)), { newBranch: 'collab/old-0a0b0c' });
    man.made.push(join(D, 'worktrees'));
    expect(P, legacy, { kind: 'collaborator', branch: 'collab/old-0a0b0c', owner: { label: null } });
    saveMan();

    // ── A worker PC's chats: one whose record is there, one whose record is gone ──
    const wc = await import('../src/workers-chats.js');
    const wroot = join(D, 'workers', 'worktrees');
    const base = g(app, 'rev-parse', 'HEAD');
    const records = [];
    for (const [chat, kept, title] of [[CHAT_KEPT, true, 'Fix the login copy'], [CHAT_GONE, false, 'Old spike']]) {
      const path = add(app, join(wroot, wc.slug(P) || 'project', chat), { newBranch: wc.pullBranch(WORKER.name, chat), from: base });
      commit(path, 'from-pc.txt', `${title}\n`, `Brought back from ${WORKER.name}`);
      if (kept) {
        records.push({ chat, workerId: WORKER.id, workerName: WORKER.name, project: P, cwd: app, source: 'git', git: { head: base }, base,
          repoRoot: app, relCwd: '', factory: false, pty: false, notice: '', state: 'ended', createdAt: new Date(Date.now() - DAY).toISOString(),
          startedAt: new Date(Date.now() - DAY).toISOString(), endedAt: new Date(Date.now() - DAY + 600000).toISOString(), pid: null, outBytes: 0, exitCode: 0,
          error: '', branch: wc.pullBranch(WORKER.name, chat), worktree: path, lastPull: { at: new Date(Date.now() - DAY + 600000).toISOString(), ok: true }, title });
        man.chats.push(chat);
      }
      expect(P, path, { kind: 'worker', branch: wc.pullBranch(WORKER.name, chat), owner: { label: kept ? `${WORKER.name} · ${title}` : null, worker: WORKER.id, chat }, refuse: kept ? 'worker' : null });
    }
    man.made.push(wroot);
    {
      const f = guard(join(D, 'workers', 'chats.json'));
      let had = { chats: [] }; try { had = JSON.parse(readFileSync(f, 'utf8')); } catch { /* none */ }
      had.chats = [...(had.chats || []).filter((c) => !man.chats.includes(c.chat)), ...records];
      mkdirSync(dirname(f), { recursive: true });
      writeFileSync(f, JSON.stringify(had, null, 1), { mode: 0o600 });
      const wf = guard(join(D, 'workers.json'));
      let wd = { version: 1, workers: [] }; try { const raw = JSON.parse(readFileSync(wf, 'utf8')); if (Array.isArray(raw.workers)) wd = { version: 1, workers: raw.workers }; } catch { /* none */ }
      if (!wd.workers.some((w) => w.id === WORKER.id)) {
        wd.workers.push({ id: WORKER.id, name: WORKER.name, deviceId: '', kind: 'native', version: '1.31.0', createdAt: new Date(Date.now() - 30 * DAY).toISOString(),
          lastSeenAt: new Date(Date.now() - DAY).toISOString(), allowChats: true, allowCommands: true, paused: false, pausedBy: '', customLabels: [], info: null, revoked: false, keyHash: '',
          history: [{ at: new Date(Date.now() - 30 * DAY).toISOString(), what: 'joined', kind: 'native' }] });
        writeFileSync(wf, JSON.stringify(wd, null, 2), { mode: 0o600 });
        man.workers.push(WORKER.id);
      }
    }
    saveMan();

    // ── The main repository gone; a plain folder; a sub-folder of a repository ──
    const om = repo('orphan-main');
    const orphan = add(om, join(R.hand, 'orphan'), { newBranch: 'orphan-branch' });
    rmSync(guard(om), { recursive: true, force: true });
    project(`${P}-orphan`, orphan, 'Main repository gone');
    expect(`${P}-orphan`, orphan, { kind: 'hand', mainGone: true, code: 'main-gone' });
    const plain = guard(join(R.repos, 'plain')); mkdirSync(plain, { recursive: true }); write(plain, 'notes.txt', 'no git here\n');
    project(`${P}-plain`, plain, 'Not a repository');
    project(`${P}-sub`, join(app, 'src'), 'A sub-folder of a repository');
    // No factory run ever used this one, so its folder-gone rows stay: a server prunes every repository a run
    // used 30 s after it starts and every 6 hours (webapp.js factoryHousekeeping), which clears <p>'s "gone".
    const quiet = repo('quiet');
    project(`${P}-quiet`, quiet, 'Folders gone, never pruned');
    const qg = add(quiet, join(R.hand, 'quiet-gone'), { newBranch: 'gone-here' });
    rmSync(guard(qg), { recursive: true, force: true });
    expect(`${P}-quiet`, qg, { kind: 'hand', branch: 'gone-here', state: 'gone' });
    const ql = add(quiet, join(R.hand, 'quiet-locked-gone'), { newBranch: 'locked-gone' });
    g(quiet, 'worktree', 'lock', '--reason', 'On the USB disk', ql);
    rmSync(guard(ql), { recursive: true, force: true });
    expect(`${P}-quiet`, ql, { kind: 'hand', branch: 'locked-gone', state: 'gone', locked: true, lockReason: 'On the USB disk' });
    expect(`${P}-quiet`, add(quiet, crundiDir(`${P}-quiet`, 'still-here'), { newBranch: 'still-here' }), { kind: 'crundi', branch: 'still-here' });
    saveMan();

    // ── Size: a hundred worktrees in one project, thirty projects ──
    if (size === 'big') {
      const many = repo('many');
      project(`${P}-many`, many, 'A hundred worktrees');
      for (let i = 1; i <= 100; i++) {
        const nm = `wt-${String(i).padStart(3, '0')}`;
        const p = add(many, i % 4 === 0 ? join(R.hand, 'many', nm) : crundiDir(`${P}-many`, nm), { newBranch: `many/${nm}` });
        if (i % 7 === 0) write(p, 'dirty.txt', `${i}\n`);
        expect(`${P}-many`, p, { kind: i % 4 === 0 ? 'hand' : 'crundi', branch: `many/${nm}` });
      }
      saveMan();
      for (let i = 1; man.projects.length < 30; i++) {
        const a = `${P}-${String(i).padStart(2, '0')}`;
        const dir = repo(`small-${String(i).padStart(2, '0')}`);
        project(a, dir, `Small ${i}`);
        for (let k = 0; k < i % 3; k++) expect(a, add(dir, crundiDir(a, `w${k}`), { newBranch: `w${k}` }), { kind: 'crundi', branch: `w${k}` });
      }
      saveMan();
    }
  } catch (err) {
    saveMan();
    return { ok: false, error: `${err.message || err} (what was made is in ${join(root, MANIFEST)}: --undo takes it away)` };
  }
  const envText = Object.entries(man.env).map(([k, v]) => `${k}=${shq(v)}`).join('\n') + '\n';
  writeFileSync(join(root, 'seed-worktrees.env'), envText);
  saveMan();
  log(`made ${man.worktrees.length} worktrees in ${man.projects.length} projects under ${root}`);
  return { ok: true, manifest: man };
}

const shq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

/** Take away what the seed made, by its manifest. */
export async function undoSeed({ folder, log = () => {} }) {
  const root = realpathSync.native(resolve(String(folder)));
  const mf = join(root, MANIFEST);
  if (!existsSync(mf)) return { ok: false, error: `${root} has no ${MANIFEST}: nothing of the seed to undo` };
  const man = JSON.parse(readFileSync(mf, 'utf8'));
  if (resolve(man.folder) !== root) return { ok: false, error: `The manifest names ${man.folder}, not ${root}` };
  const guard = (p) => { if (!insideTry(root, p)) throw new Error(`seed-worktrees: refusing ${p}: outside ${root}`); return p; };
  const D = guard(man.data);
  if (man.dataMade) {
    rmSync(D, { recursive: true, force: true });
  } else {
    const edit = (file, fn) => { const f = guard(join(D, file)); if (!existsSync(f)) return; const j = JSON.parse(readFileSync(f, 'utf8')); fn(j); writeFileSync(f, JSON.stringify(j, null, 1), { mode: 0o600 }); };
    edit('projects.json', (j) => { for (const a of man.projects) delete j[a]; });
    edit('collaborators.json', (j) => { j.collaborators = (j.collaborators || []).filter((c) => !man.collaborators.includes(c.id)); });
    edit(join('workers', 'chats.json'), (j) => { j.chats = (j.chats || []).filter((c) => !man.chats.includes(c.chat)); });
    edit('workers.json', (j) => { j.workers = (j.workers || []).filter((w) => !man.workers.includes(w.id)); });
    for (const p of [...man.made.filter((x) => within(D, resolve(x))), ...(man.newInData || [])]) rmSync(guard(p), { recursive: true, force: true });
  }
  for (const p of man.made) rmSync(guard(p), { recursive: true, force: true });
  for (const p of [join(root, 'trees'), join(root, 'seed-worktrees.env')]) { try { if (!existsSync(p) || !readdirSync(p).length) rmSync(guard(p), { recursive: true, force: true }); } catch { rmSync(guard(p), { force: true }); } }
  rmSync(mf, { force: true });
  log(`took away the seed in ${root}`);
  return { ok: true };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2);
  const opt = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
  const folder = a.find((x, i) => !x.startsWith('--') && !['--data', '--alias', '--size'].includes(a[i - 1]));
  const log = (s) => console.error('seed-worktrees: ' + s);
  const r = a.includes('--undo')
    ? await undoSeed({ folder, log })
    : await seedWorktrees({ folder, data: opt('--data'), alias: opt('--alias') || 'trees', size: opt('--size') || 'small', log });
  if (!r.ok) { console.error('seed-worktrees: ' + r.error); process.exit(1); }
  if (a.includes('--json') && r.manifest) console.log(JSON.stringify(r.manifest, null, 1));
  else if (r.manifest) {
    for (const [k, v] of Object.entries(r.manifest.env)) console.log(`${k}=${v}`);
    console.log(`projects: ${r.manifest.projects.join(' ')}`);
  }
}
