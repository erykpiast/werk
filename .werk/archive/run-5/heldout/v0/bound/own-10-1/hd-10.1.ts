import { check, finish, need, project } from "./hd-lib.ts";
const p = project();
p.decided("root");
p.decided("Q", [], ["--parent", "root", "--body", "First block.\n\nSecond block."]);
p.decided("D", [{ to: "Q", why: "D needs Q" }]);
for (const id of ["root", "Q", "D"]) need(/\[decided\]/.test(p.show(id)), `${id} decided`);
need(/who decides: me/.test(p.show("Q")), "Q who decides me");
const sentence = "Second block now says how seats are counted";
const pr = p.werk("propose", "Q", "--sentence", sentence, "--ops", JSON.stringify([
	{ tag: "kept", old: "First block." },
	{ tag: "elaborated", old: "Second block.", new: "Second block, with the way seats are counted." },
]));
need(pr.code === 0, `propose Q: ${pr.all}`);
const ac = p.werk("accept", "Q", "--actor", "you");
need(ac.code === 0, `accept Q: ${ac.all}`);
const q = p.show("Q");
check(/\[decided\]/.test(q), `Q still decided: ${q}`);
check(q.includes("First block.") && q.includes("Second block, with the way seats are counted."), `Q prints the new body: ${q}`);
check(!/pending change/.test(q) && !/\[-|\{\+/.test(q), `no pending change: ${q}`);
const d = p.show("D");
check(/mark: stale/.test(d) && /STALE from #Q, amended/.test(d) && d.includes(sentence), `D stale with trace amended and the sentence: ${d}`);
check(!/mark:|STALE/.test(q), `Q has no stale mark: ${q}`);
finish();
