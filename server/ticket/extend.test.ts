import { describe, expect, test } from "bun:test";
import type { BoardState, BoardTicket } from "../board/fold";
import type { Column } from "../board/ticket-moves";
import { extendFiles } from "./extend";

const ticket = (id: string, column: Column, archived = false): BoardTicket => ({
  id,
  title: id,
  blockedBy: [],
  column,
  reason: "",
  archived,
  rank: 0,
});

const boardOf = (...tickets: BoardTicket[]): BoardState => ({
  tickets: new Map(tickets.map((t) => [t.id, t])),
});

const text = (title: string, blockedBy = "", criteria = "- [ ] A") =>
  `title: ${title}\ncites:\nblocked_by: ${blockedBy}\nstories:\ntouches: m\n\n## What to build\n\nW\n\n## Acceptance criteria\n\n${criteria}\n\n## Checks\n`;

const run = (
  before: [string, string][],
  after: [string, string][],
  board: BoardState,
  failed: string[] = [],
) =>
  extendFiles({
    subtree: "app",
    before: before.map(([name, t]) => ({ name, text: t })),
    after: after.map(([name, t]) => ({ name, text: t })),
    board,
    failed: new Set(failed),
  });

describe("extendFiles", () => {
  test("a building ticket's changed file comes back and the report names the ticket", () => {
    const out = run(
      [["01-a.md", text("old")]],
      [["01-a.md", text("new")]],
      boardOf(ticket("app/1", "building")),
    );
    expect(out.files).toEqual([{ name: "01-a.md", text: text("old") }]);
    expect(out.report.join("\n")).toContain("app/1");
  });

  test("a done ticket's deleted file comes back, and a merging ticket's unchanged file stays quiet", () => {
    const out = run(
      [
        ["01-a.md", text("a")],
        ["02-b.md", text("b")],
      ],
      [["02-b.md", text("b")]],
      boardOf(ticket("app/1", "done"), ticket("app/2", "merging")),
    );
    expect(out.files.map((f) => f.name)).toEqual(["01-a.md", "02-b.md"]);
    expect(out.report).toHaveLength(1);
    expect(out.report[0]).toContain("app/1");
  });

  test("an open ticket whose rewrite has no acceptance criterion keeps its old text", () => {
    const bad = text("new", "", "");
    const out = run(
      [["01-a.md", text("old")]],
      [["01-a.md", bad]],
      boardOf(ticket("app/1", "ready")),
      ["01-a.md"],
    );
    expect(out.files[0]?.text).toBe(text("old"));
    expect(out.report[0]).toContain("app/1");
  });

  test("an open ticket whose rewrite passes keeps the new text under its own number", () => {
    const out = run(
      [["02-a.md", text("old")]],
      [["02-a.md", text("new")]],
      boardOf(ticket("app/2", "blocked")),
    );
    expect(out.files).toEqual([{ name: "02-a.md", text: text("new") }]);
    expect(out.report).toEqual([]);
  });

  test("an open ticket whose file the writer deleted stays deleted and is reported", () => {
    const out = run([["01-a.md", text("a")]], [], boardOf(ticket("app/1", "ready")));
    expect(out.files).toEqual([]);
    expect(out.report[0]).toContain("app/1");
  });

  test("a new file on an archived number moves after the highest and blockers follow", () => {
    const board = boardOf(
      ticket("app/1", "done"),
      ticket("app/2", "done"),
      ticket("app/3", "ready", true),
      ticket("app/4", "ready"),
    );
    const before: [string, string][] = [
      ["01-a.md", text("a")],
      ["02-b.md", text("b")],
      ["04-d.md", text("d")],
    ];
    const out = run(
      before,
      [...before, ["03-c.md", text("c")], ["05-e.md", text("e", "3")]],
      board,
    );
    const names = out.files.map((f) => f.name);
    expect(names).toEqual(["01-a.md", "02-b.md", "04-d.md", "05-c.md", "06-e.md"]);
    expect(out.files.find((f) => f.name === "06-e.md")?.text).toContain("blocked_by: 5");
  });

  test("a new file on a number the board holds and the folder never had is renumbered", () => {
    const out = run(
      [["01-a.md", text("a")]],
      [
        ["01-a.md", text("a")],
        ["03-c.md", text("c")],
      ],
      boardOf(ticket("app/1", "ready"), ticket("app/3", "ready", true), ticket("app/4", "ready")),
    );
    expect(out.files.map((f) => f.name)).toEqual(["01-a.md", "05-c.md"]);
  });

  test("two new files on one number each get their own number", () => {
    const out = run(
      [["01-a.md", text("a")]],
      [
        ["01-a.md", text("a")],
        ["09-x.md", text("x")],
        ["09-y.md", text("y")],
      ],
      boardOf(ticket("app/1", "ready")),
    );
    expect(out.files.map((f) => f.name)).toEqual(["01-a.md", "02-x.md", "03-y.md"]);
  });

  test("an open ticket's new text follows a moved blocker", () => {
    const board = boardOf(ticket("app/1", "ready"), ticket("app/2", "ready", true));
    const out = run(
      [
        ["01-a.md", text("a")],
        ["02-b.md", text("b")],
      ],
      [
        ["01-a.md", text("a", "2")],
        ["02-new.md", text("n")],
      ],
      board,
    );
    // File 2 differs from the archived one, so it is new and becomes 3.
    expect(out.files.map((f) => f.name)).toEqual(["01-a.md", "02-b.md", "03-new.md"]);
    expect(out.files[0]?.text).toContain("blocked_by: 3");
  });

  test("an archived ticket's file stays as it was, also when the writer deleted it", () => {
    const board = boardOf(ticket("app/1", "ready", true));
    const out = run([["01-a.md", text("a")]], [], board);
    expect(out.files).toEqual([{ name: "01-a.md", text: text("a") }]);
    expect(out.report).toEqual([]);
  });

  test("a follow-up ticket the board holds keeps its number and its file", () => {
    const followUp: BoardTicket = { ...ticket("app/7", "ready"), source: "app/2" };
    const out = run(
      [["07-fix.md", text("fix")]],
      [
        ["07-fix.md", text("fix")],
        ["07-other.md", text("other")],
      ],
      boardOf(ticket("app/2", "done"), followUp),
    );
    expect(out.files.map((f) => f.name)).toEqual(["07-fix.md", "08-other.md"]);
    expect(out.files[0]?.text).toBe(text("fix"));
  });

  test("a file with no number and a ticket of another subtree are left alone", () => {
    const out = run(
      [],
      [["notes.md", "x"]],
      boardOf(ticket("other/9", "done"), ticket("app/x", "done")),
    );
    expect(out.files).toEqual([{ name: "notes.md", text: "x" }]);
  });
});
