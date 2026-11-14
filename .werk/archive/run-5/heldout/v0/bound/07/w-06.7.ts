import { accept, add, check, must, project, show } from "./w-lib.ts";
const d = project();
add(d, "a"); add(d, "a1", [], "a"); add(d, "b");
for (const id of ["a", "a1", "b"]) accept(d, id);
must(d, ["link", "a1", "b", "--type", "depends_on", "--why", "A1 uses B."]);
must(d, ["move", "a1", "--parent", "b"]);
const s = show(d, "a1");
check(/parent: b/.test(s), "A1 sits under B1: " + s);
check(!/depends_on/.test(s), "depends_on still listed: " + s);
