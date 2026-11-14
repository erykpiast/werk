import { check, finish, project } from "./lib.ts";
import { all, chat, lines, spoken } from "./lib-E.ts";

const p = project();
p.werk("add", "billing", "--title", "Billing");
const meta = { speaker: "agent", time: "2026-01-01T00:00:00Z", session: "6ae61be7" };
chat(p, "pricing", [
	spoken("seats are the unit we bill"),
	{ ...meta, kind: "tool_call", text: "run billing report" },
	{ ...meta, kind: "tool_result", text: "invoice total 450" },
	{ kind: "spoken", text: "unattributed remark" },
]);
const n = lines(p);
const q = (w: string) => p.werk("quote", "billing", "pricing", w);
const a = q("invoice total");
check(a.code !== 0 && /no exact match/.test(a.err), `tool result words refused: ${all(a)}`);
const b = q("billing report");
check(b.code !== 0 && /no exact match/.test(b.err), `tool call words refused: ${all(b)}`);
const c = q("unattributed remark");
check(c.code !== 0, `unattributed words refused: ${all(c)}`);
check(!/ex1/.test(p.show("billing")) && lines(p) === n, "the card shows no excerpt and the log did not grow");
const d = q("seats are the unit");
check(d.code === 0 && /billing:ex1/.test(d.out), `a later quote gives billing:ex1: ${all(d)}`);
finish();
