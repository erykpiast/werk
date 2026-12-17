# Shared helper for the chat-turn steps of v0/14: a copy of the base project, and one scenario of k14.ts run on it.
: "${WERK_BASE:?WERK_BASE is not set}"
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/.." && pwd)
WORK=$(mktemp -d)
TMP=$(mktemp -d)
trap 'rm -rf "$WORK" "$TMP"' EXIT
cp -R "$WERK_BASE/." "$WORK/"
K14_ROOT=$ROOT K14_WORK=$WORK K14_TMP=$TMP K14_TSCONFIG=$HERE/k_tsconfig.json \
  bun "$HERE/k14.ts" "$SCENARIO"
