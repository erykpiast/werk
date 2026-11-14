#!/bin/sh
. "$(dirname "$0")/lib.sh"
out=$(make 2>&1) || { echo "make failed"; echo "$out"; exit 1; }
echo "$out"
rc=0
for t in dev lint typecheck test test-coverage e2e all fix build help; do
  echo "$out" | grep -E "^ *$t +[A-Za-z]" >/dev/null || { echo "MISSING target line: $t"; rc=1; }
done
exit $rc
