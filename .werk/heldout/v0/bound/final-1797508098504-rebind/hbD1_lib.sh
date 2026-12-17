# Helper of the hbD1 held-out tests: a copy of the base project, a client build, then one browser scenario with the fake agent.
. "$(dirname "$0")/hb_lib.sh"
runD1() {
  build_client || return 1
  WERK_ROOT="$ROOT" WERK_HERE="$HERE" WERK_WORK="$WORK" WERK_DIST="$DIST/client" bun "$HERE/hbD1.ts" "$1"
}
