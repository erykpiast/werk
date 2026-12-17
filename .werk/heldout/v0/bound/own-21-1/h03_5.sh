#!/bin/sh
. "$(dirname "$0")/h03_lib.sh"
out=$(make boundaries 2>&1); rc=$?
echo "$out"
[ $rc -ne 0 ] || fail "make boundaries exited 0"
echo "$out" | grep -i "no rule to make target" | grep -F "boundaries" >/dev/null || fail "no 'no rule to make target boundaries' message"
