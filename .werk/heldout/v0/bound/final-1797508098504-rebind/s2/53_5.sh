#!/bin/sh
# 53.5: Stop asks for a confirmation and then returns building tickets to ready.
. "$(dirname "$0")/plan_lib.sh"
plan_fixture p hold
plan_serve
plan_drive 53_5
