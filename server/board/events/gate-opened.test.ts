import { expect, test } from "bun:test";
import { foldBoard } from "../fold";
import { loadBoardEventTypes } from "../load-events";

await loadBoardEventTypes();
const fold = (...events: object[]) => foldBoard(events.map((e) => JSON.stringify(e)).join("\n"));

const started = {
  type: "run_started",
  run: "r1",
  subtree: "app",
  pid: 7,
  stamp: { commit: "abc" },
};
const opened = {
  type: "gate_opened",
  gate: "G2",
  run: "r1",
  subtree: "app",
  commit: "def",
  sections: [{ title: "Questions", lines: ["none"] }],
};

test("a gate opening folds with its digest", () => {
  const folded = fold(started, opened);
  expect(folded.setAside).toEqual([]);
  expect(folded.board.gates).toEqual([
    {
      gate: "G2",
      run: "r1",
      subtree: "app",
      commit: "def",
      sections: [{ title: "Questions", lines: ["none"] }],
    },
  ]);
});

test("a gate opening needs a started run, a known gate, a commit and a digest, and happens once", () => {
  const bad = [
    { ...opened, run: "" },
    { ...opened, run: "r9" },
    { ...opened, gate: "G9" },
    { ...opened, subtree: "" },
    { ...opened, commit: "" },
    { ...opened, sections: [] },
    { ...opened, sections: [{ title: "", lines: [] }] },
    { ...opened, sections: [{ title: "T", lines: [1] }] },
  ];
  expect(fold(started, ...bad).setAside).toHaveLength(bad.length);
  expect(fold(started, opened, opened).setAside).toHaveLength(1);
});
