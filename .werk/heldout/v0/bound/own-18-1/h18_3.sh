#!/bin/sh
# 18.3: a confirm that leaves out an older link is refused; a full list clears the mark.
. "$(dirname "$0")/h18_lib.sh"
decided A "Card A"
decided D "Card D"
decided B "Card B"
decided C "Card C"
ok link B A --type depends_on --why "B reads A"
ok link C B --type depends_on --why "C reads the seat count of B"
ok link C D --type depends_on --why "C reads the tax rule of D"
ok reopen B --why "Seat count is dropped."
ok stale C
has "stale #C"
no rederive C --confirm B
has "#D"
has "C reads the tax rule of D"
has "werk rederive C --confirm B,D"
ok stale C
has "stale #C"
run rederive C --confirm B,D
[ "$RC" -eq 0 ] || soft "rederive C --confirm B,D exit $RC: $ERR"
ok stale C
printf '%s' "$ALL" | grep -Fqi "stale #C" && soft "C is still listed as stale after the full confirm"
lines_before=$(wc -l < "$WORK/.werk/log.jsonl")
run rederive C
[ "$RC" -eq 0 ] || soft "rederive C exit $RC, not 0: $ERR"
lines_after=$(wc -l < "$WORK/.werk/log.jsonl")
[ "$lines_before" = "$lines_after" ] || soft "rederive C wrote to the log"
finish
