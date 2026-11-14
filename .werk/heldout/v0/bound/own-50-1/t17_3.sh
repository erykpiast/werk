#!/bin/sh
# 17.3: show prints Options with why not, Say with speaker and words, Ev with source finding; no Say without excerpts.
. "$(dirname "$0")/t17_lib.sh"
card plain "Plain card"
ok show plain
lacks "Say"
card price "We charge per seat"
ok add price:opt0 --kind option --title "We charge per project" --why_not "Projects vary in size too much"
ok link price:opt0 price --type alternative_to
accept price:opt0
ok add price:src0 --kind source --title "Pricing study" --finding "Buyers count seats."
ok link price price:src0 --type supported_by
accept price:src0
# The excerpt: the only way to record one is the quote operation of the command line.
ok quote price "Seats are what the buyer counts" --conversation c1 || true
ok show price
echo "$OUT" | grep -E '^Options' >/dev/null || fail "no Options section"
has "We charge per project"
has "why not: Projects vary in size too much"
echo "$OUT" | grep -E '^Say' >/dev/null || fail "no Say section"
has "you"
has "Seats are what the buyer counts"
echo "$OUT" | grep -E '^Ev' >/dev/null || fail "no Ev section"
has "Pricing study"
has "finding: Buyers count seats."
echo ok
