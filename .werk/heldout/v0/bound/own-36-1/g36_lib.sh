# Helper for the v0/36 build-pipeline tests: a work copy of the base project, then a bun script in it.
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
. "$here/lib.sh"
# The checkout's node_modules can lack the workspace links, so the @werk/* imports resolve through a tsconfig override.
export BUN_OPTIONS="--tsconfig-override=$here/m25_tsconfig.json"
rung36() {
  WERK_ROOT="$root" WERK_WORK="$WORK" bun "$here/g36.ts" "$1"
}
