/**
 * git/discover.js — every repository in a folder, its sub-folders included.
 *
 *   findRepos(root, { depth = 4, limit = 50, skip = [], signal })
 *     → { repos: [{ path, dir, name, kind, linkedTo?, worktrees: [...] }], truncated }
 *   invalidate(root)  forget the cached answer for root (or everything)
 *   worktreeOf(dir, path)  the worktree of dir's repository that path is in, or null
 *
 * `path` is relative to root with '/' ('' for root itself). `kind` is 'root'
 * (root is a working copy), 'nested' (a repository in a sub-folder) or
 * 'submodule' (a `.git` file pointing into a superproject's modules/).
 *
 * A linked worktree (a `.git` file pointing into another repository's
 * worktrees/) whose main repository is in root is listed under that
 * repository's `worktrees` only, never as a repository of its own. One whose
 * main repository is outside root is a repository of the project, with
 * `linkedTo` the main working copy (null for a bare one): root itself
 * ('root'), or any sub-folder of it ('nested'), whether root is a plain folder
 * or a repository (owner, 29 Dec: a folder of worktrees of repositories kept
 * elsewhere, card 479bbbd8bfca876e; it replaces F16's rule). Two worktrees of
 * the same outside repository are both listed, neither under the other. When
 * root is itself a worktree, the other worktrees of its repository inside it
 * stay under it, as do those of a repository root is a sub-folder of.
 *
 * When root is a sub-folder of a larger repository (no .git of its own), that
 * repository is listed first with `above: true`, `path: ''` and `dir` its real
 * top: the person sees it is the parent's history.
 *
 * Skipped: folders git ignores (unless the folder is itself a repository),
 * node_modules, build output, dot-folders, symlinked folders and the worktree
 * roots in `skip`. The answer is cached in memory for a short time; git is
 * the only record.
 */

import { promises as fsp, realpathSync, readFileSync, existsSync, lstatSync } from 'node:fs';
import { join, resolve, relative, sep, basename, dirname, isAbsolute } from 'node:path';
import { git, GitError, checkDir, repoPaths } from './run.js';
import { listWorktrees } from './worktrees.js';

/** Folder names never walked into: dependencies and build output. */
// The spec's list (2.3), no more: a folder of any other name may hold a repository someone works in.
export const SKIP_NAMES = new Set([
  '.git', 'node_modules', 'dist', 'build', 'target', '.next', '.venv', 'venv', '__pycache__', '.gradle',
]);

const CACHE_TTL = 60000;
const cache = new Map(); // key → { at, value }

/** Forget what findRepos found for root (every root when none is given). */
export function invalidate(root) {
  if (!root) { cache.clear(); return; }
  for (const k of [...cache.keys()]) if (k.startsWith(resolve(root) + '\0')) cache.delete(k);
}

const real = (p) => { try { return realpathSync.native(p); } catch { return resolve(p); } };
const within = (parent, child) => { const r = relative(parent, child); return r === '' || (!!r && !r.startsWith('..' + sep) && r !== '..' && !isAbsolute(r)); };
const rel = (root, p) => relative(root, p).split(sep).join('/');

/** What a folder's `.git` is: a directory, or a file naming the git dir it links to. */
export function dotGit(folder) {
  const p = join(folder, '.git');
  let st;
  try { st = lstatSync(p); } catch { return null; }
  if (st.isDirectory()) return { type: 'dir', gitDir: p };
  if (!st.isFile()) return null;
  let text = '';
  try { text = readFileSync(p, 'utf8'); } catch { return null; }
  const m = text.match(/^gitdir:\s*(.+?)\s*$/m);
  if (!m) return null;
  const gitDir = real(isAbsolute(m[1]) ? m[1] : resolve(folder, m[1]));
  const norm = gitDir.split(sep).join('/');
  // <common>/worktrees/<name>: a linked worktree; <super>/.git/modules/<path>: a submodule.
  if (/\/worktrees\/[^/]+$/.test(norm) && existsSync(join(gitDir, 'commondir'))) {
    let common = '';
    try { common = readFileSync(join(gitDir, 'commondir'), 'utf8').trim(); } catch {}
    const commonDir = real(isAbsolute(common) ? common : resolve(gitDir, common));
    return { type: 'worktree', gitDir, commonDir };
  }
  if (/\/modules\//.test(norm)) return { type: 'submodule', gitDir };
  return { type: 'gitfile', gitDir };
}

/** The main working copy of a common git dir (<main>/.git), or null for a bare one. */
const mainOf = (commonDir) => (basename(commonDir) === '.git' ? dirname(commonDir) : null);

/** Which of these folders (absolute, inside repoDir) git ignores there: a Set of them. */
async function ignoredAmong(repoDir, folders, signal) {
  if (!folders.length) return new Set();
  try {
    const input = folders.map((f) => rel(repoDir, f)).join('\0') + '\0';
    const r = await git(repoDir, ['check-ignore', '--stdin', '-z'], { input, ok: [0, 1], signal, timeout: 20000 });
    return new Set(r.stdout.split('\0').filter(Boolean).map((p) => join(repoDir, p.replace(/\/$/, ''))));
  } catch { return new Set(); }
}

/**
 * @param {string} root absolute path of the folder to look in
 * @param {{ depth?: number, limit?: number, skip?: string[], signal?: AbortSignal, fresh?: boolean }} [o]
 */
export async function findRepos(root, { depth = 4, limit = 50, skip = [], signal, fresh = false } = {}) {
  checkDir(root);
  if (!existsSync(root)) throw new GitError('bad-path', 'That folder does not exist.');
  const top = real(root);
  const key = resolve(root) + '\0' + JSON.stringify([depth, limit, skip]);
  const hit = cache.get(key);
  if (!fresh && hit && Date.now() - hit.at < CACHE_TTL) return hit.value;

  const skipReal = skip.filter(Boolean).map((s) => real(s));
  const found = []; // { dir, info }
  let truncated = false;

  // root may be a sub-folder of a larger repository.
  let above = null, aboveCommon = null;
  if (!dotGit(top)) {
    try {
      const p = await repoPaths(top);
      if (p.top && p.top !== top && within(p.top, top)) {
        aboveCommon = p.commonDir;
        above = { path: '', dir: p.top, name: basename(p.top), kind: 'root', above: true, linkedTo: p.gitDir !== p.commonDir ? mainOf(p.commonDir) : null, worktrees: [] };
      }
    } catch {}
  }

  // Walk breadth-first so the repositories nearest the top come first and a limit cuts the deep ones.
  // Each folder carries the repository it is in (the nearest one above it), whose ignores apply.
  let level = [{ dir: top, d: 0, repo: above ? top : null }];
  while (level.length && !truncated) {
    if (signal?.aborted) throw new GitError('cancelled');
    const next = [];
    for (const { dir, d, repo } of level) {
      const info = dotGit(dir);
      let inRepo = repo;
      if (info) {
        if (found.length >= limit) { truncated = true; break; }
        found.push({ dir, info });
        inRepo = dir;
      }
      if (d >= depth) continue;
      let entries = [];
      try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { continue; }
      entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      for (const e of entries) {
        if (!e.isDirectory() || e.isSymbolicLink()) continue;
        if (SKIP_NAMES.has(e.name)) continue;
        const child = join(dir, e.name);
        if (skipReal.some((s) => within(s, child))) continue;
        next.push({ dir: child, d: d + 1, repo: inRepo });
      }
    }
    // An ignored folder is skipped, unless it is a repository of its own: one check per repository per level.
    const byRepo = new Map();
    for (const n of next) if (n.repo) { if (!byRepo.has(n.repo)) byRepo.set(n.repo, []); byRepo.get(n.repo).push(n.dir); }
    const ignored = new Set();
    for (const [repo, dirs] of byRepo) for (const x of await ignoredAmong(repo, dirs, signal)) ignored.add(x);
    level = next.filter((n) => !ignored.has(n.dir) || existsSync(join(n.dir, '.git')));
  }

  // Group linked worktrees under their main repository.
  const repos = [];
  const byCommon = new Map(); // common git dir → repo entry
  const pendingWorktrees = [];
  if (above) repos.push(above);
  for (const { dir, info } of found) {
    if (info.type === 'worktree') { pendingWorktrees.push({ dir, info }); continue; }
    const kind = dir === top ? 'root' : info.type === 'submodule' ? 'submodule' : 'nested';
    const entry = { path: rel(top, dir), dir, name: dir === top ? basename(top) : basename(dir), kind, above: false, linkedTo: null, worktrees: [] };
    repos.push(entry);
    const common = info.type === 'dir' ? real(info.gitDir) : info.gitDir;
    byCommon.set(common, entry);
  }
  if (aboveCommon) byCommon.set(aboveCommon, above);
  for (const { dir, info } of pendingWorktrees) {
    // Its main repository is the project's (or the project's folder is a worktree of it, or a
    // sub-folder of it): listed under that repository by git below, not on its own.
    if (byCommon.has(info.commonDir)) continue;
    // Its main repository is outside the project: one of the project's repositories, wherever it
    // is in the folder (owner, 29 Dec; spec 2.3), with the main working copy it belongs to.
    const entry = { path: rel(top, dir), dir, name: basename(dir), kind: dir === top ? 'root' : 'nested', above: false, linkedTo: mainOf(info.commonDir), worktrees: [] };
    repos.push(entry);
    // The project's own folder is a worktree: the others of its repository inside it stay under it.
    // Two in sub-folders are both listed: neither is under the other.
    if (dir === top) byCommon.set(info.commonDir, entry);
  }
  await Promise.all(repos.map(async (r) => {
    try { r.worktrees = (await listWorktrees(r.dir, { signal })).map(({ dir, branch, head, detached, locked, prunable, current, main, bare }) => ({ dir, branch, head, detached, locked, prunable, current, main, bare })); }
    catch { r.worktrees = []; }
  }));
  // Root first, then by path.
  repos.sort((a, b) => (a.kind === 'root' ? -1 : b.kind === 'root' ? 1 : a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const value = { repos, truncated };
  cache.set(key, { at: Date.now(), value });
  return value;
}

/** The worktree of dir's repository that `path` is in (the deepest one), or null. */
export async function worktreeOf(dir, path) {
  const want = real(path);
  const list = await listWorktrees(dir);
  let best = null;
  for (const w of list) if (within(w.dir, want) && (!best || w.dir.length > best.dir.length)) best = w;
  return best;
}
