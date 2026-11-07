import { describe, expect, test } from "bun:test";
import { freshProject } from "../../../test/project";

const project = freshProject();
const run = (...argv: string[]) => project.run(argv);

function real(id: string, parent: string) {
  run("add", id, "--title", `T ${id}`, "--why", "w", "--parent", parent, "--who", "me");
  run("accept", id, "--actor", "you");
}

function decide(id: string) {
  run("kill", id, "--form", "revisit");
  expect(run("status", id, "decided").code).toBe(0);
}

describe("find", () => {
  test("lists open and proto cards with no mark, breadth first, and leaves out the rest", () => {
    real("base", "what");
    decide("base");
    for (const id of ["login", "archive", "search"]) real(id, "base");
    real("product", "base");
    real("billing", "product");
    real("export", "product");
    run("status", "billing", "proto");
    decide("login");
    decide("archive");
    run("reopen", "archive", "--reason", "postponed");
    decide("search");
    run("reopen", "search", "--reason", "rejected");
    run("add", "g", "--title", "Ghost", "--parent", "base");
    const all = run("find", "base").out;
    expect(all).toContain("#search open T search");
    expect(all).not.toContain("#archive");
    expect(all).not.toContain("#login");
    expect(all).not.toContain("Ghost");
    const lines = run("find", "product").out.trim().split("\n");
    expect(lines).toEqual([
      "#product open T product",
      "#billing proto T billing",
      "#export open T export",
    ]);
  });

  test("a card with a stale or paused mark is left out", () => {
    real("x", "what");
    decide("x");
    real("y", "what");
    run("link", "y", "x", "--type", "depends_on", "--why", "uses x");
    run("reopen", "x", "--reason", "invalidated");
    expect(run("find", "y").out).not.toContain("#y");
    real("pp", "what");
    real("qq", "what");
    run("link", "qq", "pp", "--type", "depends_on", "--why", "uses pp");
    decide("pp");
    run("reopen", "pp", "--reason", "postponed");
    expect(run("find", "qq").out).not.toContain("#qq");
  });

  test("a status filter keeps only that status", () => {
    real("p", "what");
    real("q", "p");
    run("status", "q", "proto");
    expect(run("find", "p", "--status", "proto").out.trim()).toBe("#q proto T q");
  });

  test("an id that is not in the map is refused", () => {
    expect(run("find", "nosuch").code).toBe(1);
  });
});
