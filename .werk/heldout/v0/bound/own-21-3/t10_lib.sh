# Helper for the v0/10 tests: scratch projects copied from the base, served by this checkout's own command line.
: "${WERK_BASE:?WERK_BASE is not set}"
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/.." && pwd)
SCRATCH=$(mktemp -d)
SERVE_PID=""
stop_all() {
  [ -z "$SERVE_PID" ] || kill "$SERVE_PID" 2>/dev/null
  for lock in "$SCRATCH"/*/.werk/core.json; do
    [ -f "$lock" ] || continue
    pid=$(sed -n 's/.*"pid" *: *\([0-9][0-9]*\).*/\1/p' "$lock" 2>/dev/null)
    [ -z "$pid" ] || kill "$pid" 2>/dev/null
  done
  rm -rf "$SCRATCH"
}
trap stop_all EXIT
fail() { echo "FAIL: $*"; exit 1; }
# The code to run: the checkout when its workspace links exist, else a copy of the tracked files that installs them.
CODE=$ROOT
if [ ! -e "$ROOT/core/program/node_modules/@werk/wire" ]; then
  CODE=$SCRATCH/code
  mkdir -p "$CODE"
  (cd "$ROOT" && git ls-files -z | xargs -0 -I{} sh -c 'mkdir -p "$1/$(dirname "$2")" && cp -P "$2" "$1/$2"' _ "$CODE" {})
  (cd "$CODE" && bun install --frozen-lockfile >/dev/null 2>&1) || { echo "could not install dependencies"; exit 2; }
fi
new_project() {
  mkdir -p "$SCRATCH/$1"
  cp -R "$WERK_BASE/." "$SCRATCH/$1/"
}
# serve_in <dir>: runs `werk serve` there in the background and waits until it serves.
serve_in() {
  (cd "$1" && exec bun "$CODE/core/program/src/cli.ts" serve --idle-exit-ms=300000) >"$SCRATCH/serve.out" 2>&1 &
  SERVE_PID=$!
  i=0
  while ! grep -q "serving" "$SCRATCH/serve.out" 2>/dev/null; do
    i=$((i + 1))
    [ $i -le 600 ] || { echo "serve did not report"; cat "$SCRATCH/serve.out"; exit 1; }
    kill -0 "$SERVE_PID" 2>/dev/null || { echo "serve exited"; cat "$SCRATCH/serve.out"; exit 1; }
    sleep 0.05
  done
}
# run <args>: runs werk in the current folder; stdout and stderr in $OUT, exit code in $RC.
run() {
  OUT=$(bun "$CODE/core/program/src/cli.ts" "$@" 2>&1); RC=$?
  echo "\$ werk $*  (exit $RC)"; echo "$OUT"
}
ok() { run "$@"; [ "$RC" -eq 0 ] || fail "exit $RC: werk $*"; }
# expect <code> <pattern> <args>: the call exits with the code and prints the pattern (case-insensitive).
expect() {
  want=$1; pat=$2; shift 2
  run "$@"
  [ "$RC" -eq "$want" ] || fail "exit $RC, want $want: werk $*"
  echo "$OUT" | grep -Eiq "$pat" || fail "output lacks /$pat/: werk $*"
}
# has <pattern>: the last output matches the pattern (case-insensitive).
has() { echo "$OUT" | grep -Eiq -- "$1" || fail "output lacks /$1/"; }
hasnt() { echo "$OUT" | grep -Eiq -- "$1" && fail "output has /$1/"; return 0; }
# card <id> <title> [parent]: a real card with a reason, put under the parent (default: what).
card() {
  ok add "$1" --title "$2" --why "Reason of $1" --parent "${3:-what}" --actor you
  ok accept "$1" --actor you
}
# facts <id>: who decides, an unchallenged waiver and a revisit kill criterion for the card.
facts() {
  ok edit "$1" --who you --actor you
  ok edit "$1" --unchallenged "nothing else was weighed" --actor you
  ok kill "$1" --form revisit --actor you
}
# decided_card <id> <title>: a real card that is decided.
decided_card() { card "$1" "$2"; facts "$1"; ok status "$1" decided --actor you; }
# is_status <id> <status>: the card shows that status.
is_status() { ok show "$1"; has "^status: $2"; }
