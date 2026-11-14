import { done, logLines, ok, project, werk } from "./t9-lib.ts";
import { ghost, show } from "./t9-libB.ts";

const p = project();
ghost(p, "charge-per-seat", "what");
const before = logLines(p).length;
for (const args of [["accept", "charge-per-seat"], ["accept", "charge-per-seat", "--actor", "agent"]]) {
	const r = werk(p, args);
	ok(r.code === 1, `werk ${args.join(" ")} exits 1, got ${r.code}: ${r.all}`);
}
ok(/ghost/.test(show(p, "charge-per-seat").split("\n")[0] ?? ""), "the card is still a ghost");
ok(logLines(p).length === before, "the map has no new events");
done();
