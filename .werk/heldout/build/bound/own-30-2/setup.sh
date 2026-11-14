#!/bin/sh
# Builds the base project in $WERK_BASE: a git repository with one commit on main and a map.
set -e
ROOT=$(pwd)
cd "$WERK_BASE"
git init -q -b main
git -c user.name=t -c user.email=t@t commit -q --allow-empty -m base
# Serve is the only verb that creates a map, so call its function from this checkout.
(cd "$ROOT" && bun -e 'import { createMap } from "./server/map/create"; await createMap(process.env.WERK_BASE as string);')
