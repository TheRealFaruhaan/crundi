#!/bin/bash
# The one build entry for native-v2 (ARCHITECTURE.md, "Building"): the one
# shared build folder (CARGO_TARGET_DIR=$HOME/.cache/crundi-native-target),
# two jobs, one build at a time across everyone (the shared lock), and the
# kernel kills this build first if memory runs out, never Crundi. The
# no-refresh check (tools/check.sh) runs first; it fails the build on a
# cx.refresh_windows() or window.refresh().
#
#   tools/build.sh                     the client (crates/app: debug/crundi-v2)
#   tools/build.sh -p crundi-chat      one crate
#   tools/build.sh --release           a release build (the frame budget's numbers)
#   tools/build.sh test --workspace    cargo test, the same way (the same lock and touch)
#   tools/build.sh check -p crundi-chat  cargo check: errors only, the cheapest
#   tools/build.sh worker --release    the worker crate (../worker), into worker/ of the shared folder
#
#   CRUNDI_BUILD_JOBS=<n>              more jobs where the machine is yours (default 2)
#
# The shared folder holds one debug/crundi-v2 for every worktree: the last
# build's. So a build that made the client links its binaries into this
# worktree's own native-v2/.bin/<debug|release>/ (with FROM: the worktree,
# its HEAD, when), and the suites (test/lib.mjs) and measure-pc run that copy
# by default, never another worktree's (F118).
#
# Before cargo runs, sources are touched when the last build came from another
# worktree (native-gpui's F18: crates of the same name and version in two
# worktrees share the folder). Never set CARGO_INCREMENTAL=0.
set -euo pipefail
cd "$(dirname "$0")/.."
tools/check.sh
# The worker crate (../worker) the same way, in its own folder inside the
# shared one (worker/): tools/build.sh worker [test|check] [cargo args].
WORKER=0; [ "${1:-}" = worker ] && { WORKER=1; shift; }
CMD=build; case "${1:-}" in build|test|check) CMD=$1; shift;; esac
# rustup's stable toolchain, named here: never the first cargo in PATH. The
# PC also has Ubuntu's /usr/bin/cargo (1.93), too old for the worker's
# sysinfo (1.95) and for what GitHub builds with (card 3bb5b003f629ff04).
RUSTUP_BIN="$HOME/.cargo/bin"
[ -x "$RUSTUP_BIN/rustup" ] && [ -x "$RUSTUP_BIN/cargo" ] || { echo "rustup is not in $RUSTUP_BIN: install it (https://rustup.rs), never a distro cargo" >&2; exit 2; }
export PATH="$RUSTUP_BIN:$PATH"
export RUSTUP_TOOLCHAIN="${RUSTUP_TOOLCHAIN:-stable}"
export CARGO_TARGET_DIR="$HOME/.cache/crundi-native-target"
echo "rust: $(rustc -V), $(rustc --print sysroot)" >&2
# Keep 20 GB free on / (the machine is shared): the worker's build too.
FREE=$(df --output=avail -BG / | tail -1 | tr -dc 0-9)
if [ "${FREE:-0}" -lt 20 ]; then echo "only ${FREE} GB free on /: below the 20 GB floor; clean first (old target folders, cargo clean in the shared one)" >&2; exit 1; fi
if [ "$WORKER" = 1 ]; then
  export CARGO_TARGET_DIR="$CARGO_TARGET_DIR/worker"
  export CARGO_BUILD_JOBS="${CRUNDI_BUILD_JOBS:-2}"
  unset CARGO_INCREMENTAL
  echo 1000 > /proc/self/oom_score_adj 2>/dev/null || true
  cd ../worker
  S=$(date +%s)
  cargo "$CMD" -j"$CARGO_BUILD_JOBS" "$@"
  echo "worker $CMD took $(( $(date +%s) - S )) s" >&2
  exit 0
fi
JOBS="${CRUNDI_BUILD_JOBS:-2}"
export CARGO_BUILD_JOBS="$JOBS"
unset CARGO_INCREMENTAL
# The version the client tells the server (core api.rs client_tag): the
# release's, from the root package.json, unless one is given. A build without
# it would call itself 0.1.0, which sends no tag (MIN_CLIENT would refuse it).
if [ -z "${CRUNDI_VERSION:-}" ]; then
  CRUNDI_VERSION=$(sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' ../package.json | head -1)
  export CRUNDI_VERSION
fi
echo 1000 > /proc/self/oom_score_adj 2>/dev/null || true
mkdir -p "$CARGO_TARGET_DIR"
exec 9>"$CARGO_TARGET_DIR/.area-build.lock"
flock 9
HERE=$(pwd -P)
LAST="$CARGO_TARGET_DIR/.v2-last-worktree"
OTHER=""
[ -f "$LAST" ] && OTHER=$(find "$CARGO_TARGET_DIR/debug/build" "$CARGO_TARGET_DIR/release/build" -mindepth 2 -maxdepth 2 -path '*/crundi-*' -newer "$LAST" -print -quit 2>/dev/null || true)
if [ "$(cat "$LAST" 2>/dev/null)" != "$HERE" ] || [ -n "$OTHER" ]; then
  # (vendor/ too: the patched gpui is a crate of the same name and version
  # in every worktree, F247.)
  find crates vendor -name '*.rs' -path '*/src/*' -exec touch {} +
  find crates vendor -name 'Cargo.toml' -exec touch {} +
  echo "sources touched: the last build was from $(cat "$LAST" 2>/dev/null || echo nowhere)" >&2
fi
# Marked before cargo runs: a build that fails part way has still left this
# worktree's crates in the folder, so the next build from another worktree
# touches its own sources (F247: a failed build left a stale client).
echo "$HERE" > "$LAST"
PEAKS=/tmp/crundi-v2-peaks-$$.log
tools/rustc-peak.sh "$PEAKS" & PK=$!
trap 'kill $PK 2>/dev/null; rm -f "$PEAKS" "$PEAKS.tmp"' EXIT
S=$(date +%s)
cargo "$CMD" -j"$JOBS" "$@"
# The client's browser host with it, from the same sources: the shared folder's
# may be another worktree's, and a host and a client of two trees do not speak
# the same messages (pages crashed: 24 Dec). A few seconds when it is current.
WHOLE=1; HOSTARGS=(); for a in "$@"; do case "$a" in -p*|--package*|--workspace|--all) WHOLE=0;; --release|-r) HOSTARGS=(--release);; esac; done
if [ "$CMD" = build ] && [ "$WHOLE" = 1 ]; then cargo build -j"$JOBS" -p crundi-browser-host "${HOSTARGS[@]}"; fi
# (Stamped again once it succeeded: the marker is newer than this build's
# own outputs, so the next build from here touches nothing.)
echo "$HERE" > "$LAST"
# (Only a build of the client: not one crate's, whose client would be stale,
# nor an example's, test's or bench's: cargo did not make the client then, and
# the shared folder's may be another worktree's (round 9, 25 Dec); nor one
# for another system (--target: tools/build-windows.sh puts its own).)
APP=1; PREV=""; for a in "$@"; do case "$PREV" in -p|--package) [ "$a" = crundi-app ] || APP=0;; esac; case "$a" in --example*|--examples|--test*|--tests|--bench*|--benches|--target*) APP=0;; esac; PREV="$a"; done
if [ "$CMD" = build ] && [ "$APP" = 1 ]; then
  PROFILE=debug; for a in "$@"; do [ "$a" = --release ] && PROFILE=release; done
  mkdir -p ".bin/$PROFILE"
  for b in crundi-v2 crundi-v2-floor; do
    F="$CARGO_TARGET_DIR/$PROFILE/$b"
    # (cargo just made it from this worktree's sources: up to date.)
    if [ -f "$F" ]; then ln -f "$F" ".bin/$PROFILE/$b" 2>/dev/null || cp -f "$F" ".bin/$PROFILE/$b"; fi
  done
  # The browser host and CEF's files beside it, as tools/stage-browser.sh put
  # them beside the shared binary (symlinks; the host as it was last built).
  T="$CARGO_TARGET_DIR/$PROFILE"
  [ -f "$T/crundi-browser-host" ] && { ln -f "$T/crundi-browser-host" ".bin/$PROFILE/" 2>/dev/null || cp -f "$T/crundi-browser-host" ".bin/$PROFILE/"; }
  find "$T" -maxdepth 1 -type l -exec cp -P -f {} ".bin/$PROFILE/" \;
  printf '%s %s %s\n' "$HERE" "$(git rev-parse --short HEAD 2>/dev/null)" "$(date -Is)" > ".bin/$PROFILE/FROM"
  echo "this worktree's client: $HERE/.bin/$PROFILE/crundi-v2"
fi
echo "build took $(( $(date +%s) - S )) s; top rustc peaks:"; sleep 1.2; head -5 "$PEAKS" 2>/dev/null || true
