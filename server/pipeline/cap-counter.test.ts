import { describe, expect, test } from "bun:test";
import {
  countedPasses,
  FREE_PASS_LIMIT,
  freeInARow,
  freePassLimit,
  lastFailure,
  type PassRecord,
  repeatsOf,
  standing,
  ticketPasses,
} from "./cap-counter";

const red = (build: string, cls: string, tree = "t", ids = ["x"]): PassRecord => ({
  build,
  result: "red",
  class: cls,
  fingerprint: { tree, red: ids },
});
const distinct = (build: string, cls: string, n: number) => red(build, cls, `tree${n}`);

describe("the cap", () => {
  test("only code, judge and looping count", () => {
    const records = [
      red("b", "code"),
      red("b", "env"),
      red("b", "judge"),
      red("b", "looping"),
      red("b", "silent"),
    ];
    expect(countedPasses(records)).toHaveLength(3);
  });
  test("a builder that names spec gap is still code, so it counts", () => {
    expect(countedPasses([red("b", "code")])).toHaveLength(1);
  });
  test("passes of an earlier build count in the next build", () => {
    const records = [
      distinct("b1", "code", 1),
      distinct("b1", "code", 2),
      distinct("b2", "code", 3),
    ];
    expect(standing(records, "b2", 3).stop).toBe("retry cap");
    expect(standing(records, "b2", 4).stop).toBeUndefined();
  });
  test("a person's reset leaves the earlier passes uncounted, and they stay in the record", () => {
    const log = [
      { ticket: "a/1", ...distinct("b1", "code", 1) },
      { ticket: "a/1", ...distinct("b1", "code", 2) },
    ];
    const { records, resetAfter } = ticketPasses(log, "a/1", 2);
    expect(records).toHaveLength(2);
    expect(standing(records, "b2", 2, resetAfter).stop).toBeUndefined();
    expect(
      standing([...records, distinct("b2", "code", 3)], "b2", 2, resetAfter).stop,
    ).toBeUndefined();
    expect(
      standing(
        [...records, distinct("b2", "code", 3), distinct("b2", "code", 4)],
        "b2",
        2,
        resetAfter,
      ).stop,
    ).toBe("retry cap");
  });
  test("ticketPasses reads one ticket only", () => {
    const log = [
      { ticket: "a/1", ...red("b", "code") },
      { ticket: "c/1", ...red("d", "code") },
    ];
    expect(ticketPasses(log, "c/1").records).toHaveLength(1);
  });
});

describe("the free passes", () => {
  test("six free passes in a row end the build", () => {
    const records = Array.from({ length: 6 }, () => red("b", "env"));
    expect(standing(records.slice(0, 5), "b", 5).stop).toBeUndefined();
    expect(standing(records, "b", 5).stop).toBe("free-pass ceiling");
  });
  test("a counted pass breaks the row, and another build's passes do not count", () => {
    const records = [
      ...Array.from({ length: 5 }, () => red("b", "env")),
      distinct("b", "code", 1),
      red("b", "env"),
    ];
    expect(freeInARow(records, "b")).toBe(1);
    expect(
      freeInARow(
        Array.from({ length: 6 }, () => red("old", "env")),
        "new",
      ),
    ).toBe(0);
  });
});

describe("repeats", () => {
  test("the second pass with the same tree and red test is a repeat, the third stops", () => {
    const first = red("b", "code");
    expect(standing([first], "b", 5)).toEqual({ stop: undefined, repeat: false });
    expect(standing([first, red("b", "code")], "b", 5)).toEqual({ stop: undefined, repeat: true });
    expect(standing([first, red("b", "code"), red("b", "code")], "b", 5).stop).toBe("no progress");
  });
  test("repeats count across builds", () => {
    expect(repeatsOf([red("b1", "code"), red("b2", "code")])).toBe(1);
  });
  test("a free pass never repeats, and another tree is new", () => {
    expect(repeatsOf([red("b", "env"), red("b", "env")])).toBe(0);
    expect(repeatsOf([red("b", "code", "t1"), red("b", "code", "t2")])).toBe(0);
    expect(repeatsOf([red("b", "code", "t", ["a"]), red("b", "code", "t", ["b"])])).toBe(0);
  });
});

describe("a pass that an archive stopped", () => {
  const stopped: PassRecord = { build: "b", result: "stopped", stoppedBy: "archive" };
  test("counts no retry and is never the last failure", () => {
    const earlier = red("b", "code", "t1");
    expect(countedPasses([earlier, stopped])).toHaveLength(1);
    expect(lastFailure([earlier, stopped])).toBe(earlier);
    expect(lastFailure([stopped])).toBeUndefined();
  });
});

describe("freePassLimit", () => {
  test("a whole number above 0 in the environment replaces the default, and anything else keeps it", () => {
    expect(freePassLimit({ WERK_FREE_PASS_LIMIT: "2" })).toBe(2);
    for (const bad of [undefined, "", "0", "-1", "1.5", "x"]) {
      expect(freePassLimit({ WERK_FREE_PASS_LIMIT: bad })).toBe(FREE_PASS_LIMIT);
    }
  });
});
