import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { freshProject } from "../../../test/project";

const project = freshProject();
const log = () => readFileSync(project.logPath, "utf8");
const run = (...argv: string[]) => project.run(argv);

describe("add", () => {
  test("proposes a card under what and show prints it as a proposed ghost", () => {
    const r = run("add", "x", "--title", "X", "--why", "because");
    expect(r.code).toBe(0);
    expect(r.out).toContain("#x is proposed");
    const shown = run("show", "x").out;
    expect(shown).toContain("status: proposed");
    expect(shown).toContain("under: #what");
    expect(shown).not.toContain("rollup");
  });

  test("refuses the decided status and a second add, and appends nothing", () => {
    const before = log();
    const decided = run("add", "x", "--title", "X", "--status", "decided");
    expect(decided.code).toBe(1);
    expect(decided.err).toContain("decided");
    expect(log()).toBe(before);
    run("add", "x", "--title", "X");
    const again = run("add", "x", "--title", "X2");
    expect(again.code).toBe(1);
    expect(again.err).toContain("x exists");
  });

  test("an option with a why-not and a source with a finding show their words", () => {
    run("add", "x", "--title", "X");
    run("add", "o", "--kind", "option", "--title", "O", "--why_not", "it loses");
    expect(run("link", "o", "x", "--type", "alternative_to").code).toBe(0);
    run("add", "s", "--kind", "source", "--title", "S", "--finding", "it is true", "--url", "u");
    const o = run("show", "o").out;
    expect(o).toContain("status: proposed");
    expect(o).toContain("why not: it loses");
    expect(o).toContain("-> alternative_to #x (held)");
    const s = run("show", "s").out;
    expect(s).toContain("finding: it is true");
    expect(s).toContain("url: u");
  });

  test("an option or a source with a parent is refused, and who and waivers are kept", () => {
    expect(run("add", "o", "--kind", "option", "--title", "O", "--parent", "what").code).toBe(1);
    run("add", "x", "--title", "X", "--who", "you", "--no-basis", "root is enough");
    const shown = run("show", "x").out;
    expect(shown).toContain("who: you");
    expect(shown).toContain("no basis: root is enough");
    expect(run("add", "y", "--title", "Y", "--who", "nobody").code).toBe(1);
  });
});

describe("link, unlink and move", () => {
  const cards = () => {
    run("add", "a", "--title", "A");
    run("add", "b", "--title", "B");
    run("add", "c", "--title", "C", "--parent", "a");
  };

  test("a depends_on link with no reason is refused and appends nothing", () => {
    cards();
    const before = log();
    const r = run("link", "a", "b", "--type", "depends_on");
    expect(r.code).toBe(1);
    expect(r.err).toContain("reason");
    expect(log()).toBe(before);
  });

  test("a depends_on link to the parent is refused with the tree reason", () => {
    cards();
    const r = run("link", "c", "a", "--type", "depends_on", "--why", "w");
    expect(r.code).toBe(1);
    expect(r.err).toContain("the tree already records it");
  });

  test("show prints the reason and a held mark; unlink removes the link and the log keeps it", () => {
    cards();
    run("link", "a", "b", "--type", "depends_on", "--why", "takes the seat count");
    run("link", "a", "b", "--type", "depends_on", "--why", "takes the invoice");
    const shown = run("show", "a").out;
    expect(shown).toContain("-> depends_on #b (held)");
    expect(shown).toContain("why: takes the invoice");
    expect(shown).not.toContain("takes the seat count");
    expect(run("unlink", "a", "b", "--type", "depends_on").code).toBe(0);
    expect(run("show", "a").out).not.toContain("depends_on");
    expect(log()).toContain('"unlinked"');
    expect(log()).toContain("takes the seat count");
    expect(run("unlink", "a", "b", "--type", "depends_on").code).toBe(1);
  });

  test("a move under a descendant is refused as a loop and under a ghost as a real-card case", () => {
    cards();
    const loop = run("move", "a", "--parent", "c");
    expect(loop.code).toBe(1);
    expect(loop.err).toContain("loop");
    expect(run("move", "c", "--parent", "b").code).toBe(0);
    expect(run("show", "c").out).toContain("under: #b");
  });

  test("a move that makes a depends_on link a lineage link removes the link", () => {
    cards();
    run("link", "b", "a", "--type", "depends_on", "--why", "w");
    expect(run("move", "b", "--parent", "a").code).toBe(0);
    expect(run("show", "b").out).not.toContain("depends_on");
  });

  test("a refines link from an option is refused", () => {
    cards();
    run("add", "o", "--kind", "option", "--title", "O");
    const r = run("link", "o", "a", "--type", "refines");
    expect(r.code).toBe(1);
    expect(r.err).toContain("option");
  });
});
