import { done, ok, project, run, werk } from "./t9-lib.ts";
import { real, show } from "./t9-libB.ts";

const p = project();
real(p, "a"); real(p, "a1", "a"); real(p, "b1"); // b1 is a root-level card, under what
run(p, ["link", "a1", "b1", "--type", "depends_on", "--why", "because"]);
const m = werk(p, ["move", "a1", "--parent", "b1"]);
ok(m.code === 0, `move succeeds: ${m.all}`);
const s = show(p, "a1");
ok(/parent: b1/.test(s) && /refines -> b1/.test(s), `a1 sits under b1:\n${s}`);
ok(!/depends_on -> b1/.test(s), `a1 lists no depends_on link to b1:\n${s}`);
done();
