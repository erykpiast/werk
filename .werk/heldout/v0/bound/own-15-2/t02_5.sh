#!/bin/sh
. "$(dirname "$0")/lib.sh"
mkdir -p "$WORK/marker"
cat > "$WORK/probe.e2e.ts" <<'EOT'
import { test } from "@playwright/test";
import { writeFileSync } from "node:fs";
test("probe", () => { writeFileSync("marker/ran", "1"); });
EOT
# fake agent folder is not first: put /usr/bin:/bin in front, keep bun reachable
export PATH="/usr/bin:/bin:$(dirname "$(command -v bun)"):$PATH"
out=$(CI=true ./node_modules/.bin/playwright test 2>&1); rc=$?
echo "$out"
[ "$rc" -ne 0 ] || { echo "FAIL: exit 0"; exit 1; }
echo "$out" | grep -i "not first" >/dev/null || { echo "FAIL: no clear error"; exit 1; }
[ ! -e marker/ran ] || { echo "FAIL: browser test ran"; exit 1; }
if curl -s -m 2 http://127.0.0.1:5199 >/dev/null 2>&1; then echo "FAIL: server answers"; exit 1; fi
