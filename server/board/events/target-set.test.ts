import { describe, expect, test } from "bun:test";
import { targetSet } from "./target-set";

describe("targetSet", () => {
  test("checks the path and records it", () => {
    expect(targetSet.check({}, { type: "target_set" })).toContain("path");
    expect(targetSet.check({}, { type: "target_set", path: "r" })).toContain("absolute");
    expect(targetSet.check({}, { type: "target_set", path: "/r" })).toBeUndefined();
    const board = {};
    targetSet.apply(board, { type: "target_set", path: "/r" });
    expect(board).toEqual({ target: "/r" });
  });
});
