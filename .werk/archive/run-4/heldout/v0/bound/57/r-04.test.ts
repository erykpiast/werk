import { expect, test } from "bun:test";
import { both, decidedCard, ok, realCard, werk, withProject } from "./r-lib.ts";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

test("04.5 a retitle of a decided card is refused and names the proposal", () =>
  withProject(async (dir) => {
    await decidedCard(dir, "currency", "Currency is dollar");
    const r = await werk(dir, "retitle", "currency", "Currency is euro");
    expect(r.code).toBe(1);
    expect(both(r)).toMatch(/proposal/i);
    const shown = (await ok(dir, "show", "currency")).out;
    expect(shown).toContain("Currency is dollar");
    expect(shown).not.toContain("Currency is euro");
  }));

test("05.3 discarding a ghost card keeps a source that another card cites", () =>
  withProject(async (dir) => {
    await ok(dir, "add", "we-charge-per-seat", "--title", "We charge per seat");
    await ok(dir, "add", "invoice-seat-count", "--title", "The invoice shows the seat count");
    await ok(dir, "add", "pricing-survey", "--title", "Pricing survey", "--kind", "source");
    await ok(dir, "add", "churn-study", "--title", "Churn study", "--kind", "source");
    await ok(dir, "link", "we-charge-per-seat", "pricing-survey", "--type", "supported_by");
    await ok(dir, "link", "invoice-seat-count", "pricing-survey", "--type", "supported_by");
    await ok(dir, "link", "we-charge-per-seat", "churn-study", "--type", "supported_by");
    // The ghost excerpt is quoted from a hand-written chat log.
    mkdirSync(join(dir, ".werk", "chats"), { recursive: true });
    writeFileSync(join(dir, ".werk", "chats", "talk.jsonl"), `${JSON.stringify({ role: "user", text: "We should charge per seat." })}\n`);
    await ok(dir, "quote", "we-charge-per-seat", "talk", "--text", "charge per seat");

    await ok(dir, "discard", "we-charge-per-seat");
    expect((await werk(dir, "show", "we-charge-per-seat")).code).toBe(1);
    expect((await werk(dir, "show", "churn-study")).code).toBe(1);
    expect((await werk(dir, "show", "pricing-survey")).out.split("\n")[0]).toContain("[ghost]");
    const invoice = (await ok(dir, "show", "invoice-seat-count")).out;
    expect(invoice.split("\n")[0]).toContain("[ghost]");
    expect(invoice).toMatch(/parent: what/);

    await ok(dir, "accept", "invoice-seat-count", "--actor", "you");
    const accepted = (await ok(dir, "show", "invoice-seat-count")).out;
    expect(accepted.split("\n")[0]).not.toContain("ghost");
    expect((await ok(dir, "show", "pricing-survey")).out.split("\n")[0]).not.toContain("ghost");
    expect(accepted).toMatch(/supported_by -> pricing-survey\s*$/m);
    expect(accepted).not.toMatch(/held/);
  }));

void realCard;
