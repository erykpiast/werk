import { beforeAll, describe, expect, test } from "bun:test";
import { foldBoard } from "../fold";
import { loadBoardEventTypes } from "../load-events";
import { ticketPlanned } from "./ticket-planned";

beforeAll(loadBoardEventTypes);

const line = (event: object) => JSON.stringify(event);
const planned = (extra: object = {}) =>
  line({ type: "ticket_planned", id: "s/1", title: "One", ...extra });

describe("ticketPlanned", () => {
  test("puts a new ticket in ready", () => {
    const { board } = foldBoard(planned({ blocked_by: ["s/2"] }));
    expect(board.tickets.get("s/1")).toMatchObject({
      title: "One",
      blockedBy: ["s/2"],
      column: "ready",
      reason: "",
      archived: false,
    });
  });

  test("checks the id, the title and the blockers", () => {
    const board = foldBoard("").board;
    const check = (event: object) =>
      ticketPlanned.check(board, { type: "ticket_planned", ...event });
    expect(check({ id: "s", title: "t" })).toContain("slash");
    expect(check({ id: "s/1", title: " " })).toContain("title");
    expect(check({ id: "s/1", title: "t", blocked_by: "s/2" })).toContain("blocked_by");
    expect(check({ id: "s/1", title: "t", blocked_by: ["x"] })).toContain("blocked_by");
    expect(check({ id: "s/1", title: "t", blocked_by: ["s/1"] })).toContain("itself");
    expect(check({ id: "s/1", title: "t" })).toBeUndefined();
  });

  test("a replan of a blocked ticket keeps its column, reason and archive state", () => {
    const text = [
      planned(),
      line({ type: "ticket_moved", id: "s/1", to: "blocked", reason: "waits" }),
      line({ type: "ticket_archived", id: "s/1" }),
      planned({ title: "Two", blocked_by: ["s/3"] }),
    ].join("\n");
    const { board, setAside } = foldBoard(text);
    expect(setAside).toEqual([]);
    expect(board.tickets.get("s/1")).toMatchObject({
      title: "Two",
      blockedBy: ["s/3"],
      column: "blocked",
      reason: "waits",
      archived: true,
    });
  });

  test("a replan of a building, merging or done ticket is refused", () => {
    for (const column of ["building", "merging", "done"]) {
      const board = foldBoard("").board;
      board.tickets.set("s/1", {
        id: "s/1",
        title: "t",
        blockedBy: [],
        column: column as "building",
        reason: "",
        archived: false,
        rank: 0,
      });
      const rule = ticketPlanned.check(board, { type: "ticket_planned", id: "s/1", title: "x" });
      expect(rule).toContain(column);
    }
  });
});

describe("ticketPlanned cards", () => {
  test("keeps the cited card versions, and a replan replaces them", () => {
    const text = [planned({ cards: { a: 3 } }), planned({ cards: { a: 5, b: 0 } })].join("\n");
    expect(foldBoard(text).board.tickets.get("s/1")?.cards).toEqual({ a: 5, b: 0 });
  });

  test("refuses a version that is not a whole number", () => {
    const board = foldBoard("").board;
    const check = (cards: unknown) =>
      ticketPlanned.check(board, { type: "ticket_planned", id: "s/1", title: "t", cards });
    expect(check({ a: -1 })).toContain("version");
    expect(check({ a: 1.5 })).toContain("version");
    expect(check([1])).toContain("version");
    expect(check({ a: 0 })).toBeUndefined();
  });
});
