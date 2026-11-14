import { check, finish, project, real, run, events } from "./bb-C-lib.ts";
const p = project();
real(p, "a"); real(p, "a1", ["--parent", "a"]); real(p, "b1");
run(p, "link", "a1", "b1", "--type", "depends_on", "--why", "A1 needs B1.");
check(/depends_on -> b1/.test(p.show("a1")), "link listed before unlink");
run(p, "unlink", "a1", "b1", "--type", "depends_on");
check(!/-> b1/.test(p.show("a1")), `a1 still lists b1: ${p.show("a1")}`);
check(events(p).some((e) => e.type === "linked" && e.from === "a1" && e.to === "b1"), "earlier link event gone");
finish();
