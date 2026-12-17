#!/bin/sh
. "$(dirname "$0")/t55_lib.sh"
usage=""
for n in x 0 2.5; do
  run events -n $n
  [ "$RC" -eq 2 ] || fail "-n $n exit $RC"
  u=$(printf '%s\n%s\n' "$OUT" "$ERR" | grep -E '^werk .*events' | head -1)
  [ -n "$u" ] || fail "-n $n: no usage line"
  printf '%s\n' "$OUT" | grep -Eq '^[0-9]+[[:space:]]' && fail "-n $n: list printed"
  [ -z "$usage" ] && usage=$u
  [ "$u" = "$usage" ] || fail "usage differs: $u vs $usage"
done
