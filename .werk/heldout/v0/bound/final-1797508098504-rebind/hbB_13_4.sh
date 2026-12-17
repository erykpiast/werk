. "$(dirname "$0")/hbB_lib.sh"
q show what >/dev/null
chatline pricing person spoken "hello"
chatline pricing agent spoken "hi"
chatline grid person spoken "pick one"
out=$(werk convos 2>/dev/null) || fail "convos failed"
echo "$out"
[ "$(printf '%s\n' "$out" | grep -c .)" -eq 2 ] || fail "not two lines"
for n in pricing grid; do
  l=$(printf '%s\n' "$out" | grep "^$n ") || fail "no line for $n"
  has "$l" "session sess1234" || fail "$n: no session"
  printf '%s' "$l" | grep -qE '[0-9]+ turns' || fail "$n: no turn count"
  has "$l" "last activity 2026-01-01T00:00:00Z" || fail "$n: no last activity"
done
echo PASS
