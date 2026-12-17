# Shared by the chatui group (steps 14.x, 15.x, 31.x). Source it from NN_M.sh: . "$(dirname "$0")/chatui_lib.sh"
. "$(dirname "$0")/lib.sh"
# chatui_go <scenario>: builds the client into a scratch folder, makes a project copy with the card "Checkout retries",
# then runs the browser scenario in chatui.ts.
chatui_go() {
  export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/Library/Caches/ms-playwright}"
  DIST="$SCRATCH/dist"
  (cd "$S2" && WERK_HELDOUT_DIST="$DIST/client" "$ROOT/node_modules/.bin/vite" build --config chatui_vite.config.ts >"$SCRATCH/build.log" 2>&1) \
    || { cat "$SCRATCH/build.log"; fail "client build failed"; }
  newproj proj; cd "$SCRATCH/proj" || exit 1
  ok add checkout-retry --title "Checkout retries" --why "A payment that fails is tried again." --parent what
  ok accept checkout-retry --actor you
  stop_core
  cd "$ROOT" || exit 1
  WERK_ROOT="$ROOT" WERK_DIST="$DIST/client" WERK_PROJ="$SCRATCH/proj" WERK_SCRATCH="$SCRATCH" WERK_S2="$S2" \
    bun "$S2/chatui.ts" "$1"
  rc=$?
  [ "$rc" -eq 0 ] || fail "scenario $1 exited $rc"
  echo PASS
}
