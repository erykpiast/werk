# Helper for the v0/24 pipeline-log steps: a work copy of the base project, then a bun script that drives the core over the wire.
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
: "${WERK_BASE:?WERK_BASE is not set}"
WORK=$(mktemp -d)
EXTRA=$(mktemp -d)
export BUN_OPTIONS="--tsconfig-override=$root/.werk-heldout/tsconfig.run.json"
stop_cores() {
  for f in "$WORK/.werk/core.json" "$EXTRA"/*/.werk/core.json; do
    pid=$(sed -nE 's/.*"pid":([0-9]+).*/\1/p' "$f" 2>/dev/null)
    [ -n "$pid" ] && kill -TERM "$pid" 2>/dev/null
  done
  return 0
}
trap 'stop_cores; sleep 0.3; rm -rf "$WORK" "$EXTRA"' EXIT
cp -R "$WERK_BASE/." "$WORK/"
cd "$WORK"
