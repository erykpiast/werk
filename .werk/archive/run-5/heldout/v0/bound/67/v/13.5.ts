import { chat, done, ok, project, quotedCount, run, spoken, werk } from "./lib-g5.ts";
const p = project();
run(p, ["add", "billing", "--title", "Billing"]);
chat(p, "pricing", [spoken("seats are the unit we bill")]);
const add = werk(p, ["add", "billing:ex5", "--kind", "excerpt", "--title", "Fake", "--parent", "billing"]);
ok(add.code !== 0 && quotedCount(p) === 0, "plain add of an excerpt refused: " + add.all);
ok(werk(p, ["quote", "billing", "pricing", "seats are the unit"]).code === 0, "quote works");
const edits = () => [
	werk(p, ["retitle", "billing:ex1", "Other"]),
	werk(p, ["edit", "billing:ex1", "--body", "changed"]),
];
for (const r of edits()) ok(r.code !== 0, "edit of the ghost excerpt refused: " + r.all);
ok(/seats are the unit/.test(werk(p, ["show", "billing:ex1"]).all), "excerpt keeps its words");
ok(werk(p, ["accept", "billing", "--actor", "you"]).code === 0, "accept billing");
for (const r of edits()) ok(r.code !== 0, "edit of the real excerpt refused: " + r.all);
ok(/seats are the unit/.test(werk(p, ["show", "billing:ex1"]).all), "real excerpt keeps its words");
const note = werk(p, ["say", "billing:ex1", "a note on the quote"]);
ok(note.code === 0 && /a note on the quote/.test(werk(p, ["show", "billing:ex1"]).all), "note appears: " + note.all);
done();
