#!/bin/sh
. "$(dirname "$0")/t03_lib.sh"
cat > "$WORK/verbs/zprobe.ts" <<EOT
import { register } from "$REG";
register({ verb: "zprobe", summary: "a test verb", positionals: [{ name: "card", kind: "id" }], flags: [{ name: "label", kind: "text" }, { name: "loud" }], run: () => 0 });
EOT
out=$(werk help); rc=$?
echo "$out"
[ $rc -eq 0 ] || fail "help exit $rc"
echo "$out" | grep -F -- "werk zprobe <card> [--label <text>] [--loud]" >/dev/null || fail "test verb with flags not listed"
# every other registered verb: read the registry from the verbs folder with the product's own loader
cat > "$WORK/list.ts" <<EOT
import { loadVerbs } from "$root/server/cli/load-verbs";
import { registeredVerbs } from "$REG";
import { usageLine } from "$root/server/cli/args";
await loadVerbs(process.env.WERK_VERBS_DIR);
for (const v of registeredVerbs()) console.log(usageLine(v));
EOT
for line in $(bun "$WORK/list.ts" | tr ' ' '~'); do
  l=$(echo "$line" | tr '~' ' ')
  echo "$out" | grep -F -- "$l" >/dev/null || fail "missing: $l"
done
for f in "$root"/server/cli/verbs/*.ts; do
  [ -e "$f" ] || continue
  n=$(basename "$f" .ts); echo "$out" | grep -F -- "werk $n" >/dev/null || fail "real verb $n missing"
done
out2=$(werk); rc2=$?
[ $rc2 -eq 0 ] || fail "bare exit $rc2"
[ "$out" = "$out2" ] || fail "bare werk differs from help"
