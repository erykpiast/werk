# Helper for the v0/39 build steps: run one scenario of x39.ts against a copy of the base project.
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
: "${WERK_BASE:?WERK_BASE is not set}"
runx39() {
  WERK_ROOT="$root" BUN_OPTIONS="--tsconfig-override=$here/m25_tsconfig.json" bun "$here/x39.ts" "$1"
}
