#!/bin/sh
# usage: t02_unit.sh <test file in .werk-heldout>; sets prefixed settings, runs bun test in a base copy
here=$(cd "$(dirname "$0")" && pwd)
. "$here/lib.sh"
cp "$here/$1" "$WORK/$1"
export WERK_FOO_X=1 AGENT_FOO_X=1 CLAUDE_FOO_X=1 ANTHROPIC_FOO_X=1 GIT_FOO_X=1 KEEP_ME_VISIBLE=visible
export WERK_MADE_UP_QQ=1 GIT_MADE_UP_QQ=1 REAL_HOME_FOR_TEST="$HOME"
CI=true bun test "./$1" -t "$2"
