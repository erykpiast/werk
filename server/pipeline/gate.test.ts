import { expect, test } from "bun:test";
import { causelessGateOf, gateError } from "./gate";

test("every known gate passes, and an unknown or incomplete one is refused", () => {
  const good = [
    { kind: "check", name: "lint" },
    { kind: "grader", card: "ms-fail" },
    { kind: "review", area: "design", severity: "HIGH" },
    { kind: "merge" },
    { kind: "silent" },
    { kind: "looping" },
    { kind: "broken" },
  ];
  for (const gate of good) expect(gateError(gate)).toBeUndefined();
  const bad = [
    undefined,
    null,
    { kind: "luck" },
    { kind: "check" },
    { kind: "grader", card: "" },
    { kind: "review", area: "design" },
  ];
  for (const gate of bad) expect(gateError(gate)).toBeString();
});

test("a silent, looping or dead pass names a gate that judged nothing", () => {
  expect(causelessGateOf("silent")).toEqual({ kind: "silent" });
  expect(causelessGateOf("looping")).toEqual({ kind: "looping" });
  expect(causelessGateOf("dead")).toEqual({ kind: "broken" });
  expect(causelessGateOf("code")).toBeUndefined();
});
