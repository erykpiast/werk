# Helper of the webui group: a work copy of the base project, then the browser driver webui.ts runs one scenario in it.
. "$(dirname "$0")/lib.sh"
runui() {
  export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/Library/Caches/ms-playwright}"
  newproj work
  WORK="$SCRATCH/work"
  ( cd "$WORK" && WERK_ROOT="$ROOT" WERK_S2="$S2" WERK_WORK="$WORK" WERK_SCRATCH="$SCRATCH" FAKE_BIN="$FAKE_BIN" bun "$S2/webui.ts" "$1" ) || exit 1
}
