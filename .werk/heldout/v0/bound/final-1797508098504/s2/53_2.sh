#!/bin/sh
# 53.2: Build is grey on a decided card whose subtree holds an open child card.
. "$(dirname "$0")/plan_lib.sh"
plan_fixture p hold
ok add shop-open --title "A retry limit is chosen" --why "The number of retries is not settled." --parent shop --status open --who you
ok accept shop-open --actor you
plan_serve
plan_drive 53_2
