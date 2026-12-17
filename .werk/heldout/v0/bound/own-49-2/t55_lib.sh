# Helper for the v0/55 tests: a work copy of the base project and the checkout's own command line.
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
. "$here/lib.sh"
fail() { echo "FAIL: $*"; exit 1; }
# run <args>: runs werk; stdout in $OUT, stderr in $ERR, exit code in $RC.
run() {
  ERR_FILE="$WORK/.stderr"
  OUT=$(bun "$root/server/cli/main.ts" "$@" 2>"$ERR_FILE"); RC=$?
  ERR=$(cat "$ERR_FILE")
  echo "\$ werk $*  (exit $RC)"; echo "$OUT"; echo "$ERR"
}
ok() { run "$@"; [ "$RC" -eq 0 ] || fail "exit $RC: werk $*"; }
lines() { [ -z "$1" ] && echo 0 || printf '%s\n' "$1" | wc -l | tr -d ' '; }
