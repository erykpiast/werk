import { add, check, finish, lines, project } from "./hd-lib-D.ts";
const p = project();
add(p, "cps");
const n = lines(p).length;
const r = p.werk("accept", "cps");
check(r.code === 1, `exit 1, got ${r.code}: ${r.all}`);
check(/ghost/.test(p.show("cps").split("\n")[0]), "cps is still a ghost");
check(lines(p).length === n, "the map log got a new event");
finish();
