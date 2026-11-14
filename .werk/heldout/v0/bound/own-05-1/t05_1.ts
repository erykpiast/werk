import { check, ev, project, record, start, texts, user, writeScript } from "./t05_lib";
const dir = project();
const script = writeScript(dir, { chat: { replies: [[ev("first answer")], [ev("second answer")]] } });
const p = start(dir, script, "chat");
const reader = p.stdout.getReader();
let buf = "";
const dec = new TextDecoder();
async function readLines(n: number) {
  const got: any[] = [];
  while (got.length < n) {
    let i = buf.indexOf("\n");
    while (i < 0) { const { value, done } = await reader.read(); if (done) return got; buf += dec.decode(value); i = buf.indexOf("\n"); }
    const l = buf.slice(0, i); buf = buf.slice(i + 1);
    if (l) got.push(JSON.parse(l));
  }
  return got;
}
p.stdin.write(user("hello")); p.stdin.flush();
const a = await readLines(1);
check(texts(a)[0] === "first answer", `first reply: ${JSON.stringify(a)}`);
p.stdin.write(user("again")); p.stdin.flush();
const b = await readLines(1);
check(texts(b)[0] === "second answer", `second reply: ${JSON.stringify(b)}`);
await p.stdin.end();
const code = await p.exited;
const err = await new Response(p.stderr).text();
check(code === 0 && err === "", `exit ${code} stderr ${err}`);
const rec = record(script);
check(rec[0].type === "launch" && rec[0].role === "chat", "launch record role");
const msgs = rec.filter((r) => r.type === "message");
check(msgs.length === 2 && msgs[0].text === "hello" && msgs[1].text === "again" && msgs.every((m) => m.role === "chat"), `messages ${JSON.stringify(msgs)}`);
console.log("ok");
