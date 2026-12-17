# pipea helpers: a project copy with the fake agent first on PATH, and the settings a run needs.
# Usage in a test: `. "$(dirname "$0")/pipea_lib.sh"; pa_ts pipea_34_1.ts`
. "$(dirname "$0")/lib.sh"
# pa_ts <file.ts>: copies the base project, sets the environment, and runs the TypeScript test of this folder in it.
pa_ts() {
  newproj p
  mkdir -p "$SCRATCH/home" "$SCRATCH/ports" "$SCRATCH/marks"
  export PATH="$FAKE_BIN:$PATH" HOME="$SCRATCH/home"
  export WERK_PROBE_URL=off WERK_MACHINE_LOAD=0
  export WERK_TREE_PORT_FIRST="$WERK_PORT_FIRST" WERK_TREE_PORT_LAST="$WERK_PORT_LAST" WERK_TREE_PORT_SIZE=10 WERK_TREE_PORTS_DIR="$SCRATCH/ports"
  export PIPEA_CLI="$CLI" PIPEA_PROJ="$SCRATCH/p" PIPEA_SCRATCH="$SCRATCH" PIPEA_MARKS="$SCRATCH/marks"
  bun "$S2/$1"
  rc=$?
  [ "$rc" -eq 0 ] || { echo "FAIL: $1 exited $rc"; exit 1; }
  echo PASS
}
