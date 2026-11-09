import { describe, expect, test } from "bun:test";
import { foldPipeline, planPipelineWrite } from "./fold";

const cost = { usd: 0.5, tokens: { input: 10, output: 5, cacheRead: 2, cacheWrite: 1 } };
const started = { type: "step_started", run: "r1", step: "build-pass", at: "t0", group: "b1" };
const ended = {
  type: "step_ended",
  run: "r1",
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
        step: "build-pass",
        group: "b1",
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
    const { steps, setAside } = foldPipeline(`${text(started)}\n\n${text({ ...ended, run: "x" })}`);
    expect(steps).toHaveLength(1);
    expect(setAside).toEqual([{ line: 3, rule: "run x has no started step" }]);
  });

  test("a cost correction replaces the cost, and the original line stays in the text", () => {
    const fixed = { usd: 2, tokens: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 } };
    const log = text(started, ended, { type: "cost_corrected", run: "r1", cost: fixed });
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
  });

  test("bad lines are set aside with a plain reason", () => {
    const rules = (log: string) => foldPipeline(log).setAside.map((s) => s.rule);
    expect(rules("{nope")).toEqual(["line is not valid JSON"]);
    expect(rules("[1]")).toEqual(["line is not a JSON object"]);
    expect(rules("{}")).toEqual(["event has no type"]);
    expect(rules(text({ type: "other", run: "r" }))).toEqual(['unknown event type "other"']);
    expect(rules(text({ type: "step_started" }))).toEqual(["a step_started event needs a run id"]);
    expect(rules(text(started, started))).toEqual(["run r1 already started"]);
    expect(rules(text(started, ended, ended))).toEqual(["run r1 already ended"]);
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
    expect(rules(text({ type: "cost_corrected", run: "q", cost }))).toEqual([
      "run q has no started step",
    ]);
    expect(rules(text(started, { type: "cost_corrected", run: "r1", cost: 3 }))[0]).toContain(
      "cost",
    );
  });

  test("a write plan names the first rule a bad event breaks", () => {
    expect(planPipelineWrite(text(started), [ended])).toBeUndefined();
    expect(planPipelineWrite("", [ended])).toBe("run r1 has no started step");
    expect(planPipelineWrite("", [started, ended])).toBeUndefined();
  });
});
