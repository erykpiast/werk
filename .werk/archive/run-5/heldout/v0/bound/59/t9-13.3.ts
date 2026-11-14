import { card, chat, show, spoken } from "./t9-d-lib.ts";
import { done, ok, project, werk } from "./t9-lib.ts";

const p = project();
card(p, "billing");
chat(p, "pricing", [
	spoken("seats are the unit we bill"),
	{ kind: "tool_call", text: "run billing report" },
	{ kind: "tool_result", text: "invoice total 450" },
	{ kind: "spoken", text: "unattributed remark" },
]);
const a = werk(p, ["quote", "billing", "pricing", "invoice total"]);
ok(a.code !== 0 && /no exact match/.test(a.all), `tool result is refused: ${a.all}`);
const b = werk(p, ["quote", "billing", "pricing", "billing report"]);
ok(b.code !== 0 && /no exact match/.test(b.all), `tool call is refused: ${b.all}`);
const c = werk(p, ["quote", "billing", "pricing", "unattributed remark"]);
ok(c.code !== 0, `line with no speaker is refused: ${c.all}`);
ok(!/:ex/.test(show(p, "billing")), "billing shows no excerpt");
const d = werk(p, ["quote", "billing", "pricing", "seats are the unit"]);
ok(d.code === 0 && d.out.includes("billing:ex1"), `later quote gives billing:ex1: ${d.all}`);
done();
