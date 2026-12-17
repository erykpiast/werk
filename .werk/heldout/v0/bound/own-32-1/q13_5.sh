#!/bin/sh
# 13.5: a quote or recall with a wrong reference is refused.
. "$(dirname "$0")/q13_lib.sh"
mklog pricing sess6666 "0:spoken:person:seats are the unit we bill"
ok add bill --title "Bill"
run quote bill pricing/extra "unit we bill"
[ "$RC" -ne 0 ] || fail "quote with a bad name exited 0"
has 'conversation name'
run show bill
hasnt 'ex1'
run show bill:ex1
[ "$RC" -ne 0 ] || fail "an excerpt exists under bill"
run recall nothing
[ "$RC" -ne 0 ] || fail "recall of nothing exited 0"
has 'no conversation.*matches nothing'
