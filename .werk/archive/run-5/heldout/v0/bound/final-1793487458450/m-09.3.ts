import { check, finish, need, project } from "./m-lib.ts";
import { amend, decided } from "./m-lib09.ts";
const p = project();
decided(p, "a");
decided(p, "d");
decided(p, "b", [{ to: "a", type: "depends_on" }]);
decided(p, "c", [{ to: "b", type: "depends_on" }, { to: "d", type: "depends_on" }]);
amend(p, "b", "A new sentence for b");
const c = p.show("c");
check(/stale/i.test(c) && /amended/.test(c) && c.includes("A new sentence for b"), `c reads stale, amended, new sentence:\n${c}`);
const r = p.werk("rederive", "c", "--confirm", "b");
check(r.code !== 0, "the short confirm is refused");
check(/c -> d/.test(r.err) && r.err.includes("c takes d"), `refusal names link c to d with its reason: ${r.err}`);
const cmd = r.err.split("\n").find((l) => /werk rederive c --confirm/.test(l));
check(!!cmd && /\bb\b/.test(cmd) && /\bd\b/.test(cmd), `refusal prints the full command: ${r.err}`);
if (cmd) {
	const args = cmd.trim().replace(/^.*?werk /, "").split(/\s+/);
	check(p.werk(...args).code === 0, `the printed command runs: ${cmd}`);
}
check(!/stale/i.test(p.show("c").split("\n").filter((l) => /^mark/i.test(l)).join()), "c has no stale mark");
const s = p.werk("stale");
check(/nothing is marked/.test(s.out), `stale says nothing is marked:\n${s.out}`);
finish();
