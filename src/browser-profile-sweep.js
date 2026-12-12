/**
 * browser-profile-sweep.js — profile folders the server's browser left behind.
 *
 * The headless browser (browser-headless.js) keeps its profile in a folder of
 * its own in the temp folder, `crundi-chrome-XXXXXX`, and removes it when it
 * stops. A server that is killed, or that crashed, leaves the folder there,
 * some 40 MB each, and nothing ever took it: two dozen had piled up on one
 * machine. So before the browser starts, the folders no browser is using any
 * more are removed.
 *
 * The temp folder is SHARED: another Crundi on the same machine (a dev one
 * beside the live one, a test) has its profile there under the same name,
 * and removing the profile of a browser that is running breaks it. A folder
 * is therefore taken only when all of this holds:
 *
 *   - it is a real folder (not a link) named crundi-chrome-*, and ours (the
 *     same user);
 *   - it is not fresh: nothing about it changed in the last MIN_AGE_MS. A
 *     Crundi makes its folder a moment before its Chrome is up, and until
 *     then no process names it;
 *   - no running process has it in its command line. Chrome and every one of
 *     its helpers carry --user-data-dir=<folder>;
 *   - Chrome's own lock in it (SingletonLock, a link named "host-pid") does
 *     not name a process that is alive on this machine, nor another machine.
 *
 * When the running processes cannot be listed, nothing is removed. That is
 * also why this does something on Linux only (/proc): on Windows and macOS
 * the sweep is a no-op, and a profile left by a crash stays until the temp
 * folder is cleaned.
 *
 * With a profile goes the one other thing its Chrome left in the temp folder:
 * the folder of its singleton socket, `org.chromium.Chromium.XXXXXX`, which
 * the profile's SingletonSocket link points at. Only that one, found through
 * the link of a profile that is being removed: other programs make folders
 * of that name too, and one nothing of ours points at is not ours to judge.
 *
 * sweepStaleProfiles() takes the folder to look in and the in-use probe, so
 * its test (scripts/test-browser-profile-sweep.mjs) never touches the real
 * temp folder. It never throws: a folder that cannot be removed is reported
 * and left, and the browser starts all the same.
 */
import { readdirSync, lstatSync, readlinkSync, readFileSync, rmSync, existsSync, realpathSync } from 'node:fs';
import os from 'node:os';
import { join, dirname, basename } from 'node:path';

export const PROFILE_PREFIX = 'crundi-chrome-';
/** A folder that changed more recently than this is never taken. */
export const MIN_AGE_MS = 15 * 60 * 1000;
/** At most this many folders are looked at in one sweep (the rest wait for the next start). */
const MAX_PER_SWEEP = 200;

/**
 * Who holds Chrome's lock on a profile: { host, pid } read from the
 * SingletonLock link ("host-pid"), null when there is no lock.
 */
export function lockOwner(dir) {
  let target = '';
  try { target = readlinkSync(join(dir, 'SingletonLock')); } catch { return null; }
  const m = /^(.*)-(\d+)$/.exec(target);
  return m ? { host: m[1], pid: Number(m[2]) } : { host: '', pid: 0 };
}

/**
 * The folder a profile's Chrome keeps its singleton socket in, when that is
 * one of Chrome's own in the temp folder (`<tmp>/org.chromium.Chromium.XXXXXX`,
 * where the profile's SingletonSocket link points); '' when the profile has
 * no such link, or it points anywhere else.
 */
export function socketDirOf(profile, tmp = os.tmpdir()) {
  let target = '';
  try { target = readlinkSync(join(profile, 'SingletonSocket')); } catch { return ''; }
  const dir = dirname(target);
  let real = tmp;
  try { real = realpathSync(tmp); } catch { /* as given */ }
  if (basename(target) !== 'SingletonSocket' || !/^org\.chromium\.Chromium\.[A-Za-z0-9]+$/.test(basename(dir))) return '';
  return dirname(dir) === tmp || dirname(dir) === real ? dir : '';
}

/**
 * Remove such a folder (see socketDirOf): only a real folder of ours, of
 * that name, that holds nothing but Chrome's singleton socket and cookie. Returns true when
 * it is gone. Never throws.
 */
export function removeSocketDir(dir, uid = typeof process.getuid === 'function' ? process.getuid() : null) {
  if (!dir || !/^org\.chromium\.Chromium\.[A-Za-z0-9]+$/.test(basename(dir))) return false;
  try {
    const st = lstatSync(dir);
    if (!st.isDirectory() || (uid != null && st.uid !== uid)) return false;
    const names = readdirSync(dir);
    if (names.some((n) => n !== 'SingletonSocket' && n !== 'SingletonCookie')) return false;
    rmSync(dir, { recursive: true, force: true });
    return !existsSync(dir);
  } catch { return false; }
}

/** Is a process with that id running on this machine (ours or anyone's)? */
export function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (err) { return err.code === 'EPERM'; }
}

/**
 * The command line of every running process, as its list of arguments, or
 * null when they cannot be listed (not Linux, /proc not there).
 */
export function commandLines(procDir = '/proc') {
  let pids = [];
  try { pids = readdirSync(procDir).filter((n) => /^\d+$/.test(n)); } catch { return null; }
  if (!pids.length) return null;
  const out = [];
  for (const pid of pids) {
    // (One that has gone meanwhile, or is not ours to read, names no folder of ours.)
    try { const args = readFileSync(join(procDir, pid, 'cmdline'), 'utf8').split('\0'); if (args.length > 1 || args[0]) out.push(args); } catch { /* gone */ }
  }
  return out;
}

/**
 * Does this argument name that folder, or something inside it? Never a
 * folder whose name only starts the same: what follows the path must not be
 * more of a name. (Chrome's helper processes rewrite their command line into
 * ONE string, arguments joined by spaces, so a space ends the path too.)
 */
function names(arg, dir) {
  for (let from = 0; ;) {
    const i = arg.indexOf(dir, from);
    if (i < 0) return false;
    const next = arg[i + dir.length];
    if (next === undefined || !/[A-Za-z0-9._-]/.test(next)) return true;
    from = i + 1;
  }
}

/**
 * The in-use probe: a function of a profile folder that answers '' when
 * nothing is using it, else why it is kept. The running processes are listed
 * once, when the first folder asks.
 */
export function makeProbe({ procDir = '/proc', host = os.hostname() } = {}) {
  let lines;
  return function inUse(dir) {
    if (lines === undefined) lines = commandLines(procDir);
    if (lines === null) return 'the running processes cannot be listed here';
    let real = dir;
    try { real = realpathSync(dir); } catch { /* as given */ }
    for (const args of lines) {
      if (args.some((a) => names(a, dir) || (real !== dir && names(a, real)))) return 'a running process is using it';
    }
    const lock = lockOwner(dir);
    if (lock) {
      if (lock.host && lock.host !== host) return `a browser on another machine (${lock.host}) holds its lock`;
      if (pidAlive(lock.pid)) return `process ${lock.pid} holds its lock`;
    }
    return '';
  };
}

/**
 * Remove the stale profile folders in `dir`.
 *
 *   dir       the folder to look in (the temp folder)
 *   inUse     (path) -> '' | why it is in use; default: makeProbe()
 *   minAgeMs  a folder changed more recently than this is kept
 *   keep      paths never taken (the caller's own)
 *   dryRun    say what would be removed, remove nothing
 *
 * Returns { removed: [names], kept: [{ name, why }], failed: [{ name, error }] }
 * (and `skipped`, why nothing was looked at). Never throws.
 */
export function sweepStaleProfiles({
  dir = os.tmpdir(), inUse = null, minAgeMs = MIN_AGE_MS, now = Date.now(), keep = [], dryRun = false,
  platform = process.platform, uid = typeof process.getuid === 'function' ? process.getuid() : null,
  remove = (p) => rmSync(p, { recursive: true, force: true }),
} = {}) {
  const out = { removed: [], kept: [], failed: [] };
  try {
    // Only where the running processes can be asked (see the top of this file).
    if (!inUse && platform !== 'linux') return { ...out, skipped: 'only done on Linux' };
    const probe = inUse || makeProbe();
    let found = [];
    try { found = readdirSync(dir).filter((n) => n.startsWith(PROFILE_PREFIX)).sort(); } catch (err) { return { ...out, skipped: `cannot read ${dir}: ${err.code || err.message}` }; }
    for (const name of found.slice(0, MAX_PER_SWEEP)) {
      const path = join(dir, name);
      if (keep.includes(path)) continue;
      let st = null;
      try { st = lstatSync(path); } catch { continue; }
      // A file or a link of that name is no profile of ours.
      if (!st.isDirectory()) continue;
      if (uid != null && st.uid !== uid) { out.kept.push({ name, why: 'it is another user\'s' }); continue; }
      const age = now - Math.max(st.mtimeMs || 0, st.ctimeMs || 0, st.birthtimeMs || 0);
      if (age < minAgeMs) { out.kept.push({ name, why: 'it is fresh: a browser may be about to start in it' }); continue; }
      let why = '';
      try { why = probe(path) || ''; } catch { why = 'it could not be told whether it is in use'; }
      if (why) { out.kept.push({ name, why }); continue; }
      if (dryRun) { out.removed.push(name); continue; }
      // (Read before the profile goes: the link is in it.)
      const socket = socketDirOf(path, dir);
      try {
        remove(path);
        if (existsSync(path)) throw new Error('it is still there');
        out.removed.push(name);
        removeSocketDir(socket, uid);
      } catch (err) { out.failed.push({ name, error: err.code || err.message }); }
    }
  } catch (err) { out.failed.push({ name: '', error: err.message }); }
  return out;
}

/** One line for the log about a sweep that did something, '' for one that did nothing. */
export function sweepLine(r, dir = os.tmpdir()) {
  if (!r || (!r.removed.length && !r.failed.length)) return '';
  const parts = [];
  if (r.removed.length) parts.push(`removed ${r.removed.length} profile folder${r.removed.length === 1 ? '' : 's'} no browser is using any more from ${dir} (${r.removed.join(', ')})`);
  if (r.failed.length) parts.push(`could not remove ${r.failed.map((f) => `${f.name}: ${f.error}`).join('; ')}`);
  return `[browser] ${parts.join('; ')}`;
}
