#!/bin/sh
. "$(dirname "$0")/t55_lib.sh"
ok events
[ "$(lines "$OUT")" -eq 2 ] || fail "want 2 lines"
l1=$(printf '%s\n' "$OUT" | sed -n 1p); l2=$(printf '%s\n' "$OUT" | sed -n 2p)
echo "$l1" | grep -Eq '^1[[:space:]]' || fail "line 1 lacks position 1: $l1"
echo "$l2" | grep -Eq '^2[[:space:]]' || fail "line 2 lacks position 2: $l2"
printf '%s\n%s\n' "$l1" "$l2" | grep -Eq '(^|[^a-z-])#?what([^a-z-]|$)' || fail "no what"
printf '%s\n%s\n' "$l1" "$l2" | grep -Eq '(^|[^a-z-])#?how([^a-z-]|$)' || fail "no how"
for l in "$l1" "$l2"; do echo "$l" | grep -Eq '^[0-9]+[[:space:]]+[a-z_]+[[:space:]]' || fail "no event type: $l"; done
