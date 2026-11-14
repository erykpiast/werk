import { check, ev, project, record, start, user, writeScript } from "./t05_lib";
const dir = project();
const script = writeScript(dir, { chat: { replies: [[{ ask: { id: "a1", tool: "Bash" } }, ev("continuing")], [{ ask: { id: "a2", tool: "Bash" } }]] } });
const p = start(dir, script, "chat");
const reader = p.stdout.getReader();
let buf = ""; const dec = new TextDecoder();
async function next(): Promise<any> {
  while (true) {
    const i = buf.indexOf("\n");
    if (i >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); if (l) return JSON.parse(l); continue; }
    const { value, done } = await reader.read(); if (done) return null; buf += dec.decode(value);
  }
}
p.stdin.write(user("one")); p.stdin.flush();
const x = await next(), y = await next();
check(x?.type === "control_request" && x.request_id === "a1", `ask: ${JSON.stringify(x)}`);
check(y?.message?.content?.[0]?.text === "continuing", `continuing: ${JSON.stringify(y)}`);
p.stdin.write(`${JSON.stringify({ type: "control_response", response: { subtype: "success", request_id: "a1", response: { behavior: "allow" } } })}\n`); p.stdin.flush();
const z = await next();
check(z?.type === "user" && z.message.content[0].type === "tool_result" && z.message.content[0].tool_use_id === "a1" && !z.message.content[0].is_error, `result: ${JSON.stringify(z)}`);
p.stdin.write(user("two")); p.stdin.flush();
const q = await next();
check(q?.type === "control_request" && q.request_id === "a2", `ask2: ${JSON.stringify(q)}`);
await p.stdin.end();
const w = await next();
check(w?.type === "user" && w.message.content[0].tool_use_id === "a2" && w.message.content[0].is_error === true, `denied: ${JSON.stringify(w)}`);
check((await p.exited) === 0, "exit");
console.log("ok");
