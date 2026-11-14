#!/bin/sh
# 23.2: a block left out is refused; a wrong quote shows as removed plus new.
. "$(dirname "$0")/t23_lib.sh"
seatq q
OUT2=$(werk propose q --ops '[{"tag":"kept","old":"We charge per seat."}]' 2>&1); rc=$?
[ "$rc" -eq 1 ] || fail "exit code $rc, wanted 1"
echo "$OUT2" | grep -F "Seats are counted monthly." >/dev/null || fail "block at risk not printed"
ok show q
lacks "pending change"
ok propose q --ops '[{"tag":"kept","old":"We charge per seat."},{"tag":"elaborated","old":"Seats are counted weekly.","new":"Seats are counted daily."},{"tag":"kept","old":"Seats are counted monthly."}]'
ok show q
has "[-Seats are counted weekly.-]"
has "{+Seats are counted daily.+}"
no propose q --why "second"
echo ok
