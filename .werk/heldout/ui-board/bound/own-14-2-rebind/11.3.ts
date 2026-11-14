// ui-board/11 step 11.3: fails by cause and by gate, a gate that fails three builds in a row, and the flaky fails.
import { assert, check, lineOf, measures, red, withBuilds, type Build } from "./measures-lib";

check("11.3", async () => {
  const builds: Build[] = [
    { passes: [red("unit test", "code")], ended: "broken" },
    { passes: [red("unit test", "code")], ended: "broken" },
    { passes: [red("unit test", "env")], ended: "broken" },
    { passes: [red("lint", "person-gap")], ended: "broken" },
  ];
  // The third build's check was flaky: its check step in the pipeline log names the cause.
  const at = "2026-01-01T00:00:00.000Z";
  const cost = { usd: 0, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
  const pipeline = [
    { type: "step_started", run: "b3", stepId: "c1", step: "check unit test", at },
    { type: "step_ended", run: "b3", stepId: "c1", at, wallMs: 1, result: "green", cause: "flaky", cost },
  ];
  const p = withBuilds(builds, pipeline);
  try {
    const r = measures(p);
    assert(r.code === 0, `exit ${r.code}: ${r.out} ${r.err}`);
    const cause = lineOf(r.lines, "fails by cause");
    assert(cause?.includes("code 2") && cause.includes("person-gap 1"), `fails by cause: ${cause}`);
    const gate = lineOf(r.lines, "fails by gate");
    assert(gate?.includes("check unit test 3") && gate.includes("check lint 1"), `fails by gate: ${gate}`);
    const streak = lineOf(r.lines, "gate failing builds in a row");
    assert(streak?.includes("check unit test"), `unit test check named: ${streak}`);
    assert(/one gate failing (3|three) builds in a row/.test(streak), `streak threshold: ${streak}`);
    const flaky = lineOf(r.lines, "flaky or check-infrastructure fails");
    assert(flaky?.includes(": 1 (flaky 1") && /threshold: any/.test(flaky), `flaky line: ${flaky}`);
  } finally {
    p.done();
  }
});
