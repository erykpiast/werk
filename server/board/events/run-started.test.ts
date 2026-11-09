import { expect, test } from "bun:test";
import { foldBoard } from "../fold";
import { loadBoardEventTypes } from "../load-events";

await loadBoardEventTypes();
const line = (event: object) => JSON.stringify(event);
const fold = (...events: object[]) => foldBoard(events.map(line).join("\n"));

const started = {
  type: "run_started",
  run: "r1",
  subtree: "app",
  pid: 7,
  stamp: { commit: "abc" },
};

test("a start names the process that holds the run until its end", () => {
  const folded = fold(started);
  expect(folded.setAside).toEqual([]);
  expect(folded.board.runs?.r1).toEqual({ subtree: "app", pid: 7 });
});

test("a start needs a run id, a subtree, a process id and the stamp, and happens once", () => {
  const bad = [
    { ...started, run: "" },
    { ...started, run: "r2", subtree: "" },
    { ...started, run: "r3", pid: 0 },
    { ...started, run: "r4", stamp: {} },
  ];
  expect(fold(...bad).setAside).toHaveLength(4);
  expect(fold(started, started).setAside).toHaveLength(1);
});
