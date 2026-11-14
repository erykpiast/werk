# Helper for the v0/07 tests: scratch projects and the checkout's own command line.
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
: "${WERK_BASE:?WERK_BASE is not set}"
TMP=$(mktemp -d)
PIDS=""
cleanup() {
  for p in $PIDS; do kill -9 "$p" 2>/dev/null; done
  pkill -9 -f "$TMP" 2>/dev/null
  rm -rf "$TMP"
}
trap cleanup EXIT
fail() { echo "FAIL: $*"; exit 1; }
MAIN="$root/server/cli/main.ts"
werk() { bun "$MAIN" "$@"; }
newproject() { mkdir -p "$1" && git -C "$1" init -q; }
copybase() { mkdir -p "$1" && cp -R "$WERK_BASE/." "$1/"; }
# start_serve <log>: runs `werk serve --port 0` in the background; sets SPID (the parent).
start_serve() {
  # started from a subshell, so init reaps the parent when it dies and no zombie stays
  SPID=$( (bun "$MAIN" serve --port 0 >"$1" 2>&1 </dev/null & echo $!) )
  PIDS="$PIDS $SPID"
}
# wait_port <log>: waits for the start message (the server needs time to start); sets PORT.
wait_port() {
  i=0
  while [ $i -lt 100 ]; do
    PORT=$(sed -n 's#.*serving on http://127.0.0.1:\([0-9]*\).*#\1#p' "$1" | head -1)
    [ -n "$PORT" ] && return 0
    sleep 0.1; i=$((i+1))
  done
  echo "--- log"; cat "$1"
  return 1
}
