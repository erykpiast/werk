#!/bin/sh
. "$(dirname "$0")/mapcli_lib.sh"
newproj p; cd "$SCRATCH/p"
dcard plans what
ok add price --title "We charge per seat" --why "Seats are easy to count." --body "Each seat pays a flat fee." --parent what --status open --who you --actor you
ok add price-opt --kind option --title "We charge per project" --why_not "Projects vary in size too much" --actor you
ok link price-opt price --type alternative_to --actor you
ok link price plans --type depends_on --why "Price applies to the seats that a plan defines" --actor you
ok add buyers --kind source --title "Buyer interviews" --finding "Buyers count seats" --actor you
ok link price buyers --type supported_by --actor you
mkdir -p .werk/chat
printf '%s\n' '{"speaker":"person","at":"2026-01-01T00:00:00Z","session":"sess1234","kind":"spoken","text":"Seats are what the buyer counts"}' > .werk/chat/talk.jsonl
ok quote price talk "Seats are what the buyer counts" --actor you
ok kill price --form revisit --text "revisit at any time" --actor you
ok status price decided --actor you
ok accept price --actor you
ok add price-opt2 --kind option --title "We charge per usage" --why_not "Usage is hard to forecast"
ok link price-opt2 price --type alternative_to
ok show price
has "price"; has "decided"; has "We charge per seat"; has "Seats are easy to count."; has "Each seat pays a flat fee."
has "plans"; has "Price applies to the seats that a plan defines"
# order: the link reason follows its link line; sections follow the links
LL=$(printf '%s\n' "$OUT" | grep -n "^links:" | cut -d: -f1)
LO=$(printf '%s\n' "$OUT" | grep -n "^Options" | cut -d: -f1)
[ -n "$LL" ] && [ -n "$LO" ] && [ "$LL" -lt "$LO" ] || fail "Options section does not come after links"
printf '%s\n' "$OUT" | grep -A1 "#price --depends_on--> #plans" | grep -qF "Price applies to the seats that a plan defines" || fail "reason not under the plans link"
has "We charge per project"; has "Projects vary in size too much"
printf '%s\n' "$OUT" | grep -F "We charge per usage" | grep -qF "proposed" || fail "usage option lacks word proposed"
printf '%s\n' "$OUT" | grep -F "We charge per project" | grep -qF "proposed" && fail "project option wrongly proposed"
has "Say"; has "Seats are what the buyer counts"
shas "you: \"Seats are what the buyer counts\""
has "Ev"; has "Buyer interviews"; has "Buyers count seats"
finish
