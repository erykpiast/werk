// Library test: no verb or route reads the pipeline log; this calls the product's reader (src/pipelog).
import { writeFileSync } from "node:fs";
import { check, finish } from "./hd-lib.ts";
import { cost, line, logDir } from "./hd-lib-I2.ts";
import { readPipelineLog } from "../src/pipelog/writer.ts";
const { log } = logDir();
const t = "2026-01-01T00:00:00.000Z";
writeFileSync(
	log,
	line({ type: "started", step: "a", run: "r", kind: "session", at: t }) +
		line({ type: "ended", step: "a", at: t, wallMs: 5, result: "green", cost: cost(2) }) +
		line({ type: "ended", step: "ghost", at: t, wallMs: 5, result: "green" }),
);
const f = readPipelineLog(log);
console.log(JSON.stringify(f));
check(f.steps.length === 1 && f.steps[0].step === "a" && !!f.steps[0].ended && f.steps[0].cost?.usd === 2, "the complete step shows started and ended with its cost");
check(!f.steps.some((s) => s.step === "ghost"), "the ended event of line 3 is not a step");
check(f.setAside.length === 1 && f.setAside[0].line === 3 && /no started/.test(f.setAside[0].reason), `line 3 set aside with a plain reason: ${JSON.stringify(f.setAside)}`);
finish();
