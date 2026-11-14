import { check, finish } from "./ws-lib35.ts";
import { build, dirname, existsSync, join, pipelineLogPath, readFileSync, ticketProject } from "./ws-lib35.ts";
import { git } from "./ws-cli.ts";

const p = ticketProject();
// no step has ever run, and the ignore rules name neither detail folder
const ignore = join(dirname(pipelineLogPath(p.mapLog)), ".gitignore");
const before = existsSync(ignore) ? readFileSync(ignore, "utf8") : "";
check(!/transcripts|checks/.test(before), "the ignore rules start without the detail folders");
build(p);
const status = git(p.dir, "status", "--porcelain", "--untracked-files=all");
check(/pipeline\.jsonl/.test(status), `the pipeline log shows as a new file: ${status}`);
check(!/transcripts\//.test(status) && !/checks\//.test(status), `the detail files do not show in git status: ${status}`);
const rules = existsSync(ignore) ? readFileSync(ignore, "utf8") : "";
check(/transcripts\/?/.test(rules) && /checks\/?/.test(rules), `the ignore rules name both detail folders: ${rules}`);
build(p);
const again = readFileSync(ignore, "utf8").split("\n").map((l) => l.trim());
for (const f of ["transcripts/", "checks/"]) check(again.filter((l) => l === f || l === `/${f}`).length === 1, `${f} is named once`);
finish();
