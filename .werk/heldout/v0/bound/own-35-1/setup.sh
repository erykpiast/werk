#!/bin/sh
# Builds the base project in $WERK_BASE: an empty folder that is a git repository, with the map in it.
set -e
root=$(pwd)
: "${WERK_BASE:?WERK_BASE is not set}"
# The checkout's node_modules can lack the workspace links, so the @werk/* imports resolve through a tsconfig override.
export BUN_OPTIONS="--tsconfig-override=$root/.werk-heldout/m25_tsconfig.json"
cd "$WERK_BASE"
git init -q
# `werk serve` creates the map in the project folder. Start it, wait until it listens, then stop it.
bun "$root/core/program/src/cli.ts" serve --quiet >/dev/null 2>&1 &
pid=$!
i=0
until [ -f .werk/core.json ] && grep -q '"port":[0-9]' .werk/core.json 2>/dev/null; do
  i=$((i + 1))
  if [ $i -gt 600 ]; then kill $pid 2>/dev/null; echo "serve did not start" >&2; exit 1; fi
  sleep 0.1
done
cpid=$(sed -E 's/.*"pid":([0-9]+).*/\1/' .werk/core.json)
kill -TERM "$cpid" 2>/dev/null || true
kill -TERM $pid 2>/dev/null || true
wait $pid 2>/dev/null || true
j=0
while kill -0 "$cpid" 2>/dev/null && [ $j -lt 100 ]; do j=$((j + 1)); sleep 0.1; done
exit 0
