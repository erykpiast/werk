import { expect, test } from "@playwright/test";
import { planned } from "./v5-lib.ts";
import { site } from "./v5-site.ts";

const LONG =
	"Import ticket files from the plan folder and skip every file that already sits on the board with the same number and the same words";

test("33.5 a long title takes two lines on the card and shows in full in the drawer", async ({
	page,
}) => {
	expect(LONG.length).toBeGreaterThan(120);
	const s = await site();
	try {
		s.p.board(
			planned("demo/03", "Ticket three"),
			planned("demo/04", LONG),
			planned("demo/05", "Short"),
		);
		await page.goto(`${s.url}/p/${s.p.name}/board`);
		const title = page.locator('[data-ticket="demo/04"] .ticket-title');
		await expect(title).toBeVisible();
		const metrics = await title.evaluate((el) => {
			const css = getComputedStyle(el);
			const line =
				Number.parseFloat(css.lineHeight) ||
				Number.parseFloat(css.fontSize) * 1.2;
			const r = el.getBoundingClientRect();
			return {
				lines: Math.round(r.height / line),
				clamp: css.webkitLineClamp,
				overflow: css.overflow,
				clipped: el.scrollHeight > el.clientHeight,
			};
		});
		expect(
			metrics.lines,
			"the title shows on at most two lines",
		).toBeLessThanOrEqual(2);
		expect(
			metrics.clamp,
			"the second line ends with an ellipsis (line clamp of two)",
		).toBe("2");
		expect(metrics.overflow).toBe("hidden");
		expect(metrics.clipped, "the long title is cut").toBe(true);
		const tall = (await page.locator('[data-ticket="demo/04"]').boundingBox())
			?.height;
		const small = (await page.locator('[data-ticket="demo/05"]').boundingBox())
			?.height;
		expect(
			tall,
			"the card has the same size as a card with a short title",
		).toBe(small);
		await title.hover();
		await expect(title, "the full title shows on hover").toHaveAttribute(
			"title",
			LONG,
		);
		await page.locator('[data-ticket="demo/04"]').click();
		const head = page.locator("[data-drawer-title]");
		await expect(head, "the drawer header shows the full title").toHaveText(
			LONG,
		);
		expect(
			await head.evaluate(
				(el) =>
					el.scrollHeight <= el.clientHeight + 1 &&
					getComputedStyle(el).webkitLineClamp === "none",
			),
			"no ellipsis in the drawer header",
		).toBe(true);
	} finally {
		s.stop();
	}
});
