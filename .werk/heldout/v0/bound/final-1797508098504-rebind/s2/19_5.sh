#!/bin/sh
. "$(dirname "$0")/mapcli_lib.sh"
newproj p; cd "$SCRATCH/p"
for spec in "price|We charge per seat" "login|Users sign in with a link"; do
  id=${spec%%|*}; title=${spec#*|}
  ok add "$id" --title "$title" --why "Why." --parent what --status open --who you --actor you
  ok add "$id-opt" --kind option --title "Alternative" --why_not "No." --actor you
  ok link "$id-opt" "$id" --type alternative_to --actor you
  ok kill "$id" --form revisit --text "revisit at any time" --actor you
  ok status "$id" decided --actor you
  ok accept "$id" --actor you
done
ok add export --title "Export reports" --why "Why." --parent what --status open --who you --actor you
ok accept export --actor you
ok add draft --title "Draft idea" --why "Why." --parent what --status open --who you
ok search
has "#price"; has "We charge per seat"; has "#login"; has "Users sign in with a link"
hasnt "export"; hasnt "draft"
echo PASS
