#!/bin/sh
# 51.5: a client file with the class text-red-500 fails make lint, and passes again once the class is gone.
here=$(cd "$(dirname "$0")" && pwd)
. "$here/lib.sh"
fail() { echo "FAIL: $1"; exit 1; }
# Keep the install stamp of the shared node_modules newer than the manifests, so make does not install again.
touch -t 200001010000 package.json bun.lock
FILE=client/heldout-colour.tsx
printf 'export const Warn = () => <p className="text-red-500">warn</p>;\n' > "$FILE"
git add -A >/dev/null 2>&1
make lint > lint1.out 2>&1 && { cat lint1.out; fail "make lint passed with text-red-500"; }
grep -q "$FILE" lint1.out || { cat lint1.out; fail "the output does not name $FILE"; }
LINE=$(grep -n "text-red-500" "$FILE" | head -1 | cut -d: -f1)
grep -qF "$FILE:$LINE" lint1.out || { cat lint1.out; fail "the output does not name line $LINE of $FILE"; }
grep -q "text-red-500" lint1.out || { cat lint1.out; fail "the output does not name the class"; }
printf 'export const Warn = () => <p className="text-fg">warn</p>;\n' > "$FILE"
make lint > lint2.out 2>&1 || { cat lint2.out; fail "make lint failed after the class was removed"; }
echo ok
