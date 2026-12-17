#!/bin/sh
# 19.1: a quote of words that occur once writes a proposed excerpt with position and span.
. "$(dirname "$0")/t19_lib.sh"
pad_to 3; say person spoken "We pick a grid."
pad_to 7; say agent spoken "the grid wins, and the grid is faster."
card x "Card x"
ok quote x chat "pick a grid"
has "x:ex1"; has "message 3"; has "span 3 to 14"
ok show x
has "x:ex1"; has "proposed"; has "person"; has "pick a grid"
ok show what
echo ok
