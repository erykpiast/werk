#!/bin/sh
. "$(dirname "$0")/hbF_lib.sh"
. "$HERE/hbF_map.sh"
cd "$WORK"
mk i "The invoice shows the seat count" what
werk add i:opt0 --kind option --title "Show a total only" --why_not "Hides the seats" --actor agent >/dev/null || fail "add option"
werk link i:opt0 i --type alternative_to --actor agent >/dev/null || fail "link option"
werk accept i:opt0 --actor you >/dev/null || fail "accept option"
werk kill i --form manual --text "Review the invoice layout" --review-date 2027-01-31 --actor agent >/dev/null || fail "kill 1"
werk kill i --form metric --source "billing db" --metric "disputes per month" --threshold "above 5" --window "30 days" --min-sample 20 --fallback i:opt0 --actor agent >/dev/null || fail "kill 2"
werk status i decided --actor agent || fail "decide"
werk show i
cd "$ROOT"
runF hbF_28.ts 28.1
