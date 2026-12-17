#!/bin/sh
. "$(dirname "$0")/t55_lib.sh"
i=1
while [ $i -le 23 ]; do ok add "c$i" --title "Card $i" --why w --body b --parent what >/dev/null; i=$((i+1)); done
total=$(wc -l < "$WORK/.werk/log.jsonl" | tr -d ' ')
[ "$total" -eq 25 ] || fail "log holds $total events, want 25"
ok events
[ "$(lines "$OUT")" -eq 20 ] || fail "want 20 lines, got $(lines "$OUT")"
printf '%s\n' "$OUT" | sed -n 1p | grep -Eq '^6[[:space:]]' || fail "first line not 6"
printf '%s\n' "$OUT" | sed -n 20p | grep -Eq '^25[[:space:]]' || fail "last line not 25"
