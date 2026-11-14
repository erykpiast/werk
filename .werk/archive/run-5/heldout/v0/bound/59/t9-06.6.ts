import { done, logLines, ok, project, run, werk } from "./t9-lib.ts";
import { real, show } from "./t9-libB.ts";

const p = project();
real(p, "a"); real(p, "a1", "a"); real(p, "b1");
run(p, ["link", "a1", "b1", "--type", "depends_on", "--why", "because"]);
ok(/depends_on -> b1/.test(show(p, "a1")), "a1 depends on b1 first");
const u = werk(p, ["unlink", "a1", "b1", "--type", "depends_on"]);
ok(u.code === 0, `unlink succeeds: ${u.all}`);
ok(!/-> b1/.test(show(p, "a1")), `a1 lists no link to b1:\n${show(p, "a1")}`);
ok(logLines(p).some((l) => /"type":"linked"/.test(l) && l.includes('"b1"')), "the log still holds the earlier link event");
done();
