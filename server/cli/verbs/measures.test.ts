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
    ]);
  });
});
