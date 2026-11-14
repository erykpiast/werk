// The named behaviours of the plan card fold. See #ui-board-plan.
import { describe, expect, test } from "bun:test";
import { foldBoard } from "./fold";
import { loadBoardEventTypes } from "./load-events";
import { planCard, planCards, plannedSubtrees, subtreeOf } from "./plan-card";

await loadBoardEventTypes();
const board = (...events: object[]) =>
  foldBoard(events.map((e) => JSON.stringify(e)).join("\n")).board;
const stamp = { commit: "c" };
const planStarted = (plan: string, subtree: string, pid = 1) => ({
  type: "plan_started",
  plan,
  subtree,
  pid,
  stamp,
});
const planEnded = (plan: string, how: string, reason = "why") => ({
  type: "plan_ended",
  plan,
  how,
  reason,
});
const planned = (id: string) => ({ type: "ticket_planned", id, title: `T ${id}` });
const moved = (id: string, to: string) => ({ type: "ticket_moved", id, to, reason: "r" });
const done = (id: string) => [moved(id, "building"), moved(id, "merging"), moved(id, "done")];
const runStarted = (run: string, subtree: string, pid = 1) => ({
  type: "run_started",
  run,
  subtree,
  pid,
  stamp,
});
const alive = () => true;
const dead = () => false;

describe("planCard", () => {
  test("a plan that runs with a live process is creating, with its step", () => {
    const b = board(planStarted("p", "s"), {
      type: "plan_stepped",
      plan: "p",
      step: "spec writer",
    });
    expect(planCard(b, "s", alive)).toMatchObject({
      state: "creating",
      plan: "p",
      step: "spec writer",
      tickets: 0,
    });
  });

  test("a plan with no end and a dead process is stopped, without a reason from the log", () => {
    const card = planCard(board(planStarted("p", "s")), "s", dead);
    expect(card).toMatchObject({ state: "stopped", reason: "its process is gone with no end" });
  });

  test("a plan that ended stopped or failed shows its reason", () => {
    const stopped = board(planStarted("p", "s"), planEnded("p", "stopped", "an open card"));
    expect(planCard(stopped, "s", alive)).toMatchObject({
      state: "stopped",
      reason: "an open card",
    });
    const failed = board(planStarted("p", "s"), planEnded("p", "failed", "a check failed"));
    expect(planCard(failed, "s", alive).reason).toBe("a check failed");
  });

  test("a plan that ended ok with an open ticket is building, and counts the tickets", () => {
    const b = board(planStarted("p", "s"), planned("s/1"), planned("s/2"), planEnded("p", "ok"));
    expect(planCard(b, "s", alive)).toMatchObject({ state: "building", tickets: 2 });
  });

  test("every ticket done or archived with the run not ended is a final check", () => {
    const b = board(
      planStarted("p", "s"),
      planned("s/1"),
      planned("s/2"),
      planEnded("p", "ok"),
      runStarted("r", "s"),
      ...done("s/1"),
      { type: "ticket_archived", id: "s/2", reason: "r", actor: "you" },
    );
    expect(planCard(b, "s", alive)).toMatchObject({ state: "final check", tickets: 1 });
  });

  test("a run that ended finished is done", () => {
    const b = board(planned("s/1"), runStarted("r", "s"), ...done("s/1"), {
      type: "run_ended",
      run: "r",
      how: "finished",
      reason: "all merged",
    });
    expect(planCard(b, "s", alive).state).toBe("done");
  });

  test("a run that ended any other way, or lost its process, is stopped", () => {
    const ended = board(planned("s/1"), runStarted("r", "s"), {
      type: "run_ended",
      run: "r",
      how: "stopped",
      reason: "stopped by SIGINT",
    });
    expect(planCard(ended, "s", alive)).toMatchObject({
      state: "stopped",
      reason: "stopped by SIGINT",
    });
    const lost = board(planned("s/1"), runStarted("r", "s"));
    expect(planCard(lost, "s", dead).reason).toBe("its process is gone with no end");
  });

  test("a run started after a failed plan shows the run", () => {
    const b = board(
      planStarted("p", "s"),
      planned("s/1"),
      planEnded("p", "failed", "a set check failed"),
      runStarted("r", "s"),
    );
    expect(planCard(b, "s", alive).state).toBe("building");
  });

  test("a run of another subtree never hides a stopped plan", () => {
    const b = board(
      planStarted("p", "a"),
      planEnded("p", "stopped", "an open card"),
      runStarted("r", "b"),
    );
    expect(planCard(b, "a", alive)).toMatchObject({ state: "stopped", reason: "an open card" });
  });

  test("a second plan of a subtree updates the same card", () => {
    const b = board(
      planStarted("p", "s"),
      planned("s/1"),
      planEnded("p", "stopped", "first"),
      planStarted("p", "s", 2),
    );
    const cards = planCards(b, alive);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ state: "creating", tickets: 1 });
  });

  test("a subtree with tickets and no plan record still has a card", () => {
    expect(planCard(board(planned("s/1")), "s", alive)).toMatchObject({
      state: "building",
      tickets: 1,
    });
    expect(planCard(board(planned("s/1")), "s", alive).plan).toBeUndefined();
  });

  test("a plan with no ticket yet and an ok end is building with a count of zero", () => {
    const b = board(planStarted("p", "s"), planEnded("p", "ok"));
    expect(planCard(b, "s", alive)).toMatchObject({ state: "building", tickets: 0 });
  });
});

describe("planCards", () => {
  test("lists subtrees in the order they were first planned, then subtrees with only tickets", () => {
    const b = board(planned("loose/1"), planStarted("pb", "b"), planStarted("pa", "a"));
    expect(plannedSubtrees(b)).toEqual(["b", "a", "loose"]);
    expect(planCards(b, alive).map((c) => c.subtree)).toEqual(["b", "a", "loose"]);
  });

  test("subtreeOf is the id up to the last slash", () => {
    expect(subtreeOf("a/b/3")).toBe("a/b");
  });
});
