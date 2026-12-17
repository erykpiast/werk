#!/bin/sh
. "$(dirname "$0")/w04_lib.sh"
new_project shop
start_serve "$SCRATCH/shop" "$SCRATCH/out"
pid=$(lock_field "$SCRATCH/shop" pid); port=$(lock_field "$SCRATCH/shop" port)
cd "$SCRATCH/shop"
start=$(date +%s)
bun "$CODE/core/program/src/cli.ts" serve --idle-exit-ms=300000 >"$SCRATCH/second.out" 2>&1 </dev/null
rc=$?
echo "second: rc=$rc"; cat "$SCRATCH/second.out"
[ $rc -ne 0 ] || fail "second serve exited 0"
grep -q "$port" "$SCRATCH/second.out" || fail "message does not name port $port"
grep -q "$pid" "$SCRATCH/second.out" || fail "message does not name process id $pid"
curl -s "http://localhost:$port/" | grep -q "werk serves shop" || fail "first server does not answer"
# interrupt the first server
kill -INT "$pid"
i=0; while kill -0 "$pid" 2>/dev/null && [ $i -lt 100 ]; do i=$((i + 1)); sleep 0.1; done
kill -0 "$pid" 2>/dev/null && fail "first server did not stop on interrupt"
wait "$SPID" 2>/dev/null
start_serve "$SCRATCH/shop" "$SCRATCH/out3"
port3=$(lock_field "$SCRATCH/shop" port)
curl -s "http://localhost:$port3/" | grep -q "werk serves shop" || fail "new server does not listen"
