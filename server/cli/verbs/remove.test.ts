import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { freshProject } from "../../../test/project";

const project = freshProject();
const run = (...argv: string[]) => project.run(argv);
const real = (id: string, parent?: string) => {
  run("add", id, "--title", `T ${id}`, ...(parent ? ["--parent", parent] : []));
  run("accept", id, "--actor", "you");
};

describe("remove and restore", () => {
  test("the restore worked example", () => {
    real("login");
    real("session");
    real("session-ttl", "session");
    run("link", "login", "session", "--type", "depends_on", "--why", "needs a session");
    expect(run("remove", "session").code).toBe(0);
    expect(run("show", "session-ttl").code).toBe(0);
    expect(run("discard", "session").code).toBe(0);
    expect(run("remove", "session", "--actor", "you").code).toBe(0);
    expect(run("show", "session-ttl").code).toBe(1);
    const shown = run("show", "session");
    expect(shown.code).toBe(1);
    expect(shown.err).toContain("restore #session");
    expect(run("show", "login").out).not.toContain("session");
    const add = run("add", "session", "--title", "New");
    expect(add.code).toBe(1);
    expect(add.err).toContain("restore #session");
    const listed = run("removed").out;
    expect(listed).toContain("#session");
    expect(listed).toContain("#session-ttl");
    expect(run("restore", "session").code).toBe(0);
    expect(run("show", "login").out).toContain("depends_on #session");
    expect(run("removed").out).toContain("nothing is removed");
  });

  test("reparent lifts the children and a restore puts them back", () => {
    real("x");
    real("k", "x");
    expect(run("remove", "x", "--reparent", "--actor", "you").code).toBe(0);
    expect(run("show", "k").out).toContain("under: #what");
    run("restore", "x");
    expect(run("show", "k").out).toContain("under: #x");
  });

  test("what, a ghost and a restore of nothing are refused and append nothing", () => {
    run("add", "g", "--title", "G");
    const before = readFileSync(project.logPath, "utf8");
    expect(run("remove", "what", "--actor", "you").code).toBe(1);
    const ghost = run("remove", "g", "--actor", "you");
    expect(ghost.code).toBe(1);
    expect(ghost.err).toContain("discard");
    expect(run("restore", "g").code).toBe(1);
    expect(readFileSync(project.logPath, "utf8")).toBe(before);
  });
});
