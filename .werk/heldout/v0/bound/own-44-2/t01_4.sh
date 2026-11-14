#!/bin/sh
. "$(dirname "$0")/gate_lib.sh"
printf 'import { expect, test } from "bun:test";\nimport { b } from "./b";\ntest("b", () => { expect(b(1)).toBe(2); });\n' > pure/b.test.ts
make test-coverage > before.out 2>&1 || { echo "precondition: coverage fails"; cat before.out; exit 1; }
rm pure/b.test.ts
make test-coverage > after.out 2>&1; code=$?
cat after.out
rc=0
[ $code -ne 0 ] || { echo "exit 0 after delete"; rc=1; }
grep -q "pure/a.ts" after.out || { echo "no a line"; rc=1; }
grep -E "pure/b.ts" after.out | grep -q "0%" || { echo "b line lacks 0%"; rc=1; }
grep -E "pure/b.ts" after.out | grep -q "pure/b.test.ts" || { echo "b line lacks missing test name"; rc=1; }
exit $rc
