import { check, finish, project } from "./hb-lib.ts";
import { decided, today } from "./hb-rev.ts";

const p = project();
decided(p, "a");
decided(p, "b", "a");
decided(p, "c", "b");
decided(p, "k");
check(p.werk("link", "k", "b", "--type", "refines", "--why", "k refines b").code === 0, "k refines b");
check(p.werk("reopen", "a", "--why", "Charging moves to usage").code === 0, "reopen a with no reason");
const b = p.show("b");
check(/stale/i.test(b), `b reads stale:\n${b}`);
check(b.includes(`STALE from #a, invalidated, ${today()}`), `trace: from a, invalidated, today:\n${b}`);
check(b.includes("Charging moves to usage"), "trace has the why text");
check(b.includes("b -> a: b takes a"), "trace has the reason on the link from b to a");
for (const id of ["c", "k"]) {
	const s = p.show(id);
	check(!/mark:|STALE|PAUSED/.test(s), `${id} carries no mark:\n${s}`);
}
check(p.werk("add", "n", "--title", "N", "--who", "me").code === 0, "add n");
check(p.werk("accept", "n", "--actor", "you").code === 0, "accept n");
check(p.werk("link", "n", "a", "--type", "depends_on", "--why", "n takes a").code === 0, "n depends on a");
const n = p.show("n");
// "waiting" is the card's own word for a basis that is open; it is not a stale or paused mark.
check(!/mark: (stale|paused|postponed)|STALE|PAUSED/.test(n), `n carries no stale or paused mark:\n${n}`);
const list = p.werk("stale").out;
check(/stale b\b/.test(list), `stale lists b as stale:\n${list}`);
check(/waiting n\b[\s\S]*waits on a/.test(list), `stale lists n as waiting on a:\n${list}`);
p.werk("kill", "n", "--form", "revisit");
const d = p.werk("status", "n", "decided");
check(d.code !== 0, "deciding n fails");
check(/\ba\b/.test(d.err), `the failure names a as the basis n waits on: ${d.err}`);
finish();
