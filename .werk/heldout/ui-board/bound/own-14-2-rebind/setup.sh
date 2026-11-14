#!/bin/sh
# Builds the base project in $WERK_BASE: a git repository, a map, and the decided cards "werk", "app", "ui-board" and "ui-map".
set -e
git init --quiet "$WERK_BASE"
bun .werk-heldout/mkbase.ts "$WERK_BASE"
cd "$WERK_BASE"
W="bun $OLDPWD/server/cli/main.ts"
for c in werk app ui-board ui-map; do
  $W add $c --title "Subtree $c" --why "w" --parent what --who me
  $W accept $c --actor you
  $W kill $c --form revisit
  $W status $c decided
done
