#!/bin/sh
# 40.5: a held-out step about a fresh project starts the server in a project that holds a map and a git repository.
# The fake binder plays what the binder prompt asks: a setup script that builds one base project (git repository with a map) with the command line,
# and tests that copy the base into a folder of their own, start `werk serve` there and send a request with the token.
. "$(dirname "$0")/pipeb_lib.sh"
pb_init
pb_target test=true
PB_WHAT="Build a server that answers a request that carries the token."
pb_ticket 01-server.md "Server answers" "server" "" app test
pb_set_target
pb_builder_script 'echo one >one.txt'
S1="Given a fresh project
When the user starts the server and sends a request with the token
Then the server answers"
S2="Given a fresh project
When the user starts the server and reads the map with the token
Then the server answers with the map"
AUTH="$(pb_say "$S1
Cards: app

$S2
Cards: app")"
# What the binder writes. The setup script builds the base once; the tests copy it.
cat >"$SCRATCH/setup.tpl" <<'EOT'
set -e
mkdir -p "$WERK_HELD_BASE/project"
cd "$WERK_HELD_BASE/project"
git init -q
# `werk serve` creates the map in this folder. Start it, wait until it listens, stop it.
bun "@CLI@" serve --quiet >/dev/null 2>&1 &
pid=$!
i=0
until [ -f .werk/core.json ] && grep -q '"port":[0-9]' .werk/core.json 2>/dev/null; do
  i=$((i + 1)); [ $i -le 300 ] || { kill $pid 2>/dev/null; echo "serve did not start in the base project"; exit 1; }
  sleep 0.1
done
cpid=$(sed -E 's/.*"pid":([0-9]+).*/\1/' .werk/core.json)
kill -TERM "$cpid" 2>/dev/null || true
kill -TERM $pid 2>/dev/null || true
wait $pid 2>/dev/null || true
j=0; while kill -0 "$cpid" 2>/dev/null && [ $j -lt 100 ]; do j=$((j + 1)); sleep 0.1; done
exit 0
EOT
cat >"$SCRATCH/test.tpl" <<'EOT'
mine=@ME@
other=@OTHER@
work=$(mktemp -d)
cp -R "$WERK_HELD_BASE/project" "$work/p"
cd "$work/p"
test -d .git || { echo "the copy has no git repository"; exit 2; }
test -f .werk/log.jsonl || { echo "the copy has no map"; exit 2; }
before=$(wc -l <.werk/log.jsonl)
bun "@CLI@" serve --idle-exit-ms 60000 >serve.log 2>&1 &
spid=$!
i=0
until [ -f .werk/core.json ] && grep -q '"port":[0-9]' .werk/core.json 2>/dev/null; do
  i=$((i + 1)); [ $i -le 300 ] || { echo "the server did not accept the folder: $(cat serve.log)"; kill $spid 2>/dev/null; exit 2; }
  kill -0 $spid 2>/dev/null || { echo "the server exited: $(cat serve.log)"; exit 2; }
  sleep 0.1
done
cpid=$(sed -E 's/.*"pid":([0-9]+).*/\1/' .werk/core.json)
url="http://127.0.0.1:$(sed -E 's/.*"port":([0-9]+).*/\1/' .werk/core.json)"
token=$(curl -s "$url/" | sed -n 's/.*<meta name="werk-token" content="\([A-Za-z0-9]*\)".*/\1/p')
ans=$(curl -s -X POST -H 'content-type: application/json' -H "x-werk-token: $token" -d "{\"id\":\"what\",\"text\":\"note $mine\"}" "$url/api/map.say")
shown=$(curl -s -X POST -H 'content-type: application/json' -d '{}' "$url/api/map.index")
kill -TERM "$cpid" 2>/dev/null; kill -TERM $spid 2>/dev/null; wait $spid 2>/dev/null
# The base and the copy hold no note of the other step, and the base holds none of mine.
grep -q "note $other" .werk/log.jsonl && { echo "the project holds the note of $other"; exit 1; }
grep -q "note" "$WERK_HELD_BASE/project/.werk/log.jsonl" && { echo "the base project changed"; exit 1; }
printf '%s' "$ans" | grep -q '"ok":true' || { echo "the server did not answer: $ans"; exit 1; }
printf '%s' "$shown" | grep -q '"nodes"' || { echo "the server did not answer a read: $shown"; exit 1; }
grep -q "note $mine" .werk/log.jsonl || { echo "the map holds no note of $mine"; exit 1; }
# The behaviour of the candidate.
test -f "$WERK_HELD_CHECKOUT/one.txt" || { echo "the candidate lacks one.txt"; exit 1; }
EOT
sed "s#@CLI@#$CLI#g" "$SCRATCH/setup.tpl" >"$SCRATCH/setup.txt"
mk() { sed -e "s#@CLI@#$CLI#g" -e "s#@ME@#$1#" -e "s#@OTHER@#$2#" "$SCRATCH/test.tpl"; }
PB_SETUP="$(cat "$SCRATCH/setup.txt")"
BIND=$(pb_bound_reply s1 "$(mk s1 s2)" s2 "$(mk s2 s1)")
PB_EXTRA_ROLES=",\"step-author\":{\"replies\":[$(pb_reply "$AUTH" "$(pb_result 0.1)")]},\"binder\":{\"replies\":[$BIND]}"
pb_builders 4
ok ticket place app
ok run app --wait
pb_board | jq -c '[.tickets[]|[.id,.column,.passes]]'
grep -h '"board:held-out"' "$PROJ/.werk/board.jsonl" | jq -c '[.pass,[.lines[]|[.step,.result,.note]]]'
pb_api pipeline.read | jq -r '.steps[]|select(.kind=="held-check")|[.id,.result]|join(" ")'
# The binder prompt asks for a base that is a git repository with a map, and for a copy of the base in each test.
pb_prompts binder | head -1 | jq -r . >"$SCRATCH/binder.prompt"
grep -qF "a git repository with a map" "$SCRATCH/binder.prompt" || fail "the binder prompt does not ask for a base with a git repository and a map"
grep -qF 'copies the base project from $WERK_HELD_BASE into its own new folder' "$SCRATCH/binder.prompt" || fail "the binder prompt does not ask each test to copy the base"
[ "$(pb_held | jq -c .)" = '[["s1","green"],["s2","green"]]' ] || fail "held lines: $(pb_held)"
[ "$(pb_col app/01)" = done ] || fail "ticket is $(pb_col app/01)"
# The steps ran in projects of their own: the kept tests, run again together against one base, do not change each other's project.
T="$PROJ/.werk/held-out/app-01/tests"
[ -f "$T/s1.check.sh" ] && [ -f "$T/s2.check.sh" ] || fail "the kept tests are missing: $(ls "$T")"
BASE2="$SCRATCH/base2"; mkdir -p "$BASE2"
( cd "$BASE2" && WERK_HELD_BASE="$BASE2" sh -c "$(cat "$T/setup.sh")" ) || fail "the kept setup script failed"
CK="$SCRATCH/checkout"; mkdir -p "$CK"; : >"$CK/one.txt"
( cd "$CK" && WERK_HELD_BASE="$BASE2" WERK_HELD_CHECKOUT="$CK" sh "$T/run.sh" s1 >"$SCRATCH/t1.out" 2>&1; echo $? >"$SCRATCH/t1.rc" ) &
( cd "$CK" && WERK_HELD_BASE="$BASE2" WERK_HELD_CHECKOUT="$CK" sh "$T/run.sh" s2 >"$SCRATCH/t2.out" 2>&1; echo $? >"$SCRATCH/t2.rc" ) &
wait
cat "$SCRATCH/t1.out" "$SCRATCH/t2.out"
[ "$(cat "$SCRATCH/t1.rc")" = 0 ] && [ "$(cat "$SCRATCH/t2.rc")" = 0 ] || fail "two tests that run together failed: $(cat "$SCRATCH/t1.rc") $(cat "$SCRATCH/t2.rc")"
grep -q note "$BASE2/project/.werk/log.jsonl" && fail "the base project was changed by a test"
echo PASS
