import { describe, expect, test } from "bun:test";
import { gateHeldOut, heldOutFailureText, LEFT_RED_TWICE } from "./held-out-gate";
import type { Step } from "./steps";

const steps: Step[] = [
  { id: "s1", text: "Given a\nWhen b\nThen c", cards: {} },
  { id: "s2", text: "Given d\nWhen e\nThen f", cards: {} },
];

describe("gateHeldOut", () => {
  test("a red step fails the pass", () => {
    const verdict = gateHeldOut({
      steps,
      ends: [{ step: "s1", result: "red" }],
      redBefore: [],
    });
    expect(verdict.failing.map((s) => s.id)).toEqual(["s1"]);
    expect(verdict.leaving).toEqual([]);
  });

  test("a step red on the pass before leaves the gate and fails nothing", () => {
    const verdict = gateHeldOut({
      steps,
      ends: [{ step: "s1", result: "red", reason: "anything" }],
      redBefore: ["s1"],
    });
    expect(verdict.failing).toEqual([]);
    expect(verdict.leaving).toEqual([{ step: "s1", reason: LEFT_RED_TWICE }]);
  });

  test("a step green on the base commit too leaves the gate", () => {
    const verdict = gateHeldOut({
      steps,
      ends: [{ step: "s1", result: "green", left: "base" }],
      redBefore: [],
    });
    expect(verdict.leaving).toEqual([{ step: "s1", reason: "base" }]);
    expect(verdict.failing).toEqual([]);
  });

  test("a not-run step fails nothing", () => {
    const verdict = gateHeldOut({
      steps,
      ends: [{ step: "s2", result: "not-run", reason: "x" }],
      redBefore: [],
    });
    expect(verdict).toEqual({ failing: [], leaving: [] });
  });
});

describe("heldOutFailureText", () => {
  test("holds the step text word for word and no output", () => {
    const text = heldOutFailureText([steps[0] as Step]);
    expect(text).toContain("Given a\nWhen b\nThen c");
  });
});
