import { done, ok, project, run, werk } from "./t9-lib.ts";
import { header, shown } from "./t9c-lib.ts";
const p = project();
run(p, ["add", "q", "--title", "Q", "--why", "w", "--body", "B", "--who", "you"]);
run(p, ["add", "q:o", "--kind", "option", "--title", "O", "--why_not", "no"]);
run(p, ["link", "q:o", "q", "--type", "alternative_to"]);
run(p, ["kill", "q", "--form", "revisit"]);
run(p, ["accept", "q", "--actor", "you"]);
run(p, ["status", "q", "decided"]);
// Two ways to take the option away: unlink it, and remove it.
const u = werk(p, ["unlink", "q:o", "q", "--type", "alternative_to", "--actor", "you"]);
ok(u.code !== 0 && /option/i.test(u.all), `unlink of the option is refused and says q would have no option: ${u.code} ${u.all}`);
ok(/alternative_to <- q:o/.test(shown(p, "q")), "q still has O after the unlink");
const rm = werk(p, ["remove", "q:o", "--actor", "you"]);
ok(rm.code !== 0 && /option/i.test(rm.all), `remove of the option is refused and says q would have no option: ${rm.code} ${rm.all}`);
ok(/alternative_to <- q:o/.test(shown(p, "q")), `q still has O after the removal: ${shown(p, "q")}`);
// A decided card with no kill criterion: the top card `how`.
const before = shown(p, "how");
ok(/decided/.test(header(p, "how")) && !/kill criteria/.test(before), "how is decided and has no kill criterion");
run(p, ["propose", "how", "--title", "New how"]);
const a = werk(p, ["accept", "how", "--actor", "you"]);
ok(a.code !== 0 && /kill/i.test(a.all), `accept is refused and names the kill criterion: ${a.all}`);
const after = shown(p, "how");
ok(after.includes("How we build it") && /decided/.test(header(p, "how")), "how keeps its old title and stays decided");
done();
