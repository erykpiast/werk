# Helper for the v0/08 tests (board, ticket subverbs, target): a work copy of the base project with a live core.
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
: "${WERK_BASE:?WERK_BASE is not set}"
WORK=$(mktemp -d)
OV=$(mktemp -d)
SERVE_PID=""
cleanup() {
  pid=$(sed -n 's/.*"pid":\([0-9]*\).*/\1/p' "$WORK/.werk/core.json" 2>/dev/null)
  [ -n "$pid" ] && kill "$pid" 2>/dev/null
  [ -n "$SERVE_PID" ] && kill "$SERVE_PID" 2>/dev/null
  sleep 0.3
  rm -rf "$WORK" "$WORK.serve.log" "$OV"
}
trap cleanup EXIT
cp -R "$WERK_BASE/." "$WORK/"
cd "$WORK"
# The checkout's node_modules can lack the links between its own packages. The command line runs from a copy of the
# checkout's sources with those links made here, so that the checkout itself is not touched.
for d in core ports adapters testing; do cp -R "$root/$d" "$OV/$d"; done
mkdir -p "$OV/node_modules/@werk"
for pj in $(cd "$OV" && find core ports adapters testing -name package.json -not -path '*/node_modules/*'); do
  name=$(sed -n 's/.*"name": *"@werk\/\([^"]*\)".*/\1/p' "$OV/$pj" | head -1)
  [ -n "$name" ] && ln -sfn "$OV/$(dirname "$pj")" "$OV/node_modules/@werk/$name"
done
CLI="$OV/core/program/src/cli.ts"
werk() { bun "$CLI" "$@"; }
fail() { echo "FAIL: $*"; exit 1; }

# The first serve in the folder creates the map and keeps the core up for the later calls.
bun "$CLI" serve --quiet >"$WORK.serve.log" 2>&1 &
SERVE_PID=$!
i=0
while ! grep -q '"port":[0-9]' .werk/core.json 2>/dev/null; do
  i=$((i + 1)); [ $i -gt 400 ] && { cat "$WORK.serve.log"; fail "the core did not start"; }
  sleep 0.05
done

BOARD="$WORK/.werk/board.jsonl"
# Board log lines for the Given steps. The core reads the log on every call.
ev() { printf '%s\n' "{\"type\":\"$1\",\"at\":\"2026-01-01T00:00:00.000Z\",\"actor\":\"seed\"$2}" >>"$BOARD"; }
plan() { ev board:planned ",\"id\":\"$1\",\"title\":\"$2\",\"blockedBy\":[]"; }
mv_() { ev board:moved ",\"id\":\"$1\",\"to\":\"$2\",\"maker\":\"$3\",\"reason\":\"seed\""; }
