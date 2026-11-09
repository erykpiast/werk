import { describe, expect, test } from "bun:test";
import { fingerprintKey, redIds, redTestsOf } from "./fingerprint";

describe("fingerprint", () => {
  test("redIds sorts, prefixes and removes duplicates", () => {
    expect(
      redIds({ checks: ["test"], tests: ["b", "a", "a"], gradeLines: ["c1"], findings: ["x:y"] }),
    ).toEqual(["check:test", "grade:c1", "review:x:y", "test:a", "test:b"]);
  });
  test("redTestsOf reads the fail lines of Bun's runner", () => {
    const out = "(pass) ok [1.00ms]\n(fail) adds an item [2.50ms]\n  (fail) nested name\nother";
    expect(redTestsOf(out)).toEqual(["adds an item", "nested name"]);
  });
  test("the key is the same for the same tree and the same ids in any order", () => {
    expect(fingerprintKey({ tree: "t", red: ["b", "a"] })).toBe(
      fingerprintKey({ tree: "t", red: ["a", "b", "a"] }),
    );
  });
  test("another tree or other ids give another key", () => {
    const base = fingerprintKey({ tree: "t", red: ["a"] });
    expect(fingerprintKey({ tree: "u", red: ["a"] })).not.toBe(base);
    expect(fingerprintKey({ tree: "t", red: ["b"] })).not.toBe(base);
  });
});
