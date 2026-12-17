# Shared helper for the steps of v0/01: a scratch folder, this checkout's command line, a served map.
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
# The code to run: the checkout itself when its dependencies are installed, else a copy that installs them.
CODE=$ROOT
if [ ! -d "$ROOT/node_modules" ]; then
  CODE=$SCRATCH/code
  mkdir -p "$CODE"
  (cd "$ROOT" && git ls-files -z | xargs -0 -I{} sh -c 'mkdir -p "$1/$(dirname "$2")" && cp -P "$2" "$1/$2"' _ "$CODE" {})
  (cd "$CODE" && bun install --frozen-lockfile >/dev/null 2>&1) || { echo "could not install dependencies"; exit 2; }
fi
werk() { bun "$CODE/core/program/src/cli.ts" "$@"; }
# new_project <name>: a copy of the base project in a folder of that name.
new_project() {
  mkdir -p "$SCRATCH/$1"
  cp -R "$WERK_BASE/." "$SCRATCH/$1/"
}
# serve_in <dir>: runs `werk serve` there in the background and waits until it reports that it serves.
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
