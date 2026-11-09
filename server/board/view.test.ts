import { expect, test } from "bun:test";
import { foldBoard } from "./fold";
import { loadBoardEventTypes } from "./load-events";
import { boardView } from "./view";

await loadBoardEventTypes();

const line = (event: object) => JSON.stringify(event);
const planned = (n: number, title = `Ticket ${n}`) =>
  line({ type: "ticket_planned", id: `t/${n}`, title });
const toBuilding = (n: number) => line({ type: "ticket_moved", id: `t/${n}`, to: "building" });
const started = (session: string, ticket: string | undefined, pid = 42) =>
  line({ type: "session_started", session, pid, log: `${session}.jsonl`, ticket });

function view(lines: string[], alive: (pid: number) => boolean = () => true) {
  return boardView(foldBoard(lines.join("\n")).board, alive);
}

test("the columns are the five ticket states, in order", () => {
  expect(view([]).columns).toEqual(["blocked", "ready", "building", "merging", "done"]);
});

test("each ticket carries its id, title, column and reason, in rank order", () => {
  const { tickets } = view([
    planned(1),
    planned(2),
    line({ type: "ticket_moved", id: "t/2", to: "blocked", reason: "waits on t/1" }),
  ]);
  expect(tickets).toEqual([
    {
      id: "t/1",
      title: "Ticket 1",
      column: "ready",
      reason: "",
      running: false,
      passes: [],
      counted: 0,
      cap: 5,
    },
    {
      id: "t/2",
      title: "Ticket 2",
      column: "blocked",
      reason: "waits on t/1",
      running: false,
      passes: [],
      counted: 0,
      cap: 5,
    },
  ]);
});

test("an archived ticket is not shown", () => {
  const { tickets } = view([planned(1), planned(2), line({ type: "ticket_archived", id: "t/1" })]);
  expect(tickets.map((t) => t.id)).toEqual(["t/2"]);
});

test("a building ticket runs while its session has a start, no end and a live process", () => {
  const lines = [planned(1), toBuilding(1), started("s1", "t/1")];
  expect(view(lines, () => true).tickets[0]?.running).toBe(true);
});

test("a building ticket whose process is dead does not run", () => {
  const lines = [planned(1), toBuilding(1), started("s1", "t/1")];
  expect(view(lines, () => false).tickets[0]?.running).toBe(false);
});

test("an ended session does not run, with the process alive", () => {
  const lines = [
    planned(1),
    toBuilding(1),
    started("s1", "t/1"),
    line({ type: "session_ended", session: "s1" }),
  ];
  expect(view(lines, () => true).tickets[0]?.running).toBe(false);
});

test("a session runs only the ticket it names, and a session with no ticket runs none", () => {
  const lines = [
    planned(1),
    planned(2),
    toBuilding(1),
    toBuilding(2),
    started("s1", "t/1"),
    started("s2", undefined),
  ];
  expect(view(lines).tickets.map((t) => t.running)).toEqual([true, false]);
});

test("a ticket outside the building column does not run", () => {
  const lines = [planned(1), started("s1", "t/1")];
  expect(view(lines).tickets[0]?.running).toBe(false);
});

test("a ticket carries its passes, a grey free pass and the counted total against its cap", () => {
  const pass = (n: number, cls: string) =>
    line({ type: "pass_recorded", build: "b1", pass: n, result: "red", class: cls });
  const [ticket] = view([
    planned(1),
    line({
      type: "build_started",
      build: "b1",
      id: "t/1",
      pid: 1,
      cap: 5,
      stamp: { commit: "abc" },
    }),
    pass(1, "code"),
    pass(2, "env"),
  ]).tickets;
  expect(ticket?.passes.map((p) => p.free)).toEqual([false, true]);
  expect(ticket?.counted).toBe(1);
  expect(ticket?.cap).toBe(5);
});
