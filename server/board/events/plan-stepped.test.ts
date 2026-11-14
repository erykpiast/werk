import { beforeAll, describe, expect, test } from "bun:test";
import { foldBoard } from "../fold";
import { loadBoardEventTypes } from "../load-events";

beforeAll(loadBoardEventTypes);

const stamp = { commit: "c" };
const line = (event: object) => JSON.stringify(event);
const started = (extra: object = {}) =>
  line({ type: "plan_started", plan: "p", subtree: "s", pid: 7, stamp, ...extra });
const rules = (...lines: string[]) => foldBoard(lines.join("\n")).setAside.map((a) => a.rule);

describe("planStepped", () => {
  test("records the step the plan reached", () => {
    const { board } = foldBoard(
      [started(), line({ type: "plan_stepped", plan: "p", step: "ticket writer" })].join("\n"),
    );
    expect(board.plans?.p?.step).toBe("ticket writer");
  });

  test("a step of an unknown plan, an ended plan or an unknown step is set aside", () => {
    expect(rules(line({ type: "plan_stepped", plan: "p", step: "spec writer" }))[0]).toContain(
      "no start",
    );
    expect(rules(started(), line({ type: "plan_stepped", plan: "p", step: "x" }))[0]).toContain(
      "a plan step is",
    );
    const ended = line({ type: "plan_ended", plan: "p", how: "ok", reason: "r" });
    expect(
      rules(started(), ended, line({ type: "plan_stepped", plan: "p", step: "spec writer" }))[0],
    ).toContain("already ended");
    expect(rules(line({ type: "plan_stepped", step: "spec writer" }))[0]).toContain(
      "names its plan",
    );
  });
});
