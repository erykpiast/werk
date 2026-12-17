#!/bin/sh
# 19.5: search with no term lists the decided cards only.
. "$(dirname "$0")/s19_lib.sh"
ok add price --title "We charge per seat" --parent what --actor you
ok accept price --actor you
ok edit price --who you --actor you
ok add price:opt0 --kind option --title "A flat fee" --why_not "The flat fee loses" --actor you
ok link price:opt0 price --type alternative_to --actor you
ok accept price:opt0 --actor you
ok kill price --form manual --text "a test" --actor you
ok status price decided --actor you
ok add login --title "Users sign in with a link" --parent what --actor you
ok accept login --actor you
ok edit login --who you --actor you
ok add login:opt0 --kind option --title "A password" --why_not "Passwords leak" --actor you
ok link login:opt0 login --type alternative_to --actor you
ok accept login:opt0 --actor you
ok kill login --form manual --text "a test" --actor you
ok status login decided --actor you
open_card export "Export reports" "Export words."
ok add draft --title "Draft idea" --parent what --actor you
ok search
printf '%s\n' "$OUT" | grep -F "#price" | grep -F "We charge per seat" >/dev/null || fail "price line missing"
printf '%s\n' "$OUT" | grep -F "#login" | grep -F "Users sign in with a link" >/dev/null || fail "login line missing"
lacks "export"; lacks "draft"
echo ok
