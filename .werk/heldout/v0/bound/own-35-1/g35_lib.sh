# Helper for the v0/35 grader tests: run one scenario of g35.ts against a copy of the base project.
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
: "${WERK_BASE:?WERK_BASE is not set}"
rung35() {
  WERK_ROOT="$root" BUN_OPTIONS="--tsconfig-override=$here/g35_tsconfig.json" bun "$here/g35.ts" "$1"
}
