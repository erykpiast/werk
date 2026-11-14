import { beforeAll, describe, expect, test } from "bun:test";
import { foldBoard } from "../fold";
import { loadBoardEventTypes } from "../load-events";

beforeAll(loadBoardEventTypes);

const stamp = { commit: "c" };
const line = (event: object) => JSON.stringify(event);
const started = (extra: object = {}) =>
  line({ type: "plan_started", plan: "p", subtree: "s", pid: 7, stamp, ...extra });
const rules = (...lines: string[]) => foldBoard(lines.join("\n")).setAside.map((a) => a.rule);

const ended = (extra: object = {}) =>
  line({ type: "plan_ended", plan: "p", how: "ok", reason: "r", ...extra });

describe("planEnded", () => {
  test("records how and why, and drops the step", () => {
    const { board } = foldBoard(
      [started(), line({ type: "plan_stepped", plan: "p", step: "spec writer" }), ended()].join(
        "\n",
      ),
    );
    expect(board.plans?.p).toMatchObject({ ended: "ok", reason: "r" });
    expect(board.plans?.p?.step).toBeUndefined();
  });

  test("a second end, an unknown plan, an unknown outcome or no reason is set aside", () => {
    expect(rules(started(), ended(), ended())[0]).toContain("already ended");
    expect(rules(ended())[0]).toContain("no start");
    expect(rules(started(), ended({ how: "weird" }))[0]).toContain("a plan ends");
    expect(rules(started(), ended({ reason: " " }))[0]).toContain("reason");
    expect(rules(ended({ plan: "" }))[0]).toContain("names its plan");
  });
});
