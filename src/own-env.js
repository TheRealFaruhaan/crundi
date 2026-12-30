/**
 * own-env.js — Crundi's own settings and secrets in the environment: the one
 * list of them (phase 3, part B).
 *
 * A server puts its .env in process.env (config.js), and everything it starts
 * inherits process.env: chats, terminals, services, one-off commands, factory
 * checks, Docker, Git, voice, title helpers. So `node src/index.js --dev`
 * typed into a chat of the live server got the live Telegram token and polled
 * the live bot, with the live data folder, projects folder, domain and keys.
 *
 * Two rules, both kept here:
 *   - A dev instance takes its secrets and its domain (SECRET_KEYS) only from
 *     its own .env file, never from the environment it inherited
 *     (dropInherited, in config.js before the .env is read).
 *   - No process a Crundi starts gets any of OWN_KEYS: index.js takes them out
 *     of process.env (takeOwnOut) once config.js has read them, before
 *     anything is started, so a new spawn cannot forget to. What the server
 *     itself still needs of them is in config.
 */

/** A Crundi's secrets, its sign-in and its domain: in dev, from its own .env only. */
export const SECRET_KEYS = Object.freeze([
  'TELEGRAM_BOT_TOKEN', 'BOT_TOKEN', 'ALLOWED_USERNAME',
  'CRUNDI_PASSWORD_HASH', 'CRUNDI_TOTP_SECRET', 'CRUNDI_USERNAME',
  'CLOUDFLARE_TUNNEL_TOKEN', 'CLOUDFLARE_TUNNEL_URL', 'CLOUDFLARE_DNS_TOKEN',
  'TLS_MODE', 'TLS_DOMAIN', 'TLS_EMAIL', 'TLS_CERT_PATH', 'TLS_KEY_PATH', 'TLS_STAGING', 'TLS_WILDCARD',
  'TLS_PORT', 'TLS_HTTP_PORT',
  'FORWARD_DOMAIN', 'FORWARD_SCHEME',
]);

/**
 * Everything of a Crundi's own that what it starts has no business with: the
 * secrets above, its folders and ports, which .env it reads, and the internal
 * key and address of a Crundi it was itself started from (a chat's). A chat
 * or terminal is given this server's key and address explicitly where it
 * needs them.
 */
export const OWN_KEYS = Object.freeze([
  ...SECRET_KEYS,
  'DATA_DIR', 'PROJECTS_DIR', 'WEB_PORT', 'WEB_HOST', 'HOMEPOOL_PORT', 'DOTENV_PATH',
  'CRUNDI_API_KEY', 'CRUNDI_API_URL', 'CRUNDI_CHAT_TOKEN',
]);

/** Dev, before the .env is read: the inherited secrets go. Returns the names that were there. */
export function dropInherited(env = process.env) {
  const gone = SECRET_KEYS.filter((k) => env[k] !== undefined);
  for (const k of gone) delete env[k];
  return gone;
}

/** Once the config is read: none of OWN_KEYS stays for a child to inherit. Returns the names taken out. */
export function takeOwnOut(env = process.env) {
  const gone = OWN_KEYS.filter((k) => env[k] !== undefined);
  for (const k of gone) delete env[k];
  return gone;
}
