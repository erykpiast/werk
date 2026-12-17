#!/bin/sh
# 22.1: a postponement pauses every card downstream; deciding the postponed card ends it.
. "$(dirname "$0")/t22_lib.sh"
decided p "Pcard"
dep m p
dep q m
ok reopen p --reason postponed --why "Not building this now"
ok show p
has "status: open"; has "postponed"
echo "$OUT" | grep -F "PAUSED" >/dev/null && fail "p is paused"
ok show m
has "PAUSED from #p"; has "postponed"
ok show q
has "PAUSED from #p"; has "via m"
ok status p decided
ok show p
echo "$OUT" | grep -iF "postponed" >/dev/null && fail "p keeps postponed mark"
ok show m
echo "$OUT" | grep -F "PAUSED" >/dev/null && fail "m keeps mark"
ok show q
echo "$OUT" | grep -F "PAUSED" >/dev/null && fail "q keeps mark"
ok stale
has "nothing is marked"
echo ok
