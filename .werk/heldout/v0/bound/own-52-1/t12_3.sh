#!/bin/sh
. "$(dirname "$0")/t12_lib.sh"
card a "First card"
card b "Open card"
ok who a me
ok kill a --form manual --text "a test"
ok link a b --type depends_on --why "a takes b"
no status a decided
has "#b"
has "open"
ok show a
has "status: open"
ok who b me
ok kill b --form manual --text "a test"
ok status b decided
ok status a decided
ok show a
has "status: decided"
