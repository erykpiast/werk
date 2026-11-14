import { add, check, logLines, project, show, werk, must } from "./z-lib.ts";
const d = project();
add(d, "p");
const before = logLines(d).length;
const r = werk(d, ["edit", "p", "--unchallenged"]);
check(r.code !== 0 && /--unchallenged "<why>"/.test(r.out), "bare flag refused with form: " + r.out);
check(logLines(d).length === before, "log grew");
must(d, ["edit", "p", "--unchallenged", "No other option was weighed."]);
check(show(d, "p").includes("No other option was weighed."), "reason shown: " + show(d, "p"));
