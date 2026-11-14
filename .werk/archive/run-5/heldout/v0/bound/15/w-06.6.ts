import { check, logLines, must, project, real, show } from "./w-lib.ts";
const d = project();
real(d, "a");
real(d, "a1", "a");
real(d, "b1");
must(d, ["link", "a1", "b1", "--type", "depends_on", "--why", "because"]);
must(d, ["unlink", "a1", "b1", "--type", "depends_on"]);
check(!/b1/.test(show(d, "a1").split("\n").filter((l) => /depends_on|link/.test(l)).join("\n")), "a1 lists no link to b1: " + show(d, "a1"));
check(logLines(d).some((l) => l.includes('"linked"') && l.includes("b1")), "log keeps the link event");
