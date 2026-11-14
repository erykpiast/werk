#!/bin/sh
. "$(dirname "$0")/t08_lib.sh"
werk say what "existing" || fail "setup say failed"
werk say nosuch "Hello"; rc=$?
[ $rc -eq 1 ] || fail "say exit $rc, want 1"
out=$(werk inbox)
echo "$out"
[ "$(echo "$out" | grep -c .)" -eq 1 ] || fail "inbox does not hold exactly one note"
echo "$out" | grep -F "#nosuch" >/dev/null && fail "a note shows nosuch"
echo "$out" | grep -F "Hello" >/dev/null && fail "Hello is in the inbox"
exit 0
