#!/bin/sh
. "$(dirname "$0")/t55_lib.sh"
run help
printf '%s\n%s\n' "$OUT" "$ERR" | grep -Eq '^werk events( |$)' || fail "help lacks events line"
run events extra-argument
[ "$RC" -eq 2 ] || fail "extra arg exit $RC"
printf '%s\n%s\n' "$OUT" "$ERR" | grep -Eq '^werk ' || fail "no usage line"
run event
[ "$RC" -eq 2 ] || fail "event exit $RC"
printf '%s\n%s\n' "$OUT" "$ERR" | grep -iq 'unknown' || fail "no unknown message"
