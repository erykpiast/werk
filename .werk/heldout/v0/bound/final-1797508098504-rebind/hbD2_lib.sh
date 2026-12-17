# Helper of the hbD2 tests (v0/32 and v0/33): a copy of the base project, a client build, then one browser scenario.
. "$(dirname "$0")/hb_lib.sh"
# Other binders build the client at the same time, and Vite keeps one build lock per project: this build bypasses it, into its own folder.
build_client() {
  (cd "$HERE" && WERK_HELDOUT_DIST="$DIST/client" "$ROOT/node_modules/.bin/vite" build --bypass-lock --config hb_vite.config.ts >"$DIST/build.log" 2>&1) \
    || { cat "$DIST/build.log"; echo "FAIL: client build failed"; return 1; }
}
runD2() {
  build_client || return 1
  WERK_ROOT="$ROOT" WERK_HERE="$HERE" WERK_WORK="$WORK" WERK_DIST="$DIST/client" bun "$HERE/hbD2.ts" "$1"
}
