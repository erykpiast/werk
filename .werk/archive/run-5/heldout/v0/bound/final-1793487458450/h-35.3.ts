// The ended events name the detail files. `werk build` does not exist in this checkout.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { check, finish, need, plannedTicket, project, repo, tmp } from "./bind-lib.ts";
import { foldPipelineLog } from "../src/pipelog/fold.ts";

const p = project();
plannedTicket(p, "v0/01");
need(p.werk("target", repo(tmp(), "target-repo")).code === 0, "set a target");
check(p.werk("build", "v0/01").code === 0, "the build runs");
const dir = dirname(p.mapLog);
const f = foldPipelineLog(existsSync(join(dir, "pipeline.jsonl")) ? readFileSync(join(dir, "pipeline.jsonl"), "utf8") : "");
const session = f.steps.find((s) => s.kind === "session")?.ended;
check(session?.file && existsSync(join(dir, session.file)) && readFileSync(join(dir, session.file), "utf8").length > 0, "the session event names a transcript file that has the transcript");
const chk = f.steps.find((s) => s.kind === "check")?.ended;
check(chk?.file && existsSync(join(dir, chk.file)), "the check event names the check output file");
check(chk && typeof chk.exitCode === "number" && typeof chk.wallMs === "number", "the check event shows the exit code and the time");
check(chk && Object.keys(chk).every((k) => ["type", "step", "at", "wallMs", "result", "exitCode", "file", "gate", "cause"].includes(k)), "the check event holds no output");
finish();
