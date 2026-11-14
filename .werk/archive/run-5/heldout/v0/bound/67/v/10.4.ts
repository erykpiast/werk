import { card, done, ok, project, run, show } from "./lib-g4.ts";

const p = project();
card(p, "p", ["--body", "Charge per seat."]);
// The real block is covered by a removal, so the only quote that matches no block is the elaborated one.
const ops = JSON.stringify([
	{ tag: "removed", old: "Charge per seat." },
	{ tag: "elaborated", old: "Charge per user.", new: "Charge per active seat." },
]);
run(p, ["propose", "p", "--ops", ops]);
const shown = show(p, "p");
ok(shown.includes("[-Charge per seat.-]"), `the real block shows as removed:\n${shown}`);
ok(shown.includes("{+Charge per active seat.+}"), `the new text shows as added:\n${shown}`);
ok(!/Charge per (\[-|\{\+)/.test(shown), `the new text is not shown as an elaboration of the real block:\n${shown}`);
done();
