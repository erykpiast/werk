// The pipeline log has no command line to read it: this test uses the writer and the fold, which a build calls.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { check, finish, tmp } from "./bind-lib.ts";
import { createPipelineWriter, readPipelineLog } from "../src/pipelog/writer.ts";

const dir = tmp();
const log = join(dir, "pipeline.jsonl");
let t = Date.parse("2026-01-01T00:00:00Z");
let n = 0;
const w = createPipelineWriter(log, { now: () => (t += 1000), id: () => `step-${++n}` });
const cost = (usd: number) => ({ usd, tokens: { input: 10, output: 20, cacheRead: 30, cacheWrite: 40 } });
const build = w.start({ run: "run-1", kind: "build" });
const session = w.start({ run: "run-1", kind: "session" });
session.end({ result: "green", cost: cost(1.5) });
build.end({ result: "green" });
const firstLines = readFileSync(log, "utf8").split("\n").filter(Boolean);

w.correctCost(session.id, cost(2.25));
const folded = readPipelineLog(log);
const s = folded.steps.find((x) => x.step === session.id);
check(s?.cost?.usd === 2.25, `the session shows the new cost: ${s?.cost?.usd}`);
const lines = readFileSync(log, "utf8").split("\n").filter(Boolean);
check(firstLines.every((l, i) => lines[i] === l), "the earlier lines, with the first cost event, are unchanged");
check(lines.some((l) => JSON.parse(l).type === "ended" && JSON.parse(l).cost?.usd === 1.5), "the first cost is still in the log");
const total = folded.steps.filter((x) => x.run === "run-1").reduce((sum, x) => sum + (x.cost?.usd ?? 0), 0);
check(total === 2.25, `the total cost of the build uses the new cost one time: ${total}`);
finish();
