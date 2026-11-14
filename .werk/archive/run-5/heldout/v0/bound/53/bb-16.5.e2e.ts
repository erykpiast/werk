import { expect, test } from "@playwright/test";
import { serveProjects } from "./bb-F-e2e-lib.ts";

test("16.5 a ghost card is absent from the header", async ({ page }) => {
	const h = await serveProjects([
		{ name: "alpha", cards: [{ id: "visible", title: "Visible card" }, { id: "ghost", title: "Ghost card", ghost: true }] },
	]);
	try {
		await page.goto(h.base("alpha"));
		const search = page.getByRole("searchbox");
		await search.fill("card", { timeout: 5000 });
		const results = page.getByRole("listbox");
		await expect(results.getByText("Visible card")).toBeVisible({ timeout: 3000 });
		await expect(results.getByText("Ghost card")).toHaveCount(0);
		const count = await page.getByTestId("card-count").innerText();
		// Real cards: what, how, Visible card. A ghost would make it one more.
		expect(Number(count.replace(/\D/g, ""))).toBe(3);
	} finally {
		h.s.stop();
	}
});
