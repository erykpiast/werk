import { describe, expect, test } from "bun:test";
import { type SchedTicket, schedule, touchKey } from "./scheduler";

let rank = 0;
const t = (id: string, over: Partial<SchedTicket> = {}): SchedTicket => ({
  id,
  column: "ready",
  archived: false,
  marked: false,
  blockedBy: [],
  reason: "",
  rank: rank++,
  touches: [],
  ...over,
});
const run = (tickets: SchedTicket[], over: Partial<Parameters<typeof schedule>[0]> = {}) =>
  schedule({ tickets, active: [], cap: 3, ...over });

describe("scheduler", () => {
  test("a touches name is compared trimmed and in lower case", () => {
    expect(touchKey("  Map View ")).toBe("map view");
  });

  test("two independent ready tickets start together", () => {
    expect(run([t("s/1", { touches: ["a"] }), t("s/2", { touches: ["b"] })]).start).toEqual([
      "s/1",
      "s/2",
    ]);
  });

  test("two tickets that share a touches name in any letter case never start together", () => {
    const plan = run([t("s/1", { touches: ["Map View"] }), t("s/2", { touches: [" map VIEW "] })]);
    expect(plan.start).toEqual(["s/1"]);
  });

  test("a ticket that shares a name with one that builds now waits", () => {
    const tickets = [
      t("s/1", { column: "building", touches: ["a"] }),
      t("s/2", { touches: ["A"] }),
      t("s/3", { touches: ["c"] }),
    ];
    expect(run(tickets, { active: ["s/1"] }).start).toEqual(["s/3"]);
  });

  test("at most the cap of tickets build at once, counting the ones building now", () => {
    const tickets = [t("s/1", { column: "building" }), t("s/2"), t("s/3"), t("s/4")];
    expect(run(tickets, { active: ["s/1"] }).start).toEqual(["s/2", "s/3"]);
    expect(run(tickets, { active: ["s/1"], cap: 1 }).start).toEqual([]);
  });

  test("a ticket with an open blocker does not start, and a merged blocker lets it", () => {
    const open = [t("s/1"), t("s/2", { blockedBy: ["s/1"] })];
    expect(run(open).start).toEqual(["s/1"]);
    const merged = [t("s/1", { column: "done" }), t("s/2", { blockedBy: ["s/1"] })];
    expect(run(merged).start).toEqual(["s/2"]);
  });

  test("an archived or marked ticket does not start", () => {
    expect(run([t("s/1", { archived: true }), t("s/2", { marked: true })]).start).toEqual([]);
  });

  test("a ticket that an earlier stop left goes before the rest, and so does one in building", () => {
    const tickets = [
      t("s/1"),
      t("s/2", { reason: "run stopped: signal" }),
      t("s/3", { column: "building" }),
    ];
    expect(run(tickets, { cap: 2 }).start).toEqual(["s/2", "s/3"]);
  });

  test("a blocked ticket that waits is released when every blocker has merged", () => {
    const tickets = [
      t("s/1", { column: "done" }),
      t("s/2", { column: "done" }),
      t("s/3", { column: "blocked", reason: "waits on s/1", blockedBy: ["s/1", "s/2"] }),
      t("s/4", { column: "blocked", reason: "waits on s/5", blockedBy: ["s/5"] }),
      t("s/5", { column: "blocked", reason: "stuck: red at its cap" }),
    ];
    expect(run(tickets).release).toEqual(["s/3"]);
  });

  test("a ticket held by a failed set check or parked as stuck is never released", () => {
    const tickets = [
      t("s/1", { column: "blocked", reason: "blocked-by: cycle" }),
      t("s/2", { column: "blocked", reason: "stuck: red", blockedBy: [] }),
    ];
    const plan = run(tickets);
    expect(plan.release).toEqual([]);
    expect(plan.finished).toBe(true);
  });

  test("the merge queue takes merging tickets in order, a ticket that conflicted first", () => {
    const tickets = [t("s/1", { column: "merging" }), t("s/2", { column: "merging" })];
    expect(run(tickets).merge).toEqual(["s/1", "s/2"]);
    expect(run(tickets, { conflicted: ["s/2"] }).merge).toEqual(["s/2", "s/1"]);
  });

  test("the run is finished only when nothing builds, merges or can start", () => {
    expect(run([t("s/1", { column: "done" })]).finished).toBe(true);
    expect(run([t("s/1")]).finished).toBe(false);
    expect(run([t("s/1", { column: "building" })], { active: ["s/1"] }).finished).toBe(false);
    expect(run([t("s/1", { column: "merging" })]).finished).toBe(false);
  });

  test("a ticket that waits on a parked ticket does not keep the run going", () => {
    const tickets = [
      t("s/1", { column: "blocked", reason: "stuck: red" }),
      t("s/2", { column: "blocked", reason: "waits on s/1", blockedBy: ["s/1"] }),
      t("s/3", { column: "done" }),
    ];
    expect(run(tickets).finished).toBe(true);
  });
});
