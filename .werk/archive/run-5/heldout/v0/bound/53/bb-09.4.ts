import { check, finish, need, project } from "./bb-D-lib.ts";

const p = project();
p.decided("a");
p.decided("b", [{ to: "a", why: "B needs A." }]);
p.decided("c", [{ to: "b", why: "C needs B." }]);
// A decided card whose basis is open cannot be amended, so amend B first, then reopen A.
p.amend("b", "B has a new sentence.");
need(p.run("reopen", "a", "--reason", "rejected", "--why", "Seats are rejected").code === 0, "reopen A as rejected with --why");
const st = p.run("stale").out;
const lines = st.split("\n");
const bAt = lines.findIndex((l) => /^stale b\b/.test(l));
const cAt = lines.findIndex((l) => /^stale c\b/.test(l));
check(bAt >= 0 && cAt >= 0 && bAt < cAt, `B listed before C:\n${st}`);
check(/^stale b {2}Title of b/m.test(st), `entry shows kind, id, title:\n${st}`);
check(/from #a, rejected, \d{4}-\d\d-\d\d/.test(st) && /from #b, amended, \d{4}-\d\d-\d\d/.test(st), `entry shows origin, reason, date:\n${st}`);
check(p.show("b").includes("Seats are rejected"), `B shows the text typed after --why:\n${p.show("b")}`);
const r = p.run("rederive", "c", "--confirm", "b");
check(r.code !== 0 && /stale/.test(r.all), `confirm C fails, B still stale: ${r.code} ${r.all}`);
check(/stale/i.test(p.show("c")), "C keeps its stale mark");
check(p.run("status", "a", "decided").code === 0, "decide A again");
check(p.run("rederive", "b", "--confirm", "a").code === 0, "confirm B with A");
check(p.run("rederive", "c", "--confirm", "b").code === 0, "confirm C with B");
check(/nothing is marked/.test(p.all("stale")), `stale says nothing marked:\n${p.all("stale")}`);
finish();
