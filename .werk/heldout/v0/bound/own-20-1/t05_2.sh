#!/bin/sh
. "$(dirname "$0")/t05_lib.sh"
new_project p; serve_in "$SCRATCH/p"; cd "$SCRATCH/p"
before=$(cksum < .werk/log.jsonl)
expect 2 "usage: werk add " add
expect 2 "accept <id>" batch-accept
expect 2 "usage: werk accept " accept
after=$(cksum < .werk/log.jsonl)
[ "$before" = "$after" ] || fail "the log changed"
