import { check, finish, project } from "./hs-lib.ts";
import { chat, lines, quoted, spoken } from "./hs-lib13.ts";

const p = project();
p.werk("add", "billing", "--title", "Billing");
chat(p, "pricing", [spoken("seats are the unit we bill")]);
const add = p.werk("add", "billing:ex5", "--kind", "excerpt", "--title", "Fake", "--parent", "billing");
check(add.code !== 0 && quoted(p) === 0, `a plain add of an excerpt is refused: ${add.all}`);
check(p.werk("quote", "billing", "pricing", "seats are the unit").code === 0, "the quote works");
const edits = () => [
	p.werk("retitle", "billing:ex1", "Other"),
	p.werk("edit", "billing:ex1", "--body", "changed"),
	p.werk("propose", "billing:ex1", "--title", "Other"),
];
for (const r of edits()) check(r.code !== 0, `an edit of the ghost excerpt is refused: ${r.all}`);
check(/seats are the unit/.test(p.show("billing:ex1")), "the excerpt keeps its words");
check(p.werk("accept", "billing", "--actor", "you").code === 0, "accept billing");
for (const r of edits()) check(r.code !== 0, `an edit of the real excerpt is refused: ${r.all}`);
check(/seats are the unit/.test(p.show("billing:ex1")), "the real excerpt keeps its words");
const note = p.werk("say", "billing:ex1", "a note on the quote");
check(note.code === 0 && /a note on the quote/.test(p.show("billing:ex1")), `the note appears: ${note.all} ${p.show("billing:ex1")}`);
finish();
