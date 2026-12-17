#!/bin/sh
# 22.3: pausing reaches cards through refines; paused cards are not stale; invalidating ends the pause.
. "$(dirname "$0")/t22_lib.sh"
decided p "Pcard"
decided k "Kcard" p
dep r k
ok reopen p --reason postponed --why "Out of scope for now"
ok show k
has "PAUSED from #p"
ok show r
has "PAUSED from #p"; has "via k"; has "last hop: depends_on"
ok stale
echo "$OUT" | grep -E "^stale " >/dev/null && fail "a card is listed stale"
ok reopen p --reason invalidated --why "Wrong after all"
ok show p
echo "$OUT" | grep -iF "postponed" >/dev/null && fail "p keeps postponed mark"
ok show r
echo "$OUT" | grep -F "PAUSED" >/dev/null && fail "r keeps paused mark"
ok show k
echo "$OUT" | grep -F "PAUSED" >/dev/null && fail "k keeps paused mark"
has "STALE from #p"
ok stale
has "stale #k"
echo ok
