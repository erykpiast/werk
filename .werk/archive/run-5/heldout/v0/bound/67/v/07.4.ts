import { done, first, ghost, logLines, ok, project, show, werk } from "./lib-g3.ts";
const p = project();
ghost(p, "seat", "what");
const before = logLines(p).length;
const r = werk(p, ["accept", "seat"]);
ok(r.code === 1, `exit 1, got ${r.code} ${r.all}`);
ok(/ghost/.test(first(show(p, "seat").out)), "seat is still a ghost");
ok(logLines(p).length === before, "the map has new events");
done();
