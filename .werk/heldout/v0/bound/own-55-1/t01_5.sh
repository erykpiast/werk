#!/bin/sh
. "$(dirname "$0")/gate_lib.sh"
printf 'export function a(x: number): number {\n  return x * 2;\n}\n' > pure/a.ts
printf 'import { expect, test } from "bun:test";\nimport { a } from "./a";\ntest("a", () => { expect(a(1)).toBe(2); });\n' > pure/a.test.ts
cat > pure/b.ts <<'X'
export function b(x: number): number {
  let n = x;
  n += 1;
  n += 2;
  n += 3;
  if (x < 0) {
    n = 0;
    n = 1;
  }
  return n;
}
X
printf 'import { expect, test } from "bun:test";\nimport { b } from "./b";\ntest("b", () => { expect(b(1)).toBe(7); });\n' > pure/b.test.ts
make test-coverage > out 2>&1; code=$?
cat out
rc=0
[ $code -ne 0 ] || { echo "exit 0"; rc=1; }
grep -E "pure/a.ts" out | grep -qE "^ok.*100%" || { echo "a not ok at 100%"; rc=1; }
grep -E "pure/b.ts" out | grep -qE "^FAIL.*80%" || { echo "b not FAIL at 80%"; rc=1; }
exit $rc
