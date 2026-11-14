import { check, finish, need, project } from "./hd-lib.ts";
const p = project();
p.decided("A");
p.decided("B", [{ to: "A", why: "B needs A" }]);
p.decided("C", [{ to: "B", why: "C needs B" }]);
// Given: A reopened as rejected, B amended (which marks C stale).
// The product refuses an amend of B while A is open ("B cannot be amended: basis MISSING: waits on A"),
// so the amend runs first and the reopen second; the end state is the one the Given lines name.
need(p.werk("propose", "B", "--title", "B new title", "--sentence", "B changed").code === 0, "propose B");
const acc = p.werk("accept", "B", "--actor", "you");
need(acc.code === 0, `accept B: ${acc.all}`);
const re = p.werk("reopen", "A", "--reason", "rejected", "--why", "Customers refused it");
need(re.code === 0, `reopen A: ${re.all}`);
need(/mark: stale/.test(p.show("C")), "C is stale");
const st = p.werk("stale");
const lines = st.out.split("\n");
const ib = lines.findIndex((l) => /^stale B\b/.test(l));
const ic = lines.findIndex((l) => /^stale C\b/.test(l));
check(ib >= 0 && ic >= 0 && ib < ic, `B listed before C: ${st.out}`);
check(/^stale B\s+B new title/m.test(st.out) && /^stale C\s+Title of C/m.test(st.out), `entries show kind, id and title: ${st.out}`);
check(/from #A, rejected, \d{4}-\d{2}-\d{2}/.test(st.out) && /from #B, amended, \d{4}-\d{2}-\d{2}/.test(st.out), `entries show origin, reason and date: ${st.out}`);
const c1 = p.werk("rederive", "C", "--confirm", "B");
check(c1.code !== 0 && /B/.test(c1.all) && /stale/.test(c1.all), `confirm C fails because B is stale, saw ${c1.code}: ${c1.all}`);
check(/mark: stale/.test(p.show("C")), "C keeps its stale mark");
need(p.werk("status", "A", "decided").code === 0, "decide A again");
const cb = p.werk("rederive", "B", "--confirm", "A");
check(cb.code === 0, `confirm B with A: ${cb.all}`);
const cc = p.werk("rederive", "C", "--confirm", "B");
check(cc.code === 0, `confirm C with B: ${cc.all}`);
check(/nothing is marked/i.test(p.werk("stale").out), "stale says nothing is marked");
finish();
