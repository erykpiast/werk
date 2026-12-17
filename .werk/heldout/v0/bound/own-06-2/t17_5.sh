#!/bin/sh
# 17.5: search ranks by hits, matches any case, any status, skips ghosts; --under limits to a subtree.
. "$(dirname "$0")/t17_lib.sh"
card b "Branch b"; decide_it b
card other "Other branch"
ok add m1 --title "Seat invoice rule" --why "Seat and invoice go together." --body "Body." --parent b
accept m1
decide_it m1
ok add m2 --title "Open one" --why "w" --body "The seat on the invoice." --parent b
accept m2
ok add m3 --title "Seat count" --why "w" --body "Body." --parent b
accept m3
ok add m3:optx --kind option --title "Other way" --why_not "invoice per month"
ok link m3:optx m3 --type alternative_to
accept m3:optx
ok add x1 --title "Seat invoice outside" --why "seat invoice" --parent other
accept x1
ok add gh --title "Seat invoice ghost" --why "seat invoice" --parent b
ok search SEAT invoice
for id in m1 m2 m3 x1; do echo "$OUT" | grep -E "^#$id " >/dev/null || fail "$id missing"; done
echo "$OUT" | grep -E "^#m1 decided Seat invoice rule" >/dev/null || fail "m1 line shape"
echo "$OUT" | grep -E "^#m2 open Open one" >/dev/null || fail "m2 line shape"
lacks "#gh"
[ "$(echo "$OUT" | grep '^#' | head -1 | cut -d' ' -f1)" = "#m1" ] || [ "$(echo "$OUT" | grep '^#' | head -1 | cut -d' ' -f1)" = "#x1" ] || fail "most hits not first"
ok search seat invoice --under b
for id in m1 m2 m3; do echo "$OUT" | grep -E "^#$id " >/dev/null || fail "$id missing under b"; done
lacks "#x1"
lacks "#gh"
echo ok
