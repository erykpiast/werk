import { expect, test } from "@playwright/test";
import { card, multi } from "./fz-lib.ts";

test("20.2 the header counts leave out zeros and show rings for stale cards", async ({ page }) => {
	const m = await multi(["shop"]);
	try {
		// "open card" is the card the person opens: s is decided, with 3 decided, 3 open and 3 proto cards below it.
		// Reopening z, which d1 and d2 depend on, makes those two stale.
		card(m, "shop", "z", "Base decision", { decided: true });
		card(m, "shop", "s", "Subtree top", { parent: "what", decided: true });
		card(m, "shop", "d1", "Decided 1", { parent: "s", decided: true, deps: ["z"] });
		card(m, "shop", "d2", "Decided 2", { parent: "s", decided: true, deps: ["z"] });
		card(m, "shop", "d3", "Decided 3", { parent: "s", decided: true });
		for (const i of [1, 2, 3]) card(m, "shop", `o${i}`, `Open ${i}`, { parent: "s" });
		for (const i of [1, 2, 3]) card(m, "shop", `p${i}`, `Proto ${i}`, { parent: "s", status: "proto" });
		const re = m.werk("shop", "reopen", "z", "--reason", "invalidated", "--why", "changed");
		if (re.code !== 0) throw new Error(re.out);
		await page.goto(`${m.url}/p/shop/map/s`);
		const row = page.locator("header.hdr .hdr-row").nth(1);
		const strip = row.locator(".counts-strip");
		const item = (k: string) => strip.locator(`[data-count=${k}]`);
		await expect(item("total")).toHaveText("10");
		await expect.soft(item("open"), "3 open").toHaveText("3");
		await expect.soft(item("proto"), "3 proto").toHaveText("3");
		await expect.soft(item("decided"), "4 decided").toHaveText("4");
		await expect.soft(item("open").locator("[data-dot=open]")).toHaveCount(1);
		await expect.soft(item("proto").locator("[data-dot=proto]")).toHaveCount(1);
		await expect.soft(item("decided").locator("[data-dot=decided]")).toHaveCount(1);
		await expect.soft(item("stale"), "a ring with 2 for stale").toHaveText("2");
		await expect.soft(item("stale").locator("[data-ring=stale]")).toHaveCount(1);
		await expect.soft(item("postponed"), "no number for postponed").toHaveCount(0);
		expect.soft(await strip.locator("[data-count]").count(), "no zero items").toBe(5);
		await item("stale").hover();
		expect.soft(((await item("stale").getAttribute("title")) ?? "").length, "a title explains the number").toBeGreaterThan(0);
	} finally {
		m.cleanup();
	}
});
