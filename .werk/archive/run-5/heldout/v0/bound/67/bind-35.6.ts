// The pipeline log has no command line to read it: this test uses the fold, which every reader calls.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { check, finish, tmp } from "./bind-lib.ts";
import { readPipelineLog } from "../src/pipelog/writer.ts";

const cost = { usd: 0.5, tokens: { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 } };
const lines = [
	{ type: "started", step: "s1", run: "r1", kind: "session", at: "2026-01-01T00:00:00.000Z" },
	{ type: "ended", step: "s1", at: "2026-01-01T00:00:05.000Z", wallMs: 5000, result: "green", cost },
	{ type: "ended", step: "s2", at: "2026-01-01T00:00:09.000Z", wallMs: 4000, result: "green" },
];
const log = join(tmp(), "pipeline.jsonl");
writeFileSync(log, `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
const f = readPipelineLog(log);
check(f.steps.length === 1 && f.steps[0]?.step === "s1" && f.steps[0]?.ended !== undefined && f.steps[0]?.cost?.usd === 0.5, `the complete step shows started and ended with its cost: ${JSON.stringify(f.steps)}`);
check(!f.steps.some((x) => x.step === "s2"), "the ended event on line 3 is not a step");
check(f.setAside.length === 1 && f.setAside[0]?.line === 3 && /no started/.test(f.setAside[0]?.reason ?? ""), `line 3 is set aside with a plain reason: ${JSON.stringify(f.setAside)}`);
finish();
