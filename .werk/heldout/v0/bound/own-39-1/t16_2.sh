#!/bin/sh
# 16.2: a card linked after the reopen waits, is not stale, and cannot be decided.
. "$(dirname "$0")/t16_lib.sh"
decided a "Charge per seat"
card b "Show seat count"
ok link b a --type depends_on --why "B shows the count"
decide_it b
ok reopen a --why "Charging moves to usage."
card n "New card"
ok link n a --type depends_on --why "N needs A"
ok stale
has "stale #b"
has "waiting #n"
echo "$OUT" | grep -F "waits for" | grep -F "#a" >/dev/null || fail "no basis a on waiting line"
echo "$OUT" | grep -F "stale #n" >/dev/null && fail "n is stale"
ib=$(echo "$OUT" | grep -n "stale #b" | cut -d: -f1)
in=$(echo "$OUT" | grep -n "waiting #n" | cut -d: -f1)
[ "$ib" -lt "$in" ] || fail "n not after b"
ok who n me
ok add n:opt0 --kind option --title "Other" --why_not "no"
ok link n:opt0 n --type alternative_to
accept n:opt0
ok kill n --form manual --text "t"
no status n decided
has "#a"
ok show n
echo "$OUT" | grep -iE "^status: decided" >/dev/null && fail "n decided"
exit 0
