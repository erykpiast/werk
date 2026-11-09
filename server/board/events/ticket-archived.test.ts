import { beforeAll, describe, expect, test } from "bun:test";
import { foldBoard } from "../fold";
import { loadBoardEventTypes } from "../load-events";

beforeAll(loadBoardEventTypes);

const line = (event: object) => JSON.stringify(event);
const plan = line({ type: "ticket_planned", id: "s/1", title: "t" });
const move = (to: string) => line({ type: "ticket_moved", id: "s/1", to, reason: "r" });
const archive = line({ type: "ticket_archived", id: "s/1", actor: "you", reason: "r" });
const restore = line({ type: "ticket_restored", id: "s/1", actor: "you", reason: "r" });
const fold = (...lines: string[]) => foldBoard(lines.join("\n"));

describe("ticketArchived and ticketRestored", () => {
  test("an archived ticket keeps its column and reason, and a restore puts it back", () => {
    const archived = fold(plan, move("blocked"), archive).board.tickets.get("s/1");
    expect(archived).toMatchObject({ column: "blocked", reason: "r", archived: true });
    const restored = fold(plan, move("blocked"), archive, restore).board.tickets.get("s/1");
    expect(restored).toMatchObject({ column: "blocked", reason: "r", archived: false });
  });

  test("an archived building ticket restores to building, and a second restore is refused", () => {
    const { board, setAside } = fold(plan, move("building"), archive, restore, restore);
    expect(board.tickets.get("s/1")).toMatchObject({ column: "building", archived: false });
    expect(setAside.map((s) => s.line)).toEqual([5]);
    expect(setAside[0]?.rule).toContain("not archived");
  });

  test("a second archive is refused", () => {
    const { setAside } = fold(plan, archive, archive);
    expect(setAside.map((s) => s.line)).toEqual([3]);
    expect(setAside[0]?.rule).toContain("already archived");
  });

  test("a merging or done ticket cannot be archived", () => {
    const merging = fold(plan, move("building"), move("merging"), archive);
    expect(merging.setAside[0]?.rule).toContain("merging ticket cannot be archived");
    expect(merging.board.tickets.get("s/1")?.archived).toBe(false);
    const done = fold(plan, move("building"), move("merging"), move("done"), archive);
    expect(done.setAside[0]?.rule).toContain("done ticket cannot be archived");
  });

  test("an unknown ticket is refused", () => {
    expect(fold(archive, restore).setAside).toHaveLength(2);
  });
});
