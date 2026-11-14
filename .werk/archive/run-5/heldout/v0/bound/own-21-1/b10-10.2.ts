import { check, finish, project } from "./b10-lib.ts";
const p = project();
p.decided("Q", ["--body", "Block one.\n\nBlock two.\n\nBlock three."]);
const before = p.show("Q");
const r = p.werk("propose", "Q", "--sentence", "Drop the third", "--ops", JSON.stringify([
	{ tag: "kept", old: "Block one." },
	{ tag: "kept", old: "Block two." },
]));
check(r.code === 1, `exit 1, got ${r.code}: ${r.all}`);
check(r.all.includes("Block three."), `names the block at risk: ${r.all}`);
const after = p.show("Q");
check(!/\[-|\{\+|pending/i.test(after), `no pending change: ${after}`);
check(after === before, `Q unchanged:\n${before}\n---\n${after}`);
finish();
