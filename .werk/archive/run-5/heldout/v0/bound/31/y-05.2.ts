import { expectThat, finish, project } from "./y-lib.ts";
const p = project();
p.werk("init");
const add = p.werk("add", "seat-billing", "--title", "Seat billing", "--why", "Customers pay per seat", "--body", "Each seat costs ten euro.");
expectThat(add.code === 0 && /seat-billing is proposed/.test(add.out), "add does not say proposed: " + add.all);
const s = p.werk("show", "seat-billing");
for (const t of ["Seat billing", "Customers pay per seat", "Each seat costs ten euro.", "kind: card", "who decides"])
	expectThat(s.out.includes(t), `show seat-billing lacks "${t}": ${s.out}`);
expectThat(/\[proposed \(ghost/.test(s.out), "show does not mark a ghost: " + s.out);
const w = p.werk("show", "what");
expectThat(w.out.includes("seat-billing"), "show what does not list seat-billing below it: " + w.out);
finish();
