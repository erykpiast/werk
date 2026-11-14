#!/bin/sh
# 26.5: the project holds the shipped instruction file: the text appears exactly once; rules and subagent still given.
. "$(dirname "$0")/t26_lib.sh"
mkdir -p "$P/server/agent"
cp "$root/server/agent/instructions.md" "$P/server/agent/instructions.md"
rm -f "$P/.claude/agents/test-scope.md"
rule rule-db "Tests run against a real database" yes
script "[[$INIT,$DONE]]"
serve
say_chat "hello" t1
wait_launches 1
# the project's own file counts as a copy, the launch adds none, so the system prompt holds the text once or the file stands in for it
p=$(prompt 1)
n=$(count "$p" "$INSTR")
echo "appended copies: $n"
[ "$n" -le 1 ] || fail "text appended $n times"
echo "$p" | grep -qF "Tests run against a real database" || fail "build rule title missing"
agents=$(launchjs 1 'const a=l.args; const i=a.indexOf("--agents"); i<0?"none":Object.keys(JSON.parse(a[i+1])).join(",")')
[ "$agents" = "test-scope" ] || fail "agents: $agents"
exit 0
