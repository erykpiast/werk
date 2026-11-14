#!/bin/sh
. "$(dirname "$0")/t06_lib.sh"
ok add a --title A --parent what
ok add b --title B --parent what
ok add a1 --title A1 --parent a
no link a1 b --type depends_on
has "reason"
ok link a1 b --type depends_on --why "a1 places its labels on the grid that b defines"
ok show a1
has "depends_on #b"
has "a1 places its labels on the grid that b defines"
ok link a1 b --type depends_on --why "a1 reads the grid size from b"
ok show a1
has "a1 reads the grid size from b"
echo "$OUT" | grep -F "places its labels" >/dev/null && fail "old reason still listed"
[ "$(echo "$OUT" | grep -c "depends_on #b")" -eq 1 ] || fail "link listed more than once"
no link a1 a --type depends_on --why "because"
has "tree already records it"
no link a a1 --type depends_on --why "because"
has "tree already records it"
