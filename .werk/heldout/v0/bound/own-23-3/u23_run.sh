#!/bin/sh
# Runs one held-out step of v0/23 (the chat pane) in a copy of the base project. Usage: sh .werk-heldout/u23_run.sh <step>
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
: "${WERK_BASE:?WERK_BASE is not set}"
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
cp -R "$WERK_BASE/." "$WORK/"
export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/Library/Caches/ms-playwright}"
cd "$root" && WERK_ROOT="$root" WERK_WORK="$WORK" bun "$here/u23.ts" "$1"
