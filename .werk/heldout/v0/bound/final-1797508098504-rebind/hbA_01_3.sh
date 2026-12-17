#!/bin/sh
. "$(dirname "$0")/hbA_lib.sh"
new_shop "$SCR"
mkdir -p "$SCR/shop/src/deep"
cd "$SCR/shop/src/deep"
out=$(werk show what 2>&1) || fail "show what failed in shop/src/deep: $out"
echo "$out"
echo "$out" | grep -q "What shop does" || fail "no title 'What shop does'"
echo PASS
