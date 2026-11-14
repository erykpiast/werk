import { check, finish, project } from "./bb-D-lib.ts";

const p = project();
p.decided("q", [], ["--body", "One.\n\nTwo.\n\nThree."]);
const before = p.show("q");
const ops = JSON.stringify([
	{ tag: "kept", old: "One." },
	{ tag: "elaborated", old: "Two.", new: "Two, more." },
]);
const r = p.run("propose", "q", "--ops", ops);
check(r.code === 1, `exit code 1 (got ${r.code}): ${r.all}`);
check(/at risk: Three\./.test(r.all) || (/at risk/.test(r.all) && r.all.includes("Three.")), `output prints third block as at risk:\n${r.all}`);
const after = p.show("q");
check(!/pending change/.test(after), `no pending change:\n${after}`);
check(after === before, `body unchanged:\n${before}\n---\n${after}`);
finish();
