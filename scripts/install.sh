#!/usr/bin/env bash
#
# install.sh — install the Crundi server on Linux, natively.
#
# Runs as YOU, not as root and not in a container. That is the point: Claude
# works on your files with your git identity, your SSH keys and your shell, and
# services it starts outlive the terminal you started them from. A container
# turns every one of those into a mounting problem.
#
#   ./scripts/install.sh                 install or upgrade, then enable at boot
#   ./scripts/install.sh --no-service    just install; start it yourself
#   ./scripts/install.sh --prefix DIR    somewhere other than ~/.local/share/crundi
#   ./scripts/install.sh --as-user NAME  run as NAME (created if missing), system service
#   ./scripts/install.sh --as-root       really install for root (see below)
#   ./scripts/install.sh --grant-sudo    give that user passwordless sudo
#
# Run as root with no --as-user and it installs for a dedicated 'crundi' user
# instead of root. That is not tidiness: Claude Code REFUSES
# --dangerously-skip-permissions when it is running as root, so a root install
# silently loses that mode, and everything Claude does inherits root's git
# config and SSH keys.
#
# Re-running upgrades in place and keeps your data. Nothing is written outside
# the prefix, ~/.config/crundi and the systemd user unit.

set -euo pipefail

PREFIX=""
CONFIG_DIR=""
WITH_BROWSER=1""
UNIT_DIR=""
WITH_SERVICE=1
ASSUME_YES=0
MIN_NODE_MAJOR=20
SERVICE_USER=""       # non-empty => install for that user with a SYSTEM unit
AS_ROOT=0
GRANT_SUDO=0
PREFIX_SET=0

say()  { printf '\033[36m›\033[0m %s\n' "$*"; }
warn() { printf '\033[33m!\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[31m✗\033[0m %s\n' "$*" >&2; exit 1; }

while [ $# -gt 0 ]; do
  case "$1" in
    --prefix)     PREFIX="${2:?--prefix needs a directory}"; PREFIX_SET=1; shift 2 ;;
    --no-browser) WITH_BROWSER=0; shift ;;
    --as-user)    SERVICE_USER="${2:?--as-user needs a name}"; shift 2 ;;
    --grant-sudo) GRANT_SUDO=1; shift ;;
    --as-root)    AS_ROOT=1; shift ;;
    --no-service) WITH_SERVICE=0; shift ;;
    -y|--yes)     ASSUME_YES=1; shift ;;
    -h|--help)    sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *)            die "Unknown option: $1" ;;
  esac
done

# ─── Who this install belongs to ───
#
# An upgrade re-runs this with an explicit --prefix (that is how the in-app
# updater works), and it runs as the service user, not root — so this only ever
# fires on a genuine root install.
if [ "$(id -u)" -eq 0 ] && [ -z "$SERVICE_USER" ] && [ "$AS_ROOT" -eq 0 ] && [ "$PREFIX_SET" -eq 0 ]; then
  SERVICE_USER=crundi
  say "Running as root — installing for a dedicated '${SERVICE_USER}' user instead."
  say "Claude Code refuses --dangerously-skip-permissions as root, so a root install loses that mode."
  say "Pass --as-root to override."
fi

if [ -n "$SERVICE_USER" ]; then
  [ "$(id -u)" -eq 0 ] || die "--as-user needs root, so it can create the user and write a system unit."
  if ! id "$SERVICE_USER" >/dev/null 2>&1; then
    say "Creating user ${SERVICE_USER}"
    useradd -m -s /bin/bash -c 'Crundi server' "$SERVICE_USER"
  fi
  TARGET_HOME="$(getent passwd "$SERVICE_USER" | cut -d: -f6)"
  [ -n "$TARGET_HOME" ] || die "Could not find a home directory for ${SERVICE_USER}."
  [ "$PREFIX_SET" -eq 1 ] || PREFIX="${TARGET_HOME}/.local/share/crundi"
  CONFIG_DIR="${TARGET_HOME}/.config/crundi"
  UNIT_DIR=/etc/systemd/system

  # Opt-in, and worth being clear about what it does. Claude must not RUN as
  # root - Claude Code refuses --dangerously-skip-permissions when its own euid
  # is 0 - but on a box it effectively owns it still has to install packages and
  # manage services. Passwordless because a non-interactive session cannot
  # answer a password prompt.
  #
  # This is close to giving it root: anything it runs can escalate. The point is
  # that it escalates explicitly, and keeps the one property the CLI requires.
  if [ "$GRANT_SUDO" -eq 1 ]; then
    if [ -d /etc/sudoers.d ]; then
      printf '%s ALL=(ALL) NOPASSWD:ALL
' "$SERVICE_USER" > "/etc/sudoers.d/${SERVICE_USER}"
      chmod 440 "/etc/sudoers.d/${SERVICE_USER}"
      if command -v visudo >/dev/null 2>&1 && ! visudo -c -f "/etc/sudoers.d/${SERVICE_USER}" >/dev/null 2>&1; then
        rm -f "/etc/sudoers.d/${SERVICE_USER}"
        die "The sudoers snippet did not validate, so it was removed rather than left to break sudo."
      fi
      say "Granted ${SERVICE_USER} passwordless sudo"
    else
      warn "No /etc/sudoers.d — skipping --grant-sudo."
    fi
  fi
else
  TARGET_HOME="$HOME"
  [ "$PREFIX_SET" -eq 1 ] || PREFIX="${HOME}/.local/share/crundi"
  CONFIG_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/crundi"
  UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
  [ "$(id -u)" -eq 0 ] && warn "Installing for root. Claude will act with root's git config and SSH keys, and --dangerously-skip-permissions will not work."
fi

# ─── Source ───
# Works both from a checkout and from the release tarball, which has the same
# shape minus the git metadata.
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
[ -f "$SRC/package.json" ] || die "Cannot find package.json — run this from inside the Crundi directory."

# ─── Node ───
if ! command -v node >/dev/null 2>&1; then
  die "Node.js is not installed. Install Node ${MIN_NODE_MAJOR}+ and run this again:
     Debian/Ubuntu  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs
     Fedora         sudo dnf install -y nodejs
     Arch           sudo pacman -S nodejs npm"
fi
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
[ "$NODE_MAJOR" -ge "$MIN_NODE_MAJOR" ] || die "Node ${NODE_MAJOR} is too old. Crundi needs ${MIN_NODE_MAJOR} or newer."
say "Node $(node -v)"

# ─── Native modules ───
#
# node-pty has no prebuilt binary of its own, so it is normally compiled at
# install time — which means a C++ toolchain on a machine that may not want one.
# The release tarball avoids that entirely by shipping node_modules already
# built on CI.
#
# Whether those work HERE is only known by loading them. The Node ABI recorded
# in .prebuilt used to be the whole test, and it is not enough: 1.21.8-dev.11
# was built on a newer Ubuntu, its node-pty needed a newer glibc than this
# system has, the ABI matched, and the update went in with no terminal able to
# open. So the bundled modules are loaded with this Node, in the unpacked copy,
# BEFORE anything in the prefix is touched. One that does not load is rebuilt
# from source there and loaded again. If node-pty still will not load, or a
# module that works in the installed version would be lost, this stops with the
# install exactly as it was.

# What a C++ build needs and this machine lacks; empty when it is all here.
missing_toolchain() {
  local m=""
  command -v python3 >/dev/null 2>&1 || m="$m python3"
  command -v make    >/dev/null 2>&1 || m="$m make"
  { command -v c++ >/dev/null 2>&1 || command -v g++ >/dev/null 2>&1; } || m="$m g++"
  printf '%s' "$m"
}

# Make sure there is a C++ toolchain, offering to install one. $1 says what
# needs it. Dies when there is none and none can be installed.
ensure_toolchain() {
  local why="$1" MISSING PKG_CMD="" REPLY_OK=""
  MISSING="$(missing_toolchain)"
  [ -n "$MISSING" ] || return 0

  # Work out how this machine installs things, and offer to do it. Asking
  # first: this needs sudo, and running a package manager on someone's box
  # without saying so is not on.
  if   command -v apt-get >/dev/null 2>&1; then PKG_CMD="sudo apt-get update && sudo apt-get install -y python3 make g++"
  elif command -v dnf     >/dev/null 2>&1; then PKG_CMD="sudo dnf install -y python3 make gcc-c++"
  elif command -v yum     >/dev/null 2>&1; then PKG_CMD="sudo yum install -y python3 make gcc-c++"
  elif command -v pacman  >/dev/null 2>&1; then PKG_CMD="sudo pacman -S --needed --noconfirm python make gcc"
  elif command -v zypper  >/dev/null 2>&1; then PKG_CMD="sudo zypper install -y python3 make gcc-c++"
  elif command -v apk     >/dev/null 2>&1; then PKG_CMD="sudo apk add python3 make g++"
  fi

  if [ -z "$PKG_CMD" ]; then
    die "Missing build tools:${MISSING}
   ${why}, and this machine has no
   package manager I recognise. Install python3, make and a C++ compiler, then
   run this again."
  fi

  warn "Missing build tools:${MISSING}"
  say  "${why}."
  say  "Proposed:  ${PKG_CMD}"
  if [ "$ASSUME_YES" -eq 1 ]; then
    REPLY_OK=y
  elif [ -t 0 ]; then
    printf '  Install them now? [y/N] '
    read -r REPLY_OK </dev/tty || REPLY_OK=n
  else
    REPLY_OK=n
  fi
  case "${REPLY_OK:-n}" in
    [yY]*)
      say "Installing build tools"
      eval "$PKG_CMD" || die "Installing the build tools failed. Run it by hand and try again."
      ;;
    *)
      die "Cannot continue without a C++ toolchain (missing:${MISSING}).
   ${why}. Either run:
     ${PKG_CMD}
   or use a release tarball whose modules load on this system."
      ;;
  esac
}

# The modules of a tree that do not load: "name<TAB>status<TAB>fatal|warn<TAB>why"
# per line, nothing when all is well. $1 is the tree; with $2 (the install being
# replaced) a module that works there and not in $1 is fatal too.
native_problems() {
  local out args=(--root "$1" --porcelain)
  if [ -n "${2:-}" ] && [ -d "$2/node_modules" ]; then args+=(--installed "$2"); fi
  out="$(node "$SRC/scripts/check-native.mjs" "${args[@]}" 2>/dev/null)" || true
  # One line per module, always: without node-pty's the check itself did not
  # run, and that must not read as "all of them load".
  case $'\n'"$out" in
    *$'\nnode-pty\t'*) ;;
    *) die "Could not check the native modules in $1 (scripts/check-native.mjs did not run), so nothing was installed." ;;
  esac
  printf '%s\n' "$out" | awk -F'\t' '$2 != "ok" && !($2 == "absent" && $3 != "fatal")'
}

NODE_ABI="$(node -p 'process.versions.modules')"
PREBUILT=0
if [ -f "$SRC/.prebuilt" ] && [ -d "$SRC/node_modules" ]; then
  BUILT_ABI="$(cat "$SRC/.prebuilt" 2>/dev/null | tr -d '[:space:]')"
  PREBUILT=1
  if [ "$BUILT_ABI" != "$NODE_ABI" ]; then
    warn "Bundled modules were built for Node ABI ${BUILT_ABI}, this Node is ${NODE_ABI}. Loading them will tell."
  fi

  PROBLEMS="$(native_problems "$SRC" "$PREFIX")"
  if [ -n "$PROBLEMS" ]; then
    REBUILD=""
    MUST=""
    while IFS=$'\t' read -r n_name n_status n_fatal n_why; do
      [ -n "$n_name" ] || continue
      warn "Bundled ${n_name} does not load with this Node: ${n_why}"
      REBUILD="$REBUILD $n_name"
      if [ "$n_fatal" = "fatal" ]; then MUST="$MUST $n_name"; fi
    done <<<"$PROBLEMS"
    # Only what the install cannot go without is worth asking for a compiler.
    if [ -n "$MUST" ]; then
      ensure_toolchain "The bundled${MUST} cannot be used on this system as shipped and must be rebuilt from source (nothing in ${PREFIX} has been changed)"
    fi
    if [ -z "$(missing_toolchain)" ]; then
      # In the unpacked copy, not in the prefix: the install is not touched
      # until the result has loaded.
      say "Rebuilding${REBUILD} from source in ${SRC} — give it a minute"
      NPM_LOG="$(mktemp)"
      # shellcheck disable=SC2086
      if ! ( cd "$SRC" && npm_config_onnxruntime_node_install_cuda=skip npm rebuild $REBUILD ) >"$NPM_LOG" 2>&1; then
        warn "The rebuild failed. The last of the output:"
        tail -25 "$NPM_LOG" >&2
      fi
      rm -f "$NPM_LOG"
      PROBLEMS="$(native_problems "$SRC" "$PREFIX")"
    fi

    STOP=""
    while IFS=$'\t' read -r n_name n_status n_fatal n_why; do
      [ -n "$n_name" ] || continue
      if [ "$n_fatal" = "fatal" ]; then
        STOP="$STOP
     ${n_name}: ${n_why}"
      else
        warn "${n_name} does not load here (${n_why}). The server runs without it and nothing that works today is lost, so carrying on."
      fi
    done <<<"$PROBLEMS"
    if [ -n "$STOP" ]; then
      die "Not installing: these native modules do not load on this system, and rebuilding them from source did not help:${STOP}
   Nothing in ${PREFIX} was changed, so the version already installed keeps working."
    fi
    for n_name in $REBUILD; do
      printf '%s\n' "$PROBLEMS" | awk -F'\t' -v n="$n_name" '$1 == n { found = 1 } END { exit !found }' \
        || say "Rebuilt ${n_name} from source; it loads now"
    done
    # They are this Node's now.
    printf '%s\n' "$NODE_ABI" > "$SRC/.prebuilt" 2>/dev/null || true
  else
    say "Using the bundled prebuilt modules; they load here with this Node (ABI ${NODE_ABI}) — nothing to compile"
  fi
fi

if [ "$PREBUILT" -eq 0 ]; then
  ensure_toolchain "Crundi compiles node-pty (the terminal backend) when it is installed from source"
  say "Build tools present"
fi

# ─── Claude Code ───
# Not installed automatically: it is a separate tool with its own login, and
# quietly adding a global npm package on someone's behalf is not our call.
if command -v claude >/dev/null 2>&1; then
  say "Claude Code $(claude --version 2>/dev/null | head -1)"
else
  warn "Claude Code is not installed. Crundi will start, but every session will fail to launch."
  warn "  npm install -g @anthropic-ai/claude-code   (then run: claude)"
fi

# ─── Install ───
say "Installing to ${PREFIX}"
mkdir -p "$PREFIX"
# Owner-only from the start: the data folder holds secrets.json, .api-key and
# the login sessions. (The server tightens an existing folder at start too.)
mkdir -p -m 700 "$CONFIG_DIR"

# Copy rather than symlink: an upgrade should not break a running server by
# swapping files under it, and the source directory may well be a git checkout
# you keep working in.
for item in src scripts assets skills package.json package-lock.json; do
  [ -e "$SRC/$item" ] && cp -r "$SRC/$item" "$PREFIX/"
done
mkdir -p "$PREFIX/app"
[ -d "$SRC/app/vendor" ] && cp -r "$SRC/app/vendor" "$PREFIX/app/"
# src/homepool*.js import the homepool node script from app/.
[ -f "$SRC/app/homepool-node.js" ] && cp "$SRC/app/homepool-node.js" "$PREFIX/app/"

if [ "$PREBUILT" -eq 1 ]; then
  say "Copying the prebuilt modules"
  # Copied beside the old tree and swapped in, never over the top of it.
  #
  # node_modules holds programs as well as libraries, and an update runs while
  # the server it is updating is still up. cloudflared is one of those programs:
  # with any tunnel open it is executing from this very folder, and Linux will
  # not let a running program's file be written to ("Text file busy"). cp failed
  # on that one file, the script stopped there, and the update was left with new
  # code in place and no restart. A whole folder can be renamed out from under a
  # running program without disturbing it, so that is what happens here; the
  # tunnel keeps running from the old copy until it is next started.
  if [ "$SRC/node_modules" -ef "$PREFIX/node_modules" ]; then
    : # installing in place: there is nothing to copy
  else
    rm -rf "$PREFIX"/node_modules.new.* "$PREFIX"/node_modules.old.* 2>/dev/null || true
    NM_NEW="$PREFIX/node_modules.new.$$"
    NM_OLD="$PREFIX/node_modules.old.$$"
    cp -r "$SRC/node_modules" "$NM_NEW"
    if [ -d "$PREFIX/node_modules" ]; then mv "$PREFIX/node_modules" "$NM_OLD"; fi
    mv "$NM_NEW" "$PREFIX/node_modules"
    # Best effort: a leftover old copy costs disk, not correctness, and the
    # next install clears it.
    rm -rf "$NM_OLD" 2>/dev/null || true
  fi
  cp "$SRC/.prebuilt" "$PREFIX/" 2>/dev/null || true
else
say "Installing dependencies (production only) — this compiles node-pty, so give it a minute"
NPM_LOG="$(mktemp)"
if ! ( cd "$PREFIX" && npm_config_onnxruntime_node_install_cuda=skip npm ci --omit=dev --no-audit --no-fund ) >"$NPM_LOG" 2>&1; then
  # ci insists the lockfile match exactly; fall back before giving up.
  if ! ( cd "$PREFIX" && npm_config_onnxruntime_node_install_cuda=skip npm install --omit=dev --no-audit --no-fund ) >>"$NPM_LOG" 2>&1; then
    warn "Dependency install failed. The last of the output:"
    tail -25 "$NPM_LOG" >&2
    die "Full log: ${NPM_LOG}"
  fi
fi
rm -f "$NPM_LOG"
# Compiled a moment ago; a build that "worked" and does not load is no use.
PROBLEMS="$(native_problems "$PREFIX")"
while IFS=$'\t' read -r n_name n_status n_fatal n_why; do
  [ -n "$n_name" ] || continue
  [ "$n_fatal" = "fatal" ] && die "${n_name} was built but does not load: ${n_why}
   Crundi cannot open a terminal without it. Fix the cause and run this again."
  warn "${n_name} does not load (${n_why}); carrying on without it."
done <<<"$PROBLEMS"
fi

# ─── Headless browser ───
#
# Only the standalone server needs this. The desktop build ships Electron, which
# IS a browser host, so it drives the browser tools itself and provisioning a
# second browser there would be dead weight.
#
# Without it the MCP browser tools have nothing to drive: they used to refuse
# outright on a server, which was wrong — nothing about loading a page or taking
# a screenshot requires a desktop.
if [ "$WITH_BROWSER" -eq 1 ]; then
  BROWSER_DIR="${CONFIG_DIR}/data/chrome"

  # Chrome will not start without these. On a fresh server none of them are
  # present, and the failure is an unreadable "error while loading shared
  # libraries" rather than anything that names Chrome.
  if command -v apt-get >/dev/null 2>&1; then
    CHROME_LIBS="libatk1.0-0t64 libatk-bridge2.0-0t64 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 libasound2t64 libatspi2.0-0t64 libcups2t64 libpango-1.0-0 libcairo2"
    # The t64 names are Ubuntu 24.04+; fall back to the older ones elsewhere.
    if ! apt-cache show libatk1.0-0t64 >/dev/null 2>&1; then
      CHROME_LIBS="libatk1.0-0 libatk-bridge2.0-0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 libasound2 libatspi2.0-0 libcups2 libpango-1.0-0 libcairo2"
    fi
    say "Installing the browser's system libraries"
    if [ "$(id -u)" -eq 0 ]; then
      apt-get update -qq >/dev/null 2>&1 || true
      apt-get install -y --no-install-recommends $CHROME_LIBS >/dev/null 2>&1 || warn "Some browser libraries did not install; the browser tools may not start."
    elif command -v sudo >/dev/null 2>&1 && sudo -n true 2>/dev/null; then
      sudo apt-get update -qq >/dev/null 2>&1 || true
      sudo apt-get install -y --no-install-recommends $CHROME_LIBS >/dev/null 2>&1 || warn "Some browser libraries did not install; the browser tools may not start."
    else
      warn "No root: skipping the browser's system libraries. Install them, or re-run with sudo."
    fi
  else
    warn "Not a Debian/Ubuntu system — install Chrome's libraries yourself if the browser tools fail to start."
  fi

  # Chrome for Testing, pinned to whatever is current stable. Crundi keeps its
  # own copy rather than borrowing a puppeteer or playwright cache: those belong
  # to other projects, and Crundi itself now offers a button that deletes them.
  #
  # The version is PINNED in package.json, not resolved to whatever is current
  # stable at install time. Two servers installed a month apart would otherwise
  # be running different browsers, and "works on mine" would come down to which
  # day it was set up. Bumping it is a deliberate commit, tested like any other.
  CHROME_VER="$(node -p "require('${PREFIX}/package.json').chromeVersion || ''" 2>/dev/null)"
  if [ -z "$CHROME_VER" ]; then
    # No pin in this build: fall back to current stable rather than no browser.
    CFT_JSON="https://googlechromelabs.github.io/chrome-for-testing/last-known-good-versions.json"
    CHROME_VER="$(curl -fsSL --max-time 20 "$CFT_JSON" 2>/dev/null | tr ',' '\n' | grep -A2 '"Stable"' | grep '"version"' | head -1 | sed 's/.*"version":"\([^"]*\)".*/\1/')"
    [ -n "$CHROME_VER" ] && warn "No pinned browser version in this build; using current stable ${CHROME_VER}."
  fi
  if [ -z "$CHROME_VER" ]; then
    warn "No browser version to install; leaving the browser as it is."
  elif [ -x "${BROWSER_DIR}/linux-${CHROME_VER}/chrome-linux64/chrome" ]; then
    say "Browser already at ${CHROME_VER}"
  elif [ -x "${SRC}/chrome/linux-${CHROME_VER}/chrome-linux64/chrome" ]; then
    # The release tarball carries the browser, so a normal install never
    # touches the network for it — and an air-gapped one still gets a browser.
    say "Installing the bundled browser ${CHROME_VER}"
    mkdir -p "${BROWSER_DIR}"
    rm -rf "${BROWSER_DIR}/linux-${CHROME_VER}"
    cp -r "${SRC}/chrome/linux-${CHROME_VER}" "${BROWSER_DIR}/"
    chmod +x "${BROWSER_DIR}/linux-${CHROME_VER}/chrome-linux64/chrome" 2>/dev/null || true
    for old in "${BROWSER_DIR}"/linux-*; do
      [ "$old" = "${BROWSER_DIR}/linux-${CHROME_VER}" ] || rm -rf "$old"
    done
  else
    say "Downloading Chrome ${CHROME_VER} (about 180 MB)"
    CHROME_TMP="$(mktemp -d)"
    CHROME_URL="https://storage.googleapis.com/chrome-for-testing-public/${CHROME_VER}/linux64/chrome-linux64.zip"
    # unzip is not on a minimal server image (this one did not have it), so
    # python3's zipfile is the fallback rather than a hard dependency.
    unpack() {
      if command -v unzip >/dev/null 2>&1; then unzip -q "$1" -d "$2" 2>/dev/null && return 0; fi
      if command -v python3 >/dev/null 2>&1; then python3 -m zipfile -e "$1" "$2" 2>/dev/null && return 0; fi
      return 1
    }
    if curl -fsSL --max-time 300 -o "${CHROME_TMP}/chrome.zip" "$CHROME_URL" 2>/dev/null \
       && unpack "${CHROME_TMP}/chrome.zip" "${CHROME_TMP}"; then
      # python3 -m zipfile does not preserve the executable bit.
      chmod +x "${CHROME_TMP}/chrome-linux64/chrome" 2>/dev/null || true
      find "${CHROME_TMP}/chrome-linux64" -maxdepth 1 -type f -name 'chrome*' -exec chmod +x {} + 2>/dev/null || true
      mkdir -p "${BROWSER_DIR}/linux-${CHROME_VER}"
      rm -rf "${BROWSER_DIR}/linux-${CHROME_VER}/chrome-linux64"
      mv "${CHROME_TMP}/chrome-linux64" "${BROWSER_DIR}/linux-${CHROME_VER}/"
      # Only the current version is kept; old ones are 150 MB each of nothing.
      for old in "${BROWSER_DIR}"/linux-*; do
        [ "$old" = "${BROWSER_DIR}/linux-${CHROME_VER}" ] || rm -rf "$old"
      done
      say "Browser installed"
    else
      warn "Browser download failed (needs curl and unzip). The browser tools will stay unavailable."
    fi
    rm -rf "$CHROME_TMP"
  fi

  # Ubuntu 23.10+ blocks the unprivileged user namespaces Chrome's sandbox needs,
  # so without this profile Chrome can only run with --no-sandbox. Crundi falls
  # back to that rather than failing, but a sandboxed browser is the one we want
  # when it is loading pages nobody has vetted.
  CHROME_BIN="${BROWSER_DIR}/linux-${CHROME_VER}/chrome-linux64/chrome"
  if [ -n "$CHROME_VER" ] && [ -x "$CHROME_BIN" ] && [ -d /etc/apparmor.d ] \
     && [ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null || echo 0)" = "1" ]; then
    APPARMOR_PROFILE="abi <abi/4.0>,
include <tunables/global>

profile crundi-chrome \"${CHROME_BIN}\" flags=(unconfined) {
  userns,
  include if exists <local/crundi-chrome>
}"
    if [ "$(id -u)" -eq 0 ]; then
      printf '%s\n' "$APPARMOR_PROFILE" > /etc/apparmor.d/crundi-chrome
      apparmor_parser -r /etc/apparmor.d/crundi-chrome 2>/dev/null && say "Browser sandbox enabled (AppArmor)" || warn "Could not load the AppArmor profile; the browser will run unsandboxed."
    elif command -v sudo >/dev/null 2>&1 && sudo -n true 2>/dev/null; then
      printf '%s\n' "$APPARMOR_PROFILE" | sudo tee /etc/apparmor.d/crundi-chrome >/dev/null
      sudo apparmor_parser -r /etc/apparmor.d/crundi-chrome 2>/dev/null && say "Browser sandbox enabled (AppArmor)" || warn "Could not load the AppArmor profile; the browser will run unsandboxed."
    else
      warn "No root: the browser will run without its sandbox."
    fi
  fi
fi

# ─── Service ───
if [ "$WITH_SERVICE" -eq 1 ]; then
  if ! command -v systemctl >/dev/null 2>&1; then
    warn "systemd not found — skipping the service. Start it with: node ${PREFIX}/src/index.js"
    WITH_SERVICE=0
  fi
fi

# ─── Skills ───
#
# Crundi ships a skill telling Claude how to drive this machine: the MCP tools,
# and how to run, expose, test and hand over work on a Crundi host. It belongs to
# the USER's Claude config, not to the prefix, so every project on the box picks
# it up.
#
# That folder is shared with the user's own skills, so this does not copy over
# it. src/skills-sync.js installs each included skill if it is missing, replaces
# it in place if this release changed it, and touches no other skill there. The
# server runs the same routine at every start; doing it here as well means the
# skill is in place before the first chat.
if [ -d "$PREFIX/skills" ] && [ -f "$PREFIX/scripts/sync-skills.mjs" ]; then
  if SKILL_OUT="$(node "$PREFIX/scripts/sync-skills.mjs" --home "$TARGET_HOME" --source "$PREFIX/skills" 2>&1)"; then
    printf '%s\n' "$SKILL_OUT" | while IFS= read -r line; do
      if [ -n "$line" ]; then say "$line"; fi
    done
  else
    warn "Could not install Crundi's skills; the server will try again when it starts."
    if [ -n "$SKILL_OUT" ]; then warn "$SKILL_OUT"; fi
  fi
fi

# Everything under the prefix and the config dir was written by root; hand it
# to the user that will actually run it, or the service cannot read its own
# certificate, let alone write history.
if [ -n "$SERVICE_USER" ]; then
  say "Handing ${PREFIX} and ${CONFIG_DIR} to ${SERVICE_USER}"
  mkdir -p "$CONFIG_DIR"
  chown -R "${SERVICE_USER}:${SERVICE_USER}" "$PREFIX" "$CONFIG_DIR"
  # Written by root a moment ago, and unreadable to the service user otherwise.
  [ -d "${TARGET_HOME}/.claude/skills" ] && chown -R "${SERVICE_USER}:${SERVICE_USER}" "${TARGET_HOME}/.claude"
fi

# Run as root with an explicit --prefix inside someone's home (no service
# user): the files would stay root's, and the in-app updater, which runs as
# that user, could then never replace them ("not writable by this process").
# Hand the prefix, and any folder this made on the way to it, to the home's owner.
if [ -z "$SERVICE_USER" ] && [ "$(id -u)" -eq 0 ]; then
  HOME_OWNER=""
  case "$PREFIX" in
    /home/*/*) HOME_OWNER="$(stat -c %U "$(printf '%s' "$PREFIX" | cut -d/ -f1-3)" 2>/dev/null || true)" ;;
  esac
  if [ -n "$HOME_OWNER" ] && [ "$HOME_OWNER" != root ]; then
    say "Handing ${PREFIX} to ${HOME_OWNER}, whose home it is in"
    chown -R "${HOME_OWNER}:" "$PREFIX"
    d="$(dirname "$PREFIX")"
    while [ "$d" != "/" ] && [ "$d" != "/home" ]; do
      [ "$(stat -c %U "$d")" = root ] && chown "${HOME_OWNER}:" "$d"
      d="$(dirname "$d")"
    done
  fi
fi

# Nobody but the user running Crundi may read its config and data folders:
# folders 0700, files 0600 (go-rwx keeps the owner's own bits, so the browser
# downloaded into data/chrome still runs).
chmod 700 "$CONFIG_DIR" 2>/dev/null || true
[ -d "$CONFIG_DIR/data" ] && chmod 700 "$CONFIG_DIR/data" 2>/dev/null || true
find "$CONFIG_DIR" -maxdepth 2 \( -type f -o -type d \) -exec chmod go-rwx {} + 2>/dev/null || true

# A system unit running as the service user. Not a user unit: those need
# lingering to survive logout, and there is no login session here to linger.
if [ "$WITH_SERVICE" -eq 1 ] && [ -n "$SERVICE_USER" ]; then
  mkdir -p "$UNIT_DIR"
  cat > "$UNIT_DIR/crundi.service" <<UNIT
[Unit]
Description=Crundi
Documentation=https://github.com/TheRealFaruhaan/crundi
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=${SERVICE_USER}
Group=${SERVICE_USER}
ExecStart=$(command -v node) --no-deprecation ${PREFIX}/src/index.js
WorkingDirectory=${PREFIX}
# always, not on-failure: systemd counts termination by SIGTERM as a CLEAN
# stop, so on-failure leaves the service down when anything asks it to exit -
# including an update restarting itself.
Restart=always
RestartSec=5
Environment=NODE_ENV=production
Environment=HOME=${TARGET_HOME}
Environment=PATH=${TARGET_HOME}/.local/bin:/usr/local/bin:/usr/bin:/bin
# TLS_MODE binds 443 and 80, which are privileged. This grants exactly that and
# nothing else, so the server never has to run as root to answer on them.
AmbientCapabilities=CAP_NET_BIND_SERVICE
# Long-running services Crundi starts are children of this unit; without this
# they are killed the moment the unit restarts.
KillMode=mixed
TimeoutStopSec=20

[Install]
WantedBy=multi-user.target
UNIT

  # A system unit can normally only be managed by root, so the in-app updater
  # finished installing and then could not restart the very service it had just
  # replaced. This grants exactly one user the right to manage exactly one unit.
  if [ -d /etc/polkit-1/rules.d ]; then
    cat > /etc/polkit-1/rules.d/49-crundi.rules <<POLKIT
// Let ${SERVICE_USER} start, stop and restart crundi.service - and nothing
// else. Written by Crundi's installer so the in-app updater can restart the
// server after upgrading it.
polkit.addRule(function (action, subject) {
  if (action.id == "org.freedesktop.systemd1.manage-units" &&
      action.lookup("unit") == "crundi.service" &&
      subject.user == "${SERVICE_USER}") {
    return polkit.Result.YES;
  }
});
POLKIT
  else
    warn "No polkit rules directory — the in-app updater will not be able to restart the service."
  fi

  systemctl daemon-reload
  systemctl enable crundi.service >/dev/null 2>&1 || true
  systemctl restart crundi.service
  sleep 2
  if systemctl is-active --quiet crundi.service; then
    say "Service is running as ${SERVICE_USER}"
  else
    warn "Service did not start. Logs:  journalctl -u crundi -n 40 --no-pager"
  fi

elif [ "$WITH_SERVICE" -eq 1 ]; then
  mkdir -p "$UNIT_DIR"
  cat > "$UNIT_DIR/crundi.service" <<UNIT
[Unit]
Description=Crundi
Documentation=https://github.com/TheRealFaruhaan/crundi
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
ExecStart=$(command -v node) --no-deprecation ${PREFIX}/src/index.js
WorkingDirectory=${PREFIX}
Restart=on-failure
RestartSec=5
# Claude and the terminals it spawns inherit this environment, so it wants to
# look like a login shell rather than a bare service.
Environment=NODE_ENV=production
Environment=HOME=${HOME}
Environment=PATH=${HOME}/.local/bin:/usr/local/bin:/usr/bin:/bin
# Long-running services Crundi starts are children of this unit; without this
# they are killed the moment the unit restarts.
KillMode=mixed
TimeoutStopSec=20

[Install]
WantedBy=default.target
UNIT

  systemctl --user daemon-reload
  systemctl --user enable crundi.service >/dev/null 2>&1 || true

  # A user service normally stops at logout. Lingering is what makes this a
  # server rather than something that dies when you close SSH.
  if command -v loginctl >/dev/null 2>&1; then
    if ! loginctl show-user "$USER" --property=Linger 2>/dev/null | grep -q 'Linger=yes'; then
      say "Enabling lingering so Crundi runs without you logged in"
      loginctl enable-linger "$USER" 2>/dev/null \
        || warn "Could not enable lingering (needs sudo: sudo loginctl enable-linger $USER). Crundi will stop when you log out."
    fi
  fi

  systemctl --user restart crundi.service
  sleep 2
  if systemctl --user is-active --quiet crundi.service; then
    say "Service is running"
  else
    warn "Service did not start. Logs:  journalctl --user -u crundi -n 40 --no-pager"
  fi
fi

PORT="$(grep -sE '^WEB_PORT=' "$CONFIG_DIR/.env" | cut -d= -f2 || true)"
PORT="${PORT:-8888}"

cat <<DONE

  Crundi is installed.

    Open        http://localhost:${PORT}
    Data        ${CONFIG_DIR}
    Program     ${PREFIX}

  On first load it will ask you to set up a way to sign in. Until you do, that
  is the only thing it will let anyone do — but it is first-come, so do it
  before opening the port to anything you do not trust.

DONE

if [ "$WITH_SERVICE" -eq 1 ] && [ -n "$SERVICE_USER" ]; then
cat <<DONE
    Runs as     ${SERVICE_USER}
    Status      systemctl status crundi
    Logs        journalctl -u crundi -f
    Stop        systemctl stop crundi
    Upgrade     re-run this script, or use Settings in the app

  Claude Code logs in per user, so sign it in as the one that runs it:

    sudo -u ${SERVICE_USER} -H claude

DONE
elif [ "$WITH_SERVICE" -eq 1 ]; then
cat <<DONE
    Status      systemctl --user status crundi
    Logs        journalctl --user -u crundi -f
    Stop        systemctl --user stop crundi
    Upgrade     re-run this script

DONE
else
cat <<DONE
    Start       node ${PREFIX}/src/index.js

DONE
fi

say "Back up ${CONFIG_DIR} — it holds your projects list, history and sign-in credentials."
