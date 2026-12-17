#!/bin/sh
# 53.1: Build on a decided card places the tickets and starts the run.
. "$(dirname "$0")/plan_lib.sh"
plan_fixture p hold
plan_serve
plan_drive 53_1
