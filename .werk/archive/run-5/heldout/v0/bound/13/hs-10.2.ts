import { check, finish, project } from "./hs-lib.ts";

const p = project();
p.decided("q", [], ["--body", "One.\n\nTwo.\n\nThree."]);
const before = p.show("q");
const ops = JSON.stringify([
	{ tag: "kept", old: "One." },
	{ tag: "elaborated", old: "Two.", new: "Two, more." },
]);
const r = p.werk("propose", "q", "--ops", ops);
check(r.code === 1, `the command exits with code 1 (got ${r.code}): ${r.all}`);
check(/at risk: Three\./.test(r.all), `the output prints the third block as the block at risk:\n${r.all}`);
const after = p.show("q");
check(!/pending change/.test(after), `Q shows no pending change:\n${after}`);
check(after === before, `the body of Q is unchanged:\n${before}\n---\n${after}`);
finish();
