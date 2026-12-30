import dotenv from 'dotenv';
import { join, dirname } from 'path';
import { existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { homedir } from 'os';
import { readFileSync } from 'fs';
import { defaultAppDir, resolveEnvPath, resolveDataDir, devEnvLeftOut } from './paths.js';
import { isDev } from './dev-mode.js';
import { dropInherited } from './own-env.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

// ─── Platform-specific app data directory ───
// Crundi uses its own data dir, separate from the old "Claude Telegram Bot" app.
// Electron overrides these via DOTENV_PATH / DATA_DIR env vars. The rules are
// in paths.js, shared with restore-apply.js.
const appDir = defaultAppDir();

export const envPath = resolveEnvPath(appDir);
// Dev: a DOTENV_PATH in a live place is not read (paths.js envCandidates).
const envPathLeftOut = devEnvLeftOut(appDir);
// A dev instance takes its secrets and its domain only from its own .env: the
// ones in the environment were handed on by whatever started it (a shell or a
// chat of the live server carries the live Telegram token). own-env.js.
const devLeftOut = isDev ? dropInherited() : [];
// DATA_DIR as the environment gave it, before the .env adds its own.
const envDataDir = process.env.DATA_DIR || '';
dotenv.config({ path: envPath });
let fileVars = {};
try { fileVars = existsSync(envPath) ? dotenv.parse(readFileSync(envPath)) : {}; } catch { /* as if empty */ }

function required(key) {
  const val = process.env[key];
  if (!val) {
    console.error(`Missing required env var: ${key}`);
    console.error('Copy .env.example to .env and fill in the values.');
    process.exit(1);
  }
  return val;
}

// ─── Login methods ───
//
// Two ways in: Telegram, or a password with a TOTP code. Either is enough, and
// both can be on. Which are ACTIVE is decided at runtime in auth-config.js,
// because Settings can turn them on and off without a restart; what lives here
// is only what the environment supplied.
//
// Nothing is required. A brand-new install has no method configured and no way
// to configure one if it refuses to boot, so it starts open and says so — see
// the note in auth-config.js for how narrowly that is drawn.
const telegramConfigured = !!(process.env.TELEGRAM_BOT_TOKEN && process.env.ALLOWED_USERNAME);
const passwordConfigured = !!(process.env.CRUNDI_PASSWORD_HASH && process.env.CRUNDI_TOTP_SECRET);

// Data dir: DATA_DIR env > the .env's > <appDir>/data. A dev instance: never
// one in a live place; <appDir>/dev-data when given none (paths.js resolveDataDir).
const { dir: dataDir, leftOut: dataDirLeftOut } = resolveDataDir({ appDir, fromEnv: envDataDir, fromFile: fileVars.DATA_DIR || '', dev: isDev });
const projectsDir = process.env.PROJECTS_DIR || '';

// Homepool's base port: its SOCKS5 there, HTTP on the next, blocks up to +99 (homepool.js).
const LIVE_HOMEPOOL = [7480, 7599], DEV_HOMEPOOL_PORT = 7600;
const homepoolAsked = Number(process.env.HOMEPOOL_PORT) || 0;
const homepoolRefused = isDev && homepoolAsked && homepoolAsked <= LIVE_HOMEPOOL[1] && homepoolAsked + 99 >= LIVE_HOMEPOOL[0] ? homepoolAsked : 0;

// Project mode: 'single' if PROJECTS_DIR is set, 'multi' otherwise
const projectMode = projectsDir ? 'single' : 'multi';

export const config = {
  // Telegram: login + notifications. Optional now that password login exists,
  // so these are empty strings rather than a hard exit when absent.
  botToken: process.env.TELEGRAM_BOT_TOKEN || '',
  allowedUsername: process.env.ALLOWED_USERNAME || '',
  telegramConfigured,

  // ─── TLS ───
  // Only for a server reached directly. Behind the Cloudflare tunnel, or any
  // reverse proxy that terminates TLS, leave this off.
  tlsMode: (process.env.TLS_MODE || 'off').toLowerCase(),
  tlsDomain: process.env.TLS_DOMAIN || '',
  tlsEmail: process.env.TLS_EMAIL || '',
  tlsCertPath: process.env.TLS_CERT_PATH || '',
  tlsKeyPath: process.env.TLS_KEY_PATH || '',
  // Let's Encrypt rate-limits issuance hard. Point at staging while you are
  // working out whether the DNS and ports are right.
  tlsStaging: process.env.TLS_STAGING === '1',
  // Also cover *.<domain>, so each forward gets its own hostname. Requires
  // DNS-01, hence the token below.
  tlsWildcard: process.env.TLS_WILDCARD === '1',
  // Scope this to Zone:DNS:Edit on the one zone. It is used to publish a TXT
  // record and nothing else.
  cfDnsToken: process.env.CLOUDFLARE_DNS_TOKEN || '',
  // Where subdomain forwards live, if different from TLS_DOMAIN.
  forwardDomain: process.env.FORWARD_DOMAIN || '',
  // Override the scheme reported for forward URLs. Only needed if the guess is
  // wrong — behind an unusual proxy, say.
  forwardScheme: (process.env.FORWARD_SCHEME || '').toLowerCase(),
  tlsPort: parseInt(process.env.TLS_PORT || '443', 10),
  // Where the ACME challenge is answered. Must be 80: the CA does not follow
  // redirects and will not use another port.
  tlsHttpPort: parseInt(process.env.TLS_HTTP_PORT || '80', 10),
  // Whether they were set at all: in dev neither 443 nor 80 is ever a default (index.js).
  tlsPortSet: !!process.env.TLS_PORT,
  tlsHttpPortSet: !!process.env.TLS_HTTP_PORT,

  // Password + TOTP login.
  passwordConfigured,
  passwordHash: process.env.CRUNDI_PASSWORD_HASH || '',
  totpSecret: process.env.CRUNDI_TOTP_SECRET || '',
  // Shown on the sign-in screen and used as the session's username.
  localUsername: process.env.CRUNDI_USERNAME || process.env.ALLOWED_USERNAME || 'crundi',

  // Bot username — populated at runtime after bot.init()
  botUsername: '',

  // Project mode: 'single' (auto-discover from PROJECTS_DIR) or 'multi' (add individually)
  projectMode,

  // Project root directory for auto-discovery (single mode only)
  projectsDir,

  // Data storage (separate from old app)
  dataDir,

  // App directory (for migration detection)
  appDir,

  // Web server port (default 8888)
  webPort: parseInt(process.env.WEB_PORT || '8888', 10),
  // Where the HTTP server listens ('' : every interface, loopback in dev) and homepool's base port (0: its default).
  // A dev instance: WEB_HOST only from its own .env, as a live server hands
  // on WEB_HOST=0.0.0.0; DEV_WEB_HOST in the environment says it, as
  // DEV_WEB_PORT does the port. Its homepool keeps clear of the live one's
  // ports (7480-7599): a HOMEPOOL_PORT whose range reaches them is refused.
  webHost: isDev ? (process.env.DEV_WEB_HOST || fileVars.WEB_HOST || '') : (process.env.WEB_HOST || ''),
  homepoolPort: isDev && homepoolRefused ? DEV_HOMEPOOL_PORT : homepoolAsked,
  homepoolRefused,

  // Dev: the secrets left out of the inherited environment, and the .env and data folders in a live place it was named and did not take.
  devLeftOut,
  envPathLeftOut,
  dataDirLeftOut,

  // Cloudflare named tunnel (optional — for persistent custom domain)
  tunnelToken: process.env.CLOUDFLARE_TUNNEL_TOKEN || '',
  tunnelUrl: process.env.CLOUDFLARE_TUNNEL_URL || '',
};

// ─── Old app detection (for first-launch import) ───

function oldAppDir() {
  const home = homedir();
  if (process.platform === 'win32') return join(process.env.APPDATA || join(home, 'AppData', 'Roaming'), 'Claude Telegram Bot');
  if (process.platform === 'darwin') return join(home, 'Library', 'Application Support', 'Claude Telegram Bot');
  return join(process.env.XDG_CONFIG_HOME || join(home, '.config'), 'claude-telegram-bot');
}

/**
 * Check if the old "Claude Telegram Bot" app data exists.
 * Returns the path if found, null otherwise.
 */
export function getOldAppDataDir() {
  const dir = oldAppDir();
  // Check for .env or data/ in the old location
  if (existsSync(join(dir, '.env')) || existsSync(join(dir, 'data'))) return dir;
  return null;
}

/**
 * Check if this is a fresh install (no data dir yet).
 */
export function isFreshInstall() {
  // Never a dev instance: its first start, with an empty folder of its own, must not
  // import the old app's data or copy an .env into the live app folder.
  if (isDev) return false;
  return !existsSync(dataDir) && !existsSync(join(appDir, '.env'));
}
