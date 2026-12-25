#!/usr/bin/env node
/**
 * git-fixture.mjs — throwaway git repositories for the git engine's tests, and
 * the owner's try repository.
 *
 * Every repository is made in a new temporary folder with a fixed identity,
 * fixed dates (one minute apart, so hashes are the same on every run) and
 * GIT_CONFIG_GLOBAL / GIT_CONFIG_SYSTEM pointed at an empty file, so nothing of
 * the machine's own git setup leaks in. Never on this repository: a folder that
 * is inside any git repository is refused.
 *
 *   import { sandbox } from './git-fixture.mjs';
 *   const sb = sandbox('graph');           // sets the environment for this process
 *   const repo = sb.repo('a');             // git init -b main in <tmp>/a
 *   sb.write(repo, 'f.txt', 'one\n'); sb.commit(repo, 'First');
 *   ...; sb.done();                        // deletes the folder
 *
 *   node scripts/git-fixture.mjs --try <empty folder>   the owner's try repository
 */

import { mkdtempSync, writeFileSync, mkdirSync, rmSync, realpathSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve, relative, isAbsolute } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { insideTry } from './try-guard.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..');

/** True when p is inside a git working copy (so we must not make repositories there). */
function insideRepo(p) {
  try {
    execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: p, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
    return true;
  } catch { return false; }
}

const within = (parent, child) => { const r = relative(parent, child); return r === '' || (!r.startsWith('..') && !isAbsolute(r)); };

/**
 * A sandbox: a temporary folder, and an environment (set on process.env, so the
 * engine under test sees it too) with a fixed identity and no global config.
 */
export function sandbox(name = 'git', { at = null, tryRoot = null } = {}) {
  // Only in the temporary folder, or inside the try's own folder (tryRoot, or TRY_DIR): never anywhere else.
  const allowed = [tmpdir(), tryRoot, process.env.TRY_DIR].filter(Boolean);
  if (at && !allowed.some((a) => insideTry(a, at))) throw new Error(`git-fixture: refusing ${resolve(at)}: it is outside the temporary folder and the try's folder`);
  const root = at ? (mkdirSync(at, { recursive: true }), realpathSync.native(at)) : realpathSync.native(mkdtempSync(join(tmpdir(), `crundi-${name}-`)));
  if (!allowed.some((a) => insideTry(a, root))) throw new Error(`git-fixture: refusing ${root}: it is outside the temporary folder and the try's folder`);
  if (within(REPO_ROOT, root) || within(root, REPO_ROOT)) throw new Error(`git-fixture: refusing ${root}: it is this repository's folder`);
  if (insideRepo(root)) throw new Error(`git-fixture: refusing ${root}: it is inside a git repository`);
  const home = join(root, '.home');
  mkdirSync(home, { recursive: true });
  const empty = join(home, 'empty.gitconfig');
  writeFileSync(empty, '');
  Object.assign(process.env, {
    HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, '.config'),
    GIT_CONFIG_GLOBAL: empty, GIT_CONFIG_SYSTEM: empty, GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Ada Lovelace', GIT_AUTHOR_EMAIL: 'ada@example.com',
    GIT_COMMITTER_NAME: 'Ada Lovelace', GIT_COMMITTER_EMAIL: 'ada@example.com',
    GIT_TERMINAL_PROMPT: '0', GIT_EDITOR: 'true', LC_ALL: 'C',
  });
  delete process.env.GIT_DIR; delete process.env.GIT_WORK_TREE; delete process.env.GIT_INDEX_FILE;
  let minute = 0;
  const stamp = () => {
    const d = new Date(Date.UTC(2026, 0, 1, 9, 0, 0) + (minute++) * 60000).toISOString().replace('.000Z', '+00:00');
    process.env.GIT_AUTHOR_DATE = d; process.env.GIT_COMMITTER_DATE = d;
  };
  stamp();

  /** Run git (synchronously; this is the fixture, not the engine) and give its stdout. */
  const sh = (cwd, ...args) => {
    if (!within(root, resolve(cwd))) throw new Error(`git-fixture: ${cwd} is outside the sandbox`);
    return execFileSync('git', ['-c', 'protocol.file.allow=always', '-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', ...args], { cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: process.env });
  };
  /** Like sh, but gives { code, out, err } instead of throwing. */
  const try_ = (cwd, ...args) => {
    try { return { code: 0, out: sh(cwd, ...args), err: '' }; } catch (e) { return { code: e.status ?? 1, out: String(e.stdout || ''), err: String(e.stderr || '') }; }
  };
  const repo = (rel, { branch = 'main', bare = false } = {}) => {
    const dir = join(root, rel);
    mkdirSync(dir, { recursive: true });
    // init -b is git 2.28: name the first branch the way 2.25 can.
    sh(dir, 'init', '-q', ...(bare ? ['--bare'] : []));
    sh(dir, 'symbolic-ref', 'HEAD', `refs/heads/${branch}`);
    if (!bare) sh(dir, 'config', 'core.autocrlf', 'false');
    return dir;
  };
  const write = (dir, rel, content) => {
    const p = join(dir, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, content);
    return p;
  };
  /** Stage everything and commit at the next fixed minute; gives the hash. */
  const commit = (dir, message, { all = true, allowEmpty = false } = {}) => {
    stamp();
    if (all) sh(dir, 'add', '-A');
    sh(dir, 'commit', '-q', ...(allowEmpty ? ['--allow-empty'] : []), '-m', message);
    return sh(dir, 'rev-parse', 'HEAD').trim();
  };
  /** Write files then commit: files is { path: content }. */
  const change = (dir, files, message) => { for (const [k, v] of Object.entries(files)) write(dir, k, v); return commit(dir, message); };
  const head = (dir, rev = 'HEAD') => sh(dir, 'rev-parse', rev).trim();
  const done = () => { try { rmSync(root, { recursive: true, force: true, maxRetries: 3 }); } catch {} };
  return { root, home, sh, try: try_, repo, write, commit, change, head, stamp, done };
}

/** A tiny test runner: ok(cond, name, detail), and the exit at the end. */
export function runner(title) {
  let failed = 0; let passed = 0;
  const ok = (cond, name, detail = '') => {
    if (cond) passed++; else failed++;
    console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond || !detail ? '' : '\n      ' + (typeof detail === 'string' ? detail : JSON.stringify(detail))}`);
  };
  const throws = async (fn, code, name) => {
    try { await fn(); ok(false, name, `expected ${code}, nothing was thrown`); return null; } catch (e) { ok(e.code === code, name, `expected ${code}, got ${e.code}: ${e.message} ${e.detail || ''}`); return e; }
  };
  const end = () => {
    if (failed) { console.log(`\n${title}: ${failed} failed, ${passed} passed`); process.exit(1); }
    console.log(`\n${title}: all ${passed} passed`);
  };
  return { ok, throws, end };
}

/**
 * The repository test-git-routes replays today's routes on (recorded from the
 * base commit's own code into scripts/fixtures/git/legacy-routes.json): one
 * commit ahead of a bare origin, two hunks in one file, a partly staged file,
 * a deleted file and a new one. No renames, conflicts, nested repositories or
 * non-ASCII names: those are the three ways today's answers were fixed (3.1).
 * → { dir, origin }
 */
export function routesRepo(sb) {
  const origin = sb.repo('origin.git', { bare: true });
  const p = sb.repo('proj');
  sb.change(p, { 'README.md': '# Routes\n', 'src/a.js': Array.from({ length: 20 }, (_, i) => `line ${i + 1}\n`).join(''), 'src/b.js': 'b\n', 'docs/old.md': 'old\n' }, 'First commit');
  sb.change(p, { 'src/b.js': 'b\nb2\n' }, 'Second: b grows');
  sb.sh(p, 'remote', 'add', 'origin', origin);
  sb.sh(p, 'push', '-q', '-u', 'origin', 'main');
  sb.change(p, { 'src/c.js': 'c\n' }, 'Third: add c');
  sb.write(p, 'src/a.js', Array.from({ length: 20 }, (_, i) => (i === 1 || i === 17 ? `LINE ${i + 1}\n` : `line ${i + 1}\n`)).join(''));
  sb.write(p, 'src/b.js', 'b\nb2\nb3\n');
  sb.sh(p, 'add', 'src/b.js');
  sb.write(p, 'src/b.js', 'b\nb2\nb3\nb4\n');
  sb.write(p, 'notes.txt', 'new\nfile\n');
  rmSync(join(p, 'docs', 'old.md'));
  return { dir: p, origin };
}

/** Somebody else pushes a commit to `origin` (for a pull to bring). */
export function pushFromElsewhere(sb, origin, { file = 'elsewhere.txt', text = 'from elsewhere\n', message = 'Pushed from elsewhere', date = null, branch = null } = {}) {
  const other = join(sb.root, 'elsewhere-' + Math.random().toString(36).slice(2, 8));
  sb.sh(sb.root, 'clone', '-q', ...(branch ? ['-b', branch] : []), origin, other);
  sb.write(other, file, text);
  if (date) { process.env.GIT_AUTHOR_DATE = date; process.env.GIT_COMMITTER_DATE = date; } else sb.stamp();
  sb.sh(other, 'add', '-A');
  sb.sh(other, 'commit', '-q', '-m', message);
  sb.sh(other, 'push', '-q', 'origin', 'HEAD');
  rmSync(other, { recursive: true, force: true, maxRetries: 3 });
}

/**
 * The owner's try (docs/build/redesign-7b.md 10), in the try's folder `at`:
 *   gitproj/              about 60 commits on 6 branches with merges and tags; feature/ready merges
 *                         cleanly into dev, feature/clash conflicts with it in two files (in a merge
 *                         and in a rebase); a stash; on dev, uncommitted work: several hunks in one
 *                         file, a partly staged file, a rename, a new file, a CRLF file, a name with
 *                         spaces and one with accents; tools/helper, a repository of its own with its
 *                         own changes; the submodule libs/shared
 *   gitproj-fix/          a linked worktree of gitproj holding fix/login
 *   gitproj-origin.git    gitproj's "origin", two commits ahead of dev, so Pull and Push are real
 *   gitproj-shared.git    where libs/shared comes from
 *   twoproj/              not a repository: web/ and api/, each one
 * Each repository has its own user.name and user.email (and nothing else of the machine's setup is
 * changed). Refused outside the temporary folder or `tryRoot`; whatever of these is already in `at`
 * is the caller's to remove first.
 * → { gitproj, fix, origin, shared, twoproj, web, api, helper, submodule }
 */
export function buildTry(at, { tryRoot = at } = {}) {
  const sb = sandbox('try', { at, tryRoot });
  const sh = sb.sh;
  const who = (dir) => { sh(dir, 'config', 'user.name', 'Ada Lovelace'); sh(dir, 'config', 'user.email', 'ada@example.com'); sh(dir, 'config', 'protocol.file.allow', 'always'); };
  const lines = (n, f = (i) => `line ${i + 1}`) => Array.from({ length: n }, (_, i) => f(i) + '\n').join('');
  const server = (marks = {}) => lines(40, (i) => marks[i] ?? `  step(${i + 1}); // the server's step ${i + 1}`);

  // Where libs/shared comes from.
  const sharedWork = sb.repo('.seed-shared');
  sb.change(sharedWork, { 'README.md': '# Shared\n', 'shared.js': 'export const shared = 1;\n' }, 'Shared: first');
  sb.change(sharedWork, { 'shared.js': 'export const shared = 2;\n' }, 'Shared: version 2');
  const shared = sb.repo('gitproj-shared.git', { bare: true });
  sh(sharedWork, 'push', '-q', shared, 'main');
  rmSync(sharedWork, { recursive: true, force: true, maxRetries: 3 });

  const origin = sb.repo('gitproj-origin.git', { bare: true });
  const p = sb.repo('gitproj');
  who(p);
  sb.change(p, {
    'README.md': '# Git try\n\nA project to try the Git tab on.\n',
    'src/app.js': lines(12, (i) => `app(${i + 1});`), 'src/config.js': 'export const config = {\n  port: 3000,\n  name: "try",\n};\n',
    'src/server.js': server(), 'src/routes.js': lines(10, (i) => `route(${i + 1});`),
    'docs/old-name.md': 'A page that is renamed in the uncommitted work.\n', 'docs/meeting notes.md': '# Meeting notes\n\n- First meeting\n',
    'windows.bat': '@echo off\r\necho one\r\necho two\r\n', '.gitattributes': 'windows.bat -text\n',
    '.gitignore': 'tools/helper/\nnode_modules/\n',
  }, 'First commit');
  sh(p, 'tag', 'v0.1');
  for (let i = 1; i <= 8; i++) sb.change(p, { 'src/app.js': lines(12 + i, (k) => `app(${k + 1});`) }, `App: step ${i}`);
  sh(p, 'tag', '-a', 'v0.2', '-m', 'Version 0.2');
  // dev, with docs/guide and feature/old merged into it.
  sh(p, 'checkout', '-q', '-b', 'dev');
  for (let i = 1; i <= 6; i++) sb.change(p, { [`src/part${i}.js`]: `export const part${i} = ${i};\n` }, `Add part ${i}`);
  sh(p, 'checkout', '-q', '-b', 'docs/guide');
  for (let i = 1; i <= 5; i++) sb.change(p, { 'docs/guide.md': lines(i * 3, (k) => `Guide line ${k + 1}`) }, `Guide: section ${i}`);
  sh(p, 'checkout', '-q', 'dev');
  sb.change(p, { 'src/part1.js': 'export const part1 = 10;\n' }, 'Part 1 grows');
  sb.stamp(); sh(p, 'merge', '-q', '--no-ff', '-m', "Merge branch 'docs/guide' into dev", 'docs/guide');
  for (let i = 1; i <= 6; i++) sb.change(p, { 'src/server.js': server({ [i * 5]: `  step(${i * 5 + 1}, "done"); // reworked ${i}` }) }, `Server: rework step ${i * 5 + 1}`);
  // main takes dev, and is released.
  sh(p, 'checkout', '-q', 'main');
  sb.change(p, { 'CHANGELOG.md': '# Changes\n\n- 0.2\n' }, 'Start the changelog');
  sb.stamp(); sh(p, 'merge', '-q', '--no-ff', '-m', "Merge branch 'dev'", 'dev');
  sh(p, 'tag', '-a', 'v1.0', '-m', 'Version 1.0');
  for (let i = 1; i <= 3; i++) sb.change(p, { 'CHANGELOG.md': `# Changes\n\n- 0.2\n- 1.0.${i}\n` }, `Hotfix 1.0.${i}`);
  sh(p, 'tag', 'v1.0.3');
  sh(p, 'checkout', '-q', 'dev');
  sb.change(p, { 'src/part3.js': 'export const part3 = 30;\n' }, 'Part 3 grows');
  sb.stamp(); sh(p, 'merge', '-q', '--no-ff', '-m', "Merge branch 'main' into dev", 'main');
  // feature/clash: certain to conflict with dev in README.md and src/config.js, in a merge and in a rebase.
  sh(p, 'checkout', '-q', '-b', 'feature/clash');
  sb.change(p, { 'src/config.js': 'export const config = {\n  port: 8080,\n  name: "clash",\n};\n' }, 'Clash: another port');
  sb.change(p, { 'README.md': '# Git try\n\nThe clash branch says this.\n' }, 'Clash: its own README');
  sb.change(p, { 'src/clash.js': 'export const clash = true;\n' }, 'Clash: a file of its own');
  // feature/ready: merges cleanly.
  sh(p, 'checkout', '-q', '-b', 'feature/ready', 'dev');
  for (let i = 1; i <= 6; i++) sb.change(p, { 'src/ready.js': lines(i * 2, (k) => `ready(${k + 1});`) }, `Ready: step ${i}`);
  // fix/login, for the linked worktree.
  sh(p, 'checkout', '-q', '-b', 'fix/login', 'dev');
  sb.change(p, { 'src/login.js': 'export const login = (u) => !!u;\n' }, 'Login: check the user');
  // dev moves on, against feature/clash.
  sh(p, 'checkout', '-q', 'dev');
  sb.change(p, { 'src/config.js': 'export const config = {\n  port: 4000,\n  name: "dev",\n};\n' }, 'Dev: port 4000');
  sb.change(p, { 'README.md': '# Git try\n\nDev says something else here.\n' }, 'Dev: README');
  for (let i = 1; i <= 8; i++) sb.change(p, { 'src/routes.js': lines(10 + i, (k) => `route(${k + 1});`) }, `Routes: add route ${10 + i}`);
  // A nested repository with its own changes, and the submodule.
  const helper = sb.repo('gitproj/tools/helper');
  who(helper);
  sb.change(helper, { 'helper.sh': 'echo helper\n' }, 'Helper: first');
  sb.change(helper, { 'helper.sh': 'echo helper\necho two\n' }, 'Helper: a second line');
  sb.write(helper, 'helper.sh', 'echo helper\necho two, changed\n');
  sh(p, 'remote', 'add', 'origin', origin);
  sh(p, 'submodule', '--quiet', 'add', '../gitproj-shared.git', 'libs/shared');
  sb.commit(p, 'Add libs/shared');
  who(join(p, 'libs', 'shared'));
  sb.change(p, { 'CHANGELOG.md': '# Changes\n\n- 0.2\n- libs/shared\n' }, 'Changelog: libs/shared');
  sh(p, 'push', '-q', '-u', 'origin', 'main', 'dev', 'feature/ready', 'feature/clash', '--tags');
  // Two commits on origin that dev does not have yet.
  for (const n of [1, 2]) pushFromElsewhere(sb, origin, { file: `from-origin-${n}.md`, text: `Pushed from elsewhere, ${n}\n`, message: `Elsewhere: note ${n}`, branch: 'dev' });
  // The linked worktree beside it.
  const fix = join(sb.root, 'gitproj-fix');
  sh(p, 'worktree', 'add', '-q', fix, 'fix/login');
  sb.write(fix, 'src/login.js', 'export const login = (u) => !!u && u.length > 0;\n');
  // A stash.
  sb.write(p, 'src/part2.js', 'export const part2 = 22; // half done\n');
  sh(p, 'stash', 'push', '-q', '-m', 'Half-done part 2');
  // Uncommitted work on dev.
  sb.write(p, 'src/server.js', server({ 2: '  step(3, "fast");', 5: '  step(6, "done"); // reworked 1', 19: '  step(20, "checked");', 36: '  step(37, "last");' }));
  sb.write(p, 'src/routes.js', lines(18, (k) => (k === 1 ? 'route(2, "staged");' : `route(${k + 1});`)));
  sh(p, 'add', 'src/routes.js');
  sb.write(p, 'src/routes.js', lines(18, (k) => (k === 1 ? 'route(2, "staged");' : k === 15 ? 'route(16, "not staged");' : `route(${k + 1});`)));
  sh(p, 'mv', 'docs/old-name.md', 'docs/new-name.md');
  sb.write(p, 'notes/todo.md', '# To do\n\n- Try the Git tab\n');
  sb.write(p, 'windows.bat', '@echo off\r\necho one\r\necho two, changed\r\n');
  sb.write(p, 'docs/meeting notes.md', '# Meeting notes\n\n- First meeting\n- Second meeting\n');
  sb.write(p, 'docs/résumé.md', '# Résumé\n\nA name with accents.\n');

  // Two repositories in a folder that is not one.
  const twoproj = join(sb.root, 'twoproj');
  mkdirSync(twoproj, { recursive: true });
  writeFileSync(join(twoproj, 'README.md'), 'Two repositories side by side: web and api.\n');
  const web = sb.repo('twoproj/web'); who(web);
  sb.change(web, { 'index.html': '<h1>Web</h1>\n' }, 'Web: first');
  sb.change(web, { 'style.css': 'h1 { color: teal; }\n' }, 'Web: a style');
  sb.write(web, 'index.html', '<h1>Web, changed</h1>\n');
  const api = sb.repo('twoproj/api'); who(api);
  sb.change(api, { 'server.js': 'export const api = 1;\n' }, 'Api: first');
  sh(api, 'checkout', '-q', '-b', 'feature/v2');
  sb.change(api, { 'server.js': 'export const api = 2;\n' }, 'Api: version 2');
  sh(api, 'checkout', '-q', 'main');
  rmSync(sb.home, { recursive: true, force: true, maxRetries: 3 });
  return { gitproj: p, fix, origin, shared, twoproj, web, api, helper, submodule: join(p, 'libs', 'shared') };
}

// CLI: node scripts/git-fixture.mjs --try <empty folder in the temporary folder or TRY_DIR>
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--try');
  if (i < 0 || !process.argv[i + 1]) {
    console.log('Usage: node scripts/git-fixture.mjs --try <an empty or new folder in the temporary folder or TRY_DIR>');
    process.exit(2);
  }
  const at = resolve(process.argv[i + 1]);
  if (existsSync(at) && readdirSync(at).length) { console.error(`${at} is not empty.`); process.exit(2); }
  const out = buildTry(at, { tryRoot: process.env.TRY_DIR || null });
  for (const [k, v] of Object.entries(out)) console.log(`  ${k.padEnd(10)} ${v}`);
}
