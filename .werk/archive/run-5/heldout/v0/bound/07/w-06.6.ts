import { accept, add, check, logLines, must, project, show } from "./w-lib.ts";
const d = project();
add(d, "a"); add(d, "a1", [], "a"); add(d, "b");
for (const id of ["a", "a1", "b"]) accept(d, id);
must(d, ["link", "a1", "b", "--type", "depends_on", "--why", "A1 uses B."]);
must(d, ["unlink", "a1", "b", "--type", "depends_on"]);
check(!/\bb\b/.test(show(d, "a1").split("links:")[1] ?? ""), "link to b still listed: " + show(d, "a1"));
check(logLines(d).some((l) => JSON.parse(l).type === "linked"), "linked event gone from the log");
