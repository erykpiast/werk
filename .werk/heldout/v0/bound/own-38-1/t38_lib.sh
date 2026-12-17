# Helper for the v0/38 tests: a work copy of the base project, then one scenario script in it.
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
. "$here/lib.sh"
run38() {
  export BUN_OPTIONS="--tsconfig-override=$here/m25_tsconfig.json"
  WERK_ROOT="$root" WERK_HERE="$here" WERK_WORK="$WORK" bun "$here/t38.ts" "$1"
}
