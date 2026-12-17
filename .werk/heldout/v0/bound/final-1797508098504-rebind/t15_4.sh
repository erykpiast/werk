#!/bin/sh
# 15.4: a waiver needs a reason; the reason prints on the card.
. "$(dirname "$0")/t12_lib.sh"
card q-seats "We charge per seat"
no edit q-seats --no-basis
has '--no-basis "<why>"'
ok edit q-seats --no-basis "The root decides this by itself"
ok show q-seats
has "The root decides this by itself"
