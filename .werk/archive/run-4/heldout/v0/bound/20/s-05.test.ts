import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { withMap, werk } from "./bind-lib.ts";

const both = (r: { out: string; err: string }) => `${r.out}${r.err}`;
const must = async (what: string, p: Promise<{ out: string; err: string; code: number }>) => {
  const r = await p;
  if (r.code !== 0) throw new Error(`${what}: exit ${r.code}: ${both(r).trim()}`);
};
const head = async (dir: string, id: string) => (await werk(dir, "show", id)).out.split("\n")[0] ?? "";

test("05.3 discarding a ghost card keeps a source that another card cites", () =>
  withMap(async (dir) => {
    await must("add", werk(dir, "add", "seat", "--title", "We charge per seat"));
    await must("add", werk(dir, "add", "invoice", "--title", "The invoice shows the seat count"));
    await must("add", werk(dir, "add", "survey", "--title", "Pricing survey", "--kind", "source"));
    await must("add", werk(dir, "add", "churn", "--title", "Churn study", "--kind", "source"));
    for (const [from, to] of [["seat", "survey"], ["invoice", "survey"], ["seat", "churn"]] as const)
      await must("link", werk(dir, "link", from, to, "--type", "supported_by"));
    mkdirSync(join(dir, ".werk", "chats"), { recursive: true });
    writeFileSync(join(dir, ".werk", "chats", "talk.jsonl"), `${JSON.stringify({ role: "user", text: "We should charge per seat." })}\n`);
    await must("the agent cannot quote an excerpt", werk(dir, "quote", "seat", "talk", "--text", "charge per seat"));

    await must("discard", werk(dir, "discard", "seat"));
    expect((await werk(dir, "show", "seat")).code).toBe(1);
    expect((await werk(dir, "show", "churn")).code).toBe(1);
    expect(await head(dir, "survey")).toContain("ghost");
    expect(await head(dir, "invoice")).toContain("ghost");
    await must("accept", werk(dir, "accept", "invoice", "--actor", "you"));
    expect(await head(dir, "invoice")).not.toContain("ghost");
    expect(await head(dir, "survey")).not.toContain("ghost");
    const proof = (await werk(dir, "show", "invoice")).out.split("\n").find((l) => l.includes("supported_by -> survey")) ?? "";
    expect(proof).not.toBe("");
    expect(proof).not.toMatch(/held/);
  }));
