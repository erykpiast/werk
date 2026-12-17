#!/bin/sh
. "$(dirname "$0")/t08_lib.sh"
# The step names the top cards "what" and "why"; the product defines the top cards "what" and "how".
werk show why >/dev/null || fail "card why is not in the map"
werk say what "first note" || fail "say 1"
werk say why "second note" --actor you || fail "say 2"
werk say what "third note" || fail "say 3"
out=$(werk inbox); rc=$?
echo "$out"
[ $rc -eq 0 ] || fail "inbox exit $rc"
[ "$(echo "$out" | grep -c .)" -eq 3 ] || fail "want 3 lines"
l1=$(echo "$out" | sed -n 1p); l2=$(echo "$out" | sed -n 2p); l3=$(echo "$out" | sed -n 3p)
echo "$l1" | grep -E '^[0-9]+ #what .*first note$' >/dev/null || fail "line 1"
echo "$l2" | grep -E '^[0-9]+ #why .*second note$' >/dev/null || fail "line 2"
echo "$l3" | grep -E '^[0-9]+ #what .*third note$' >/dev/null || fail "line 3"
p1=${l1%% *}; p2=${l2%% *}; p3=${l3%% *}
[ "$p2" -gt "$p1" ] && [ "$p3" -gt "$p2" ] || fail "positions not rising: $p1 $p2 $p3"
