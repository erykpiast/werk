import { amend, decided, done, ok, project, run, show, werk } from "./lib-g4.ts";

const p = project();
decided(p, "d");
decided(p, "a");
decided(p, "b", [{ to: "a", why: "B needs A." }]);
decided(p, "c", [
	{ to: "b", why: "C needs B." },
	{ to: "d", why: "C needs D." },
]);
amend(p, "b", "A brand new sentence.");
const c = show(p, "c");
ok(/stale/i.test(c) && /amended/.test(c) && c.includes("A brand new sentence."), `C reads stale, trace amended with the sentence:\n${c}`);

const r = werk(p, ["rederive", "c", "--confirm", "b"]);
ok(r.code !== 0, `the confirm that leaves out D is refused (exit ${r.code})`);
ok(r.all.includes("C needs D."), `the refusal names the link C to D with its reason:\n${r.all}`);
const printed = r.all
	.split("\n")
	.map((l) => l.trim().replace(/^fix: |^full command: /, ""))
	.find((l) => /^werk rederive c --confirm /.test(l) && /\bb\b/.test(l) && /\bd\b/.test(l));
ok(!!printed, `the refusal prints the full command listing B and D:\n${r.all}`);
if (printed) {
	const again = werk(p, printed.replace(/^werk /, "").split(/\s+/));
	ok(again.code === 0, `the printed command runs: ${again.all}`);
	ok(!/stale/i.test(show(p, "c")), `C has no stale mark:\n${show(p, "c")}`);
	const st = werk(p, ["stale"]).all;
	ok(/nothing is marked/.test(st), `stale says nothing is marked: ${st}`);
}
done();
