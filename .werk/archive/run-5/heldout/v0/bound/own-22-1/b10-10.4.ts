import { check, finish, project } from "./b10-lib.ts";
const p = project();
p.card("P", ["--body", "Charge per seat.\n\nInvoices are monthly."]);
const ops = [
	{ tag: "kept", old: "Invoices are monthly." },
	{ tag: "elaborated", old: "Charge per user.", new: "Charge per active seat." },
];
const r = p.werk("propose", "P", "--sentence", "Reword", "--ops", JSON.stringify(ops));
check(r.code === 1, `exit 1, got ${r.code}: ${r.all}`);
check(r.all.includes("Charge per seat."), `names block at risk: ${r.all}`);
check(!/\[-|\{\+|pending/i.test(p.show("P")), "no pending change");
const r2 = p.werk("propose", "P", "--sentence", "Reword", "--ops", JSON.stringify([...ops, { tag: "removed", old: "Charge per seat." }]));
check(r2.code === 0, `second propose: ${r2.all}`);
const s = p.show("P");
check(/\[-[^\]]*Charge per seat\.[^\]]*-\]/.test(s), `real block removed: ${s}`);
check(/\[-[^\]]*Charge per user\.[^\]]*-\]/.test(s) && /\{\+[^}]*Charge per active seat\.[^}]*\+\}/.test(s), `quoted old removed, new added: ${s}`);
check(!/Charge per \[-[^\]]*-\]\{\+/.test(s), `not an elaboration of the real block: ${s}`);
finish();
