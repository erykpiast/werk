import { expect, test } from "@playwright/test";
import { serveProjects } from "./bb-F-e2e-lib.ts";

test("16.3 a card added from the command line appears in every open page of that project only", async ({ browser }) => {
	const h = await serveProjects([
		{ name: "alpha", cards: [{ id: "first", title: "First card" }] },
		{ name: "beta", cards: [{ id: "other", title: "Other card" }] },
	]);
	try {
		const ctx = await browser.newContext();
		const a1 = await ctx.newPage();
		const a2 = await ctx.newPage();
		const b = await ctx.newPage();
		const reads: string[] = [];
		b.on("request", (r) => { if (/\/api\//.test(r.url())) reads.push(r.url()); });
		await a1.goto(h.base("alpha"));
		await a2.goto(h.base("alpha"));
		await b.goto(h.base("beta"));
		await expect(a1.getByText("First card").first()).toBeVisible({ timeout: 5000 });
		await expect(b.getByText("Other card").first()).toBeVisible({ timeout: 5000 });
		const countBefore = await a1.getByTestId("card-count").innerText({ timeout: 3000 });
		const betaReadsBefore = reads.length;
		const betaHtml = await b.content();
		const r = h.werk("alpha", "add", "fresh", "--title", "Fresh card");
		expect(r.code).toBe(0);
		await expect(a1.getByText("Fresh card").first()).toBeVisible({ timeout: 5000 });
		await expect(a2.getByText("Fresh card").first()).toBeVisible({ timeout: 5000 });
		const search = a1.getByRole("searchbox");
		await search.fill("Fresh");
		await expect(a1.getByText("Fresh card").first()).toBeVisible();
		const countAfter = await a1.getByTestId("card-count").innerText();
		expect(Number(countAfter.replace(/\D/g, ""))).toBe(Number(countBefore.replace(/\D/g, "")) + 1);
		await b.waitForTimeout(1000);
		expect(await b.content()).toBe(betaHtml);
		expect(reads.length).toBe(betaReadsBefore);
	} finally {
		h.s.stop();
	}
});
