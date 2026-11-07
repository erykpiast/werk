import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { freshProject } from "../../../test/project";

const project = freshProject();
const log = () => readFileSync(project.logPath, "utf8");
const run = (...argv: string[]) => project.run(argv);

describe("retitle and edit", () => {
  test("retitle of an accepted open card changes the shown title", () => {
    run("add", "x", "--title", "X");
    run("accept", "x", "--actor", "you");
    expect(run("retitle", "x", "New title").code).toBe(0);
    expect(run("show", "x").out).toContain("#x New title");
    expect(run("edit", "x", "--body", "B", "--why", "W").code).toBe(0);
    const shown = run("show", "x").out;
    expect(shown).toContain("why: W");
    expect(shown).toContain("B");
  });

  test("a ghost refuses words and names discard, and still takes who and a waiver", () => {
    run("add", "x", "--title", "X");
    const r = run("edit", "x", "--body", "B");
    expect(r.code).toBe(1);
    expect(r.err).toContain("discard");
    expect(r.err).toContain("propose");
    expect(run("retitle", "x", "Y").code).toBe(1);
    expect(run("edit", "x", "--who", "you").code).toBe(0);
    expect(run("edit", "x", "--no-basis", "root is enough").code).toBe(0);
    const shown = run("show", "x").out;
    expect(shown).toContain("who: you");
    expect(shown).toContain("no basis: root is enough");
  });

  test("words with who is refused and appends nothing", () => {
    run("add", "x", "--title", "X");
    run("accept", "x", "--actor", "you");
    const before = log();
    expect(run("edit", "x", "--body", "B", "--who", "me").code).toBe(1);
    expect(log()).toBe(before);
  });

  test("a bare waiver flag is refused with the form that works", () => {
    run("add", "x", "--title", "X");
    const before = log();
    for (const argv of [
      ["edit", "x", "--no-basis"],
      ["edit", "x", "--unchallenged", "--who", "you"],
    ]) {
      const r = run(...argv);
      expect(r.code).toBe(1);
      expect(r.err).toContain("--");
      expect(r.err).toContain("<why>");
    }
    expect(log()).toBe(before);
  });

  test("a decided card refuses both and names the proposal", () => {
    const r = run("retitle", "what", "Y");
    expect(r.code).toBe(1);
    expect(r.err).toContain("proposal");
    expect(run("edit", "what", "--body", "B").err).toContain("proposal");
  });
});
