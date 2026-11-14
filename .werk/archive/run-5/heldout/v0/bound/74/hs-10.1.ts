import { check, finish, need, project } from "./hs-lib.ts";

const p = project();
// Q: decided, who decides is me, the parent what is decided, a kill criterion, and a body of two blocks.
p.decided("q", [], ["--body", "First block.\n\nSecond block."]);
p.decided("d", [{ to: "q", why: "D follows Q." }]);
const ops = JSON.stringify([
	{ tag: "kept", old: "First block." },
	{ tag: "elaborated", old: "Second block.", new: "Second block, with more detail." },
]);
const sentence = "Detail added to the second block.";
const a = p.werk("propose", "q", "--ops", ops, "--sentence", sentence);
need(a.code === 0, `an agent proposes the body change: ${a.all}`);
const b = p.werk("accept", "q", "--actor", "you");
need(b.code === 0, `the person accepts: ${b.all}`);
const q = p.show("q");
check(/\[decided\]/.test(q), `Q is still decided:\n${q}`);
check(q.includes("First block.\n\nSecond block, with more detail."), `Q prints the new body:\n${q}`);
check(!/pending change/.test(q), `Q has no pending change:\n${q}`);
check(!/stale/i.test(q), `Q has no stale mark:\n${q}`);
const d = p.show("d");
check(/STALE from #q, amended/.test(d) && d.includes(sentence), `D is stale with the trace amended and the sentence:\n${d}`);
finish();
