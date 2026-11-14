import { amend, decided, done, ok, project, run, show, werk } from "./lib-g4.ts";

const p = project();
decided(p, "a");
decided(p, "b", [{ to: "a", why: "B reads A." }]);
decided(p, "c", [{ to: "b", why: "C reads B." }]);
// The amend of B comes first: the product refuses to amend a card whose basis is reopened.
amend(p, "b", "B changes its words.");
run(p, ["reopen", "a", "--reason", "rejected", "--why", "Seats were dropped"]);
const st = werk(p, ["stale"]).all;
const ib = st.search(/stale b/);
const ic = st.search(/stale c/);
ok(ib >= 0 && ic >= 0 && ib < ic, `B is listed before C:\n${st}`);
ok(/stale b\s+Title of b/.test(st) && /stale c\s+Title of c/.test(st), `entries show kind, id and title:\n${st}`);
ok(/from #?a, rejected, \d{4}-\d\d-\d\d/.test(st), `entry shows origin, reason and date:\n${st}`);

const r = werk(p, ["rederive", "c", "--confirm", "b"]);
ok(r.code !== 0, `confirming C while B is stale fails (exit ${r.code}): ${r.all}`);
ok(/stale/i.test(show(p, "c")), `C keeps its stale mark:\n${show(p, "c")}`);

run(p, ["status", "a", "decided"]);
run(p, ["rederive", "b", "--confirm", "a"]);
run(p, ["rederive", "c", "--confirm", "b"]);
const end = werk(p, ["stale"]).all;
ok(/nothing is marked/.test(end), `stale says nothing is marked: ${end}`);
done();
