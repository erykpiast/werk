import { expect, test } from "@playwright/test";
import { headerCount, searchBox, site } from "./gk-lib.ts";

test("16.3 a card added from the command line appears in every open page of that project only", async ({ browser }) => {
	const s = await site(["alpha", "beta"], () => {});
	try {
		const ctx = await browser.newContext();
		const a1 = await ctx.newPage();
		const a2 = await ctx.newPage();
		const b1 = await ctx.newPage();
		const betaReads: string[] = [];
		b1.on("request", (r) => {
			if (r.url().includes("/p/beta/")) betaReads.push(r.url());
		});
		for (const [pg, name] of [[a1, "alpha"], [a2, "alpha"], [b1, "beta"]] as const) {
			await pg.goto(`${s.url}/p/${name}/map`);
			await expect(pg.locator("main")).not.toBeEmpty();
		}
		await a1.waitForTimeout(500);
		const before = await headerCount(a1);
		betaReads.length = 0;
		const alpha = s.projects.alpha!;
		const add = alpha.werk("add", "fresh-card", "--title", "Fresh card");
		expect(add.code, add.out).toBe(0);
		// a card on the map is real: the person accepts the proposal
		const acc = alpha.werk("accept", "fresh-card", "--actor", "you");
		expect(acc.code, acc.out).toBe(0);
		await expect.soft(a1.getByText("Fresh card").first(), "alpha tab 1 shows Fresh card").toBeVisible();
		await expect.soft(a2.getByText("Fresh card").first(), "alpha tab 2 shows Fresh card").toBeVisible();
		const box = searchBox(a1);
		await expect.soft(box, "the header has a search box").toBeVisible({ timeout: 2000 });
		if (await box.count()) {
			await box.fill("Fresh");
			await expect.soft(a1.locator("header, [role=listbox], [role=list]").getByText("Fresh card").first(), "the search finds Fresh card").toBeVisible({ timeout: 3000 });
		}
		const after = await headerCount(a1);
		expect.soft(before, "the header shows a count of cards").toBeDefined();
		expect.soft(after, "the count goes up by one").toBe((before ?? -10) + 1);
		expect.soft(await b1.locator("body").innerText(), "beta tab does not show the card").not.toContain("Fresh card");
		expect.soft(betaReads, "beta tab does not read the map again").toEqual([]);
	} finally {
		s.stop();
	}
});
