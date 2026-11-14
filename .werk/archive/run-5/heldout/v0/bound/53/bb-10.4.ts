import { check, finish, need, project } from "./bb-D-lib.ts";

const p = project();
p.card("p", ["--body", "Charge per seat."]);
const ops = JSON.stringify([
	{ tag: "removed", old: "Charge per seat." },
	{ tag: "elaborated", old: "Charge per user.", new: "Charge per active seat." },
]);
const r = p.run("propose", "p", "--ops", ops);
need(r.code === 0, `agent proposes: ${r.all}`);
const shown = p.show("p");
check(shown.includes("[-Charge per seat.-]"), `real block removed in [- -]:\n${shown}`);
check(shown.includes("{+Charge per active seat.+}"), `new text added in {+ +}:\n${shown}`);
check(!/Charge per \[-seat\.-\]\{\+active seat\.\+\}/.test(shown), `not an elaboration of the real block:\n${shown}`);
finish();
