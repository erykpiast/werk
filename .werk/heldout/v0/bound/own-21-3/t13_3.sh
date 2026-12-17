#!/bin/sh
# 13.3: two pages on the live channel each get one bare map-changed signal after `werk say`.
. "$(dirname "$0")/t07_lib.sh"
copybase "$TMP/p"; cd "$TMP/p"
start_serve "$TMP/log"
wait_port "$TMP/log" || fail "server did not listen"
for n in 1 2; do
  curl -sN "http://127.0.0.1:$PORT/api/live" >"$TMP/s$n" 2>&1 &
  PIDS="$PIDS $!"
done
i=0; while [ $i -lt 50 ]; do
  grep -q connected "$TMP/s1" 2>/dev/null && grep -q connected "$TMP/s2" 2>/dev/null && break
  sleep 0.1; i=$((i+1))
done
grep -q connected "$TMP/s1" && grep -q connected "$TMP/s2" || fail "pages did not connect"
werk say what "the retry count is three" || fail "say failed"
i=0; while [ $i -lt 50 ]; do
  grep -q 'event: map-changed' "$TMP/s1" && grep -q 'event: map-changed' "$TMP/s2" && break
  sleep 0.1; i=$((i+1))
done
sleep 0.5
for n in 1 2; do
  c=$(grep -c 'event: map-changed' "$TMP/s$n")
  [ "$c" = 1 ] || { cat "$TMP/s$n"; fail "page $n got $c signals, want 1"; }
  if grep -v "^event:" "$TMP/s$n" | grep -v "^: connected" | grep -v "^data: *$" | grep -v "^$" | grep -q .; then fail "page $n signal carries data"; fi
done
