import { expect, test } from "bun:test";
import type { BoardPass, BoardState } from "../board/fold";
import type { Gate } from "./gate";
import { gateKey, passMeasureLines, passMeasuresOf, percentile } from "./pass-measures";

type Build = { ended?: string };
const check = (name: string): Gate => ({ kind: "check", name });

function board(
  builds: Record<string, Build>,
  passLog: Partial<BoardPass>[],
  causes: { build: string; cause: string }[] = [],
): BoardState {
  return {
    tickets: new Map(),
    builds: Object.fromEntries(
      Object.entries(builds).map(([id, b]) => [
        id,
        { ticket: id, pid: 1, cap: 5, passes: 0, ...b },
      ]),
    ),
    passLog: passLog.map((p, i) => ({
      ticket: p.build ?? "",
      build: "",
      pass: i + 1,
      result: "green",
      ...p,
    })),
    causes: causes.map((c) => ({ ticket: c.build, reason: "", lines: [], ...c })),
  } as BoardState;
}

const red = (build: string, gate: Gate, cls = "code"): Partial<BoardPass> => ({
  build,
  result: "red",
  gate,
  class: cls,
});
const green = (build: string): Partial<BoardPass> => ({ build, result: "green" });

test("percentile takes the nearest rank, and none is zero", () => {
  expect(percentile([], 0.9)).toBe(0);
  expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.9)).toBe(9);
  expect(percentile([3], 0.9)).toBe(3);
});

test("a gate key names the check, the card or the area", () => {
  expect(gateKey(undefined)).toBe("unknown");
  expect(gateKey(check("lint"))).toBe("check lint");
  expect(gateKey({ kind: "grader", card: "c" })).toBe("grader c");
  expect(gateKey({ kind: "review", area: "tests", severity: "HIGH" })).toBe("review tests");
  expect(gateKey({ kind: "merge" })).toBe("merge");
});

test("no build gives no passes and no rate", () => {
  const m = passMeasuresOf(board({}, []), []);
  expect(m.passes).toBeUndefined();
  const lines = passMeasureLines(m);
  expect(lines[0]).toBe("first-pass success: no builds yet");
  expect(lines[1]).toContain("not enough data");
  expect(lines[2]).toBe("passes per build: no builds yet");
});

test("the rates and the passes per build come from the ended builds", () => {
  const builds: Record<string, Build> = {};
  const log: Partial<BoardPass>[] = [];
  // b1..b10 green on the first pass; b11 and b12 take 2 and 5 passes and the last one is capped.
  for (let i = 1; i <= 10; i++) {
    builds[`b${i}`] = { ended: "green" };
    log.push(green(`b${i}`));
  }
  builds.b11 = { ended: "green" };
  log.push(red("b11", check("unit"), "code"), green("b11"));
  builds.b12 = { ended: "capped" };
  for (let i = 0; i < 5; i++) log.push(red("b12", check("lint"), "judge"));
  builds.b13 = {}; // still running: counts in nothing
  log.push(red("b13", check("lint")));
  const m = passMeasuresOf(board(builds, log), []);
  expect(m.builds).toBe(12);
  expect(m.firstPass).toBe(10);
  expect(m.capHits).toBe(1);
  expect(m.passes).toEqual({ median: 1, p90: 2, max: 5 });
  expect(m.byCause).toEqual({ code: 1, judge: 5 });
  expect(m.byGate).toEqual({ "check unit": 1, "check lint": 5 });
  const lines = passMeasureLines(m);
  expect(lines[0]).toBe("first-pass success: 10 of 12 builds (83.3%)");
  expect(lines[1]).toContain("cap-hit rate: 1 of 12 builds (8.3%)");
  expect(lines[1]).not.toContain("over,");
  expect(lines[2]).toBe("passes per build: median 1, 90th percentile 2, maximum 5 over 12 builds");
  expect(lines[3]).toBe("fails by cause: judge 5, code 1");
  expect(lines[4]).toBe("fails by gate: check lint 5, check unit 1");
});

test("a cap-hit rate above the threshold with enough builds is flagged", () => {
  const builds: Record<string, Build> = {};
  const log: Partial<BoardPass>[] = [];
  for (let i = 1; i <= 10; i++) {
    builds[`b${i}`] = { ended: i <= 2 ? "capped" : "green" };
    log.push(i <= 2 ? red(`b${i}`, check("unit")) : green(`b${i}`));
  }
  const lines = passMeasureLines(passMeasuresOf(board(builds, log), []));
  expect(lines[1]).toContain("2 of 10 builds (20%)");
  expect(lines[1]).toContain("over, check ticket size");
});

test("fewer than 10 builds print the cap-hit rate as not enough data", () => {
  const m = passMeasuresOf(board({ b1: { ended: "capped" } }, [red("b1", check("unit"))]), []);
  expect(passMeasureLines(m)[1]).toBe(
    "cap-hit rate: not enough data (1 of 10 builds; threshold: above 10% over at least 10 builds)",
  );
});

test("a gate that failed three builds in a row is named against its threshold", () => {
  const builds = {
    a: { ended: "green" },
    b: { ended: "green" },
    c: { ended: "green" },
    d: { ended: "green" },
  };
  const log = [
    red("a", check("unit")),
    green("a"),
    red("b", check("unit")),
    green("b"),
    red("c", check("unit")),
    red("c", check("lint")),
    green("c"),
    red("d", check("lint")),
    green("d"),
  ];
  const m = passMeasuresOf(board(builds, log), []);
  expect(m.streaks).toEqual({ "check unit": 3 });
  expect(passMeasureLines(m)[5]).toBe(
    "gate failing builds in a row: check unit (3 builds in a row); threshold: one gate failing 3 builds in a row: over, make it a check or a rubric line",
  );
});

test("a gate with a gap between its failures has no streak", () => {
  const builds = { a: { ended: "green" }, b: { ended: "green" }, c: { ended: "green" } };
  const log = [
    red("a", check("unit")),
    green("a"),
    green("b"),
    red("c", check("unit")),
    green("c"),
  ];
  const m = passMeasuresOf(board(builds, log), []);
  expect(m.streaks).toEqual({});
  expect(passMeasureLines(m)[5]).toContain("none");
});

test("an archive-stopped pass changes no number", () => {
  const builds = { a: { ended: "green" }, z: { ended: "archived" } };
  const stopped: Partial<BoardPass> = { build: "z", result: "stopped", stoppedBy: "archive" };
  const plain = passMeasuresOf(board({ a: builds.a }, [red("a", check("unit")), green("a")]), []);
  const withStop = passMeasuresOf(
    board(builds, [red("a", check("unit")), green("a"), stopped]),
    [],
  );
  expect(withStop).toEqual(plain);
  // A build with an earlier real pass keeps it, but loses the stopped one.
  const partial = passMeasuresOf(
    board({ z: { ended: "archived" } }, [red("z", check("unit")), stopped]),
    [],
  );
  expect(partial.passes).toEqual({ median: 1, p90: 1, max: 1 });
});

test("false findings are shared per judge, with a minimum of five fails", () => {
  const builds: Record<string, Build> = {};
  const log: Partial<BoardPass>[] = [];
  const tree = (t: string) => ({ fingerprint: { tree: t, red: [] } });
  for (let i = 1; i <= 5; i++) {
    builds[`g${i}`] = { ended: "green" };
    // g1 and g2: the next pass is green on the same tree, so the finding was false.
    // The others: the code changed, so the finding was real.
    log.push(
      { ...red(`g${i}`, { kind: "grader", card: "c" }, "judge"), ...tree("t1") },
      { ...green(`g${i}`), ...tree(i <= 2 ? "t1" : "t2") },
    );
  }
  builds.r1 = { ended: "green" };
  const area: Gate = { kind: "review", area: "design", severity: "HIGH" };
  log.push(
    { ...red("r1", area, "judge"), ...tree("t1") },
    { ...red("r1", area, "judge"), ...tree("t1") },
    green("r1"),
  );
  const m = passMeasuresOf(board(builds, log), []);
  expect(m.judges).toEqual([
    { judge: "grader", fails: 5, falseFindings: 2 },
    { judge: "review", fails: 2, falseFindings: 0 },
  ]);
  const lines = passMeasureLines(m);
  expect(lines[6]).toContain("false findings of the grader: 2 of 5 fails (40%)");
  expect(lines[6]).toContain("over, fix its prompt");
  expect(lines[7]).toContain("false findings of the review: not enough data (2 of 5 fails");
});

test("flaky and check-infrastructure causes count only in the steps of counted builds", () => {
  const step = (run: string, id: string, cause?: string) => ({
    run,
    stepId: id,
    step: "check unit",
    ...(cause ? { cause } : {}),
  });
  const m = passMeasuresOf(board({ a: { ended: "green" } }, [green("a")]), [
    step("a", "1", "flaky"),
    step("a", "2", "infra"),
    step("a", "3", "baseline"),
    step("other", "4", "flaky"),
  ]);
  expect(m.flaky).toBe(1);
  expect(m.infra).toBe(1);
  expect(passMeasureLines(m).at(-1)).toBe(
    "flaky or check-infrastructure fails: 2 (flaky 1, check infrastructure 1); threshold: any: fix that check",
  );
  expect(passMeasureLines(passMeasuresOf(board({}, []), [])).at(-1)).toContain(
    "fails: 0 (flaky 0, check infrastructure 0); threshold: any",
  );
});
