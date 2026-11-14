// A check whose tool is missing is red with check infrastructure. `werk build` does not exist in this checkout.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { check, finish, need, plannedTicket, project, repo, tmp } from "./bind-lib.ts";
import { foldPipelineLog } from "../src/pipelog/fold.ts";

const p = project();
plannedTicket(p, "v0/01");
need(p.werk("target", repo(tmp(), "target-repo")).code === 0, "set a target");
const b = p.werk("build", "v0/01");
check(b.code === 0 || b.code === 1, `werk build runs and ends: exit ${b.code}: ${b.err}`);
const log = join(dirname(p.mapLog), "pipeline.jsonl");
const f = foldPipelineLog(existsSync(log) ? readFileSync(log, "utf8") : "");
const checks = f.steps.filter((s) => s.kind === "check");
check(checks.length === 1, `the check runs once: ${checks.length}`);
const e = checks[0]?.ended;
check(e?.gate?.kind === "check", "the ended event names the check as the gate");
check(e?.cause === "check_infrastructure", `the cause is check_infrastructure: ${e?.cause}`);
check(e?.result === "red", "the pass is red");
finish();
