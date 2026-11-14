import { expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { werk } from "./bind-lib.ts";
import { both, ticket, withDir, writeTickets } from "./held-lib.ts";

test("28.5 a missing folder is a call that cannot run", () =>
  withDir(async (dir) => {
    const folder = join(dir, "tickets");
    mkdirSync(folder);
    const r = await werk(dir, "ticket", "check", "tickets-that-do-not-exist");
    expect(r.code).toBe(2);
    expect(both(r)).toMatch(/cannot run/);
    expect(both(r)).not.toMatch(/failures:/);
  }));
