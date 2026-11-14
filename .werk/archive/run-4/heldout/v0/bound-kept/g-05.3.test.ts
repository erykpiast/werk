import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addProject, both, card, ok, werk, withHome, withMap, withServer, withTab } from "./g-lib.ts";

test("05.3 discarding a ghost card keeps a source that another card cites", () =>
  withMap(async (dir) => {
    await card(dir, "we-charge-per-seat", "We charge per seat");
    await card(dir, "invoice-seat-count", "The invoice shows the seat count");
    await card(dir, "pricing-survey", "Pricing survey", "--kind", "source");
    await card(dir, "churn-study", "Churn study", "--kind", "source");
    await ok(dir, "link", "we-charge-per-seat", "pricing-survey", "--type", "supported_by");
    await ok(dir, "link", "invoice-seat-count", "pricing-survey", "--type", "supported_by");
    await ok(dir, "link", "we-charge-per-seat", "churn-study", "--type", "supported_by");
    // The ghost excerpt: the agent quotes exact words from a hand-written chat log.
    mkdirSync(join(dir, ".werk", "chats"), { recursive: true });
    writeFileSync(join(dir, ".werk", "chats", "talk.jsonl"), `${JSON.stringify({ role: "user", text: "We should charge per seat." })}\n`);
    await ok(dir, "quote", "we-charge-per-seat", "talk", "--text", "charge per seat");

    await ok(dir, "discard", "we-charge-per-seat");
    expect((await werk(dir, "show", "we-charge-per-seat")).code).toBe(1);
    expect((await werk(dir, "show", "churn-study")).code).toBe(1);
    expect((await werk(dir, "show", "pricing-survey")).out).toContain("[ghost]");
    const invoice = (await werk(dir, "show", "invoice-seat-count")).out;
    expect(invoice).toContain("[ghost]");
    expect(invoice).toContain("parent: what");

    await ok(dir, "accept", "invoice-seat-count", "--actor", "you");
    for (const id of ["invoice-seat-count", "pricing-survey"]) expect((await werk(dir, "show", id)).out.split("\n")[0]).not.toContain("ghost");
    expect(both(await werk(dir, "show", "invoice-seat-count"))).toContain("pricing-survey");
    // The page of the card shows the survey as proof.
    await withHome((home) =>
      withServer(dir, home.env, async (s) => {
        const address = await addProject(s.url, home, dir, "p");
        await withTab(address, async (page) => {
          await page.getByText("The invoice shows the seat count").first().click({ timeout: 3000 });
          await page.getByText("Pricing survey").first().waitFor({ timeout: 3000 });
        });
      }),
    );
  }));
