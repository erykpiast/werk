import { check, finish, need, project } from "./zb-lib.ts";
const p = project();
p.decided("Q", ["--parent", "what", "--body", "Block one.\n\nBlock two.\n\nBlock three."]);
const before = p.show("Q");
need(before.includes("Block three."), `Q has its body: ${before}`);
const r = p.werk("propose", "Q", "--why", "Drop the third", "--ops", JSON.stringify([
	{ tag: "elaborated", old: "Block one.", new: "Block one." },
	{ tag: "elaborated", old: "Block two.", new: "Block two." },
]));
check(r.code === 1, `exit 1, got ${r.code}: ${r.all}`);
check(r.all.includes("Block three."), `names the block at risk: ${r.all}`);
const after = p.show("Q");
check(!/\[-|\{\+|pending/i.test(after), `no pending change: ${after}`);
check(after === before, `Q unchanged:\n${before}\n---\n${after}`);
finish();
