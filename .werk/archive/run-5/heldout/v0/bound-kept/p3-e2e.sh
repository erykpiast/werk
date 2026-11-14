#!/bin/sh
# Runs one browser test of the p3 set from the checkout root, with its output folder outside the checkout.
set -e
bun scripts/build-client.ts
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
bunx playwright test --reporter=line --output "$out" "$@"
