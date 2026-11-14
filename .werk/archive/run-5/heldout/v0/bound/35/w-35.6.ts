import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readPipelineLog } from "../src/pipelog/writer.ts";
import { check } from "./w-lib.ts";
const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-w35-")));
const path = join(dir, "pipeline.jsonl");
const cost = { usd: 0.25, tokens: { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 } };
writeFileSync(
	path,
	[
		{ type: "started", step: "s1", run: "r1", kind: "session", at: "2026-01-01T00:00:00.000Z" },
		{ type: "ended", step: "s1", at: "2026-01-01T00:00:01.000Z", wallMs: 1000, result: "green", cost },
		{ type: "ended", step: "s2", at: "2026-01-01T00:00:02.000Z", wallMs: 1000, result: "green" },
	]
		.map((e) => JSON.stringify(e))
		.join("\n") + "\n",
);
const { steps, setAside } = readPipelineLog(path);
check(steps.length === 1 && steps[0]!.step === "s1" && !!steps[0]!.ended && steps[0]!.cost?.usd === 0.25, "the complete step shows started and ended with its cost: " + JSON.stringify(steps));
check(!steps.some((s) => s.step === "s2"), "the orphan is not a step");
check(setAside.length === 1 && setAside[0]!.line === 3 && /no started/.test(setAside[0]!.reason), "line 3 is set aside, no started step: " + JSON.stringify(setAside));
