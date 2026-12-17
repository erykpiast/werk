# Shared shell helper of the pipec group: source it first in an entry (it sources lib.sh).
. "$(dirname "$0")/lib.sh"
export ROOT CLI SCRATCH FAKE_BIN S2 WERK_BASE BUN_OPTIONS
# pipec <file> <case>: runs one scenario of a TypeScript file and returns its exit code.
pipec() {
  bun "$S2/$1" "$2" >"$SCRATCH/.pc.out" 2>&1; rc=$?
  grep -v "Internal error: directory mismatch" "$SCRATCH/.pc.out"
  return $rc
}
