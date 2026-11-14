#!/bin/sh
# Runs one browser test of the v0/21 held-out set from the checkout root, with its output folder outside the checkout.
out=$(mktemp -d)
node_modules/.bin/playwright test --reporter=line --output "$out" "$@"
code=$?
rm -rf "$out"
exit $code
