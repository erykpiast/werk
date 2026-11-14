import { check, finish, need, project } from "./b10-lib.ts";
const p = project();
p.decided("root");
p.decided("Q", ["--parent", "root", "--body", "First block.\n\nSecond block."]);
p.decided("D");
p.run("link D Q", "link", "D", "Q", "--type", "depends_on", "--why", "D needs Q");
const sentence = "Second block now says how seats are counted";
p.run("propose Q", "propose", "Q", "--sentence", sentence, "--ops", JSON.stringify([
	{ tag: "kept", old: "First block." },
	{ tag: "elaborated", old: "Second block.", new: "Second block, with the way seats are counted." },
]));
p.run("accept Q", "accept", "Q", "--actor", "you");
const q = p.show("Q");
check(/decided/.test(q), `Q still decided: ${q}`);
check(q.includes("First block.") && q.includes("Second block, with the way seats are counted."), `new body: ${q}`);
check(!/\[-|\{\+/.test(q), `no pending change: ${q}`);
const d = p.show("D");
check(/stale/i.test(d) && /amended/.test(d) && d.includes(sentence), `D stale, amended, sentence: ${d}`);
check(!/stale/i.test(q), `Q has no stale mark: ${q}`);
finish();
