#!/usr/bin/env bash
# Step 7 (B): worktrees made by hand in a seed's `trees` repository, one of each thing a status can meet, for
# read-compare.mjs to read through the new batched read and through a git that is too old for it.
#   step7-craft.sh <seed folder>       (the seed of pair.sh: <seed>/repos/app is `trees`)
# Writes nothing outside <seed>. Idempotent enough: a case already there is left.
set -euo pipefail
S="$1"; A="$S/repos/app"; H="$S/trees/hand"
g() { git -c user.name=Rv7 -c user.email=rv7@example.invalid -c protocol.file.allow=always "$@"; }
add() { local n="$1" at="$2"; shift 2; [ -d "$H/$n" ] || g -C "$A" worktree add -q "$@" "$H/$n" "$at"; } # add <name> <commit> [options]

# Names with spaces, quotes and other scripts, untracked; one tracked file changed.
add rv7-names dev -b rv7/names
( cd "$H/rv7-names" && printf x > 'a b.txt' && printf x > 'q"t.txt' && printf x > 'ü-ñ é.txt' && printf '\n// more\n' >> src/app.js )
# A rename, staged.
add rv7-rename dev -b rv7/rename
( cd "$H/rv7-rename" && { [ -f moved.md ] || g mv README.md moved.md; } )
# A conflict: a merge stopped half way.
add rv7-conflict dev -b rv7/conflict
( cd "$H/rv7-conflict" && if [ ! -f .git ] || ! g rev-parse -q --verify MERGE_HEAD >/dev/null; then
    printf 'theirs\n' > src/config.js && g commit -qam 'rv7: theirs' && g branch -f rv7/conflict-base dev~1 2>/dev/null || true
    g checkout -q -b rv7/conflict-other dev~1 2>/dev/null || g checkout -q rv7/conflict-other
    printf 'ours\n' > src/config.js && g commit -qam 'rv7: ours' && g checkout -q rv7/conflict
    g merge -q rv7/conflict-other >/dev/null 2>&1 || true
  fi )
# A submodule, committed in the branch, then changed inside (a new commit in it).
SUB="$S/rv7-subsrc"
if [ ! -d "$SUB" ]; then g init -q -b main "$SUB" && printf '.env\n' > "$SUB/.gitignore" && printf 'one\n' > "$SUB/s.txt" && g -C "$SUB" add -A && g -C "$SUB" commit -qm 'sub one'; fi
add rv7-sub dev -b rv7/sub
( cd "$H/rv7-sub" && if [ ! -f .gitmodules ]; then g submodule add -q "$SUB" lib && g commit -qm 'rv7: lib'; fi
  printf 'two\n' >> lib/s.txt && g -C lib commit -qam 'sub two' )
# Locked.
add rv7-locked dev -b rv7/locked
g -C "$A" worktree lock --reason 'rv7 test' "$H/rv7-locked" 2>/dev/null || true
# A folder it cannot read (its status warns, and goes on).
add rv7-unread dev -b rv7/unread
( cd "$H/rv7-unread" && mkdir -p secret && printf x > secret/f.txt && chmod 000 secret )
# An index.lock lying in its record.
add rv7-ilock dev -b rv7/ilock
: > "$A/.git/worktrees/rv7-ilock/index.lock"
# Upstreams: a local one ahead and behind; a remote one ahead; a gone one; none; detached.
add rv7-uplocal dev~1 -b rv7/uplocal
( cd "$H/rv7-uplocal" && g branch -q --set-upstream-to=dev && printf y > up.txt && g add up.txt && g commit -qm 'rv7: ahead of dev' )
add rv7-upremote dev -b rv7/upremote
( cd "$H/rv7-upremote" && g push -q -u origin rv7/upremote 2>/dev/null && printf z > r.txt && g add r.txt && g commit -qm 'rv7: ahead of origin' )
add rv7-upgone dev -b rv7/upgone
( cd "$H/rv7-upgone" && g push -q -u origin rv7/upgone 2>/dev/null && g push -q origin --delete rv7/upgone 2>/dev/null && g fetch -q --prune origin )
add rv7-noup dev~2 -b rv7/noup
add rv7-detached dev~1 --detach
# One git cannot read: its .git names a folder that is not there.
add rv7-broken dev -b rv7/broken
rm -f "$H/rv7-broken/.git"; printf 'gitdir: %s\n' "$S/nowhere" > "$H/rv7-broken/.git"
echo "rv7 cases in $H"
