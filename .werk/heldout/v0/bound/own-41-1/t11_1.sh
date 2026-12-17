#!/bin/sh
. "$(dirname "$0")/t06_lib.sh"
ok add x --title "X" --parent what
before=$(wc -l < "$LOG")
OUT=$(werk accept x 2>&1); rc=$?
echo "$OUT"
[ $rc -eq 1 ] || fail "exit $rc, want 1"
[ -n "$OUT" ] || fail "no rule printed"
ok show x
has "status: proposed"
[ "$(wc -l < "$LOG")" -eq "$before" ] || fail "log grew"
