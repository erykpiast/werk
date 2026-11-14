#!/bin/sh
. "$(dirname "$0")/t04_lib.sh"
out=$(werk show); rc=$?; echo "$out"
[ $rc -eq 0 ] || fail "exit $rc"
id=$(echo "$out" | head -1 | grep -oE '#?[a-z][a-z0-9_-]*' | head -1 | tr -d '#')
[ -n "$id" ] || fail "no id"
echo "$out" | grep -iE "status" >/dev/null || fail "no status"
echo "$out" | grep -iE "why" >/dev/null || fail "no why"
echo "$out" | grep -E "^#" | head -1 | grep -E " [A-Za-z]" >/dev/null || fail "no title"
# the root cards refine no other card; the printed one is a real card (one of them) and equals show <id>
[ "$id" = "what" ] || [ "$id" = "how" ] || fail "printed card $id is not a top card"
[ "$(werk show "$id")" = "$out" ] || fail "show with id differs"
[ "$(echo "$out" | grep -c '^#')" -eq 1 ] || fail "more than one card"
