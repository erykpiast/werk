#!/bin/sh
. "$(dirname "$0")/t56_lib.sh"
real c; real b; real z
ok link b c --type depends_on --why "A death counts against the cap"
ok propose b --depends-why 'c=A dead pass is free'
ok show b
echo "$OUT" | grep -F 'A death counts against the cap' >/dev/null || fail "old reason not shown"
echo "$OUT" | grep -F '[-' | grep -F -- '-]' | grep -F '{+' | grep -F '+}' | grep -F 'dead' >/dev/null || fail "no inline diff on the link"
echo "$OUT" | grep -F '[-' | grep -F 'death' >/dev/null || fail "old reason not inside [- -]"
echo "$OUT" | grep -F '{+' | grep -F 'dead pass' >/dev/null || fail "new reason not inside {+ +}"
ok accept b --actor you
ok show b
has "A dead pass is free"
hasnt "death counts"
no propose b --depends-why 'z=Because.'
has "#c"
ok show b
hasnt "pending"
echo PASS
