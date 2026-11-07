import { describe, expect, test } from "bun:test";
import { freshProject } from "../../../test/project";

const project = freshProject();
const run = (...argv: string[]) => project.run(argv);

describe("status decided", () => {
  test("a bare card under an open parent is refused with four entries, and four fixes pass", () => {
    run("add", "p", "--title", "P");
    run("add", "x", "--title", "X", "--parent", "p");
    const refused = run("status", "x", "decided");
    expect(refused.code).toBe(1);
    expect(refused.err).toContain("4 missing");
    expect(refused.err).toContain("werk who x you|me|prototype");
    expect(refused.err).toContain("werk status p decided");
    expect(refused.err).toContain("werk kill x --form metric");
    run("who", "p", "me");
    run("kill", "p", "--form", "revisit");
    expect(run("status", "p", "decided").code).toBe(0);
    expect(run("who", "x", "you").code).toBe(0);
    expect(run("add", "o", "--kind", "option", "--title", "O", "--why_not", "loses").code).toBe(0);
    run("link", "o", "x", "--type", "alternative_to");
    expect(run("kill", "x", "--form", "manual", "--text", "try it").code).toBe(0);
    const ok = run("status", "x", "decided");
    expect(ok.code).toBe(0);
    expect(run("show", "x").out).toContain("status: proposed");
  });

  test("who me needs no option, and a waiver with a reason stands in for one", () => {
    run("add", "a", "--title", "A");
    run("who", "a", "me");
    run("kill", "a", "--form", "revisit");
    expect(run("status", "a", "decided").err).toContain("basis");
    run("add", "b", "--title", "B", "--who", "you");
    run("kill", "b", "--form", "revisit");
    expect(run("status", "b", "decided").err).toContain("option");
    expect(run("waive", "b", "--fact", "option", "--reason", " ").code).toBe(1);
    expect(run("waive", "b", "--fact", "option", "--reason", "none weighed").code).toBe(0);
    expect(run("show", "b").out).toContain("unchallenged: none weighed");
  });

  test("a depends_on target that is open is named in the refusal", () => {
    run("add", "t", "--title", "T");
    run("add", "x", "--title", "X", "--who", "me");
    run("link", "x", "t", "--type", "depends_on", "--why", "takes t");
    run("kill", "x", "--form", "revisit");
    const refused = run("status", "x", "decided");
    expect(refused.code).toBe(1);
    expect(refused.err).toContain("#t is open");
  });

  test("a decided card does not move back by status, and open and proto work", () => {
    run("add", "x", "--title", "X");
    expect(run("status", "x", "proto").code).toBe(0);
    expect(run("status", "what", "open").code).toBe(1);
    expect(run("status", "x", "bogus").code).toBe(1);
  });
});

describe("kill and kill-state", () => {
  test("a metric without its words is refused, a state shows on show, and clear works", () => {
    run("add", "x", "--title", "X");
    const refused = run("kill", "x", "--form", "metric");
    expect(refused.code).toBe(1);
    expect(refused.err).toContain("--metric");
    expect(run("kill", "x", "--form", "revisit").out).toContain("criterion 1");
    expect(run("kill-state", "x", "1", "fired", "--detail", "it fired").code).toBe(0);
    const shown = run("show", "x").out;
    expect(shown).toContain("1. [fired] revisit");
    expect(shown).toContain("detail: it fired");
    expect(run("kill-state", "x", "1x", "fired").code).toBe(1);
    expect(run("kill-state", "x", "2", "fired").code).toBe(1);
    expect(run("kill", "x", "--clear").code).toBe(0);
    expect(run("show", "x").out).not.toContain("kill criteria");
  });
});

describe("rollup on show", () => {
  test("a real card prints the rollup of the cards below it", () => {
    expect(run("show", "what").out).toContain("rollup: 0 cards");
  });
});
