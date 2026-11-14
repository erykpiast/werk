#!/bin/sh
# 15.1: retitle an accepted open card; show prints the new title; one new log event.
. "$(dirname "$0")/t12_lib.sh"
card q-seats "We charge per seat"
before=$(wc -l < "$LOG")
ok retitle q-seats "We charge per active seat"
after=$(wc -l < "$LOG")
ok show q-seats
has "We charge per active seat"
[ $((after - before)) -eq 1 ] || fail "log grew by $((after - before)), want 1"
