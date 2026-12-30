# A dev Crundi beside the live one

What keeps a dev Crundi (`node src/index.js --dev`, or `CRUNDI_DEV=1`) from harming the live server on the same machine, and how to stop one. Phase 3 of the redesign plan (run of 30 Dec, `docs/build/next-3.md`).

## What it takes of its own

- **Dev or not** is decided once, before any module reads it (`src/dev-mode.js`, imported first by `index.js` and by `paths.js`). `--dev` alone is enough.
- **Ports.** The web server on `DEV_WEB_PORT` (8889), on 127.0.0.1 unless `DEV_WEB_HOST` in the environment or `WEB_HOST` in its own .env says otherwise. A `WEB_HOST` in the environment does not count: a live server hands on `WEB_HOST=0.0.0.0`. Homepool on 7600 to 7699 (SOCKS5 7600, HTTP 7601, port blocks from 7610), never the live 7480 to 7599. `HOMEPOOL_PORT` moves it, but one whose range (the port to the port + 99) reaches 7480 to 7599 is refused, with a line in the log, and 7600 used. `HOMEPOOL_DISABLE=1` turns it off. TLS only when `TLS_PORT` is set, and Let's Encrypt also needs `TLS_HTTP_PORT`: 443 and 80 are never a dev default. No Cloudflare tunnel.
- **Live places.** Where an installed Crundi keeps its .env and data (`livePlaces` in `src/paths.js`): the app folder (`~/.config/crundi` on Linux, `%APPDATA%\Crundi` on Windows, `~/Library/Application Support/Crundi` on macOS), and the installed PC client's own folder, Electron's and the native one's alike (`~/.config/crundi-desktop` on Linux; on Windows and macOS it is the app folder). Each also at its usual place when `XDG_CONFIG_HOME` or `APPDATA` names another. Not live: `<app folder>/dev-data`, `<app folder>/dev-data-app`, and the PC clients run from their source (the checkout; the native one's "Crundi Client" folder). A dev Crundi never reads or writes a live place, however it was named: a `DOTENV_PATH`, a `DATA_DIR` from the environment and a `DATA_DIR` from its .env in one are left out, and the log says which. Links are followed, and letter case does not count on Windows. Anywhere else they are used as given, there or not.
- **Secrets and domain** (`TELEGRAM_BOT_TOKEN`, `ALLOWED_USERNAME`, `CRUNDI_PASSWORD_HASH`, `CRUNDI_TOTP_SECRET`, `CLOUDFLARE_*`, `TLS_*`, `FORWARD_*`; the list is `SECRET_KEYS` in `src/own-env.js`) count only from its own .env: the file `DOTENV_PATH` names, unless that is in a live place, else the checkout's `.env`. Never what the environment handed on. The log says which it left out, and which .env it read.
- **Data.** `DATA_DIR` (the environment's, else its .env's) unless it is in a live place, else `<app folder>/dev-data` (owner-only, as the live folder). A restore is kept beside its data folder (`<data folder>-app`), never the live server's. A first start with an empty folder shows the first-run setup and imports nothing from the old app.
- **Restart and update.** It does not take over the live server's service manager (systemd's `INVOCATION_ID`, `pm_id`, which a chat of the live server hands on), so its Restart and an applied restore never run `systemctl restart crundi`; and it never installs an update.

## What it hands on

No Crundi, dev or live, passes its own settings to what it starts: chats, terminals, services, one-off commands, factory checks, Docker, Git, voice and title helpers. `index.js` takes `OWN_KEYS` (`src/own-env.js`: the secrets above, `DATA_DIR`, `PROJECTS_DIR`, `WEB_PORT`, `WEB_HOST`, `HOMEPOOL_PORT`, `DOTENV_PATH`, and the `CRUNDI_API_KEY`, `CRUNDI_API_URL` and `CRUNDI_CHAT_TOKEN` of a Crundi it was itself started from) out of `process.env` once `config.js` has read them, before anything is started. A chat or terminal is given this server's own API key and address where it needs them.

A shell of a live server older than this still carries all of it: a PC client's live server, for one, was started with `DOTENV_PATH` and `DATA_DIR` in the PC client's folder, and `WEB_HOST=0.0.0.0` and `HOMEPOOL_PORT=7480` may come with them. A dev Crundi started there takes none of that (live places and ports above). Two things it does take, as given: `PROJECTS_DIR`, which puts it in single-project mode on that folder, so the dev Crundi lists and works in the live server's projects folder (unset it, or set your own, to keep it apart); and `DEV_WEB_PORT`, `DEV_WEB_HOST`. `scripts/dev-isolated.sh` and `scripts/owner-try.sh` strip what they do not want and name their own folders.

**Since this release** the names in `OWN_KEYS` (`WEB_PORT`, `WEB_HOST`, `DATA_DIR`, `PROJECTS_DIR`, `HOMEPOOL_PORT`, `DOTENV_PATH`, the secrets and so on) that were set in Crundi's own environment no longer reach its chats, terminals and services, whether Crundi is dev or live. A service or a project that counted on one of them (a service reading `WEB_PORT` or `DATA_DIR`, say, because Crundi happened to have it) now goes without: set such a value on the service itself, or in the project's .env.

## Stopping it

By its PID, never by name: `kill <pid>` (SIGTERM; Ctrl+C is SIGINT, the same). It stops its services (their whole process tree, on Linux too), chats, terminals and its browser, waits for them, removes the browser's profile folder, and exits. Also during start-up: the handler is set before anything is started.

What a stop cannot reach is a `kill -9` (SIGKILL), or a crash that ends the process:

| Started by it | After a SIGKILL |
| --- | --- |
| Chats (`claude`) | End by themselves: their pipes close |
| Terminals | End by themselves: the terminal closes |
| The headless browser | Chrome ends (its pipe closes); its profile folder stays in the temp folder until the next start of a browser sweeps it |
| Services | **Keep running**, with their ports. Find them (`ps -ef`, their parent is gone) and stop each by its PID |
