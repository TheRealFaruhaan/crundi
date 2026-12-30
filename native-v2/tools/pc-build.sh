#!/bin/bash
# The only way to build or test native-v2 on the owner's PC (phase 8 rules):
# tools/build.sh, one at a time on the machine's build lock, inside a memory
# cap so an overrun ends the build and never the PC, measured every time.
#
#   tools/pc-build.sh check -p crundi-chat     your own crates: the everyday turn
#   tools/pc-build.sh test -p crundi-core      their tests, the same way
#   CRUNDI_FULL="why" tools/pc-build.sh        the whole client: once a step,
#                                              when your work is ready to try
#   tools/pc-build.sh worker --release         the worker crate (../worker): small, any time
#   CRUNDI_JOINED=1 tools/pc-build.sh ...      --workspace or --release: only the
#                                              Director's or UAT's, on the joined tree
#
# Nobody does large builds on their own (owner, 23 Dec): the last two are
# refused without their variable.
#
#   CRUNDI_BUILD_JOBS=<n>   jobs (default 6 since 23 Dec: the first builds at -j4
#                           left over 8 GB free; 2 after any kill)
#   CRUNDI_BUILD_CAP=<n>G   the cap (default 10G)
#   CRUNDI_AFTER="<cmd>"    run after a build that worked, the lock still held
#                           (copy what it made out of the shared folder before
#                           another tree's build replaces it); its fail fails the run.
#                           It runs with CRUNDI_BUILD_LOCKED=1, so a script that takes
#                           the lock itself (package/check.sh) does not wait for it
#
# Refuses on a machine under 13 GB (the Crundi server): never build there.
# Each run adds a line to ~/.cache/crundi-native-logs/builds.tsv: when, HEAD,
# jobs, seconds, peak MB (the build's own memory, without file cache), least
# MB free on the PC meanwhile, exit code, arguments.
set -uo pipefail
cd "$(dirname "$0")/.."
mem() { awk -v k="$1:" '$1==k {print int($2/1024)}' /proc/meminfo; }
[ "$(mem MemTotal)" -ge 13000 ] || { echo "not here: native-v2 is built on the owner's PC only" >&2; exit 3; }
export CRUNDI_BUILD_JOBS="${CRUNDI_BUILD_JOBS:-6}"
CAP="${CRUNDI_BUILD_CAP:-10G}"
KIND=full; [ "${1:-}" = worker ] && KIND=worker
[ $KIND = worker ] || for a in "$@"; do case "$a" in -p|--package|-p?*|--package=*) [ $KIND = joined ] || KIND=crate;; --workspace|--all|--release|-r) KIND=joined;; esac; done
if [ $KIND = joined ] && [ -z "${CRUNDI_JOINED:-}" ]; then echo "--workspace and --release are run once, on the joined tree (CRUNDI_JOINED=1: the Director's or UAT's). Use -p <your crate>." >&2; exit 5; fi
if [ $KIND = full ] && [ -z "${CRUNDI_FULL:-}${CRUNDI_JOINED:-}" ]; then echo "the whole client: once a step, when your work is ready to try (CRUNDI_FULL=\"why\"). Use check or test -p <your crate>." >&2; exit 5; fi
LOGS="$HOME/.cache/crundi-native-logs"; mkdir -p "$LOGS"
exec 8>/tmp/crundi-build.lock
# (The lock is let go while there is too little memory: a build that waits for that holds nobody up.)
for i in $(seq 61); do
  flock -n 8 || { echo "waiting for the build lock" >&2; flock 8; }
  [ "$(mem MemAvailable)" -ge 8000 ] && break
  flock -u 8
  [ "$i" = 61 ] && { echo "under 8 GB available for 20 minutes: not started" >&2; exit 4; }
  echo "waiting: $(mem MemAvailable) MB available, 8000 needed" >&2; sleep 20
done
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
# (The lock is ours until this script ends: fd 8 is still open here.)
if [ $RC = 0 ] && [ -n "${CRUNDI_AFTER:-}" ]; then CRUNDI_BUILD_LOCKED=1 bash -c "$CRUNDI_AFTER" 8>&- || RC=$?; fi
rm -f "$OUT"; wait $SP 2>/dev/null
read -r PEAK LOW < "$OUT.v"; rm -f "$OUT.v"
SECS=$(( $(date +%s) - S ))
printf '%s\t%s\t-j%s\t%ss\tpeak %s MB\tleast free %s MB\texit %s\t%s\n' "$(date -Is)" "$(git rev-parse --short HEAD)" \
  "$CRUNDI_BUILD_JOBS" "$SECS" "$PEAK" "$LOW" "$RC" "${*:-client}${CRUNDI_FULL:+ ($CRUNDI_FULL)}" | tee -a "$LOGS/builds.tsv"
journalctl -k --since "@$S" --no-pager 2>/dev/null | grep -i 'out of memory\|oom-kill' | tail -3
exit $RC
