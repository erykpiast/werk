#!/bin/sh
# 15.5: a decided card refuses a word change and names the proposal.
. "$(dirname "$0")/t12_lib.sh"
card q-decided "We charge per seat"
ok who q-decided you
ok add q-decided:opt0 --kind option --title "Flat fee" --why_not "no"
ok link q-decided:opt0 q-decided --type alternative_to
accept q-decided:opt0
ok kill q-decided --form manual --text "a test"
ok status q-decided decided
no retitle q-decided "We charge per user"
has "propos"
ok show q-decided
has "We charge per seat"
no edit q-decided --why "A new reason"
has "propos"
