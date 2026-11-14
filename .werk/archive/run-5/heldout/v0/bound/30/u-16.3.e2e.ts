import { expect, test } from "@playwright/test";
import { site } from "./u-lib.ts";

test("16.3 a card added from the command line appears in every open page of that project only", async ({ browser }) => {
	test.setTimeout(60_000);
	const s = await site(["alpha", "beta"]);
	try {
		const ctx = await browser.newContext();
		const a1 = await ctx.newPage();
		const a2 = await ctx.newPage();
		const b1 = await ctx.newPage();
		await a1.goto(`${s.url}/p/alpha/`);
		await a2.goto(`${s.url}/p/alpha/`);
		await b1.goto(`${s.url}/p/beta/`);
		await expect(a1.locator('[data-column="what"]')).toBeVisible();
		await expect(a2.locator('[data-column="what"]')).toBeVisible();
		await expect(b1.locator('[data-column="what"]')).toBeVisible();
		await a1.waitForTimeout(500);
		const countOf = async () => {
			const t = await a1.locator("header").innerText();
			const m = t.match(/(\d+)\s+cards?\b/i);
			return m ? Number(m[1]) : undefined;
		};
		const before = await countOf();
		const betaReads: string[] = [];
		b1.on("request", (r) => {
			if (r.url().includes("/p/beta/")) betaReads.push(r.url());
		});
		const betaBefore = await b1.locator("body").innerText();
		s.card("alpha", "fresh-card", { title: "Fresh card" });
		await expect.soft(a1.getByText("Fresh card").first(), "alpha tab 1 shows Fresh card").toBeVisible({ timeout: 10_000 });
		await expect.soft(a2.getByText("Fresh card").first(), "alpha tab 2 shows Fresh card").toBeVisible({ timeout: 10_000 });
		const search = a1.getByRole("searchbox").or(a1.getByPlaceholder(/search/i)).first();
		await expect.soft(search, "the header has a search box").toBeVisible({ timeout: 1000 });
		if (await search.isVisible()) {
			await search.fill("Fresh");
			await expect.soft(a1.getByText("Fresh card").first(), "search finds Fresh card").toBeVisible();
		}
		const after = await countOf();
		expect.soft(before !== undefined && after === (before ?? 0) + 1, `the header count goes up by one (${before} -> ${after})`).toBe(true);
		expect.soft(await b1.locator("body").innerText(), "beta tab does not change").toBe(betaBefore);
		expect.soft(betaReads, "beta tab does not read the map again").toEqual([]);
	} finally {
		s.cleanup();
	}
});
