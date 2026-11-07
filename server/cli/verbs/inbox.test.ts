import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { freshProject } from "../../../test/project";

const project = freshProject();

describe("say and inbox", () => {
  test("a note on a top card appears in the inbox with its card and position", () => {
    expect(project.run(["say", "what", "first"]).code).toBe(0);
    const r = project.run(["inbox"]);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/^\d+ #what agent: first$/m);
  });

  test("a note on an unknown card exits 1 and appends nothing", () => {
    const before = readFileSync(project.logPath, "utf8");
    const r = project.run(["say", "nosuch", "x"]);
    expect(r.code).toBe(1);
    expect(r.err).toContain("nosuch");
    expect(readFileSync(project.logPath, "utf8")).toBe(before);
  });

  test("an empty note is refused", () => {
    expect(project.run(["say", "what", "  "]).code).toBe(1);
  });

  test("notes of the agent and the person list in log order", () => {
    project.run(["say", "what", "one"]);
    project.run(["say", "how", "two", "--actor", "you"]);
    project.run(["say", "what", "three"]);
    const lines = project.run(["inbox"]).out.trim().split("\n");
    expect(lines.map((l) => l.replace(/^\d+ /, ""))).toEqual([
      "#what agent: one",
      "#how person: two",
      "#what agent: three",
    ]);
  });

  test("since and -n cut the list to the first note after a position", () => {
    for (const t of ["a", "b", "c"]) project.run(["say", "what", t]);
    const all = project.run(["inbox"]).out.trim().split("\n");
    const second = Number((all[1] as string).split(" ")[0]);
    const r = project.run(["inbox", "--since", String(second - 1), "-n", "1"]);
    expect(r.out.trim().split("\n")).toEqual([all[1] as string]);
    expect(project.run(["inbox", "--since", "x"]).code).toBe(1);
  });
});
