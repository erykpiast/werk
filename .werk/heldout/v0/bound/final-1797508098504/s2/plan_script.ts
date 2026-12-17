// plan_script.ts <out.json> <token>...: writes a fake-agent script. Builder replies by launch; the last token repeats 30 times.
// Tokens: hold (waits 60 s), edit:<file>, slow:<file> (waits 4 s, then writes).
const [out, ...tokens] = process.argv.slice(2) as string[];
const result = (usd = 0.25) => ({ event: { type: "result", subtype: "success", is_error: false, total_cost_usd: usd, duration_ms: 10 } });
const say = (text: string) => ({ event: { type: "assistant", message: { id: "m1", content: [{ type: "text", text }] } } });
const edit = (path: string) => ({ edit: { path, content: "1\n" } });
const one = (t: string) => {
  if (t === "hold") return [{ wait: 60000 }, result()];
  if (t.startsWith("edit:")) return [edit(t.slice(5)), result()];
  if (t.startsWith("slow:")) return [{ wait: 4000 }, edit(t.slice(5)), result()];
  throw new Error(`bad token ${t}`);
};
const builder = tokens.map(one);
for (let i = 0; i < 30; i++) builder.push(one(tokens[tokens.length - 1] as string));
const verdicts = ["criterion-1", "card:shop", "scope"].map((item) => JSON.stringify({ item, score: 5, gap: "" })).join("\n");
const grader = Array.from({ length: 30 }, () => [say(verdicts), result(0.1)]);
const quiet = Array.from({ length: 30 }, () => [say("Nothing to report."), result(0.1)]);
await Bun.write(out, JSON.stringify({ roles: { builder: { replies: builder }, grader: { replies: grader }, reviewer: { replies: quiet }, "visual-judge": { replies: quiet } } }));
