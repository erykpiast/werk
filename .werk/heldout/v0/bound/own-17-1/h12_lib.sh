# Helper for the v0/12 tests: a work copy of the base project and the checkout's own command line.
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
: "${WERK_BASE:?WERK_BASE is not set}"
WORK=$(mktemp -d)
# The checkout's node_modules can lack the workspace links, so the @werk/* imports resolve through a tsconfig override.
export BUN_OPTIONS="--tsconfig-override=$root/.werk-heldout/tsconfig.run.json"
stop_core() {
  pid=$(sed -nE 's/.*"pid":([0-9]+).*/\1/p' "$WORK/.werk/core.json" 2>/dev/null)
  [ -n "$pid" ] && kill -TERM "$pid" 2>/dev/null
  return 0
}
trap 'stop_core; sleep 0.3; rm -rf "$WORK"' EXIT
cp -R "$WERK_BASE/." "$WORK/"
cd "$WORK"
fail() { echo "FAIL: $*"; exit 1; }
# run <args>: runs werk from the work copy; stdout and stderr in $OUT, exit code in $RC.
run() {
  OUT=$(bun "$root/core/program/src/cli.ts" "$@" 2>"$WORK/.stderr"); RC=$?
  ERR=$(grep -v "directory mismatch" "$WORK/.stderr")
  echo "\$ werk $*  (exit $RC)"; echo "$OUT"; echo "$ERR"
  OUT=$(printf '%s\n%s' "$OUT" "$ERR")
}
ok() { run "$@"; [ "$RC" -eq 0 ] || fail "exit $RC: werk $*"; }
no() { run "$@"; [ "$RC" -ne 0 ] || fail "accepted: werk $*"; }
has() { printf '%s\n' "$OUT" | grep -iF -- "$1" >/dev/null || fail "missing '$1'"; }
lacks() { printf '%s\n' "$OUT" | grep -iF -- "$1" >/dev/null && fail "unexpected '$1'"; return 0; }
ghost() { ok add "$1" --title "$2" --parent what --actor agent; }
