# Shared helper for the steps of v0/04: a scratch copy of the code, a project, and servers started by this checkout's command line.
: "${WERK_BASE:?WERK_BASE is not set}"
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/.." && pwd)
SCRATCH=$(mktemp -d)
PIDS=""
fail() { echo "FAIL: $*"; exit 1; }
stop_all() {
  for lock in "$SCRATCH"/*/.werk/core.json; do
    [ -f "$lock" ] || continue
    p=$(sed -n 's/.*"pid" *: *\([0-9][0-9]*\).*/\1/p' "$lock" 2>/dev/null)
    [ -z "$p" ] || kill -9 "$p" 2>/dev/null
  done
  for p in $PIDS; do kill -9 "$p" 2>/dev/null; done
  rm -rf "$SCRATCH"
}
trap stop_all EXIT
# make_code: a copy of the tracked files of this checkout that a test may edit, with the installed packages linked in.
make_code() {
  CODE=$SCRATCH/code
  mkdir -p "$CODE"
  (cd "$ROOT" && git ls-files -z | xargs -0 -I{} sh -c 'mkdir -p "$1/$(dirname "$2")" && cp -P "$2" "$1/$2"' _ "$CODE" {})
  (cd "$CODE" && bun install --frozen-lockfile >/dev/null 2>&1) || fail "could not install dependencies"
}
make_code
new_project() { mkdir -p "$SCRATCH/$1"; cp -R "$WERK_BASE/." "$SCRATCH/$1/"; }
# start_serve <dir> <out>: runs `werk serve` there in the background; sets SPID and waits until it reports.
start_serve() {
  (cd "$1" && exec bun "$CODE/core/program/src/cli.ts" serve --idle-exit-ms=300000) >"$2" 2>&1 &
  SPID=$!
  PIDS="$PIDS $SPID"
  i=0
  while ! grep -q "serving" "$2" 2>/dev/null; do
    i=$((i + 1))
    [ $i -le 600 ] || { cat "$2"; fail "serve did not report"; }
    kill -0 "$SPID" 2>/dev/null || { cat "$2"; fail "serve exited"; }
    sleep 0.05
  done
}
lock_field() { sed -n "s/.*\"$2\" *: *\([0-9][0-9]*\).*/\1/p" "$1/.werk/core.json"; }
