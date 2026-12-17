#!/bin/sh
. "$(dirname "$0")/hbA_lib.sh"
new_shop "$SCR"
cd "$SCR/shop"
before=$(cat .werk/log.jsonl .werk/.gitignore | cksum)
out=$(werk frobnicate 2>&1 >/dev/null); rc=$?
echo "$out" | head -3
[ $rc -ne 0 ] || fail "frobnicate succeeded"
echo "$out" | head -1 | grep -q "frobnicate" || fail "the error does not name frobnicate"
echo "$out" | head -1 | grep -qi "no verb" || fail "the error does not say frobnicate is not a known verb"
after=$(cat .werk/log.jsonl .werk/.gitignore | cksum)
[ "$before" = "$after" ] || fail "the map changed: $before / $after"
echo PASS
