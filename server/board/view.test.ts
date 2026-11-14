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
      archived: false,
      retries: 0,
      blockers: 0,
    },
    {
      id: "t/2",
      title: "Ticket 2",
      column: "blocked",
      reason: "waits on t/1",
      running: false,
      archived: false,
      retries: 0,
      blockers: 0,
    },
  ]);
});

test("an archived ticket is shown in its kept column, flagged archived", () => {
  const { tickets } = view([planned(1), planned(2), line({ type: "ticket_archived", id: "t/1" })]);
  expect(tickets.map((t) => [t.id, t.column, t.archived])).toEqual([
    ["t/1", "ready", true],
    ["t/2", "ready", false],
  ]);
});

test("an archived ticket carries its archive reason as a note, and others carry none", () => {
  const { tickets } = view([
    planned(1),
    planned(2),
    line({ type: "ticket_archived", id: "t/1", reason: "superseded by t/9" }),
  ]);
  expect(tickets[0]?.archiveNote).toBe("superseded by t/9");
  expect(tickets[1]?.archiveNote).toBeUndefined();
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

const toDone = (n: number) => [
  toBuilding(n),
  line({ type: "ticket_moved", id: `t/${n}`, to: "merging" }),
  line({ type: "ticket_moved", id: `t/${n}`, to: "done" }),
];
const build = (n: number) =>
  line({
    type: "build_started",
    build: `b${n}`,
    id: `t/${n}`,
    pid: 1,
    cap: 3,
    stamp: { commit: "a" },
  });
const heldOut = (n: number, ...results: string[]) =>
  line({
    type: "held_out_result",
    id: `t/${n}`,
    build: `b${n}`,
    pass: 1,
    steps: results.map((result, i) => ({ step: `s${i}`, result })),
  });

test("a done ticket with red held-out steps carries the red count and its follow-up", () => {
  const lines = [
    planned(1),
    planned(2),
    line({ type: "ticket_planned", id: "t/3", title: "Fix", source: "t/1" }),
    build(1),
    ...toDone(1),
    heldOut(1, "green", "red", "red", "not-run"),
  ];
  expect(view(lines).tickets[0]?.heldOut).toEqual({ red: 2, notRun: 1, followUp: "t/3" });
});

test("only the latest held-out result counts", () => {
  const lines = [planned(1), build(1), ...toDone(1), heldOut(1, "red"), heldOut(1, "green")];
  expect(view(lines).tickets[0]?.heldOut).toBeUndefined();
});

test("a done ticket whose steps were not run has no red count", () => {
  const lines = [planned(1), build(1), ...toDone(1), heldOut(1, "not-run")];
  expect(view(lines).tickets[0]?.heldOut).toEqual({ red: 0, notRun: 1 });
});

test("a ticket that is not done shows no held-out badge", () => {
  const lines = [planned(1), build(1), heldOut(1, "red")];
  expect(view(lines).tickets[0]?.heldOut).toBeUndefined();
});

test("a ticket carries its plan id, its counted failed passes and its unfinished blockers", () => {
  const started = line({
    type: "build_started",
    build: "b1",
    id: "t/1",
    pid: 7,
    cap: 5,
    stamp: { commit: "abc" },
  });
  const pass = (n: number, cls: string) =>
    line({
      type: "pass_recorded",
      build: "b1",
      pass: n,
      result: "red",
      class: cls,
      gate: { kind: "check", name: "lint" },
    });
  const { tickets } = view([
    line({ type: "ticket_planned", id: "t/1", title: "One", plan: "p1" }),
    line({ type: "ticket_planned", id: "t/2", title: "Two", blocked_by: ["t/1", "t/3", "t/9"] }),
    line({ type: "ticket_planned", id: "t/3", title: "Three" }),
    started,
    pass(1, "code"),
    pass(2, "infra"),
    pass(3, "judge"),
  ]);
  const one = tickets.find((t) => t.id === "t/1");
  const two = tickets.find((t) => t.id === "t/2");
  expect(one).toMatchObject({ plan: "p1", retries: 2, blockers: 0 });
  expect(two?.plan).toBeUndefined();
  expect(two?.blockers).toBe(3);
});
