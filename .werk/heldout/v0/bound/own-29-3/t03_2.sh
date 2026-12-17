#!/bin/sh
. "$(dirname "$0")/t03_lib.sh"
cat > "$WORK/verbs/zprobe.ts" <<EOT
import { writeFileSync } from "node:fs";
import { register } from "$REG";
register({ verb: "zprobe", summary: "t", positionals: [{ name: "card", kind: "id" }], flags: [{ name: "loud" }],
  run: () => { writeFileSync("$WORK/ran", "1"); return 0; } });
register({ verb: "zsub", summary: "t", subverbs: ["add", "drop"], run: () => { writeFileSync("$WORK/ran", "1"); return 0; } });
EOT
check() {
  out=$(werk "$@"); rc=$?
  echo "$out"
  [ $rc -eq 2 ] || fail "exit $rc for: $*"
  echo "$out" | grep -E '^werk ' >/dev/null || fail "no usage line starting with werk for: $*"
  [ ! -e "$WORK/ran" ] || fail "verb ran for: $*"
}
check zprobe --bogus abc
check zprobe
check zsub nope
