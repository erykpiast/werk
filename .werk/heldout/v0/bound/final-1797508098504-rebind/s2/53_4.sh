#!/bin/sh
# 53.4: Resume continues the unfinished tickets after the run has stopped.
. "$(dirname "$0")/plan_lib.sh"
plan_fixture p edit:one.txt hold
plan_serve
plan_drive 53_4
