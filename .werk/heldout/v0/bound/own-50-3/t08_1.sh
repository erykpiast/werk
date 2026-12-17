#!/bin/sh
. "$(dirname "$0")/t08_lib.sh"
werk say what "Which orders does this cover?" || fail "say failed"
out=$(werk inbox); rc=$?
echo "$out"
[ $rc -eq 0 ] || fail "inbox exit $rc"
echo "$out" | grep -E '^[0-9]+ #what .*Which orders does this cover\?$' >/dev/null || fail "note line with position and card not found"
