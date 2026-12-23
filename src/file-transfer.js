// Moving and copying files and folders for the Files tab.
//
// The caller has already decided the paths are ones this person may touch
// (see the route in webapp.js). What is decided here is what is safe to do to
// a disk: nothing is ever overwritten, a folder never goes inside itself, and
// one bad item does not leave the others half done without saying so.

import { existsSync, statSync, lstatSync, realpathSync, renameSync, cpSync, rmSync, mkdirSync } from 'node:fs';
import { resolve, dirname, basename, extname, join, sep } from 'node:path';

/** A name that is free in `dir`: "a.txt", then "a (2).txt", "a (3).txt"... */
export function freeName(dir, name) {
  if (!existsSync(join(dir, name))) return name;
  // A dotfile (".env") is all name and no extension.
  const ext = name.startsWith('.') && name.indexOf('.', 1) < 0 ? '' : extname(name);
  const stem = ext ? name.slice(0, -ext.length) : name;
  for (let n = 2; n < 10000; n++) {
    const cand = `${stem} (${n})${ext}`;
    if (!existsSync(join(dir, cand))) return cand;
  }
  throw new Error(`Too many copies of ${name} in that folder`);
}

const isDir = (p) => { try { return statSync(p).isDirectory(); } catch { return false; } };

/**
 * The folder to show when the one asked for is gone (Claude deleted it, a
 * branch switch removed it): the project's folder, and if even that is
 * missing, the nearest folder above it that exists.
 *
 * `confined` is a collaborator held to their own worktree. For them the walk
 * upwards does not happen at all: their root or nothing, so a missing
 * worktree can never turn into a look at the folders above it.
 *
 * @returns {string|null} the folder to list, or null if there is none to offer
 */
export function listableDir(wanted, root, confined) {
  const want = resolve(String(wanted || root || ''));
  if (isDir(want)) return want;
  let cur = resolve(String(root || ''));
  if (isDir(cur)) return cur;
  if (confined) return null;
  for (let i = 0; i < 64; i++) {
    const up = dirname(cur);
    if (up === cur) break;
    cur = up;
    if (isDir(cur)) return cur;
  }
  return null;
}

const inside = (child, parent) => child === parent || child.startsWith(parent + sep);

/**
 * Whether a path is inside `root` on the disk, links followed: `../..` and a link that points outside are both out.
 * What does not exist yet counts by the nearest folder above it that does; a link that points at nothing is out, for
 * writing to it would make its target. `link`: the item itself is what is moved, renamed or deleted, so only the
 * folder it is in is followed.
 */
export function insideReal(root, path, { link = false } = {}) {
  let base; try { base = realpathSync(resolve(root)); } catch { return false; }
  const full = resolve(path);
  if (!inside(full, resolve(root)) && !inside(full, base)) return false;
  if (full === resolve(root) || full === base) return true;
  let cur = link ? dirname(full) : full;
  for (;;) {
    let there = null; try { there = lstatSync(cur); } catch { /* not there yet: its folder decides */ }
    if (there) { try { return inside(realpathSync(cur), base); } catch { return false; } }
    const up = dirname(cur);
    if (up === cur) return false;
    cur = up;
  }
}

/** A name git takes for .git: any case, and Windows drops trailing dots and spaces (".git." and ".GIT " are .git). */
const isGitName = (n) => String(n).replace(/[. ]+$/, '').toLowerCase() === '.git';
const partsUnder = (root, full) => {
  const r = resolve(root), f = resolve(full);
  if (f === r) return [];
  if (!f.startsWith(r.endsWith(sep) ? r : r + sep)) return null;
  return f.slice(r.length).split(/[\\/]+/).filter(Boolean);
};

/**
 * Whether a path is a .git, or leads into one, under `root` (F182): by its own name, in any case, and by where
 * it really is on the disk (a link to .git, or a folder of links). `link`: the item itself is what is renamed,
 * moved or deleted, so a link is judged by its own name and the real folder it is in. A collaborator may never
 * write, upload, rename, move or delete such a path: their worktree's .git file is what keeps git in their branch.
 */
export function gitTarget(root, path, { link = false } = {}) {
  const asked = partsUnder(root, path);
  if (asked === null) return true;
  if (asked.some(isGitName)) return true;
  let base; try { base = realpathSync(resolve(root)); } catch { return true; }
  // The nearest part that is there, followed; the parts below it are names still to be made.
  let cur = resolve(path); const rest = [];
  if (link) { rest.unshift(basename(cur)); cur = dirname(cur); }
  for (;;) {
    let st = null; try { st = lstatSync(cur); } catch { /* not there yet */ }
    if (st) break;
    const up = dirname(cur);
    if (up === cur) return true;
    rest.unshift(basename(cur)); cur = up;
  }
  let real; try { real = realpathSync(cur); } catch { return true; }
  const parts = partsUnder(base, join(real, ...rest));
  return parts === null || parts.some(isGitName);
}

/**
 * @param {{sources:string[], destDir:string, op:'copy'|'move', protect?:string[]}} o
 *   protect: paths that may not be moved (the project's root).
 * @returns {{ok:boolean, done:Array<{from:string,to:string,name:string,renamed:boolean}>, failed:Array<{from:string,error:string}>, error?:string}}
 */
export function transfer({ sources, destDir, op, protect = [] }) {
  const done = [], failed = [];
  if (op !== 'copy' && op !== 'move') return { ok: false, done, failed, error: 'Unknown operation' };
  const dest = resolve(String(destDir || ''));
  let dst; try { dst = statSync(dest); } catch { dst = null; }
  if (!dst || !dst.isDirectory()) return { ok: false, done, failed, error: 'The destination is not a folder' };
  const list = [...new Set((Array.isArray(sources) ? sources : []).map((s) => resolve(String(s || ''))))].filter(Boolean);
  if (!list.length) return { ok: false, done, failed, error: 'Nothing to ' + op };
  const guarded = protect.map((p) => resolve(p));

  for (const src of list) {
    const fail = (error) => failed.push({ from: src, error });
    let st; try { st = lstatSync(src); } catch { st = null; }
    if (!st) { fail('No longer there'); continue; }
    if (op === 'move' && guarded.includes(src)) { fail('This folder cannot be moved'); continue; }
    if (st.isDirectory() && inside(dest, src)) { fail(`A folder cannot be ${op === 'move' ? 'moved' : 'copied'} into itself`); continue; }
    if (op === 'move' && dirname(src) === dest) { fail('Already in that folder'); continue; }
    try {
      const name = freeName(dest, basename(src));
      const to = join(dest, name);
      if (op === 'copy') {
        cpSync(src, to, { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true });
      } else {
        try { renameSync(src, to); }
        catch (err) {
          // Another disk: a rename cannot cross it, so copy and then remove.
          if (err.code !== 'EXDEV') throw err;
          cpSync(src, to, { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true });
          rmSync(src, { recursive: true, force: true });
        }
      }
      done.push({ from: src, to, name, renamed: name !== basename(src) });
    } catch (err) { fail(String(err.message || err)); }
  }
  return { ok: done.length > 0, done, failed, ...(done.length ? {} : { error: failed[0] ? failed[0].error : 'Nothing was done' }) };
}

/** Why this cannot be the name of a file or folder, or '' when it can. */
export function badName(name) {
  const n = String(name ?? '');
  if (!n.trim()) return 'Enter a name';
  if (n.includes('/') || n.includes('\\')) return 'A name cannot contain / or \\';
  if (n === '.' || n === '..' || n.includes('\0')) return 'That name is not allowed';
  return '';
}

const taken = (name) => ({ ok: false, status: 409, error: '“' + name + '” already exists' });
const there = (p) => { try { return lstatSync(p); } catch { return null; } };

/** A new, empty folder. Never touches anything already there. */
export function makeFolder(dir, name) {
  const why = badName(name);
  if (why) return { ok: false, status: 400, error: why };
  if (!isDir(dir)) return { ok: false, status: 404, error: 'Folder not found' };
  const to = join(dir, String(name));
  try { mkdirSync(to); return { ok: true, path: to }; }
  catch (err) { return err.code === 'EEXIST' ? taken(name) : { ok: false, error: String(err.message || err) }; }
}

/**
 * Give a file or folder another name in its own folder. A taken name is refused, never replaced; only a change of
 * capitals may meet itself (a disk that ignores case says the new name is there: it is the same file).
 * protect: paths that may not be renamed (the project's root).
 */
export function renameItem(src, name, { protect = [] } = {}) {
  const why = badName(name);
  if (why) return { ok: false, status: 400, error: why };
  const from = resolve(String(src || '')), to = join(dirname(from), String(name));
  if (protect.map((p) => resolve(p)).includes(from)) return { ok: false, status: 403, error: 'This folder cannot be renamed' };
  const st = there(from);
  if (!st) return { ok: false, status: 404, error: 'No longer there' };
  if (to === from) return { ok: true, path: from };
  const at = there(to);
  if (at && !(at.ino === st.ino && at.dev === st.dev && to.toLowerCase() === from.toLowerCase())) return taken(name);
  try { renameSync(from, to); return { ok: true, path: to }; }
  catch (err) { return { ok: false, error: String(err.message || err) }; }
}
