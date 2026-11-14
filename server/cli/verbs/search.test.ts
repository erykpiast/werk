import { describe, expect, test } from "bun:test";
import { freshProject } from "../../../test/project";

const project = freshProject();
const run = (...argv: string[]) => project.run(argv);

/** A real card under a parent, decided by me. */
function decided(id: string, parent: string, title: string, why = "w") {
  run("add", id, "--title", title, "--why", why, "--parent", parent, "--who", "me");
  run("accept", id, "--actor", "you");
  run("kill", id, "--form", "revisit");
  expect(run("status", id, "decided").code).toBe(0);
}

describe("search", () => {
  test("no term lists only decided cards, one line each, and a ghost never matches", () => {
    decided("a", "what", "Seat price");
    run("add", "o", "--title", "Open card", "--parent", "what");
    run("accept", "o", "--actor", "you");
    run("add", "g", "--title", "Ghost seat", "--parent", "what");
    const out = run("search").out;
    expect(out).toContain("#a Seat price");
    expect(out).not.toContain("Open card");
    expect(out).not.toContain("Ghost");
  });

  test("terms must all occur, most hits first, with every status by default", () => {
    decided("one", "what", "Seat invoice", "seat seat invoice");
    decided("two", "what", "Seat only");
    run("add", "three", "--title", "Invoice seat", "--parent", "what");
    run("accept", "three", "--actor", "you");
    const lines = run("search", "SEAT", "invoice").out.trim().split("\n");
    expect(lines[0]).toBe("#one decided Seat invoice");
    expect(lines[1]).toBe("#three open Invoice seat");
    expect(lines).toHaveLength(2);
    expect(run("search", "seat", "--status", "decided").out).not.toContain("#three");
  });

  test("a term matches the why-not of an option, and --under limits to a subtree", async () => {
    // The seed runs in this process: about 25 process starts under load outlast the time limit.
    const call = (...argv: string[]) => project.call(argv);
    const seed = async (id: string, parent: string, title: string, why = "w") => {
      await call("add", id, "--title", title, "--why", why, "--parent", parent, "--who", "me");
      await call("accept", id, "--actor", "you");
      await call("kill", id, "--form", "revisit");
      expect((await call("status", id, "decided")).code).toBe(0);
    };
    await seed("b", "what", "Branch b");
    await seed("c", "b", "Child c", "seat");
    await seed("d", "what", "Other d", "seat");
    await call(
      "add",
      "d:opt0",
      "--kind",
      "option",
      "--title",
      "Alt",
      "--why_not",
      "too much hassle",
    );
    await call("accept", "d:opt0", "--actor", "you");
    await call("link", "d:opt0", "d", "--type", "alternative_to");
    const under = run("search", "seat", "--under", "b").out;
    expect(under).toContain("#c");
    expect(under).not.toContain("#d");
    expect(run("search", "hassle").out).toContain("#d");
  });
});

describe("show proof", () => {
  test("the Options and Ev sections hold the why-not and the finding, and an empty one is left out", () => {
    run("add", "price", "--title", "We charge per seat", "--parent", "what");
    run("accept", "price", "--actor", "you");
    expect(run("show", "price").out).not.toContain("Options");
    run(
      "add",
      "price:opt0",
      "--kind",
      "option",
      "--title",
      "Per project",
      "--why_not",
      "Sizes vary",
    );
    run("link", "price:opt0", "price", "--type", "alternative_to");
    run("add", "src", "--kind", "source", "--title", "Survey", "--finding", "Buyers count seats");
    run("link", "price", "src", "--type", "supported_by");
    const out = run("show", "price").out;
    expect(out).toContain("Options\n  price:opt0 (proposed)  Per project\n    why not: Sizes vary");
    expect(out).toContain("Ev\n  src (proposed)  Survey\n    finding: Buyers count seats");
    expect(out).not.toContain("\nSay");
  });
});
