#!/bin/sh
. "$(dirname "$0")/lib.sh"
cat > e2e/crash.e2e.ts <<'X'
import { expect, test } from "@playwright/test";

if (typeof Bun !== "undefined") throw new Error("crash under the unit runner");

test("crash file runs only under playwright", async () => {
  expect(1).toBe(1);
});
X
rc=0
for t in lint typecheck test test-coverage e2e; do
  make $t > out.$t 2>&1 || { echo "make $t failed"; tail -30 out.$t; rc=1; }
done
grep -q "crash.e2e.ts" out.test && { echo "make test lists crash.e2e.ts"; rc=1; }
grep -q "page.e2e.ts" out.test && { echo "make test lists page.e2e.ts"; rc=1; }
grep -q "crash.e2e.ts" out.e2e || { echo "make e2e does not list crash.e2e.ts"; rc=1; }
exit $rc
