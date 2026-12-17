#!/bin/sh
# Runs in the checkout root: the Makefile is the product.
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT" || exit 1
rc=0
[ "$(bun --version)" = "1.4.1" ] || { echo "precondition: Bun is not 1.4.1"; exit 2; }
out=$(make 2>&1) || { echo "make failed"; echo "$out"; exit 1; }
echo "$out"
for t in dev test test-coverage typecheck lint fix check; do
  echo "$out" | grep -Eq "^$t[[:space:]]+[A-Za-z]" || { echo "no line with a description for $t"; rc=1; }
done
bad=$(make nosuchtask 2>&1); code=$?
echo "$bad"
[ $code -ne 0 ] || { echo "make nosuchtask exited 0"; rc=1; }
echo "$bad" | grep -q "No rule to make target.*nosuchtask" || { echo "no 'no rule' message"; rc=1; }
exit $rc
