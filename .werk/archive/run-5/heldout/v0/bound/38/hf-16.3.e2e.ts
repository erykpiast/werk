// 16.3: a card added from the command line appears in every open page of that project only.
import { expect, test } from "@playwright/test";
import { addCards } from "./hf-lib.ts";
import { site } from "./hf-site.ts";

test("16.3 live add", async ({ browser }) => {
	const a = await site([{ id: "one" }], "alpha");
	try {
		const bp = (await import("./hf-lib.ts")).project("beta");
		addCards(bp, [{ id: "two" }]);
		// beta joins the same server: a second folder added to the running server.
		const token = (await (await fetch(`${a.s.url}/`)).text()).match(/<meta name="werk-token" content="([^"]*)"/)?.[1] ?? "";
		const added = await fetch(`${a.s.url}/projects`, { method: "POST", headers: { "x-werk-token": token, "content-type": "application/json" }, body: JSON.stringify({ path: bp.dir }) });
		const beta = (await added.json()) as { address: string };
		const ctx = await browser.newContext();
		const t1 = await ctx.newPage();
		const t2 = await ctx.newPage();
		const t3 = await ctx.newPage();
		await t1.goto(a.url);
		await t2.goto(a.url);
		await t3.goto(`${a.s.url}${beta.address}`);
		const reads: string[] = [];
		t3.on("request", (r) => reads.push(r.url()));
		const count = async () => Number((await t1.getByTestId("card-count").textContent())?.match(/\d+/)?.[0]);
		const before = await count();
		const r = a.p.werk("add", "fresh", "--title", "Fresh card");
		expect(r.code).toBe(0);
		await expect(t1.getByText("Fresh card").first()).toBeVisible({ timeout: 5000 });
		await expect(t2.getByText("Fresh card").first()).toBeVisible({ timeout: 5000 });
		await t1.getByRole("searchbox").fill("Fresh");
		await expect(t1.getByText("Fresh card").first()).toBeVisible();
		expect(await count()).toBe(before + 1);
		await expect(t3.getByText("Fresh card")).toHaveCount(0);
		expect(reads.filter((u) => /\/api\//.test(u))).toHaveLength(0);
	} finally {
		a.stop();
	}
});
