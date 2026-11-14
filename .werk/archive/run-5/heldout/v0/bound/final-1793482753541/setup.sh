#!/bin/sh
# Base project: a folder with a git repository and a map made by this checkout's own map creation.
# The command line has no verb that creates a map yet, so the setup calls createMap.
set -e
ROOT=$(pwd)
cd "$WERK_BASE"
git init -q
git config user.email base@example.com
git config user.name base
bun -e "import { createMap } from '$ROOT/server/map/project.ts'; createMap(process.cwd());"
