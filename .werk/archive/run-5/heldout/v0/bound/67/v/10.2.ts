import { decided, done, ok, project, run, show, werk } from "./lib-g4.ts";

const p = project();
decided(p, "q", [], ["--body", "One.\n\nTwo.\n\nThree."]);
const before = show(p, "q");
const ops = JSON.stringify([
	{ tag: "kept", old: "One." },
	{ tag: "kept", old: "Two." },
]);
const r = werk(p, ["propose", "q", "--ops", ops, "--sentence", "Nothing changes."]);
ok(r.code === 1, `propose exits 1, got ${r.code}: ${r.all}`);
ok(/Three\./.test(r.all), `output prints the third block as at risk:\n${r.all}`);
ok(!/pending/i.test(show(p, "q")), `Q shows no pending change:\n${show(p, "q")}`);
ok(show(p, "q") === before, "the body of Q is unchanged");
done();
