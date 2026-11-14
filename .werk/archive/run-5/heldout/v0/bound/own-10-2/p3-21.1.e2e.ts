import { expect, test } from "@playwright/test";
import { boot } from "./p3-lib.ts";

test("the person accepts a ghost card with one click", async ({ page }) => {
	const s = await boot({
		setup: ({ werk }) => {
			werk(
				"add",
				"pipeline",
				"--title",
				"Pipeline",
				"--why",
				"The flow.",
				"--who",
				"me",
			);
			werk("accept", "pipeline", "--actor", "you");
			werk(
				"add",
				"queue",
				"--title",
				"Use a queue",
				"--why",
				"Decouples steps.",
				"--parent",
				"pipeline",
				"--who",
				"me",
			);
			werk(
				"add",
				"polling",
				"--kind",
				"option",
				"--title",
				"Polling",
				"--why",
				"Simple loop.",
			);
			werk("link", "polling", "queue", "--type", "alternative_to");
		},
	});
	try {
		const at = `${s.url}/p/${s.name}/map/queue`;
		await page.goto(at);
		const hero = page.locator("[data-hero]");
		await expect(
			hero.getByRole("heading", { name: "Use a queue" }),
		).toBeVisible();
		await expect(hero).toHaveAttribute("data-ghost", "");
		await expect(hero.locator("[data-accept]")).toBeVisible();
		await expect(hero.locator("[data-remove-open]")).toHaveCount(0);
		const option = page.locator('[data-tile="polling"]');
		await expect(option).toHaveAttribute("data-ghost", "");

		await hero.locator("[data-accept]").click();

		const check = async () => {
			await expect(hero).not.toHaveAttribute("data-ghost", "");
			await expect(hero.locator("[data-accept]")).toHaveCount(0);
			await expect(hero.locator("[data-remove-open]")).toBeVisible();
			await expect(page.locator('[data-tile="polling"]')).toBeVisible();
			await expect(page.locator('[data-tile="polling"]')).not.toHaveAttribute(
				"data-ghost",
				"",
			);
		};
		await check();
		await page.goto(`${s.url}/p/${s.name}/map/pipeline`);
		const tile = page.locator('[data-tile="queue"]');
		await expect(tile).toContainText("Use a queue");
		await expect(tile).not.toHaveAttribute("data-ghost", "");
		await page.goto(at);
		await page.reload();
		await check();
	} finally {
		await s.stop();
		s.remove();
	}
});
