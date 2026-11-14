import { check, finish, need, project } from "./w8-lib.ts";

const p = project();
p.card("P", ["--body", "Charge per seat.\n\nInvoices are monthly."]);
const kept = { tag: "kept", old: "Invoices are monthly." };
const elab = { tag: "elaborated", old: "Charge per user.", new: "Charge per active seat." };

const first = p.werk("propose", "P", "--ops", JSON.stringify([kept, elab]));
check(first.code === 1, `the first propose exits 1, saw ${first.code}: ${first.all}`);
check(first.all.includes("at risk: Charge per seat."), `the output prints "Charge per seat." as the block at risk: ${first.all}`);
check(!first.all.includes("at risk: Invoices are monthly."), `the kept block is not at risk: ${first.all}`);
const before = p.show("P");
check(!/pending|\[-|\{\+/.test(before), `show P has no pending change:\n${before}`);

const second = p.werk("propose", "P", "--ops", JSON.stringify([kept, elab, { tag: "removed", old: "Charge per seat." }]));
need(second.code === 0, `the second propose exits 0: ${second.all}`);
const s = p.show("P");
check(s.includes("[-Charge per seat.-]"), `"Charge per seat." shows removed in [- -]:\n${s}`);
check(s.includes("[-Charge per user.-]"), `"Charge per user." shows removed in [- -]:\n${s}`);
check(s.includes("{+Charge per active seat.+}"), `"Charge per active seat." shows added in {+ +}:\n${s}`);
check(!/Charge per \[-(user|seat)\.?-\]\{\+/.test(s) && !s.includes("Charge per [-user.-]{+active"), `the new text is not an elaboration of the real block:\n${s}`);
finish();
