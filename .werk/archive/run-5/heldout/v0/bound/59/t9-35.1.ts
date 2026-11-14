import { readFileSync } from "node:fs";
import { join } from "node:path";
import { foldPipelineLog } from "../src/pipelog/fold.ts";
import { done, ok, project, run, werk } from "./t9-lib.ts";
import { planned, repo, seedBoard } from "./t9-f-lib.ts";
// The build operation belongs to v0/42; this test fails until `werk build` exists.
const p = project();
seedBoard(p, [planned("app/01")]);
run(p, ["target", repo()]);
const r = werk(p, ["build", "app/01"]);
ok(r.code === 0, `the build runs and ends: ${r.code} ${r.all.slice(0, 300)}`);
let text = "";
try {
	text = readFileSync(join(p.dir, ".werk/pipeline.jsonl"), "utf8");
} catch {}
const { steps } = foldPipelineLog(text);
ok(steps.length > 0, "the pipeline log has steps");
ok(steps.every((s) => s.ended !== undefined), "each step shows a started and an ended event");
ok(new Set(steps.map((s) => s.run)).size === 1, "all events show the same run id");
ok(steps.every((s) => s.ended && typeof s.ended.wallMs === "number" && s.ended.result), "each ended event shows wall time and result");
ok(steps.filter((s) => ["session", "grader", "reviewer"].includes(s.kind)).every((s) => s.cost?.tokens), "each agent step shows cost with tokens");
const at = steps.map((s) => s.startedAt);
ok(JSON.stringify(at) === JSON.stringify([...at].sort()), "steps are in the order they ran");
done();
