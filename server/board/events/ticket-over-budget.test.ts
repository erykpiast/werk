import { expect, test } from "bun:test";
import { foldBoard } from "../fold";
import { loadBoardEventTypes } from "../load-events";

await loadBoardEventTypes();
const fold = (...events: object[]) => foldBoard(events.map((e) => JSON.stringify(e)).join("\n"));

const planned = { type: "ticket_planned", id: "app/1", title: "T" };
const flag = { type: "ticket_over_budget", id: "app/1", build: "b1", spent: 25, line: 20 };

test("a flag is kept on the ticket", () => {
  const folded = fold(planned, flag);
  expect(folded.setAside).toEqual([]);
  expect(folded.board.tickets.get("app/1")?.overBudget).toEqual({
    build: "b1",
    spent: 25,
    line: 20,
  });
});

test("a second flag on the same ticket is refused", () => {
  const folded = fold(planned, flag, { ...flag, spent: 30 });
  expect(folded.setAside).toHaveLength(1);
  expect(folded.board.tickets.get("app/1")?.overBudget?.spent).toBe(25);
});

test("a flag names a ticket on the board, its build and its dollars", () => {
  const bad = [
    { ...flag, id: "app/9" },
    { ...flag, build: "" },
    { ...flag, spent: "x" },
    { ...flag, line: -1 },
  ];
  expect(fold(planned, ...bad).setAside).toHaveLength(4);
});
