import { check, finish, need, project } from "./t-lib.ts";
const p = project();
need(p.werk("add", "p", "--title", "Title P", "--why", "Why P", "--body", "First block here.\n\nSecond block here.").code === 0, "add p");
need(p.werk("accept", "p", "--actor", "you").code === 0, "accept p");
const before = p.show("p");
const ops = JSON.stringify([
	{ tag: "elaborated", old: "First block here.", new: "First block here, with more words." },
	{ tag: "removed", old: "Second block here." },
]);
const pr = p.werk("propose", "p", "--ops", ops);
need(pr.code === 0, `propose p: ${pr.err}`);
const shown = p.show("p");
const firstLine = shown.split("\n").find((l) => l.startsWith("First block")) ?? "";
check(/\[-[^\]]*-\]/.test(firstLine) && /\{\+[^}]*more words[^}]*\+\}/.test(firstLine), `the first block shows old words in [- -] and new words in {+ +}:\n${shown}`);
check(shown.includes("[-Second block here.-]"), `the second block is fully inside [- -]:\n${shown}`);
check(!shown.includes("First block here.\n\nSecond block here.") && (shown.match(/Second block here/g) ?? []).length === 1, `the old body and the new body are not two copies:\n${shown}`);
need(p.werk("discard", "p").code === 0, "discard p");
const after = p.show("p");
check(!/pending change/.test(after), `no pending change shows:\n${after}`);
check(after === before, `p is the same as before the proposal:\n${before}\n---\n${after}`);
finish();
