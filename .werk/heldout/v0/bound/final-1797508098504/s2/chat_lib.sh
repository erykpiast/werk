# Shared by the chat steps: this checkout's fake agent on the search list, a script, and helpers to drive serve over HTTP.
. "$(dirname "$0")/lib.sh"
CTL="$S2/chat_ctl.ts"
ctl() { bun "$CTL" "$@" 2>/dev/null; }
# The fake agent first on the search list, for every server this test starts.
export PATH="$FAKE_BIN:$PATH"
# chat_proj <name>: copies the base into $SCRATCH/<name> and goes there.
chat_proj() { newproj "$1"; cd "$SCRATCH/$1" || fail "no project"; PROJ=$(pwd -P); }
# chat_script <file>: the script (JSON on stdin) is written to <file> and used by the next servers.
chat_script() { cat >"$1"; export WERK_FAKE_SCRIPT="$1"; SCRIPT=$1; }
# stop_serve: stops the server started by serve_bg and its core.
stop_serve() {
  pid=""; [ -f .werk/core.json ] && pid=$(sed -n 's/.*"pid" *: *\([0-9][0-9]*\).*/\1/p' .werk/core.json)
  [ -n "$SPID" ] && kill "$SPID" 2>/dev/null
  [ -z "$pid" ] || kill "$pid" 2>/dev/null
  j=0; while [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null && [ $j -lt 100 ]; do j=$((j+1)); sleep 0.1; done
  rm -f .werk/core.json
}
# resume_of <records json> <n>: the value after --resume in the n-th launch (0-based), or "none".
resume_of() { jsq "$1" '(()=>{const a=x.filter(r=>r.kind==="launch")['"$2"']?.args;if(!a)return "nolaunch";const i=a.indexOf("--resume");return i<0?"none":a[i+1]})()'; }
# records: the launch records of the fake agent as one JSON array on stdout.
records() { bun -e 'const l=require("fs").readFileSync(process.argv[1],"utf8").split("\n").filter(Boolean).map(x=>JSON.parse(x));console.log(JSON.stringify(l))' "$SCRIPT.launches.jsonl" 2>/dev/null; }
# jsq <json> <js expr on x>: prints the value of the expression.
jsq() { printf '%s' "$1" | bun -e 'const x=JSON.parse(require("fs").readFileSync(0,"utf8"));const v=eval(process.argv[1]);console.log(typeof v==="string"?v:JSON.stringify(v))' "$2" 2>/dev/null; }
# use_script <file>: uses a script file that already exists (no subshell, so the export holds).
use_script() { export WERK_FAKE_SCRIPT="$1"; SCRIPT=$1; }
