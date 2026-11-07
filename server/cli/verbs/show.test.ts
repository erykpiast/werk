import { afterEach, describe, expect, test } from "bun:test";
import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { freshProject, makeBare } from "../../../test/project";

const project = freshProject();

describe("a folder with no map", () => {
  const bare = makeBare();
  afterEach(() => bare.remove());

  test("show exits 1 with an error and creates no file", () => {
    const r = project.run(["show", "what"], bare.dir);
    expect(r.code).toBe(1);
    expect(r.err).toContain("no map");
    expect(readdirSync(bare.dir)).toEqual([]);
  });
});

describe("a project", () => {
  test("show prints a top card as decided from a subfolder, with or without the hash sign", () => {
    const deep = project.sub("a", "b");
    const how = project.run(["show", "how"], deep);
    expect(how.code).toBe(0);
    expect(how.out).toContain("#how");
    expect(how.out).toContain("status: decided");
    expect(project.run(["show", "#how"], deep).out).toBe(how.out);
    expect(project.run(["show", "what"], deep).out).toContain("status: decided");
  });

  test("show with no id prints the first top card", () => {
    expect(project.run(["show"]).out).toContain("#what");
  });

  test("show prints each child's rollup on its line under links", () => {
    project.run(["add", "kid", "--title", "Kid", "--parent", "what"]);
    project.run(["accept", "kid", "--actor", "you"]);
    const out = project.run(["show", "what"]).out;
    expect(out).toMatch(/<- refines #kid\n( {6}why: .*\n)? {6}rollup: \d+ cards:/);
  });

  test("show of an unknown node exits 1", () => {
    const r = project.run(["show", "nope"]);
    expect(r.code).toBe(1);
    expect(r.err).toContain("nope");
  });

  test("a malformed line and a rule-breaking line are named before the card, and show exits 0", () => {
    const bad = JSON.stringify({
      type: "added",
      id: "x",
      kind: "card",
      title: "X",
      why: "w",
      parent: "ghost-parent",
    });
    appendFileSync(project.logPath, `not json\n${bad}\n`);
    const r = project.run(["show", "what"]);
    expect(r.code).toBe(0);
    const lines = r.out.split("\n");
    expect(lines[0]).toContain("log line 3");
    expect(lines[0]).toContain("not valid JSON");
    expect(lines[1]).toContain("log line 4");
    expect(lines[1]).toContain("unknown node ghost-parent");
    expect(lines[2]).toContain("#what");
  });

  test("a write of two events where the second breaks a rule appends nothing", async () => {
    const { openStore } = await import("../../map/store");
    const store = await openStore(join(project.dir, ".werk"));
    const before = readFileSync(project.logPath, "utf8");
    const good = { type: "added", id: "g", kind: "card", title: "G", why: "w", parent: "what" };
    const bad = { type: "added", id: "h", kind: "card", title: "H", why: "w", parent: "missing" };
    expect(() => store.write([good, bad])).toThrow("unknown node missing");
    expect(readFileSync(project.logPath, "utf8")).toBe(before);
    store.write([good]);
    expect(project.run(["show", "g"]).out).toContain("status: proposed");
  });

  test("the map folder holds an ignore file for every local file", () => {
    const ignore = readFileSync(join(project.dir, ".werk", ".gitignore"), "utf8");
    expect(ignore).toContain("*");
    expect(existsSync(join(project.dir, ".git"))).toBe(true);
  });
});
