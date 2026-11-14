import { decided, done, ok, project, run, show, werk } from "./lib-g4.ts";

const p = project();
decided(p, "q", [], ["--body", "First block.\n\nSecond block."]);
decided(p, "d", [{ to: "q", why: "D follows Q." }]);
const ops = JSON.stringify([
	{ tag: "kept", old: "First block." },
	{ tag: "elaborated", old: "Second block.", new: "Second block, with more detail." },
]);
const sentence = "Detail added to the second block.";
run(p, ["propose", "q", "--ops", ops, "--sentence", sentence]);
run(p, ["accept", "q", "--actor", "you"]);
const q = show(p, "q");
ok(/\[decided\]/.test(q), `Q is still decided:\n${q}`);
ok(q.includes("First block.\n\nSecond block, with more detail."), `Q prints the new body:\n${q}`);
ok(!/pending/i.test(q), `Q has no pending change:\n${q}`);
ok(!/stale/i.test(q), `Q has no stale mark:\n${q}`);
const d = show(p, "d");
ok(/STALE from #q, amended/.test(d) && d.includes(sentence), `D is stale, trace amended with the sentence:\n${d}`);
done();
