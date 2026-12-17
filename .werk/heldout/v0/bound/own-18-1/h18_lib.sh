# Helper for the v0/18 steps: a work copy of the base project and this checkout's own command line.
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
: "${WERK_BASE:?WERK_BASE is not set}"
WORK=$(mktemp -d)
cp -R "$WERK_BASE/." "$WORK/"
cd "$WORK"
export BUN_OPTIONS="--tsconfig-override=$root/.werk-heldout/tsconfig.run.json"
stop_core() {
  pid=$(sed -nE 's/.*"pid":([0-9]+).*/\1/p' "$WORK/.werk/core.json" 2>/dev/null)
  [ -n "$pid" ] && kill -TERM "$pid" 2>/dev/null
}
trap 'stop_core; rm -rf "$WORK"' EXIT
fail() { echo "FAIL: $*"; exit 1; }
# run <args>: runs werk; stdout in $OUT, both streams in $ALL, exit code in $RC.
run() {
  OUT=$(bun "$root/core/program/src/cli.ts" "$@" 2>"$WORK/.stderr"); RC=$?
  ERR=$(grep -v 'directory mismatch' "$WORK/.stderr")
  ALL="$OUT
$ERR"
  echo "\$ werk $*  (exit $RC)"; echo "$ALL"
}
ok() { run "$@"; [ "$RC" -eq 0 ] || fail "exit $RC: werk $*"; }
no() { run "$@"; [ "$RC" -ne 0 ] || fail "accepted: werk $*"; }
has() { printf '%s' "$ALL" | grep -Fqi -- "$1" || fail "output lacks: $1"; }
hasnt() { printf '%s' "$ALL" | grep -Fqi -- "$1" && fail "output has: $1"; return 0; }
# open_card <id> <title>: an accepted open card under what.
open_card() {
  ok add "$1" --title "$2" --why "Why $1." --body "Body of $1." --parent what
  ok accept "$1" --actor you
}
# decided <id> <title>: an accepted card that is decided.
decided() {
  open_card "$1" "$2"
  ok edit "$1" --who me
  ok add "$1:o" --kind option --title "Other way of $1" --why_not "Weighed and lost."
  ok link "$1:o" "$1" --type alternative_to
  ok accept "$1:o" --actor you
  ok kill "$1" --form manual --text "a test"
  ok status "$1" decided
}
# line_after <text>: the line that follows the first line holding the text, in $OUT.
line_after() { printf '%s\n' "$OUT" | grep -F -A1 -- "$1" | sed -n 2p; }
TODAY=$(date -u +%F)
# soft <message>: record a failed check and go on, so that the later checks of the step still run. finish ends the step.
BAD=""
soft() { echo "FAIL: $*"; BAD="$BAD
$*"; }
finish() { [ -z "$BAD" ] || { echo "FAILED CHECKS:$BAD"; exit 1; }; echo ok; }
