#!/bin/sh
. "$(dirname "$0")/t03_lib.sh"
cat > "$WORK/verbs/a_first.ts" <<EOT
import { register } from "$REG";
register({ verb: "probe", summary: "t", run: (_c, io) => { io.out("first"); return 0; } });
EOT
cat > "$WORK/verbs/b_second.ts" <<EOT
import { register } from "$REG";
register({ verb: "probe", summary: "t", run: (_c, io) => { io.out("second"); return 0; } });
EOT
out=$(werk probe); rc=$?
echo "$out"
[ $rc -eq 0 ] || fail "exit $rc"
[ "$out" = "second" ] || fail "output not second"
h=$(werk help)
n=$(echo "$h" | grep -c '^werk probe')
[ "$n" -eq 1 ] || fail "probe listed $n times"
