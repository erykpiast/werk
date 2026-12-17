#!/bin/sh
. "$(dirname "$0")/w04_lib.sh"
new_project shop
start_serve "$SCRATCH/shop" "$SCRATCH/out"
pid=$(lock_field "$SCRATCH/shop" pid)
# kill so hard that nothing cleans up: the child first, then the parent
kill -9 "$pid"; kill -9 "$SPID" 2>/dev/null
wait "$SPID" 2>/dev/null
i=0; while kill -0 "$pid" 2>/dev/null && [ $i -lt 50 ]; do i=$((i + 1)); sleep 0.1; done
[ "$(lock_field "$SCRATCH/shop" pid)" = "$pid" ] || fail "the lock does not name the dead process"
start_serve "$SCRATCH/shop" "$SCRATCH/out2"
cat "$SCRATCH/out2"
port=$(lock_field "$SCRATCH/shop" port)
[ -n "$port" ] || fail "no port in the lock"
curl -s "http://localhost:$port/" | grep -q "werk serves shop" || fail "server does not listen on $port"
[ "$(lock_field "$SCRATCH/shop" pid)" != "$pid" ] || fail "lock still names the dead process"
