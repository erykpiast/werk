import { describe, expect, test } from "bun:test";
import { judge, lcovCounts, ownTestPath, parseList } from "./coverage-gate";

describe("ownTestPath", () => {
  test("keeps the folder and base name and uses the unit test suffix", () => {
    expect(ownTestPath("server/log.ts")).toBe("server/log.test.ts");
    expect(ownTestPath("client/card.tsx")).toBe("client/card.test.ts");
  });
});

describe("parseList", () => {
  test("ignores blanks and comments and keeps each file once", () => {
    expect(parseList("# pure\na.ts\n\n  b.ts  \na.ts\n")).toEqual(["a.ts", "b.ts"]);
  });
});

describe("lcovCounts", () => {
  const lcov = [
    "TN:",
    "SF:/repo/scripts/a.ts",
    "LF:10",
    "LH:8",
    "end_of_record",
    "SF:/repo/scripts/b.ts",
    "LF:4",
    "LH:4",
    "end_of_record",
    "",
  ].join("\n");

  test("reads the counts of the named file only", () => {
    expect(lcovCounts(lcov, "scripts/a.ts")).toEqual({ found: 10, hit: 8 });
    expect(lcovCounts(lcov, "scripts/b.ts")).toEqual({ found: 4, hit: 4 });
  });

  test("returns undefined for a file with no entry", () => {
    expect(lcovCounts(lcov, "scripts/c.ts")).toBeUndefined();
  });

  test("treats a record with no counts as zero lines", () => {
    expect(lcovCounts("SF:/r/x.ts\nend_of_record\n", "x.ts")).toEqual({ found: 0, hit: 0 });
  });
});

describe("judge", () => {
  test("fails a file with no own test and names the test file", () => {
    const result = judge("server/a.ts", false, { found: 10, hit: 10 });
    expect(result.ok).toBe(false);
    expect(result.line).toContain("server/a.test.ts");
  });

  test("fails a file with no entry in the report", () => {
    expect(judge("a.ts", true, undefined).ok).toBe(false);
  });

  test("passes a file with no executable lines", () => {
    expect(judge("a.ts", true, { found: 0, hit: 0 }).ok).toBe(true);
  });

  test("fails a file at 80% while a file at 100% passes", () => {
    expect(judge("a.ts", true, { found: 10, hit: 8 }).ok).toBe(false);
    expect(judge("b.ts", true, { found: 10, hit: 10 }).ok).toBe(true);
  });

  test("passes a file at exactly 90%", () => {
    expect(judge("a.ts", true, { found: 10, hit: 9 }).ok).toBe(true);
  });
});
