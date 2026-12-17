#!/bin/sh
. "$(dirname "$0")/h12_lib.sh"
ghost export-command "Export command"
for n in one two three four five; do ok say export-command "$n"; done
ok inbox
a=$(printf '%s\n' "$OUT" | grep -nx "two" | head -1 | cut -d: -f1)
[ -n "$a" ] || fail "note two not in the inbox"
pos=$(printf '%s\n' "$OUT" | sed -n "$((a - 1))p" | sed -E 's/^([0-9]+) .*/\1/')
case "$pos" in ''|*[!0-9]*) fail "no log position before note two: '$pos'" ;; esac
ok inbox --since "$pos" -n 2
n=$(printf '%s\n' "$OUT" | grep -cE '^[0-9]+ +#export-command ')
[ "$n" -eq 2 ] || fail "want exactly 2 notes, got $n"
printf '%s\n' "$OUT" | grep -nxE "two|three" | tr '\n' ' ' | grep -Eq '^[0-9]+:two [0-9]+:three $' || fail "notes are not two then three"
for w in one four five; do printf '%s\n' "$OUT" | grep -qx "$w" && fail "unexpected note $w"; done
exit 0
