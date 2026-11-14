#!/bin/sh
# 26.1: the instruction text is appended, the base prompt stays, test-scope is handed over, no pipeline words.
. "$(dirname "$0")/t26_lib.sh"
nocopy
script "[[$INIT,$DONE]]"
serve
say_chat "hello" t1
wait_launches 1
p=$(prompt 1)
[ -n "$p" ] || fail "no --append-system-prompt"
case "$p" in *"$INSTR"*) ;; *) fail "instruction text missing";; esac
# the instruction text sits at the end
e=$(P="$p" F="$root/server/agent/instructions.md" bun -e 'const t=require("fs").readFileSync(process.env.F,"utf8").trim(); process.stdout.write(String(process.env.P.endsWith(t)))')
[ "$e" = true ] || fail "instruction text is not at the end of the appended prompt"
# base prompt not replaced
a=$(launchjs 1 'l.args.includes("--system-prompt") || l.args.includes("--system-prompt-file")')
[ "$a" = false ] || fail "the base system prompt is replaced"
agents=$(launchjs 1 'const a=l.args; const i=a.indexOf("--agents"); i<0?"none":Object.keys(JSON.parse(a[i+1])).join(",")')
[ "$agents" = "test-scope" ] || fail "agents: $agents"
text=$(cat "$root/server/agent/instructions.md")
for w in "option-builder" "prototype" "ticket" "pipeline"; do
  echo "$text" | grep -qiF "$w" && fail "instruction text names $w"
done
exit 0
