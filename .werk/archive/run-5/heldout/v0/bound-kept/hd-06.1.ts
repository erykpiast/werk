import { accept, add, check, finish, lines, ok, project } from "./hd-lib-D.ts";
const p = project();
// Given: A1 and B1 are real cards in different subtrees
for (const id of ["a", "b"]) { add(p, id); accept(p, id); }
add(p, "a1", "--parent", "a"); accept(p, "a1");
add(p, "b1", "--parent", "b"); accept(p, "b1");
let n = lines(p).length;
const r = p.werk("link", "a1", "b1", "--type", "depends_on");
check(r.code === 1, `no why: exit 1, got ${r.code}: ${r.all}`);
check(/depends_on link needs a why/.test(r.all), `message says a depends_on link needs a why: ${r.all}`);
check(lines(p).length === n, "the log has a new event after the refused link");
const w1 = "A1 places its labels on the grid that B1 defines.";
const w2 = "A1 reuses the grid spacing that B1 defines.";
ok(p, "link", "a1", "b1", "--type", "depends_on", "--why", w1);
ok(p, "link", "a1", "b1", "--type", "depends_on", "--why", w2);
const s = p.show("a1");
const dep = s.split("\n").filter((l) => /depends_on/.test(l));
check(dep.length === 1 && /b1/.test(dep[0]), `exactly one depends_on line listing b1: ${s}`);
check(s.includes(w2), `new reason shown: ${s}`);
check(!s.includes(w1), `first reason still shown: ${s}`);
finish();
