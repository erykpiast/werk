import { expect, test } from "bun:test";
import { foldBoard } from "../fold";
import { loadBoardEventTypes } from "../load-events";

await loadBoardEventTypes();
const fold = (...events: object[]) => foldBoard(events.map((e) => JSON.stringify(e)).join("\n"));

const planned = { type: "ticket_planned", id: "app/1", title: "T" };
const started = {
  type: "build_started",
  build: "b1",
  id: "app/1",
  pid: 1,
  cap: 3,
  stamp: { commit: "abc" },
};
const result = {
  type: "held_out_result",
  id: "app/1",
  build: "b1",
  pass: 1,
  steps: [
    { step: "s1", result: "red" },
    { step: "s2", result: "not-run", reason: "binder error: x" },
  ],
};

test("a held-out result keeps every step's state", () => {
  const folded = fold(planned, started, result);
  expect(folded.setAside).toEqual([]);
  expect(folded.board.heldOut).toHaveLength(1);
  expect(folded.board.heldOut?.[0]?.steps.map((s) => s.result)).toEqual(["red", "not-run"]);
});

test("a held-out result names its build, its pass and valid steps", () => {
  const bad = [
    { ...result, build: "nope" },
    { ...result, pass: 0 },
    { ...result, steps: "x" },
    { ...result, steps: [{ step: "s1", result: "maybe" }] },
  ];
  expect(fold(planned, started, ...bad).setAside).toHaveLength(4);
});
