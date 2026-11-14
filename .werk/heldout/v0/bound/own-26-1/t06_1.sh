#!/bin/sh
. "$(dirname "$0")/t06_lib.sh"
ok add x --title "We charge per seat"
has "x is proposed"
ok show x
has "status: proposed"
has "under: #what"
echo "$OUT" | grep -i rollup >/dev/null && fail "show x prints a rollup"
no add x --title "We charge per seat again"
has "x"
no add y --title "Other" --status decided
no show y
