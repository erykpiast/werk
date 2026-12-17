#!/bin/sh
# 16.1: a reopen marks only the next hop; stale shows the trace; show prints trace and link reason.
. "$(dirname "$0")/t16_lib.sh"
decided a "Charge per seat"
card b "Show seat count"
ok link b a --type depends_on --why "B shows the seat count A charges for"
ok who b me
ok add b:opt0 --kind option --title "No count" --why_not "no"
ok link b:opt0 b --type alternative_to
accept b:opt0
ok kill b --form manual --text "t"
ok status b decided
card c "Invoice line"
ok link c b --type depends_on --why "C needs B"
ok who c me
ok add c:opt0 --kind option --title "No line" --why_not "no"
ok link c:opt0 c --type alternative_to
accept c:opt0
ok kill c --form manual --text "t"
ok status c decided
decided k "Seat tile" b
ok reopen a --reason invalidated --why "Charging moves to usage."
ok stale
has "stale #b"
has "invalidated"
has "$(date -u +%Y-%m-%d)"
echo "$OUT" | grep -F "stale #b" -A3 | grep -F "from #a" >/dev/null || fail "no origin a"
echo "$OUT" | grep -E "#c|#k" >/dev/null && fail "c or k listed"
ok show b
has "Charging moves to usage."
has "B shows the seat count A charges for"
