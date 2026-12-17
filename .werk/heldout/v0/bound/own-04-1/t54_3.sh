#!/bin/sh
. "$(dirname "$0")/t54_lib.sh"
[ "$(cat "$ROOT/.bun-version")" = "1.4.1" ] || fail ".bun-version is not 1.4.1"
fake_bun
for target in test lint; do
  out=$(PATH="$SCRATCH/shim:$PATH" make "$target" 2>&1); code=$?
  echo "--- make $target (exit $code)"; echo "$out"
  [ "$code" -ne 0 ] || fail "make $target exited 0"
  echo "$out" | grep -q "1.0.0" || fail "no installed version printed for $target"
  echo "$out" | grep -q "1.4.1" || fail "no pinned version printed for $target"
  if [ "$target" = test ]; then
    echo "$out" | grep -qi "install" || fail "no install instruction"
    echo "$out" | grep -q "bun-v1.4.1" || fail "install instruction lacks 1.4.1"
  fi
  [ ! -s "$SCRATCH/bun-calls" ] || fail "bun ran a command: $(cat "$SCRATCH/bun-calls")"
done
echo PASS
