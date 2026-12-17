#!/bin/sh
# Runs one held-out scenario of a b*.ts file in a fresh copy of the base project.
# Usage: sh .werk-heldout/b_run.sh <file.ts> <scenario>
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
. "$here/lib.sh"
export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/Library/Caches/ms-playwright}"
WERK_ROOT="$root" bun "$here/$1" "$2"
