#!/usr/bin/env bash
# The older and newer pair for next-4.md F, against the worktrees' seed, on this PC.
#
#   docs/build/next-4-review/pair.sh up       start all four (below), each seeded on its first start
#   docs/build/next-4-review/pair.sh check    each answers, sees the seed's projects, and its log has no error
#   docs/build/next-4-review/pair.sh status   what runs, by PID
#   docs/build/next-4-review/pair.sh down     stop them by PID (and only them)
#   docs/build/next-4-review/pair.sh reseed   down, take both seeds away (--undo), seed again
#   docs/build/next-4-review/pair.sh clean    down, and remove the seeds and their folder
#   docs/build/next-4-review/pair.sh login    each one's key, and how to sign a page in with it
#
#   127.0.0.1:4725  old server, v1.21.11 (git archive v1.21.11 in dist/review/old-1.21.11), its own seed
#   127.0.0.1:4726  new server, this checkout, its own seed
#   127.0.0.1:4727  old server with NEW pages   (pages from 4726, API and websockets from 4725)
#   127.0.0.1:4728  new server with OLD pages   (pages from 4725, API and websockets from 4726)
# The PC client and Android are pointed at 4725 (a new client on the old server) or 4726 (an
# old client on the new one) directly.
#
# Each is a dev Crundi (--dev, CRUNDI_DEV=1) with its own DATA_DIR, DOTENV_PATH (a file that exists),
# no PROJECTS_DIR, HOME a scratch folder of its seed (no Claude login, no keys, nothing paid), homepool
# on 9390 / 9394, and none of the live server's tokens. The old code is in dist/review/ (git-ignored);
# the seeds, data and logs in $PAIR_DIR (default /tmp/crundi-next4-pair: a seed refuses a folder inside
# a repository). "clean" takes the seeds away and removes that folder.
# SEED_SIZE=big (with up or reseed): a hundred worktrees in trees-many and thirty projects.
# Every server's git calls are logged by docs/build/next-4-review/git-shim to $PAIR_DIR/run/<name>.git.log
# (for idle-count.mjs: idle.sh runs it).
# Sign in from a browser with the instance's own key: POST /api/auth/local {"key": <data>/.api-key}
# (the "login" command prints a URL that does it), or call the API with X-Api-Key.
set -euo pipefail
WS="$(cd "$(dirname "$0")/../../.." && pwd)"
OLD_SRC="$WS/dist/review/old-1.21.11"
R="${PAIR_DIR:-/tmp/crundi-next4-pair}"
PAIR="$R/run"
mkdir -p "$PAIR"
# PAIR_BASE=<port>: the four on <port> to <port>+3 instead (each step has ports of its own; 4725 by default).
B=${PAIR_BASE:-4725}
OLD=$B NEW=$((B + 1)) OLD_NEWPAGES=$((B + 2)) NEW_OLDPAGES=$((B + 3)) HP_OLD=9390 HP_NEW=9394

free() { ! ss -ltn | awk '{print $4}' | grep -qE ":$1\$"; }
alive() { [ -f "$PAIR/$1.pid" ] && kill -0 "$(cat "$PAIR/$1.pid")" 2>/dev/null; }

seed() { # seed <old|new>: the worktrees' seed (small) into dist/review/seed-<which>, made by this checkout's seed
  local f="$R/seed-$1"
  [ -f "$f/.seed-worktrees.json" ] && return 0
  ( cd "$WS" && node scripts/seed-worktrees.mjs "$f" --alias trees --size "${SEED_SIZE:-small}" >/dev/null )
  # A stand-in claude (scripts/fake-claude.mjs) in the seed's HOME: chats start and answer, nothing is paid.
  # "HANG" keeps a turn running, "ASK" waits for an answer (a chat that needs one).
  ( cd "$WS" && node -e 'import("./scripts/fake-claude.mjs").then((m) => m.installFakeClaude(process.argv[1], process.argv[2] + "/.home"))' "$f" "$f" )
  # A sign-in method, or the server stays in its first-run setup: a password nobody knows (as ui-capture.mjs does).
  ( cd "$WS" && node -e '
    const [dir] = process.argv.slice(1);
    import("./src/auth-password.js").then(({ hashPassword, generateTotpSecret }) => {
      const fs = require("fs"), c = require("crypto");
      fs.writeFileSync(dir + "/auth.json", JSON.stringify({ password: { hash: hashPassword(c.randomBytes(24).toString("hex")), totpSecret: generateTotpSecret(), enabled: true } }, null, 2), { mode: 0o600 });
    });' "$f/data" )
}

start_server() { # start_server <name> <src> <seed> <port> <homepool>
  local name="$1" src="$2" f="$R/seed-$3" port="$4" hp="$5"
  alive "$name" && { echo "$name runs already (PID $(cat "$PAIR/$name.pid"))"; return; }
  free "$port" || { echo "Port $port is taken: not starting $name" >&2; exit 1; }
  # shellcheck disable=SC1090
  set -a; . "$f/seed-worktrees.env"; set +a
  ( cd "$src" && exec env -u TELEGRAM_BOT_TOKEN -u ALLOWED_USERNAME -u CLOUDFLARE_TUNNEL_TOKEN -u CLOUDFLARE_TUNNEL_URL -u CLOUDFLARE_DNS_TOKEN \
      -u TLS_MODE -u TLS_DOMAIN -u TLS_EMAIL -u WEB_PORT -u WEB_HOST -u PROJECTS_DIR -u CRUNDI_API_URL -u CRUNDI_API_KEY -u CRUNDI_UI_SESSION \
      -u CRUNDI_CHAT_ID -u CRUNDI_PROJECT -u CRUNDI_TERMINAL_ID -u ANTHROPIC_API_KEY \
      HOME="$f/.home" USERPROFILE="$f/.home" CRUNDI_DEV=1 DATA_DIR="$f/data" DOTENV_PATH="$f/data/.env" \
      DEV_WEB_PORT="$port" DEV_WEB_HOST=127.0.0.1 HOMEPOOL_PORT="$hp" DISABLE_TUNNEL=1 \
      FACTORY_WORKTREES_DIR="$FACTORY_WORKTREES_DIR" COLLAB_WORKTREES_DIR="$COLLAB_WORKTREES_DIR" PROJECT_WORKTREES_DIR="$PROJECT_WORKTREES_DIR" \
      PATH="$WS/docs/build/next-4-review/git-shim:$PATH" GIT_SHIM_REAL="$(command -v git)" GIT_SHIM_LOG="$PAIR/$name.git.log" \
      nohup node src/index.js --dev >"$PAIR/$name.log" 2>&1 & echo $! >"$PAIR/$name.pid" )
  echo "$name: PID $(cat "$PAIR/$name.pid"), 127.0.0.1:$port, log $PAIR/$name.log"
}

start_proxy() { # start_proxy <name> <listen> <pages> <api>
  local name="$1"
  alive "$name" && { echo "$name runs already"; return; }
  free "$2" || { echo "Port $2 is taken: not starting $name" >&2; exit 1; }
  nohup node "$WS/docs/build/next-4-review/pages-proxy.mjs" --listen "$2" --pages "$3" --api "$4" >"$PAIR/$name.log" 2>&1 & echo $! >"$PAIR/$name.pid"
  echo "$name: PID $(cat "$PAIR/$name.pid"), 127.0.0.1:$2 (pages $3, API $4)"
}

wait_port() { for _ in $(seq 90); do free "$1" || return 0; sleep 1; done; echo "Nothing on $1 after 90 s" >&2; return 1; }

stop() {
  for n in old-newpages new-oldpages old new scratch; do
    if alive "$n"; then kill "$(cat "$PAIR/$n.pid")" && echo "stopped $n (PID $(cat "$PAIR/$n.pid"))"; fi
    rm -f "$PAIR/$n.pid"
  done
}

key() { cat "$R/seed-$1/data/.api-key"; }
tok() { curl -sS -m 10 -X POST -H 'Content-Type: application/json' -d "{\"key\":\"$(key "$1")\"}" "http://127.0.0.1:$2/api/auth/local" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{console.log(JSON.parse(s).token||"")}catch{console.log("")}})'; }
api() { curl -sS -m 10 -H "Authorization: Bearer $(tok "$1" "$2")" "http://127.0.0.1:$2$3"; }

case "${1:-}" in
scratch) # scratch up|down|reseed: a third server, this checkout, its own small seed, on <base>+4 (for destructive runs)
  SC=$((B + 4))
  case "${2:-up}" in
    up) SEED_SIZE=small seed scratch; start_server scratch "$WS" scratch "$SC" 9398; wait_port "$SC" ;;
    down) alive scratch && kill "$(cat "$PAIR/scratch.pid")" && echo "stopped scratch (PID $(cat "$PAIR/scratch.pid"))"; rm -f "$PAIR/scratch.pid" ;;
    reseed) alive scratch && kill "$(cat "$PAIR/scratch.pid")"; rm -f "$PAIR/scratch.pid"; sleep 1
      [ -f "$R/seed-scratch/.seed-worktrees.json" ] && ( cd "$WS" && node scripts/seed-worktrees.mjs "$R/seed-scratch" --undo )
      SEED_SIZE=small seed scratch; echo "seeded again: pair.sh scratch up" ;;
  esac ;;
up)
  [ -d "$OLD_SRC/node_modules" ] || { echo "No $OLD_SRC with node_modules: git archive v1.21.11 | tar -x -C $OLD_SRC, then npm ci --omit=optional there" >&2; exit 1; }
  seed old; seed new
  start_server old "$OLD_SRC" old "$OLD" "$HP_OLD"
  start_server new "$WS" new "$NEW" "$HP_NEW"
  wait_port "$OLD"; wait_port "$NEW"
  start_proxy old-newpages "$OLD_NEWPAGES" "$NEW" "$OLD"
  start_proxy new-oldpages "$NEW_OLDPAGES" "$OLD" "$NEW"
  ;;
check)
  rc=0
  for s in "old $OLD old" "new $NEW new" "old $OLD_NEWPAGES old-newpages" "new $NEW_OLDPAGES new-oldpages"; do
    set -- $s
    v="$(curl -sS -m 5 "http://127.0.0.1:$2/api/handshake" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const j=JSON.parse(s);const v=j.server||{};console.log((v.version||"?")+((v.capabilities||[]).includes("worktrees")?" (worktrees)":" (no worktrees)"))}catch{console.log("no answer")}})')"
    p="$(api "$1" "$2" /api/projects | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const j=JSON.parse(s);const l=(j.projects||j);console.log(l.map(p=>p.alias+(p.worktrees!==undefined?"("+p.worktrees+")":"")).sort().join(" "))}catch{console.log("no answer: "+s.slice(0,120))}})')"
    page="$(curl -sS -m 5 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$2/")"
    echo "$3 :$2  handshake: $v  page: $page  projects: $p"
    case "$p" in *trees-orphan*) ;; *) rc=1 ;; esac
  done
  for n in old new; do
    e="$(grep -ciE 'error|uncaught|unhandled' "$PAIR/$n.log" || true)"
    echo "$n log: $e lines with error ($PAIR/$n.log)"; [ "$e" = 0 ] || grep -iE 'error|uncaught|unhandled' "$PAIR/$n.log" | head -8
  done
  exit $rc
  ;;
login)
  for s in "old $OLD" "new $NEW" "old $OLD_NEWPAGES" "new $NEW_OLDPAGES"; do set -- $s
    echo "127.0.0.1:$2  key $(key "$1")  (in the page's console: fetch('/api/auth/local',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:'$(key "$1")'})}).then(r=>r.json()).then(a=>{localStorage.setItem('crundi_token',a.token);location.reload()}))"
  done
  ;;
status) for n in old new old-newpages new-oldpages; do alive "$n" && echo "$n: PID $(cat "$PAIR/$n.pid")" || echo "$n: stopped"; done ;;
down) stop ;;
reseed)
  stop
  for w in old new; do [ -f "$R/seed-$w/.seed-worktrees.json" ] && ( cd "$WS" && node scripts/seed-worktrees.mjs "$R/seed-$w" --undo ); done
  seed old; seed new; echo "seeded again: pair.sh up" ;;
clean)
  stop
  for w in old new; do [ -f "$R/seed-$w/.seed-worktrees.json" ] && ( cd "$WS" && node scripts/seed-worktrees.mjs "$R/seed-$w" --undo ); done
  rm -rf "$R"; echo "removed $R" ;;
*) sed -n '2,28p' "$0" | sed 's/^# \{0,1\}//'; exit 2 ;;
esac
