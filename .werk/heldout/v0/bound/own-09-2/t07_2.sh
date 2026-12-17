#!/bin/sh
. "$(dirname "$0")/t07_lib.sh"
copybase "$TMP/p"; mkdir -p "$TMP/p/sub/deep"; cd "$TMP/p"
before=$(wc -l < .werk/log.jsonl)
cd sub/deep
start_serve "$TMP/log"
wait_port "$TMP/log" || fail "server did not listen"
[ ! -e "$TMP/p/sub/deep/.werk" ] && [ ! -e "$TMP/p/sub/.werk" ] || fail "map created in subfolder"
[ "$(wc -l < "$TMP/p/.werk/log.jsonl")" = "$before" ] || fail "project log changed"
curl -fsS "http://127.0.0.1:$PORT/api/status" | grep -q "\"project\":\"p\"" || fail "status does not name project p"
out=$(werk show what 2>&1); echo "$out"; echo "$out" | grep -qi decided || fail "cards do not show"
