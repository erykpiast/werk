#!/bin/sh
# 22.2: the paused trace names the origin, reason, date, cards between and last link type.
. "$(dirname "$0")/t22_lib.sh"
decided p "Pcard"
dep m p
dep q m
ok reopen p --reason postponed --why "Not building this now"
ok show q
has "PAUSED from #p, postponed, $(date -u +%Y-%m-%d)"
has "via m"
has "last hop: depends_on"
ok show m
has "PAUSED from #p, postponed, $(date -u +%Y-%m-%d)"
has "last hop: depends_on"
echo "$OUT" | grep -F "via " >/dev/null && fail "m names cards between"
echo ok
