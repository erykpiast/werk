#!/bin/sh
. "$(dirname "$0")/t54_lib.sh"
[ "$(cat "$ROOT/.bun-version")" = "1.4.1" ] || fail ".bun-version is not 1.4.1"
[ "$(bun --version)" = "1.4.1" ] || fail "installed bun is not 1.4.1"
no_map_folder
out=$(make 2>&1) || fail "make with no target failed: $out"
echo "$out"
echo "$out" | grep -qi "mismatch" && fail "mismatch message printed"
for t in install dev lint typecheck test test-coverage e2e all fix build; do
  echo "$out" | grep -qE "^ +$t +[A-Za-z]" || fail "no description line for target $t"
done
make test >"$SCRATCH/t.log" 2>&1 || { tail -30 "$SCRATCH/t.log"; fail "make test failed"; }
tail -4 "$SCRATCH/t.log"
no_map_folder
[ -z "$(find "$ROOT" -name .werk -not -path '*/node_modules/*' -not -path '*/.git/*' -maxdepth 3 2>/dev/null)" ] || fail ".werk found in the repository"
echo PASS
