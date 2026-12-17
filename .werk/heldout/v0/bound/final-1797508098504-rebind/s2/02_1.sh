#!/bin/sh
. "$(dirname "$0")/repo_lib.sh"
cd "$ROOT"
git ls-files --error-unmatch README.md CLAUDE.md >/dev/null || fail "README.md or CLAUDE.md is not tracked"
# no map folder and no design documents among tracked files
bad=$(tracked | grep -E '^(\.werk/|docs?/|design/|designs/|decisions/|adr/|specs?/|map/|\.map/)' | head -5)
[ -z "$bad" ] || fail "tracked files in a map or design folder: $bad"
# README: title, what it is, Install, Start; nothing else
heads=$(grep -E '^#{1,6} ' README.md | sed 's/^#* //' | tr '\n' '|')
echo "README headings: $heads"
[ "$heads" = "werk|Install|Start|" ] || fail "README headings are not exactly werk|Install|Start|: $heads"
grep -qiE 'decision map|map' README.md || fail "README does not say what werk is"
grep -qE 'bun\.sh/install' README.md || fail "README has no install command"
grep -qF 'make deps' README.md || fail "README does not install the packages"
grep -qE 'make dev' README.md || fail "README does not say how to start werk"
n=$(wc -l < README.md); [ "$n" -le 20 ] || fail "README has $n lines (more than a short intro)"
# CLAUDE.md: one line that imports AGENTS.md
[ "$(grep -c . CLAUDE.md)" -eq 1 ] && [ "$(wc -l < CLAUDE.md)" -le 1 ] || fail "CLAUDE.md is not one line"
[ "$(cat CLAUDE.md)" = "@AGENTS.md" ] || fail "CLAUDE.md is not '@AGENTS.md': $(cat CLAUDE.md)"
echo PASS
