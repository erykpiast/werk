#!/bin/sh
# 23.1: a proposed body shows as one inline diff; the body stays old.
# The diff is by word: the old words show in [- -] and the new words in {+ +}.
. "$(dirname "$0")/t23_lib.sh"
seatq q
ok show q
OLD=$(echo "$OUT" | grep -c "pending change")
[ "$OLD" -eq 0 ] || fail "pending before"
ok propose q --ops '[{"tag":"kept","old":"We charge per seat."},{"tag":"elaborated","old":"Seats are counted monthly.","new":"Seats are counted each calendar month."},{"tag":"new","new":"Free seats are not counted."}]'
ok show q
echo "$OUT" | grep -ciF "pending change" | grep -qx 1 || fail "not exactly one pending change"
has "Seats are counted [-monthly-]{+each calendar month+}."
has "{+Free seats are not counted.+}"
echo "$OUT" | grep -F "We charge per seat." | grep -F -e "[-" -e "{+" >/dev/null && fail "first block is not unchanged"
has "We charge per seat."
BODY=$(echo "$OUT" | sed -n '/^pending change/q;p')
echo "$BODY" | grep -qF "Seats are counted monthly." || fail "old body changed"
echo "$BODY" | grep -qF "calendar" && fail "old body holds the new text"
echo "$BODY" | grep -qF "Free seats" && fail "old body holds the new block"
echo ok
