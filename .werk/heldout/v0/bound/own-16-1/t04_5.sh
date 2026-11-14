#!/bin/sh
. "$(dirname "$0")/t04_lib.sh"
before=$(wc -l < "$LOG"); cp "$LOG" "$WORK/../log5.$$"
cat > "$WORK/w.ts" <<EOT
import { openStore } from "$root/server/map/store";
const store = await openStore("$WORK/.werk");
const good = { type: "added", id: "g", kind: "card", title: "G", why: "w", parent: "what" };
const bad = { type: "added", id: "h", kind: "card", title: "H", why: "w", parent: "missing" };
try { store.write([good, bad]); console.log("ACCEPTED"); } catch (e) { console.log("REFUSED: " + (e as Error).message); }
EOT
out=$(bun "$WORK/w.ts"); echo "$out"
echo "$out" | grep "^REFUSED" | grep -F "missing" >/dev/null || { rm -f "$WORK/../log5.$$"; fail "write not refused with the rule"; }
after=$(wc -l < "$LOG")
cmp -s "$LOG" "$WORK/../log5.$$"; same=$?; rm -f "$WORK/../log5.$$"
[ "$before" = "$after" ] && [ $same -eq 0 ] || fail "log changed"
s=$(werk show what); echo "$s"
echo "$s" | grep -i warning >/dev/null && fail "warning printed"
echo "$s" | grep -i decided >/dev/null || fail "what not decided"
exit 0
