import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { freshProject } from "../../../test/project";

const project = freshProject();
const run = (...argv: string[]) => project.run(argv);

const ticket = (cites: string, extra = "", blocked = "", stories = "5") => `title: T
cites: ${cites}
blocked_by: ${blocked}
stories: ${stories}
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
  run("add", "ghost", "--title", "Ghost", "--why", "w", "--parent", "sub", "--who", "me");
  const plan = join(project.dir, ".werk", "plans", "sub");
  const folder = join(plan, "tickets");
  mkdirSync(folder, { recursive: true });
  const spec = join(plan, "spec.md");
  writeFileSync(spec, "# Spec\n\n## User stories\n\n5. As an agent\n");
  return { folder, spec };
}

const check = (folder: string, spec: string) => run("ticket", "check", folder, "--spec", spec);

describe("ticket check", () => {
  test("a folder of valid tickets passes, and a ghost card is not named", () => {
    const { folder, spec } = setup();
    writeFileSync(join(folder, "01-a.md"), ticket("sub"));
    const r = check(folder, spec);
    expect(r.code).toBe(0);
    expect(r.out).not.toContain("ghost");
  });

  test("a path, a missing line and an uncited card each fail with ticket, check and field", () => {
    const { folder, spec } = setup();
    writeFileSync(join(folder, "01-a.md"), ticket("", " See server/map/fold.ts."));
    writeFileSync(join(folder, "02-b.md"), ticket("sub").replace("touches: map view\n", ""));
    const r = check(folder, spec);
    expect(r.code).toBe(1);
    expect(r.out).toContain("01-a.md: no-paths: What to build:");
    expect(r.out).toContain("02-b.md: header: touches:");
    expect(r.out).toContain("set: cards-cited: cites: no ticket cites #sub");
  });

  test("a cycle is one line naming both, and a waiting ticket is not named", () => {
    const { folder, spec } = setup();
    writeFileSync(join(folder, "01-a.md"), ticket("sub", "", "2"));
    writeFileSync(join(folder, "02-b.md"), ticket("sub", "", "1"));
    writeFileSync(join(folder, "03-c.md"), ticket("sub", "", "1"));
    const r = check(folder, spec);
    expect(r.code).toBe(1);
    expect(r.out.trim().split("\n")).toEqual([
      "01-a.md, 02-b.md: blocked-by: blocked_by: these tickets block each other in a cycle",
    ]);
  });

  test("two files with one number both fail", () => {
    const { folder, spec } = setup();
    writeFileSync(join(folder, "01-a.md"), ticket("sub"));
    writeFileSync(join(folder, "1-b.md"), ticket("sub"));
    const r = check(folder, spec);
    expect(r.code).toBe(1);
    expect(r.out).toContain("01-a.md: number:");
    expect(r.out).toContain("1-b.md: number:");
  });

  test("the cards flag sets the cards that must be cited, and a ghost in it is never named", () => {
    const { folder, spec } = setup();
    run("add", "other", "--title", "Other", "--why", "w", "--parent", "sub", "--who", "me");
    writeFileSync(join(folder, "01-a.md"), ticket("other"));
    const cards = (list: string) => run("ticket", "check", folder, "--spec", spec, "--cards", list);
    const r = cards("sub,other,ghost");
    expect(r.code).toBe(1);
    expect(r.out).toContain("no ticket cites #sub");
    expect(r.out).not.toContain("#other");
    expect(r.out).not.toContain("#ghost");
    expect(cards("other,ghost").code).toBe(0);
    // without the flag, the subtree's decided cards are read as before
    expect(check(folder, spec).out).toContain("no ticket cites #sub");
  });

  test("a missing folder or spec exits 2", () => {
    const { folder, spec } = setup();
    expect(check(join(project.dir, "nosuch"), spec).code).toBe(2);
    expect(check(folder, join(project.dir, "nospec.md")).code).toBe(2);
  });

  test("a spec with no stories, an unknown subtree and an unknown subverb exit 2", () => {
    const { folder, spec } = setup();
    writeFileSync(join(project.dir, "bad.md"), "no stories");
    expect(check(folder, join(project.dir, "bad.md")).code).toBe(2);
    expect(run("ticket", "check", folder, "--spec", spec, "--subtree", "nosuch").code).toBe(2);
    expect(run("ticket", "bogus").code).toBe(2);
  });
});

describe("ticket check without a spec", () => {
  test("the stories check does not run, the count line says so, and the folder names the subtree", () => {
    const { folder } = setup();
    writeFileSync(join(folder, "01-a.md"), ticket("sub", "", "", ""));
    const r = run("ticket", "check", folder);
    expect(r.code).toBe(0);
    expect(r.out).toContain("1 tickets pass, stories check skipped: no spec");
  });
});
