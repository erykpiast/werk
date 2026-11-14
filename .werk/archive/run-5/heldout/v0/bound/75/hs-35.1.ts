import { check, finish } from "./hs-lib.ts";
import { build, pipelineEvents, ticketProject } from "./hs-lib35.ts";

const p = ticketProject();
build(p);
const events = pipelineEvents(p);
const started = events.filter((e) => e.type === "started");
const ended = events.filter((e) => e.type === "ended");
check(started.length > 0, "the pipeline log has steps");
for (const s of started) check(ended.some((e) => e.step === s.step), `step ${s.step} (${s.kind}) shows an ended event`);
check(new Set(started.map((s) => s.run)).size === 1, `all events of this build show the same run id: ${[...new Set(started.map((s) => s.run))]}`);
for (const e of ended) {
	check(typeof e.wallMs === "number", `ended ${e.step} shows the wall time`);
	check(["green", "red", "stopped"].includes(e.result), `ended ${e.step} shows the result`);
}
const sessions = ended.filter((e) => started.find((s) => s.step === e.step)?.kind === "session");
for (const e of sessions) check(e.cost && e.cost.tokens && typeof e.cost.usd === "number", `ended session ${e.step} shows the cost with its token breakdown`);
const order = events.map((e) => e.at);
check(order.every((t, i) => i === 0 || t >= order[i - 1]), "the log lists the steps in the order in which they ran");
finish();
