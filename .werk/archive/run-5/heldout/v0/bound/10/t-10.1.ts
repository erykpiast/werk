import { check, finish, need, project } from "./t-lib.ts";
import { decidedCard } from "./t-lib10.ts";
const p = project();
decidedCard(p, "q", "First block.\n\nSecond block.");
decidedCard(p, "d", "Depends on q.", ["q"]);
const ops = JSON.stringify([
	{ tag: "kept", old: "First block." },
	{ tag: "elaborated", old: "Second block.", new: "Second block, elaborated." },
]);
const pr = p.werk("propose", "q", "--ops", ops, "--sentence", "Elaborate the second block");
need(pr.code === 0, `propose q: ${pr.err}`);
const ac = p.werk("accept", "q", "--actor", "you");
need(ac.code === 0, `accept q: ${ac.err}`);
const q = p.show("q");
check(/decided/.test(q), `q is still decided:\n${q}`);
check(q.includes("Second block, elaborated.") && q.includes("First block.") && !/pending change/.test(q), `q prints the new body with no pending change:\n${q}`);
const d = p.show("d");
check(/STALE from #q, amended/.test(d) && d.includes("Elaborate the second block"), `d is stale with the trace amended and the sentence:\n${d}`);
check(!/STALE|mark: stale/.test(q), `q has no stale mark:\n${q}`);
finish();
