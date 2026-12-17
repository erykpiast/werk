#!/bin/sh
. "$(dirname "$0")/t03_lib.sh"
cat > "$WORK/verbs/zprobe.ts" <<EOT
import { register } from "$REG";
register({ verb: "zecho", summary: "t", positionals: [{ name: "card", kind: "id" }],
  flags: [{ name: "from", kind: "id" }, { name: "text", kind: "text" }],
  run: (call, io) => { io.out("GOT " + JSON.stringify([call.positionals.card, call.flags.from, call.flags.text ?? null])); return 0; } });
EOT
out=$(werk zecho '#abc' --from '#abc' --text '#abc'); rc=$?
echo "$out"
[ $rc -eq 0 ] || fail "exit $rc"
echo "$out" | grep -F 'GOT ["abc","abc","#abc"]' >/dev/null || fail "first call wrong"
out=$(werk zecho abc --from abc); rc=$?
echo "$out"
echo "$out" | grep -F 'GOT ["abc","abc",null]' >/dev/null || fail "second call wrong"
