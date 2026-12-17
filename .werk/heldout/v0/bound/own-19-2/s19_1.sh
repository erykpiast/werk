#!/bin/sh
# 19.1: show prints the card, its links with reasons, then Options, Say and Ev sections.
. "$(dirname "$0")/s19_lib.sh"
decide plans "Plans"
ok add price --title "We charge per seat" --why "Price is per seat." --body "Price body text." --parent what --actor you
ok accept price --actor you
ok edit price --who you --actor you
ok add price:opt1 --kind option --title "We charge per project" --why_not "Projects vary in size too much" --actor you
ok link price:opt1 price --type alternative_to --actor you
ok accept price:opt1 --actor you
ok add price:opt2 --kind option --title "We charge per usage" --why_not "Usage is hard to forecast" --actor agent
ok link price:opt2 price --type alternative_to --actor agent
say_as person "Seats are what the buyer counts"
ok quote price chat "Seats are what the buyer counts" --actor you
ok accept price:ex1 --actor you
ok add price:src1 --kind source --title "Buyer interviews" --finding "Buyers count seats" --actor you
ok link price price:src1 --type supported_by --actor you
ok accept price:src1 --actor you
ok link price plans --type depends_on --why "Price applies to the seats that a plan defines" --actor you
ok kill price --form manual --text "a test" --actor you
ok status price decided --actor you
ok show price
has "price"; has "status: decided"; has "We charge per seat"; has "Price is per seat."; has "Price body text."
has "plans"; has "Price applies to the seats that a plan defines"
# order: links, then Options, Say, Ev
n_links=$(printf '%s\n' "$OUT" | grep -n '^links:' | cut -d: -f1)
n_opt=$(printf '%s\n' "$OUT" | grep -n '^Options' | cut -d: -f1)
n_say=$(printf '%s\n' "$OUT" | grep -n '^Say' | cut -d: -f1)
n_ev=$(printf '%s\n' "$OUT" | grep -n '^Ev' | cut -d: -f1)
[ -n "$n_links" ] && [ -n "$n_opt" ] && [ -n "$n_say" ] && [ -n "$n_ev" ] || fail "a section is missing (links=$n_links Options=$n_opt Say=$n_say Ev=$n_ev)"
[ "$n_links" -lt "$n_opt" ] || fail "Options is not after the links"
sec() { printf '%s\n' "$OUT" | awk -v h="$1" '$0==h{p=1;next} /^[A-Za-z]/{p=0} p'; }
sec Options | grep -F "We charge per project" >/dev/null || fail "Options lacks the project option"
sec Options | grep -F "Projects vary in size too much" >/dev/null || fail "Options lacks its why-not"
sec Options | grep -F "We charge per usage" | grep -i "proposed" >/dev/null || fail "the usage option does not carry 'proposed'"
sec Options | grep -F "We charge per project" | grep -i "proposed" >/dev/null && fail "the project option is wrongly proposed"
sec Say | grep -F "Seats are what the buyer counts" | grep -F "you" >/dev/null || fail "Say lacks the speaker 'you' with the words: $(sec Say)"
sec Ev | grep -F "Buyer interviews" >/dev/null || fail "Ev lacks the source"
sec Ev | grep -F "Buyers count seats" >/dev/null || fail "Ev lacks the finding"
echo ok
