#!/bin/sh
. "$(dirname "$0")/chat_lib.sh"
chat_proj p
chat_script "$SCRATCH/script.json" <<'JSON'
{"roles":{"chat":{"replies":[[
 {"event":{"type":"system","subtype":"init","session_id":"sess-1"}},
 {"event":{"type":"stream_event","event":{"type":"message_start","message":{"id":"m1"}}}},
 {"event":{"type":"stream_event","event":{"type":"content_block_start","index":0,"content_block":{"type":"text"}}}},
 {"event":{"type":"stream_event","event":{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Three "}}}},
 {"event":{"type":"stream_event","event":{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"tries."}}}},
 {"event":{"type":"stream_event","event":{"type":"message_delta","usage":{"output_tokens":12}}}},
 {"event":{"type":"assistant","message":{"id":"m1","content":[{"type":"text","text":"Three tries."},{"type":"tool_use","id":"t1","name":"Bash","input":{"command":"ls"}}]}}},
 {"event":{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"t1","content":"file.txt","is_error":false}]}}},
 {"event":{"type":"result","subtype":"success","is_error":false,"duration_ms":1500,"total_cost_usd":0.02}}
]]}}}
JSON
serve_bg "$SCRATCH/serve.log"
ctl sse "$PORT" "$SCRATCH/sse.txt" & SSEPID=$!; PIDS="$PIDS $SSEPID"
sleep 0.5
r=$(ctl send "$PORT" "Make it three tries" what); echo "send: $r"
case $r in 200*) ;; *) fail "send not accepted: $r";; esac
ctl wait "$PORT" 1 || fail "the turn did not end"
sleep 0.5
echo "--- sse chat frames"; grep -A1 '^event: chat' "$SCRATCH/sse.txt" | grep '^data:' | sed 's/^data: //'
bun -e '
const fs=require("fs");
const t=fs.readFileSync(process.argv[1],"utf8");
const ups=[...t.matchAll(/event: chat\ndata: (.*)\n/g)].map(m=>JSON.parse(m[1]));
const bad=[];const chk=(c,m)=>{if(!c)bad.push(m)};
const tok=ups.filter(u=>u.type==="chat.token");
chk(tok.length>0,"no chat.token");
chk(tok.every(u=>u.conversation==="chat"),"token not for conversation chat");
const st=ups.filter(u=>u.type==="chat.status");
chk(st.some(u=>typeof u.state==="string"&&typeof u.seconds==="number"&&typeof u.tokens==="number"),"no status with state/seconds/tokens");
chk(st.some(u=>u.tokens>0),"no status with tokens>0");
const blk=ups.filter(u=>u.type==="chat.block"&&u.kind==="spoken");
chk(blk.length>0,"no finished spoken block");
chk(blk.some(b=>tok.some(k=>k.id===b.id)),"no block shares an id with the tokens: blocks "+JSON.stringify(blk.map(b=>b.id))+" tokens "+JSON.stringify([...new Set(tok.map(k=>k.id))]));
const end=ups.filter(u=>u.type==="chat.turn_end");
chk(end.length===1&&end[0].ok===true&&typeof end[0].durationMs==="number"&&end[0].durationMs>0&&typeof end[0].costUsd==="number","turn_end lacks duration/cost: "+JSON.stringify(end));
if(bad.length){console.log("FAIL: "+bad.join("; "));process.exit(1)}
console.log("sse ok")' "$SCRATCH/sse.txt" || fail "event stream check"
read=$(ctl read "$PORT" chat); echo "read: $read"
bun -e '
const r=JSON.parse(process.argv[1]).result;const m=r.messages;const bad=[];
const sp=m.filter(x=>x.kind==="spoken");
if(!(sp[0]&&sp[0].speaker==="person"&&sp[0].text==="Make it three tries"))bad.push("first spoken is not the person words");
if(!(sp[1]&&sp[1].speaker==="agent"&&sp[1].text==="Three tries."))bad.push("second spoken is not the reply");
if(sp.length!==2)bad.push("spoken count "+sp.length);
if(!m.some(x=>x.kind==="tool_call"&&/Bash/.test(x.text)))bad.push("no tool_call line");
if(!m.some(x=>x.kind==="tool_result"&&x.text==="file.txt"))bad.push("no tool_result line");
if(bad.length){console.log("FAIL: "+bad.join("; "));process.exit(1)}' "${read#* }" || fail "chat.read check"
# the file holds the same and no streamed token
log=.werk/chat/chat.jsonl
[ -f "$log" ] || fail "no chat log file"
cat "$log"
grep -q '"kind":"tool_call"' "$log" || fail "log lacks tool_call"
grep -q '"kind":"tool_result"' "$log" || fail "log lacks tool_result"
grep -q 'Three tries.' "$log" || fail "log lacks reply"
[ "$(grep -c 'Three ' "$log")" -le 2 ] || true
bun -e 'const ls=require("fs").readFileSync(process.argv[1],"utf8").split("\n").filter(Boolean).map(x=>JSON.parse(x));
const bad=ls.filter(l=>l.speaker==="agent"&&l.kind==="spoken"&&l.text!=="Three tries.");
if(bad.length||ls.some(l=>l.kind==="token"||l.text==="Three "||l.text==="tries.")){console.log("FAIL: log holds a streamed piece",JSON.stringify(bad));process.exit(1)}' "$log" || fail "log holds a streamed token"
echo PASS
