#!/bin/bash
# A Windows build (x86_64-pc-windows-msvc) cross-built on this Linux PC, for
# the Windows VM (tools/pc-win.sh, tools/win-check.mjs) when CI cannot make
# one (nobody pushes in a factory run). It goes through tools/pc-build.sh like
# every other build on the PC: the shared folder, the lock, the cap, the jobs,
# its line in builds.tsv.
#
#   tools/build-windows.sh                         crundi-v2.exe (debug) into .bin/windows/
#   WIN_OUT=.bin/windows-before WIN_NOTE="why" tools/build-windows.sh
#                                                  the same into another folder, its
#                                                  FROM with a line saying what it is
#   tools/build-windows.sh check -p crundi-chat    any pc-build.sh command, for Windows
#   tools/build-windows.sh test -p gpui-pre-windows --no-run   G's unit tests, built
#
# Its tools, no sudo, in ~/.cache/crundi-native-tools (next-2.md, G):
#   llvm21/   clang-cl, lld-link, llvm-lib: Ubuntu's clang-21, lld-21, llvm-21
#             debs, unpacked with dpkg -x (they use the system's libLLVM 21)
#   bin/      cargo-xwin (its release binary)
#   xwin/     the MSVC CRT and Windows SDK, fetched by cargo-xwin once (1.2 GB;
#             fetching them accepts Microsoft's licence for them)
# Not made here: crundi-browser-host.exe (CEF's Windows files and cmake), so
# browser panels need CI's host beside this exe.
set -euo pipefail
cd "$(dirname "$0")/.."
T="$HOME/.cache/crundi-native-tools"
LLVM="$T/llvm21/root/usr/lib/llvm-21/bin"
[ -x "$LLVM/clang-cl" ] && [ -x "$T/bin/cargo-xwin" ] || { echo "the cross tools are missing in $T (see this file's head)" >&2; exit 2; }
export PATH="$T/bin:$LLVM:$HOME/.cargo/bin:$PATH"
# (Before cargo-xwin env: it asks cargo and rustc, which are rustup's stable then, never a distro's.)
export RUSTUP_TOOLCHAIN="${RUSTUP_TOOLCHAIN:-stable}"
export XWIN_CACHE_DIR="$T/xwin"
eval "$(cargo-xwin env --target x86_64-pc-windows-msvc 2>/dev/null)"
if [ $# -eq 0 ]; then
  WIN_OUT="${WIN_OUT:-.bin/windows}"
  mkdir -p "$WIN_OUT"
  # (Copied out of the shared folder while pc-build.sh still holds the lock, F45:
  # another tree's Windows build cannot replace it in between.)
  EXE="$HOME/.cache/crundi-native-target/x86_64-pc-windows-msvc/debug/crundi-v2.exe"
  CRUNDI_AFTER="cp -f '$EXE' '$WIN_OUT/'" tools/pc-build.sh -p crundi-app --target x86_64-pc-windows-msvc
  { printf '%s %s %s\n' "$(pwd -P)" "$(git rev-parse --short HEAD 2>/dev/null)" "$(date -Is)"; [ -n "${WIN_NOTE:-}" ] && printf '%s\n' "$WIN_NOTE"; } > "$WIN_OUT/FROM"
  echo "the Windows client: $(cd "$WIN_OUT" && pwd -P)/crundi-v2.exe"
else
  CMD=$1; shift
  tools/pc-build.sh "$CMD" --target x86_64-pc-windows-msvc "$@"
fi
