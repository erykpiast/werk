import { check, finish, need, project } from "./hs-lib.ts";

const p = project();
p.card("p", ["--body", "Charge per seat.\n\nSecond block text."]);
const before = p.show("p");
const ops = JSON.stringify([
	{ tag: "elaborated", old: "Charge per seat.", new: "Charge per seat, billed monthly." },
	{ tag: "removed", old: "Second block text." },
]);
need(p.werk("propose", "p", "--ops", ops).code === 0, "an agent proposes the change");
const shown = p.show("p");
const first = shown.split("\n").find((l) => l.startsWith("Charge per")) ?? "";
check(/\[-.+-\]/.test(first) && /\{\+.+\+\}/.test(first), `the first block shows old words in [- -] and new words in {+ +}:\n${shown}`);
check(shown.includes("[-Second block text.-]"), `the second block shows fully inside [- -]:\n${shown}`);
check((shown.match(/Charge per/g) ?? []).length === 1 && (shown.match(/Second block text\./g) ?? []).length === 1, `the old body and the new body are not two copies:\n${shown}`);
const d = p.werk("discard", "p");
check(d.code === 0, `discard works: ${d.all}`);
const after = p.show("p");
check(after === before, `title, why and body are the same as before:\n${before}\n---\n${after}`);
check(!/pending change/.test(after), "no pending change shows");
finish();
