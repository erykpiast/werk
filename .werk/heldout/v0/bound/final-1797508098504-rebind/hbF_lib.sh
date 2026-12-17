# Helper of fork F tests: a work copy of the base project, a client build, then one browser scenario of a script.
. "$(dirname "$0")/hb_lib.sh"
runF() { # runF <script.ts> <scenario>
  build_client || return 1
  WERK_ROOT="$ROOT" WERK_HERE="$HERE" WERK_WORK="$WORK" WERK_DIST="$DIST/client" bun "$HERE/$1" "$2"
}
