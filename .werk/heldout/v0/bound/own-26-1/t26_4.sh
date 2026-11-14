#!/bin/sh
# 26.4: the agent's `werk say` runs through the launcher, with the chat role and no token.
. "$(dirname "$0")/t26_lib.sh"
nocopy
# a decoy werk on the person's PATH that must not run
mkdir -p "$TMP/decoy"
printf '#!/bin/sh\necho decoy > "%s/decoy-ran"\nexit 7\n' "$TMP" > "$TMP/decoy/werk"
chmod +x "$TMP/decoy/werk"
script "[[$INIT,{\"run\":{\"command\":\"werk say what 'Retries stay at three'; command -v werk\"}},$DONE]]"
: > "$TMP/serve.log"
SPID=$( (cd "$P" && WERK_TOKEN=secret WERK_SERVER_TOKEN=secret WERK_AGENT_SCRIPT="$SCRIPT" PATH="$fakebin:$TMP/decoy:$PATH" bun "$MAIN" serve --port 0 >"$TMP/serve.log" 2>&1 </dev/null & echo $!) )
PIDS="$PIDS $SPID"
wait_port "$TMP/serve.log" || fail "server did not listen"
say_chat "go" t1
i=0
while [ $i -lt 150 ]; do grep -q '"type":"run"' "$REC" 2>/dev/null && break; sleep 0.1; i=$((i+1)); done
grep -q '"type":"run"' "$REC" || fail "the agent never ran its command"
cat "$REC"
[ ! -e "$TMP/decoy-ran" ] || fail "the decoy werk ran"
werk show what | grep -qF "Retries stay at three" || fail "note not on the what card"
role=$(launchjs 1 'l.env.WERK_AGENT_ROLE')
[ "$role" = chat ] || fail "role: $role"
tok=$(launchjs 1 'Object.keys(l.env).filter(k=>/TOKEN/.test(k)).join(",")')
[ -z "$tok" ] || fail "env holds $tok"
which=$(REC="$REC" bun -e 'const r=require("fs").readFileSync(process.env.REC,"utf8").split("\n").filter(Boolean).map(x=>JSON.parse(x)).find(r=>r.type==="run"); process.stdout.write(r.out.trim().split("\n").pop())')
case "$which" in "$root"/server/agent/launcher/werk) ;; *) fail "werk resolved to $which";; esac
exit 0
