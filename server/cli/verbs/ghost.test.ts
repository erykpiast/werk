import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { freshProject } from "../../../test/project";

const project = freshProject();
const log = () => readFileSync(project.logPath, "utf8");
const run = (...argv: string[]) => project.run(argv);

describe("accept", () => {
  test("without the person as actor exits 1 and appends nothing", () => {
    run("add", "x", "--title", "X");
    const before = log();
    const r = run("accept", "x");
    expect(r.code).toBe(1);
    expect(log()).toBe(before);
  });

  test("a ghost child of a ghost parent makes both real; a ghost it depends on stays a ghost", () => {
    run("add", "p", "--title", "P");
    run("add", "k", "--title", "K", "--parent", "p");
    run("add", "other", "--title", "Other");
    run("link", "k", "other", "--type", "depends_on", "--why", "uses it");
    expect(run("accept", "k", "--actor", "you").code).toBe(0);
    expect(run("show", "p").out).toContain("status: open");
    const k = run("show", "k").out;
    expect(k).toContain("status: open");
    expect(k).toContain("depends_on #other (held)");
    expect(run("show", "other").out).toContain("status: proposed");
    run("accept", "other", "--actor", "you");
    expect(run("show", "k").out).not.toContain("(held)");
  });

  test("a real node is refused", () => {
    expect(run("accept", "what", "--actor", "you").code).toBe(1);
  });
});

describe("discard", () => {
  test("drops C and its own source, keeps the shared source, and accepting D makes it real", () => {
    run("add", "c", "--title", "C");
    run("add", "d", "--title", "D");
    run("add", "s", "--kind", "source", "--title", "S", "--finding", "f");
    run("add", "t", "--kind", "source", "--title", "T", "--finding", "f");
    run("link", "c", "s", "--type", "supported_by");
    run("link", "c", "t", "--type", "supported_by");
    run("link", "d", "s", "--type", "supported_by");
    expect(run("discard", "c").code).toBe(0);
    expect(run("show", "c").code).toBe(1);
    expect(run("show", "t").code).toBe(1);
    expect(run("show", "s").out).toContain("status: proposed");
    run("accept", "d", "--actor", "you");
    expect(run("show", "s").out).not.toContain("proposed");
    expect(run("show", "d").out).toContain("supported_by #s");
    expect(run("show", "d").out).not.toContain("(held)");
  });

  test("a real node is refused and nothing is appended", () => {
    const before = log();
    expect(run("discard", "what").code).toBe(1);
    expect(log()).toBe(before);
  });
});

describe("thread across a discard", () => {
  test("the inbox labels notes before the re-proposal and not those after", () => {
    run("add", "x", "--title", "Export is its own command");
    run("say", "x", "Say what the export writes.", "--actor", "you");
    run("discard", "x");
    run("add", "x", "--title", "Export writes every order as one file");
    run("say", "x", "N2", "--actor", "you");
    const lines = run("inbox").out.trim().split("\n");
    expect(lines[0]).toContain("Say what the export writes. (about earlier words)");
    expect(lines[1]).toMatch(/N2$/);
    expect(run("show", "x").out).toContain("| proposed again");
  });

  test("say works on a ghost", () => {
    run("add", "g", "--title", "G");
    expect(run("say", "g", "hello").code).toBe(0);
  });
});
