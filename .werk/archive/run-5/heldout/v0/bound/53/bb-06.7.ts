import { check, finish, project, real, run } from "./bb-C-lib.ts";
const p = project();
real(p, "a"); real(p, "a1", ["--parent", "a"]); real(p, "b1");
run(p, "link", "a1", "b1", "--type", "depends_on", "--why", "A1 needs B1.");
run(p, "move", "a1", "--parent", "b1");
const s = p.show("a1");
check(/parent: b1/.test(s), `a1 sits under b1: ${s}`);
check(!/depends_on/.test(s), `depends_on still listed: ${s}`);
finish();
