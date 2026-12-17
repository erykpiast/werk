#!/bin/sh
# 23.1: a proposed body shows as one inline diff; the body stays old.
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
echo "$OUT" | grep -F "Seats are counted monthly." | grep -vF -e "[-" >/dev/null && fail "old body changed"
echo ok
