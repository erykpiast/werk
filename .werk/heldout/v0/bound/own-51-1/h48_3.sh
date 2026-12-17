#!/bin/sh
here=$(cd "$(dirname "$0")" && pwd)
sh "$here/h48_run.sh" 48.3x && sh "$here/h48_run.sh" 48.3y
