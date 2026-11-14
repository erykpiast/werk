import { done, ok, logLines, project, ghost, werk, show } from "./q-lib.ts";
const p = project();
ghost(p, "seat", "what");
const before = logLines(p).length;
const r = werk(p, ["accept", "seat"]);
ok(r.code === 1, "accept without --actor you exits 1, got " + r.code + " " + r.all);
ok(/ghost/.test(show(p, "seat").out.split("\n")[0]), "seat is still a ghost");
ok(logLines(p).length === before, "the map has new events");
done();
