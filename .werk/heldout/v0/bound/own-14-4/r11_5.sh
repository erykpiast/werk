#!/bin/sh
. "$(dirname "$0")/r11_lib.sh"
card login what
before=$(nlines)
no remove no-such-card --actor you
has "no node #no-such-card"
no restore login --actor you
has "#login is in the map"; has "only a removed node is restored"
ok show login; has "status: open"
ok removed; has "nothing is removed"
[ "$(nlines)" -eq "$before" ] || fail "the log changed"
