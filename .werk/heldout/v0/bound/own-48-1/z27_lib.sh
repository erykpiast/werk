# Helper for the v0/27 steps (find and the rollup): a work copy of the base project and the checkout's own command line.
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
: "${WERK_BASE:?WERK_BASE is not set}"
WORK=$(mktemp -d)
cleanup() {
  # The command line starts a core for the project: stop it before the folder goes.
  if [ -f "$WORK/.werk/core.json" ]; then
    cpid=$(sed -E 's/.*"pid":([0-9]+).*/\1/' "$WORK/.werk/core.json" 2>/dev/null)
    [ -n "$cpid" ] && kill -TERM "$cpid" 2>/dev/null
  fi
  rm -rf "$WORK"
}
trap cleanup EXIT
cp -R "$WERK_BASE/." "$WORK/"
cd "$WORK"
export BUN_OPTIONS="--tsconfig-override=$here/m25_tsconfig.json"
werk() {
  _o=$(bun "$root/core/program/src/cli.ts" "$@" 2>&1); _rc=$?
  printf '%s\n' "$_o" | grep -v 'Internal error: directory mismatch'
  return $_rc
}
fail() { echo "FAIL: $*"; exit 1; }
# ok <args>: the command must exit 0. no <args>: it must exit non-zero. The output is kept in $OUT.
ok() { OUT=$(werk "$@"); rc=$?; echo "\$ werk $*"; echo "$OUT"; [ $rc -eq 0 ] || fail "exit $rc: werk $*"; }
no() { OUT=$(werk "$@"); rc=$?; echo "\$ werk $*"; echo "$OUT"; [ $rc -ne 0 ] || fail "accepted: werk $*"; }
has() { echo "$OUT" | grep -iF -- "$1" >/dev/null || fail "missing '$1'"; }
absent() { echo "$OUT" | grep -iF -- "$1" >/dev/null && fail "unexpected '$1'"; return 0; }
accept() { ok accept "$1" --actor you; }
# card <id> <title> [parent]: add a card and accept it as the person.
card() { ok add "$1" --title "$2" --why "Why of $1." --body "Body of $1." --parent "${3:-what}"; accept "$1"; }
# decide_it <id>: who, option, kill, decided for an accepted card.
decide_it() {
  ok edit "$1" --who me
  ok add "$1:opt0" --kind option --title "Other way of $1" --why_not "no"
  ok link "$1:opt0" "$1" --type alternative_to
  accept "$1:opt0"
  ok kill "$1" --form manual --text "t"
  ok status "$1" decided
}
decided() { card "$1" "$2" "${3:-what}"; decide_it "$1"; }
hasre() { echo "$OUT" | grep -E -- "$1" >/dev/null || fail "missing /$1/"; }
# stop_core: the core that the command line started goes away, so a browser server can take the project.
stop_core() {
  if [ -f "$WORK/.werk/core.json" ]; then
    cpid=$(sed -E 's/.*"pid":([0-9]+).*/\1/' "$WORK/.werk/core.json" 2>/dev/null)
    if [ -n "$cpid" ]; then
      kill -TERM "$cpid" 2>/dev/null
      n=0
      while kill -0 "$cpid" 2>/dev/null && [ $n -lt 100 ]; do n=$((n + 1)); sleep 0.1; done
    fi
    rm -f "$WORK/.werk/core.json"
  fi
}
# browser <scenario>: a built client and the checkout's own core on the work copy, then the checks of z27.ts.
browser() {
  stop_core
  export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/Library/Caches/ms-playwright}"
  export BUN_OPTIONS="--tsconfig-override=$here/m25_tsconfig.json"
  WERK_ROOT="$root" WERK_HERE="$here" WERK_WORK="$WORK" bun "$here/z27.ts" "$1"
  _brc=$?
  export BUN_OPTIONS="--tsconfig-override=$here/m25_tsconfig.json"
  [ $_brc -eq 0 ] || fail "browser checks failed ($_brc)"
}
