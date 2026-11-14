import { check, must, project, real, show } from "./w-lib.ts";
const d = project();
real(d, "a1");
real(d, "b1");
must(d, ["link", "a1", "b1", "--type", "depends_on", "--why", "because"]);
must(d, ["move", "a1", "--parent", "b1"]);
const s = show(d, "a1");
check(/b1/.test(s), "a1 sits under b1: " + s);
check(!/depends_on/.test(s), "a1 lists no depends_on link: " + s);
