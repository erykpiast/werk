#!/bin/sh
# 13.1: a unique phrase becomes an excerpt ghost that the citing card owns, and accepting the card accepts it.
. "$(dirname "$0")/q13_lib.sh"
mklog pricing sess1111 "12:spoken:person:seats are the unit we bill"
ok add bill --title "Bill"
run quote bill pricing "unit we bill"
[ "$RC" -eq 0 ] || fail "quote exit $RC"
has 'bill:ex1'
has 'message 12'
has 'span 14 to 26'
ok show bill:ex1
has 'unit we bill'
has 'excerpt'
has 'proposed'
ok show bill
has 'bill:ex1'
printf '%s' "$ALL" | grep ex1 | grep -qi 'open' && fail "bill shows an open card from the excerpt"
ok accept bill --actor you
has 'bill:ex1'
ok show bill:ex1
printf '%s' "$ALL" | grep -Eq 'status: decided \(proposed\)' && fail "excerpt is still a ghost"
has 'status: decided'
ok show bill
has 'bill --supported_by--> #?bill:ex1'
