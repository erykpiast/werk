// ui-board/14 step 14.3: the pipeline log fold keeps pass numbers and sets aside an invalid one.
import { assert, check, ended, started, withPipeline } from "./pipe-lib";

check("14.3", async () => {
  const good = [started("a", "check make test", { pass: 2 }), ended("a")];
  const bad0 = started("b", "check make test", { pass: 0 });
  const bad15 = started("c", "check make test", { pass: 1.5 });
  const one = [started("d", "check make lint", { pass: 1 }), ended("d")];
  const mixed = withPipeline([...good, bad0, bad15, ...one]);
  const clean = withPipeline([...good, ...one]);
  try {
    const f = mixed.fold();
    const a = f.steps.find((s) => s.stepId === "a");
    assert(a?.pass === 2, `the check shows pass 2: ${JSON.stringify(a)}`);
    // the lines are 1:a start, 2:a end, 3:pass 0, 4:pass 1.5
    assert(f.setAside.length === 2, `two events set aside: ${JSON.stringify(f.setAside)}`);
    const lineOf = (n: number) => f.setAside.find((s) => s.line === n);
    for (const n of [3, 4]) {
      const s = lineOf(n);
      assert(s !== undefined, `line ${n} is set aside: ${JSON.stringify(f.setAside)}`);
      assert(/pass number/.test(s.rule) && /whole number/.test(s.rule) && /1 or more/.test(s.rule), `a plain reason: ${s.rule}`);
    }
    assert(!f.steps.some((s) => s.stepId === "b" || s.stepId === "c"), "the invalid events add no step");
    const c = clean.fold();
    const strip = (steps: { stepId: string }[]) => JSON.stringify(steps);
    assert(strip(f.steps) === strip(c.steps), `the remaining steps are the same as without the two events:\n${strip(f.steps)}\n${strip(c.steps)}`);
    assert(c.setAside.length === 0, "the clean log sets nothing aside");
    const m = mixed.p.run("measures");
    const n = clean.p.run("measures");
    assert(m.code === 0 && n.code === 0, `measures exit ${m.code} ${n.code}: ${m.err}${n.err}`);
    assert(m.out === n.out, `measures are the same:\n${m.out}\n---\n${n.out}`);
  } finally {
    mixed.p.done();
    clean.p.done();
  }
});
