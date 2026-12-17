# Shared helper of the s2 tests (source it: `. "$(dirname "$0")/lib.sh"`).
# Gives: ROOT (this checkout), CLI, SCRATCH (own mktemp dir), fail, newproj, w (run werk), serve_bg, cleanup.
: "${WERK_BASE:?WERK_BASE is not set}"
S2=$(cd "$(dirname "$0")" && pwd -P)
ROOT=$(cd "$S2/../.." && pwd -P)
CLI="$ROOT/core/program/src/cli.ts"
# The workspace links in the checkout's node_modules can point elsewhere: resolve @werk/* through the override.
# Bun prints "Internal error: directory mismatch" on stderr with this override; `w` drops that line.
export BUN_OPTIONS="--tsconfig-override=$ROOT/.werk-heldout/m25_tsconfig.json"
# A test run must not inherit the settings of a developer or of a binder session.
for v in $(env | sed -n 's/^\(WERK_[A-Z0-9_]*\)=.*/\1/p'); do
  case $v in WERK_BASE|WERK_PORT_FIRST|WERK_PORT_LAST) ;; *) unset "$v" ;; esac
done
SCRATCH=$(mktemp -d)
FAKE_BIN="$ROOT/testing/fake-agent/bin"
cleanup() {
  for lock in "$SCRATCH"/*/.werk/core.json "$SCRATCH"/*/*/.werk/core.json; do
    [ -f "$lock" ] || continue
    pid=$(sed -n 's/.*"pid" *: *\([0-9][0-9]*\).*/\1/p' "$lock" 2>/dev/null)
    [ -z "$pid" ] || kill "$pid" 2>/dev/null
  done
  for p in $PIDS; do kill "$p" 2>/dev/null; done
  sleep 0.3
  rm -rf "$SCRATCH"
}
PIDS=""
trap cleanup EXIT
fail() { echo "FAIL: $*"; exit 1; }
# newproj <name>: a copy of the base project (a git repository with a map) in $SCRATCH/<name>.
newproj() { mkdir -p "$SCRATCH/$1" && cp -R "$WERK_BASE/." "$SCRATCH/$1/"; }
# w <args>: runs this checkout's werk in the current folder. Sets OUT (stdout and stderr, without the bun noise) and RC.
w() {
  bun "$CLI" "$@" >"$SCRATCH/.o" 2>"$SCRATCH/.e"; RC=$?
  OUT=$(cat "$SCRATCH/.o"; grep -v "Internal error: directory mismatch" "$SCRATCH/.e")
  echo "\$ werk $*  (exit $RC)"; echo "$OUT"
}
# ok <args>: w that must exit 0.
ok() { w "$@"; [ "$RC" -eq 0 ] || fail "exit $RC: werk $*"; }
# has <text>: OUT holds the fixed text.
has() { printf '%s\n' "$OUT" | grep -qF -- "$1" || fail "output lacks: $1"; }
hasnt() { printf '%s\n' "$OUT" | grep -qF -- "$1" && fail "output holds: $1"; return 0; }
# stop_core: a werk command in a project starts a background core there; this stops it, so that `werk serve` can start.
stop_core() {
  [ -f .werk/core.json ] || return 0
  pid=$(sed -n 's/.*"pid" *: *\([0-9][0-9]*\).*/\1/p' .werk/core.json)
  [ -z "$pid" ] || kill "$pid" 2>/dev/null
  j=0; while [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null && [ $j -lt 100 ]; do j=$((j + 1)); sleep 0.1; done
  rm -f .werk/core.json
}
# serve_bg <log> [serve args]: starts `werk serve` in the current folder in the background and waits until it listens.
# Sets PORT and SPID. The port comes from $WERK_PORT_FIRST..$WERK_PORT_LAST (the product picks it).
serve_bg() {
  log=$1; shift
  stop_core
  bun "$CLI" serve --idle-exit-ms 600000 "$@" >"$log" 2>&1 </dev/null &
  SPID=$!; PIDS="$PIDS $SPID"
  i=0
  until [ -f .werk/core.json ] && grep -q '"port":[0-9]' .werk/core.json 2>/dev/null && grep -q "serving" "$log" 2>/dev/null; do
    i=$((i + 1)); [ $i -le 300 ] || { cat "$log"; fail "serve did not start"; }
    kill -0 "$SPID" 2>/dev/null || { cat "$log"; fail "serve exited"; }
    sleep 0.1
  done
  PORT=$(sed -E 's/.*"port":([0-9]+).*/\1/' .werk/core.json)
}
