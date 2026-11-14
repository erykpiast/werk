import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { werk } from "./x-lib.ts";

const both = (r: { out: string; err: string }) => `${r.out}${r.err}`;
const ok = async (dir: string, ...args: string[]) => {
  const r = await werk(dir, ...args);
  if (r.code !== 0) throw new Error(`werk ${args.join(" ")} failed: exit ${r.code}: ${both(r).trim()}`);
  return r;
};

test("05.3 discarding a ghost card keeps a source that another card cites", async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-b05-")));
  try {
    Bun.spawnSync(["git", "init", "--quiet"], { cwd: dir });
    mkdirSync(join(dir, ".werk"));
    await ok(dir, "add", "we-charge-per-seat", "--title", "We charge per seat");
    await ok(dir, "add", "invoice-seat-count", "--title", "The invoice shows the seat count");
    await ok(dir, "add", "pricing-survey", "--title", "Pricing survey", "--kind", "source");
    await ok(dir, "add", "churn-study", "--title", "Churn study", "--kind", "source");
    await ok(dir, "link", "we-charge-per-seat", "pricing-survey", "--type", "supported_by");
    await ok(dir, "link", "invoice-seat-count", "pricing-survey", "--type", "supported_by");
    await ok(dir, "link", "we-charge-per-seat", "churn-study", "--type", "supported_by");
    // The ghost excerpt: quoted from a hand-written chat log.
    mkdirSync(join(dir, ".werk", "chats"), { recursive: true });
    writeFileSync(join(dir, ".werk", "chats", "talk.jsonl"), `${JSON.stringify({ role: "user", text: "We should charge per seat." })}\n`);
    await ok(dir, "quote", "we-charge-per-seat", "talk", "--text", "charge per seat");

    await ok(dir, "discard", "we-charge-per-seat");
    expect((await werk(dir, "show", "we-charge-per-seat")).code).toBe(1);
    expect((await werk(dir, "show", "churn-study")).code).toBe(1);
    expect((await werk(dir, "show", "pricing-survey")).out).toContain("[ghost]");
    expect((await werk(dir, "show", "invoice-seat-count")).out).toContain("[ghost]");
    await ok(dir, "accept", "invoice-seat-count", "--actor", "you");
    expect((await werk(dir, "show", "invoice-seat-count")).out.split("\n")[0]).not.toContain("ghost");
    expect((await werk(dir, "show", "pricing-survey")).out.split("\n")[0]).not.toContain("ghost");
    const proof = (await werk(dir, "show", "invoice-seat-count")).out.split("\n").find((l) => l.includes("supported_by -> pricing-survey")) ?? "";
    expect(proof).not.toBe("");
    expect(proof).not.toMatch(/held/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
