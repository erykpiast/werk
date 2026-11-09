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

const ok = { type: "build_ended", build: "b1", result: "broken", reason: "git failed" };

test("an end marks the build with how it ended", () => {
  expect(fold(planned, started, ok).board.builds?.b1?.ended).toBe("broken");
});

test("an end needs a known build, a result and a reason, and happens once", () => {
  const bad = [
    { ...ok, build: "none" },
    { ...ok, result: "done" },
    { ...ok, reason: " " },
    { ...ok, build: "" },
  ];
  expect(fold(planned, started, ...bad).setAside).toHaveLength(4);
  expect(fold(planned, started, ok, ok).setAside).toHaveLength(1);
});

test("an archived end is a result of its own", () => {
  const archived = { ...ok, result: "archived", reason: "the ticket was archived" };
  const folded = fold(planned, started, archived);
  expect(folded.setAside).toEqual([]);
  expect(folded.board.builds?.b1?.ended).toBe("archived");
});
