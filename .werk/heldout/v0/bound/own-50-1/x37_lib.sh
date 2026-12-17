# Helper for the v0/37 build steps: run one scenario of x37.ts against a copy of the base project.
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
: "${WERK_BASE:?WERK_BASE is not set}"
runx37() {
  WERK_ROOT="$root" BUN_OPTIONS="--tsconfig-override=$here/m25_tsconfig.json" bun "$here/x37.ts" "$1"
}
