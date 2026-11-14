#!/bin/sh
# Builds the base project: an empty git repository with the map that `werk init` creates.
set -e
ROOT=$(pwd)
: "${WERK_BASE:?WERK_BASE is not set}"
git init -q -b main "$WERK_BASE"
cd "$WERK_BASE"
git config user.email "t@example.com"
git config user.name "t"
HOME_DIR=$(mktemp -d)
env -u BUN_OPTIONS WERK_USER_DIR="$HOME_DIR" bun --preload "$ROOT/scripts/verbs-plugin.ts" "$ROOT/src/cli/werk.ts" init
