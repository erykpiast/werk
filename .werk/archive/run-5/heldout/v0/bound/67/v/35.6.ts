import { writeFileSync } from "node:fs";
import { ok, done, project } from "./lib.ts";
import { cost, logOf, writerOf } from "./lib-g6b.ts";
import { readPipelineLog } from "../../src/pipelog/writer.ts";
const p = project();
const w = writerOf(p);
const s = w.start({ run: "r", kind: "session" });
s.end({ result: "green", cost: cost(1) });
// Line 3: an ended event for a step that never started.
const orphan = { type: "ended", step: "ghost-step", at: new Date().toISOString(), wallMs: 5, result: "green" };
writeFileSync(logOf(p), `${(await Bun.file(logOf(p)).text())}${JSON.stringify(orphan)}\n`);
const { steps, setAside } = readPipelineLog(logOf(p));
ok(steps.length === 1 && steps[0]?.ended?.result === "green" && steps[0]?.cost?.usd === 1, `complete step: ${JSON.stringify(steps)}`);
ok(!steps.some((x) => x.step === "ghost-step"), "the orphan ended event became a step");
ok(setAside.length === 1 && setAside[0]?.line === 3, `set aside: ${JSON.stringify(setAside)}`);
ok(/no started/i.test(setAside[0]?.reason ?? ""), `reason: ${setAside[0]?.reason}`);
done();
