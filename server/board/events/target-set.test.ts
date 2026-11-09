import { describe, expect, test } from "bun:test";
import { emptyBoard } from "../fold";
import { targetSet } from "./target-set";

describe("targetSet", () => {
  test("checks the path and records it", () => {
    expect(targetSet.check(emptyBoard(), { type: "target_set" })).toContain("path");
    expect(targetSet.check(emptyBoard(), { type: "target_set", path: "r" })).toContain("absolute");
    expect(targetSet.check(emptyBoard(), { type: "target_set", path: "/r" })).toBeUndefined();
    const board = emptyBoard();
    targetSet.apply(board, { type: "target_set", path: "/r" });
    expect(board).toMatchObject({ target: "/r" });
  });
});
