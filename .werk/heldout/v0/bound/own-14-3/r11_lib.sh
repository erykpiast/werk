# Helper for the v0/11 binder tests (remove, removed, restore): a work copy of the base project, a server
# started from this checkout on a port of the range, and the checkout's own command line.
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
: "${WERK_BASE:?WERK_BASE is not set}"
SCRATCH=$(cd "$(mktemp -d)" && pwd -P)
WORK="$SCRATCH/project"
mkdir "$WORK"
cp -R "$WERK_BASE/." "$WORK/"
# The checkout's node_modules can lack the links of the workspace packages: map them to their source.
TSC="$SCRATCH/tsconfig.json"
sh "$here/r11_paths.sh" "$root" "$TSC"
trap 'kill "$SERVER" 2>/dev/null; wait "$SERVER" 2>/dev/null; rm -rf "$SCRATCH"' EXIT
cd "$WORK"
werk() { bun --tsconfig-override="$TSC" "$root/core/program/src/cli.ts" "$@"; }
fail() { echo "FAIL: $*"; exit 1; }
bun --hot --tsconfig-override="$TSC" "$root/core/program/src/cli.ts" serve >"$SCRATCH/serve.out" 2>&1 &
SERVER=$!
LOG="$WORK/.werk/log.jsonl"
n=0
until grep -q "serving" "$SCRATCH/serve.out" 2>/dev/null || [ $n -gt 150 ]; do sleep 0.2; n=$((n + 1)); done
[ $n -le 150 ] || fail "the server did not start: $(cat "$SCRATCH/serve.out")"
# ok <args>: the command must exit 0. no <args>: it must exit non-zero. The output stays in $OUT.
ok() { OUT=$(werk "$@" 2>&1); rc=$?; echo "\$ werk $*"; echo "$OUT"; [ $rc -eq 0 ] || fail "exit $rc: werk $*"; }
no() { OUT=$(werk "$@" 2>&1); rc=$?; echo "\$ werk $*"; echo "$OUT"; [ $rc -ne 0 ] || fail "accepted: werk $*"; }
has() { echo "$OUT" | grep -iF -- "$1" >/dev/null || fail "missing '$1'"; }
hasnot() { echo "$OUT" | grep -iF -- "$1" >/dev/null && fail "unexpected '$1'"; return 0; }
nlines() { wc -l < "$LOG" | tr -d ' '; }
# card <id> [parent]: the person adds a card and accepts it.
card() { ok add "$1" --title "$1" --parent "${2:-what}"; ok accept "$1" --actor you; }
