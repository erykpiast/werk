import { check, finish, me, need, project } from "./hd-lib-F.ts";
const p = project();
p.decided("Pricing");
const mk = (id: string, who: string) => {
	need(p.werk("add", id, "--title", id, "--parent", "Pricing", "--who", who).code === 0, "add " + id);
	need(me(p, "accept", id).code === 0, "accept " + id);
};
mk("C1", "you");
need(me(p, "edit", "C1", "--unchallenged", "nobody objected to this").code === 0, "waiver on C1");
mk("C2", "me");
for (const id of ["C1", "C2"]) {
	need(p.werk("kill", id, "--form", "revisit").code === 0, "kill " + id);
	const s = p.werk("status", id, "decided");
	need(s.code === 0, "decide " + id + ": " + s.all);
}
const head = (id: string) => (p.show(id).split("\n").find((l) => l.startsWith("rollup:")) ?? "");
let l = head("Pricing");
check(/; 1 unchallenged$/.test(l), "unchallenged count of 1: " + l);
check(/3 cards, 3 decided/.test(l), "status counts sum to cards (unchallenged not part): " + l);
const c = p.werk("propose", "C2", "--who", "you", "--unchallenged", "we waive the option for this");
need(c.code === 0, "propose change: " + c.all);
const a = me(p, "accept", "C2");
need(a.code === 0, "accept change: " + a.all);
l = head("Pricing");
check(/; 2 unchallenged$/.test(l), "unchallenged count of 2: " + l);
check(/3 cards, 3 decided/.test(l), "status counts still sum to cards: " + l);
finish();
