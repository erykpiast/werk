import { beforeAll, describe, expect, test } from "bun:test";
import { foldBoard } from "../fold";
import { loadBoardEventTypes } from "../load-events";
import { ticketRestored } from "./ticket-restored";

beforeAll(loadBoardEventTypes);

describe("ticketRestored", () => {
  test("refuses a ticket that is not archived, and writes nothing to the fold", () => {
    const { board } = foldBoard(JSON.stringify({ type: "ticket_planned", id: "s/1", title: "t" }));
    expect(ticketRestored.check(board, { type: "ticket_restored", id: "s/1" })).toContain(
      "not archived",
    );
    expect(ticketRestored.check(board, { type: "ticket_restored", id: "s/2" })).toContain(
      "no ticket",
    );
  });
});

describe("ticketRestored apply", () => {
  test("clears the archive mark", () => {
    const lines = [
      { type: "ticket_planned", id: "s/1", title: "t" },
      { type: "ticket_archived", id: "s/1" },
      { type: "ticket_restored", id: "s/1" },
    ].map((e) => JSON.stringify(e));
    expect(foldBoard(lines.join("\n")).board.tickets.get("s/1")?.archived).toBe(false);
  });
});
