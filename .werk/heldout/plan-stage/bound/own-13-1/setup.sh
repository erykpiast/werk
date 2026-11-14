#!/bin/sh
# Builds the base project in $WERK_BASE with this checkout's own command line.
# Subtree "plan" (decided) holds the decided cards alpha, beta and gamma, and a proposed card
# "maybe" that carries the status decided. A spec file with a user stories heading sits in the project.
set -e
ROOT=$(pwd)
cd "$WERK_BASE"
git init --quiet
bun "$ROOT/.werk-heldout/mkmap.ts"
w() { bun "$ROOT/server/cli/main.ts" "$@"; }
w add plan --title "Plan subtree" --why "w" --parent what --who me
w accept plan --actor you
w kill plan --form revisit
w status plan decided
for c in alpha beta gamma; do
  w add $c --title "Card $c" --why "w" --parent plan --who me
  w accept $c --actor you
  w kill $c --form revisit
  w status $c decided
done
w add maybe --title "Card maybe" --why "w" --parent plan --who me
w kill maybe --form revisit
w status maybe decided
printf '# Spec\n\n## User stories\n\n5. As an agent\n' > spec.md
