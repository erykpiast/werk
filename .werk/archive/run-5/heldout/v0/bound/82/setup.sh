#!/bin/sh
# Builds the base project in $WERK_BASE: a git repository where `werk init` has run.
set -e
root=$(pwd)
git init -q "$WERK_BASE"
cd "$WERK_BASE"
bun --preload "$root/scripts/verbs-plugin.ts" "$root/src/cli/werk.ts" init
