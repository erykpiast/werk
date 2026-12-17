# Helper for the v0/33 Next-line tests: a work copy of the base project, a client build in a scratch folder, then one browser scenario.
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
. "$here/lib.sh"
DIST=$(mktemp -d)
trap 'rm -rf "$WORK" "$DIST"' EXIT
runn33() {
  export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/Library/Caches/ms-playwright}"
  (cd "$here" && WERK_HELDOUT_DIST="$DIST/client" "$root/node_modules/.bin/vite" build --config n33_vite.config.ts >"$DIST/build.log" 2>&1) \
    || { cat "$DIST/build.log"; echo "FAIL: client build failed"; return 1; }
  WERK_ROOT="$root" WERK_HERE="$here" WERK_WORK="$WORK" WERK_DIST="$DIST/client" WERK_SCRATCH="$DIST" \
    BUN_OPTIONS="--tsconfig-override=$here/m25_tsconfig.json" bun "$here/n33.ts" "$1"
}
