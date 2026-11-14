import { check, finish, need, project } from "./bb-D-lib.ts";

const p = project();
p.card("p", ["--body", "Charge per seat.\n\nSecond block text."]);
const before = p.show("p");
const ops = JSON.stringify([
	{ tag: "elaborated", old: "Charge per seat.", new: "Charge per seat, billed monthly." },
	{ tag: "removed", old: "Second block text." },
]);
need(p.run("propose", "p", "--ops", ops).code === 0, "agent proposes");
const shown = p.show("p");
const first = shown.split("\n").find((l) => l.startsWith("Charge per")) ?? "";
check(/\[-.+-\]/.test(first) && /\{\+.+\+\}/.test(first), `first block has [- -] and {+ +}:\n${shown}`);
check(shown.includes("[-Second block text.-]"), `second block fully in [- -]:\n${shown}`);
check((shown.match(/Charge per/g) ?? []).length === 1 && (shown.match(/Second block text\./g) ?? []).length === 1, `not two copies:\n${shown}`);
const d = p.run("discard", "p");
check(d.code === 0, `discard: ${d.all}`);
const after = p.show("p");
check(after === before, `same as before:\n${before}\n---\n${after}`);
check(!/pending change/.test(after), "no pending change");
finish();
