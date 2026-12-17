#!/bin/sh
. "$(dirname "$0")/board_lib.sh"
newproj p; cd "$SCRATCH/p"
{ $BG planned werk/01 "Old title"; $BG planned werk/02 "Old two"; $BG done werk/02
  $BG planned werk/01 "New title"; $BG planned werk/02 "Another title"; } >> "$(bd)"
ok ticket list
echo "$OUT" | awk '/^ready/{b=1;next} /^[a-z ]+ \(/{b=0} b&&/werk\/01  New title/{f=1} END{exit !f}' || fail "werk/01 New title not in ready"
echo "$OUT" | awk '/^done/{b=1;next} /^[a-z ]+ \(/{b=0} b&&/werk\/02  Old two/{f=1} END{exit !f}' || fail "werk/02 old title not in done"
hasnt "Another title ("
has "set aside (1)"
printf '%s\n' "$OUT" | grep -E "^ +line [0-9]+: .*werk/02" | grep -qF "board:planned" || fail "set-aside line for werk/02 missing"
echo PASS
