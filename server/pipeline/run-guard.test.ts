// The named behaviours of the run guard. See #build-run-guard.
import { describe, expect, test } from "bun:test";
import type { BoardState } from "../board/fold";
import { runGuard } from "./run-guard";

const parents: Record<string, string> = { child: "parent", parent: "root", sibling: "root" };
const parentOf = (id: string) => parents[id];
const board = (runs: BoardState["runs"]): BoardState => ({ tickets: new Map(), runs });
const alive = () => true;

describe("runGuard", () => {
  test("a run on the parent blocks and the message names it", () => {
    const message = runGuard(
      board({ r1: { subtree: "parent", pid: 42 } }),
      parentOf,
      "child",
      alive,
    );
    expect(message).toContain("run r1 on parent");
    expect(message).toContain("process 42");
  });

  test("a run on the same subtree blocks", () => {
    expect(
      runGuard(board({ r1: { subtree: "child", pid: 1 } }), parentOf, "child", alive),
    ).toBeDefined();
  });

  test("a plan whose agents still work blocks, and an ended plan does not", () => {
    const plans = (ended?: string): BoardState => ({
      tickets: new Map(),
      plans: { p1: { subtree: "parent", pid: 7, runsBefore: 0, ...(ended ? { ended } : {}) } },
    });
    expect(runGuard(plans(), parentOf, "child", alive)).toContain("process 7");
    expect(runGuard(plans("ok"), parentOf, "child", alive)).toBeUndefined();
    expect(runGuard(plans(), parentOf, "child", () => false)).toBeUndefined();
  });

  test("a run on a descendant does not block", () => {
    expect(
      runGuard(board({ r1: { subtree: "child", pid: 1 } }), parentOf, "parent", alive),
    ).toBeUndefined();
  });

  test("a run on a child does not block the parent's sibling", () => {
    expect(
      runGuard(board({ r1: { subtree: "child", pid: 1 } }), parentOf, "sibling", alive),
    ).toBeUndefined();
  });

  test("an ended run does not block", () => {
    expect(
      runGuard(
        board({ r1: { subtree: "parent", pid: 1, ended: "finished" } }),
        parentOf,
        "child",
        alive,
      ),
    ).toBeUndefined();
  });

  test("a run whose process died does not block", () => {
    expect(
      runGuard(board({ r1: { subtree: "parent", pid: 1 } }), parentOf, "child", () => false),
    ).toBeUndefined();
  });

  test("a loop in the parents ends the walk", () => {
    const loop = (id: string) => (id === "a" ? "b" : "a");
    expect(runGuard(board({}), loop, "a", alive)).toBeUndefined();
  });
});
