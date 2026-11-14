import { expect, test } from "@playwright/test";
import { multi } from "./fz-lib.ts";

test("16.3 a card added from the command line appears in every open page of that project only", async ({ browser }) => {
	const m = await multi(["alpha", "beta"]);
	try {
		const ctx = await browser.newContext();
		const [a1, a2, b1] = [await ctx.newPage(), await ctx.newPage(), await ctx.newPage()];
		const betaReads: string[] = [];
		b1.on("request", (r) => {
			if (r.url().includes("/p/beta/api/")) betaReads.push(r.url());
		});
		await a1.goto(`${m.url}/p/alpha/map`);
		await a2.goto(`${m.url}/p/alpha/map`);
		await b1.goto(`${m.url}/p/beta/map`);
		const total = (p: typeof a1) => p.locator(".counts-strip [data-count=total]");
		await expect(total(a1)).toBeVisible();
		const before = Number((await total(a1).innerText()).trim());
		expect(before).toBeGreaterThan(0);
		await a1.waitForTimeout(500);
		betaReads.length = 0;
		// the person's `werk add` proposes the card; the person accepts it, as the map only counts real cards
		const add = m.werk("alpha", "add", "fresh-card", "--title", "Fresh card");
		expect(add.code, add.out).toBe(0);
		const acc = m.werk("alpha", "accept", "fresh-card", "--actor", "you");
		expect(acc.code, acc.out).toBe(0);
		await expect.soft(a1.getByText("Fresh card").first(), "alpha tab 1 shows Fresh card").toBeVisible({ timeout: 5000 });
		await expect.soft(a2.getByText("Fresh card").first(), "alpha tab 2 shows Fresh card").toBeVisible({ timeout: 5000 });
		await expect.soft(total(a1), "count of alpha tab 1 goes up by one").toHaveText(String(before + 1), { timeout: 5000 });
		await expect.soft(total(a2), "count of alpha tab 2 goes up by one").toHaveText(String(before + 1), { timeout: 5000 });
		await a1.getByRole("searchbox", { name: "Search" }).fill("fresh");
		await expect.soft(a1.locator(".search-results [data-result=fresh-card]"), "the search finds Fresh card").toBeVisible();
		expect.soft(await b1.locator("body").innerText(), "beta tab does not show the card").not.toContain("Fresh card");
		expect.soft(betaReads, "beta tab did not read the map again").toEqual([]);
	} finally {
		m.cleanup();
	}
});
