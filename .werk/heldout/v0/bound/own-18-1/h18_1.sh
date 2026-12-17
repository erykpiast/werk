#!/bin/sh
# 18.1: a reopen marks only the next hop; a later link carries no mark.
. "$(dirname "$0")/h18_lib.sh"
decided A "Card A"
decided B "Card B"
decided C "Card C"
ok link B A --type depends_on --why "B reads the price of A"
ok link C B --type depends_on --why "C reads the plan of B"
ok reopen A --why "Charging moves to usage."
ok stale
has "stale #B"
L2=$(line_after "stale #B")
echo "second line: $L2"
for w in "#A" "invalidated" "$TODAY" "B reads the price of A"; do
  printf '%s' "$L2" | grep -Fq -- "$w" || soft "second line of B lacks: $w"
done
hasnt "#C"
open_card N "Card N"
ok link N A --type depends_on --why "N reads A"
ok stale
hasnt "stale #N"
hasnt "paused #N"
has "waiting #N"
L3=$(line_after "waiting #N")
printf '%s' "$L3" | grep -Fq "#A" || fail "waiting line lacks A: $L3"
hasnt "#C"
ok stale B --kind stale
has "#B"
hasnt "#N"
hasnt "#C"
finish
