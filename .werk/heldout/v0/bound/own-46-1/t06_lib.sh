# Helper for the v0/06 tests: a work copy of the base project and the checkout's own command line.
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
. "$here/lib.sh"
werk() { bun "$root/server/cli/main.ts" "$@"; }
fail() { echo "FAIL: $*"; exit 1; }
LOG="$WORK/.werk/log.jsonl"
# ok <args>: the command must exit 0. no <args>: it must exit non-zero; output kept in $OUT.
ok() { OUT=$(werk "$@" 2>&1); rc=$?; echo "\$ werk $*"; echo "$OUT"; [ $rc -eq 0 ] || fail "exit $rc: werk $*"; }
no() { OUT=$(werk "$@" 2>&1); rc=$?; echo "\$ werk $*"; echo "$OUT"; [ $rc -ne 0 ] || fail "accepted: werk $*"; }
has() { echo "$OUT" | grep -iF -- "$1" >/dev/null || fail "missing '$1'"; }
# accept <id>: the person accepts a ghost so it becomes a real card. The checkout needs an accept verb.
accept() { ok accept "$1" --actor you; }
