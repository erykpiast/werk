import { beforeAll, describe, expect, test } from "bun:test";
import { foldBoard } from "../fold";
import { loadBoardEventTypes } from "../load-events";

beforeAll(loadBoardEventTypes);

const line = (event: object) => JSON.stringify(event);
const plan = (id: string) => line({ type: "ticket_planned", id, title: id });
const order = (text: string) =>
  [...foldBoard(text).board.tickets.values()].sort((a, b) => a.rank - b.rank).map((t) => t.id);

describe("ticketReordered", () => {
  test("puts a ticket at a position in its column", () => {
    const base = [plan("s/1"), plan("s/2"), plan("s/3")];
    const at = (id: string, position: number) =>
      [...base, line({ type: "ticket_reordered", id, position })].join("\n");
    expect(order(at("s/3", 0))).toEqual(["s/3", "s/1", "s/2"]);
    expect(order(at("s/1", 1))).toEqual(["s/2", "s/1", "s/3"]);
    expect(order(at("s/1", 99))).toEqual(["s/2", "s/3", "s/1"]);
  });

  test("leaves the other columns alone", () => {
    const text = [
      plan("s/1"),
      line({ type: "ticket_moved", id: "s/1", to: "blocked", reason: "r" }),
      plan("s/2"),
      plan("s/3"),
      line({ type: "ticket_reordered", id: "s/3", position: 0 }),
    ].join("\n");
    const { board } = foldBoard(text);
    expect(board.tickets.get("s/1")?.rank).toBe(0);
    expect(order(text).slice(1)).toEqual(["s/3", "s/2"]);
  });

  test("refuses an unknown ticket and a bad position", () => {
    const { setAside } = foldBoard(
      [
        line({ type: "ticket_reordered", id: "s/1", position: 0 }),
        plan("s/1"),
        line({ type: "ticket_reordered", id: "s/1", position: -1 }),
        line({ type: "ticket_reordered", id: "s/1", position: 1.5 }),
      ].join("\n"),
    );
    expect(setAside.map((s) => s.line)).toEqual([1, 3, 4]);
  });
});
