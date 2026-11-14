import { expect, test } from "bun:test";
import { withMap, werk } from "./bind-lib.ts";
import { both, realCard } from "./held-lib.ts";

test("04.2 links and moves that would repeat or break the tree are refused", () =>
  withMap(async (dir) => {
    await realCard(dir, "billing", "Billing");
    await realCard(dir, "seats", "Seats", "--parent", "billing");
    await realCard(dir, "seat-count", "Seat count", "--parent", "seats");
    const a = await werk(dir, "link", "seat-count", "billing", "--type", "depends_on", "--why", "It counts seats for billing.");
    expect(a.code).toBe(1);
    expect(both(a)).toMatch(/billing.*ancestor|ancestor.*seat-count/);
    expect(both(a)).toMatch(/refines|tree/);
    const b = await werk(dir, "link", "billing", "seats", "--type", "depends_on", "--why", "Billing uses the seat rule.");
    expect(b.code).toBe(1);
    expect(both(b)).toMatch(/seats.*descendant/);
    const c = await werk(dir, "link", "seats", "seats", "--type", "depends_on", "--why", "Itself.");
    expect(c.code).toBe(1);
    const billingBefore = (await werk(dir, "show", "billing")).out;
    const m = await werk(dir, "move", "billing", "--parent", "seat-count");
    expect(m.code).toBe(1);
    expect(both(m)).toMatch(/loop/);
    expect((await werk(dir, "show", "billing")).out).toBe(billingBefore);
    expect((await werk(dir, "show", "seat-count")).out).toContain("parent: seats");
  }));
