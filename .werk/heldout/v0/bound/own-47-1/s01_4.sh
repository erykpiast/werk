#!/bin/sh
. "$(dirname "$0")/s_lib.sh"
rc=0
new_project shop
serve_in "$SCRATCH/shop"
cd "$SCRATCH/shop"
before=$(cat .werk/log.jsonl | cksum; ls -A .werk)
out=$(werk frobnicate 2>&1); code=$?
echo "$out"
[ $code -ne 0 ] || { echo "exit 0"; rc=1; }
echo "$out" | grep -q "frobnicate" || { echo "error does not name frobnicate"; rc=1; }
echo "$out" | grep -Eqi "no verb|not a known verb|unknown verb" || { echo "error does not say the verb is unknown"; rc=1; }
after=$(cat .werk/log.jsonl | cksum; ls -A .werk)
[ "$before" = "$after" ] || { echo "map changed"; rc=1; }
exit $rc
