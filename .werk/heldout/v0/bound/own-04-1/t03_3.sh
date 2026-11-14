#!/bin/sh
. "$(dirname "$0")/t03_lib.sh"
cat > "$WORK/verbs/zprobe.ts" <<EOT
import { Refused, register } from "$REG";
register({ verb: "zrefuse", summary: "t", positionals: [{ name: "card", kind: "id" }], run: () => { throw new Refused("a card must be open to be changed"); } });
register({ verb: "zaccept", summary: "t", positionals: [{ name: "card", kind: "id" }], run: () => 0 });
EOT
out=$(werk zrefuse abc); rc=$?
echo "$out"
[ $rc -eq 1 ] || fail "refusing verb exit $rc"
echo "$out" | grep -F "a card must be open to be changed" >/dev/null || fail "rule not stated"
echo "$out" | grep -E '^werk ' >/dev/null && fail "output is a usage line"
werk zaccept abc; rc=$?
[ $rc -eq 0 ] || fail "accepting verb exit $rc"
