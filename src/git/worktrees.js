/**
 * git/worktrees.js — the worktrees of a repository, as git lists them.
 *
 * listWorktrees(dir) gives every working copy of the repository `dir` belongs
 * to: [{ dir, branch, head, detached, bare, locked, prunable, current, main }].
 * Git is the only record: this is `git worktree list --porcelain`, with
 * `prunable` worked out from the folder when the git is older than 2.31.
 */

import { existsSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { git, repoPaths } from './run.js';

const real = (p) => { try { return realpathSync.native(p); } catch { return resolve(p); } };

/** Parse `git worktree list --porcelain` (one blank line between entries). */
export function parseWorktreeList(raw) {
  const out = [];
  let cur = null;
  for (const line of String(raw || '').split(/\r?\n/)) {
    if (!line) { if (cur) out.push(cur); cur = null; continue; }
    const sp = line.indexOf(' ');
    const key = sp < 0 ? line : line.slice(0, sp);
    const val = sp < 0 ? '' : line.slice(sp + 1);
    if (key === 'worktree') { if (cur) out.push(cur); cur = { dir: val, branch: null, head: null, detached: false, bare: false, locked: false, prunable: false }; continue; }
    if (!cur) continue;
    if (key === 'HEAD') cur.head = val;
    else if (key === 'branch') cur.branch = val.replace(/^refs\/heads\//, '');
    else if (key === 'detached') cur.detached = true;
    else if (key === 'bare') cur.bare = true;
    else if (key === 'locked') { cur.locked = true; if (val) cur.lockReason = val; }
    else if (key === 'prunable') { cur.prunable = true; if (val) cur.prunableReason = val; }
  }
  if (cur) out.push(cur);
  return out;
}

/**
 * Every worktree of the repository `dir` is in, the main one first:
 * [{ dir, branch, head, detached, bare, locked, prunable, current, main }]
 * `current` is the one `dir` is; `main` the main working copy.
 */
export async function listWorktrees(dir, { signal } = {}) {
  const paths = await repoPaths(dir);
  const r = await git(dir, ['worktree', 'list', '--porcelain'], { signal });
  const here = paths.top ? real(paths.top) : null;
  return parseWorktreeList(r.stdout).map((w, i) => {
    let d = existsSync(w.dir) ? real(w.dir) : resolve(w.dir);
    // A submodule's git lists its git dir (in the superproject's modules/) as its main worktree: it is the folder.
    if (i === 0 && d === paths.commonDir && here) d = here;
    return {
      ...w,
      dir: d,
      prunable: w.prunable || (!w.bare && !existsSync(w.dir)),
      current: here !== null && d === here,
      main: i === 0,
    };
  });
}
