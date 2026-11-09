import { expect, test } from "bun:test";
import { foldBoard } from "../fold";
import { loadBoardEventTypes } from "../load-events";

await loadBoardEventTypes();
const line = (event: object) => JSON.stringify(event);
const fold = (...events: object[]) => foldBoard(events.map(line).join("\n"));
const planned = { type: "ticket_planned", id: "app/1", title: "T" };
const started = {
  type: "build_started",
  build: "b1",
  id: "app/1",
  pid: 7,
  cap: 5,
  stamp: { commit: "abc" },
};

test("a build keeps its ticket, cap and no passes", () => {
  const folded = fold(planned, started);
  expect(folded.setAside).toEqual([]);
  expect(folded.board.builds?.b1).toEqual({ ticket: "app/1", pid: 7, cap: 5, passes: 0 });
});

test("a start needs a ticket on the board, a process, a cap and a stamp", () => {
  const bad = [
    { ...started, id: "app/9" },
    { ...started, pid: 0 },
    { ...started, cap: 0 },
    { ...started, stamp: {} },
    { ...started, build: "" },
  ];
  expect(fold(planned, ...bad).setAside).toHaveLength(5);
  expect(fold(planned, started, started).setAside.map((s) => s.line)).toEqual([3]);
});
