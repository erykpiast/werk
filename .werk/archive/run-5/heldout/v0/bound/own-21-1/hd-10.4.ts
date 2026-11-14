import { check, finish, need, project } from "./hd-lib.ts";
const p = project();
p.card("P", ["--body", "Charge per seat."]);
const pr = p.werk("propose", "P", "--ops", JSON.stringify([
	{ tag: "elaborated", old: "Charge per user.", new: "Charge per active seat." },
]));
check(pr.code === 0, `propose exits 0, saw ${pr.code}: ${pr.all}`);
const s = p.show("P");
check(/\[-Charge per seat\.-\]/.test(s), `"Charge per seat." removed in [- -]: ${s}`);
check(/\{\+Charge per active seat\.\+\}/.test(s), `"Charge per active seat." added in {+ +}: ${s}`);
check(!/\[-[^\]]*-\]\{\+/.test(s) && !/Charge per \[-/.test(s), `new text not shown as an elaboration: ${s}`);
finish();
