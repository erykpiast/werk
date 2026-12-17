#!/bin/sh
# 13.4: convos lists each conversation with its name, session, turn count and last activity.
. "$(dirname "$0")/q13_lib.sh"
mklog pricing sess4444 "0:spoken:person:one" "1:spoken:agent:two" "2:spoken:person:three"
mklog grid sess5555 "0:spoken:person:alpha"
ok convos
[ "$(printf '%s\n' "$OUT" | grep -c .)" -eq 2 ] || fail "want 2 lines"
p=$(printf '%s\n' "$OUT" | grep '^pricing') || fail "no pricing line"
g=$(printf '%s\n' "$OUT" | grep '^grid') || fail "no grid line"
echo "$p" | grep -q 'sess4444' || fail "pricing lacks its session: $p"
echo "$p" | grep -Eq '2 turns' || fail "pricing lacks its turn count: $p"
echo "$p" | grep -q '2026-01-01' || fail "pricing lacks its last activity: $p"
echo "$g" | grep -q 'sess5555' || fail "grid lacks its session: $g"
echo "$g" | grep -Eq '1 turns?' || fail "grid lacks its turn count: $g"
echo "$g" | grep -q '2026-01-01' || fail "grid lacks its last activity: $g"
