import { check, finish } from "./bw-lib.ts";
import { build, events, planned } from "./bw-lib35.ts";

const p = planned();
build(p);
const all = events(p);
const started = all.filter((e) => e.type === "started");
const ended = all.filter((e) => e.type === "ended");
check(started.length > 0, "the pipeline log has steps");
for (const s of started) check(ended.some((e) => e.step === s.step), `step ${s.step} (${s.kind}) shows an ended event`);
check(new Set(started.map((s) => s.run)).size === 1, "all events of the build show the same run id");
for (const e of ended) {
	check(typeof e.wallMs === "number", `ended ${e.step} shows the wall time`);
	check(typeof e.result === "string", `ended ${e.step} shows the result`);
}
check(ended.some((e) => e.cost?.tokens && typeof e.cost.usd === "number"), "an ended event shows the cost with its token breakdown");
const at = started.map((s) => Date.parse(s.at));
check(at.every((t, i) => i === 0 || (at[i - 1] as number) <= t), "the steps list in the order in which they ran");
finish();
