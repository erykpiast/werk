# Helper of the hbA tests: serve helpers on top of hb_lib.sh.
. "$(dirname "$0")/hb_lib.sh"
unset WERK_DEV
PIDS=""
# SCR: an empty scratch folder with no map in it or above it (WORK holds a copy of the base map).
SCR=$(mktemp -d)
cleanup() {
  for p in $PIDS; do kill -TERM "$p" 2>/dev/null; done
  sleep 0.3
  for p in $PIDS; do kill -KILL "$p" 2>/dev/null; done
  for d in "$WORK" "$SCR/shop"; do
    [ -f "$d/.werk/core.json" ] && kill -TERM "$(sed -E 's/.*"pid":([0-9]+).*/\1/' "$d/.werk/core.json")" 2>/dev/null
  done
  rm -rf "$WORK" "$DIST" "$SCR"
}
trap cleanup EXIT
# start_serve <dir> <logfile> [cli-path]: starts `werk serve` in <dir>, waits for the line "werk serving".
# Sets SERVE_PID (the serve command), CORE_PID (the server process in the map's lock) and PORT.
start_serve() {
  _dir=$1; _log=$2; _cli=${3:-$ROOT/core/program/src/cli.ts}
  (cd "$_dir" && exec bun "$_cli" serve >"$_log" 2>&1) &
  SERVE_PID=$!
  PIDS="$PIDS $SERVE_PID"
  i=0
  until grep -q "werk serving" "$_log" 2>/dev/null; do
    i=$((i + 1)); [ $i -gt 300 ] && { cat "$_log"; fail "the server did not start"; }
    sleep 0.1
  done
  read_lock "$_dir"
  PIDS="$PIDS $CORE_PID"
}
read_lock() {
  CORE_PID=$(sed -E 's/.*"pid":([0-9]+).*/\1/' "$1/.werk/core.json")
  PORT=$(sed -E 's/.*"port":([0-9]+).*/\1/' "$1/.werk/core.json")
}
alive() { kill -0 "$1" 2>/dev/null; }
# wait_gone <pid> <max-tenths-of-seconds>
wait_gone() { n=0; while alive "$1" && [ $n -lt "$2" ]; do n=$((n + 1)); sleep 0.1; done; ! alive "$1"; }
# new_shop <parent>: an empty git folder named shop whose map a `werk serve` created; the server stays up (SERVE_PID, CORE_PID, PORT).
new_shop() {
  mkdir "$1/shop" && git -C "$1/shop" init -q
  start_serve "$1/shop" "$1/serve.log"
}
# answers <port>: the server answers an HTTP request (any status).
answers() { c=$(curl -s -m 3 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$1/"); [ "$c" != "000" ]; }
# run <args>: runs `werk <args>` in the current folder; sets OUT (stdout and stderr) and RC, and prints them.
run() { echo "\$ werk $*"; OUT=$(werk "$@" 2>&1); RC=$?; OUT=$(printf '%s\n' "$OUT" | grep -v "directory mismatch"); echo "$OUT"; }
# card <id> <parent> [title]: adds a card and accepts it as the person.
card() { werk add "$1" --title "${3:-Card $1}" --parent "$2" --why "A reason for $1." --actor you >/dev/null 2>&1 || fail "binder: add $1"; werk accept "$1" --actor you >/dev/null 2>&1 || fail "binder: accept $1"; }
