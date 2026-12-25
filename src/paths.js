/**
 * paths.js — where Crundi keeps its files, without loading anything else.
 *
 * config.js loads the .env and builds the full config; restore-apply.js has to
 * know the same locations *before* that happens (it may be about to replace
 * the .env), so the rules live here and both use them.
 */

import { join, dirname, resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';

const __dirname = dirname(fileURLToPath(import.meta.url));

/** Platform-specific app data directory. */
export function defaultAppDir() {
  const home = homedir();
  if (process.platform === 'win32') return join(process.env.APPDATA || join(home, 'AppData', 'Roaming'), 'Crundi');
  if (process.platform === 'darwin') return join(home, 'Library', 'Application Support', 'Crundi');
  return join(process.env.XDG_CONFIG_HOME || join(home, '.config'), 'crundi');
}

/** A dev instance: --dev or CRUNDI_DEV=1 (index.js reads the same two). */
const isDev = () => process.env.CRUNDI_DEV === '1' || process.argv.includes('--dev');

/**
 * .env: DOTENV_PATH > <appDir>/.env > <projectRoot>/.env.
 *
 * A dev instance never falls back to <appDir>/.env: that is the installed
 * server's, and with its Telegram token a dev start takes the live bot. It
 * reads the file DOTENV_PATH names, there or not, or the checkout's own.
 */
export function envCandidates(appDir = defaultAppDir()) {
  const own = join(__dirname, '..', '.env');
  if (isDev()) return [process.env.DOTENV_PATH || own];
  return [process.env.DOTENV_PATH, join(appDir, '.env'), own].filter(Boolean);
}

export function resolveEnvPath(appDir = defaultAppDir()) {
  const c = envCandidates(appDir);
  return c.find(p => existsSync(p)) || c[0];
}

/**
 * Where an instance keeps its restore: the staged backup, its scratch folder,
 * the copies of what a restore replaced and the result. The installed server
 * keeps them in <appDir>. A dev instance keeps them beside its own data, so a
 * dev start never applies (and uses up) a restore the installed server staged,
 * and one staged from a dev server never lands in the live folder.
 *
 * dataDir: the DATA_DIR in force. restore-apply.js runs before the .env is
 * read, so it passes the one written there.
 */
export function restoreHome(appDir = defaultAppDir(), dataDir = process.env.DATA_DIR) {
  if (!isDev()) return appDir;
  return dataDir ? resolve(dataDir) + '-app' : join(appDir, 'dev-app');
}
