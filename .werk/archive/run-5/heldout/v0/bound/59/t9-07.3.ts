import { done, ok, project, run, werk } from "./t9-lib.ts";
import { ghost, real, show } from "./t9-libB.ts";

const p = project();
real(p, "pricing");
run(p, ["add", "market-report", "--kind", "source", "--title", "Market report", "--url", "https://example.com/m"]);
run(p, ["link", "pricing", "market-report", "--type", "supported_by"]);
run(p, ["accept", "market-report", "--actor", "you"]);
const isGhost = (id: string) => /ghost/.test(show(p, id).split("\n")[0] ?? "");
ok(!isGhost("market-report"), "market-report is real before the proposal");
ghost(p, "charge-per-seat", "pricing");
run(p, ["link", "charge-per-seat", "market-report", "--type", "supported_by"]);
const d = werk(p, ["discard", "charge-per-seat", "--actor", "you"]);
ok(d.code === 0, `discard succeeds: ${d.all}`);
ok(werk(p, ["show", "charge-per-seat"]).code !== 0, "charge-per-seat left the map");
ok(!isGhost("pricing") && !isGhost("market-report"), "pricing and market-report are still real");
ok(/supported_by -> market-report/.test(show(p, "pricing")), `pricing still shows market-report as its proof:\n${show(p, "pricing")}`);
done();
