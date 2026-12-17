#!/bin/sh
# 50.1 has two parts: the author rewrites a stale step, and the author drops one.
here=$(cd "$(dirname "$0")" && pwd)
sh "$here/ho50_run.sh" 50.1 || exit 1
sh "$here/ho50_run.sh" 50.1b
