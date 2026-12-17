# Helper for the v0/13 steps: a work copy of the base project and this checkout's own command line.
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
. "$here/lib.sh"
export BUN_OPTIONS="--tsconfig-override=$root/.werk-heldout/tsconfig.run.json"
stop_core() {
  pid=$(sed -nE 's/.*"pid":([0-9]+).*/\1/p' "$WORK/.werk/core.json" 2>/dev/null)
  [ -n "$pid" ] && kill -TERM "$pid" 2>/dev/null
}
trap 'stop_core; rm -rf "$WORK"' EXIT
fail() { echo "FAIL: $*"; exit 1; }
# run <args>: runs werk; output of both streams in $ALL, stdout in $OUT, exit code in $RC.
run() {
  OUT=$(bun "$root/core/program/src/cli.ts" "$@" 2>"$WORK/.stderr"); RC=$?
  ERR=$(cat "$WORK/.stderr"); ALL="$OUT
$ERR"
  echo "\$ werk $*  (exit $RC)"; echo "$ALL"
}
ok() { run "$@"; [ "$RC" -eq 0 ] || fail "exit $RC: werk $*"; }
has() { printf '%s' "$ALL" | grep -Eqi -- "$1" || fail "output lacks: $1"; }
hasnt() { printf '%s' "$ALL" | grep -Eqi -- "$1" && fail "output has: $1"; return 0; }
# mklog <name> <session> <position:kind:speaker:text>...: writes the chat log and the stored session of a conversation; positions not given hold filler.
mklog() {
  bun "$here/q13_mklog.ts" "$WORK" "$@" || fail "could not write the chat log"
}
