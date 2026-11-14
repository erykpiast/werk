#!/bin/sh
. "$(dirname "$0")/t04_lib.sh"
n=$(wc -l < "$LOG")
printf 'this is not json\n' >> "$LOG"
printf '%s\n' '{"type":"added","id":"x","kind":"card","title":"X","why":"w","parent":"nonexistent"}' >> "$LOG"
bad1=$((n + 1)); bad2=$((n + 2))
cp "$LOG" "$WORK/../log.$$"
out=$(werk show what); rc=$?; echo "$out"
out2=$(werk show what); rc2=$?
[ $rc -eq 0 ] && [ $rc2 -eq 0 ] || { rm -f "$WORK/../log.$$"; fail "exit $rc / $rc2"; }
cmp -s "$LOG" "$WORK/../log.$$"; same=$?; rm -f "$WORK/../log.$$"
[ $same -eq 0 ] || fail "log changed"
[ "$out" = "$out2" ] || fail "second read differs"
l1=$(echo "$out" | sed -n 1p); l2=$(echo "$out" | sed -n 2p); l3=$(echo "$out" | sed -n 3p)
echo "$l1" | grep -E "(^|[^0-9])$bad1([^0-9]|$)" >/dev/null || fail "warning 1 lacks line $bad1: $l1"
echo "$l2" | grep -E "(^|[^0-9])$bad2([^0-9]|$)" >/dev/null || fail "warning 2 lacks line $bad2: $l2"
echo "$l2" | grep -F "nonexistent" >/dev/null || fail "warning 2 lacks the rule: $l2"
echo "$l3" | grep -F "what" >/dev/null || fail "card not third line"
echo "$out" | grep -i "decided" >/dev/null || fail "what not decided"
