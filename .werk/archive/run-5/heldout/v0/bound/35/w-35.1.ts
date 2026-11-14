import { build, buildProject, readSteps } from "./w-lib35.ts";
import { check } from "./w-lib.ts";
const d = buildProject("true");
const r = build(d);
check(r.code === 0 || r.code === 1, "the build runs and ends: " + r.code + r.out);
const { steps, setAside } = readSteps(d);
check(steps.length > 0 && setAside.length === 0, "steps in the log: " + JSON.stringify({ steps, setAside }));
const runs = new Set(steps.map((s) => s.run));
check(runs.size === 1, "one run id for the build: " + [...runs].join());
for (const s of steps) {
	check(!!s.startedAt && !!s.ended, `step ${s.step} has started and ended`);
	const e = s.ended!;
	check(typeof e.wallMs === "number" && !!e.result, `step ${s.step} wall time and result`);
	if (s.kind === "session") check(!!e.cost && typeof e.cost.tokens.input === "number", `session ${s.step} cost with tokens`);
}
const times = steps.map((s) => Date.parse(s.startedAt));
check(times.every((t, i) => i === 0 || t >= times[i - 1]!), "steps in the order in which they ran");
