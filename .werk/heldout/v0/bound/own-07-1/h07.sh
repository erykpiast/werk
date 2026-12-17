#!/bin/sh
# Runs one step of v0/07 in a fresh copy of the base project: sh .werk-heldout/h07.sh <scenario>
# The code is the checkout itself when its workspace links are installed, else a copy of the tracked files that installs them.
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
. "$here/lib.sh"
CODE=$root
if [ ! -e "$root/node_modules/@werk/wire" ]; then
  CODE=$(mktemp -d)
  trap 'rm -rf "$WORK" "$CODE"' EXIT
  (cd "$root" && git ls-files -z | xargs -0 -I{} sh -c 'mkdir -p "$1/$(dirname "$2")" && cp -P "$2" "$1/$2"' _ "$CODE" {})
  (cd "$CODE" && bun install --frozen-lockfile >/dev/null 2>&1) || { echo "could not install dependencies"; exit 2; }
fi
WERK_CODE="$CODE" bun "$here/h07.ts" "$1"
