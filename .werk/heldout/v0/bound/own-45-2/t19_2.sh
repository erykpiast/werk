#!/bin/sh
# 19.2: quotes that are not unique or not spoken write nothing.
. "$(dirname "$0")/t19_lib.sh"
pad_to 3; say person spoken "We pick a grid."
pad_to 7; say agent spoken "the grid wins, and the grid is faster."
say person spoken "aaa"
say agent "tool result" "seat count: 4"
card x "Card x"
no quote x chat "grid"; has "2 messages"
no quote x chat "the grid"; has "2 matches in message 7"
no quote x chat "aa"; has "2 matches"
no quote x chat "seat count"; has "no"; has "match"
ok show x
lacks "ex"
echo ok
