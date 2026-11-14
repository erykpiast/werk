import { check, finish, need, project } from "./b10-lib.ts";
const p = project();
p.card("P", ["--body", "Alpha block.\n\nBeta block."]);
const before = p.show("P");
p.run("propose P", "propose", "P", "--sentence", "Elaborate alpha, drop beta", "--ops", JSON.stringify([
	{ tag: "elaborated", old: "Alpha block.", new: "Alpha block, in more words." },
	{ tag: "removed", old: "Beta block." },
]));
const s = p.show("P");
check(/\[-[^\]]*\]/.test(s) && /\{\+[^}]*\+\}/.test(s), `inline diff markers: ${s}`);
check(/\[-[^\]]*Beta block\.[^\]]*-\]/.test(s), `second block inside [- -]: ${s}`);
check(s.split("Beta block.").length === 2, `old body not printed twice: ${s}`);
p.run("discard P", "discard", "P");
const after = p.show("P");
check(after === before, `P same as before:\n${before}\n---\n${after}`);
check(!/\[-|\{\+|pending/i.test(after), `no pending change: ${after}`);
finish();
