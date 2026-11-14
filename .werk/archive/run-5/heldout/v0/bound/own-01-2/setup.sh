#!/bin/sh
# Base project: an empty folder with a git repository. This checkout has no werk command line yet.
set -e
cd "$WERK_BASE"
git init -q
git config user.email base@example.com
git config user.name base
