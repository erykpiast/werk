# Helper for the v0/44 browser tests: a work copy of the base project, then a browser script in it.
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
. "$here/lib.sh"
run44() {
  export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/Library/Caches/ms-playwright}"
  WERK_ROOT="$root" WERK_WORK="$WORK" bun "$here/t44.ts" "$1"
}
