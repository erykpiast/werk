#!/bin/sh
# 27.4: the printed card, the header and the card page show the same rollup.
. "$(dirname "$0")/z27_lib.sh"
decided pricing "Pricing"
decided c1 "Child one" pricing
decided c2 "Child two" pricing
card c3 "Child three" pricing
ok add ghost --title "A ghost card" --why "g" --body "g" --parent c3
ok show pricing
has "rollup: 4 cards, 1 open, 3 decided"
absent "proto"; absent "stale"; absent "postponed"; absent "unchallenged"
# Each incoming refines row shows its own rollup line only when the child has cards below it; these children have none (the ghost counts nowhere).
for c in c1 c2 c3; do has "#$c --refines--> #pricing"; done
[ "$(echo "$OUT" | grep -c 'rollup:')" -eq 1 ] || fail "more than one rollup line"
ok show ghost
absent "rollup:"
ok show c3
absent "rollup:"
browser 27.4
echo ok
