import { check, finish, need, project } from "./t-lib.ts";
import { amend, decided } from "./t-lib09.ts";
const p = project();
decided(p, "d");
decided(p, "a");
decided(p, "b", [{ to: "a", type: "depends_on", why: "B needs A." }]);
decided(p, "c", [
	{ to: "b", type: "depends_on", why: "C needs B." },
	{ to: "d", type: "depends_on", why: "C needs D." },
]);
amend(p, "b", "A brand new sentence.");
const c = p.show("c");
check(/mark: stale/.test(c) && /amended/.test(c) && c.includes("A brand new sentence."), `c reads stale with the trace amended and the new sentence:\n${c}`);
const r = p.werk("rederive", "c", "--confirm", "b");
check(r.code !== 0, "the confirm that leaves out d is refused");
const text = r.err + r.out;
check(/c -> d|d\b/.test(text) && text.includes("C needs D."), `the refusal names the link from c to d with its reason:\n${text}`);
const printed = text.split("\n").map((l) => l.trim()).map((l) => l.replace(/^full command:\s*/, ""))
	.find((l) => /^werk rederive c --confirm /.test(l) && /\bb\b/.test(l) && /\bd\b/.test(l));
check(printed, `the refusal prints the full command that lists b and d:\n${text}`);
need(printed, "a printed command exists");
const run = p.werk(...(printed as string).replace(/^werk /, "").split(/\s+/));
check(run.code === 0, `the printed command runs: ${run.err}`);
check(!/mark: stale/.test(p.show("c")), "c has no stale mark");
check(/nothing is marked/.test(p.werk("stale").out), "stale says nothing is marked");
finish();
