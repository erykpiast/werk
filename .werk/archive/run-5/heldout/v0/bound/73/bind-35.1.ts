// A build writes the pipeline log beside the map. `werk build` does not exist in this checkout.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { check, finish, need, plannedTicket, project, repo, tmp } from "./bind-lib.ts";
import { foldPipelineLog } from "../src/pipelog/fold.ts";

const p = project();
plannedTicket(p, "v0/01");
need(p.werk("target", repo(tmp(), "target-repo")).code === 0, "set a target");
const b = p.werk("build", "v0/01");
check(b.code === 0, `werk build runs and ends: exit ${b.code}: ${b.err}`);
const log = join(dirname(p.mapLog), "pipeline.jsonl");
need(existsSync(log), "the build wrote a pipeline log");
const text = readFileSync(log, "utf8");
const f = foldPipelineLog(text);
check(f.steps.length > 0 && f.steps.every((s) => s.ended), "each step shows a started and an ended event");
check(new Set(f.steps.map((s) => s.run)).size === 1, "all events show the same run id");
check(f.steps.every((s) => s.ended && typeof s.ended.wallMs === "number" && s.ended.result), "each ended event has wall time and result");
check(f.steps.some((s) => s.ended?.cost?.tokens), "an ended event shows the cost with its token breakdown");
const order = text.split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.type === "started").map((e) => e.step);
check(JSON.stringify(order) === JSON.stringify(f.steps.map((s) => s.step)), "steps are listed in the order they ran");
finish();
