#!/bin/sh
. "$(dirname "$0")/s_lib.sh"
rc=0
new_project shop
serve_in "$SCRATCH/shop"
cat "$SCRATCH/serve.out"
grep -q "serving shop" "$SCRATCH/serve.out" || { echo "serve does not report a map for shop"; rc=1; }
[ -d "$SCRATCH/shop/.werk" ] || { echo "no map folder"; rc=1; }
cd "$SCRATCH/shop"
what=$(werk show what 2>&1) || { echo "show what failed: $what"; rc=1; }
echo "$what"
echo "$what" | grep -q "What shop does" || { echo "what card title missing"; rc=1; }
echo "$what" | grep -q "status: decided" || { echo "what card not decided"; rc=1; }
how=$(werk show how 2>&1) || { echo "show how failed: $how"; rc=1; }
echo "$how"
echo "$how" | grep -q "How shop is built" || { echo "how card title missing"; rc=1; }
echo "$how" | grep -q "status: decided" || { echo "how card not decided"; rc=1; }
st=$(git status --porcelain -uall)
echo "$st"
echo "$st" | grep -q "\.werk/log\.jsonl" || { echo "log not listed"; rc=1; }
echo "$st" | grep -q "\.werk/\.gitignore" || { echo "ignore file not listed"; rc=1; }
others=$(echo "$st" | grep "\.werk/" | grep -v "\.werk/log\.jsonl" | grep -v "\.werk/\.gitignore")
[ -z "$others" ] || { echo "other map files listed: $others"; rc=1; }
exit $rc
