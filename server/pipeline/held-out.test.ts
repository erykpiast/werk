import { expect, test } from "bun:test";
import type { BinderEntry, BinderState } from "./held-out";
import {
  BASE_ENV,
  binderPrompt,
  binderTimeoutMs,
  changedOutside,
  judgeStep,
  parseReport,
  testFileOf,
} from "./held-out";
import type { Step } from "./steps";

const step: Step = { id: "s1", text: "Given a\nWhen b\nThen c", cards: {} };
const ok = { kind: "ok" } as const;

test("the binder's time limit grows with the number of steps", () => {
  expect(binderTimeoutMs(10)).toBeGreaterThan(binderTimeoutMs(1));
  expect(binderTimeoutMs(-3)).toBe(binderTimeoutMs(0));
});

test("a step id becomes a safe test file name", () => {
  expect(testFileOf("s 1/x")).toBe("s-1-x.e2e.ts");
});

test("a report is read from bare JSON or a fenced block, and bad entries are skipped", () => {
  const body = JSON.stringify({
    steps: [
      { step: "s1", status: "bound" },
      { id: "s2", status: "missing-capability", capability: "board drawer", note: "n" },
      { step: "s3", status: "weird" },
      { status: "bound" },
      null,
    ],
  });
  const want: BinderEntry[] = [
    { step: "s1", status: "bound" },
    { step: "s2", status: "missing-capability", capability: "board drawer", note: "n" },
  ];
  expect(parseReport(body)).toEqual(want);
  expect(parseReport(`here\n\`\`\`json\n${body}\n\`\`\``)).toEqual(want);
  expect(parseReport("nothing")).toBeUndefined();
  expect(parseReport(undefined)).toBeUndefined();
  expect(parseReport('{"other":1}')).toBeUndefined();
});

test("a change is outside the binder's folder unless its path is inside it", () => {
  const status = [
    "?? held-out/s1.e2e.ts",
    '?? held-out/a b/"q".ts',
    " M server/app.ts",
    "?? node_modules",
    "R  new.ts",
    "old.ts",
    "?? held-out-other/x.ts",
    "",
  ].join("\0");
  expect(changedOutside(status)).toEqual([
    "server/app.ts",
    "new.ts",
    "old.ts",
    "held-out-other/x.ts",
  ]);
  expect(changedOutside("")).toEqual([]);
});

test("the prompt holds each step, its test file, and the base setting", () => {
  const text = binderPrompt({ steps: [step], hasSetup: false });
  expect(text).toContain("Given a");
  expect(text).toContain("held-out/s1.e2e.ts");
  expect(text).toContain(BASE_ENV);
  expect(text).toContain("Write one setup script");
  expect(binderPrompt({ steps: [step], hasSetup: true })).toContain("exists");
});

test("a bound test decides green or red, and a test that could not run is not run", () => {
  expect(judgeStep({ step, tested: true, test: "green", binder: ok })).toEqual({
    step: "s1",
    result: "green",
  });
  expect(judgeStep({ step, tested: true, test: "red", binder: ok })).toEqual({
    step: "s1",
    result: "red",
  });
  expect(
    judgeStep({ step, tested: true, test: "not-run", testReason: "slow", binder: ok }),
  ).toMatchObject({
    result: "not-run",
    reason: "slow",
  });
  expect(judgeStep({ step, tested: true, test: "not-run", binder: ok }).reason).toContain(
    "could not run",
  );
});

test("a step marked not run stays not run, even with a test", () => {
  const marked = { ...step, notRun: "card changed" };
  expect(judgeStep({ step: marked, tested: true, test: "green", binder: ok })).toMatchObject({
    result: "not-run",
    reason: "card changed",
  });
});

test("a binder that did not finish cleanly leaves its steps not run, never red", () => {
  const binders: BinderState[] = [
    { kind: "not-started", reason: "install failed" },
    { kind: "timed-out" },
    { kind: "failed" },
    { kind: "voided", paths: ["a.ts", "b.ts"] },
  ];
  for (const binder of binders) {
    const end = judgeStep({ step, tested: false, binder });
    expect(end.result).toBe("not-run");
  }
  expect(
    judgeStep({ step, tested: false, binder: { kind: "voided", paths: ["a.ts", "b.ts"] } }).reason,
  ).toContain("a.ts, b.ts");
});

test("a missing capability is not run when an unmerged ticket owns it, and red when none does", () => {
  const entry = { step: "s1", status: "missing-capability", capability: "build pass" } as const;
  expect(judgeStep({ step, tested: false, binder: ok, entry, owner: "build/9" })).toMatchObject({
    result: "not-run",
    capability: "build pass",
  });
  expect(judgeStep({ step, tested: false, binder: ok, entry })).toMatchObject({
    result: "red",
    capability: "build pass",
  });
  expect(
    judgeStep({
      step,
      tested: false,
      binder: ok,
      entry: { step: "s1", status: "missing-capability" },
    }).capability,
  ).toBe("an unnamed capability");
});

test("a binder error or an unreported step is not run", () => {
  expect(
    judgeStep({
      step,
      tested: false,
      binder: ok,
      entry: { step: "s1", status: "binder-error", note: "typo" },
    }).reason,
  ).toContain("typo");
  expect(
    judgeStep({ step, tested: false, binder: ok, entry: { step: "s1", status: "binder-error" } })
      .reason,
  ).toContain("no detail");
  expect(judgeStep({ step, tested: false, binder: ok }).reason).toContain("could not bind");
});
