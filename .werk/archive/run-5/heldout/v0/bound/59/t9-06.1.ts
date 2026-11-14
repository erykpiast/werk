import { done, logLines, ok, project, run, werk } from "./t9-lib.ts";
import { real, show } from "./t9-libB.ts";

const p = project();
real(p, "a"); real(p, "a1", "a"); real(p, "b"); real(p, "b1", "b");
const before = logLines(p).length;
const r = werk(p, ["link", "a1", "b1", "--type", "depends_on"]);
ok(r.code === 1, `no why exits 1, got ${r.code}`);
ok(/depends_on link needs a why/.test(r.all), `says a depends_on link needs a why: ${r.all}`);
ok(logLines(p).length === before, "the log has no new event");
const w1 = "A1 places its labels on the grid that B1 defines.";
const w2 = "A1 reuses the grid spacing that B1 defines.";
run(p, ["link", "a1", "b1", "--type", "depends_on", "--why", w1]);
run(p, ["link", "a1", "b1", "--type", "depends_on", "--why", w2]);
const s = show(p, "a1");
ok(/depends_on -> b1/.test(s) && s.includes(w2), `a1 lists b1 with the new reason:\n${s}`);
ok(!s.includes(w1), `the first reason does not appear:\n${s}`);
done();
