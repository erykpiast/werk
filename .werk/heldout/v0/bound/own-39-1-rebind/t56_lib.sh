# Helpers for the v0/26 steps: a work copy of the base project and this checkout's own command line.
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
. "$here/lib.sh"
export BUN_OPTIONS="--tsconfig-override=$root/.werk-heldout/tsconfig.run.json"
fail() { echo "FAIL: $*"; exit 1; }
# The command line starts the server of the folder itself. Stop it when the test ends.
stop_server() {
  [ -f "$WORK/.werk/core.json" ] || return 0
  pid=$(sed -E 's/.*"pid":([0-9]+).*/\1/' "$WORK/.werk/core.json")
  kill -TERM "$pid" 2>/dev/null || true
  j=0; while kill -0 "$pid" 2>/dev/null && [ $j -lt 50 ]; do j=$((j + 1)); sleep 0.1; done
}
trap 'stop_server; rm -rf "$WORK"' EXIT
run() { OUT=$(bun "$root/core/program/src/cli.ts" "$@" 2>&1); rc=$?; OUT=$(printf '%s\n' "$OUT" | grep -v 'directory mismatch'); echo "\$ werk $*"; echo "$OUT"; }
ok() { run "$@"; [ $rc -eq 0 ] || fail "exit $rc: werk $*"; }
no() { run "$@"; [ $rc -ne 0 ] || fail "accepted: werk $*"; }
has() { echo "$OUT" | grep -iF -- "$1" >/dev/null || fail "missing '$1'"; }
hasnt() { echo "$OUT" | grep -iF -- "$1" >/dev/null && fail "unexpected '$1'"; return 0; }
# real <id> [extra add flags]: a real, open card under what.
real() { id=$1; shift; ok add "$id" --title "Card $id" --who me --why "Why of $id." "$@"; ok accept "$id" --actor you; }
# decide <id>: one option and one kill criterion, then decided.
decide() {
  ok add "$1:opt0" --kind option --title "Rejected choice" --why_not "It lost"
  ok link "$1:opt0" "$1" --type alternative_to
  ok accept "$1:opt0" --actor you
  ok kill "$1" --form revisit
  ok status "$1" decided
}
