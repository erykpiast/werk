import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { check, finish, project } from "./lib-G35.ts";
import { pipelineLogPath, readPipelineLog } from "../../src/pipelog/writer.ts";
const p = project();
const path = pipelineLogPath(p.mapLog);
mkdirSync(dirname(path), { recursive: true });
const tokens = { input: 10, output: 5, cacheRead: 0, cacheWrite: 0 };
const lines = [
	{ type: "started", step: "s1", run: "r1", kind: "session", at: "2026-01-01T00:00:00.000Z" },
	{ type: "ended", step: "s1", at: "2026-01-01T00:00:01.000Z", wallMs: 1000, result: "green", cost: { usd: 1, tokens } },
	{ type: "ended", step: "ghost", at: "2026-01-01T00:00:02.000Z", wallMs: 5, result: "green" },
];
writeFileSync(path, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
const f = readPipelineLog(path);
check(f.steps.length === 1 && f.steps[0]?.step === "s1" && !!f.steps[0]?.ended && f.steps[0]?.cost?.usd === 1, "complete step started+ended with cost: " + JSON.stringify(f.steps));
check(!f.steps.some((s) => s.step === "ghost"), "ghost is not a step");
check(f.setAside.length === 1 && f.setAside[0]?.line === 3 && /no started/i.test(f.setAside[0]?.reason ?? ""), "line 3 set aside with reason: " + JSON.stringify(f.setAside));
finish();
