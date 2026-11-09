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

const pass = (n: number, result = "red") => ({
  type: "pass_recorded",
  build: "b1",
  pass: n,
  result,
});

test("a pass raises the count of passes of its build", () => {
  const folded = fold(planned, started, pass(1), pass(2, "green"));
  expect(folded.setAside).toEqual([]);
  expect(folded.board.builds?.b1?.passes).toBe(2);
});

test("a pass comes in order, on a running build, with a result", () => {
  const bad = [
    { type: "pass_recorded", build: "none", pass: 1, result: "red" },
    pass(2),
    pass(1, "maybe"),
    { type: "pass_recorded", build: "", pass: 1, result: "red" },
  ];
  expect(fold(planned, started, ...bad).setAside).toHaveLength(4);
  const ended = { type: "build_ended", build: "b1", result: "capped", reason: "r" };
  expect(fold(planned, started, ended, pass(1)).setAside).toHaveLength(1);
});

test("a stopped pass names the archive that stopped it, and no other pass names a cause", () => {
  const stopped = { ...pass(1, "stopped"), stoppedBy: "archive" };
  expect(fold(planned, started, stopped).setAside).toEqual([]);
  expect(fold(planned, started, pass(1, "stopped")).setAside).toHaveLength(1);
  expect(fold(planned, started, { ...pass(1), stoppedBy: "archive" }).setAside).toHaveLength(1);
});
