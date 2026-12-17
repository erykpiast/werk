#!/bin/sh
. "$(dirname "$0")/t54_lib.sh"
[ "$(bun --version)" = "1.4.1" ] || fail "installed bun is not 1.4.1"
no_map_folder
fake_bun
out=$(make test-everything 2>&1); code=$?
echo "$out"
[ "$code" -ne 0 ] || fail "make exited 0"
echo "$out" | grep -q "No rule to make target 'test-everything'" || echo "$out" | grep -q 'No rule to make target `test-everything'"'" || fail "no 'No rule' message"
echo "$out" | grep -qE "Test Files|pass|bun test" && fail "tests seem to have run"
no_map_folder
echo PASS
