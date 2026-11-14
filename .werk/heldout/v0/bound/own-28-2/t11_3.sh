#!/bin/sh
. "$(dirname "$0")/t11_lib.sh"
ok add a --title A --parent what
ok add b --title B --parent what
ok link a b --type depends_on --why "a needs b"
ok show a; has "depends_on #b (held)"
accept a
ok show a; has "depends_on #b (held)"
ghost b
before=$(nlines)
accept b
ok show a
has "depends_on #b"
echo "$OUT" | grep -F "depends_on #b (held)" >/dev/null && fail "link still held"
since "$before" | grep -F linked >/dev/null && fail "extra link event"
[ "$(since "$before" | wc -l | tr -d ' ')" -eq 1 ] || fail "want one new line"
exit 0
