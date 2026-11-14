#!/bin/sh
# Builds the base project in $WERK_BASE: a git repository with this checkout's tracked files.
set -e
root=$(cd "$(dirname "$0")/.." && pwd)
cd "$WERK_BASE"
git init -q
(cd "$root" && git ls-files -z | xargs -0 -I{} sh -c 'mkdir -p "$1/$(dirname "$2")" && cp -P "$2" "$1/$2"' _ "$WERK_BASE" {})
rm -rf .werk-heldout
ln -s "$root/node_modules" node_modules
git add -A >/dev/null
git -c user.email=a@b -c user.name=base commit -q -m base
# A new map in the base project: the product's own createMap (no command line verb creates a map yet).
(cd "$root" && bun -e 'import { createMap } from "./server/map/create"; await createMap(process.env.WERK_BASE as string);')
