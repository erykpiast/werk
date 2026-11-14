import { expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { werk } from "./bind-lib.ts";
import { both, ticket, withDir, writeTickets } from "./held-lib.ts";

test("28.1 a folder of valid tickets passes", () =>
  withDir(async (dir) => {
    const folder = join(dir, "tickets");
    mkdirSync(folder);
    writeTickets(folder, { "01-login.md": ticket({}), "02-reopen.md": ticket({ blockedBy: "01" }) });
    const r = await werk(dir, "ticket", "check", folder);
    expect(r.code).toBe(0);
    expect(r.out).toContain("failures: 0");
    expect(r.out.split("\n").filter((l) => l.trim() && !l.startsWith("failures:"))).toEqual([]);
  }));
