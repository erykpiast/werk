import { chat, check, finish, lines, log, need, other, project, spoken } from "./hd-lib-F.ts";
const p = project();
chat(p, "pricing", [
	spoken("agent", "seats are the unit we bill"),
	other("tool_call", "run billing report"),
	other("tool_result", "invoice total 450"),
	{ kind: "spoken", text: "unattributed remark" },
]);
need(p.werk("add", "billing", "--title", "Billing").code === 0, "add card");
const n = lines(p);
const a = p.werk("quote", "billing", "pricing", "invoice total");
check(a.code !== 0 && /no exact match/.test(a.err), "invoice total: no exact match: " + a.code + a.all);
const b = p.werk("quote", "billing", "pricing", "billing report");
check(b.code !== 0 && /no exact match/.test(b.err), "billing report: no exact match: " + b.code + b.all);
const c = p.werk("quote", "billing", "pricing", "unattributed remark");
check(c.code !== 0 && /refused/.test(c.err), "unattributed remark refused: " + c.code + c.all);
check(!/:ex/.test(p.show("billing")) && lines(p) === n, "card billing shows no excerpt, no event");
const d = p.werk("quote", "billing", "pricing", "seats are the unit");
check(d.code === 0 && d.out.includes("billing:ex1"), "later quote gives billing:ex1: " + d.all);
finish();
