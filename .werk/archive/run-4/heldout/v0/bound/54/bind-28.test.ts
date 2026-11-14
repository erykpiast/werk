import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { werkIn } from "./bind-serve.ts";

const ticket = (o: { cites?: string; blocked_by?: string; what?: string } = {}) => `title: A person can reopen a card
cites: ${o.cites ?? "map-reopen, map-stale"}
blocked_by: ${o.blocked_by ?? ""}
stories: 4
touches: map view

## What to build

${o.what ?? "A person opens a decided card and presses reopen."}

## Acceptance criteria

- [ ] A reopened card shows as open.

## Checks

- \`make test\`
`;

async function inFolder(files: Record<string, string>, args: string[]) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-bound-28-")));
  try {
    const folder = join(dir, "tickets");
    mkdirSync(folder);
    for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
    const run = await werkIn(dir, "ticket", "check", "tickets", ...args);
    const lines = run.out.split("\n").filter(Boolean);
    return { ...run, lines, failureLines: lines.filter((l) => !l.startsWith("failures:")) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("28.1 a folder of valid tickets passes", async () => {
  const r = await inFolder({ "01-login.md": ticket(), "02-reopen.md": ticket({ blocked_by: "01" }) }, []);
  expect(r.failureLines).toEqual([]);
  expect(r.lines).toContain("failures: 0");
  expect(r.code).toBe(0);
});

test("28.2 a ticket that names a file path fails by its place", async () => {
  const r = await inFolder(
    { "01-login.md": ticket(), "02-reopen.md": ticket({ what: "Change server/map/view.ts so a reopened card shows as open." }) },
    [],
  );
  expect(r.failureLines.length).toBe(1);
  const line = r.failureLines[0] as string;
  expect(line.startsWith("02-reopen")).toBe(true);
  expect(line).toContain("no-paths");
  expect(line).toContain("What to build");
  expect(r.out).not.toContain("01-login");
  expect(r.lines).toContain("failures: 1");
  expect(r.code).toBe(1);
});

test("28.3 two tickets that block each other fail once", async () => {
  const r = await inFolder(
    { "01-login.md": ticket({ blocked_by: "02" }), "02-reopen.md": ticket({ blocked_by: "01" }), "03-export.md": ticket() },
    [],
  );
  const blocked = r.failureLines.filter((l) => l.includes("blocked_by"));
  expect(blocked.length).toBe(1);
  expect(blocked[0]).toContain("01-login");
  expect(blocked[0]).toContain("02-reopen");
  expect(r.out).not.toContain("03-export");
  expect(r.lines).toContain("failures: 1");
  expect(r.code).toBe(1);
});

test("28.4 a card that no ticket cites fails as a set check", async () => {
  const r = await inFolder({ "01-login.md": ticket(), "02-reopen.md": ticket({ blocked_by: "01" }) }, [
    "--cards",
    "map-reopen,map-stale,map-undo",
  ]);
  expect(r.failureLines.length).toBe(1);
  const line = r.failureLines[0] as string;
  expect(line.startsWith("ticket set")).toBe(true);
  expect(line).toContain("map-undo");
  expect(r.out).not.toMatch(/\d\d-\w+\.md/);
  expect(r.lines).toContain("failures: 1");
  expect(r.code).toBe(1);
});

test("28.5 a missing folder is a call that cannot run", async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-bound-28-")));
  try {
    const run = await werkIn(dir, "ticket", "check", "tickets-that-do-not-exist");
    expect(run.err).toMatch(/cannot run/);
    expect(run.out).not.toMatch(/failures:/);
    expect(run.out.trim()).toBe("");
    expect(run.code).toBe(2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
