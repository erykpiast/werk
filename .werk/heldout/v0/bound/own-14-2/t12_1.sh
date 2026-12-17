#!/bin/sh
. "$(dirname "$0")/t12_lib.sh"
card seat "We charge per seat"
no status seat decided
echo "$OUT" | grep -E '^[0-9]+\. ' | sed -E 's/^[0-9]+\. ([a-z]+):.*/\1/' | tr '\n' ' ' > "$WORK/facts"
[ "$(cat "$WORK/facts")" = "who basis option kill " ] || fail "entries are '$(cat "$WORK/facts")', want 'who basis option kill'"
echo "$OUT" | grep -F "werk who seat" >/dev/null || fail "no who fix"
echo "$OUT" | grep -F "werk add seat:opt0" >/dev/null || fail "no option fix"
echo "$OUT" | grep -F "werk kill seat" >/dev/null || fail "no kill fix"
for f in metric manual no-metric revisit; do has "--form $f"; done
ok who seat you
ok add seat:opt0 --kind option --title "Flat fee" --why_not "no"
ok link seat:opt0 seat --type alternative_to
accept seat:opt0
ok kill seat --form manual --text "a test"
ok status seat decided
ok show seat
has "status: decided"
