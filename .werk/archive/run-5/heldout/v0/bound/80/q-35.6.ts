import { foldPipelineLog } from "../src/pipelog/fold.ts";
import { done, ok } from "./q-lib.ts";
const cost = { usd: 1, tokens: { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 } };
const lines = [
	{ type: "started", step: "s1", run: "r", kind: "session", at: "2026-01-01T00:00:00.000Z" },
	{ type: "ended", step: "s1", at: "2026-01-01T00:00:01.000Z", wallMs: 1000, result: "green", cost },
	{ type: "ended", step: "ghost", at: "2026-01-01T00:00:02.000Z", wallMs: 5, result: "green" },
];
const { steps, setAside } = foldPipelineLog(lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
ok(steps.length === 1 && steps[0]?.ended?.result === "green" && steps[0]?.cost?.usd === 1, "the complete step shows as started and ended with its cost");
ok(!steps.some((s) => s.step === "ghost"), "the ended event on line 3 is not a step");
ok(setAside.length === 1 && setAside[0]?.line === 3 && /no started/.test(setAside[0]?.reason ?? ""), "line 3 is set aside, with a reason that no started step matches: " + JSON.stringify(setAside));
done();
