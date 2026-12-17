# Shared helper of the held-out tests of this binder (files hb*). Source it: `. "$(dirname "$0")/hb_lib.sh"`.
# It sets HERE (.werk-heldout), ROOT (checkout), WORK (copy of $WERK_BASE, removed at exit), and defines `werk` (this checkout's own command line).
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/.." && pwd)
: "${WERK_BASE:?WERK_BASE is not set}"
WORK=$(mktemp -d)
DIST=$(mktemp -d)
trap 'rm -rf "$WORK" "$DIST"' EXIT
cp -R "$WERK_BASE/." "$WORK/"
export BUN_OPTIONS="--tsconfig-override=$HERE/hb_tsconfig.json"
export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/Library/Caches/ms-playwright}"
werk() { bun "$ROOT/core/program/src/cli.ts" "$@"; }
fail() { echo "FAIL: $*"; exit 1; }
# build_client: builds the client into $DIST/client (needed by browser tests; pass WERK_DIST=$DIST/client to hb_core.ts)
build_client() {
  (cd "$HERE" && WERK_HELDOUT_DIST="$DIST/client" "$ROOT/node_modules/.bin/vite" build --config hb_vite.config.ts >"$DIST/build.log" 2>&1) \
    || { cat "$DIST/build.log"; echo "FAIL: client build failed"; return 1; }
}
