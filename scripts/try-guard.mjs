/**
 * The owner's try keeps everything inside its own folder (Director's decision 17): the seeds
 * (scripts/seed-factory-try.mjs, scripts/seed-widgets.mjs) write only there, never into a real
 * project. A try's folder is the parent of its data folder (owner-try.sh: <try>/devdata and
 * <try>/devproj), or TRY_DIR when it is set.
 *
 * An alias that names a folder under PROJECTS_DIR resolves to that real folder (the server finds
 * the projects there by itself): with "crundi" the seeds once wrote into ~/projects/crundi. So the
 * project's folder, given or found, must be inside the try.
 */
import { realpathSync } from 'node:fs';
import { resolve, dirname, basename, join, sep } from 'node:path';

/** The try's own folder for a data folder. */
export function tryRootOf(dataDir) {
  return resolve(process.env.TRY_DIR || dirname(resolve(String(dataDir || ''))));
}

/** Where a path really is: links followed as far as it exists, the rest as written. */
function realOf(path) {
  const p = resolve(String(path || ''));
  try { return realpathSync.native(p); } catch { /* not there yet: its parent's place */ }
  const up = dirname(p);
  return up === p ? p : join(realOf(up), basename(p));
}

/**
 * Is `path` the try's folder or inside it? Links are followed on both sides (a link inside the try
 * may lead to a real project), and Windows paths are the same in any letter case.
 */
export function insideTry(root, path, { platform = process.platform } = {}) {
  const same = (s) => (platform === 'win32' ? s.toLowerCase() : s);
  const r = same(realOf(root)), p = same(realOf(path));
  return p === r || p.startsWith(r.endsWith(sep) ? r : r + sep);
}

/**
 * The reason a project folder is refused, or ''. `found` says the folder came from the project
 * already known under that alias, not from the folder given.
 */
export function outsideTry(root, project, folder, { found = false } = {}) {
  if (!folder || insideTry(root, folder)) return '';
  return found
    ? `The project "${project}" is ${resolve(folder)}, outside this try's folder ${root}: seeds write only inside the try. Give the try a project alias of its own (one that is not a folder under the projects folder).`
    : `The project folder ${resolve(folder)} is outside this try's folder ${root}: seeds write only inside the try.`;
}
