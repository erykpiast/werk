#!/bin/sh
# 14.3: a missing entry or a link elsewhere fails make lint; a dev-only plain file does not.
. "$(dirname "$0")/lib.sh"
rc=0
make lint >/dev/null 2>&1 || { echo "lint fails at start"; exit 1; }
rm .claude/agents/test-scope.md
out=$(make lint 2>&1); code=$?
[ $code -ne 0 ] && echo "$out" | grep -q "test-scope" || { echo "missing entry: no failure naming test-scope: $out"; rc=1; }
ln -s ../../README.md .claude/agents/test-scope.md
out=$(make lint 2>&1); code=$?
[ $code -ne 0 ] && echo "$out" | grep -q "test-scope" || { echo "wrong link: no failure naming test-scope: $out"; rc=1; }
rm .claude/agents/test-scope.md
ln -s ../../server/agent/subagents/test-scope.md .claude/agents/test-scope.md
printf -- '---\n\nname: dev-only\ndescription: development only\n---\n\nA dev helper.\n' > .claude/agents/dev-only.md
out=$(make lint 2>&1) || { echo "dev-only plain file failed lint: $out"; rc=1; }
exit $rc
