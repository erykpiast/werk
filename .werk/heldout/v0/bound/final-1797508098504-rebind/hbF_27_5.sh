#!/bin/sh
. "$(dirname "$0")/hbF_lib.sh"
. "$HERE/hbF_map.sh"
cd "$WORK"
mk root Root what; fin root
mk p P root; mk x X root; mk q Q root
werk link q p --type depends_on --why "needs p" --actor agent >/dev/null
werk link q x --type depends_on --why "needs x" --actor agent >/dev/null
fin p; fin x; fin q
werk reopen p --reason postponed --why "later" --actor you >/dev/null
werk reopen x --reason invalidated --why "wrong" --actor you >/dev/null
out=$(werk show root 2>&1); echo "$out"
echo "$out" | grep -E '^rollup:' | grep -q '1 stale' || fail "show: 1 stale"
echo "$out" | grep -E '^rollup:' | grep -q '1 postponed' || fail "show: 1 postponed"
cd "$ROOT"
runF hbF_27.ts 27.5
