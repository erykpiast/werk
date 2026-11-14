import { expect, test } from "@playwright/test";
import { decide } from "./v5-lib.ts";
import { site } from "./v5-site.ts";

test("21.2 a pending change to a decided card shows as one inline diff and the person accepts it", async ({
	page,
}) => {
	const s = await site(
		[
			{
				id: "retry",
				title: "Retry policy",
				body: "Retry three times.",
				parent: "what",
			},
		],
		(p) => {
			p.must("edit", "retry", "--who", "you", "--actor", "you");
			decide(p, "retry");
			p.must(
				"propose",
				"retry",
				"--ops",
				JSON.stringify([
					{
						tag: "elaborated",
						old: "Retry three times.",
						new: "Retry five times.",
					},
				]),
			);
		},
	);
	try {
		await page.goto(s.page("retry"));
		const hero = page.locator("[data-hero]");
		await expect(
			hero.getByRole("heading", { name: "Retry policy" }),
		).toBeVisible();
		const accept = hero.locator("[data-accept]");
		await expect(accept, "✓ shows on the card").toBeVisible();
		await expect(accept).toHaveText("✓");
		const hb = await hero.boundingBox();
		const ab = await accept.boundingBox();
		expect(
			hb &&
				ab &&
				ab.x + ab.width > hb.x + hb.width / 2 &&
				ab.y < hb.y + hb.height / 2,
			"✓ sits in the top right of the card",
		).toBeTruthy();
		await expect(
			hero.locator("[data-diff-body]"),
			"one diff inside the card",
		).toHaveCount(1);
		await expect(hero.locator("del"), "the removed word is marked").toHaveText(
			"three",
		);
		await expect(hero.locator("ins"), "the added word is marked").toHaveText(
			"five",
		);
		await expect(
			page.getByRole("button", { name: /discard/i }),
			"no discard button",
		).toHaveCount(0);
		await expect(page.getByText(/discard/i)).toHaveCount(0);
		await accept.click();
		await expect(hero.locator(".body")).toHaveText("Retry five times.");
		await expect(
			hero.locator("[data-diff-body]"),
			"no diff after the accept",
		).toHaveCount(0);
		await expect(hero.locator("ins, del")).toHaveCount(0);
		await expect(
			hero.locator("[data-accept]"),
			"no ✓ after the accept",
		).toHaveCount(0);
	} finally {
		s.stop();
	}
});
