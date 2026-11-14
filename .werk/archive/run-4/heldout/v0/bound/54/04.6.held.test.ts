import { expect, test } from "bun:test";
import { withMap, werk } from "./bind-lib.ts";
import { both, realCard } from "./held-lib.ts";

test("04.6 open cards change with one event per call and waivers need a reason", () =>
  withMap(async (dir) => {
    await realCard(dir, "tax-rule", "Tax rule", "--why", "Tax must be clear", "--body", "Tax is shown.");
    const r = await werk(dir, "retitle", "tax-rule", "Tax is added at checkout");
    expect(r.code).toBe(0);
    expect((await werk(dir, "show", "tax-rule")).out).toContain("Tax is added at checkout");
    const e = await werk(dir, "edit", "tax-rule", "--body", "Tax shows as its own line.", "--who", "me");
    expect(e.code).toBe(1);
    expect(both(e)).toMatch(/one call/);
    const s = (await werk(dir, "show", "tax-rule")).out;
    expect(s).toContain("Tax is shown.");
    expect(s).not.toContain("who: me");
    const nb = await werk(dir, "edit", "tax-rule", "--no-basis");
    expect(nb.code).toBe(1);
    expect(both(nb)).toMatch(/--no-basis "/);
    const ok = await werk(dir, "edit", "tax-rule", "--no-basis", "Tax law is the only basis.");
    expect(ok.code).toBe(0);
    expect((await werk(dir, "show", "tax-rule")).out).toContain("Tax law is the only basis.");
  }));
