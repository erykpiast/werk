#!/bin/sh
. "$(dirname "$0")/t08_lib.sh"
for t in one two three; do werk say what "$t" || fail "say $t"; done
n=$(werk inbox | grep -E ' one$' | cut -d' ' -f1)
[ -n "$n" ] || fail "no position for one"
out=$(werk inbox --since "$n" -n 1); rc=$?
echo "$out"
[ $rc -eq 0 ] || fail "inbox exit $rc"
echo "$out" | grep -E '^[0-9]+ #what .*two$' >/dev/null || fail "two missing"
echo "$out" | grep -E ' one$| three$' >/dev/null && fail "one or three printed"
[ "$(echo "$out" | grep -c .)" -eq 1 ] || fail "not exactly one line"
exit 0
