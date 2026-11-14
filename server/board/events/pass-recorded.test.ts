import { expect, test } from "bun:test";
import { foldBoard, planBoardWrite } from "../fold";
import { loadBoardEventTypes } from "../load-events";

await loadBoardEventTypes();
const line = (event: object) => JSON.stringify(event);
const fold = (...events: object[]) => foldBoard(events.map(line).join("\n"));
const planned = { type: "ticket_planned", id: "app/1", title: "T" };
const started = {
  type: "build_started",
  build: "b1",
  id: "app/1",
  pid: 7,
  cap: 5,
  stamp: { commit: "abc" },
};

const pass = (n: number, result = "red") => ({
  type: "pass_recorded",
  build: "b1",
  pass: n,
  result,
  ...(result === "red" ? { gate: { kind: "check", name: "lint" } } : {}),
});

test("a pass raises the count of passes of its build", () => {
  const folded = fold(planned, started, pass(1), pass(2, "green"));
  expect(folded.setAside).toEqual([]);
  expect(folded.board.builds?.b1?.passes).toBe(2);
});

test("a pass comes in order, on a running build, with a result", () => {
  const bad = [{ ...pass(1), build: "none" }, pass(2), pass(1, "maybe"), { ...pass(1), build: "" }];
  expect(fold(planned, started, ...bad).setAside).toHaveLength(4);
  const ended = { type: "build_ended", build: "b1", result: "capped", reason: "r" };
  expect(fold(planned, started, ended, pass(1)).setAside).toHaveLength(1);
});

test("a stopped pass names the archive that stopped it, and no other pass names a cause", () => {
  const stopped = { ...pass(1, "stopped"), stoppedBy: "archive" };
  expect(fold(planned, started, stopped).setAside).toEqual([]);
  expect(fold(planned, started, pass(1, "stopped")).setAside).toHaveLength(1);
  expect(fold(planned, started, { ...pass(1), stoppedBy: "archive" }).setAside).toHaveLength(1);
});

const grade = {
  lines: [{ id: "c1", label: "L", score: 2, gap: "g", pass: false }],
  missing: ["scope"],
  advice: [],
};

test("a pass keeps its grade on its build, and a red pass may name a judge cause", () => {
  const folded = fold(planned, started, { ...pass(1), cause: "judge", grade });
  expect(folded.setAside).toEqual([]);
  expect(folded.board.builds?.b1?.grade).toEqual(grade);
});

test("a cause is a judge cause on a red pass, and a grade has its lines, missing ids and advice", () => {
  const bad = [
    { ...pass(1), cause: "luck" },
    { ...pass(1, "green"), cause: "judge" },
    { ...pass(1), grade: { lines: [{ id: "c1" }], missing: [], advice: [] } },
    { ...pass(1), grade: { lines: [], missing: "x", advice: [] } },
  ];
  for (const event of bad) expect(fold(planned, started, event).setAside).toHaveLength(1);
});

const finding = { area: "design", severity: "HIGH", file: "a.ts", line: 2, impact: "i", fix: "f" };

test("a pass may hold a review, and a red pass may name the review cause", () => {
  const good = [
    { ...pass(1), cause: "review", review: { findings: [finding] } },
    { ...pass(1), review: { findings: [{ ...finding, severity: "urgent", line: undefined }] } },
  ];
  for (const event of good) expect(fold(planned, started, event).setAside).toEqual([]);
});

test("a review holds a list of findings with the text fields of a finding", () => {
  const bad = [
    { ...pass(1), review: {} },
    { ...pass(1), review: { findings: [{ ...finding, fix: 3 }] } },
    { ...pass(1), review: { findings: [{ ...finding, line: "x" }] } },
    { ...pass(1), review: { findings: [null] } },
  ];
  for (const event of bad) expect(fold(planned, started, event).setAside).toHaveLength(1);
});

test("a red pass keeps its failure class, fingerprint and hint in the pass log", () => {
  const fingerprint = { tree: "t1", red: ["check:test"] };
  const folded = fold(
    planned,
    started,
    { ...pass(1), class: "code", fingerprint, hint: "spec gap" },
    pass(2, "green"),
  );
  expect(folded.setAside).toEqual([]);
  expect(folded.board.passLog?.[0]).toMatchObject({
    ticket: "app/1",
    class: "code",
    fingerprint,
    hint: "spec gap",
  });
});

test("a class must be known, a fingerprint must hold a tree, and only a red pass has a class", () => {
  const bad = [
    { ...pass(1), class: "mystery" },
    { ...pass(1), class: "code", fingerprint: { red: [] } },
    { ...pass(1, "green"), class: "code" },
  ];
  expect(fold(planned, started, ...bad).setAside).toHaveLength(3);
});

test("a pass keeps the tests that the base commit masked, and refuses a masked list that is not text", () => {
  const folded = fold(planned, started, { ...pass(1, "green"), masked: ["slow one"] });
  expect(folded.setAside).toEqual([]);
  expect(folded.board.passLog?.[0]?.masked).toEqual(["slow one"]);
  expect(fold(planned, started, { ...pass(1), masked: [3] }).setAside).toHaveLength(1);
});

test("a red pass names a known gate, and its cause is its failure class", () => {
  const gates = [
    { kind: "check", name: "lint" },
    { kind: "grader", card: "ms-fail" },
    { kind: "review", area: "design", severity: "HIGH" },
    { kind: "merge" },
    { kind: "silent" },
  ];
  for (const gate of gates) {
    const folded = fold(planned, started, { ...pass(1), gate, class: "code" });
    expect(folded.setAside).toEqual([]);
    expect(folded.board.passLog?.[0]).toMatchObject({ gate, class: "code" });
  }
});

test("a red pass with no gate or an unknown gate is refused when written, and only a red pass names one", () => {
  const { gate: _gate, ...bare } = pass(1) as Record<string, unknown>;
  const bad = [
    { type: "pass_recorded", ...bare },
    { ...pass(1), gate: { kind: "luck" } },
    { ...pass(1), gate: { kind: "check" } },
    { ...pass(1, "green"), gate: { kind: "merge" } },
  ];
  const log = [planned, started].map(line).join("\n");
  for (const event of bad) expect(planBoardWrite(log, [event]).ok).toBe(false);
  expect(planBoardWrite(log, [pass(1)]).ok).toBe(true);
});

test("a red pass with no gate that is already in the log still folds and counts", () => {
  const { gate: _gate, ...old } = pass(1) as Record<string, unknown>;
  const folded = fold(planned, started, old);
  expect(folded.setAside).toEqual([]);
  expect(folded.board.passLog).toHaveLength(1);
  expect(folded.board.builds?.b1?.passes).toBe(1);
  expect(fold(planned, started, { ...pass(1), gate: { kind: "luck" } }).setAside).toHaveLength(1);
});

test("a pass that an archive stopped stays marked in the pass log and names no gate", () => {
  const stopped = { ...pass(1, "stopped"), stoppedBy: "archive" };
  expect(fold(planned, started, stopped).board.passLog?.[0]?.stoppedBy).toBe("archive");
});
