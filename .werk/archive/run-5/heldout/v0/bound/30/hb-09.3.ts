import { check, finish, need, project } from "./hb-lib.ts";
import { amend, decided } from "./hb-rev.ts";

const p = project();
decided(p, "a");
decided(p, "d");
decided(p, "b", "a");
// c depends on b and d, each link with a reason.
decided(p, "c", "b", "d");
const m = amend(p, "b", "A new sentence for b");
need(m.ok, `amend b and accept it: ${m.why}`);
const c = p.show("c");
check(/stale/i.test(c) && /amended/.test(c) && c.includes("A new sentence for b"), `c reads stale with the trace amended and the new sentence:\n${c}`);
const r = p.werk("rederive", "c", "--confirm", "b");
check(r.code !== 0, "the short confirm is refused");
check(r.err.includes("c -> d: c takes d"), `the refusal names the link c to d with its reason: ${r.err}`);
const cmd = r.err.split("\n").find((l) => /werk rederive c --confirm/.test(l));
check(!!cmd && /\bb\b/.test(cmd) && /\bd\b/.test(cmd), `the refusal prints the full command: ${r.err}`);
if (cmd) {
	const args = cmd.trim().replace(/^.*?werk /, "").split(/\s+/);
	check(p.werk(...args).code === 0, `the printed command runs: ${cmd}`);
}
check(!/STALE/.test(p.show("c")), "c has no stale mark");
check(/nothing is marked/.test(p.werk("stale").out), `stale says nothing is marked:\n${p.werk("stale").out}`);
finish();
