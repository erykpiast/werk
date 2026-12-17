#!/bin/sh
. "$(dirname "$0")/hbF_lib.sh"
. "$HERE/hbF_map.sh"
cd "$WORK"
mk pricing Pricing what; fin pricing
mk seats Seats pricing; fin seats
mk tiers Tiers pricing; fin tiers
mk usage Usage pricing
werk add sub --title "Sub ghost" --why "A ghost." --parent seats --actor agent >/dev/null 2>&1
out=$(werk show pricing 2>&1)
echo "$out"
echo "$out" | grep -qx 'rollup: 4 cards, 1 open, 3 decided' || fail "rollup line of Pricing"
echo "$out" | grep -E 'rollup:' | grep -E '(^| )0 ' && fail "a zero count is shown"
# the same line after the incoming refines row of Pricing, in the card above it
up=$(werk show what 2>&1); echo "$up"
echo "$up" | grep -A1 -- '#pricing --refines--> #what' | grep -qx '    rollup: 4 cards, 1 open, 3 decided' || fail "rollup line after the incoming refines row"
g=$(werk show sub 2>&1); echo "$g"
echo "$g" | grep -q 'rollup' && fail "a ghost prints a rollup line"
cd "$ROOT"
runF hbF_27.ts 27.4
