#!/bin/sh
# 14.6: the workflow file, and its last step run for real against this checkout's server.
root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"
rc=0
f=.github/workflows/ci.yml
chk() { eval "$2" >/dev/null 2>&1 || { echo "FAIL: $1"; rc=1; }; }
chk "push to main" 'grep -A2 "^  push:" $f | grep -q "main"'
chk "pull_request" 'grep -q "^  pull_request" $f'
chk "pinned bun" 'grep -q "bun-version-file: .bun-version" $f'
chk "locked packages" 'grep -q "bun install --frozen-lockfile" $f'
chk "make all" 'grep -q "make all" $f'
# make all runs lint, typecheck, test, test-coverage, e2e
for t in lint typecheck test test-coverage e2e; do chk "make all runs $t" "grep -A1 '^all:' Makefile | grep -qE 'directory $t( |\$)'"; done
chk "no merge gate" '! grep -qE "merge_group|required" $f'
# last step: take its URL and run the served request against a real server
url=$(grep -o 'http://127.0.0.1:[0-9]*/[a-z/]*' $f | tail -1)
path=/${url#http://127.0.0.1:*[0-9]/}
port=$((4200 + $$ % 500))
dir=$(mktemp -d); (cd "$dir" && git init -q)
(cd "$dir" && bun "$root/server/cli/main.ts" serve --port $port >serve.log 2>&1) &
pid=$!
ans=""
for _ in $(seq 1 30); do ans=$(curl -fsS "http://127.0.0.1:$port$path" 2>/dev/null) && [ -n "$ans" ] && break; sleep 1; done
kill $pid 2>/dev/null
echo "path=$path answer=$ans"
echo "$ans" | grep -q '"cards"\|"nodes"' || { echo "FAIL: the answer is not a map"; rc=1; }
rm -rf "$dir"
exit $rc
