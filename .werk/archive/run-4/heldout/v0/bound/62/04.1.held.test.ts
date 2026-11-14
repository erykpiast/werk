import { expect, test } from "bun:test";
import { withMap, werk } from "./bind-lib.ts";
import { both, realCard } from "./held-lib.ts";

test("04.1 a dependency needs a reason, and the reason shows under the link", () =>
  withMap(async (dir) => {
    await realCard(dir, "pricing", "Pricing");
    await realCard(dir, "invoice", "Invoice");
    const none = await werk(dir, "link", "invoice", "pricing", "--type", "depends_on");
    expect(none.code).toBe(1);
    expect(both(none)).toMatch(/depends_on link needs a reason/);
    const why1 = "The invoice shows the seat price that pricing defines.";
    const ok = await werk(dir, "link", "invoice", "pricing", "--type", "depends_on", "--why", why1);
    expect(ok.code).toBe(0);
    const show = (await werk(dir, "show", "invoice")).out.split("\n");
    const i = show.findIndex((l) => l.includes("depends_on") && l.includes("pricing"));
    expect(i).toBeGreaterThan(-1);
    expect(show[i + 1]).toContain(why1);
    const why2 = "The invoice takes the seat price from pricing.";
    const again = await werk(dir, "link", "invoice", "pricing", "--type", "depends_on", "--why", why2);
    expect(again.code).toBe(0);
    const out = (await werk(dir, "show", "invoice")).out;
    expect(out).toContain(why2);
    expect(out).not.toContain(why1);
    expect(out.match(/depends_on -> pricing/g)?.length).toBe(1);
  }));
