#!/bin/sh
# 18.2: a postponement pauses two hops away; deciding the card again clears it.
. "$(dirname "$0")/h18_lib.sh"
decided P "Card P"
decided M "Card M"
decided Q "Card Q"
ok link M P --type depends_on --why "M reads P"
ok link Q M --type depends_on --why "Q reads M"
ok reopen P --reason postponed --why "Not this quarter."
ok show P
has "open"
ok stale
printf '%s' "$ALL" | grep -Ei '^[a-z]+ #P( |$)' | grep -Fqi postponed || soft "the stale list does not show P as postponed"
ok stale --kind paused
has "paused #M"
has "paused #Q"
L=$(line_after "paused #M")
printf '%s' "$L" | grep -Fq "#P" || soft "M line lacks origin P: $L"
L=$(line_after "paused #Q")
printf '%s' "$L" | grep -Fq "#P" || soft "Q line lacks origin P: $L"
printf '%s' "$L" | grep -Fq "#M" || soft "Q line lacks M between: $L"
printf '%s' "$L" | grep -Fq "depends_on" || soft "Q line lacks last hop depends_on: $L"
hasnt "stale #"
ok stale --kind stale
hasnt "#M"
hasnt "#Q"
ok status P decided
ok stale
hasnt "#M"
hasnt "#Q"
has "nothing is marked"
finish
