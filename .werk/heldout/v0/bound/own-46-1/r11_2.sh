#!/bin/sh
. "$(dirname "$0")/r11_lib.sh"
card billing what
card seat-count billing
card invoice-pdf billing
ok remove billing --reparent --actor you
no show billing
ok show seat-count; has "parent: #what"
ok show invoice-pdf; has "parent: #what"
ok restore billing --actor you
ok show billing; has "parent: #what"
ok show seat-count; has "parent: #billing"
ok show invoice-pdf; has "parent: #billing"
before=$(nlines)
no remove what --actor you
has "top card"
[ "$(nlines)" -eq "$before" ] || fail "log grew"
ok show what
