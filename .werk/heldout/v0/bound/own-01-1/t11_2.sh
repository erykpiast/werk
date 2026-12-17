#!/bin/sh
. "$(dirname "$0")/t11_lib.sh"
ok add root --title Root --parent what
accept root
ok add parent --title Parent --parent root
ok add child --title Child --parent parent
ok add basis --title Basis --parent root
ok link child basis --type depends_on --why "child needs what basis gives"
before=$(nlines)
accept child
real child
real parent
ghost basis
since "$before" > "$WORK/new.txt"
[ "$(wc -l < "$WORK/new.txt" | tr -d ' ')" -eq 2 ] || { cat "$WORK/new.txt"; fail "want two new lines"; }
sed -n 1p "$WORK/new.txt" | grep -F '"parent"' >/dev/null || fail "parent not first"
sed -n 2p "$WORK/new.txt" | grep -F '"child"' >/dev/null || fail "child not second"
echo "$OUT" >/dev/null
