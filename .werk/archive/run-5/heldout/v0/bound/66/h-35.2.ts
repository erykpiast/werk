// A build and its first write hide the detail folders from git. `werk build` does not exist in this checkout.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { check, finish, git, need, plannedTicket, project, repo, tmp } from "./bind-lib.ts";

const p = project();
plannedTicket(p, "v0/01");
need(p.werk("target", repo(tmp(), "target-repo")).code === 0, "set a target");
check(p.werk("build", "v0/01").code === 0, "the first build runs");
const status = git(p.dir, "status", "--porcelain", "-uall");
check(/pipeline\.jsonl/.test(status), `the pipeline log shows as a new file:\n${status}`);
check(!/transcripts\//.test(status) && !/checks\//.test(status), `transcript and check output do not show:\n${status}`);
const ignore = join(dirname(p.mapLog), ".gitignore");
const rules = () => (existsSync(ignore) ? readFileSync(ignore, "utf8") : "").split("\n").map((l) => l.trim());
check(rules().includes("transcripts/") && rules().includes("checks/"), "the ignore rules name both detail folders");
check(p.werk("build", "v0/01").code === 0, "the second build runs");
check(rules().filter((r) => r === "transcripts/").length === 1 && rules().filter((r) => r === "checks/").length === 1, "each folder is named one time");
finish();
