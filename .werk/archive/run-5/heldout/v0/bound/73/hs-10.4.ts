import { check, finish, need, project } from "./hs-lib.ts";

const p = project();
p.card("p", ["--body", "Charge per seat."]);
// The block "Charge per seat." is covered by a removed op; the elaborated op quotes "Charge per user.", which is no real block.
const ops = JSON.stringify([
	{ tag: "removed", old: "Charge per seat." },
	{ tag: "elaborated", old: "Charge per user.", new: "Charge per active seat." },
]);
const r = p.werk("propose", "p", "--ops", ops);
need(r.code === 0, `an agent proposes: ${r.all}`);
const shown = p.show("p");
check(shown.includes("[-Charge per seat.-]"), `the block "Charge per seat." shows as removed in [- -]:\n${shown}`);
check(shown.includes("{+Charge per active seat.+}"), `"Charge per active seat." shows as added in {+ +}:\n${shown}`);
check(!/Charge per \[-seat\.-\]\{\+active seat\.\+\}/.test(shown), `the new text is not shown as an elaboration of the real block:\n${shown}`);
finish();
