import { describe, expect, test } from "bun:test";
import { appendFileSync } from "node:fs";
import { freshProject } from "../../../test/project";

const project = freshProject();
const run = (...argv: string[]) => project.run(argv);

describe("events", () => {
  test("a fresh project lists the two root events with positions", () => {
    const { code, out } = run("events");
    expect(code).toBe(0);
    const lines = out.trim().split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^1 {2}root_added {2}#what/);
    expect(lines[1]).toMatch(/^2 {2}root_added {2}#how/);
  });

  test("-n keeps only the last events, in log order", () => {
    for (const id of ["a", "b", "c"]) run("add", id, "--title", id, "--why", "w");
    const lines = run("events", "-n", "2").out.trim().split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("#b");
    expect(lines[1]).toContain("#c");
    expect(lines[0]).toMatch(/^4 {2}added/);
  });

  test("a count that is not a positive whole number exits 2 with the usage line", () => {
    for (const bad of ["x", "0", "-3", "1.5"]) {
      const result = run("events", "-n", bad);
      expect(result.code).toBe(2);
      expect(result.err).toContain("werk events");
    }
  });

  test("a set-aside line warns first and is listed with its rule", () => {
    appendFileSync(project.logPath, `{"type":"nonsense"}\n`);
    const { code, out } = run("events");
    expect(code).toBe(0);
    expect(out.startsWith("warning: log line 3")).toBe(true);
    expect(out).toContain("3  set aside  unknown event type");
  });

  test("help lists the verb", () => {
    expect(run("help").out).toContain("werk events");
  });
});
