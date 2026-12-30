/**
 * paths.js — where Crundi keeps its files, without loading anything else.
 *
 * config.js loads the .env and builds the full config; restore-apply.js has to
 * know the same locations *before* that happens (it may be about to replace
 * the .env), so the rules live here and both use them.
 */

import { join, dirname, resolve, posix, win32 } from 'node:path';
import { existsSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
// First: --dev becomes CRUNDI_DEV=1 before anything reads it.
import './dev-mode.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pathFor = (platform) => (platform === 'win32' ? win32 : posix);

/** The installed server's app folder on a platform (defaultAppDir: this one). */
export function appDirFor({ platform = process.platform, env = process.env, home = homedir() } = {}) {
  const P = pathFor(platform);
  if (platform === 'win32') return P.join(env.APPDATA || P.join(home, 'AppData', 'Roaming'), 'Crundi');
  if (platform === 'darwin') return P.join(home, 'Library', 'Application Support', 'Crundi');
  return P.join(env.XDG_CONFIG_HOME || P.join(home, '.config'), 'crundi');
}

/** Platform-specific app data directory. */
export function defaultAppDir() { return appDirFor(); }

/** A dev instance: --dev or CRUNDI_DEV=1 (index.js reads the same two). */
const isDev = () => process.env.CRUNDI_DEV === '1' || process.argv.includes('--dev');

/**
 * .env: DOTENV_PATH > <appDir>/.env > <projectRoot>/.env.
 *
 * A dev instance never reads a .env in a live place (livePlaces below): with
 * the installed server's or the PC client's Telegram token a dev start takes
 * the live bot, and both PC clients start their live server with DOTENV_PATH
 * naming their own, which a live server before this release handed on to its
 * chats. It reads the file DOTENV_PATH names anywhere else, there or not, or
 * the checkout's own. devEnvLeftOut says when DOTENV_PATH was left out.
 */
export function envCandidates(appDir = defaultAppDir()) {
  const own = join(__dirname, '..', '.env');
  if (isDev()) return [devEnvLeftOut(appDir) ? own : (process.env.DOTENV_PATH || own)];
  return [process.env.DOTENV_PATH, join(appDir, '.env'), own].filter(Boolean);
}

/** In dev: the DOTENV_PATH left out because it is in a live place, else ''. */
export function devEnvLeftOut(appDir = defaultAppDir()) {
  const given = process.env.DOTENV_PATH || '';
  return isDev() && given && liveRootOf(given, { appDir }) ? given : '';
}

export function resolveEnvPath(appDir = defaultAppDir()) {
  const c = envCandidates(appDir);
  return c.find(p => existsSync(p)) || c[0];
}

/** The installed server's data folder when nothing names another. */
export function liveDataDir(appDir = defaultAppDir(), platform = process.platform) { return pathFor(platform).join(appDir, 'data'); }

/** A dev instance's own data folder when it is given none (owner, 30 Dec). */
export function devDataDir(appDir = defaultAppDir(), platform = process.platform) { return pathFor(platform).join(appDir, 'dev-data'); }

/**
 * A path as the disk has it: links followed (as far as it exists), letter case
 * aside on Windows. For another platform's paths (the unit checks) only
 * normalised, as the disk here cannot say.
 */
function realish(p, platform = process.platform) {
  const P = pathFor(platform);
  let full = P.resolve(p);
  if (platform === process.platform) {
    const rest = [];
    // The deepest part that exists, made real; what is not there yet is added back as written.
    for (;;) {
      try { full = join(realpathSync.native(full), ...rest); break; } catch { /* not there (yet) */ }
      const up = dirname(full);
      if (up === full) break;
      rest.unshift(full.slice(up.length).replace(/^[\\/]+/, ''));
      full = up;
    }
  }
  return platform === 'win32' ? full.toLowerCase() : full;
}

/** Is p that folder, or inside it? */
export function sameOrInside(p, dir, platform = process.platform) {
  const a = realish(p, platform), b = realish(dir, platform);
  const sep = platform === 'win32' ? '\\' : '/';
  return a === b || a.startsWith(b.endsWith(sep) ? b : b + sep);
}

/**
 * The live places: where an installed Crundi keeps its .env and data. A dev
 * instance never reads or writes there (review F1, phase 3).
 *
 *   - the app folder, <appDir> (its .env, its data, its restore);
 *   - the installed PC client's own folder, Electron (app/main.js, packaged)
 *     and native (native-v2 local/mod.rs, bundled), whose live server it
 *     starts with DOTENV_PATH and DATA_DIR in it:
 *       Linux:   <XDG_CONFIG_HOME or ~/.config>/crundi-desktop
 *       Windows: <APPDATA>\Crundi (the app folder itself)
 *       macOS:   ~/Library/Application Support/Crundi (the same)
 *     each also at its usual place when XDG_CONFIG_HOME or APPDATA names
 *     another, as a shell may set them otherwise than the live server had.
 *
 * Not live: <appDir>/dev-data and <appDir>/dev-data-app (liveRootOf), the PC
 * clients run from their source (the checkout; native: "Crundi Client"), and
 * anything else.
 */
export function livePlaces({ platform = process.platform, env = process.env, home = homedir(), appDir = appDirFor({ platform, env, home }) } = {}) {
  const P = pathFor(platform);
  const roots = [appDir];
  if (platform === 'win32') for (const base of [env.APPDATA, P.join(home, 'AppData', 'Roaming')]) { if (base) roots.push(P.join(base, 'Crundi')); }
  else if (platform === 'darwin') roots.push(P.join(home, 'Library', 'Application Support', 'Crundi'));
  else for (const base of [env.XDG_CONFIG_HOME, P.join(home, '.config')]) { if (base) roots.push(P.join(base, 'crundi'), P.join(base, 'crundi-desktop')); }
  const seen = new Set();
  return roots.filter((r) => { const k = realish(r, platform); if (seen.has(k)) return false; seen.add(k); return true; });
}

/** The live place p is in (livePlaces), or '' when it is in none. Links and letter case as realish. */
export function liveRootOf(p, { platform = process.platform, env = process.env, home = homedir(), appDir = appDirFor({ platform, env, home }) } = {}) {
  if (!p) return '';
  const dev = devDataDir(appDir, platform);
  if (sameOrInside(p, dev, platform) || sameOrInside(p, dev + '-app', platform)) return '';
  return livePlaces({ platform, env, home, appDir }).find((r) => sameOrInside(p, r, platform)) || '';
}

/**
 * The data folder in force: decided here, and only here, for config.js and
 * restore-apply.js (and through them backup.js), so a dev start never applies
 * or uses up a restore of the live server and never writes into its data.
 *
 *   fromEnv:  DATA_DIR as the environment gave it, before any .env is read
 *   fromFile: DATA_DIR in this instance's own .env
 *
 * The installed server: fromEnv, else fromFile, else <appDir>/data, as always.
 *
 * A dev instance (owner, 30 Dec; review F1): fromEnv, else fromFile, else its
 * own <appDir>/dev-data, but a DATA_DIR in a live place (livePlaces) does not
 * count, however it was named: it was handed on by a live server (a shell or a
 * chat of it, or a PC client's), or copied from its .env. `leftOut` lists what
 * was left out, for the log. Any other DATA_DIR is used as given, there or
 * not: a test's, a try's (scripts/owner-try.sh, dev-isolated.sh).
 *
 * Returns { dir, leftOut: [{ from: 'environment' | '.env', dir }] }.
 */
export function resolveDataDir({ appDir = defaultAppDir(), fromEnv = process.env.DATA_DIR || '', fromFile = '', dev = isDev(), platform = process.platform } = {}) {
  if (!dev) return { dir: fromEnv || fromFile || liveDataDir(appDir, platform), leftOut: [] };
  const leftOut = [];
  const take = (dir, from) => {
    if (!dir) return '';
    if (liveRootOf(dir, { appDir, platform })) { leftOut.push({ from, dir }); return ''; }
    return dir;
  };
  return { dir: take(fromEnv, 'environment') || take(fromFile, '.env') || devDataDir(appDir, platform), leftOut };
}

/**
 * Where an instance keeps its restore: the staged backup, its scratch folder,
 * the copies of what a restore replaced and the result. The installed server
 * keeps them in <appDir>. A dev instance keeps them beside its own data, so a
 * dev start never applies (and uses up) a restore the installed server staged,
 * and one staged from a dev server never lands in the live folder.
 *
 * dataDir: the data folder in force (resolveDataDir). restore-apply.js runs
 * before the .env is read, so it reads the DATA_DIR written there itself.
 */
export function restoreHome(appDir = defaultAppDir(), dataDir = resolveDataDir({ appDir }).dir) {
  if (!isDev()) return appDir;
  return resolve(dataDir) + '-app';
}
