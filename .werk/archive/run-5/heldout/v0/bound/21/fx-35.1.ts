import { check, finish } from "./fx-lib.ts";
import { build, events, withTicket } from "./fx-lib35.ts";

const { p } = withTicket();
build(p);
const ev = events(p);
const started = ev.filter((e) => e.type === "started");
const ended = ev.filter((e) => e.type === "ended");
check(started.length > 0, "the pipeline log holds started events");
for (const s of started) {
	const e = ended.filter((x) => x.step === s.step);
	check(e.length === 1, `step ${s.step} (${s.kind}) has exactly one ended event`);
}
check(new Set(started.map((s) => s.run)).size === 1, `all events of the build show the same run id: ${[...new Set(started.map((s) => s.run))]}`);
for (const e of ended) {
	check(typeof e.wallMs === "number", `ended ${e.step} shows the wall time`);
	check(["green", "red", "stopped"].includes(e.result), `ended ${e.step} shows the result`);
	const kind = started.find((s) => s.step === e.step)?.kind;
	if (kind === "session" || kind === "pass" || kind === "build")
		check(e.cost && ["input", "output", "cacheRead", "cacheWrite"].every((k) => typeof e.cost.tokens?.[k] === "number") && typeof e.cost.usd === "number", `ended ${e.step} (${kind}) shows the cost with its token breakdown`);
}
const order = ev.filter((e) => e.type === "started").map((e) => Date.parse(e.at));
check(order.every((t, i) => i === 0 || t >= (order[i - 1] as number)), "the steps are listed in the order they ran");
finish();
