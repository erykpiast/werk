#!/bin/sh
# 53.3: a subtree with unfinished tickets offers a disabled Resume while its run is alive.
. "$(dirname "$0")/plan_lib.sh"
plan_fixture p hold
plan_serve
plan_drive 53_3
