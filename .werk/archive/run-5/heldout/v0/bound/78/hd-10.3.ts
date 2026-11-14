import { check, finish, need, project } from "./hd-lib.ts";
const p = project();
const first = "Charge per user.";
const second = "Bill every month.";
p.card("P", ["--body", `${first}\n\n${second}`, "--why", "Pricing why"]);
need(/\[open\]/.test(p.show("P")), "P is open");
const before = p.show("P");
const pr = p.werk("propose", "P", "--ops", JSON.stringify([
	{ tag: "elaborated", old: first, new: "Charge per active seat, billed monthly." },
	{ tag: "removed", old: second },
]));
need(pr.code === 0, `propose P: ${pr.all}`);
const s = p.show("P");
const lines = s.split("\n");
const l1 = lines.find((l) => l.includes("{+")) ?? "";
check(/\[-[^\]]+-\]/.test(l1) && /\{\+[^}]+\+\}/.test(l1) && l1.includes("Charge"), `first block shows old words in [- -] and new in {+ +}: ${s}`);
check(lines.includes(`[-${second}-]`), `second block fully in [- -]: ${s}`);
check(!lines.includes(first) && !lines.includes(second) && !s.includes("Charge per active seat, billed monthly.\n"), `no two plain copies of old and new body: ${s}`);
const d = p.werk("discard", "P", "--actor", "you");
check(d.code === 0, `discard P: ${d.all}`);
const after = p.show("P");
check(after === before, `P same as before: ${after}`);
check(!/pending change|\[-|\{\+/.test(after), "no pending change shows");
finish();
