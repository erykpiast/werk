import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { addProject, both, ok, werk, withHome, withMap, withServer, withTab } from "./z-lib.ts";

test("05.3 discarding a ghost card keeps a source that another card cites", () =>
  withMap((dir) =>
    withHome(async (home) => {
      await ok(dir, "add", "we-charge-per-seat", "--title", "We charge per seat");
      await ok(dir, "add", "invoice-seat-count", "--title", "The invoice shows the seat count");
      await ok(dir, "add", "pricing-survey", "--title", "Pricing survey", "--kind", "source");
      await ok(dir, "add", "churn-study", "--title", "Churn study", "--kind", "source");
      await ok(dir, "link", "we-charge-per-seat", "pricing-survey", "--type", "supported_by");
      await ok(dir, "link", "invoice-seat-count", "pricing-survey", "--type", "supported_by");
      await ok(dir, "link", "we-charge-per-seat", "churn-study", "--type", "supported_by");
      // The ghost excerpt: the agent quotes exact words from a hand-written chat log for the card.
      mkdirSync(join(dir, ".werk", "chats"), { recursive: true });
      writeFileSync(join(dir, ".werk", "chats", "talk.jsonl"), `${JSON.stringify({ role: "user", text: "We should charge per seat." })}\n`);
      const quoted = await werk(dir, "quote", "we-charge-per-seat", "talk", "--text", "charge per seat");
      expect(quoted.code, `the agent cannot quote an excerpt: ${both(quoted).trim()}`).toBe(0);

      await ok(dir, "discard", "we-charge-per-seat");
      expect((await werk(dir, "show", "we-charge-per-seat")).code).toBe(1);
      expect((await werk(dir, "show", "churn-study")).code).toBe(1);
      expect((await werk(dir, "show", "pricing-survey")).out).toContain("[ghost]");
      const second = (await werk(dir, "show", "invoice-seat-count")).out;
      expect(second).toContain("[ghost]");
      expect(second).toContain("parent: what");
      await ok(dir, "accept", "invoice-seat-count", "--actor", "you");
      expect((await werk(dir, "show", "invoice-seat-count")).out.split("\n")[0]).not.toContain("ghost");
      expect((await werk(dir, "show", "pricing-survey")).out.split("\n")[0]).not.toContain("ghost");
      // The page of the card shows the survey as proof.
      await withServer(dir, home.env, async (s) => {
        const address = await addProject(s.url, home, dir, basename(dir));
        await withTab(address, async (page) => {
          await page.getByText("The invoice shows the seat count").first().click({ timeout: 3000 });
          await page.getByText("Pricing survey").first().waitFor({ timeout: 3000 });
          await page.getByText(/proof/i).first().waitFor({ timeout: 3000 });
        });
      });
    }),
  ));
