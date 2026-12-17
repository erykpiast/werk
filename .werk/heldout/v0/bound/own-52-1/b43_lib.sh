# Helper for the v0/43 board steps: a work copy of the base project, then a browser script in it.
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
. "$here/lib.sh"
runb43() {
  export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/Library/Caches/ms-playwright}"
  export BUN_OPTIONS="--tsconfig-override=$here/m25_tsconfig.json"
  WERK_ROOT="$root" WERK_HERE="$here" WERK_WORK="$WORK" bun "$here/b43.ts" "$1"
}
