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
ok(!/unknown verb/.test(r.all), `the build operation exists: ${r.all.slice(0, 200)}`);
let text = "";
try {
	text = readFileSync(join(p.dir, ".werk/pipeline.jsonl"), "utf8");
} catch {}
const checks = foldPipelineLog(text).steps.filter((s) => s.kind === "check");
ok(checks.length === 1, `the check runs once: ${checks.length}`);
const e = checks[0]?.ended;
ok(e?.gate?.kind === "check" && e.cause === "check_infrastructure" && e.result === "red", `gate check, cause check_infrastructure, red: ${JSON.stringify(e)}`);
done();
