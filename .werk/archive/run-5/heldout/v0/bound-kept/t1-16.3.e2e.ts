import { expect, test } from "@playwright/test";
import { site } from "./t1-lib18.ts";

test("16.3 a card added from the command line appears in every open page of that project only", async ({ browser }) => {
	const s = await site({ alpha: [{ id: "first", title: "First" }], beta: [{ id: "other", title: "Other" }] });
	try {
		const ctx = await browser.newContext();
		const a1 = await ctx.newPage();
		const a2 = await ctx.newPage();
		const b1 = await ctx.newPage();
		const betaReads: string[] = [];
		b1.on("request", (r) => {
			if (r.url().includes("/p/beta/api/")) betaReads.push(r.url());
		});
		await a1.goto(`${s.url}/p/alpha/`);
		await a2.goto(`${s.url}/p/alpha/`);
		await b1.goto(`${s.url}/p/beta/`);
		await expect.soft(a1.getByText("First").first(), "the map of alpha shows First").toBeVisible({ timeout: 3000 });
		const countText = async () => (await a1.getByTestId("card-count").or(a1.getByText(/\b\d+\s+cards?\b/i)).first().innerText({ timeout: 1000 }).catch(() => ""));
		const before = Number((await countText()).match(/\d+/)?.[0] ?? Number.NaN);
		betaReads.length = 0;
		expect(s.werk("alpha", "add", "fresh-card", "--title", "Fresh card", "--actor", "you").code).toBe(0);
		expect(s.werk("alpha", "accept", "fresh-card", "--actor", "you").code).toBe(0);
		await expect.soft(a1.getByText("Fresh card").first(), "alpha tab 1 shows Fresh card").toBeVisible({ timeout: 5000 });
		await expect.soft(a2.getByText("Fresh card").first(), "alpha tab 2 shows Fresh card").toBeVisible({ timeout: 1000 });
		const search = a1.getByRole("searchbox").or(a1.getByPlaceholder(/search/i)).first();
		await search.fill("Fresh", { timeout: 1000 }).catch(() => {});
		await expect.soft(a1.getByRole("searchbox").or(a1.getByPlaceholder(/search/i)).first(), "the header has a search box").toBeVisible({ timeout: 500 });
		await expect.soft(a1.getByRole("option", { name: /Fresh card/ }).or(a1.getByRole("listitem").filter({ hasText: "Fresh card" })).first(), "the header search finds Fresh card").toBeVisible({ timeout: 1000 });
		expect.soft(Number((await countText()).match(/\d+/)?.[0] ?? Number.NaN), "the header count goes up by one").toBe(before + 1);
		expect.soft(await b1.locator("body").innerText(), "the beta tab does not show the card").not.toContain("Fresh card");
		expect.soft(betaReads, "the beta tab does not read the map again").toEqual([]);
	} finally {
		await s.stop();
	}
});
