#!/bin/sh
. "$(dirname "$0")/chat20_lib.sh"
chat_proj p
mkdir -p core/program/agents
cp "$SHIPPED_TEXT" core/program/agents/instructions.md
cmp -s "$SHIPPED_TEXT" core/program/agents/instructions.md || fail "setup: the copy is not byte-equal"
rule db "Tests run against a real database" how
one_reply_script ""
serve_bg "$SCRATCH/s.log"
send_hello
[ -f "$SCRIPT.launches.jsonl" ] || fail "no launch record"
prompt=$(flag_of --append-system-prompt)
printf '%s' "$prompt" > "$SCRATCH/prompt.txt"
agents=$(flag_of --agents)
bun -e '
const fs=require("fs");
const p=fs.readFileSync(process.argv[1],"utf8");
const inst=fs.readFileSync(process.argv[2],"utf8");
const head="# werk: working with the decision map";
const bad=[];
const inPrompt=p.split(head).length-1;
const inProject=fs.readFileSync(process.argv[3],"utf8").split(head).length-1;
console.log("instruction text in the appended prompt: "+inPrompt+"; in the project copy: "+inProject+"; total "+(inPrompt+inProject));
if(inPrompt+inProject!==1)bad.push("the instruction text shows "+(inPrompt+inProject)+" times, not once");
if(p.includes("Keep the map current, every turn"))bad.push("the appended prompt repeats the instruction body");
if(!p.includes("Tests run against a real database"))bad.push("the title is not listed");
if(bad.length){console.log("FAIL: "+bad.join("; "));process.exit(1)}' "$SCRATCH/prompt.txt" "$SHIPPED_TEXT" core/program/agents/instructions.md 2>/dev/null || fail "prompt checks"
echo "agents flag: [${agents}]"
case $agents in *test-scope*) fail "the launch hands the test-scope subagent";; esac
echo PASS
