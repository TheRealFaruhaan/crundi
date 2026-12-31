/**
 * worktree-records.js — a repository's linked worktrees, read from git's own
 * records without starting git.
 *
 * Each linked worktree has a record <common dir>/worktrees/<record>/ holding
 * `gitdir` (the path of the worktree's .git file, absolute, or relative to the
 * record with worktree.useRelativePaths), `HEAD`, and `locked` when locked.
 * The record's name stays when the branch or the folder changes, so it is
 * what a worktree's alias is made from: `<project>@<id>`.
 *
 * Used where git must not run: getProject (called on every request), the
 * count that decides the rail's arrow, and the state pushed to every page.
 */

import { readFileSync, readdirSync, lstatSync, statSync, existsSync, realpathSync } from 'node:fs';
import { join, resolve, dirname, isAbsolute } from 'node:path';
import { createHash } from 'node:crypto';

export const ID_RE = /^[a-z0-9][a-z0-9._-]*$/;

const real = (p) => { try { return realpathSync.native(p); } catch { return resolve(p); } };
const readText = (p) => { try { return readFileSync(p, 'utf8'); } catch { return null; } };
const fwd = (p) => String(p || '').replace(/\\/g, '/');

/**
 * A worktree's id (changed after the plan's review, 1): git reuses record names (every factory run's is `main`),
 * so the id is the record's name as a slug (lower case, other characters as `-`, 40 at most) and `-` with 6 hex of
 * the sha-1 of the folder that record names, always: `login-page-3fa91c`. A record that comes to name another
 * folder (moved, or the name reused) is another id, and the old alias answers nothing.
 */
export function idOfRecord(record, folder) {
  let s = String(record || '').toLowerCase().replace(/[^a-z0-9._-]/g, '-').replace(/^[^a-z0-9]+/, '').slice(0, 40);
  if (!s) s = 'wt';
  return `${s}-${createHash('sha1').update(String(folder || '')).digest('hex').slice(0, 6)}`;
}

/** The folder a record names, as written there (absolute, or relative to the record), with forward slashes. */
function namedFolder(recDir) {
  const g = (readText(join(recDir, 'gitdir')) || '').trim();
  if (!g) return '';
  return dirname(isAbsolute(g) ? resolve(g) : resolve(recDir, g));
}

/**
 * The common git dir of a project whose folder is the top of a main working
 * copy (its .git is a folder), else null: a plain folder, a sub-folder of a
 * repository and a linked worktree have no worktrees of their own to show.
 */
export function mainCommonDir(projectPath) {
  if (!projectPath) return null;
  const g = join(projectPath, '.git');
  try {
    const st = lstatSync(g);
    if (!st.isDirectory()) return null;
    if (!existsSync(join(g, 'HEAD'))) return null;
    return real(g);
  } catch { return null; }
}


/** The branch a HEAD file names, or null when it is detached; with the commit when detached. */
function headOf(recDir) {
  const t = (readText(join(recDir, 'HEAD')) || '').trim();
  const m = t.match(/^ref:\s*refs\/heads\/(.+)$/);
  if (m) return { branch: m[1], head: null };
  return { branch: null, head: /^[0-9a-f]{7,64}$/i.test(t) ? t.toLowerCase() : null };
}

/** One record: { record, id, dir, exists, branch, head, locked, lockReason }. */
export function readRecord(commonDir, record) {
  const recDir = join(commonDir, 'worktrees', record);
  // gitdir names <worktree>/.git; the worktree is its folder.
  const dir = namedFolder(recDir);
  const dotGit = dir ? join(dir, '.git') : '';
  let exists = false;
  try { exists = !!dir && statSync(dir).isDirectory() && existsSync(dotGit); } catch { exists = false; }
  const lock = readText(join(recDir, 'locked'));
  return {
    record, id: idOfRecord(record, fwd(dir)), dir: dir ? (exists ? real(dir) : resolve(dir)) : '', exists,
    ...headOf(recDir), locked: lock !== null, lockReason: lock ? lock.trim() : '',
  };
}

/** The record names under <common dir>/worktrees (folders only). */
export function recordNames(commonDir) {
  if (!commonDir) return [];
  try {
    return readdirSync(join(commonDir, 'worktrees'), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch { return []; }
}

/** Every record of the repository whose main working copy is `projectPath`. */
export function listRecords(projectPath) {
  const common = mainCommonDir(projectPath);
  if (!common) return [];
  return recordNames(common).map((n) => readRecord(common, n));
}

/** The record with this id, or null. */
export function findRecord(projectPath, id) {
  const want = String(id || '').toLowerCase();
  if (!ID_RE.test(want)) return null;
  const common = mainCommonDir(projectPath);
  if (!common) return null;
  // The name part first, to read only the records it can be (a hundred worktrees, one record read).
  const slug = want.slice(0, want.lastIndexOf('-'));
  for (const n of recordNames(common)) {
    if (idOfRecord(n, '').slice(0, -7) !== slug) continue;
    const r = readRecord(common, n);
    if (r.id === want) return r;
  }
  return null;
}

// The count for the rail's arrow: folder names only, kept a few seconds.
const COUNT_TTL = 4000;
const counts = new Map(); // project path → { at, n }

/** How many linked worktrees a project's repository has (no git); 0 for anything but a main working copy. */
export function worktreeCount(projectPath, now = Date.now()) {
  if (!projectPath) return 0;
  const hit = counts.get(projectPath);
  if (hit && now - hit.at < COUNT_TTL) return hit.n;
  const n = recordNames(mainCommonDir(projectPath)).length;
  counts.set(projectPath, { at: now, n });
  if (counts.size > 2000) counts.clear();
  return n;
}

/** Forget the counts (after a create, remove or prune). */
export function forgetCounts(projectPath = null) {
  if (projectPath) counts.delete(projectPath); else counts.clear();
}
