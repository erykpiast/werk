# 20.5: make lint fails when the subagent entry is a plain copy. Runs in a clean copy of the committed tree.
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
W="$(cd -P "$(mktemp -d)" && pwd -P)"
trap 'rm -rf "$W"' EXIT
git -C "$ROOT" archive HEAD | tar -x -C "$W"
cd "$W" || exit 1
ENTRY=.claude/agents/test-scope.md
[ -L "$ENTRY" ] || { echo "the entry is not a link at the start"; exit 1; }
make install >/dev/null 2>&1 || { echo "make install failed"; exit 1; }
make lint >/dev/null 2>&1 || { echo "make lint fails at the start"; exit 1; }
SHIPPED="$(readlink -f "$ENTRY")"
rm "$ENTRY" && cp "$SHIPPED" "$ENTRY"
OUT="$(make lint 2>&1)" && { echo "make lint passes with a plain copy"; exit 1; }
echo "$OUT" | grep -qi "plain file" || { echo "output does not say plain file: $OUT"; exit 1; }
rm "$ENTRY" && ln -s ../../server/agents/subagents/test-scope.md "$ENTRY"
make lint >/dev/null 2>&1 || { echo "make lint fails after the link is restored"; exit 1; }
echo "20.5 ok"
