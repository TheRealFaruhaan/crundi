#!/bin/bash
# The architecture's rule 2 (ARCHITECTURE.md): no cx.refresh_windows() and
# no window.refresh() anywhere in native-v2 (both drop every view cache in
# the window). CI runs this; tools/build.sh runs it before every build.
# Comments don't count; code does, in any crate.
#
#   tools/check.sh                    every check below
#   tools/check.sh --names <path...>  only this: the old names of the theme
#     (crates/theme/src/lib.rs, all below "The names of before") used in the
#     .rs files under the paths, as file:line:T::name. Fails when there are
#     any: a rebuilt file holds none. A path is taken from where you stand, or
#     else from native-v2.
set -euo pipefail
FROM=$PWD
cd "$(dirname "$0")/.."

if [ "${1:-}" = --names ]; then
  shift
  [ $# -gt 0 ] || { echo "usage: tools/check.sh --names <path...>" >&2; exit 2; }
  # The names from the boundary comment to the end of its `impl`.
  OLD=$(awk '/^ *\/\/ ═══ The names of before/ { on = 1 } on && /^}/ { exit } on && /^    pub (const fn|const|fn) / { n = $0; sub(/^    pub (const fn|const|fn) /, "", n); sub(/[^A-Za-z0-9_].*/, "", n); print n }' crates/theme/src/lib.rs | paste -sd'|' -)
  [ -n "$OLD" ] || { echo "check: \"The names of before\" is not in crates/theme/src/lib.rs" >&2; exit 2; }
  PATHS=()
  for p in "$@"; do
    if [ -e "$FROM/$p" ]; then PATHS+=("$(realpath --relative-to=. "$FROM/$p")")
    elif [ -e "$p" ]; then PATHS+=("$p")
    else echo "check: no such path: $p" >&2; exit 2; fi
  done
  # Whole-line comments don't count, as below.
  HITS=$(grep -rnE "\bT::($OLD)\b" "${PATHS[@]}" -H --include='*.rs' | grep -vE '^[^:]+:[0-9]+:\s*//' \
    | awk -v names="$OLD" 'BEGIN { split(names, a, "|"); for (i in a) old[a[i]] = 1 }
        { at = $0; match(at, /^[^:]+:[0-9]+:/); at = substr(at, 1, RLENGTH); rest = substr($0, RLENGTH + 1)
          while (match(rest, /(^|[^A-Za-z0-9_])T::[A-Za-z0-9_]+/)) {
            n = substr(rest, RSTART, RLENGTH); sub(/^.*T::/, "", n); rest = substr(rest, RSTART + RLENGTH)
            if (n in old) print at "T::" n } }' || true)
  if [ -n "$HITS" ]; then
    echo "$HITS"
    echo "check: $(wc -l <<< "$HITS") uses of the theme's old names (take the names above \"The names of before\" in crates/theme/src/lib.rs)" >&2
    exit 1
  fi
  echo "check: none of the theme's old names under $*"
  exit 0
fi

HITS=$(grep -rnE '(\.refresh_windows\s*\(|\bwindow\s*\.\s*refresh\s*\(|\bcx\s*\.\s*refresh\s*\()' crates --include='*.rs' | grep -vE '^[^:]+:[0-9]+:\s*//' || true)
if [ -n "$HITS" ]; then
  echo "native-v2 rule 2: no refresh_windows() / window.refresh() (notify the view that changed instead):" >&2
  echo "$HITS" >&2
  exit 1
fi
echo "check: no window refresh in native-v2"

# One window is never taken for granted (docs/build/redesign-8-windows.md 9):
# no "the first window" or "the active one, else the first" outside
# shell/src/lib.rs and widgets/src/win.rs (the only window before the main one is named). Use the event's window, crundi_widgets::win::here (the
# window being updated, else the main one), crundi_shell::main_window or
# crundi_workbench::window::window_of. The files listed are their owners'
# to change (W-C's leftovers, named in the windows doc); none is added.
OLD_FIRST='crates/operations/src/panels.rs|crates/operations/src/skills/common.rs|crates/operations/src/services/kit.rs|crates/planning/src/util.rs|crates/workspace/src/media/go.rs|crates/desktop/src/inbox/store.rs'
FIRST=$(grep -rnE '(windows\(\)\s*\.\s*first\(\)|windows\(\)\s*\.\s*into_iter\(\)\s*\.\s*next\(\)|active_window\(\)\s*\.\s*or)' crates --include='*.rs' | grep -vE '^[^:]+:[0-9]+:\s*//' | grep -vE "^(crates/shell/src/lib.rs|crates/widgets/src/win.rs|$OLD_FIRST):" || true)
if [ -n "$FIRST" ]; then
  echo "native-v2: no first or active window taken for granted (windows doc 9; use the event's window or crundi_widgets::win::here):" >&2
  echo "$FIRST" >&2
  exit 1
fi
echo "check: no window taken for granted in native-v2"

# No merge-conflict markers in native-v2/ or .github/ (F33: a sync once
# committed them into 5 files unnoticed). A file is flagged when a line starts
# with "<<<<<<< " or ">>>>>>> " (or is exactly the marker); a lone "======="
# counts only in a file that also has one of those, since markdown uses a row
# of = to underline a heading. Binary files are skipped.
ROOTS=(.)
[ -d ../.github ] && ROOTS+=(../.github)
CONFLICT=$(grep -rlIE '^(<<<<<<<|>>>>>>>)( |$)' "${ROOTS[@]}" --exclude-dir=.git || true)
if [ -n "$CONFLICT" ]; then
  echo "merge-conflict markers (resolve them before building):" >&2
  while IFS= read -r f; do grep -nE '^(<<<<<<<|=======|>>>>>>>)( |$)' "$f" | sed "s|^|$f:|" >&2; done <<< "$CONFLICT"
  exit 1
fi
echo "check: no merge-conflict markers in native-v2 or .github"

# The icons are Crundi's (tools/gen-icons.mjs): crates/theme/src/icons.rs is
# generated from ICON_PATHS in src/webapp-html.js, and every IconName a screen
# uses is in tools/icon-map.json (mapped to a Crundi icon, or kept on purpose).
if command -v node >/dev/null 2>&1; then
  node tools/gen-icons.mjs --check
else
  echo "check: icons skipped (no node)"
fi
