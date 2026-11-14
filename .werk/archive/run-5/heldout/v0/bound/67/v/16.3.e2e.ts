import { expect, test } from "@playwright/test";
import { card, project, serve, werk } from "./lib-g7.ts";
import { TOKEN_HEADER, tokenFromPage } from "../../src/server/trust.ts";

test("16.3 a card added from the command line appears in every open page of that project only", async ({ browser }) => {
	const a = await serve();
	try {
		const bDir = project();
		const reg = await fetch(`${a.base}/`);
		const token = tokenFromPage(await reg.text()) ?? "";
		const add = await fetch(`${a.base}/projects`, {
			method: "POST",
			headers: { "content-type": "application/json", [TOKEN_HEADER]: token },
			body: JSON.stringify({ path: bDir.dir }),
		});
		expect(add.ok, await add.clone().text()).toBe(true);
		const bUrl = `${a.base}${((await add.json()) as { address: string }).address}`;
		card(a.p, "seed", "Seed card");
		const ctx = await browser.newContext();
		const a1 = await ctx.newPage();
		const a2 = await ctx.newPage();
		const b1 = await ctx.newPage();
		let bReads = 0;
		b1.on("request", (r) => {
			if (r.url().includes("/api/")) bReads++;
		});
		await a1.goto(a.url);
		await a2.goto(a.url);
		await b1.goto(bUrl);
		await expect(a1.getByText("Seed card").first()).toBeVisible({ timeout: 5000 });
		const before = bReads;
		card(a.p, "fresh", "Fresh card");
		await expect(a1.getByText("Fresh card").first()).toBeVisible({ timeout: 5000 });
		await expect(a2.getByText("Fresh card").first()).toBeVisible({ timeout: 5000 });
		await a1.getByRole("searchbox").fill("Fresh");
		await expect(a1.getByText("Fresh card").first()).toBeVisible();
		await expect(b1.getByText("Fresh card")).toHaveCount(0);
		expect(bReads).toBe(before);
	} finally {
		a.stop();
	}
});
