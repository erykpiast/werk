import { chat, done, nlines, ok, project, run, spoken, tool, werk } from "./lib-g5.ts";
const p = project();
run(p, ["add", "billing", "--title", "Billing"]);
chat(p, "pricing", [
	spoken("seats are the unit we bill"),
	tool("tool_call", "run billing report"),
	tool("tool_result", "invoice total 450"),
	{ kind: "spoken", text: "unattributed remark" },
]);
const n = nlines(p);
const q = (w: string) => werk(p, ["quote", "billing", "pricing", w]);
const a = q("invoice total");
ok(a.code !== 0 && /no exact match/.test(a.all), "tool result words refused: " + a.all);
const b = q("billing report");
ok(b.code !== 0 && /no exact match/.test(b.all), "tool call words refused: " + b.all);
const c = q("unattributed remark");
ok(c.code !== 0, "unattributed words refused: " + c.all);
ok(!/billing:ex/.test(werk(p, ["show", "billing"]).all) && nlines(p) === n, "no excerpt, log did not grow");
const d = q("seats are the unit");
ok(d.code === 0 && /billing:ex1/.test(d.out), "later quote gives billing:ex1: " + d.all);
done();
