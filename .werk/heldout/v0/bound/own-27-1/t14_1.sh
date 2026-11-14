#!/bin/sh
# 14.1: CLAUDE.md, AGENTS.md and README content, read from the checkout root.
root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"
rc=0
chk() { eval "$2" >/dev/null 2>&1 || { echo "FAIL: $1"; rc=1; }; }
chk "CLAUDE.md is one line" '[ "$(grep -c "" CLAUDE.md)" -eq 1 ]'
chk "CLAUDE.md imports AGENTS.md" '[ "$(tr -d "[:space:]" < CLAUDE.md)" = "@AGENTS.md" ]'
for t in lint typecheck test-coverage e2e; do
  chk "AGENTS.md names make $t" "grep -q 'make $t\`' AGENTS.md"
  chk "make target $t exists" "grep -qE '^$t:' Makefile"
done
chk "dev start" 'grep -q "make dev" AGENTS.md'
chk "server location" 'grep -q "server/" AGENTS.md'
chk "client location" 'grep -q "client/" AGENTS.md'
chk "decisions go on the map" 'grep -qi "decision goes on the map" AGENTS.md'
chk "list build-rule cards" 'grep -qi "build-rule cards" AGENTS.md && grep -qi "follow every one" AGENTS.md'
# AGENTS.md must not copy a build-rule card: no title line from the server's rule-title logic and no card body
chk "no build-rule card text copied" '! grep -qiE "The build rules say how|Each line is the title of a decided card" AGENTS.md'
chk "README says what werk is" 'grep -qi "werk is" README.md'
chk "README install" 'grep -qi "^## install" README.md && grep -q "make install" README.md'
chk "README start" 'grep -qi "^## start" README.md && grep -q "make dev" README.md'
exit $rc
