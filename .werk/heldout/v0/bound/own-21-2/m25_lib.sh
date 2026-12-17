# Helper for the v0/25 tests: run one scenario of m25.ts against a copy of the base project.
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
: "${WERK_BASE:?WERK_BASE is not set}"
run25() {
  WERK_ROOT="$root" BUN_OPTIONS="--tsconfig-override=$here/m25_tsconfig.json" bun "$here/m25.ts" "$1"
}
