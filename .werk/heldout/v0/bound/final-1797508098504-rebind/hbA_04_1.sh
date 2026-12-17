#!/bin/sh
# 04.1: a route edit goes live while the server keeps its process and port. The edit is made in a copy of the checkout's source, never in the checkout.
. "$(dirname "$0")/hbA_lib.sh"
SRC="$SCR/src"
mkdir -p "$SRC/hbcfg"
for d in core ports adapters client headless testing; do
  rsync -a --exclude node_modules --exclude dist "$ROOT/$d" "$SRC/" || fail "copy of $d failed"
done
cp "$ROOT/package.json" "$ROOT/bunfig.toml" "$SRC/" 2>/dev/null
ln -s "$ROOT/node_modules" "$SRC/node_modules"
ln -s "$HERE/deps" "$SRC/hbcfg/deps"
cp "$HERE/hb_tsconfig.json" "$SRC/hbcfg/tsconfig.json"
export BUN_OPTIONS="--tsconfig-override=$SRC/hbcfg/tsconfig.json"
CORE="$SRC/core/program/src/core.ts"
grep -q "if (!image) return new Response('not found', { status: 404 })" "$CORE" || fail "binder: the route line is not in the copy"
start_serve "$WORK" "$SCR/serve.log" "$SRC/core/program/src/cli.ts"
URL="http://127.0.0.1:$PORT/api/attachments/no-such-image.png"
old=$(curl -s -m 3 "$URL")
echo "old answer: $old"
[ "$old" = "not found" ] || fail "binder: the first answer is '$old'"
BEFORE_PID=$CORE_PID; BEFORE_PORT=$PORT
sed -i '' "s/if (!image) return new Response('not found', { status: 404 })/if (!image) return new Response('new', { status: 404 })/" "$CORE"
# The server reloads on its own: the same read request returns the new answer once it has.
n=0; new=""
while [ $n -lt 100 ]; do new=$(curl -s -m 3 "$URL"); [ "$new" = "new" ] && break; n=$((n + 1)); sleep 0.1; done
echo "new answer: $new"
[ "$new" = "new" ] || { cat "$SCR/serve.log"; fail "the route still answers '$new' after the edit"; }
read_lock "$WORK"
[ "$CORE_PID" = "$BEFORE_PID" ] || fail "the process id changed: $BEFORE_PID -> $CORE_PID"
[ "$PORT" = "$BEFORE_PORT" ] || fail "the port changed: $BEFORE_PORT -> $PORT"
alive "$BEFORE_PID" || fail "the server process is gone"
cat "$SCR/serve.log"
grep -q "reusing the live server at http://127.0.0.1:$PORT" "$SCR/serve.log" || fail "the log does not show that the server reuses the live server"
echo PASS
