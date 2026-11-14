import { beforeAll, describe, expect, test } from "bun:test";
import { foldBoard } from "../fold";
import { loadBoardEventTypes } from "../load-events";

beforeAll(loadBoardEventTypes);

const stamp = { commit: "c" };
const line = (event: object) => JSON.stringify(event);
const started = (extra: object = {}) =>
  line({ type: "plan_started", plan: "p", subtree: "s", pid: 7, stamp, ...extra });
const rules = (...lines: string[]) => foldBoard(lines.join("\n")).setAside.map((a) => a.rule);

describe("planStarted", () => {
  test("records the subtree, the process and the runs held before it", () => {
    const { board } = foldBoard(started());
    expect(board.plans?.p).toEqual({ subtree: "s", pid: 7, runsBefore: 0 });
  });

  test("a second start of the plan clears the step and the end", () => {
    const { board } = foldBoard(
      [
        started(),
        line({ type: "plan_stepped", plan: "p", step: "spec writer" }),
        line({ type: "plan_ended", plan: "p", how: "stopped", reason: "r" }),
        started({ pid: 8 }),
      ].join("\n"),
    );
    expect(board.plans?.p).toEqual({ subtree: "s", pid: 8, runsBefore: 0 });
  });

  test("needs a plan, a subtree, a process and a stamp", () => {
    expect(rules(started({ plan: "" }))[0]).toContain("plan id");
    expect(rules(started({ subtree: "" }))[0]).toContain("subtree");
    expect(rules(started({ pid: 0 }))[0]).toContain("process");
    expect(rules(started({ stamp: {} }))[0]).toContain("stamp");
  });
});
