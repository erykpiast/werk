import { addSeat, check, project, werk } from "./bd-lib.ts";
const d = project();
const a = addSeat(d);
check(a.code === 0 && /seat-billing is proposed/.test(a.out), "add: " + a.out);
const s = werk(d, ["show", "seat-billing"]);
for (const t of ["Seat billing", "Because seats cost money", "Bill per seat monthly.", "kind: card", "who decides:", "ghost"])
	check(s.out.includes(t), `show lacks "${t}": ${s.out}`);
check(/proposed/.test(s.out), "status not shown: " + s.out);
const w = werk(d, ["show", "what"]);
check(w.out.includes("seat-billing"), "show what lacks seat-billing: " + w.out);
