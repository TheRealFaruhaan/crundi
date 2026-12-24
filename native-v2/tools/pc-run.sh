#!/bin/bash
# Run the client, a suite or a test server on the owner's PC in its own
# memory-capped group, first in line if memory runs out, so that an overrun
# ends the test and never his client, his worker or a chat.
#
#   tools/pc-run.sh node test/shell.mjs …
#   CRUNDI_RUN_CAP=<n>G   the cap (default 5G: client, browser host, server)
#
# Never on the owner's desktop: Wayland is unset, and unless DISPLAY is an
# Xvfb already (xvfb-run around it) the command runs on an Xvfb of its own.
#
# Not for builds: tools/pc-build.sh.
set -euo pipefail
[ $# -gt 0 ] || { sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
unset WAYLAND_DISPLAY WAYLAND_SOCKET
export XDG_SESSION_TYPE=x11
# Is DISPLAY an Xvfb (ours or the caller's xvfb-run)? Otherwise start one.
if [ -z "${DISPLAY:-}" ] || ! pgrep -a Xvfb | grep -qE "Xvfb ${DISPLAY}( |$)"; then
  exec xvfb-run -a -s "-screen 0 1920x1080x24" "$0" "$@"
fi
exec systemd-run --user --scope --quiet -p MemoryMax="${CRUNDI_RUN_CAP:-5G}" -p MemorySwapMax=0 \
  /bin/sh -c 'echo 1000 > /proc/self/oom_score_adj; exec "$@"' sh "$@"
