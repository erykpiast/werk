#!/bin/sh
# 22.4: paused and stale traces together; rederive clears stale only; a card linked later can be decided.
. "$(dirname "$0")/t22_lib.sh"
decided p "Pcard"
decided x "Xcard"
dep m p
dep q m
ok link q x --type depends_on --why "q takes from x"
ok reopen p --reason postponed --why "Not building this now"
ok reopen x --reason invalidated --why "Charging moves to usage"
ok show q
has "PAUSED from #p"; has "STALE from #x"
ok status x decided
ok rederive q --confirm m,x
ok show q
has "PAUSED from #p"
echo "$OUT" | grep -F "STALE" >/dev/null && fail "q still stale"
card n "Card n"
ok link n m --type depends_on --why "n takes from m"
decide_it n
ok show n
echo "$OUT" | grep -F "status: decided" >/dev/null || fail "n not decided"
echo "$OUT" | grep -E "PAUSED|STALE" >/dev/null && fail "n is marked"
ok stale --kind paused
has "#m"; has "#q"
echo "$OUT" | grep -E "#n" >/dev/null && fail "n listed"
echo ok
