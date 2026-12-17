#!/bin/sh
# Builds the base project in $WERK_BASE: an empty folder that is a git repository.
# The map is not part of the base: `werk serve` creates it inside the test's own copy.
set -e
: "${WERK_BASE:?WERK_BASE is not set}"
cd "$WERK_BASE"
git init -q
