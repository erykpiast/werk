import { describe, expect, test } from "bun:test";
import { freshProject } from "../../../test/project";

const project = freshProject();

describe("measures", () => {
  test("a project with no run prints every measure as zero", () => {
    const out = project.run(["measures"]);
    expect(out.code).toBe(0);
    expect(out.out.split("\n").filter(Boolean)).toEqual([
      "arbiter: 0 starts (gap 0, dispute 0)",
      "main line red: 0 of 0 checks (base 0 of 0, held-out 0 of 0)",
      "over the money line: 0 tickets, 0 went green",
      "passes per story: 0 finished tickets, 20 needed to compare the first 10 with the last 10",
      "first-pass success: no builds yet",
      "cap-hit rate: not enough data (0 of 10 builds; threshold: above 10% over at least 10 builds)",
      "passes per build: no builds yet",
      "fails by cause: none",
      "fails by gate: none",
      "gate failing builds in a row: none; threshold: one gate failing 3 builds in a row",
      "false findings of the grader: not enough data (0 of 5 fails; threshold: above 20% over at least 5 fails)",
      "false findings of the review: not enough data (0 of 5 fails; threshold: above 20% over at least 5 fails)",
      "flaky or check-infrastructure fails: 0 (flaky 0, check infrastructure 0); threshold: any",
    ]);
  });
});
