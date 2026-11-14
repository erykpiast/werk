#!/bin/sh
# Builds the base project in $WERK_BASE: a git repository with one commit on main.
set -e
cd "$WERK_BASE"
git init -q -b main
git -c user.name=t -c user.email=t@t commit -q --allow-empty -m base
