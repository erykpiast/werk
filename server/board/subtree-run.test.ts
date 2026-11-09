// The named behaviours of a subtree's run state. See #ui-build-resume and #build-run-guard.
import { describe, expect, test } from "bun:test";
import { foldBoard } from "./fold";
import { loadBoardEventTypes } from "./load-events";
import { restartPreview, subtreeOf, subtreeState, subtreeStates } from "./subtree-run";

await loadBoardEventTypes();
const board = (...events: object[]) =>
  foldBoard(events.map((e) => JSON.stringify(e)).join("\n")).board;
const planned = (id: string) => ({ type: "ticket_planned", id, title: `T ${id}` });
const moved = (id: string, to: string) => ({ type: "ticket_moved", id, to, reason: "r" });
const started = (run: string, subtree: string, pid = 1) => ({
  type: "run_started",
  run,
  subtree,
  pid,
  stamp: { commit: "c" },
});
const parents: Record<string, string> = { child: "parent", parent: "root" };
const parentOf = (id: string) => parents[id];
const alive = () => true;
const dead = () => false;

describe("subtreeState", () => {
  test("a subtree with a ready ticket has unfinished work and no run", () => {
    const state = subtreeState(board(planned("child/1")), parentOf, "child", alive);
    expect(state.unfinished).toBe(1);
    expect(state.run).toEqual({ state: "none" });
    expect(state.blocked).toBeUndefined();
  });

  test("only done and archived tickets leave no unfinished work", () => {
    const events = [
      planned("child/1"),
      moved("child/1", "building"),
      moved("child/1", "merging"),
      moved("child/1", "done"),
      planned("child/2"),
      { type: "ticket_archived", id: "child/2", reason: "r", actor: "you" },
    ];
    const state = subtreeState(board(...events), parentOf, "child", alive);
    expect(state.unfinished).toBe(0);
    expect(state.tickets).toBe(1);
  });

  test("a run that ended stopped shows its reason, and a finished one shows ended", () => {
    const stopped = board(planned("child/1"), started("r1", "child"), {
      type: "run_ended",
      run: "r1",
      how: "stopped",
      reason: "stopped by SIGINT",
    });
    expect(subtreeState(stopped, parentOf, "child", alive).run).toEqual({
      state: "stopped",
      id: "r1",
      reason: "stopped by SIGINT",
    });
    const finished = board(planned("child/1"), started("r1", "child"), {
      type: "run_ended",
      run: "r1",
      how: "finished",
      reason: "done",
    });
    expect(subtreeState(finished, parentOf, "child", alive).run.state).toBe("ended");
  });

  test("a start whose process is gone counts as stopped, and one whose process lives as running", () => {
    const b = board(planned("child/1"), started("r1", "child"));
    expect(subtreeState(b, parentOf, "child", dead).run.state).toBe("stopped");
    expect(subtreeState(b, parentOf, "child", alive).run.state).toBe("running");
  });

  test("a running ancestor blocks the subtree and is named, and a running descendant does not", () => {
    const up = board(planned("child/1"), started("r1", "parent"));
    expect(subtreeState(up, parentOf, "child", alive).blocked).toEqual({
      run: "r1",
      subtree: "parent",
      same: false,
    });
    const down = board(planned("parent/1"), started("r2", "child"));
    expect(subtreeState(down, parentOf, "parent", alive).blocked).toBeUndefined();
  });

  test("the run on the subtree itself blocks and is marked as the same subtree", () => {
    const b = board(planned("child/1"), started("r1", "child"));
    expect(subtreeState(b, parentOf, "child", alive).blocked?.same).toBe(true);
  });

  test("the digest of the latest run is offered once its gate opened", () => {
    const b = board(
      planned("child/1"),
      started("r1", "child"),
      { type: "run_ended", run: "r1", how: "finished", reason: "done" },
      {
        type: "gate_opened",
        run: "r1",
        gate: "G2",
        subtree: "child",
        commit: "abc",
        sections: [{ title: "Merged", lines: ["child/1"] }],
      },
    );
    expect(subtreeState(b, parentOf, "child", alive).digest?.sections[0]?.title).toBe("Merged");
  });
});

describe("restartPreview", () => {
  test("lists each unfinished ticket, each live build and the count of done tickets it keeps", () => {
    const b = board(
      planned("child/1"),
      moved("child/1", "building"),
      moved("child/1", "merging"),
      moved("child/1", "done"),
      planned("child/2"),
      planned("child/3"),
      moved("child/3", "building"),
      {
        type: "build_started",
        build: "b1",
        id: "child/3",
        pid: 2,
        cap: 5,
        stamp: { commit: "c" },
      },
      planned("other/1"),
    );
    const preview = restartPreview(b, "child");
    expect(preview.tickets.map((t) => t.id)).toEqual(["child/2", "child/3"]);
    expect(preview.builds).toEqual([{ id: "b1", ticket: "child/3" }]);
    expect(preview.done).toBe(1);
  });
});

describe("subtreeStates", () => {
  test("gives one state for each subtree that has a ticket, and subtreeOf cuts at the last slash", () => {
    const b = board(planned("a/1"), planned("a/2"), planned("b/1"));
    expect(subtreeStates(b, parentOf, alive).map((s) => s.subtree)).toEqual(["a", "b"]);
    expect(subtreeOf("a/12")).toBe("a");
  });
});
