import { describe, expect, test } from "bun:test";
import { emptyBoard } from "./fold";
import { openBlockers, ticketOf, wordOf } from "./tickets";

function board() {
  const b = emptyBoard();
  const add = (id: string, column: "ready" | "done", blockedBy: string[] = []) =>
    b.tickets.set(id, { id, title: id, blockedBy, column, reason: "", archived: false, rank: 0 });
  add("s/1", "ready", ["s/2", "s/3", "s/9"]);
  add("s/2", "done");
  add("s/3", "ready");
  return b;
}

describe("ticket reads", () => {
  test("ticketOf finds a ticket or says why not", () => {
    const b = board();
    expect(ticketOf(b, { type: "x", id: "s/1" })).toMatchObject({ id: "s/1" });
    expect(ticketOf(b, { type: "x", id: "s/7" })).toContain("no ticket s/7");
    expect(ticketOf(b, { type: "x" })).toContain("by id");
  });
  test("a blocker that is not done, or not on the board, is open", () => {
    const b = board();
    expect(openBlockers(b, b.tickets.get("s/1") as never)).toEqual(["s/3", "s/9"]);
  });
  test("wordOf trims a string field and reads anything else as empty", () => {
    expect(wordOf({ type: "x", reason: " a " }, "reason")).toBe("a");
    expect(wordOf({ type: "x", reason: 4 }, "reason")).toBe("");
  });
});
