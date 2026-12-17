#!/bin/sh
# 22.5: stale --kind paused lists only paused cards.
. "$(dirname "$0")/t22_lib.sh"
decided p "Pcard"
dep m p
dep q m
decided b "Bcard"
dep s b
ok reopen b --reason invalidated --why "Basis is wrong"
ok reopen p --reason postponed --why "Not building this now"
ok stale --kind paused
has "#m"; has "#q"; has "PAUSED from #p"
echo "$OUT" | grep -E "#s|#p |#b" >/dev/null && fail "unrelated card listed"
ok stale
has "stale #s"; has "paused #m"; has "paused #q"; has "via m"
echo ok
