import { check, finish, need, project, spoken } from "./bb-E-lib.ts";

const p = project();
need(p.run("add", "billing", "--title", "Billing", "--why", "w").code === 0, "add card");
p.chat("pricing", [spoken("seats are the unit we bill")]);

let r = p.run("add", "billing:ex1", "--kind", "excerpt", "--parent", "billing", "--title", "seats");
check(r.code !== 0, `a plain add of an excerpt succeeded: ${r.all}`);
check(!/kind":"excerpt|"added","id":"billing:ex/.test(p.map()), "the map has a new excerpt after a plain add");

r = p.run("quote", "billing", "pricing", "seats are the unit");
need(r.code === 0 && r.out.includes("billing:ex1"), `quote: ${r.all}`);
const words = () => p.run("show", "billing:ex1").out.split("\n").slice(0, 2).join("|");
const w0 = words();
check(/seats are the unit/.test(w0), `excerpt words: ${w0}`);
for (const args of [
	["retitle", "billing:ex1", "other"],
	["edit", "billing:ex1", "--body", "x"],
	["edit", "billing:ex1", "--why", "x"],
]) {
	r = p.run(...args);
	check(r.code !== 0, `${args.join(" ")} succeeded: ${r.all}`);
}
check(words() === w0, "the excerpt words changed while a ghost");

r = p.run("accept", "billing", "--actor", "you");
check(r.code === 0, `accept: ${r.all}`);
const w1 = words();
for (const args of [
	["edit", "billing:ex1", "--body", "y"],
	["retitle", "billing:ex1", "other again"],
]) {
	r = p.run(...args);
	check(r.code !== 0, `${args.join(" ")} succeeded after the accept: ${r.all}`);
}
check(words() === w1 && /seats are the unit/.test(w1), "the excerpt words changed after the accept");

r = p.run("say", "billing:ex1", "a note on the excerpt");
check(r.code === 0, `say: ${r.all}`);
check(/a note on the excerpt/.test(p.run("show", "billing:ex1").out), "the note does not appear");
finish();
