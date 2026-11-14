// The named behaviours of the plan drawer's detail. See #ui-board-plan.
import { describe, expect, test } from "bun:test";
import type { Step } from "../pipeline/fold";
import { foldBoard } from "./fold";
import { loadBoardEventTypes } from "./load-events";
import type { LogLine } from "./log-line";
import { planDetail, runStartedAt } from "./plan-detail";

await loadBoardEventTypes();
const board = (...events: object[]) =>
  foldBoard(events.map((e) => JSON.stringify(e)).join("\n")).board;
const stamp = { commit: "c" };
const planStarted = { type: "plan_started", plan: "plan-s", subtree: "s", pid: 1, stamp };
const planEnded = { type: "plan_ended", plan: "plan-s", how: "ok", reason: "all checks passed" };
const planned = (id: string) => ({ type: "ticket_planned", id, title: `T ${id}`, plan: "plan-s" });
const alive = () => true;

const step = (run: string, stepId: string, name: string, extra: Partial<Step> = {}): Step => ({
  run,
  stepId,
  step: name,
  startedAt: "2026-11-09T10:00:00.000Z",
  ...extra,
});
const ended = { endedAt: "2026-11-09T10:05:00.000Z", wallMs: 1, result: "ok" };
const line = (text: string): LogLine => ({ at: "2026-11-09T10:00:00.000Z", text, overseer: false });
const logs = (stepId: string) => [line(`line of ${stepId}`)];

const FILE = (title: string) => `title: ${title}\ncites:\nblocked_by:\nstories:\ntouches:\n`;

describe("planDetail", () => {
  test("a plan that is still creating shows the ticket writer as not started", () => {
    const detail = planDetail({
      board: board(planStarted),
      steps: [step("plan-s", "w1", "spec-writer")],
      subtree: "s",
      files: [],
      readLog: logs,
      alive,
    });
    expect(detail.state).toBe("creating");
    expect(detail.specWriter).toEqual({ state: "running", lines: [line("line of w1")] });
    expect(detail.ticketWriter).toEqual({ state: "not-started" });
    expect(detail.finalCheck).toEqual({ state: "not-started" });
    expect(detail.spec).toBeUndefined();
    expect(detail.end).toBeUndefined();
  });

  test("both writers' logs, the spec, the tickets and the end are in the detail", () => {
    const detail = planDetail({
      board: board(planStarted, planEnded, planned("s/1"), planned("s/2")),
      steps: [
        step("plan-s", "w1", "spec-writer", ended),
        step("plan-s", "w2", "ticket-writer", { ...ended, result: "failed" }),
        step("other", "w3", "ticket-writer"),
      ],
      subtree: "s",
      spec: "The spec.",
      files: [
        { name: "02-two.md", text: FILE("Second") },
        { name: "01-one.md", text: FILE("First") },
        { name: "notes.md", text: "no number" },
        { name: "03-three.md", text: FILE("Third") },
      ],
      readLog: logs,
      alive,
    });
    expect(detail.plan).toBe("plan-s");
    expect(detail.specWriter).toMatchObject({ state: "ended", result: "ok" });
    expect(detail.ticketWriter).toMatchObject({ state: "ended", result: "failed" });
    expect(detail.spec).toBe("The spec.");
    expect(detail.end).toEqual({ how: "ok", reason: "all checks passed" });
    expect(detail.tickets).toEqual([
      { id: "s/1", number: 1, title: "First", column: "ready", archived: false },
      { id: "s/2", number: 2, title: "Second", column: "ready", archived: false },
      { number: 3, title: "Third", archived: false },
    ]);
  });

  test("a log that cannot be read is a failed part, and the rest of the detail stays", () => {
    const detail = planDetail({
      board: board(planStarted),
      steps: [step("plan-s", "w1", "spec-writer")],
      subtree: "s",
      files: [],
      readLog: () => {
        throw new Error("EIO");
      },
      alive,
    });
    expect(detail.specWriter).toEqual({ state: "failed" });
    expect(detail.state).toBe("creating");
  });

  test("a writer with no end under a plan whose process is gone is ended with that said", () => {
    const detail = planDetail({
      board: board(planStarted),
      steps: [step("plan-s", "w1", "spec-writer")],
      subtree: "s",
      files: [],
      readLog: logs,
      alive: () => false,
    });
    expect(detail.state).toBe("stopped");
    expect(detail.specWriter).toMatchObject({ state: "ended", result: "no end was recorded" });
  });

  test("while the run works on its final check, the open binder session of the main line is its log", () => {
    const start = Date.parse("2026-11-09T09:00:00.000Z");
    const run = `run-s-${start.toString(36)}`;
    const detail = planDetail({
      board: board(
        planStarted,
        planEnded,
        planned("s/1"),
        { type: "ticket_moved", id: "s/1", to: "building", reason: "r" },
        { type: "ticket_moved", id: "s/1", to: "merging", reason: "r" },
        { type: "ticket_moved", id: "s/1", to: "done", reason: "r" },
        { type: "run_started", run, subtree: "s", pid: 1, stamp },
      ),
      steps: [
        step("main-abc", "old", "binder", { startedAt: "2026-11-09T08:00:00.000Z", ...ended }),
        step("main-abc", "b1", "binder"),
        step(run, "own", "binder"),
      ],
      subtree: "s",
      files: [],
      readLog: logs,
      alive,
    });
    expect(detail.state).toBe("final check");
    expect(detail.finalCheck).toEqual({ state: "running", lines: [line("line of b1")] });
  });

  test("tickets with no plan record have no plan id, and the end says so", () => {
    const detail = planDetail({
      board: board({ type: "ticket_planned", id: "s/1", title: "T" }),
      steps: [],
      subtree: "s",
      files: [],
      readLog: logs,
      alive,
    });
    expect(detail.plan).toBeUndefined();
    expect(detail.ticketWriter).toEqual({ state: "not-started" });
  });
});

describe("runStartedAt", () => {
  test("reads the start time from the end of a run id", () => {
    expect(runStartedAt(`run-a-b-${(123456).toString(36)}`)).toBe(123456);
  });
  test("a run id with no time gives none", () => {
    expect(runStartedAt("run-x-Y!")).toBeUndefined();
  });
});
