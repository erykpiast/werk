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
const ended = { type: "run_ended", run: "r1", how: "finished", reason: "every ticket merged" };

test("an end names how the run ended", () => {
  expect(fold(started, ended).board.runs?.r1?.ended).toBe("finished");
  expect(fold(started, { ...ended, how: "stopped", reason: "signal" }).board.runs?.r1?.ended).toBe(
    "stopped",
  );
});

test("an end needs a known run, a known kind and a reason, and happens once", () => {
  const bad = [
    { ...ended, run: "none" },
    { ...ended, how: "done" },
    { ...ended, reason: " " },
    { ...ended, run: "" },
  ];
  expect(fold(started, ...bad).setAside).toHaveLength(4);
  expect(fold(started, ended, ended).setAside).toHaveLength(1);
});
