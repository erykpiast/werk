# Helper for the v0/04 tests: a work copy of the base project and the checkout's own command line.
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
. "$here/lib.sh"
werk() { bun "$root/server/cli/main.ts" "$@"; }
fail() { echo "FAIL: $*"; exit 1; }
LOG="$WORK/.werk/log.jsonl"
