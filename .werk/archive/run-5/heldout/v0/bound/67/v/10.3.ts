import { card, done, ok, project, run, show, werk } from "./lib-g4.ts";

const p = project();
card(p, "p", ["--body", "Charge per seat.\n\nSecond block text."]);
const before = show(p, "p");
const ops = JSON.stringify([
	{ tag: "elaborated", old: "Charge per seat.", new: "Charge per seat, billed monthly." },
	{ tag: "removed", old: "Second block text." },
]);
run(p, ["propose", "p", "--ops", ops]);
const shown = show(p, "p");
const first = shown.split("\n").find((l) => l.startsWith("Charge per")) ?? "";
ok(/\[-.+-\]/.test(first) && /\{\+.+\+\}/.test(first), `first block shows [- -] and {+ +}:\n${shown}`);
ok(shown.includes("[-Second block text.-]"), `second block is fully inside [- -]:\n${shown}`);
ok((shown.match(/Charge per/g) ?? []).length === 1, `the first block prints once, not as two copies:\n${shown}`);
ok((shown.match(/Second block text\./g) ?? []).length === 1, `the second block prints once:\n${shown}`);
const d = werk(p, ["discard", "p"]);
ok(d.code === 0, `discard works: ${d.all}`);
const after = show(p, "p");
ok(after === before, `P is the same as before:\n${before}\n---\n${after}`);
done();
