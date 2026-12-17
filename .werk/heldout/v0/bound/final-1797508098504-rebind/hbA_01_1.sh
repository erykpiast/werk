#!/bin/sh
. "$(dirname "$0")/hbA_lib.sh"
mkdir "$SCR/shop" && git -C "$SCR/shop" init -q
[ -z "$(ls -A "$SCR/shop" | grep -v '^.git$')" ] || fail "shop is not empty"
start_serve "$SCR/shop" "$SCR/serve.log"
grep -q "werk serving shop at http" "$SCR/serve.log" || { cat "$SCR/serve.log"; fail "serve does not report that it serves a map for shop"; }
[ -d "$SCR/shop/.werk" ] || fail "no map folder in shop"
cd "$SCR/shop"
what=$(werk show what 2>&1) || fail "show what failed: $what"
echo "$what"
echo "$what" | grep -q "What shop does" || fail "show what lacks the title 'What shop does'"
echo "$what" | grep -q "status: decided" || fail "what is not decided"
how=$(werk show how 2>&1) || fail "show how failed: $how"
echo "$how" | grep -q "How shop is built" || fail "show how lacks the title 'How shop is built'"
echo "$how" | grep -q "status: decided" || fail "how is not decided"
st=$(git status --porcelain -uall)
echo "$st"
echo "$st" | grep -q "\.werk/log.jsonl" || fail "git status lacks the log"
echo "$st" | grep -q "\.werk/.gitignore" || fail "git status lacks the ignore file"
other=$(echo "$st" | grep "\.werk/" | grep -v "\.werk/log.jsonl" | grep -v "\.werk/.gitignore")
[ -z "$other" ] || fail "git status lists other map files: $other"
echo PASS
