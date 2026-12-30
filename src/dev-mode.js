/**
 * dev-mode.js — whether this server is a dev instance, decided once, before
 * any other module of ours reads it.
 *
 * A dev instance is started with --dev or CRUNDI_DEV=1. Modules read
 * process.env.CRUNDI_DEV, some of them while they are built (webapp.js picks
 * homepool's ports in createWebApp), and imports run before any line of
 * index.js: a dev start with only --dev used to build them as the live server
 * and took the live homepool ports. index.js imports this first, and paths.js
 * (which restore-apply.js and config.js load) imports it too, so whichever of
 * ours loads first, CRUNDI_DEV is set before anything else looks.
 *
 * It is passed on to what the server starts, as it always was: a Crundi
 * started from a dev Crundi's chat is a dev one too.
 *
 * What says "systemd (or pm2) runs me and will bring me back" is not taken
 * over: a shell or a chat of the live server hands on its INVOCATION_ID, and
 * with it a dev instance's Restart button, or a restore it applied, ran
 * `systemctl restart crundi`: the live server.
 */
export const isDev = process.env.CRUNDI_DEV === '1' || process.argv.includes('--dev');
if (isDev) process.env.CRUNDI_DEV = '1';
if (isDev) for (const k of ['INVOCATION_ID', 'pm_id']) delete process.env[k];
