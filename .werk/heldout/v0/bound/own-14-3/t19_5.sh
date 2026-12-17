#!/bin/sh
# 19.5: convos lists the conversation; recall greps spoken messages only.
. "$(dirname "$0")/t19_lib.sh"
say person spoken "how many seats per plan"
say agent spoken "the price is monthly"
say agent "tool call" "seat"
ok convos
has "chat"; has "s1"; has "turns 1"; has "2026-01-01"
ok recall chat --grep seat
has "how many seats per plan"; lacks "the price is monthly"; lacks "tool call"
echo "$OUT" | grep -E '^[0-9]+ [a-z]+: seat$' && fail "tool line printed"
echo ok
