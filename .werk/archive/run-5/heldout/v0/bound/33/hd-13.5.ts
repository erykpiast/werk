import { chat, check, finish, lines, me, need, project, spoken } from "./hd-lib-F.ts";
const p = project();
need(p.werk("add", "billing", "--title", "Billing").code === 0, "add card");
chat(p, "pricing", [spoken("agent", "seats are the unit we bill")]);
const n = lines(p);
const add = p.werk("add", "billing:ex1", "--title", "made by hand", "--kind", "excerpt");
check(add.code !== 0 && /refused/.test(add.err), "plain add of an excerpt refused: " + add.code + add.all);
check(lines(p) === n && p.werk("show", "billing:ex1").code !== 0, "no new excerpt after the add");
const q = p.werk("quote", "billing", "pricing", "seats are the unit");
need(q.code === 0 && q.out.includes("billing:ex1"), "quote: " + q.all);
const words = () => p.show("billing:ex1").split("\n")[1];
const edits = () => [
	p.werk("retitle", "billing:ex1", "Another title"),
	p.werk("edit", "billing:ex1", "--body", "other words"),
	p.werk("edit", "billing:ex1", "--why", "other why"),
	p.werk("propose", "billing:ex1", "--title", "Another title"),
];
const n1 = lines(p);
for (const r of edits()) check(r.code !== 0 && /refused/.test(r.err), "edit of the ghost excerpt refused: " + r.code + r.all);
check(words() === "seats are the unit" && lines(p) === n1, "excerpt keeps its words (ghost): " + words());
const a = me(p, "accept", "billing");
need(a.code === 0, "accept: " + a.all);
const n2 = lines(p);
for (const r of edits()) check(r.code !== 0 && /refused/.test(r.err), "edit of the real excerpt refused: " + r.code + r.all);
check(words() === "seats are the unit" && lines(p) === n2, "excerpt keeps its words (real): " + words());
const s = p.werk("say", "billing:ex1", "a note on the excerpt");
check(s.code === 0, "say works: " + s.all);
check(p.show("billing:ex1").includes("a note on the excerpt"), "the note appears: " + p.show("billing:ex1"));
finish();
