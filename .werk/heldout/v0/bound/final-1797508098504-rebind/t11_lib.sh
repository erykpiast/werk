# Helper for the v0/11 tests, on top of the v0/06 helper.
here=$(cd "$(dirname "$0")" && pwd)
. "$here/t06_lib.sh"
# ghost <id>: the card shows as proposed. real <id>: it shows and is not proposed. gone <id>: no such node.
ghost() { ok show "$1"; has "status: proposed"; }
real() { ok show "$1"; echo "$OUT" | grep -F "status: proposed" >/dev/null && fail "#$1 is still a ghost"; return 0; }
gone() { no show "$1"; }
# lines since <n>: the log lines after line n.
since() { tail -n +"$(($1 + 1))" "$LOG"; }
nlines() { wc -l < "$LOG" | tr -d ' '; }
