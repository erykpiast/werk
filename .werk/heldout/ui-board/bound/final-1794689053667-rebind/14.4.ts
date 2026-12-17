// ui-board/14 step 14.4: an old pipeline log without pass numbers folds as before.
import { assert, check, ended, started, withPipeline } from "./pipe-lib";

check("14.4", async () => {
  const lines = [
    started("a", "build"),
    started("b", "check make test"),
    ended("b"),
    started("c", "grader"),
    ended("c"),
    ended("a"),
  ];
  const w = withPipeline(lines);
  try {
    const before = w.text();
    const f = w.fold();
    assert(f.setAside.length === 0, `nothing set aside: ${JSON.stringify(f.setAside)}`);
    assert(f.steps.length === 3, `three steps: ${JSON.stringify(f.steps)}`);
    for (const s of f.steps) assert(!("pass" in s) && s.pass === undefined, `step ${s.stepId} has no pass: ${JSON.stringify(s)}`);
    const b = f.steps.find((s) => s.stepId === "b");
    assert(b?.startedAt === "2026-01-01T00:00:00.000Z" && b.result === "green" && b.wallMs === 1000 && b.cost?.usd === 0.5, `times, cost and result of b: ${JSON.stringify(b)}`);
    assert(f.steps.find((s) => s.stepId === "c")?.result === "green", "result of c");
    const r = w.p.run("measures");
    assert(r.code === 0, `measures exit ${r.code}: ${r.err}${r.out}`);
    assert(!/set aside|warning/i.test(r.out + r.err), `no warning: ${r.out}${r.err}`);
    assert(w.text() === before, "the log file is unchanged after the fold and measures");
    assert(w.text() === `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`, "the old lines stay as written");
  } finally {
    w.p.done();
  }
});
