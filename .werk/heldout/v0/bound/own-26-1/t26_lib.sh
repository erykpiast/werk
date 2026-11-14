# Helper for the v0/26 tests: a work copy of the base project, the checkout's own server, the fake agent.
here=$(cd "$(dirname "$0")" && pwd)
. "$here/t07_lib.sh"
fakebin="$root/test/fake-bin"
P="$TMP/p"
copybase "$P"
cd "$P"
SCRIPT="$TMP/script.json"
REC="$SCRIPT.launches.jsonl"
# nocopy: the project holds no copy of werk's shipped agent files.
nocopy() { rm -f "$P/server/agent/instructions.md" "$P/.claude/agents/test-scope.md"; }
# script <json replies>: the scripted chat agent.
script() { printf '{"roles":{"chat":{"replies":%s}}}' "$1" > "$SCRIPT"; }
INIT='{"event":{"type":"system","subtype":"init","session_id":"sess-1"}}'
DONE='{"event":{"type":"result","is_error":false,"duration_ms":10,"total_cost_usd":0}}'
# serve: starts the server with the fake agent first on PATH; sets SPID and PORT.
serve() {
  : > "$TMP/serve.log"
  SPID=$( (cd "$P" && WERK_AGENT_SCRIPT="$SCRIPT" PATH="$fakebin:$PATH" bun "$MAIN" serve --port 0 >"$TMP/serve.log" 2>&1 </dev/null & echo $!) )
  PIDS="$PIDS $SPID"
  wait_port "$TMP/serve.log" || fail "server did not listen"
}
stop_serve() {
  kill "$SPID" 2>/dev/null
  i=0
  while [ $i -lt 100 ]; do
    curl -fsS "http://127.0.0.1:$PORT/api/status" >/dev/null 2>&1 || return 0
    sleep 0.1; i=$((i+1))
  done
  fail "server did not stop"
}
# say_chat <text> <turn>: the person sends a chat message over the server's route.
say_chat() {
  token=$(curl -fsS "http://127.0.0.1:$PORT/" | sed -n 's#.*name="werk-token" content="\([^"]*\)".*#\1#p')
  [ -n "$token" ] || fail "no token in the page"
  curl -fsS -X POST -H "x-werk-token: $token" -H 'content-type: application/json' \
    -d "{\"text\":\"$1\",\"turn\":\"$2\"}" "http://127.0.0.1:$PORT/api/chat/send" || fail "send refused"
}
# wait_launches <n>: waits until the agent launched n times and got its message.
wait_launches() {
  i=0
  while [ $i -lt 150 ]; do
    n=$(grep -c '"type":"message"' "$REC" 2>/dev/null)
    [ "${n:-0}" -ge "$1" ] && return 0
    sleep 0.1; i=$((i+1))
  done
  fail "agent did not start ($1 expected)"
}
# prompt <n>: prints the appended system prompt of launch n (empty when none).
prompt() {
  REC="$REC" N="$1" bun -e '
    const l = require("fs").readFileSync(process.env.REC,"utf8").split("\n").filter(Boolean).map(x=>JSON.parse(x)).filter(r=>r.type==="launch")[Number(process.env.N)-1];
    const a = l.args; const i = a.indexOf("--append-system-prompt"); process.stdout.write(i<0?"":a[i+1]);'
}
# launchjson <n> <js expr over l>: evaluates an expression on launch n.
launchjs() {
  REC="$REC" N="$1" EXPR="$2" bun -e '
    const l = require("fs").readFileSync(process.env.REC,"utf8").split("\n").filter(Boolean).map(x=>JSON.parse(x)).filter(r=>r.type==="launch")[Number(process.env.N)-1];
    process.stdout.write(String(eval(process.env.EXPR)));'
}
INSTR="# Working with the decision map"
count() { printf '%s' "$1" | grep -oF -- "$2" | wc -l | tr -d ' '; }
# rule <id> <title> <decide: yes|no>: a build-rule card under how.
rule() {
  werk add "$1" --title "$2" --why "w" --parent how --who me >/dev/null || fail "add $1"
  werk accept "$1" --actor you >/dev/null || fail "accept $1"
  if [ "$3" = yes ]; then
    werk kill "$1" --form revisit >/dev/null || fail "kill $1"
    werk status "$1" decided >/dev/null || fail "decide $1"
  fi
}
