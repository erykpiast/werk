import { expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { werk } from "./bind-lib.ts";
import { both, ticket, withDir, writeTickets } from "./held-lib.ts";

test("28.3 two tickets that block each other fail once", () =>
  withDir(async (dir) => {
    const folder = join(dir, "tickets");
    mkdirSync(folder);
    writeTickets(folder, { "01-login.md": ticket({ blockedBy: "02" }), "02-reopen.md": ticket({ blockedBy: "01" }), "03-export.md": ticket({}) });
    const r = await werk(dir, "ticket", "check", folder);
    expect(r.code).toBe(1);
    const lines = r.out.split("\n").filter((l) => l.includes("blocked_by"));
    expect(lines.length).toBe(1);
    expect(lines[0]).toContain("01-login");
    expect(lines[0]).toContain("02-reopen");
    expect(r.out).not.toContain("03-export");
    expect(r.out).toContain("failures: 1");
  }));
