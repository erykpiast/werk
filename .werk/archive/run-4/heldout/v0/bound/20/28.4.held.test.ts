import { expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { werk } from "./bind-lib.ts";
import { both, ticket, withDir, writeTickets } from "./held-lib.ts";

test("28.4 a card that no ticket cites fails as a set check", () =>
  withDir(async (dir) => {
    const folder = join(dir, "tickets");
    mkdirSync(folder);
    writeTickets(folder, { "01-login.md": ticket({ cites: "map-reopen" }), "02-reopen.md": ticket({ cites: "map-stale" }) });
    const r = await werk(dir, "ticket", "check", folder, "--cards", "map-reopen,map-stale,map-undo");
    expect(r.code).toBe(1);
    const lines = r.out.split("\n").filter((l) => l.trim() && !l.startsWith("failures:"));
    expect(lines.length).toBe(1);
    expect(lines[0]).toMatch(/^ticket set/);
    expect(lines[0]).toContain("map-undo");
    expect(r.out).not.toMatch(/0[12]-/);
    expect(r.out).toContain("failures: 1");
  }));
