import { expect, test } from "bun:test";
import { both, decided, ok, werk, withMap } from "./z-lib.ts";

test("07.3 the last option of a decided card cannot be removed, but a replacement lets it go", () =>
  withMap(async (dir) => {
    await decided(dir, "pricing", "Pricing", "Charge per seat.", "Charge per seat");
    const removed = await werk(dir, "remove", "pricing:opt0");
    expect(removed.code, `werk remove: ${both(removed).trim()}`).toBe(1);
    expect(both(removed)).toMatch(/no option/);
    expect((await werk(dir, "show", "pricing:opt0")).code).toBe(0);
    await ok(dir, "add", "pricing:opt1", "--kind", "option", "--title", "Charge per account", "--why", "it was weighed");
    await ok(dir, "link", "pricing:opt1", "pricing", "--type", "alternative_to");
    await ok(dir, "accept", "pricing:opt1", "--actor", "you");
    await ok(dir, "remove", "pricing:opt0");
    expect((await werk(dir, "show", "pricing")).out.split("\n")[0]).toContain("[decided]");
    const stale = await werk(dir, "stale");
    expect(stale.out).not.toMatch(/\w/);
  }));
