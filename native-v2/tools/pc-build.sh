#!/bin/bash
# The only way to build or test native-v2 on the owner's PC (phase 8 rules):
# tools/build.sh, one at a time on the machine's build lock, inside a memory
# cap so an overrun ends the build and never the PC, measured every time.
#
#   tools/pc-build.sh                          the client (as tools/build.sh)
#   tools/pc-build.sh -p crundi-chat           one crate
#   tools/pc-build.sh test -p crundi-core      tests, the same way
#
#   CRUNDI_BUILD_JOBS=<n>   jobs (default 4: raise to 6 only after builds that
#                           left over 4 GB free; 2 after any kill)
#   CRUNDI_BUILD_CAP=<n>G   the cap (default 10G)
#
# Refuses on a machine under 13 GB (the Crundi server): never build there.
# Each run adds a line to ~/.cache/crundi-native-logs/builds.tsv: when, HEAD,
# jobs, seconds, peak MB (the build's own memory, without file cache), least
# MB free on the PC meanwhile, exit code, arguments.
set -uo pipefail
cd "$(dirname "$0")/.."
mem() { awk -v k="$1:" '$1==k {print int($2/1024)}' /proc/meminfo; }
[ "$(mem MemTotal)" -ge 13000 ] || { echo "not here: native-v2 is built on the owner's PC only" >&2; exit 3; }
export CRUNDI_BUILD_JOBS="${CRUNDI_BUILD_JOBS:-4}"
CAP="${CRUNDI_BUILD_CAP:-10G}"
LOGS="$HOME/.cache/crundi-native-logs"; mkdir -p "$LOGS"
exec 8>/tmp/crundi-build.lock
flock -n 8 || { echo "waiting for the build lock" >&2; flock 8; }
for _ in $(seq 60); do [ "$(mem MemAvailable)" -ge 8000 ] && break; echo "waiting: $(mem MemAvailable) MB available, 8000 needed" >&2; sleep 20; done
[ "$(mem MemAvailable)" -ge 8000 ] || { echo "under 8 GB available for 20 minutes: not started" >&2; exit 4; }
UNIT="crundi-build-$$"; OUT=$(mktemp)
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
S=$(date +%s)
( # the sampler: ends with the build (its file goes)
  PEAK=0; LOW=$(mem MemAvailable)
  while [ -e "$OUT" ]; do
    CG=$(systemctl --user show -p ControlGroup --value "$UNIT.scope" 2>/dev/null)
    A=$(awk '$1=="anon" {print int($2/1048576)}' "/sys/fs/cgroup$CG/memory.stat" 2>/dev/null)
    [ -n "$CG" ] && [ "${A:-0}" -gt "$PEAK" ] && PEAK=$A
    F=$(mem MemAvailable); [ "$F" -lt "$LOW" ] && LOW=$F
    [ -e "$OUT" ] && echo "$PEAK $LOW" > "$OUT.n" && mv "$OUT.n" "$OUT.v"
    sleep 1
  done ) 8>&- & SP=$!
systemd-run --user --scope --quiet --unit="$UNIT" -p MemoryMax="$CAP" -p MemorySwapMax=0 tools/build.sh "$@" 8>&-
RC=$?
rm -f "$OUT"; wait $SP 2>/dev/null
read -r PEAK LOW < "$OUT.v"; rm -f "$OUT.v"
SECS=$(( $(date +%s) - S ))
printf '%s\t%s\t-j%s\t%ss\tpeak %s MB\tleast free %s MB\texit %s\t%s\n' "$(date -Is)" "$(git rev-parse --short HEAD)" \
  "$CRUNDI_BUILD_JOBS" "$SECS" "$PEAK" "$LOW" "$RC" "${*:-client}" | tee -a "$LOGS/builds.tsv"
journalctl --user -k --since "@$S" --no-pager 2>/dev/null | grep -i 'out of memory\|oom-kill' | tail -3
exit $RC
