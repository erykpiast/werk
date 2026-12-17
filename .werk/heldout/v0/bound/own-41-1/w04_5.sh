#!/bin/sh
. "$(dirname "$0")/w04_lib.sh"
new_project shop
start_serve "$SCRATCH/shop" "$SCRATCH/out"
child=$(lock_field "$SCRATCH/shop" pid); port=$(lock_field "$SCRATCH/shop" port)
[ "$child" != "$SPID" ] || fail "the server is not a child of the serve command"
ppid=$(ps -o ppid= -p "$child" | tr -d ' ')
[ "$ppid" = "$SPID" ] || fail "server parent is $ppid, not the serve command $SPID"
kill -9 "$SPID"
# poll the child for up to one second
i=0; gone=0
while [ $i -lt 20 ]; do
  kill -0 "$child" 2>/dev/null || { gone=1; break; }
  i=$((i + 1)); sleep 0.05
done
[ $gone = 1 ] || fail "the child process $child is still alive one second after its parent was killed"
curl -s -m 2 -o /dev/null "http://localhost:$port/" && fail "the server still answers on $port"
start_serve "$SCRATCH/shop" "$SCRATCH/out2"
port2=$(lock_field "$SCRATCH/shop" port)
curl -s "http://localhost:$port2/" | grep -q "werk serves shop" || fail "new server does not listen"
