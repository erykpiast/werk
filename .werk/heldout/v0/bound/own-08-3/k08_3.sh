#!/bin/sh
. "$(dirname "$0")/k08_lib.sh"
plan app/04 "App four"; plan werk/04 "Werk four"
ev board:archived ',"id":"app/04","reason":"old"'
ev board:archived ',"id":"werk/04","reason":"old"'
out=$(werk ticket restore 04 --reason "back" 2>&1); rc=$?
echo "$out"
[ $rc -ne 0 ] || fail "restore by ambiguous number exited 0"
echo "$out" | grep -q 'more than one archived ticket' || fail "refusal for an ambiguous number not printed"
list=$(werk ticket list); echo "$list"
echo "$list" | grep -q '^archived (2)' || fail "both tickets are not archived"
echo "$list" | grep -q '^ready (0)' || fail "a ticket left the archive"
exit 0
