#!/bin/sh
# 53.6: a plan process killed with no end shows as stopped after a reload.
# The check of the ticket (make test) is slow, so that the plan is building with no build session in flight when the process is killed.
. "$(dirname "$0")/plan_lib.sh"
PLAN_MAKE_TEST="sleep 120"
plan_fixture p edit:one.txt
plan_serve
plan_drive 53_6
