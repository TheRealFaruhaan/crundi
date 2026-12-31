#!/usr/bin/env bash
# The apps' live worktrees try (next-4 step 2): a dev Crundi from this checkout on the worktrees seed, on the
# Apps builder's ports, set up as docs/build/next-4-review/pair.sh sets up its servers (that script's ports are
# the Reviewer's). Nothing of the owner's: its own HOME (no Claude login; a fake claude), DATA_DIR, DOTENV_PATH,
# no PROJECTS_DIR, no live token, no tunnel, 127.0.0.1 only.
#
#   native-v2/test/tools/wt-live.sh seed <name> [small|big]   seed $R/seed-<name> (once)
#   native-v2/test/tools/wt-live.sh up <name> [port] [homepool] [src]   start it (default 4490, 9396, this checkout)
#   native-v2/test/tools/wt-live.sh down <name> | key <name> | token <name> <port> | clean
#
# R is $WT_LIVE_DIR (default /tmp/apps-wt-live): a seed refuses a folder inside a repository.
set -euo pipefail
WS="$(cd "$(dirname "$0")/../../.." && pwd)"
R="${WT_LIVE_DIR:-/tmp/apps-wt-live}"
RUN="$R/run"
mkdir -p "$RUN"

free() { ! ss -ltn | awk '{print $4}' | grep -qE ":$1\$"; }
alive() { [ -f "$RUN/$1.pid" ] && kill -0 "$(cat "$RUN/$1.pid")" 2>/dev/null; }

case "${1:-}" in
seed)
  f="$R/seed-$2"
  [ -f "$f/.seed-worktrees.json" ] && { echo "seeded already: $f"; exit 0; }
  ( cd "$WS" && node scripts/seed-worktrees.mjs "$f" --alias trees --size "${3:-small}" >/dev/null )
  ( cd "$WS" && node -e 'import("./scripts/fake-claude.mjs").then((m) => m.installFakeClaude(process.argv[1], process.argv[2] + "/.home"))' "$f" "$f" )
  # The server's own git identity (its HOME is the seed's): merges and commits it makes are signed by it.
  mkdir -p "$f/.home"; printf '[user]\n\tname = Seed Server\n\temail = seed@example.invalid\n' > "$f/.home/.gitconfig"
  # A sign-in for the clients: a test password and TOTP secret of this seed only, in $f/signin.json (0600).
  ( cd "$WS" && node -e '
    const [dir, out] = process.argv.slice(1);
    import("./src/auth-password.js").then(({ hashPassword, generateTotpSecret }) => {
      const fs = require("fs"), c = require("crypto");
      const password = "wt-live-" + c.randomBytes(9).toString("hex"), secret = generateTotpSecret();
      fs.writeFileSync(dir + "/auth.json", JSON.stringify({ password: { hash: hashPassword(password), totpSecret: secret, enabled: true } }, null, 2), { mode: 0o600 });
      fs.writeFileSync(out, JSON.stringify({ password, secret }), { mode: 0o600 });
    });' "$f/data" "$f/signin.json" )
  echo "seeded $f"
  ;;
up)
  name="$2" port="${3:-4490}" hp="${4:-9396}" src="${5:-$WS}" f="$R/seed-$2"
  alive "$name" && { echo "$name runs already (PID $(cat "$RUN/$name.pid"))"; exit 0; }
  free "$port" || { echo "Port $port is taken" >&2; exit 1; }
  free "$hp" || { echo "Port $hp is taken" >&2; exit 1; }
  set -a; . "$f/seed-worktrees.env"; set +a
  ( cd "$src" && exec env -u TELEGRAM_BOT_TOKEN -u ALLOWED_USERNAME -u CLOUDFLARE_TUNNEL_TOKEN -u CLOUDFLARE_TUNNEL_URL -u CLOUDFLARE_DNS_TOKEN \
      -u TLS_MODE -u TLS_DOMAIN -u TLS_EMAIL -u WEB_PORT -u WEB_HOST -u PROJECTS_DIR -u CRUNDI_API_URL -u CRUNDI_API_KEY -u CRUNDI_UI_SESSION \
      -u CRUNDI_CHAT_ID -u CRUNDI_PROJECT -u CRUNDI_TERMINAL_ID -u ANTHROPIC_API_KEY \
      HOME="$f/.home" USERPROFILE="$f/.home" CRUNDI_DEV=1 DATA_DIR="$f/data" DOTENV_PATH="$f/data/.env" \
      DEV_WEB_PORT="$port" DEV_WEB_HOST=127.0.0.1 HOMEPOOL_PORT="$hp" DISABLE_TUNNEL=1 \
      FACTORY_WORKTREES_DIR="$FACTORY_WORKTREES_DIR" COLLAB_WORKTREES_DIR="$COLLAB_WORKTREES_DIR" PROJECT_WORKTREES_DIR="$PROJECT_WORKTREES_DIR" \
      PATH="$WS/docs/build/next-4-review/git-shim:$PATH" GIT_SHIM_REAL="$(command -v git)" GIT_SHIM_LOG="$RUN/$name.git.log" \
      nohup node src/index.js --dev >"$RUN/$name.log" 2>&1 & echo $! >"$RUN/$name.pid" )
  for _ in $(seq 90); do free "$port" || break; sleep 1; done
  echo "$name: PID $(cat "$RUN/$name.pid"), http://127.0.0.1:$port, log $RUN/$name.log, key $f/data/.api-key"
  ;;
down)
  alive "$2" && kill "$(cat "$RUN/$2.pid")" && echo "stopped $2 (PID $(cat "$RUN/$2.pid"))"
  rm -f "$RUN/$2.pid"
  ;;
key) cat "$R/seed-$2/data/.api-key" ;;
token) curl -sS -m 10 -X POST -H 'Content-Type: application/json' -d "{\"key\":\"$(cat "$R/seed-$2/data/.api-key")\"}" "http://127.0.0.1:$3/api/auth/local" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{console.log(JSON.parse(s).token||"")}catch{console.log("")}})' ;;
clean)
  for p in "$RUN"/*.pid; do [ -f "$p" ] && kill "$(cat "$p")" 2>/dev/null || true; done
  for d in "$R"/seed-*; do [ -f "$d/.seed-worktrees.json" ] && ( cd "$WS" && node scripts/seed-worktrees.mjs "$d" --undo ) || true; done
  rm -rf "$R"; echo "removed $R"
  ;;
*) sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//'; exit 2 ;;
esac
