import { check, finish, project } from "./zb-lib.ts";
const p = project();
const sentence = "Second block now says how seats are counted";
// Q: who me, parent `what` (decided), body of two blocks, a kill criterion. D depends on Q.
p.card("Q", ["--who", "me", "--parent", "what", "--body", "First block.\n\nSecond block."]);
p.card("D", ["--who", "me", "--parent", "what"]);
p.run("link D Q", "link", "D", "Q", "--type", "depends_on", "--why", "D needs Q");
for (const id of ["Q", "D"]) {
	p.run(`kill ${id}`, "kill", id, "--form", "revisit");
	p.run(`decide ${id}`, "status", id, "decided");
}
p.run("propose Q", "propose", "Q", "--why", sentence, "--ops", JSON.stringify([
	{ tag: "elaborated", old: "First block.", new: "First block." },
	{ tag: "elaborated", old: "Second block.", new: "Second block, with the way seats are counted." },
]));
p.run("accept Q", "accept", "Q", "--actor", "you");
const q = p.show("Q");
check(/status: decided/.test(q), `Q still decided: ${q}`);
check(q.includes("First block.") && q.includes("Second block, with the way seats are counted."), `new body: ${q}`);
check(!/\[-|\{\+|pending/i.test(q), `no pending change: ${q}`);
const d = p.show("D");
check(/stale/i.test(d) && /amended/.test(d) && d.includes(sentence), `D stale, amended, sentence: ${d}`);
check(!/stale/i.test(q), `Q has no stale mark: ${q}`);
finish();
