#!/bin/sh
# Runs one browser test with its output folder outside the checkout.
out=$(mktemp -d)
bunx playwright test --reporter=line --output "$out" "$@"
code=$?
rm -rf "$out"
exit $code
