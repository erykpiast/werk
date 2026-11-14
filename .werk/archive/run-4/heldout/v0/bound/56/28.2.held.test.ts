import { expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { werk } from "./bind-lib.ts";
import { both, ticket, withDir, writeTickets } from "./held-lib.ts";

test("28.2 a ticket that names a file path fails by its place", () =>
  withDir(async (dir) => {
    const folder = join(dir, "tickets");
    mkdirSync(folder);
    writeTickets(folder, { "01-login.md": ticket({}), "02-reopen.md": ticket({ what: "Edit server/map/fold.ts to reopen." }) });
    const r = await werk(dir, "ticket", "check", folder);
    expect(r.code).toBe(1);
    const lines = r.out.split("\n").filter((l) => /^\S.*: .*: /.test(l) && !l.startsWith("failures:"));
    expect(lines.length).toBe(1);
    expect(lines[0]).toMatch(/^02-reopen/);
    expect(lines[0]).toContain("no-paths");
    expect(lines[0]).toContain("What to build");
    expect(r.out).not.toMatch(/^01-login/m);
    expect(r.out).toContain("failures: 1");
  }));
