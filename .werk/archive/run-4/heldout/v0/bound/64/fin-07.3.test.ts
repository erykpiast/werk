import { expect, test } from "bun:test";
import { both, card, decided, ok, werk, withMap } from "./bind2-lib.ts";

test("07.3 the last option of a decided card cannot be removed, but a replacement lets it go", () =>
  withMap(async (dir) => {
    await decided(dir, "pricing", "Pricing", "Charge per seat.", "Charge per seat");
    const r = await werk(dir, "remove", "pricing:opt0");
    expect(r.code, both(r)).toBe(1);
    expect(both(r)).toMatch(/no option left/);
    expect((await werk(dir, "show", "pricing:opt0")).code).toBe(0);
    await card(dir, "pricing:opt1", "Charge per account", "--kind", "option");
    await ok(dir, "link", "pricing:opt1", "pricing", "--type", "alternative_to");
    await ok(dir, "accept", "pricing:opt1", "--actor", "you");
    await ok(dir, "remove", "pricing:opt0");
    expect((await werk(dir, "show", "pricing")).out.split("\n")[0]).toContain("[decided]");
    expect(both(await werk(dir, "show", "pricing"))).not.toMatch(/stale/i);
  }));
