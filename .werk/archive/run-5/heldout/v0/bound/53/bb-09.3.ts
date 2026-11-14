import { check, finish, need, project } from "./bb-D-lib.ts";

const p = project();
p.decided("d");
p.decided("a");
p.decided("b", [{ to: "a", why: "B needs A." }]);
p.decided("c", [
	{ to: "b", why: "C needs B." },
	{ to: "d", why: "C needs D." },
]);
p.amend("b", "A brand new sentence.");
const c = p.show("c");
check(/stale/i.test(c) && /amended/.test(c) && c.includes("A brand new sentence."), `C stale, trace amended + sentence:\n${c}`);
const r = p.run("rederive", "c", "--confirm", "b");
check(r.code !== 0, `confirm that leaves out D is refused (exit ${r.code})`);
check(r.all.includes("C needs D."), `refusal names link C to D with reason:\n${r.all}`);
const printed = r.all
	.split("\n")
	.map((l) => l.trim())
	.find((l) => /^(full command: )?werk rederive c --confirm /.test(l) && /\bb\b/.test(l) && /\bd\b/.test(l))
	?.replace(/^full command: /, "");
check(printed, `refusal prints full command with B and D:\n${r.all}`);
need(printed, "printed command exists");
const run = p.run(...(printed as string).replace(/^werk /, "").split(/\s+/));
check(run.code === 0, `printed command runs: ${run.all}`);
check(!/stale/i.test(p.show("c")), `C has no stale mark:\n${p.show("c")}`);
check(/nothing is marked/.test(p.all("stale")), `stale says nothing marked:\n${p.all("stale")}`);
finish();
