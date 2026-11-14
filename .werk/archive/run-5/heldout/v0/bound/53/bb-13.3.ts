import { check, finish, need, project, spoken } from "./bb-E-lib.ts";

const p = project();
p.chat("pricing", [
	spoken("seats are the unit we bill"),
	spoken("run billing report", { kind: "tool_call", speaker: "agent" }),
	spoken("invoice total 450", { kind: "tool_result", speaker: "agent" }),
	{ speaker: "", time: "", session: "", kind: "spoken", text: "unattributed remark" },
]);
need(p.run("add", "billing", "--title", "Billing", "--why", "w").code === 0, "add card");
const before = p.map();

let r = p.run("quote", "billing", "pricing", "invoice total");
check(r.code !== 0 && /no exact match/.test(r.err), `tool result: ${r.all}`);
r = p.run("quote", "billing", "pricing", "billing report");
check(r.code !== 0 && /no exact match/.test(r.err), `tool call: ${r.all}`);
r = p.run("quote", "billing", "pricing", "unattributed remark");
check(r.code !== 0 && /refused/.test(r.err), `no speaker: ${r.all}`);
check(p.map() === before, "the map log changed after the refusals");
check(!/:ex\d/.test(p.run("show", "billing").out), "billing shows an excerpt");

r = p.run("quote", "billing", "pricing", "seats are the unit");
check(r.code === 0 && r.out.includes("billing:ex1"), `later quote should give billing:ex1: ${r.all}`);
finish();
