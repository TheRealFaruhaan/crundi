#!/bin/bash
# Test on the Windows VM of the owner's PC (docker container win11): boots it,
# runs one command here (ssh to 127.0.0.1:2222, the web viewer on :8006),
# always shuts it down again. It takes most of the PC's memory, so it holds
# the build lock the whole time and waits for test runs to end. Checks that
# things work, never speed (owner, 23 Dec).
#
#   tools/pc-win.sh ./my-windows-checks.sh
set -uo pipefail
[ $# -gt 0 ] || { sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
avail() { awk '$1=="MemAvailable:" {print int($2/1024)}' /proc/meminfo; }
exec 8>/tmp/crundi-build.lock
flock -n 8 || { echo "waiting for the build lock" >&2; flock 8; }
for _ in $(seq 60); do [ "$(avail)" -ge 9000 ] && break; echo "waiting: $(avail) MB available, 9000 needed (a test run?)" >&2; sleep 20; done
[ "$(avail)" -ge 9000 ] || { echo "not enough memory: the VM was not started" >&2; exit 4; }
if [ "$(docker inspect -f '{{.State.Running}}' win11 2>/dev/null)" = true ]; then echo "the VM is already running: someone else's, left alone" >&2; exit 5; fi
trap 'docker stop -t 120 win11 >/dev/null; echo "VM: $(docker inspect -f "{{.State.Status}}" win11)" >&2' EXIT
trap 'exit 130' INT TERM HUP
docker start win11 >/dev/null || exit 6
UP=0
for _ in $(seq 120); do
  B=$( (exec 3<>/dev/tcp/127.0.0.1/2222; read -r -t 4 L <&3; echo "$L") 2>/dev/null )
  case "$B" in SSH-*) UP=1; break;; esac; sleep 5
done
[ "$UP" = 1 ] || { echo "no ssh from the VM after 10 minutes" >&2; exit 7; }
"$@" 8>&-
