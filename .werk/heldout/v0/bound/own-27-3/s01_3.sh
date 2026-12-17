#!/bin/sh
. "$(dirname "$0")/s_lib.sh"
rc=0
new_project shop
serve_in "$SCRATCH/shop"
mkdir -p "$SCRATCH/shop/src/deep"
cd "$SCRATCH/shop/src/deep"
out=$(werk show what 2>&1) || { echo "show what failed: $out"; rc=1; }
echo "$out"
echo "$out" | grep -q "What shop does" || { echo "title missing"; rc=1; }
exit $rc
