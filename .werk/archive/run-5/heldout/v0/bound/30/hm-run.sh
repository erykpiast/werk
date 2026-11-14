#!/bin/sh
# Runs one browser test of the hm set from the checkout root. Needs WERK_BASE (the base project) in the environment.
set -e
bun scripts/build-client.ts >/dev/null
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
bunx playwright test --reporter=line --output "$out" "$@"
