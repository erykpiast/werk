import { beforeAll, describe, expect, test } from "bun:test";
import { foldBoard, planBoardWrite } from "./fold";
import { loadBoardEventTypes } from "./load-events";

beforeAll(loadBoardEventTypes);

const line = (event: object) => JSON.stringify(event);

describe("foldBoard", () => {
  test("the latest target record wins", () => {
    const text = [
      line({ type: "target_set", path: "/a" }),
      line({ type: "target_set", path: "/b" }),
    ].join("\n");
    expect(foldBoard(text).board.target).toBe("/b");
  });

  test("passes over an unknown type and sets aside a broken line with its number", () => {
    const text = [
      line({ type: "target_set", path: "/a" }),
      line({ type: "ticket_moved", id: "t1" }),
      line({ type: "target_set", path: "relative" }),
      "not json",
      "[1]",
      line({ nothing: true }),
      "",
      line({ type: "target_set", path: "/c" }),
    ].join("\n");
    const { board, setAside } = foldBoard(text);
    expect(board.target).toBe("/c");
    expect(setAside.map((s) => s.line)).toEqual([3, 4, 5, 6]);
    expect(setAside[0]?.rule).toContain("absolute");
  });
});

describe("planBoardWrite", () => {
  test("plans every event, or refuses at the first bad one and names it", () => {
    const ok = planBoardWrite("", [{ type: "target_set", path: "/a" }]);
    expect(ok).toEqual({ ok: true, lines: [line({ type: "target_set", path: "/a" })] });
    const bad = planBoardWrite("", [
      { type: "target_set", path: "/a" },
      { type: "target_set", path: "" },
    ]);
    expect(bad).toEqual({ ok: false, rule: "event 2 of 2: a target needs a path" });
    const unknown = planBoardWrite("", [{ type: "nope" }]);
    expect(unknown.ok).toBe(false);
  });
});
