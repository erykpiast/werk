import { done, logLines, ok, project, werk } from "./t9-lib.ts";
import { real, show } from "./t9-libB.ts";

const p = project();
real(p, "pp");
const before = logLines(p).length;
const bare = werk(p, ["edit", "pp", "--unchallenged"]);
ok(bare.code === 1, `bare flag refused, exit ${bare.code}`);
ok(/--unchallenged "<why>"/.test(bare.all), `prints the form that takes a reason: ${bare.all}`);
ok(logLines(p).length === before, "the log has no new event");
const r = werk(p, ["edit", "pp", "--unchallenged", "No other option was weighed."]);
ok(r.code === 0, `with a reason it succeeds: ${r.all}`);
ok(show(p, "pp").includes("No other option was weighed."), `show prints the reason:\n${show(p, "pp")}`);
done();
