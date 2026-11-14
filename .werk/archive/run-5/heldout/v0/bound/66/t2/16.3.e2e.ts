import { expect, test } from "@playwright/test";
import { addToServer, newHome, Proj, serve } from "./lib-F.ts";

test("a card added from the command line appears in every open page of that project only", async ({ browser }) => {
	const home = newHome();
	const a = new Proj(home, "alpha");
	const b = new Proj(home, "beta");
	a.card({ id: "first", title: "First" });
	b.card({ id: "bfirst", title: "Beta first" });
	const s = await serve(a);
	try {
		expect(addToServer(b).code).toBe(0);
		const ctx = await browser.newContext();
		const a1 = await ctx.newPage();
		const a2 = await ctx.newPage();
		const b1 = await ctx.newPage();
		const reads: string[] = [];
		b1.on("request", (r) => {
			if (/\/api\//.test(r.url())) reads.push(r.url());
		});
		await a1.goto(a.mapUrl(s.url));
		await a2.goto(a.mapUrl(s.url));
		await b1.goto(b.mapUrl(s.url));
		const count = (pg: typeof a1) => pg.getByTestId("card-count").or(pg.locator("header").getByText(/\d+\s+cards?/i)).first();
		await expect(count(a1)).toBeVisible();
		const before = Number(((await count(a1).textContent()) ?? "").match(/\d+/)?.[0]);
		const beta = await b1.content();
		const readsBefore = reads.length;
		a.card({ id: "fresh", title: "Fresh card" });
		await expect(a1.getByText("Fresh card").first()).toBeVisible();
		await expect(a2.getByText("Fresh card").first()).toBeVisible();
		const search = a1.getByRole("searchbox").or(a1.getByPlaceholder(/search/i)).first();
		await search.fill("Fresh");
		await expect(a1.getByText("Fresh card").first()).toBeVisible();
		await expect(count(a1)).toContainText(String(before + 1));
		await expect(b1.getByText("Fresh card")).toHaveCount(0);
		expect(await b1.content()).toBe(beta);
		expect(reads.length).toBe(readsBefore);
	} finally {
		await s.stop();
	}
});
