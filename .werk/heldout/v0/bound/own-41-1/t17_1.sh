#!/bin/sh
# 17.1: show prints one rollup line (card count, only non-zero counts); each child refines row is followed by its rollup.
. "$(dirname "$0")/t17_lib.sh"
card c1 "Branch with open"; decide_it c1
card c2 "Branch all decided"; decide_it c2
decided d1 "Deep decided one" c1
card o1 "Deep open one" c1
decided d2 "Other decided one" c2
decided d3 "Other decided two" c2
ok show what
echo "$OUT" | grep -E '^rollup: ' >/dev/null || fail "no rollup line"
echo "$OUT" | grep -E '^rollup: 6 cards' >/dev/null || fail "rollup does not start with the card count 7"
echo "$OUT" | grep -E '^rollup: ' | grep -E ' 0 |: 0|, 0' >/dev/null && fail "zero count printed"
echo "$OUT" | grep -E '^rollup: ' | grep -F "1 open" >/dev/null || fail "no open count"
echo "$OUT" | grep -E '^rollup: ' | grep -F "5 decided" >/dev/null || fail "no decided count"
echo "$OUT" | grep -iE "proto|stale|unchallenged" | grep -F rollup >/dev/null && fail "zero count listed"
# each incoming refines row is followed by the child's rollup
r1=$(echo "$OUT" | grep -F -A2 "<- refines #c1" | grep -F "rollup:") || fail "c1 has no rollup after its row"
r2=$(echo "$OUT" | grep -F -A2 "<- refines #c2" | grep -F "rollup:") || fail "c2 has no rollup after its row"
echo "$r1" | grep -F "2 cards: 1 open, 1 decided" >/dev/null || fail "c1 rollup: $r1"
echo "$r2" | grep -F "2 cards: 2 decided" >/dev/null || fail "c2 rollup: $r2"
echo "$r2" | grep -F open >/dev/null && fail "c2 lists zero open"
echo ok
