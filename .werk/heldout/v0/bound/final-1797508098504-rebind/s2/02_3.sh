#!/bin/sh
. "$(dirname "$0")/repo_lib.sh"
r=$(bun "$S2/repo_perm.ts" "$ROOT" 2>&1 | grep -v "directory mismatch"); echo "$r"
echo "$r" | grep -q '^PASS' || exit 1
