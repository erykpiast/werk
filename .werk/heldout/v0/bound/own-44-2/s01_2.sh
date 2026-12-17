#!/bin/sh
. "$(dirname "$0")/s_lib.sh"
rc=0
new_project plain
cd "$SCRATCH/plain"
out=$(werk show what 2>&1); code=$?
echo "$out"
[ $code -ne 0 ] || { echo "exit 0"; rc=1; }
echo "$out" | grep -qi "no map at or above" || { echo "error lacks 'no map at or above'"; rc=1; }
[ ! -e "$SCRATCH/plain/.werk" ] || { echo "map folder created"; rc=1; }
exit $rc
