# Helper for the v0/47 tests: a work copy of the base project, then a browser script in it.
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
. "$here/lib.sh"
run47() {
  export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/Library/Caches/ms-playwright}"
  WERK_ROOT="$root" WERK_WORK="$WORK" bun "$here/t47.ts" "$1"
}
