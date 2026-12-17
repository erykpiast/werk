# Helper for the v0/45 build steps: build the client into a scratch folder, then run one scenario of y45.ts against a copy of the base project.
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
: "${WERK_BASE:?WERK_BASE is not set}"
DIST=$(mktemp -d)
trap 'rm -rf "$DIST"' EXIT
runy45() {
  export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/Library/Caches/ms-playwright}"
  (cd "$here" && WERK_HELDOUT_DIST="$DIST/client" "$root/node_modules/.bin/vite" build --config y45_vite.config.ts >"$DIST/build.log" 2>&1) \
    || { cat "$DIST/build.log"; echo "FAIL: client build failed"; return 1; }
  cd "$root" && WERK_ROOT="$root" WERK_DIST="$DIST/client" BUN_OPTIONS="--tsconfig-override=$here/m25_tsconfig.json" bun "$here/y45.ts" "$1"
}
