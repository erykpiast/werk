import { expect, test } from "bun:test";
import { both, decided, ok, werk, withMap } from "./b3-lib.ts";

// The person removes an option of a card by taking its alternative_to link out of the map (werk unlink).
test("07.3 the last option of a decided card cannot be removed, but a replacement lets it go", () =>
  withMap(async (dir) => {
    await decided(dir, "pricing", "Pricing", "Charge per seat.", "Charge per seat");
    const remove = (id: string) => werk(dir, "unlink", id, "pricing", "--type", "alternative_to");
    const r = await remove("pricing:opt0");
    expect(r.code, both(r)).toBe(1);
    expect(both(r)).toMatch(/no option/);
    const shown = await werk(dir, "show", "pricing");
    expect(shown.out).toContain("alternative_to");
    await ok(dir, "add", "pricing:opt1", "--kind", "option", "--title", "Charge per account");
    await ok(dir, "link", "pricing:opt1", "pricing", "--type", "alternative_to");
    await ok(dir, "accept", "pricing:opt1", "--actor", "you");
    const first = await remove("pricing:opt0");
    expect(first.code, both(first)).toBe(0);
    const after = await werk(dir, "show", "pricing");
    expect(after.out.split("\n")[0]).toContain("[decided]");
    expect(both(after)).not.toMatch(/stale/i);
  }));
