import { describe, expect, test } from "bun:test";
import { freshProject, seeded } from "../../../test/project";

const project = freshProject();
const run = (...argv: string[]) => project.run(argv);

function real(id: string, parent: string, status = "open") {
  run(
    "add",
    id,
    "--title",
    `T ${id}`,
    "--why",
    "w",
    "--parent",
    parent,
    "--status",
    status,
    "--who",
    "me",
  );
  run("accept", id, "--actor", "you");
}

function decide(id: string) {
  run("kill", id, "--form", "revisit");
  expect(run("status", id, "decided").code).toBe(0);
}

describe("find", () => {
  // Decided base with three open children, built once per file and copied into each test.
  function withBase() {
    seeded(project, "find-base", () => {
      real("base", "what");
      decide("base");
      for (const id of ["login", "archive", "search"]) real(id, "base");
    });
  }

  test("lists open and proto cards with no mark, breadth first", () => {
    real("product", "what");
    real("billing", "product", "proto");
    real("export", "product");
    const lines = run("find", "product").out.trim().split("\n");
    expect(lines).toEqual([
      "#product open T product",
      "#billing proto T billing",
      "#export open T export",
    ]);
  });

  test("a ghost is left out", () => {
    real("product", "what");
    run("add", "g", "--title", "Ghost", "--parent", "product");
    expect(run("find", "product").out).not.toContain("#g");
  });

  test("a decided card is left out", () => {
    withBase();
    decide("login");
    const all = run("find", "base").out;
    expect(all).toContain("#search open T search");
    expect(all).not.toContain("#login");
  });

  test("a postponed card is left out", () => {
    withBase();
    decide("archive");
    run("reopen", "archive", "--reason", "postponed");
    expect(run("find", "base").out).not.toContain("#archive");
  });

  test("a rejected card still shows as open", () => {
    withBase();
    decide("search");
    run("reopen", "search", "--reason", "rejected");
    expect(run("find", "base").out).toContain("#search open T search");
  });

  test("a card with a stale mark is left out", () => {
    real("x", "what");
    decide("x");
    real("y", "what");
    run("link", "y", "x", "--type", "depends_on", "--why", "uses x");
    run("reopen", "x", "--reason", "invalidated");
    expect(run("find", "y").out).not.toContain("#y");
  });

  test("a card with a paused mark is left out", () => {
    real("pp", "what");
    real("qq", "what");
    run("link", "qq", "pp", "--type", "depends_on", "--why", "uses pp");
    decide("pp");
    run("reopen", "pp", "--reason", "postponed");
    expect(run("find", "qq").out).not.toContain("#qq");
  });

  test("a status filter keeps only that status", () => {
    real("p", "what");
    real("q", "p", "proto");
    expect(run("find", "p", "--status", "proto").out.trim()).toBe("#q proto T q");
  });

  test("an id that is not in the map is refused", () => {
    expect(run("find", "nosuch").code).toBe(1);
  });
});
