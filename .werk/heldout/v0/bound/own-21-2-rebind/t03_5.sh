#!/bin/sh
. "$(dirname "$0")/t03_lib.sh"
cat > "$WORK/verbs/zprobe.ts" <<EOT
import { register } from "$REG";
register({ verb: "zperson", summary: "t", personOnly: true, run: (_c, io) => { io.out("RAN"); return 0; } });
EOT
out=$(werk zperson); rc=$?
echo "$out"
[ $rc -eq 1 ] || fail "no actor: exit $rc"
echo "$out" | grep -i "person" | grep -i "only" >/dev/null || fail "no only-the-person message"
echo "$out" | grep RAN >/dev/null && fail "ran without actor"
out=$(werk zperson --actor agent); rc=$?
echo "$out"
[ $rc -eq 1 ] || fail "agent actor: exit $rc"
echo "$out" | grep RAN >/dev/null && fail "ran for agent"
out=$(werk zperson --actor you); rc=$?
echo "$out"
[ $rc -eq 0 ] || fail "person actor: exit $rc"
echo "$out" | grep RAN >/dev/null || fail "verb did not run"
