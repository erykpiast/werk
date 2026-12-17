#!/bin/sh
# 50.4 has two parts: a step that needs an unmerged ticket's operation is not run, and a step that needs its own ticket's missing operation is red.
here=$(cd "$(dirname "$0")" && pwd)
sh "$here/ho50_run.sh" 50.4 || exit 1
sh "$here/ho50_run.sh" 50.4b
