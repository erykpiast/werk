#!/bin/sh
# 14.2: a plain copy in place of a subagent link fails make lint and names the subagent.
. "$(dirname "$0")/lib.sh"
rc=0
[ -L .claude/agents/test-scope.md ] || { echo "base has no link"; exit 1; }
out=$(make lint 2>&1) || { echo "lint fails at start: $out"; exit 1; }
rm .claude/agents/test-scope.md
cp server/agent/subagents/test-scope.md .claude/agents/test-scope.md
out=$(make lint 2>&1); code=$?
echo "$out"
[ $code -ne 0 ] || { echo "lint passed with a copy"; rc=1; }
echo "$out" | grep -q "test-scope" || { echo "output lacks test-scope"; rc=1; }
rm .claude/agents/test-scope.md
ln -s ../../server/agent/subagents/test-scope.md .claude/agents/test-scope.md
make lint >/dev/null 2>&1 || { echo "lint fails after restore"; rc=1; }
exit $rc
