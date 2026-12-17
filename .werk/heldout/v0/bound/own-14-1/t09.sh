#!/bin/sh
# usage: t09.sh <step id, e.g. 09.1>; runs one v0/09 test in a work copy of the base project.
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
. "$here/lib.sh"
cp "$here/t09.ts" "$WORK/t09.test.ts"
WERK_ROOT="$root" WERK_WORK="$WORK" CI=true bun test "$WORK/t09.test.ts" -t "^$1\$"
