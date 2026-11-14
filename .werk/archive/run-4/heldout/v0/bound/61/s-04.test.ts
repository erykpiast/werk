import { expect, test } from "bun:test";
import { withMap, werk } from "./bind-lib.ts";

const both = (r: { out: string; err: string }) => `${r.out}${r.err}`;
const must = async (what: string, p: Promise<{ out: string; err: string; code: number }>) => {
  const r = await p;
  if (r.code !== 0) throw new Error(`${what}: exit ${r.code}: ${both(r).trim()}`);
};

test("04.5 retitle of a decided card is refused and names the proposal", () =>
  withMap(async (dir) => {
    await must("add", werk(dir, "add", "currency", "--title", "Currency is dollar"));
    await must("accept", werk(dir, "accept", "currency", "--actor", "you"));
    // The card has to be decided by the operation that checks the contract.
    await must("the card cannot be decided", werk(dir, "status", "currency", "decided", "--actor", "you"));
    const r = await werk(dir, "retitle", "currency", "Currency is euro");
    expect(r.code).toBe(1);
    expect(both(r)).toMatch(/propos/i);
    expect((await werk(dir, "show", "currency")).out).toContain("Currency is dollar");
  }));
