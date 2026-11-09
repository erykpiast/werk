import { describe, expect, test } from "bun:test";
import { emptyBoard } from "../board/fold";
import type { Column } from "../board/ticket-moves";
import { ownChecks } from "./own-checks";
import { parseTicket } from "./parse";
import { type PlaceInput, placeEvents } from "./place-plan";
import { blockedBy } from "./set-checks";

const text = (blocked: string, cites = "x") => `title: Title
cites: ${cites}
blocked_by: ${blocked}
stories: 1
touches: map view

## What to build

Text.

## Acceptance criteria

- [ ] One.

## Checks

- \`make test\`
`;

function input(files: Record<string, string>, extra: Partial<PlaceInput> = {}): PlaceInput {
  const tickets = Object.entries(files).map(([name, body]) => parseTicket(name, body));
  const own = tickets.flatMap(ownChecks);
  const bad = new Set(own.map((f) => f.ticket));
  const passed = tickets.filter((t) => !bad.has(t.name));
  return {
    subtree: "s",
    tickets,
    passed,
    own,
    set: blockedBy(passed),
    board: emptyBoard(),
    version: (card) => (card === "x" ? 7 : 0),
    ...extra,
  };
}

function boardWith(id: string, column: Column) {
  const board = emptyBoard();
  board.tickets.set(id, {
    id,
    title: "Old",
    blockedBy: [],
    column,
    reason: "",
    archived: false,
    rank: 0,
  });
  return board;
}

describe("placeEvents", () => {
  test("a ticket with no blocker is planned in ready and records the cited card versions", () => {
    const { events, report } = placeEvents(input({ "01-a.md": text("") }));
    expect(events).toEqual([
      { type: "ticket_planned", id: "s/1", title: "Title", blocked_by: [], cards: { x: 7 } },
    ]);
    expect(report).toEqual(["placed s/1 in ready"]);
  });

  test("a ticket that waits on an unmerged ticket goes to blocked with the blockers as its reason", () => {
    const { events } = placeEvents(
      input(
        { "01-a.md": text(""), "02-b.md": text("1"), "03-c.md": text("1, 2") },
        { actor: "agent" },
      ),
    );
    const moves = events.filter((e) => e.type === "ticket_moved");
    expect(moves).toEqual([
      { type: "ticket_moved", id: "s/2", to: "blocked", reason: "waits on s/1", actor: "agent" },
      {
        type: "ticket_moved",
        id: "s/3",
        to: "blocked",
        reason: "waits on s/1, s/2",
        actor: "agent",
      },
    ]);
  });

  test("a blocker that is done on the board does not hold a ticket", () => {
    const { events } = placeEvents(
      input({ "01-a.md": text(""), "02-b.md": text("1") }, { board: boardWith("s/1", "done") }),
    );
    expect(events.map((e) => e.type)).toEqual(["ticket_planned"]);
  });

  test("a missing blocker blocks only the ticket that names it, with the check as the reason", () => {
    const { events } = placeEvents(input({ "01-a.md": text("9"), "02-b.md": text("") }));
    expect(events.filter((e) => e.type === "ticket_moved")).toEqual([
      {
        type: "ticket_moved",
        id: "s/1",
        to: "blocked",
        reason: "blocked-by: blocked_by: blocker 9 is not a ticket in the set",
      },
    ]);
  });

  test("a ticket that fails its own checks and a file with no number stay off the board", () => {
    const { events, report } = placeEvents(
      input({
        "01-a.md": `${text("")}\nSee server/map/fold.ts.`,
        "02-b.md": text(""),
        "extra.md": text(""),
      }),
    );
    const planned = events.filter((e) => e.type === "ticket_planned").map((e) => e.id);
    expect(planned).toEqual(["s/2"]);
    expect(report).toContain("off the board: 01-a.md fails its own checks");
    expect(report).toContain("off the board: extra.md has no number in its file name");
  });

  test("a replan rewrites an open ticket and keeps its column", () => {
    const { events, report } = placeEvents(
      input({ "01-a.md": text("") }, { board: boardWith("s/1", "blocked") }),
    );
    expect(events).toHaveLength(1);
    expect(report).toEqual(["replanned s/1 in blocked"]);
    const ready = placeEvents(input({ "01-a.md": text("") }, { board: boardWith("s/1", "ready") }));
    expect(ready.report).toEqual(["replanned s/1 in ready"]);
  });

  test("a replan leaves a building, merging or done ticket as it is and reports it", () => {
    for (const column of ["building", "merging", "done"] as const) {
      const { events, report } = placeEvents(
        input({ "01-a.md": text("") }, { board: boardWith("s/1", column) }),
      );
      expect(events).toEqual([]);
      expect(report).toEqual([`left s/1 as it is: ${column}`]);
    }
  });

  test("a ready ticket that a blocked_by failure now names moves to blocked", () => {
    const { events } = placeEvents(
      input({ "01-a.md": text("1") }, { board: boardWith("s/1", "ready") }),
    );
    expect(events.at(-1)).toMatchObject({ type: "ticket_moved", id: "s/1", to: "blocked" });
    expect(events[0]).toMatchObject({ blocked_by: [] });
  });
});
