import { check, finish, need, project } from "./bb-D-lib.ts";

const p = project();
p.decided("q", [], ["--body", "First block.\n\nSecond block."]);
p.decided("d", [{ to: "q", why: "D follows Q." }]);
const ops = JSON.stringify([
	{ tag: "kept", old: "First block." },
	{ tag: "elaborated", old: "Second block.", new: "Second block, with more detail." },
]);
const sentence = "Detail added to the second block.";
const a = p.run("propose", "q", "--ops", ops, "--sentence", sentence);
need(a.code === 0, `agent proposes: ${a.all}`);
const b = p.run("accept", "q", "--actor", "you");
need(b.code === 0, `person accepts: ${b.all}`);
const q = p.show("q");
check(/\[decided\]/.test(q), `Q still decided:\n${q}`);
check(q.includes("First block.\n\nSecond block, with more detail."), `Q prints new body:\n${q}`);
check(!/pending change/.test(q), `no pending change:\n${q}`);
check(!/stale/i.test(q), `Q has no stale mark:\n${q}`);
const d = p.show("d");
check(/stale/i.test(d) && /amended/.test(d) && d.includes(sentence), `D stale, trace amended + sentence:\n${d}`);
finish();
