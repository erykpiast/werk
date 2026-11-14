import { expect, test } from "bun:test";
import { both, decided, ok, werk, withMap } from "./g-lib.ts";

test("07.3 the last option of a decided card cannot be removed, but a replacement lets it go", () =>
  withMap(async (dir) => {
    await decided(dir, "pricing", "Pricing", "Charge per seat.", "Charge per seat");
    const r = await werk(dir, "remove", "pricing:opt0");
    expect(r.code, both(r)).toBe(1);
    expect(both(r)).toMatch(/no option left/);
    expect((await werk(dir, "show", "pricing:opt0")).code).toBe(0);
    await ok(dir, "add", "pricing:opt1", "--kind", "option", "--title", "Charge per account");
    await ok(dir, "link", "pricing:opt1", "pricing", "--type", "alternative_to");
    await ok(dir, "accept", "pricing:opt1", "--actor", "you");
    await ok(dir, "remove", "pricing:opt0");
    const shown = both(await werk(dir, "show", "pricing"));
    expect(shown.split("\n")[0]).toContain("[decided]");
    expect(shown).not.toMatch(/stale/i);
  }));
