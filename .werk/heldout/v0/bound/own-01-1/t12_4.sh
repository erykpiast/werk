#!/bin/sh
. "$(dirname "$0")/t12_lib.sh"
card x "X"
no kill x --form metric
has "metric"
ok show x
echo "$OUT" | grep -F "kill criteria" >/dev/null && fail "criterion listed"
ok kill x --form manual --text "a test"
ok kill-state x 1 fired
ok show x
has "1. [fired] manual"
ok kill x --form revisit
ok show x
has "1. [fired] manual"
has "2. [unmonitored] revisit"
