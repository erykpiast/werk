#!/bin/sh
. "$(dirname "$0")/w04_lib.sh"
new_project shop
start_serve "$SCRATCH/shop" "$SCRATCH/out"
port=$(lock_field "$SCRATCH/shop" port)
code() { curl -s -o "$SCRATCH/body" -w '%{http_code}' "$@"; }
URL="http://127.0.0.1:$port"
# The operation that starts an agent turn is a changing request; the token check runs before routing, so any such path shows it.
c=$(code -X POST -H 'content-type: application/json' -d '{"text":"hello"}' "$URL/api/chat.send")
[ "$c" = 403 ] || fail "request with no token got $c, want 403"
grep -qi "token" "$SCRATCH/body" || fail "refusal does not name the token"
page=$(curl -s "$URL/")
token=$(echo "$page" | sed -n 's/.*<meta name="werk-token" content="\([A-Za-z0-9]*\)".*/\1/p')
[ -n "$token" ] || fail "no token in the served page"
c=$(code -X POST -H 'content-type: application/json' -H "x-werk-token: $token" -d '{"text":"hello"}' "$URL/api/chat.send")
[ "$c" != 403 ] || fail "request with the token was refused with 403"
echo "with token: $c $(cat "$SCRATCH/body")"
c=$(code -H 'Host: evil.example' "$URL/")
[ "$c" = 403 ] || fail "read with Host evil.example got $c, want 403"
c=$(code -H 'Host: evil.example' "$URL/api/events")
[ "$c" = 403 ] || fail "event stream with Host evil.example got $c, want 403"
c=$(code -H 'Host: localhost' "$URL/")
[ "$c" = 200 ] || fail "read with Host localhost got $c, want 200"
# a wrong token is refused too
c=$(code -X POST -H "x-werk-token: ${token}x" -d '{}' "$URL/api/chat.send")
[ "$c" = 403 ] || fail "wrong token got $c, want 403"
# the token is in no log and no transcript
if grep -rq "$token" "$SCRATCH/out" "$SCRATCH/shop/.werk" --exclude=core.json; then fail "the token appears in a log or map file"; fi
