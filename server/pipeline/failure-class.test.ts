import { describe, expect, test } from "bun:test";
import { classify, namesResourceError, redElsewhere } from "./failure-class";

describe("classify", () => {
  test("an unmarked red is code", () =>
    expect(classify({ red: ["check:test"] }).class).toBe("code"));
  test("a check that could not run is infra, ahead of everything", () =>
    expect(classify({ infra: true, conflict: true, judge: true, red: [] }).class).toBe("infra"));
  test("an error text of an exhausted machine is env", () => {
    expect(classify({ output: "spawn EAGAIN", red: ["check:test"] }).class).toBe("env");
    expect(classify({ output: "fork: Resource temporarily unavailable", red: [] }).class).toBe(
      "env",
    );
    expect(classify({ output: "No space left on device", red: [] }).class).toBe("env");
  });
  test("red ids that are all red on the base are inherited", () => {
    expect(classify({ red: ["a", "b"], baseRed: ["a", "b", "c"] }).class).toBe("inherited");
    expect(classify({ red: ["a", "z"], baseRed: ["a"] }).class).toBe("code");
    expect(classify({ red: [], baseRed: [] }).class).toBe("code");
  });
  test("the same red ids in another ticket's build make env", () =>
    expect(classify({ elsewhere: true, red: ["a"] }).class).toBe("env"));
  test("the order of the card holds for the later facts", () => {
    expect(classify({ conflict: true, judgeDefect: true, red: [] }).class).toBe("conflict");
    expect(classify({ judgeDefect: true, personGap: true, red: [] }).class).toBe("judge-defect");
    expect(classify({ personGap: true, looping: true, red: [] }).class).toBe("person-gap");
    expect(classify({ looping: true, judge: true, red: [] }).class).toBe("looping");
    expect(classify({ judge: true, red: [] }).class).toBe("judge");
  });
  test("a silent or dead session is its own free class", () => {
    expect(classify({ silent: true, red: [] }).class).toBe("silent");
    expect(classify({ dead: true, red: [] }).class).toBe("dead");
  });
  test("the cause the builder names is kept and decides nothing", () => {
    const result = classify({ hint: "spec gap", red: ["check:test"] });
    expect(result).toEqual({ class: "code", hint: "spec gap" });
  });
});

describe("namesResourceError", () => {
  test("plain test output is not a resource error", () =>
    expect(namesResourceError("(fail) adds an item\nexpected 1")).toBe(false));
});

describe("redElsewhere", () => {
  const now = new Date("2026-01-01T12:00:00Z");
  const at = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();
  test("the same red tests in another ticket within the hour", () =>
    expect(
      redElsewhere([{ ticket: "b/1", red: ["test:y", "test:x"], at: at(30) }], {
        ticket: "a/1",
        red: ["test:x", "test:y"],
        now,
      }),
    ).toBe(true));
  test("an older record, the own ticket, other tests and empty ids do not count", () => {
    const own = { ticket: "a/1", red: ["test:x"], now };
    expect(redElsewhere([{ ticket: "b/1", red: ["test:x"], at: at(90) }], own)).toBe(false);
    expect(redElsewhere([{ ticket: "a/1", red: ["test:x"], at: at(5) }], own)).toBe(false);
    expect(redElsewhere([{ ticket: "b/1", red: ["test:z"], at: at(5) }], own)).toBe(false);
    expect(redElsewhere([{ ticket: "b/1", red: [], at: at(5) }], { ...own, red: [] })).toBe(false);
  });
  test("grade, review and check ids shared by two tickets are not elsewhere", () => {
    const shared = ["grade:scope-line", "check:test", "review:design:a.ts"];
    expect(
      redElsewhere([{ ticket: "b/1", red: shared, at: at(5) }], {
        ticket: "a/1",
        red: shared,
        now,
      }),
    ).toBe(false);
  });
  test("non-test ids beside the same tests do not change the match", () =>
    expect(
      redElsewhere([{ ticket: "b/1", red: ["test:x", "grade:g"], at: at(5) }], {
        ticket: "a/1",
        red: ["test:x", "check:test"],
        now,
      }),
    ).toBe(true));
});

test("a pass that fails later with a masked red is inherited", () => {
  expect(classify({ red: ["grade:c1"], masked: true, judge: true }).class).toBe("inherited");
  expect(classify({ red: ["grade:c1"], judge: true }).class).toBe("judge");
});

import { expect as expectNoProcesses, test as testNoProcesses } from "bun:test";
import { namesResourceError as namesNoProcesses } from "./failure-class";

testNoProcesses("a no processes left message is an exhausted machine", () => {
  expectNoProcesses(namesNoProcesses("sh: fork: no processes left")).toBe(true);
});
