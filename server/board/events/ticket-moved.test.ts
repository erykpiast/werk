import { beforeAll, describe, expect, test } from "bun:test";
import { foldBoard } from "../fold";
import { loadBoardEventTypes } from "../load-events";

beforeAll(loadBoardEventTypes);

const line = (event: object) => JSON.stringify(event);
const plan = (id: string, extra: object = {}) =>
  line({ type: "ticket_planned", id, title: `T ${id}`, ...extra });
const move = (id: string, to: string, extra: object = {}) =>
  line({ type: "ticket_moved", id, to, reason: "why", ...extra });
const fold = (...lines: string[]) => foldBoard(lines.join("\n"));

describe("ticketMoved", () => {
  test("moves a ticket and keeps the reason", () => {
    const { board, setAside } = fold(
      plan("s/1"),
      move("s/1", "blocked", { reason: "needs a card" }),
    );
    expect(setAside).toEqual([]);
    expect(board.tickets.get("s/1")).toMatchObject({ column: "blocked", reason: "needs a card" });
  });

  test("the fold sets aside a move from ready to done and the ticket stays", () => {
    const { board, setAside } = fold(plan("s/1"), move("s/1", "done"));
    expect(setAside).toHaveLength(1);
    expect(setAside[0]).toMatchObject({ line: 2 });
    expect(setAside[0]?.rule).toContain("ready to done");
    expect(board.tickets.get("s/1")?.column).toBe("ready");
  });

  test("walks the whole path, with the two steps back", () => {
    const { board, setAside } = fold(
      plan("s/1"),
      move("s/1", "building"),
      move("s/1", "merging"),
      move("s/1", "building"),
      move("s/1", "merging"),
      move("s/1", "ready"),
      move("s/1", "building"),
      move("s/1", "blocked"),
      move("s/1", "ready"),
      move("s/1", "building"),
      move("s/1", "merging"),
      move("s/1", "done"),
      move("s/1", "ready"),
    );
    expect(setAside.map((s) => s.line)).toEqual([13]);
    expect(setAside[0]?.rule).toContain("never moves");
    expect(board.tickets.get("s/1")?.column).toBe("done");
  });

  test("a move into blocked and out of blocked needs a reason", () => {
    const { setAside } = fold(
      plan("s/1"),
      line({ type: "ticket_moved", id: "s/1", to: "blocked" }),
      move("s/1", "blocked"),
      line({ type: "ticket_moved", id: "s/1", to: "ready", reason: " " }),
    );
    expect(setAside.map((s) => s.line)).toEqual([2, 4]);
    expect(setAside[0]?.rule).toContain("needs a reason");
  });

  test("a move to building needs every blocker done", () => {
    const text = [
      plan("s/1", { blocked_by: ["s/2", "s/9"] }),
      plan("s/2"),
      move("s/1", "building"),
      move("s/2", "building"),
      move("s/2", "merging"),
      move("s/2", "done"),
      move("s/1", "building"),
    ];
    const { board, setAside } = fold(...text);
    expect(setAside.map((s) => s.line)).toEqual([3, 7]);
    expect(setAside[0]?.rule).toContain("s/2, s/9");
    expect(board.tickets.get("s/1")?.column).toBe("ready");
  });

  test("an unknown ticket, a missing column and an archived ticket are refused", () => {
    const { setAside } = fold(
      move("s/1", "blocked"),
      plan("s/1"),
      line({ type: "ticket_moved", id: "s/1" }),
      line({ type: "ticket_moved", to: "ready" }),
      line({ type: "ticket_archived", id: "s/1" }),
      move("s/1", "blocked"),
    );
    expect(setAside.map((s) => s.line)).toEqual([1, 3, 4, 6]);
    expect(setAside[3]?.rule).toContain("restore it first");
  });
});

describe("the cap reset", () => {
  const started = line({
    type: "build_started",
    build: "b1",
    id: "s/1",
    pid: 7,
    cap: 5,
    stamp: { commit: "abc" },
  });
  const pass = (n: number) =>
    line({
      type: "pass_recorded",
      build: "b1",
      pass: n,
      result: "red",
      class: "code",
      gate: { kind: "check", name: "test" },
    });

  test("a person's move to ready marks the passes spent, and the passes stay", () => {
    const { board } = fold(
      plan("s/1"),
      started,
      pass(1),
      move("s/1", "building", { reason: "build" }),
      move("s/1", "ready", { actor: "you" }),
    );
    expect(board.tickets.get("s/1")?.capResetAt).toBe(1);
    expect(board.passLog).toHaveLength(1);
  });

  test("a move that names no person, or leaves blocked for a merged blocker, resets nothing", () => {
    const { board } = fold(
      plan("s/1"),
      started,
      pass(1),
      move("s/1", "blocked", { reason: "waits" }),
      move("s/1", "ready", { reason: "blocker merged", actor: "agent" }),
    );
    expect(board.tickets.get("s/1")?.capResetAt).toBeUndefined();
  });
});
