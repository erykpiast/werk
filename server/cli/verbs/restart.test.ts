// The named behaviours of the run guard at its callers and of the restart verb. See #build-run-guard.
import { describe, expect, test } from "bun:test";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { freshProject } from "../../../test/project";

const project = freshProject();
const run = (...argv: string[]) => project.run(argv);
const boardFile = () => join(project.dir, ".werk", "board.jsonl");
const append = (...events: object[]) =>
  writeFileSync(boardFile(), `${events.map((e) => JSON.stringify(e)).join("\n")}\n`, { flag: "a" });
const folded = () =>
  readFileSync(boardFile(), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as Record<string, unknown>);

const ticketText = `title: A ticket
cites: sub
blocked_by:
stories: 5
touches: map view

## What to build

Text.

## Acceptance criteria

- [ ] One.

## Checks

- \`make test\`
`;

function setup() {
  run("add", "sub", "--title", "Sub", "--why", "w", "--parent", "what", "--who", "me");
  run("accept", "sub", "--actor", "you");
  run("kill", "sub", "--form", "revisit");
  run("status", "sub", "decided");
  const plan = join(project.dir, ".werk", "plans", "sub");
  mkdirSync(join(plan, "tickets"), { recursive: true });
  writeFileSync(join(plan, "spec.md"), "# Spec\n\n## User stories\n\n5. As an agent\n");
  writeFileSync(join(plan, "tickets", "01-a.md"), ticketText);
  const planned = (n: number) => ({ type: "ticket_planned", id: `sub/${n}`, title: `T${n}` });
  append({ type: "target_set", path: project.dir }, planned(1), planned(2), planned(3));
}

const startedRun = (subtree: string, pid: number) => ({
  type: "run_started",
  run: `run-${subtree}`,
  subtree,
  pid,
  stamp: { commit: "abc" },
});

describe("run guard at its callers", () => {
  test("a place over a subtree refuses while a run on its parent is in progress", () => {
    setup();
    append(startedRun("what", process.pid));
    const r = run(
      "ticket",
      "place",
      join(project.dir, ".werk", "plans", "sub", "tickets"),
      "--spec",
      join(project.dir, ".werk", "plans", "sub", "spec.md"),
      "--subtree",
      "sub",
    );
    expect(r.code).toBe(1);
    expect(r.err).toContain("run run-what on what");
  });

  test("a run refuses while a run on the same subtree is in progress, and names it", () => {
    setup();
    append(startedRun("sub", process.pid));
    const r = run("run", "sub");
    expect(r.code).toBe(1);
    expect(r.err).toContain(`process ${process.pid}`);
  });

  test("a run whose process died does not block a restart", () => {
    setup();
    append(startedRun("what", 2 ** 22 + 12345));
    const r = run("restart", "sub");
    expect(r.code).toBe(0);
  });
});

describe("restart", () => {
  test("without the confirm flag it lists the builds and tickets it would end and changes nothing", () => {
    setup();
    append({ type: "ticket_moved", id: "sub/2", to: "building" });
    const before = readFileSync(boardFile(), "utf8");
    const r = run("restart", "sub");
    expect(r.code).toBe(0);
    expect(r.out).toContain("would archive sub/1 (ready)");
    expect(r.out).toContain("would archive sub/2 (building)");
    expect(readFileSync(boardFile(), "utf8")).toBe(before);
  });

  test("a confirmed restart archives the unfinished tickets, keeps the done ones and starts a run", () => {
    setup();
    append(
      { type: "ticket_moved", id: "sub/2", to: "building" },
      { type: "ticket_moved", id: "sub/2", to: "merging" },
      { type: "ticket_moved", id: "sub/2", to: "done" },
    );
    const r = run("restart", "sub", "--confirm");
    expect(r.err).toBe("");
    const log = folded();
    const archived = log.filter((e) => e.type === "ticket_archived");
    expect(archived.map((e) => e.id)).toEqual(["sub/1", "sub/3"]);
    expect(archived.every((e) => e.reason === "restart" && e.actor === "restart")).toBe(true);
    expect(log.some((e) => e.type === "run_started")).toBe(true);
    const planned = log.filter((e) => e.type === "ticket_planned").map((e) => e.id);
    expect(planned).toContain("sub/4");
    expect(log.filter((e) => e.type === "ticket_planned" && e.id === "sub/4")).toHaveLength(1);
  });

  test("a new ticket number equal to another moved file's old number loses no file", () => {
    setup();
    writeFileSync(join(project.dir, ".werk", "plans", "sub", "tickets", "04-d.md"), ticketText);
    append(
      { type: "ticket_moved", id: "sub/3", to: "building" },
      { type: "ticket_moved", id: "sub/3", to: "merging" },
      { type: "ticket_moved", id: "sub/3", to: "done" },
    );
    const r = run("restart", "sub", "--confirm");
    expect(r.err).toBe("");
    const names = readdirSync(join(project.dir, ".werk", "plans", "sub", "tickets")).sort();
    expect(names).toEqual(["04-a.md", "05-d.md"]);
  });

  test("a subtree the product does not have is reported as not found and changes nothing", () => {
    setup();
    const before = readFileSync(boardFile(), "utf8");
    const r = run("restart", "sub/archive", "--confirm");
    expect(r.code).not.toBe(0);
    expect(r.err).toContain("subtree sub/archive is not found");
    expect(readFileSync(boardFile(), "utf8")).toBe(before);
  });
});
