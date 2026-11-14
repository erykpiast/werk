import { expect, test } from "@playwright/test";
import { multi } from "./hd-lib-H.ts";

test("16.3 a card added from the command line appears in every open page of that project only", async ({ browser }) => {
	const m = await multi(["alpha", "beta"]);
	try {
		const ctx = await browser.newContext();
		const a1 = await ctx.newPage();
		const a2 = await ctx.newPage();
		const b1 = await ctx.newPage();
		const betaReads: string[] = [];
		b1.on("request", (r) => {
			if (r.url().includes("/p/beta/api/")) betaReads.push(r.url());
		});
		await a1.goto(`${m.url}/p/alpha/`);
		await a2.goto(`${m.url}/p/alpha/`);
		await b1.goto(`${m.url}/p/beta/`);
		await a1.waitForTimeout(500);
		betaReads.length = 0;
		const add = m.werk("alpha", "add", "fresh-card", "--title", "Fresh card", "--actor", "you");
		expect(add.code, add.out).toBe(0);
		const acc = m.werk("alpha", "accept", "fresh-card", "--actor", "you");
		expect(acc.code, acc.out).toBe(0);
		await expect.soft(a1.getByText("Fresh card").first(), "alpha tab 1 shows Fresh card").toBeVisible({ timeout: 5000 });
		await expect.soft(a2.getByText("Fresh card").first(), "alpha tab 2 shows Fresh card").toBeVisible({ timeout: 1000 });
		const search = a1.getByRole("searchbox").or(a1.getByPlaceholder(/search/i));
		await expect.soft(search.first(), "the header has a search box").toBeVisible({ timeout: 1000 });
		await expect.soft(a1.getByTestId("card-count").or(a1.getByText(/\b\d+\s+cards?\b/i)).first(), "the header shows a count of cards").toBeVisible({ timeout: 1000 });
		expect.soft(await b1.locator("body").innerText(), "beta tab does not show the card").not.toContain("Fresh card");
		expect.soft(betaReads, "beta tab did not read the map again").toEqual([]);
	} finally {
		m.cleanup();
	}
});
