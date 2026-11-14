import { check, finish, need, project } from "./hs-lib.ts";
import { amend } from "./hs-lib09.ts";

const p = project();
p.decided("d");
p.decided("a");
p.decided("b", [{ to: "a", why: "B needs A." }]);
p.decided("c", [
	{ to: "b", why: "C needs B." },
	{ to: "d", why: "C needs D." },
]);
amend(p, "b", "A brand new sentence.");
const c = p.show("c");
check(/stale/i.test(c) && /amended/.test(c) && c.includes("A brand new sentence."), `C reads stale with the trace amended and the new sentence:\n${c}`);

const r = p.werk("rederive", "c", "--confirm", "b");
check(r.code !== 0, `the confirm that leaves out D is refused (exit ${r.code})`);
check(r.all.includes("C needs D."), `the refusal names the link from C to D with its reason:\n${r.all}`);
const printed = r.all
	.split("\n")
	.map((l) => l.trim())
	.find((l) => /^(full command: )?werk rederive c --confirm /.test(l) && /\bb\b/.test(l) && /\bd\b/.test(l))
	?.replace(/^full command: /, "");
check(printed, `the refusal prints the full command that lists both B and D:\n${r.all}`);
need(printed, "a printed command exists");
const run = p.werk(...(printed as string).replace(/^werk /, "").split(/\s+/));
check(run.code === 0, `the printed command runs: ${run.all}`);
check(!/stale/i.test(p.show("c")), `C has no stale mark:\n${p.show("c")}`);
const st = p.werk("stale");
check(/nothing is marked/.test(st.all), `werk stale says nothing is marked: ${st.all}`);
finish();
