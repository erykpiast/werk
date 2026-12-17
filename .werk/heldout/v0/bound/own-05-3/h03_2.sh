#!/bin/sh
. "$(dirname "$0")/h03_lib.sh"
mkdir -p core/map/logic/src
cat > core/map/logic/src/disk.ts <<'EOT'
// boundaries-ignore: the check should ignore the next line
import { readFileSync } from 'node:fs'
export const read = readFileSync
EOT
settle
out=$(make lint 2>&1); rc=$?
echo "$out"
[ $rc -ne 0 ] || fail "make lint exited 0"
echo "$out" | grep -F "@werk/map" | grep -F "node:fs" | grep -iF "the core does no I/O" >/dev/null || fail "no line with core package, node:fs and rule 'the core does no I/O'"
echo "$out" | grep -F "core/map/logic/src/disk.ts" >/dev/null || fail "comment removed the line"
