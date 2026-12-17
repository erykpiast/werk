#!/bin/sh
. "$(dirname "$0")/t11_lib.sh"
ok add C --title "Card C" --parent what
ok add D --title "Card D" --parent what
ok add C:ex0 --kind excerpt --title "A quote for C"
ok add T --kind source --title "Source T" --url "http://example.com/t" --finding "T says"
ok add S --kind source --title "Source S" --url "http://example.com/s" --finding "S says"
ok link C C:ex0 --type supported_by
ok link C T --type supported_by
ok link C S --type supported_by
ok link D S --type supported_by
ok discard C
gone C
gone C:ex0
gone T
ghost S
ok show D; has "S"
before=$(nlines)
accept D
real D
real S
ok show D
has "proof"
has "S"
since "$before" | grep -c accepted | grep -qx 2 || fail "want two accepted events"
