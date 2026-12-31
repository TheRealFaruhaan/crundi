#!/usr/bin/env bash
# Set up (and take down) the owner's try of a factory run: a dev Crundi on its
# own public link with its own password, and an Android release APK that
# installs beside his production app. Written after phase 3, where each of
# these was improvised and cost him time.
#
#   scripts/owner-try.sh up   <name> [<alias>]   dev Crundi + public link (prints the notes for the owner);
#                                    with <alias>, the try's project is added under it, seeded with
#                                    widgets (scripts/seed-widgets.mjs: native ones of every kind, and two
#                                    complex ones of today when ~/projects/sam-cv has them); the try's
#                                    project (<alias>, else <name>) also gets the factory seeds
#                                    (scripts/seed-factory-try.mjs: a copy of "Crundi redesign (Director)",
#                                    the Finish onward example, a Kanban board of 12 cards, one with a run);
#                                    with <alias>, also the Git seed (scripts/seed-git-try.mjs): projects
#                                    <alias>-git (branches, a conflict, a stash, a worktree, a remote) and
#                                    <alias>-two (two repositories in one folder); and the tabs' seed
#                                    (scripts/seed-tabs-try.mjs: notes, mind map, media, schedules, services,
#                                    inbox, secrets, skills and an offline worker in <alias>); and the worktrees'
#                                    seed (scripts/seed-worktrees.mjs: <alias>-trees and its sister projects with
#                                    a worktree of every kind, in <try>/repos and <try>/trees; the try's Crundi
#                                    gets that seed's roots, so its own factory runs make worktrees there too)
#   scripts/owner-try.sh git  <name> [<alias>]   make <alias>-git and <alias>-two again from nothing
#   scripts/owner-try.sh apk  <name>   release APK "Crundi <NAME>", package mv.obitech.crundi.<name>
#   scripts/owner-try.sh down <name>   stop and remove all of it
#
# <name> is short, lowercase letters and digits (phase4). Run it from the run's
# worktree. Files go in <run folder>/build/try-<name>/ (the run folder is the
# worktree's parent), so they leave with the run's build folder.
#
# Needs CRUNDI_API_URL and CRUNDI_API_KEY (every Crundi chat has them) for the
# service and the forward. Never binds a forbidden port: the web port is taken
# from 4700-4799 and homepool from 9300-9399, after checking they are free.
set -euo pipefail

cmd="${1:-}"; name="${2:-}"; seed="${3:-}"
if [[ ! "$cmd" =~ ^(up|apk|down|git)$ || ! "$name" =~ ^[a-z][a-z0-9]{1,20}$ || ( -n "$seed" && ! "$seed" =~ ^[a-z][a-z0-9-]{0,30}$ ) ]]; then
  awk 'NR>1 && /^#/ {print; next} NR>1 {exit}' "$0" | sed 's/^# \{0,1\}//'; exit 2
fi

WT="$(git rev-parse --show-toplevel)"
RUN_DIR="${RUN_DIR:-$(dirname "$WT")}"
TRY="$RUN_DIR/build/try-$name"
SVC="crundi-$name-dev"
HOST="$name"
mkdir -p "$TRY"

api() { # api <tool> <json args>
  [ -n "${CRUNDI_API_URL:-}" ] && [ -n "${CRUNDI_API_KEY:-}" ] || { echo "CRUNDI_API_URL / CRUNDI_API_KEY not set: run this from a Crundi chat." >&2; exit 1; }
  curl -sS -X POST "$CRUNDI_API_URL/api/mcp/call" -H 'Content-Type: application/json' \
    -H "X-Api-Key: $CRUNDI_API_KEY" ${CRUNDI_CHAT_ID:+-H "X-Crundi-Chat: $CRUNDI_CHAT_ID"} \
    --data-binary "{\"tool\":\"$1\",\"args\":$2}"
}
free_port() { ! ss -ltn | awk '{print $4}' | grep -qE ":$1\$"; }
pick() { # pick <from> <to> <step>: first free port (and port+1 when step is 2)
  local p; for ((p=$1; p<=$2; p+=$3)); do
    free_port "$p" && { [ "$3" = 1 ] || free_port $((p+1)); } && { echo "$p"; return; }
  done; echo "No free port in $1-$2" >&2; exit 1
}

case "$cmd" in
up)
  DATA="$TRY/devdata"; PROJ="$TRY/devproj"
  mkdir -p "$DATA" "$PROJ"; touch "$DATA/.env"
  [ -f "$PROJ/README.md" ] || echo "Scratch project for trying the $name build." > "$PROJ/README.md"
  # Voice: the owner's voice setup without the Anthropic keys or spend, so the mic shows.
  if [ -f "$HOME/.config/crundi/data/voice.json" ]; then
    node -e 'const fs=require("fs");const v=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));for(const k of ["anthropicKey","anthropicAdminKey","spend"])delete v[k];fs.writeFileSync(process.argv[2],JSON.stringify(v,null,2),{mode:0o600})' \
      "$HOME/.config/crundi/data/voice.json" "$DATA/voice.json"
  else echo "Note: no voice.json on this server; the mic will not show." >&2; fi
  # Factory and Kanban seeds (phase 7a), before the try's Crundi starts: it reads its runs once, at boot.
  FSEED="${seed:-$name}"; FSEEDED=""
  ( cd "$WT" && DATA_DIR="$DATA" DOTENV_PATH="$DATA/.env" node scripts/seed-factory-try.mjs "$DATA" "$FSEED" "$PROJ" ) && FSEEDED="$FSEED" \
    || echo "Note: seeding the factories and the board into $FSEED failed (above); the try works without them." >&2
  # Git seed (phase 7b), before the server starts, so its first look at the projects finds them.
  GSEEDED=""
  if [ -n "$seed" ]; then
    echo "$seed" > "$TRY/git-alias"
    ( cd "$WT" && TRY_DIR="$TRY" DOTENV_PATH="$DATA/.env" node scripts/seed-git-try.mjs "$DATA" "$seed" "$TRY" ) && GSEEDED="$seed" \
      || echo "Note: the Git seed into $seed-git and $seed-two failed (above); the try works without it." >&2
  fi
  # The tabs' seed (phase 7c), before the server starts too: it reads its workers and schedules at boot.
  TSEEDED=""
  if [ -n "$seed" ]; then
    ( cd "$WT" && TRY_DIR="$TRY" DOTENV_PATH="$DATA/.env" node scripts/seed-tabs-try.mjs "$DATA" "$seed" "$TRY" ) && TSEEDED="$seed" \
      || echo "Note: the tabs' seed into $seed failed (above); the try works without it." >&2
  fi
  # The worktrees' seed (phase 4), before the server starts too: it reads the factory runs and the PC's chats at boot.
  WSEEDED=""; WENV=""
  if [ -n "$seed" ]; then
    if [ -f "$TRY/.seed-worktrees.json" ]; then WSEEDED="$seed-trees"
    else ( cd "$WT" && DOTENV_PATH="$DATA/.env" node scripts/seed-worktrees.mjs "$TRY" --data "$DATA" --alias "$seed-trees" >/dev/null ) && WSEEDED="$seed-trees" \
      || echo "Note: the worktrees' seed into $seed-trees failed (above); the try works without it." >&2; fi
    [ -n "$WSEEDED" ] && [ -f "$TRY/seed-worktrees.env" ] && WENV="$(grep -E '^(FACTORY|COLLAB|PROJECT)_WORKTREES_DIR=' "$TRY/seed-worktrees.env" | tr '\n' ' ')"
  fi
  PORT="$(pick 4700 4799 1)"; HP="$(pick 9300 9398 2)"
  echo "$PORT" > "$TRY/port"
  # Without the live server's Telegram bot token, which a service inherits: a second Crundi polling the same
  # bot takes the live one's updates. The try signs in with its own password.
  # And without its PROJECTS_DIR, or the try lists every real project on this machine, with a Git tab that can
  # reset and rebase them: it knows only the projects it was given.
  CMD="env -u TELEGRAM_BOT_TOKEN -u PROJECTS_DIR ${WENV}CRUNDI_DEV=1 HOMEPOOL_PORT=$HP DATA_DIR=$DATA DOTENV_PATH=$DATA/.env DEV_WEB_PORT=$PORT DEV_WEB_HOST=127.0.0.1 node src/index.js --dev"
  r="$(api register_service "$(node -e 'console.log(JSON.stringify({alias:"crundi",name:process.argv[1],command:process.argv[2],cwd:process.argv[3]}))' "$SVC" "$CMD" "$WT")")"
  echo "$r" | grep -q '"ok":true' || { echo "register_service: $r" >&2; exit 1; }
  KEY="$(echo "$r" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log((j.service&&j.service.key)||j.key||"crundi:'"$SVC"'")})')"
  echo "$KEY" > "$TRY/service-key"
  api start_service "{\"key\":\"$KEY\"}" >/dev/null
  for _ in $(seq 60); do free_port "$PORT" || break; sleep 1; done
  free_port "$PORT" && { echo "The dev Crundi did not come up on $PORT: see get_service_logs $KEY" >&2; exit 1; }
  # Optional: the try's project, added under <alias> and seeded with widgets (idempotent; the try's data only).
  SEEDED=""
  if [ -n "$seed" ]; then
    ( cd "$WT" && DOTENV_PATH="$DATA/.env" node scripts/seed-widgets.mjs "$DATA" "$seed" "$PROJ" ) && SEEDED="$seed" \
      || echo "Note: seeding widgets into $seed failed (above); the try works without them." >&2
  fi
  # Public: this instance has its own password, which the first visitor
  # chooses, so the live site's gate in front of it would add nothing. (Not
  # because a private forward signs the owner out of the live Crundi: that was
  # the gate's cookie, set over the live one's by the Crundi behind it, and a
  # forward no longer lets it through; src/forwards.js, phase 3.)
  r="$(api add_forward "{\"name\":\"$HOST\",\"port\":$PORT,\"mode\":\"subdomain\",\"public\":true,\"description\":\"Owner try: $name\"}")"
  echo "$r" | grep -q '"ok":true' || { echo "add_forward: $r" >&2; exit 1; }
  URL="$(api list_forwards '{}' | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const f=(JSON.parse(s).forwards||[]).find(x=>x.host===process.argv[1]);console.log(f?f.url:"")})' "$HOST")"
  [ -n "$URL" ] || { echo "The forward $HOST was added but is not listed." >&2; exit 1; }
  cat <<EOF

Ready: $URL  (dev Crundi on 127.0.0.1:$PORT, service $KEY)

Send the owner this now, with the APK if there is one (show_file):
- Open $URL and choose a password on the first visit; it is
  this test server's own, separate from your real Crundi. Until you do, anyone
  with the link could, so open it soon.
$( [ -n "$SEEDED" ] && echo "- The project \"$SEEDED\" is already added, with seed widgets in its Widgets tab
  (native ones of every kind, and complex ones of today where this server has them)." \
  || echo "- To add a project: path $PROJ, any alias (the C:\\Projects text is only a hint)." )
$( [ -n "$FSEEDED" ] && echo "- The project \"$FSEEDED\" has a Kanban board of 12 cards (one started a run of the Finish
  onward example, stopped at Web tester) and the factories \"Crundi redesign (Director)\" and \"Finish onward\"." )
$( [ -n "$GSEEDED" ] && echo "- Git: the project \"$GSEEDED-git\" is a repository on dev with uncommitted work (several hunks
  in src/server.js, src/routes.js partly staged, a rename, a new file, a CRLF file, names with spaces and
  accents), a stash, tools/helper (a repository of its own), the submodule libs/shared and the worktree
  gitproj-fix on fix/login. Its origin is two commits ahead: Fetch, then Pull; commit, then Push.
  Commit or stash first, then merge feature/ready (clean) and feature/clash (conflicts in README.md and
  src/config.js; rebasing it onto dev stops too). \"$GSEEDED-two\" is a folder holding two repositories,
  web and api. To start them again from nothing: scripts/owner-try.sh git $name." )
$( [ -n "$TSEEDED" ] && echo "- The tabs (phase 7c): \"$TSEEDED\" has five notes and one in the trash, a mind map of 30 ideas, six
  media files, four schedules (all off), three services (none started), twelve inbox messages, three
  secrets (passphrase try-the-tabs; GRAFANA_WEBHOOK_SECRET has the old PIN 123456, to try its upgrade),
  two skills, and the worker \"Seed PC\" (offline, a record only, with a last storage report). To try
  storage and cleanup on a real PC: Workers, Add a PC, and run its join command on your own PC (or in
  the PC app: Settings, Use this PC as a worker). Homepool, Docker and Browsers show this machine's own." )
$( [ -n "$WSEEDED" ] && echo "- Worktrees (phase 4): \"$WSEEDED\" has one of every kind: Crundi's (login-page: 3 changed, 2 ahead;
  fix-behind: 1 behind; clash: a merge in progress; branch names with quotes, other scripts and an emoji), by
  hand (detached with 2 loose commits, locked, .env ignored, folder gone, Review and review), two factory runs
  (one running, one finished), collaborators Lena (live) and Omar (expired), and the PC \"Trees PC\" (one chat
  known, one gone). \"$WSEEDED-wt\" is one of its worktrees as a project, \"$WSEEDED-orphan\" a worktree whose
  main repository is gone, \"$WSEEDED-plain\" and \"$WSEEDED-sub\" have none." )
- In the app "Crundi ${name^^}", set the server to $URL.
- Voice is set up. Notifications and chat bubbles cannot be tried in this build
  (no Firebase for a test package); the bubble's page can be opened in the
  phone's browser at $URL/chat/<id>. They are tried on the release.
EOF
  ;;
apk)
  export JAVA_HOME="${JAVA_HOME:-$HOME/android-toolchain/jdk}" ANDROID_HOME="${ANDROID_HOME:-$HOME/android-toolchain/sdk}"
  export PATH="$JAVA_HOME/bin:$PATH"
  mkdir -p "$TRY/res/values"
  printf '<?xml version="1.0" encoding="utf-8"?>\n<resources><string name="app_name">Crundi %s</string></resources>\n' "${name^^}" > "$TRY/res/values/strings.xml"
  cat > "$TRY/try.init.gradle" <<EOF
allprojects { pluginManager.withPlugin('com.android.application') { android {
  defaultConfig { applicationIdSuffix '.$name' }
  sourceSets { release { res.srcDirs += '$TRY/res' } } } } }
EOF
  echo 1000 > /proc/self/oom_score_adj 2>/dev/null || true
  ( cd "$WT/android" && flock /tmp/crundi-build.lock ./gradlew --no-daemon assemblePlayRelease \
      --init-script "$TRY/try.init.gradle" -Psdk.dir="$ANDROID_HOME" )
  UNSIGNED="$(ls -t "$WT"/android/app/build/outputs/apk/play/release/*.apk | head -1)"
  BT="$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)"
  OUT="$TRY/crundi-$name.apk"
  # Upload keys are not on this server: signed with the debug key, which is
  # fine beside production because the package name differs.
  "$BT/apksigner" sign --ks "$HOME/.android/debug.keystore" --ks-pass pass:android --key-pass pass:android \
    --ks-key-alias androiddebugkey --out "$OUT" "$UNSIGNED"
  "$BT/aapt2" dump badging "$OUT" | sed -n 1p
  echo "APK: $OUT  (give it to the owner with show_file)"
  ;;
git)
  # The Git seed again from nothing, while the try runs or not: the folders go and are made again.
  [ -n "$seed" ] || seed="$(cat "$TRY/git-alias" 2>/dev/null || echo "$name")"
  [ -d "$TRY/devdata" ] || { echo "No try $name here: run scripts/owner-try.sh up $name $seed first." >&2; exit 1; }
  echo "$seed" > "$TRY/git-alias"
  ( cd "$WT" && TRY_DIR="$TRY" DOTENV_PATH="$TRY/devdata/.env" node scripts/seed-git-try.mjs "$TRY/devdata" "$seed" "$TRY" --again )
  echo "Made $seed-git ($TRY/gitproj) and $seed-two ($TRY/twoproj) again. Refresh the Git tab to see them."
  ;;
down)
  KEY="$(cat "$TRY/service-key" 2>/dev/null || echo "crundi:$SVC")"
  api stop_service "{\"key\":\"$KEY\"}" >/dev/null || true
  api delete_service "{\"key\":\"$KEY\"}" >/dev/null || true
  api remove_forward "{\"host\":\"$HOST\"}" >/dev/null || true
  rm -rf "$TRY"
  echo "Removed the service, the forward and $TRY."
  ;;
esac
