import { describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { freshProject } from "../../../test/project";

const project = freshProject();
const run = (...argv: string[]) => project.run(argv);

const ticket = (title: string, blocked = "", extra = "") => `title: ${title}
cites: sub
blocked_by: ${blocked}
stories: 5
touches: map view

## What to build

Text.${extra}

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
  const folder = project.sub("tickets");
  const spec = join(project.dir, "spec.md");
  writeFileSync(spec, "# Spec\n\n## User stories\n\n5. As an agent\n");
  return { folder, spec };
}

const place = (folder: string, spec: string) =>
  run("ticket", "place", folder, "--spec", spec, "--subtree", "sub");
const boardLines = () =>
  readFileSync(join(project.dir, ".werk", "board.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));

describe("ticket place", () => {
  test("three tickets go on the board, each planned event holds the cited card versions", () => {
    const { folder, spec } = setup();
    writeFileSync(join(folder, "01-a.md"), ticket("A"));
    writeFileSync(join(folder, "02-b.md"), ticket("B", "1"));
    writeFileSync(join(folder, "03-c.md"), ticket("C"));
    const r = place(folder, spec);
    expect(r.code).toBe(0);
    const planned = boardLines().filter((e) => e.type === "ticket_planned");
    expect(planned.map((e) => e.id)).toEqual(["sub/1", "sub/2", "sub/3"]);
    for (const e of planned) expect(e.cards.sub).toBeGreaterThan(0);
    const list = run("ticket", "list").out;
    expect(list).toContain("sub/1  ready  A");
    expect(list).toContain("sub/2  blocked  waits on sub/1  B");
    expect(list).toContain("sub/3  ready  C");
  });

  test("a ticket with a path stays off the board, and a missing blocker blocks only its ticket", () => {
    const { folder, spec } = setup();
    writeFileSync(join(folder, "01-a.md"), ticket("A", "", " See server/map/fold.ts."));
    writeFileSync(join(folder, "02-b.md"), ticket("B", "9"));
    writeFileSync(join(folder, "03-c.md"), ticket("C"));
    const r = place(folder, spec);
    expect(r.code).toBe(1);
    expect(r.out).toContain("01-a.md: no-paths");
    const list = run("ticket", "list").out;
    expect(list).not.toContain("sub/1");
    expect(list).toContain("sub/2  blocked  blocked-by: blocked_by: blocker 9");
    expect(list).toContain("sub/3  ready  C");
  });

  test("a ticket that fails only its own checks exits 1 after the others are placed", () => {
    const { folder, spec } = setup();
    writeFileSync(join(folder, "01-a.md"), ticket("A", "", " See server/map/fold.ts."));
    writeFileSync(join(folder, "02-b.md"), ticket("B"));
    const r = place(folder, spec);
    expect(r.code).toBe(1);
    const list = run("ticket", "list").out;
    expect(list).not.toContain("sub/1");
    expect(list).toContain("sub/2  ready  B");
  });

  test("placing again rewrites the open ticket in place and leaves no second copy", () => {
    const { folder, spec } = setup();
    writeFileSync(join(folder, "01-a.md"), ticket("A"));
    expect(place(folder, spec).code).toBe(0);
    run("ticket", "move", "sub/1", "--to", "blocked", "--reason", "hold");
    writeFileSync(join(folder, "01-a.md"), ticket("A renamed"));
    expect(place(folder, spec).code).toBe(0);
    const list = run("ticket", "list").out.trim().split("\n");
    expect(list).toEqual(["sub/1  blocked  hold  A renamed"]);
  });

  test("a broken call exits 2 and writes nothing", () => {
    const { spec } = setup();
    const r = place(join(project.dir, "nowhere"), spec);
    expect(r.code).toBe(2);
    expect(r.err).toContain("no folder");
  });

  test("an archived ticket's file is skipped by the place, the cover checks and the blocker check", () => {
    const { folder, spec } = setup();
    writeFileSync(join(folder, "01-a.md"), ticket("A"));
    writeFileSync(join(folder, "02-b.md"), ticket("B", "1"));
    expect(place(folder, spec).code).toBe(0);
    run("ticket", "archive", "sub/1", "--reason", "stop");
    writeFileSync(join(folder, "01-a.md"), ticket("A renamed"));
    const before = boardLines().length;
    const r = place(folder, spec);
    expect(r.code).toBe(0);
    expect(r.out).not.toContain("sub/1");
    expect(r.out).not.toContain("blocker 1");
    expect(
      boardLines().filter((e) => e.type === "ticket_planned" && e.title === "A renamed"),
    ).toEqual([]);
    expect(boardLines().length).toBeGreaterThanOrEqual(before);
    expect(run("ticket", "check", folder, "--spec", spec, "--subtree", "sub").out).not.toContain(
      "blocker 1",
    );
  });

  test("a card cited only by an archived ticket is uncited, and its story is undelivered", () => {
    const { folder, spec } = setup();
    writeFileSync(join(folder, "01-a.md"), ticket("A"));
    expect(place(folder, spec).code).toBe(0);
    run("ticket", "archive", "sub/1", "--reason", "stop");
    const r = run("ticket", "check", folder, "--spec", spec, "--subtree", "sub");
    expect(r.code).toBe(1);
    expect(r.out).toContain("no ticket cites #sub");
    expect(r.out).toContain("no ticket delivers story 5");
  });
});
