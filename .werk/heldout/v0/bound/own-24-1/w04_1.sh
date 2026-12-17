#!/bin/sh

. "$(dirname "$0")/w04_lib.sh"
new_project shop
start_serve "$SCRATCH/shop" "$SCRATCH/out"
pid=$(lock_field "$SCRATCH/shop" pid); port=$(lock_field "$SCRATCH/shop" port)
[ -n "$pid" ] && [ -n "$port" ] || fail "no pid or port in the lock"
old=$(curl -s "http://localhost:$port/") || fail "read failed"
echo "$old" | grep -q "werk serves shop" || fail "old answer is not as expected: $old"
sed -i.bak 's|<p>werk serves|<p>werk NEWMARK serves|' "$CODE/core/program/src/core.ts"
grep -q NEWMARK "$CODE/core/program/src/core.ts" || fail "edit did not apply"
i=0; new=""
while [ $i -lt 100 ]; do
  new=$(curl -s "http://localhost:$port/")
  echo "$new" | grep -q NEWMARK && break
  i=$((i + 1)); sleep 0.1
done
echo "$new" | grep -q NEWMARK || { cat "$SCRATCH/out"; fail "the read request still returns the old answer"; }
pid2=$(lock_field "$SCRATCH/shop" pid); port2=$(lock_field "$SCRATCH/shop" port)
[ "$pid" = "$pid2" ] || fail "process id changed: $pid -> $pid2"
[ "$port" = "$port2" ] || fail "port changed: $port -> $port2"
kill -0 "$pid" 2>/dev/null || fail "server process is gone"
cat "$SCRATCH/out"
grep -qi "reusing the live server" "$SCRATCH/out" || fail "log does not show reuse of the live server"
