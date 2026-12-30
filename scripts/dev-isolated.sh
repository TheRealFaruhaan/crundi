#!/usr/bin/env bash
# Start a dev Crundi that cannot touch the live one on the same machine.
#
# A Crundi from this release on hands none of its secrets, folders or ports on
# to what it starts, and a dev instance takes its secrets only from its own
# .env and keeps its data in a folder of its own (src/own-env.js, paths.js).
# A shell of an older live server still carries them all - the Telegram token
# (two pollers on one token fight), the Cloudflare tokens, the TLS settings,
# its data folder (schedules would fire twice) - so this still strips them.
#
# It uses .dev-data/ for state, and binds loopback on 8889.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .dev-data
[ -f .env.dev ] || printf 'PROJECTS_DIR=%s\nTLS_MODE=off\n' "${PROJECTS_DIR:-$HOME/projects}" > .env.dev
for v in TELEGRAM_BOT_TOKEN ALLOWED_USERNAME CLOUDFLARE_TUNNEL_TOKEN CLOUDFLARE_TUNNEL_URL CLOUDFLARE_DNS_TOKEN \
         TLS_MODE TLS_DOMAIN TLS_EMAIL TLS_WILDCARD TLS_STAGING WEB_PORT \
         CRUNDI_API_URL CRUNDI_API_KEY CRUNDI_UI_SESSION CRUNDI_CHAT_ID CRUNDI_PROJECT CRUNDI_TERMINAL_ID; do
  unset "$v" || true
done
export DOTENV_PATH="$PWD/.env.dev" DATA_DIR="$PWD/.dev-data" CRUNDI_DEV=1
exec node src/index.js --dev "$@"
