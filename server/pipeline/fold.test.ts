import { describe, expect, test } from "bun:test";
import { foldPipeline, planPipelineWrite } from "./fold";

const cost = { usd: 0.5, tokens: { input: 10, output: 5, cacheRead: 2, cacheWrite: 1 } };
const started = { type: "step_started", run: "r1", stepId: "s1", step: "build-pass", at: "t0" };
const ended = {
  type: "step_ended",
  run: "r1",
  stepId: "s1",
  at: "t1",
  wallMs: 1200,
  cost,
  result: "green",
  detail: "transcripts/r1.jsonl",
};
const text = (...events: object[]) => events.map((e) => JSON.stringify(e)).join("\n");

describe("pipeline fold", () => {
  test("a started and an ended event with one run id fold into one step", () => {
    const { steps, setAside } = foldPipeline(text(started, ended));
    expect(setAside).toEqual([]);
    expect(steps).toEqual([
      {
        run: "r1",
        stepId: "s1",
        step: "build-pass",
        startedAt: "t0",
        stamp: undefined,
        endedAt: "t1",
        wallMs: 1200,
        cost,
        result: "green",
        gate: undefined,
        cause: undefined,
        detail: "transcripts/r1.jsonl",
      },
    ]);
  });

  test("an ended event with no started step is set aside with its position", () => {
    const { steps, setAside } = foldPipeline(
      `${text(started)}\n\n${text({ ...ended, stepId: "x" })}`,
    );
    expect(steps).toHaveLength(1);
    expect(setAside).toEqual([{ line: 3, rule: "step x of run r1 has no started step" }]);
  });

  test("a cost correction replaces the cost, and the original line stays in the text", () => {
    const fixed = { usd: 2, tokens: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 } };
    const log = text(started, ended, {
      type: "cost_corrected",
      run: "r1",
      stepId: "s1",
      cost: fixed,
    });
    expect(foldPipeline(log).steps[0]?.cost).toEqual(fixed);
    expect(log).toContain('"usd":0.5');
  });

  test("a red step keeps its gate and cause, and needs both", () => {
    const red = { ...ended, result: "red", gate: "unit", cause: "code" };
    const step = foldPipeline(text(started, red)).steps[0];
    expect([step?.gate, step?.cause]).toEqual(["unit", "code"]);
    const bad = foldPipeline(text(started, { ...ended, result: "red" }));
    expect(bad.setAside[0]?.rule).toContain("gate and its cause");
  });

  test("stamp on a started event is kept", () => {
    const stamp = { commit: "abc", hash: "h1" };
    expect(foldPipeline(text({ ...started, stamp })).steps[0]?.stamp).toEqual(stamp);
    expect(foldPipeline(text({ ...started, stamp: { hash: "h" } })).setAside).toHaveLength(1);
    expect(
      foldPipeline(text({ ...started, stamp: { commit: "a", hash: 3 } })).setAside,
    ).toHaveLength(1);
    for (const stamp of [null, "abc", 7]) {
      const folded = foldPipeline(text({ ...started, stamp }));
      expect(folded.steps).toHaveLength(0);
      expect(folded.setAside[0]?.rule).toBe("a stamp needs a commit");
    }
  });

  test("bad lines are set aside with a plain reason", () => {
    const rules = (log: string) => foldPipeline(log).setAside.map((s) => s.rule);
    expect(rules("{nope")).toEqual(["line is not valid JSON"]);
    expect(rules("[1]")).toEqual(["line is not a JSON object"]);
    expect(rules("{}")).toEqual(["event has no type"]);
    expect(rules(text({ type: "other", run: "r", stepId: "s" }))).toEqual([
      'unknown event type "other"',
    ]);
    expect(rules(text({ type: "step_started" }))).toEqual(["a step_started event needs a run id"]);
    expect(rules(text({ type: "step_started", run: "r" }))).toEqual([
      "a step_started event needs a step id",
    ]);
    expect(rules(text(started, started))).toEqual(["step s1 of run r1 already started"]);
    expect(rules(text(started, ended, ended))).toEqual(["step s1 of run r1 already ended"]);
    expect(rules(text({ ...started, step: "" }))).toEqual(["a started event needs a step name"]);
    expect(rules(text({ ...started, at: undefined }))).toEqual(["a started event needs a time"]);
    expect(rules(text(started, { ...ended, at: "" }))).toEqual(["an ended event needs a time"]);
    expect(rules(text(started, { ...ended, wallMs: -1 }))[0]).toContain("wall time");
    expect(rules(text(started, { ...ended, result: "" }))[0]).toContain("result");
    expect(rules(text(started, { ...ended, cost: null }))[0]).toContain("cost");
    expect(rules(text(started, { ...ended, cost: { usd: "1" } }))[0]).toContain("usd");
    expect(rules(text(started, { ...ended, cost: { usd: 1 } }))[0]).toContain("token breakdown");
    expect(rules(text(started, { ...ended, cost: { usd: 1, tokens: { input: 1 } } }))[0]).toContain(
      "output",
    );
    expect(rules(text({ type: "cost_corrected", run: "q", stepId: "s1", cost }))).toEqual([
      "step s1 of run q has no started step",
    ]);
    expect(
      rules(text(started, { type: "cost_corrected", run: "r1", stepId: "s1", cost: 3 }))[0],
    ).toContain("cost");
  });

  test("steps of one run share its run id and pair by step id", () => {
    const second = { ...started, stepId: "s2", step: "check" };
    const { steps, setAside } = foldPipeline(text(started, second, ended));
    expect(setAside).toEqual([]);
    expect(steps.map((s) => [s.run, s.stepId, s.result])).toEqual([
      ["r1", "s1", "green"],
      ["r1", "s2", undefined],
    ]);
  });

  test("a write plan names the first rule a bad event breaks", () => {
    expect(planPipelineWrite(text(started), [ended])).toBeUndefined();
    expect(planPipelineWrite("", [ended])).toBe("step s1 of run r1 has no started step");
    expect(planPipelineWrite("", [started, ended])).toBeUndefined();
  });
});

describe("pipeline fold: pass number", () => {
  test("a started event keeps its pass number on the step", () => {
    const { steps, setAside } = foldPipeline(text({ ...started, pass: 2 }));
    expect(setAside).toEqual([]);
    expect(steps[0]?.pass).toBe(2);
  });

  test("an old started event folds with no pass number", () => {
    const { steps } = foldPipeline(text(started));
    expect(steps[0] && "pass" in steps[0]).toBe(false);
  });

  test("a started event with an invalid pass number is set aside with a reason", () => {
    for (const pass of [0, -1, 1.5, "1", null]) {
      const { steps, setAside } = foldPipeline(text({ ...started, pass }));
      expect(steps).toEqual([]);
      expect(setAside).toEqual([{ line: 1, rule: "a pass number is a whole number of 1 or more" }]);
    }
  });
});
