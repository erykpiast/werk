#!/bin/sh
. "$(dirname "$0")/chat20_lib.sh"
chat_proj p
[ ! -e core/program/agents/instructions.md ] || fail "setup: the project holds the instruction file"
rule db "Tests run against a real database" how
rule logs "Use one log per service" how
rule json "Each log line is JSON" logs
ok reopen logs --reason postponed --why "not now"
ok show logs; has "status: open"
one_reply_script ""
serve_bg "$SCRATCH/s.log"
send_hello
[ -f "$SCRIPT.launches.jsonl" ] || fail "no launch record"
prompt=$(flag_of --append-system-prompt)
[ -n "$prompt" ] || fail "no appended system prompt in the launch"
# the agent's own system prompt is kept: the instructions are appended, not a replacement
has_flag --system-prompt && fail "the launch replaces the agent's system prompt (--system-prompt)"
has_flag --system-prompt-file && fail "the launch replaces the agent's system prompt (--system-prompt-file)"
printf '%s' "$prompt" > "$SCRATCH/prompt.txt"
bun -e '
const fs=require("fs");
const p=fs.readFileSync(process.argv[1],"utf8");
const inst=fs.readFileSync(process.argv[2],"utf8").trimEnd();
const bad=[];
if(!p.startsWith(inst))bad.push("the appended text does not start with the werk instructions");
const rest=p.slice(inst.length);
if(!rest.includes("Tests run against a real database"))bad.push("list lacks the decided rule");
if(!rest.includes("Each log line is JSON"))bad.push("list lacks the decided rule below the open one");
if(p.includes("Use one log per service"))bad.push("the list holds the open rule");
if(/prototype/i.test(inst))bad.push("the text names a prototype command");
if(/\bplan\b|werk (plan|run|worker|gate|decide|target)\b/i.test(inst))bad.push("the text names a plan-stage operation");
// every command starts with the word werk: bash blocks, and inline spans that hold a command
let inBash=false;let cmds=0;
for(const line of inst.split("\n")){
  if(/^```bash/.test(line)){inBash=true;continue}
  if(/^```/.test(line)){inBash=false;continue}
  if(inBash&&line.trim()!==""){cmds++;if(!line.startsWith("werk "))bad.push("a command line does not start with werk: "+line)}
}
for(const m of inst.matchAll(/`([^`\n]+)`/g)){
  const s=m[1];
  if(/^(bun|npm|npx|git|make|sh|node|curl)\b/.test(s))bad.push("an inline command does not start with werk: "+s);
}
console.log("commands in bash blocks: "+cmds);
if(bad.length){console.log("FAIL: "+bad.join("; "));process.exit(1)}
console.log("prompt ok; list part:\n"+rest.trim())' "$SCRATCH/prompt.txt" "$SHIPPED_TEXT" 2>/dev/null || fail "prompt checks"
agents=$(flag_of --agents)
[ -n "$agents" ] || fail "no --agents in the launch"
printf '%s' "$agents" | bun -e 'const a=JSON.parse(require("fs").readFileSync(0,"utf8"));console.log("subagents: "+Object.keys(a).join(","));if(!a["test-scope"]){process.exit(1)}' 2>/dev/null || fail "the test-scope subagent is not handed to the agent"
echo PASS
