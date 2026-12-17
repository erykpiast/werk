#!/bin/sh
. "$(dirname "$0")/t54_lib.sh"
flags=$(script_flags test)
echo "test script: $flags"
case "$flags" in *--parallel=4*) ;; *) fail "no four parallel workers: $flags";; esac
case "$flags" in *--timeout=15000*) ;; *) fail "no 15-second limit: $flags";; esac
for i in 1 2 3; do
  make test >"$SCRATCH/run$i.log" 2>&1 || { tail -40 "$SCRATCH/run$i.log"; fail "make test run $i failed"; }
  tail -4 "$SCRATCH/run$i.log"
done
echo "PASS"
