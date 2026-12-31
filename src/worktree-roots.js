/**
 * worktree-roots.js — the folders worktrees live in, as one list.
 *
 * Who made a worktree is worked out from where it lives, never stored
 * (docs/worktrees.md): a factory run, a collaborator, a chat on a worker PC,
 * Crundi itself (the menu and the MCP tools), or a person by hand (anywhere
 * else). The same list is what discovery skips (git-routes.js), and what a
 * collaborator's chat, service, terminal and git never see (collab-sandbox.js,
 * access-policy.js, services.js, webapp.js hideFromCollaborators).
 */

import { join, resolve, relative, isAbsolute, sep } from 'node:path';
import { homedir } from 'node:os';
import { realpathSync } from 'node:fs';

export const factoryWorktreesRoot = (h = homedir()) => process.env.FACTORY_WORKTREES_DIR || join(h, 'crundi-factory-worktrees');
export const collabWorktreesRoot = (h = homedir()) => process.env.COLLAB_WORKTREES_DIR || join(h, 'crundi-worktrees');
/** Crundi's own, from the menu or MCP: outside PROJECTS_DIR, so none is ever found as a project. */
export const projectWorktreesRoot = (h = homedir()) => process.env.PROJECT_WORKTREES_DIR || join(h, 'crundi-project-worktrees');
export const workerWorktreesRoot = (dataDir) => (dataDir ? join(dataDir, 'workers', 'worktrees') : null);
/** Collaborators' worktrees before COLLAB_WORKTREES_DIR. */
export const legacyCollabRoot = (dataDir) => (dataDir ? join(dataDir, 'worktrees') : null);

/** Every root, in the order discovery has always had them. */
export function worktreeRoots(dataDir, h = homedir()) {
  return [
    factoryWorktreesRoot(h),
    collabWorktreesRoot(h),
    workerWorktreesRoot(dataDir),
    projectWorktreesRoot(h),
    legacyCollabRoot(dataDir),
  ].filter(Boolean);
}

/** Every root with its kind, the deeper first where one is inside another (a worker's inside the data folder). */
export function rootsWithKind(dataDir, h = homedir()) {
  return [
    { kind: 'worker', dir: workerWorktreesRoot(dataDir) },
    { kind: 'collaborator', dir: legacyCollabRoot(dataDir) },
    { kind: 'factory', dir: factoryWorktreesRoot(h) },
    { kind: 'collaborator', dir: collabWorktreesRoot(h) },
    { kind: 'crundi', dir: projectWorktreesRoot(h) },
  ].filter((r) => r.dir);
}

const real = (p) => { try { return realpathSync.native(p); } catch { return resolve(p); } };
const norm = (p) => (process.platform === 'win32' ? real(p).toLowerCase() : real(p));

/** Is `p` the folder `root` or inside it? Real paths, letter case aside on Windows. */
export function isInside(root, p) {
  const r = relative(norm(root), norm(p));
  return r === '' || (!!r && r !== '..' && !r.startsWith('..' + sep) && !isAbsolute(r));
}

/**
 * The kind of a worktree folder and the parts of its path under its root:
 * { kind: 'factory'|'collaborator'|'worker'|'crundi'|'hand', parts: [..] }.
 */
export function kindOfDir(dir, dataDir, h = homedir()) {
  for (const r of rootsWithKind(dataDir, h)) {
    if (!isInside(r.dir, dir)) continue;
    const rel = relative(norm(r.dir), norm(dir));
    return { kind: r.kind, root: r.dir, parts: rel ? rel.split(sep) : [] };
  }
  return { kind: 'hand', root: null, parts: [] };
}

/**
 * What a collaborator's git, services and chats are kept out of: the projects, every worktree root, the
 * collaborators' caches and Crundi's data. The home is hidden whole by each sandbox already; these may be elsewhere.
 */
export function collaboratorHidden({ projectsDir = '', dataDir = '', cacheRoot = '' } = {}, h = homedir()) {
  return [...new Set([projectsDir, ...worktreeRoots(dataDir, h), cacheRoot, dataDir].filter(Boolean))];
}
