import { expect, test } from "bun:test";
import { emptyMap, type MapState, type Node } from "../map/fold";
import { foldBoard } from "./fold";
import { loadBoardEventTypes } from "./load-events";
import { ticketDetail } from "./ticket-detail";

await loadBoardEventTypes();

const TEXT = `title: A ticket
cites: a, missing
blocked_by: 1
stories: 3
touches: map view, decision log

## What to build

A person opens it.

## Acceptance criteria

- [ ] It opens.
- [x] It closes.

## Checks

- \`make test\`
- \`make lint\`
`;

const line = (event: object) => JSON.stringify(event);
const board = (...events: object[]) => foldBoard(events.map(line).join("\n")).board;
const planned = (n: number, extra = {}) => ({
  type: "ticket_planned",
  id: `t/${n}`,
  title: `T${n}`,
  ...extra,
});
const build = (id: string, name = "b1", cap = 5) => ({
  type: "build_started",
  build: name,
  id,
  pid: 1,
  cap,
  stamp: { commit: "abc" },
});
const decision = (id: string) => ({
  type: "decision_recorded",
  id,
  question: "q",
  options: [{ label: "x" }, { label: "y" }],
  chosen: 0,
  rule: "A rule",
  why: "w",
  review: "r",
  refines: "a",
  basis: [],
});

function mapWith(cards: Record<string, { ghost?: boolean; title?: string }>): MapState {
  const map = emptyMap();
  for (const [id, c] of Object.entries(cards)) {
    map.nodes.set(id, {
      id,
      kind: "card",
      title: c.title ?? `Card ${id}`,
      ghost: c.ghost ?? false,
    } as Node);
  }
  return map;
}

test("a ticket the board does not hold has no detail", () => {
  expect(
    ticketDetail({ board: board(), map: emptyMap(), id: "t/1", running: false }),
  ).toBeUndefined();
});

test("the brief, the cited cards, the blockers, the touches and the checks come from the file and the board", () => {
  const detail = ticketDetail({
    board: board(planned(1), planned(2, { blocked_by: ["t/1"] })),
    map: mapWith({ a: {} }),
    id: "t/2",
    ticketText: TEXT,
    running: false,
  });
  expect(detail?.brief).toEqual({
    what: "A person opens it.",
    criteria: [
      { text: "It opens.", done: false },
      { text: "It closes.", done: true },
    ],
  });
  expect(detail?.cites).toEqual([{ id: "a", title: "Card a" }, { id: "missing" }]);
  expect(detail?.blockers).toEqual([{ id: "t/1", column: "ready" }]);
  expect(detail?.touches).toEqual(["map view", "decision log"]);
  expect(detail?.checks).toEqual(["make test", "make lint"]);
  expect(detail?.log).toBeUndefined();
  expect(detail?.decisions).toBeUndefined();
});

test("a missing ticket file leaves the brief out and falls back to the planned card versions", () => {
  const detail = ticketDetail({
    board: board(planned(1, { cards: { a: 3 } }), planned(2, { blocked_by: ["t/9"] })),
    map: mapWith({ a: {} }),
    id: "t/1",
    running: false,
  });
  expect(detail?.brief).toBeUndefined();
  expect(detail?.cites).toEqual([{ id: "a", title: "Card a" }]);
  const unknown = ticketDetail({
    board: board(planned(2, { blocked_by: ["t/9"] })),
    map: emptyMap(),
    id: "t/2",
    running: false,
  });
  expect(unknown?.blockers).toEqual([{ id: "t/9" }]);
});

test("retries count the failed passes that cost a retry, against the cap of the latest build", () => {
  const detail = ticketDetail({
    board: board(
      planned(1),
      build("t/1", "b1", 4),
      {
        type: "pass_recorded",
        build: "b1",
        pass: 1,
        result: "red",
        class: "code",
        gate: { kind: "check", name: "test" },
      },
      {
        type: "pass_recorded",
        build: "b1",
        pass: 2,
        result: "red",
        class: "env",
        gate: { kind: "check", name: "test" },
      },
      { type: "pass_recorded", build: "b1", pass: 3, result: "green" },
    ),
    map: emptyMap(),
    id: "t/1",
    running: false,
  });
  expect(detail?.retries).toEqual({ spent: 1, cap: 4 });
  const none = ticketDetail({
    board: board(planned(1)),
    map: emptyMap(),
    id: "t/1",
    running: false,
  });
  expect(none?.retries).toEqual({ spent: 0 });
});

test("a building ticket carries its log, and any other ticket does not", () => {
  const events = [planned(1), { type: "ticket_moved", id: "t/1", to: "building" }];
  const log = [{ at: "2026-11-09T10:00:00.000Z", text: "Bash make test", overseer: false }];
  const building = ticketDetail({
    board: board(...events),
    map: emptyMap(),
    id: "t/1",
    log,
    running: true,
  });
  expect(building?.log).toEqual(log);
  expect(building?.running).toBe(true);
  const quiet = ticketDetail({
    board: board(...events),
    map: emptyMap(),
    id: "t/1",
    running: true,
  });
  expect(quiet?.log).toEqual([]);
});

test("decisions mark each card proposal, accepted or gone", () => {
  const b = board(
    planned(1),
    build("t/1"),
    decision("t/1"),
    decision("t/1"),
    decision("t/1"),
    decision("t/1"),
    { type: "decision_proposed", id: "t/1 d1", card: "c1" },
    { type: "decision_proposed", id: "t/1 d2", card: "c2" },
    { type: "decision_proposed", id: "t/1 d3", card: "c3" },
  );
  const detail = ticketDetail({
    board: b,
    map: mapWith({ c1: { ghost: true, title: "Proposed" }, c2: { title: "Accepted" } }),
    id: "t/1",
    running: false,
  });
  expect(detail?.decisions?.cards).toEqual([
    { id: "c1", title: "Proposed", state: "proposal" },
    { id: "c2", title: "Accepted", state: "accepted" },
    { id: "c3", title: "A rule", state: "gone" },
  ]);
});

test("with no decision card, the followed cards of the closed obligations are named", () => {
  const map = mapWith({ a: {}, b: {} });
  map.obligations = {
    o1: {
      build: "b1",
      ticket: "t/1",
      cards: ["a"],
      closed: { how: "followed", cards: ["a", "b"] },
    },
    o2: { build: "b2", ticket: "t/1", cards: [], closed: { how: "decided", cards: [] } },
    o3: { build: "b3", ticket: "t/2", cards: [], closed: { how: "followed", cards: ["x"] } },
  };
  const detail = ticketDetail({
    board: board(planned(1), build("t/1")),
    map,
    id: "t/1",
    running: false,
  });
  expect(detail?.decisions).toEqual({ cards: [], followed: ["a", "b"] });
});

test("the tickets that name a ticket as a blocker are the tickets it blocks, with their columns", () => {
  const detail = ticketDetail({
    board: board(
      planned(1),
      planned(2, { blocked_by: ["t/1"] }),
      planned(3, { blocked_by: ["t/1", "t/2"] }),
      planned(4),
    ),
    map: emptyMap(),
    id: "t/1",
    running: false,
  });
  expect(detail?.blocks).toEqual([
    { id: "t/2", column: "ready" },
    { id: "t/3", column: "ready" },
  ]);
  const none = ticketDetail({
    board: board(planned(1)),
    map: emptyMap(),
    id: "t/1",
    running: false,
  });
  expect(none?.blocks).toEqual([]);
});

test("the status facts carry the state time, the latest build's end, its failed passes and the merge commit", () => {
  const at = "2026-11-14T09:00:00.000Z";
  const red = (pass: number, gate: object, extra = {}) => ({
    type: "pass_recorded",
    build: "b2",
    pass,
    result: "red",
    gate,
    class: "judge",
    ...extra,
  });
  const failed = ticketDetail({
    board: board(
      planned(1),
      { type: "ticket_moved", id: "t/1", to: "building" },
      build("t/1", "b1"),
      { type: "build_ended", build: "b1", result: "broken", reason: "r" },
      build("t/1", "b2"),
      red(1, { kind: "check", name: "lint" }),
      red(2, { kind: "grader", card: "c" }, { stoppedBy: undefined }),
      { type: "build_ended", build: "b2", result: "capped", reason: "r", at },
      { type: "ticket_moved", id: "t/1", to: "ready", reason: "capped", at },
    ),
    map: emptyMap(),
    id: "t/1",
    running: false,
  });
  expect(failed?.status).toEqual({
    since: at,
    build: { number: 2, ended: "capped", endedAt: at },
    failures: [
      { label: "2 - 1", gate: { kind: "check", name: "lint" }, class: "judge" },
      { label: "2 - 2", gate: { kind: "grader", card: "c" }, class: "judge" },
    ],
  });

  const live = ticketDetail({
    board: board(
      planned(1),
      { type: "ticket_moved", id: "t/1", to: "building" },
      build("t/1", "b1"),
      { type: "pass_recorded", build: "b1", pass: 1, result: "stopped", stoppedBy: "archive" },
    ),
    map: emptyMap(),
    id: "t/1",
    running: true,
  });
  expect(live?.status.livePass).toBe("1 - 2");
  expect(live?.status.failures).toEqual([]);

  const done = ticketDetail({
    board: board(
      planned(1),
      { type: "ticket_moved", id: "t/1", to: "building" },
      { type: "ticket_moved", id: "t/1", to: "merging" },
      { type: "ticket_merged", id: "t/1", commit: "c0ffee1", base: "b0", red: [] },
      { type: "ticket_moved", id: "t/1", to: "done" },
    ),
    map: emptyMap(),
    id: "t/1",
    running: false,
  });
  expect(done?.status).toEqual({ failures: [], mergeCommit: "c0ffee1" });
});
