#!/bin/sh
. "$(dirname "$0")/k08_lib.sh"
plan werk/04 "Fourth"; plan werk/05 "Fifth"
in_ready() { werk ticket list | sed -n '/^ready/,/^building/p' | grep -q 'werk/04'; }
out=$(werk ticket move werk/04 building --reason "start it" 2>&1); rc=$?
echo "$out"
[ $rc -eq 1 ] || fail "expected exit 1, got $rc"
echo "$out" | grep -qi 'only to blocked or ready' || fail "rule about blocked or ready not printed"
in_ready || fail "werk/04 left ready"
out=$(werk ticket move werk/04 blocked --reason "" 2>&1); rc=$?
echo "$out"
{ [ $rc -eq 1 ] || [ $rc -eq 2 ]; } || fail "expected exit 1 or 2, got $rc"
echo "$out" | grep -qi 'reason' || fail "rule about the reason not printed"
in_ready || fail "werk/04 left ready after empty reason"
exit 0
