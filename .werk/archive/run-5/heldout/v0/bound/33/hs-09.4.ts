import { check, finish, need, project } from "./hs-lib.ts";
import { amend } from "./hs-lib09.ts";

const p = project();
p.decided("a");
p.decided("b", [{ to: "a", why: "B needs A." }]);
p.decided("c", [{ to: "b", why: "C needs B." }]);
// The amend of B comes first: a decided card whose basis A is open cannot be amended, so the state "A reopened, B amended" is reached in this order.
amend(p, "b", "B has a new sentence.");
need(p.werk("reopen", "a", "--reason", "rejected", "--why", "Seats are rejected").code === 0, "reopen A as rejected with --why");
const st = p.werk("stale").out;
const lines = st.split("\n");
const bAt = lines.findIndex((l) => /^stale b\b/.test(l));
const cAt = lines.findIndex((l) => /^stale c\b/.test(l));
check(bAt >= 0 && cAt >= 0 && bAt < cAt, `B is listed before C:\n${st}`);
check(/^stale b {2}Title of b/m.test(st), `an entry shows the kind, the id and the title:\n${st}`);
check(/from #\w+, \w+, \d{4}-\d\d-\d\d/.test(st) && /from #a, rejected/.test(st) && /from #b, amended/.test(st), `an entry shows the origin, the reason and the date:\n${st}`);
check(p.show("b").includes("Seats are rejected"), `the card B shows the reason typed after --why:\n${p.show("b")}`);
const r = p.werk("rederive", "c", "--confirm", "b");
check(r.code !== 0 && /stale/.test(r.all), `the confirm of C fails because B is still stale: ${r.code} ${r.all}`);
check(/stale/i.test(p.show("c")), "C keeps its stale mark");
check(p.werk("status", "a", "decided").code === 0, "decide A again");
check(p.werk("rederive", "b", "--confirm", "a").code === 0, "confirm B with A");
check(p.werk("rederive", "c", "--confirm", "b").code === 0, "confirm C with B");
const end = p.werk("stale");
check(/nothing is marked/.test(end.all), `werk stale says nothing is marked: ${end.all}`);
finish();
