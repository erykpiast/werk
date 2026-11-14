import { done, ok, project, run, werk } from "./t9-lib.ts";
import { isDecided } from "./t9c-lib.ts";
const p = project();
// a decided card D under the root
run(p, ["add", "d", "--title", "Decided", "--who", "me"]);
run(p, ["kill", "d", "--form", "revisit"]);
run(p, ["status", "d", "decided"]);
run(p, ["add", "g", "--title", "Ghost", "--body", "B", "--who", "you"]);
run(p, ["link", "g", "d", "--type", "depends_on", "--why", "g builds on d"]);
run(p, ["add", "g:opt0", "--kind", "option", "--title", "Alt", "--why_not", "worse"]);
run(p, ["link", "g:opt0", "g", "--type", "alternative_to"]);
run(p, ["kill", "g", "--form", "revisit"]);
ok(/ghost/.test(werk(p, ["show", "g"]).out), "g is a ghost");
const r = werk(p, ["status", "g", "decided"]);
ok(r.code === 0, `status exits 0: ${r.all}`);
ok(isDecided(p, "g"), "show says decided: " + werk(p, ["show", "g"]).out);
done();
