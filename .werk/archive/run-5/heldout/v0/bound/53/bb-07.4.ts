import { add, all, check, finish, lines, project } from "./bb-C-lib.ts";
const p = project();
add(p, "charge");
const before = lines(p);
const r = p.werk("accept", "charge");
check(r.code === 1, `accept without --actor you exits 1, got ${r.code}: ${all(r)}`);
check(/ghost/.test(p.show("charge").split("\n")[0] ?? ""), "charge still a ghost");
check(lines(p) === before, "the map has new events");
finish();
