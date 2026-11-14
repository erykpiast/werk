import { expect, test } from "@playwright/test";
import { serveProjects } from "./bb-F-e2e-lib.ts";

test("16.2 unknown card address shows the not-found page", async ({ page }) => {
	const h = await serveProjects([{ name: "alpha", cards: [{ id: "known", title: "Known card", body: "body text" }] }]);
	try {
		const base = `http://127.0.0.1:${h.s.port}/p/alpha/`;
		// Control: the address of a real card shows a card page with its title and body.
		await page.goto(`${base}#/card/known`);
		await expect(page.getByText("body text")).toBeVisible({ timeout: 5000 });
		await page.goto(`${base}card/no-such-card`);
		await expect(page.getByText(/not found/i).first()).toBeVisible({ timeout: 5000 });
		await expect(page.getByText("no-such-card")).toHaveCount(0);
	} finally {
		await h.s.stop();
	}
});
