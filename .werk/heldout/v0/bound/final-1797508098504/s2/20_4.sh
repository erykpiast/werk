#!/bin/sh
. "$(dirname "$0")/chat20_lib.sh"
# A scratch copy of the tracked files: the server runs from it, and the edit goes to it.
COPY="$SCRATCH/code"
mkdir -p "$COPY"
(cd "$ROOT" && git ls-files -z | xargs -0 -I{} sh -c 'mkdir -p "$1/$(dirname "$2")" && cp -P "$2" "$1/$2"' _ "$COPY" {})
ln -s "$(cd "$ROOT/node_modules" && pwd -P)" "$COPY/node_modules"
mkdir -p "$COPY/.werk-heldout"
cp "$ROOT/.werk-heldout/m25_tsconfig.json" "$COPY/.werk-heldout/m25_tsconfig.json"
ln -s "$ROOT/.werk-heldout/deps" "$COPY/.werk-heldout/deps"
export BUN_OPTIONS="--tsconfig-override=$COPY/.werk-heldout/m25_tsconfig.json"
CLI="$COPY/core/program/src/cli.ts"
# An older global install of werk on the person's PATH.
OLDBIN="$SCRATCH/oldbin"; mkdir -p "$OLDBIN"
printf '#!/bin/sh\necho "OLD-GLOBAL-WERK 0.0.1"\n' >"$OLDBIN/werk"; chmod +x "$OLDBIN/werk"
export PATH="$FAKE_BIN:$OLDBIN:$PATH"
chat_proj p
cat >"$SCRATCH/script.json" <<'JSON'
{"roles":{"chat":{"replies":[
 [{"run":"command -v werk"},{"run":"echo \"PATH=$PATH\""},{"run":"werk show how"},
  {"event":{"type":"system","subtype":"init","session_id":"s20"}},{"event":{"type":"assistant","message":{"id":"a","content":[{"type":"text","text":"one"}]}}},{"event":{"type":"result","subtype":"success","is_error":false,"duration_ms":10,"total_cost_usd":0.01}}],
 [{"run":"werk show how"},
  {"event":{"type":"assistant","message":{"id":"b","content":[{"type":"text","text":"two"}]}}},{"event":{"type":"result","subtype":"success","is_error":false,"duration_ms":10,"total_cost_usd":0.01}}]
]}}}
JSON
use_script "$SCRATCH/script.json"
# The person's own terminal: the global install, before and after the server runs.
[ "$(command -v werk)" = "$OLDBIN/werk" ] || fail "setup: the person's werk is not the old install: $(command -v werk)"
WERK_DEV=1 serve_bg "$SCRATCH/s.log"
echo "server log: $(cat "$SCRATCH/s.log")"
r=$(ctl send "$PORT" "hello" what); case $r in 200*) ;; *) fail "send: $r";; esac
ctl wait "$PORT" 1 || fail "turn 1 did not end"
recs=$(records)
jsq "$recs" 'x.filter(r=>r.kind==="run").map(r=>"RUN code="+r.code+" "+String(r.text).trim().slice(0,200))' 
which1=$(jsq "$recs" 'String(x.filter(r=>r.kind==="run")[0].text).trim()')
path1=$(jsq "$recs" 'String(x.filter(r=>r.kind==="run")[1].text).trim()')
show1=$(jsq "$recs" 'x.filter(r=>r.kind==="run")[2].text')
code1=$(jsq "$recs" 'x.filter(r=>r.kind==="run")[2].code')
LAUNCHER=$(cd "$PROJ/.werk/launcher" 2>/dev/null && pwd -P)
[ -n "$LAUNCHER" ] || fail "no launcher folder in .werk"
echo "launcher dir: $LAUNCHER"
[ "$(cd "$(dirname "$which1")" && pwd -P)/werk" = "$LAUNCHER/werk" ] || fail "the agent's werk is not the launcher: $which1"
case $path1 in "PATH=$PROJ/.werk/launcher:"*|"PATH=$LAUNCHER:"*) ;; *) fail "the launcher is not first on the agent's PATH: $(printf %s "$path1" | cut -c1-200)";; esac
case $show1 in *OLD-GLOBAL*) fail "the agent's werk ran the old global install";; esac
[ "$code1" = "0" ] || fail "werk in the agent exited $code1: $show1"
case $show1 in *"#how"*) ;; *) fail "the agent's werk did not show the card how: $show1";; esac
grep -qF "$COPY/core/program/src/cli.ts" "$LAUNCHER/werk" || fail "the launcher does not name this checkout's entry file: $(cat "$LAUNCHER/werk")"
case $show1 in *EDITED-MARKER*) fail "marker before the edit";; esac
# The person edits the checkout (the scratch copy); the next werk call of the agent runs the edited code.
{ head -n 1 "$COPY/core/program/src/cli.ts"; echo 'console.log("EDITED-MARKER")'; tail -n +2 "$COPY/core/program/src/cli.ts"; } >"$SCRATCH/cli.new" && cp "$SCRATCH/cli.new" "$COPY/core/program/src/cli.ts"
head -3 "$COPY/core/program/src/cli.ts"
r=$(ctl send "$PORT" "again" what); case $r in 200*) ;; *) fail "send 2: $r";; esac
ctl wait "$PORT" 2 || fail "turn 2 did not end"
recs=$(records)
show2=$(jsq "$recs" 'x.filter(r=>r.kind==="run")[3].text')
echo "second call output: $(printf %s "$show2" | head -3)"
case $show2 in *EDITED-MARKER*) ;; *) fail "the agent's next werk call did not run the edited code";; esac
case $show2 in *OLD-GLOBAL*) fail "the second call ran the old global install";; esac
# The person's terminal still finds the global install, not the launcher.
[ "$(command -v werk)" = "$OLDBIN/werk" ] || fail "the person's terminal finds $(command -v werk)"
case ":$PATH:" in *":$LAUNCHER:"*) fail "the launcher folder is on the person's PATH";; esac
echo PASS
