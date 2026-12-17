#!/bin/sh
. "$(dirname "$0")/chat20_lib.sh"
chat_proj p
# a build rule that is open does not count; a decided card outside `how` does not count either
ok add openrule --title "Use one log per service" --why "A reason." --parent how --who me --unchallenged "none weighed"
ok accept openrule --actor you
ok add req --title "A person sees a receipt" --why "A reason." --parent what --who me --unchallenged "none weighed"
ok accept req --actor you
ok kill req --form revisit --text "revisit at any time"
ok status req decided
one_reply_script ""
serve_bg "$SCRATCH/s.log"
send_hello
prompt=$(flag_of --append-system-prompt)
printf '%s' "$prompt" > "$SCRATCH/prompt.txt"
bun -e '
const fs=require("fs");
const p=fs.readFileSync(process.argv[1],"utf8");const inst=fs.readFileSync(process.argv[2],"utf8").trimEnd();
const bad=[];
if(!p.includes("# werk: working with the decision map")||!p.startsWith(inst))bad.push("the launch lacks the werk instructions");
if(p.slice(inst.length).trim()!=="")bad.push("something follows the instructions: "+p.slice(inst.length).slice(0,200));
if(/Build rules of this project/i.test(p))bad.push("a build-rule section is present");
if(/^- #/m.test(p))bad.push("a list of titles is present");
if(p.includes("Use one log per service")||p.includes("A person sees a receipt"))bad.push("a title of an undecided or other card is listed");
if(bad.length){console.log("FAIL: "+bad.join("; "));process.exit(1)}
console.log("instructions only, no list")' "$SCRATCH/prompt.txt" "$SHIPPED_TEXT" 2>/dev/null || fail "prompt checks"
echo PASS
