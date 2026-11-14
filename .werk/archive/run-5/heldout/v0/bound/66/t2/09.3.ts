import { amend, check, decided, finish, project } from "./lib-C.ts";
const p = project();
decided(p, "a");
decided(p, "d");
decided(p, "b", "a");
decided(p, "c", "b", "d");
amend(p, "b", "A new sentence for b");
const c = p.show("c");
check(/stale/i.test(c) && /amended/.test(c) && c.includes("A new sentence for b"), `c reads stale, trace amended with the sentence:\n${c}`);
const r = p.werk("rederive", "c", "--confirm", "b");
check(r.code !== 0, `short confirm is refused, got ${r.code}: ${r.out}`);
check(r.err.includes("c -> d: c takes d"), `refusal names the link c to d with its reason: ${r.err}`);
const cmd = r.err.split("\n").find((l) => /werk rederive c --confirm/.test(l));
check(!!cmd && /\bb\b/.test(cmd) && /\bd\b/.test(cmd), `refusal prints the full command: ${r.err}`);
if (cmd) {
	const args = cmd.trim().replace(/^.*?werk /, "").split(/\s+/);
	const x = p.werk(...args);
	check(x.code === 0, `the printed command runs: ${cmd}: ${x.err}`);
}
check(!/STALE/.test(p.show("c")), `c has no stale mark:\n${p.show("c")}`);
const z = p.werk("stale").out;
check(/nothing is marked/.test(z), `stale says nothing is marked:\n${z}`);
finish();
