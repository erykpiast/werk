// 35.1: a built step shows its start, end and cost in the pipeline log.
import { build, check, events, finish, ticketProject } from "./v5-pipe.ts";

const p = ticketProject();
build(p);
const ev = events(p);
const started = ev.filter((e) => e.type === "started");
const ended = ev.filter((e) => e.type === "ended");
check(started.length > 0, "the build wrote started events");
for (const s of started) {
	check(
		ended.some((e) => e.step === s.step),
		`step ${s.step} (${s.kind}) has an ended event`,
	);
}
for (const e of ended) {
	check(
		started.some((s) => s.step === e.step),
		`ended step ${e.step} has a started event`,
	);
}
check(
	new Set(started.map((e) => e.run)).size === 1 &&
		started[0]?.run !== undefined,
	"all events of this build show the same run id",
);
for (const e of ended) {
	check(
		typeof e.wallMs === "number",
		`the ended event of ${e.step} shows the wall time`,
	);
	check(
		typeof e.result === "string",
		`the ended event of ${e.step} shows the result`,
	);
}
for (const s of started.filter(
	(e) => e.kind === "session" || e.kind === "build" || e.kind === "pass",
)) {
	const e = ended.find((x) => x.step === s.step);
	const tokens = (e?.cost as { tokens?: Record<string, unknown> } | undefined)
		?.tokens;
	check(
		tokens &&
			["input", "output", "cacheRead", "cacheWrite"].every(
				(k) => typeof tokens[k] === "number",
			),
		`the ended event of ${s.kind} ${s.step} shows the cost with its token breakdown`,
	);
}
const order = started.map((e) => e.at as string);
check(
	order.every((a, i) => i === 0 || (order[i - 1] as string) <= a),
	"the steps are listed in the order in which they ran",
);
finish();
