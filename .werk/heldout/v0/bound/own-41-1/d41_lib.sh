# Helper for the v0/41 steps: run one scenario of d41.ts against a copy of the base project.
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
: "${WERK_BASE:?WERK_BASE is not set}"
rund41() {
  WERK_ROOT="$root" BUN_OPTIONS="--tsconfig-override=$here/m25_tsconfig.json" bun "$here/d41.ts" "$1"
}
