#!/bin/sh
. "$(dirname "$0")/repo_lib.sh"
cd "$ROOT"
f=AGENTS.md
git ls-files --error-unmatch $f >/dev/null || fail "AGENTS.md is not tracked"
need() { grep -qE -- "$1" $f || fail "AGENTS.md lacks: $2"; }
need 'make dev' "how to start werk in development"
for t in lint typecheck test test-coverage e2e; do need "make $t([^a-z-]|\`|\$)" "make $t"; done
need 'core/' "server code location core/"
need 'client' "client code location"
need 'map' "a decision goes on the map"
need 'werk show how' "listing the build-rule cards under how"
need 'follow every one' "told to follow every build rule"
# no copied build-rule text: no card ids of the how tree, no map folder, no design folders
if grep -qE '#how-[a-z]' $f; then fail "AGENTS.md names how-cards: $(grep -oE '#how-[a-z0-9-]+' $f | head -3)"; fi
n=$(wc -l < $f); [ "$n" -le 30 ] || fail "AGENTS.md has $n lines (copied rules?)"
bad=$(tracked | grep -E '^\.werk/|^(map|\.map)/' | head -3)
[ -z "$bad" ] || fail "repository holds a map: $bad"
echo PASS
