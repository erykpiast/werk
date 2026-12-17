#!/bin/sh
# 19.3: accept carries the excerpt; discard removes it.
. "$(dirname "$0")/t19_lib.sh"
say person spoken "seats are the unit we bill"
ok add a --title "A" --body "Body a." --parent what
ok add b --title "B" --body "Body b." --parent what
ok quote a chat "seats are the unit"
ok quote b chat "unit we bill"
ok accept a --actor you
ok show a
has "a:ex0"; lacks "proposed"
ok discard b
no show b
no show b:ex0
grep -F '"b:ex0"' "$WORK/.werk/log.jsonl" >/dev/null && echo "(log still holds the event, as an append-only log)"
echo ok
