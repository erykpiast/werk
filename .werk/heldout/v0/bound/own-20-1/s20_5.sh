#!/bin/sh
# 20.5: a plain file in place of the subagent link fails `make lint`, and the restored link passes it.
# The test works in a copy of the checkout, so the checkout itself stays as it is.
set -u
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
copy=$(mktemp -d)
trap 'rm -rf "$copy"' EXIT
fail() { echo "FAIL: $*" >&2; exit 1; }
rsync -a --exclude .git --exclude node_modules --exclude .werk-heldout "$root/" "$copy/" || fail "copy"
ln -s "$root/node_modules" "$copy/node_modules"
# Old package files, so that make does not install the dependencies again into the shared folder.
(cd "$copy" && find . \( -name package.json -o -name bun.lock \) -not -path '*/node_modules/*' -exec touch -t 202001010000 {} +)
cd "$copy" || fail "cd"
link=.claude/agents/test-scope.md
[ -L "$link" ] || fail "setup: the subagent folder holds no link at $link"
make lint >/dev/null 2>&1 || fail "setup: make lint fails before the change"
target=$(readlink "$link")
cp "$link" "$copy/plain.md" || fail "read the shipped text"
rm "$link"
mv "$copy/plain.md" "$link"
[ -L "$link" ] && fail "setup: the link is still a link"
out=$(make lint 2>&1); code=$?
[ "$code" -ne 0 ] || fail "make lint passes with a plain file in place of the link"
echo "$out" | grep -F "$link" | grep -qi "plain file" || fail "the failure does not say that $link is a plain file: $out"
rm "$link"
ln -s "$target" "$link"
make lint >/dev/null 2>&1 || fail "make lint fails after the link is restored"
echo ok
