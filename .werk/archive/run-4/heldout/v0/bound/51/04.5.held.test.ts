import { expect, test } from "bun:test";
import { withMap, werk } from "./bind-lib.ts";
import { both, realCard } from "./held-lib.ts";

test("04.5 retitle of a decided card is refused and names the proposal", () =>
  withMap(async (dir) => {
    await realCard(dir, "currency", "Currency is dollar");
    const d = await werk(dir, "decide", "currency", "--actor", "you");
    if (d.code !== 0) throw new Error(`the card cannot be decided: exit ${d.code}: ${both(d).trim()}`);
    const r = await werk(dir, "retitle", "currency", "Currency is euro");
    expect(r.code).toBe(1);
    expect(both(r)).toMatch(/proposal/);
    expect((await werk(dir, "show", "currency")).out).toContain("Currency is dollar");
  }));
