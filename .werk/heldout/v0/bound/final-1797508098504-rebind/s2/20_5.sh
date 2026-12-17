#!/bin/sh
. "$(dirname "$0")/lib.sh"
# A scratch copy of the tracked files (modes and times kept), node_modules linked, a git repository. The checkout is never touched.
COPY="$SCRATCH/code"
mkdir -p "$COPY"
(cd "$ROOT" && git ls-files -z | xargs -0 -I{} sh -c 'mkdir -p "$1/$(dirname "$2")" && cp -pP "$2" "$1/$2"' _ "$COPY" {})
ln -s "$(cd "$ROOT/node_modules" && pwd -P)" "$COPY/node_modules"
cd "$COPY" || fail "no copy"
git init -q && git add -A >/dev/null 2>&1 && git -c user.email=a@b -c user.name=n commit -qm init >/dev/null 2>&1
unset BUN_OPTIONS
LINK=.claude/agents/test-scope.md
SHIPPED=core/program/agents/subagents/test-scope.md
[ -L "$LINK" ] || fail "setup: $LINK is not a link in the copy"
TARGET=$(readlink "$LINK")
echo "link: $LINK -> $TARGET"
# 1. the link is intact: lint passes
make lint >"$SCRATCH/lint1.txt" 2>&1; rc=$?
tail -5 "$SCRATCH/lint1.txt"
if [ $rc -ne 0 ]; then
  if grep -q "subagent links" "$SCRATCH/lint1.txt"; then fail "make lint fails with the link in place: $(tail -5 "$SCRATCH/lint1.txt")"; fi
  echo "NOTE: make lint fails in the copy before the change (rc=$rc), for a reason other than the link:"; head -20 "$SCRATCH/lint1.txt"
  fail "baseline make lint does not pass in the scratch copy"
fi
# 2. replace the link with a plain file that holds the same text
rm "$LINK" && cp "$SHIPPED" "$LINK"
[ ! -L "$LINK" ] && [ -f "$LINK" ] && cmp -s "$LINK" "$SHIPPED" || fail "setup: the plain file is wrong"
make lint >"$SCRATCH/lint2.txt" 2>&1; rc=$?
cat "$SCRATCH/lint2.txt" | tail -8
[ $rc -ne 0 ] || fail "make lint passes with a plain file in place of the link"
grep -qi 'plain file' "$SCRATCH/lint2.txt" || fail "the failure does not say the subagent is a plain file"
grep -qi 'test-scope' "$SCRATCH/lint2.txt" || fail "the failure does not name the test-scope subagent"
grep -qiE 'not a link|link' "$SCRATCH/lint2.txt" || fail "the failure does not say it should be a link"
echo "lint failed as expected (rc=$rc)"
# 3. restore the link: lint passes again
rm "$LINK" && ln -s "$TARGET" "$LINK"
make lint >"$SCRATCH/lint3.txt" 2>&1; rc=$?
tail -3 "$SCRATCH/lint3.txt"
[ $rc -eq 0 ] || fail "make lint fails after the link is restored"
# the checkout was not touched
[ -L "$ROOT/$LINK" ] || fail "the checkout's link changed"
echo PASS
